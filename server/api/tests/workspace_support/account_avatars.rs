use crate::workspace_support::Fixture;
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageFormat};
use serde_json::{Value, json};
use std::io::Cursor;

fn photo() -> String {
    let mut bytes = Cursor::new(Vec::new());
    DynamicImage::new_rgb8(12, 12)
        .write_to(&mut bytes, ImageFormat::Png)
        .unwrap();
    STANDARD.encode(bytes.into_inner())
}

#[tokio::test]
async fn account_photo_is_scoped_to_identity_and_appears_on_collaboration_covers() {
    let app = Fixture::new().await;
    let upload = "/api/account/avatar";
    let image = photo();
    let body = || Some(json!({"image":image,"expectedUserId":app.owner}));
    assert_eq!(
        app.request("PATCH", upload, body(), true, None).await.0,
        409
    );
    let (status, updated) = app.request("PATCH", upload, body(), false, None).await;
    assert_eq!(status, 200, "{updated}");
    let version = updated["user"]["avatarVersion"].as_str().unwrap();
    let path = format!("/api/account/avatars/{}/{version}", app.owner);
    let read = |member| app.request("GET", &path, None, member, None);
    let (status, webp) = read(false).await;
    assert_eq!(status, 200);
    assert!(webp["invalid"].as_str().unwrap().starts_with("RIFF"));
    assert!(webp["invalid"].as_str().unwrap().contains("WEBP"));
    assert_eq!(read(true).await.0, 200);
    assert_eq!(app.with_cookie("GET", &path, None, "", None).await.0, 401);
    assert_eq!(
        app.request(
            "PATCH",
            upload,
            Some(json!({"image":"eA==","expectedUserId":app.owner})),
            false,
            None
        )
        .await
        .0,
        400
    );

    sqlx::query("DELETE FROM memberships WHERE workspace_id=? AND user_id=?")
        .bind(&app.workspace)
        .bind(&app.member)
        .execute(&app.db)
        .await
        .unwrap();
    assert_eq!(read(true).await.0, 404);
    let boot = app.bootstrap().await;
    let (status, room) = app
        .request(
            "POST",
            &app.path("/conversations"),
            Some(
                json!({"isGroup":true,"title":"Project team","agentIds":[boot["agents"][0]["id"]]}),
            ),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{room}");
    let id = room["id"].as_str().unwrap();
    let api = app.path(&format!("/conversations/{id}/people"));
    let (status, invitation) = app
        .request(
            "POST",
            &format!("{api}/invitations"),
            Some(json!({"recipientUserId":app.member})),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{invitation}");
    let join = format!(
        "/api/group-invitations/{}",
        invitation["token"].as_str().unwrap()
    );
    assert_eq!(
        app.request("POST", &join, Some(json!({})), true, Some(&app.member))
            .await
            .0,
        200
    );
    assert_eq!(read(true).await.0, 200);
    let roster = app
        .request("GET", &api, None, true, Some(&app.member))
        .await
        .1;
    assert_eq!(roster["members"][0]["avatarVersion"], version);
    let (_, groups) = app
        .request(
            "GET",
            "/api/group-memberships",
            None,
            true,
            Some(&app.member),
        )
        .await;
    let members = &groups["groups"][0]["avatarMembers"];
    assert_eq!(
        members[0],
        json!({"id":app.owner,"name":"owner@example.test","avatarVersion":version})
    );
    assert!(members[1].get("avatarVersion").is_none());
    let fresh = app.bootstrap().await;
    assert_eq!(
        &fresh["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == id)
            .unwrap()["avatarMembers"],
        members
    );

    let directory = "/api/account/contacts";
    app.request(
        "PATCH",
        directory,
        Some(json!({"enabled":true})),
        true,
        Some(&app.member),
    )
    .await;
    let (status, contacts) = app
        .request(
            "POST",
            directory,
            Some(json!({"userId":app.owner,"workspaceId":app.workspace,"conversationId":id})),
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{contacts}");
    assert_eq!(contacts["contacts"][0]["avatarVersion"], version);
    assert_eq!(
        app.request(
            "DELETE",
            &format!("{api}/{}", app.member),
            Some(json!({})),
            false,
            Some(&app.owner)
        )
        .await
        .0,
        200
    );
    assert_eq!(read(true).await.0, 200);
    app.request(
        "PATCH",
        directory,
        Some(json!({"enabled":false})),
        true,
        Some(&app.member),
    )
    .await;
    assert_eq!(read(true).await.0, 404);
    let (_, replaced) = app.request("PATCH", upload, body(), false, None).await;
    let replacement = replaced["user"]["avatarVersion"].as_str().unwrap();
    assert_ne!(version, replacement);
    assert_eq!(read(false).await.0, 404);
    let (_, removed) = app
        .request(
            "PATCH",
            upload,
            Some(json!({"image":Value::Null,"expectedUserId":app.owner})),
            false,
            None,
        )
        .await;
    assert!(removed["user"].get("avatarVersion").is_none());
    assert_eq!(
        app.request(
            "GET",
            &format!("/api/account/avatars/{}/{replacement}", app.owner),
            None,
            false,
            None
        )
        .await
        .0,
        404
    );
    app.close().await;
}
