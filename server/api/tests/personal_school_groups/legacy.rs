use super::*;

#[tokio::test]
async fn legacy_personal_rooms_history_and_sidebar_organization_survive_upgrade() {
    let f = Fixture::new().await;
    let session = f.register("existing@example.test", true).await;
    let cookie = session.cookie();
    let owner = session.value["user"]["id"].as_str().unwrap();
    let team = session.value["workspaceId"].as_str().unwrap();
    let personal = session.value["workspaces"]
        .as_array()
        .unwrap()
        .iter()
        .find(|w| w["kind"] == "personal")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    let headers = [("x-openbot-expected-user", owner)];
    let team_snapshot = request(
        &f.app,
        "GET",
        &format!("/api/workspaces/{team}/bootstrap"),
        &cookie,
        None,
        &headers,
    )
    .await;
    assert_eq!(team_snapshot.status, 200);
    assert!(school_rooms(&team_snapshot.value).is_empty());
    assert!(
        team_snapshot.value["sidebarRoster"]["sections"]
            .as_array()
            .unwrap()
            .is_empty()
    );

    let store = f.state.workspace.get(personal, personal).await.unwrap();
    let agent = store.list(Table::Agents).await.unwrap().remove(0);
    store
        .put(
            Table::Settings,
            &json!({"id":"personal-school-groups-v1","language":"zh-CN"}),
        )
        .await
        .unwrap();
    let tracked = json!({"id":uuid::Uuid::new_v4().to_string(),"title":"Lily's renamed study group","isGroup":true,"agentIds":[agent["id"]],"updatedAt":"2026-01-01T00:00:00Z","unread":0,"pinned":false,"teamBrief":{"starterTemplateId":"school-grade-07"}});
    store.put(Table::Conversations, &tracked).await.unwrap();
    let saved_message = json!({"id":uuid::Uuid::new_v4().to_string(),"conversationId":tracked["id"],"role":"user","status":"done","content":"Last week’s notes","createdAt":"2026-01-02T09:00:00Z"});
    store.put(Table::Messages, &saved_message).await.unwrap();
    let base = format!("/api/workspaces/{personal}");
    let roster = request(&f.app,"PUT",&format!("{base}/sidebar-roster"),&cookie,Some(json!({"expectedRevision":"unset","operation":{"type":"create-section","name":"My projects","target":{"kind":"conversation","id":tracked["id"]}}})),&headers).await;
    assert_eq!(roster.status, 200, "{}", roster.value);
    let existing = roster.value["sections"][0].clone();
    let reused = request(&f.app,"PUT",&format!("{base}/sidebar-roster"),&cookie,Some(json!({"expectedRevision":roster.value["revision"],"operation":{"type":"create-section","name":"小学"}})),&headers).await;
    assert_eq!(reused.status, 200, "{}", reused.value);
    let unrelated = request(&f.app,"POST",&format!("{base}/agents"),&cookie,Some(json!({"name":"七年级全科辅导","role":"SQL analyst","instructions":"Analyze tabular data"})),&headers).await;
    assert_eq!(unrelated.status, 201, "{}", unrelated.value);

    let boot = request(
        &f.app,
        "GET",
        &format!("{base}/bootstrap"),
        &cookie,
        None,
        &headers,
    )
    .await;
    assert_eq!(boot.status, 200, "{}", boot.value["error"]);
    let rooms = school_rooms(&boot.value);
    assert_eq!(rooms.len(), 1);
    assert_eq!(
        rooms
            .iter()
            .filter(|r| r["teamBrief"]["starterTemplateId"] == "school-grade-07")
            .count(),
        1
    );
    assert_eq!(
        store
            .get(Table::Conversations, tracked["id"].as_str().unwrap())
            .await
            .unwrap()
            .unwrap(),
        tracked
    );
    assert!(rooms.iter().all(|r| {
        !r["agentIds"]
            .as_array()
            .unwrap()
            .contains(&unrelated.value["id"])
    }));
    let next = &boot.value["sidebarRoster"];
    assert_eq!(next["sections"].as_array().unwrap().len(), 2);
    assert_eq!(next["sections"][0], existing);
    assert_eq!(next["sections"][1], reused.value["sections"][1]);
    let old_entry = next["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["target"]["id"] == tracked["id"])
        .unwrap();
    assert_eq!(old_entry["sectionId"], existing["id"]);
    assert_eq!(
        store
            .get(Table::Messages, saved_message["id"].as_str().unwrap())
            .await
            .unwrap(),
        Some(saved_message)
    );
    f.state.close().await;
}
