mod workspace_media_support;
mod workspace_support;

use axum::body::Body;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::json;
use workspace_support::Fixture;

#[tokio::test]
async fn invited_coworker_recording_is_playable_only_in_its_conversation() {
    let app = Fixture::new().await;
    sqlx::query("DELETE FROM memberships WHERE workspace_id=? AND user_id=?")
        .bind(&app.workspace)
        .bind(&app.member)
        .execute(&app.db)
        .await
        .unwrap();
    let boot = app.bootstrap().await;
    let root = app.path("/conversations");
    let (status, group) = app
        .request(
            "POST",
            &root,
            Some(json!({
                "title":"Voice review", "agentIds":[boot["agents"][0]["id"]], "isGroup":true,
            })),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{group}");
    let cid = group["id"].as_str().unwrap();
    let room = format!("{root}/{cid}");
    let (status, invite) = app
        .request(
            "POST",
            &format!("{room}/people/invitations"),
            Some(json!({"recipientUserId":app.member})),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{invite}");
    let join = format!(
        "/api/group-invitations/{}",
        invite["token"].as_str().unwrap()
    );
    assert_eq!(
        app.request("POST", &join, Some(json!({})), true, Some(&app.member))
            .await
            .0,
        200
    );

    let recording_id = uuid::Uuid::new_v4().to_string();
    let mut wav = b"RIFF\xa4\x3e\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data\x80\x3e\x00\x00".to_vec();
    wav.extend([1; 16_000]);
    let recording = json!({
        "name":format!("recording-{recording_id}.wav"), "type":"audio/wav",
        "content":STANDARD.encode(&wav), "voiceRecordingId":recording_id
    });
    let recording_upload = format!("{room}/files");
    let post_recording = || {
        app.request(
            "POST",
            &recording_upload,
            Some(recording.clone()),
            true,
            Some(&app.member),
        )
    };
    let (status, recorded) = post_recording().await;
    assert_eq!(status, 201, "{recorded}");
    assert_eq!(post_recording().await, (201, recorded.clone()));
    let (status, room_snapshot) = app
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 200, "{room_snapshot}");
    let matching: Vec<_> = room_snapshot["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|entry| entry["id"] == recording_id)
        .collect();
    assert_eq!(matching.len(), 1);
    assert_eq!(matching[0]["userId"], app.member);
    assert_eq!(
        matching[0]["metadata"]["voiceRecording"],
        json!({"durationMs":500})
    );
    assert_eq!(
        room_snapshot["voiceFiles"],
        json!([{
            "id":recording_id, "conversationId":group["id"], "type":"audio/wav",
            "name":recorded["name"], "sha256":recorded["sha256"], "size":wav.len(),
        }])
    );
    let recording_download = format!("{room}/files/{recording_id}/download");
    let (status, headers, received) = workspace_media_support::raw(
        &app,
        "GET",
        &recording_download,
        "application/json",
        Body::empty(),
        false,
        Some(&app.owner),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "audio/wav");
    assert_eq!(received, wav);

    let other = boot["conversations"][0]["id"].as_str().unwrap();
    assert_eq!(
        app.request(
            "GET",
            &format!("{root}/{other}/files/{recording_id}/download"),
            None,
            false,
            Some(&app.owner),
        )
        .await
        .0,
        404
    );
    assert_eq!(
        app.request(
            "DELETE",
            &format!("{room}/people/{}", app.member),
            None,
            false,
            Some(&app.owner),
        )
        .await
        .0,
        200
    );
    assert_eq!(
        app.request("GET", &recording_download, None, true, Some(&app.member))
            .await
            .0,
        403
    );
    app.close().await;
}
