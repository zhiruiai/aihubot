use super::{Table, WorkspaceAccess, WorkspaceStore, access};
use crate::{
    db::State,
    error::{ApiError, Result},
    sessions,
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::{HeaderMap, StatusCode},
    routing::{delete, get, post},
};
use serde_json::{Value, json};
use sqlx::{FromRow, SqliteConnection};
use std::collections::HashSet;

mod direct;
pub(crate) mod followups;
mod invitations;
pub(crate) use direct::{open_direct, title_for};
const MAX_PEOPLE: i64 = 50;

pub(super) fn router() -> Router<State> {
    Router::new()
        .merge(followups::router())
        .route("/api/group-memberships", get(joined))
        .route(
            "/api/group-invitations/{token}",
            get(invitations::preview).post(invitations::accept),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/people",
            get(people),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/people/{uid}",
            delete(remove),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/people/{uid}/direct",
            post(direct::direct),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/people/invitations",
            post(invitations::invite),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/shared",
            get(snapshot),
        )
}

fn unavailable() -> ApiError {
    ApiError::new(404, "群聊不可用。")
}

fn require_online(state: &State) -> Result<()> {
    if state.config.local_desktop.is_some() {
        return Err(ApiError::new(403, "请连接共享服务后邀请同事。"));
    }
    Ok(())
}

pub(super) async fn exists_in(conn: &mut SqliteConnection, wid: &str, cid: &str) -> Result<bool> {
    Ok(sqlx::query_scalar::<_, i64>(
        "SELECT 1 FROM collaboration_groups WHERE workspace_id=? AND conversation_id=?",
    )
    .bind(wid)
    .bind(cid)
    .fetch_optional(conn)
    .await?
    .is_some())
}

pub(crate) async fn exists(state: &State, wid: &str, cid: &str) -> Result<bool> {
    exists_in(&mut *state.pool.acquire().await?, wid, cid).await
}

pub(super) async fn conversations_with_other_people(
    state: &State,
    grant: &WorkspaceAccess,
) -> Result<HashSet<String>> {
    Ok(sqlx::query_scalar(
        "SELECT DISTINCT p.conversation_id FROM collaboration_people p
         JOIN users u ON u.id=p.user_id AND u.status='active'
         WHERE p.workspace_id=? AND p.user_id<>?",
    )
    .bind(&grant.workspace_id)
    .bind(&grant.user_id)
    .fetch_all(&state.pool)
    .await?
    .into_iter()
    .collect())
}

async fn group(store: &WorkspaceStore, id: &str) -> Result<Value> {
    store
        .get(Table::Conversations, id)
        .await?
        .filter(|chat| chat["isGroup"] == true)
        .ok_or_else(unavailable)
}

#[derive(FromRow)]
struct Participant {
    user_id: String,
    name: String,
    role: String,
}

async fn roster(state: &State, wid: &str, cid: &str) -> Result<Vec<Value>> {
    let people = sqlx::query_as::<_, Participant>(
        "SELECT p.user_id,u.name,CASE WHEN g.created_by=p.user_id THEN 'owner' ELSE 'member' END AS role
         FROM collaboration_people p JOIN users u ON u.id=p.user_id AND u.status='active'
         JOIN collaboration_groups g USING(workspace_id,conversation_id)
         WHERE p.workspace_id=? AND p.conversation_id=?
         ORDER BY CASE WHEN g.created_by=p.user_id THEN 0 ELSE 1 END,p.joined_at,p.user_id",
    ).bind(wid).bind(cid).fetch_all(&state.pool).await?;
    Ok(people
        .into_iter()
        .map(|p| json!({"userId":p.user_id,"name":p.name,"role":p.role}))
        .collect())
}

async fn roster_view(state: &State, grant: &WorkspaceAccess, cid: &str) -> Result<Value> {
    let mut members = roster(state, &grant.workspace_id, cid).await?;
    let shared = exists(state, &grant.workspace_id, cid).await?;
    let can_manage = state.config.local_desktop.is_none() && grant.is_owner;
    if members.is_empty() && grant.is_owner {
        members.push(json!({"userId":grant.user_id,"name":grant.user_name,"role":"owner"}));
    }
    grant.authorize(state).await?;
    Ok(
        json!({"members":members,"shared":shared,"canManage":can_manage,"available":state.config.local_desktop.is_none()}),
    )
}

async fn people(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require_conversation(&state, &headers, &wid, &cid, false).await?;
    let store = grant.store(&state).await?;
    let chat = group(&store, &cid).await?;
    let mut data = roster_view(&state, &grant, &cid).await?;
    if chat["isHumanDirect"] == true {
        data["canManage"] = json!(false);
    }
    Ok(Json(data))
}

async fn remove(
    Extract(state): Extract<State>,
    Path((wid, cid, uid)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require_conversation(&state, &headers, &wid, &cid, true).await?;
    if !grant.is_owner && grant.user_id != uid {
        return Err(ApiError::new(403, "只有群聊拥有者可以移除其他成员。"));
    }
    let store = grant.store(&state).await?;
    let chat = group(&store, &cid).await?;
    if chat["isHumanDirect"] == true {
        return Err(ApiError::bad("同事私聊的参与者固定。"));
    }
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    grant.authorize_in(&mut tx).await?;
    let removed = sqlx::query(
        "DELETE FROM collaboration_people WHERE workspace_id=? AND conversation_id=? AND user_id=?
         AND NOT EXISTS(SELECT 1 FROM collaboration_groups WHERE workspace_id=? AND conversation_id=? AND created_by=?)",
    ).bind(&wid).bind(&cid).bind(&uid).bind(&wid).bind(&cid).bind(&uid).execute(&mut *tx).await?;
    if removed.rows_affected() == 0 {
        return Err(ApiError::new(409, "群聊成员不可移除。"));
    }
    sqlx::query(
        "DELETE FROM collaboration_invitations WHERE workspace_id=? AND conversation_id=? AND recipient_user_id=?",
    ).bind(&wid).bind(&cid).bind(&uid).execute(&mut *tx).await?;
    tx.commit().await?;
    state.changed(Some(uid), Some(wid), None);
    store.emit("update", json!({}));
    Ok(Json(json!({"ok":true})))
}

#[derive(FromRow)]
struct JoinedGroup {
    workspace_id: String,
    storage_key: String,
    conversation_id: String,
    has_other_people: bool,
}

async fn joined(Extract(state): Extract<State>, headers: HeaderMap) -> Result<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let identity = sessions::require(&mut conn, &state, &headers, "account").await?;
    let rows: Vec<JoinedGroup> = sqlx::query_as(
        "SELECT p.workspace_id,w.storage_key,p.conversation_id,
            EXISTS(SELECT 1 FROM collaboration_people other
              JOIN users u ON u.id=other.user_id AND u.status='active'
              WHERE other.workspace_id=p.workspace_id AND other.conversation_id=p.conversation_id
                AND other.user_id<>p.user_id) AS has_other_people
         FROM collaboration_people p
         JOIN collaboration_groups g USING(workspace_id,conversation_id)
         JOIN workspaces w ON w.id=p.workspace_id AND w.status='active'
         LEFT JOIN collaboration_directs d USING(workspace_id,conversation_id)
         WHERE p.user_id=? AND (g.created_by<>p.user_id OR d.conversation_id IS NOT NULL)
         ORDER BY p.joined_at DESC LIMIT 200",
    )
    .bind(&identity.user.id)
    .fetch_all(&mut *conn)
    .await?;
    drop(conn);
    let mut groups = Vec::new();
    for row in rows {
        let grant = match access::require_conversation(
            &state,
            &headers,
            &row.workspace_id,
            &row.conversation_id,
            false,
        )
        .await
        {
            Ok(grant) => grant,
            Err(error) if error.status == StatusCode::FORBIDDEN => continue,
            Err(error) => return Err(error),
        };
        let store = state
            .workspace
            .get(&row.workspace_id, &row.storage_key)
            .await?;
        if let Ok(chat) = group(&store, &row.conversation_id).await {
            grant.authorize(&state).await?;
            let title = title_for(&state, &chat, &row.workspace_id, &identity.user.id).await?;
            groups.push(json!({
                "workspaceId":row.workspace_id,"conversationId":row.conversation_id,"title":title,
                "updatedAt":chat["updatedAt"],"isHumanDirect":chat["isHumanDirect"] == true,
                "hasOtherPeople":row.has_other_people,
            }));
        }
    }
    Ok(Json(json!({"groups":groups})))
}

async fn snapshot(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require_conversation(&state, &headers, &wid, &cid, false).await?;
    let store = grant.store(&state).await?;
    let chat = group(&store, &cid).await?;
    let mut data = roster_view(&state, &grant, &cid).await?;
    data["conversation"] = fields(
        &chat,
        &[
            "id",
            "title",
            "agentIds",
            "isGroup",
            "isHumanDirect",
            "updatedAt",
            "unread",
        ],
    );
    data["conversation"]["title"] = title_for(&state, &chat, &wid, &grant.user_id).await?;
    data["conversation"]["hasOtherPeople"] =
        json!(data["members"].as_array().is_some_and(|members| {
            members
                .iter()
                .any(|person| person["userId"] != grant.user_id)
        }));
    if chat["isHumanDirect"] == true {
        data["canManage"] = json!(false);
        let calls = super::human_voice_calls::history(&state, &wid, &cid, &grant.user_id).await?;
        data["voiceCalls"] = json!(calls);
    }
    let legacy_owner: Option<(String, String)> = sqlx::query_as(
        "SELECT u.id,u.name FROM memberships m JOIN users u ON u.id=m.user_id
         WHERE m.workspace_id=? AND m.role='owner' AND u.status='active'",
    )
    .bind(&wid)
    .fetch_optional(&state.pool)
    .await?;
    let mut agents = Vec::new();
    for id in chat["agentIds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        if let Some(bot) = store.get(Table::Agents, id).await? {
            let mut projected = fields(
                &bot,
                &[
                    "id",
                    "name",
                    "role",
                    "description",
                    "avatar",
                    "color",
                    "status",
                ],
            );
            let recorded = bot["ownerUserId"].as_str();
            if let Some((owner_id, name)) = legacy_owner
                .as_ref()
                .filter(|(id, _)| recorded.is_none_or(|owner| owner == id))
            {
                projected["ownership"] = json!({
                    "userId":owner_id,"name":name,
                    "source":if recorded.is_some() {"recorded"} else {"workspace"}
                });
            }
            agents.push(projected);
        }
    }
    data["agents"] = json!(agents);
    data["followUp"] = followups::current(&store, &cid).await?.unwrap_or(Value::Null);
    let mut conn = store.pool.acquire().await?;
    let rows: Vec<String> = sqlx::query_scalar(
        "SELECT data FROM messages WHERE json_extract(data,'$.conversationId')=?
         AND json_extract(data,'$.kind') IN ('text','file','website_project')
         AND coalesce(json_extract(data,'$.metadata.internal'),0)<>1
         AND json_extract(data,'$.metadata.memoryImport') IS NULL
         AND coalesce(json_extract(data,'$.metadata.routineRun.trigger'),'')<>'webhook'
         ORDER BY rowid DESC LIMIT 500",
    )
    .bind(&cid)
    .fetch_all(&mut *conn)
    .await?;
    let mut messages = rows
        .into_iter()
        .rev()
        .map(|raw| {
            let message: Value =
                serde_json::from_str(&raw).map_err(|_| ApiError::new(409, "群聊消息暂不可用。"))?;
            Ok(project_message(&message))
        })
        .collect::<Result<Vec<_>>>()?;
    // Old replies may quote private approval or task records from before the
    // group was shared. Only show quotes backed by visible messages.
    let visible = messages
        .iter()
        .filter_map(|m| m["id"].as_str().map(str::to_owned))
        .collect::<HashSet<_>>();
    for message in &mut messages {
        if message["replyTo"]["id"]
            .as_str()
            .is_some_and(|id| !visible.contains(id))
        {
            message.as_object_mut().unwrap().remove("replyTo");
        }
    }
    let voice_file_ids = messages
        .iter()
        .filter_map(|message| {
            let meta = &message["metadata"];
            (meta["voiceRecording"].is_object() || meta["voiceMemo"].is_object())
                .then(|| meta["fileId"].as_str())
                .flatten()
        })
        .collect::<HashSet<_>>();
    if !voice_file_ids.is_empty() {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT data FROM files WHERE id IN (SELECT value FROM json_each(?))
             AND json_extract(data,'$.conversationId')=? AND json_extract(data,'$.type')='audio/wav'",
        )
        .bind(json!(voice_file_ids).to_string())
        .bind(&cid)
        .fetch_all(&mut *conn)
        .await?;
        let files = rows
            .into_iter()
            .map(|row| {
                let file: Value = serde_json::from_str(&row)
                    .map_err(|_| ApiError::new(409, "群聊语音暂不可用。"))?;
                Ok(fields(
                    &file,
                    &["id", "name", "size", "type", "sha256", "conversationId"],
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        data["voiceFiles"] = json!(files);
    }
    data["messages"] = json!(messages);
    data["runningRequests"] = json!(
        state
            .agent_runs
            .requests(&wid)
            .await
            .into_iter()
            .filter(|run| run["conversationId"] == cid)
            .collect::<Vec<_>>()
    );
    grant.authorize(&state).await?;
    Ok(Json(data))
}

fn fields(value: &Value, names: &[&str]) -> Value {
    Value::Object(
        names
            .iter()
            .filter_map(|key| value.get(key).map(|v| (key.to_string(), v.clone())))
            .collect(),
    )
}

pub(crate) fn project_message(message: &Value) -> Value {
    let mut value = fields(
        message,
        &[
            "id",
            "conversationId",
            "userId",
            "agentId",
            "role",
            "kind",
            "content",
            "status",
            "createdAt",
            "threadRootId",
            "replyTo",
            "mentions",
            "mentionedUserIds",
        ],
    );
    value["delivery"] = fields(
        &message["delivery"],
        &["state", "mode", "agentId", "clientId", "runId"],
    );
    value["metadata"] = fields(
        &message["metadata"],
        &[
            "author",
            "fileId",
            "name",
            "size",
            "sha256",
            "runId",
            "inputMessageId",
            "websiteProject",
            "versionComparison",
            "sharedDelivery",
            "groupFollowUpReminder",
        ],
    );
    let meta = &message["metadata"];
    if message["kind"] == "file" {
        if message["role"] == "user" && meta["voiceRecording"].is_object() {
            value["metadata"]["voiceRecording"] = fields(&meta["voiceRecording"], &["durationMs"]);
        }
        if message["role"] == "assistant" && meta["voiceMemo"].is_object() {
            value["metadata"]["voiceMemo"] =
                fields(&meta["voiceMemo"], &["durationMs", "transcript"]);
        }
    }
    value
}

pub(crate) fn visible_message(message: &Value) -> bool {
    matches!(
        message["kind"].as_str(),
        Some("text" | "file" | "website_project")
    ) && message["metadata"]["internal"] != true
        && message["metadata"]["memoryImport"].is_null()
        && message["metadata"]["routineRun"]["trigger"] != "webhook"
}

pub(crate) async fn human_mentions(
    state: &State,
    wid: &str,
    cid: &str,
    value: Option<&Value>,
) -> Result<Vec<String>> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    let ids = value
        .as_array()
        .filter(|ids| ids.len() <= MAX_PEOPLE as usize)
        .ok_or_else(|| ApiError::bad("请选择群聊中的有效成员。"))?;
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let roster = roster(state, wid, cid).await?;
    let mut resolved = Vec::with_capacity(ids.len());
    for id in ids {
        let id = id
            .as_str()
            .filter(|id| roster.iter().any(|member| member["userId"] == *id))
            .ok_or_else(|| ApiError::bad("请选择群聊中的有效成员。"))?;
        if resolved.iter().any(|item| item == id) {
            return Err(ApiError::bad("不能重复提及同一位群聊成员。"));
        }
        resolved.push(id.to_owned());
    }
    Ok(resolved)
}
