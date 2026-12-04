mod team_builder_support;
mod workspace_support;
use openbot_backend::workspace::Table;
use serde_json::json;
use std::sync::{Arc, atomic::Ordering};
use team_builder_support::*;
use workspace_support::Fixture;

#[tokio::test]
async fn real_pi_plans_without_tools_then_owner_commit_creates_once_and_reuses_live_bot() {
    let f = Fixture::new().await;
    let boot = f.bootstrap().await;
    let mut draft = proposal();
    draft["members"][0] = json!({"kind":"reuse","key":"a","agentId":boot["agents"][0]["id"],"assignment":"Lead synthetic review"});
    let (task, calls) = model(&f, draft, None).await;
    let request = json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"Plan this synthetic review, do not execute it"});
    let (status, plan) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request.clone()),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202, "{plan}");
    let id = plan["id"].as_str().unwrap();
    let final_plan = ready(&f, id).await;
    assert_eq!(final_plan["status"], "ready", "{final_plan}");
    let snapshot = f.bootstrap().await;
    assert_eq!(snapshot["agents"].as_array().unwrap().len(), 1);
    assert_eq!(snapshot["conversations"].as_array().unwrap().len(), 1);
    assert_eq!(snapshot["messages"].as_array().unwrap().len(), 0);
    let (status, repeated) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202);
    assert_eq!(repeated, final_plan);
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let mut bot = boot["agents"][0].clone();
    bot["status"] = json!("working");
    store.put(Table::Agents, &bot).await.unwrap();
    let input = commit(&final_plan);
    let path = f.path(&format!("/bot-team-plans/{id}/commit"));
    let (status, result) = f
        .request("POST", &path, Some(input.clone()), false, Some(&f.owner))
        .await;
    assert_eq!(status, 200, "{result}");
    assert_eq!(result["status"], "committed");
    let (status, repeat) = f
        .request("POST", &path, Some(input), false, Some(&f.owner))
        .await;
    assert_eq!(status, 200);
    assert_eq!(repeat, result);
    let snapshot = f.bootstrap().await;
    assert_eq!(snapshot["agents"].as_array().unwrap().len(), 2);
    assert_eq!(snapshot["conversations"].as_array().unwrap().len(), 3);
    assert_eq!(snapshot["messages"].as_array().unwrap().len(), 0);
    let chat = snapshot["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == result["result"]["conversationId"])
        .unwrap();
    assert_eq!(chat["agentIds"][0], bot["id"]);
    assert_eq!(chat["teamBrief"]["goal"], final_plan["goal"]);
    assert!(chat["teamBrief"].get("starterTemplateId").is_none());
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    task.abort();
    f.close().await;
}

#[tokio::test]
async fn grade_seven_team_uses_the_existing_teacher_and_proposes_missing_teachers() {
    let f = Fixture::new().await;
    let boot = f.bootstrap().await;
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let profiles = [
        ("初一语文老师", "初一语文备课、出题、批改、课文解析"),
        ("数据分析师傅", "数据分析与 SQL 查询专家"),
        ("发布编辑", "文案起草"),
        ("小学数学老师", "小学数学辅导"),
    ];
    let mut ids = Vec::new();
    for (name, role) in profiles {
        let mut agent = boot["agents"][0].clone();
        agent["id"] = json!(uuid::Uuid::new_v4().to_string());
        agent["name"] = json!(name);
        agent["role"] = json!(role);
        store.put(Table::Agents, &agent).await.unwrap();
        ids.push(agent["id"].clone());
    }
    // The old model behavior fabricated apparent teaching assignments for
    // general-purpose Bots. Use the persisted profiles as the evidence instead.
    let wrong = json!({"title":"七年级辅导教师团队","summary":"按学科辅导","leadKey":"a","members":[
        {"key":"a","kind":"reuse","agentId":ids[0],"assignment":"七年级语文辅导"},
        {"key":"b","kind":"reuse","agentId":ids[1],"assignment":"七年级数学辅导"},
        {"key":"c","kind":"reuse","agentId":ids[2],"assignment":"七年级英语辅导"}
    ]});
    let (task, calls) = model(&f, wrong, None).await;
    let (status, initial) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"我希望组建一个七年级辅导教师团队。"})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202, "{initial}");
    let id = initial["id"].as_str().unwrap();
    let plan = ready(&f, id).await;
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(plan["status"], "ready", "{plan}");
    let members = plan["draft"]["members"].as_array().unwrap();
    assert_eq!(members.len(), 3);
    assert_eq!(members[0]["kind"], "reuse");
    assert_eq!(members[0]["agentId"], ids[0]);
    for (member, subject) in members[1..].iter().zip(["数学", "英语"]) {
        assert_eq!(member["kind"], "create");
        assert_eq!(member["role"], format!("七年级{subject}辅导教师"));
        assert!(member["instructions"].as_str().unwrap().contains(subject));
    }
    let before_approval = f.bootstrap().await;
    assert_eq!(before_approval["agents"].as_array().unwrap().len(), 5);
    assert_eq!(
        before_approval["conversations"].as_array().unwrap().len(),
        1
    );
    assert_eq!(before_approval["messages"].as_array().unwrap().len(), 0);
    let (status, approved) = f
        .request(
            "POST",
            &f.path(&format!("/bot-team-plans/{id}/commit")),
            Some(commit(&plan)),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{approved}");
    assert_eq!(approved["status"], "committed");
    let snapshot = f.bootstrap().await;
    assert_eq!(snapshot["agents"].as_array().unwrap().len(), 7);
    assert!(snapshot["messages"].as_array().unwrap().is_empty());
    task.abort();
    verify_explicit_grade_seven_roster(&f).await;
    f.close().await;
}

#[tokio::test]
async fn owner_session_member_foreign_and_injected_fields_have_no_side_effects() {
    let f = Fixture::new().await;
    let request = json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"Synthetic"});
    assert_eq!(
        f.request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request.clone()),
            true,
            Some(&f.member)
        )
        .await
        .0,
        403
    );
    assert_eq!(
        f.request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request.clone()),
            false,
            Some(&f.member)
        )
        .await
        .0,
        403
    );
    let foreign = format!("/api/workspaces/{}/bot-team-plans", f.foreign);
    assert_eq!(
        f.request(
            "POST",
            &foreign,
            Some(request.clone()),
            false,
            Some(&f.owner)
        )
        .await
        .0,
        403
    );
    let mut injected = request.clone();
    injected["createdBy"] = json!(f.member);
    assert_eq!(
        f.request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(injected),
            false,
            Some(&f.owner)
        )
        .await
        .0,
        400
    );
    let (status, plan) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202);
    assert_eq!(
        ready(&f, plan["id"].as_str().unwrap()).await["status"],
        "error"
    );
    assert_eq!(f.bootstrap().await["agents"].as_array().unwrap().len(), 1);
    assert_eq!(
        f.request(
            "GET",
            &f.path("/bot-team-plans"),
            None,
            true,
            Some(&f.member)
        )
        .await
        .0,
        403
    );
    f.close().await;
}
#[tokio::test]
async fn cancel_and_shutdown_stop_real_planner_without_publishing_late_model_output() {
    let f = Fixture::new().await;
    let gate = Arc::new(tokio::sync::Notify::new());
    let (task, calls) = model(&f, proposal(), Some(gate.clone())).await;
    let (status, plan) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(
                json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"Synthetic held plan"}),
            ),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(15);
    while calls.load(Ordering::SeqCst) == 0 {
        assert!(tokio::time::Instant::now() < deadline);
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let id = plan["id"].as_str().unwrap();
    assert_eq!(
        f.request(
            "POST",
            &f.path(&format!("/bot-team-plans/{id}/cancel")),
            Some(json!({})),
            false,
            Some(&f.owner)
        )
        .await
        .0,
        200
    );
    gate.notify_waiters();
    assert_eq!(ready(&f, id).await["status"], "cancelled");
    tokio::time::timeout(std::time::Duration::from_secs(5), f.state.close())
        .await
        .unwrap();
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    task.abort();
    f.db.close().await;
}

#[tokio::test]
async fn session_revocation_cancels_a_running_planner_and_never_saves_late_draft() {
    let f = Fixture::new().await;
    let gate = Arc::new(tokio::sync::Notify::new());
    let (task, calls) = model(&f, proposal(), Some(gate.clone())).await;
    let request =
        json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"Synthetic revoked request"});
    let (status, plan) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request.clone()),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(15);
    while calls.load(Ordering::SeqCst) == 0 {
        assert!(tokio::time::Instant::now() < deadline);
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let (status, replayed) = f
        .request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(request),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202);
    assert_eq!(replayed, plan);
    assert_eq!(
        f.request(
            "POST",
            &f.path("/bot-team-plans"),
            Some(json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"Another"})),
            false,
            Some(&f.owner)
        )
        .await
        .0,
        409
    );
    sqlx::query("DELETE FROM account_sessions WHERE user_id=? AND purpose='account'")
        .bind(&f.owner)
        .execute(&f.db)
        .await
        .unwrap();
    let ws = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    loop {
        let raw: String = sqlx::query_scalar("SELECT data FROM bot_team_plans WHERE id=?")
            .bind(plan["id"].as_str())
            .fetch_one(&ws.pool)
            .await
            .unwrap();
        let value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        if value["plan"]["status"] != "generating" {
            assert_eq!(value["plan"]["status"], "cancelled");
            assert!(value["plan"].get("draft").is_none());
            break;
        }
        assert!(tokio::time::Instant::now() < deadline);
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    gate.notify_waiters();
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(ws.list(Table::Agents).await.unwrap().len(), 1);
    assert_eq!(
        f.request(
            "GET",
            &f.path("/bot-team-plans"),
            None,
            false,
            Some(&f.owner)
        )
        .await
        .0,
        401
    );
    task.abort();
    f.close().await;
}
#[tokio::test]
async fn model_output_cannot_select_avatar_assets_or_add_permission_fields() {
    let f = Fixture::new().await;
    let mut output = proposal();
    output["members"][0]["avatarImageId"] = json!(uuid::Uuid::new_v4().to_string());
    let (task, calls) = model(&f, output, None).await;
    let(status,plan)=f.request("POST",&f.path("/bot-team-plans"),Some(json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"Synthetic model output validation"})),false,Some(&f.owner)).await;
    assert_eq!(status, 202);
    let result = ready(&f, plan["id"].as_str().unwrap()).await;
    assert_eq!(result["status"], "error");
    assert!(result.get("draft").is_none());
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(f.bootstrap().await["agents"].as_array().unwrap().len(), 1);
    task.abort();
    f.close().await;
}

async fn verify_explicit_grade_seven_roster(f: &Fixture) {
    let mut draft = proposal();
    let mut members = Vec::new();
    for (index, subject) in [
        "语文", "数学", "英语", "生物", "地理", "道法", "历史", "美术",
    ]
    .iter()
    .enumerate()
    {
        let mut teacher = member(
            &format!("t{}", index + 1),
            &format!("七年级{subject}拓展老师"),
        );
        teacher["role"] = json!(format!("七年级{subject}教师"));
        teacher["assignment"] = json!(format!("为{subject}学习难点准备课堂练习"));
        members.push(teacher);
    }
    draft["leadKey"] = json!("t1");
    draft["members"] = json!(members);
    let (task, _) = model(f, draft, None).await;
    let (status, receipt) = f.request("POST", &f.path("/bot-team-plans"), Some(json!({"requestId":uuid::Uuid::new_v4().to_string(),"goal":"组建一个由八位老师组成的七年级辅导团队"})), false, Some(&f.owner)).await;
    assert_eq!(status, 202, "{receipt}");
    let plan = ready(f, receipt["id"].as_str().unwrap()).await;
    assert_eq!(plan["draft"]["members"].as_array().unwrap().len(), 8);
    task.abort();
}
