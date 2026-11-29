use super::{authority::ExecutionAccess, tools::ToolContext};
use crate::{
    error::{ApiError, Result},
    workspace::{
        WorkspaceStore, attachment_digest, conversation_file, file_edits, file_storage::Directory,
    },
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::Path;

pub(super) fn scoped_path(
    access: &ExecutionAccess,
    context: &ToolContext<'_>,
    name: String,
) -> String {
    let Some(cid) = access.conversation_scope() else {
        return name;
    };
    debug_assert_eq!(cid, context.active.conversation_id);
    let prefix = format!("group-work/{cid}/");
    if name.starts_with(&prefix) {
        name
    } else {
        format!("{prefix}{name}")
    }
}

pub(super) async fn read_file(
    store: &WorkspaceStore,
    access: &ExecutionAccess,
    name: &str,
) -> Result<Vec<u8>> {
    let guard = if let Some(cid) = access.conversation_scope() {
        // Write permission prevents the registered path from being replaced for
        // another conversation between authorization and opening its bytes.
        let mut tx = store.begin().await?;
        let found: Option<i64> = sqlx::query_scalar(
            "SELECT 1 FROM files WHERE json_extract(data,'$.name')=? AND json_extract(data,'$.conversationId')=?",
        ).bind(name).bind(cid).fetch_optional(&mut *tx).await?;
        if found.is_none() {
            return Err(ApiError::new(404, "此文件未分享到当前群聊。"));
        }
        Some(tx)
    } else {
        None
    };
    let bytes = read_bytes(store, name)?;
    drop(guard);
    Ok(bytes)
}

pub(super) async fn read_input(
    store: &WorkspaceStore,
    access: &ExecutionAccess,
    conversation_id: &str,
    args: &Value,
) -> Result<(Value, String, Vec<u8>)> {
    match (args.get("path"), args.get("fileId")) {
        (Some(path), None) => {
            let value = path
                .as_str()
                .ok_or_else(|| ApiError::bad("请提供工作区相对文件路径。"))?;
            let path = file_edits::path(value)?;
            let name = basename(&path)?;
            let bytes = read_file(store, access, &path).await?;
            Ok((json!({"path":path}), name, bytes))
        }
        (None, Some(id)) => {
            let id = crate::error::text(id, "会话附件标识", 160)?;
            let (name, bytes) = read_attachment(store, conversation_id, &id).await?;
            Ok((json!({"fileId":id,"name":name}), name, bytes))
        }
        _ => Err(ApiError::bad("请提供文件路径或一个会话附件标识。")),
    }
}

pub(super) fn listed_attachment(file: &Value) -> Value {
    let name = if file["source"]["kind"] == "conversation_share" {
        &file["downloadName"]
    } else {
        &file["name"]
    };
    json!({"name":name,"fileId":file["id"],"directory":false,"downloadName":file["downloadName"]})
}

async fn read_attachment(
    store: &WorkspaceStore,
    conversation_id: &str,
    file_id: &str,
) -> Result<(String, Vec<u8>)> {
    let mut tx = store.begin().await?;
    let (receipt, file) = conversation_file(&mut tx, conversation_id, file_id).await?;
    let path = file["name"]
        .as_str()
        .ok_or_else(|| ApiError::new(409, "文件记录无效。"))?;
    let name = file["downloadName"]
        .as_str()
        .or(receipt["metadata"]["name"].as_str())
        .unwrap_or(path);
    let bytes = read_bytes(store, path)?;
    if attachment_digest(&receipt, &file)
        .is_some_and(|expected| hex::encode(Sha256::digest(&bytes)) != expected)
    {
        return Err(ApiError::new(409, "附件内容已变化。"));
    }
    Ok((basename(name)?, bytes))
}

fn basename(name: &str) -> Result<String> {
    Path::new(name)
        .file_name()
        .and_then(|part| part.to_str())
        .map(str::to_owned)
        .ok_or_else(|| ApiError::new(409, "文件名称无效。"))
}

fn read_bytes(store: &WorkspaceStore, name: &str) -> Result<Vec<u8>> {
    let mut file = Directory::open(&store.directory, false)?.reader(name)?;
    if file.len() > 10 * 1024 * 1024 {
        return Err(ApiError::new(413, "附件不能超过 10 MiB。"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = file.next()? {
        bytes.extend(chunk);
    }
    Ok(bytes)
}

#[cfg(test)]
#[path = "../../tests/unit/agent/collaboration_files.rs"]
mod tests;
