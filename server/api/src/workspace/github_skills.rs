use super::{
    access,
    skill_packages::{MAX_FILE_BYTES, MAX_FILES, MAX_PACKAGE_BYTES, valid_path},
};
use crate::{
    db::State,
    error::{ApiError, Body, Result, only_fields},
};
use axum::{
    Json,
    extract::{Path, State as Extract},
    http::HeaderMap,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{StreamExt, TryStreamExt, stream};
use reqwest::{Client, Url};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

fn invalid() -> ApiError {
    ApiError::bad("请提供公开 GitHub 仓库和包含 SKILL.md 的技能目录。")
        .with_code("INVALID_GITHUB_SKILL")
}

fn unavailable() -> ApiError {
    ApiError::new(502, "无法下载完整的公开技能包，请核对来源或稍后重试。")
        .with_code("GITHUB_SKILL_UNAVAILABLE")
}

fn sha(value: &Value) -> Result<&str> {
    value
        .as_str()
        .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or_else(invalid)
}

pub(crate) fn source(input: &Value) -> Result<(&str, &str, &str)> {
    only_fields(input, &["repository", "directory", "revision"])?;
    let repo = input["repository"].as_str().ok_or_else(invalid)?;
    let dir = input["directory"].as_str().ok_or_else(invalid)?;
    if repo.len() > 150
        || repo.split('/').count() != 2
        || !repo.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        })
        || (!dir.is_empty() && (!valid_path(dir) || dir.split('/').any(|s| s.starts_with('.'))))
    {
        return Err(invalid());
    }
    let revision = input
        .get("revision")
        .map(sha)
        .transpose()?
        .unwrap_or("HEAD");
    Ok((repo, dir, revision))
}

async fn bytes(request: reqwest::RequestBuilder, limit: usize) -> Result<Vec<u8>> {
    let response = request.send().await.map_err(|err| {
        ApiError::new(502, format!("GitHub connection failed: {err}"))
            .with_code("GITHUB_SKILL_UNAVAILABLE")
    })?;
    let status = response.status().as_u16();
    if status == 429 || status == 403 {
        let limited = status == 429
            || response
                .headers()
                .get("x-ratelimit-remaining")
                .is_some_and(|n| n == "0")
            || response.headers().contains_key("retry-after");
        // Secondary GitHub limits can return 403 with only a message in the JSON body.
        let message = if limited {
            Vec::new()
        } else {
            bounded_body(response, 8192).await?
        };
        if limited
            || String::from_utf8_lossy(&message)
                .to_ascii_lowercase()
                .contains("rate limit")
        {
            return Err(
                ApiError::new(429, "GitHub 请求额度已用尽，请稍后重新打开技能包。")
                    .with_code("GITHUB_SKILL_RATE_LIMIT"),
            );
        }
        return Err(unavailable());
    }
    bounded_body(
        response.error_for_status().map_err(|_| unavailable())?,
        limit,
    )
    .await
}

async fn bounded_body(mut response: reqwest::Response, limit: usize) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| unavailable())? {
        if chunk.len() > limit - out.len() {
            return Err(unavailable());
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

async fn api(client: &Client, repo: &str, path: &str, limit: usize) -> Result<Value> {
    let url = Url::parse(&format!("https://api.github.com/repos/{repo}/{path}"))
        .map_err(|_| invalid())?;
    serde_json::from_slice(&bytes(client.get(url), limit).await?).map_err(|_| unavailable())
}

fn resource_paths(tree: &Value, dir: &str) -> Result<Vec<(String, usize, String)>> {
    let prefix = if dir.is_empty() {
        String::new()
    } else {
        format!("{dir}/")
    };
    if tree["truncated"] != false {
        return Err(unavailable());
    }
    let mut total = 0;
    let mut paths = Vec::new();
    for node in tree["tree"].as_array().ok_or_else(unavailable)? {
        let Some(path) = node["path"].as_str().and_then(|p| p.strip_prefix(&prefix)) else {
            continue;
        };
        if node["type"] == "tree" {
            continue;
        }
        if !matches!(node["mode"].as_str(), Some("100644" | "100755"))
            || !valid_path(path)
            || path.split('/').any(|s| s == ".." || s == ".")
        {
            return Err(invalid());
        }
        let size = node["size"]
            .as_u64()
            .filter(|s| *s <= MAX_FILE_BYTES as u64)
            .ok_or_else(invalid)? as usize;
        total += size;
        if total > MAX_PACKAGE_BYTES || paths.len() == MAX_FILES {
            return Err(invalid());
        }
        paths.push((path.to_owned(), size, sha(&node["sha"])?.to_owned()));
    }
    if !paths.iter().any(|(path, _, _)| path == "SKILL.md") {
        return Err(invalid());
    }
    Ok(paths)
}

fn verify_blob(data: &[u8], size: usize, hash: &str) -> Result<()> {
    if data.len() != size {
        return Err(unavailable());
    }
    // Compare Git object IDs against the pinned tree. GitHub uses SHA-1 for these IDs.
    let mut digest = ring::digest::Context::new(&ring::digest::SHA1_FOR_LEGACY_USE_ONLY);
    digest.update(format!("blob {size}\0").as_bytes());
    digest.update(data);
    if !hex::encode(digest.finish().as_ref()).eq_ignore_ascii_case(hash) {
        return Err(unavailable());
    }
    Ok(())
}

async fn raw_file(
    client: &Client,
    root: &Url,
    path: &str,
    size: usize,
    hash: &str,
) -> Result<Value> {
    let mut url = root.clone();
    url.path_segments_mut()
        .map_err(|_| invalid())?
        .extend(path.split('/'));
    let data = bytes(client.get(url).timeout(Duration::from_secs(3)), size).await?;
    verify_blob(&data, size, hash)?;
    Ok(json!({"path":path,"size":size,"base64":STANDARD.encode(data)}))
}

async fn download_files(
    client: &Client,
    repo: &str,
    root: Url,
    mut paths: Vec<(String, usize, String)>,
) -> Result<Vec<Value>> {
    let (path, size, hash) = paths.first().ok_or_else(invalid)?;
    // Probe once before scheduling concurrent requests: a blocked raw-content host should cost one timeout.
    let first = raw_file(client, &root, path, *size, hash).await.ok();
    let raw_available = Arc::new(AtomicBool::new(first.is_some()));
    let mut files = Vec::with_capacity(paths.len());
    if let Some(file) = first {
        files.push(file);
        paths.remove(0);
    }
    let rest: Vec<Value> = stream::iter(paths.into_iter().map(|(path, size, hash)| {
        let client = client.clone();
        let root = root.clone();
        let raw_available = Arc::clone(&raw_available);
        async move {
            if raw_available.load(Ordering::Relaxed) {
                match raw_file(&client, &root, &path, size, &hash).await {
                    Ok(file) => return Ok(file),
                    Err(_) => raw_available.store(false, Ordering::Relaxed),
                }
            }
            let blob = api(&client, repo, &format!("git/blobs/{hash}"), size * 2 + 2048).await?;
            if blob["sha"] != hash || blob["encoding"] != "base64" || blob["size"] != size {
                return Err(unavailable());
            }
            let encoded = blob["content"]
                .as_str()
                .ok_or_else(unavailable)?
                .replace('\n', "");
            verify_blob(
                &STANDARD.decode(&encoded).map_err(|_| unavailable())?,
                size,
                &hash,
            )?;
            Ok(json!({"path":path,"size":size,"base64":encoded}))
        }
    }))
    .buffered(4)
    .try_collect()
    .await?;
    files.extend(rest);
    Ok(files)
}

async fn download(input: &Value) -> Result<Value> {
    let (repo, dir, revision) = source(input)?;
    let client = Client::builder()
        .user_agent("aihubot-skill-import")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| unavailable())?;
    let head;
    let revision = if revision == "HEAD" {
        let endpoint = format!("https://api.github.com/repos/{repo}/commits/HEAD");
        let data = bytes(
            client
                .get(endpoint)
                .header("Accept", "application/vnd.github.sha"),
            128,
        )
        .await?;
        head = Value::from(
            std::str::from_utf8(&data)
                .map_err(|_| unavailable())?
                .trim(),
        );
        sha(&head)?
    } else {
        revision
    };
    let tree_path = format!("git/trees/{revision}?recursive=1");
    let license_api = format!("license?ref={revision}");
    let (tree, license) = tokio::try_join!(
        api(&client, repo, &tree_path, 5 * 1024 * 1024),
        api(&client, repo, &license_api, MAX_FILE_BYTES * 2)
    )?;
    let spdx = license["license"]["spdx_id"]
        .as_str()
        .filter(|s| !s.is_empty() && !matches!(*s, "NOASSERTION" | "NONE" | "OTHER"))
        .ok_or_else(|| {
            ApiError::bad("仓库缺少可识别的开源许可证。").with_code("GITHUB_SKILL_LICENSE")
        })?;
    let paths = resource_paths(&tree, dir)?;
    let package_bytes: usize = paths.iter().map(|(_, size, _)| size).sum();
    let mut raw_root = Url::parse(&format!(
        "https://raw.githubusercontent.com/{repo}/{revision}"
    ))
    .map_err(|_| invalid())?;
    if !dir.is_empty() {
        raw_root
            .path_segments_mut()
            .map_err(|_| invalid())?
            .extend(dir.split('/'));
    }
    let mut files = download_files(&client, repo, raw_root, paths).await?;
    let license_path = license["path"]
        .as_str()
        .filter(|p| valid_path(p))
        .ok_or_else(unavailable)?;
    if !dir.is_empty() {
        let body = license["content"]
            .as_str()
            .ok_or_else(unavailable)?
            .replace('\n', "");
        let notice = STANDARD.decode(&body).map_err(|_| unavailable())?;
        if !files.iter().any(|f| f["base64"] == body) {
            let path = format!(
                "references/upstream-{}",
                license_path.rsplit('/').next().ok_or_else(unavailable)?
            );
            if files.iter().any(|f| f["path"] == path)
                || files.len() == MAX_FILES
                || notice.len() > MAX_FILE_BYTES
                || package_bytes + notice.len() > MAX_PACKAGE_BYTES
            {
                return Err(invalid());
            }
            files.push(json!({"path":path,"size":notice.len(),"base64":STANDARD.encode(notice)}));
        }
    }
    let mut source =
        Url::parse(&format!("https://github.com/{repo}/tree/{revision}")).map_err(|_| invalid())?;
    if !dir.is_empty() {
        source
            .path_segments_mut()
            .map_err(|_| invalid())?
            .extend(dir.split('/'));
    }
    Ok(
        json!({"files":files,"root":dir.rsplit('/').next().filter(|s| !s.is_empty()).or_else(|| repo.rsplit('/').next()),
        "source":source.as_str(),"license":spdx}),
    )
}

pub(super) async fn review(
    Extract(state): Extract<State>,
    Path(wid): Path<String>,
    headers: HeaderMap,
    Body(body): Body,
) -> Result<Json<Value>> {
    let grant = access::require(&state, &headers, &wid, true, true).await?;
    let draft = tokio::time::timeout(Duration::from_secs(75), download(&body))
        .await
        .map_err(|_| unavailable())??;
    grant.authorize(&state).await?;
    Ok(Json(draft))
}
