mod agent_delegation_support;
mod common;
mod workspace_support;

use agent_delegation_support::{Model, finish};
use common::{Fixture, request};
use openbot_backend::workspace::Table;
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};

fn school_rooms(data: &Value) -> Vec<&Value> {
    data["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|r| {
            r["teamBrief"]["starterTemplateId"]
                .as_str()
                .is_some_and(|id| id.starts_with("school-grade-"))
        })
        .collect()
}

#[tokio::test]
async fn personal_groups_install_atomically_and_an_explicit_mention_runs_the_grade_teacher() {
    let f = Fixture::new().await;
    let session = f.register("parent@example.test", false).await;
    let cookie = session.cookie();
    let owner = session.value["user"]["id"].as_str().unwrap();
    let wid = session.value["workspaceId"].as_str().unwrap();
    let base = format!("/api/workspaces/{wid}");
    let path = format!("{base}/bootstrap");
    let headers = [
        ("x-openbot-expected-user", owner),
        ("accept-language", "en"),
    ];
    let (left, right) = tokio::join!(
        request(&f.app, "GET", &path, &cookie, None, &headers),
        request(&f.app, "GET", &path, &cookie, None, &headers)
    );
    assert_eq!(left.status, 200, "{}", left.value["error"]);
    assert_eq!(right.status, 200, "{}", right.value["error"]);
    let data = &left.value;
    assert_eq!(right.value["conversations"], data["conversations"]);
    assert_eq!(right.value["agents"], data["agents"]);
    let rooms = school_rooms(data);
    assert_eq!(rooms.len(), 12);
    assert_eq!(data["conversations"].as_array().unwrap().len(), 13);
    assert_eq!(data["messages"], json!([]));
    assert_eq!(data["routines"], json!([]));
    let roster = &data["sidebarRoster"];
    assert_eq!(roster["entries"].as_array().unwrap().len(), 12);
    let sections = roster["sections"].as_array().unwrap();
    assert_eq!(
        sections
            .iter()
            .map(|s| s["name"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Primary school", "Middle school", "High school"]
    );
    assert!(sections.iter().all(|s| s["collapsed"] == true));
    let agents = data["agents"].as_array().unwrap();
    let tutors = agents
        .iter()
        .filter(|a| a["schoolTutor"].is_object())
        .collect::<Vec<_>>();
    assert_eq!(tutors.len(), 58);
    for room in &rooms {
        let grade: u8 = room["teamBrief"]["starterTemplateId"]
            .as_str()
            .unwrap()
            .split('-')
            .next_back()
            .unwrap()
            .parse()
            .unwrap();
        let ids = room["agentIds"].as_array().unwrap();
        assert_eq!(ids[0], room["teamBrief"]["leadAgentId"]);
        assert_eq!(
            ids.len(),
            room["teamBrief"]["assignments"].as_array().unwrap().len()
        );
        for id in ids {
            let teacher = tutors.iter().find(|a| a["id"] == *id).unwrap();
            assert_eq!(teacher["schoolTutor"]["grade"], grade);
            assert_eq!(teacher["ownerUserId"], owner);
            assert!(teacher["instructions"].as_str().unwrap().len() > 100);
        }
    }
    let senior = rooms
        .iter()
        .find(|g| g["teamBrief"]["starterTemplateId"] == "school-grade-12")
        .unwrap();
    let senior_settings = format!(
        "{base}/conversations/{}/settings",
        senior["id"].as_str().unwrap()
    );
    let original = request(&f.app, "GET", &senior_settings, &cookie, None, &headers).await;
    assert_eq!(original.status, 200);
    let added = tutors
        .iter()
        .find(|t| t["schoolTutor"]["grade"] == 11)
        .unwrap();
    let mut ids = senior["agentIds"].as_array().unwrap().clone();
    assert_eq!(ids.len(), 6);
    ids.push(added["id"].clone());
    let mut brief = senior["teamBrief"].clone();
    brief["assignments"].as_array_mut().unwrap().push(
        json!({"agentId":added["id"],"assignment":"Review prerequisite topics before exams"}),
    );
    let saved = request(&f.app, "PATCH", &senior_settings, &cookie, Some(json!({
        "expectedRevision":original.value["revision"],"title":senior["title"],"agentIds":ids,"teamBrief":brief
    })), &headers).await;
    assert_eq!(saved.status, 200, "{}", saved.value);
    let after = request(&f.app, "GET", &path, &cookie, None, &headers).await;
    let reopened = school_rooms(&after.value)
        .into_iter()
        .find(|g| g["id"] == senior["id"])
        .unwrap();
    assert_eq!(reopened["agentIds"], json!(ids));
    assert_eq!(reopened["teamBrief"], brief);
    let math = tutors
        .iter()
        .find(|a| a["schoolTutor"] == json!({"grade":7,"subjectKey":"math"}))
        .unwrap();
    let skills = data["skills"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["agentId"] == math["id"] && s["status"] == "active")
        .collect::<Vec<_>>();
    assert_eq!(
        skills.iter().filter(|s| s["isFoundation"] == true).count(),
        8
    );
    assert!(
        skills
            .iter()
            .any(|s| s["skillPackage"]["root"] == "pep-math-practice")
    );
    let group = rooms
        .iter()
        .find(|r| r["teamBrief"]["starterTemplateId"] == "school-grade-07")
        .unwrap();
    let cid = group["id"].as_str().unwrap();
    let model = Model::new(Arc::new(|_| {
        Box::pin(async { finish("Use a common denominator.") })
    }))
    .await;
    let settings = request(
        &f.app,
        "PUT",
        &format!("{base}/settings"),
        &cookie,
        Some(model.config()),
        &headers,
    )
    .await;
    assert_eq!(settings.status, 200, "{}", settings.value);
    let receipt = request(&f.app, "POST", &format!("{base}/conversations/{cid}/messages"),&cookie,Some(json!({"content":"Why do fractions need a common denominator?","clientId":"grade-seven-math","mentions":{"agentIds":[math["id"]]}})),&headers).await;
    assert_eq!(receipt.status, 202, "{}", receipt.value);
    let store = f.state.workspace.get(wid, wid).await.unwrap();
    tokio::time::timeout(Duration::from_secs(30), async {
        loop {
            let records = store.list(Table::Messages).await.unwrap();
            if records.iter().any(|m| {
                m["role"] == "assistant"
                    && m["agentId"] == math["id"]
                    && m["conversationId"] == cid
                    && m["status"] == "done"
                    && m["content"] == "Use a common denominator."
            }) && f.state.agent_runs.requests(wid).await.is_empty()
            {
                break;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    })
    .await
    .expect("the mentioned Grade 7 math teacher should respond in the selected group");
    assert_eq!(model.calls.lock().await.len(), 1);
    let removed = request(
        &f.app,
        "DELETE",
        &format!("{base}/conversations/{cid}"),
        &cookie,
        None,
        &headers,
    )
    .await;
    assert_eq!(removed.status, 200, "{}", removed.value);
    let next = request(
        &f.app,
        "GET",
        &path,
        &cookie,
        None,
        &[("accept-language", "zh-CN")],
    )
    .await;
    assert_eq!(school_rooms(&next.value).len(), 11);
    assert!(
        school_rooms(&next.value)
            .iter()
            .all(|r| r["title"].as_str().unwrap().starts_with("Grade "))
    );
    f.state.close().await;
}

#[tokio::test]
async fn prior_rooms_edits_and_sidebar_organization_survive_personal_backfill() {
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
    let tracked = json!({"id":uuid::Uuid::new_v4().to_string(),"title":"Lily's renamed study group","isGroup":true,"agentIds":[agent["id"]],"updatedAt":"2026-01-01T00:00:00Z","unread":0,"pinned":false,"teamBrief":{"starterTemplateId":"school-grade-07"}});
    store.put(Table::Conversations, &tracked).await.unwrap();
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
    assert_eq!(rooms.len(), 12);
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
    assert_eq!(next["sections"].as_array().unwrap().len(), 4);
    assert_eq!(next["sections"][0], existing);
    assert_eq!(next["sections"][1], reused.value["sections"][1]);
    let old_entry = next["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["target"]["id"] == tracked["id"])
        .unwrap();
    assert_eq!(old_entry["sectionId"], existing["id"]);
    assert_eq!(boot.value["messages"], json!([]));
    f.state.close().await;
}
