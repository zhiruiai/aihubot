use crate::error::{ApiError, Result};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub(crate) const AVATAR_DETAILS: [&str; 3] =
    ["avatarMaterial", "avatarEyeColor", "avatarBodyColor"];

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

#[derive(sqlx::FromRow)]
pub(super) struct AvatarPreview {
    bot_avatar: Option<String>,
    bot_color: Option<String>,
    bot_material: Option<String>,
    bot_eyes: Option<String>,
    bot_body_color: Option<String>,
}

impl AvatarPreview {
    pub(super) fn into_json(self) -> Option<Value> {
        let mut preview = json!({"avatar": self.bot_avatar?, "color": self.bot_color});
        if let Some(value) = self.bot_material {
            preview["avatarMaterial"] = json!(value);
        }
        if let Some(value) = self.bot_body_color {
            preview["avatarBodyColor"] = json!(value);
        }
        if let Some(value) = self.bot_eyes {
            preview["avatarEyeColor"] = json!(value);
        }
        Some(preview)
    }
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
