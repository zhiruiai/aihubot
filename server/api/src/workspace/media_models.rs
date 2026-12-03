use super::{Table, WorkspaceStore, access, model};
use crate::{
    db::State,
    error::{ApiError, Body, Result, only_fields, text},
};
use axum::{
    Json,
    extract::{Path, State as Extract},
    http::HeaderMap,
};
use serde_json::{Value, json};
use sqlx::SqliteConnection;

const KEY: &str = "media-models";
const KINDS: [&str; 2] = ["image", "video"];

const PUBLIC_PROTOCOL: &str = "huggingface-space";

pub(super) fn public_models() -> Value {
    json!({"image":"Tongyi-MAI/Z-Image-Turbo","video":"Lightricks/ltx-video-distilled"})
}

pub(super) async fn read(conn: &mut SqliteConnection) -> Result<Value> {
    let saved = WorkspaceStore::get_in(conn, Table::Settings, KEY)
        .await?
        .unwrap_or_default();
    Ok(json!({"image": saved["image"], "video": saved["video"]}))
}

/// Only the routes are read when advertising tools. Credentials are resolved at execution time.
pub async fn media_enabled(store: &WorkspaceStore) -> Result<(bool, bool)> {
    let routes = read(&mut *store.pool.acquire().await?).await?;
    Ok((routes["image"].is_object(), routes["video"].is_object()))
}

fn media_endpoint(profile: &Value) -> Result<&str> {
    match (
        profile["provider"].as_str(),
        profile["baseUrl"].as_str().unwrap_or(""),
    ) {
        (Some("openai"), "") => Ok("https://api.openai.com/v1"),
        (Some("xai"), "") => Ok("https://api.x.ai/v1"),
        (Some("kilo-free"), _) | (_, "") => Err(ApiError::bad(
            "请选择支持媒体生成的服务，并填写兼容的 API 地址。",
        )),
        (_, url) => Ok(url),
    }
}

/// Server-only snapshot of a media route and its endpoint-bound credential.
pub async fn media_profile(store: &WorkspaceStore, kind: &str) -> Result<Option<Value>> {
    if !KINDS.contains(&kind) {
        return Err(ApiError::bad("未知的媒体类型。"));
    }
    let _credentials = store.credential_lock.lock().await;
    let mut tx = store.pool.begin().await?;
    let routes = read(&mut tx).await?;
    if routes[kind]["protocol"] == PUBLIC_PROTOCOL {
        // Public demos never inherit the chat model's host or the workspace's credentials.
        return Ok(Some(
            json!({"protocol":PUBLIC_PROTOCOL,"model":public_models()[kind]}),
        ));
    }
    let Some(id) = routes[kind]["profileId"].as_str() else {
        return Ok(None);
    };
    let profile = model::runtime_profile_config_in(store, &mut tx, id).await?;
    let endpoint = media_endpoint(&profile)?;
    if profile["configured"] != true {
        return Err(ApiError::new(409, "请先完成媒体模型的服务配置。"));
    }
    let result = json!({"model":routes[kind]["model"],"protocol":routes[kind]["protocol"],"apiKey":profile["apiKey"],"baseUrl":endpoint});
    tx.commit().await?;
    Ok(Some(result))
}

pub(super) async fn ensure_unassigned(conn: &mut SqliteConnection, profile_id: &str) -> Result<()> {
    let routes = read(conn).await?;
    if KINDS
        .iter()
        .any(|kind| routes[kind]["profileId"] == profile_id)
    {
        return Err(
            ApiError::new(409, "此配置用于媒体生成，请先更换图片或视频生成服务。")
                .with_code("MODEL_PROFILE_IN_USE"),
        );
    }
    Ok(())
}

pub async fn get(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, true, false).await?;
    let store = grant.store(&state).await?;
    let routes = read(&mut *store.pool.acquire().await?).await?;
    grant.authorize(&state).await?;
    Ok(Json(routes))
}

pub async fn put(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, true, true).await?;
    only_fields(&body, &KINDS)?;
    let store = grant.store(&state).await?;
    let _credentials = store.credential_lock.lock().await;
    let mut tx = store.begin().await?;
    super::mutations::assert_idle(&state, &mut tx, &wid).await?;
    let mut routes = read(&mut tx).await?;
    for kind in KINDS {
        let Some(value) = body.get(kind) else {
            continue;
        };
        if value.is_null() {
            routes[kind] = Value::Null;
            continue;
        }
        if value["protocol"] == PUBLIC_PROTOCOL {
            only_fields(value, &["protocol", "model"])?;
            let fixed = &public_models()[kind];
            if value.get("model").is_some_and(|selected| selected != fixed) {
                return Err(ApiError::bad("公开演示仅支持此媒体类型指定的模型。"));
            }
            routes[kind] = json!({"protocol":PUBLIC_PROTOCOL,"model":fixed});
            continue;
        }
        only_fields(value, &["profileId", "model", "protocol"])?;
        let id = text(&value["profileId"], "服务配置", 36)?;
        let model_id = text(&value["model"], "模型标识", 200)?;
        if uuid::Uuid::parse_str(&id).is_err() || model_id.chars().any(char::is_control) {
            return Err(ApiError::bad("媒体模型配置无效。"));
        }
        let profile = model::public(&store, &mut tx, &id).await?;
        if profile["configured"] != true {
            return Err(ApiError::bad("请先完成媒体模型的服务配置。"));
        }
        media_endpoint(&profile)?;
        let protocol = match value.get("protocol") {
            Some(protocol) if protocol == "openai" || protocol == "xai" => {
                protocol.as_str().unwrap()
            }
            Some(_) => return Err(ApiError::bad("媒体生成协议无效。")),
            None if profile["provider"] == "xai" => "xai",
            None => "openai",
        };
        routes[kind] = json!({"profileId":id,"model":model_id,"protocol":protocol});
    }
    let mut saved = routes.clone();
    saved["id"] = json!(KEY);
    WorkspaceStore::put_in(&mut tx, Table::Settings, &saved).await?;
    grant.authorize(&state).await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok(Json(routes))
}
