use super::{
    Table, WorkspaceStore, access, collaboration,
    file_storage::{Directory, SHARE_LIMIT},
    files, website_projects,
};
use crate::{
    db::{State, iso, now},
    error::{ApiError, Result},
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::Path as FilePath;
use uuid::Uuid;

const TARGET_LIMIT: usize = 200;

pub(super) fn router() -> Router<State> {
    Router::new()
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/shares",
            post(share),
        )
        .route(
            "/api/workspaces/{wid}/conversations/{cid}/share-targets",
            get(targets),
        )
}

#[derive(Deserialize, Copy, Clone)]
#[serde(rename_all = "lowercase")]
enum Kind {
    File,
    Website,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Self::File => "file",
            Self::Website => "website",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Share {
    kind: Kind,
    id: String,
    target_workspace_id: String,
    target_conversation_id: String,
    request_id: Option<String>,
}

struct Snapshot {
    name: String,
    origin_name: String,
    mime: Value,
    bytes: Vec<u8>,
}

fn kind(chat: &Value) -> Option<&'static str> {
    if chat["isHumanDirect"] == true {
        Some("direct")
    } else if chat["isGroup"] == true {
        Some("group")
    } else {
        None
    }
}

fn missing_target() -> ApiError {
    ApiError::new(404, "目标会话不可用。")
}

async fn share(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
    Json(input): Json<Share>,
) -> Result<(StatusCode, Json<Value>)> {
    if input.id.is_empty() || input.id.len() > 160 {
        return Err(ApiError::bad("作品版本标识无效。"));
    }
    if input.target_workspace_id == wid && input.target_conversation_id == cid {
        return Err(ApiError::bad("请选择另一个会话。"));
    }
    let origin = access::require_conversation(&state, &headers, &wid, &cid, true).await?;
    let recipient = access::require_conversation(
        &state,
        &headers,
        &input.target_workspace_id,
        &input.target_conversation_id,
        true,
    )
    .await?;
    let origin_store = origin.store(&state).await?;
    let target_store = recipient.store(&state).await?;
    let id = match input.request_id.as_deref() {
        Some(raw) => {
            let request_id =
                Uuid::parse_str(raw).map_err(|_| ApiError::bad("分享请求标识无效。"))?;
            let key = json!([
                origin.user_id,
                wid,
                cid,
                input.kind.label(),
                input.id,
                input.target_workspace_id,
                input.target_conversation_id,
                request_id.to_string()
            ]);
            let checksum = Sha256::digest(key.to_string().as_bytes());
            Uuid::from_bytes(checksum[..16].try_into().expect("SHA-256 has 32 bytes"))
        }
        None => Uuid::new_v4(),
    }
    .to_string();
    let message_id = format!("share-{id}");
    let mut tx = target_store.begin().await?;
    let mut target_chat =
        WorkspaceStore::get_in(&mut tx, Table::Conversations, &input.target_conversation_id)
            .await?
            .filter(|chat| kind(chat).is_some())
            .ok_or_else(missing_target)?;
    if let Some(message) = WorkspaceStore::get_in(&mut tx, Table::Messages, &message_id).await? {
        origin.authorize(&state).await?;
        recipient.authorize(&state).await?;
        return Ok((StatusCode::OK, Json(message)));
    }
    let snapshot = snapshot(&origin_store, &cid, input.kind, &input.id).await?;
    origin.authorize(&state).await?;
    recipient.authorize(&state).await?;
    let stamp = iso(now());
    let checksum = hex::encode(Sha256::digest(&snapshot.bytes));
    let target_path = Directory::open(&target_store.directory, true)?.conversation_shares(true)?;
    let uploaded = target_path.upload_share(&id, &snapshot.bytes)?;
    let file = json!({
        "id": id, "name": format!(".openbot-shares/{id}"), "downloadName": snapshot.name,
        "type": snapshot.mime,
        "size": snapshot.bytes.len(), "createdAt": stamp, "conversationId": target_chat["id"],
        "source": {"kind": "conversation_share", "sha256": checksum},
    });
    let message = json!({
        "id": message_id, "conversationId": target_chat["id"], "role": "user", "kind": "file",
        "userId": recipient.user_id, "content": snapshot.name, "createdAt": stamp,
        "metadata": {
            "fileId": id, "name": snapshot.name, "size": snapshot.bytes.len(), "sha256": checksum,
            "author": {"id": recipient.user_id, "name": recipient.user_name, "kind": "user"},
            "sharedDelivery": {"kind": input.kind.label(), "sourceName": snapshot.origin_name},
        },
    });
    WorkspaceStore::put_in(&mut tx, Table::Files, &file).await?;
    WorkspaceStore::put_in(&mut tx, Table::Messages, &message).await?;
    target_chat["updatedAt"] = json!(stamp);
    WorkspaceStore::put_in(&mut tx, Table::Conversations, &target_chat).await?;
    origin.authorize(&state).await?;
    recipient.authorize(&state).await?;
    tx.commit().await?;
    uploaded.commit();
    target_store.emit("message", message.clone());
    target_store.emit("update", json!({}));
    Ok((StatusCode::CREATED, Json(message)))
}

async fn snapshot(store: &WorkspaceStore, cid: &str, kind: Kind, id: &str) -> Result<Snapshot> {
    let mut conn = store.pool.acquire().await?;
    let (receipt, file) = match kind {
        Kind::Website => {
            website_projects::require_delivery(&mut conn, cid, id).await?;
            let (title, bytes) = website_projects::archive_snapshot(&mut conn, id).await?;
            return Ok(Snapshot {
                name: format!("website-{}.zip", &id[..12]),
                origin_name: title,
                mime: json!("application/zip"),
                bytes,
            });
        }
        Kind::File => files::conversation_file(&mut conn, cid, id).await?,
    };
    drop(conn);
    let name = receipt["metadata"]["name"]
        .as_str()
        .or(file["downloadName"].as_str())
        .or(file["name"].as_str())
        .and_then(|name| FilePath::new(name).file_name()?.to_str())
        .filter(|name| !name.chars().any(char::is_control) && !name.contains('\\'))
        .ok_or_else(|| ApiError::new(409, "文件名称无效。"))?
        .to_owned();
    let mut reader = files::registered_reader(store, &file)?;
    let max = if file["source"]["kind"] == "conversation_share" {
        SHARE_LIMIT as u64
    } else {
        10 * 1024 * 1024
    };
    if reader.len() > max {
        return Err(ApiError::new(413, "分享文件过大。"));
    }
    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>> {
        let mut bytes = Vec::with_capacity(reader.len() as usize);
        while let Some(chunk) = reader.next()? {
            bytes.extend(chunk);
        }
        Ok(bytes)
    })
    .await
    .map_err(|_| ApiError::new(409, "无法读取文件版本。"))??;
    let expected = files::attachment_digest(&receipt, &file);
    if expected.is_some_and(|expected| hex::encode(Sha256::digest(&bytes)) != expected) {
        return Err(ApiError::new(409, "文件内容已变化，无法分享此版本。"));
    }
    Ok(Snapshot {
        origin_name: name.clone(),
        name,
        mime: file["type"].clone(),
        bytes,
    })
}

async fn targets(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let origin = access::require_conversation(&state, &headers, &wid, &cid, true).await?;
    let mut conn = state.pool.acquire().await?;
    let workspaces: Vec<String> = sqlx::query_scalar(
        "SELECT w.id FROM workspaces w JOIN memberships m ON m.workspace_id=w.id
         WHERE m.user_id=? AND w.status='active' ORDER BY (w.id=?) DESC,w.id LIMIT 30",
    )
    .bind(&origin.user_id)
    .bind(&wid)
    .fetch_all(&mut *conn)
    .await?;
    let guest_groups: Vec<(String, String)> = sqlx::query_as(
        "SELECT p.workspace_id,p.conversation_id FROM collaboration_people p
         JOIN workspaces w ON w.id=p.workspace_id
         WHERE p.user_id=? AND w.status='active'
         AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=p.user_id AND m.workspace_id=p.workspace_id)
         ORDER BY p.joined_at DESC LIMIT 200",
    )
    .bind(&origin.user_id)
    .fetch_all(&mut *conn)
    .await?;
    drop(conn);

    let mut result = Vec::new();
    for (workspace, conversation) in guest_groups {
        if result.len() == TARGET_LIMIT {
            break;
        }
        if workspace == wid && conversation == cid {
            continue;
        }
        let Ok(grant) =
            access::require_conversation(&state, &headers, &workspace, &conversation, true).await
        else {
            continue;
        };
        let store = grant.store(&state).await?;
        if let Some(chat) = store.get(Table::Conversations, &conversation).await? {
            if let Some(entry) = target(&state, &workspace, &origin.user_id, &chat).await? {
                if grant.authorize(&state).await.is_ok() {
                    result.push(entry);
                }
            }
        }
    }
    for workspace in workspaces {
        if result.len() == TARGET_LIMIT {
            break;
        }
        let Ok(grant) = access::require(&state, &headers, &workspace, false, true).await else {
            continue;
        };
        let store = grant.store(&state).await?;
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT data FROM conversations WHERE (json_extract(data,'$.isGroup')=1 OR json_extract(data,'$.isHumanDirect')=1)
             AND (id != ? OR ? != ?) ORDER BY json_extract(data,'$.updatedAt') DESC LIMIT ?",
        )
        .bind(&cid)
        .bind(&workspace)
        .bind(&wid)
        .bind((TARGET_LIMIT - result.len()) as i64)
        .fetch_all(&store.pool)
        .await?;
        for row in rows {
            let Ok(chat) = serde_json::from_str::<Value>(&row) else {
                continue;
            };
            let Some(conversation) = chat["id"].as_str() else {
                continue;
            };
            if access::require_conversation(&state, &headers, &workspace, conversation, true)
                .await
                .is_err()
            {
                continue;
            }
            if let Some(entry) = target(&state, &workspace, &origin.user_id, &chat).await? {
                result.push(entry);
            }
        }
    }
    origin.authorize(&state).await?;
    Ok(Json(json!({"targets": result})))
}

async fn target(
    state: &State,
    workspace: &str,
    viewer: &str,
    chat: &Value,
) -> Result<Option<Value>> {
    let Some(kind) = kind(chat) else {
        return Ok(None);
    };
    let title = collaboration::title_for(state, chat, workspace, viewer).await?;
    Ok(Some(json!({
        "workspaceId": workspace,
        "conversationId": chat["id"],
        "title": title,
        "kind": kind,
    })))
}
