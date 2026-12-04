use super::{catalog, references, source::SourceDatabase, store::unavailable};
use crate::{db::State, error::Result, workspace::WorkspaceStore};

// A room may use a personal alias. Both the importing owner and the viewer
// must still be in the publication's audience. Never follow a stored URL.
pub(crate) async fn room_avatar(
    state: &State,
    host: &WorkspaceStore,
    user: &str,
    alias: &str,
    with_bytes: bool,
) -> Result<Option<(String, Option<Vec<u8>>)>> {
    let mut conn = host.pool.acquire().await?;
    let reference = references::by_agent(&mut conn, alias)
        .await?
        .ok_or_else(unavailable)?;
    references::validate(&mut conn, &reference, &reference.owner_user_id).await?;
    drop(conn);
    let share = state.shared_bots.get(&reference.share_id).await?;
    let (workspace, _, _) = catalog::authorize_share(state, user, &share).await?;
    if reference.owner_user_id != user {
        catalog::authorize_share(state, &reference.owner_user_id, &share).await?;
    }
    let mut db = SourceDatabase::open(state, &workspace).await?;
    let bot = db.agent(&share.source_agent_id).await?;
    let Some(asset) = bot["avatarImageId"].as_str() else {
        return Ok(None);
    };
    let picture = sqlx::query_as(
        "SELECT a.id, CASE WHEN ? THEN a.bytes END FROM agents b
        JOIN avatar_assets a ON a.id=json_extract(b.data,'$.avatarImageId')
        WHERE b.id=? AND a.id=? AND a.published=1 AND length(a.bytes) BETWEEN 12 AND 524288
        AND json_extract(a.data,'$.id')=a.id AND json_extract(a.data,'$.width')=512
        AND json_extract(a.data,'$.height')=512 AND json_extract(a.data,'$.mimeType')='image/webp'",
    )
    .bind(with_bytes)
    .bind(&share.source_agent_id)
    .bind(asset)
    .fetch_optional(&mut db.conn)
    .await?;
    db.check()?;
    let current = state.shared_bots.get(&reference.share_id).await?;
    if current.access_revision != share.access_revision {
        return Err(unavailable());
    }
    catalog::authorize_share(state, user, &current).await?;
    if reference.owner_user_id != user {
        catalog::authorize_share(state, &reference.owner_user_id, &current).await?;
    }
    Ok(picture)
}
