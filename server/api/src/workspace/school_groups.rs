use super::{
    Table, WorkspaceAccess, WorkspaceStore, foundation_skills, groups, mutations, starter_skills,
};
use crate::{db::State, error::Result, team_builder};
use serde_json::{Value, json};
use sqlx::SqliteConnection;
use std::collections::HashSet;

const INSTALLED: &str = "personal-school-groups-v1";

/// Runs once on the owner's first visit, including personal workspaces created before this catalog.
/// The receipt outlives the rooms. Renames, removals and edits remain the owner's choices.
pub(super) async fn ensure(
    state: &State,
    grant: &WorkspaceAccess,
    store: &WorkspaceStore,
    language: &str,
) -> Result<()> {
    if store.get(Table::Settings, INSTALLED).await?.is_some() {
        return Ok(());
    }
    let mut tx = store.begin().await?;
    if WorkspaceStore::get_in(&mut tx, Table::Settings, INSTALLED)
        .await?
        .is_some()
    {
        return Ok(());
    }
    let rooms = WorkspaceStore::list_in(&mut tx, Table::Conversations).await?;
    let mut room_names: HashSet<String> = rooms
        .iter()
        .filter_map(|r| r["title"].as_str())
        .map(str::to_lowercase)
        .collect();
    let profiles = WorkspaceStore::list_in(&mut tx, Table::Agents).await?;
    let names = profiles
        .iter()
        .filter_map(|a| a["name"].as_str())
        .map(str::to_lowercase)
        .collect();
    let mut teachers = Teachers {
        store,
        owner: &grant.user_id,
        language,
        profiles,
        names,
    };
    let names = if language == "en" {
        ["Primary school", "Middle school", "High school"]
    } else {
        ["小学", "初中", "高中"]
    };
    let mut sections = names.map(|name| (name, Vec::new()));
    // The sidebar orders a section by recent activity. Insert older grades first so the
    // untouched sections open in ascending grade order, then normal activity takes over.
    for grade in (1..=12).rev() {
        let template_id = format!("school-grade-{grade:02}");
        if rooms.iter().any(|room| {
            room["isGroup"] == true && room["teamBrief"]["starterTemplateId"] == template_id
        }) {
            continue;
        }
        let draft = team_builder::starter_draft(&json!({"id":template_id,"language":language}))?;
        let members = draft["members"]
            .as_array()
            .expect("checked-in school members");
        let mut assignments = Vec::with_capacity(members.len());
        let mut ids = Vec::with_capacity(members.len());
        for member in members {
            let id = teachers
                .member(&mut tx, member, grade, &template_id)
                .await?;
            if member["key"] == draft["leadKey"] {
                ids.insert(0, id.clone());
            } else {
                ids.push(id.clone());
            }
            assignments.push(json!({"agentId":id,"assignment":member["assignment"]}));
        }
        let title = team_builder::unique_name(
            draft["title"].as_str().expect("checked-in school title"),
            &mut room_names,
        );
        let mut room = groups::create(
            &mut tx,
            &json!({"title":title,"agentIds":ids,"isGroup":true}),
        )
        .await?;
        room["teamBrief"] = json!({"goal":draft["title"],"summary":draft["summary"],"leadAgentId":ids[0],"assignments":assignments,"starterTemplateId":template_id});
        WorkspaceStore::put_in(&mut tx, Table::Conversations, &room).await?;
        let stage = match grade {
            1..=6 => 0,
            7..=9 => 1,
            _ => 2,
        };
        sections[stage].1.push(room["id"].clone());
    }
    super::roster::place_new_rooms(&mut tx, &grant.user_id, &sections).await?;
    WorkspaceStore::put_in(
        &mut tx,
        Table::Settings,
        &json!({"id":INSTALLED,"language":language}),
    )
    .await?;
    grant.authorize_owner(state).await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    Ok(())
}

struct Teachers<'a> {
    store: &'a WorkspaceStore,
    owner: &'a str,
    language: &'a str,
    profiles: Vec<Value>,
    names: HashSet<String>,
}

impl Teachers<'_> {
    async fn member(
        &mut self,
        conn: &mut SqliteConnection,
        member: &Value,
        grade: u8,
        template: &str,
    ) -> Result<Value> {
        let key = member["key"].as_str().expect("checked-in subject key");
        let source = json!({"grade":grade,"subjectKey":key});
        let matching = self.profiles.iter().find(|agent| {
            let owned = agent.get("sharedBot").is_none()
                && agent.get("groupMemberBot").is_none()
                && agent["ownerUserId"]
                    .as_str()
                    .is_none_or(|owner| owner == self.owner);
            let same_profile = ["name", "role", "instructions"]
                .iter()
                .all(|field| agent[*field] == member[*field]);
            owned && (agent["schoolTutor"] == source || same_profile)
        });
        if let Some(agent) = matching {
            return Ok(agent["id"].clone());
        }
        let mut profile = member.clone();
        let fields = profile.as_object_mut().expect("checked-in school profile");
        for field in ["key", "kind", "assignment"] {
            fields.remove(field);
        }
        let original = member["name"].as_str().expect("checked-in tutor name");
        profile["name"] = json!(team_builder::unique_name(original, &mut self.names));
        let mut agent = mutations::prepare_profile(self.store, conn, &profile, self.owner).await?;
        agent["schoolTutor"] = source;
        WorkspaceStore::put_in(conn, Table::Agents, &agent).await?;
        foundation_skills::ensure(conn, &agent, Some(self.language)).await?;
        let packs = starter_skills::team(template, key, self.language)?;
        let id = agent["id"].clone();
        starter_skills::install(conn, &packs, &id).await?;
        self.profiles.push(agent);
        Ok(id)
    }
}
