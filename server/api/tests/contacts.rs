mod workspace_support;

use serde_json::{Value, json};
use workspace_support::Fixture;

#[tokio::test]
async fn personal_directory_is_opt_in_and_can_only_save_a_shared_group_member() {
    let f = Fixture::new().await;
    let path = "/api/account/contacts";
    let direct = format!("{path}/{}/direct", f.member);
    let (status, before) = f.request("GET", path, None, false, Some(&f.owner)).await;
    assert_eq!(status, 200);
    assert_eq!(before, json!({"enabled":false,"contacts":[]}));
    assert_eq!(
        f.request("POST", &direct, None, false, Some(&f.owner))
            .await
            .0,
        409
    );
    assert_eq!(
        f.request("GET", path, None, false, Some(&f.member)).await.0,
        403
    );
    let boot = f.bootstrap().await;
    let (status, conversation) = f
        .request(
            "POST",
            &f.path("/conversations"),
            Some(json!({"title":"Replenishment","agentIds":[boot["agents"][0]["id"]],"isGroup":true})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 201, "{conversation}");
    let conversation_id = conversation["id"].as_str().unwrap();
    let candidate =
        json!({"workspaceId":f.workspace,"conversationId":conversation_id,"userId":f.member});
    assert_eq!(
        f.request("POST", path, Some(candidate.clone()), false, Some(&f.owner))
            .await
            .0,
        409
    );
    assert_eq!(
        f.request(
            "PATCH",
            path,
            Some(json!({"enabled":true})),
            false,
            Some(&f.owner)
        )
        .await,
        (200, json!({"enabled":true,"contacts":[]}))
    );
    // Workspace co-membership by itself does not grant contact discovery.
    assert_eq!(
        f.request("POST", path, Some(candidate.clone()), false, Some(&f.owner))
            .await
            .0,
        404
    );
    let people = f.path(&format!("/conversations/{conversation_id}/people"));
    let (status, invite) = f
        .request(
            "POST",
            &format!("{people}/invitations"),
            Some(json!({})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 201, "{invite}");
    let token = invite["token"].as_str().unwrap();
    let (status, accepted) = f
        .request(
            "POST",
            &format!("/api/group-invitations/{token}"),
            Some(json!({})),
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 200, "{accepted}");
    assert_eq!(
        f.request("POST", &direct, None, false, Some(&f.owner))
            .await
            .0,
        404
    );
    let (status, saved) = f
        .request("POST", path, Some(candidate.clone()), false, Some(&f.owner))
        .await;
    assert_eq!(status, 200, "{saved}");
    assert_eq!(
        saved["contacts"],
        json!([{"userId":f.member,"name":"member@example.test"}])
    );
    // Saving someone does not add them to the other person's directory.
    let (_, theirs) = f.request("GET", path, None, true, Some(&f.member)).await;
    assert_eq!(theirs, before);
    assert_eq!(
        f.request("POST", path, Some(candidate), false, Some(&f.owner))
            .await,
        (200, saved.clone())
    );

    let (_, hidden) = f
        .request(
            "PATCH",
            path,
            Some(json!({"enabled":false})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(hidden, before);
    assert_eq!(
        f.request("POST", &direct, None, false, Some(&f.owner))
            .await
            .0,
        409
    );
    let (status, roster) = f.request("GET", &people, None, true, Some(&f.member)).await;
    assert_eq!(status, 200, "{roster}");
    assert!(
        roster["members"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["userId"] == f.member)
    );
    let (_, restored) = f
        .request(
            "PATCH",
            path,
            Some(json!({"enabled":true})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(restored, saved);
    let personal = uuid::Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO workspaces VALUES(?,'Synthetic personal','personal','active',?,1)")
        .bind(&personal)
        .bind(&personal)
        .execute(&f.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO memberships VALUES(?,?,'owner',1)")
        .bind(&personal)
        .bind(&f.owner)
        .execute(&f.db)
        .await
        .unwrap();
    assert_eq!(
        f.request("POST", &direct, None, false, Some(&f.member))
            .await
            .0,
        403
    );
    let (status, via_contacts) = f
        .request("POST", &direct, None, false, Some(&f.owner))
        .await;
    assert_eq!(status, 200, "{via_contacts}");
    assert_eq!(via_contacts["workspaceId"], personal);
    let direct_conversation = via_contacts["conversationId"].as_str().unwrap();
    assert_ne!(direct_conversation, conversation_id);
    let by_group = format!("{people}/{}/direct", f.owner);
    let (status, via_group) = f
        .request("POST", &by_group, None, true, Some(&f.member))
        .await;
    assert_eq!(status, 200, "{via_group}");
    assert_eq!(via_group, via_contacts);
    let (status, deleted) = f
        .request(
            "DELETE",
            &format!("{path}/{}", f.member),
            None,
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{deleted}");
    assert_eq!(deleted["contacts"], Value::Array(Vec::new()));
    assert_eq!(
        f.request("POST", &direct, None, false, Some(&f.owner))
            .await
            .0,
        404
    );
    let (status, room) = f
        .request(
            "GET",
            &format!("/api/workspaces/{personal}/conversations/{direct_conversation}/shared"),
            None,
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 200, "{room}");
    assert_eq!(room["conversation"]["isHumanDirect"], true);
    f.close().await;
}
