use crate::{
    db::State,
    error::{ApiError, Result, only_fields},
    sessions,
};
use axum::{
    Json,
    body::to_bytes,
    extract::{Path, Request, State as Extract},
    http::{HeaderMap, header},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use serde_json::Value;
use std::io::Cursor;

const MAX_UPLOAD: usize = 512 * 1024;

fn normalize(encoded: &str) -> Result<Vec<u8>> {
    let invalid = || ApiError::bad("头像图片无效。");
    let bytes = STANDARD.decode(encoded).map_err(|_| invalid())?;
    let format = image::guess_format(&bytes).map_err(|_| invalid())?;
    if !matches!(
        format,
        ImageFormat::Jpeg | ImageFormat::WebP | ImageFormat::Png
    ) {
        return Err(invalid());
    }
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(256);
    limits.max_image_height = Some(256);
    limits.max_alloc = Some(4 * 1024 * 1024);
    reader.limits(limits);
    let decoder = reader.into_decoder().map_err(|_| invalid())?;
    let (width, height) = decoder.dimensions();
    if width != height || !(1..=256).contains(&width) {
        return Err(invalid());
    }
    let rgba = DynamicImage::from_decoder(decoder)
        .map_err(|_| invalid())?
        .into_rgba8();
    webp::Encoder::from_rgba(&rgba, rgba.width(), rgba.height())
        .encode_simple(false, 88.0)
        .map(|image| image.to_vec())
        .map_err(|_| invalid())
}

pub async fn update(
    Extract(state): Extract<State>,
    headers: HeaderMap,
    request: Request,
) -> Result<Json<Value>> {
    let identity = sessions::require(
        &mut *state.pool.acquire().await?,
        &state,
        &headers,
        "account",
    )
    .await?;
    let bytes = to_bytes(request.into_body(), MAX_UPLOAD)
        .await
        .map_err(|_| ApiError::new(413, "头像图片过大。"))?;
    let body: Value =
        serde_json::from_slice(&bytes).map_err(|_| ApiError::bad("头像图片无效。"))?;
    only_fields(&body, &["expectedUserId", "image"])?;
    sessions::expected_body(&body, &identity)?;
    let image = match body.get("image") {
        Some(Value::Null) => None,
        Some(Value::String(encoded)) => {
            let encoded = encoded.to_owned();
            Some(
                tokio::task::spawn_blocking(move || normalize(&encoded))
                    .await
                    .map_err(|_| ApiError::new(503, "头像处理暂不可用。"))??,
            )
        }
        _ => return Err(ApiError::bad("头像图片无效。")),
    };
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let current = sessions::require(&mut tx, &state, &headers, "account").await?;
    sessions::expected_body(&body, &current)?;
    if let Some(image) = image {
        sqlx::query("INSERT INTO user_avatars(user_id,version,image) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,image=excluded.image")
            .bind(&current.user.id).bind(uuid::Uuid::new_v4().to_string()).bind(image).execute(&mut *tx).await?;
    } else {
        sqlx::query("DELETE FROM user_avatars WHERE user_id=?")
            .bind(&current.user.id)
            .execute(&mut *tx)
            .await?;
    }
    let value = sessions::account_state(&mut tx, &current.user).await?;
    tx.commit().await?;
    Ok(Json(value))
}

pub async fn read(
    Extract(state): Extract<State>,
    Path((user, version)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let mut tx = state.pool.begin().await?;
    let viewer = sessions::require(&mut tx, &state, &headers, "account")
        .await?
        .user
        .id;
    let image: Vec<u8> = sqlx::query_scalar(
        "SELECT a.image FROM user_avatars a JOIN users u ON u.id=a.user_id AND u.status='active'
         WHERE a.user_id=?1 AND a.version=?2 AND (
             a.user_id=?3
             OR EXISTS(SELECT 1 FROM user_contacts c JOIN contact_preferences f ON f.user_id=c.owner_id AND f.enabled=1 WHERE c.owner_id=?3 AND c.contact_id=?1)
             OR EXISTS(SELECT 1 FROM memberships m JOIN memberships peer USING(workspace_id) JOIN workspaces w ON w.id=m.workspace_id AND w.status='active' WHERE m.user_id=?3 AND peer.user_id=?1)
             OR EXISTS(SELECT 1 FROM collaboration_people peer
                 JOIN collaboration_groups g USING(workspace_id,conversation_id)
                 JOIN users creator ON creator.id=g.created_by AND creator.status='active'
                 JOIN workspaces w ON w.id=peer.workspace_id AND w.status='active'
                 WHERE peer.user_id=?1 AND (
                    EXISTS(SELECT 1 FROM collaboration_people own WHERE own.workspace_id=peer.workspace_id AND own.conversation_id=peer.conversation_id AND own.user_id=?3)
                    OR EXISTS(SELECT 1 FROM memberships own WHERE own.workspace_id=peer.workspace_id AND own.role='owner' AND own.user_id=?3)
                 )
             )
         )",
    ).bind(user).bind(version).bind(viewer).fetch_optional(&mut *tx).await?
        .ok_or_else(|| ApiError::new(404, "头像不可用。"))?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/webp"),
            (header::CACHE_CONTROL, "private, no-store"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        image,
    )
        .into_response())
}
