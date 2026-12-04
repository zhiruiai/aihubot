use super::*;
use crate::{accounts, computer::transport::Authority, config::Config, workspace::WorkspaceAccess};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use std::time::Duration;
use tokio::task::JoinHandle;

struct Device {
    actor: WorkspaceAccess,
    state: State,
    token: String,
    _dir: tempfile::TempDir,
}

impl Device {
    async fn new() -> Self {
        let directory = tempfile::tempdir().unwrap();
        let state = State::open(Config::local(directory.path())).await.unwrap();
        let mut conn = state.pool.acquire().await.unwrap();
        let user = accounts::insert_user(
            &mut conn,
            "device@example.test".into(),
            "Owner".into(),
            "fixture".into(),
            false,
        )
        .await
        .unwrap();
        let wid = accounts::new_workspace(&mut conn, &user.id, "Folder fixture", "personal")
            .await
            .unwrap();
        let mut headers = HeaderMap::new();
        let cookie = sessions::issue(&mut conn, &state, &headers, &user, "account")
            .await
            .unwrap();
        drop(conn);
        headers.insert(
            header::COOKIE,
            cookie.split(';').next().unwrap().parse().unwrap(),
        );
        headers.insert("x-openbot-expected-user", user.id.parse().unwrap());
        let actor = access::require(&state, &headers, &wid, false, true)
            .await
            .unwrap();
        let token = password::token();
        state.device_folders.lock().insert(
            user.id,
            Lease {
                actor: actor.clone(),
                token: token.clone(),
                seen: Instant::now(),
                task: None,
            },
        );
        Self {
            actor,
            state,
            token,
            _dir: directory,
        }
    }
    fn issue(&self, authorized: Arc<AtomicBool>) -> JoinHandle<Result<Value>> {
        let (state, actor) = (self.state.clone(), self.actor.clone());
        tokio::spawn(async move {
            let gate: Authority = Arc::new(move || {
                let allowed = authorized.load(Ordering::SeqCst);
                Box::pin(async move {
                    if allowed {
                        Ok(())
                    } else {
                        Err(ApiError::new(403, "Revoked"))
                    }
                })
            });
            state
                .device_folders
                .run(
                    &state,
                    &actor.workspace_id,
                    &actor.user_id,
                    &actor.user_id,
                    "Owner",
                    "My Bot",
                    &json!({"operation":"read","path":"notes.md"}),
                    gate,
                )
                .await
        })
    }
    async fn step(&self, step: &str, body: Value) -> Result<Value> {
        advance(
            &self.state,
            &self.actor.user_id,
            &self.actor.session_id,
            &self.token,
            step,
            &body,
        )
        .await
    }
    async fn receive(&self) -> Value {
        tokio::time::timeout(Duration::from_secs(4), async {
            loop {
                let value = self.step("poll", json!({})).await.unwrap();
                if !value["task"].is_null() {
                    return value["task"].clone();
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .unwrap()
    }
}

#[tokio::test]
async fn only_one_start_and_completed_receipt_and_no_replay_after_loss_of_authority() {
    let device = Device::new().await;
    let allowed = Arc::new(AtomicBool::new(true));
    let first = device.issue(allowed.clone());
    let task = device.receive().await;
    let id = json!({"id":task["id"]});
    assert!(device.step("poll", json!({})).await.unwrap()["task"].is_null());
    let done =
        json!({"id":task["id"],"status":"done","result":{"content":"contents from the device"}});
    assert_eq!(
        device
            .step("complete", done.clone())
            .await
            .unwrap_err()
            .code,
        "DEVICE_FOLDER_STALE_TASK"
    );
    device.step("start", id.clone()).await.unwrap();
    assert_eq!(
        device.step("start", id).await.unwrap_err().code,
        "DEVICE_FOLDER_STALE_TASK"
    );
    device.step("complete", done.clone()).await.unwrap();
    let receipt = first.await.unwrap().unwrap();
    assert_eq!(receipt["result"], done["result"]);
    assert_eq!(receipt["executionLocation"], "client");
    assert_eq!(
        device.step("complete", done).await.unwrap_err().code,
        "DEVICE_FOLDER_STALE_TASK"
    );
    let cancelled = device.issue(allowed.clone());
    let task = device.receive().await;
    allowed.store(false, Ordering::SeqCst);
    assert_eq!(
        device
            .step("start", json!({"id":task["id"]}))
            .await
            .unwrap_err()
            .code,
        "DEVICE_FOLDER_STALE_TASK"
    );
    assert!(cancelled.await.unwrap().is_err());
    assert!(device.step("poll", json!({})).await.unwrap()["task"].is_null());
    allowed.store(true, Ordering::SeqCst);
    let disconnected = device.issue(allowed);
    let task = device.receive().await;
    device
        .step("start", json!({"id":task["id"]}))
        .await
        .unwrap();
    device.state.device_folders.close();
    assert_eq!(
        disconnected.await.unwrap().unwrap_err().code,
        "DEVICE_FOLDER_UNCONFIRMED"
    );
    assert_eq!(
        device
            .step(
                "complete",
                json!({"id":task["id"],"status":"done","result":{"content":"late"}})
            )
            .await
            .unwrap_err()
            .code,
        "DEVICE_FOLDER_EXPIRED"
    );
    device.state.close().await;
}
