use super::{Table, WorkspaceAccess, WorkspaceStore, access};
use crate::{
    db::State,
    error::{ApiError, Result},
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::HeaderMap,
    routing::{delete, get, post},
};
use serde_json::{Value, json};
use sqlx::{FromRow, SqliteConnection};
use std::collections::HashSet;

pub(in crate::workspace) mod cover_counts;
mod direct;
pub(crate) mod followups;
mod invitations;
pub(crate) mod member_bots;
pub(super) mod navigation;
pub(crate) use direct::{open_direct, title_for};
const MAX_PEOPLE: i64 = 50;

pub(super) fn router() -> Router<State> {
    Router::new()
        .merge(followups::router())
        .merge(member_bots::router())
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/bot-avatars/{id}",
            get(super::avatars::room_bot),
        )
        .route("/api/group-memberships", get(navigation::joined))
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

async fn group(store: &WorkspaceStore, id: &str) -> Result<Value> {
    store
        .get(Table::Conversations, id)
        .await?
        .filter(|chat| chat["isGroup"] == true)
        .ok_or_else(unavailable)
}

#[derive(FromRow)]
struct Participant {
    avatar_version: Option<String>,
    user_id: String,
    name: String,
    role: String,
}

async fn roster(state: &State, wid: &str, cid: &str) -> Result<Vec<Value>> {
    let people = sqlx::query_as::<_, Participant>(
        "SELECT p.user_id,u.name,a.version AS avatar_version,CASE WHEN g.created_by=p.user_id THEN 'owner' ELSE 'member' END AS role
         FROM collaboration_people p JOIN users u ON u.id=p.user_id AND u.status='active'
         LEFT JOIN user_avatars a ON a.user_id=u.id
         JOIN collaboration_groups g USING(workspace_id,conversation_id)
         WHERE p.workspace_id=? AND p.conversation_id=?
         ORDER BY CASE WHEN g.created_by=p.user_id THEN 0 ELSE 1 END,p.joined_at,p.user_id",
    ).bind(wid).bind(cid).fetch_all(&state.pool).await?;
    Ok(people
        .into_iter()
        .map(|p| {
            let mut member = json!({"userId":p.user_id,"name":p.name,"role":p.role});
            if let Some(version) = p.avatar_version {
                member["avatarVersion"] = json!(version);
            }
            member
        })
        .collect())
}

async fn roster_view(state: &State, grant: &WorkspaceAccess, cid: &str) -> Result<Value> {
    let mut members = roster(state, &grant.workspace_id, cid).await?;
    let shared = exists(state, &grant.workspace_id, cid).await?;
    let can_manage = state.config.local_desktop.is_none() && grant.is_owner;
    if members.is_empty() && grant.is_owner {
        let mut owner = json!({"userId":grant.user_id,"name":grant.user_name,"role":"owner"});
        if let Some(version) =
            sqlx::query_scalar::<_, String>("SELECT version FROM user_avatars WHERE user_id=?")
                .bind(&grant.user_id)
                .fetch_optional(&state.pool)
                .await?
        {
            owner["avatarVersion"] = json!(version);
        }
        members.push(owner);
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
    member_bots::remove_person(&store, &cid, &uid).await?;
    tx.commit().await?;
    state.changed(Some(uid), Some(wid), None);
    store.emit("update", json!({}));
    Ok(Json(json!({"ok":true})))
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
    let agents = member_bots::projected_agents(
        &state,
        &store,
        &cid,
        &chat["agentIds"],
        &data["members"],
        &grant.user_id,
    )
    .await?;
    data["conversation"]["agentIds"] = json!(
        agents
            .iter()
            .filter_map(|bot| bot["id"].as_str())
            .collect::<Vec<_>>()
    );
    data["agents"] = Value::Array(agents);
    data["followUp"] = followups::current(&store, &cid)
        .await?
        .unwrap_or(Value::Null);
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
    let receipt = &meta["deviceFolderReceipt"];
    if message["role"] == "assistant"
        && receipt["status"] == "done"
        && receipt["executionLocation"] == "client"
    {
        value["metadata"]["deviceFolderReceipt"] = fields(
            receipt,
            &[
                "id",
                "ownerUserId",
                "operation",
                "executionLocation",
                "status",
            ],
        );
    }

    if message["kind"] == "file" {
        if let Some(mime) = meta["mimeType"].as_str() {
            value["metadata"]["mimeType"] = json!(mime);
        }
        let review = &meta["mediaReview"];
        if message["role"] == "assistant"
            && review["version"] == 1
            && review["subject"] == "lunar-phases"
            && matches!(review["outcome"].as_str(), Some("passed" | "repaired"))
        {
            let mut public = fields(review, &["version", "subject", "outcome"]);
            if matches!(
                review["source"].as_str(),
                Some("phase-simulation" | "image-model" | "video-model")
            ) {
                public["source"] = review["source"].clone();
            }
            if let Some(count) = review["sampledFrames"]
                .as_u64()
                .filter(|n| *n > 0 && *n <= 10_000)
            {
                public["sampledFrames"] = json!(count);
            }
            value["metadata"]["mediaReview"] = public;
        }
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
