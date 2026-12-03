use super::knowledge;
use crate::error::{ApiError, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use sqlx::SqliteConnection;
use std::sync::LazyLock;

static EN: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../../mobile/assets/skills/en.json")).unwrap()
});
static ZH: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../../mobile/assets/skills/zh.json")).unwrap()
});
static RESOURCES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../shared/skill-workflow-resources.json"
    ))
    .unwrap()
});
pub(crate) fn catalog(language: &str) -> &'static [Value] {
    let catalog = if language == "zh-CN" { &*ZH } else { &*EN };
    catalog.as_array().expect("checked-in skill catalog")
}

pub(crate) fn recipe(id: &str, language: &str) -> Option<&'static Value> {
    catalog(language).iter().find(|item| item["id"] == id)
}

/// Inline the human-readable package resources when the Bot looks up publishing guidance.
pub(crate) fn markdown_resources(id: &str) -> serde_json::Map<String, Value> {
    RESOURCES[id]["files"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(path, _)| path.ends_with(".md"))
        .map(|(path, content)| (path.clone(), content.clone()))
        .collect()
}

/// The same package bytes and frontmatter used by the Web and mobile catalog.
pub(crate) fn package(id: &str, language: &str, agent_id: &Value) -> Result<Value> {
    if !matches!(language, "en" | "zh-CN") {
        return Err(ApiError::bad("技能语言无效。"));
    }
    let recipe = recipe(id, language).ok_or_else(|| ApiError::bad("内置技能包不存在。"))?;
    let resources = &RESOURCES[id];
    let mut frontmatter = json!({"metadata":{"title":recipe["name"],"source":resources["source"]}});
    for key in ["license", "compatibility"] {
        if let Some(value) = resources.get(key) {
            frontmatter[key] = value.clone();
        }
    }
    let files: Vec<Value> = resources["files"].as_object().unwrap().iter()
        .map(|(path, content)| json!({"path":path,"base64":STANDARD.encode(content.as_str().unwrap())}))
        .collect();
    Ok(json!({
        "agentId":agent_id,"name":id,"description":recipe["description"],
        "content":format!("{}\n\n{}\n",recipe["content"].as_str().unwrap().trim_end(),resources["instruction"][language].as_str().unwrap()),
        "skillPackage":{"root":id,"frontmatter":frontmatter,"files":files}
    }))
}

pub(crate) async fn install(conn: &mut SqliteConnection, body: &Value) -> Result<Value> {
    let mut skill = knowledge::stage_skill(conn, body, None).await?;
    knowledge::activate_skill(conn, &mut skill, &[], true).await?;
    Ok(skill)
}
