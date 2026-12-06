use crate::error::{ApiError, Result};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub(crate) const AVATAR_DETAILS: [&str; 4] = [
    "avatarMaterial",
    "avatarEyeColor",
    "avatarBodyColor",
    "avatarTheme",
];

pub(crate) fn valid_avatar_color(value: &str) -> bool {
    value.len() == 7 && value.starts_with('#') && value[1..].bytes().all(|c| c.is_ascii_hexdigit())
}

pub(crate) fn valid_avatar_material(material: &str) -> bool {
    matches!(
        material,
        "matte"
            | "gloss"
            | "glass"
            | "metal"
            | "ceramic"
            | "pearl"
            | "chrome"
            | "crystal"
            | "enamel"
            | "obsidian"
            | "satin"
            | "holographic"
    )
}

pub(crate) fn copy_avatar_details(source: &Value, target: &mut Value) {
    for field in AVATAR_DETAILS {
        if let Some(value) = source.get(field) {
            target[field] = value.clone();
        }
    }
}

// A room alias keeps its own identity and authority. Only the live public
// appearance of the owner's Bot follows it, including a return to defaults.
pub(super) fn refresh_room_appearance(source: &Value, target: &mut Value) {
    let fields = target.as_object_mut().expect("Bot projection is an object");
    for key in ["avatar", "color"].into_iter().chain(AVATAR_DETAILS) {
        if let Some(value) = source.get(key).filter(|v| !v.is_null()) {
            fields.insert(key.to_owned(), value.clone());
        } else {
            fields.remove(key);
        }
    }
}

// Both sidebar endpoints bind this projection to the conversation row named c.
// Keep member order stable, and expose only the Bot appearance used on group covers.
// Count membership separately from artwork: retired IDs and duplicates do not add seats.
pub(super) const COVER_BOT_COUNT: &str = "(SELECT COUNT(DISTINCT a.id)
    FROM json_each(c.data,'$.agentIds') member JOIN agents a ON a.id=member.value
    WHERE json_type(a.data,'$.groupMemberBot') IS NULL)";

pub(super) const COVER_BOTS: &str = "(SELECT json_group_array(json(face)) FROM (
    SELECT json_patch(
        json_object('avatar', json_extract(a.data,'$.avatar'), 'color', json_extract(a.data,'$.color')),
        json_object('avatarTheme', json_extract(a.data,'$.avatarTheme'),
                    'avatarMaterial', json_extract(a.data,'$.avatarMaterial'),
                    'avatarBodyColor', json_extract(a.data,'$.avatarBodyColor'),
                    'avatarEyeColor', json_extract(a.data,'$.avatarEyeColor'),
                    '_bot', a.id, '_image', image.id, '_shared',json_type(a.data,'$.sharedBot'),
                    '_proxy', json_extract(a.data,'$.groupMemberBot'),
                    '_owner', json_extract(a.data,'$.ownerUserId'))
    ) AS face
    FROM json_each(c.data,'$.agentIds') member JOIN agents a ON a.id=member.value
    LEFT JOIN avatar_assets image ON image.id=json_extract(a.data,'$.avatarImageId') AND image.published=1
    WHERE json_type(a.data,'$.avatar')='text'
    ORDER BY member.key LIMIT 9
))";

pub(super) async fn cover_bots(
    state: &crate::db::State,
    store: &super::WorkspaceStore,
    cid: &str,
    encoded: &str,
    viewer: Option<&str>,
) -> Result<Vec<Value>> {
    let faces: Vec<Value> =
        serde_json::from_str(encoded).map_err(|_| ApiError::new(409, "工作空间数据格式无效。"))?;
    let mut result = Vec::with_capacity(faces.len());
    for mut face in faces {
        let fields = face
            .as_object_mut()
            .ok_or_else(|| ApiError::new(409, "头像资料无效。"))?;
        let id = fields.remove("_bot").unwrap_or_default();
        let image = fields.remove("_image").unwrap_or_default();
        let proxy = fields.remove("_proxy");
        let owner = fields.remove("_owner");
        let shared = fields.remove("_shared").is_some();
        if let (Some(id), Some(viewer)) = (id.as_str(), viewer) {
            if let Some(conversation) = proxy {
                let bot = json!({"id":id,"groupMemberBot":conversation,"ownerUserId":owner});
                let (source, bot) =
                    match super::collaboration::member_bots::active_source(state, store, cid, &bot)
                        .await
                    {
                        Ok(source) => source,
                        Err(error) if error.code == "GROUP_BOT_UNAVAILABLE" => continue,
                        Err(error) => return Err(error),
                    };
                refresh_room_appearance(&bot, &mut face);
                if let Some(asset) = super::avatars::published_id(&source, &bot).await? {
                    super::avatars::project_room_image(&mut face, cid, id, &asset);
                }
            } else if shared {
                if let Some(asset) =
                    super::avatars::shared_image_id(state, store, viewer, id).await?
                {
                    super::avatars::project_room_image(&mut face, cid, id, &asset);
                }
            } else if let Some(asset) = image.as_str() {
                super::avatars::project_room_image(&mut face, cid, id, asset);
            }
        }
        result.push(face);
    }
    Ok(result)
}

pub fn project_revision(agent: &mut Value) {
    if agent["configRevision"]
        .as_str()
        .is_some_and(|v| uuid::Uuid::parse_str(v).is_ok())
    {
        return;
    }
    let mut fields = vec![agent["id"].clone()];
    for field in [
        "name",
        "role",
        "description",
        "instructions",
        "color",
        "avatar",
    ] {
        fields.push(agent[field].clone());
    }
    if agent["avatarImageId"]
        .as_str()
        .is_some_and(|v| !v.is_empty())
    {
        fields.push(agent["avatarImageId"].clone());
    }
    if let Some(profile) = agent["modelProfileId"].as_str() {
        fields.push(json!(profile));
    }
    fields.extend(
        AVATAR_DETAILS
            .iter()
            .filter_map(|key| agent[*key].as_str().map(|value| json!([key, value]))),
    );
    let digest = hex::encode(Sha256::digest(
        serde_json::to_vec(&fields).unwrap_or_default(),
    ));
    agent["configRevision"] = json!(format!(
        "{}-{}-{}-{}-{}",
        &digest[..8],
        &digest[8..12],
        &digest[12..16],
        &digest[16..20],
        &digest[20..32]
    ));
}
pub fn validate(body: &Value, partial: bool) -> Result<Value> {
    crate::error::only_fields(
        body,
        &[
            "name",
            "role",
            "description",
            "instructions",
            "color",
            "avatar",
            "avatarTheme",
            "avatarMaterial",
            "avatarBodyColor",
            "avatarEyeColor",
            "avatarImageId",
            "modelProfileId",
        ],
    )?;
    let mut result = if partial {
        json!({})
    } else {
        json!({"role":"工作搭档","description":"","instructions":"用中文帮助用户完成工作，以实际执行结果为依据。","avatar":"orb","color":"#8b5cf6"})
    };
    for (key, max, empty) in [
        ("name", 40, false),
        ("role", 80, false),
        ("description", 1000, true),
        ("instructions", 16000, true),
    ] {
        if let Some(value) = body.get(key) {
            let value = value
                .as_str()
                .ok_or_else(|| ApiError::bad("Bot资料必须是文本。"))?;
            if value.encode_utf16().count() > max
                || value.contains('\0')
                || (!empty && value.trim().is_empty())
            {
                return Err(ApiError::bad("Bot资料为空或过长。"));
            }
            result[key] = json!(value.trim());
        } else if key == "name" && !partial {
            return Err(ApiError::bad("请填写Bot名字。"));
        }
    }
    for key in ["color", "avatarBodyColor", "avatarEyeColor"] {
        let Some(value) = body.get(key) else { continue };
        if key != "color" && value.is_null() {
            result[key] = Value::Null;
            continue;
        }
        let color = value
            .as_str()
            .filter(|value| valid_avatar_color(value))
            .ok_or_else(|| ApiError::bad("头像颜色无效。"))?;
        result[key] = json!(color.to_ascii_lowercase());
    }
    if let Some(theme) = body.get("avatarTheme") {
        if !theme.is_null() && !theme.as_str().is_some_and(super::avatar_catalog::has_theme) {
            return Err(ApiError::bad("头像主题无效。").with_code("AVATAR_THEME_INVALID"));
        }
        result["avatarTheme"] = theme.clone();
    }
    if let Some(material) = body.get("avatarMaterial") {
        if !material.is_null() && !material.as_str().is_some_and(valid_avatar_material) {
            return Err(ApiError::bad("头像材质无效。"));
        }
        result["avatarMaterial"] = material.clone();
    }
    if let Some(avatar) = body.get("avatar") {
        let avatar = avatar
            .as_str()
            .filter(|v| ["orb", "drop", "leaf", "spark", "gem", "arch"].contains(v))
            .ok_or_else(|| ApiError::bad("头像形象无效。"))?;
        result["avatar"] = json!(avatar);
    }
    if let Some(image) = body.get("avatarImageId") {
        if !image.is_null()
            && !image
                .as_str()
                .is_some_and(|v| uuid::Uuid::parse_str(v).is_ok())
        {
            return Err(ApiError::bad("头像标识无效。"));
        }
        result["avatarImageId"] = image.clone();
    }
    if let Some(profile) = body.get("modelProfileId") {
        if !profile.is_null()
            && !profile
                .as_str()
                .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok())
        {
            return Err(ApiError::bad("模型配置标识无效。"));
        }
        result["modelProfileId"] = profile.clone();
    }
    Ok(result)
}
