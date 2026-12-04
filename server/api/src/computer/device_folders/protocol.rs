use crate::error::{ApiError, Result, only_fields};
use serde_json::{Value, json};

const TEXT_LIMIT: usize = 64 * 1024;

fn invalid() -> ApiError {
    ApiError::bad("请选择授权资料夹内的普通文本文件。")
}

fn component(value: &str) -> bool {
    let stem = value.split('.').next().unwrap_or("").to_ascii_uppercase();
    let numbered_device = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|n| {
            matches!(
                n,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        });
    !value.is_empty()
        && !matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        && !numbered_device
        && value.len() <= 255
        && !value.starts_with('.')
        && !value.ends_with(['.', ' '])
        && !value.contains(['/', '\\', ':', '<', '>', '"', '|', '?', '*'])
        && !value.chars().any(char::is_control)
}

fn text_file(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| {
        ["txt", "md", "csv", "tsv", "json"]
            .iter()
            .any(|allowed| ext.eq_ignore_ascii_case(allowed))
    })
}

fn text(value: &Value) -> Result<&str> {
    value
        .as_str()
        .filter(|s| s.len() <= TEXT_LIMIT && !s.contains('\0'))
        .ok_or_else(invalid)
}

pub(super) fn operation(args: &Value) -> Result<Value> {
    let op = args["operation"].as_str().ok_or_else(invalid)?;
    let path = match args.get("path") {
        None if op == "list" => ".",
        Some(value) => value.as_str().ok_or_else(invalid)?,
        None => return Err(invalid()),
    };
    if path.len() > 512 || !(op == "list" && path == "." || path.split('/').all(component)) {
        return Err(invalid());
    }
    let mut job = json!({"operation":op, "path":path});
    if op == "list" {
        only_fields(args, &["operation", "path"])?;
    } else {
        if !text_file(path) {
            return Err(invalid());
        }
        match op {
            "read" => only_fields(args, &["operation", "path"])?,
            "write" => {
                only_fields(args, &["operation", "path", "content"])?;
                job["content"] = json!(text(&args["content"])?);
            }
            _ => return Err(invalid()),
        }
    }
    Ok(job)
}

pub(super) fn receipt(task: &Value, body: &Value) -> Result<Result<Value>> {
    let error = || ApiError::bad("客户端资料夹回执无效。");
    match body["status"].as_str() {
        Some("declined" | "failed") if body.get("result").is_none() => {
            return Ok(Err(ApiError::new(409, "客户端未完成资料夹操作。")));
        }
        Some("done") => {}
        _ => return Err(error()),
    }
    let result = &body["result"];
    match task["operation"].as_str() {
        Some("write") => only_fields(result, &[])?,
        Some("read") => {
            only_fields(result, &["content"])?;
            text(&result["content"])?;
        }
        Some("list") => {
            only_fields(result, &["entries", "truncated"])?;
            let entries = result["entries"].as_array().ok_or_else(error)?;
            if !result["truncated"].is_boolean() || entries.len() > 200 {
                return Err(error());
            }
            for entry in entries {
                only_fields(entry, &["name", "kind"])?;
                let name = entry["name"]
                    .as_str()
                    .filter(|s| component(s))
                    .ok_or_else(error)?;
                if !(entry["kind"] == "directory" || entry["kind"] == "file" && text_file(name)) {
                    return Err(error());
                }
            }
        }
        _ => return Err(error()),
    }
    Ok(Ok(
        json!({"id":task["id"], "status":"done", "operation":task["operation"],
        "path":task["path"], "executionLocation":"client", "result":result}),
    ))
}

#[cfg(test)]
#[path = "../../../tests/unit/computer/device_folder_protocol.rs"]
mod tests;
