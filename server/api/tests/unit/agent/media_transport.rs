use super::*;

#[test]
fn rejects_mislabeled_and_truncated_bytes() {
    for bytes in [b"<!doctype html>".as_slice(), b"\x89PNG\r\n\x1a\n"] {
        assert!(validate(Kind::Image, bytes.to_vec()).is_err());
    }
    let mut data = b"\0\0\0\x10ftypisom\0\0\0\0\0\0\0\x0cmoov0000\0\0\0\x0cmdat0000".to_vec();
    assert!(mp4(&data));
    data.pop();
    assert!(!mp4(&data));
    assert!(!mp4(b"\0\0\0\x08ftyp"));
}

#[tokio::test]
async fn asset_download_refuses_cross_origin_local_addresses_and_credentials() {
    let p = Provider {
        http: client().build().unwrap(),
        base: "https://example.org/v1",
        model: "test",
        key: "test",
        xai: false,
    };
    let grant: Authority = std::sync::Arc::new(|| Box::pin(async { Ok(()) }));
    for url in [
        "http://127.0.0.1/video.mp4",
        "https://localhost/video.mp4",
        "https://user:password@example.org/video.mp4",
        "file:///tmp/media.mp4",
    ] {
        assert!(p.download_asset(url, &grant).await.is_err());
    }
}

#[tokio::test]
async fn xai_video_polls_authenticated_job_and_fetches_clip_without_credentials() {
    use axum::{
        Json, Router,
        http::HeaderMap,
        routing::{get, post},
    };
    use std::sync::Arc;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let clip_url = format!("{origin}/clip.mp4?token=result");
    let app = Router::new()
        .route(
            "/v1/videos/generations",
            post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(headers["authorization"], "Bearer test");
                assert_eq!(body["model"], "test-video");
                assert_eq!(body["duration"], 6);
                Json(json!({"request_id":"job-1"}))
            }),
        )
        .route(
            "/v1/videos/job-1",
            get(move |headers: HeaderMap| {
                let url = clip_url.clone();
                async move {
                    assert_eq!(headers["authorization"], "Bearer test");
                    Json(json!({"status":"done","video":{"url":url}}))
                }
            }),
        )
        .route(
            "/clip.mp4",
            get(|headers: HeaderMap| async move {
                assert!(headers.get("authorization").is_none());
                include_bytes!("../../media_support/clip.mp4").as_slice()
            }),
        );
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let grant: Authority = Arc::new(|| Box::pin(async { Ok(()) }));
    let profile = json!({"baseUrl":format!("{origin}/v1"),"model":"test-video","protocol":"xai","apiKey":"test"});
    let clip = generate(&profile, Kind::Video, "Show a lunar orbit", "test", &grant)
        .await
        .unwrap();
    assert_eq!(
        clip.bytes,
        include_bytes!("../../media_support/clip.mp4").as_slice()
    );
    server.abort();
}
