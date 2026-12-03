mod agent_delegation_support;
mod agent_primary_support;
mod workspace_support;

use agent_delegation_support::{Group, Model, call, finish, role};
use agent_primary_support::personal;
use openbot_backend::workspace::Table;
use serde_json::{Value, json};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicUsize, Ordering},
};

fn last_tool(body: &Value) -> Value {
    let message = body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .rev()
        .find(|message| message["role"] == "tool")
        .unwrap();
    serde_json::from_str(message["content"].as_str().unwrap()).unwrap()
}

async fn actual_child_receipts(private: bool) {
    let mut group = Group::new().await;
    if private {
        group = personal(group).await;
    }
    if let Some(node) = std::env::var_os("OPENBOT_NODE") {
        Arc::make_mut(&mut group.f.state.config).node_binary = node.into();
    }
    let parent_step = Arc::new(AtomicUsize::new(0));
    let child_step = Arc::new(AtomicUsize::new(0));
    let receipts = Arc::new(Mutex::new(Value::Null));
    let (parent_count, child_count, observed) =
        (parent_step.clone(), child_step.clone(), receipts.clone());
    let target = group.ids[1].clone();
    let model = Model::new(Arc::new(move |body| {
        let (parent, child, observed, target) =
            (parent_count.clone(), child_count.clone(), observed.clone(), target.clone());
        Box::pin(async move {
            if role(&body) == 1 {
                return match child.fetch_add(1, Ordering::SeqCst) {
                    0 => call("workspace_write", json!({"path":"handoff.md","content":"SYNTHETIC_REVIEW_VERSION_1"})),
                    1 => call("workspace_deliver", json!({"path":"handoff.md","expectedSha256":last_tool(&body)["sha256"]})),
                    2 => call("workspace_write", json!({"path":"review-site/index.html","content":"<!doctype html><title>Synthetic review</title><h1>Review this version</h1>"})),
                    3 => call("workspace_deliver_website", json!({"directory":"review-site","title":"Synthetic review","entry":"index.html","files":[{"path":"index.html","sha256":last_tool(&body)["sha256"]}]})),
                    4 => finish("Published the review artifacts. Acceptance checks have not run."),
                    5 => finish("I claim a new imaginary.zip and all tests passed, without using a delivery or test tool."),
                    _ => panic!("Unexpected child request"),
                };
            }
            match parent.fetch_add(1, Ordering::SeqCst) {
                0 => call("workspace_write", json!({"path":"parent-only.md","content":"NOT_A_CHILD_ARTIFACT"})),
                1 => call("workspace_deliver", json!({"path":"parent-only.md","expectedSha256":last_tool(&body)["sha256"]})),
                2 => call("delegate", json!({"agentId":target,"task":"Deliver one review document and one website. Do not claim that tests ran."})),
                3 => {
                    let result = last_tool(&body);
                    assert_eq!(result["status"], "completed");
                    assert_eq!(result["acceptance"], "requires_review");
                    assert_eq!(result["deliveries"]["scope"], "direct_child_run");
                    assert_eq!(result["deliveries"]["truncated"], false);
                    let items = result["deliveries"]["items"].as_array().unwrap();
                    assert_eq!(items.len(), 2, "The parent's artifact must not be attributed to the child");
                    assert_eq!(items[0]["name"], "handoff.md");
                    assert_eq!(items[0]["kind"], "file");
                    assert_eq!(items[1]["kind"], "website_project");
                    assert_eq!(items[1]["project"]["fileCount"], 1);
                    if private {
                        assert!(result.get("workingFiles").is_none(), "Private working paths must stay in their DM");
                    } else {
                        let files = result["workingFiles"]["items"].as_array().unwrap();
                        assert_eq!(files.len(), 2);
                        assert_eq!(files[0]["path"], "handoff.md");
                        assert_eq!(files[0]["sha256"], items[0]["sha256"]);
                        assert_eq!(files[1]["path"], "review-site/index.html");
                    }
                    *observed.lock().unwrap() = result;
                    call("delegate", json!({"agentId":target,"task":"Return a text-only result; do not publish anything."}))
                }
                4 => {
                    let result = last_tool(&body);
                    assert_eq!(result["status"], "completed");
                    assert_eq!(result["acceptance"], "requires_review");
                    if !private {
                        assert_eq!(result["workingFiles"], json!({"items": [], "truncated": false}));
                    }
                    assert_eq!(result["deliveries"]["items"], json!([]),
                        "Prior child deliveries and new prose claims are not current-run receipts");
                    finish("The first handoff has registered artifacts; the second has no delivery evidence. Product acceptance remains open.")
                }
                _ => panic!("Unexpected parent request"),
            }
        })
    })).await;
    group.configure(&model).await;
    group
        .send(
            "Coordinate a synthetic artifact handoff.",
            "followUp",
            false,
        )
        .await;
    group.done().await;
    let result = receipts.lock().unwrap().clone();
    let messages = group.store.list(Table::Messages).await.unwrap();
    let child = messages
        .iter()
        .find(|message| message["id"] == result["resultMessageId"])
        .unwrap();
    for receipt in result["deliveries"]["items"].as_array().unwrap() {
        let card = messages
            .iter()
            .find(|message| message["id"] == receipt["messageId"])
            .unwrap();
        assert_eq!(card["metadata"]["runId"], child["metadata"]["runId"]);
        assert_eq!(card["conversationId"], child["conversationId"]);
        assert_eq!(card["agentId"], group.ids[1]);
    }
    if private {
        assert!(child["metadata"].get("workingFiles").is_none());
        assert_ne!(child["conversationId"], group.cid);
    } else {
        assert_eq!(child["metadata"]["workingFiles"], result["workingFiles"]);
        assert_eq!(child["conversationId"], group.cid);
    }
    let receipt = &result["deliveries"]["items"][0];
    let file = group
        .store
        .get(Table::Files, receipt["fileId"].as_str().unwrap())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(file["source"]["sha256"], receipt["sha256"]);
    let response = group
        .f
        .request(
            "GET",
            &group.f.path(&format!(
                "/files/{}/download",
                receipt["fileId"].as_str().unwrap()
            )),
            None,
            false,
            Some(&group.f.owner),
        )
        .await;
    assert_eq!(response.0, 200);
    assert_eq!(response.1["invalid"], "SYNTHETIC_REVIEW_VERSION_1");
    assert_eq!(parent_step.load(Ordering::SeqCst), 5);
    assert_eq!(child_step.load(Ordering::SeqCst), 6);
    drop(model);
    group.close().await;
}

#[tokio::test]
async fn group_handoff_returns_only_the_current_childs_published_artifacts() {
    actual_child_receipts(false).await;
}

#[tokio::test]
async fn primary_dm_handoff_returns_receipts_without_importing_unrelated_history() {
    actual_child_receipts(true).await;
}

#[tokio::test]
async fn engineer_hands_unpublished_source_to_reviewer_at_its_last_committed_version() {
    use sha2::{Digest, Sha256};

    let mut group = Group::new().await;
    if let Some(node) = std::env::var_os("OPENBOT_NODE") {
        Arc::make_mut(&mut group.f.state.config).node_binary = node.into();
    }
    let implementation = group.ids[1].clone();
    let reviewer = group.ids[2].clone();
    let steps = Arc::new([
        AtomicUsize::new(0),
        AtomicUsize::new(0),
        AtomicUsize::new(0),
    ]);
    let progress = steps.clone();
    let model = Model::new(Arc::new(move |body| {
        let (implementation, reviewer, progress) = (implementation.clone(), reviewer.clone(), progress.clone());
        Box::pin(async move {
            let role = role(&body);
            let step = progress[role].fetch_add(1, Ordering::SeqCst);
            let path = "src/price.ts";
            let sha256 = hex::encode(Sha256::digest(b"export const price = 12;"));
            match (role, step) {
                (0, 0) => call("delegate", json!({"agentId":implementation,"task":"Write the source in the group workspace."})),
                (1, 0) => call("workspace_write", json!({"path":path,"content":"export const price = 10;"})),
                (1, 1) => call("workspace_edit", json!({"path":path,"expectedSha256":last_tool(&body)["sha256"],"oldText":"10","newText":"12"})),
                (1, 2) => call("workspace_write", json!({"path":path,"expectedSha256":"0".repeat(64),"content":"stale overwrite"})),
                (1, 3) => finish("The latest edit is saved. A subsequent stale write was rejected."),
                (0, 1) => {
                    let handoff = last_tool(&body);
                    assert_eq!(handoff["workingFiles"], json!({"items":[{"path":path,"sha256":sha256}],"truncated":false}));
                    assert_eq!(handoff["deliveries"]["items"], json!([]));
                    call("delegate", json!({"agentId":reviewer,"task":format!("Review the saved working file: {}", handoff["workingFiles"]["items"][0])}))
                }
                (2, 0) => {
                    assert!(body["messages"].to_string().contains(&sha256));
                    call("workspace_read", json!({"path":path}))
                }
                (2, 1) => {
                    let read = body["messages"].as_array().unwrap().iter().rev().find(|m| m["role"] == "tool").unwrap();
                    assert!(read["content"].to_string().contains("export const price = 12;"));
                    assert!(read["content"].to_string().contains(&sha256));
                    finish("Reviewed the exact source revision.")
                }
                (0, 2) => {
                    let handoff = last_tool(&body);
                    assert_eq!(handoff["workingFiles"]["items"], json!([]));
                    assert_eq!(handoff["acceptance"], "requires_review");
                    finish("Reviewer confirmed the working version.")
                }
                _ => panic!("Unexpected model request, role {role}, step {step}"),
            }
        })
    })).await;
    group.configure(&model).await;
    group
        .send(
            "Hand the source change from implementation to review.",
            "followUp",
            false,
        )
        .await;
    group.done().await;
    assert_eq!(
        std::array::from_fn::<_, 3, _>(|i| steps[i].load(Ordering::SeqCst)),
        [3, 4, 2]
    );
    drop(model);
    group.close().await;
}
