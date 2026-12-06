#[path = "collaboration_member_bots/avatar_images.rs"]
mod avatar_images;
mod workspace_media_support;
mod workspace_support;

use serde_json::{Value, json};
use workspace_support::Fixture;

async fn post(f: &Fixture, path: &str, body: Value, guest: bool, expected: u16) -> Value {
    let user = if guest { &f.member } else { &f.owner };
    let (status, value) = f.request("POST", path, Some(body), guest, Some(user)).await;
    assert_eq!(status, expected, "{value}");
    value
}

#[tokio::test]
async fn group_members_bring_their_own_bots_without_exporting_private_definitions() {
    let f = Fixture::new().await;
    sqlx::query("UPDATE workspaces SET kind='personal'")
        .execute(&f.db)
        .await
        .unwrap();
    sqlx::query("DELETE FROM memberships WHERE workspace_id=? AND user_id=?")
        .bind(&f.workspace)
        .bind(&f.member)
        .execute(&f.db)
        .await
        .unwrap();
    let host = f.path("");
    let guest = format!("/api/workspaces/{}", f.foreign);
    let a = post(
        &f,
        &format!("{host}/agents"),
        json!({"name":"Sales desk","role":"Sales review"}),
        false,
        201,
    )
    .await;
    let b=post(&f,&format!("{guest}/agents"),json!({"name":"Delivery desk","role":"Delivery review","avatarMaterial":"glass","avatarEyeColor":"#070708","instructions":"private-source-instructions"}),true,201).await;
    let group = post(
        &f,
        &format!("{host}/conversations"),
        json!({"title":"Joint review","isGroup":true,"agentIds":[a["id"]]}),
        false,
        201,
    )
    .await;
    let room = format!("{host}/conversations/{}", group["id"].as_str().unwrap());
    let endpoint = format!("{room}/member-bots");
    let invite = post(
        &f,
        &format!("{room}/people/invitations"),
        json!({"recipientUserId":f.member}),
        false,
        201,
    )
    .await;
    post(&f, &endpoint, json!({"agentId":b["id"]}), true, 403).await;
    post(
        &f,
        &format!(
            "/api/group-invitations/{}",
            invite["token"].as_str().unwrap()
        ),
        json!({}),
        true,
        200,
    )
    .await;
    let (_, list) = f
        .request("GET", &endpoint, None, true, Some(&f.member))
        .await;
    assert_eq!(
        list["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|bot| bot["id"] == b["id"] && bot["added"] == false)
            .count(),
        1
    );
    assert!(!list.to_string().contains("private-source-instructions"));
    post(&f, &endpoint, json!({"agentId":b["id"]}), false, 403).await;
    post(
        &f,
        &endpoint,
        json!({"agentId":b["id"],"ownerUserId":f.member}),
        false,
        400,
    )
    .await;
    // A visiting colleague can bring the seventh Bot from their own space.
    for number in 2..=6 {
        let extra = post(
            &f,
            &format!("{host}/agents"),
            json!({"name":format!("Review bot {number}")}),
            false,
            201,
        )
        .await;
        post(&f, &endpoint, json!({"agentId":extra["id"]}), false, 201).await;
    }
    let link = post(&f, &endpoint, json!({"agentId":b["id"]}), true, 201).await;
    assert_ne!(link["agentId"], b["id"]);
    assert_eq!(
        link,
        post(&f, &endpoint, json!({"agentId":b["id"]}), true, 200).await
    );
    let (_, snapshot) = f
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(
        snapshot["conversation"]["agentIds"]
            .as_array()
            .unwrap()
            .len(),
        7
    );
    let projected = snapshot["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|agent| agent["id"] == link["agentId"])
        .unwrap();
    avatar_images::check(&f, &room, &a, &b, link["agentId"].as_str().unwrap()).await;
    assert_eq!(projected["ownership"]["userId"], f.member);
    assert_eq!(projected["role"], "Delivery review");
    assert!(!snapshot.to_string().contains("private-source-instructions"));
    let (status, _) = f
        .request(
            "PATCH",
            &format!("{host}/agents/{}", link["agentId"].as_str().unwrap()),
            Some(json!({"name":"Changed by host"})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 403);
    post(
        &f,
        &format!("{host}/conversations"),
        json!({"title":"Different group","isGroup":true,"agentIds":[link["agentId"]]}),
        false,
        400,
    )
    .await;
    // A surviving host alias no longer represents a member if its source Bot is removed.
    let host_store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let prior_message = json!({
        "id":"prior-delivery-reply","conversationId":group["id"],"agentId":link["agentId"],
        "role":"assistant","kind":"text","content":"Delivery reviewed.","status":"done",
        "metadata":{"author":{"name":"Delivery desk"}}
    });
    host_store
        .put(openbot_backend::workspace::Table::Messages, &prior_message)
        .await
        .unwrap();
    let original_ids = snapshot["conversation"]["agentIds"].as_array().unwrap();
    for expected in [9, 8] {
        if expected == 8 {
            let before = host_store.sync()["revision"].as_u64().unwrap();
            let (status, result) = f
                .request(
                    "DELETE",
                    &format!("{guest}/agents/{}", b["id"].as_str().unwrap()),
                    None,
                    true,
                    Some(&f.member),
                )
                .await;
            assert_eq!(status, 200, "{result}");
            assert!(host_store.sync()["revision"].as_u64().unwrap() > before);
        }
        let current_ids: Vec<_> = original_ids
            .iter()
            .filter(|id| expected == 9 || **id != link["agentId"])
            .cloned()
            .collect();
        let verify_history = |view: &Value| {
            let old = view["messages"]
                .as_array()
                .unwrap()
                .iter()
                .find(|message| message["id"] == prior_message["id"])
                .unwrap();
            assert_eq!(old["agentId"], prior_message["agentId"]);
            assert_eq!(old["content"], prior_message["content"]);
            assert_eq!(
                old["metadata"]["author"],
                prior_message["metadata"]["author"]
            );
        };
        let (status, shared) = f
            .request(
                "GET",
                &format!("{room}/shared"),
                None,
                true,
                Some(&f.member),
            )
            .await;
        assert_eq!(status, 200, "{shared}");
        assert_eq!(shared["conversation"]["agentIds"], json!(current_ids));
        let shared_ids: Vec<_> = shared["agents"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| &a["id"])
            .collect();
        assert_eq!(json!(shared_ids), json!(current_ids));
        verify_history(&shared);
        for (endpoint, key, guest) in [
            (f.path("/bootstrap"), "conversations", false),
            (f.path("/conversations"), "conversations", false),
            ("/api/group-memberships".to_owned(), "groups", true),
        ] {
            let (status, view) = f
                .request(
                    "GET",
                    &endpoint,
                    None,
                    guest,
                    Some(if guest { &f.member } else { &f.owner }),
                )
                .await;
            assert_eq!(status, 200, "{view}");
            let cover = view[key]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["id"] == group["id"] || c["conversationId"] == group["id"])
                .unwrap();
            assert_eq!(cover["avatarMemberCount"], expected, "{cover}");
            if endpoint.ends_with("/bootstrap") {
                assert_eq!(cover["agentIds"], json!(current_ids));
                verify_history(&view);
            }
        }
    }
    let stored = host_store
        .get(
            openbot_backend::workspace::Table::Conversations,
            group["id"].as_str().unwrap(),
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(stored["agentIds"], json!(original_ids));
    let (status, _) = f
        .request(
            "DELETE",
            &format!("{room}/people/{}", f.member),
            None,
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200);
    let path = format!("{room}/bot-avatars/{}", link["agentId"].as_str().unwrap());
    assert_eq!(
        f.request("GET", &path, None, false, Some(&f.owner)).await.0,
        404
    );
    assert_eq!(
        f.request("GET", &path, None, true, Some(&f.member)).await.0,
        403
    );
    let (_, snapshot) = f
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            false,
            Some(&f.owner),
        )
        .await;
    assert!(
        !snapshot["conversation"]["agentIds"]
            .as_array()
            .unwrap()
            .contains(&link["agentId"])
    );
    post(&f, &endpoint, json!({"agentId":b["id"]}), true, 403).await;
}

#[tokio::test]
async fn only_a_verified_personal_owner_can_bring_an_unstamped_seed_bot() {
    let f = Fixture::new().await;
    sqlx::query("UPDATE workspaces SET kind='personal' WHERE id=?")
        .bind(&f.foreign)
        .execute(&f.db)
        .await
        .unwrap();
    let host = f.bootstrap().await;
    let guest = format!("/api/workspaces/{}", f.foreign);
    let (_, personal) = f
        .request(
            "GET",
            &format!("{guest}/bootstrap"),
            None,
            true,
            Some(&f.member),
        )
        .await;
    let own_seed = &personal["agents"][0];
    let team_seed = &host["agents"][0];
    assert_eq!(own_seed["name"], "小欧");
    assert!(own_seed.get("ownerUserId").is_none());
    let group = post(
        &f,
        &f.path("/conversations"),
        json!({"title":"Team review","isGroup":true,"agentIds":[team_seed["id"]]}),
        false,
        201,
    )
    .await;
    let room = f.path(&format!("/conversations/{}", group["id"].as_str().unwrap()));
    let invite = post(
        &f,
        &format!("{room}/people/invitations"),
        json!({"recipientUserId":f.member}),
        false,
        201,
    )
    .await;
    post(
        &f,
        &format!(
            "/api/group-invitations/{}",
            invite["token"].as_str().unwrap()
        ),
        json!({}),
        true,
        200,
    )
    .await;
    let path = format!("{room}/member-bots");
    post(&f, &path, json!({"agentId": team_seed["id"]}), false, 403).await;
    post(&f, &path, json!({"agentId":team_seed["id"]}), true, 403).await;
    let (_, available) = f.request("GET", &path, None, true, Some(&f.member)).await;
    assert!(
        available["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|bot| bot["id"] == own_seed["id"])
    );
    let contribution = post(&f, &path, json!({"agentId":own_seed["id"]}), true, 201).await;
    assert_ne!(contribution["agentId"], own_seed["id"]);

    // Simulate an explicitly different historical owner in this user's space.
    let source = f.state.workspace.get(&f.foreign, &f.foreign).await.unwrap();
    sqlx::query("UPDATE agents SET data=json_set(data,'$.ownerUserId',?) WHERE id=?")
        .bind(&f.owner)
        .bind(own_seed["id"].as_str().unwrap())
        .execute(&source.pool)
        .await
        .unwrap();
    post(&f, &path, json!({"agentId":own_seed["id"]}), true, 403).await;
    let (_, available) = f.request("GET", &path, None, true, Some(&f.member)).await;
    assert!(
        available["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|bot| bot["id"] != own_seed["id"])
    );
    f.close().await;
}
