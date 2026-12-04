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
    let (status, index) = app
        .request(
            "GET",
            &app.path("/conversations"),
            None,
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{index}");
    let visible = index["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| &c["id"] == conversation_id)
        .unwrap();
    assert_eq!(visible["avatarPeople"], json!([]));
}
