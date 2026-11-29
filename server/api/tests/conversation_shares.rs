mod workspace_media_support;
mod workspace_support;

use axum::body::Body;
use base64::{Engine, engine::general_purpose::STANDARD};
use openbot_backend::workspace::{Table, WorkspaceStore};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use workspace_media_support::raw;
use workspace_support::Fixture;

async fn group(f: &Fixture, workspace: &str, title: &str) -> String {
    let id = uuid::Uuid::new_v4().to_string();
    f.state
        .workspace
        .get(workspace, workspace)
        .await
        .unwrap()
        .put(
            Table::Conversations,
            &json!({"id":id,"title":title,"agentIds":[],"isGroup":true,"unread":0}),
        )
        .await
        .unwrap();
    id
}

async fn attachment(f: &Fixture, source: &str, bytes: &[u8]) -> Value {
    let (status, data) = f
        .request(
            "POST",
            source,
            Some(json!({"name":"采购单.csv","type":"text/csv","content":STANDARD.encode(bytes)})),
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 201, "{data}");
    assert_eq!(data["sha256"], hex::encode(Sha256::digest(bytes)));
    data["id"].clone()
}

#[tokio::test]
async fn shared_attachment_is_version_exact_and_download_requires_target_membership() {
    let f = Fixture::new().await;
    let source = group(&f, &f.workspace, "采购讨论").await;
    let destination = group(&f, &f.foreign, "仓库").await;
    let other = group(&f, &f.foreign, "仅管理人员").await;
    let origin = f.path(&format!("/conversations/{source}"));
    let target = format!("/api/workspaces/{}/conversations/{destination}", f.foreign);
    let first_version = "SKU,交期\nG-1,周二".as_bytes();
    let second_version = "SKU,交期\nG-1,周三".as_bytes();
    let v1 = attachment(&f, &format!("{origin}/files"), first_version).await;
    let v2 = attachment(&f, &format!("{origin}/files"), second_version).await;
    assert_ne!(v1, v2);

    let (status, choices) = f
        .request(
            "GET",
            &format!("{origin}/share-targets"),
            None,
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 200, "{choices}");
    assert!(
        choices["targets"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v["conversationId"] == destination)
    );
    assert!(
        !choices["targets"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v["conversationId"] == source)
    );

    let share_path = format!("{origin}/shares");
    let request = json!({
        "kind":"file", "id":v2, "targetWorkspaceId":f.foreign,
        "targetConversationId":destination, "requestId":uuid::Uuid::new_v4().to_string(),
    });
    assert_eq!(
        f.request(
            "POST",
            &share_path,
            Some(request.clone()),
            false,
            Some(&f.owner)
        )
        .await
        .0,
        403
    );
    let (status, share) = f
        .request(
            "POST",
            &share_path,
            Some(request.clone()),
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 201, "{share}");
    assert_eq!(share["metadata"]["name"], "采购单.csv");
    assert_eq!(
        share["metadata"]["sha256"],
        hex::encode(Sha256::digest(second_version))
    );
    assert_eq!(
        share["metadata"]["sharedDelivery"]["sourceName"],
        "采购单.csv"
    );
    let replay = f
        .request("POST", &share_path, Some(request), true, Some(&f.member))
        .await;
    assert_eq!(replay, (200, share.clone()));
    let file_id = share["metadata"]["fileId"].as_str().unwrap();
    let download = format!("{target}/files/{file_id}/download");
    let wrong_chat = format!(
        "/api/workspaces/{}/conversations/{other}/files/{file_id}/download",
        f.foreign
    );
    assert_eq!(
        f.request("GET", &download, None, false, Some(&f.owner))
            .await
            .0,
        403
    );
    assert_eq!(
        f.request("GET", &wrong_chat, None, true, Some(&f.member))
            .await
            .0,
        404
    );
    assert_eq!(
        f.request(
            "GET",
            &format!("{target}/files/{}/download", v2.as_str().unwrap()),
            None,
            true,
            Some(&f.member)
        )
        .await
        .0,
        404
    );

    sqlx::query("INSERT INTO collaboration_groups(workspace_id,conversation_id,created_by,created_at) VALUES(?,?,?,1)")
        .bind(&f.foreign).bind(&destination).bind(&f.member).execute(&f.db).await.unwrap();
    sqlx::query("INSERT INTO collaboration_people(workspace_id,conversation_id,user_id,joined_at) VALUES(?,?,?,1)")
        .bind(&f.foreign).bind(&destination).bind(&f.owner).execute(&f.db).await.unwrap();
    let (status, headers, body) = raw(
        &f,
        "GET",
        &download,
        "application/json",
        Body::empty(),
        false,
        None,
    )
    .await;
    assert_eq!(status, 200, "{}", String::from_utf8_lossy(&body));
    assert_eq!(body, second_version);
    assert!(
        headers["content-disposition"]
            .to_str()
            .unwrap()
            .contains("%E9%87%87%E8%B4%AD%E5%8D%95.csv")
    );
    let guest_upload =
        json!({"name":"收货备注.txt","type":"text/plain","content":STANDARD.encode("请提前联系")});
    let mut wrong_scope = guest_upload.clone();
    wrong_scope["conversationId"] = json!(other);
    let scoped_upload = format!("{target}/files");
    assert_eq!(
        f.request(
            "POST",
            &scoped_upload,
            Some(wrong_scope),
            false,
            Some(&f.owner)
        )
        .await
        .0,
        400
    );
    let (status, guest_file) = f
        .request(
            "POST",
            &scoped_upload,
            Some(guest_upload),
            false,
            Some(&f.owner),
        )
        .await;
    assert_eq!(status, 201, "{guest_file}");
    assert_eq!(guest_file["conversationId"], destination);
    assert_eq!(
        f.request(
            "GET",
            &format!("/api/workspaces/{}/files/{file_id}/download", f.foreign),
            None,
            false,
            None
        )
        .await
        .0,
        403
    );
    let original = f.path(&format!("/files/{}", v2.as_str().unwrap()));
    assert_eq!(
        f.request("DELETE", &original, None, true, Some(&f.member))
            .await
            .0,
        200
    );
    assert_eq!(
        raw(
            &f,
            "GET",
            &download,
            "application/json",
            Body::empty(),
            false,
            None
        )
        .await
        .2,
        second_version
    );

    sqlx::query(
        "DELETE FROM collaboration_people WHERE workspace_id=? AND conversation_id=? AND user_id=?",
    )
    .bind(&f.foreign)
    .bind(&destination)
    .bind(&f.owner)
    .execute(&f.db)
    .await
    .unwrap();
    assert_eq!(f.request("GET", &download, None, false, None).await.0, 403);
    f.close().await;
}

#[tokio::test]
async fn guest_cannot_download_or_forward_changed_or_reassigned_attachments() {
    let f = Fixture::new().await;
    let source_chat = group(&f, &f.foreign, "Source").await;
    let other_chat = group(&f, &f.foreign, "Other").await;
    let target_chat = group(&f, &f.workspace, "Target").await;
    let source = format!("/api/workspaces/{}/conversations/{source_chat}", f.foreign);
    let original = b"SKU,units\nA,10\n";
    let changed = b"SKU,units\nA,30\n";
    let file_id = attachment(&f, &format!("{source}/files"), original).await;
    invite_owner_as_guest(&f, &source).await;
    let store = f
        .state
        .workspace
        .get(&f.foreign, &f.foreign)
        .await
        .unwrap();
    let mut file = store
        .get(Table::Files, file_id.as_str().unwrap())
        .await
        .unwrap()
        .unwrap();
    let path = store
        .directory
        .join("workspace")
        .join(file["name"].as_str().unwrap());

    let download = format!("{source}/files/{}/download", file_id.as_str().unwrap());
    let (status, _, bytes) = raw(
        &f,
        "GET",
        &download,
        "application/json",
        Body::empty(),
        false,
        Some(&f.owner),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(bytes, original);

    let request = json!({
        "kind":"file","id":file_id,"targetWorkspaceId":f.workspace,"targetConversationId":target_chat,
    });
    std::fs::write(&path, changed).unwrap();
    let forward = format!("{source}/shares");
    assert_blocked_attachment(&f, &download, &forward, &request, 409).await;

    std::fs::write(&path, original).unwrap();
    file["conversationId"] = json!(other_chat);
    store.put(Table::Files, &file).await.unwrap();
    assert_blocked_attachment(&f, &download, &forward, &request, 404).await;
    f.close().await;
}

async fn assert_blocked_attachment(
    f: &Fixture,
    download: &str,
    forward: &str,
    request: &Value,
    expected: u16,
) {
    let (status, headers, _) = raw(
        f,
        "GET",
        download,
        "application/json",
        Body::empty(),
        false,
        Some(&f.owner),
    )
    .await;
    assert_eq!(status, expected);
    assert!(!headers.contains_key("content-disposition"));
    let (status, response) = f
        .request("POST", forward, Some(request.clone()), false, Some(&f.owner))
        .await;
    assert_eq!(status, expected, "{response}");
}

async fn deliver_website(store: &WorkspaceStore, chat: &str, id: &str, body: &str) {
    let metadata = json!({
        "id":id,"projectKey":"a".repeat(64),"title":"Storefront","entry":"index.html",
        "fileCount":1,"totalBytes":body.len(),
    });
    let mut manifest = metadata.clone();
    manifest["files"] = json!([{
        "path":"index.html","mime":"text/html","size":body.len(),
        "sha256":hex::encode(Sha256::digest(body.as_bytes())),
    }]);
    sqlx::query("INSERT INTO website_projects(id,manifest) VALUES(?,?)")
        .bind(id)
        .bind(manifest.to_string())
        .execute(&store.pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO website_project_files(project_id,path,bytes) VALUES(?,'index.html',?)")
        .bind(id)
        .bind(body.as_bytes())
        .execute(&store.pool)
        .await
        .unwrap();
    store
        .put(
            Table::Messages,
            &json!({
                "id":uuid::Uuid::new_v4().to_string(),"conversationId":chat,"role":"assistant",
                "kind":"website_project","content":"Storefront","metadata":{"websiteProject":metadata},
            }),
        )
        .await
        .unwrap();
}

#[tokio::test]
async fn invited_group_member_downloads_and_forwards_only_the_delivered_website_version() {
    let f = Fixture::new().await;
    let source_chat = group(&f, &f.foreign, "Website review").await;
    let other_chat = group(&f, &f.foreign, "Unrelated website").await;
    let target_chat = group(&f, &f.workspace, "Archive").await;
    let store = f.state.workspace.get(&f.foreign, &f.foreign).await.unwrap();
    let old = "b".repeat(64);
    let latest = "c".repeat(64);
    let unrelated = "d".repeat(64);
    deliver_website(&store, &source_chat, &old, "<h1>Original v1</h1>").await;
    deliver_website(&store, &source_chat, &latest, "<h1>Revised v2</h1>").await;
    deliver_website(&store, &other_chat, &unrelated, "<h1>Unrelated</h1>").await;

    let source = format!("/api/workspaces/{}/conversations/{source_chat}", f.foreign);
    let old_download = format!("{source}/website-projects/{old}/download");
    let (status, _) = f
        .request("GET", &old_download, None, false, Some(&f.owner))
        .await;
    assert_eq!(status, 403);
    invite_owner_as_guest(&f, &source).await;

    let (status, headers, original) = raw(
        &f,
        "GET",
        &old_download,
        "application/json",
        Body::empty(),
        false,
        Some(&f.owner),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "application/zip");
    let new_download = format!("{source}/website-projects/{latest}/download");
    let (status, _, revised) = raw(
        &f,
        "GET",
        &new_download,
        "application/json",
        Body::empty(),
        false,
        Some(&f.owner),
    )
    .await;
    assert_eq!(status, 200);
    assert_ne!(original, revised);
    let wrong_download = format!("{source}/website-projects/{unrelated}/download");
    assert_eq!(
        f.request("GET", &wrong_download, None, false, Some(&f.owner))
            .await
            .0,
        404
    );

    let share = |id: &str| {
        json!({
            "kind":"website","id":id,"targetWorkspaceId":f.workspace,"targetConversationId":target_chat,
        })
    };
    let forward = format!("{source}/shares");
    assert_eq!(
        f.request(
            "POST",
            &forward,
            Some(share(&unrelated)),
            false,
            Some(&f.owner),
        )
        .await
        .0,
        404
    );
    let (status, receipt) = f
        .request("POST", &forward, Some(share(&old)), false, Some(&f.owner))
        .await;
    assert_eq!(status, 201, "{receipt}");
    assert_eq!(
        receipt["metadata"]["name"],
        format!("website-{}.zip", &old[..12])
    );
    assert_eq!(
        receipt["metadata"]["sha256"],
        hex::encode(Sha256::digest(&original))
    );
    assert_eq!(receipt["metadata"]["sharedDelivery"]["sourceName"], "Storefront");

    sqlx::query("DELETE FROM website_projects WHERE id=?")
        .bind(&old)
        .execute(&store.pool)
        .await
        .unwrap();
    let id = receipt["metadata"]["fileId"].as_str().unwrap();
    let target = f.path(&format!("/conversations/{target_chat}/files/{id}/download"));
    let (status, headers, archived) = raw(
        &f,
        "GET",
        &target,
        "application/json",
        Body::empty(),
        true,
        Some(&f.member),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "application/zip");
    assert_eq!(archived, original);
    f.close().await;
}

async fn invite_owner_as_guest(f: &Fixture, source: &str) {
    let (status, invite) = f
        .request(
            "POST",
            &format!("{source}/people/invitations"),
            Some(json!({"recipientUserId":f.owner})),
            true,
            Some(&f.member),
        )
        .await;
    assert_eq!(status, 201, "{invite}");
    let accept = format!("/api/group-invitations/{}", invite["token"].as_str().unwrap());
    let (status, membership) = f
        .request("POST", &accept, Some(json!({})), false, Some(&f.owner))
        .await;
    assert_eq!(status, 200, "{membership}");
}
