use super::{
    admission::Reservation,
    apps_tools::authority,
    authority::ExecutionAccess,
    lunar_lesson, persistence,
    registry::{ActiveRun, AgentRegistry},
    tools::ToolContext,
};
use crate::{
    db::{State, now},
    error::{ApiError, Body, Result, only_fields},
    workspace::{Table, WorkspaceStore, access},
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use serde_json::{Value, json};
use std::sync::Arc;

pub(super) fn router() -> Router<State> {
    Router::new()
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/lunar-lessons/pending",
            get(list),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/lunar-lessons/{mid}/retry",
            post(retry),
        )
}

pub(super) async fn marker(
    store: &WorkspaceStore,
    lesson: &str,
    input: &str,
    medium: &str,
    code: &str,
) -> Result<()> {
    sqlx::query("INSERT INTO lunar_lesson_drafts(lesson,input_id,medium,created,bytes) VALUES(?,?,?,?,?) ON CONFLICT(lesson,medium) DO UPDATE SET created=excluded.created,bytes=excluded.bytes")
        .bind(lesson).bind(input).bind(medium).bind(now()).bind(code.as_bytes()).execute(&store.pool).await?;
    Ok(())
}

pub(super) async fn failure(
    store: &WorkspaceStore,
    lesson: &str,
    medium: &str,
) -> Result<Option<(String, i64)>> {
    Ok(sqlx::query_as(
        "SELECT CAST(bytes AS TEXT), created FROM lunar_lesson_drafts WHERE lesson=? AND medium=?",
    )
    .bind(lesson)
    .bind(medium)
    .fetch_optional(&store.pool)
    .await?)
}

pub(super) async fn perform(
    state: &State,
    access: &ExecutionAccess,
    store: &Arc<WorkspaceStore>,
    context: &ToolContext<'_>,
    args: &Value,
) -> Result<Value> {
    let error = match lunar_lesson::execute(state, access, store, context, args).await {
        Ok(output) => return Ok(output),
        Err(error) => error,
    };
    if error.code.starts_with("MEDIA_") || error.code.starts_with("LUNAR_") {
        authority(state, access, store, context)().await?;
        let input = context.input["id"].as_str().unwrap_or_default();
        let id = lunar_lesson::id(
            &context.active.conversation_id,
            &context.active.agent_id,
            input,
        );
        marker(store, &id, input, "error", error.code).await?;
    }
    Err(error)
}

fn unavailable() -> ApiError {
    ApiError::new(404, "没有可以继续的月相教学任务。").with_code("LUNAR_LESSON_NOT_FOUND")
}

// This also reads partial lessons created before retry metadata existed. The
// stored digest binds the receiving Bot, original message and conversation.
async fn pending(store: &WorkspaceStore, cid: &str, user: &str) -> Result<Vec<Value>> {
    let exists: bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='lunar_lesson_drafts')")
        .fetch_one(&store.pool).await?;
    if !exists {
        return Ok(Vec::new());
    }
    let Some(conversation) = store.get(Table::Conversations, cid).await? else {
        return Ok(Vec::new());
    };
    let Some(members) = conversation["agentIds"].as_array() else {
        return Ok(Vec::new());
    };
    let rows: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT d.lesson,d.input_id,MAX(CASE WHEN d.medium='error' THEN CAST(d.bytes AS TEXT) END)
         FROM lunar_lesson_drafts d JOIN messages m ON m.id=d.input_id
         WHERE json_extract(m.data,'$.conversationId')=? AND json_extract(m.data,'$.userId')=?
         AND json_extract(m.data,'$.role')='user' AND d.created>?
         GROUP BY d.lesson,d.input_id ORDER BY MAX(d.created) DESC",
    )
    .bind(cid)
    .bind(user)
    .bind(now() - 86_400_000)
    .fetch_all(&store.pool)
    .await?;
    Ok(rows.into_iter().filter_map(|(lesson,input,code)| {
        let agent=members.iter().filter_map(Value::as_str).find(|agent| lunar_lesson::id(cid,agent,&input)==lesson)?;
        Some(json!({"inputMessageId":input,"agentId":agent,"state":"retryable","code":code.as_deref().unwrap_or("LUNAR_LESSON_INCOMPLETE")}))
    }).collect())
}

async fn list(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require_conversation_execution(&state, &headers, &wid, &cid).await?;
    let store = grant.store(&state).await?;
    let mut items = pending(&store, &cid, &grant.user_id).await?;
    if let Some(run) = state.agent_runs.get(&AgentRegistry::key(&wid, &cid)).await {
        for item in &mut items {
            if item["inputMessageId"] == run.message_id && item["agentId"] == run.agent_id {
                item["state"] = json!("running");
            }
        }
    }
    grant.authorize(&state).await?;
    Ok(Json(json!({"items":items})))
}

async fn retry(
    Extract(state): Extract<State>,
    Path((wid, cid, mid)): Path<(String, String, String)>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<(StatusCode, Json<Value>)> {
    only_fields(&body, &["agentId"])?;
    let agent = body["agentId"]
        .as_str()
        .filter(|s| super::messages::opaque(s))
        .ok_or_else(unavailable)?;
    let grant = access::require_conversation_execution(&state, &headers, &wid, &cid).await?;
    let store = grant.store(&state).await?;
    let key = AgentRegistry::key(&wid, &cid);
    let admission = state.agent_runs.admission(&wid).await?;
    let _gate = state.agent_runs.queues.lock(&key).await;
    let input = store
        .get(Table::Messages, &mid)
        .await?
        .filter(|m| {
            m["conversationId"] == cid
                && m["userId"] == grant.user_id
                && m["role"] == "user"
                && lunar_lesson::requested(m)
        })
        .ok_or_else(unavailable)?;
    let chat = store
        .get(Table::Conversations, &cid)
        .await?
        .ok_or_else(unavailable)?;
    if !chat["agentIds"]
        .as_array()
        .is_some_and(|ids| ids.iter().any(|id| id == agent))
    {
        return Err(unavailable());
    }
    let mut receipt = json!({"inputMessageId":mid,"agentId":agent,"state":"running"});
    let id = lunar_lesson::id(&cid, agent, &mid);
    {
        let mut conn = store.pool.acquire().await?;
        let image =
            super::file_delivery::existing(&mut conn, &format!("delivery-{id}-image")).await?;
        let video =
            super::file_delivery::existing(&mut conn, &format!("delivery-{id}-video")).await?;
        if image.is_some() && video.is_some() {
            receipt["state"] = json!("delivered");
            return Ok((StatusCode::OK, Json(receipt)));
        }
        if image.is_some() || video.is_some() {
            return Err(ApiError::new(409, "有一份原交付已被移除，本次未重复生成。"));
        }
    }
    if !pending(&store, &cid, &grant.user_id)
        .await?
        .iter()
        .any(|item| item["inputMessageId"] == mid && item["agentId"] == agent)
    {
        return Err(unavailable());
    }
    if let Some(run) = state.agent_runs.get(&key).await {
        if run.message_id != mid || run.agent_id != agent {
            return Err(ApiError::new(409, "会话中已有任务正在进行。"));
        }
        receipt["runId"] = json!(run.run_id);
        return Ok((StatusCode::ACCEPTED, Json(receipt)));
    }
    let access = ExecutionAccess::User(grant);
    let reservation = Reservation::reserve_admitted(
        &state,
        &access,
        &cid,
        agent,
        &mid,
        "user",
        input["threadRootId"].as_str(),
        admission,
    )
    .await?;
    let run = &reservation.active.run_id;
    let mut tx = store.begin().await?;
    let mut original = WorkspaceStore::get_in(&mut tx, Table::Messages, &mid)
        .await?
        .ok_or_else(unavailable)?;
    original["delivery"]["state"] = json!("queued");
    original["delivery"]["runId"] = json!(run);
    if original.get("mentions").is_some() {
        let member = original["delivery"]["mentionTargets"]
            .as_array_mut()
            .and_then(|v| v.iter_mut().find(|v| v["agentId"] == agent))
            .ok_or_else(unavailable)?;
        member["state"] = json!("queued");
        member["runId"] = json!(run);
    }
    WorkspaceStore::put_in(&mut tx, Table::Messages, &original).await?;
    access.authorize(&state).await?;
    tx.commit().await?;
    store.emit("message", original.clone());
    receipt["runId"] = json!(run);
    // Ephemeral server continuation; the stored human message remains the original request.
    original["metadata"]["resumeLunarLesson"] = json!(true);
    reservation.launch(state, access, store, original);
    Ok((StatusCode::ACCEPTED, Json(receipt)))
}

pub(super) async fn resume(
    state: &State,
    access: &ExecutionAccess,
    store: &Arc<WorkspaceStore>,
    active: &Arc<ActiveRun>,
    input: &Value,
    result: &mut Value,
) -> Result<()> {
    persistence::begin_execution(state, access, store, input, result, active).await?;
    let context = ToolContext {
        active,
        input,
        catalog: &[],
        generation: active.admitted_generation,
        call_id: &active.run_id,
    };
    active.set_tool_activity(store, lunar_lesson::TOOL, context.generation);
    let completed = perform(state, access, store, &context, &json!({})).await;
    active.set_activity(store, None);
    completed?;
    result["status"] = json!("done");
    let en = crate::workspace::creation_preview::text_language(
        input["content"].as_str().unwrap_or_default(),
    ) == "en";
    result["content"] = json!(if en {
        "The checked lunar diagram and video are attached."
    } else {
        "月相图和短视频已检查并发到群里。"
    });
    Ok(())
}
