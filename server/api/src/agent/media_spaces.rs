use super::{
    media_generation::Kind,
    media_transport::{
        FILE_LIMIT, client, invalid, json_response, read, response, transport_error,
    },
};
use crate::{
    apps::Authority,
    error::{ApiError, Result},
};
use serde_json::{Value, json};
use url::Url;

struct Demo {
    origin: &'static str,
    method: &'static str,
    output_pointer: &'static str,
}

impl Demo {
    fn for_kind(kind: Kind) -> Self {
        match kind {
            Kind::Image => Self {
                origin: "https://tongyi-mai-z-image-turbo.hf.space",
                method: "generate",
                output_pointer: "/0/0/image/url",
            },
            Kind::Video => Self {
                origin: "https://lightricks-ltx-video-distilled.hf.space",
                method: "text_to_video",
                output_pointer: "/0/video/url",
            },
        }
    }

    // FileData is returned by the hosted app. Only download generated files on
    // that same host. The HTTP client rejects redirects and carries no API key.
    fn file(&self, data: &Value) -> Result<Url> {
        let raw = data
            .pointer(self.output_pointer)
            .and_then(Value::as_str)
            .ok_or_else(invalid)?;
        let url = Url::parse(raw).map_err(|_| invalid())?;
        if url.origin().ascii_serialization() != self.origin
            || !url.username().is_empty()
            || url.password().is_some()
            || url.fragment().is_some()
            || !url.path().starts_with("/gradio_api/file=")
        {
            return Err(invalid());
        }
        Ok(url)
    }
}

fn parameters(kind: Kind, prompt: &str) -> Value {
    // Positional parameters are the published named Gradio APIs of the two
    // model authors. Pass no input files, gallery history or user identifier.
    match kind {
        Kind::Image => json!([prompt, "1152x864 ( 4:3 )", 42, 8, 3.0, true, []]),
        Kind::Video => json!([
            prompt,
            "jitter, flicker, jump cuts, distorted shapes",
            null,
            null,
            512,
            704,
            "text-to-video",
            4,
            9,
            42,
            true,
            1,
            true
        ]),
    }
}

fn completed(events: &[u8]) -> Result<Value> {
    let mut event = "";
    for line in std::str::from_utf8(events).map_err(|_| invalid())?.lines() {
        if line.is_empty() {
            event = "";
        } else if let Some(name) = line.strip_prefix("event:") {
            event = name.trim();
            if event == "error" {
                return Err(ApiError::new(
                    502,
                    "公开模型未能完成生成，请检查演示服务状态或改用自己的生成服务。",
                )
                .with_code("MEDIA_JOB_FAILED"));
            }
        } else if event == "complete" {
            if let Some(data) = line.strip_prefix("data:") {
                return serde_json::from_str(data).map_err(|_| invalid());
            }
        }
    }
    Err(invalid())
}

pub(super) async fn generate(kind: Kind, prompt: &str, authorize: &Authority) -> Result<Vec<u8>> {
    let demo = Demo::for_kind(kind);
    let http = client().build().map_err(transport_error)?;
    let endpoint = format!("{}/gradio_api/call/{}", demo.origin, demo.method);
    authorize().await?;
    let job = json_response(
        http.post(&endpoint)
            .json(&json!({"data": parameters(kind, prompt)})),
        4096,
    )
    .await?;
    let id = job["event_id"]
        .as_str()
        .filter(|v| v.len() == 32 && v.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or_else(invalid)?;
    authorize().await?;
    let events = response(
        http.get(format!("{endpoint}/{id}"))
            .header("Accept", "text/event-stream"),
    )
    .await?;
    let file = demo.file(&completed(&read(events, 256 * 1024).await?)?)?;
    authorize().await?;
    read(response(http.get(file)).await?, FILE_LIMIT).await
}

#[cfg(test)]
#[path = "../../tests/unit/agent/media_spaces.rs"]
mod tests;
