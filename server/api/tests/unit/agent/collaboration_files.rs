use super::*;
use crate::workspace::Table;

#[tokio::test]
async fn forwarded_attachment_uses_public_name_and_checks_receipt_and_registry_conversation() {
    let directory = tempfile::tempdir().unwrap();
    let store = WorkspaceStore::open(directory.path()).await.unwrap();
    let location = "workspace/.openbot-shares/copied-file";
    std::fs::create_dir_all(directory.path().join("workspace/.openbot-shares")).unwrap();
    let bytes = "SKU,交期\nA-1,周三".as_bytes();
    std::fs::write(directory.path().join(location), bytes).unwrap();
    store
        .put(Table::Files, &json!({
            "id": "copied-file","name": ".openbot-shares/copied-file", "downloadName": "采购单.csv",
            "conversationId": "warehouse", "source": {"kind":"conversation_share"},
        }))
        .await
        .unwrap();
    for conversation in ["warehouse", "unrelated"] {
        store
            .put(Table::Messages, &json!({
                "id": conversation, "conversationId": conversation, "kind": "file", "role": "user",
                "metadata": {"fileId": "copied-file", "sha256": hex::encode(Sha256::digest(bytes))},
            }))
            .await
            .unwrap();
    }
    let (name, file) = read_attachment(&store, "warehouse", "copied-file")
        .await
        .unwrap();
    assert_eq!(name, "采购单.csv");
    assert_eq!(file, bytes);
    for conversation in ["unrelated", "missing-receipt"] {
        let error = read_attachment(&store, conversation, "copied-file")
            .await
            .unwrap_err();
        assert_eq!(error.status.as_u16(), 404);
    }
    std::fs::write(directory.path().join(location), b"replaced").unwrap();
    assert_eq!(
        read_attachment(&store, "warehouse", "copied-file")
            .await
            .unwrap_err()
            .status
            .as_u16(),
        409
    );
    store.close().await;
}
