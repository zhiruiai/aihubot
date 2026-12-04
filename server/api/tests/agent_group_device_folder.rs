mod agent_delegation_support;
mod knowledge_acceptance_support;
mod workspace_support;

use agent_delegation_support::{Group, Model, call, finish};
use knowledge_acceptance_support::{latest_tool, tools};
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};

const TOOL: &str = "my_device_folder";
const FILE: &str = "handoff.md";

struct Room {
    group: Group,
    bots: [String; 2],
    leases: [String; 2],
}

impl Room {
    async fn new() -> Self {
        let group = Group::new().await;
        let f = &group.f;
        // Each fixture account owns a different personal workspace. Only the
        // invitation gives the second account access to the first one's group.
        sqlx::query("UPDATE workspaces SET kind='personal' WHERE id IN (?,?)")
            .bind(&f.workspace)
            .bind(&f.foreign)
            .execute(&f.db)
            .await
            .unwrap();
        sqlx::query("DELETE FROM memberships WHERE workspace_id=? AND user_id=?")
            .bind(&f.workspace)
            .bind(&f.member)
            .execute(&f.db)
            .await
            .unwrap();
        let path = f.path(&format!("/conversations/{}", group.cid));
        let (status, edited) = f
            .request(
                "PATCH",
                &path,
                Some(json!({"agentIds":[group.ids[0]]})),
                false,
                Some(&f.owner),
            )
            .await;
        assert_eq!(status, 200, "{edited}");
        let (status, invitation) = f
            .request(
                "POST",
                &format!("{path}/people/invitations"),
                Some(json!({"recipientUserId":f.member})),
                false,
                Some(&f.owner),
            )
            .await;
        assert_eq!(status, 201, "{invitation}");
        let (status, joined) = f
            .request(
                "POST",
                &format!(
                    "/api/group-invitations/{}",
                    invitation["token"].as_str().unwrap()
                ),
                Some(json!({})),
                true,
                Some(&f.member),
            )
            .await;
        assert_eq!(status, 200, "{joined}");
        let (status, source) = f
            .request(
                "POST",
                &format!("/api/workspaces/{}/agents", f.foreign),
                Some(json!({"name":"Review bot", "role":"Delivery review"})),
                true,
                Some(&f.member),
            )
            .await;
        assert_eq!(status, 201, "{source}");
        let (status, added) = f
            .request(
                "POST",
                &format!("{path}/member-bots"),
                Some(json!({"agentId":source["id"]})),
                true,
                Some(&f.member),
            )
            .await;
        assert_eq!(status, 201, "{added}");
        let bots = [
            group.ids[0].clone(),
            added["agentId"].as_str().unwrap().to_owned(),
        ];
        let mut room = Self {
            group,
            bots,
            leases: Default::default(),
        };
        for member in [false, true] {
            let wid = if member {
                &room.group.f.foreign
            } else {
                &room.group.f.workspace
            };
            let (status, lease) = room
                .device(member, "connect", json!({"workspaceId":wid}))
                .await;
            assert_eq!(status, 200, "{lease}");
            room.leases[usize::from(member)] = lease["connectionId"].as_str().unwrap().to_owned();
        }
        room
    }

    fn user(&self, member: bool) -> &str {
        if member {
            &self.group.f.member
        } else {
            &self.group.f.owner
        }
    }

    async fn device(&self, member: bool, step: &str, mut body: Value) -> (u16, Value) {
        if step != "connect" {
            body["connectionId"] = json!(self.leases[usize::from(member)]);
        }
        self.group
            .f
            .request(
                "POST",
                &format!("/api/account/device-folder/{step}"),
                Some(body),
                member,
                Some(self.user(member)),
            )
            .await
    }

    async fn poll(&self, member: bool) -> Value {
        let (status, body) = self.device(member, "poll", json!({})).await;
        assert_eq!(status, 200, "{body}");
        body["task"].clone()
    }

    async fn task(&self, member: bool) -> Value {
        tokio::time::timeout(Duration::from_secs(14), async {
            loop {
                let task = self.poll(member).await;
                if !task.is_null() {
                    break task;
                }
                tokio::time::sleep(Duration::from_millis(40)).await;
            }
        })
        .await
        .expect("the mentioned Bot should send work to its owner's device")
    }

    fn endpoint(&self, suffix: &str) -> String {
        self.group
            .f
            .path(&format!("/conversations/{}/{suffix}", self.group.cid))
    }

    fn message(&self, bot: Option<&str>) -> Value {
        let mut body = json!({"clientId":uuid::Uuid::new_v4().to_string(), "content":"Please read handoff.md on my device."});
        if let Some(id) = bot {
            body["mentions"] = json!({"agentIds":[id]});
        }
        body
    }

    async fn send(&self, member: bool, bot: Option<&str>) -> Value {
        let (status, body) = self
            .group
            .f
            .request(
                "POST",
                &self.endpoint("messages"),
                Some(self.message(bot)),
                member,
                Some(self.user(member)),
            )
            .await;
        assert_eq!(status, 202, "{body}");
        body["message"].clone()
    }

    async fn reply(&self, input: &Value) -> Value {
        self.group
            .done_for_mentions(input["id"].as_str().unwrap())
            .await
            .into_iter()
            .find(|row| {
                row["role"] == "assistant"
                    && row["kind"] == "text"
                    && row["metadata"]["inputMessageId"] == input["id"]
            })
            .unwrap()
    }

    async fn shared_messages(&self, member: bool) -> Vec<Value> {
        let (status, snapshot) = self
            .group
            .f
            .request(
                "GET",
                &self.endpoint("shared"),
                None,
                member,
                Some(self.user(member)),
            )
            .await;
        assert_eq!(status, 200, "{snapshot}");
        snapshot["messages"].as_array().unwrap().clone()
    }
}

async fn folder_model() -> Model {
    Model::new(Arc::new(|body| {
        Box::pin(async move {
            if let Some(receipt) = latest_tool(&body) {
                let result: Value = serde_json::from_str(receipt).unwrap_or(Value::Null);
                if result["executionLocation"] == "client" {
                    assert_eq!(result["path"], FILE);
                    return finish(result["result"]["content"].as_str().unwrap());
                }
                return finish("Device unavailable; no file read.");
            }
            if !tools(&body).contains(&TOOL) {
                return finish("No device access in this message.");
            }
            call(TOOL, json!({"operation":"read","path":FILE}))
        })
    }))
    .await
}

#[tokio::test]
async fn each_participant_reads_the_same_relative_path_only_on_their_own_device() {
    let room = Room::new().await;
    let model = folder_model().await;
    room.group.configure(&model).await;
    let mut receipt_ids = std::collections::HashSet::new();
    for (member, private_content) in [
        (false, "Sales-side delivery date"),
        (true, "Contract reviewer findings"),
    ] {
        let input = room
            .send(member, Some(&room.bots[usize::from(member)]))
            .await;
        let task = room.task(member).await;
        assert_eq!(task["operation"], "read");
        assert_eq!(task["path"], FILE);
        assert_eq!(task["requester"]["userId"], room.user(member));
        assert!(room.poll(!member).await.is_null());
        let id = json!({"id":task["id"]});
        assert_eq!(room.device(member, "start", id).await.0, 200);
        let (status, receipt) = room
            .device(
                member,
                "complete",
                json!({"id":task["id"],"status":"done","result":{"content":private_content}}),
            )
            .await;
        assert_eq!(status, 200, "{receipt}");
        let reply = room.reply(&input).await;
        assert_eq!(reply["agentId"], room.bots[usize::from(member)]);
        assert_eq!(reply["content"], private_content);
        let expected = json!({
            "id": task["id"], "ownerUserId": room.user(member), "operation":"read",
            "executionLocation":"client", "status":"done"
        });
        assert_eq!(reply["metadata"]["deviceFolderReceipt"], expected);
        assert!(receipt_ids.insert(task["id"].as_str().unwrap().to_owned()));
        for viewer in [false, true] {
            let messages = room.shared_messages(viewer).await;
            let visible = messages.iter().find(|m| m["id"] == reply["id"]).unwrap();
            assert_eq!(visible["content"], private_content);
            assert_eq!(visible["metadata"]["deviceFolderReceipt"], expected);
        }
    }
    assert_eq!(receipt_ids.len(), 2);
    room.group.close().await;
}

#[tokio::test]
async fn plain_chat_other_peoples_bots_and_mismatched_logins_never_dispatch_a_device_task() {
    let room = Room::new().await;
    let model = folder_model().await;
    room.group.configure(&model).await;
    let plain = room.send(true, None).await;
    assert!(plain["delivery"]["agentId"].is_null());
    assert!(model.calls.lock().await.is_empty());
    let (status, _) = room
        .group
        .f
        .request(
            "POST",
            &room.endpoint("messages"),
            Some(room.message(Some(&room.bots[0]))),
            true,
            Some(&room.group.f.owner),
        )
        .await;
    assert_eq!(status, 403);
    for member in [true, false] {
        let input = room
            .send(member, Some(&room.bots[usize::from(!member)]))
            .await;
        assert_eq!(
            room.reply(&input).await["content"],
            "No device access in this message."
        );
    }
    assert_eq!(model.calls.lock().await.len(), 2);
    let mut broadcast = room.message(None);
    broadcast["mentions"] = json!({"everyone":true});
    let (status, receipts) = room
        .group
        .f
        .request(
            "POST",
            &room.endpoint("messages"),
            Some(broadcast),
            false,
            Some(&room.group.f.owner),
        )
        .await;
    assert_eq!(status, 202, "{receipts}");
    let message = &receipts["message"];
    let no_dispatch = async {
        loop {
            for member in [true, false] {
                assert!(room.poll(member).await.is_null());
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    };
    let messages = tokio::select! {
        messages = room.group.done_for_mentions(message["id"].as_str().unwrap()) => messages,
        () = no_dispatch => unreachable!(),
    };
    let replies: Vec<_> = messages
        .iter()
        .filter(|row| row["metadata"]["inputMessageId"] == message["id"] && row["kind"] == "text")
        .collect();
    assert_eq!(
        replies.len(),
        message["delivery"]["mentionTargets"]
            .as_array()
            .unwrap()
            .len()
    );
    assert!(
        replies
            .iter()
            .all(|reply| reply["content"] == "No device access in this message.")
    );
    for member in [true, false] {
        assert!(room.poll(member).await.is_null());
        let messages = room.shared_messages(member).await;
        assert!(messages.iter().any(|m| m["id"] == plain["id"]));
        assert!(
            messages
                .iter()
                .all(|m| m["metadata"].get("deviceFolderReceipt").is_none())
        );
    }
    room.group.close().await;
}

#[tokio::test]
async fn lost_device_or_revoked_membership_never_redirects_a_pending_group_task() {
    let room = Room::new().await;
    let model = folder_model().await;
    room.group.configure(&model).await;
    let input = room.send(false, Some(&room.bots[0])).await;
    let task = room.task(false).await;
    assert_eq!(room.device(false, "disconnect", json!({})).await.0, 200);
    assert_eq!(
        room.device(false, "start", json!({"id":task["id"]}))
            .await
            .0,
        410
    );
    let offline = room.send(false, Some(&room.bots[0])).await;
    for request in [&input, &offline] {
        let reply = room.reply(request).await;
        assert_eq!(reply["status"], "error");
        assert!(reply["metadata"].get("deviceFolderReceipt").is_none());
        assert!(
            reply["content"].as_str().unwrap().contains("未连接"),
            "{reply}"
        );
    }
    // Both attempts stop at the offline receipt. The worker never asks the model
    // to find another machine or substitute the server's files.
    assert_eq!(model.calls.lock().await.len(), 2);
    assert!(room.poll(true).await.is_null());

    let input = room.send(true, Some(&room.bots[1])).await;
    let task = room.task(true).await;
    let (status, removed) = room
        .group
        .f
        .request(
            "DELETE",
            &room.endpoint(&format!("people/{}", room.group.f.member)),
            None,
            false,
            Some(&room.group.f.owner),
        )
        .await;
    assert_eq!(status, 200, "{removed}");
    assert_eq!(
        room.device(true, "start", json!({"id":task["id"]})).await.0,
        409
    );
    assert!(
        room.device(
            true,
            "complete",
            json!({"id":task["id"],"status":"done","result":{"content":"REVOKED_RECEIPT"}})
        )
        .await
        .0 >= 400
    );
    let reply = room.reply(&input).await;
    assert_ne!(reply["status"], "done");
    assert!(reply["metadata"].get("deviceFolderReceipt").is_none());
    let messages = room.shared_messages(false).await;
    assert!(
        messages
            .iter()
            .all(|m| m["metadata"].get("deviceFolderReceipt").is_none())
    );
    assert!(!json!(messages).to_string().contains("REVOKED_RECEIPT"));
    room.group.close().await;
}
