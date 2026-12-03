use super::{
    apps_tools::authority, authority::ExecutionAccess, file_delivery, media_transport,
    registry::ActiveRun, tools::ToolContext,
};
use crate::{
    db::State,
    error::{ApiError, Result, only_fields},
    workspace::{WorkspaceStore, model},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::Arc;

const IMAGE_TOOL: &str = "workspace_generate_image";
const VIDEO_TOOL: &str = "workspace_generate_video";

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Image,
    Video,
}

impl Kind {
    pub(super) fn as_str(self) -> &'static str {
        match self {
            Self::Image => "image",
            Self::Video => "video",
        }
    }
}

pub(super) fn kind(tool: &str) -> Option<Kind> {
    match tool {
        IMAGE_TOOL => Some(Kind::Image),
        VIDEO_TOOL => Some(Kind::Video),
        _ => None,
    }
}

pub(super) fn allowed(access: &ExecutionAccess, active: &ActiveRun) -> bool {
    matches!(active.kind, "user" | "delegated")
        && !access.background()
        && access
            .conversation_scope()
            .is_none_or(|id| id == active.conversation_id)
}

pub(super) async fn offer(
    store: &WorkspaceStore,
    access: &ExecutionAccess,
    active: &ActiveRun,
    input: &Value,
    tools: &mut Value,
    system: &mut String,
) -> Result<()> {
    if !allowed(access, active) {
        return Ok(());
    }
    let (image, video) = model::media_enabled(store).await?;
    if super::lunar_lesson::requested(input) {
        tools.as_array_mut().unwrap().retain(|tool| {
            !super::lunar_lesson::alternative_delivery(tool["name"].as_str().unwrap_or_default())
        });
        if image && video {
            tools
                .as_array_mut()
                .unwrap()
                .push(super::lunar_lesson::definition());
            system.push_str("\nFor this lunar phase teaching request, call workspace_generate_lunar_lesson. It generates and checks both assets, corrects them if needed, then attaches the reviewed pair. Describe only measured results from its receipt. Do not publish drafts through another tool.");
        } else {
            system.push_str("\nThis lunar lesson needs both image and video models configured in Model settings before the reviewed pair can be generated. Tell the user which prerequisite is missing instead of publishing draft files.");
        }
        return Ok(());
    }
    for (enabled, name, description) in [
        (
            image,
            IMAGE_TOOL,
            "Generate one original image with the workspace image model and attach the result to the current chat.",
        ),
        (
            video,
            VIDEO_TOOL,
            "Generate one short video with the workspace video model and attach the finished clip to the current chat.",
        ),
    ] {
        if enabled {
            tools.as_array_mut().unwrap().push(json!({
                "name":name,"description":description,
                "parameters":{"type":"object","additionalProperties":false,"properties":{
                    "title":{"type":"string","minLength":1,"maxLength":96,"description":"A short attachment title in the user's language, without a file extension."},
                    "prompt":{"type":"string","minLength":1,"maxLength":8000,"description":"Only the description required to generate this image or clip is sent to the configured model provider. Include necessary facts, sequence and exact labels. Omit personal information and unrelated conversation history."}
                },"required":["title","prompt"]}
            }));
        }
    }
    if image || video {
        system.push_str("\nWhen the user asks to generate an image or video, use the available generation tool for each requested medium. A successful tool result already attached its own file to this conversation. Report actual results separately if one fails.");
    }
    Ok(())
}

pub(super) async fn execute(
    state: &State,
    access: &ExecutionAccess,
    store: &Arc<WorkspaceStore>,
    context: &ToolContext<'_>,
    kind: Kind,
    args: &Value,
) -> Result<Value> {
    if !allowed(access, context.active) {
        return Err(ApiError::new(403, "此任务未授予媒体生成工具。"));
    }
    if super::lunar_lesson::requested(context.input) {
        return Err(ApiError::new(
            409,
            "请用 workspace_generate_lunar_lesson 完成图和短片的审订与交付。",
        ));
    }
    only_fields(args, &["title", "prompt"])?;
    let title = args["title"]
        .as_str()
        .map(str::trim)
        .filter(|s| {
            !s.is_empty()
                && !s.starts_with('.')
                && !s.ends_with('.')
                && s.encode_utf16().count() <= 96
                && !s
                    .chars()
                    .any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
        })
        .ok_or_else(|| ApiError::bad("请提供可用作文件名的媒体标题。"))?;
    let prompt = args["prompt"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 8000)
        .ok_or_else(|| ApiError::bad("生成说明应在 1 到 8000 字之间。"))?;
    let authorize = authority(state, access, store, context);
    authorize().await?;
    let key = json!([
        context.active.run_id,
        context.input["id"],
        kind.as_str(),
        title,
        prompt
    ])
    .to_string();
    let message_id = format!("delivery-{}", hex::encode(Sha256::digest(key)));
    if let Some(receipt) =
        file_delivery::existing(&mut *store.pool.acquire().await?, &message_id).await?
    {
        return Ok(receipt);
    }
    let profile = model::media_profile(store, kind.as_str())
        .await?
        .ok_or_else(|| ApiError::new(409, "请在模型设置中配置此媒体生成模型。"))?;
    let media = media_transport::generate(&profile, kind, prompt, &message_id, &authorize).await?;
    authorize().await?;
    let mut tx = store.begin().await?;
    if let Some(receipt) = file_delivery::existing(&mut tx, &message_id).await? {
        return Ok(receipt);
    }
    let origin = json!({"kind":"workspace_delivery","generator":kind.as_str(),
        "sha256":hex::encode(Sha256::digest(&media.bytes))});
    file_delivery::publish(
        store,
        context,
        authorize,
        tx,
        &message_id,
        &format!("{title}.{}", media.extension),
        media.mime,
        &media.bytes,
        origin,
    )
    .await
}
