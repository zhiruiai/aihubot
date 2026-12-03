use super::{
    apps_tools::authority,
    authority::ExecutionAccess,
    file_delivery, lunar_review,
    media_generation::{self, Kind},
    media_transport,
    tools::ToolContext,
};
use crate::{
    apps::Authority,
    db::{State, now},
    error::{ApiError, Result, only_fields},
    workspace::{WorkspaceStore, creation_preview, model},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::Arc;

pub(super) const TOOL: &str = "workspace_generate_lunar_lesson";
const SUBJECT: &str = "lunar-phases";

// The reviewer knows this particular observing convention and interval. Do not
// silently substitute its syllabus for a different hemisphere or lunar phase.
pub(super) fn requested(input: &Value) -> bool {
    let text = input["content"].as_str().unwrap_or_default().to_lowercase();
    let has = |terms: &[&str]| terms.iter().any(|s| text.contains(s));
    let quarter = has(&["上弦", "first quarter", "first-quarter"]);
    let full = has(&["满月", "望月", "full moon", "full-moon"]);
    let gibbous = has(&["盈凸", "gibbous"]);
    if (full && !quarter) || (gibbous && !(quarter && full)) {
        return false;
    }
    has(&[
        "月相",
        "上弦",
        "月亮的盈亏",
        "moon phase",
        "lunar phase",
        "first quarter",
        "first-quarter",
    ]) && !has(&[
        "南半球",
        "下弦",
        "朔月",
        "新月",
        "残月",
        "月牙",
        "眉月",
        "峨眉",
        "娥眉",
        "蛾眉",
        "盈凸开始",
        "盈凸月开始",
        "从盈凸",
        "只讲上弦",
        "只讲满月",
        "只讲盈凸",
        "crescent",
        "from waxing gibbous",
        "from a waxing gibbous",
        "starting at waxing gibbous",
        "亏凸",
        "满月到",
        "满月至",
        "满月变",
        "完整周期",
        "全周期",
        "八种",
        "八大",
        "全月相",
        "月食",
        "southern",
        "waning",
        "last quarter",
        "third quarter",
        "new moon",
        "eclipse",
        "entire cycle",
        "full cycle",
        "eight phases",
    ]) && has(&[
        "图",
        "插画",
        "image",
        "diagram",
        "illustration",
        "picture",
        "infographic",
    ]) && has(&[
        "视频",
        "短片",
        "动画",
        "动图",
        "video",
        "animation",
        "clip",
        "movie",
    ]) && has(&[
        "科普", "课", "讲解", "辅导", "教", "学生", "学习", "检查", "核对", "自检", "纠错", "审",
        "teach", "lesson", "class", "check", "review", "educat", "explain",
    ])
}

fn allows_simulation(input: &Value, kind: Kind) -> bool {
    let text = input["content"].as_str().unwrap_or_default().to_lowercase();
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let has = |terms: &[&str]| terms.iter().any(|s| text.contains(s));
    let no_simulation = has(&[
        "不要模拟",
        "不要用模拟",
        "不接受模拟",
        "禁止模拟",
        "禁用模拟",
        "不能用模拟",
        "不使用模拟",
        "不要用科学示意",
        "不要科学示意",
        "只用模型生成",
        "no simulation",
        "no simulated",
        "without simulation",
        "without a simulation",
        "do not simulate",
        "do not use a simulation",
        "don't simulate",
        "model outputs only",
    ]);
    let original_only = match kind {
        Kind::Image => has(&[
            "只要模型原图",
            "只接受模型原图",
            "只接受图片模型",
            "只接受图像模型",
            "只接受由图片模型",
            "仅接受图片模型",
            "必须由图片模型",
            "必须由图像模型",
            "只用图片模型",
            "只要图片模型原图",
            "不要示意图",
            "image model only",
            "original image only",
            "model-generated image only",
            "only the image model",
            "must come from the image model",
        ]),
        Kind::Video => has(&[
            "只接受视频模型",
            "仅接受视频模型",
            "只接受由视频模型",
            "只能用视频模型",
            "必须由视频模型",
            "只要视频模型原片",
            "只用视频模型",
            "只接受模型原片",
            "不要用动画代替",
            "不要动画替代",
            "no animation fallback",
            "model-generated video only",
            "video model only",
            "original video model output only",
            "original model clip only",
            "only the video model",
            "must come from the video model",
        ]),
    };
    !no_simulation && !original_only
}

pub(super) fn alternative_delivery(name: &str) -> bool {
    matches!(
        name,
        "workspace_deliver" | super::website_delivery::TOOL | "delegate"
    )
}

pub(super) fn definition() -> Value {
    json!({"name":TOOL,
        "description":"Make a reviewed northern-hemisphere lunar phase lesson: a first-quarter diagram and a fixed-view waxing sequence ending at full moon. Generate both model drafts privately, measure them, repair scientific errors, verify the exported pixels and publish both finished attachments to this conversation together. Use a single call.",
        "parameters":{"type":"object","properties":{},"additionalProperties":false}})
}

const LAYOUT: &str = "Scientific illustration, dark plain background, four-to-three composition. One complete lunar disc precisely centered; its diameter is two thirds of the image height. Leave generous blank margins. Flat orthographic Earth-based view in the usual northern hemisphere orientation. Quiet, subtle lunar surface texture. No text, labels, diagrams, people, stars, borders or additional bodies.";
fn prompt(kind: Kind) -> String {
    let subject = match kind {
        Kind::Image => {
            "First-quarter Moon, exactly vertical terminator: bright RIGHT HALF and very dark LEFT HALF of the round disk. This is reflection of sunlight on the Moon."
        }
        Kind::Video => {
            "Locked camera, immobile moon disc at constant scale. Show time compressed waxing over approximately a week: begin at exactly HALF lit on the RIGHT, grow continuously through waxing gibbous to a fully illuminated circle. Only the illumination changes. No pan, cuts or occluder."
        }
    };
    format!("{subject} {LAYOUT}")
}

async fn draft(
    store: &WorkspaceStore,
    profile: &Value,
    lesson: &str,
    input: &str,
    kind: Kind,
    authorize: &Authority,
) -> Result<Vec<u8>> {
    let medium = kind.as_str();
    if let Some(bytes) = sqlx::query_scalar::<_, Vec<u8>>(
        "SELECT bytes FROM lunar_lesson_drafts WHERE lesson=? AND medium=?",
    )
    .bind(lesson)
    .bind(medium)
    .fetch_optional(&store.pool)
    .await?
    {
        return Ok(bytes);
    }
    let key = format!("{lesson}-{medium}");
    let media = media_transport::generate(profile, kind, &prompt(kind), &key, authorize).await?;
    authorize().await?;
    let mut tx = store.begin().await?;
    sqlx::query(
        "INSERT INTO lunar_lesson_drafts(lesson,input_id,medium,created,bytes) VALUES(?,?,?,?,?)",
    )
    .bind(lesson)
    .bind(input)
    .bind(medium)
    .bind(now())
    .bind(&media.bytes)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(media.bytes)
}

// Only the bundled keyless trial routes permit an independently verified
// simulation when their actual submission fails. Persist each medium's outcome
// so resuming a lesson does not consume another public quota slot.
async fn model_or_simulation(
    store: &WorkspaceStore,
    profile: &Value,
    lesson: &str,
    input_id: &str,
    kind: Kind,
    input: &Value,
    authorize: &Authority,
) -> Result<Option<Vec<u8>>> {
    if profile["protocol"] != "huggingface-space" {
        return draft(store, profile, lesson, input_id, kind, authorize)
            .await
            .map(Some);
    }
    let fallback = allows_simulation(input, kind);
    let marker = format!("public-{}-failed", kind.as_str());
    if let Some((code, created)) = super::lunar_recovery::failure(store, lesson, &marker).await? {
        if fallback {
            return Ok(None);
        }
        if code == "MEDIA_QUOTA_LIMIT" && now() - created < 60_000 {
            return Err(ApiError::new(429, "公开模型试用额度暂不可用，请稍后继续。")
                .with_code("MEDIA_QUOTA_LIMIT"));
        }
    }
    match draft(store, profile, lesson, input_id, kind, authorize).await {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error)
            if matches!(
                error.code,
                "MEDIA_JOB_FAILED"
                    | "MEDIA_PROVIDER_AUTH"
                    | "MEDIA_INVALID_RESPONSE"
                    | "MEDIA_PROVIDER_UNAVAILABLE"
                    | "MEDIA_QUOTA_LIMIT"
                    | "MEDIA_PROVIDER_ERROR"
                    | "MEDIA_TIMEOUT"
                    | "MEDIA_CONNECTION_FAILED"
                    | "MEDIA_CONNECT_FAILED"
            ) =>
        {
            authorize().await?;
            super::lunar_recovery::marker(store, lesson, input_id, &marker, error.code).await?;
            if fallback { Ok(None) } else { Err(error) }
        }
        Err(error) => Err(error),
    }
}

async fn clean_drafts(store: &WorkspaceStore, current: &str) -> Result<()> {
    // Incomplete requests can resume without buying the already generated asset
    // again. Bound retained failures by both age and count; drafts never enter Files.
    let mut tx = store.begin().await?;
    sqlx::query("CREATE TABLE IF NOT EXISTS lunar_lesson_drafts(lesson TEXT NOT NULL, input_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, medium TEXT NOT NULL, created INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(lesson,medium))")
        .execute(&mut *tx).await?;
    sqlx::query("DELETE FROM lunar_lesson_drafts WHERE created < ? OR lesson IN (SELECT lesson FROM lunar_lesson_drafts WHERE lesson != ? GROUP BY lesson ORDER BY MAX(created) DESC, lesson LIMIT -1 OFFSET 3)")
        .bind(now() - 24 * 60 * 60 * 1000).bind(current).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

fn badge(evidence: &Value, kind: Kind) -> Result<Value> {
    let invalid = || ApiError::new(422, "教学素材缺少复查结果，本次未发送。");
    let outcome = evidence["outcome"]
        .as_str()
        .filter(|s| matches!(*s, "passed" | "repaired"))
        .ok_or_else(invalid)?;
    let mut result = json!({"version":1,"subject":SUBJECT,"outcome":outcome});
    if kind == Kind::Video {
        let count = evidence["sampledFrames"]
            .as_u64()
            .filter(|n| *n == 9)
            .ok_or_else(invalid)?;
        result["sampledFrames"] = json!(count);
    }
    // The codec report was checked against the source actually supplied.
    result["source"] = evidence["source"].clone();
    Ok(result)
}

fn receipt(files: &[Value], review: Value) -> Value {
    let value = json!({"delivered":true,"files":files,"review":review});
    json!({"content":[{"type":"text","text":value.to_string()}],"details":value})
}

pub(super) fn id(conversation: &str, agent: &str, input: &str) -> String {
    hex::encode(Sha256::digest(
        json!([TOOL, conversation, agent, input]).to_string(),
    ))
}

pub(super) async fn execute(
    state: &State,
    access: &ExecutionAccess,
    store: &Arc<WorkspaceStore>,
    context: &ToolContext<'_>,
    args: &Value,
) -> Result<Value> {
    if !media_generation::allowed(access, context.active) || !requested(context.input) {
        return Err(ApiError::new(403, "这项任务没有请求此月相教学图与短片。"));
    }
    only_fields(args, &[])?;
    let authorize = authority(state, access, store, context);
    authorize().await?;
    let _slot = store
        .lunar_lesson_lock
        .try_lock()
        .map_err(|_| ApiError::new(429, "此工作区已有一份教学图和短片正在审订。"))?;
    let input = context.input["id"]
        .as_str()
        .ok_or_else(|| ApiError::bad("缺少原始教学请求。"))?;
    let lesson = id(
        &context.active.conversation_id,
        &context.active.agent_id,
        input,
    );
    let ids = [
        format!("delivery-{lesson}-image"),
        format!("delivery-{lesson}-video"),
    ];
    let mut existing = Vec::new();
    {
        let mut conn = store.pool.acquire().await?;
        for id in &ids {
            if let Some(row) = file_delivery::existing(&mut conn, id).await? {
                existing.push(row["details"].clone());
            }
        }
    }
    if existing.len() == 2 {
        return Ok(receipt(&existing, json!({"previouslyChecked":true})));
    }
    if !existing.is_empty() {
        return Err(ApiError::new(409, "有一份原交付已被移除，本次未重复生成。"));
    }
    let unavailable = || ApiError::new(409, "请先在模型设置中启用图片和视频生成。");
    let image_profile = model::media_profile(store, "image")
        .await?
        .ok_or_else(unavailable)?;
    let video_profile = model::media_profile(store, "video")
        .await?
        .ok_or_else(unavailable)?;
    clean_drafts(store, &lesson).await?;
    let image = model_or_simulation(
        store,
        &image_profile,
        &lesson,
        input,
        Kind::Image,
        context.input,
        &authorize,
    )
    .await?;
    let video = model_or_simulation(
        store,
        &video_profile,
        &lesson,
        input,
        Kind::Video,
        context.input,
        &authorize,
    )
    .await?;
    let language =
        creation_preview::text_language(context.input["content"].as_str().unwrap_or_default());
    let checked = lunar_review::review(state, image, video, language, authorize.clone()).await?;
    let en = language == "en";
    let video_name = match (en, checked.video_mime) {
        (true, "video/mp4") => "From first quarter to full moon.mp4",
        (false, "video/mp4") => "从上弦月到满月.mp4",
        (true, "video/webm") => "From first quarter to full moon.webm",
        (false, "video/webm") => "从上弦月到满月.webm",
        _ => return Err(ApiError::new(422, "无法识别复查后的短片格式。")),
    };
    let image_name = if en {
        "First quarter Moon.png"
    } else {
        "上弦月讲解图.png"
    };
    authorize().await?;
    let mut tx = store.begin().await?;
    let mut staged = Vec::with_capacity(2);
    for (kind, id, name, mime, bytes) in [
        (
            Kind::Image,
            &ids[0],
            image_name,
            "image/png",
            &checked.image,
        ),
        (
            Kind::Video,
            &ids[1],
            video_name,
            checked.video_mime,
            &checked.video,
        ),
    ] {
        let media_review = badge(&checked.report[kind.as_str()], kind)?;
        let origin = json!({"kind":"workspace_delivery","generator":kind.as_str(),"mediaReview":media_review,"sha256":hex::encode(Sha256::digest(bytes))});
        staged.push(
            file_delivery::stage(store, context, &mut tx, id, name, mime, bytes, origin).await?,
        );
    }
    sqlx::query("DELETE FROM lunar_lesson_drafts WHERE lesson=?")
        .bind(&lesson)
        .execute(&mut *tx)
        .await?;
    authorize().await?;
    tx.commit().await?;
    let mut files = Vec::with_capacity(2);
    for (message, guard) in staged {
        guard.commit();
        files.push(file_delivery::result(&message)["details"].clone());
        store.emit("message", message);
    }
    store.emit("update", json!({}));
    Ok(receipt(&files, checked.report))
}

#[cfg(test)]
#[path = "../../tests/unit/agent/lunar_lesson.rs"]
mod tests;
