mod workspace_support;

use chrono::{DateTime, SecondsFormat, Utc};
use openbot_backend::scheduling::tick;
use serde_json::json;
use uuid::Uuid;
use workspace_support::Fixture;

fn iso(value: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(value)
        .unwrap()
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[tokio::test]
async fn shared_follow_up_uses_one_due_reminder_and_the_exact_human_reviewer() {
    let app = Fixture::new().await;
    let first = app.bootstrap().await["agents"][0]["id"].clone();
    let (status, created) = app
        .request(
            "POST",
            &app.path("/agents"),
            Some(json!({
                "name":"Reviewer", "role":"Reviewer", "description":"", "instructions":"",
                "avatar":"orb", "color":"#555555"
            })),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{created}");
    let bot = created["id"].as_str().unwrap();
    assert_eq!(created["ownerUserId"], app.owner);
    let (status, group) = app
        .request(
            "POST",
            &app.path("/conversations"),
            Some(json!({"title":"Review delivery","agentIds":[first, bot],"isGroup":true})),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 201, "{group}");
    let room = app.path(&format!("/conversations/{}", group["id"].as_str().unwrap()));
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
    let (status, joined) = app
        .request(
            "POST",
            &format!(
                "/api/group-invitations/{}",
                invite["token"].as_str().unwrap()
            ),
            Some(json!({})),
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{joined}");
    let (status, input) = app
        .request(
            "POST",
            &format!("{room}/messages"),
            Some(json!({"content":"Please review the delivery.","clientId":"review-source"})),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 202, "{input}");
    let original = input["message"]["id"].as_str().unwrap();
    let due = chrono::Utc::now().timestamp_millis() + 60_000;
    let request_id = Uuid::new_v4().to_string();
    let path = format!("{room}/follow-up");
    let body = json!({
        "id":request_id,"title":"Confirm delivery","botId":bot,"assigneeId":app.member,
        "sourceMessageId":original,"dueAt":iso(due)
    });
    for (member, actor, status) in [
        (true, &app.member, 403),
        (false, &app.owner, 201),
        (false, &app.owner, 200),
    ] {
        let (result, response) = app
            .request("POST", &path, Some(body.clone()), member, Some(actor))
            .await;
        assert_eq!(result, status, "{response}");
    }
    let decision = format!("{path}/{request_id}");
    let done = json!({"status":"confirmed"});
    let (status, denied) = app
        .request(
            "PATCH",
            &decision,
            Some(done.clone()),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 403, "{denied}");
    tick(&app.state, due - 1).await.unwrap();
    let (_, snapshot) = app
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(snapshot["agents"][0]["ownership"]["source"], "workspace");
    assert_eq!(snapshot["agents"][1]["ownership"]["source"], "recorded");
    assert_eq!(snapshot["agents"][1]["ownership"]["userId"], app.owner);
    assert!(snapshot["followUp"]["remindedAt"].is_null());
    let (a, b) = tokio::join!(tick(&app.state, due), tick(&app.state, due));
    a.unwrap();
    b.unwrap();
    let (_, snapshot) = app
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&app.member),
        )
        .await;
    let reminders: Vec<_> = snapshot["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|message| message["metadata"]["groupFollowUpReminder"]["id"] == request_id)
        .collect();
    assert_eq!(reminders.len(), 1);
    assert_eq!(reminders[0]["agentId"], bot);
    assert_eq!(reminders[0]["replyTo"]["id"], original);
    assert_eq!(reminders[0]["mentionedUserIds"], json!([app.member]));
    assert_eq!(snapshot["followUp"]["remindedAt"], iso(due));
    let (status, confirmed) = app
        .request("PATCH", &decision, Some(done), true, Some(&app.member))
        .await;
    assert_eq!(status, 200, "{confirmed}");
    assert_eq!(confirmed["status"], "confirmed");
    app.close().await;
}
