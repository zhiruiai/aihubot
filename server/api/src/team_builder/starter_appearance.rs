use crate::{
    error::{ApiError, Result},
    workspace::{Table, WorkspaceStore},
};
use serde_json::{Value, json};
use sqlx::SqliteConnection;
use std::sync::LazyLock;

const MIGRATION: &str = "starter-member-appearance-v2";
const V1: &str = "starter-member-appearance-v1";
const THEMED_FIELDS: [&str; 3] = ["avatarTheme", "avatarMaterial", "avatarEyeColor"];
// Only the language-independent appearance of the retired, themed release.
static THEMED: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("starter_appearance_v1.json"))
        .expect("valid v1 avatar defaults")
});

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

fn themed_stock(id: &str, key: &str, current: &Value) -> Option<Value> {
    let values = THEMED[id][key].as_array()?;
    Some(
        json!({"avatar":values[0],"avatarTheme":values[1],"avatarMaterial":values[2],"avatarEyeColor":values[3],"color":current["color"]}),
    )
}

// Only rewrite values inherited from the corresponding role. A user may have changed
// individual colors, materials or eyes, or uploaded a photo independently.
fn inherit_current(target: &mut Value, original: &Value, current: &Value) -> bool {
    let mut changed = false;
    for key in ["avatar", "color"].into_iter().chain(THEMED_FIELDS) {
        let old = original.get(key);
        if old.is_none() || target.get(key) != old || old == current.get(key) {
            continue;
        }
        if let Some(new) = current.get(key) {
            target[key] = new.clone();
        } else {
            target.as_object_mut().unwrap().remove(key);
        }
        changed = true;
    }
    changed
}

async fn update_agent(
    conn: &mut SqliteConnection,
    mut agent: Value,
    original: &Value,
    current: &Value,
    previously_migrated: bool,
    id: &str,
    key: &str,
) -> Result<()> {
    if ["sharedBot", "groupMemberBot", "systemBot"]
        .iter()
        .any(|&field| agent.get(field).is_some())
    {
        return Ok(());
    }
    // v1 assigned all three themed fields together, without updating older saved plans.
    // Require corroborating fields so a single hand-picked theme is never mistaken for it.
    let prior = themed_stock(id, key, current).filter(|prior| {
        previously_migrated
            && original["avatarTheme"].is_null()
            && THEMED_FIELDS
                .iter()
                .filter(|&&k| agent[k] == prior[k])
                .count()
                >= 2
    });
    if inherit_current(&mut agent, prior.as_ref().unwrap_or(original), current) {
        agent["configRevision"] = json!(uuid::Uuid::new_v4().to_string());
        WorkspaceStore::put_in(conn, Table::Agents, &agent).await?;
    }
    Ok(())
}

fn same_role(member: &Value, stock: &Value) -> bool {
    ["kind", "key", "name", "role", "description", "instructions"]
        .iter()
        .all(|&k| member[k] == stock[k])
}

async fn migrate_ready(conn: &mut SqliteConnection, record: &mut Value) -> Result<()> {
    let (Some(id), Some(lang), Some(stock), Some(draft)) = (
        super::starters::template_id(record),
        record["template"]["language"].as_str(),
        record["starterMembers"].as_array(),
        record["plan"]["draft"]["members"].as_array(),
    ) else {
        return Ok(());
    };
    let (mut stock, mut draft) = (stock.clone(), draft.clone());
    let mut changed = false;
    for original in &mut stock {
        let Some(current) = original["key"]
            .as_str()
            .and_then(|key| super::starters::catalog_member(lang, id, key))
        else {
            continue;
        };
        if let Some(member) = draft.iter_mut().find(|member| same_role(member, original)) {
            changed |= inherit_current(member, original, current);
        }
        let baseline = original.clone();
        changed |= inherit_current(original, &baseline, current);
    }
    if changed {
        record["starterMembers"] = Value::Array(stock);
        record["plan"]["draft"]["members"] = Value::Array(draft);
        super::store::stamp(record);
        super::store::save(conn, record).await?;
    }
    Ok(())
}

pub(super) async fn migrate(conn: &mut SqliteConnection) -> Result<()> {
    if WorkspaceStore::get_in(conn, Table::Settings, MIGRATION)
        .await?
        .is_some()
    {
        return Ok(());
    }

    let previously_migrated = WorkspaceStore::get_in(conn, Table::Settings, V1)
        .await?
        .is_some();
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
        let id = format!("school-grade-{grade:02}");
        let key = key.to_owned();
        let (Some(original), Some(replacement)) = (
            school_original(&key),
            super::starters::catalog_member("en", &id, &key),
        ) else {
            continue;
        };
        update_agent(
            conn,
            agent,
            &original,
            replacement,
            previously_migrated,
            &id,
            &key,
        )
        .await?;
    }

    let plans: Vec<String> = sqlx::query_scalar(
        "SELECT data FROM bot_team_plans WHERE json_extract(data,'$.plan.status') IN ('committed','ready') AND json_type(data,'$.starterMembers') = 'array'",
    ).fetch_all(&mut *conn).await?;
    for row in plans {
        let mut record = super::store::decode(row)?;
        if record["plan"]["status"] == "ready" {
            migrate_ready(conn, &mut record).await?;
            continue;
        }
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
            let Some(original) = stock.iter().find(|original| same_role(member, original)) else {
                continue;
            };
            let Some(replacement) = super::starters::catalog_member(lang, id, key) else {
                continue;
            };
            let Some(agent) = WorkspaceStore::get_in(conn, Table::Agents, agent_id).await? else {
                continue;
            };
            if agent["ownerUserId"] == owner {
                // Exclude fields the owner already changed in the plan before creation.
                let mut inherited = original.clone();
                inherited
                    .as_object_mut()
                    .unwrap()
                    .retain(|k, v| member.get(k) == Some(v));
                update_agent(
                    conn,
                    agent,
                    &inherited,
                    replacement,
                    previously_migrated && original == member,
                    id,
                    key,
                )
                .await?;
            }
        }
    }

    WorkspaceStore::put_in(conn, Table::Settings, &json!({"id":MIGRATION,"value":true}))
        .await
        .map(|_| ())
}
