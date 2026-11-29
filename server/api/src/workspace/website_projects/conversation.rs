use super::{archive_snapshot, asset_response, attachment, manifest_response, missing};
use crate::{
    db::State,
    error::Result,
    workspace::{WorkspaceAccess, access, collaboration::visible_message},
};
use axum::{
    extract::{Path, State as Extract},
    http::HeaderMap,
    response::Response,
};
use futures_util::TryStreamExt;
use sqlx::{Sqlite, SqliteConnection, pool::PoolConnection};

pub(in crate::workspace) async fn manifest(
    Extract(state): Extract<State>,
    Path((wid, cid, id)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let (grant, mut conn) = connect(&state, &headers, &wid, &cid, &id).await?;
    let response = manifest_response(&mut conn, &id).await?;
    grant.authorize(&state).await?;
    Ok(response)
}

pub(in crate::workspace) async fn file(
    Extract(state): Extract<State>,
    Path((wid, cid, id, path)): Path<(String, String, String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let (grant, mut conn) = connect(&state, &headers, &wid, &cid, &id).await?;
    let response = asset_response(&mut conn, &id, &path).await?;
    grant.authorize(&state).await?;
    Ok(response)
}

pub(in crate::workspace) async fn download(
    Extract(state): Extract<State>,
    Path((wid, cid, id)): Path<(String, String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let (grant, mut conn) = connect(&state, &headers, &wid, &cid, &id).await?;
    let (_, bytes) = archive_snapshot(&mut conn, &id).await?;
    grant.authorize(&state).await?;
    attachment(
        bytes,
        "application/zip",
        &format!("website-{}.zip", &id[..12]),
    )
}

async fn connect(
    state: &State,
    headers: &HeaderMap,
    wid: &str,
    cid: &str,
    id: &str,
) -> Result<(WorkspaceAccess, PoolConnection<Sqlite>)> {
    let grant = access::require_conversation(state, headers, wid, cid, true).await?;
    let store = grant.store(state).await?;
    let mut conn = store.pool.acquire().await?;
    require_delivery(&mut conn, cid, id).await?;
    Ok((grant, conn))
}

pub(in crate::workspace) async fn require_delivery(
    conn: &mut SqliteConnection,
    cid: &str,
    id: &str,
) -> Result<()> {
    let mut deliveries = sqlx::query_scalar::<_, String>(
        "SELECT data FROM messages WHERE json_extract(data,'$.conversationId')=?
         AND json_extract(data,'$.kind')='website_project'
         AND json_extract(data,'$.metadata.websiteProject.id')=?",
    )
    .bind(cid)
    .bind(id)
    .fetch(conn);
    while let Some(data) = deliveries.try_next().await? {
        if serde_json::from_str(&data).is_ok_and(|value| visible_message(&value)) {
            return Ok(());
        }
    }
    Err(missing())
}
