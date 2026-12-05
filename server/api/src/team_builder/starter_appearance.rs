use crate::{
    error::{ApiError, Result},
    workspace::{Table, WorkspaceStore, profiles},
};
use serde_json::{Value, json};
use sqlx::SqliteConnection;

const MIGRATION: &str = "starter-member-appearance-v1";

// The retired automatic installer stored only grade/subject on the Bot itself.
// These are the shipped defaults used by that installer, in both languages.
fn school_original(key: &str) -> Option<Value> {
    let (shape, color) = match key {
        "chinese" => ("leaf", "#18816e"),
        "math" => ("orb", "#2868a2"),
        "english" => ("arch", "#986027"),
        "science" => ("gem", "#327b78"),
        "biology" => ("leaf", "#43834f"),
        "geography" => ("gem", "#287e85"),
        "history-civics" | "humanities" => ("drop", "#a8594b"),
        "physics" => ("spark", "#6951a2"),
        "bio-geography" | "chem-bio" => ("gem", "#377d73"),
        "chemistry" => ("gem", "#3a7d71"),
        _ => return None,
    };
    Some(json!({"avatar":shape,"color":color}))
}

async fn update_default(
    conn: &mut SqliteConnection,
    mut agent: Value,
    original: &Value,
    replacement: &Value,
) -> Result<()> {
    // Presence (including deliberate resets to null) is enough to retain user choices.
    if [
        "sharedBot",
        "groupMemberBot",
        "systemBot",
        "avatarImageId",
        "customAvatarTheme",
        "useCustomAvatarTheme",
    ]
    .into_iter()
    .chain(profiles::AVATAR_DETAILS)
    .any(|key| agent.get(key).is_some() || original.get(key).is_some())
        || agent["avatar"] != original["avatar"]
        || agent["color"] != original["color"]
        || replacement["avatarTheme"].as_str().is_none()
    {
        return Ok(());
    }
    for key in ["avatar", "color"]
        .into_iter()
        .chain(profiles::AVATAR_DETAILS)
    {
        if let Some(value) = replacement.get(key) {
            agent[key] = value.clone();
        }
    }
    agent["configRevision"] = json!(uuid::Uuid::new_v4().to_string());
    WorkspaceStore::put_in(conn, Table::Agents, &agent)
        .await
        .map(|_| ())
}

pub(super) async fn migrate(conn: &mut SqliteConnection) -> Result<()> {
    if WorkspaceStore::get_in(conn, Table::Settings, MIGRATION)
        .await?
        .is_some()
    {
        return Ok(());
    }

    let seeded: Vec<String> = sqlx::query_scalar(
        "SELECT data FROM agents WHERE json_type(data,'$.schoolTutor') = 'object'",
    )
    .fetch_all(&mut *conn)
    .await?;
    for row in seeded {
        let agent: Value =
            serde_json::from_str(&row).map_err(|_| ApiError::new(409, "工作空间数据格式无效。"))?;
        let (Some(grade @ 1..=12), Some(key)) = (
            agent["schoolTutor"]["grade"].as_u64(),
            agent["schoolTutor"]["subjectKey"].as_str(),
        ) else {
            continue;
        };
        let (Some(original), Some(replacement)) = (
            school_original(key),
            super::starters::catalog_member("en", &format!("school-grade-{grade:02}"), key),
        ) else {
            continue;
        };
        update_default(conn, agent, &original, replacement).await?;
    }

    let committed: Vec<String> = sqlx::query_scalar(
        "SELECT data FROM bot_team_plans WHERE json_extract(data,'$.plan.status') = 'committed' AND json_type(data,'$.starterMembers') = 'array'",
    ).fetch_all(&mut *conn).await?;
    for row in committed {
        let record = super::store::decode(row)?;
        let (Some(id), Some(lang), Some(owner), Some(stock), Some(draft), Some(created)) = (
            super::starters::template_id(&record),
            record["template"]["language"].as_str(),
            record["createdBy"].as_str(),
            record["starterMembers"].as_array(),
            record["plan"]["draft"]["members"].as_array(),
            record["plan"]["result"]["createdAgentIds"].as_array(),
        ) else {
            continue;
        };
        // commit records exactly the new Bot IDs in create-member order, independently of lead order.
        let new_members = draft.iter().filter(|member| member["kind"] == "create");
        if new_members.clone().count() != created.len() {
            continue;
        }
        for (member, agent_id) in new_members.zip(created) {
            let (Some(key), Some(agent_id)) = (member["key"].as_str(), agent_id.as_str()) else {
                continue;
            };
            if !stock.iter().any(|original| original == member) {
                continue;
            }
            let Some(replacement) = super::starters::catalog_member(lang, id, key) else {
                continue;
            };
            let Some(agent) = WorkspaceStore::get_in(conn, Table::Agents, agent_id).await? else {
                continue;
            };
            if agent["ownerUserId"] == owner {
                update_default(conn, agent, member, replacement).await?;
            }
        }
    }

    WorkspaceStore::put_in(conn, Table::Settings, &json!({"id":MIGRATION,"value":true}))
        .await
        .map(|_| ())
}
