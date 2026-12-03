use super::super::{WorkspaceAccess, access};
use super::title_for;
use crate::{
    db::State,
    error::{ApiError, Result},
    sessions,
};
use axum::{
    Json,
    extract::State as Extract,
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use sqlx::FromRow;
use std::collections::HashMap;

pub(in crate::workspace) async fn workspace_people(
    state: &State,
    grant: &WorkspaceAccess,
) -> Result<HashMap<String, Vec<String>>> {
    // Workspace members can see that a shared room exists. Only its participants
    // and the workspace owner can read the names displayed on its cover.
    let rows = sqlx::query_as::<_, (String, Option<String>)>(
        "WITH ranked AS (
            SELECT p.conversation_id,
                   MAX(p.user_id<>?1) OVER room AS has_other_people,
                   CASE WHEN ?2 OR MAX(p.user_id=?1) OVER room THEN u.name END AS name,
                   ROW_NUMBER() OVER (PARTITION BY p.conversation_id ORDER BY
                       p.user_id<>g.created_by, p.joined_at, p.user_id) AS position
            FROM collaboration_people p
            JOIN collaboration_groups g USING(workspace_id,conversation_id)
            JOIN users u ON u.id=p.user_id AND u.status='active'
            WHERE p.workspace_id=?3
            WINDOW room AS (PARTITION BY p.conversation_id)
         ) SELECT conversation_id,name FROM ranked
         WHERE has_other_people AND position<=2 ORDER BY conversation_id,position",
    )
    .bind(&grant.user_id)
    .bind(grant.is_owner)
    .bind(&grant.workspace_id)
    .fetch_all(&state.pool)
    .await?;
    let mut previews = HashMap::<String, Vec<String>>::new();
    for (id, name) in rows {
        previews.entry(id).or_default().extend(name);
    }
    Ok(previews)
}

#[derive(FromRow)]
struct JoinedGroup {
    workspace_id: String,
    storage_key: String,
    conversation_id: String,
    names: String,
}

#[derive(FromRow)]
struct ChatPreview {
    data: String,
    #[sqlx(flatten)]
    avatar: crate::workspace::profiles::AvatarPreview,
}

pub(super) async fn joined(
    Extract(state): Extract<State>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let identity = sessions::require(&mut conn, &state, &headers, "account").await?;
    let rows: Vec<JoinedGroup> = sqlx::query_as(
        "SELECT p.workspace_id,w.storage_key,p.conversation_id,
            (SELECT json_group_array(name) FROM (
                SELECT u.name FROM collaboration_people other
                JOIN collaboration_groups room USING (workspace_id,conversation_id)
                JOIN users u ON u.id=other.user_id AND u.status='active'
                WHERE other.workspace_id=p.workspace_id AND other.conversation_id=p.conversation_id
                ORDER BY other.user_id<>room.created_by,other.joined_at,other.user_id LIMIT 2
            )) AS names
         FROM collaboration_people p
         JOIN collaboration_groups g USING(workspace_id,conversation_id)
         JOIN workspaces w ON w.id=p.workspace_id AND w.status='active'
         LEFT JOIN collaboration_directs d USING(workspace_id,conversation_id)
         WHERE p.user_id=? AND (g.created_by<>p.user_id OR d.conversation_id IS NOT NULL)
         ORDER BY p.joined_at DESC LIMIT 200",
    )
    .bind(&identity.user.id)
    .fetch_all(&mut *conn)
    .await?;
    drop(conn);
    let mut groups = Vec::new();
    for row in rows {
        let grant = match access::require_conversation(
            &state,
            &headers,
            &row.workspace_id,
            &row.conversation_id,
            false,
        )
        .await
        {
            Ok(grant) => grant,
            Err(error) if error.status == StatusCode::FORBIDDEN => continue,
            Err(error) => return Err(error),
        };
        let store = state
            .workspace
            .get(&row.workspace_id, &row.storage_key)
            .await?;
        let preview = sqlx::query_as::<_, ChatPreview>(
            "SELECT c.data, json_extract(a.data,'$.avatar') AS bot_avatar,
                    json_extract(a.data,'$.color') AS bot_color,
                    json_extract(a.data,'$.avatarMaterial') AS bot_material,
                    json_extract(a.data,'$.avatarBodyColor') AS bot_body_color,
                    json_extract(a.data,'$.avatarEyeColor') AS bot_eyes
             FROM conversations c LEFT JOIN agents a ON a.id=json_extract(c.data,'$.agentIds[0]')
             WHERE c.id=? AND json_extract(c.data,'$.isGroup')=1",
        )
        .bind(&row.conversation_id)
        .fetch_optional(&store.pool)
        .await?;
        if let Some(preview) = preview {
            let chat: Value = serde_json::from_str(&preview.data)
                .map_err(|_| ApiError::new(409, "工作空间数据格式无效。"))?;
            let names: Vec<String> = serde_json::from_str(&row.names)
                .map_err(|_| ApiError::new(409, "成员资料暂不可用。"))?;
            let bot = preview.avatar.into_json();
            let title = title_for(&state, &chat, &row.workspace_id, &identity.user.id).await?;
            grant.authorize(&state).await?;
            groups.push(json!({
                "workspaceId":row.workspace_id,"conversationId":row.conversation_id,"title":title,
                "updatedAt":chat["updatedAt"],"isHumanDirect":chat["isHumanDirect"] == true,
                "hasOtherPeople":names.len()>1,
                "avatarPeople":names,"avatarBot":bot,
            }));
        }
    }
    Ok(Json(json!({"groups":groups})))
}
