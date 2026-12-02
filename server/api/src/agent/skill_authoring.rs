use super::{
    authority::ExecutionAccess, registry::ActiveRun, run_context::direct, tools::check_fence,
};
use crate::{
    db::{State, iso, now},
    error::{ApiError, Result, only_fields, text},
    workspace::{Table, WorkspaceStore, github_skills, knowledge, workflow_skills},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use sqlx::SqliteConnection;

pub(super) fn definitions() -> [Value; 2] {
    [
        json!({
            "name":"find_skills",
            "description":"Find reviewed skills by query, or offer a public GitHub Agent Skills directory for download by passing github instead. Research the original repository and verify the SKILL.md path before suggesting an external package. The owner can download the package, inspect its pinned source and files, and choose a target Bot using the chat card. This lookup never installs or executes anything.",
            "parameters":{"type":"object","additionalProperties":false,"properties":{
                "query":{"type":"string","maxLength":200},
                "github":{"type":"object","additionalProperties":false,"properties":{
                    "repository":{"type":"string","description":"Exact GitHub owner/repo"},
                    "directory":{"type":"string","description":"Repository-relative directory containing SKILL.md, empty for repository root"},
                    "revision":{"type":"string","description":"Optional immutable 40-hex commit; defaults to current HEAD at review"}
                },"required":["repository","directory"]},
                "language":{"type":"string","enum":["zh-CN","en"]},
                "offset":{"type":"integer","minimum":0}
            }}
        }),
        json!({
            "name":"propose_skill",
            "description":"Create a complete proposed Agent Skills package for this Bot, for the owner to inspect and enable. Supply the SKILL.md body in content plus actual supporting files as UTF-8 text. The server generates the YAML frontmatter and SKILL.md; do not include a second SKILL.md file. Include scripts, references or reusable assets, not just a description. The proposal never executes code, installs dependencies or grants tools. Preserve upstream license notices when adapting a package.",
            "parameters":{"type":"object","additionalProperties":false,"properties":{
                "name":{"type":"string","minLength":1,"maxLength":64},
                "description":{"type":"string","minLength":1,"maxLength":1024},
                "content":{"type":"string","minLength":1,"maxLength":16000},
                "license":{"type":"string","minLength":1,"maxLength":1024},
                "compatibility":{"type":"string","minLength":1,"maxLength":500},
                "files":{"type":"array","minItems":1,"maxItems":30,"items":{
                    "type":"object","additionalProperties":false,
                    "properties":{"path":{"type":"string","maxLength":320},"content":{"type":"string","maxLength":64000}},
                    "required":["path","content"]
                }}
            },"required":["name","description","content","files"]}
        }),
    ]
}

pub(super) fn find(args: &Value) -> Result<Value> {
    if let Some(github) = args.get("github") {
        only_fields(args, &["github", "language"])?;
        let (repository, directory, _) = github_skills::source(github)?;
        let name = if directory.is_empty() {
            repository
        } else {
            directory.rsplit('/').next().unwrap_or(directory)
        };
        return Ok(
            json!({"github":github,"items":[{"name":name,"repository":repository,"directory":directory,"status":"pending-download"}]}),
        );
    }
    only_fields(args, &["query", "language", "offset"])?;
    let language = match args.get("language") {
        None => "zh-CN",
        Some(value) => value
            .as_str()
            .ok_or_else(|| ApiError::bad("技能目录语言无效。"))?,
    };
    if !matches!(language, "zh-CN" | "en") {
        return Err(ApiError::bad("技能目录语言无效。"));
    }
    let query = args["query"].as_str().unwrap_or("");
    if query.chars().count() > 200 || args.get("query").is_some_and(|v| !v.is_string()) {
        return Err(ApiError::bad("技能检索词无效。"));
    }
    let offset = args
        .get("offset")
        .map_or(Some(0), Value::as_u64)
        .filter(|n| *n <= 10_000)
        .ok_or_else(|| ApiError::bad("技能目录分页无效。"))? as usize;
    let words = query
        .to_lowercase()
        .split_whitespace()
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let matches = workflow_skills::catalog(language)
        .iter()
        .filter(|item| {
            let haystack = format!(
                "{} {} {} {}",
                item["id"], item["name"], item["description"], item["content"]
            )
            .to_lowercase();
            words.iter().all(|word| haystack.contains(word))
        })
        .collect::<Vec<_>>();
    let mut entries = Vec::new();
    for item in matches.iter().skip(offset).take(8) {
        let body =
            workflow_skills::package(item["id"].as_str().unwrap_or(""), language, &Value::Null)?;
        let meta = &body["skillPackage"]["frontmatter"];
        let mut files = vec![json!("SKILL.md")];
        files.extend(
            body["skillPackage"]["files"]
                .as_array()
                .unwrap()
                .iter()
                .map(|f| f["path"].clone()),
        );
        entries.push(json!({"id":item["id"],"name":item["name"],"description":item["description"],
            "license":meta["license"],"source":meta["metadata"]["source"],"compatibility":meta["compatibility"],
            "files":files,"status":"available","installation":"owner-selects-in-skill-library"}));
    }
    Ok(json!({"items":entries,"matched":matches.len(),"nextOffset":
        (offset + entries.len() < matches.len()).then_some(offset + entries.len())}))
}

/// Display installation candidates only in the owner’s direct chat with the skill assistant.
pub(super) async fn publish_find_result(
    state: &State,
    access: &ExecutionAccess,
    store: &WorkspaceStore,
    active: &ActiveRun,
    generation: u64,
    output: &Value,
) -> Result<Option<String>> {
    let items = output["items"]
        .as_array()
        .expect("built-in catalog results");
    if items.is_empty()
        || active.kind != "user"
        || active.depth != 0
        || active.background
        || !access.as_user().is_some_and(|actor| actor.is_owner)
    {
        return Ok(None);
    }
    let agent = store.get(Table::Agents, &active.agent_id).await?;
    if !agent
        .as_ref()
        .is_some_and(|agent| crate::workspace::system_bots::is_skill_assistant(&agent["systemBot"]))
    {
        return Ok(None);
    }
    let id = if let Some(github) = output.get("github") {
        use sha2::{Digest, Sha256};
        format!(
            "skill-results-{}-{}",
            active.root_run_id,
            hex::encode(Sha256::digest(github.to_string()))
        )
    } else {
        format!("skill-results-{}", active.root_run_id)
    };
    let mut tx = store.begin().await?;
    let Some(mut chat) =
        WorkspaceStore::get_in(&mut tx, Table::Conversations, &active.conversation_id)
            .await?
            .filter(|chat| direct(chat, &active.agent_id))
    else {
        return Ok(None);
    };
    if WorkspaceStore::get_in(&mut tx, Table::Messages, &id)
        .await?
        .is_some()
    {
        return Ok(None);
    }
    let ids: Vec<_> = items
        .iter()
        .take(3)
        .map(|item| item["id"].clone())
        .collect();
    let stamp = iso(now());
    let mut message = json!({
        "id":id,"conversationId":active.conversation_id,"agentId":active.agent_id,
        "role":"assistant","kind":"skill_results","content":items[0]["name"],"status":"done",
        "createdAt":stamp,"metadata":{"skillResults":{"agentId":active.agent_id,"skillIds":ids}}
    });
    if let Some(github) = output.get("github") {
        message["metadata"]["skillResults"] = json!({"agentId":active.agent_id,"github":github});
    }
    super::threads::stamp(&mut message, active.thread_root_id.as_deref());
    chat["updatedAt"] = json!(stamp);
    WorkspaceStore::put_in(&mut tx, Table::Messages, &message).await?;
    WorkspaceStore::put_in(&mut tx, Table::Conversations, &chat).await?;
    access.authorize_owner(state).await?;
    active.family.authorize(state).await?;
    check_fence(active, generation)?;
    tx.commit().await?;
    store.emit("message", message);
    store.emit("update", json!({}));
    Ok(Some(id))
}

fn body(agent_id: &str, args: &Value) -> Result<Value> {
    only_fields(
        args,
        &[
            "name",
            "description",
            "content",
            "license",
            "compatibility",
            "files",
        ],
    )?;
    let files = args["files"]
        .as_array()
        .filter(|files| !files.is_empty() && files.len() <= 30)
        .ok_or_else(|| ApiError::bad("请为技能包提供至少一个实际的脚本、参考或资源文件。"))?;
    let mut encoded = Vec::new();
    let mut total = 0;
    for file in files {
        only_fields(file, &["path", "content"])?;
        let path = text(&file["path"], "技能文件路径", 320)?;
        let content = file["content"]
            .as_str()
            .filter(|value| value.len() <= 256 * 1024 && !value.contains('\0'))
            .ok_or_else(|| ApiError::bad("技能文件必须是有界的 UTF-8 文本。"))?;
        total += content.len();
        if total > 768 * 1024 {
            return Err(ApiError::bad("技能包资源总大小超出限制。"));
        }
        encoded.push(json!({"path":path,"base64":STANDARD.encode(content)}));
    }
    let mut frontmatter = json!({"metadata":{"created-with":"aihubot"}});
    for key in ["license", "compatibility"] {
        if let Some(value) = args.get(key) {
            frontmatter[key] = value.clone();
        }
    }
    Ok(
        json!({"agentId":agent_id,"name":text(&args["name"],"技能名称",64)?,
        "description":text(&args["description"],"技能说明",1024)?,
        "content":text(&args["content"],"技能内容",16000)?,
        "skillPackage":{"root":args["name"],"frontmatter":frontmatter,"files":encoded}}),
    )
}

pub(super) async fn propose(
    conn: &mut SqliteConnection,
    agent_id: &str,
    args: &Value,
) -> Result<Value> {
    knowledge::stage_skill(conn, &body(agent_id, args)?, None).await
}

pub(super) fn review_message(active: &ActiveRun, skill: &Value) -> Value {
    let skill_id = skill["id"].as_str().expect("persisted skill has an ID");
    let mut message = json!({
        "id": format!("skill-proposal-{skill_id}"),
        "conversationId": active.conversation_id,
        "agentId": active.agent_id,
        "role": "assistant",
        "kind": "skill_proposal",
        "content": skill["name"],
        "status": "done",
        "createdAt": skill["createdAt"],
        "metadata": {"skillProposal": {
            "kind":"authored", "skillId":skill_id, "agentId":active.agent_id,
            "name":skill["name"], "version":skill["version"]
        }}
    });
    super::threads::stamp(&mut message, active.thread_root_id.as_deref());
    message
}

#[cfg(test)]
#[path = "../../tests/unit/agent/skill_authoring.rs"]
mod tests;
