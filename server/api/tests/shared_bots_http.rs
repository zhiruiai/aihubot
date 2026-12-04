mod shared_bots_support;
use openbot_backend::workspace::Table;
use serde_json::{Value, json};
use shared_bots_support::*;

#[tokio::test]
async fn source_owner_controls_team_scope_and_directory_get_never_initializes_personal_storage() {
    let mut s = Shared::new().await;
    let personal_db = s.f.directory.path().join("spaces").join(&s.personal);
    assert!(!personal_db.exists());
    let path = format!("/api/shared-bots?personalWorkspaceId={}", s.personal);
    let (status, items) =
        s.f.request("GET", &path, None, true, Some(&s.f.member))
            .await;
    assert_eq!(status, 200, "{items}");
    assert_eq!(items.as_array().unwrap().len(), 1);
    assert!(items[0].get("joined").is_none());
    assert!(!personal_db.exists());
    assert!(items[0].get("instructions").is_none());
    for (member, expected) in [(true, None), (true, Some(s.f.owner.as_str()))] {
        assert_eq!(
            s.f.request("GET", &path, None, member, expected).await.0,
            403
        );
    }
    assert_eq!(
        s.f.request("GET", &s.sharing(), None, true, Some(&s.f.member))
            .await
            .0,
        403
    );
    let invalid = json!({"requestId":id(),"expectedRevision":s.share["revision"],"targetTeamId":s.f.workspace,"audience":["selected"],"memberIds":[]});
    let (code, error) =
        s.f.request("PUT", &s.sharing(), Some(invalid), false, Some(&s.f.owner))
            .await;
    assert_eq!(code, 400);
    assert_eq!(error["code"], "SHARED_BOT_NOT_APPLIED");
    s.update(json!({"audience":"selected","memberIds":[s.f.owner]}))
        .await;
    assert_eq!(
        s.f.request("GET", "/api/shared-bots", None, true, Some(&s.f.member))
            .await
            .1,
        json!([])
    );
    let owner_items =
        s.f.request("GET", "/api/shared-bots", None, false, Some(&s.f.owner))
            .await
            .1;
    assert_eq!(
        owner_items.as_array().unwrap().len(),
        1,
        "creator retains eligibility"
    );
    s.close().await;
}
#[tokio::test]
async fn add_is_atomic_idempotent_private_and_read_receipt_survives_revoke() {
    let s = Shared::new().await;
    let request = id();
    let body = json!({"requestId":request,"shareId":s.share["id"]});
    let reference_path = s.ref_path();
    let ((a_status, a), (b_status, b)) = tokio::join!(
        s.f.request(
            "POST",
            &reference_path,
            Some(body.clone()),
            true,
            Some(&s.f.member)
        ),
        s.f.request(
            "POST",
            &reference_path,
            Some(body.clone()),
            true,
            Some(&s.f.member)
        )
    );
    assert_eq!((a_status, b_status), (201, 201), "{a} {b}");
    assert_eq!(a, b);
    let next = s.add().await;
    assert_eq!(a["agentId"], next["agentId"]);
    assert_eq!(a["conversationId"], next["conversationId"]);
    let target =
        s.f.state
            .workspace
            .get(&s.personal, &s.personal)
            .await
            .unwrap();
    assert_eq!(
        target
            .list(Table::Agents)
            .await
            .unwrap()
            .iter()
            .filter(|a| a.get("sharedBot").is_some())
            .count(),
        1
    );
    let raw = target
        .get(Table::Agents, a["agentId"].as_str().unwrap())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(raw["avatarImageId"], Value::Null);
    assert_ne!(raw["id"], s.agent);
    assert!(target.list(Table::Memories).await.unwrap().is_empty());
    let local_skills = target.list(Table::Skills).await.unwrap();
    assert!(
        local_skills
            .iter()
            .all(|skill| skill["agentId"] != a["agentId"])
    );
    assert!(local_skills.iter().all(|skill| skill["agentId"] != s.agent));
    let bootstrap = format!("/api/workspaces/{}/bootstrap", s.personal);
    assert_eq!(
        s.f.request("GET", &bootstrap, None, false, Some(&s.f.owner))
            .await
            .0,
        403,
        "source owner cannot see recipient private chat"
    );
    let message = json!({"id":id(),"role":"user","conversationId":a["conversationId"],"content":"PRIVATE_RECIPIENT_TEXT"});
    target.put(Table::Messages, &message).await.unwrap();
    assert!(
        !s.f.bootstrap()
            .await
            .to_string()
            .contains("PRIVATE_RECIPIENT_TEXT")
    );
    let (status, _) =
        s.f.request(
            "POST",
            &format!("{}/revoke", s.sharing()),
            Some(json!({"requestId":id(),"expectedRevision":s.share["revision"]})),
            false,
            Some(&s.f.owner),
        )
        .await;
    assert_eq!(status, 200);
    let replay =
        s.f.request("POST", &s.ref_path(), Some(body), true, Some(&s.f.member))
            .await;
    assert_eq!(replay.0, 201);
    assert_eq!(replay.1, a);
    let recovered =
        s.f.request(
            "GET",
            &format!("{}/{request}", s.ref_path()),
            None,
            true,
            Some(&s.f.member),
        )
        .await;
    assert_eq!(recovered, (200, a.clone()));
    let (_, state) =
        s.f.request("GET", &bootstrap, None, true, Some(&s.f.member))
            .await;
    assert!(
        state["messages"]
            .to_string()
            .contains("PRIVATE_RECIPIENT_TEXT")
    );
    assert_eq!(
        state["agents"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["id"] == a["agentId"])
            .unwrap()["sharedBot"]["status"],
        "unavailable"
    );
    s.close().await;
}
#[tokio::test]
async fn shared_profile_and_main_dm_are_managed_and_cannot_be_forked_or_reshared() {
    let s = Shared::new().await;
    let receipt = s.add().await;
    let prefix = format!("/api/workspaces/{}", s.personal);
    let agent = receipt["agentId"].as_str().unwrap();
    let chat = receipt["conversationId"].as_str().unwrap();
    for (method, path, body) in [
        (
            "PATCH",
            format!("{prefix}/agents/{agent}"),
            Some(json!({"name":"Override"})),
        ),
        ("DELETE", format!("{prefix}/agents/{agent}"), None),
        (
            "PATCH",
            format!("{prefix}/conversations/{chat}"),
            Some(json!({"isGroup":true})),
        ),
        ("DELETE", format!("{prefix}/conversations/{chat}"), None),
        ("GET", format!("{prefix}/agents/{agent}/sharing"), None),
    ] {
        let (status, body) =
            s.f.request(method, &path, body, true, Some(&s.f.member))
                .await;
        assert!(
            [400, 403, 409].contains(&status),
            "{method} {path} {status} {body}"
        );
    }
    let target =
        s.f.state
            .workspace
            .get(&s.personal, &s.personal)
            .await
            .unwrap();
    assert!(
        target
            .get(Table::Conversations, chat)
            .await
            .unwrap()
            .is_some()
    );
    let (_, state) =
        s.f.request(
            "GET",
            &format!("{prefix}/bootstrap"),
            None,
            true,
            Some(&s.f.member),
        )
        .await;
    assert!(
        state["agents"]
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["id"] == agent && a["sharedBot"]["status"] == "active")
    );
    s.close().await;
}
#[tokio::test]
async fn account_header_and_target_workspace_cannot_be_switched_during_join_or_bootstrap() {
    let s = Shared::new().await;
    let body = json!({"requestId":id(),"shareId":s.share["id"]});
    assert_eq!(
        s.f.request(
            "POST",
            &s.ref_path(),
            Some(body.clone()),
            true,
            Some(&s.f.owner)
        )
        .await
        .0,
        403
    );
    assert_eq!(
        s.f.request(
            "POST",
            &s.ref_path(),
            Some(body.clone()),
            false,
            Some(&s.f.owner)
        )
        .await
        .0,
        403
    );
    assert_eq!(
        s.f.request(
            "POST",
            &s.f.path("/shared-bot-references"),
            Some(body),
            false,
            Some(&s.f.owner)
        )
        .await
        .0,
        403
    );
    s.add().await;
    let path = format!("/api/workspaces/{}/bootstrap", s.personal);
    assert_eq!(
        s.f.request("GET", &path, None, true, Some(&s.f.owner))
            .await
            .0,
        403
    );
    assert_eq!(
        s.f.request("GET", &path, None, true, Some(&s.f.member))
            .await
            .0,
        200
    );
    s.close().await;
}

#[tokio::test]
async fn shared_bot_appearance_tracks_its_owner_after_joining() {
    let s = Shared::new().await;
    let path = s.f.path(&format!("/agents/{}", s.agent));
    let update = |body| {
        s.f.request("PATCH", &path, Some(body), false, Some(&s.f.owner))
    };
    let (status, _) = update(json!({"avatarMaterial":"glass","avatarEyeColor":"#aaccee"})).await;
    assert_eq!(status, 200);
    let (status, catalog) =
        s.f.request("GET", "/api/shared-bots", None, true, Some(&s.f.member))
            .await;
    assert_eq!(status, 200);
    assert_eq!(catalog[0]["avatarMaterial"], "glass");
    assert_eq!(catalog[0]["avatarEyeColor"], "#aaccee");
    let receipt = s.add().await;
    let (status, _) = update(json!({"avatarMaterial":null,"avatarEyeColor":"#123abc"})).await;
    assert_eq!(status, 200);
    let (status, snapshot) =
        s.f.request(
            "GET",
            &format!("/api/workspaces/{}/bootstrap", s.personal),
            None,
            true,
            Some(&s.f.member),
        )
        .await;
    assert_eq!(status, 200);
    let agent = snapshot["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|agent| agent["id"] == receipt["agentId"])
        .unwrap();
    assert!(agent["avatarMaterial"].is_null());
    assert_eq!(agent["avatarEyeColor"], "#123abc");
    s.close().await;
}

#[tokio::test]
async fn published_avatar_of_a_shared_alias_honors_the_same_audience_in_a_room() {
    let mut s = Shared::new().await;
    let asset = id();
    sqlx::query("INSERT INTO avatar_assets(id,data,bytes,published) VALUES(?,?,?,0)")
        .bind(&asset)
        .bind(json!({"id":asset,"width":512,"height":512,"mimeType":"image/webp"}).to_string())
        .bind(b"RIFF0000WEBPchecked-avatar".to_vec())
        .execute(&s.source.pool)
        .await
        .unwrap();
    let (status, updated) =
        s.f.request(
            "PATCH",
            &s.f.path(&format!("/agents/{}", s.agent)),
            Some(json!({"avatarImageId":asset})),
            false,
            Some(&s.f.owner),
        )
        .await;
    assert_eq!(status, 200, "{updated}");
    let imported = s.add().await;
    let bot = imported["agentId"].as_str().unwrap();
    let base = format!("/api/workspaces/{}", s.personal);
    let (status, room) =
        s.f.request(
            "POST",
            &format!("{base}/conversations"),
            Some(json!({"isGroup":true,"agentIds":[bot],"title":"Alias review"})),
            true,
            Some(&s.f.member),
        )
        .await;
    assert_eq!(status, 201, "{room}");
    let root = format!("{base}/conversations/{}", room["id"].as_str().unwrap());
    let f = &s.f;
    let request =
        |path: String| async move { f.request("GET", &path, None, true, Some(&f.member)).await };
    let (status, picture) = request(format!("{root}/bot-avatars/{bot}")).await;
    assert_eq!(status, 200, "{picture}");
    assert!(
        picture["invalid"]
            .as_str()
            .unwrap()
            .ends_with("WEBPchecked-avatar")
    );
    let (_, snapshot) = request(format!("{root}/shared")).await;
    assert_eq!(snapshot["agents"][0]["hasAvatarImage"], true);
    let (_, list) = request(format!("{base}/conversations")).await;
    let row = list["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == room["id"])
        .unwrap();
    assert_eq!(
        row["avatarBot"]["avatarRevision"],
        snapshot["agents"][0]["avatarRevision"]
    );
    let (_, local) = request(format!("{base}/bootstrap")).await;
    let local_bot = local["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == bot)
        .unwrap();
    assert!(
        local_bot["sharedBot"]["avatarPath"]
            .as_str()
            .unwrap()
            .starts_with("/api/shared-bots/")
    );
    assert!(!snapshot.to_string().contains(&asset));
    s.update(json!({"audience":"selected","memberIds":[s.f.owner]}))
        .await;
    let (status, _) =
        s.f.request(
            "GET",
            &format!("{root}/bot-avatars/{bot}"),
            None,
            true,
            Some(&s.f.member),
        )
        .await;
    assert_eq!(status, 403);
    let (_, snapshot) =
        s.f.request(
            "GET",
            &format!("{root}/shared"),
            None,
            true,
            Some(&s.f.member),
        )
        .await;
    assert!(snapshot["agents"][0].get("hasAvatarImage").is_none());
    s.close().await;
}
