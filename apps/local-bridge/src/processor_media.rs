//! NAS 素材只允许作为单个媒体容器读取，程序名、参数模板和输出路径均由桥接服务控制。

use serde::Deserialize;
use serde_json::Value;
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{io::AsyncReadExt, process::Command};

const CONTAINERS: &str = "mov,matroska,webm,avi,mpeg,mpegts,mp3,wav,flac,ogg,aac";
const OUTPUT_LIMIT: u64 = 32 << 30;
const PROBE_LIMIT: u64 = 1 << 20;

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct Options {
    format: Option<String>,
    start_seconds: Option<f64>,
    duration_seconds: Option<f64>,
}

fn options(kind: &str, params: &Value) -> Result<Options, &'static str> {
    let opts: Options = if params.is_null() {
        Options::default()
    } else {
        serde_json::from_value(params.clone()).map_err(|_| "媒体处理参数的字段或类型无效")?
    };
    match kind {
        "media_probe" if params.as_object().is_some_and(|p| !p.is_empty()) => {
            return Err("媒体探测无需参数");
        }
        "media_probe" | "media_transcode" => {}
        _ => return Err("未登记的媒体处理器"),
    }
    if !matches!(opts.format.as_deref(), None | Some("mp4" | "mp3" | "wav")) {
        return Err("转码格式须为 mp4、mp3 或 wav");
    }
    if opts
        .start_seconds
        .is_some_and(|v| !v.is_finite() || !(0.0..=604800.0).contains(&v))
        || opts
            .duration_seconds
            .is_some_and(|v| !v.is_finite() || v <= 0.0 || v > 604800.0)
    {
        return Err("开始秒数须非负，时长须大于零，均不得超过七天");
    }
    Ok(opts)
}

pub fn validate(kind: &str, params: &Value) -> Result<(), &'static str> {
    options(kind, params).map(|_| ())
}

pub async fn process(
    kind: &str,
    params: &Value,
    input: &Path,
    output: &Path,
) -> Result<&'static str, String> {
    let opts = options(kind, params)?;
    let probe = kind == "media_probe";
    let exe = crate::runtime::media_tool(probe).await?;
    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    cmd.kill_on_drop(true)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .args([
            "-hide_banner",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            CONTAINERS,
            "-threads",
            "2",
        ]);
    // 限定独立容器，排除播放列表、拼接文件和图片序列等可间接读取其他文件的输入。
    // MOV 解复用器默认关闭外部数据引用，不开放对应选项。
    if probe {
        cmd.args(["-show_entries",
            "format=format_name,duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,sample_rate,channels,avg_frame_rate,duration",
            "-of", "json", "-i"]).arg(input).stdout(Stdio::piped());
        let mut child = cmd
            .spawn()
            .map_err(|_| "无法启动 ffprobe，请检查设置页的 FFmpeg 安装")?;
        let mut stdout = child
            .stdout
            .take()
            .ok_or("无法读取媒体探测数据")?
            .take(PROBE_LIMIT + 1);
        let mut bytes = Vec::new();
        tokio::time::timeout(Duration::from_secs(120), async {
            stdout
                .read_to_end(&mut bytes)
                .await
                .map_err(|_| "媒体探测输出读取失败")?;
            if bytes.len() as u64 > PROBE_LIMIT {
                return Err("媒体探测输出超过 1 MiB");
            }
            let status = child
                .wait()
                .await
                .map_err(|_| "无法读取 ffprobe 退出状态")?;
            if !status.success() {
                return Err("媒体探测失败，请检查输入是否为受支持的独立音视频文件");
            }
            Ok(())
        })
        .await
        .map_err(|_| "媒体探测超过两分钟")??;
        let parsed: Value =
            serde_json::from_slice(&bytes).map_err(|_| "媒体探测结果不是有效的 JSON")?;
        if !parsed["format"].is_object() {
            return Err("媒体探测结果缺少容器信息".into());
        }
        tokio::fs::write(output, bytes)
            .await
            .map_err(|_| "无法保存媒体探测结果")?;
        return Ok("application/json");
    }
    cmd.args(["-nostdin", "-y"]);
    if let Some(start) = opts.start_seconds {
        cmd.args(["-ss", &start.to_string()]);
    }
    cmd.arg("-i").arg(input);
    if let Some(duration) = opts.duration_seconds {
        cmd.args(["-t", &duration.to_string()]);
    }
    cmd.args([
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-sn",
        "-dn",
        "-threads",
        "2",
    ]);
    let mime = match opts.format.as_deref().unwrap_or("mp4") {
        "mp4" => {
            cmd.args([
                "-map",
                "0:V:0?",
                "-map",
                "0:a:0?",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-vf",
                "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:a",
                "aac",
                "-f",
                "mp4",
            ]);
            "video/mp4"
        }
        "mp3" => {
            cmd.args(["-map", "0:a:0", "-c:a", "libmp3lame", "-f", "mp3"]);
            "audio/mpeg"
        }
        "wav" => {
            cmd.args(["-map", "0:a:0", "-c:a", "pcm_s16le", "-f", "wav"]);
            "audio/wav"
        }
        _ => unreachable!(),
    };
    cmd.args(["-fs", &OUTPUT_LIMIT.to_string()])
        .arg(output)
        .stdout(Stdio::null());
    let status = cmd
        .status()
        .await
        .map_err(|_| "无法启动 ffmpeg，请检查设置页的 FFmpeg 安装")?;
    if !status.success() {
        return Err("媒体转码失败，请检查输入格式、媒体轨道及 FFmpeg 编码器".into());
    }
    let size = tokio::fs::metadata(output)
        .await
        .map_err(|_| "无法读取转码结果")?
        .len();
    if size == 0 || size >= OUTPUT_LIMIT {
        return Err("转码结果为空或达到 32 GiB 上限".into());
    }
    Ok(mime)
}
