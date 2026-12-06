use super::super::{WorkspaceAccess, access};
use super::{cover_counts::MemberBotCounts, title_for};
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

#[derive(Default)]
pub(in crate::workspace) struct RoomPeople {
    pub has_other_people: bool,
    pub active_count: Option<i64>,
    pub members: Vec<Value>,
}

pub(in crate::workspace) async fn workspace_people(
    state: &State,
    grant: &WorkspaceAccess,
) -> Result<HashMap<String, RoomPeople>> {
    // Workspace members can see that a shared room exists. Only its participants
    // and the workspace owner can read the names displayed on its cover.
    let rows = sqlx::query_as::<_, (String, bool, Option<i64>, Option<String>, Option<String>, Option<String>)>(
        "WITH ranked AS (
            SELECT g.conversation_id,
                   MAX(CASE WHEN u.id<>?1 THEN 1 ELSE 0 END) OVER room AS has_other_people,
                   CASE WHEN ?2 OR MAX(u.id=?1) OVER room THEN COUNT(u.id) OVER room END AS active_count,
                   CASE WHEN ?2 OR MAX(u.id=?1) OVER room THEN u.id END AS user_id, u.name, a.version,
                   ROW_NUMBER() OVER (PARTITION BY g.conversation_id ORDER BY
                       u.id IS NULL,p.user_id<>g.created_by, p.joined_at, p.user_id) AS position
            FROM collaboration_groups g
            LEFT JOIN collaboration_people p USING(workspace_id,conversation_id)
            LEFT JOIN users u ON u.id=p.user_id AND u.status='active'
            LEFT JOIN user_avatars a ON a.user_id=u.id
            WHERE g.workspace_id=?3
            WINDOW room AS (PARTITION BY g.conversation_id)
         ) SELECT conversation_id,has_other_people,active_count,user_id,name,version FROM ranked
         WHERE position<=9 ORDER BY conversation_id,position",
    )
    .bind(&grant.user_id)
    .bind(grant.is_owner)
    .bind(&grant.workspace_id)
    .fetch_all(&state.pool)
    .await?;
    let mut previews = HashMap::<String, RoomPeople>::new();
    for (id, has_other_people, active_count, user_id, name, version) in rows {
        let room = previews.entry(id).or_default();
        room.has_other_people = has_other_people;
        room.active_count = active_count;
        if let (Some(id), Some(name)) = (user_id, name) {
            let mut profile = json!({"id":id,"name":name});
            if let Some(version) = version {
                profile["avatarVersion"] = json!(version);
            }
            room.members.push(profile);
        }
    }
    Ok(previews)
}

pub(in crate::workspace) fn cover_names(members: &[Value]) -> Vec<&str> {
    members
        .iter()
        .filter_map(|person| person["name"].as_str())
        .collect()
}

#[derive(FromRow)]
struct JoinedGroup {
    workspace_id: String,
    storage_key: String,
    conversation_id: String,
    people: String,
}

#[derive(serde::Deserialize)]
struct JoinedPeople {
    members: Vec<Value>,
    total: i64,
}

#[derive(FromRow)]
struct ChatPreview {
    bot_count: i64,
    data: String,
    bots: String,
}

pub(super) async fn joined(
    Extract(state): Extract<State>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let mut conn = state.pool.acquire().await?;
    let identity = sessions::require(&mut conn, &state, &headers, "account").await?;
    let rows: Vec<JoinedGroup> = sqlx::query_as(
        "SELECT p.workspace_id,w.storage_key,p.conversation_id,
            (SELECT json_object('total',COALESCE(MAX(active_count),0),'members',
                    json_group_array(json_patch(json_object('id',id,'name',name),json_object('avatarVersion',version)))) FROM (
                SELECT u.id,u.name,a.version,COUNT(*) OVER () AS active_count FROM collaboration_people other
                JOIN collaboration_groups room USING (workspace_id,conversation_id)
                JOIN users u ON u.id=other.user_id AND u.status='active'
                LEFT JOIN user_avatars a ON a.user_id=u.id
                WHERE other.workspace_id=p.workspace_id AND other.conversation_id=p.conversation_id
                ORDER BY other.user_id<>room.created_by,other.joined_at,other.user_id LIMIT 9
            )) AS people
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
    let mut alias_counts = MemberBotCounts::default();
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
        let cover_bots = crate::workspace::profiles::COVER_BOTS;
        let bot_count = crate::workspace::profiles::COVER_BOT_COUNT;
        let preview = sqlx::query_as::<_, ChatPreview>(&format!(
            "SELECT c.data, {cover_bots} AS bots, {bot_count} AS bot_count FROM conversations c
             WHERE c.id=? AND json_extract(c.data,'$.isGroup')=1"
        ))
        .bind(&row.conversation_id)
        .fetch_optional(&store.pool)
        .await?;
        if let Some(preview) = preview {
            let chat: Value = serde_json::from_str(&preview.data)
                .map_err(|_| ApiError::new(409, "工作空间数据格式无效。"))?;
            let JoinedPeople { members, total } = serde_json::from_str(&row.people)
                .map_err(|_| ApiError::new(409, "成员资料暂不可用。"))?;
            let bots = crate::workspace::profiles::cover_bots(
                &state,
                &store,
                &row.conversation_id,
                &preview.bots,
                Some(&identity.user.id),
            )
            .await?;
            let title = title_for(&state, &chat, &row.workspace_id, &identity.user.id).await?;
            grant.authorize(&state).await?;
            alias_counts.include(&store, groups.len(), &row.conversation_id);
            groups.push(json!({
                "workspaceId":row.workspace_id,"conversationId":row.conversation_id,"title":title,
                "updatedAt":chat["updatedAt"],"isHumanDirect":chat["isHumanDirect"] == true,
                "hasOtherPeople":total>1,"avatarMemberCount":total + preview.bot_count,
                "avatarPeople":cover_names(&members),"avatarMembers":members,"avatarBot":bots.first(),"avatarBots":bots,
            }));
        }
    }
    alias_counts.complete(&state, &mut groups).await?;
    Ok(Json(json!({"groups":groups})))
}
