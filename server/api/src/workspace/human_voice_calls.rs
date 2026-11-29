use crate::{
    db::{State, iso, now},
    error::{ApiError, Result},
    sessions,
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Query, State as Extract},
    http::HeaderMap,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{FromRow, SqliteConnection};

const RING_MS: i64 = 45_000;
const CALL_MS: i64 = 2 * 60 * 60 * 1_000;
const SDP_LIMIT: usize = 24 * 1024;

pub(crate) async fn expire(state: &State, at: i64) -> Result<()> {
    sqlx::query(
        "UPDATE human_voice_calls SET offer=NULL,answer=NULL,ended_at=expires_at,
         status=CASE status WHEN 'ringing' THEN 'missed' ELSE 'ended' END
         WHERE expires_at<=? AND status IN ('ringing','connected')",
    )
    .bind(at)
    .execute(&state.pool)
    .await?;
    Ok(())
}

pub(super) fn router() -> Router<State> {
    Router::new()
        .route("/api/communications/voice-calls", get(current))
        .route("/api/communications/voice-calls/{id}/answer", post(answer))
        .route("/api/communications/voice-calls/{id}/end", post(end))
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/human-voice-calls",
            post(start),
        )
        .layer(DefaultBodyLimit::max(64 * 1024))
}

#[derive(FromRow)]
struct Call {
    id: String,
    workspace_id: String,
    conversation_id: String,
    caller_id: String,
    callee_id: String,
    caller_name: String,
    callee_name: String,
    offer: Option<String>,
    answer: Option<String>,
    status: String,
    created_at: i64,
    expires_at: i64,
    answered_at: Option<i64>,
    ended_at: Option<i64>,
}

const SELECT: &str = "SELECT c.*, caller.name AS caller_name, callee.name AS callee_name
    FROM human_voice_calls c
    JOIN users caller ON caller.id=c.caller_id AND caller.status='active'
    JOIN users callee ON callee.id=c.callee_id AND callee.status='active'
    JOIN workspaces w ON w.id=c.workspace_id AND w.status='active'";

impl Call {
    fn active(&self, at: i64) -> bool {
        self.expires_at > at && matches!(self.status.as_str(), "ringing" | "connected")
    }

    fn view(&self, at: i64, signaling: bool) -> Value {
        let active = self.active(at);
        let status = match (active, self.status.as_str()) {
            (false, "ringing") => "missed",
            (false, "connected") => "ended",
            (_, status) => status,
        };
        let mut value = json!({
            "id": self.id, "workspaceId": self.workspace_id, "conversationId": self.conversation_id,
            "callerId": self.caller_id, "calleeId": self.callee_id,
            "callerName": self.caller_name, "calleeName": self.callee_name,
            "status": status, "createdAt": iso(self.created_at), "expiresAt": iso(self.expires_at),
        });
        if let Some(answered_at) = self.answered_at {
            value["answeredAt"] = json!(iso(answered_at));
        }
        if !active {
            value["endedAt"] = json!(iso(self.ended_at.unwrap_or(self.expires_at)));
        }
        if active && signaling {
            value["offer"] = json!(self.offer);
            if let Some(answer) = &self.answer {
                value["answer"] = json!(answer);
            }
        }
        value
    }
}

fn unavailable() -> ApiError {
    ApiError::new(404, "语音通话不可用。").with_code("HUMAN_CALL_UNAVAILABLE")
}

fn busy() -> ApiError {
    ApiError::new(409, "当前有一通正在进行的通话。").with_code("HUMAN_CALL_BUSY")
}

fn validate_id(id: &str) -> Result<()> {
    if uuid::Uuid::parse_str(id)
        .ok()
        .is_some_and(|value| value.get_version_num() == 4 && value.to_string() == id)
    {
        return Ok(());
    }
    Err(ApiError::bad("语音通话编号无效。"))
}

fn validate_sdp(sdp: &str) -> Result<()> {
    if sdp.len() <= SDP_LIMIT
        && sdp.lines().next() == Some("v=0")
        && sdp.lines().filter(|line| line.starts_with("m=")).count() == 1
        && sdp.lines().any(|line| line.starts_with("m=audio "))
        && !sdp.contains('\0')
    {
        return Ok(());
    }
    Err(ApiError::bad("语音通话描述无效。"))
}

async fn direct_peer(
    conn: &mut SqliteConnection,
    wid: &str,
    cid: &str,
    user: &str,
) -> Result<String> {
    sqlx::query_scalar(
        "SELECT peer.id FROM collaboration_directs d
         JOIN workspaces w ON w.id=d.workspace_id AND w.status='active'
         JOIN users peer ON peer.status='active' AND peer.id=CASE
             WHEN d.first_user_id=? THEN d.second_user_id ELSE d.first_user_id END
         WHERE d.workspace_id=? AND d.conversation_id=? AND (? IN (d.first_user_id,d.second_user_id))",
    )
    .bind(user)
    .bind(wid)
    .bind(cid)
    .bind(user)
    .fetch_optional(conn)
    .await?
    .ok_or_else(unavailable)
}

async fn lookup(conn: &mut SqliteConnection, id: &str, user: &str) -> Result<Option<Call>> {
    let sql = format!("{SELECT} WHERE c.id=? AND (? IN (c.caller_id,c.callee_id))");
    Ok(sqlx::query_as(&sql)
        .bind(id)
        .bind(user)
        .fetch_optional(conn)
        .await?)
}

#[derive(Deserialize)]
struct CurrentQuery {
    id: Option<String>,
}

async fn current(
    Extract(state): Extract<State>,
    Query(query): Query<CurrentQuery>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let identity = sessions::require(&mut conn, &state, &headers, "account").await?;
    let at = now();
    let call = if let Some(id) = query.id {
        validate_id(&id)?;
        lookup(&mut conn, &id, &identity.user.id).await?
    } else if state.config.local_desktop.is_none() {
        let sql = format!(
            "{SELECT} WHERE (c.caller_id=? OR c.callee_id=?)
             AND c.status IN ('ringing','connected') AND c.expires_at>? ORDER BY c.created_at DESC LIMIT 1"
        );
        sqlx::query_as(&sql)
            .bind(&identity.user.id)
            .bind(&identity.user.id)
            .bind(at)
            .fetch_optional(&mut *conn)
            .await?
    } else {
        None
    };
    Ok(Json(json!({
        "call": call.map(|call| call.view(at, true)),
        "iceServers": state.config.voice_ice_servers,
    })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Offer {
    id: String,
    offer: String,
}

async fn start(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(body): Json<Offer>,
) -> Result<Json<Value>> {
    if state.config.local_desktop.is_some() {
        return Err(unavailable());
    }
    validate_id(&body.id)?;
    validate_sdp(&body.offer)?;
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let identity = sessions::require(&mut tx, &state, &headers, "account").await?;
    let caller = &identity.user.id;
    let peer = direct_peer(&mut tx, &wid, &cid, caller).await?;
    let at = now();
    if let Some(previous) = lookup(&mut tx, &body.id, caller).await? {
        if previous.caller_id == *caller
            && previous.workspace_id == wid
            && previous.conversation_id == cid
            && previous.offer.as_ref() == Some(&body.offer)
        {
            return Ok(Json(json!({ "call": previous.view(at, true) })));
        }
        return Err(busy());
    }
    let taken: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM human_voice_calls
         WHERE status IN ('ringing','connected') AND expires_at>?
         AND (caller_id IN (?,?) OR callee_id IN (?,?)))",
    )
    .bind(at)
    .bind(caller)
    .bind(&peer)
    .bind(caller)
    .bind(&peer)
    .fetch_one(&mut *tx)
    .await?;
    if taken {
        return Err(busy());
    }
    let inserted = sqlx::query(
        "INSERT OR IGNORE INTO human_voice_calls
         (id,workspace_id,conversation_id,caller_id,callee_id,offer,status,created_at,expires_at)
         VALUES(?,?,?,?,?,?,'ringing',?,?)",
    )
    .bind(&body.id)
    .bind(&wid)
    .bind(&cid)
    .bind(caller)
    .bind(&peer)
    .bind(&body.offer)
    .bind(at)
    .bind(at + RING_MS)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if inserted == 0 {
        return Err(busy());
    }
    let call = lookup(&mut tx, &body.id, caller)
        .await?
        .ok_or_else(unavailable)?;
    tx.commit().await?;
    Ok(Json(json!({ "call": call.view(at, true) })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    answer: String,
}

async fn answer(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Answer>,
) -> Result<Json<Value>> {
    validate_sdp(&body.answer)?;
    change(&state, &headers, &id, Some(body.answer)).await
}

async fn end(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    change(&state, &headers, &id, None).await
}

async fn change(
    state: &State,
    headers: &HeaderMap,
    id: &str,
    answer: Option<String>,
) -> Result<Json<Value>> {
    validate_id(id)?;
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let identity = sessions::require(&mut tx, state, headers, "account").await?;
    let user = &identity.user.id;
    let call = lookup(&mut tx, id, user).await?.ok_or_else(unavailable)?;
    let at = now();
    if let Some(sdp) = answer {
        if call.callee_id != *user || !call.active(at) {
            return Err(unavailable());
        }
        if call.status == "connected" {
            if call.answer.as_ref() != Some(&sdp) {
                return Err(busy());
            }
            return Ok(Json(json!({ "call": call.view(at, true) })));
        }
        sqlx::query(
            "UPDATE human_voice_calls SET answer=?,status='connected',answered_at=?,expires_at=? WHERE id=?",
        )
        .bind(sdp)
        .bind(at)
        .bind(at + CALL_MS)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    } else if call.active(at) {
        let status = if call.status == "ringing" && call.callee_id == *user {
            "declined"
        } else {
            "ended"
        };
        sqlx::query(
            "UPDATE human_voice_calls SET status=?,ended_at=?,offer=NULL,answer=NULL WHERE id=?",
        )
        .bind(status)
        .bind(at)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    } else {
        return Ok(Json(json!({ "call": call.view(at, false) })));
    }
    let updated = lookup(&mut tx, id, user).await?.ok_or_else(unavailable)?;
    tx.commit().await?;
    Ok(Json(json!({ "call": updated.view(at, true) })))
}

pub(super) async fn history(state: &State, wid: &str, cid: &str, user: &str) -> Result<Vec<Value>> {
    let at = now();
    let sql = format!(
        "{SELECT} WHERE c.workspace_id=? AND c.conversation_id=? AND (? IN (c.caller_id,c.callee_id))
         AND (c.ended_at IS NOT NULL OR c.expires_at<=?) ORDER BY c.created_at DESC,c.id DESC LIMIT 100"
    );
    let calls: Vec<Call> = sqlx::query_as(&sql)
        .bind(wid)
        .bind(cid)
        .bind(user)
        .bind(at)
        .fetch_all(&state.pool)
        .await?;
    Ok(calls.into_iter().map(|call| call.view(at, false)).collect())
}
