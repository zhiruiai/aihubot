use crate::workspace_support::Fixture;
use serde_json::{Value, json};

pub(super) async fn check_owner(app: &Fixture, conversation_id: &Value, expected: bool) {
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
        let names = if expected {
            json!(["owner@example.test", "member@example.test"])
        } else {
            json!(["owner@example.test"])
        };
        assert_eq!(chat["avatarPeople"], names, "{chat}");
        assert_eq!(chat["avatarMembers"][0]["id"], app.owner);
        assert_eq!(chat["avatarMemberCount"], if expected { 3 } else { 2 });
    }
}

pub(super) async fn check_removed_member(app: &Fixture, conversation_id: &Value) {
    // A workspace seat alone does not restore the removed participant's room roster.
    sqlx::query("UPDATE workspaces SET kind='team' WHERE id=?")
        .bind(&app.workspace)
        .execute(&app.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO memberships VALUES(?,?,'member',1)")
        .bind(&app.workspace)
        .bind(&app.member)
        .execute(&app.db)
        .await
        .unwrap();
    for suffix in ["/conversations", "/bootstrap"] {
        let (status, response) = app
            .request("GET", &app.path(suffix), None, true, Some(&app.member))
            .await;
        assert_eq!(status, 200, "{response}");
        let visible = response["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| &c["id"] == conversation_id)
            .unwrap();
        assert_eq!(visible["avatarPeople"], json!([]));
        assert!(visible.get("avatarMemberCount").is_none());
    }
}

#[tokio::test]
async fn covers_count_active_people_and_existing_bots_beyond_both_preview_limits() {
    use openbot_backend::workspace::Table;
    let app = Fixture::new().await;
    let store = app
        .state
        .workspace
        .get(&app.workspace, &app.workspace)
        .await
        .unwrap();
    let cid = uuid::Uuid::new_v4().to_string();
    let mut ids = Vec::new();
    for i in 0..11 {
        let id = format!("cover-bot-{i}");
        store
            .put(
                Table::Agents,
                &json!({"id":id,"name":id,"avatar":"orb","color":"#345678"}),
            )
            .await
            .unwrap();
        ids.push(id);
    }
    ids.push(ids[0].clone());
    ids.push("retired-bot".into());
    store
        .put(
            Table::Conversations,
            &json!({"id":cid,"title":"Study group","isGroup":true,"agentIds":ids}),
        )
        .await
        .unwrap();
    sqlx::query("INSERT INTO collaboration_groups VALUES(?,?,?,1)")
        .bind(&app.workspace)
        .bind(&cid)
        .bind(&app.owner)
        .execute(&app.db)
        .await
        .unwrap();
    let mut people = vec![app.owner.clone(), app.member.clone()];
    for i in 0..11 {
        let id = uuid::Uuid::new_v4().to_string();
        let email = format!("student-{i}@example.test");
        sqlx::query("INSERT INTO users VALUES(?,?,?,'synthetic',?,'user',1)")
            .bind(&id)
            .bind(&email)
            .bind(&email)
            .bind(if i == 0 { "suspended" } else { "active" })
            .execute(&app.db)
            .await
            .unwrap();
        people.push(id);
    }
    for id in &people {
        sqlx::query("INSERT INTO collaboration_people VALUES(?,?,?,1)")
            .bind(&app.workspace)
            .bind(&cid)
            .bind(id)
            .execute(&app.db)
            .await
            .unwrap();
    }
    for (path, key, actor, member) in [
        (app.path("/bootstrap"), "conversations", &app.owner, false),
        (
            app.path("/conversations"),
            "conversations",
            &app.owner,
            false,
        ),
        (
            String::from("/api/group-memberships"),
            "groups",
            &app.member,
            true,
        ),
    ] {
        let (status, projection) = app.request("GET", &path, None, member, Some(actor)).await;
        assert_eq!(status, 200, "{projection}");
        let cover = projection[key]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == cid || c["conversationId"] == cid)
            .unwrap();
        assert_eq!(cover["avatarMemberCount"], 23, "{cover}");
        if path.ends_with("/bootstrap") {
            assert_eq!(cover["agentIds"], json!(&ids[..11]));
        }
        assert_eq!(cover["avatarMembers"].as_array().unwrap().len(), 9);
        if let Some(bots) = cover["avatarBots"].as_array() {
            assert_eq!(bots.len(), 9);
        }
    }
    app.close().await;
}
