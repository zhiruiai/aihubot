use super::{LEASE_TTL, Lease, Phase, gone, protocol, stale};
use crate::{
    db::State,
    error::{ApiError, Body, Result, only_fields},
    password, sessions,
    workspace::access,
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State as Extract},
    http::{HeaderMap, header},
    response::{IntoResponse, Response},
    routing::post,
};
use serde_json::{Value, json};
use std::{collections::HashMap, time::Instant};

pub(crate) fn router() -> Router<State> {
    Router::new()
        .route("/api/account/device-folder/{step}", post(dispatch))
        .layer(DefaultBodyLimit::max(512 * 1024))
}

fn connection<'a>(
    leases: &'a mut HashMap<String, Lease>,
    user: &str,
    session: &str,
    token: &str,
) -> Result<&'a mut Lease> {
    leases
        .get_mut(user)
        .filter(|lease| {
            lease.actor.session_id == session
                && lease.token == token
                && lease.seen.elapsed() < LEASE_TTL
        })
        .ok_or_else(gone)
}

async fn dispatch(
    Extract(state): Extract<State>,
    Path(step): Path<String>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Response> {
    if state.is_closing() || state.config.local_desktop.is_some() {
        return Err(ApiError::new(409, "请连接共享服务后使用客户端资料夹。"));
    }
    let value = if step == "connect" {
        only_fields(&body, &["workspaceId"])?;
        let wid = body["workspaceId"].as_str().unwrap_or("");
        let actor = access::require(&state, &headers, wid, true, true).await?;
        if actor.kind != "personal" {
            return Err(ApiError::new(403, "请在本人的个人空间连接客户端资料夹。"));
        }
        let mut leases = state.device_folders.lock();
        leases.retain(|_, lease| lease.seen.elapsed() < LEASE_TTL);
        if leases.contains_key(&actor.user_id) {
            return Err(ApiError::new(409, "请先断开当前账户已连接的客户端资料夹。")
                .with_code("DEVICE_FOLDER_IN_USE"));
        }
        let token = password::token();
        leases.insert(
            actor.user_id.clone(),
            Lease {
                actor,
                token: token.clone(),
                seen: Instant::now(),
                task: None,
            },
        );
        json!({"connectionId":token})
    } else {
        let fields: &[&str] = match step.as_str() {
            "poll" | "disconnect" => &["connectionId"],
            "start" => &["connectionId", "id"],
            "complete" => &["connectionId", "id", "status", "result"],
            _ => return Err(ApiError::new(404, "资料夹接口不存在。")),
        };
        only_fields(&body, fields)?;
        let identity = sessions::require(
            &mut *state.pool.acquire().await?,
            &state,
            &headers,
            "account",
        )
        .await?;
        let user = &identity.user.id;
        let session = &identity.session_id;
        if headers
            .get("x-openbot-expected-user")
            .and_then(|v| v.to_str().ok())
            != Some(user)
        {
            return Err(ApiError::new(403, "请确认当前账户后重试。"));
        }
        let token = body["connectionId"]
            .as_str()
            .filter(|s| password::valid_token(s))
            .ok_or_else(gone)?;
        let actor = {
            let mut leases = state.device_folders.lock();
            connection(&mut leases, user, session, token)?.actor.clone()
        };
        actor.authorize(&state).await?;
        if step == "disconnect" {
            let mut leases = state.device_folders.lock();
            connection(&mut leases, user, session, token)?;
            leases.remove(user);
            json!({"ok":true})
        } else {
            advance(&state, user, session, token, &step, &body).await?
        }
    };
    Ok(([(header::CACHE_CONTROL, "private, no-store")], Json(value)).into_response())
}

async fn advance(
    state: &State,
    user: &str,
    session: &str,
    token: &str,
    step: &str,
    body: &Value,
) -> Result<Value> {
    // Check the trusted group request again before releasing any task content,
    // issuing the one-use start, or accepting the device receipt.
    let (id, authorize) = {
        let mut leases = state.device_folders.lock();
        let lease = connection(&mut leases, user, session, token)?;
        lease.seen = Instant::now();
        if step == "poll"
            && !lease
                .task
                .as_ref()
                .is_some_and(|t| t.phase == Phase::Queued)
        {
            return Ok(json!({"task":null}));
        }
        let task = lease.task.as_ref().ok_or_else(stale)?;
        let id = task.envelope["id"].as_str().ok_or_else(stale)?;
        if step != "poll" && body["id"] != id {
            return Err(stale());
        }
        (id.to_owned(), task.authorize.clone())
    };
    let authorized = authorize().await;
    let mut leases = state.device_folders.lock();
    let lease = connection(&mut leases, user, session, token)?;
    let task = lease
        .task
        .as_mut()
        .filter(|t| t.envelope["id"] == id)
        .ok_or_else(stale)?;
    if let Err(error) = authorized {
        let task = lease.task.take().unwrap();
        let _ = task.receipt.send(Err(error));
        return if step == "poll" {
            Ok(json!({"task":null}))
        } else {
            Err(stale())
        };
    }
    match (step, task.phase) {
        ("poll", Phase::Queued) => {
            task.phase = Phase::Delivered;
            Ok(json!({"task":task.envelope}))
        }
        ("poll", _) => Ok(json!({"task":null})),
        ("start", Phase::Delivered) => {
            task.phase = Phase::Started;
            Ok(json!({"ok":true}))
        }
        ("complete", Phase::Started) | ("complete", Phase::Delivered)
            if task.phase == Phase::Started || body["status"] != "done" =>
        {
            let receipt = protocol::receipt(&task.envelope, body)?;
            let task = lease.task.take().unwrap();
            task.receipt.send(receipt).map_err(|_| stale())?;
            Ok(json!({"ok":true}))
        }
        _ => Err(stale()),
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/computer/device_folder_lifecycle.rs"]
mod lifecycle_tests;
