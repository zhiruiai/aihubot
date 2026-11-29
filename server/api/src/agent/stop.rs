use super::{messages, registry::AgentRegistry, threads};
use crate::{
    db::State,
    error::{ApiError, Result},
    workspace::access,
};
use axum::{
    Json,
    extract::{Path, Query, State as Extract},
    http::HeaderMap,
};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StopQuery {
    thread_root_id: Option<String>,
    scope: Option<String>,
}

pub(super) async fn stop(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    Query(query): Query<StopQuery>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require_conversation(&state, &headers, &wid, &cid, true).await?;
    let scope = match (query.thread_root_id.as_deref(), query.scope.as_deref()) {
        (None, None) => None,
        (None, Some("main")) => Some(None),
        (Some(id), None) if messages::opaque(id) => Some(Some(id)),
        _ => return Err(ApiError::bad("请选择有效的任务范围。")),
    };
    let key = AgentRegistry::key(&wid, &cid);
    let _gate = state.agent_runs.queues.lock(&key).await;
    let store = grant.store(&state).await?;
    let mut cancel_user_queue = true;
    if let Some(active) = state.agent_runs.get(&key).await {
        cancel_user_queue = active.kind != "memory_import";
        if active.user_id != grant.user_id {
            return Err(ApiError::new(403, "只能停止自己发起的任务。"));
        }
        if scope.is_some_and(|scope| scope != active.thread_root_id.as_deref()) {
            return Err(threads::unavailable());
        }
        active
            .cancelled
            .store(true, std::sync::atomic::Ordering::Release);
        active
            .generation
            .fetch_add(1, std::sync::atomic::Ordering::AcqRel);
        let abort = active
            .commands
            .send(json!({"type":"abort","runId":active.run_id}))
            .await;
        if abort.is_err() && active.family.mentioned_agents.get().is_none() {
            return Err(ApiError::new(409, "任务已经结束。"));
        }
    }
    if cancel_user_queue {
        state
            .agent_runs
            .queues
            .cancel_actor(
                &key,
                &grant.user_id,
                scope,
                true,
                &store,
                "发起者已取消等待中的消息。",
            )
            .await?;
    }
    Ok(Json(json!({"ok":true})))
}
