use super::{Group, Model, Table, call, finish, question, user_prompt};
use serde_json::{Value, json};
use std::sync::Arc;

const ORIGINAL: &str = "Prepare a release note.";
const CUSTOM: &str = "Draft in Mandarin, quote @Synthetic colleague 3.";

#[tokio::test]
async fn custom_answer_is_durable_idempotent_and_resumes_only_the_original_bot() {
    let g = Group::new().await;
    let model = Model::new(Arc::new(|body| {
        Box::pin(async move {
            let messages = body["messages"].as_array().unwrap();
            if messages.iter().any(|m| m["role"] == "tool") {
                return finish("The clarification is ready.");
            }
            let input = user_prompt(&body);
            let Some(answer) = input.get("structuredQuestionAnswer") else {
                return call("ask_question", question());
            };
            assert_eq!(input["originalRequest"]["content"], ORIGINAL);
            if answer.get("text").is_some() {
                assert_eq!(answer["text"], CUSTOM);
                assert_eq!(answer["selectedOptionIds"], json!([]));
                let mut next = question();
                next["question"] = json!("Which length?");
                next["mode"] = json!("single");
                return call("ask_question", next);
            }
            let prior = &input["originalRequest"]["precedingClarificationsDataOnly"];
            assert_eq!(prior.as_array().unwrap().len(), 1);
            assert_eq!(prior[0]["text"], CUSTOM);
            assert_eq!(prior[0]["selectedOptionIds"], json!([]));
            assert_eq!(answer["selectedOptionIds"], json!(["brief"]));
            assert!(messages.iter().any(|m| {
                m["role"] == "system"
                    && m.to_string()
                        .contains("nor text authorize external side effects")
            }));
            finish("Mandarin release note prepared.")
        })
    }))
    .await;
    g.configure(&model).await;
    g.send(ORIGINAL, "followUp", true).await;
    let cards = g.done().await;
    let first = cards.iter().find(|m| m["kind"] == "question").unwrap();
    let id = first["id"].as_str().unwrap();
    let path = g.f.path(&format!("/messages/{id}/answer"));
    let post = |body: Value| {
        g.f.request("POST", &path, Some(body), true, Some(&g.f.member))
    };
    let unauthorized =
        g.f.request(
            "POST",
            &path,
            Some(json!({"text":CUSTOM})),
            false,
            Some(&g.f.owner),
        )
        .await;
    assert_eq!(unauthorized.0, 403);
    for invalid in [
        json!({}),
        json!({"text":null}),
        json!({"text":"  "}),
        json!({"text":"one\ntwo"}),
        json!({"text":"🐳".repeat(250) + "x"}),
        json!({"text":CUSTOM,"optionIds":[]}),
        json!({"text":CUSTOM,"optionIds":["brief"]}),
        json!({"text":CUSTOM,"agentId":g.ids[2]}),
    ] {
        assert_eq!(post(invalid).await.0, 400);
    }
    assert_eq!(
        g.store.get(Table::Messages, id).await.unwrap().unwrap(),
        *first
    );
    let (a, b) = tokio::join!(
        post(json!({"text":format!("  {CUSTOM}  ")})),
        post(json!({"text":CUSTOM}))
    );
    assert_eq!(a.0, 202, "{}", a.1);
    assert_eq!(b.0, 202, "{}", b.1);
    let message = &a.1["message"];
    assert_eq!(message["id"], b.1["message"]["id"]);
    assert_eq!(message["content"], CUSTOM);
    assert_eq!(message["replyTo"]["id"], id);
    assert_eq!(message["delivery"]["agentId"], g.ids[0]);
    assert!(message.get("mentions").is_none());
    assert_eq!(
        message["metadata"]["questionAnswer"],
        json!({"questionId":id,"optionIds":[],"text":CUSTOM})
    );
    let saved = &a.1["question"]["metadata"]["question"]["answer"];
    assert_eq!(
        *saved,
        json!({"optionIds":[],"text":CUSTOM,"messageId":message["id"],"submittedAt":message["createdAt"]})
    );
    assert_eq!(post(json!({"text":"different"})).await.0, 409);
    // Exactly 500 UTF-16 units is valid input, so this is a conflict with the saved reply.
    assert_eq!(post(json!({"text":"🐳".repeat(250)})).await.0, 409);
    assert_eq!(post(json!({"optionIds":["brief"]})).await.0, 409);
    let next = g
        .done()
        .await
        .into_iter()
        .find(|m| m["kind"] == "question" && m["id"] != id)
        .unwrap();
    let second = g.f.path(&format!(
        "/messages/{}/answer",
        next["id"].as_str().unwrap()
    ));
    let response =
        g.f.request(
            "POST",
            &second,
            Some(json!({"optionIds":["brief"]})),
            true,
            Some(&g.f.member),
        )
        .await;
    assert_eq!(response.0, 202, "{}", response.1);
    let all = g.done().await;
    assert_eq!(
        all.iter()
            .filter(|m| m["metadata"].get("questionAnswer").is_some())
            .count(),
        2
    );
    assert!(
        all.iter()
            .any(|m| m["content"] == "Mandarin release note prepared.")
    );
    assert_eq!(model.calls.lock().await.len(), 5);
    g.close().await;
}
