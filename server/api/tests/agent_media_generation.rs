mod agent_delegation_support;
mod workspace_media_support;
mod workspace_support;

use agent_delegation_support::{Group, Model, call, finish, wait_gate};
use axum::{
    Json, Router,
    body::Body,
    http::HeaderMap,
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::Cursor,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};

const VIDEO: &[u8] = include_bytes!("media_support/clip.mp4");

#[tokio::test]
async fn group_receives_both_generated_files_and_repeated_calls_reuse_receipts() {
    let mut group = Group::new().await;
    if let Some(node) = std::env::var_os("OPENBOT_NODE") {
        Arc::make_mut(&mut group.f.state.config).node_binary = node.into();
    }
    let mut image = Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(4, 4)
        .write_to(&mut image, image::ImageFormat::Png)
        .unwrap();
    let image = image.into_inner();
    let encoded = STANDARD.encode(&image);
    let hits = Arc::new(AtomicUsize::new(0));
    let requests = hits.clone();
    let provider = Router::new()
        .route(
            "/v1/images/generations",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                requests.fetch_add(1, Ordering::SeqCst);
                let encoded = encoded.clone();
                async move {
                    assert_eq!(headers["authorization"], "Bearer test-media-key");
                    assert_eq!(body["model"], "test-image");
                    Json(json!({"data":[{"b64_json":encoded}]}))
                }
            }),
        )
        .route(
            "/v1/videos",
            post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(headers["authorization"], "Bearer test-media-key");
                assert_eq!(body["model"], "test-video");
                Json(json!({"id":"job-42","status":"queued"}))
            }),
        )
        .route(
            "/v1/videos/job-42",
            get(|| async { Json(json!({"id":"job-42","status":"completed"})) }),
        )
        .route("/v1/videos/job-42/content", get(|| async { VIDEO }));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, provider).await.unwrap() });

    let entered = Arc::new(tokio::sync::Semaphore::new(0));
    let resume = Arc::new(tokio::sync::Semaphore::new(0));
    let signals = (entered.clone(), resume.clone());
    let step = Arc::new(AtomicUsize::new(0));
    let steps = step.clone();
    let model = Model::new(Arc::new(move |body| {
        assert!(!body.to_string().contains("test-media-key"));
        let at = steps.fetch_add(1, Ordering::SeqCst);
        let (entered, resume) = signals.clone();
        Box::pin(async move {
            let tools = body["tools"].as_array().unwrap();
            for name in ["workspace_generate_image", "workspace_generate_video"] {
                assert!(tools.iter().any(|t| t["function"]["name"] == name));
            }
            match at {
                0 | 1 | 4 => call(
                    "workspace_generate_image",
                    json!({"title":"月相图","prompt":"Draw the phases of the Moon."}),
                ),
                2 => {
                    entered.add_permits(1);
                    wait_gate(&resume).await;
                    call(
                        "workspace_generate_video",
                        json!({"title":"月相短片","prompt":"Show lunar phases over time."}),
                    )
                }
                3 => finish("两份附件已交付。"),
                _ => finish("追加的图片已交付。"),
            }
        })
    }))
    .await;
    group.configure(&model).await;
    let (status,profile)=group.f.request("POST",&group.f.path("/model-profiles"),
        Some(json!({"name":"Media fixture","provider":"openai","model":"unused-chat","baseUrl":url,"apiKey":"test-media-key","activate":false})),false,Some(&group.f.owner)).await;
    assert_eq!(status, 201, "{profile}");
    let route = |model: &str| json!({"profileId":profile["profile"]["id"],"model":model,"protocol":"openai"});
    let (status, saved) = group
        .f
        .request(
            "PUT",
            &group.f.path("/media-models"),
            Some(json!({"image":route("test-image"),"video":route("test-video")})),
            false,
            Some(&group.f.owner),
        )
        .await;
    assert_eq!(status, 200, "{saved}");
    let input = group
        .send("生成月相图和视频并发送到群里。", "followUp", false)
        .await;
    wait_gate(&entered).await;
    let followup = group
        .send("再按原来的要求做一张图。", "followUp", false)
        .await;
    resume.add_permits(1);
    let messages = group.done().await;
    assert_eq!(hits.load(Ordering::SeqCst), 2);
    assert_eq!(step.load(Ordering::SeqCst), 6);
    let cards: Vec<_> = messages.iter().filter(|m| m["kind"] == "file").collect();
    assert_eq!(cards.len(), 3);
    for (name, mime, bytes, request) in [
        ("月相图.png", "image/png", image.as_slice(), &input),
        ("月相短片.mp4", "video/mp4", VIDEO, &input),
        ("月相图.png", "image/png", image.as_slice(), &followup),
    ] {
        let card = cards
            .iter()
            .find(|v| v["content"] == name && v["metadata"]["inputMessageId"] == request["id"])
            .unwrap();
        let meta = &card["metadata"];
        assert_eq!(card["agentId"], group.ids[0]);
        assert_eq!(
            meta["runId"],
            input["delivery"]["runId"],
            "name={name}, initial={}",
            request["id"] == input["id"]
        );
        assert_eq!(meta["mimeType"], mime);
        assert_eq!(meta["sha256"], hex::encode(Sha256::digest(bytes)));
        let file = meta["fileId"].as_str().unwrap();
        let cid = &group.cid;
        let (status, headers, body) = workspace_media_support::raw(
            &group.f,
            "GET",
            &group
                .f
                .path(&format!("/conversations/{cid}/files/{file}/download")),
            "application/json",
            Body::empty(),
            false,
            Some(&group.f.owner),
        )
        .await;
        assert_eq!(status, 200);
        assert_eq!(headers["content-type"], mime);
        assert_eq!(body, bytes);
    }
    server.abort();
}
