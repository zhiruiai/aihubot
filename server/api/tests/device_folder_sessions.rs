mod workspace_support;

use serde_json::{Value, json};
use workspace_support::Fixture;

async fn request(f: &Fixture, step: &str, body: Value, member: bool) -> (u16, Value) {
    f.request(
        "POST",
        &format!("/api/account/device-folder/{step}"),
        Some(body),
        member,
        Some(if member { &f.member } else { &f.owner }),
    )
    .await
}

#[tokio::test]
async fn device_registration_is_bound_to_the_workspace_account_and_exact_login_session() {
    let f = Fixture::new().await;
    let connect = json!({"workspaceId":f.workspace});
    assert_eq!(request(&f, "connect", connect.clone(), false).await.0, 403);
    sqlx::query("UPDATE workspaces SET kind='personal' WHERE id=?")
        .bind(&f.workspace)
        .execute(&f.db)
        .await
        .unwrap();
    assert_eq!(request(&f, "connect", connect.clone(), true).await.0, 403);
    assert_eq!(
        f.request(
            "POST",
            "/api/account/device-folder/connect",
            Some(connect.clone()),
            false,
            None
        )
        .await
        .0,
        403
    );
    assert_eq!(
        request(&f, "connect", json!({"workspaceId":f.foreign}), false)
            .await
            .0,
        403
    );
    let (status, registered) = request(&f, "connect", connect.clone(), false).await;
    assert_eq!(status, 200, "{registered}");
    let token = &registered["connectionId"];
    let lease = json!({"connectionId": token});
    assert_eq!(
        request(&f, "connect", connect.clone(), false).await.1["code"],
        "DEVICE_FOLDER_IN_USE"
    );
    assert_eq!(request(&f, "poll", lease.clone(), true).await.0, 410);
    assert_eq!(request(&f, "disconnect", lease.clone(), true).await.0, 410);
    assert_eq!(
        request(&f, "poll", lease.clone(), false).await,
        (200, json!({"task":null}))
    );

    use sha2::{Digest, Sha256};
    let another_token = "x".repeat(43);
    sqlx::query("INSERT INTO account_sessions VALUES(?,?,?,'account','Second client',1,?)")
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(hex::encode(Sha256::digest(&another_token)))
        .bind(&f.owner)
        .bind(chrono::Utc::now().timestamp_millis() + 60000)
        .execute(&f.db)
        .await
        .unwrap();
    let another_cookie = format!("{}={another_token}", f.state.config.cookie_name("account"));
    assert_eq!(
        f.with_cookie(
            "POST",
            "/api/account/device-folder/poll",
            Some(lease.clone()),
            &another_cookie,
            Some(&f.owner)
        )
        .await
        .0,
        410
    );
    assert_eq!(
        request(
            &f,
            "start",
            json!({"connectionId":token,"id":"stale"}),
            false
        )
        .await
        .0,
        409
    );
    assert_eq!(request(&f, "disconnect", lease.clone(), false).await.0, 200);
    assert_eq!(request(&f, "poll", lease.clone(), false).await.0, 410);
    let (status, new_lease) = request(&f, "connect", connect.clone(), false).await;
    assert_eq!(status, 200);
    assert_ne!(&new_lease["connectionId"], token);
    assert_eq!(request(&f, "poll", lease, false).await.0, 410);

    // Revoking workspace membership invalidates the device session even if the
    // client has just polled and the account cookie is still valid.
    sqlx::query("DELETE FROM memberships WHERE user_id=? AND workspace_id=?")
        .bind(&f.owner)
        .bind(&f.workspace)
        .execute(&f.db)
        .await
        .unwrap();
    assert_eq!(request(&f, "poll", new_lease, false).await.0, 403);
    f.close().await;
}
