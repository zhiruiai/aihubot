use super::{Table, WorkspaceStore, access, collaboration::member_bots};
use crate::{
    db::{State, now},
    error::{ApiError, Result},
};
use axum::{
    body::to_bytes,
    extract::{Path, Request, State as Extract},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{Row, SqliteConnection};
use std::collections::{HashMap, HashSet};

pub async fn initialize(conn: &mut SqliteConnection) -> Result<()> {
    sqlx::query("CREATE TABLE IF NOT EXISTS avatar_assets(id TEXT PRIMARY KEY,data TEXT NOT NULL,bytes BLOB NOT NULL,published INTEGER NOT NULL DEFAULT 0 CHECK(published IN(0,1)))").execute(&mut *conn).await?;
    sqlx::query("CREATE TABLE IF NOT EXISTS avatar_sources(id TEXT PRIMARY KEY,expires_at INTEGER NOT NULL,data TEXT NOT NULL,original BLOB NOT NULL,preview BLOB NOT NULL)").execute(conn).await?;
    Ok(())
}
fn valid(id: &str) -> Result<()> {
    uuid::Uuid::parse_str(id).map_err(|_| ApiError::bad("头像标识无效。"))?;
    Ok(())
}
pub async fn publish(conn: &mut SqliteConnection, value: &Value) -> Result<()> {
    if value.is_null() {
        return Ok(());
    }
    let id = value
        .as_str()
        .ok_or_else(|| ApiError::bad("头像标识无效。"))?;
    valid(id)?;
    let affected = sqlx::query("UPDATE avatar_assets SET published=1 WHERE id=?")
        .bind(id)
        .execute(conn)
        .await?
        .rows_affected();
    if affected != 1 {
        return Err(ApiError::new(409, "头像不存在或不属于当前空间。"));
    }
    Ok(())
}
fn image(bytes: Vec<u8>, maximum: usize) -> Result<Response> {
    if bytes.len() > maximum
        || bytes.len() < 12
        || &bytes[..4] != b"RIFF"
        || &bytes[8..12] != b"WEBP"
    {
        return Err(ApiError::new(409, "头像资产不可用。"));
    }
    Ok((
        [
            (header::CONTENT_TYPE, "image/webp"),
            (header::CACHE_CONTROL, "private, no-store"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (
                header::HeaderName::from_static("cross-origin-resource-policy"),
                "same-origin",
            ),
        ],
        bytes,
    )
        .into_response())
}
pub async fn get(
    Extract(state): Extract<State>,
    Path((wid, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let grant = access::require(
        &state,
        &headers,
        &wid,
        false,
        headers.contains_key("x-openbot-expected-user"),
    )
    .await?;
    valid(&id)?;
    let store = grant.store(&state).await?;
    let row = sqlx::query("SELECT bytes,published FROM avatar_assets WHERE id=?")
        .bind(id)
        .fetch_optional(&store.pool)
        .await?
        .ok_or_else(|| ApiError::new(404, "头像不存在。"))?;
    if row.get::<i64, _>("published") != 1 {
        grant.authorize_owner(&state).await?;
    }
    grant.authorize(&state).await?;
    image(row.get("bytes"), 512 * 1024)
}
pub async fn source(
    Extract(state): Extract<State>,
    Path((wid, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let grant = access::require(&state, &headers, &wid, true, true).await?;
    valid(&id)?;
    let store = grant.store(&state).await?;
    let row = sqlx::query("SELECT preview FROM avatar_sources WHERE id=? AND expires_at>?")
        .bind(id)
        .bind(now())
        .fetch_optional(&store.pool)
        .await?
        .ok_or_else(|| ApiError::new(404, "头像原图已过期或不存在。"))?;
    grant.authorize(&state).await?;
    image(row.get("preview"), 2 * 1024 * 1024)
}
pub async fn drop_source(
    Extract(state): Extract<State>,
    Path((wid, id)): Path<(String, String)>,
    headers: HeaderMap,
    request: Request,
) -> Result<StatusCode> {
    let grant = access::require(&state, &headers, &wid, true, true).await?;
    valid(&id)?;
    let bytes = to_bytes(request.into_body(), 1024)
        .await
        .map_err(|_| ApiError::bad("删除头像原图不接受额外内容。"))?;
    if !bytes.is_empty()
        && serde_json::from_slice::<Value>(&bytes).ok() != Some(serde_json::json!({}))
    {
        return Err(ApiError::bad("删除头像原图不接受额外内容。"));
    }
    let store = grant.store(&state).await?;
    let mut tx = store.begin().await?;
    sqlx::query("DELETE FROM avatar_sources WHERE id=?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    grant.authorize(&state).await?;
    tx.commit().await?;
    grant.authorize(&state).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn unavailable_image() -> ApiError {
    ApiError::new(404, "头像不存在。")
}

// Relay the current published WebP, never a client-supplied asset or source workspace.
pub(crate) async fn room_bot(
    Extract(state): Extract<State>,
    Path((wid, cid, id)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let grant = access::require_conversation(&state, &headers, &wid, &cid, false).await?;
    let host = grant.store(&state).await?;
    let in_room = || {
        sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM conversations c,json_each(c.data,'$.agentIds') m
        WHERE c.id=? AND json_extract(c.data,'$.isGroup')=1
        AND json_extract(c.data,'$.isHumanDirect') IS NOT 1 AND m.value=?)",
        )
        .bind(&cid)
        .bind(&id)
        .fetch_one(&host.pool)
    };
    if !in_room().await? {
        return Err(unavailable_image());
    }
    let host_bot = host
        .get(Table::Agents, &id)
        .await?
        .ok_or_else(unavailable_image)?;
    if host_bot.get("sharedBot").is_some() {
        let (_, bytes) = crate::shared_bots::room_avatar(&state, &host, &grant.user_id, &id, true)
            .await?
            .ok_or_else(unavailable_image)?;
        if !in_room().await? {
            return Err(unavailable_image());
        }
        grant.authorize(&state).await?;
        return image(bytes.ok_or_else(unavailable_image)?, 512 * 1024);
    }
    let (source, bot) = if host_bot.get("groupMemberBot").is_some() {
        member_bots::active_source(&state, &host, &cid, &host_bot).await?
    } else {
        (host.clone(), host_bot.clone())
    };
    let bytes: Vec<u8> = sqlx::query_scalar(
        "SELECT a.bytes FROM agents b JOIN avatar_assets a ON a.id=json_extract(b.data,'$.avatarImageId')
        WHERE b.id=? AND a.published=1",
    ).bind(bot["id"].as_str().ok_or_else(unavailable_image)?)
        .fetch_optional(&source.pool).await?.ok_or_else(unavailable_image)?;
    if host_bot.get("groupMemberBot").is_some() {
        member_bots::require_active(&state, &host, &cid, &host_bot).await?;
    } else if !in_room().await? {
        return Err(unavailable_image());
    }
    grant.authorize(&state).await?;
    image(bytes, 512 * 1024)
}

pub(super) fn project_room_image(target: &mut Value, cid: &str, id: &str, asset: &str) {
    let digest = Sha256::digest(format!("{cid}/{id}/{asset}").as_bytes());
    target["id"] = json!(id);
    target["hasAvatarImage"] = json!(true);
    target["avatarRevision"] = json!(hex::encode(&digest[..8]));
}

pub(super) async fn published_id(store: &WorkspaceStore, bot: &Value) -> Result<Option<String>> {
    let Some(asset) = bot["avatarImageId"].as_str() else {
        return Ok(None);
    };
    Ok(
        sqlx::query_scalar("SELECT id FROM avatar_assets WHERE id=? AND published=1")
            .bind(asset)
            .fetch_optional(&store.pool)
            .await?,
    )
}

pub(super) async fn shared_image_id(
    state: &State,
    host: &WorkspaceStore,
    user: &str,
    alias: &str,
) -> Result<Option<String>> {
    match crate::shared_bots::room_avatar(state, host, user, alias, false).await {
        Ok(image) => Ok(image.map(|(id, _)| id)),
        Err(error) if error.code == "SHARED_BOT_UNAVAILABLE" => Ok(None),
        Err(error) => Err(error),
    }
}

// The same authorized source profile supplies both the picture and the active
// member identity. Historical profiles remain available to render old messages.
pub(super) async fn project_member_profiles(
    state: &State,
    store: &WorkspaceStore,
    headers: &HeaderMap,
    readable_rooms: &HashSet<&str>,
    data: &mut Value,
) -> Result<HashMap<String, HashSet<String>>> {
    let mut active: HashMap<String, HashSet<String>> = HashMap::new();
    for agent in data["agents"].as_array_mut().into_iter().flatten() {
        let (Some(cid), Some(id)) = (agent["groupMemberBot"].as_str(), agent["id"].as_str()) else {
            continue;
        };
        if !readable_rooms.contains(cid) {
            continue;
        }
        let grant =
            match access::require_conversation(state, headers, &store.workspace_id, cid, false)
                .await
            {
                Ok(grant) => grant,
                Err(error) if error.status == StatusCode::FORBIDDEN => continue,
                Err(error) => return Err(error),
            };
        let (source, bot) = match member_bots::active_source(state, store, cid, agent).await {
            Ok(source) => source,
            Err(error) if error.code == "GROUP_BOT_UNAVAILABLE" => continue,
            Err(error) => return Err(error),
        };
        let (cid, id) = (cid.to_owned(), id.to_owned());
        grant.authorize(state).await?;
        super::profiles::refresh_room_appearance(&bot, agent);
        if let Some(asset) = published_id(&source, &bot).await? {
            project_room_image(agent, &cid, &id, &asset);
        }
        active.entry(cid).or_default().insert(id);
    }
    Ok(active)
}
