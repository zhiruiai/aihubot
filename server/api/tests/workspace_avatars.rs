mod workspace_support;
use openbot_backend::workspace::Table;
use serde_json::json;
use workspace_support::Fixture;

#[tokio::test]
async fn existing_avatar_assets_publish_atomically_with_bot_and_reject_foreign_ids() {
    let f = Fixture::new().await;
    let boot = f.bootstrap().await;
    let store = f
        .state
        .workspace
        .get(&f.workspace, &f.workspace)
        .await
        .unwrap();
    let avatar = uuid::Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO avatar_assets(id,data,bytes,published) VALUES(?,?,?,0)").bind(&avatar).bind(json!({"id":avatar,"width":512,"height":512,"mimeType":"image/webp","createdAt":"2026-01-01T00:00:00.000Z"}).to_string()).bind(b"RIFF0000WEBPsynthetic".to_vec()).execute(&store.pool).await.unwrap();
    let path = f.path(&format!("/bot-avatars/{avatar}"));
    let (status, _) = f.request("GET", &path, None, true, Some(&f.member)).await;
    assert_eq!(status, 403);
    let agent = &boot["agents"][0];
    let agent_path = f.path(&format!("/agents/{}", agent["id"].as_str().unwrap()));
    let (status, _) = f
        .request(
            "PATCH",
            &agent_path,
            Some(json!({"expectedRevision":"stale","avatarImageId":avatar,"name":"Stale"})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 409);
    let published: i64 = sqlx::query_scalar("SELECT published FROM avatar_assets WHERE id=?")
        .bind(&avatar)
        .fetch_one(&store.pool)
        .await
        .unwrap();
    assert_eq!(published, 0);
    let (status, saved) = f
        .request(
            "PATCH",
            &agent_path,
            Some(json!({"expectedRevision":agent["configRevision"],"avatarImageId":avatar})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{saved}");
    assert_eq!(saved["avatarImageId"], avatar);
    let (status, _) = f.request("GET", &path, None, true, Some(&f.member)).await;
    assert_eq!(status, 200);
    let unknown = uuid::Uuid::new_v4().to_string();
    let (status, _) = f
        .request(
            "PATCH",
            &agent_path,
            Some(json!({"expectedRevision":saved["configRevision"],"avatarImageId":unknown})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 409);
    assert_eq!(
        store
            .get(Table::Agents, agent["id"].as_str().unwrap())
            .await
            .unwrap()
            .unwrap()["avatarImageId"],
        avatar
    );
    f.close().await;
}

#[tokio::test]
async fn avatar_appearance_is_independent_per_bot_and_per_setting() {
    let f = Fixture::new().await;
    let original = f.bootstrap().await["agents"][0].clone();
    let (status, created) = f
        .request(
            "POST",
            &f.path("/agents"),
            Some(json!({"name":"Design bot","avatarMaterial":"glass","avatarBodyColor":"#7E22CE","avatarEyeColor":"#FFAA02"})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 201, "{created}");
    assert_eq!(created["avatarBodyColor"], "#7e22ce");
    assert_eq!(created["avatarEyeColor"], "#ffaa02");
    let path = f.path(&format!("/agents/{}", created["id"].as_str().unwrap()));
    let (status, chats) = f
        .request(
            "GET",
            &f.path("/conversations"),
            None,
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{chats}");
    let chat = chats["conversations"]
        .as_array()
        .unwrap()
        .iter()
        .find(|chat| chat["title"] == created["name"])
        .unwrap();
    assert_eq!(chat["avatarBot"]["avatarMaterial"], "glass");
    assert_eq!(chat["avatarBot"]["avatarBodyColor"], "#7e22ce");
    assert_eq!(chat["avatarBot"]["avatarEyeColor"], "#ffaa02");
    for patch in [
        json!({"avatarBodyColor":"#xyz000"}),
        json!({"avatarMaterial":"mirror","avatarEyeColor":null}),
        json!({"avatarMaterial":null,"avatarEyeColor":"#123"}),
    ] {
        let (status, _) = f
            .request("PATCH", &path, Some(patch), false, Some(&f.owner))
            .await;
        assert_eq!(status, 400);
    }
    let mut revision = created["configRevision"].clone();
    for material in [
        "metal",
        "ceramic",
        "pearl",
        "chrome",
        "crystal",
        "enamel",
        "obsidian",
        "satin",
        "holographic",
    ] {
        let (status, saved) = f
            .request(
                "PATCH",
                &path,
                Some(json!({"expectedRevision":revision,"avatarMaterial":material})),
                false,
                Some(&f.owner),
            )
            .await;
        assert_eq!(status, 200, "{saved}");
        assert_eq!(saved["avatarMaterial"], material);
        assert_eq!(saved["avatarEyeColor"], "#ffaa02");
        assert_eq!(saved["avatarBodyColor"], "#7e22ce");
        revision = saved["configRevision"].clone();
    }
    let (status, saved) = f
        .request(
            "PATCH",
            &path,
            Some(json!({"expectedRevision":revision,"avatarMaterial":null})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200, "{saved}");
    assert!(saved["avatarMaterial"].is_null());
    assert_eq!(saved["avatarEyeColor"], "#ffaa02");
    assert_ne!(saved["configRevision"], created["configRevision"]);
    let state = f.bootstrap().await;
    let bots = state["agents"].as_array().unwrap();
    let untouched = bots.iter().find(|bot| bot["id"] == original["id"]).unwrap();
    assert_eq!(untouched["configRevision"], original["configRevision"]);
    assert!(untouched["avatarEyeColor"].is_null());
    let edited = bots.iter().find(|bot| bot["id"] == created["id"]).unwrap();
    assert_eq!(edited["avatarEyeColor"], "#ffaa02");
    assert!(edited["avatarMaterial"].is_null());
    let (status, reset) = f
        .request(
            "PATCH",
            &path,
            Some(json!({"avatarEyeColor":null,"avatarBodyColor":null,"avatarMaterial":"matte"})),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 200);
    assert!(reset["avatarBodyColor"].is_null());
    assert!(reset["avatarEyeColor"].is_null());
    assert_eq!(reset["avatarMaterial"], "matte");
    f.close().await;
}
