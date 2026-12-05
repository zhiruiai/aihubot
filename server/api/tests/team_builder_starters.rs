#[path = "team_builder_starters/appearance_v2.rs"]
mod appearance_v2;
mod workspace_support;

use serde_json::json;
use workspace_support::Fixture;

#[tokio::test]
async fn starter_is_an_editable_idempotent_plan_without_model_or_implicit_work() {
    let f = Fixture::new().await;
    let catalog_path = f.path("/bot-team-templates");
    let (status, catalog) = f
        .request("GET", &catalog_path, None, false, Some(&f.owner))
        .await;
    assert_eq!(status, 200);
    let rows = catalog.as_array().unwrap();
    let ids: Vec<_> = rows
        .iter()
        .map(|item| item["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        &ids[..8],
        [
            "launch",
            "close",
            "support",
            "study",
            "creator",
            "office",
            "account-health",
            "software-product"
        ]
    );
    assert_eq!(
        ids[8..],
        (1..=12)
            .map(|grade| format!("school-grade-{grade:02}"))
            .collect::<Vec<_>>()
    );
    assert_eq!(catalog[0]["draft"]["title"], "产品发布小组");
    assert_eq!(
        f.request("GET", &catalog_path, None, true, Some(&f.member))
            .await
            .0,
        403
    );
    let before = f.bootstrap().await;
    assert_eq!(before["settings"]["configured"], false);
    let start_path = f.path("/bot-team-plans");
    let request = json!({
        "requestId": uuid::Uuid::new_v4().to_string(),
        "goal": "Review a launch",
        "template": {"id":"launch", "language":"en"}
    });
    assert_eq!(
        f.request(
            "POST",
            &start_path,
            Some(request.clone()),
            true,
            Some(&f.member)
        )
        .await
        .0,
        403
    );
    let (status, plan) = f
        .request(
            "POST",
            &start_path,
            Some(request.clone()),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 202, "{plan}");
    assert_eq!(plan["status"], "ready");
    assert_eq!(plan["draft"]["title"], "Product Launch Team");
    assert_eq!(plan["draft"]["members"].as_array().unwrap().len(), 3);
    let (_, replay) = f
        .request(
            "POST",
            &start_path,
            Some(request.clone()),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(replay, plan);
    let mut conflict = request.clone();
    conflict["template"]["id"] = json!("close");
    assert_eq!(
        f.request("POST", &start_path, Some(conflict), false, Some(&f.owner))
            .await
            .0,
        409
    );
    for (language, title) in [
        ("en", "Customer Health Review Team"),
        ("zh-CN", "客户健康复盘小组"),
    ] {
        let (status, review) = f
            .request(
                "POST",
                &start_path,
                Some(json!({
                    "requestId": uuid::Uuid::new_v4().to_string(),
                    "goal": "Review synthetic account signals",
                    "template": {"id":"account-health", "language":language}
                })),
                false,
                Some(&f.owner),
            )
            .await;
        assert_eq!(status, 202, "{review}");
        assert_eq!(review["status"], "ready");
        assert_eq!(review["draft"]["title"], title);
        assert_eq!(review["draft"]["leadKey"], "signals");
        assert_eq!(review["draft"]["members"].as_array().unwrap().len(), 3);
        assert!(review["result"].is_null());
    }
    let staged = f.bootstrap().await;
    for key in ["agents", "conversations", "messages", "routines", "skills"] {
        assert_eq!(staged[key], before[key]);
    }

    let mut edited = plan["draft"].clone();
    edited["title"] = json!("Edited Launch");
    edited["leadKey"] = json!("review");
    let commit = json!({
        "requestId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": plan["revision"],
        "draft": edited
    });
    let (status, committed) = f
        .request(
            "POST",
            &f.path(&format!(
                "/bot-team-plans/{}/commit",
                plan["id"].as_str().unwrap()
            )),
            Some(commit),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{committed}");
    let after = f.bootstrap().await;
    let group = after["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == committed["result"]["conversationId"])
        .unwrap();
    assert_eq!(group["title"], "Edited Launch");
    assert_eq!(group["agentIds"][0], committed["result"]["leadAgentId"]);
    assert_eq!(group["teamBrief"]["starterTemplateId"], "launch");
    let mut colors = std::collections::HashSet::new();
    for (profile, id) in committed["draft"]["members"]
        .as_array()
        .unwrap()
        .iter()
        .zip(committed["result"]["createdAgentIds"].as_array().unwrap())
    {
        let bot = after["agents"]
            .as_array()
            .unwrap()
            .iter()
            .find(|bot| &bot["id"] == id)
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
            "avatarTheme",
            "color",
            "avatarMaterial",
            "avatarEyeColor",
        ] {
            assert_eq!(bot[field], profile[field], "{field}");
        }
    }
    let endpoint = f.path("/conversations");
    let snapshot_faces = |data: &serde_json::Value| {
        data["conversations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["id"] == group["id"])
            .unwrap()["avatarBots"]
            .as_array()
            .unwrap()
            .clone()
    };
    let (_, old) = f
        .request("GET", &endpoint, None, false, Some(&f.owner))
        .await;
    let before_faces = snapshot_faces(&old);
    let lead = group["agentIds"][0].as_str().unwrap();
    let (status, _) = f
        .request(
            "PATCH",
            &f.path(&format!("/agents/{lead}")),
            Some(json!({"avatarTheme":"dinosaurs","color":"#6354cb"})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200);
    let (status, latest) = f
        .request("GET", &endpoint, None, false, Some(&f.owner))
        .await;
    assert_eq!(status, 200);
    let faces = snapshot_faces(&latest);
    assert_ne!(before_faces[0]["avatarTheme"], faces[0]["avatarTheme"]);
    assert_eq!(faces[0]["avatarTheme"], "dinosaurs");
    assert_eq!(faces[0]["color"], "#6354cb");
    assert_eq!(before_faces[1..], faces[1..]);
    verify_template_origin(&f, group).await;
    assert_eq!(after["messages"], before["messages"]);
    assert_eq!(after["routines"], before["routines"]);

    let mut second = request;
    second["requestId"] = json!(uuid::Uuid::new_v4().to_string());
    let (status, repeated_template) = f
        .request("POST", &start_path, Some(second), false, Some(&f.owner))
        .await;
    assert_eq!(status, 202);
    assert_eq!(
        repeated_template["draft"]["members"][0]["name"],
        "Launch Coordinator 2"
    );
    f.close().await;
}

async fn verify_template_origin(f: &Fixture, group: &serde_json::Value) {
    use openbot_backend::workspace::Table;
    let id = group["id"].as_str().unwrap();
    let path = f.path(&format!("/conversations/{id}/settings"));
    let (_, current) = f.request("GET", &path, None, false, Some(&f.owner)).await;
    let mut patch = json!({"expectedRevision":current["revision"],"title":"Renamed team","agentIds":group["agentIds"],"teamBrief":group["teamBrief"]});
    patch["teamBrief"]["starterTemplateId"] = json!("study");
    assert_eq!(
        f.request("PATCH", &path, Some(patch.clone()), false, Some(&f.owner))
            .await
            .0,
        400
    );
    patch["teamBrief"]
        .as_object_mut()
        .unwrap()
        .remove("starterTemplateId");
    let (status, updated) = f
        .request("PATCH", &path, Some(patch), false, Some(&f.owner))
        .await;
    assert_eq!(status, 200, "{updated}");
    assert_eq!(
        updated["conversation"]["teamBrief"]["starterTemplateId"],
        "launch"
    );

    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let mut tx = store.begin().await.unwrap();
    let mut legacy = updated["conversation"].clone();
    legacy["teamBrief"]
        .as_object_mut()
        .unwrap()
        .remove("starterTemplateId");
    openbot_backend::workspace::WorkspaceStore::put_in(&mut tx, Table::Conversations, &legacy)
        .await
        .unwrap();
    let mut untracked = legacy.clone();
    untracked["id"] = json!(uuid::Uuid::new_v4().to_string());
    openbot_backend::workspace::WorkspaceStore::put_in(&mut tx, Table::Conversations, &untracked)
        .await
        .unwrap();
    openbot_backend::team_builder::initialize(&mut tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    legacy["teamBrief"]["starterTemplateId"] = json!("launch");
    assert_eq!(
        store.get(Table::Conversations, id).await.unwrap(),
        Some(legacy)
    );
    assert_eq!(
        store
            .get(Table::Conversations, untracked["id"].as_str().unwrap())
            .await
            .unwrap(),
        Some(untracked)
    );
}

#[tokio::test]
async fn legacy_stock_member_faces_upgrade_once_without_touching_custom_or_handmade_bots() {
    use openbot_backend::workspace::{Table, WorkspaceStore};
    use serde_json::Value;
    let f = Fixture::new().await;
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let mut tx = store.begin().await.unwrap();
    let id = || uuid::Uuid::new_v4().to_string();
    let plain = json!({"id":id(),"ownerUserId":f.owner,"name":"Math teacher","role":"Math","instructions":"Teach math","avatar":"orb","color":"#2868a2","status":"idle","configRevision":id()});
    let mut stock = plain.clone();
    stock["id"] = json!(id());
    stock["name"] = json!("Renamed by the family");
    stock["schoolTutor"] = json!({"grade":7,"subjectKey":"math"});
    let mut agent_ids = vec![];
    for bot in [plain.clone(), stock.clone()] {
        WorkspaceStore::put_in(&mut tx, Table::Agents, &bot)
            .await
            .unwrap();
        for (field, value) in [
            ("avatar", json!("drop")),
            ("color", json!("#111111")),
            ("avatarMaterial", json!("metal")),
            ("avatarImageId", json!(id())),
            ("avatarTheme", json!("pandas")),
            ("avatarBodyColor", json!("#654321")),
            ("avatarEyeColor", json!("#123456")),
            ("avatarEyeColor", Value::Null),
        ] {
            let mut custom = bot.clone();
            custom["id"] = json!(id());
            custom[field] = value;
            WorkspaceStore::put_in(&mut tx, Table::Agents, &custom)
                .await
                .unwrap();
            agent_ids.push(custom);
        }
    }
    let mut template_bot = plain.clone();
    let first_id = id();
    template_bot["id"] = json!(first_id);
    template_bot["avatar"] = json!("arch");
    template_bot["color"] = json!("#3294f9");
    WorkspaceStore::put_in(&mut tx, Table::Agents, &template_bot)
        .await
        .unwrap();
    let mut manual_template_member = template_bot.clone();
    manual_template_member["id"] = json!(id());
    WorkspaceStore::put_in(&mut tx, Table::Agents, &manual_template_member)
        .await
        .unwrap();
    let original = json!({"key":"brief","kind":"create","name":"Launch Coordinator","avatar":"arch","color":"#3294f9"});
    let creator =
        json!({"key":"copy","kind":"create","name":"Copywriter","avatar":"arch","color":"#3294f9"});
    let mut edited = creator.clone();
    edited["name"] = json!("User's own replacement");
    let saved = json!({"catalog":{},"createdBy": f.owner,"template":{"language":"en","id":"launch"},
        "starterMembers":[original,creator],"plan":{"status":"committed","draft":{"members":[original,{"kind":"reuse","agentId":plain["id"]},edited]},
        "result":{"createdAgentIds":[first_id,manual_template_member["id"]]}}});
    sqlx::query("INSERT INTO bot_team_plans(id,request_id,data) VALUES(?,?,?)")
        .bind(id())
        .bind(id())
        .bind(saved.to_string())
        .execute(&mut *tx)
        .await
        .unwrap();
    WorkspaceStore::delete_in(&mut tx, Table::Settings, "starter-member-appearance-v2")
        .await
        .unwrap();
    openbot_backend::team_builder::initialize(&mut tx)
        .await
        .unwrap();
    let read = |bot: &Value| bot["id"].as_str().unwrap().to_owned();
    let changed = WorkspaceStore::get_in(&mut tx, Table::Agents, &read(&stock))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(changed["color"], "#347fa0");
    assert_eq!(changed["avatar"], "orb");
    assert!(changed["avatarTheme"].is_null());
    assert_ne!(changed["configRevision"], stock["configRevision"]);
    assert_eq!(changed["name"], stock["name"]);
    let published = WorkspaceStore::get_in(&mut tx, Table::Agents, &first_id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(published["color"], "#3185bd");
    assert_eq!(published["avatar"], "orb");
    assert!(published["avatarTheme"].is_null());
    for bot in agent_ids.iter().chain([&plain, &manual_template_member]) {
        let actual = WorkspaceStore::get_in(&mut tx, Table::Agents, &read(bot))
            .await
            .unwrap()
            .unwrap();
        let mut expected = bot.clone();
        if bot.get("schoolTutor").is_some() && bot["color"] == "#2868a2" {
            expected["color"] = json!("#347fa0");
            assert_ne!(expected["configRevision"], actual["configRevision"]);
            expected["configRevision"] = actual["configRevision"].clone();
        }
        assert_eq!(actual, expected);
    }
    openbot_backend::team_builder::initialize(&mut tx)
        .await
        .unwrap();
    assert_eq!(
        WorkspaceStore::get_in(&mut tx, Table::Agents, &read(&stock))
            .await
            .unwrap(),
        Some(changed.clone())
    );
    tx.commit().await.unwrap();
    let route = f.path(&format!("/agents/{}", read(&stock)));
    let (stale, _) = f
        .request(
            "PATCH",
            &route,
            Some(json!({"avatarTheme":"pandas","expectedRevision":stock["configRevision"]})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(stale, 409);
    let (invalid, _) = f.request("PATCH", &route, Some(json!({"avatarTheme":"unknown-unreviewed-theme","expectedRevision":changed["configRevision"]})), false, Some(&f.owner)).await;
    assert_eq!(invalid, 400);
    let (ok, updated) = f
        .request(
            "PATCH",
            &route,
            Some(json!({"avatarTheme":null,"expectedRevision":changed["configRevision"]})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(ok, 200, "{updated}");
    let mut tx = store.begin().await.unwrap();
    openbot_backend::team_builder::initialize(&mut tx)
        .await
        .unwrap();
    let reset = WorkspaceStore::get_in(&mut tx, Table::Agents, &read(&stock))
        .await
        .unwrap()
        .unwrap();
    assert!(reset["avatarTheme"].is_null());
    assert_eq!(reset["configRevision"], updated["configRevision"]);
    tx.commit().await.unwrap();
    f.close().await;
}
