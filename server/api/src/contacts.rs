use crate::{
    db::State,
    error::{ApiError, Body, Result, only_fields},
    sessions,
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::HeaderMap,
    routing::{delete, get},
};
use serde::Serialize;
use serde_json::Value;
use sqlx::{FromRow, SqliteConnection};

#[derive(FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
struct Contact {
    #[serde(skip_serializing_if = "Option::is_none")]
    avatar_version: Option<String>,
    user_id: String,
    name: String,
}

#[derive(Serialize)]
struct Directory {
    enabled: bool,
    contacts: Vec<Contact>,
}

pub fn router() -> Router<State> {
    Router::new()
        .route("/api/account/contacts", get(list).patch(settings).post(add))
        .route("/api/account/contacts/{user}", delete(remove))
        .route(
            "/api/account/contacts/{user}/direct",
            axum::routing::post(direct),
        )
}

async fn account(
    conn: &mut SqliteConnection,
    state: &State,
    headers: &HeaderMap,
) -> Result<String> {
    let identity = sessions::require(conn, state, headers, "account").await?;
    if headers
        .get("x-openbot-expected-user")
        .and_then(|v| v.to_str().ok())
        != Some(identity.user.id.as_str())
    {
        return Err(ApiError::new(403, "请确认当前账户后重试。"));
    }
    Ok(identity.user.id)
}

async fn enabled(conn: &mut SqliteConnection, user: &str) -> Result<bool> {
    Ok(
        sqlx::query_scalar::<_, bool>("SELECT enabled FROM contact_preferences WHERE user_id=?")
            .bind(user)
            .fetch_optional(conn)
            .await?
            .unwrap_or(false),
    )
}

async fn directory(conn: &mut SqliteConnection, user: &str) -> Result<Directory> {
    let enabled = enabled(conn, user).await?;
    let contacts = if enabled {
        sqlx::query_as::<_, Contact>(
            "SELECT u.id AS user_id,u.name,a.version AS avatar_version FROM user_contacts c JOIN users u ON u.id=c.contact_id LEFT JOIN user_avatars a ON a.user_id=u.id \
             WHERE c.owner_id=? AND u.status='active' ORDER BY u.name COLLATE NOCASE,u.id",
        )
        .bind(user)
        .fetch_all(conn)
        .await?
    } else {
        Vec::new()
    };
    Ok(Directory { enabled, contacts })
}

async fn list(Extract(state): Extract<State>, headers: HeaderMap) -> Result<Json<Directory>> {
    let mut tx = state.pool.begin().await?;
    let user = account(&mut tx, &state, &headers).await?;
    Ok(Json(directory(&mut tx, &user).await?))
}

async fn settings(
    Extract(state): Extract<State>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Json<Directory>> {
    only_fields(&body, &["enabled"])?;
    let enabled = body["enabled"]
        .as_bool()
        .ok_or_else(|| ApiError::bad("通讯录设置无效。"))?;
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let user = account(&mut tx, &state, &headers).await?;
    sqlx::query(
        "INSERT INTO contact_preferences(user_id,enabled) VALUES(?,?) \
         ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled",
    )
    .bind(&user)
    .bind(enabled)
    .execute(&mut *tx)
    .await?;
    let value = directory(&mut tx, &user).await?;
    tx.commit().await?;
    Ok(Json(value))
}

fn uuid(value: &Value) -> Result<String> {
    value
        .as_str()
        .and_then(|value| uuid::Uuid::parse_str(value).ok())
        .map(|id| id.to_string())
        .ok_or_else(|| ApiError::bad("联系人或群聊标识无效。"))
}

async fn add(
    Extract(state): Extract<State>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Json<Directory>> {
    only_fields(&body, &["workspaceId", "conversationId", "userId"])?;
    let workspace = uuid(&body["workspaceId"])?;
    let conversation = uuid(&body["conversationId"])?;
    let contact = uuid(&body["userId"])?;
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let user = account(&mut tx, &state, &headers).await?;
    if !enabled(&mut tx, &user).await? {
        return Err(ApiError::new(409, "请先开启通讯录。"));
    }
    let shares_group = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM collaboration_people own JOIN collaboration_people peer \
         USING(workspace_id,conversation_id) JOIN workspaces w ON w.id=own.workspace_id \
         JOIN users u ON u.id=peer.user_id WHERE own.workspace_id=? AND own.conversation_id=? \
         AND own.user_id=? AND peer.user_id=? AND w.status='active' AND u.status='active')",
    )
    .bind(workspace)
    .bind(conversation)
    .bind(&user)
    .bind(&contact)
    .fetch_one(&mut *tx)
    .await?;
    if contact == user || !shares_group {
        return Err(ApiError::new(404, "群成员不可用。"));
    }
    let existing = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM user_contacts WHERE owner_id=? AND contact_id=?)",
    )
    .bind(&user)
    .bind(&contact)
    .fetch_one(&mut *tx)
    .await?;
    if !existing {
        let count =
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM user_contacts WHERE owner_id=?")
                .bind(&user)
                .fetch_one(&mut *tx)
                .await?;
        if count >= 500 {
            return Err(ApiError::new(409, "通讯录最多保留 500 位联系人。"));
        }
        sqlx::query("INSERT INTO user_contacts(owner_id,contact_id) VALUES(?,?)")
            .bind(&user)
            .bind(&contact)
            .execute(&mut *tx)
            .await?;
    }
    let value = directory(&mut tx, &user).await?;
    tx.commit().await?;
    Ok(Json(value))
}

async fn remove(
    Extract(state): Extract<State>,
    headers: HeaderMap,
    Path(contact): Path<String>,
) -> Result<Json<Directory>> {
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let user = account(&mut tx, &state, &headers).await?;
    sqlx::query("DELETE FROM user_contacts WHERE owner_id=? AND contact_id=?")
        .bind(&user)
        .bind(contact)
        .execute(&mut *tx)
        .await?;
    let value = directory(&mut tx, &user).await?;
    tx.commit().await?;
    Ok(Json(value))
}

async fn direct(
    Extract(state): Extract<State>,
    Path(contact): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let mut tx = state.pool.begin().await?;
    let user = account(&mut tx, &state, &headers).await?;
    if !enabled(&mut tx, &user).await? {
        return Err(ApiError::new(409, "请先开启通讯录。"));
    }
    let (workspace, conversation) = sqlx::query_as::<_, (String, String)>(
        "SELECT own.workspace_id,own.conversation_id FROM user_contacts c
         JOIN collaboration_people own ON own.user_id=c.owner_id
         JOIN collaboration_people peer
           ON peer.workspace_id=own.workspace_id AND peer.conversation_id=own.conversation_id
           AND peer.user_id=c.contact_id
         JOIN collaboration_groups g
           ON g.workspace_id=own.workspace_id AND g.conversation_id=own.conversation_id
         JOIN users creator ON creator.id=g.created_by AND creator.status='active'
         JOIN users u ON u.id=peer.user_id AND u.status='active'
         JOIN workspaces w ON w.id=own.workspace_id AND w.status='active'
         WHERE c.owner_id=? AND c.contact_id=?
         ORDER BY own.joined_at DESC,own.workspace_id,own.conversation_id LIMIT 1",
    )
    .bind(&user)
    .bind(&contact)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| ApiError::new(404, "该联系人或共同会话不可用。"))?;
    tx.commit().await?;
    Ok(Json(
        crate::workspace::collaboration::open_direct(
            &state,
            &headers,
            &workspace,
            &conversation,
            &contact,
        )
        .await?,
    ))
}
