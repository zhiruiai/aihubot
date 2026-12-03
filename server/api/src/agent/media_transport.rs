use super::{media_generation::Kind, web_fetch};
use crate::{
    apps::Authority,
    error::{ApiError, Result},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Client, Method, RequestBuilder, Response, redirect::Policy};
use serde_json::{Value, json};
use std::{io::Cursor, net::SocketAddr, time::Duration};
use url::Url;

pub(super) const FILE_LIMIT: usize = 10 * 1024 * 1024;
const JOB_LIMIT: usize = 64 * 1024;

pub(super) struct Media {
    pub bytes: Vec<u8>,
    pub extension: &'static str,
    pub mime: &'static str,
}

pub(super) fn invalid() -> ApiError {
    ApiError::new(502, "生成服务未返回有效的媒体文件。").with_code("MEDIA_INVALID_RESPONSE")
}

pub(super) fn transport_error(error: reqwest::Error) -> ApiError {
    if error.is_timeout() {
        ApiError::new(504, "媒体生成服务响应超时。").with_code("MEDIA_TIMEOUT")
    } else if error.is_connect() {
        ApiError::new(502, "无法建立媒体服务连接。").with_code("MEDIA_CONNECT_FAILED")
    } else {
        ApiError::new(502, "无法连接媒体生成服务。").with_code("MEDIA_CONNECTION_FAILED")
    }
}

pub(super) fn client() -> reqwest::ClientBuilder {
    Client::builder()
        .redirect(Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(240))
}

async fn response(request: RequestBuilder) -> Result<Response> {
    let response = request.send().await.map_err(transport_error)?;
    let status = response.status();
    if !status.is_success() {
        return Err(ApiError::new(
            502,
            format!(
                "媒体生成服务返回 HTTP {}，请检查模型、权限和额度。",
                status.as_u16()
            ),
        )
        .with_code(if matches!(status.as_u16(), 401 | 403) {
            "MEDIA_PROVIDER_AUTH"
        } else if status.as_u16() == 429 {
            "MEDIA_QUOTA_LIMIT"
        } else if status.as_u16() == 503 {
            "MEDIA_PROVIDER_UNAVAILABLE"
        } else {
            "MEDIA_PROVIDER_ERROR"
        }));
    }
    Ok(response)
}

async fn read(mut response: Response, limit: usize) -> Result<Vec<u8>> {
    let too_large = || ApiError::new(413, "生成的媒体文件过大。请缩短视频或降低分辨率。");
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(too_large());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(transport_error)? {
        if chunk.len() > limit - bytes.len() {
            return Err(too_large());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

// Retry reads of an existing job in place. For a submission only retry an
// explicit service-unavailable response or failure to establish a connection.
// A dropped response can mean a paid job already exists at the provider.
pub(super) async fn fetch(
    request: RequestBuilder,
    limit: usize,
    submission: bool,
    authorize: &Authority,
) -> Result<Vec<u8>> {
    async fn once(request: RequestBuilder, limit: usize) -> Result<Vec<u8>> {
        read(response(request).await?, limit).await
    }
    let retry = request.try_clone();
    let error = match once(request, limit).await {
        Ok(bytes) => return Ok(bytes),
        Err(err) => err,
    };
    let transient = match error.code {
        "MEDIA_PROVIDER_UNAVAILABLE" | "MEDIA_CONNECT_FAILED" => true,
        "MEDIA_TIMEOUT" | "MEDIA_CONNECTION_FAILED" => !submission,
        _ => false,
    };
    if !transient {
        return Err(error);
    }
    let Some(retry) = retry else {
        return Err(error);
    };
    tokio::time::sleep(Duration::from_millis(800)).await;
    authorize().await?;
    once(retry, limit).await
}

pub(super) async fn json_response(
    request: RequestBuilder,
    limit: usize,
    submission: bool,
    authorize: &Authority,
) -> Result<Value> {
    serde_json::from_slice(&fetch(request, limit, submission, authorize).await?)
        .map_err(|_| invalid())
}

struct Provider<'a> {
    http: Client,
    base: &'a str,
    key: &'a str,
    model: &'a str,
    xai: bool,
}

impl Provider<'_> {
    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        let request = self.http.request(method, format!("{}/{path}", self.base));
        if self.key.is_empty() {
            request
        } else {
            request.bearer_auth(self.key)
        }
    }

    async fn image(&self, prompt: &str, id: &str, authorize: &Authority) -> Result<Vec<u8>> {
        let mut body = json!({"model":self.model,"prompt":prompt,"n":1});
        if self.xai || self.model.starts_with("dall-e") {
            body["response_format"] = json!("b64_json");
        }
        let result = json_response(
            self.request(Method::POST, "images/generations")
                .header("Idempotency-Key", id)
                .json(&body),
            FILE_LIMIT.div_ceil(3) * 4 + JOB_LIMIT,
            true,
            authorize,
        )
        .await?;
        let data = &result["data"][0];
        if let Some(encoded) = data["b64_json"].as_str() {
            if encoded.len() > FILE_LIMIT.div_ceil(3) * 4 {
                return Err(invalid());
            }
            return STANDARD.decode(encoded).map_err(|_| invalid());
        }
        self.download_asset(data["url"].as_str().ok_or_else(invalid)?, authorize)
            .await
    }

    async fn video(&self, prompt: &str, id: &str, authorize: &Authority) -> Result<Vec<u8>> {
        let (path, body) = if self.xai {
            (
                "videos/generations",
                json!({"model":self.model,"prompt":prompt,"duration":6,"aspect_ratio":"16:9","resolution":"720p"}),
            )
        } else {
            (
                "videos",
                json!({"model":self.model,"prompt":prompt,"seconds":"4","size":"1280x720"}),
            )
        };
        let mut job = json_response(
            self.request(Method::POST, path)
                .header("Idempotency-Key", id)
                .json(&body),
            JOB_LIMIT,
            true,
            authorize,
        )
        .await?;
        let id = job[if self.xai { "request_id" } else { "id" }]
            .as_str()
            .filter(|id| {
                !id.is_empty()
                    && id.len() <= 160
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            })
            .ok_or_else(invalid)?;
        let path = format!("videos/{id}");
        loop {
            match job["status"].as_str() {
                Some("completed" | "done") => {
                    if self.xai {
                        return self
                            .download_asset(
                                job["video"]["url"].as_str().ok_or_else(invalid)?,
                                authorize,
                            )
                            .await;
                    }
                    return fetch(
                        self.request(Method::GET, &format!("{path}/content")),
                        FILE_LIMIT,
                        false,
                        authorize,
                    )
                    .await;
                }
                Some("failed" | "expired" | "cancelled" | "canceled") => {
                    return Err(ApiError::new(502, "视频模型未能完成此次生成。")
                        .with_code("MEDIA_JOB_FAILED"));
                }
                Some("queued" | "pending" | "processing" | "in_progress") | None => {}
                _ => return Err(invalid()),
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
            authorize().await?;
            job = json_response(
                self.request(Method::GET, &path),
                JOB_LIMIT,
                false,
                authorize,
            )
            .await?;
        }
    }

    // Asset URLs are provider output. Never forward provider credentials. Pin public CDN
    // resolutions to the checked addresses and do not follow redirects to other destinations.
    async fn download_asset(&self, raw: &str, authorize: &Authority) -> Result<Vec<u8>> {
        if raw.len() > 8192 {
            return Err(invalid());
        }
        let url = Url::parse(raw).map_err(|_| invalid())?;
        if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
            return Err(invalid());
        }
        let base = Url::parse(self.base).map_err(|_| invalid())?;
        let http = if url.origin() == base.origin() {
            self.http.clone()
        } else {
            let host = url
                .host_str()
                .filter(|v| web_fetch::public_domain(v))
                .ok_or_else(invalid)?;
            if url.scheme() != "https" || url.port().is_some() {
                return Err(invalid());
            }
            let addresses: Vec<SocketAddr> =
                tokio::time::timeout(Duration::from_secs(4), tokio::net::lookup_host((host, 443)))
                    .await
                    .map_err(|_| invalid())?
                    .map_err(|_| invalid())?
                    .collect();
            if addresses.is_empty() || addresses.iter().any(|a| !web_fetch::public_address(a.ip()))
            {
                return Err(invalid());
            }
            client()
                .no_proxy()
                .resolve_to_addrs(host, &addresses)
                .build()
                .map_err(transport_error)?
        };
        fetch(http.get(url), FILE_LIMIT, false, authorize).await
    }
}

async fn generate_bytes(
    profile: &Value,
    kind: Kind,
    prompt: &str,
    id: &str,
    authorize: &Authority,
) -> Result<Vec<u8>> {
    if profile["protocol"] == "huggingface-space" {
        return super::media_spaces::generate(kind, prompt, authorize).await;
    }
    let xai = match profile["protocol"].as_str() {
        Some("xai") => true,
        Some("openai") | None => false,
        _ => return Err(ApiError::bad("不支持此媒体模型协议。")),
    };
    let provider = Provider {
        http: client().build().map_err(transport_error)?,
        base: profile["baseUrl"]
            .as_str()
            .filter(|s| !s.is_empty())
            .unwrap_or(if xai {
                "https://api.x.ai/v1"
            } else {
                "https://api.openai.com/v1"
            })
            .trim_end_matches('/'),
        model: profile["model"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or_else(invalid)?,
        key: profile["apiKey"].as_str().unwrap_or(""),
        xai,
    };
    match kind {
        Kind::Image => provider.image(prompt, id, authorize).await,
        Kind::Video => provider.video(prompt, id, authorize).await,
    }
}

pub(super) async fn generate(
    profile: &Value,
    kind: Kind,
    prompt: &str,
    id: &str,
    authorize: &Authority,
) -> Result<Media> {
    let operation = tokio::time::timeout(
        Duration::from_secs(600),
        generate_bytes(profile, kind, prompt, id, authorize),
    );
    tokio::pin!(operation);
    loop {
        tokio::select! {
            result = &mut operation => {
                let bytes = result.map_err(|_| ApiError::new(504,"媒体生成等待超时。").with_code("MEDIA_TIMEOUT"))??;
                return validate(kind, bytes);
            }
            _ = tokio::time::sleep(Duration::from_secs(3)) => authorize().await?,
        }
    }
}

pub(super) fn validate(kind: Kind, bytes: Vec<u8>) -> Result<Media> {
    if bytes.is_empty() || bytes.len() > FILE_LIMIT {
        return Err(invalid());
    }
    let (extension, mime) = match kind {
        Kind::Image => {
            let reader = image::ImageReader::new(Cursor::new(&bytes))
                .with_guessed_format()
                .map_err(|_| invalid())?;
            let format = reader.format().ok_or_else(invalid)?;
            let (w, h) = reader.into_dimensions().map_err(|_| invalid())?;
            if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 48_000_000 {
                return Err(invalid());
            }
            match format {
                image::ImageFormat::Png if bytes.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82") => {
                    ("png", "image/png")
                }
                image::ImageFormat::Jpeg if bytes.ends_with(&[0xff, 0xd9]) => ("jpg", "image/jpeg"),
                image::ImageFormat::WebP
                    if bytes.get(4..8).is_some_and(|n| {
                        u32::from_le_bytes(n.try_into().unwrap()) as usize == bytes.len() - 8
                    }) =>
                {
                    ("webp", "image/webp")
                }
                _ => return Err(invalid()),
            }
        }
        Kind::Video if mp4(&bytes) => ("mp4", "video/mp4"),
        Kind::Video => return Err(invalid()),
    };
    Ok(Media {
        bytes,
        extension,
        mime,
    })
}

fn mp4(mut data: &[u8]) -> bool {
    if data.get(4..8) != Some(b"ftyp") {
        return false;
    }
    let mut movie = false;
    let mut payload = false;
    while data.len() >= 8 {
        let kind = &data[4..8];
        let (len, header) = match u32::from_be_bytes(data[..4].try_into().unwrap()) {
            0 => (data.len() as u64, 8),
            1 if data.len() >= 16 => (u64::from_be_bytes(data[8..16].try_into().unwrap()), 16),
            n => (u64::from(n), 8),
        };
        if len < header || len > data.len() as u64 {
            return false;
        }
        movie |= kind == b"moov" && len > header;
        payload |= kind == b"mdat" && len > header;
        data = &data[len as usize..];
    }
    data.is_empty() && movie && payload
}

#[cfg(test)]
#[path = "../../tests/unit/agent/media_transport.rs"]
mod tests;
