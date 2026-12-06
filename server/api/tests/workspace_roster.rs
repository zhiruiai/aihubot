mod workspace_support;
use openbot_backend::workspace::Table;
use serde_json::json;
use workspace_support::Fixture;

#[tokio::test]
async fn personal_roster_is_member_owned_and_bootstrap_never_returns_another_actor_preferences() {
    let f = Fixture::new().await;
    let initial = f.bootstrap().await;
    let agent = &initial["agents"][0]["id"];
    let body = json!({"expectedRevision":"unset","operation":{"type":"set-entry","target":{"kind":"bot","id":agent},"hidden":true,"pinned":true}});
    let (status, member) = f
        .request(
            "PUT",
            &f.path("/sidebar-roster"),
            Some(body),
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 200, "{member}");
    assert_eq!(member["entries"][0]["hidden"], true);
    assert_eq!(
        f.bootstrap().await["sidebarRoster"],
        initial["sidebarRoster"]
    );
    let (status, own) = f
        .request("GET", &f.path("/bootstrap"), None, true, Some(&f.member))
        .await;
    assert_eq!(status, 200);
    assert_eq!(own["sidebarRoster"], member);
    let (status, _) = f
        .request(
            "GET",
            &f.path("/sidebar-roster"),
            None,
            true,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 403);
    let (status, _) = f
        .request("GET", &f.path("/sidebar-roster"), None, true, None)
        .await;
    assert_eq!(status, 403);
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let conversation = &initial["conversations"][0];
    assert_eq!(
        store
            .get(Table::Conversations, conversation["id"].as_str().unwrap())
            .await
            .unwrap()
            .unwrap()["pinned"],
        false
    );
    f.close().await;
}
#[tokio::test]
async fn roster_cas_and_sections_persist_without_global_pin_writes() {
    let f = Fixture::new().await;
    let initial = f.bootstrap().await;
    let agent = &initial["agents"][0]["id"];
    let body = json!({"expectedRevision":"unset","operation":{"type":"create-section","name":"Personal projects","target":{"kind":"bot","id":agent}}});
    let (status, created) = f
        .request(
            "PUT",
            &f.path("/sidebar-roster"),
            Some(body.clone()),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200);
    assert_eq!(created["sections"].as_array().unwrap().len(), 1);
    let (status, stale) = f
        .request(
            "PUT",
            &f.path("/sidebar-roster"),
            Some(body),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 409);
    assert_eq!(stale["code"], "SIDEBAR_ROSTER_CONFLICT");
    let(status,deleted)=f.request("PUT",&f.path("/sidebar-roster"),Some(json!({"expectedRevision":created["revision"],"operation":{"type":"delete-section","id":created["sections"][0]["id"]}})),false,Some(&f.owner)).await;
    assert_eq!(status, 200);
    assert_eq!(deleted["entries"], json!([]));
    assert_eq!(deleted["sections"], json!([]));
    let chat = &initial["conversations"][0];
    let (status, _) = f
        .request(
            "PATCH",
            &f.path(&format!("/conversations/{}", chat["id"].as_str().unwrap())),
            Some(json!({"title":"Do not partially change","pinned":true})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 400);
    assert_eq!(
        f.bootstrap().await["conversations"][0]["title"],
        chat["title"]
    );
    f.close().await;
}
#[tokio::test]
async fn first_read_projects_legacy_pin_without_writing_and_later_user_state_is_independent() {
    let f = Fixture::new().await;
    let initial = f.bootstrap().await;
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let mut chat = initial["conversations"][0].clone();
    chat["pinned"] = json!(true);
    store.put(Table::Conversations, &chat).await.unwrap();
    let read = f.bootstrap().await["sidebarRoster"].clone();
    assert_eq!(read["revision"], "unset");
    assert_eq!(read["entries"][0]["target"]["kind"], "bot");
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sidebar_rosters")
        .fetch_one(&store.pool)
        .await
        .unwrap();
    assert_eq!(count, 0);
    let(status,own)=f.request("PUT",&f.path("/sidebar-roster"),Some(json!({"expectedRevision":"unset","operation":{"type":"set-entry","target":read["entries"][0]["target"],"pinned":false}})),false,Some(&f.owner)).await;
    assert_eq!(status, 200);
    assert_eq!(own["entries"], json!([]));
    assert_eq!(f.bootstrap().await["sidebarRoster"], own);
    let (status, member) = f
        .request(
            "GET",
            &f.path("/sidebar-roster"),
            None,
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 200);
    assert_eq!(member["entries"][0]["pinned"], true);
    f.close().await;
}

#[tokio::test]
async fn conversation_summaries_match_each_actors_visible_roster_without_returning_private_fields()
{
    let f = Fixture::new().await;
    let boot = f.bootstrap().await;
    let initial = &boot["conversations"][0];
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let latest = "2100-01-02T10:00:00Z";
    let mut ids = vec![json!("removed-bot")];
    let mut covers = Vec::new();
    for index in 0..10 {
        let id = format!("cover-{index}");
        let color = format!("#0000{index:02x}");
        let cover = json!({"avatar":"leaf","color":color,"avatarMaterial":"glass"});
        let mut agent = cover.clone();
        agent["id"] = json!(id);
        agent["instructions"] = json!("Private instructions that must never appear on the cover");
        store.put(Table::Agents, &agent).await.unwrap();
        ids.push(json!(id));
        if index < 9 {
            covers.push(cover);
        }
    }
    let room = json!({
        "id":"group-for-summary","title":"Newest shared work","updatedAt":latest,
        "isGroup":true,"agentIds":ids,"unread":1,"pinned":false,
        "teamBrief":{"goal":"Internal details not needed for sidebar"},"demo":true
    });
    let direct = json!({
        "id":"direct-for-summary","title":"Human direct chat","updatedAt":latest,
        "isGroup":true,"agentIds":[],"unread":0,"pinned":false,"isHumanDirect":true
    });
    store.put(Table::Conversations, &room).await.unwrap();
    store.put(Table::Conversations, &direct).await.unwrap();
    assert_eq!(
        f.request(
            "PUT",
            &f.path("/sidebar-roster"),
            Some(json!({"expectedRevision":"unset","operation":{
                "type":"set-entry","target":{"kind":"bot","id":initial["agentIds"][0]},
                "hidden":true
            }})),
            true,
            Some(&f.member),
        )
        .await
        .0,
        200
    );
    let path = f.path("/conversations");
    let bot = &boot["agents"][0];
    let cover = json!({"avatar":bot["avatar"],"color":bot["color"]});
    let expected = json!({"id":room["id"],"title":room["title"],"updatedAt":latest,"isGroup":true,
        "hasOtherPeople":false,"avatarMemberCount":10,"avatarPeople":[],"avatarMembers":[],"avatarBot":covers[0],"avatarBots":covers});
    let (status, summaries) = f.request("GET", &path, None, true, Some(&f.member)).await;
    assert_eq!(status, 200, "{summaries}");
    assert_eq!(summaries, json!({"conversations":[expected]}));
    let (status, owner) = f.request("GET", &path, None, false, Some(&f.owner)).await;
    assert_eq!(status, 200, "{owner}");
    assert_eq!(
        owner["conversations"],
        json!([expected,{"id":initial["id"],"title":initial["title"],
            "updatedAt":initial["updatedAt"],"isGroup":false,"hasOtherPeople":false,
            "avatarPeople":[],"avatarMembers":[],"avatarBot":cover,"avatarBots":[cover]}])
    );
    assert_eq!(
        f.request("GET", &path, None, true, Some(&f.owner)).await.0,
        403
    );
    assert_eq!(f.request("GET", &path, None, true, None).await.0, 403);
    assert_eq!(
        f.request(
            "GET",
            &format!("/api/workspaces/{}/conversations", f.foreign),
            None,
            false,
            Some(&f.owner),
        )
        .await
        .0,
        403
    );
    f.close().await;
}

#[tokio::test]
async fn stored_roster_keeps_target_kind_and_order_when_entries_disappear() {
    let f = Fixture::new().await;
    let boot = f.bootstrap().await;
    let agent = &boot["agents"][0]["id"];
    let original_chat = &boot["conversations"][0]["id"];
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    store
        .put(
            Table::Conversations,
            &json!({"id":agent,"title":"Shared room","isGroup":true,"agentIds":[agent]}),
        )
        .await
        .unwrap();
    let entry =
        |kind: &str, id: &serde_json::Value| json!({"target":{"kind":kind,"id":id},"pinned":true});
    let group = entry("conversation", agent);
    let bot = entry("bot", agent);
    let saved = json!({"revision":"archived","sections":[],"entries":[
        group,entry("bot",&json!("deleted")),entry("conversation",original_chat),bot
    ]});
    sqlx::query("INSERT INTO sidebar_rosters VALUES(?,?)")
        .bind(format!("user:{}", f.owner))
        .bind(saved.to_string())
        .execute(&store.pool)
        .await
        .unwrap();
    let (status, data) = f
        .request(
            "GET",
            &f.path("/sidebar-roster"),
            None,
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{data}");
    assert_eq!(
        data,
        json!({"revision":"archived","sections":[],"entries":[group,bot]})
    );
    f.close().await;
}
