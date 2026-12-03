mod workspace_support;

use axum::http::HeaderMap;
use openbot_backend::workspace::{access, model};
use serde_json::{Value, json};
use workspace_support::Fixture;

#[tokio::test]
async fn media_routes_are_owner_scoped_atomic_and_resolve_secrets_only_for_execution() {
    let f = Fixture::new().await;
    let path = f.path("/media-models");
    let read = || f.request("GET", &path, None, false, Some(&f.owner));
    let save = |body: Value| f.request("PUT", &path, Some(body), false, Some(&f.owner));
    let (_, initial) = read().await;
    assert_eq!(initial, json!({"image":null, "video":null}));

    let (default_status, _) = f
        .request(
            "PUT",
            &f.path("/settings"),
            Some(json!({
                "provider":"openai","model":"default-chat","apiKey":"SYNTHETIC_CHAT_ONLY_SECRET"
            })),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(default_status, 200);
    let (status, profile) = f.request("POST", &f.path("/model-profiles"), Some(json!({
        "name":"Media test","provider":"xai","model":"chat-test","apiKey":"SYNTHETIC_MEDIA_CONFIG_SECRET"
    })), false, Some(&f.owner)).await;
    assert_eq!(status, 201);
    let id = &profile["profile"]["id"];
    let route = json!({"profileId":id, "model":"image-test"});
    let member = f
        .request(
            "PUT",
            &path,
            Some(json!({"image":route})),
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(member.0, 403);
    let (status, routes) = save(
        json!({"image":route,"video":{"profileId":id,"model":"video-test","protocol":"openai"}}),
    )
    .await;
    assert_eq!(status, 200, "{routes}");
    assert_eq!(routes["image"]["protocol"], "xai");
    assert_eq!(routes["video"]["protocol"], "openai");
    assert!(!routes.to_string().contains("SYNTHETIC_MEDIA_CONFIG_SECRET"));

    let mut headers = HeaderMap::new();
    headers.insert(
        "cookie",
        format!("openbot_account={}", f.owner_token)
            .parse()
            .unwrap(),
    );
    headers.insert("x-openbot-expected-user", f.owner.parse().unwrap());
    let grant = access::require(&f.state, &headers, &f.workspace, true, true)
        .await
        .unwrap();
    let store = grant.store(&f.state).await.unwrap();
    assert_eq!(model::media_enabled(&store).await.unwrap(), (true, true));
    let runtime = model::media_profile(&store, "image")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(runtime["apiKey"], "SYNTHETIC_MEDIA_CONFIG_SECRET");
    assert_eq!(runtime["model"], "image-test");
    assert_eq!(runtime["baseUrl"], "https://api.x.ai/v1");
    let chat = f.bootstrap().await;
    assert_ne!(chat["settings"]["profileId"], *id);

    let remove_path = f.path(&format!("/model-profiles/{}", id.as_str().unwrap()));
    let remove = || f.request("DELETE", &remove_path, None, false, Some(&f.owner));
    assert_eq!(remove().await.0, 409);
    for invalid in [
        json!({"image":null,"video":{"profileId":id,"model":"video-test","protocol":"unexpected"}}),
        json!({"image":{"profileId":id,"model":"media","apiKey":"unexpected"}}),
        json!({"video":{"profileId":uuid::Uuid::new_v4().to_string(),"model":"missing"}}),
        json!({"image":{"protocol":"huggingface-space","profileId":id}}),
        json!({"image":{"protocol":"huggingface-space","baseUrl":"https://unexpected.example"}}),
        json!({"image":{"protocol":"huggingface-space","model":"unlisted"}}),
    ] {
        assert!(save(invalid).await.0 >= 400);
        assert_eq!(read().await.1, routes);
    }
    let demo = json!({"protocol":"huggingface-space"});
    let (status, public) = save(json!({"image":demo,"video":demo})).await;
    assert_eq!(status, 200);
    for (kind, name) in [
        ("image", "Tongyi-MAI/Z-Image-Turbo"),
        ("video", "Lightricks/ltx-video-distilled"),
    ] {
        let expected = json!({"protocol":"huggingface-space","model":name});
        assert_eq!(public[kind], expected);
        assert_eq!(
            model::media_profile(&store, kind).await.unwrap().unwrap(),
            expected
        );
    }
    assert_eq!(save(json!({"image":null})).await.0, 200);
    assert_eq!(model::media_enabled(&store).await.unwrap(), (false, true));
    assert!(
        model::media_profile(&store, "image")
            .await
            .unwrap()
            .is_none()
    );
    assert_eq!(save(json!({"video":null})).await.0, 200);
    assert_eq!(remove().await.0, 200);
    f.close().await;
}
