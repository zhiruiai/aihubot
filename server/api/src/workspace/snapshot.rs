use super::{Table, WorkspaceStore, access};
use crate::{db::State, error::Result};
use axum::{
    Json,
    extract::{Path, State as Extract},
    http::HeaderMap,
    response::sse::{Event, KeepAlive, Sse},
};
use serde_json::{Value, json};
use tokio_stream::wrappers::ReceiverStream;

#[derive(sqlx::FromRow)]
struct ConversationSummary {
    id: String,
    title: String,
    is_group: bool,
    updated_at: String,
    #[sqlx(flatten)]
    avatar: super::profiles::AvatarPreview,
}

pub async fn conversations(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, false, true).await?;
    let store = grant.store(&state).await?;
    // Match the sidebar's target: a one-Bot chat uses its Bot's roster entry.
    // Human direct chats are already returned by the collaboration memberships API.
    let rows = sqlx::query_as::<_, ConversationSummary>(
        "WITH sidebar AS (
             SELECT json_extract(entry.value,'$.target.kind') AS kind,
                    json_extract(entry.value,'$.target.id') AS target_id
             FROM sidebar_rosters AS roster, json_each(roster.data,'$.entries') AS entry
             WHERE roster.actor_id=? AND json_extract(entry.value,'$.hidden')=1
         ), chats AS (
             SELECT id, COALESCE(json_extract(data,'$.title'),'') AS title,
                    COALESCE(json_extract(data,'$.isGroup'),0) AS is_group,
                    COALESCE(json_extract(data,'$.updatedAt'),'') AS updated_at,
                    json_extract(data,'$.agentIds[0]') AS first_agent,
                    CASE WHEN json_extract(data,'$.isGroup') IS NOT 1
                         AND json_array_length(data,'$.agentIds') = 1
                         THEN json_extract(data,'$.agentIds[0]') END AS bot_id
             FROM conversations WHERE json_extract(data,'$.isHumanDirect') IS NOT 1
         )
         SELECT chats.id,title,is_group,updated_at,
                json_extract(a.data,'$.color') AS bot_color,
                json_extract(a.data,'$.avatar') AS bot_avatar,
                json_extract(a.data,'$.avatarMaterial') AS bot_material,
                json_extract(a.data,'$.avatarBodyColor') AS bot_body_color,
                json_extract(a.data,'$.avatarEyeColor') AS bot_eyes
         FROM chats LEFT JOIN agents a ON a.id=chats.first_agent
         WHERE CASE WHEN chats.bot_id IS NULL
             THEN chats.id NOT IN (SELECT target_id FROM sidebar WHERE kind='conversation' AND target_id IS NOT NULL)
             ELSE chats.bot_id NOT IN (SELECT target_id FROM sidebar WHERE kind='bot' AND target_id IS NOT NULL)
         END
         ORDER BY julianday(updated_at) DESC,chats.id LIMIT 200",
    )
    .bind(format!("user:{}", grant.user_id))
    .fetch_all(&store.pool)
    .await?;
    let mut room_previews =
        super::collaboration::navigation::workspace_people(&state, &grant).await?;
    let conversations: Vec<_> = rows
        .into_iter()
        .map(|chat| {
            let names = room_previews.remove(&chat.id);
            let bot = chat.avatar.into_json();
            json!({
                "id": chat.id,
                "title": chat.title,
                "isGroup": chat.is_group,
                "updatedAt": chat.updated_at,
                "hasOtherPeople": names.is_some(),
                "avatarPeople": names.unwrap_or_default(),
                "avatarBot": bot,
            })
        })
        .collect();
    grant.authorize(&state).await?;
    Ok(Json(json!({ "conversations": conversations })))
}

pub async fn bootstrap(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, false, false).await?;
    let store = grant.store(&state).await?;
    let _credentials = store.credential_lock.lock().await;
    let mut tx = store.pool.begin().await?;
    let mut data =
        json!({"sync":store.sync(),"runningConversationIds":[],"runningRequests":[],"apps":[]});
    for table in [
        Table::Agents,
        Table::Conversations,
        Table::Messages,
        Table::Memories,
        Table::Routines,
        Table::Skills,
        Table::Files,
    ] {
        let mut values = WorkspaceStore::list_in(&mut tx, table).await?;
        if matches!(table, Table::Conversations) {
            super::unread::project(&mut tx, &grant.user_id, &mut values).await?;
        }
        if matches!(table, Table::Skills) {
            for skill in &mut values {
                skill["isFoundation"] = json!(super::foundation_skills::is_foundation(skill));
            }
        }
        data[table.name()] = json!(values);
    }
    data["sidebarRoster"] = super::roster::read(&mut tx, &grant.user_id).await?;
    data["primaryBot"] = super::primary::read(&mut tx, &grant.kind).await?;
    data["workspaceTimeZone"] = super::time_zone::read(&mut tx).await?;
    data["settings"] = super::model::settings(&store, &mut tx).await?;
    let default_configured = data["settings"]["configured"] == true;
    let mut model_readiness = std::collections::HashMap::new();
    for agent in data["agents"].as_array_mut().unwrap() {
        let selected = agent["modelProfileId"]
            .as_str()
            .filter(|_| agent.get("sharedBot").is_none());
        let configured = if let Some(profile) = selected {
            if let Some(configured) = model_readiness.get(profile) {
                *configured
            } else {
                let configured = super::model::bot_configured_in(
                    &store,
                    &mut tx,
                    agent["id"].as_str().unwrap_or(""),
                )
                .await
                .unwrap_or(false);
                model_readiness.insert(profile.to_owned(), configured);
                configured
            }
        } else {
            default_configured
        };
        agent["modelConfigured"] = json!(configured);
    }
    let any_local_model = data["agents"]
        .as_array()
        .unwrap()
        .iter()
        .any(|agent| agent.get("sharedBot").is_none() && agent["modelConfigured"] == true);
    data["voiceMemo"] = json!({"available": grant.kind == "personal"
        && grant.is_owner && any_local_model
        && crate::speech::memo_synthesis::available(&state.config.data_dir)});
    let primary_configured = data["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|agent| agent["id"] == data["primaryBot"]["agentId"])
        .is_some_and(|agent| agent["modelConfigured"] == true);
    data["primaryCheckIn"] = crate::scheduling::primary_status(
        &mut tx,
        &grant.kind,
        primary_configured,
        crate::db::now(),
    )
    .await?;
    tx.commit().await?;
    let mut room_previews =
        super::collaboration::navigation::workspace_people(&state, &grant).await?;
    if let Some(conversations) = data["conversations"].as_array_mut() {
        for chat in conversations {
            let preview = chat["id"].as_str().and_then(|id| room_previews.remove(id));
            chat["hasOtherPeople"] = json!(preview.is_some());
            chat["avatarPeople"] = json!(preview.unwrap_or_default());
        }
    }
    data["computer"] = state
        .computer
        .get(&state, store.clone())
        .await?
        .state()
        .await;
    crate::shared_bots::project_snapshot(&state, &grant, &mut data).await?;
    for agent in data["agents"].as_array_mut().unwrap() {
        if agent.get("sharedBot").is_some() {
            agent["modelConfigured"] = json!(default_configured);
        }
    }
    data["apps"] = json!(crate::apps::connections::list(&store).await?);
    let running = state.agent_runs.requests(&wid).await;
    data["runningConversationIds"] = json!(
        running
            .iter()
            .map(|run| run["conversationId"].clone())
            .collect::<Vec<_>>()
    );
    data["runningRequests"] = json!(running);
    grant.authorize(&state).await?;
    Ok(Json(data))
}
pub async fn events(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
) -> Result<impl axum::response::IntoResponse> {
    let grant = access::require(&state, &headers, &wid, false, false).await?;
    let store = grant.store(&state).await?;
    let mut source = store.subscribe();
    let mut security = state.subscribe_security();
    let (send, receive) =
        tokio::sync::mpsc::channel::<std::result::Result<Event, std::convert::Infallible>>(32);
    let initial = store.sync();
    tokio::spawn(async move {
        if grant.authorize(&state).await.is_err() {
            return;
        }
        let sync = Event::default().event("sync").data(initial.to_string());
        if send.send(Ok(sync)).await.is_err() {
            return;
        }
        if send
            .send(Ok(Event::default().event("connected").data("{}")))
            .await
            .is_err()
        {
            return;
        }
        let mut check = tokio::time::interval(std::time::Duration::from_secs(1));
        loop {
            tokio::select! {
                _=send.closed()=>break,
                _=security.recv()=>{if store.is_closed()||grant.authorize(&state).await.is_err(){break;}},
                _=check.tick()=>{if store.is_closed()||grant.authorize(&state).await.is_err(){break;}},
                event=source.recv()=>{
                    if store.is_closed()||grant.authorize(&state).await.is_err(){break;}
                    let event=match event {
                        Ok(value) if value.event == "run-activity" =>
                            Event::default().event(value.event).data(value.data.to_string()),
                        Ok(value)=>Event::default().event(value.event).id(format!("{}:{}",initial["epoch"].as_str().unwrap_or(""),value.revision)).data(value.data.to_string()),
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_))=>Event::default().event("update").data("{}"),
                        Err(_)=>break
                    };
                    if send.send(Ok(event)).await.is_err(){break;}
                }
            }
        }
    });
    Ok(Sse::new(ReceiverStream::new(receive)).keep_alive(KeepAlive::new()))
}
