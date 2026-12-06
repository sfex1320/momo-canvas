//! 正式后期渲染引擎（导演台 2.0 · 方案 §12）
//!
//! 受控 ffmpeg 管线（外部 ffmpeg，不随应用打包）：
//!  ① 每个视频片段：入出点裁切 + 画幅适配（contain/cover/blur）+ 原声音量/淡化 + 统一编码 → seg_N.mp4
//!  ② 标题卡/黑场/图片卡：lavfi color / drawtext / loop image → title_N.mp4
//!  ③ concat demuxer 拼接（所有片段已统一编码参数）
//!  ④ 音频轨：adelay 定位 + volume + afade → amix（normalize=0）+ alimiter 峰值保护（§12.3）
//!  ⑤ 字幕烧录（subtitles filter，SRT 先落临时文件）
//!  ⑥ 输出 H.264 MP4；全程在临时目录工作，成功后原子落位（失败不覆盖旧成片，§20.4）
//!
//! 命令要求（§20.4）：显式绝对路径、支持取消（media_render_cancel 标记取消后按自有句柄回收）、
//! 进度经 Channel 事件回前端、输出先写临时文件、失败保留可读中文错误。

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
#[cfg(test)]
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;

use crate::media_probe::media_locate;
use crate::media_process::{spawn_media, MediaChild, MediaPipes};
#[path = "media_time_map.rs"]
mod media_time_map;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimePointR {
    pub source_sec: f64,
    pub target_sec: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderPlanR {
    #[serde(default)]
    pub subtitle_style: Option<SubtitleStyleR>,
    #[serde(default)]
    pub retain_pieces: bool,
    #[serde(default)]
    pub contract_probe: bool,
    #[serde(default)]
    pub piece_clock: bool,
    #[serde(default)]
    pub source_cues: Option<Vec<SourceCueR>>,
    pub clips: Vec<ClipR>,
    #[serde(default)]
    pub audio: Vec<AudioR>,
    #[serde(default)]
    pub titles: Vec<TitleR>,
    pub srt: Option<String>,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    #[serde(default = "default_fit")]
    pub fit: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleStyleR {
    pub font_percent: f64,
    pub position: String,
}

fn subtitle_filter(path: &Path, w: u32, h: u32, style: Option<&SubtitleStyleR>) -> Result<String,String> {
    let format = if let Some(style) = style {
        if !style.font_percent.is_finite() || !(2.0..=8.0).contains(&style.font_percent) {
            return Err("字幕字号须为短边的 2%–8%".into());
        }
        // libass force_style alignment uses SSA values (6 = top center).
        let align = match style.position.as_str() { "top" => 6, "bottom" => 2, _ => return Err("字幕位置无效".into()) };
        let size = f64::from(w.min(h)) * style.font_percent / 100.0;
        format!("PlayResX={w},PlayResY={h},MarginL={mx},MarginR={mx},MarginV={my},Alignment={align},FontName=Microsoft YaHei,FontSize={size:.2},Outline={outline:.2},Shadow=0",
            mx=w/10, my=h/10, outline=(size/22.).max(1.))
    } else {
        format!("PlayResX={w},PlayResY={h},MarginV={},FontName=Microsoft YaHei,FontSize={}", h/30,h/24)
    };
    Ok(format!("subtitles='{}':force_style='{}'",esc(&path.to_string_lossy()),format))
}

fn default_fit() -> String {
    "contain".to_string()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipR {
    pub path: String,
    #[serde(default)]
    pub in_sec: Option<f64>,
    #[serde(default)]
    pub out_sec: Option<f64>,
    #[serde(default)]
    pub dur_sec: Option<f64>,
    #[serde(default)]
    pub fade_in: Option<f64>,
    #[serde(default)]
    pub fade_out: Option<f64>,
    #[serde(default = "d1")]
    pub volume: f64,
    #[serde(default)]
    pub muted: bool,
    /* —— 基础变换（导演台 3.0 方案 §6.7：镜像/旋转真实进入预演与 MP4）—— */
    #[serde(default)]
    pub flip_h: bool,
    #[serde(default)]
    pub flip_v: bool,
    /// 顺时针旋转角度：0 / 90 / 180 / 270（90/270 会交换宽高，画幅适配后再旋转）
    #[serde(default)]
    pub rotate: u16,
    /* —— 3.4：与下一段的转场（fade=切点对称淡化，真实进入成片）—— */
    #[serde(default)]
    pub transition: Option<String>,
    #[serde(default)]
    pub transition_dur: Option<f64>,
    #[serde(default)]
    pub time_map: Option<Vec<TimePointR>>,
}

/// 变换滤镜段：hflip/vflip/transpose（90=顺时针，270=逆时针两次）
fn transform_chain(c: &ClipR) -> String {
    let mut s = String::new();
    if c.flip_h {
        s.push_str(",hflip");
    }
    if c.flip_v {
        s.push_str(",vflip");
    }
    match c.rotate {
        90 => s.push_str(",transpose=1"),
        180 => s.push_str(",transpose=1,transpose=1"),
        270 => s.push_str(",transpose=2"),
        _ => {}
    }
    s
}

fn d1() -> f64 {
    1.0
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioR {
    #[serde(default)]
    pub source_offset_sec: Option<f64>,
    #[serde(default)]
    pub source_start_sec: Option<f64>,
    #[serde(default)]
    pub source_clip_index: Option<usize>,
    pub path: String,
    #[serde(default)]
    pub at_sec: f64,
    #[serde(default = "d1")]
    pub volume: f64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub fade_in: Option<f64>,
    #[serde(default)]
    pub fade_out: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceCueR {
    #[serde(default)]
    pub clip_index: Option<usize>,
    pub start_sec: f64,
    pub end_sec: f64,
    pub text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleR {
    pub at_sec: f64,
    pub dur_sec: f64,
    pub kind: String,
    pub text: Option<String>,
    pub image_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderEvent {
    pub msg: String,
    pub pct: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderResult {
    pub out_path: String,
    pub duration_sec: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub piece_clock_version: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_map_version: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub editing_bundle_version: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub editing_bundle: Option<EditingBundle>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditingPiece {
    pub path: String, pub at_sec: f64, pub dur_sec: f64, pub source_kind: String, pub source_index: usize,
    pub bytes: u64, pub sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_start_sec: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_end_sec: Option<f64>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditingStem {
    pub path: String, pub source_audio_index: usize, pub at_sec: f64, pub dur_sec: f64,
    pub processing: String, pub bytes: u64, pub sha256: String,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditingBundle {
    pub schema_version: u8, pub directory: String, pub manifest_path: String, pub total_sec: f64,
    pub pieces: Vec<EditingPiece>, pub audio_stems: Vec<EditingStem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub srt_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub srt_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub srt_sha256: Option<String>,
}

/* ---------------- 任务注册与取消 ---------------- */

/// 运行中的渲染任务：取消标记 + 已启动的 ffmpeg 子进程 pid（仅用于本任务追踪）
fn running_map() -> &'static Mutex<HashMap<String, (Arc<AtomicBool>, Arc<Mutex<Vec<u32>>>)>> {
    static MAP: std::sync::OnceLock<Mutex<HashMap<String, (Arc<AtomicBool>, Arc<Mutex<Vec<u32>>>)>>> =
        std::sync::OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

#[tauri::command]
pub fn media_render_cancel(task_id: String) -> Result<bool, String> {
    let map = running_map().lock().unwrap();
    if let Some((flag, _)) = map.get(&task_id) {
        // 各执行循环按自有进程句柄回收；不另起taskkill，避免PID复用误伤其他程序。
        flag.store(true, Ordering::SeqCst);
        return Ok(true);
    }
    Ok(false)
}

/* ---------------- 渲染上下文 ---------------- */

struct Ctx {
    ffmpeg: String,
    cancelled: Arc<AtomicBool>,
    pids: Arc<Mutex<Vec<u32>>>,
}

impl Ctx {
    fn check(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::SeqCst) {
            return Err("已取消渲染（未覆盖任何已有成片）".into());
        }
        Ok(())
    }

    /// 跑一个 ffmpeg 子进程，-progress pipe:1 解析进度；结束后从注册表摘除 pid
    fn run(&self, args: &[String], total_est: f64, ev: &Channel<RenderEvent>, label: &str) -> Result<(), String> {
        if self.cancelled.load(Ordering::SeqCst) {
            return Err("已取消渲染".into());
        }
        // 只保留错误级诊断，避免回显源媒体的标题、备注等正文元数据。
        let command_args: Vec<String> = ["-loglevel", "error"].iter().map(|s| s.to_string())
            .chain(args.iter().cloned())
            .chain(["-progress", "pipe:1", "-nostats", "-y"].iter().map(|s| s.to_string())).collect();
        let mut child = spawn_media(&self.ffmpeg, &command_args, MediaPipes::Both)
            .map_err(|e| format!("ffmpeg 启动失败（{}）：{}", label, e))?;
        let pid = child.id();
        {
            self.pids.lock().unwrap().push(pid);
        }
        // 与进度管道并行排空，防止 stderr 填满后子进程和 stdout 互相等待；只保留 8 KiB 尾部。
        let stderr_reader = child.stderr.take().map(|mut stderr| std::thread::spawn(move || {
            const LIMIT: usize = 8192;
            let mut tail = Vec::with_capacity(LIMIT);
            let mut chunk = [0u8; 2048];
            let mut truncated = false;
            while let Ok(n) = stderr.read(&mut chunk) {
                if n == 0 { break; }
                tail.extend_from_slice(&chunk[..n]);
                if tail.len() > LIMIT {
                    tail.drain(..tail.len() - LIMIT);
                    truncated = true;
                }
            }
            // 丢弃截断后的首条残缺行，既不伪造诊断，也不留下被截断的正文片段。
            if truncated {
                let first_line = tail.iter().position(|b| *b == b'\n').map(|n| n + 1).unwrap_or(tail.len());
                tail.drain(..first_line);
            }
            String::from_utf8_lossy(&tail).trim().to_string()
        }));
        // 进度读取与进程状态并行：包装程序退出后，其后代可能仍持有管道。
        // 主线程必须及时观察退出并关闭Job，不能先等待后代释放stdout。
        let (progress_tx, progress_rx) = std::sync::mpsc::sync_channel(32);
        let stdout_reader = child.stdout.take().map(|stdout| std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = String::new();
                match reader.read_line(&mut line) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => if progress_tx.send(line).is_err() { break; },
                }
            }
        }));
        let mut progress_lines = 0usize;
        let mut status = None;
        let mut progress_done = false;
        loop {
            if self.cancelled.load(Ordering::SeqCst) { let _ = child.kill(); }
            if status.is_none() {
                match child.try_wait() {
                    Ok(Some(done)) => status = Some(Ok(done)),
                    Ok(None) => (),
                    Err(e) => { let _ = child.kill(); status = Some(Err(e)); break; }
                }
            }
            if progress_done {
                if status.is_some() { break; }
                // stdout提前关闭不代表进程结束；仍须轮询取消与自有句柄，避免回到阻塞wait。
                std::thread::sleep(std::time::Duration::from_millis(10));
                continue;
            }
            match progress_rx.recv_timeout(std::time::Duration::from_millis(10)) {
                Ok(line) => {
                    progress_lines += 1;
                    if let Some(us) = line.trim().strip_prefix("out_time_us=") {
                        if let Ok(v) = us.parse::<f64>() {
                            if total_est > 0.0 && progress_lines % 8 == 0 {
                                let _ = ev.send(RenderEvent {
                                    msg: format!("{}…", label),
                                    pct: Some(((v / 1_000_000.0) / total_est * 100.0).clamp(0.0, 99.9)),
                                });
                            }
                        }
                    }
                }
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => (),
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => progress_done = true,
            }
        }
        drop(progress_rx);
        if let Some(reader) = stdout_reader { let _ = reader.join(); }
        let status = status.unwrap_or_else(|| child.wait());
        let mut diagnostic = stderr_reader.and_then(|reader| reader.join().ok()).unwrap_or_default();
        {
            let mut pids = self.pids.lock().unwrap();
            pids.retain(|p| *p != pid);
        }
        let status = status.map_err(|e| format!("等待 ffmpeg 失败：{}", e))?;
        if self.cancelled.load(Ordering::SeqCst) {
            return Err("已取消渲染".into());
        }
        if !status.success() {
            // FFmpeg 的滤镜错误可能带原始 text 参数；只返回诊断，不输出标题正文或完整命令。
            for arg in args {
                for text_arg in arg.split("text='").skip(1) {
                    if let Some(text) = text_arg.split('\'').next() {
                        for line in text.lines().filter(|line| !line.is_empty()) {
                            diagnostic = diagnostic.replace(line, "[正文已隐藏]");
                        }
                    }
                }
            }
            let detail = if diagnostic.is_empty() { "未取得 FFmpeg 错误详情" } else { &diagnostic };
            return Err(format!(
                "ffmpeg 步骤失败（{}）：{}",
                label, detail
            ));
        }
        Ok(())
    }
}

/// Windows 路径在 filter 参数里的转义（冒号需要转义）
fn esc(p: &str) -> String {
    p.replace('\\', "/").replace(':', "\\:")
}

/// 画幅适配滤镜链（单输入单输出；blur 用 split 分叉再合成）
fn fit_chain(fit: &str, w: u32, h: u32) -> String {
    match fit {
        "cover" => format!(
            "scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}",
            w = w,
            h = h
        ),
        "blur" => format!(
            "split=2[bgS][fgS];[bgS]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},gblur=sigma=20[bgB];[fgS]scale={w}:{h}:force_original_aspect_ratio=decrease[fgF];[bgB][fgF]overlay=(W-w)/2:(H-h)/2",
            w = w,
            h = h
        ),
        _ => format!(
            "scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black",
            w = w,
            h = h
        ),
    }
}

#[tauri::command]
pub async fn media_render(
    task_id: String,
    plan: RenderPlanR,
    out_path: String,
    ffmpeg_path: Option<String>,
    on_event: Channel<RenderEvent>,
) -> Result<RenderResult, String> {
    tauri::async_runtime::spawn_blocking(move || run_render(&task_id, plan, &out_path, ffmpeg_path, &on_event))
        .await
        .map_err(|e| format!("渲染任务异常：{}", e))?
}

fn create_retained_temp_directory(path: PathBuf) -> Result<PathBuf, String> {
    fs::create_dir(&path).map_err(|e| format!("工程渲染临时目录必须本次新建，未复用已有目录：{}", e))?;
    Ok(path)
}
fn create_retained_render_temp(parent: &Path) -> Result<PathBuf, String> {
    static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    create_retained_temp_directory(parent.join(format!(".momo_render_{}_{}_{}", std::process::id(), ts(), SEQUENCE.fetch_add(1, Ordering::SeqCst))))
}

fn run_render(
    task_id: &str,
    plan: RenderPlanR,
    out_path: &str,
    ffmpeg_path: Option<String>,
    ev: &Channel<RenderEvent>,
) -> Result<RenderResult, String> {
    // 不解析任何媒体路径，不定位FFmpeg、不建目录；旧二进制遇空路径会按原合同拒绝。
    if plan.contract_probe {
        if !out_path.is_empty() || !plan.clips.is_empty() || !plan.audio.is_empty() || !plan.titles.is_empty()
            || plan.srt.is_some() || plan.piece_clock || plan.source_cues.is_some() || plan.retain_pieces { return Err("插卡契约探测不得携带素材或输出".into()); }
        return Ok(RenderResult { out_path: String::new(), duration_sec: 0.0, piece_clock_version: Some(1), time_map_version: Some(1), editing_bundle_version: Some(1), editing_bundle: None });
    }
    if plan.retain_pieces && !plan.piece_clock { return Err("工程包必须绑定piece时钟契约".into()); }
    let out = PathBuf::from(out_path);
    if !out.is_absolute() {
        return Err("输出路径必须是绝对路径".into());
    }
    if plan.retain_pieces && !out.parent().map(|p| p.is_dir()).unwrap_or(false) { return Err("工程包输出父目录必须已存在".into()); }
    if let Some(parent) = out.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("输出目录创建失败：{}", e))?;
    }
    let loc = media_locate(ffmpeg_path)?;
    let ffmpeg = loc.ffmpeg.ok_or_else(|| {
        "本机没有找到 ffmpeg——请安装（winget install ffmpeg，或到 ffmpeg.org 下载），或在导演台 → 成片 → 媒体工具里指定 ffmpeg.exe 路径".to_string()
    })?;

    // 临时目录放输出同目录（保证同盘 rename 原子性）
    let tmp_dir = if plan.retain_pieces {
        create_retained_render_temp(out.parent().unwrap_or(Path::new(".")))?
    } else {
        let dir = out.parent().unwrap_or(Path::new(".")).join(format!(".momo_render_{}", ts()));
        fs::create_dir_all(&dir).map_err(|e| format!("临时目录创建失败：{}", e))?;
        dir
    };

    let flag = Arc::new(AtomicBool::new(false));
    let pids: Arc<Mutex<Vec<u32>>> = Arc::new(Mutex::new(Vec::new()));
    running_map()
        .lock()
        .unwrap()
        .insert(task_id.to_string(), (flag.clone(), pids.clone()));
    let ctx = Ctx {
        ffmpeg,
        cancelled: flag,
        pids,
    };
    let result = do_render(&ctx, &plan, &tmp_dir, &out, ev);
    if !(plan.retain_pieces && result.is_err() && tmp_dir.join("old_output.bak").exists()) { let _ = fs::remove_dir_all(&tmp_dir); }
    running_map().lock().unwrap().remove(task_id);
    result
}

fn ts() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// 用 ffmpeg -i 的 stderr 抓媒体时长；未知时长保留None，取消/超时不能进入调用方回退。
fn media_duration(ctx: &Ctx, path: &str, timeout: std::time::Duration) -> Result<Option<f64>, String> {
    ctx.check()?;
    let started = std::time::Instant::now();
    let args = ["-hide_banner".into(), "-i".into(), path.into()];
    // 找不到探测程序保留未知时长；归属/参数等其他错误必须显式失败，不静默跳过保护。
    let child = match spawn_media(&ctx.ffmpeg, &args, MediaPipes::Stderr) {
        Ok(child) => child,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => { ctx.check()?; return Ok(None); }
        Err(e) => return Err(format!("媒体时长探测启动失败：{}", e)),
    };
    let stderr = read_owned_probe(ctx, child, timeout, true, started)?;
    // ffmpeg -i 不带输出参数时通常以1退出，Duration信息在stderr，不能按成功退出码筛掉。
    let text = String::from_utf8_lossy(&stderr);
    let Some(seg) = text.split("Duration:").nth(1).and_then(|v| v.split(',').next()) else { return Ok(None); };
    let parts: Vec<f64> = seg.trim().split(':').filter_map(|x| x.trim().parse::<f64>().ok()).collect();
    Ok(if parts.len() == 3 { Some(parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]) } else { None })
}

// 源时钟只授予新的绑定插卡路径，旧无字段请求沿原协议执行。
fn validate_source_clock(plan: &RenderPlanR) -> Result<(), String> {
    if plan.retain_pieces && !plan.piece_clock { return Err("工程包必须绑定piece时钟契约".into()); }
    let has_source = plan.source_cues.is_some() || plan.audio.iter().any(|a| a.source_start_sec.is_some() || a.source_clip_index.is_some() || a.source_offset_sec.is_some());
    if !plan.piece_clock { return if has_source { Err("源时钟字段缺piece时钟绑定".into()) } else { Ok(()) }; }
    if plan.clips.is_empty() || plan.clips.len() > 256 || plan.titles.len() > 256 || plan.audio.len() > 64 { return Err("源时钟片段数量超出范围".into()); }
    let mut starts = Vec::new(); let mut cursor = 0.0;
    for clip in &plan.clips {
        let dur = clip.dur_sec.unwrap_or(clip.out_sec.unwrap_or(0.0) - clip.in_sec.unwrap_or(0.0));
        if !dur.is_finite() || dur <= 0.0 { return Err("源时钟片段时长无效".into()); }
        starts.push(cursor); cursor += dur;
    }
    for title in &plan.titles { if !title.at_sec.is_finite() || title.at_sec < 0.0 || !title.dur_sec.is_finite() || title.dur_sec <= 0.0 { return Err("源时钟标题卡时间无效".into()); } }
    for audio in &plan.audio {
        match (audio.source_clip_index, audio.source_start_sec) {
            (None, None) if audio.source_offset_sec.is_none() => (),
            (Some(index), Some(start)) if index < starts.len() && start.is_finite() && (start - starts[index]).abs() < 1e-8
                && audio.source_offset_sec.map_or(true, |v| v.is_finite() && v>=0. && v<(starts.get(index+1).copied().unwrap_or(cursor)-start))
                && audio.volume.is_finite() && (0.0..=1.5).contains(&audio.volume)
                && [audio.fade_in, audio.fade_out].iter().flatten().all(|v| v.is_finite() && *v >= 0.0) => (),
            _ => return Err("音轨源时钟片段或起点无效".into()),
        }
    }
    if let Some(cues) = &plan.source_cues {
        if cues.len() > 256 { return Err("源字幕数量超出范围".into()); }
        for cue in cues {
            if !cue.start_sec.is_finite() || !cue.end_sec.is_finite() || cue.start_sec < 0.0 || cue.end_sec <= cue.start_sec
                || cue.text.encode_utf16().count() > 12000 || cue.clip_index.map(|i| i >= starts.len() || cue.start_sec < starts[i] - 1e-8).unwrap_or(false) { return Err("源字幕时钟范围无效".into()); }
        }
    }
    Ok(())
}

struct PhysicalPiece { clip: usize, from: f64, to: f64, at: f64 }

fn source_srt(cues: &[SourceCueR], pieces: &[PhysicalPiece], total: f64) -> Result<String, String> {
    fn time(sec: f64) -> String { let ms = (sec * 1000.0).round() as u64; format!("{:02}:{:02}:{:02},{:03}", ms / 3600000, ms / 60000 % 60, ms / 1000 % 60, ms % 1000) }
    let mut lines = Vec::new(); let mut bytes = 0;
    for cue in cues {
        let mut spans: Vec<(f64, f64)> = Vec::new();
        if let Some(index) = cue.clip_index {
            for piece in pieces.iter().filter(|p| p.clip >= index) {
                let lo = cue.start_sec.max(piece.from); let hi = cue.end_sec.min(piece.to);
                if hi <= lo { continue; }
                let span = (piece.at + lo - piece.from, piece.at + hi - piece.from);
                if let Some(previous) = spans.last_mut() { if (previous.1 - span.0).abs() < 1e-8 { previous.1 = span.1; continue; } }
                spans.push(span);
            }
        } else { spans.push((cue.start_sec, cue.end_sec)); }
        for (start, end) in spans {
            if !start.is_finite() || !end.is_finite() || start < 0.0 || end <= start || end > total + 1e-6 { return Err("实际自动字幕时间超出片长".into()); }
            let line = format!("{}\n{} --> {}\n{}\n", lines.len() + 1, time(start), time(end), cue.text);
            bytes += line.len(); if lines.len() >= 2048 || bytes > 8 * 1024 * 1024 { return Err("实际自动字幕分段数量或长度超限".into()); }
            lines.push(line);
        }
    }
    Ok(lines.join("\n"))
}

// 只拥有本次create-new目录和逐个create-new文件；清理不递归，不触碰已有目录或外部文件。
struct OwnedEditingDirectory { path: PathBuf, files: Vec<PathBuf>, keep: bool }
impl OwnedEditingDirectory {
    fn create_exact(path: PathBuf) -> Result<Self, String> {
        if !path.is_absolute() || path.as_os_str().to_string_lossy().encode_utf16().count() > 4096 { return Err("工程包路径无效或过长".into()); }
        fs::create_dir(&path).map_err(|e| format!("工程包目录必须为本次新建，未覆盖已有目录：{}", e))?;
        Ok(Self { path, files: Vec::new(), keep: false })
    }
    fn create(parent: &Path) -> Result<Self, String> {
        static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        Self::create_exact(parent.join(format!("momo_editing_{}_{}_{}", std::process::id(), ts(), SEQUENCE.fetch_add(1, Ordering::SeqCst))))
    }
}
impl Drop for OwnedEditingDirectory {
    fn drop(&mut self) {
        if !self.keep {
            for file in self.files.iter().rev() {
                if fs::symlink_metadata(file).map(|m| m.is_file() && !m.file_type().is_symlink()).unwrap_or(false) { let _ = fs::remove_file(file); }
            }
            // 非空（例如外部新增文件）时保留目录，不递归删除。
            let _ = fs::remove_dir(&self.path);
        }
    }
}

fn copy_editing_file(ctx: &Ctx, owner: &mut OwnedEditingDirectory, source: &Path, name: &str, total: &mut u64) -> Result<(u64, String), String> {
    ctx.check()?;
    if name.is_empty() || name.contains(['/', '\\']) || name.contains("..") || owner.files.len() >= 578 { return Err("工程包文件名或数量无效".into()); }
    let meta = fs::symlink_metadata(source).map_err(|e| format!("工程素材不可读：{}", e))?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() == 0 || meta.len() > 4 * 1024 * 1024 * 1024 { return Err("工程素材类型或大小超限".into()); }
    let target = owner.path.join(name);
    let mut output = fs::OpenOptions::new().write(true).create_new(true).open(&target).map_err(|e| format!("工程素材不能覆盖现有文件：{}", e))?;
    owner.files.push(target);
    let mut input = fs::File::open(source).map_err(|e| format!("工程素材打开失败：{}", e))?;
    let mut hasher = Sha256::new(); let mut bytes = 0u64; let mut block = [0u8; 65536];
    loop {
        ctx.check()?;
        let n = input.read(&mut block).map_err(|e| format!("工程素材读取失败：{}", e))?;
        if n == 0 { break; }
        bytes += n as u64;
        if bytes > 4 * 1024 * 1024 * 1024 || total.checked_add(bytes).map(|n| n > 16 * 1024 * 1024 * 1024).unwrap_or(true) { return Err("工程素材或全包大小超限".into()); }
        hasher.update(&block[..n]);
        std::io::Write::write_all(&mut output, &block[..n]).map_err(|e| format!("工程素材写入失败：{}", e))?;
    }
    if bytes != meta.len() { return Err("工程素材复制期间大小变化".into()); }
    output.sync_all().map_err(|e| format!("工程素材落盘失败：{}", e))?;
    ctx.check()?; *total += bytes;
    Ok((bytes, format!("{:x}", hasher.finalize())))
}

// 工程副本尾帧覆盖：只验证已选物理窗口，不产生第二时钟；原成片/原编码piece不变。
// ffprobe和音轨时长探测共用真实child所有权；取消/超时仅杀回收本child，输出最多64KiB。
struct OwnedEditingProbe<'a> { child: MediaChild, ctx: &'a Ctx, registered: bool }
impl OwnedEditingProbe<'_> {
    fn reap(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() { let _ = self.child.kill(); }
        let _ = self.child.wait();
        if self.registered { self.ctx.pids.lock().unwrap().retain(|p| *p != self.child.id()); self.registered = false; }
    }
}
impl Drop for OwnedEditingProbe<'_> { fn drop(&mut self) { self.reap(); } }

fn run_editing_probe(ctx: &Ctx, executable: &str, args: &[String], timeout: std::time::Duration) -> Result<Vec<u8>, String> {
    ctx.check()?;
    let started = std::time::Instant::now();
    let child = spawn_media(executable, args, MediaPipes::Stdout)
        .map_err(|e| format!("工程视频ffprobe启动失败：{}", e))?;
    read_owned_probe(ctx, child, timeout, false, started)
}

fn read_owned_probe(ctx: &Ctx, child: MediaChild, timeout: std::time::Duration, stderr: bool, started: std::time::Instant) -> Result<Vec<u8>, String> {
    let label = if stderr { "媒体时长探测" } else { "工程视频ffprobe" };
    ctx.pids.lock().unwrap().push(child.id());
    let mut owned = OwnedEditingProbe { child, ctx, registered: true };
    let pipe: Box<dyn Read + Send> = if stderr {
        Box::new(owned.child.stderr.take().ok_or("媒体时长探测缺stderr管道")?)
    } else { Box::new(owned.child.stdout.take().ok_or("工程视频ffprobe缺输出管道")?) };
    let mut reader = Some(std::thread::spawn(move || {
        let mut bytes = Vec::new();
        pipe.take(65536).read_to_end(&mut bytes).map_err(|e| format!("探测管道读取失败：{}", e))?;
        Ok::<_, String>(bytes)
    }));
    let mut bytes = None;
    let result = (|| loop {
        ctx.check()?;
        if started.elapsed() >= timeout { return Err(format!("{}超时，已停止本次探测", label)); }
        if reader.as_ref().map(|h| h.is_finished()).unwrap_or(false) {
            let data = reader.take().unwrap().join().map_err(|_| "工程视频ffprobe读取线程异常")??;
            // 到达上限即拒绝；不再读第65537字节，也不等待可能被管道阻塞的child。
            if data.len() >= 65536 { return Err(format!("{}输出达到64KiB上限", label)); }
            bytes = Some(data);
        }
        if let Some(status) = owned.child.try_wait().map_err(|e| format!("工程视频ffprobe状态读取失败：{}", e))? {
            if let Some(data) = bytes.take() {
                ctx.check()?;
                return if stderr || status.success() { Ok(data) } else { Err(format!("工程视频ffprobe失败，退出码{:?}", status.code())) };
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    })();
    owned.reap();
    if let Some(reader) = reader {
        // 本child已kill+wait并摘账，所选管道随其退出关闭；读取线程只持有本管道与有界缓冲。
        let _ = reader.join();
    }
    result
}

fn editing_video_duration(ctx: &Ctx, source: &Path) -> Result<f64, String> {
    ctx.check()?;
    let meta = fs::symlink_metadata(source).map_err(|e| format!("工程视频不可读：{}", e))?;
    if !meta.is_file() || meta.file_type().is_symlink() { return Err("工程视频必须为普通文件".into()); }
    let ffprobe = media_locate(Some(ctx.ffmpeg.clone()))?.ffprobe.ok_or("工程视频覆盖校验缺ffprobe")?;
    let args = vec!["-v".into(), "error".into(), "-select_streams".into(), "v:0".into(), "-show_entries".into(), "stream=duration_ts,time_base".into(), "-of".into(), "json".into(), source.to_string_lossy().into_owned()];
    let output = run_editing_probe(ctx, &ffprobe, &args, std::time::Duration::from_secs(10))?;
    ctx.check()?;
    let value: serde_json::Value = serde_json::from_slice(&output).map_err(|_| "工程视频覆盖探测格式无效")?;
    let stream = &value["streams"][0];
    let ticks = stream["duration_ts"].as_f64().ok_or("工程视频缺精确帧时钟")?;
    let ratio: Vec<f64> = stream["time_base"].as_str().ok_or("工程视频缺时间基")?.split('/').filter_map(|s| s.parse().ok()).collect();
    if ratio.len() != 2 || ratio[1] <= 0.0 { return Err("工程视频时间基无效".into()); }
    let duration = ticks * ratio[0] / ratio[1];
    if !duration.is_finite() || duration <= 0.0 { return Err("工程视频帧时长无效".into()); }
    Ok(duration)
}

fn cover_editing_piece(ctx: &Ctx, owner: &mut OwnedEditingDirectory, source: &Path, dur: f64, fps: f64, index: usize, ev: &Channel<RenderEvent>) -> Result<PathBuf, String> {
    let needed = (dur * 1_000_000.0 - 1e-7).ceil();
    if (editing_video_duration(ctx, source)? * 1_000_000.0 + 1e-7).floor() >= needed { return Ok(source.to_path_buf()); }
    if !fps.is_finite() || !(1.0..=240.0).contains(&fps) { return Err("工程视频覆盖帧率无效".into()); }
    let cover = (dur * fps).ceil() / fps;
    let target = owner.path.join(format!("cover_{:04}.mp4", index));
    // 仅预留本次create-new自有临时文件，FFmpeg只能重写这一自有空文件。
    let reserved = fs::OpenOptions::new().write(true).create_new(true).open(&target).map_err(|e| format!("工程副本临时文件不能覆盖：{}", e))?;
    owner.files.push(target.clone()); drop(reserved);
    ctx.run(&["-hide_banner".into(), "-i".into(), source.to_string_lossy().into_owned(), "-vf".into(), format!("tpad=stop_mode=clone:stop_duration={:.9}", cover), "-t".into(), format!("{:.9}", cover), "-r".into(), format!("{:.9}", fps), "-map".into(), "0:v:0".into(), "-map".into(), "0:a:0?".into(), "-c:v".into(), "libx264".into(), "-preset".into(), "veryfast".into(), "-crf".into(), "18".into(), "-pix_fmt".into(), "yuv420p".into(), "-c:a".into(), "copy".into(), target.to_string_lossy().into_owned()], cover, ev, "工程副本覆盖合同尾帧")?;
    let actual = editing_video_duration(ctx, &target)?;
    if (actual * 1_000_000.0 + 1e-7).floor() < needed || actual > dur + 1.0 / fps + 0.002 { return Err("工程副本视频仍不能安全覆盖合同窗口".into()); }
    Ok(target)
}

fn prepare_editing_bundle(ctx: &Ctx, out: &Path, mut pieces: Vec<EditingPiece>, stems: &[(usize, PathBuf, usize)], srt: Option<&Path>, total: f64, fps: f64, ev: &Channel<RenderEvent>) -> Result<(EditingBundle, OwnedEditingDirectory), String> {
    ctx.check()?;
    if pieces.is_empty() || pieces.len() > 512 || stems.len() > 64 || !total.is_finite() || total <= 0.0 { return Err("工程包内容或时钟无效".into()); }
    let mut at = 0.0;
    for piece in &pieces {
        if !piece.dur_sec.is_finite() || piece.dur_sec <= 0.0 || !piece.at_sec.is_finite() || (piece.at_sec - at).abs() > 1e-6 { return Err("工程包piece顺序无效".into()); }
        at += piece.dur_sec;
    }
    if (at - total).abs() > 1e-6 { return Err("工程包piece总时长不一致".into()); }
    let parent = out.parent().ok_or("工程包缺输出父目录")?;
    if !parent.is_dir() { return Err("工程包输出父目录不存在".into()); }
    let mut owner = OwnedEditingDirectory::create(parent)?;
    let _ = ev.send(RenderEvent { msg: "保留工程分段与独立外音".into(), pct: None });
    ctx.check()?;
    let mut bytes = 0;
    for (i, piece) in pieces.iter_mut().enumerate() {
        let name = format!("piece_{:04}.mp4", i);
        let source = PathBuf::from(&piece.path);
        let covered = cover_editing_piece(ctx, &mut owner, &source, piece.dur_sec, fps, i, ev)?;
        let (length, hash) = copy_editing_file(ctx, &mut owner, &covered, &name, &mut bytes)?;
        if covered != source { fs::remove_file(&covered).map_err(|e| format!("工程副本临时文件清理失败：{}", e))?; owner.files.retain(|p| p != &covered); }
        piece.path = name; piece.bytes = length; piece.sha256 = hash;
    }
    let mut audio_stems = Vec::new();
    for (index, source, _) in stems {
        let name = format!("stem_{:04}.wav", index);
        let (length, hash) = copy_editing_file(ctx, &mut owner, source, &name, &mut bytes)?;
        audio_stems.push(EditingStem { path: name, source_audio_index: *index, at_sec: 0.0, dur_sec: total, processing: "baked".into(), bytes: length, sha256: hash });
    }
    let (srt_path, srt_bytes, srt_sha256) = if let Some(source) = srt {
        let (length, hash) = copy_editing_file(ctx, &mut owner, source, "captions.srt", &mut bytes)?;
        (Some("captions.srt".to_string()), Some(length), Some(hash))
    } else { (None, None, None) };
    let mut bundle = EditingBundle { schema_version: 1, directory: ".".into(), manifest_path: "manifest.json".into(), total_sec: total, pieces, audio_stems, srt_path, srt_bytes, srt_sha256 };
    let data = serde_json::to_vec_pretty(&bundle).map_err(|e| format!("工程清单序列化失败：{}", e))?;
    if data.len() > 2 * 1024 * 1024 || bytes + data.len() as u64 > 16 * 1024 * 1024 * 1024 { return Err("工程清单超限".into()); }
    let path = owner.path.join("manifest.json");
    let mut manifest = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| format!("工程清单不能覆盖已有文件：{}", e))?;
    owner.files.push(path);
    std::io::Write::write_all(&mut manifest, &data).map_err(|e| format!("工程清单写入失败：{}", e))?;
    manifest.sync_all().map_err(|e| format!("工程清单落盘失败：{}", e))?;
    ctx.check()?;
    bundle.directory = owner.path.to_string_lossy().into_owned();
    bundle.manifest_path = owner.path.join("manifest.json").to_string_lossy().into_owned();
    for piece in &mut bundle.pieces { piece.path = owner.path.join(&piece.path).to_string_lossy().into_owned(); }
    for stem in &mut bundle.audio_stems { stem.path = owner.path.join(&stem.path).to_string_lossy().into_owned(); }
    if let Some(path) = &mut bundle.srt_path { *path = owner.path.join(&*path).to_string_lossy().into_owned(); }
    Ok((bundle, owner))
}

fn do_render(ctx: &Ctx, plan: &RenderPlanR, tmp: &Path, out: &Path, ev: &Channel<RenderEvent>) -> Result<RenderResult, String> {
    validate_source_clock(plan)?;
    let has_time_map = plan.clips.iter().any(|c| c.time_map.is_some());
    if has_time_map && !plan.piece_clock { return Err("片段时间映射必须绑定piece时钟".into()); }
    let time_maps: Vec<Option<Vec<(f64, f64)>>> = plan.clips.iter().map(|c| {
        let Some(raw) = c.time_map.as_ref() else { return Ok(None); };
        let duration = c.dur_sec.unwrap_or(c.out_sec.unwrap_or(0.0) - c.in_sec.unwrap_or(0.0));
        let points: Vec<(f64, f64)> = raw.iter().map(|p| (p.source_sec, p.target_sec)).collect();
        media_time_map::validate(&points, duration).map(Some)
    }).collect::<Result<_, String>>()?;
    ctx.check()?;
    // 含map的clip先一次性映射到完整target时钟；之后标题piece只裁这个规范化副本，避免逐点帧量化累加。
    let mut mapped_inputs: Vec<Option<PathBuf>> = Vec::with_capacity(plan.clips.len());
    for (i, c) in plan.clips.iter().enumerate() {
        let Some(points) = &time_maps[i] else { mapped_inputs.push(None); continue; };
        let mapped = tmp.join(format!("time_map_{:04}.mp4", i));
        let duration = points[points.len() - 1].1;
        let with_audio = if c.muted || c.volume <= 0.001 { false } else {
            let probe = crate::media_probe::media_probe(c.path.clone(), Some(ctx.ffmpeg.clone())).map_err(|e| format!("时间映射音轨探测失败：{}", e))?;
            ctx.check()?;
            probe.has_audio.ok_or("时间映射音轨探测未确认，未回退为静音")?
        };
        let graph = media_time_map::filter_graph(points, plan.fps.max(1.0), with_audio)?;
        let mut args = vec!["-hide_banner".to_string()];
        let in_sec = c.in_sec.unwrap_or(0.0);
        let out_sec = c.out_sec.unwrap_or(in_sec + duration);
        if in_sec > 0.001 { args.extend(["-ss".into(), format!("{in_sec:.12}")]); }
        if out_sec > 0.001 { args.extend(["-to".into(), format!("{out_sec:.12}")]); }
        args.extend(["-i".into(), c.path.clone(), "-filter_complex".into(), graph, "-map".into(), "[v]".into()]);
        if with_audio { args.extend(["-map".into(), "[a]".into()]); } else { args.push("-an".into()); }
        args.extend(["-c:v".into(), "libx264".into(), "-preset".into(), "veryfast".into(), "-crf".into(), "20".into(), "-pix_fmt".into(), "yuv420p".into(), "-r".into(), format!("{:.12}", plan.fps.max(1.0)), "-t".into(), format!("{duration:.12}")]);
        if with_audio { args.extend(["-c:a".into(), "aac".into(), "-ar".into(), "48000".into(), "-ac".into(), "2".into()]); }
        args.push(mapped.to_string_lossy().into_owned());
        ctx.run(&args, duration, ev, &format!("时间映射片段 {}/{}", i + 1, plan.clips.len()))?;
        mapped_inputs.push(Some(mapped));
    }
    ctx.check()?;
    if plan.retain_pieces {
        if let Ok(meta) = fs::symlink_metadata(out) { if !meta.is_file() || meta.file_type().is_symlink() { return Err("工程成片目标不是普通文件，未修改".into()); } }
        if let Ok(target) = out.canonicalize() {
            let input_matches = plan.clips.iter().map(|c| &c.path).chain(plan.audio.iter().map(|a| &a.path)).chain(plan.titles.iter().filter_map(|t| t.image_path.as_ref())).any(|p| Path::new(p).canonicalize().ok().as_ref() == Some(&target));
            if input_matches { return Err("工程成片输出与输入素材相同，未修改".into()); }
        }
    }
    let w = plan.width;
    let h = plan.height;
    let fps = plan.fps.max(1.0);
    let fit = fit_chain(&plan.fit, w, h);
    let mut seg_files: Vec<(f64, u8, String)> = Vec::new(); // (时间线位置, 类别: 0=标题 1=片段, 文件)

    // ① 片段裁切与规范化——按落在片段区间内的标题 atSec 切分子段，标题能真实插入视频中间（3.4）
    struct Piece {
        clip: usize,
        in_off: f64,
        out_off: f64,
        source_in_off: f64,
        source_out_off: f64,
        pos: f64,
        first: bool,
        last: bool,
        piece: usize,
        pieces: usize,
    }
    let mut piece_list: Vec<Piece> = Vec::new();
    let mut clip_start = 0.0f64;
    for (i, c) in plan.clips.iter().enumerate() {
        let d = c
            .dur_sec
            .unwrap_or((c.out_sec.unwrap_or(0.0) - c.in_sec.unwrap_or(0.0)).max(0.1));
        // 落在本片段区间内部的标题插入点（相对片段起点，去重排序；贴近两端的点不切）
        let mut cuts: Vec<f64> = plan
            .titles
            .iter()
            .map(|t| t.at_sec - clip_start)
            .filter(|off| *off > 0.05 && *off < d - 0.05)
            .collect();
        cuts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        cuts.dedup_by(|a, b| (*a - *b).abs() < 0.05);
        let mut bounds: Vec<f64> = Vec::with_capacity(cuts.len() + 2);
        bounds.push(0.0);
        bounds.extend(&cuts);
        bounds.push(d);
        let n = bounds.len() - 1;
        for k in 0..n {
            let (source_in_off, source_out_off) = if let Some(points) = &time_maps[i] {
                (media_time_map::source_at_target(points, bounds[k])?, media_time_map::source_at_target(points, bounds[k + 1])?)
            } else { (bounds[k], bounds[k + 1]) };
            piece_list.push(Piece {
                clip: i,
                in_off: bounds[k],
                out_off: bounds[k + 1],
                source_in_off,
                source_out_off,
                pos: clip_start + bounds[k],
                first: k == 0,
                last: k == n - 1,
                piece: k,
                pieces: n,
            });
        }
        clip_start += d;
    }

    // 与真实子段共用已累加时长，保留合法省略durSec、仅inSec/outSec的路径。
    let total = clip_start + plan.titles.iter().map(|t| t.dur_sec).sum::<f64>();
    let mut total = if total > 0.1 { total } else { 1.0 };
    if plan.piece_clock && piece_list.len() + plan.titles.len() > 512 { return Err("实际piece时钟片段数量超限".into()); }
    let mut piece_files = Vec::new();
    let mut title_files = Vec::new();
    let mut has_original_audio = false;
    for (idx, p) in piece_list.iter().enumerate() {
        let c = &plan.clips[p.clip];
        ctx.check()?;
        let seg_path = tmp.join(format!("seg_{:04}_{:02}.mp4", p.clip, p.piece));
        let dur = (p.out_off - p.in_off).max(0.1);
        let mut vf = fit.clone();
        vf.push_str(&transform_chain(c));
        // 淡入淡出：显式 fade 只作用于片段首/末子段；转场淡化（上段声明 fade → 本段淡入，本段声明 fade 且非末段 → 末段淡出）同理，不叠加
        if p.first {
            if let Some(fi) = c.fade_in.filter(|v| *v > 0.0) {
                vf.push_str(&format!(",fade=t=in:st=0:d={:.3}", fi.min(dur)));
            }
            if p.clip > 0 && plan.clips[p.clip - 1].transition.as_deref() == Some("fade") && c.fade_in.is_none() {
                let td = c.transition_dur.unwrap_or(0.5).clamp(0.1, 2.0).min(dur);
                vf.push_str(&format!(",fade=t=in:st=0:d={:.3}", td));
            }
        }
        if p.last {
            if let Some(fo) = c.fade_out.filter(|v| *v > 0.0) {
                vf.push_str(&format!(",fade=t=out:st={:.3}:d={:.3}", (dur - fo).max(0.0), fo));
            }
            if c.transition.as_deref() == Some("fade") && p.clip + 1 < plan.clips.len() && c.fade_out.is_none() {
                let td = c.transition_dur.unwrap_or(0.5).clamp(0.1, 2.0).min(dur);
                vf.push_str(&format!(",fade=t=out:st={:.3}:d={:.3}", (dur - td).max(0.0), td));
            }
        }
        // concat要求每个输入同一流布局；mute/确实无音轨只在内部子段补有界静音。
        let keep_audio = if c.muted || c.volume <= 0.001 {
            false
        } else {
            let probe = crate::media_probe::media_probe(c.path.clone(), Some(ctx.ffmpeg.clone()))
                .map_err(|e| format!("裁切片段 {}/{} 音轨探测失败：{}", p.clip + 1, plan.clips.len(), e))?;
            ctx.check()?;
            match probe.has_audio {
                Some(value) => value,
                None => {
                    // 先保留源文件真正的FFmpeg诊断；即使零时长读取成功也不把探测未知当无声。
                    ctx.run(&["-hide_banner".into(), "-i".into(), c.path.clone(), "-t".into(), "0".into(), "-f".into(), "null".into(), "-".into()], 0.0, ev, "裁切片段音轨核对")?;
                    return Err("裁切片段音轨探测未确认，未回退为静音".into());
                }
            }
        };
        has_original_audio |= keep_audio;
        let mut args: Vec<String> = vec!["-hide_banner".into()];
        // 子段取自源文件的绝对位置：in_sec/out_sec + 子段偏移
        // 映射副本已经是target时钟；标题分片只裁副本，不再次映射原素材。
        let mapped_input = mapped_inputs[p.clip].as_ref();
        let (src_in, src_out) = if mapped_input.is_some() {
            (p.in_off, p.out_off)
        } else { (c.in_sec.unwrap_or(0.0) + p.source_in_off, c.in_sec.unwrap_or(0.0) + p.source_out_off) };
        if src_in > 0.001 {
            args.extend(["-ss".into(), if time_maps[p.clip].is_some() { format!("{:.12}", src_in) } else { format!("{:.3}", src_in) }]);
        }
        if src_out > 0.001 {
            args.extend(["-to".into(), if time_maps[p.clip].is_some() { format!("{:.12}", src_out) } else { format!("{:.3}", src_out) }]);
        }
        // 保留FFmpeg原自动选流（默认音轨/最佳视频）；静音只禁用本次源输入音频。
        if !keep_audio {
            args.push("-an".into());
        }
        args.push("-i".into());
        args.push(mapped_input.map(|path| path.to_string_lossy().into_owned()).unwrap_or_else(|| c.path.clone()));
        if !keep_audio {
            args.extend(["-f".into(), "lavfi".into(), "-t".into(), format!("{:.3}", dur), "-i".into(), "anullsrc=r=48000:cl=stereo".into()]);
        }
        args.extend(["-vf".into(), vf]);
        let volume = if keep_audio && (c.volume - 1.0).abs() > 0.01 { format!("volume={:.3},", c.volume) } else { String::new() };
        // 原声已在整clip映射时变速；这里只沿旧路径施加一次音量与目标时长。
        let audio = format!("{}apad,atrim=duration={:.3}", volume, dur);
        args.extend([
            "-af".into(), audio,
            "-t".into(), if time_maps[p.clip].is_some() { format!("{:.12}", dur) } else { format!("{:.3}", dur) },
        ]);
        args.extend([
            "-c:v".into(), "libx264".into(),
            "-preset".into(), "veryfast".into(),
            "-crf".into(), "20".into(),
            "-pix_fmt".into(), "yuv420p".into(),
            "-r".into(), format!("{:.3}", fps),
            "-c:a".into(), "aac".into(),
            "-ar".into(), "48000".into(),
            "-ac".into(), "2".into(),
        ]);
        args.push(seg_path.to_string_lossy().into_owned());
        let label = if p.pieces > 1 {
            format!("裁切片段 {}/{}（子段 {}/{}）", p.clip + 1, plan.clips.len(), p.piece + 1, p.pieces)
        } else {
            format!("裁切片段 {}/{}", p.clip + 1, plan.clips.len())
        };
        let _ = ev.send(RenderEvent { msg: label.clone(), pct: Some(((total - dur) / total * 100.0).clamp(0.0, 99.0)) });
        ctx.run(&args, dur, ev, &label)?;
        piece_files.push(seg_path.to_string_lossy().into_owned());
        seg_files.push((p.pos, 1u8, seg_path.to_string_lossy().into_owned()));
    }

    // ② 标题卡（黑场 / 标题文字 / 图片卡）
    for (i, t) in plan.titles.iter().enumerate() {
        ctx.check()?;
        let seg_path = tmp.join(format!("title_{:04}.mp4", i));
        let mut args: Vec<String> = match t.kind.as_str() {
            "black" => vec![
                "-f".into(), "lavfi".into(),
                "-i".into(), format!("color=c=black:s={w}x{h}:d={:.3}:r={:.3}", t.dur_sec.max(0.2), fps),
                "-f".into(), "lavfi".into(),
                "-i".into(), "anullsrc=r=48000:cl=stereo".into(),
                "-shortest".into(),
                "-c:v".into(), "libx264".into(), "-preset".into(), "veryfast".into(),
                "-pix_fmt".into(), "yuv420p".into(),
                "-c:a".into(), "aac".into(),
            ],
            "image" if t.image_path.as_deref().map(|p| Path::new(p).is_file()).unwrap_or(false) => vec![
                "-loop".into(), "1".into(),
                "-t".into(), format!("{:.3}", t.dur_sec.max(0.2)),
                "-i".into(), t.image_path.clone().unwrap(),
                "-f".into(), "lavfi".into(),
                "-i".into(), "anullsrc=r=48000:cl=stereo".into(),
                "-vf".into(), fit.clone(),
                "-r".into(), format!("{:.3}", fps),
                "-c:v".into(), "libx264".into(), "-preset".into(), "veryfast".into(),
                "-pix_fmt".into(), "yuv420p".into(),
            ],
            _ => {
                // 标题卡：黑底白字（微软雅黑/黑体，缺字体退化为黑场）
                let font = ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf"]
                    .iter()
                    .find(|f| Path::new(f).is_file());
                let mut a: Vec<String> = vec![
                    "-f".into(), "lavfi".into(),
                    "-i".into(), format!("color=c=black:s={w}x{h}:d={:.3}:r={:.3}", t.dur_sec.max(0.5), fps),
                    "-f".into(), "lavfi".into(),
                    "-i".into(), "anullsrc=r=48000:cl=stereo".into(),
                ];
                if let Some(f) = font {
                    let safe = t.text.clone().unwrap_or_default()
                        .replace(['\\', ':', '\'', '%'], "");
                    a.push("-vf".into());
                    a.push(format!(
                        "drawtext=fontfile='{}':text='{}':fontcolor=white:fontsize={}:x=(w-text_w)/2:y=(h-text_h)/2",
                        esc(f), safe, h / 12
                    ));
                } else {
                    let _ = ev.send(RenderEvent { msg: "未找到中文字体，标题卡退化为黑场".into(), pct: None });
                }
                a.extend([
                    "-shortest".into(),
                    "-c:v".into(), "libx264".into(), "-preset".into(), "veryfast".into(),
                    "-pix_fmt".into(), "yuv420p".into(),
                    "-c:a".into(), "aac".into(),
                ]);
                a
            }
        };
        args.extend([
            "-map".into(), "0:v:0".into(), "-map".into(), "1:a:0".into(),
            "-c:a".into(), "aac".into(), "-ar".into(), "48000".into(), "-ac".into(), "2".into(),
            "-t".into(), format!("{:.3}", t.dur_sec.max(0.1)),
        ]);
        args.push(seg_path.to_string_lossy().into_owned());
        ctx.run(&args, t.dur_sec, ev, &format!("标题卡 {}/{}", i + 1, plan.titles.len()))?;
        // atSec 参与时间线排序（3.4）：此前标题卡永远排到片尾，at_sec 从未被使用
        title_files.push(seg_path.to_string_lossy().into_owned());
        seg_files.push((t.at_sec.max(0.0), 0u8, seg_path.to_string_lossy().into_owned()));
    }

    if !seg_files.iter().any(|(_, tag, _)| *tag == 1u8) {
        return Err("没有可渲染的片段（采用版本缺失或资产文件不可读）".into());
    }
    // 时间线语义（3.4）：标题卡按 atSec 与片段按故事顺序统一编排，不再「片段全在前、标题全在后」
    seg_files.sort_by(|a, b| {
        a.0.partial_cmp(&b.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.1.cmp(&b.1))
    });

    // 每次渲染仅探测一次实际piece/卡钟；所有绑定音轨和自动字幕共用，包含编码帧量化。
    let mut physical = Vec::new();
    let mut retained_pieces = Vec::new();
    if plan.piece_clock {
        let mut cursor = 0.0;
        for (_, tag, file) in &seg_files {
            ctx.check()?;
            let probe = crate::media_probe::media_probe(file.clone(), Some(ctx.ffmpeg.clone())).map_err(|e| format!("实际piece时钟探测失败：{}", e))?;
            ctx.check()?;
            let dur = probe.duration_sec.filter(|v| v.is_finite() && *v > 0.0).ok_or("实际piece缺有效时长")?;
            if probe.corrupt == Some(true) { return Err("实际piece已损坏，不能建立时钟".into()); }
            if *tag == 1 {
                let index = piece_files.iter().position(|p| p == file).ok_or("实际piece归属缺失")?;
                let piece = &piece_list[index];
                physical.push(PhysicalPiece { clip: piece.clip, from: piece.pos, to: piece.pos + (piece.out_off - piece.in_off).min(dur), at: cursor });
            }
            if plan.retain_pieces {
                let (source_kind, source_index, start, end) = if *tag == 1 {
                    let index = piece_files.iter().position(|p| p == file).ok_or("工程piece归属缺失")?;
                    let p = &piece_list[index]; ("clip", p.clip, Some(p.source_in_off), Some(p.source_out_off))
                } else { ("title", title_files.iter().position(|p| p == file).ok_or("工程标题归属缺失")?, None, None) };
                retained_pieces.push(EditingPiece { path: file.clone(), at_sec: cursor, dur_sec: dur, source_kind: source_kind.into(), source_index, bytes: 0, sha256: String::new(), source_start_sec: start, source_end_sec: end });
            }
            cursor += dur;
        }
        if !cursor.is_finite() || cursor <= 0.0 { return Err("实际piece总时钟无效".into()); }
        total = cursor;
    }

    // ③ concat 拼接
    ctx.check()?;
    let list_path = tmp.join("concat.txt");
    let list_txt = seg_files
        .iter()
        .map(|(_, _, f)| format!("file '{}'\n", f.replace('\'', "'\\''")))
        .collect::<String>();
    fs::write(&list_path, list_txt).map_err(|e| format!("拼接清单写入失败：{}", e))?;
    let concat_out = tmp.join("concat.mp4");
    let concat_args: Vec<String> = vec![
        "-hide_banner".into(),
        "-f".into(), "concat".into(),
        "-safe".into(), "0".into(),
        "-i".into(), list_path.to_string_lossy().into_owned(),
        "-c".into(), "copy".into(),
        concat_out.to_string_lossy().into_owned(),
    ];
    ctx.run(&concat_args, total, ev, "拼接片段")?;

    // ④ 音频混合（adelay 定位 + 音量/淡化 + amix + 峰值保护）；静音轨直接不进混音
    let active_audio: Vec<&AudioR> = plan.audio.iter().filter(|a| !a.muted).collect();
    let mut stem_files = Vec::new();
    let active_indices: Vec<usize> = plan.audio.iter().enumerate().filter(|(_, a)| !a.muted).map(|(i, _)| i).collect();
    let mix_path: Option<PathBuf> = if !active_audio.is_empty() {
        ctx.check()?;
        let mut args: Vec<String> = vec!["-hide_banner".into()];
        let mut chain: Vec<String> = Vec::new();
        let mut source_durations: HashMap<String, f64> = HashMap::new();
        for (i, a) in active_audio.iter().enumerate() {
            args.extend(["-i".into(), a.path.clone()]);
            if let (Some(index), Some(origin)) = (a.source_clip_index, a.source_start_sec) {
                // 不以计划/裁短视频时长冒认音频EOF。每个实际视频piece只读取对应源音频窗口。
                let origin=origin+a.source_offset_sec.unwrap_or(0.);
                let chunks: Vec<(f64, f64, f64)> = physical.iter().filter(|p| p.clip >= index && p.to>origin)
                    .map(|p| ((p.from - origin).max(0.0), p.to - origin, p.at + (origin-p.from).max(0.0))).collect();
                if chunks.is_empty() || chunks.len() > 512 { return Err("绑定音轨实际分段数量无效".into()); }
                let mut source = format!("[{}:a]asetpts=PTS-STARTPTS,volume={:.6}", i, a.volume);
                if let Some(fi) = a.fade_in.filter(|v| *v > 0.01) { source.push_str(&format!(",afade=t=in:st=0:d={:.6}", fi)); }
                if let Some(fo) = a.fade_out.filter(|v| *v > 0.01) {
                    let src = if let Some(dur) = source_durations.get(&a.path) { *dur } else {
                        ctx.check()?;
                        let dur = media_duration(ctx, &a.path, std::time::Duration::from_secs(10))?.filter(|v| v.is_finite() && *v > 0.0).ok_or("绑定音轨淡出缺实际音频时长，不能猜测终点")?;
                        ctx.check()?; source_durations.insert(a.path.clone(), dur); dur
                    };
                    let last = chunks.iter().map(|c| c.1).fold(0.0, f64::max).min(src);
                    source.push_str(&format!(",afade=t=out:st={:.6}:d={:.6}", (last - fo).max(0.0), fo));
                }
                if chunks.len() > 1 { source.push_str(&format!(",asplit={}", chunks.len())); }
                for j in 0..chunks.len() { source.push_str(&format!("[s{}_{}]", i, j)); }
                chain.push(source);
                for (j, (start, end, at)) in chunks.iter().enumerate() {
                    let dur = end - start;
                    chain.push(format!("[s{}_{}]atrim=start={:.9}:end={:.9},asetpts=PTS-STARTPTS,apad=whole_dur={:.9},atrim=duration={:.9},adelay={}|{}[p{}_{}]", i, j, start, end, dur, dur, (at * 1000.0).round() as i64, (at * 1000.0).round() as i64, i, j));
                }
                let labels = (0..chunks.len()).map(|j| format!("[p{}_{}]", i, j)).collect::<String>();
                chain.push(if chunks.len() == 1 { format!("{}anull[a{}]", labels, i) } else { format!("{}amix=inputs={}:duration=longest:normalize=0[a{}]", labels, chunks.len(), i) });
                continue;
            }
            let mut f = String::new();
            if a.at_sec > 0.01 {
                let ms = (a.at_sec * 1000.0).round() as i64;
                f.push_str(&format!("[{i}:a]adelay={ms}|{ms}"));
            } else {
                f.push_str(&format!("[{i}:a]anull"));
            }
            if (a.volume - 1.0).abs() > 0.01 {
                f.push_str(&format!(",volume={:.3}", a.volume));
            }
            if let Some(fi) = a.fade_in.filter(|v| *v > 0.01) {
                // afade 在 adelay 之后：淡入起点必须是延迟后的可听起点（st=atSec），否则在静音段里淡完
                let st = if a.at_sec > 0.01 { a.at_sec } else { 0.0 };
                f.push_str(&format!(",afade=t=in:st={st:.3}:d={fi:.3}"));
            }
            if let Some(fo) = a.fade_out.filter(|v| *v > 0.01) {
                // 淡出时基修正（3.4）：此前用 at_sec - fo，延迟音轨会在出声前就完成淡出。
                // 有效可听终点 = min(素材时长, 总片长 - atSec) + atSec；素材时长探测失败回退为总片长
                let src = media_duration(ctx, &a.path, std::time::Duration::from_secs(10))?.unwrap_or_else(|| (total - a.at_sec.max(0.0)).max(1.0));
                let audible_end = (a.at_sec.max(0.0) + src).min(total.max(a.at_sec.max(0.0) + fo + 0.1));
                let st = (audible_end - fo).max(a.at_sec.max(0.0));
                f.push_str(&format!(",afade=t=out:st={st:.3}:d={fo:.3}"));
            }
            f.push_str(&format!("[a{i}]"));
            chain.push(f);
        }
        if plan.retain_pieces {
            for (i, a) in active_audio.iter().enumerate().filter(|(_, a)| a.volume > 0.001) {
                chain.push(format!("[a{}]asplit=2[m{}][raw_stem{}];[raw_stem{}]apad,atrim=duration={:.9},asetpts=N/SR/TB[stem{}]", i, i, i, i, total, i));
                stem_files.push((active_indices[i], tmp.join(format!("stem_{:04}.wav", active_indices[i])), i));
                let _ = a;
            }
        }
        chain.push(format!(
            "{}amix=inputs={}:duration=longest:normalize=0,alimiter=limit=0.95[aout]",
            (0..active_audio.len()).map(|i| if plan.retain_pieces && active_audio[i].volume > 0.001 { format!("[m{i}]") } else { format!("[a{i}]") }).collect::<String>(),
            active_audio.len()
        ));
        let out_mix = tmp.join("mix.wav");
        args.extend([
            "-filter_complex".into(), chain.join(";"),
            "-map".into(), "[aout]".into(),
            "-ar".into(), "48000".into(),
            "-ac".into(), "2".into(),
            out_mix.to_string_lossy().into_owned(),
        ]);
        for (_, file, i) in &stem_files {
            args.extend(["-map".into(), format!("[stem{}]", i), "-ar".into(), "48000".into(), "-ac".into(), "2".into(), file.to_string_lossy().into_owned()]);
        }
        ctx.run(&args, total, ev, "混合音频轨")?;
        Some(out_mix)
    } else {
        None
    };

    // 自动字幕用同一实际piece钟拆cue；无sourceCues时保留手写绝对SRT和旧直接行为。
    let actual_srt = if let Some(cues) = &plan.source_cues { Some(source_srt(cues, &physical, total)?) } else { plan.srt.clone() };
    let srt_path: Option<PathBuf> = if let Some(s) = actual_srt.as_ref().filter(|s| !s.trim().is_empty()) {
        let p = tmp.join("subs.srt"); fs::write(&p, s).map_err(|e| format!("字幕写入失败：{}", e))?; Some(p)
    } else { None };

    // 新piece路径先落同一物理钟的PCM混音。concat的AAC包含编码器延迟/重叠时间戳，
    // 不能直接作为最终amix主时钟，否则卡内漏音或尾音被截；旧无字段仍走原管线。
    let physical_audio = if plan.piece_clock && (mix_path.is_some() || has_original_audio) {
        ctx.check()?;
        let target = tmp.join("physical_audio.wav");
        let mut args = vec!["-hide_banner".into(), "-i".into(), concat_out.to_string_lossy().into_owned()];
        let normalize = format!("[0:a]aresample=async=1:first_pts=0,asetpts=N/SR/TB,apad,atrim=duration={:.9}", total);
        let filter = if let Some(mp) = &mix_path {
            args.extend(["-i".into(), mp.to_string_lossy().into_owned()]);
            format!("{}[va];[va][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95,asetpts=N/SR/TB[aout]", normalize)
        } else { format!("{},asetpts=N/SR/TB[aout]", normalize) };
        args.extend(["-filter_complex".into(), filter, "-map".into(), "[aout]".into(), "-ar".into(), "48000".into(), "-ac".into(), "2".into(), target.to_string_lossy().into_owned()]);
        ctx.run(&args, total, ev, "按实际piece时钟归整混音")?;
        Some(target)
    } else { None };

    // ⑥ 最终合成（混音 + 字幕烧录）
    ctx.check()?;
    let final_tmp = tmp.join("final.mp4");
    let has_sub = srt_path.is_some();
    let mut args: Vec<String> = vec!["-hide_banner".into()];
    if plan.piece_clock { args.push("-an".into()); }
    args.extend(["-i".into(), concat_out.to_string_lossy().into_owned()]);
    if let Some(mp) = physical_audio.as_ref().or(mix_path.as_ref()) {
        args.extend(["-i".into(), mp.to_string_lossy().into_owned()]);
    }
    if let Some(sp) = &srt_path {
        args.extend([
            "-vf".into(),
            format!(
                "{}{}",
                if plan.piece_clock { "setpts=PTS-STARTPTS," } else { "" },
                subtitle_filter(sp,w,h,plan.subtitle_style.as_ref())?
            ),
        ]);
    }
    if plan.piece_clock && !has_sub { args.extend(["-vf".into(), "setpts=PTS-STARTPTS".into()]); }
    if plan.piece_clock {
        args.extend(["-map".into(), "0:v:0".into()]);
        if physical_audio.is_some() { args.extend(["-map".into(), "1:a:0".into()]); } else { args.push("-an".into()); }
    } else if mix_path.is_some() {
        args.extend([
            "-filter_complex".into(),
            // 先按真实计划有界补齐原音输入，再混外音；不能在混后补静音掩盖已截断的尾音。
            format!("[0:a]apad,atrim=duration={:.3}[va];[va][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]", total),
            "-map".into(), "0:v".into(),
            "-map".into(), "[aout]".into(),
        ]);
    } else if has_original_audio {
        args.extend(["-map".into(), "0:v:0".into(), "-map".into(), "0:a:0".into()]);
    } else {
        // 中间静音轨只为concat布局；没有有效原音/外音时最终文件仍不伪造音轨。
        args.extend(["-map".into(), "0:v:0".into(), "-an".into()]);
    }
    args.push("-c:v".into());
    if has_sub || plan.piece_clock {
        args.extend([
            "libx264".into(), "-preset".into(), "veryfast".into(),
            "-crf".into(), "20".into(), "-pix_fmt".into(), "yuv420p".into(),
        ]);
    } else {
        args.push("copy".into());
    }
    args.extend([
        "-c:a".into(), "aac".into(),
        "-movflags".into(), "+faststart".into(),
        final_tmp.to_string_lossy().into_owned(),
    ]);
    ctx.run(&args, total, ev, "最终合成（混音/字幕/编码）")?;

    let mut retained = if plan.retain_pieces { Some(prepare_editing_bundle(ctx, out, retained_pieces, &stem_files, srt_path.as_deref(), total, fps, ev)?) } else { None };
    if plan.retain_pieces { let _ = ev.send(RenderEvent { msg: "工程素材已准备，写入成片".into(), pct: None }); ctx.check()?; }

    // 原子落位：全部成功才动目标位置；旧成片先挪进临时目录（失败可回滚），rename 失败退化 copy
    let mut backup: Option<PathBuf> = None;
    if out.exists() {
        let bak = tmp.join("old_output.bak");
        fs::rename(out, &bak).map_err(|e| format!("旧成片备份失败：{}", e))?;
        backup = Some(bak);
    }
    let place = |src: &Path| -> Result<(), String> {
        if fs::rename(src, out).is_ok() {
            return Ok(());
        }
        fs::copy(src, out).map(|_| ()).map_err(|e| format!("成片写入失败：{}", e))
    };
    let placement = place(&final_tmp).and_then(|_| if plan.retain_pieces { ctx.check() } else { Ok(()) });
    if let Err(e) = placement {
        if plan.retain_pieces && out.is_file() { let _ = fs::remove_file(out); }
        if let Some(bak) = backup.filter(|b| b.exists()) {
            if plan.retain_pieces {
                if let Err(rollback) = fs::rename(&bak, out) { return Err(format!("成片失败且旧文件回滚失败，备份保留于 {}：{}", bak.display(), rollback)); }
            } else { let _ = fs::rename(&bak, out); } // 回滚旧成片
        }
        return Err(e);
    }
    let _ = ev.send(RenderEvent { msg: "渲染完成".into(), pct: Some(100.0) });
    let editing_bundle = retained.as_mut().map(|(bundle, owner)| { owner.keep = true; bundle.clone() });
    Ok(RenderResult { out_path: out.to_string_lossy().into_owned(), duration_sec: total, piece_clock_version: if plan.piece_clock { Some(1) } else { None }, time_map_version: if plan.clips.iter().any(|c| c.time_map.is_some()) { Some(1) } else { None }, editing_bundle_version: if plan.retain_pieces { Some(1) } else { None }, editing_bundle })
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRIVATE_TEXT: &str = "MOMO_PRIVATE_TITLE_AND_STORY_BODY";

    struct TestFiles {
        root: PathBuf,
        keep: bool,
    }

    impl TestFiles {
        fn new(label: &str) -> Self {
            let evidence = std::env::var_os("MOMO_MEDIA_RENDER_TEST_DIR");
            let base = evidence.as_ref().map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
            let root = base.join(format!("momo_media_render_{}_{}_{}", std::process::id(), ts(), label));
            fs::create_dir_all(&root).expect("创建本轮媒体测试目录");
            Self { root, keep: evidence.is_some() }
        }
    }

    impl Drop for TestFiles {
        fn drop(&mut self) {
            if !self.keep {
                let _ = fs::remove_dir_all(&self.root);
            }
        }
    }

    fn context() -> Ctx {
        let located = media_locate(None).expect("定位已安装的 FFmpeg");
        Ctx {
            ffmpeg: located.ffmpeg.expect("本机真实 FFmpeg 是渲染验收前提，不下载替代工具"),
            cancelled: Arc::new(AtomicBool::new(false)),
            pids: Arc::new(Mutex::new(Vec::new())),
        }
    }

    fn fixture(ctx: &Ctx, args: &[&str], output: &Path) {
        let result = Command::new(&ctx.ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-y"])
            .args(args)
            .arg(output)
            .output()
            .expect("运行已安装 FFmpeg 生成极小本地测试媒体");
        assert!(result.status.success(), "生成媒体失败：{}", String::from_utf8_lossy(&result.stderr));
    }

    fn example(ctx: &Ctx, files: &TestFiles) -> RenderPlanR {
        let first = files.root.join("first.mp4");
        let second = files.root.join("second.mp4");
        let audio = files.root.join("voice.wav");
        for (path, color) in [(&first, "color=c=red:s=320x180:r=10:d=0.5"), (&second, "color=c=blue:s=320x180:r=10:d=0.5")] {
            fixture(ctx, &[
                "-f", "lavfi", "-i", color, "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=0.5",
                "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-ac", "2",
                "-metadata", &format!("comment={PRIVATE_TEXT}"),
            ], path);
        }
        fixture(ctx, &["-f", "lavfi", "-i", "sine=frequency=660:sample_rate=48000:duration=1.5", "-ac", "2"], &audio);
        let clips = [first, second].map(|path| serde_json::json!({"path":path,"inSec":0,"outSec":0.5,"durSec":0.5,"volume":1,"muted":false}));
        serde_json::from_value(serde_json::json!({
            "clips": clips,
            "audio": [{"path":audio,"atSec":0,"volume":0.2,"muted":false}],
            "titles": [], "srt":"1\n00:00:00,000 --> 00:00:00,900\n验收字幕\n",
            "width":320,"height":180,"fps":10,"fit":"contain",
        })).expect("前端同形的真实渲染计划")
    }

    fn render_and_decode(with_title: bool) {
        let ctx = context();
        let files = TestFiles::new(if with_title { "title" } else { "clips" });
        let mut plan = example(&ctx, &files);
        if with_title {
            // 使用前端实际 IPC 字段，避免仅用 Rust 构造器掩盖反序列化错误。
            plan.titles.push(serde_json::from_value(serde_json::json!({
                "atSec":0.5,"durSec":0.5,"kind":"title","text":"验收标题","imagePath":null,
            })).expect("标题卡 camelCase IPC 字段必须可读取"));
        }
        let tmp = files.root.join("render");
        fs::create_dir_all(&tmp).unwrap();
        let out = files.root.join("delivered.mp4");
        let channel = Channel::new(|_| Ok(()));
        let duration = do_render(&ctx, &plan, &tmp, &out, &channel).expect("真实 FFmpeg 管线必须交付成片");
        assert!(out.is_file(), "成片必须真实存在");
        let probe = crate::media_probe::media_probe(out.to_string_lossy().into_owned(), None).expect("真实 ffprobe 可读取成片");
        assert_eq!((probe.width, probe.height), (Some(320), Some(180)));
        assert_eq!(probe.has_audio, Some(true));
        assert_eq!(probe.corrupt, Some(false));
        assert!((probe.duration_sec.unwrap() - duration.duration_sec).abs() < 0.3, "成片时长必须符合片段与标题卡总长：{probe:?}");
        let decoded = Command::new(&ctx.ffmpeg).args(["-v", "error", "-i"]).arg(&out).args(["-f", "null", "-"]).output().unwrap();
        assert!(decoded.status.success(), "实际逐帧解码失败：{}", String::from_utf8_lossy(&decoded.stderr));
        assert!(decoded.stderr.is_empty(), "实际逐帧解码不应报告损坏");
        assert!(ctx.pids.lock().unwrap().is_empty(), "已结束进程必须从任务账本移除");
        println!("真实成片：{}；ffprobe={probe:?}；逐帧解码通过", out.display());
    }

    #[test]
    fn media_render_two_clips_audio_and_subtitles_decode() {
        render_and_decode(false);
    }

    #[test]
    fn media_render_frontend_title_payload_and_full_chain_decode() {
        render_and_decode(true);
    }

    #[test]
    fn media_render_failure_reports_real_stderr() {
        let ctx = context();
        let files = TestFiles::new("missing");
        let mut plan = example(&ctx, &files);
        plan.clips[0].path = files.root.join("missing-input.mp4").to_string_lossy().into_owned();
        let channel = Channel::new(|_| Ok(()));
        let error = do_render(&ctx, &plan, &files.root, &files.root.join("missing-result.mp4"), &channel).unwrap_err();
        assert!(error.contains("裁切片段"), "保留中文步骤上下文：{error}");
        assert!(error.contains("No such file or directory") || error.contains("Error opening input"), "必须包含真实 FFmpeg 文件诊断：{error}");
        println!("真实失败诊断：{error}");
    }

    #[test]
    fn media_render_stderr_is_bounded_and_does_not_echo_private_text() {
        let ctx = context();
        let files = TestFiles::new("diagnostics");
        let plan = example(&ctx, &files);
        let channel = Channel::new(|_| Ok(()));
        let filter = format!("drawtext=text='{PRIVATE_TEXT}':momo_unknown_option=1");
        let error = ctx.run(&["-hide_banner".into(), "-i".into(), plan.clips[0].path.clone(), "-vf".into(), filter, "-f".into(), "null".into(), "-".into()], 1.0, &channel, "诊断正文保护").unwrap_err();
        assert!(error.contains("Option not found") || error.contains("momo_unknown_option"), "必须保留真正的滤镜错误：{error}");
        assert!(!error.contains(PRIVATE_TEXT), "错误不能回显标题或源媒体正文元数据");
        let error = ctx.run(&["-f".into(), "lavfi".into(), "-i".into(), "color=s=32x32:d=0.1".into(), "-vf".into(), format!("momo_missing_filter_{}", "x".repeat(12000)), "-f".into(), "null".into(), "-".into()], 0.1, &channel, "有界诊断").unwrap_err();
        assert!(error.len() <= 8704, "FFmpeg 错误尾部必须有界：{}", error.len());
        assert!(error.contains("Filter not found") || error.contains("No such filter"), "截断后仍须保留末尾真实错误");
        assert!(ctx.pids.lock().unwrap().is_empty());
        println!("有界真实诊断字节数：{}；无正文回显", error.len());
    }
}
