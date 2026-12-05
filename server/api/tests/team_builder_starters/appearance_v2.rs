use super::*;
use openbot_backend::workspace::{Table, WorkspaceStore};
use serde_json::Value;

fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[tokio::test]
async fn v1_teacher_migration_removes_each_stock_field_but_keeps_the_individual_edit() {
    let f = Fixture::new().await;
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let mut tx = store.begin().await.unwrap();
    WorkspaceStore::put_in(
        &mut tx,
        Table::Settings,
        &json!({"id":"starter-member-appearance-v1","value":true}),
    )
    .await
    .unwrap();
    WorkspaceStore::delete_in(&mut tx, Table::Settings, "starter-member-appearance-v2")
        .await
        .unwrap();
    let stock = json!({"name":"我家的数学老师","schoolTutor":{"grade":7,"subjectKey":"math"},"avatar":"gem","color":"#347fa0","avatarTheme":"grokbot-gem","avatarMaterial":"crystal","avatarEyeColor":"#fff5df","ownerUserId":f.owner});
    let mut expected = Vec::new();
    for (field, value) in [
        ("color", json!("#8a236c")),
        ("avatarImageId", json!(id())),
        ("avatarBodyColor", json!("#765123")),
        ("avatar", json!("spark")),
        ("avatarTheme", json!("chicks")),
        ("avatarTheme", Value::Null),
        ("avatarMaterial", json!("metal")),
        ("avatarEyeColor", json!("#123456")),
    ] {
        let mut bot = stock.clone();
        bot["id"] = json!(id());
        bot["configRevision"] = json!(id());
        bot[field] = value.clone();
        WorkspaceStore::put_in(&mut tx, Table::Agents, &bot)
            .await
            .unwrap();
        for field in ["avatarTheme", "avatarMaterial", "avatarEyeColor"] {
            bot.as_object_mut().unwrap().remove(field);
        }
        bot["avatar"] = json!("orb");
        bot[field] = value;
        expected.push(bot);
    }
    openbot_backend::team_builder::initialize(&mut tx)
        .await
        .unwrap();
    for mut wanted in expected {
        let actual = WorkspaceStore::get_in(&mut tx, Table::Agents, wanted["id"].as_str().unwrap())
            .await
            .unwrap()
            .unwrap();
        assert_ne!(wanted["configRevision"], actual["configRevision"]);
        wanted["configRevision"] = actual["configRevision"].clone();
        assert_eq!(actual, wanted);
    }
    tx.commit().await.unwrap();
    f.close().await;
}

#[tokio::test]
async fn an_in_progress_v1_template_reopens_with_new_defaults_and_keeps_the_reviewed_color() {
    let f = Fixture::new().await;
    let start = f.path("/bot-team-plans");
    let (_,plan) = f.request("POST",&start,Some(json!({"requestId":id(),"goal":"发布","template":{"id":"launch","language":"zh-CN"}})),false,Some(&f.owner)).await;
    let plan_id = plan["id"].as_str().unwrap();
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let mut tx = store.begin().await.unwrap();
    let raw: String = sqlx::query_scalar("SELECT data FROM bot_team_plans WHERE id=?")
        .bind(plan_id)
        .fetch_one(&mut *tx)
        .await
        .unwrap();
    let mut record: Value = serde_json::from_str(&raw).unwrap();
    for members in ["/starterMembers", "/plan/draft/members"] {
        let member = &mut record.pointer_mut(members).unwrap()[0];
        member["avatar"] = json!("spark");
        member["avatarTheme"] = json!("open-avatar-rocket");
        member["avatarMaterial"] = json!("enamel");
        member["avatarEyeColor"] = json!("#fff5df");
    }
    record["plan"]["draft"]["members"][0]["color"] = json!("#ca3456");
    sqlx::query("UPDATE bot_team_plans SET data=? WHERE id=?")
        .bind(record.to_string())
        .bind(plan_id)
        .execute(&mut *tx)
        .await
        .unwrap();
    WorkspaceStore::delete_in(&mut tx, Table::Settings, "starter-member-appearance-v2")
        .await
        .unwrap();
    openbot_backend::team_builder::initialize(&mut tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let route = f.path(&format!("/bot-team-plans/{plan_id}"));
    let (ok, upgraded) = f.request("GET", &route, None, false, Some(&f.owner)).await;
    assert_eq!(ok, 200);
    assert_ne!(upgraded["revision"], plan["revision"]);
    assert_eq!(upgraded["draft"]["members"][0]["color"], "#ca3456");
    assert_eq!(upgraded["draft"]["members"][0]["avatar"], "orb");
    assert!(upgraded["draft"]["members"][0].get("avatarTheme").is_none());
    let (ok,outcome)=f.request("POST",&format!("{route}/commit"),Some(json!({"expectedRevision":upgraded["revision"],"requestId":id(),"draft":upgraded["draft"]})),false,Some(&f.owner)).await;
    assert_eq!(ok, 200, "{outcome}");
    let actual = store
        .get(
            Table::Agents,
            outcome["result"]["createdAgentIds"][0].as_str().unwrap(),
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(actual["color"], "#ca3456");
    assert!(actual.get("avatarMaterial").is_none());
    f.close().await;
}
