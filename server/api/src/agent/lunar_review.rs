use super::{
    media_generation::Kind,
    media_transport::{self, FILE_LIMIT},
};
use crate::{
    apps::Authority,
    config::Config,
    db::State,
    error::{ApiError, Result},
    workers,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::{Child, Command},
    sync::{Semaphore, oneshot},
};

static REVIEW_SLOTS: Semaphore = Semaphore::const_new(2);
const STDOUT_LIMIT: usize = 2 * ((FILE_LIMIT + 2) / 3 * 4) + 64 * 1024;

pub(super) struct Reviewed {
    pub image: Vec<u8>,
    pub video: Vec<u8>,
    pub video_mime: &'static str,
    pub report: Value,
}

fn failed() -> ApiError {
    ApiError::new(422, "未能验证教学图或短片，草稿没有发布。").with_code("LUNAR_REVIEW_FAILED")
}

fn command(config: &Config, temp: &Path) -> Result<Command> {
    let mut cmd = if let Some(path) = std::env::var_os("OPENBOT_MEDIA_DESKTOP") {
        let path = PathBuf::from(path);
        if !path.is_absolute() || !path.is_file() {
            return Err(failed());
        }
        let mut cmd = Command::new(path);
        cmd.arg("--aihubot-review-moon").arg(format!(
            "--user-data-dir={}",
            temp.join("profile").display()
        ));
        cmd
    } else {
        workers::command(
            config,
            workers::Worker::LunarReview,
            &["--max-old-space-size=256"],
        )?
    };
    cmd.env_clear().env("LANG", "en_US.UTF-8");
    for name in [
        "PATH",
        "DISPLAY",
        "WAYLAND_DISPLAY",
        "XDG_RUNTIME_DIR",
        "XAUTHORITY",
        "SystemRoot",
        "OPENBOT_BROWSER_EXECUTABLE",
    ] {
        if let Some(value) = std::env::var_os(name) {
            cmd.env(name, value);
        }
    }
    for name in [
        "TMPDIR",
        "TMP",
        "TEMP",
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
    ] {
        cmd.env(name, temp);
    }
    #[cfg(unix)]
    cmd.process_group(0);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    Ok(cmd)
}

async fn stop(child: &mut Child) {
    if child.try_wait().ok().flatten().is_some() {
        return;
    }
    if let Some(pid) = child.id() {
        #[cfg(unix)]
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
        #[cfg(windows)]
        if let Some(root) = std::env::var_os("SystemRoot") {
            let mut taskkill = Command::new(PathBuf::from(root).join("System32/taskkill.exe"));
            taskkill
                .args(["/T", "/F", "/PID", &pid.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .kill_on_drop(true);
            let _ = tokio::time::timeout(Duration::from_secs(3), taskkill.status()).await;
        }
    }
    let _ = child.start_kill();
    let _ = child.wait().await;
}

async fn run(child: &mut Child, input: Vec<u8>) -> Result<Vec<u8>> {
    let mut stdin = child.stdin.take().ok_or_else(failed)?;
    let stdout = child.stdout.take().ok_or_else(failed)?;
    let write = async move {
        stdin.write_all(&input).await?;
        stdin.shutdown().await
    };
    let read = async move {
        let mut out = Vec::new();
        stdout
            .take(STDOUT_LIMIT as u64 + 1)
            .read_to_end(&mut out)
            .await?;
        if out.len() > STDOUT_LIMIT {
            return Err(std::io::Error::other("review output too large"));
        }
        Ok(out)
    };
    let (_, output) = tokio::try_join!(write, read).map_err(|_| failed())?;
    let status = child.wait().await.map_err(|_| failed())?;
    if !status.success() {
        return Err(failed());
    }
    Ok(output)
}

pub(super) async fn review(
    state: &State,
    image: Option<Vec<u8>>,
    video: Option<Vec<u8>>,
    language: &str,
    authorize: Authority,
) -> Result<Reviewed> {
    if image.as_ref().is_some_and(|v| v.len() > FILE_LIMIT)
        || video.as_ref().is_some_and(|v| v.len() > FILE_LIMIT)
    {
        return Err(failed());
    }
    authorize().await?;
    let permit = REVIEW_SLOTS
        .try_acquire()
        .map_err(|_| ApiError::new(429, "教学媒体检查繁忙，请稍后重试。"))?;
    let temp = tempfile::Builder::new()
        .prefix("aihubot-media-review-")
        .tempdir()?;
    let mut cmd = command(&state.config, temp.path())?;
    let image_simulation = image.is_none();
    let video_simulation = video.is_none();
    let input = serde_json::to_vec(
        &json!({"language":language,"image":image.map(|v|STANDARD.encode(v)),"video":video.map(|v| STANDARD.encode(v))}),
    )
    .map_err(|_| failed())?;
    let (mut sender, receiver) = oneshot::channel();
    // Own the subprocess and private profile until reaping, even on task cancellation.
    tokio::spawn(async move {
        let _permit = permit;
        let _temp = temp;
        let mut child = match cmd.spawn() {
            Ok(child) => child,
            Err(_) => {
                let _ = sender.send(Err(ApiError::new(503, "无法启动本机教学媒体审查引擎。")));
                return;
            }
        };
        let result = {
            let work = run(&mut child, input);
            tokio::pin!(work);
            let deadline = tokio::time::sleep(Duration::from_secs(120));
            tokio::pin!(deadline);
            let watch = async {
                loop {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    authorize().await?;
                }
            };
            tokio::pin!(watch);
            tokio::select! {
                result=&mut work=>result,
                _=sender.closed()=>Err(failed()),
                result=&mut watch=>result,
                _=&mut deadline=>Err(ApiError::new(504,"教学媒体审查超时，未发布草稿。")),
            }
        };
        if result.is_err() {
            stop(&mut child).await;
        }
        let _ = sender.send(result);
    });
    decode(
        &receiver.await.map_err(|_| failed())??,
        image_simulation,
        video_simulation,
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Output {
    image: String,
    video: String,
    video_mime: String,
    report: Value,
}

fn decode(output: &[u8], image_simulation: bool, video_simulation: bool) -> Result<Reviewed> {
    let out: Output = serde_json::from_slice(output).map_err(|_| failed())?;
    let decode_part = |encoded: String| {
        if encoded.is_empty() || encoded.len() > FILE_LIMIT.div_ceil(3) * 4 {
            return Err(failed());
        }
        let bytes = STANDARD.decode(encoded).map_err(|_| failed())?;
        if bytes.len() > FILE_LIMIT {
            return Err(failed());
        }
        Ok(bytes)
    };
    let image = media_transport::validate(Kind::Image, decode_part(out.image)?)?;
    if image.mime != "image/png" {
        return Err(failed());
    }
    let video = decode_part(out.video)?;
    let (video, video_mime) = match out.video_mime.as_str() {
        "video/mp4" => (
            media_transport::validate(Kind::Video, video)?.bytes,
            "video/mp4",
        ),
        "video/webm"
            if video.starts_with(&[0x1a, 0x45, 0xdf, 0xa3])
                && video[..video.len().min(256)]
                    .windows(4)
                    .any(|s| s == b"webm") =>
        {
            (video, "video/webm")
        }
        _ => return Err(failed()),
    };
    if out.report.to_string().len() > 65536
        || !super::lunar_evidence::verified(&out.report, image_simulation, video_simulation)
    {
        return Err(failed());
    }
    Ok(Reviewed {
        image: image.bytes,
        video,
        video_mime,
        report: out.report,
    })
}
