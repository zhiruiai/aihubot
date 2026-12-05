use super::{Fixture, post};
use crate::workspace_media_support::raw;
use axum::body::Body;
use serde_json::{Value, json};

async fn publish(f: &Fixture, guest: bool, bot: &Value, color: u8) -> (String, Vec<u8>) {
    let (wid, owner) = if guest {
        (&f.foreign, &f.member)
    } else {
        (&f.workspace, &f.owner)
    };
    let store = f.state.workspace.get(wid, wid).await.unwrap();
    let asset = uuid::Uuid::new_v4().to_string();
    let raster = image::RgbaImage::from_pixel(2, 2, image::Rgba([color, 40, 50, 255]));
    let mut encoded = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(raster)
        .write_to(&mut encoded, image::ImageFormat::WebP)
        .unwrap();
    let bytes = encoded.into_inner();
    sqlx::query("INSERT INTO avatar_assets(id,data,bytes,published) VALUES(?,'{}',?,0)")
        .bind(&asset)
        .bind(&bytes)
        .execute(&store.pool)
        .await
        .unwrap();
    let mut changes = json!({"expectedRevision":bot["configRevision"], "avatarImageId":asset});
    if guest {
        changes["avatarTheme"] = json!("dinosaurs");
        changes["avatarEyeColor"] = json!("#907545");
        changes["avatarMaterial"] = Value::Null;
    }
    let (status, saved) = f
        .request(
            "PATCH",
            &format!(
                "/api/workspaces/{wid}/agents/{}",
                bot["id"].as_str().unwrap()
            ),
            Some(changes),
            guest,
            Some(owner),
        )
        .await;
    assert_eq!(status, 200, "{saved}");
    (asset, bytes)
}

pub(super) async fn check(
    f: &Fixture,
    room: &str,
    host_bot: &Value,
    guest_bot: &Value,
    public_guest: &str,
) {
    let host_id = host_bot["id"].as_str().unwrap();
    let host_url = format!("{room}/bot-avatars/{host_id}");
    let guest_url = format!("{room}/bot-avatars/{public_guest}");
    assert_eq!(
        f.request("GET", &guest_url, None, false, Some(&f.owner))
            .await
            .0,
        404
    );
    let (host_asset, host_bytes) = publish(f, false, host_bot, 70).await;
    let (guest_asset, guest_bytes) = publish(f, true, guest_bot, 190).await;
    for (guest, user) in [(true, &f.member), (false, &f.owner)] {
        let (_, snapshot) = f
            .request("GET", &format!("{room}/shared"), None, guest, Some(user))
            .await;
        let bots = snapshot["agents"].as_array().unwrap();
        let (status, covers) = f
            .request(
                "GET",
                &if guest {
                    "/api/group-memberships".into()
                } else {
                    f.path("/conversations")
                },
                None,
                guest,
                Some(user),
            )
            .await;
        assert_eq!(status, 200);
        let (rows, key) = if guest {
            (&covers["groups"], "conversationId")
        } else {
            (&covers["conversations"], "id")
        };
        let cover = rows
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r[key] == snapshot["conversation"]["id"])
            .unwrap();
        for (id, url, bytes) in [
            (host_id, &host_url, &host_bytes),
            (public_guest, &guest_url, &guest_bytes),
        ] {
            let bot = bots.iter().find(|r| r["id"] == id).unwrap();
            let face = cover["avatarBots"]
                .as_array()
                .unwrap()
                .iter()
                .find(|r| r["id"] == id)
                .unwrap();
            if id == public_guest {
                for member in [face, bot] {
                    assert_eq!(member["avatarTheme"], "dinosaurs");
                    assert_eq!(member["avatarEyeColor"], "#907545");
                    assert!(member.get("avatarMaterial").is_none());
                }
            }
            assert_eq!(face["hasAvatarImage"], true);
            assert_eq!(bot["hasAvatarImage"], true);
            assert_eq!(face["avatarRevision"], bot["avatarRevision"]);
            assert_eq!(bot["avatarRevision"].as_str().unwrap().len(), 16);
            let (status, headers, data) = raw(
                f,
                "GET",
                url,
                "application/json",
                Body::empty(),
                guest,
                Some(user),
            )
            .await;
            assert_eq!(status, 200);
            assert_eq!(headers["content-type"], "image/webp");
            assert_eq!(&data, bytes);
        }
        for secret in [&host_asset, &guest_asset] {
            assert!(!cover.to_string().contains(secret));
            assert!(!snapshot.to_string().contains(secret));
            assert_eq!(
                f.request(
                    "GET",
                    &format!("{room}/bot-avatars/{secret}"),
                    None,
                    guest,
                    Some(user)
                )
                .await
                .0,
                404
            );
        }
    }
    let local = f.bootstrap().await;
    let proxy = local["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == public_guest)
        .unwrap();
    assert_eq!(proxy["hasAvatarImage"], true);
    assert_eq!(proxy["avatarEyeColor"], "#907545");
    assert!(proxy.get("avatarMaterial").is_none());
    assert_eq!(proxy["groupMemberBot"], room.rsplit('/').next().unwrap());
    assert!(!proxy.to_string().contains(&guest_asset));
    let other = post(
        f,
        &f.path("/conversations"),
        json!({"isGroup":true,"agentIds":[host_id],"title":"Different room"}),
        false,
        201,
    )
    .await;
    let other_url = f.path(&format!(
        "/conversations/{}/bot-avatars/{public_guest}",
        other["id"].as_str().unwrap()
    ));
    assert_eq!(
        f.request("GET", &other_url, None, false, Some(&f.owner))
            .await
            .0,
        404
    );
    // Removing the source photo is visible immediately on both clients.
    let source = f.state.workspace.get(&f.foreign, &f.foreign).await.unwrap();
    sqlx::query("UPDATE avatar_assets SET published=0 WHERE id=?")
        .bind(&guest_asset)
        .execute(&source.pool)
        .await
        .unwrap();
    assert_eq!(
        f.request("GET", &guest_url, None, false, Some(&f.owner))
            .await
            .0,
        404
    );
    let (_, snapshot) = f
        .request(
            "GET",
            &format!("{room}/shared"),
            None,
            true,
            Some(&f.member),
        )
        .await;
    let bot = snapshot["agents"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == public_guest)
        .unwrap();
    assert!(bot.get("hasAvatarImage").is_none());
}
