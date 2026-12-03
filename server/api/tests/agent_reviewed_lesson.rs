mod agent_delegation_support;
mod workspace_media_support;
mod workspace_support;

use agent_delegation_support::{Group, Model, call, finish};
use axum::{
    Json, Router,
    body::Body,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    io::Cursor,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
};

#[tokio::test]
async fn group_cannot_publish_a_raw_phase_draft_when_the_video_model_fails() {
    exercise(false).await;
}

#[tokio::test]
async fn browser_repairs_and_publishes_a_checked_pair_only_once() {
    if std::env::var("OPENBOT_BROWSER_TEST").as_deref() == Ok("1") {
        exercise(true).await;
    }
}

async fn exercise(video_ready: bool) {
    let mut group = Group::new().await;
    if let Some(node) = std::env::var_os("OPENBOT_NODE") {
        Arc::make_mut(&mut group.f.state.config).node_binary = node.into();
    }
    let image_hits = Arc::new(AtomicUsize::new(0));
    let video_hits = Arc::new(AtomicUsize::new(0));
    let mut image = Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(4, 4)
        .write_to(&mut image, image::ImageFormat::Png)
        .unwrap();
    let encoded = STANDARD.encode(image.into_inner());
    let images = image_hits.clone();
    let videos = video_hits.clone();
    let video_available = Arc::new(AtomicBool::new(video_ready));
    let available = video_available.clone();
    let app = Router::new()
        .route(
            "/v1/images/generations",
            post(move || {
                let encoded = encoded.clone();
                images.fetch_add(1, Ordering::SeqCst);
                async move { Json(json!({"data":[{"b64_json":encoded}]})) }
            }),
        )
        .route(
            "/v1/videos",
            post(move || {
                let attempt = videos.fetch_add(1, Ordering::SeqCst);
                let ready = available.load(Ordering::SeqCst);
                async move {
                    if attempt == 0 {
                        StatusCode::SERVICE_UNAVAILABLE.into_response()
                    } else if ready {
                        Json(json!({"id":"lesson-clip","status":"completed"})).into_response()
                    } else {
                        StatusCode::FORBIDDEN.into_response()
                    }
                }
            }),
        )
        .route(
            "/v1/videos/lesson-clip/content",
            get(|| async { include_bytes!("media_support/unlit-moon.mp4").as_slice() }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/v1", listener.local_addr().unwrap());
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let steps = Arc::new(AtomicUsize::new(0));
    let count = steps.clone();
    let model = Model::new(Arc::new(move |body| {
        let turn = count.fetch_add(1, Ordering::SeqCst);
        Box::pin(async move {
            let names = body["tools"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| t["function"]["name"].as_str().unwrap())
                .collect::<Vec<_>>();
            assert!(names.contains(&"workspace_generate_lunar_lesson"));
            assert!(!names.contains(&"workspace_deliver"));
            assert!(!names.contains(&"workspace_deliver_website"));
            assert!(!names.contains(&"delegate"));
            assert!(!names.contains(&"workspace_generate_image"));
            assert!(!names.contains(&"workspace_generate_video"));
            match turn {
                0 | 1 => call("workspace_generate_lunar_lesson", json!({})),
                _ => finish("任务已结束。"),
            }
        })
    }))
    .await;
    group.configure(&model).await;
    let (status,profile)=group.f.request("POST",&group.f.path("/model-profiles"),Some(json!({"name":"Lesson test","provider":"openai","model":"unused","baseUrl":url,"apiKey":"test-only","activate":false})),false,Some(&group.f.owner)).await;
    assert_eq!(status, 201);
    let route = |model: &str| json!({"profileId":profile["profile"]["id"],"model":model,"protocol":"openai"});
    let (status, _) = group
        .f
        .request(
            "PUT",
            &group.f.path("/media-models"),
            Some(json!({"image":route("test-image"),"video":route("test-video")})),
            false,
            Some(&group.f.owner),
        )
        .await;
    assert_eq!(status, 200);
    let input = group
        .send(
            "请生成月相讲解图与短视频，检查后发群里。",
            "followUp",
            false,
        )
        .await;
    let mut messages = group.done_within(std::time::Duration::from_secs(150)).await;
    let list = group.f.path(&format!(
        "/conversations/{}/lunar-lessons/pending",
        group.cid
    ));
    let retry = group.f.path(&format!(
        "/conversations/{}/lunar-lessons/{}/retry",
        group.cid,
        input["id"].as_str().unwrap()
    ));
    let retry_args = Some(json!({"agentId":group.ids[0]}));
    let mut expected_calls = 2;
    let mut completed = video_ready;
    if !video_ready {
        assert!(messages.iter().all(|m| m["kind"] != "file"));
        assert!(messages.iter().any(|m| m["status"] == "error"));
        let (status, pending) = group
            .f
            .request("GET", &list, None, false, Some(&group.f.owner))
            .await;
        assert_eq!(status, 200);
        assert_eq!(pending["items"][0]["inputMessageId"], input["id"]);
        assert_eq!(pending["items"][0]["agentId"], group.ids[0]);
        assert_eq!(pending["items"][0]["code"], "MEDIA_PROVIDER_AUTH");
        let (other, _) = group
            .f
            .request(
                "POST",
                &retry,
                Some(json!({"agentId":group.ids[1]})),
                false,
                Some(&group.f.owner),
            )
            .await;
        assert_eq!(other, 404);
        if std::env::var("OPENBOT_BROWSER_TEST").as_deref() == Ok("1") {
            // Legacy versions could leave five partial jobs. The original
            // image must survive cleanup when its owner resumes the oldest.
            for newer in 0..4 {
                sqlx::query("INSERT INTO lunar_lesson_drafts(lesson,input_id,medium,created,bytes) VALUES(?,?,'image',?,X'00')")
                    .bind(format!("other-{newer}")).bind(input["id"].as_str().unwrap()).bind(chrono::Utc::now().timestamp_millis()+newer)
                    .execute(&group.store.pool).await.unwrap();
            }
            video_available.store(true, Ordering::SeqCst);
            let (status, receipt) = group
                .f
                .request(
                    "POST",
                    &retry,
                    retry_args.clone(),
                    false,
                    Some(&group.f.owner),
                )
                .await;
            assert_eq!(status, 202, "{receipt}");
            let (status, again) = group
                .f
                .request(
                    "POST",
                    &retry,
                    retry_args.clone(),
                    false,
                    Some(&group.f.owner),
                )
                .await;
            assert_eq!(status, 202, "{again}");
            assert_eq!(again["runId"], receipt["runId"]);
            messages = group.done_within(std::time::Duration::from_secs(150)).await;
            completed = true;
            expected_calls = 3;
        }
    }
    let files: Vec<_> = messages.iter().filter(|m| m["kind"] == "file").collect();
    assert_eq!(messages.iter().filter(|m| m["role"] == "user").count(), 1);
    if completed {
        let (status, receipt) = group
            .f
            .request("POST", &retry, retry_args, false, Some(&group.f.owner))
            .await;
        assert_eq!(status, 200, "{receipt}");
        assert_eq!(receipt["state"], "delivered");
        let (status, pending) = group
            .f
            .request("GET", &list, None, false, Some(&group.f.owner))
            .await;
        assert_eq!(status, 200);
        assert_eq!(pending["items"], json!([]));
        assert_eq!(files.len(), 2, "{messages:?}");
        for m in files {
            let meta = &m["metadata"];
            assert_eq!(meta["inputMessageId"], input["id"]);
            assert_eq!(m["agentId"], group.ids[0]);
            let file = meta["fileId"].as_str().unwrap();
            let path = group.f.path(&format!(
                "/conversations/{}/files/{file}/download",
                group.cid
            ));
            let (status, headers, bytes) = workspace_media_support::raw(
                &group.f,
                "GET",
                &path,
                "application/json",
                Body::empty(),
                false,
                Some(&group.f.owner),
            )
            .await;
            assert_eq!(status, 200);
            assert_eq!(headers["content-type"], meta["mimeType"].as_str().unwrap());
            assert_eq!(hex::encode(Sha256::digest(&bytes)), meta["sha256"]);
            let review = &meta["mediaReview"];
            assert_eq!(review["version"], 1);
            assert_eq!(review["subject"], "lunar-phases");
            assert_eq!(review["outcome"], "repaired");
            if meta["mimeType"] == "image/png" {
                assert_eq!(review["source"], "image-model");
            } else {
                assert_eq!(review["source"], "video-model");
                assert_eq!(review["sampledFrames"], 9);
            }
        }
    } else {
        assert!(files.is_empty());
    }
    let private: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM lunar_lesson_drafts")
        .fetch_one(&group.store.pool)
        .await
        .unwrap();
    assert_eq!(
        private,
        if video_ready {
            0
        } else if completed {
            3
        } else {
            2
        }
    );
    assert_eq!(image_hits.load(Ordering::SeqCst), 1);
    assert_eq!(video_hits.load(Ordering::SeqCst), expected_calls);
    assert_eq!(
        steps.load(Ordering::SeqCst),
        if video_ready { 3 } else { 1 }
    );
    server.abort();
}
