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

async fn install_grade(
    f: &Fixture,
    base: &str,
    cookie: &str,
    headers: &[(&str, &str)],
    grade: u8,
) -> Value {
    let id = format!("school-grade-{grade:02}");
    let path = format!("{base}/bot-team-plans");
    let plan = request(
        &f.app,
        "POST",
        &path,
        cookie,
        Some(json!({
            "requestId":uuid::Uuid::new_v4().to_string(), "goal":"Help me study",
            "template":{"id":id, "language":"en"}
        })),
        headers,
    )
    .await;
    assert_eq!(plan.status, 202, "{}", plan.value);
    let plan = plan.value;
    let snapshot = request(
        &f.app,
        "GET",
        &format!("{base}/bootstrap"),
        cookie,
        None,
        headers,
    )
    .await;
    assert!(
        school_rooms(&snapshot.value)
            .iter()
            .all(|r| r["teamBrief"]["starterTemplateId"] != id)
    );
    let commit_path = format!("{path}/{}/commit", plan["id"].as_str().unwrap());
    let body = json!({"requestId":uuid::Uuid::new_v4().to_string(), "expectedRevision":plan["revision"], "draft":plan["draft"]});
    let result = request(
        &f.app,
        "POST",
        &commit_path,
        cookie,
        Some(body.clone()),
        headers,
    )
    .await;
    assert_eq!(result.status, 200, "{}", result.value);
    let replay = request(&f.app, "POST", &commit_path, cookie, Some(body), headers).await;
    assert_eq!(replay.value["result"], result.value["result"]);
    result.value
}

#[tokio::test]
async fn grade_groups_are_only_installed_from_the_catalog_and_the_selected_teacher_can_reply() {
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
    let before = request(&f.app, "GET", &path, &cookie, None, &headers).await;
    assert_eq!(before.status, 200);
    assert_eq!(before.value["agents"].as_array().unwrap().len(), 1);
    assert_eq!(before.value["conversations"].as_array().unwrap().len(), 1);
    assert_eq!(before.value["sidebarRoster"]["sections"], json!([]));
    let catalog = request(
        &f.app,
        "GET",
        &format!("{base}/bot-team-templates"),
        &cookie,
        None,
        &headers,
    )
    .await;
    assert_eq!(catalog.status, 200);
    for grade in 1..=12 {
        let id = format!("school-grade-{grade:02}");
        assert!(
            catalog
                .value
                .as_array()
                .unwrap()
                .iter()
                .any(|item| item["id"] == id)
        );
    }
    let browsed = request(&f.app, "GET", &path, &cookie, None, &headers).await;
    for key in [
        "agents",
        "conversations",
        "sidebarRoster",
        "skills",
        "messages",
        "routines",
    ] {
        assert_eq!(browsed.value[key], before.value[key], "{key}");
    }
    let seventh_plan = install_grade(&f, &base, &cookie, &headers, 7).await;
    let senior_plan = install_grade(&f, &base, &cookie, &headers, 12).await;
    let snapshot = request(&f.app, "GET", &path, &cookie, None, &headers).await;
    let data = &snapshot.value;
    let rooms = school_rooms(data);
    assert_eq!(rooms.len(), 2);
    let senior = rooms
        .iter()
        .find(|r| r["id"] == senior_plan["result"]["conversationId"])
        .unwrap();
    let group = rooms
        .iter()
        .find(|r| r["id"] == seventh_plan["result"]["conversationId"])
        .unwrap();
    let members = seventh_plan["draft"]["members"].as_array().unwrap();
    let math_name = &members.iter().find(|m| m["key"] == "math").unwrap()["name"];
    let agents = data["agents"].as_array().unwrap();
    let math = agents.iter().find(|a| a["name"] == *math_name).unwrap();
    let mut colors = std::collections::HashSet::new();
    for member in members {
        let bot = agents
            .iter()
            .find(|agent| agent["name"] == member["name"])
            .unwrap();
        assert!(colors.insert(bot["color"].as_str().unwrap()));
        assert_eq!(bot["avatar"], "orb");
        assert!(
            [
                "avatarTheme",
                "avatarMaterial",
                "avatarEyeColor",
                "avatarBodyColor"
            ]
            .iter()
            .all(|&key| bot[key].is_null())
        );
        for field in [
            "avatar",
            "color",
            "avatarTheme",
            "avatarMaterial",
            "avatarEyeColor",
        ] {
            assert_eq!(bot[field], member[field], "{field}");
        }
    }
    assert_eq!(math["ownerUserId"], owner);
    assert!(group["agentIds"].as_array().unwrap().contains(&math["id"]));
    let senior_settings = format!(
        "{base}/conversations/{}/settings",
        senior["id"].as_str().unwrap()
    );
    let original = request(&f.app, "GET", &senior_settings, &cookie, None, &headers).await;
    assert_eq!(original.status, 200);
    let mut ids = senior["agentIds"].as_array().unwrap().clone();
    assert_eq!(ids.len(), 6);
    ids.push(math["id"].clone());
    let mut brief = senior["teamBrief"].clone();
    brief["assignments"]
        .as_array_mut()
        .unwrap()
        .push(json!({"agentId":math["id"],"assignment":"Review prerequisite topics before exams"}));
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
    let cid = group["id"].as_str().unwrap();
    let model = Model::new(Arc::new(|request| {
        Box::pin(async move {
            if request["messages"]
                .to_string()
                .contains("Review with a fresh fraction question.")
            {
                finish("Can you show how to add one third and one fourth?")
            } else {
                finish("Use a common denominator.")
            }
        })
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
    let receipt = request(&f.app, "POST", &format!("{base}/conversations/{cid}/messages"),&cookie,Some(json!({"content":"I added 1/2 and 1/3 and got 2/5. Why do fractions need a common denominator?","clientId":"grade-seven-math","mentions":{"agentIds":[math["id"]]}})),&headers).await;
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
    let delivered = request(&f.app, "GET", &path, &cookie, None, &headers).await;
    let message = delivered.value["messages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|msg| {
            msg["conversationId"] == cid
                && msg["role"] == "assistant"
                && msg["content"] == "Use a common denominator."
        })
        .expect("the reply must be visible through the same API used by chat");
    let sender = delivered.value["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|bot| bot["id"] == message["agentId"])
        .unwrap();
    assert_eq!(sender["color"], math["color"]);
    let summary = request(
        &f.app,
        "GET",
        &format!("{base}/conversations"),
        &cookie,
        None,
        &headers,
    )
    .await;
    let faces = summary.value["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|chat| chat["id"] == cid)
        .unwrap()["avatarBots"]
        .as_array()
        .unwrap();
    assert_eq!(faces.len(), members.len());
    assert!(
        faces
            .iter()
            .any(|face| face["color"] == math["color"] && face["avatar"] == math["avatar"])
    );
    assert_eq!(model.calls.lock().await.len(), 1);
    let routines = format!("{base}/routines");
    let scheduled = request(
        &f.app,
        "POST",
        &routines,
        &cookie,
        Some(json!({
            "title":"Fraction addition", "prompt":"Review with a fresh fraction question.",
            "schedule":"weekly:7:19:00", "timeZone":"America/New_York",
            "enabled":true, "conversationId":cid, "agentId":math["id"]
        })),
        &headers,
    )
    .await;
    assert_eq!(scheduled.status, 201, "{}", scheduled.value);
    let routine = scheduled.value;
    let due = chrono::DateTime::parse_from_rfc3339(routine["nextRunAt"].as_str().unwrap()).unwrap();
    openbot_backend::scheduling::tick(&f.state, due.timestamp_millis())
        .await
        .unwrap();
    tokio::time::timeout(Duration::from_secs(30), async {
        loop {
            let messages = store.list(Table::Messages).await.unwrap();
            if messages.iter().any(|m| {
                m["role"] == "assistant"
                    && m["agentId"] == math["id"]
                    && m["conversationId"] == cid
                    && m["status"] == "done"
                    && m["content"] == "Can you show how to add one third and one fourth?"
            }) && f.state.agent_runs.requests(wid).await.is_empty()
            {
                break;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
    })
    .await
    .expect("the scheduled question should return to its tutoring group");
    {
        let calls = model.calls.lock().await;
        assert_eq!(calls.len(), 2);
        let messages = calls.last().unwrap()["messages"].to_string();
        assert!(messages.contains("For tutoring in this Grade 07 group"));
        assert!(
            messages.contains("got 2/5"),
            "the review needs the learner's own attempt"
        );
    }
    let pause = request(
        &f.app,
        "PATCH",
        &format!("{routines}/{}", routine["id"].as_str().unwrap()),
        &cookie,
        Some(json!({"enabled":false})),
        &headers,
    )
    .await;
    assert_eq!(pause.status, 200, "{}", pause.value);
    openbot_backend::scheduling::tick(
        &f.state,
        (due + chrono::Duration::weeks(1)).timestamp_millis(),
    )
    .await
    .unwrap();
    assert_eq!(
        store
            .list(Table::Messages)
            .await
            .unwrap()
            .iter()
            .filter(
                |m| m["metadata"]["routineRun"]["routineId"] == routine["id"]
                    && m["id"] == m["metadata"]["routineRun"]["inputMessageId"]
            )
            .count(),
        1
    );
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
    assert_eq!(school_rooms(&next.value).len(), 1);
    assert!(
        school_rooms(&next.value)
            .iter()
            .all(|r| r["title"].as_str().unwrap().starts_with("Grade "))
    );
    f.state.close().await;
}

#[path = "personal_school_groups/legacy.rs"]
mod legacy;
