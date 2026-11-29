use super::{group, require_online};
use crate::{
    db::{State, iso, now},
    error::{ApiError, Result},
    workspace::{Table, WorkspaceStore, access},
};
use axum::{
    Json,
    extract::{Path, State as Extract},
    http::HeaderMap,
};
use serde_json::{Value, json};

pub(crate) async fn title_for(
    state: &State,
    chat: &Value,
    wid: &str,
    viewer: &str,
) -> Result<Value> {
    if chat["isHumanDirect"] != true {
        return Ok(chat["title"].clone());
    }
    let name = sqlx::query_scalar::<_, String>(
        "SELECT u.name FROM collaboration_people p JOIN users u ON u.id=p.user_id
         WHERE p.workspace_id=? AND p.conversation_id=? AND p.user_id<>?
         AND EXISTS(SELECT 1 FROM collaboration_people actor WHERE actor.workspace_id=p.workspace_id
           AND actor.conversation_id=p.conversation_id AND actor.user_id=?)",
    )
    .bind(wid)
    .bind(chat["id"].as_str().unwrap_or(""))
    .bind(viewer)
    .bind(viewer)
    .fetch_optional(&state.pool)
    .await?;
    Ok(name.map_or_else(|| chat["title"].clone(), |name| json!(name)))
}

pub(super) async fn direct(
    Extract(state): Extract<State>,
    Path((wid, cid, uid)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    Ok(Json(open_direct(&state, &headers, &wid, &cid, &uid).await?))
}

pub(crate) async fn open_direct(
    state: &State,
    headers: &HeaderMap,
    wid: &str,
    cid: &str,
    uid: &str,
) -> Result<Value> {
    require_online(state)?;
    let grant = access::require_conversation(state, headers, wid, cid, true).await?;
    if uid == grant.user_id || uuid::Uuid::parse_str(&uid).is_err() {
        return Err(ApiError::bad("请选择当前群聊中的同事。"));
    }
    let source = grant.store(state).await?;
    group(&source, cid).await?;
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    grant.authorize_in(&mut tx).await?;
    let name = sqlx::query_scalar::<_, String>(
        "SELECT u.name FROM collaboration_people p JOIN users u ON u.id=p.user_id AND u.status='active'
         WHERE p.workspace_id=? AND p.conversation_id=? AND p.user_id=?
         AND EXISTS(SELECT 1 FROM collaboration_people actor WHERE actor.workspace_id=p.workspace_id
           AND actor.conversation_id=p.conversation_id AND actor.user_id=?)",
    ).bind(wid).bind(cid).bind(uid).bind(&grant.user_id)
        .fetch_optional(&mut *tx).await?.ok_or_else(|| ApiError::bad("请选择当前群聊中的同事。"))?;
    let actor = grant.user_id.as_str();
    let (first, second) = if actor < uid {
        (actor, uid)
    } else {
        (uid, actor)
    };
    let existing: Option<(String,String)> = sqlx::query_as(
        "SELECT workspace_id,conversation_id FROM collaboration_directs WHERE first_user_id=? AND second_user_id=?",
    ).bind(first).bind(second).fetch_optional(&mut *tx).await?;
    if let Some((workspace, conversation)) = existing {
        return Ok(json!({"workspaceId":workspace,"conversationId":conversation}));
    }
    let (target, storage_key) = sqlx::query_as::<_, (String, String)>(
        "SELECT w.id,w.storage_key FROM workspaces w
         JOIN memberships m ON m.workspace_id=w.id AND m.role='owner'
         WHERE m.user_id=? AND w.kind='personal' AND w.status='active'
         ORDER BY w.created_at,w.id LIMIT 1",
    )
    .bind(&grant.user_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| ApiError::new(403, "个人空间不可用。"))?;
    let store = state.workspace.get(&target, &storage_key).await?;
    let mut data = store.begin().await?;
    let at = now();
    let conversation = uuid::Uuid::new_v4().to_string();
    let chat = json!({"id":conversation,"title":name,"agentIds":[],"isGroup":true,
        "isHumanDirect":true,"updatedAt":iso(at),"unread":0,"pinned":false});
    WorkspaceStore::put_in(&mut data, Table::Conversations, &chat).await?;
    sqlx::query("INSERT INTO collaboration_groups VALUES(?,?,?,?)")
        .bind(&target)
        .bind(&conversation)
        .bind(&grant.user_id)
        .bind(at)
        .execute(&mut *tx)
        .await?;
    for person in [first, second] {
        sqlx::query("INSERT INTO collaboration_people VALUES(?,?,?,?)")
            .bind(&target)
            .bind(&conversation)
            .bind(person)
            .bind(at)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("INSERT INTO collaboration_directs VALUES(?,?,?,?)")
        .bind(first)
        .bind(second)
        .bind(&target)
        .bind(&conversation)
        .execute(&mut *tx)
        .await?;
    data.commit().await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok(json!({"workspaceId":target,"conversationId":conversation}))
}
