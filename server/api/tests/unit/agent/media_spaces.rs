use super::*;

#[test]
fn named_api_events_isolate_the_terminal_payload() {
    let events = b"event: heartbeat\r\ndata: null\r\n\r\nevent: complete\r\ndata: [42]\r\n\r\n";
    assert_eq!(completed(events).unwrap(), json!([42]));
    assert!(completed(b"event: error\ndata: null\n\n").is_err());
    assert!(completed(b"event: heartbeat\ndata: null\n\n").is_err());
}

#[test]
fn each_demo_accepts_only_its_own_file_data() {
    let image = Demo::for_kind(Kind::Image);
    let video = Demo::for_kind(Kind::Video);
    let url = format!(
        "{}/gradio_api/file=/tmp/gradio/123/example.png",
        image.origin
    );
    assert!(image.file(&json!([[{"image":{"url":url}}]])).is_ok());
    assert!(video.file(&json!([{"video":{"url":url}}])).is_err());
    assert!(
        image
            .file(&json!([[{"image":{"url":format!("{}/config",image.origin)}}]]))
            .is_err()
    );
}
