use crate::media_process::{spawn_media_with_options, MediaPipes, MediaSpawnOptions};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::{Cursor, Read},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, LazyLock, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{ipc::Channel, AppHandle, Manager};

type Result<T> = std::result::Result<T, String>;
const SVG_LIMIT: usize = 32 * 1024 * 1024;
const PROBE: Duration = Duration::from_secs(3);
const TRACE: Duration = Duration::from_secs(300);
const SVG_NS: &str = "http://www.w3.org/2000/svg";
const POTRACE_DTD: &str = "<!DOCTYPE svg PUBLIC \"-//W3C//DTD SVG 20010904//EN\" \"http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd\">";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Inkvec,
    Potrace,
}
impl Engine {
    fn name(self) -> &'static str {
        match self {
            Self::Inkvec => "inkvec.exe",
            Self::Potrace => "potrace.exe",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Quality,
    Balanced,
    Fast,
}

#[derive(Deserialize)]
struct Crop {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    engine: Engine,
    custom_binary_path: Option<String>,
    mode: Option<Mode>,
    max_dim: Option<u32>,
    min_area: Option<f64>,
    max_colors: Option<u32>,
    color_merge: Option<f64>,
    no_background: Option<bool>,
    threshold: Option<u32>,
    invert: Option<bool>,
    turdsize: Option<u32>,
    crop: Option<Crop>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceResult {
    svg: String,
    preview_png_base64: String,
    width: u32,
    height: u32,
    original_width: u32,
    original_height: u32,
    path_count: usize,
    elapsed_ms: u128,
    rmse: f64,
    edge_iou: f64,
    alpha_iou: f64,
    binary_version: Option<String>,
    engine: Engine,
}

#[derive(Serialize)]
struct Status {
    available: bool,
    path: Option<PathBuf>,
    source: Option<&'static str>,
    version: Option<String>,
    message: String,
}

static TASKS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = LazyLock::new(Default::default);
static ATTEMPT: AtomicU64 = AtomicU64::new(0);

fn valid_id(id: &str) -> bool {
    let upper = id.to_ascii_uppercase();
    id.len() <= 96
        && id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        && !matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        && !(upper.len() == 4
            && (upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper.as_bytes()[3].is_ascii_digit())
}

struct Task {
    key: String,
    cancelled: Arc<AtomicBool>,
}
impl Task {
    fn register(id: &str) -> Result<Self> {
        if !valid_id(id) {
            return Err("矢量任务 ID 不合法".into());
        }
        let key = id.to_ascii_lowercase();
        let mut tasks = TASKS.lock().unwrap_or_else(|error| error.into_inner());
        if tasks.contains_key(&key) {
            return Err("同 ID 的矢量任务正在运行".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        tasks.insert(key.clone(), cancelled.clone());
        Ok(Self { key, cancelled })
    }
}
impl Drop for Task {
    fn drop(&mut self) {
        TASKS
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&self.key);
    }
}

#[tauri::command]
pub fn vector_external_cancel(task_id: String) -> bool {
    if let Some(flag) = TASKS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .get(&task_id.to_ascii_lowercase())
    {
        flag.store(true, Ordering::Relaxed);
        true
    } else {
        false
    }
}

pub fn stop_all() {
    for flag in TASKS
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .values()
    {
        flag.store(true, Ordering::Relaxed);
    }
}

fn check_cancel(flag: &AtomicBool) -> Result<()> {
    if flag.load(Ordering::Relaxed) {
        Err("矢量任务已取消".into())
    } else {
        Ok(())
    }
}

fn local_absolute(path: &Path) -> bool {
    use std::path::Prefix;
    let mut components = path.components();
    matches!(components.next(), Some(Component::Prefix(part)) if matches!(part.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        && matches!(components.next(), Some(Component::RootDir))
        && components.all(|part| matches!(part, Component::Normal(name) if !name.to_string_lossy().contains([':', '\0', '"'])))
}

fn checked_file(path: &Path, extensions: &[&str]) -> Result<PathBuf> {
    let allowed = |candidate: &Path| {
        candidate
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| {
                extensions
                    .iter()
                    .any(|allowed| ext.eq_ignore_ascii_case(allowed))
            })
    };
    if !local_absolute(path) || !allowed(path) {
        return Err("必须提供本机盘符下、扩展名符合要求的绝对文件路径".into());
    }
    let resolved = path
        .canonicalize()
        .map_err(|error| format!("无法访问文件：{error}"))?;
    if !local_absolute(&resolved) || !allowed(&resolved) || !resolved.is_file() {
        return Err("解析后的路径不是允许的本机文件".into());
    }
    Ok(resolved)
}

fn resolve(
    engine: Engine,
    custom: Option<&str>,
    resource: Option<&Path>,
) -> Result<(PathBuf, &'static str)> {
    if let Some(custom) = custom {
        return checked_file(Path::new(custom), &["exe"]).map(|path| (path, "custom"));
    }
    let mut candidates = Vec::new();
    if let Some(resource) = resource {
        candidates.push((resource.join("vector"), "resource"));
    }
    if cfg!(debug_assertions) {
        let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
        candidates.push((manifest.join("target/debug/vector"), "debug"));
        if let Some(project) = manifest.parent() {
            candidates.push((project.join("work/tools/vector"), "debug"));
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        candidates.extend(std::env::split_paths(&path).map(|dir| (dir, "path")));
    }
    candidates
        .into_iter()
        .find_map(|(dir, source)| {
            checked_file(&dir.join(engine.name()), &["exe"])
                .ok()
                .map(|path| (path, source))
        })
        .ok_or_else(|| format!("未找到 {}，请配置本机可执行文件路径", engine.name()))
}

fn log_bytes(mut pipe: impl Read) -> Vec<u8> {
    let mut output = Vec::new();
    let _ = pipe.by_ref().take(256 * 1024).read_to_end(&mut output);
    let _ = std::io::copy(&mut pipe, &mut std::io::sink());
    output
}

fn run_process(
    binary: &Path,
    args: &[String],
    cwd: Option<&Path>,
    flag: &AtomicBool,
    timeout: Duration,
) -> Result<String> {
    check_cancel(flag)?;
    let threads = thread::available_parallelism()
        .map_or(1, |count| count.get().min(8))
        .to_string();
    let executable = binary.to_str().ok_or("可执行文件路径编码不受支持")?;
    let mut child = spawn_media_with_options(
        executable,
        args,
        MediaPipes::Both,
        MediaSpawnOptions {
            cwd,
            env_overrides: &[("RAYON_NUM_THREADS", &threads)],
            ..Default::default()
        },
    )
    .map_err(|error| format!("无法启动外部工具：{error}"))?;
    let stdout = child
        .stdout
        .take()
        .map(|pipe| thread::spawn(move || log_bytes(pipe)));
    let stderr = child
        .stderr
        .take()
        .map(|pipe| thread::spawn(move || log_bytes(pipe)));
    let deadline = Instant::now() + timeout;
    let status = loop {
        if let Err(error) = check_cancel(flag) {
            break Err(error);
        }
        if Instant::now() >= deadline {
            break Err(format!("外部工具运行超时（{} 秒）", timeout.as_secs()));
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(20)),
            Err(error) => break Err(format!("无法读取工具退出状态：{error}")),
        }
    };
    let _ = child.kill();
    let _ = child.wait();
    drop(child);
    let collect = |reader: Option<thread::JoinHandle<Vec<u8>>>| {
        reader
            .and_then(|reader| reader.join().ok())
            .unwrap_or_default()
    };
    let stdout = collect(stdout);
    let stderr = collect(stderr);
    let status = status?;
    let out = String::from_utf8_lossy(&stdout);
    let err = String::from_utf8_lossy(&stderr);
    if !status.success() {
        return Err(format!(
            "外部工具失败（{status}）：{}",
            err.trim().chars().take(600).collect::<String>()
        ));
    }
    Ok(format!("{out}\n{err}"))
}

fn version(binary: &Path, flag: &AtomicBool) -> Result<String> {
    let output = run_process(binary, &["--version".into()], None, flag, PROBE)?;
    output
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.chars().take(200).collect())
        .ok_or("工具未返回版本信息".into())
}

fn probe(engine: Engine, custom: Option<&str>, resource: Option<&Path>) -> Status {
    match resolve(engine, custom, resource) {
        Ok((path, source)) => match version(&path, &AtomicBool::new(false)) {
            Ok(version) => Status {
                available: true,
                path: Some(path),
                source: Some(source),
                version: Some(version),
                message: "可用".into(),
            },
            Err(message) => Status {
                available: false,
                path: Some(path),
                source: Some(source),
                version: None,
                message,
            },
        },
        Err(message) => Status {
            available: false,
            path: None,
            source: None,
            version: None,
            message,
        },
    }
}

#[tauri::command]
pub async fn vector_external_status(
    app: AppHandle,
    custom_inkvec: Option<String>,
    custom_potrace: Option<String>,
) -> Result<serde_json::Value> {
    let resource = app.path().resource_dir().ok();
    tauri::async_runtime::spawn_blocking(move || {
        serde_json::json!({
            "inkvec": probe(Engine::Inkvec, custom_inkvec.as_deref(), resource.as_deref()),
            "potrace": probe(Engine::Potrace, custom_potrace.as_deref(), resource.as_deref()),
        })
    })
    .await
    .map_err(|error| error.to_string())
}

struct Attempt(PathBuf);
impl Attempt {
    fn new(root: &Path, id: &str) -> Result<Self> {
        if !valid_id(id) || !local_absolute(root) {
            return Err("矢量任务临时路径不合法".into());
        }
        fs::create_dir_all(root).map_err(|error| error.to_string())?;
        let mut resolved = root.canonicalize().map_err(|error| error.to_string())?;
        if !local_absolute(&resolved) {
            return Err("矢量任务临时目录必须位于本地盘".into());
        }
        for part in ["vector", "tasks", id] {
            let expected = resolved.join(part);
            match fs::create_dir(&expected) {
                Ok(()) => (),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => (),
                Err(error) => return Err(error.to_string()),
            }
            resolved = expected.canonicalize().map_err(|error| error.to_string())?;
            if !resolved
                .to_string_lossy()
                .eq_ignore_ascii_case(&expected.to_string_lossy())
                || !resolved.is_dir()
            {
                return Err("矢量任务临时目录不能经过重解析链接".into());
            }
        }
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        for _ in 0..8 {
            let count = ATTEMPT.fetch_add(1, Ordering::Relaxed);
            let path = resolved.join(format!("{}-{timestamp}-{count}", std::process::id()));
            match fs::create_dir(&path) {
                Ok(()) => return Ok(Self(path)),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error.to_string()),
            }
        }
        Err("无法创建独占矢量尝试目录".into())
    }
}
impl Drop for Attempt {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn inkvec_args(config: &Config, help: &str) -> Result<Vec<String>> {
    let has = |option: &str| {
        help.lines().any(|line| {
            line.split_whitespace()
                .any(|word| word.trim_end_matches(',') == option)
        })
    };
    let minimum = config.min_area.unwrap_or(2.0);
    if !(0.1..=100.0).contains(&minimum)
        || config.max_colors == Some(0)
        || config
            .color_merge
            .is_some_and(|value| !value.is_finite() || value < 0.0)
    {
        return Err("Inkvec 面积、色数或近色合并参数不合法".into());
    }
    let mut args = [
        "in.png",
        "-o",
        "out.svg",
        "--mode",
        match config.mode {
            Some(Mode::Fast) => "fast",
            Some(Mode::Balanced) => "balanced",
            _ => "quality",
        },
    ]
    .into_iter()
    .map(String::from)
    .collect::<Vec<_>>();
    args.extend([
        "--max-dim".into(),
        config.max_dim.unwrap_or(2048).to_string(),
        "--min-area".into(),
        minimum.to_string(),
    ]);
    for option in ["--restore", "--sr"] {
        if has(option) {
            args.extend([option.into(), "off".into()]);
        }
    }
    if let Some(colors) = config.max_colors {
        let option = ["--colors", "--max-colors"]
            .into_iter()
            .find(|option| has(option))
            .ok_or("当前 Inkvec 不支持限制色数")?;
        args.extend([option.into(), colors.to_string()]);
    }
    if let Some(merge) = config.color_merge {
        if !has("--merge") {
            return Err("当前 Inkvec 不支持数值近色合并参数".into());
        }
        args.extend(["--merge".into(), merge.to_string()]);
    }
    if config.no_background == Some(true) {
        if !has("--no-background") {
            return Err("当前 Inkvec 不支持去背景参数".into());
        }
        args.push("--no-background".into());
    }
    Ok(args)
}

fn otsu(gray: &[u8]) -> u8 {
    let mut bins = [0u64; 256];
    for &value in gray {
        bins[value as usize] += 1;
    }
    let total = gray.len() as f64;
    let sum = bins
        .iter()
        .enumerate()
        .map(|(index, count)| index as f64 * *count as f64)
        .sum::<f64>();
    let (mut weight, mut left, mut best, mut threshold) = (0.0, 0.0, -1.0, 127);
    for (index, count) in bins.into_iter().enumerate() {
        weight += count as f64;
        left += index as f64 * count as f64;
        if weight == 0.0 || weight == total {
            continue;
        }
        let right = total - weight;
        let variance = weight * right * (left / weight - (sum - left) / right).powi(2);
        if variance > best {
            best = variance;
            threshold = index as u8;
        }
    }
    threshold
}

fn pbm(image: &RgbaImage, threshold: Option<u32>, invert: bool) -> Result<Vec<u8>> {
    if threshold.is_some_and(|value| !(1..=254).contains(&value)) {
        return Err("Potrace 阈值必须在 1–254 之间".into());
    }
    let gray = image
        .pixels()
        .map(|pixel| {
            let [red, green, blue, alpha] = pixel.0.map(u32::from);
            let luma = (299 * red + 587 * green + 114 * blue + 500) / 1000;
            ((luma * alpha + 255 * (255 - alpha) + 127) / 255) as u8
        })
        .collect::<Vec<_>>();
    let threshold = threshold.map_or_else(|| otsu(&gray), |value| value as u8);
    let mut bytes = format!("P4\n{} {}\n", image.width(), image.height()).into_bytes();
    for row in gray.chunks(image.width() as usize) {
        for group in row.chunks(8) {
            bytes.push(group.iter().enumerate().fold(0, |byte, (index, &luma)| {
                byte | (u8::from((luma <= threshold) ^ invert) << (7 - index))
            }));
        }
    }
    Ok(bytes)
}

fn sanitize(raw: &str, engine: Engine, width: u32, height: u32) -> Result<(String, usize)> {
    let stripped;
    let raw = if engine == Engine::Potrace {
        if let Some(start) = raw.find("<!DOCTYPE") {
            let end = raw[start..].find('>').ok_or("Potrace DOCTYPE 不完整")? + start + 1;
            if raw[start..end]
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                != POTRACE_DTD
            {
                return Err("禁止非标准 SVG DOCTYPE".into());
            }
            stripped = format!("{}{}", &raw[..start], &raw[end..]);
            stripped.as_str()
        } else {
            raw
        }
    } else {
        raw
    };
    if raw.contains("<!DOCTYPE") || raw.contains("<!ENTITY") {
        return Err("SVG 含禁止的 DOCTYPE 或 ENTITY".into());
    }
    let doc = roxmltree::Document::parse_with_options(
        raw,
        roxmltree::ParsingOptions {
            nodes_limit: 500_000,
            ..Default::default()
        },
    )
    .map_err(|error| format!("SVG 解析失败：{error}"))?;
    let root = doc.root_element();
    if !root.has_tag_name((SVG_NS, "svg")) {
        return Err("输出不是 SVG 文档".into());
    }
    let mut output = String::new();
    let mut paths = 0;
    write_svg(root, &mut output, &mut paths, 0, engine, width, height)?;
    Ok((output, paths))
}

fn write_svg(
    node: roxmltree::Node<'_, '_>,
    out: &mut String,
    paths: &mut usize,
    depth: usize,
    engine: Engine,
    width: u32,
    height: u32,
) -> Result<()> {
    use std::fmt::Write;
    let name = node.tag_name().name();
    if matches!(name, "metadata" | "title" | "desc") {
        return Ok(());
    }
    if depth >= 128
        || node.tag_name().namespace() != Some(SVG_NS)
        || !matches!(
            name,
            "svg"
                | "g"
                | "defs"
                | "path"
                | "rect"
                | "circle"
                | "ellipse"
                | "polygon"
                | "polyline"
                | "line"
                | "linearGradient"
                | "radialGradient"
                | "stop"
                | "clipPath"
                | "mask"
        )
        || (name == "svg" && depth != 0)
    {
        return Err(format!("SVG 含不允许的元素：{name}"));
    }
    if name == "path" {
        *paths += 1;
    }
    let _ = write!(out, "<{name}");
    if depth == 0 {
        let _ = write!(
            out,
            " xmlns=\"{SVG_NS}\" width=\"{width}\" height=\"{height}\""
        );
        if engine == Engine::Potrace {
            let _ = write!(out, " viewBox=\"0 0 {width} {height}\"");
        }
    }
    for attr in node.attributes() {
        let key = attr.name();
        let value = attr.value();
        if depth == 0
            && (matches!(key, "width" | "height" | "version")
                || (engine == Engine::Potrace && key == "viewBox"))
            && attr.namespace().is_none()
        {
            continue;
        }
        let local_url = value
            .strip_prefix("url(#")
            .and_then(|tail| tail.strip_suffix(')'))
            .is_some_and(|id| {
                !id.is_empty()
                    && id.bytes().all(|byte| {
                        byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.')
                    })
            });
        let lower = value.to_ascii_lowercase();
        if attr.namespace().is_some()
            || !matches!(
                key,
                "viewBox"
                    | "preserveAspectRatio"
                    | "id"
                    | "transform"
                    | "d"
                    | "fill"
                    | "fill-rule"
                    | "fill-opacity"
                    | "opacity"
                    | "stroke"
                    | "stroke-width"
                    | "stroke-linecap"
                    | "stroke-linejoin"
                    | "stroke-miterlimit"
                    | "stroke-opacity"
                    | "stroke-dasharray"
                    | "stroke-dashoffset"
                    | "vector-effect"
                    | "x"
                    | "y"
                    | "width"
                    | "height"
                    | "rx"
                    | "ry"
                    | "cx"
                    | "cy"
                    | "r"
                    | "points"
                    | "x1"
                    | "y1"
                    | "x2"
                    | "y2"
                    | "fx"
                    | "fy"
                    | "fr"
                    | "gradientUnits"
                    | "gradientTransform"
                    | "spreadMethod"
                    | "offset"
                    | "stop-color"
                    | "stop-opacity"
                    | "clip-path"
                    | "clip-rule"
                    | "clipPathUnits"
                    | "mask"
                    | "maskUnits"
                    | "maskContentUnits"
                    | "shape-rendering"
                    | "color-interpolation"
            )
            || lower.contains("://")
            || lower.contains("javascript:")
            || lower.contains("data:")
            || (lower.contains("url")
                && !(local_url && matches!(key, "fill" | "stroke" | "clip-path" | "mask")))
        {
            return Err(format!("SVG 含不允许的属性或值：{key}"));
        }
        let escaped = value
            .replace('&', "&amp;")
            .replace('"', "&quot;")
            .replace('<', "&lt;");
        let _ = write!(out, " {key}=\"{escaped}\"");
    }
    out.push('>');
    for child in node.children().filter(|child| child.is_element()) {
        write_svg(child, out, paths, depth + 1, engine, width, height)?;
    }
    let _ = write!(out, "</{name}>");
    Ok(())
}

fn trace(
    root: &Path,
    binary: &Path,
    task: &Task,
    bytes: &[u8],
    config: &Config,
    progress: impl Fn(&str),
) -> Result<TraceResult> {
    let start = Instant::now();
    let flag = &task.cancelled;
    check_cancel(flag)?;
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|error| error.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16_384);
    limits.max_image_height = Some(16_384);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut image = reader
        .decode()
        .map_err(|error| format!("无法解码矢量输入：{error}"))?
        .into_rgba8();
    let (original_width, original_height) = image.dimensions();
    if let Some(crop) = &config.crop {
        if crop.width == 0
            || crop.height == 0
            || crop
                .x
                .checked_add(crop.width)
                .is_none_or(|right| right > original_width)
            || crop
                .y
                .checked_add(crop.height)
                .is_none_or(|bottom| bottom > original_height)
        {
            return Err("矢量裁图范围超出原图".into());
        }
        image =
            image::imageops::crop_imm(&image, crop.x, crop.y, crop.width, crop.height).to_image();
    }
    let (width, height) = image.dimensions();
    let attempt = Attempt::new(root, &task.key)?;
    let binary_version = version(binary, flag).ok();
    check_cancel(flag)?;
    let args = match config.engine {
        Engine::Inkvec => {
            let help = run_process(binary, &["--help".into()], Some(&attempt.0), flag, PROBE)?;
            image
                .save_with_format(attempt.0.join("in.png"), ImageFormat::Png)
                .map_err(|error| error.to_string())?;
            inkvec_args(config, &help)?
        }
        Engine::Potrace => {
            fs::write(
                attempt.0.join("in.pbm"),
                pbm(&image, config.threshold, config.invert.unwrap_or(false))?,
            )
            .map_err(|error| error.to_string())?;
            vec![
                "-s".into(),
                "-t".into(),
                config.turdsize.unwrap_or(2).to_string(),
                "-o".into(),
                "out.svg".into(),
                "in.pbm".into(),
            ]
        }
    };
    progress("trace");
    run_process(binary, &args, Some(&attempt.0), flag, TRACE)?;
    check_cancel(flag)?;
    progress("render");
    let output = attempt.0.join("out.svg");
    if output
        .canonicalize()
        .map_err(|error| format!("未生成 SVG：{error}"))?
        != output
        || !output.is_file()
    {
        return Err("不接受外部工具输出的重解析路径".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(output)
        .and_then(|file| file.take((SVG_LIMIT + 1) as u64).read_to_end(&mut bytes))
        .map_err(|error| error.to_string())?;
    if bytes.len() > SVG_LIMIT {
        return Err("外部 SVG 超出大小上限".into());
    }
    let (svg, path_count) = sanitize(
        std::str::from_utf8(&bytes).map_err(|error| error.to_string())?,
        config.engine,
        width,
        height,
    )?;
    let tree = resvg::usvg::Tree::from_str(&svg, &resvg::usvg::Options::default())
        .map_err(|error| format!("SVG 回渲失败：{error}"))?;
    let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height).ok_or("无法创建矢量预览画布")?;
    resvg::render(
        &tree,
        resvg::tiny_skia::Transform::identity(),
        &mut pixmap.as_mut(),
    );
    check_cancel(flag)?;
    let score = crate::vec_score::score_candidate(&svg, &image, usize::MAX, 0.0)?;
    let png = pixmap
        .encode_png()
        .map_err(|error| format!("预览 PNG 编码失败：{error}"))?;
    check_cancel(flag)?;
    Ok(TraceResult {
        svg,
        preview_png_base64: STANDARD.encode(png),
        width,
        height,
        original_width,
        original_height,
        path_count,
        elapsed_ms: start.elapsed().as_millis(),
        rmse: score.rmse,
        edge_iou: score.edge_iou,
        alpha_iou: score.alpha_iou,
        binary_version,
        engine: config.engine,
    })
}

#[tauri::command]
pub async fn vector_external_trace(
    app: AppHandle,
    task_id: String,
    input_bytes: Vec<u8>,
    config: Config,
    on_event: Channel<serde_json::Value>,
) -> Result<TraceResult> {
    let task = Task::register(&task_id)?;
    let resource = app.path().resource_dir().ok();
    let root = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let (binary, _) = resolve(
            config.engine,
            config.custom_binary_path.as_deref(),
            resource.as_deref(),
        )?;
        trace(&root, &binary, &task, &input_bytes, &config, |stage| {
            let _ = on_event.send(serde_json::json!({"taskId": task_id, "stage": stage}));
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(windows)]
fn launch_illustrator(file: &Path) -> Result<()> {
    use std::os::windows::process::CommandExt;
    use windows::{
        core::{HSTRING, PCWSTR},
        Win32::System::Registry::{RegGetValueW, HKEY_CLASSES_ROOT, RRF_RT_REG_SZ},
    };
    let query = |key: &str| -> Result<String> {
        let mut buffer = [0u16; 4096];
        let mut bytes = (buffer.len() * 2) as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_CLASSES_ROOT,
                &HSTRING::from(key),
                PCWSTR::null(),
                RRF_RT_REG_SZ,
                None,
                Some(buffer.as_mut_ptr().cast()),
                Some(&mut bytes),
            )
        };
        if status.0 != 0 {
            return Err(format!("无法读取 Illustrator 注册表值（{}）", status.0));
        }
        String::from_utf16(&buffer[..(bytes as usize / 2).min(buffer.len())])
            .map(|value| value.trim_end_matches('\0').trim().to_owned())
            .map_err(|error| error.to_string())
    };
    let class = query(r"Illustrator.Application\CLSID").or_else(|_| {
        let current = query(r"Illustrator.Application\CurVer")?;
        if !current
            .strip_prefix("Illustrator.Application.")
            .is_some_and(|suffix| {
                !suffix.is_empty()
                    && suffix
                        .bytes()
                        .all(|byte| byte.is_ascii_digit() || byte == b'.')
            })
        {
            return Err("Illustrator 注册版本不合法".into());
        }
        query(&format!(r"{current}\CLSID"))
    })?;
    if class.len() != 38
        || !class.is_ascii()
        || !class.starts_with('{')
        || !class.ends_with('}')
        || !class[1..37].bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
    {
        return Err("Illustrator 注册类 ID 不合法".into());
    }
    let server = query(&format!(r"CLSID\{class}\LocalServer32"))?;
    let executable = if let Some(quoted) = server.strip_prefix('"') {
        quoted.split_once('"').map(|(path, _)| path)
    } else {
        server
            .to_ascii_lowercase()
            .find(".exe")
            .map(|end| &server[..end + 4])
    };
    let executable = checked_file(
        Path::new(executable.ok_or("Illustrator 注册程序路径不合法")?),
        &["exe"],
    )?;
    if !executable
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("Illustrator.exe"))
    {
        return Err("注册程序不是 Illustrator.exe".into());
    }
    std::process::Command::new(executable)
        .arg(file)
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|error| format!("无法打开 Illustrator：{error}"))?;
    Ok(())
}

#[tauri::command]
pub async fn open_with_illustrator(path: String) -> Result<()> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        let file = checked_file(Path::new(&path), &["ai", "pdf", "eps"])?;
        if !crate::export::detect_apps().illustrator {
            return Err("本机未检测到 Illustrator".into());
        }
        launch_illustrator(&file)
    })
    .await
    .map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("仅支持在 Windows 上打开 Illustrator".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pbm_alpha_threshold_and_padding() {
        let image = RgbaImage::from_raw(
            3,
            1,
            vec![0, 0, 0, 0, 128, 128, 128, 255, 255, 255, 255, 255],
        )
        .unwrap();
        assert_eq!(pbm(&image, Some(128), false).unwrap(), b"P4\n3 1\n\x40");
        assert_eq!(pbm(&image, None, false).unwrap(), b"P4\n3 1\n\x40");
        assert_eq!(pbm(&image, Some(128), true).unwrap(), b"P4\n3 1\n\xa0");
        assert!(pbm(&image, Some(255), false).is_err());
    }

    #[test]
    fn svg_safety_and_potrace_coordinates() {
        for payload in [
            "<script/>",
            "<foreignObject/>",
            "<path onload='bad' />",
            "<path fill='url(https://invalid)'/>",
            "<path fill='javascript:bad'/>",
        ] {
            assert!(
                sanitize(
                    &format!("<svg xmlns='{SVG_NS}'>{payload}</svg>"),
                    Engine::Inkvec,
                    4,
                    3
                )
                .is_err(),
                "{payload}"
            );
        }
        assert!(sanitize(
            "<!DOCTYPE svg [<!ENTITY test 'oops'>]><svg/>",
            Engine::Potrace,
            4,
            3
        )
        .is_err());
        let input = format!("{POTRACE_DTD}<svg xmlns='{SVG_NS}' width='4pt' height='3pt' viewBox='0 0 4 3'><metadata>https://example.test</metadata><g transform='translate(0,3) scale(0.1,-0.1)'><path d='M10 10H20V20H10Z'/></g></svg>");
        let (svg, count) = sanitize(&input, Engine::Potrace, 4, 3).unwrap();
        assert_eq!(count, 1);
        assert!(svg.contains("width=\"4\" height=\"3\" viewBox=\"0 0 4 3\""));
        assert!(!svg.contains("DOCTYPE") && !svg.contains("example.test"));
        let tree = resvg::usvg::Tree::from_str(&svg, &Default::default()).unwrap();
        let mut rendered = resvg::tiny_skia::Pixmap::new(4, 3).unwrap();
        resvg::render(&tree, Default::default(), &mut rendered.as_mut());
        assert_eq!(rendered.pixel(1, 1).unwrap().alpha(), 255);
        assert_eq!(rendered.pixel(2, 1).unwrap().alpha(), 0);
    }

    #[test]
    fn cancel_is_case_insensitive_and_releases_id() {
        assert!(!valid_id("../other") && !valid_id("NUL") && !valid_id("com1"));
        let task = Task::register("trace-cancel-test").unwrap();
        assert!(Task::register("Trace-Cancel-Test").is_err());
        assert!(vector_external_cancel("TRACE-CANCEL-TEST".into()));
        assert_eq!(check_cancel(&task.cancelled).unwrap_err(), "矢量任务已取消");
        drop(task);
        assert!(Task::register("TRACE-CANCEL-TEST").is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn inkvec_workspace_smoke() {
        let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
        let binary = manifest.join("target/debug/vector/inkvec.exe");
        if !binary.is_file() {
            eprintln!("未安装工作区 Inkvec，跳过真实测试");
            return;
        }
        let binary = checked_file(&binary, &["exe"]).unwrap();
        let root = manifest.parent().unwrap();
        let fixture_candidates = [
            root.join("work/agent-runs/2026-12-02-Inkvec单项多图实测/09-细线测试卡/原图.png"),
            root.join("test-fixtures/thin-line.png"),
        ];
        let fixture = fixture_candidates
            .iter()
            .find_map(|path| fs::read(path).ok())
            .unwrap_or_else(|| {
                let mut img =
                    image::RgbaImage::from_pixel(128, 128, image::Rgba([255, 255, 255, 255]));
                for x in 16..112 {
                    img.put_pixel(x, 40, image::Rgba([20, 20, 20, 255]));
                    img.put_pixel(x, 88, image::Rgba([220, 30, 30, 255]));
                }
                let mut buf = Vec::new();
                image::DynamicImage::ImageRgba8(img)
                    .write_to(&mut std::io::Cursor::new(&mut buf), image::ImageFormat::Png)
                    .unwrap();
                buf
            });
        let source = image::load_from_memory(&fixture).unwrap();
        let config =
            serde_json::from_str(r#"{"engine":"inkvec","maxColors":64,"colorMerge":0.035}"#)
                .unwrap();
        let task = Task::register("inkvec-workspace-smoke").unwrap();
        let result = trace(
            &manifest.join("target"),
            &binary,
            &task,
            &fixture,
            &config,
            |_| {},
        )
        .unwrap();
        assert_eq!(
            (result.width, result.height),
            (source.width(), source.height())
        );
        assert!(result.path_count > 0 && result.binary_version.is_some());
        assert!([result.rmse, result.edge_iou, result.alpha_iou]
            .into_iter()
            .all(|value| (0.0..=1.0).contains(&value)));
        assert!(!result.svg.contains("<!DOCTYPE") && !result.svg.contains("<metadata"));
        roxmltree::Document::parse(&result.svg).unwrap();
        let preview =
            image::load_from_memory(&STANDARD.decode(result.preview_png_base64).unwrap()).unwrap();
        assert_eq!(
            (preview.width(), preview.height()),
            (source.width(), source.height())
        );
    }
}
