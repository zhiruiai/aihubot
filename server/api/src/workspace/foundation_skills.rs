use super::{
    Table, WorkspaceStore, knowledge,
    skill_packages::{self, Package},
    starter_skills,
};
use crate::{
    db::{iso, now},
    error::{ApiError, Result},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::SqliteConnection;
use std::{collections::HashSet, sync::LazyLock};

// A v1 Bot already received these packages. Missing rows may be intentional deletions.
pub(super) const FOUNDATION_V1: &[&str] = &[
    "web-research",
    "browser-use",
    "computer-use",
    "agent-desktop",
];
const VERSION: u64 = 2;

pub(super) async fn initialize(conn: &mut SqliteConnection) -> Result<()> {
    sqlx::query("CREATE TABLE IF NOT EXISTS foundation_package_files (package_hash TEXT NOT NULL, path TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY(package_hash,path))")
        .execute(&mut *conn).await?;
    sqlx::query("CREATE INDEX IF NOT EXISTS skills_foundation_hash ON skills(json_extract(data,'$.foundationPackageHash')) WHERE json_extract(data,'$.foundationPackageHash') IS NOT NULL")
        .execute(&mut *conn).await?;
    sqlx::query("CREATE VIEW IF NOT EXISTS skill_package_resources AS
        SELECT skill_id,path,content FROM skill_package_files
        UNION ALL
        SELECT s.id AS skill_id,f.path,f.content FROM skills s
        JOIN foundation_package_files f ON f.package_hash=json_extract(s.data,'$.foundationPackageHash')")
        .execute(&mut *conn).await?;
    sqlx::query("CREATE TRIGGER IF NOT EXISTS release_foundation_package AFTER DELETE ON skills
        WHEN json_extract(OLD.data,'$.foundationPackageHash') IS NOT NULL BEGIN
        DELETE FROM foundation_package_files WHERE package_hash=json_extract(OLD.data,'$.foundationPackageHash')
        AND NOT EXISTS (SELECT 1 FROM skills WHERE json_extract(data,'$.foundationPackageHash')=json_extract(OLD.data,'$.foundationPackageHash'));
        END").execute(conn).await?;
    Ok(())
}

struct Builtin {
    package: Package,
    manifest: Value,
    hash: String,
}

fn compile(language: &str) -> Vec<Builtin> {
    starter_skills::FOUNDATION
        .iter()
        .map(|id| {
            let body = starter_skills::resolve(id, language)
                .and_then(|pack| pack.body(&Value::Null))
                .expect("checked-in foundation package");
            let package =
                Package::parse(&body, &body["skillPackage"]).expect("valid foundation package");
            let manifest = package.manifest();
            let hash = hex::encode(Sha256::digest(manifest.to_string()));
            Builtin {
                package,
                manifest,
                hash,
            }
        })
        .collect()
}

static ZH: LazyLock<Vec<Builtin>> = LazyLock::new(|| compile("zh-CN"));
static EN: LazyLock<Vec<Builtin>> = LazyLock::new(|| compile("en"));

/// Legacy installations have ordinary version rows, without the shared storage marker.
pub(crate) fn is_foundation(skill: &Value) -> bool {
    if skill["foundationPackageHash"].is_string() {
        return true;
    }
    let Some(root) = skill["skillPackage"]["root"].as_str() else {
        return false;
    };
    if !starter_skills::FOUNDATION.contains(&root) {
        return false;
    }
    [&*EN, &*ZH].into_iter().flatten().any(|builtin| {
        builtin.package.name == root
            && skill["name"] == root
            && skill["description"] == builtin.package.description
            && skill["skillPackage"] == builtin.manifest
            && skill["content"] == builtin.package.content
    })
}

impl Builtin {
    async fn activate(&self, conn: &mut SqliteConnection, skill: &mut Value) -> Result<()> {
        let stored: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM foundation_package_files WHERE package_hash=?)",
        )
        .bind(&self.hash)
        .fetch_one(&mut *conn)
        .await?;
        if !stored {
            for (path, bytes) in &self.package.files {
                sqlx::query(
                    "INSERT INTO foundation_package_files(package_hash,path,content) VALUES(?,?,?)",
                )
                .bind(&self.hash)
                .bind(path)
                .bind(bytes)
                .execute(&mut *conn)
                .await?;
            }
        }
        skill["name"] = json!(self.package.name);
        skill["description"] = json!(self.package.description);
        skill["content"] = json!(self.package.content);
        skill["skillPackage"] = self.manifest.clone();
        skill["foundationPackageHash"] = json!(self.hash);
        skill["isFoundation"] = json!(true);
        knowledge::activate_skill(conn, skill, &[], true).await
    }
}

/// A published blueprint carries reviewed text without attachments. Restore the
/// bundled files only if that text matches a shipped foundation package exactly.
pub(crate) async fn persist_template_text(
    conn: &mut SqliteConnection,
    skill: &mut Value,
) -> Result<()> {
    if let Some(name) = skill["name"]
        .as_str()
        .filter(|name| starter_skills::FOUNDATION.contains(name))
    {
        let original = [&*EN, &*ZH].into_iter().flatten().find(|builtin| {
            builtin.package.name == name
                && skill["description"] == builtin.package.description.trim()
                && skill["content"] == builtin.package.content.trim()
        });
        if let Some(builtin) = original {
            return builtin.activate(conn, skill).await;
        }
    }
    skill_packages::persist_text(conn, skill).await
}

/// The version marker and the per-Bot rows commit in the caller's transaction.
pub(crate) async fn ensure(
    conn: &mut SqliteConnection,
    agent: &Value,
    language: Option<&str>,
) -> Result<()> {
    if agent.get("sharedBot").is_some() {
        return Ok(());
    }
    let id = agent["id"]
        .as_str()
        .ok_or_else(|| ApiError::bad("Bot 无效。"))?;
    let marker = format!("foundation-skills:{id}");
    let previous = WorkspaceStore::get_in(conn, Table::Settings, &marker)
        .await?
        .map_or(0, |record| record["version"].as_u64().unwrap_or(1));
    if previous >= VERSION {
        return Ok(());
    }
    let existing: HashSet<String> = sqlx::query_scalar(
        "SELECT DISTINCT json_extract(data,'$.name') FROM skills WHERE json_extract(data,'$.agentId')=? AND json_type(data,'$.name')='text'",
    ).bind(id).fetch_all(&mut *conn).await?.into_iter().collect();
    let language = language.unwrap_or_else(|| {
        super::creation_preview::text_language(agent["name"].as_str().unwrap_or(""))
    });
    let catalog = if language == "zh-CN" { &*ZH } else { &*EN };
    for builtin in catalog {
        let name = builtin.package.name.as_str();
        if existing.contains(name) || (previous >= 1 && FOUNDATION_V1.contains(&name)) {
            continue;
        }
        let mut skill = json!({
            "id":uuid::Uuid::new_v4().to_string(),"agentId":id,"version":1,"createdAt":iso(now())
        });
        builtin.activate(conn, &mut skill).await?;
    }
    WorkspaceStore::put_in(
        conn,
        Table::Settings,
        &json!({"id":marker,"version":VERSION}),
    )
    .await?;
    Ok(())
}
