#[path = "workspace_support/human_voice.rs"]
mod human_voice;
mod workspace_media_support;
mod workspace_support;
use axum::{
    body::Body,
    http::{HeaderMap, header::SET_COOKIE},
};
use openbot_backend::workspace::Table;
use serde_json::{Value, json};
use workspace_support::Fixture;

fn account_cookie(headers: &HeaderMap) -> &str {
    headers[SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
}

async fn check_owner_coworker_mark(app: &Fixture, conversation_id: &Value, expected: bool) {
    let boot = app.bootstrap().await;
    let path = app.path("/conversations");
    let (status, index) = app
        .request("GET", &path, None, false, Some(&app.owner))
        .await;
    assert_eq!(status, 200, "{index}");
    for data in [boot, index] {
        let chat = data["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|chat| &chat["id"] == conversation_id)
            .unwrap();
        assert_eq!(chat["hasOtherPeople"], expected, "{chat}");
    }
}

#[tokio::test]
async fn invitation_is_a_group_grant_and_allows_human_mentions_and_private_handoffs() {
    let app = Fixture::new().await;
    sqlx::query("DELETE FROM memberships WHERE workspace_id=? AND user_id=?")
        .bind(&app.workspace)
        .bind(&app.member)
        .execute(&app.db)
        .await
        .unwrap();
    sqlx::query("UPDATE workspaces SET kind='personal' WHERE id=?")
        .bind(&app.workspace)
        .execute(&app.db)
        .await
        .unwrap();
    let boot = app.bootstrap().await;
    let bot = &boot["agents"][0]["id"];
    let group_path = app.path("/conversations");
    let (status, group) = app
        .request(
            "POST",
            &group_path,
            Some(json!({
                "title":"Restock July","agentIds":[bot],"isGroup":true,
            })),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{group}");
    let room = format!("{group_path}/{}", group["id"].as_str().unwrap());
    let messages = format!("{room}/messages");
    let people = format!("{room}/people");
    let (status, roster) = app
        .request("GET", &people, None, false, Some(&app.owner))
        .await;
    assert_eq!(status, 200, "{roster}");
    assert_eq!(roster["shared"], false);
    let (_, invite) = app
        .request(
            "POST",
            &format!("{room}/people/invitations"),
            Some(json!({"recipientUserId":app.member})),
            false,
            Some(&app.owner),
        )
        .await;
    let (status, roster) = app
        .request("GET", &people, None, false, Some(&app.owner))
        .await;
    assert_eq!(status, 200, "{roster}");
    assert_eq!(roster["shared"], true);
    assert_eq!(roster["members"].as_array().unwrap().len(), 1);
    check_owner_coworker_mark(&app, &group["id"], false).await;
    let (status, plain) = app
        .request(
            "POST",
            &messages,
            Some(json!({"clientId":"before-join","content":"Group message before anyone joins"})),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 202, "{plain}");
    assert!(plain["message"]["agentId"].is_null());
    let join = format!(
        "/api/group-invitations/{}",
        invite["token"].as_str().expect("missing invite token")
    );
    let (_, unsigned) = app.with_cookie("GET", &join, None, "", None).await;
    assert_eq!(unsigned["title"], "群聊邀请");
    assert_eq!(unsigned["available"], true);
    let (_, wrong) = app
        .request("GET", &join, None, false, Some(&app.owner))
        .await;
    assert_eq!(wrong["title"], "群聊邀请");
    assert_eq!(wrong["available"], false);
    let (_, invited) = app
        .request("GET", &join, None, true, Some(&app.member))
        .await;
    assert_eq!(invited["title"], group["title"]);
    assert_eq!(invited["available"], true);
    assert_eq!(
        app.request("POST", &join, Some(json!({})), true, Some(&app.owner))
            .await
            .0,
        403
    );
    assert_eq!(
        app.request("POST", &join, Some(json!({})), false, Some(&app.owner))
            .await
            .0,
        403
    );
    assert_eq!(
        app.request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&app.member)
        )
        .await
        .0,
        403
    );
    let (status, accepted) = app
        .request("POST", &join, Some(json!({})), true, Some(&app.member))
        .await;
    assert_eq!(status, 200, "{accepted}");
    assert_eq!(accepted["conversationId"], group["id"]);
    check_owner_coworker_mark(&app, &group["id"], true).await;
    let (status, memberships) = app
        .request(
            "GET",
            "/api/group-memberships",
            None,
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{memberships}");
    assert_eq!(memberships["groups"][0]["conversationId"], group["id"]);
    assert_eq!(memberships["groups"][0]["hasOtherPeople"], true);
    assert_eq!(
        app.request(
            "GET",
            &app.path("/bootstrap"),
            None,
            true,
            Some(&app.member)
        )
        .await
        .0,
        403
    );
    assert_eq!(
        app.request(
            "GET",
            &app.path(&format!(
                "/conversations/{}/shared",
                boot["conversations"][0]["id"].as_str().unwrap()
            )),
            None,
            true,
            Some(&app.member)
        )
        .await
        .0,
        403
    );
    let files = app
        .state
        .workspace
        .get(&app.workspace, &app.workspace)
        .await
        .unwrap();
    let mut avatar_bot = boot["agents"][0].clone();
    avatar_bot["avatar"] = json!("gem");
    avatar_bot["avatarImageId"] = json!("private-avatar");
    files.put(Table::Agents, &avatar_bot).await.unwrap();
    files.put(Table::Messages, &json!({"id":"private-question","kind":"text","role":"assistant",
        "conversationId":group["id"],"metadata":{"internal":true},"content":"Hidden task metadata"})).await.unwrap();
    let other = uuid::Uuid::new_v4().to_string();
    assert_eq!(
        app.request(
            "POST",
            &messages,
            Some(json!({
                "clientId":"foreign-mention","content":"Hi","mentionedUserIds":[other],
            })),
            true,
            Some(&app.member)
        )
        .await
        .0,
        400
    );
    assert_eq!(
        app.request(
            "POST",
            &messages,
            Some(json!({
                "clientId":"private-reply","content":"Hi","replyToMessageId":"private-question",
            })),
            true,
            Some(&app.member)
        )
        .await
        .0,
        409
    );
    let sent = json!({"clientId":"hello","content":"@Owner Budget needs review",
        "mentionedUserIds":[app.owner]});
    let (status, message) = app
        .request(
            "POST",
            &messages,
            Some(sent.clone()),
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 202, "{message}");
    assert_eq!(message["message"]["delivery"]["agentId"], Value::Null);
    assert_eq!(message["message"]["mentionedUserIds"], json!([app.owner]));
    assert_eq!(message["message"]["metadata"]["author"]["id"], app.member);
    let (status, retried) = app
        .request("POST", &messages, Some(sent), true, Some(&app.member))
        .await;
    assert_eq!(status, 202, "{retried}");
    assert_eq!(message["message"]["id"], retried["message"]["id"]);
    let (_, guest) = app
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&app.member),
        )
        .await;
    let history = guest["messages"].as_array().unwrap();
    assert_eq!(history.len(), 2);
    assert!(
        history
            .iter()
            .any(|entry| entry["id"] == plain["message"]["id"])
    );
    assert_eq!(guest["members"].as_array().unwrap().len(), 2);
    assert_eq!(guest["conversation"]["hasOtherPeople"], true);
    assert_eq!(guest["agents"][0]["instructions"], Value::Null);
    assert_eq!(guest["agents"][0]["avatar"], "gem");
    assert!(guest["agents"][0].get("avatarImageId").is_none());
    assert_eq!(guest["runningRequests"], json!([]));
    let (status, direct) = app
        .request(
            "POST",
            &format!("{room}/people/{}/direct", app.member),
            None,
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 200, "{direct}");
    let (status, mirrored) = app
        .request(
            "POST",
            &format!("{room}/people/{}/direct", app.owner),
            None,
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{mirrored}");
    assert_eq!(direct, mirrored);
    let direct = app.path(&format!(
        "/conversations/{}",
        direct["conversationId"].as_str().unwrap()
    ));
    let (_, guest_direct) = app
        .request(
            "GET",
            &format!("{direct}/shared"),
            None,
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(guest_direct["conversation"]["title"], "owner@example.test");
    assert_eq!(guest_direct["conversation"]["hasOtherPeople"], true);
    assert_eq!(guest_direct["agents"], json!([]));
    human_voice::check_voice_call(&app, &direct, &room).await;
    assert_eq!(
        app.request(
            "POST",
            &format!("{direct}/people/invitations"),
            Some(json!({})),
            false,
            Some(&app.owner)
        )
        .await
        .0,
        400
    );

    assert_eq!(
        app.request(
            "DELETE",
            &format!("{room}/people/{}", app.member),
            None,
            false,
            Some(&app.owner)
        )
        .await
        .0,
        200
    );
    check_owner_coworker_mark(&app, &group["id"], false).await;
    assert_eq!(
        app.request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&app.member)
        )
        .await
        .0,
        403
    );
    assert_eq!(
        app.request("POST", &join, Some(json!({})), true, Some(&app.member))
            .await
            .0,
        404
    );
    app.close().await;
}

#[tokio::test]
async fn collaboration_owner_can_mention_bot_before_and_after_session_replacement() {
    let mut app = Fixture::new().await;
    let credentials = json!({
        "email":"collaboration-owner@example.test",
        "password":"synthetic-collaboration-fixture",
    });
    let mut registration = credentials.clone();
    registration["name"] = json!("Collaboration Owner");
    registration["kind"] = json!("personal");
    let (status, headers, body) = workspace_media_support::raw(
        &app,
        "POST",
        "/api/account/register",
        "application/json",
        Body::from(registration.to_string()),
        false,
        None,
    )
    .await;
    let account = workspace_media_support::json(&body);
    assert_eq!(status, 201, "{account}");
    let original_cookie = account_cookie(&headers);
    app.owner_token = original_cookie
        .strip_prefix("openbot_account=")
        .unwrap()
        .to_owned();
    app.owner = account["user"]["id"].as_str().unwrap().to_owned();
    app.workspace = account["workspaceId"].as_str().unwrap().to_owned();
    let boot = app.bootstrap().await;
    let bot = &boot["agents"][0];
    let (status, chat) = app
        .request(
            "POST",
            &app.path("/conversations"),
            Some(json!({
                "title":"Owner session regression","agentIds":[bot["id"]],"isGroup":true,
            })),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{chat}");
    let room = app.path(&format!("/conversations/{}", chat["id"].as_str().unwrap()));
    let (status, invitation) = app
        .request(
            "POST",
            &format!("{room}/people/invitations"),
            Some(json!({})),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{invitation}");
    let (status, joined) = app
        .request(
            "POST",
            &format!(
                "/api/group-invitations/{}",
                invitation["token"].as_str().unwrap()
            ),
            Some(json!({})),
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{joined}");

    let messages = format!("{room}/messages");
    let mention = |client_id| {
        json!({
            "clientId":client_id,
            "mode":"followUp",
            "content":format!("@{} Review the restock request.",bot["name"].as_str().unwrap()),
            "mentions":{"agentIds":[bot["id"]]},
        })
    };
    let (status, first) = app
        .request(
            "POST",
            &messages,
            Some(mention("owner-first")),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 202, "{first}");
    assert_eq!(first["message"]["delivery"]["agentId"], bot["id"]);
    assert_eq!(first["message"]["metadata"]["author"]["id"], app.owner);

    let (status, refreshed, body) = workspace_media_support::raw(
        &app,
        "POST",
        "/api/account/login",
        "application/json",
        Body::from(credentials.to_string()),
        false,
        Some(&app.owner),
    )
    .await;
    assert_eq!(status, 200, "{}", workspace_media_support::json(&body));
    let refreshed_cookie = account_cookie(&refreshed);
    assert_ne!(refreshed_cookie, original_cookie);
    let fresh_message = mention("owner-refreshed");
    assert_eq!(
        app.with_cookie(
            "POST",
            &messages,
            Some(fresh_message.clone()),
            original_cookie,
            Some(&app.owner),
        )
        .await
        .0,
        401
    );
    let (status, next) = app
        .with_cookie(
            "POST",
            &messages,
            Some(fresh_message),
            refreshed_cookie,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 202, "{next}");
    assert_eq!(next["message"]["mentions"]["agentIds"], json!([bot["id"]]));
    assert_eq!(next["message"]["metadata"]["author"]["id"], app.owner);

    let people = format!("{room}/people");
    let (status, owner_roster) = app
        .with_cookie("GET", &people, None, refreshed_cookie, Some(&app.owner))
        .await;
    assert_eq!(status, 200, "{owner_roster}");
    let (status, guest_roster) = app
        .request("GET", &people, None, true, Some(&app.member))
        .await;
    assert_eq!(status, 200, "{guest_roster}");
    assert_eq!(owner_roster["members"], guest_roster["members"]);
    assert_eq!(owner_roster["members"][0]["userId"], app.owner);
    assert_eq!(owner_roster["members"][1]["userId"], app.member);
    app.close().await;
}
