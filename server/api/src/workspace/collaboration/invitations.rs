use super::{MAX_PEOPLE, group, require_online, unavailable};
use crate::{
    agent::AgentRegistry,
    db::{State, iso, now},
    error::{ApiError, Body, Result, only_fields},
    password, sessions,
    workspace::{Table, access},
};
use axum::{
    Json,
    extract::{Path, State as Extract},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use sqlx::{FromRow, SqliteConnection};

const INVITE_LIFETIME: i64 = 604_800_000;

pub(super) async fn invite(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<(StatusCode, Json<Value>)> {
    require_online(&state)?;
    only_fields(&body, &["recipientUserId"])?;
    let grant = access::require(&state, &headers, &wid, true, true).await?;
    let key = AgentRegistry::key(&wid, &cid);
    let _gate = state.agent_runs.queues.lock(&key).await;
    let store = grant.store(&state).await?;
    let chat = group(&store, &cid).await?;
    if chat["isHumanDirect"] == true {
        return Err(ApiError::bad("同事私聊仅限两位参与者。"));
    }
    if state.agent_runs.get(&key).await.is_some() || state.agent_runs.queues.len(&key).await > 0 {
        return Err(ApiError::new(
            409,
            "请等群聊中正在进行的任务结束后，再邀请同事。",
        ));
    }
    for id in chat["agentIds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        if store
            .get(Table::Agents, id)
            .await?
            .is_some_and(|bot| bot.get("sharedBot").is_some())
        {
            return Err(ApiError::bad("邀请前请移除带有独立访问权限的共享 Bot。"));
        }
    }
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    grant.authorize_in(&mut tx).await?;
    let recipient = body
        .get("recipientUserId")
        .map(|value| {
            value
                .as_str()
                .filter(|id| uuid::Uuid::parse_str(id).is_ok() && *id != grant.user_id)
                .ok_or_else(|| ApiError::bad("请选择有效的受邀同事。"))
        })
        .transpose()?;
    if let Some(id) = recipient {
        let eligible = sqlx::query_scalar::<_, i64>(
            "SELECT 1 FROM users u WHERE u.id=? AND u.status='active' AND NOT EXISTS (
                SELECT 1 FROM collaboration_people WHERE workspace_id=? AND conversation_id=? AND user_id=u.id
            )",
        ).bind(id).bind(&wid).bind(&cid).fetch_optional(&mut *tx).await?;
        if eligible.is_none() {
            return Err(ApiError::bad("此同事已在群聊中或暂不可用。"));
        }
    }
    let at = now();
    let expires = at + INVITE_LIFETIME;
    sqlx::query("INSERT INTO collaboration_groups VALUES(?,?,?,?) ON CONFLICT DO NOTHING")
        .bind(&wid)
        .bind(&cid)
        .bind(&grant.user_id)
        .bind(at)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO collaboration_people VALUES(?,?,?,?) ON CONFLICT DO NOTHING")
        .bind(&wid)
        .bind(&cid)
        .bind(&grant.user_id)
        .bind(at)
        .execute(&mut *tx)
        .await?;
    let pending: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM collaboration_invitations WHERE workspace_id=? AND conversation_id=? AND used_by IS NULL AND expires_at>?",
    ).bind(&wid).bind(&cid).bind(at).fetch_one(&mut *tx).await?;
    if pending >= MAX_PEOPLE {
        return Err(ApiError::new(409, "此群待使用的邀请已达上限。"));
    }
    let token = password::token();
    sqlx::query(
        "INSERT INTO collaboration_invitations(token_hash,workspace_id,conversation_id,recipient_user_id,created_at,expires_at) VALUES(?,?,?,?,?,?)",
    ).bind(password::digest(&token)).bind(&wid).bind(&cid).bind(recipient).bind(at).bind(expires)
        .execute(&mut *tx).await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok((
        StatusCode::CREATED,
        Json(json!({"token":token,"expiresAt":iso(expires)})),
    ))
}

#[derive(FromRow)]
struct Invitation {
    workspace_id: String,
    storage_key: String,
    conversation_id: String,
    expires_at: i64,
    used_by: Option<String>,
    recipient_user_id: Option<String>,
}

impl Invitation {
    fn available(&self) -> bool {
        self.used_by.is_none() && self.expires_at > now()
    }
}

async fn lookup(conn: &mut SqliteConnection, token: &str) -> Result<Invitation> {
    if !password::valid_token(token) {
        return Err(unavailable());
    }
    sqlx::query_as(
        "SELECT i.workspace_id,w.storage_key,i.conversation_id,i.expires_at,i.used_by,i.recipient_user_id
         FROM collaboration_invitations i JOIN workspaces w ON w.id=i.workspace_id
         JOIN collaboration_groups g ON g.workspace_id=i.workspace_id AND g.conversation_id=i.conversation_id
         JOIN users creator ON creator.id=g.created_by AND creator.status='active'
         WHERE i.token_hash=? AND w.status='active'",
    ).bind(password::digest(token)).fetch_optional(conn).await?.ok_or_else(unavailable)
}

pub(super) async fn preview(
    Extract(state): Extract<State>,
    Path(token): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    require_online(&state)?;
    let mut conn = state.pool.acquire().await?;
    let invite = lookup(&mut conn, &token).await?;
    if let Some(recipient) = &invite.recipient_user_id {
        let identity = sessions::read(&mut conn, &state, &headers, "account").await?;
        if identity
            .as_ref()
            .is_none_or(|actor| actor.user.id != *recipient)
        {
            return Ok(Json(
                json!({"title":"群聊邀请","available":identity.is_none() && invite.available(),
                "expiresAt":iso(invite.expires_at)}),
            ));
        }
    }
    drop(conn);
    let store = state
        .workspace
        .get(&invite.workspace_id, &invite.storage_key)
        .await?;
    let chat = group(&store, &invite.conversation_id).await?;
    Ok(Json(
        json!({"title":chat["title"],"available":invite.available(),"expiresAt":iso(invite.expires_at)}),
    ))
}

pub(super) async fn accept(
    Extract(state): Extract<State>,
    Path(token): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    require_online(&state)?;
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let identity = sessions::require(&mut tx, &state, &headers, "account").await?;
    let invite = lookup(&mut tx, &token).await?;
    if invite
        .recipient_user_id
        .as_ref()
        .is_some_and(|id| id != &identity.user.id)
    {
        return Err(ApiError::new(403, "这份邀请仅限指定同事使用。"));
    }
    let response =
        json!({"workspaceId":invite.workspace_id,"conversationId":invite.conversation_id});
    let existing = sqlx::query_scalar::<_, i64>(
        "SELECT 1 FROM collaboration_people WHERE workspace_id=? AND conversation_id=? AND user_id=?",
    ).bind(&invite.workspace_id).bind(&invite.conversation_id).bind(&identity.user.id)
        .fetch_optional(&mut *tx).await?;
    if existing.is_some() && invite.used_by.as_deref() == Some(&identity.user.id) {
        return Ok(Json(response));
    }
    if !invite.available() {
        return Err(ApiError::new(409, "邀请已使用或过期。"));
    }
    if existing.is_some() {
        return Err(ApiError::new(409, "你已经在此群聊中。"));
    }
    let store = state
        .workspace
        .get(&invite.workspace_id, &invite.storage_key)
        .await?;
    group(&store, &invite.conversation_id).await?;
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM collaboration_people WHERE workspace_id=? AND conversation_id=?",
    )
    .bind(&invite.workspace_id)
    .bind(&invite.conversation_id)
    .fetch_one(&mut *tx)
    .await?;
    if count >= MAX_PEOPLE {
        return Err(ApiError::new(409, "群聊人数已达上限。"));
    }
    sqlx::query("INSERT INTO collaboration_people VALUES(?,?,?,?)")
        .bind(&invite.workspace_id)
        .bind(&invite.conversation_id)
        .bind(&identity.user.id)
        .bind(now())
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE collaboration_invitations SET used_by=? WHERE token_hash=?")
        .bind(&identity.user.id)
        .bind(password::digest(&token))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok(Json(response))
}
