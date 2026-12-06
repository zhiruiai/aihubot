use super::{Table, WorkspaceStore, access, fields, group, require_online};
use crate::{
    db::{State, iso, now},
    error::{ApiError, Body, Result, only_fields},
    workspace::profiles,
};
use axum::{
    Json, Router,
    extract::{Path, State as Extract},
    http::{HeaderMap, StatusCode},
    routing::get,
};
use serde_json::{Value, json};
use sqlx::{FromRow, SqliteConnection};
use std::sync::Arc;

pub(super) fn router() -> Router<State> {
    Router::new().route(
        "/api/workspaces/{wid}/conversations/{cid}/member-bots",
        get(available).post(add),
    )
}

pub(crate) async fn initialize(conn: &mut SqliteConnection) -> Result<()> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS group_member_bots (
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        source_workspace TEXT NOT NULL, source_agent TEXT NOT NULL, owner_id TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        PRIMARY KEY(conversation_id,agent_id), UNIQUE(conversation_id,source_workspace,source_agent)
    )",
    )
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "CREATE TRIGGER IF NOT EXISTS delete_group_member_bot_profiles
        AFTER DELETE ON conversations BEGIN DELETE FROM agents
        WHERE json_extract(data,'$.groupMemberBot')=OLD.id; END",
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

fn unavailable() -> ApiError {
    ApiError::new(403, "只能带入自己当前拥有的 Bot。").with_code("GROUP_BOT_UNAVAILABLE")
}

// Only callers holding a verified personal-space owner may infer ownership of
// a local profile created before ownerUserId was recorded, including the seed Bot.
fn owned_in_personal(agent: &Value, user: &str) -> bool {
    agent.get("groupMemberBot").is_none()
        && agent.get("sharedBot").is_none()
        && agent.get("ownerUserId").is_none_or(|owner| owner == user)
}

pub(crate) async fn owns_personal_agent(
    state: &State,
    store: &WorkspaceStore,
    agent: &Value,
    user: &str,
) -> Result<bool> {
    if !owned_in_personal(agent, user) {
        return Ok(false);
    }
    let key: Option<String> = sqlx::query_scalar(
        "SELECT w.storage_key FROM users u
        JOIN memberships m ON m.user_id=u.id AND m.role='owner'
        JOIN workspaces w ON w.id=m.workspace_id AND w.kind='personal' AND w.status='active'
        WHERE u.id=? AND u.status='active' AND w.id=?",
    )
    .bind(user)
    .bind(&store.workspace_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some(key) = key else { return Ok(false) };
    let verified = state.workspace.get(&store.workspace_id, &key).await?;
    Ok(std::ptr::eq(verified.as_ref(), store))
}

#[derive(FromRow)]
struct Personal {
    id: String,
    storage_key: String,
    joined_at: i64,
}

// The personal space and group membership are resolved from the authenticated
// person. No client-supplied owner or source workspace participates in routing.
async fn personal(state: &State, wid: &str, cid: &str, user: &str) -> Result<Option<Personal>> {
    Ok(sqlx::query_as("SELECT w.id,w.storage_key,p.joined_at FROM collaboration_people p
        JOIN users u ON u.id=p.user_id AND u.status='active'
        JOIN memberships m ON m.user_id=u.id AND m.role='owner'
        JOIN workspaces w ON w.id=m.workspace_id AND w.kind='personal' AND w.status='active'
        JOIN collaboration_groups g ON g.workspace_id=p.workspace_id AND g.conversation_id=p.conversation_id
        JOIN users creator ON creator.id=g.created_by AND creator.status='active'
        JOIN workspaces host ON host.id=p.workspace_id AND host.status='active'
        WHERE p.workspace_id=? AND p.conversation_id=? AND p.user_id=?
        ORDER BY w.created_at,w.id LIMIT 1").bind(wid).bind(cid).bind(user).fetch_optional(&state.pool).await?)
}

#[derive(FromRow)]
struct Binding {
    agent_id: String,
    source_agent: String,
    source_workspace: String,
    owner_id: String,
    joined_at: i64,
}

pub(crate) async fn device_workspace(
    state: &State,
    store: &WorkspaceStore,
    cid: &str,
    agent_id: &str,
    user_id: &str,
) -> Result<Option<String>> {
    let Some(personal) = personal(state, &store.workspace_id, cid, user_id).await? else {
        return Ok(None);
    };
    let Some(chat) = store.get(Table::Conversations, cid).await? else {
        return Ok(None);
    };
    if chat["isGroup"] != true || chat["isHumanDirect"] == true || !contains(&chat, agent_id) {
        return Ok(None);
    }
    let Some(agent) = store.get(Table::Agents, agent_id).await? else {
        return Ok(None);
    };
    if agent.get("groupMemberBot").is_none() {
        if store.workspace_id == personal.id {
            return Ok(owned_in_personal(&agent, user_id).then_some(personal.id));
        }
        // A team-space Bot must carry the explicit, immutable creator stamp.
        if agent["ownerUserId"] != user_id || agent.get("sharedBot").is_some() {
            return Ok(None);
        }
        let host_owner: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM memberships WHERE workspace_id=? AND user_id=? AND role='owner')")
            .bind(&store.workspace_id).bind(user_id).fetch_one(&state.pool).await?;
        return Ok(host_owner.then_some(personal.id));
    }
    Ok(
        bound_source(state, store, cid, agent_id, user_id, &personal)
            .await?
            .map(|_| personal.id),
    )
}

async fn bound_source(
    state: &State,
    store: &WorkspaceStore,
    cid: &str,
    id: &str,
    owner: &str,
    personal: &Personal,
) -> Result<Option<(Arc<WorkspaceStore>, Value)>> {
    let binding = sqlx::query_as::<_, Binding>(
        "SELECT * FROM group_member_bots WHERE conversation_id=? AND agent_id=?",
    )
    .bind(cid)
    .bind(id)
    .fetch_optional(&store.pool)
    .await?;
    let Some(binding) = binding.filter(|b| {
        b.owner_id == owner
            && b.joined_at == personal.joined_at
            && b.source_workspace == personal.id
    }) else {
        return Ok(None);
    };
    let source = state
        .workspace
        .get(&personal.id, &personal.storage_key)
        .await?;
    Ok(source
        .get(Table::Agents, &binding.source_agent)
        .await?
        .filter(|a| owned_in_personal(a, owner))
        .map(|bot| (source, bot)))
}

// A member may see a fellow participant's published Bot avatar and talk to
// the Bot in its group. Device routing still requires the acting owner.
pub(crate) async fn active_source(
    state: &State,
    store: &WorkspaceStore,
    cid: &str,
    agent: &Value,
) -> Result<(Arc<WorkspaceStore>, Value)> {
    let denied =
        || ApiError::new(403, "这位群成员的 Bot 已不可用。").with_code("GROUP_BOT_UNAVAILABLE");
    let owner = agent["ownerUserId"].as_str().ok_or_else(denied)?;
    let id = agent["id"].as_str().ok_or_else(denied)?;
    if agent["groupMemberBot"] != cid
        || !store
            .get(Table::Conversations, cid)
            .await?
            .is_some_and(|c| c["isGroup"] == true && c["isHumanDirect"] != true && contains(&c, id))
    {
        return Err(denied());
    }
    let personal = personal(state, &store.workspace_id, cid, owner)
        .await?
        .ok_or_else(denied)?;
    bound_source(state, store, cid, id, owner, &personal)
        .await?
        .ok_or_else(denied)
}

pub(crate) async fn require_active(
    state: &State,
    store: &WorkspaceStore,
    cid: &str,
    agent: &Value,
) -> Result<()> {
    active_source(state, store, cid, agent).await.map(|_| ())
}

pub(super) async fn remove_person(store: &WorkspaceStore, cid: &str, user: &str) -> Result<()> {
    let mut tx = store.begin().await?;
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT agent_id FROM group_member_bots WHERE conversation_id=? AND owner_id=?",
    )
    .bind(cid)
    .bind(user)
    .fetch_all(&mut *tx)
    .await?;
    if !ids.is_empty() {
        if let Some(mut chat) = WorkspaceStore::get_in(&mut tx, Table::Conversations, cid).await? {
            if let Some(members) = chat["agentIds"].as_array_mut() {
                members.retain(|m| !ids.iter().any(|id| m == id));
                super::super::groups::reconcile(&mut chat);
                WorkspaceStore::put_in(&mut tx, Table::Conversations, &chat).await?;
            }
        }
    }
    tx.commit().await?;
    Ok(())
}

fn contains(chat: &Value, id: &str) -> bool {
    chat["agentIds"]
        .as_array()
        .is_some_and(|members| members.iter().any(|entry| entry == id))
}

struct Scope {
    actor: crate::workspace::WorkspaceAccess,
    host: Arc<WorkspaceStore>,
    source: Arc<WorkspaceStore>,
    joined_at: i64,
}

async fn scope(state: &State, headers: &HeaderMap, wid: &str, cid: &str) -> Result<Scope> {
    require_online(state)?;
    let actor = access::require_conversation(state, headers, wid, cid, true).await?;
    let person = personal(state, wid, cid, &actor.user_id)
        .await?
        .ok_or_else(unavailable)?;
    let host = actor.store(state).await?;
    if group(&host, cid).await?["isHumanDirect"] == true {
        return Err(ApiError::bad("同事私聊不能加入 Bot。"));
    }
    let source = state.workspace.get(&person.id, &person.storage_key).await?;
    Ok(Scope {
        actor,
        host,
        source,
        joined_at: person.joined_at,
    })
}

async fn available(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let scope = scope(&state, &headers, &wid, &cid).await?;
    let chat = group(&scope.host, &cid).await?;
    let joined=sqlx::query_as::<_,Binding>("SELECT * FROM group_member_bots WHERE conversation_id=? AND source_workspace=? AND owner_id=? AND joined_at=?")
        .bind(&cid).bind(&scope.source.workspace_id).bind(&scope.actor.user_id).bind(scope.joined_at).fetch_all(&scope.host.pool).await?;
    let mut items = Vec::new();
    for bot in scope
        .source
        .list(Table::Agents)
        .await?
        .into_iter()
        .filter(|a| owned_in_personal(a, &scope.actor.user_id))
    {
        let Some(id) = bot["id"].as_str() else {
            continue;
        };
        let added = (scope.source.workspace_id == wid && contains(&chat, id))
            || joined
                .iter()
                .any(|link| link.source_agent == id && contains(&chat, &link.agent_id));
        let mut item = fields(
            &bot,
            &[
                "id",
                "name",
                "role",
                "avatar",
                "color",
                "avatarTheme",
                "avatarMaterial",
                "avatarBodyColor",
                "avatarEyeColor",
            ],
        );
        item["added"] = json!(added);
        items.push(item);
    }
    scope.actor.authorize(&state).await?;
    Ok(Json(json!({"items":items})))
}

async fn add(
    Extract(state): Extract<State>,
    Path((wid, cid)): Path<(String, String)>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<(StatusCode, Json<Value>)> {
    only_fields(&body, &["agentId"])?;
    let source_id = body["agentId"].as_str().ok_or_else(unavailable)?;
    let s = scope(&state, &headers, &wid, &cid).await?;
    let bot = s
        .source
        .get(Table::Agents, source_id)
        .await?
        .filter(|a| owned_in_personal(a, &s.actor.user_id))
        .ok_or_else(unavailable)?;
    let mut tx = s.host.begin().await?;
    let mut chat = WorkspaceStore::get_in(&mut tx, Table::Conversations, &cid)
        .await?
        .filter(|v| v["isGroup"] == true && v["isHumanDirect"] != true)
        .ok_or_else(super::unavailable)?;
    let id = if s.source.workspace_id == wid {
        source_id.to_owned()
    } else {
        let existing=sqlx::query_scalar::<_,String>("SELECT agent_id FROM group_member_bots WHERE conversation_id=? AND source_workspace=? AND source_agent=?")
            .bind(&cid).bind(&s.source.workspace_id).bind(source_id).fetch_optional(&mut *tx).await?;
        let id = existing.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        // Only public identity travels with a group member. Its conversations,
        // skills, instructions, private files and model settings stay at source.
        let public = fields(
            &bot,
            &[
                "name",
                "role",
                "avatar",
                "color",
                "avatarTheme",
                "avatarMaterial",
                "avatarBodyColor",
                "avatarEyeColor",
            ],
        );
        let mut projection = profiles::validate(&public, false)?;
        projection["id"] = json!(id);
        projection["ownerUserId"] = json!(s.actor.user_id);
        projection["groupMemberBot"] = json!(cid);
        projection["status"] = json!("idle");
        profiles::project_revision(&mut projection);
        WorkspaceStore::put_in(&mut tx, Table::Agents, &projection).await?;
        sqlx::query("INSERT INTO group_member_bots(conversation_id,agent_id,source_workspace,source_agent,owner_id,joined_at)
            VALUES(?,?,?,?,?,?) ON CONFLICT(conversation_id,source_workspace,source_agent) DO UPDATE SET owner_id=excluded.owner_id,joined_at=excluded.joined_at")
            .bind(&cid).bind(&id).bind(&s.source.workspace_id).bind(source_id).bind(&s.actor.user_id).bind(s.joined_at).execute(&mut *tx).await?;
        id
    };
    let added = !contains(&chat, &id);
    if added {
        let ids = chat["agentIds"]
            .as_array_mut()
            .ok_or_else(super::unavailable)?;
        ids.push(json!(id));
        chat["updatedAt"] = json!(iso(now()));
        WorkspaceStore::put_in(&mut tx, Table::Conversations, &chat).await?;
    }
    s.actor.authorize(&state).await?;
    tx.commit().await?;
    s.host.emit("update", json!({}));
    Ok((
        if added {
            StatusCode::CREATED
        } else {
            StatusCode::OK
        },
        Json(json!({"agentId":id,"added":true})),
    ))
}

pub(super) async fn projected_agents(
    state: &State,
    store: &WorkspaceStore,
    cid: &str,
    agent_ids: &Value,
    members: &Value,
    viewer: &str,
) -> Result<Vec<Value>> {
    let legacy_owner: Option<(String, String)> = sqlx::query_as(
        "SELECT u.id,u.name FROM memberships m JOIN users u ON u.id=m.user_id
         WHERE m.workspace_id=? AND m.role='owner' AND u.status='active'",
    )
    .bind(&store.workspace_id)
    .fetch_optional(&state.pool)
    .await?;
    let mut agents = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for id in agent_ids
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|id| seen.insert(*id))
    {
        if let Some(bot) = store.get(Table::Agents, id).await? {
            let mut projected = fields(
                &bot,
                &[
                    "id",
                    "name",
                    "role",
                    "description",
                    "avatar",
                    "avatarTheme",
                    "avatarMaterial",
                    "avatarBodyColor",
                    "avatarEyeColor",
                    "color",
                    "status",
                ],
            );
            let recorded = bot["ownerUserId"].as_str();
            if bot.get("groupMemberBot").is_some() {
                let Some(member) = members.as_array().and_then(|items| {
                    items
                        .iter()
                        .find(|person| person["userId"].as_str() == recorded)
                }) else {
                    continue;
                };
                let (source, source_bot) = match active_source(state, store, cid, &bot).await {
                    Ok(source) => source,
                    Err(error) if error.code == "GROUP_BOT_UNAVAILABLE" => continue,
                    Err(error) => return Err(error),
                };
                profiles::refresh_room_appearance(&source_bot, &mut projected);
                if let Some(image) =
                    crate::workspace::avatars::published_id(&source, &source_bot).await?
                {
                    crate::workspace::avatars::project_room_image(&mut projected, cid, id, &image);
                }
                projected["ownership"] =
                    json!({"userId":member["userId"],"name":member["name"],"source":"recorded"});
                agents.push(projected);
                continue;
            }
            let image = if bot.get("sharedBot").is_some() {
                crate::workspace::avatars::shared_image_id(state, store, viewer, id).await?
            } else {
                crate::workspace::avatars::published_id(store, &bot).await?
            };
            if let Some(image) = image {
                crate::workspace::avatars::project_room_image(&mut projected, cid, id, &image);
            }
            if let Some((owner_id, name)) = legacy_owner
                .as_ref()
                .filter(|(id, _)| recorded.is_none_or(|owner| owner == id))
            {
                projected["ownership"] = json!({
                    "userId":owner_id,"name":name,
                    "source":if recorded.is_some() {"recorded"} else {"workspace"}
                });
            }
            agents.push(projected);
        }
    }
    Ok(agents)
}
