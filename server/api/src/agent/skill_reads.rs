use super::authority::ExecutionAccess;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

// Display what the worker actually received. Installed skills, catalog lookups and
// model-authored summaries are not execution evidence.
#[derive(Default)]
pub(super) struct SkillReads {
    entries: BTreeMap<String, ReadPackage>,
    truncated: bool,
}

#[derive(Serialize)]
struct ReadPackage {
    name: String,
    version: u64,
    files: BTreeSet<String>,
}

impl SkillReads {
    pub fn record(&mut self, grant: &ExecutionAccess, tool: &str, result: &Value) {
        if grant.shared().is_some() || grant.conversation_scope().is_some() {
            return;
        }
        let key = match tool {
            "read_skill" => "id",
            "read_skill_resource" => "skillId",
            _ => return,
        };
        // An EOF-only page may succeed without returning any reference material.
        if result["content"].as_str().is_none_or(str::is_empty) {
            return;
        }
        let (Some(id), Some(name), Some(version)) = (
            result[key].as_str(),
            result["name"].as_str(),
            result["version"].as_u64(),
        ) else {
            return;
        };
        if self.entries.len() >= 8 && !self.entries.contains_key(id) {
            self.truncated = true;
            return;
        }
        let entry = self
            .entries
            .entry(id.to_owned())
            .or_insert_with(|| ReadPackage {
                name: name.to_owned(),
                version,
                files: BTreeSet::new(),
            });
        if let Some(path) = result["path"].as_str() {
            if entry.files.len() < 12 {
                entry.files.insert(path.to_owned());
            } else if !entry.files.contains(path) {
                self.truncated = true;
            }
        }
    }

    pub fn attach(&self, message: &mut Value) {
        if !self.entries.is_empty() {
            message["metadata"]["skillReads"] = json!({
                "packages": self.entries.values().collect::<Vec<_>>(),
                "truncated": self.truncated
            });
        }
    }
}
