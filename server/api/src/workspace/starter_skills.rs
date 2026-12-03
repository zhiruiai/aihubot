use super::foundation_skills::FOUNDATION_V1;
use crate::error::{ApiError, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::SqliteConnection;
use std::{
    collections::{BTreeSet, HashSet},
    sync::LazyLock,
};

static CATALOG: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../../shared/starter-skill-packs.json"))
        .expect("The checked-in starter skill catalog is valid JSON")
});

pub(crate) static FOUNDATION: LazyLock<Vec<&'static str>> = LazyLock::new(|| {
    CATALOG["foundation"]
        .as_array()
        .expect("checked-in foundation")
        .iter()
        .map(|id| id.as_str().expect("checked-in foundation ID"))
        .collect()
});

// Reuse the same package precedence as the starter and team catalogs.
pub(crate) static SPECIALTIES: LazyLock<BTreeSet<&'static str>> = LazyLock::new(|| {
    super::workflow_skills::catalog("en")
        .iter()
        .filter_map(|recipe| recipe["id"].as_str())
        .chain(
            CATALOG["packs"]
                .as_object()
                .expect("checked-in packs")
                .keys()
                .map(String::as_str),
        )
        .filter(|id| !FOUNDATION.contains(id))
        .collect()
});

/// Use the same localized titles as the installation review when presenting package choices.
pub(super) fn specialty_titles(language: &str) -> String {
    SPECIALTIES
        .iter()
        .map(|id| {
            let pack = resolve(id, language).expect("checked-in specialist package");
            format!(
                "{id} ({})",
                pack.text["name"].as_str().expect("checked-in title")
            )
        })
        .collect::<Vec<_>>()
        .join(", ")
}

pub(crate) const MAX_SPECIALTIES: usize = 6;

pub(super) fn specialties(ids: &[String], language: &str) -> Result<Vec<Pack>> {
    let invalid =
        || ApiError::bad("请选择最多六项不同的内置专业技能。").with_code("INVALID_BOT_SKILLS");
    if ids.len() > MAX_SPECIALTIES {
        return Err(invalid());
    }
    let mut seen = HashSet::new();
    ids.iter()
        .map(|id| {
            // Older clients and saved proposals may explicitly select a promoted package.
            let &key = SPECIALTIES
                .get(id.as_str())
                .or_else(|| {
                    FOUNDATION
                        .iter()
                        .find(|&&key| key == id && !FOUNDATION_V1.contains(&key))
                })
                .ok_or_else(invalid)?;
            if !seen.insert(key) {
                return Err(invalid());
            }
            resolve(key, language)
        })
        .collect()
}

fn unavailable() -> ApiError {
    ApiError::new(500, "内置技能包暂不可用。").with_code("STARTER_SKILL_UNAVAILABLE")
}

pub(crate) struct Pack {
    id: &'static str,
    text: &'static Value,
    artifact_path: &'static str,
    artifact_content: &'static str,
    chinese: bool,
    workflow: bool,
}

impl Pack {
    pub(crate) fn summary(&self) -> Value {
        json!({"id":self.id,"name":self.text["name"],"description":self.text["description"]})
    }

    pub(crate) fn fingerprint(&self) -> String {
        if self.workflow {
            let body = super::workflow_skills::package(
                self.id,
                if self.chinese { "zh-CN" } else { "en" },
                &Value::Null,
            )
            .expect("checked-in workflow package");
            return hex::encode(Sha256::digest(body.to_string()));
        }
        hex::encode(Sha256::digest(
            json!([
                2,
                self.id,
                self.text,
                self.artifact_path,
                self.artifact_content
            ])
            .to_string(),
        ))
    }
}

pub(super) fn selected(entry: &'static Value, language: &str) -> Result<Vec<Pack>> {
    let mut seen = HashSet::new();
    entry
        .as_array()
        .filter(|ids| !ids.is_empty())
        .ok_or_else(unavailable)?
        .iter()
        .map(|entry| {
            let id = entry
                .as_str()
                .filter(|id| seen.insert(*id))
                .ok_or_else(unavailable)?;
            resolve(id, language)
        })
        .collect()
}

pub(super) fn resolve(id: &'static str, language: &str) -> Result<Pack> {
    let pack = &CATALOG["packs"][id];
    if pack.is_null() {
        let text = super::workflow_skills::recipe(id, language).ok_or_else(unavailable)?;
        return Ok(Pack {
            id,
            text,
            artifact_path: "",
            artifact_content: "",
            chinese: language == "zh-CN",
            workflow: true,
        });
    }
    let text = &pack["locales"][language];
    if !text["name"].is_string()
        || !text["description"].is_string()
        || !text["instructions"].is_string()
        || text["checklist"].as_array().is_none_or(Vec::is_empty)
    {
        return Err(unavailable());
    }
    Ok(Pack {
        id,
        text,
        artifact_path: pack["artifact"]["path"].as_str().ok_or_else(unavailable)?,
        artifact_content: pack["artifact"]["content"]
            .as_str()
            .ok_or_else(unavailable)?,
        chinese: language == "zh-CN",
        workflow: false,
    })
}

pub(super) fn bot(id: &str, language: &str) -> Result<Vec<Pack>> {
    selected(&CATALOG["bots"][id], language)
}

pub(crate) fn team(id: &str, key: &str, language: &str) -> Result<Vec<Pack>> {
    selected(&CATALOG["teams"][id][key], language)
}

pub(crate) async fn install(
    conn: &mut SqliteConnection,
    packs: &[Pack],
    agent_id: &Value,
) -> Result<Vec<Value>> {
    let mut installed = Vec::with_capacity(packs.len());
    for pack in packs {
        if !FOUNDATION.contains(&pack.id) {
            let body = pack.body(agent_id)?;
            installed.push(super::workflow_skills::install(conn, &body).await?);
        }
    }
    Ok(installed)
}

impl Pack {
    pub(super) fn body(&self, agent_id: &Value) -> Result<Value> {
        if self.workflow {
            return super::workflow_skills::package(
                self.id,
                if self.chinese { "zh-CN" } else { "en" },
                agent_id,
            );
        }
        let title = self.text["name"].as_str().ok_or_else(unavailable)?;
        let instructions = self.text["instructions"].as_str().ok_or_else(unavailable)?;
        let (direction, section) = if self.chinese {
            (
                "交付前核对[检查清单](references/checklist.md)，按清单报告已完成项和遗留项。",
                "交付检查清单",
            )
        } else {
            (
                "Before handoff, read the [checklist](references/checklist.md) and report completed checks and open items.",
                "Delivery checklist",
            )
        };
        let artifact_direction = if self.chinese {
            format!("使用[工作模板]({})记录交付结果。", self.artifact_path)
        } else {
            format!(
                "Use the [working template]({}) to record the deliverable.",
                self.artifact_path
            )
        };
        let mut checklist = format!("# {title}\n\n## {section}\n\n");
        for item in self.text["checklist"].as_array().ok_or_else(unavailable)? {
            let item = item
                .as_str()
                .filter(|item| !item.trim().is_empty())
                .ok_or_else(unavailable)?;
            checklist.push_str(&format!("- [ ] {item}\n"));
        }
        let manifest = json!({
            "root": self.id,
            "frontmatter": {
                "license": "MIT",
                "metadata": {"title":title,"source":"bambooshift-starter"}
            },
            "files": [
                {"path":"references/checklist.md","base64":STANDARD.encode(checklist)},
                {"path":self.artifact_path,"base64":STANDARD.encode(self.artifact_content)}
            ]
        });
        Ok(json!({
            "agentId":agent_id,"name":self.id,"description":self.text["description"],
            "content":format!("{instructions}\n\n{direction} {artifact_direction}\n"),"skillPackage":manifest
        }))
    }
}
