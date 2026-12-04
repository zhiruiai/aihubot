use super::access;
use crate::{
    db::State,
    error::{ApiError, Body, Result},
};
use axum::{
    Json,
    extract::{Path, State as Extract},
    http::HeaderMap,
};
use serde_json::{Value, json};
use sqlx::{Row, SqliteConnection};
use std::collections::BTreeMap;

pub async fn initialize(conn: &mut SqliteConnection) -> Result<()> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS sidebar_rosters(actor_id TEXT PRIMARY KEY,data TEXT NOT NULL)",
    )
    .execute(conn)
    .await?;
    Ok(())
}
const MAX_SECTIONS: usize = 100;
const MAX_ENTRIES: usize = 5000;

fn key(target: &Value) -> Result<String> {
    crate::error::only_fields(target, &["kind", "id"])?;
    let kind = target["kind"]
        .as_str()
        .filter(|k| ["bot", "conversation"].contains(k))
        .ok_or_else(|| ApiError::bad("列表目标无效。"))?;
    let id = target["id"]
        .as_str()
        .filter(|id| {
            !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        })
        .ok_or_else(|| ApiError::bad("列表目标无效。"))?;
    Ok(format!("{kind}:{id}"))
}
async fn existing_targets(conn: &mut SqliteConnection, targets: &[&Value]) -> Result<Vec<bool>> {
    for target in targets {
        key(target)?;
    }
    // Resolve the whole roster inside SQLite, including deleted Bots and chats
    // that now map to a single Bot. Preserve the user's stored ordering.
    let present: Vec<bool> = sqlx::query_scalar(
            "SELECT CASE json_extract(t.value,'$.kind')
                 WHEN 'bot' THEN EXISTS(
                    SELECT 1 FROM agents WHERE id=json_extract(t.value,'$.id'))
                 ELSE EXISTS(
                    SELECT 1 FROM conversations WHERE id=json_extract(t.value,'$.id')
                    AND (json_type(data,'$.isGroup')='true' OR COALESCE(json_array_length(data,'$.agentIds'),0)<>1))
             END FROM json_each(?) t ORDER BY t.key",
        )
        .bind(json!(targets).to_string())
        .fetch_all(conn)
        .await?;
    Ok(present)
}
pub async fn read(conn: &mut SqliteConnection, user: &str) -> Result<Value> {
    let actor = format!("user:{user}");
    let row = sqlx::query("SELECT data FROM sidebar_rosters WHERE actor_id=?")
        .bind(actor)
        .fetch_optional(&mut *conn)
        .await?;
    let mut value = if let Some(row) = row {
        let value: Value = serde_json::from_str(row.get("data"))
            .map_err(|_| ApiError::new(409, "个人列表数据不可用。"))?;
        if !value["revision"].is_string()
            || !value["sections"].is_array()
            || !value["entries"].is_array()
        {
            return Err(ApiError::new(409, "个人列表数据不可用。"));
        }
        value
    } else {
        let mut entries = BTreeMap::new();
        let pinned: Vec<String> = sqlx::query_scalar(
            "SELECT data FROM conversations WHERE json_type(data,'$.pinned')='true' ORDER BY rowid",
        )
        .fetch_all(&mut *conn)
        .await?;
        for data in pinned {
            let c: Value = serde_json::from_str(&data)
                .map_err(|_| ApiError::new(409, "工作空间数据格式无效。"))?;
            let target =
                if c["isGroup"] != true && c["agentIds"].as_array().map_or(0, Vec::len) == 1 {
                    json!({"kind":"bot","id":c["agentIds"][0]})
                } else {
                    json!({"kind":"conversation","id":c["id"]})
                };
            entries.insert(
                key(&target)?,
                json!({"target":target,"pinned":true,"hidden":false,"sectionId":null}),
            );
        }
        json!({"revision":"unset","sections":[],"entries":entries.into_values().collect::<Vec<_>>()})
    };
    let entries = value["entries"].as_array_mut().unwrap();
    if !entries.is_empty() {
        let targets: Vec<_> = entries.iter().map(|entry| &entry["target"]).collect();
        let present = existing_targets(conn, &targets).await?;
        *entries = std::mem::take(entries)
            .into_iter()
            .zip(present)
            .filter_map(|(entry, present)| present.then_some(entry))
            .collect();
    }
    Ok(value)
}
fn name(value: &Value) -> Result<String> {
    let name = crate::error::text(value, "分区名称", 80)?;
    if name
        .chars()
        .any(|c| c.is_control() || c == '\u{2028}' || c == '\u{2029}')
    {
        return Err(ApiError::bad("分区名称无效。"));
    }
    Ok(name)
}
fn section(sections: &[Value], id: &Value) -> Result<usize> {
    sections
        .iter()
        .position(|s| s["id"] == *id && id.is_string())
        .ok_or_else(|| {
            ApiError::new(409, "这个分区已不存在，请刷新后重试。")
                .with_code("SIDEBAR_SECTION_MISSING")
        })
}
fn unique(sections: &[Value], name: &str, except: Option<usize>) -> Result<()> {
    if sections.iter().enumerate().any(|(i, s)| {
        Some(i) != except && s["name"].as_str().unwrap_or("").to_lowercase() == name.to_lowercase()
    }) {
        return Err(
            ApiError::new(409, "已有同名分区，请换一个名称。").with_code("SIDEBAR_SECTION_EXISTS")
        );
    }
    Ok(())
}
async fn target(conn: &mut SqliteConnection, value: &Value) -> Result<Value> {
    if !existing_targets(conn, &[value]).await?[0] {
        return Err(
            ApiError::new(409, "这位 Bot 或群聊已不存在。").with_code("SIDEBAR_TARGET_MISSING")
        );
    }
    Ok(value.clone())
}
fn place(entries: &mut BTreeMap<String, Value>, target: &Value, changes: &Value) -> Result<()> {
    let key = key(target)?;
    let entry = entries
        .entry(key)
        .or_insert_with(|| json!({"target":target,"pinned":false,"hidden":false,"sectionId":null}));
    for (k, v) in changes.as_object().unwrap() {
        entry[k] = v.clone();
    }
    Ok(())
}
async fn apply(conn: &mut SqliteConnection, user: &str, body: &Value) -> Result<Value> {
    crate::error::only_fields(body, &["expectedRevision", "operation"])?;
    let current = read(conn, user).await?;
    if !body["expectedRevision"].is_string() || body["expectedRevision"] != current["revision"] {
        return Err(
            ApiError::new(409, "列表已在另一处更新，请载入最新列表后重试。")
                .with_code("SIDEBAR_ROSTER_CONFLICT"),
        );
    }
    let mut sections = current["sections"].as_array().unwrap().clone();
    let mut entries = BTreeMap::new();
    for entry in current["entries"].as_array().unwrap() {
        entries.insert(key(&entry["target"])?, entry.clone());
    }
    let op = &body["operation"];
    match op["type"].as_str() {
        Some("set-entry") => {
            crate::error::only_fields(op, &["type", "target", "pinned", "hidden", "sectionId"])?;
            let mapped = target(conn, &op["target"]).await?;
            let mut changes = json!({});
            for field in ["pinned", "hidden"] {
                if let Some(v) = op.get(field) {
                    if !v.is_boolean() {
                        return Err(ApiError::bad("列表选项无效。"));
                    }
                    changes[field] = v.clone();
                }
            }
            if let Some(id) = op.get("sectionId") {
                if !id.is_null() {
                    section(&sections, id)?;
                }
                changes["sectionId"] = id.clone();
            }
            if changes.as_object().unwrap().is_empty() {
                return Err(ApiError::bad("请提供要更改的列表设置。"));
            }
            place(&mut entries, &mapped, &changes)?;
        }
        Some("create-section") => {
            crate::error::only_fields(op, &["type", "name", "target"])?;
            let title = name(&op["name"])?;
            unique(&sections, &title, None)?;
            if sections.len() >= MAX_SECTIONS {
                return Err(ApiError::new(409, "最多保留100个分区。"));
            }
            let id = uuid::Uuid::new_v4().to_string();
            sections.push(json!({"id":id,"name":title,"collapsed":false}));
            if let Some(t) = op.get("target") {
                let mapped = target(conn, t).await?;
                place(&mut entries, &mapped, &json!({"sectionId":id}))?;
            }
        }
        Some("rename-section") => {
            crate::error::only_fields(op, &["type", "id", "name"])?;
            let index = section(&sections, &op["id"])?;
            let title = name(&op["name"])?;
            unique(&sections, &title, Some(index))?;
            sections[index]["name"] = json!(title);
        }
        Some("set-section-collapsed") => {
            crate::error::only_fields(op, &["type", "id", "collapsed"])?;
            let index = section(&sections, &op["id"])?;
            if !op["collapsed"].is_boolean() {
                return Err(ApiError::bad("分区收起设置无效。"));
            }
            sections[index]["collapsed"] = op["collapsed"].clone();
        }
        Some("delete-section") => {
            crate::error::only_fields(op, &["type", "id"])?;
            let index = section(&sections, &op["id"])?;
            sections.remove(index);
            for e in entries.values_mut() {
                if e["sectionId"] == op["id"] {
                    e["sectionId"] = Value::Null;
                }
            }
        }
        _ => return Err(ApiError::bad("不支持的列表整理操作。")),
    }
    entries.retain(|_, e| e["pinned"] == true || e["hidden"] == true || !e["sectionId"].is_null());
    if entries.len() > MAX_ENTRIES {
        return Err(ApiError::new(409, "个人列表整理记录已达上限。"));
    }
    save(conn, user, sections, entries.into_values().collect()).await
}

async fn save(
    conn: &mut SqliteConnection,
    user: &str,
    sections: Vec<Value>,
    entries: Vec<Value>,
) -> Result<Value> {
    let next =
        json!({"revision":uuid::Uuid::new_v4().to_string(),"sections":sections,"entries":entries});
    sqlx::query("INSERT INTO sidebar_rosters(actor_id,data) VALUES(?,?) ON CONFLICT(actor_id) DO UPDATE SET data=excluded.data").bind(format!("user:{user}")).bind(next.to_string()).execute(conn).await?;
    Ok(next)
}
/// Append newly created rooms in the owner's roster without moving existing entries.
pub(super) async fn place_new_rooms(
    conn: &mut SqliteConnection,
    user: &str,
    groups: &[(&str, Vec<Value>)],
) -> Result<()> {
    let mut current = read(conn, user).await?;
    let mut sections = std::mem::take(current["sections"].as_array_mut().unwrap());
    let mut entries = std::mem::take(current["entries"].as_array_mut().unwrap());
    let mut changed = false;
    for (title, ids) in groups {
        if ids.is_empty() || entries.len() >= MAX_ENTRIES {
            continue;
        }
        let section = if let Some(existing) = sections.iter().find(|s| {
            s["name"]
                .as_str()
                .is_some_and(|name| name.to_lowercase() == title.to_lowercase())
        }) {
            existing["id"].clone()
        } else {
            if sections.len() >= MAX_SECTIONS {
                continue;
            }
            let id = json!(uuid::Uuid::new_v4().to_string());
            sections.push(json!({"id":id,"name":title,"collapsed":true}));
            id
        };
        for id in ids.iter().take(MAX_ENTRIES - entries.len()) {
            entries.push(json!({"target":{"kind":"conversation","id":id},"pinned":false,"hidden":false,"sectionId":section}));
            changed = true;
        }
    }
    if changed {
        save(conn, user, sections, entries).await?;
    }
    Ok(())
}

pub async fn get(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, false, true).await?;
    let store = grant.store(&state).await?;
    let mut tx = store.pool.begin().await?;
    let value = read(&mut tx, &grant.user_id).await?;
    tx.commit().await?;
    grant.authorize(&state).await?;
    Ok(Json(value))
}
pub async fn put(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, false, true).await?;
    let store = grant.store(&state).await?;
    let mut tx = store.begin().await?;
    let value = apply(&mut tx, &grant.user_id, &body).await?;
    grant.authorize(&state).await?;
    tx.commit().await?;
    store.emit("update", json!({}));
    grant.authorize(&state).await?;
    Ok(Json(value))
}
