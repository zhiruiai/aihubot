use crate::workspace_support::Fixture;
use serde_json::{Value, json};

pub(super) async fn check_voice_call(app: &Fixture, direct: &str, group: &str) {
    let id = uuid::Uuid::new_v4().to_string();
    let offer = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
    let answer = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n";
    let payload = json!({"id": id, "offer": offer});
    let start = format!("{direct}/human-voice-calls");
    let inbox = "/api/communications/voice-calls";
    let exact = format!("{inbox}?id={id}");
    let accept = format!("{inbox}/{id}/answer");
    let finish = format!("{inbox}/{id}/end");

    assert_eq!(
        app.request(
            "POST",
            &format!("{group}/human-voice-calls"),
            Some(payload.clone()),
            false,
            Some(&app.owner)
        )
        .await
        .0,
        404
    );
    let (status, outgoing) = app
        .request(
            "POST",
            &start,
            Some(payload.clone()),
            false,
            Some(&app.owner),
        )
        .await;
    assert_eq!(status, 200, "{outgoing}");
    assert_eq!(outgoing["call"]["status"], "ringing");
    assert_eq!(outgoing["call"]["calleeId"], app.member);
    assert_eq!(
        app.request("POST", &start, Some(payload), false, Some(&app.owner))
            .await
            .1,
        outgoing
    );
    let (status, incoming) = app
        .request("GET", inbox, None, true, Some(&app.member))
        .await;
    assert_eq!(status, 200, "{incoming}");
    assert_eq!(incoming["call"], outgoing["call"]);
    assert_eq!(
        app.request(
            "POST",
            &start,
            Some(json!({"id": uuid::Uuid::new_v4().to_string(), "offer": offer})),
            true,
            Some(&app.member)
        )
        .await
        .0,
        409
    );
    assert_eq!(
        app.request(
            "POST",
            &accept,
            Some(json!({"answer": answer})),
            false,
            Some(&app.owner)
        )
        .await
        .0,
        404
    );
    let (status, connected) = app
        .request(
            "POST",
            &accept,
            Some(json!({"answer": answer})),
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(status, 200, "{connected}");
    assert_eq!(connected["call"]["status"], "connected");
    assert_eq!(
        app.request("GET", &exact, None, false, Some(&app.owner))
            .await
            .1["call"]["answer"],
        answer
    );
    let (status, ended) = app
        .request("POST", &finish, Some(json!({})), false, Some(&app.owner))
        .await;
    assert_eq!(status, 200, "{ended}");
    assert_eq!(ended["call"]["status"], "ended");
    assert_eq!(
        app.request("GET", inbox, None, true, Some(&app.member))
            .await
            .1["call"],
        Value::Null
    );
    let (_, snapshot) = app
        .request(
            "GET",
            &format!("{direct}/shared"),
            None,
            true,
            Some(&app.member),
        )
        .await;
    assert_eq!(snapshot["voiceCalls"], json!([ended["call"]]));
    assert!(snapshot["voiceCalls"][0].get("offer").is_none());
    assert!(snapshot["voiceCalls"][0].get("answer").is_none());
}
