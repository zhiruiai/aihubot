use super::{exists_in, require_online, visible_message};
use crate::{
    db::{State, iso, now},
    error::{ApiError, Body, Result, only_fields, text},
    workspace::{Table, WorkspaceStore, access},
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::{HeaderMap, StatusCode},
    routing::{patch, post},
};
use serde_json::{Value, json};
use sqlx::SqliteConnection;
use uuid::Uuid;

const MAX_DELAY: i64 = 30 * 24 * 60 * 60 * 1000;

pub(crate) fn router() -> Router<State> {
    Router::new()
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/follow-up",
            post(create),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/follow-up/{id}",
            patch(decide),
        )
}

pub(crate) async fn initialize(conn: &mut SqliteConnection) -> Result<()> {
    for statement in [
        "CREATE TABLE IF NOT EXISTS group_followups (
             id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, due_at INTEGER NOT NULL,
             status TEXT NOT NULL CHECK(status IN ('waiting','confirmed','cancelled')),
             reminded_at INTEGER, data TEXT NOT NULL
         )",
        "CREATE UNIQUE INDEX IF NOT EXISTS group_current_followup
         ON group_followups(conversation_id) WHERE status='waiting'",
        "CREATE INDEX IF NOT EXISTS group_due_followups
         ON group_followups(due_at) WHERE status='waiting' AND reminded_at IS NULL",
    ] {
        sqlx::query(statement).execute(&mut *conn).await?;
    }
    Ok(())
}

pub(super) async fn current(store: &WorkspaceStore, cid: &str) -> Result<Option<Value>> {
    let raw: Option<String> = sqlx::query_scalar(
        "SELECT data FROM group_followups WHERE conversation_id=?
         ORDER BY (status='waiting') DESC, rowid DESC LIMIT 1",
    )
    .bind(cid)
    .fetch_optional(&store.pool)
    .await?;
    decode(raw)
}

async fn saved(conn: &mut SqliteConnection, id: &str) -> Result<Option<Value>> {
    let raw: Option<String> = sqlx::query_scalar("SELECT data FROM group_followups WHERE id=?")
        .bind(id)
        .fetch_optional(conn)
        .await?;
    decode(raw)
}

fn decode(raw: Option<String>) -> Result<Option<Value>> {
    raw.map(|data| {
        serde_json::from_str(&data).map_err(|_| ApiError::new(409, "群聊跟进记录暂不可读。"))
    })
    .transpose()
}

fn conflict(message: &'static str) -> ApiError {
    ApiError::new(409, message)
}

async fn member(
    conn: &mut SqliteConnection,
    wid: &str,
    cid: &str,
    id: &str,
) -> Result<Option<String>> {
    Ok(sqlx::query_scalar(
        "SELECT u.name FROM collaboration_people p JOIN users u ON u.id=p.user_id
         WHERE p.workspace_id=? AND p.conversation_id=? AND p.user_id=? AND u.status='active'",
    )
    .bind(wid)
    .bind(cid)
    .bind(id)
    .fetch_optional(conn)
    .await?)
}

async fn target(
    conn: &mut SqliteConnection,
    cid: &str,
    bot_id: &str,
    message_id: &str,
) -> Result<Option<Value>> {
    let chat = WorkspaceStore::get_in(conn, Table::Conversations, cid).await?;
    if !chat.is_some_and(|chat| {
        chat["isGroup"] == true
            && chat["isHumanDirect"] != true
            && chat["agentIds"]
                .as_array()
                .is_some_and(|ids| ids.iter().any(|id| id == bot_id))
    }) {
        return Ok(None);
    }
    if !WorkspaceStore::get_in(conn, Table::Agents, bot_id)
        .await?
        .is_some_and(|bot| bot.get("sharedBot").is_none())
    {
        return Ok(None);
    }
    Ok(WorkspaceStore::get_in(conn, Table::Messages, message_id)
        .await?
        .filter(|m| {
            m["conversationId"] == cid
                && m["status"] != "running"
                && m["metadata"]["groupFollowUpReminder"].is_null()
                && visible_message(m)
        }))
}

async fn create(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<(StatusCode, Json<Value>)> {
    require_online(&state)?;
    only_fields(
        &body,
        &[
            "id",
            "title",
            "botId",
            "assigneeId",
            "sourceMessageId",
            "dueAt",
        ],
    )?;
    let id = text(&body["id"], "跟进标识", 36)?;
    if !Uuid::parse_str(&id).is_ok_and(|uuid| uuid.to_string() == id) {
        return Err(ApiError::bad("跟进标识无效。"));
    }
    let title = text(&body["title"], "跟进事项", 120)?;
    let bot = text(&body["botId"], "Bot", 128)?;
    let assignee = text(&body["assigneeId"], "确认人", 128)?;
    let source = text(&body["sourceMessageId"], "原消息", 128)?;
    let due = body["dueAt"]
        .as_str()
        .and_then(|value| chrono::DateTime::parse_from_rfc3339(value).ok())
        .map(|time| time.timestamp_millis())
        .ok_or_else(|| ApiError::bad("请选择有效的跟进时间。"))?;
    let grant = access::require(&state, &headers, &wid, true, true).await?;
    let store = grant.store(&state).await?;
    let mut platform = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    grant.authorize_in(&mut platform).await?;
    if !exists_in(&mut platform, &wid, &cid).await?
        || member(&mut platform, &wid, &cid, &grant.user_id)
            .await?
            .is_none()
    {
        return Err(conflict("请先邀请同事加入群聊。"));
    }
    let mut tx = store.begin().await?;
    if let Some(record) = saved(&mut tx, &id).await? {
        if record["conversationId"] == cid
            && record["createdBy"] == grant.user_id
            && record["title"] == title
            && record["botId"] == bot
            && record["assigneeId"] == assignee
            && record["sourceMessageId"] == source
            && record["dueAt"] == iso(due)
        {
            return Ok((StatusCode::OK, Json(record)));
        }
        return Err(conflict("同一跟进请求不能用于不同内容。"));
    }
    let at = now();
    if due <= at || due > at + MAX_DELAY {
        return Err(ApiError::bad("跟进时间须在未来 30 天内。"));
    }
    let coworkers: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM collaboration_people p JOIN users u ON u.id=p.user_id
         WHERE p.workspace_id=? AND p.conversation_id=? AND p.user_id<>? AND u.status='active'",
    )
    .bind(&wid)
    .bind(&cid)
    .bind(&grant.user_id)
    .fetch_one(&mut *platform)
    .await?;
    if coworkers == 0 {
        return Err(conflict("请先邀请同事加入群聊。"));
    }
    if member(&mut platform, &wid, &cid, &assignee)
        .await?
        .is_none()
        || target(&mut tx, &cid, &bot, &source).await?.is_none()
    {
        return Err(conflict("确认人、Bot 或原消息已离开当前群聊。"));
    }
    let record = json!({
        "id":id, "conversationId":cid, "status":"waiting", "title":title,
        "botId":bot, "assigneeId":assignee, "sourceMessageId":source, "createdBy":grant.user_id,
        "createdAt":iso(at), "dueAt":iso(due),
        "language":if crate::error_locale::english(&headers) {"en"} else {"zh-CN"}
    });
    let inserted = sqlx::query(
        "INSERT INTO group_followups(id, conversation_id, due_at, status, data)
         VALUES(?,?,?,'waiting',?) ON CONFLICT DO NOTHING",
    )
    .bind(id)
    .bind(&cid)
    .bind(due)
    .bind(record.to_string())
    .execute(&mut *tx)
    .await?;
    if inserted.rows_affected() != 1 {
        return Err(conflict("当前群已有待确认的跟进。"));
    }
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok((StatusCode::CREATED, Json(record)))
}

async fn decide(
    Extract(state): Extract<State>,
    Path((wid, cid, id)): Path<(String, String, String)>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Json<Value>> {
    require_online(&state)?;
    only_fields(&body, &["status"])?;
    let grant = access::require_conversation(&state, &headers, &wid, &cid, true).await?;
    let store = grant.store(&state).await?;
    let mut platform = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    grant.authorize_in(&mut platform).await?;
    if !exists_in(&mut platform, &wid, &cid).await? {
        return Err(conflict("群聊已不可用。"));
    }
    let mut tx = store.begin().await?;
    let mut record = saved(&mut tx, &id)
        .await?
        .filter(|record| record["conversationId"] == cid)
        .ok_or_else(|| ApiError::new(404, "跟进不存在。"))?;
    let status = match body["status"].as_str() {
        Some("confirmed") if record["assigneeId"] == grant.user_id => "confirmed",
        Some("cancelled") if grant.is_owner && record["createdBy"] == grant.user_id => "cancelled",
        Some("confirmed" | "cancelled") => {
            return Err(ApiError::new(403, "当前账户不能提交这项确认。"));
        }
        _ => return Err(ApiError::bad("请选择确认或取消。")),
    };
    if record["status"] == status {
        return Ok(Json(record));
    }
    if record["status"] != "waiting" {
        return Err(conflict("跟进状态已变化。"));
    }
    if status == "confirmed"
        && target(
            &mut tx,
            &cid,
            record["botId"].as_str().unwrap(),
            record["sourceMessageId"].as_str().unwrap(),
        )
        .await?
        .is_none()
    {
        return Err(conflict("Bot 或原消息已离开当前群聊。"));
    }
    finish(&mut tx, &id, &mut record, status, now()).await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok(Json(record))
}

async fn finish(
    conn: &mut SqliteConnection,
    id: &str,
    record: &mut Value,
    status: &str,
    at: i64,
) -> Result<()> {
    record["status"] = json!(status);
    record["resolvedAt"] = json!(iso(at));
    sqlx::query("UPDATE group_followups SET status=?,data=? WHERE id=?")
        .bind(status)
        .bind(record.to_string())
        .bind(id)
        .execute(conn)
        .await?;
    Ok(())
}

pub(crate) async fn tick(state: &State, store: &WorkspaceStore, at: i64) -> Result<()> {
    if state.is_closing() || state.config.local_desktop.is_some() {
        return Ok(());
    }
    let ids = sqlx::query_scalar::<_, String>(
        "SELECT id FROM group_followups WHERE status='waiting' AND reminded_at IS NULL
         AND due_at<=? ORDER BY due_at LIMIT 32",
    )
    .bind(at)
    .fetch_all(&store.pool)
    .await?;
    for id in ids {
        remind(state, store, &id, at).await?;
    }
    Ok(())
}

async fn remind(state: &State, store: &WorkspaceStore, id: &str, at: i64) -> Result<()> {
    let wid = &store.workspace_id;
    let mut platform = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let mut tx = store.begin().await?;
    let Some(mut record) = saved(&mut tx, id)
        .await?
        .filter(|record| record["status"] == "waiting" && record["remindedAt"].is_null())
    else {
        return Ok(());
    };
    let cid = record["conversationId"].as_str().unwrap();
    let creator = record["createdBy"].as_str().unwrap();
    let bot = record["botId"].as_str().unwrap();
    let reviewer = record["assigneeId"].as_str().unwrap();
    let original = record["sourceMessageId"].as_str().unwrap();
    let owner: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id JOIN workspaces w ON w.id=m.workspace_id
         WHERE m.workspace_id=? AND m.user_id=? AND m.role='owner' AND u.status='active'
         AND w.status='active'",
    )
    .bind(wid)
    .bind(creator)
    .fetch_optional(&mut *platform)
    .await?;
    let reviewer_name = member(&mut platform, wid, cid, reviewer).await?;
    let active = owner.is_some()
        && exists_in(&mut platform, wid, cid).await?
        && member(&mut platform, wid, cid, creator).await?.is_some();
    let source = target(&mut tx, cid, bot, original).await?;
    if let (true, Some(reviewer_name), Some(source)) = (active, reviewer_name, source) {
        let author = source["metadata"]["author"]["name"].as_str().unwrap_or("");
        let title = record["title"].as_str().unwrap();
        let content = if record["language"] == "en" {
            format!("Scheduled follow-up · {title}\n\nWaiting for {reviewer_name} to confirm.")
        } else {
            format!("定时跟进 · {title}\n\n等待 {reviewer_name} 确认。")
        };
        let excerpt: String = source["content"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(160)
            .collect();
        let message = json!({
            "id":format!("group-followup-{id}"), "conversationId":cid, "agentId":bot,
            "role":"assistant", "kind":"text", "status":"done", "content":content, "createdAt":iso(at),
            "mentionedUserIds":[reviewer],
            "replyTo":{"id":original,"agentId":source["agentId"],"author":author,"content":excerpt,"kind":source["kind"]},
            "metadata":{"groupFollowUpReminder":{"id":id,"createdBy":creator}}
        });
        WorkspaceStore::put_in(&mut tx, Table::Messages, &message).await?;
        let mut chat = WorkspaceStore::get_in(&mut tx, Table::Conversations, cid)
            .await?
            .ok_or_else(|| conflict("群聊已不可用。"))?;
        chat["updatedAt"] = json!(iso(at));
        WorkspaceStore::put_in(&mut tx, Table::Conversations, &chat).await?;
        record["remindedAt"] = json!(iso(at));
        sqlx::query("UPDATE group_followups SET reminded_at=?,data=? WHERE id=?")
            .bind(at)
            .bind(record.to_string())
            .bind(id)
            .execute(&mut *tx)
            .await?;
    } else {
        finish(&mut tx, id, &mut record, "cancelled", at).await?;
    }
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok(())
}
