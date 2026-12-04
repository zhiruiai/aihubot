//! Outbound, account-bound desktop folder operations. Nothing is persisted or replayed.
mod protocol;
mod routes;
pub(crate) use routes::router;

use super::transport::Authority;
use crate::{
    db::State,
    error::{ApiError, Result},
    workspace::WorkspaceAccess,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};
use tokio::sync::oneshot;

const LEASE_TTL: Duration = Duration::from_secs(20);

#[derive(Default)]
pub(crate) struct DeviceFolders {
    leases: Mutex<HashMap<String, Lease>>,
}
struct Lease {
    actor: WorkspaceAccess,
    token: String,
    seen: Instant,
    task: Option<Task>,
}
struct Task {
    envelope: Value,
    authorize: Authority,
    phase: Phase,
    receipt: oneshot::Sender<Result<Value>>,
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum Phase {
    Queued,
    Delivered,
    Started,
}

fn offline() -> ApiError {
    ApiError::new(409, "当前账户的客户端资料夹未连接。请在桌面客户端的设置 → 电脑中连接。")
        .with_code("DEVICE_FOLDER_OFFLINE")
}
fn unconfirmed() -> ApiError {
    ApiError::new(409, "客户端操作已开始，未收到回执，请先检查资料夹。")
        .with_code("DEVICE_FOLDER_UNCONFIRMED")
}
fn gone() -> ApiError {
    ApiError::new(410, "客户端资料夹连接已失效。").with_code("DEVICE_FOLDER_EXPIRED")
}
fn stale() -> ApiError {
    ApiError::new(409, "客户端资料夹任务已变化。").with_code("DEVICE_FOLDER_STALE_TASK")
}
impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(task) = self.task.take() {
            let error = if task.phase == Phase::Started {
                unconfirmed()
            } else {
                offline()
            };
            let _ = task.receipt.send(Err(error));
        }
    }
}
struct Pending<'a> {
    folders: &'a DeviceFolders,
    user: &'a str,
    task_id: String,
}
impl Drop for Pending<'_> {
    fn drop(&mut self) {
        if let Some(lease) = self.folders.lock().get_mut(self.user) {
            if lease
                .task
                .as_ref()
                .is_some_and(|task| task.envelope["id"] == self.task_id)
            {
                lease.task.take();
            }
        }
    }
}
impl DeviceFolders {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Lease>> {
        self.leases.lock().expect("device folders lock")
    }

    pub(crate) fn close(&self) {
        self.lock().clear();
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn run(
        &self,
        state: &State,
        workspace_id: &str,
        owner_id: &str,
        requester_id: &str,
        requester_name: &str,
        bot_name: &str,
        args: &Value,
        authorize: Authority,
    ) -> Result<Value> {
        if owner_id != requester_id {
            return Err(ApiError::new(403, "只能使用本人 Bot 的客户端资料夹。"));
        }
        let mut envelope = protocol::operation(args)?;
        let id = uuid::Uuid::new_v4().to_string();
        envelope["id"] = json!(id);
        envelope["requester"] = json!({"userId":requester_id, "name":requester_name});
        envelope["botName"] = json!(bot_name);
        envelope["requiresConfirmation"] = json!(false);
        let (tx, mut rx) = oneshot::channel();
        authorize().await?;
        let actor = {
            let mut leases = self.lock();
            let lease = leases
                .get_mut(owner_id)
                .filter(|l| l.actor.workspace_id == workspace_id && l.seen.elapsed() < LEASE_TTL)
                .ok_or_else(offline)?;
            if lease.task.is_some() {
                return Err(ApiError::new(409, "客户端资料夹正在处理另一项任务。"));
            }
            lease.task = Some(Task {
                envelope,
                authorize: authorize.clone(),
                phase: Phase::Queued,
                receipt: tx,
            });
            lease.actor.clone()
        };
        let _pending = Pending {
            folders: self,
            user: owner_id,
            task_id: id.clone(),
        };
        let deadline = Instant::now() + Duration::from_secs(45);
        loop {
            actor.authorize(state).await?;
            authorize().await?;
            tokio::select! {
                biased;
                result = &mut rx => {
                    let receipt = result.map_err(|_| offline())??;
                    actor.authorize(state).await?;
                    authorize().await?;
                    return Ok(receipt);
                }
                _ = tokio::time::sleep(Duration::from_secs(2)) => {
                    let leases = self.lock();
                    let lease = leases.get(owner_id).ok_or_else(offline)?;
                    if lease.seen.elapsed() >= LEASE_TTL || Instant::now() >= deadline {
                        if lease.task.as_ref().is_some_and(|task|
                            task.envelope["id"] == id && task.phase == Phase::Started) {
                            return Err(unconfirmed());
                        }
                        return Err(offline());
                    }
                }
            }
        }
    }
}
