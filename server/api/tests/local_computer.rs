mod common;
use common::request;
use openbot_backend::{
    config::{Config, LocalDesktopConfig},
    db::State,
    product_router,
};
use serde_json::json;

fn local_config(path: &std::path::Path, host_control: bool) -> Config {
    let mut config = Config::local(path);
    config.local_desktop = Some(LocalDesktopConfig {
        bootstrap_token: "a".repeat(64),
        host_control,
        desktop_driver: None,
        accessibility_helper: None,
        ego_browser: None,
    });
    config
}

async fn start_session(config: Config) -> (State, axum::Router, common::Reply) {
    let state = State::open(config).await.unwrap();
    let app = product_router(state.clone());
    let session = request(
        &app,
        "POST",
        "/api/account/local-session",
        "",
        Some(json!({})),
        &[("x-bambooshift-local-token", &"a".repeat(64))],
    )
    .await;
    assert_eq!(session.status, 200, "{}", session.value);
    (state, app, session)
}

#[tokio::test]
async fn personal_commands_require_host_opt_in_and_explicit_approval() {
    for enabled in [false, true] {
        let directory = tempfile::tempdir().unwrap();
        let config = local_config(directory.path(), enabled);
        let (state, app, opened) = start_session(config.clone()).await;
        let workspace = opened.value["workspaceId"].as_str().unwrap();
        let cookie = opened.cookie();
        let headers = [(
            "x-openbot-expected-user",
            opened.value["user"]["id"].as_str().unwrap(),
        )];
        let prefix = format!("/api/workspaces/{workspace}/computer");
        let bootstrap = format!("/api/workspaces/{workspace}/bootstrap");
        let cold = request(&app, "GET", &bootstrap, &cookie, None, &headers).await;
        assert_eq!(cold.status, 200, "{}", cold.value);
        let computer = &cold.value["computer"];
        assert_eq!(computer["executionLocation"], "server");
        assert_eq!(computer["connectionState"], "standby");
        assert_eq!(computer["connected"], false);
        assert!(computer["targetRevision"].is_null());
        let bot = cold.value["agents"][0]["id"].as_str().unwrap();
        let connected = request(
            &app,
            "GET",
            &format!("{prefix}/bots/{bot}/status"),
            &cookie,
            None,
            &headers,
        )
        .await;
        assert_eq!(connected.status, 200, "{}", connected.value);
        assert_eq!(connected.value["connected"], true);
        assert_eq!(connected.value["surface"], "browser");
        assert_eq!(connected.value["authorization"]["mode"], "confirm");
        assert_eq!(
            connected.value["capabilities"]
                .as_array()
                .unwrap()
                .contains(&json!("local-shell-v1")),
            enabled
        );
        let actions = format!("{prefix}/actions");
        let pending = request(
            &app,
            "POST",
            &actions,
            &cookie,
            Some(json!({"type":"local_shell","command":"printf approved"})),
            &headers,
        )
        .await;
        if !enabled {
            assert_eq!(pending.status, 409, "{}", pending.value);
        } else {
            assert_eq!(pending.status, 200, "{}", pending.value);
            assert_eq!(pending.value["status"], "pending");
            assert!(pending.value.get("result").is_none());
            let id = pending.value["id"].as_str().unwrap();
            let approved = request(
                &app,
                "POST",
                &format!("{actions}/{id}/approve"),
                &cookie,
                Some(json!({})),
                &headers,
            )
            .await;
            assert_eq!(approved.status, 200, "{}", approved.value);
            let mut done = false;
            for _ in 0..100 {
                let listing = request(&app, "GET", &actions, &cookie, None, &headers).await;
                let action = listing
                    .value
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|a| a["id"] == id)
                    .unwrap();
                if action["status"] == "done" {
                    assert_eq!(action["result"]["stdout"], "approved");
                    assert_eq!(action["result"]["exitCode"], 0);
                    done = true;
                    break;
                }
                assert_ne!(action["status"], "error", "{action}");
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
            assert!(done, "Approved local command did not settle");
        }
        let disconnect = request(
            &app,
            "POST",
            &format!("{prefix}/disconnect"),
            &cookie,
            Some(json!({})),
            &headers,
        )
        .await;
        assert_eq!(disconnect.status, 200, "{}", disconnect.value);
        state.close().await;
        let (state, app, session) = start_session(config).await;
        let disconnected = request(
            &app,
            "GET",
            &format!("{prefix}/status"),
            &session.cookie(),
            None,
            &headers,
        )
        .await;
        assert_eq!(disconnected.status, 200, "{}", disconnected.value);
        assert_eq!(disconnected.value["executionLocation"], "none");
        assert_eq!(disconnected.value["connected"], false);
        assert!(disconnected.value["connectionState"].is_null());
        state.close().await;
    }
}

#[tokio::test]
async fn startup_failure_reaches_the_bot_screen_without_a_fabricated_connection() {
    let directory = tempfile::tempdir().unwrap();
    let mut config = local_config(directory.path(), false);
    config.node_binary = directory.path().join("missing-worker-runtime");
    let (state, app, session) = start_session(config).await;
    let workspace = session.value["workspaceId"].as_str().unwrap();
    let prefix = format!("/api/workspaces/{workspace}");
    let headers = [(
        "x-openbot-expected-user",
        session.value["user"]["id"].as_str().unwrap(),
    )];
    let cookie = session.cookie();
    let bootstrap = format!("{prefix}/bootstrap");
    let cold = request(&app, "GET", &bootstrap, &cookie, None, &headers).await;
    let bot = cold.value["agents"][0]["id"].as_str().unwrap();
    let status = request(
        &app,
        "GET",
        &format!("{prefix}/computer/bots/{bot}/status"),
        &cookie,
        None,
        &headers,
    )
    .await;
    assert_eq!(status.status, 200, "{}", status.value);
    assert_eq!(status.value["connectionState"], "unavailable");
    assert_eq!(status.value["connected"], false);
    assert_eq!(status.value["botScreen"]["status"], "unavailable");
    assert_eq!(status.value["botScreen"]["reason"], status.value["status"]);
    assert!(status.value["status"].as_str().unwrap().contains("Node"));
    assert_eq!(status.value["authorization"]["mode"], "confirm");
    let snapshot = request(&app, "GET", &bootstrap, &cookie, None, &headers).await;
    assert_eq!(snapshot.value["computer"]["connectionState"], "unavailable");
    state.close().await;
}
