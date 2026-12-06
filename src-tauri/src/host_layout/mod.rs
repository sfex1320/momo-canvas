//! 双端同源三大宿主软件（Photoshop / CorelDRAW / Illustrator）1:1 无损分层排版桥。
//!
//! 本模块同时供桌面端 `src-tauri` 与本地算力桥 `apps/local-bridge` 编译共享（M1 门禁），
//! 不依赖任何 `tauri::*` 类型。探测仅查注册表 `HKCR`，超时仅终止本次 `cscript.exe` 子进程，
//! 绝不调用 `app.Quit()` 关闭用户宿主软件或关闭用户已打开的其它文档。

#[path = "coreldraw.rs"]
pub mod coreldraw;
#[path = "illustrator.rs"]
pub mod illustrator;
#[path = "photoshop.rs"]
pub mod photoshop;

use serde::{Deserialize, Deserializer, Serialize};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn default_rgb() -> String {
    "RGB".to_string()
}

fn default_opacity() -> f64 {
    1.0
}

fn deserialize_null_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let opt = Option::<String>::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

/// 本机三大设计宿主软件安装探测结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostAppsStatus {
    pub photoshop: bool,
    pub coreldraw: bool,
    pub illustrator: bool,
}

/// 目标宿主软件枚举。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HostTargetApp {
    Photoshop,
    Coreldraw,
    Illustrator,
}

impl HostTargetApp {
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "photoshop" => Ok(Self::Photoshop),
            "coreldraw" => Ok(Self::Coreldraw),
            "illustrator" => Ok(Self::Illustrator),
            other => Err(format!(
                "不支持的目标宿主软件「{}」，仅支持 photoshop / coreldraw / illustrator",
                other
            )),
        }
    }

    pub fn canonical_id(self) -> &'static str {
        match self {
            Self::Photoshop => "photoshop",
            Self::Coreldraw => "coreldraw",
            Self::Illustrator => "illustrator",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Photoshop => "Photoshop",
            Self::Coreldraw => "CorelDRAW",
            Self::Illustrator => "Illustrator",
        }
    }

    pub fn expected_extension(self) -> &'static str {
        match self {
            Self::Photoshop => "psd",
            Self::Coreldraw => "cdr",
            Self::Illustrator => "ai",
        }
    }
}

/// 渐变色标定义。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostGradientStop {
    pub offset: f64,
    #[serde(alias = "color", alias = "hex")]
    pub color_hex: String,
}

/// 印刷出血与裁切页面规格（毫米原点在 Trim Box 左上角）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostPageSpec {
    pub trim_width_mm: f64,
    pub trim_height_mm: f64,
    #[serde(default)]
    pub bleed_mm: f64,
    #[serde(default)]
    pub safe_mm: f64,
    pub dpi: u32,
    #[serde(default = "default_rgb")]
    pub color_mode: String,
}

/// 分层排版单元素描述（覆盖参数化几何、SVG 矢量、智能对象位图、可编辑文字四类）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostElementSpec {
    pub id: String,
    pub name: String,
    pub kind: String,
    #[serde(default, deserialize_with = "deserialize_null_string")]
    pub role: String,
    #[serde(default)]
    pub z_index: i32,
    pub x_mm: f64,
    pub y_mm: f64,
    pub width_mm: f64,
    pub height_mm: f64,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default)]
    pub shape: Option<String>,
    #[serde(default)]
    pub corner_radius_mm: Option<f64>,
    #[serde(default)]
    pub fill_hex: Option<String>,
    #[serde(default)]
    pub gradient_stops: Option<Vec<HostGradientStop>>,
    #[serde(default)]
    pub stroke_hex: Option<String>,
    #[serde(default)]
    pub stroke_width_mm: Option<f64>,
    #[serde(default)]
    pub asset_path: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default, alias = "fontPostscriptName")]
    pub font_post_script_name: Option<String>,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub font_size_pt: Option<f64>,
    #[serde(default)]
    pub line_height_ratio: Option<f64>,
    #[serde(default)]
    pub letter_spacing_em: Option<f64>,
    #[serde(default)]
    pub color_hex: Option<String>,
    #[serde(default)]
    pub align: Option<String>,
    #[serde(default)]
    pub rotation_deg: Option<f64>,
}

/// 宿主排版任务请求清单。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostLayoutJob {
    pub target_app: String,
    #[serde(default)]
    pub title: Option<String>,
    pub page: HostPageSpec,
    #[serde(default)]
    pub elements: Vec<HostElementSpec>,
    pub output_document_path: String,
    #[serde(default)]
    pub preview_png_path: Option<String>,
    #[serde(default)]
    pub keep_open_in_host: bool,
}

/// 宿主排版交付结果。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostLayoutResult {
    pub target_app: String,
    pub document_path: String,
    #[serde(default)]
    pub preview_png_path: Option<String>,
    pub bytes: u64,
    pub warnings: Vec<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageAssetItem {
    pub id: String,
    pub file_name: String,
    pub bytes_base64: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedAssetPath {
    pub id: String,
    pub asset_path: String,
    pub bytes: usize,
}

const MAX_ASSET_BYTES: usize = 64 * 1024 * 1024;
const PNG_SIGNATURE: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

fn stage_file_name(raw: &str) -> Result<String, String> {
    let mut name: String = raw
        .chars()
        .filter(|&ch| !ch.is_control() && !r#"/\:<>"|?*"#.contains(ch))
        .collect();
    while name.contains("..") {
        name = name.replace("..", "");
    }
    let name = name.trim().trim_start_matches('.').trim_start();
    let path = Path::new(name);
    if name.encode_utf16().count() > 240
        || !["svg", "png"]
            .iter()
            .any(|ext| has_extension_ascii_ci(path, ext))
    {
        return Err("素材文件名必须安全且以 .svg 或 .png 结尾".into());
    }
    Ok(name.to_owned())
}

fn base64_value(byte: u8) -> Result<u8, String> {
    match byte {
        b'A'..=b'Z' => Ok(byte - b'A'),
        b'a'..=b'z' => Ok(byte - b'a' + 26),
        b'0'..=b'9' => Ok(byte - b'0' + 52),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err("素材 Base64 编码无效".into()),
    }
}

// The two crates share this decoder without adding dependencies to either manifest.
fn decode_asset_base64(encoded: &str) -> Result<Vec<u8>, String> {
    let data = encoded.trim_end_matches('=');
    let padding = encoded.len() - data.len();
    let remainder = data.len() % 4;
    if padding > 2 || remainder == 1 || (padding > 0 && remainder + padding != 4) {
        return Err("素材 Base64 编码无效".into());
    }
    let len = data.len() / 4 * 3 + remainder.saturating_sub(1);
    if len > MAX_ASSET_BYTES {
        return Err("单个素材解码后不能超过 64 MiB".into());
    }

    let mut decoded = Vec::with_capacity(len);
    let mut chunks = data.as_bytes().chunks_exact(4);
    for chunk in &mut chunks {
        let a = base64_value(chunk[0])?;
        let b = base64_value(chunk[1])?;
        let c = base64_value(chunk[2])?;
        let d = base64_value(chunk[3])?;
        decoded.extend_from_slice(&[(a << 2) | (b >> 4), (b << 4) | (c >> 2), (c << 6) | d]);
    }
    if remainder != 0 {
        let tail = chunks.remainder();
        let a = base64_value(tail[0])?;
        let b = base64_value(tail[1])?;
        decoded.push((a << 2) | (b >> 4));
        let canonical = if remainder == 3 {
            let c = base64_value(tail[2])?;
            decoded.push((b << 4) | (c >> 2));
            c & 0b11 == 0
        } else {
            b & 0b1111 == 0
        };
        if !canonical {
            return Err("素材 Base64 编码无效".into());
        }
    }
    Ok(decoded)
}

fn validate_stage_file(name: &str, bytes: &[u8]) -> Result<(), String> {
    if has_extension_ascii_ci(Path::new(name), "png") {
        return if bytes.starts_with(PNG_SIGNATURE) {
            Ok(())
        } else {
            Err("素材不是有效的 PNG 文件".into())
        };
    }
    let text = std::str::from_utf8(bytes).map_err(|_| "SVG 素材必须使用 UTF-8 编码")?;
    if !text.contains("<svg") || bytes.windows(7).any(|s| s.eq_ignore_ascii_case(b"<script")) {
        return Err("素材须为含 <svg> 且不含脚本的 SVG 文件".into());
    }
    Ok(())
}

fn private_directory(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        return fs::DirBuilder::new().mode(0o700).create(path);
    }
    #[cfg(not(unix))]
    fs::create_dir(path)
}

pub(crate) fn is_link_or_reparse_point(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.file_type().is_symlink()
}

struct StageSession {
    directory: PathBuf,
    files: Vec<PathBuf>,
    keep: bool,
}

impl Drop for StageSession {
    fn drop(&mut self) {
        if !self.keep {
            for path in &self.files {
                let _ = fs::remove_file(path);
            }
            let _ = fs::remove_dir(&self.directory);
        }
    }
}

/// Write sanitized asset bytes to a batch-exclusive directory on the host machine.
pub fn stage_assets(items: Vec<StageAssetItem>) -> Result<Vec<StagedAssetPath>, String> {
    stage_assets_in(items, &std::env::temp_dir())
}

// Expanded only inside the desktop crate. The local bridge compiles the same Rust core.
#[allow(unused_macros)]
macro_rules! tauri_commands {
    () => {
        #[tauri::command]
        async fn host_layout_detect() -> Result<crate::host_layout::HostAppsStatus, String> {
            tauri::async_runtime::spawn_blocking(crate::host_layout::detect_host_apps)
                .await
                .map_err(|e| format!("宿主探测任务异常：{e}"))
        }

        #[tauri::command]
        async fn host_layout_execute(
            job: crate::host_layout::HostLayoutJob,
        ) -> Result<crate::host_layout::HostLayoutResult, String> {
            tauri::async_runtime::spawn_blocking(move || {
                crate::host_layout::execute_host_layout(&job)
            })
            .await
            .map_err(|e| format!("宿主排版任务异常：{e}"))?
        }

        #[tauri::command]
        async fn host_layout_stage_assets(
            items: Vec<crate::host_layout::StageAssetItem>,
        ) -> Result<Vec<crate::host_layout::StagedAssetPath>, String> {
            tauri::async_runtime::spawn_blocking(move || crate::host_layout::stage_assets(items))
                .await
                .map_err(|e| format!("素材落盘任务异常：{e}"))?
        }
    };
}

#[allow(unused_imports)]
pub(crate) use tauri_commands;

fn stage_assets_in(
    items: Vec<StageAssetItem>,
    temp: &Path,
) -> Result<Vec<StagedAssetPath>, String> {
    if items.len() > 64 {
        return Err("每批最多落盘 64 个素材文件".into());
    }
    if items.is_empty() {
        return Ok(Vec::new());
    }
    if !temp.is_absolute() {
        return Err("系统临时目录必须为绝对路径".into());
    }
    let root = temp.join("momo-host-layout-stage");
    match private_directory(&root) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
        Err(err) => return Err(format!("创建素材临时目录失败：{err}")),
    }
    let meta = fs::symlink_metadata(&root).map_err(|err| format!("检查素材临时目录失败：{err}"))?;
    if !meta.is_dir() || is_link_or_reparse_point(&meta) {
        return Err("素材临时目录必须是真实目录".into());
    }
    let directory = root.join(format!(
        "{}-{}-{}",
        std::process::id(),
        unique_nanos(),
        NEXT_LAYOUT_ATTEMPT.fetch_add(1, Ordering::Relaxed)
    ));
    private_directory(&directory).map_err(|err| format!("创建素材批次目录失败：{err}"))?;
    let mut session = StageSession {
        directory,
        files: Vec::with_capacity(items.len()),
        keep: false,
    };
    let mut result = Vec::with_capacity(items.len());
    for (index, item) in items.into_iter().enumerate() {
        let stage_one = || -> Result<StagedAssetPath, String> {
            let name = stage_file_name(&item.file_name)?;
            let content = decode_asset_base64(&item.bytes_base64)?;
            validate_stage_file(&name, &content)?;
            // The ordinal also disambiguates duplicate names and Windows device stems.
            let path = session.directory.join(format!("{index}-{name}"));
            let absolute = path.to_str().ok_or("素材临时路径须为 UTF-8")?.to_owned();
            validate_safe_abs_file_path(&absolute, "素材临时路径")?;
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
                .map_err(|err| format!("创建素材文件失败：{err}"))?;
            session.files.push(path);
            file.write_all(&content)
                .map_err(|err| format!("写入素材文件失败：{err}"))?;
            Ok(StagedAssetPath {
                id: item.id,
                asset_path: absolute,
                bytes: content.len(),
            })
        };
        result.push(stage_one().map_err(|err| format!("第 {} 个素材：{err}", index + 1))?);
    }
    session.keep = true;
    Ok(result)
}

const MAX_PATH_CHARS: usize = 1024;
const LAYOUT_IDLE: u8 = 0;
const LAYOUT_RUNNING: u8 = 1;
const LAYOUT_INTERRUPTED: u8 = 2;

/// 三大宿主独立忙闲原子锁（防止同一 COM 单例并发重入串扰交互状态）。
pub static PS_LAYOUT_BUSY: AtomicU8 = AtomicU8::new(LAYOUT_IDLE);
pub static CDR_LAYOUT_BUSY: AtomicU8 = AtomicU8::new(LAYOUT_IDLE);
pub static AI_LAYOUT_BUSY: AtomicU8 = AtomicU8::new(LAYOUT_IDLE);
static NEXT_LAYOUT_ATTEMPT: AtomicU64 = AtomicU64::new(0);

fn is_windows_reserved_stem(stem_upper: &str) -> bool {
    matches!(stem_upper, "CON" | "PRN" | "AUX" | "NUL")
        || stem_upper
            .strip_prefix("COM")
            .or_else(|| stem_upper.strip_prefix("LPT"))
            .is_some_and(|suffix| {
                matches!(
                    suffix,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
}

/// 纯语法级安全绝对文件路径校验（绝不对裸盘符如 `G:` 调用文件系统/metadata）。
pub(crate) fn validate_safe_abs_file_path<'a>(
    raw: &'a str,
    label: &str,
) -> Result<&'a Path, String> {
    if raw.is_empty() || raw.trim().is_empty() {
        return Err(format!("{}不能为空", label));
    }
    if raw.len() > MAX_PATH_CHARS || raw.chars().count() > MAX_PATH_CHARS {
        return Err(format!("{}长度超过 {} 字符上限", label, MAX_PATH_CHARS));
    }
    if raw.chars().any(|ch| ch == '\0' || ch.is_control()) {
        return Err(format!("{}包含非法的控制字符或空字节", label));
    }

    let bytes = raw.as_bytes();
    let has_drive_root = matches!(bytes, [drive, b':', b'\\' | b'/', rest @ ..] if drive.is_ascii_alphabetic() && !rest.is_empty());

    #[cfg(windows)]
    let tail = {
        if !has_drive_root {
            return Err(format!(
                "{}须为带盘符与根斜杠的安全绝对路径（不支持相对路径、裸盘符或 UNC）",
                label
            ));
        }
        &raw[3..]
    };

    #[cfg(not(windows))]
    let tail = {
        if has_drive_root {
            &raw[3..]
        } else if raw.starts_with('/') && raw.len() > 1 && !raw.starts_with("//") {
            &raw[1..]
        } else {
            return Err(format!("{}须为安全绝对文件路径", label));
        }
    };

    if tail.is_empty() || tail.ends_with(['\\', '/']) {
        return Err(format!("{}必须指向具体文件而非目录根", label));
    }

    for part in tail.split(['\\', '/']) {
        if part.is_empty() || part == "." || part == ".." {
            return Err(format!("{}包含空段或相对父目录段", label));
        }
        if part.ends_with([' ', '.'])
            || part
                .chars()
                .any(|ch| ch.is_control() || "<>:\"|?*".contains(ch))
        {
            return Err(format!("{}包含非法文件名字符", label));
        }
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end()
            .to_ascii_uppercase();
        if is_windows_reserved_stem(&stem) {
            return Err(format!("{}不能使用系统保留设备名", label));
        }
    }

    let path = Path::new(raw);
    #[cfg(windows)]
    if !path.is_absolute() {
        return Err(format!("{}必须为绝对路径", label));
    }

    Ok(path)
}

fn has_extension_ascii_ci(path: &Path, expected: &str) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case(expected))
}

fn ensure_not_existing_directory(path: &Path, label: &str) -> Result<(), String> {
    // 仅在已完成完整绝对文件路径语法校验后检查是否指向已存在目录，绝不会触碰裸盘符。
    if let Ok(meta) = std::fs::symlink_metadata(path) {
        if is_link_or_reparse_point(&meta) {
            return Err(format!("{label}不能指向链接或重解析点"));
        }
        if meta.is_dir() {
            let non_empty = std::fs::read_dir(path)
                .ok()
                .and_then(|mut it| it.next())
                .is_some();
            if non_empty {
                return Err(format!("{}指向已存在的非空目录，拒绝覆盖", label));
            }
            return Err(format!("{}指向已存在的目录，拒绝覆盖", label));
        }
    }
    Ok(())
}

/// 严格校验宿主排版任务的页面规格、输出路径、预览路径与所有素材路径。
pub fn validate_job_paths(job: &HostLayoutJob) -> Result<(), String> {
    let target = HostTargetApp::parse(&job.target_app)?;

    if !job.page.trim_width_mm.is_finite()
        || !job.page.trim_height_mm.is_finite()
        || job.page.trim_width_mm <= 0.0
        || job.page.trim_height_mm <= 0.0
        || job.page.trim_width_mm > 20_000.0
        || job.page.trim_height_mm > 20_000.0
    {
        return Err("页面裁切宽高必须在 0–20000 mm 之间".into());
    }
    if !job.page.bleed_mm.is_finite() || job.page.bleed_mm < 0.0 || job.page.bleed_mm > 500.0 {
        return Err("出血边距必须在 0–500 mm 之间".into());
    }
    if !job.page.safe_mm.is_finite() || job.page.safe_mm < 0.0 || job.page.safe_mm > 500.0 {
        return Err("安全边距必须在 0–500 mm 之间".into());
    }
    if job.page.safe_mm * 2.0 >= job.page.trim_width_mm.min(job.page.trim_height_mm) {
        return Err("安全边距须小于裁切框短边的一半".into());
    }
    if job.page.dpi < 36 || job.page.dpi > 2400 {
        return Err("页面分辨率 DPI 必须在 36–2400 之间".into());
    }

    let out_doc = validate_safe_abs_file_path(&job.output_document_path, "输出工程文档路径")?;
    let expected_ext = target.expected_extension();
    if !has_extension_ascii_ci(out_doc, expected_ext) {
        return Err(format!(
            "{} 输出工程文档路径必须以 .{} 结尾",
            target.display_name(),
            expected_ext
        ));
    }
    ensure_not_existing_directory(out_doc, "输出工程文档路径")?;

    if let Some(preview_raw) = job.preview_png_path.as_deref() {
        let preview_path = validate_safe_abs_file_path(preview_raw, "预览 PNG 路径")?;
        if !has_extension_ascii_ci(preview_path, "png") {
            return Err("预览图输出路径必须以 .png 结尾".into());
        }
        ensure_not_existing_directory(preview_path, "预览 PNG 路径")?;
        if preview_raw.eq_ignore_ascii_case(&job.output_document_path) {
            return Err("预览 PNG 路径不能与输出工程文档路径相同".into());
        }
    }

    for el in &job.elements {
        if !matches!(
            el.kind.as_str(),
            "parametric-vector" | "svg-vector" | "smart-bitmap" | "editable-text"
        ) {
            return Err(format!("不支持的排版元素种类：{}", el.kind));
        }
        if !el.x_mm.is_finite()
            || !el.y_mm.is_finite()
            || !el.width_mm.is_finite()
            || !el.height_mm.is_finite()
            || el.width_mm <= 0.0
            || el.height_mm <= 0.0
        {
            return Err(format!("排版元素「{}」的几何边界无效", el.id));
        }

        let requires_asset = matches!(el.kind.as_str(), "svg-vector" | "smart-bitmap");
        match el.asset_path.as_deref() {
            Some(asset_raw) => {
                let asset_path = validate_safe_abs_file_path(
                    asset_raw,
                    &format!("元素「{}」的素材路径", el.id),
                )?;
                let extension_matches = match el.kind.as_str() {
                    "svg-vector" => has_extension_ascii_ci(asset_path, "svg"),
                    "smart-bitmap" => has_extension_ascii_ci(asset_path, "png"),
                    _ => {
                        has_extension_ascii_ci(asset_path, "svg")
                            || has_extension_ascii_ci(asset_path, "png")
                    }
                };
                if !extension_matches {
                    return Err(format!(
                        "元素「{}」的素材路径必须以 .svg 或 .png 结尾",
                        el.id
                    ));
                }
                if asset_raw.eq_ignore_ascii_case(&job.output_document_path) {
                    return Err("输出工程文档路径不能覆盖输入素材文件".into());
                }
                if job
                    .preview_png_path
                    .as_deref()
                    .is_some_and(|p| p.eq_ignore_ascii_case(asset_raw))
                {
                    return Err("预览 PNG 输出路径不能覆盖输入素材文件".into());
                }
            }
            None if requires_asset => {
                return Err(format!(
                    "元素「{}」（{}）缺少本地素材路径 assetPath",
                    el.id, el.kind
                ));
            }
            None => {}
        }
    }

    Ok(())
}

#[cfg(windows)]
fn reg_key_exists(key: &str) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    Command::new("reg")
        .args(["query", key])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn reg_key_exists(_key: &str) -> bool {
    false
}

/// 无创探测本机是否已注册 Photoshop / CorelDRAW / Illustrator COM ProgID（绝不启动 GUI 进程）。
pub fn detect_host_apps() -> HostAppsStatus {
    HostAppsStatus {
        photoshop: reg_key_exists(r"HKEY_CLASSES_ROOT\Photoshop.Application"),
        coreldraw: reg_key_exists(r"HKEY_CLASSES_ROOT\CorelDRAW.Application")
            || reg_key_exists(r"HKEY_CLASSES_ROOT\CorelDRAW.Application.24"),
        illustrator: reg_key_exists(r"HKEY_CLASSES_ROOT\Illustrator.Application"),
    }
}

struct LayoutApplicationGuard {
    state: &'static AtomicU8,
    interrupted: bool,
}

impl LayoutApplicationGuard {
    fn acquire(target: HostTargetApp) -> Result<Self, String> {
        let flag = match target {
            HostTargetApp::Photoshop => &PS_LAYOUT_BUSY,
            HostTargetApp::Coreldraw => &CDR_LAYOUT_BUSY,
            HostTargetApp::Illustrator => &AI_LAYOUT_BUSY,
        };
        Self::acquire_for(flag, target.display_name())
    }

    fn acquire_for(flag: &'static AtomicU8, app_name: &str) -> Result<Self, String> {
        flag.compare_exchange(
            LAYOUT_IDLE,
            LAYOUT_RUNNING,
            Ordering::AcqRel,
            Ordering::Acquire,
        )
        .map_err(|state| {
            if state == LAYOUT_INTERRUPTED {
                format!(
                    "{} 上次排版任务被中断。请先核验目标软件的文档与交互状态，再重开 MOMO 后重试。",
                    app_name
                )
            } else {
                format!("{} 正在执行排版任务，请等待当前任务完成后重试", app_name)
            }
        })?;
        Ok(Self {
            state: flag,
            interrupted: false,
        })
    }

    fn run_cscript(&mut self, cmd: Command, timeout: Duration) -> Result<(), String> {
        let mut interrupted = false;
        let res = run_cscript_with_timeout(cmd, timeout, &mut interrupted);
        self.interrupted |= interrupted;
        res
    }
}

impl Drop for LayoutApplicationGuard {
    fn drop(&mut self) {
        let next = if self.interrupted {
            LAYOUT_INTERRUPTED
        } else {
            LAYOUT_IDLE
        };
        self.state.store(next, Ordering::Release);
    }
}

fn unique_nanos() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

struct LayoutAttempt {
    directory: PathBuf,
    manifest: PathBuf,
    warnings_file: PathBuf,
    jsx: Option<PathBuf>,
    vbs: PathBuf,
    preview: Option<PathBuf>,
}

fn write_new_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?
        .write_all(bytes)
}

fn write_vbs_file(path: &Path, script: &str) -> io::Result<()> {
    // Windows Script Host reads a BOM-marked UTF-16 script without using the system code page.
    let mut bytes = vec![0xff, 0xfe];
    bytes.extend(script.encode_utf16().flat_map(u16::to_le_bytes));
    write_new_file(path, &bytes)
}

impl LayoutAttempt {
    fn create(job: &HostLayoutJob, target: HostTargetApp) -> Result<Self, String> {
        let parent = std::env::temp_dir();
        for _ in 0..8 {
            let directory = parent.join(format!(
                "momo-host-layout-{}-{}-{}",
                std::process::id(),
                unique_nanos(),
                NEXT_LAYOUT_ATTEMPT.fetch_add(1, Ordering::Relaxed)
            ));
            match private_directory(&directory) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("创建宿主排版临时目录失败：{}", e)),
            }

            let manifest = directory.join("manifest.json");
            let warnings_file = directory.join("warnings.txt");
            let vbs = directory.join("runner.vbs");
            let jsx = match target {
                HostTargetApp::Photoshop | HostTargetApp::Illustrator => {
                    Some(directory.join("layout.jsx"))
                }
                HostTargetApp::Coreldraw => None,
            };

            let preview = job
                .preview_png_path
                .as_ref()
                .map(|_| directory.join("preview.png"));
            let attempt = Self {
                directory,
                manifest,
                warnings_file,
                jsx,
                vbs,
                preview,
            };

            let write_res = (|| -> Result<(), String> {
                let mut job = job.clone();
                job.elements.sort_by_key(|element| element.z_index);
                job.preview_png_path = attempt
                    .preview
                    .as_ref()
                    .map(|p| {
                        p.to_str()
                            .map(str::to_owned)
                            .ok_or("临时预览路径须为 UTF-8")
                    })
                    .transpose()?;
                let warnings_path = attempt
                    .warnings_file
                    .to_str()
                    .ok_or("临时告警文件路径须为 UTF-8")?;
                #[derive(Serialize)]
                #[serde(rename_all = "camelCase")]
                struct Manifest<'a> {
                    #[serde(flatten)]
                    job: &'a HostLayoutJob,
                    warnings_path: &'a str,
                }
                let payload = Manifest {
                    job: &job,
                    warnings_path,
                };
                let manifest_bytes = serde_json::to_vec_pretty(&payload)
                    .map_err(|e| format!("编码排版清单失败：{}", e))?;
                write_new_file(&attempt.manifest, &manifest_bytes)
                    .map_err(|e| format!("写入排版清单失败：{}", e))?;

                let manifest_str = attempt
                    .manifest
                    .to_str()
                    .ok_or("临时清单路径包含非 UTF-8 字符")?;

                match target {
                    HostTargetApp::Photoshop => {
                        let jsx_path = attempt.jsx.as_ref().unwrap();
                        let jsx_str = jsx_path.to_str().ok_or("临时 JSX 路径无效")?;
                        let jsx_body = photoshop::build_jsx_script(manifest_str)?;
                        let vbs_body = photoshop::build_runner_vbs(jsx_str)?;
                        write_new_file(jsx_path, format!("\u{feff}{jsx_body}").as_bytes())
                            .map_err(|e| format!("写入 Photoshop JSX 失败：{}", e))?;
                        write_vbs_file(&attempt.vbs, &vbs_body)
                            .map_err(|e| format!("写入 Photoshop 启动脚本失败：{}", e))?;
                    }
                    HostTargetApp::Illustrator => {
                        let jsx_path = attempt.jsx.as_ref().unwrap();
                        let jsx_str = jsx_path.to_str().ok_or("临时 JSX 路径无效")?;
                        let jsx_body = illustrator::build_jsx_script(manifest_str)?;
                        let vbs_body = illustrator::build_runner_vbs(jsx_str)?;
                        write_new_file(jsx_path, format!("\u{feff}{jsx_body}").as_bytes())
                            .map_err(|e| format!("写入 Illustrator JSX 失败：{}", e))?;
                        write_vbs_file(&attempt.vbs, &vbs_body)
                            .map_err(|e| format!("写入 Illustrator 启动脚本失败：{}", e))?;
                    }
                    HostTargetApp::Coreldraw => {
                        let vbs_body = coreldraw::build_vbs_script(manifest_str)?;
                        write_vbs_file(&attempt.vbs, &vbs_body)
                            .map_err(|e| format!("写入 CorelDRAW VBS 失败：{}", e))?;
                    }
                }
                Ok(())
            })();

            write_res?;
            return Ok(attempt);
        }
        Err("创建独占宿主排版临时目录冲突，请稍后重试".into())
    }
}

impl Drop for LayoutAttempt {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.manifest);
        let _ = std::fs::remove_file(&self.warnings_file);
        if let Some(jsx) = &self.jsx {
            let _ = std::fs::remove_file(jsx);
        }
        let _ = std::fs::remove_file(&self.vbs);
        if let Some(preview) = &self.preview {
            let _ = std::fs::remove_file(preview);
        }
        let _ = std::fs::remove_dir(&self.directory);
    }
}

fn decode_script_stderr(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .lines()
        .map(|line| {
            if let Some((prefix, description)) = line.split_once(" Description=") {
                if let Ok(decoded) = serde_json::from_str::<String>(description) {
                    return format!("{} Description={}", prefix, decoded);
                }
            }
            line.to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn run_cscript_with_timeout(
    mut cmd: Command,
    timeout: Duration,
    interrupted: &mut bool,
) -> Result<(), String> {
    use std::io::Read;
    *interrupted = false;
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 cscript 执行宿主脚本失败：{}", e))?;
    let mut stderr = child.stderr.take().ok_or("无法读取 cscript 错误输出管道")?;
    let reader = std::thread::spawn(move || {
        let mut retained = Vec::new();
        let mut buf = [0u8; 1024];
        loop {
            match stderr.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let keep = n.min(8192usize.saturating_sub(retained.len()));
                    retained.extend_from_slice(&buf[..keep]);
                }
            }
        }
        retained
    });

    let deadline = Instant::now() + timeout;
    let wait_res = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status.code().unwrap_or(-1)),
            Err(e) => break Err(format!("等待 cscript 结束失败：{}", e)),
            Ok(None) if Instant::now() >= deadline => {
                break Err(format!(
                    "宿主排版超时（{}s），仅终止本次 cscript 子进程；目标软件未关闭。",
                    timeout.as_secs()
                ));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(25)),
        }
    };

    if wait_res.is_err() {
        *interrupted = true;
        // 仅终止本次 cscript 子进程，绝不使用 taskkill /T 误杀用户的宿主软件
        let _ = child.kill();
        let _ = child.wait();
    }

    let diag = decode_script_stderr(&reader.join().unwrap_or_default());
    let suffix = if diag.is_empty() {
        String::new()
    } else {
        format!("：{}", diag)
    };

    match wait_res {
        Ok(0) => Ok(()),
        Ok(code) => Err(format!("宿主脚本退出码 {}{}", code, suffix)),
        Err(err) => Err(format!(
            "{}{}；请先核验目标软件的文档与交互状态，再重开 MOMO 后重试。",
            err, suffix
        )),
    }
}

/// 执行 1:1 宿主软件无损分层排版任务。
pub fn execute_host_layout(job: &HostLayoutJob) -> Result<HostLayoutResult, String> {
    execute_host_layout_with(job, detect_host_apps, |attempt, guard| {
        let mut cmd = Command::new("cscript.exe");
        cmd.arg("//nologo").arg(&attempt.vbs);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        guard.run_cscript(cmd, Duration::from_secs(240))
    })
}

fn execute_host_layout_with(
    job: &HostLayoutJob,
    detect: impl FnOnce() -> HostAppsStatus,
    run: impl FnOnce(&LayoutAttempt, &mut LayoutApplicationGuard) -> Result<(), String>,
) -> Result<HostLayoutResult, String> {
    use std::io::Read;

    validate_job_paths(job)?;
    let target = HostTargetApp::parse(&job.target_app)?;

    let out_doc_path = Path::new(&job.output_document_path);
    let out_parent = out_doc_path.parent().ok_or("输出工程文档路径缺少父目录")?;
    if !out_parent.is_dir() {
        return Err("输出工程文档所在父目录不存在".into());
    }
    if let Some(preview_raw) = job.preview_png_path.as_deref() {
        let preview_parent = Path::new(preview_raw)
            .parent()
            .ok_or("预览 PNG 路径缺少父目录")?;
        if !preview_parent.is_dir() {
            return Err("预览 PNG 所在父目录不存在".into());
        }
    }

    for el in &job.elements {
        if let Some(asset_raw) = el.asset_path.as_deref() {
            let meta = std::fs::symlink_metadata(asset_raw)
                .map_err(|_| format!("元素「{}」的本地素材文件不存在：{}", el.id, asset_raw))?;
            if !meta.is_file() || is_link_or_reparse_point(&meta) || meta.len() == 0 {
                return Err(format!("元素「{}」的本地素材不是有效非空文件", el.id));
            }
            if let Some(preview) = job.preview_png_path.as_deref() {
                if let (Ok(asset), Ok(output)) =
                    (fs::canonicalize(asset_raw), fs::canonicalize(preview))
                {
                    if asset == output {
                        return Err("预览 PNG 输出路径不能覆盖输入素材文件".into());
                    }
                }
            }
        }
    }

    let status = detect();
    let installed = match target {
        HostTargetApp::Photoshop => status.photoshop,
        HostTargetApp::Coreldraw => status.coreldraw,
        HostTargetApp::Illustrator => status.illustrator,
    };
    if !installed {
        return Err(format!(
            "本机未检测到已安装的 {}，可改用离线智能对象 PSD 或多层 SVG 导出",
            target.display_name()
        ));
    }

    let mut guard = LayoutApplicationGuard::acquire(target)?;
    let attempt = LayoutAttempt::create(job, target)?;

    run(&attempt, &mut guard)
        .map_err(|e| format!("{} 无损排版执行失败：{}", target.display_name(), e))?;

    let meta = fs::symlink_metadata(out_doc_path)
        .map_err(|e| format!("{} 未生成输出工程文件：{}", target.display_name(), e))?;
    let mut header = [0u8; 4];
    let valid = meta.is_file()
        && !is_link_or_reparse_point(&meta)
        && fs::File::open(out_doc_path)
            .and_then(|mut file| file.read_exact(&mut header))
            .is_ok()
        && match target {
            HostTargetApp::Photoshop => &header == b"8BPS",
            HostTargetApp::Illustrator => &header == b"%PDF",
            HostTargetApp::Coreldraw => matches!(&header, b"RIFF" | b"PK\x03\x04"),
        };
    if !valid {
        return Err(format!(
            "{} 输出工程文件缺少有效文件头",
            target.display_name()
        ));
    }

    let mut warnings = Vec::new();
    if let Ok(raw_warn) = std::fs::read_to_string(&attempt.warnings_file) {
        for line in raw_warn.lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                warnings.push(trimmed.to_string());
            }
        }
    }

    let final_preview = match (attempt.preview.as_deref(), job.preview_png_path.as_ref()) {
        (Some(produced), Some(destination)) => {
            let mut header = [0u8; 8];
            if fs::File::open(produced)
                .and_then(|mut file| file.read_exact(&mut header))
                .is_ok()
                && &header == PNG_SIGNATURE
            {
                match fs::copy(produced, destination) {
                    Ok(_) => Some(destination.clone()),
                    Err(err) => {
                        warnings.push(format!("无法保存预览 PNG：{err}"));
                        None
                    }
                }
            } else {
                warnings.push(format!(
                    "{} 已保存主工程文件，但未生成预览 PNG",
                    target.display_name()
                ));
                None
            }
        }
        _ => None,
    };

    Ok(HostLayoutResult {
        target_app: target.canonical_id().to_string(),
        document_path: job.output_document_path.clone(),
        preview_png_path: final_preview,
        bytes: meta.len(),
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    static GUARD_TESTS: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn temp_fixture() -> StageSession {
        let directory = std::env::temp_dir().join(format!(
            "momo-host-layout-test-{}-{}",
            std::process::id(),
            unique_nanos()
        ));
        private_directory(&directory).unwrap();
        StageSession {
            directory,
            files: Vec::new(),
            keep: false,
        }
    }

    fn stage_item(id: &str, name: &str, encoded: &str) -> StageAssetItem {
        StageAssetItem {
            id: id.into(),
            file_name: name.into(),
            bytes_base64: encoded.into(),
        }
    }

    #[test]
    fn stage_assets_creates_absolute_paths_with_exact_bytes_and_no_name_collisions() {
        let temp = temp_fixture();
        let files = stage_assets_in(
            vec![
                stage_item("svg", r"../品牌\:mark.SVG", "PHN2Zy8+"),
                stage_item("png", "plate.png", "iVBORw0KGgo="),
                stage_item("png-copy", "plate.PNG", "iVBORw0KGgo="),
            ],
            &temp.directory,
        )
        .unwrap();

        assert_eq!(files.len(), 3);
        assert_eq!(files[0].id, "svg");
        assert_eq!(files[0].bytes, 6);
        let parent = Path::new(&files[0].asset_path).parent().unwrap().to_owned();
        assert_eq!(
            parent.parent().unwrap(),
            temp.directory.join("momo-host-layout-stage")
        );
        assert_ne!(
            files[1].asset_path.to_lowercase(),
            files[2].asset_path.to_lowercase()
        );
        for (file, (name, bytes)) in files.iter().zip([
            ("0-品牌mark.SVG", b"<svg/>".as_slice()),
            ("1-plate.png", PNG_SIGNATURE.as_slice()),
            ("2-plate.PNG", PNG_SIGNATURE.as_slice()),
        ]) {
            let path = Path::new(&file.asset_path);
            assert!(path.is_absolute());
            assert_eq!(path.parent().unwrap(), parent);
            assert_eq!(path.file_name().unwrap(), name);
            let actual = fs::read(path).unwrap();
            fs::remove_file(path).unwrap();
            assert_eq!(actual, bytes);
        }
        fs::remove_dir(&parent).unwrap();
        fs::remove_dir(parent.parent().unwrap()).unwrap();
    }

    #[test]
    fn stage_assets_rolls_back_batch_when_any_item_is_invalid() {
        let temp = temp_fixture();
        for (name, data) in [
            ("script.svg", "PHN2Zz48U0NSSVBULz48L3N2Zz4="),
            ("non-utf8.svg", "/w=="),
            ("not-png.png", "PHN2Zy8+"),
            ("unknown.exe", "PHN2Zy8+"),
            ("broken.svg", "!!??"),
        ] {
            let err = stage_assets_in(
                vec![
                    stage_item("valid", "ok.svg", "PHN2Zy8+"),
                    stage_item("bad", name, data),
                ],
                &temp.directory,
            )
            .unwrap_err();
            assert!(err.contains("第 2 个素材"), "{err}");
            assert!(fs::read_dir(temp.directory.join("momo-host-layout-stage"))
                .unwrap()
                .next()
                .is_none());
        }
        fs::remove_dir(temp.directory.join("momo-host-layout-stage")).unwrap();
        let batch = (0..65)
            .map(|_| stage_item("item", "ok.svg", "PHN2Zy8+"))
            .collect();
        assert!(stage_assets_in(batch, &temp.directory)
            .unwrap_err()
            .contains("64 个"));
        assert!(!temp.directory.join("momo-host-layout-stage").exists());
        let too_large = "A".repeat((MAX_ASSET_BYTES + 1).div_ceil(3) * 4);
        assert!(decode_asset_base64(&too_large)
            .unwrap_err()
            .contains("64 MiB"));
    }

    #[test]
    fn simulated_host_uses_sorted_manifest_and_does_not_return_a_stale_preview() {
        let _lock = GUARD_TESTS.lock().unwrap();
        let mut temp = temp_fixture();
        let output = temp.directory.join("中文海报.cdr");
        let preview = temp.directory.join("预览.png");
        fs::write(&preview, PNG_SIGNATURE).unwrap();
        temp.files.extend([output.clone(), preview.clone()]);
        let mut job = sample_job("coreldraw", output.to_str().unwrap());
        job.elements.retain(|element| element.asset_path.is_none());
        job.elements.reverse();
        job.preview_png_path = Some(preview.to_str().unwrap().into());
        let mut attempted_dir = PathBuf::new();
        let result = execute_host_layout_with(
            &job,
            || HostAppsStatus {
                photoshop: false,
                coreldraw: true,
                illustrator: false,
            },
            |attempt, _| {
                attempted_dir = attempt.directory.clone();
                let manifest: serde_json::Value =
                    serde_json::from_slice(&fs::read(&attempt.manifest).unwrap()).unwrap();
                assert_eq!(manifest["elements"][0]["id"], "bg-1");
                assert_eq!(manifest["elements"][1]["id"], "title-1");
                assert_eq!(
                    manifest["outputDocumentPath"].as_str().unwrap(),
                    output.to_str().unwrap()
                );
                assert_ne!(
                    manifest["previewPngPath"].as_str().unwrap(),
                    preview.to_str().unwrap()
                );
                let script = fs::read(&attempt.vbs).unwrap();
                assert!(script.starts_with(&[0xff, 0xfe]));
                let script: Vec<_> = script[2..]
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                assert!(String::from_utf16(&script).unwrap().contains("辅助线层"));
                fs::write(&output, b"PK\x03\x04mock CDR").map_err(|e| e.to_string())
            },
        )
        .unwrap();
        assert_eq!(result.document_path, output.to_str().unwrap());
        assert!(result.preview_png_path.is_none());
        assert!(result
            .warnings
            .iter()
            .any(|warning| warning.contains("未生成预览 PNG")));
        assert_eq!(fs::read(preview).unwrap(), PNG_SIGNATURE);
        assert!(!attempted_dir.exists());
    }

    fn sample_job(target: &str, out_path: &str) -> HostLayoutJob {
        HostLayoutJob {
            target_app: target.to_string(),
            title: Some("夏季饮品海报 1:1 还原".to_string()),
            page: HostPageSpec {
                trim_width_mm: 210.0,
                trim_height_mm: 297.0,
                bleed_mm: 3.0,
                safe_mm: 5.0,
                dpi: 300,
                color_mode: "RGB".to_string(),
            },
            elements: vec![
                HostElementSpec {
                    id: "bg-1".to_string(),
                    name: "出血底色".to_string(),
                    kind: "parametric-vector".to_string(),
                    role: "background".to_string(),
                    z_index: 0,
                    x_mm: -3.0,
                    y_mm: -3.0,
                    width_mm: 216.0,
                    height_mm: 303.0,
                    opacity: 1.0,
                    shape: Some("rect".to_string()),
                    corner_radius_mm: None,
                    fill_hex: Some("#FFF8F0".to_string()),
                    gradient_stops: None,
                    stroke_hex: None,
                    stroke_width_mm: None,
                    asset_path: None,
                    text: None,
                    font_post_script_name: None,
                    font_family: None,
                    font_size_pt: None,
                    line_height_ratio: None,
                    letter_spacing_em: None,
                    color_hex: None,
                    align: None,
                    rotation_deg: None,
                },
                HostElementSpec {
                    id: "logo-1".to_string(),
                    name: "品牌矢量标志".to_string(),
                    kind: "svg-vector".to_string(),
                    role: "logo".to_string(),
                    z_index: 10,
                    x_mm: 15.0,
                    y_mm: 14.0,
                    width_mm: 42.0,
                    height_mm: 16.0,
                    opacity: 1.0,
                    shape: None,
                    corner_radius_mm: None,
                    fill_hex: None,
                    gradient_stops: None,
                    stroke_hex: None,
                    stroke_width_mm: None,
                    asset_path: Some(r"G:\temp\momo_assets\brand_logo.svg".to_string()),
                    text: None,
                    font_post_script_name: None,
                    font_family: None,
                    font_size_pt: None,
                    line_height_ratio: None,
                    letter_spacing_em: None,
                    color_hex: None,
                    align: None,
                    rotation_deg: None,
                },
                HostElementSpec {
                    id: "hero-1".to_string(),
                    name: "主视觉冷萃杯".to_string(),
                    kind: "smart-bitmap".to_string(),
                    role: "subject".to_string(),
                    z_index: 20,
                    x_mm: 35.0,
                    y_mm: 68.0,
                    width_mm: 140.0,
                    height_mm: 160.0,
                    opacity: 1.0,
                    shape: None,
                    corner_radius_mm: None,
                    fill_hex: None,
                    gradient_stops: None,
                    stroke_hex: None,
                    stroke_width_mm: None,
                    asset_path: Some(r"G:\temp\momo_assets\hero_4x_300dpi.png".to_string()),
                    text: None,
                    font_post_script_name: None,
                    font_family: None,
                    font_size_pt: None,
                    line_height_ratio: None,
                    letter_spacing_em: None,
                    color_hex: None,
                    align: None,
                    rotation_deg: None,
                },
                HostElementSpec {
                    id: "title-1".to_string(),
                    name: "主标题".to_string(),
                    kind: "editable-text".to_string(),
                    role: "headline".to_string(),
                    z_index: 30,
                    x_mm: 20.0,
                    y_mm: 242.0,
                    width_mm: 170.0,
                    height_mm: 24.0,
                    opacity: 1.0,
                    shape: None,
                    corner_radius_mm: None,
                    fill_hex: None,
                    gradient_stops: None,
                    stroke_hex: None,
                    stroke_width_mm: None,
                    asset_path: None,
                    text: Some("冰爽生椰 · 鲜萃上市".to_string()),
                    font_post_script_name: Some("MicrosoftYaHei-Bold".to_string()),
                    font_family: Some("Microsoft YaHei".to_string()),
                    font_size_pt: Some(36.0),
                    line_height_ratio: Some(1.25),
                    letter_spacing_em: Some(0.04),
                    color_hex: Some("#1F2937".to_string()),
                    align: Some("center".to_string()),
                    rotation_deg: Some(0.0),
                },
            ],
            output_document_path: out_path.to_string(),
            preview_png_path: Some(r"G:\temp\momo_out\poster.preview.png".to_string()),
            keep_open_in_host: false,
        }
    }

    #[test]
    fn host_layout_job_camel_case_json_roundtrip() {
        let job = sample_job("photoshop", r"G:\temp\momo_out\poster.psd");
        let val = serde_json::to_value(&job).unwrap();
        assert_eq!(val["targetApp"], "photoshop");
        assert_eq!(val["page"]["trimWidthMm"], 210.0);
        assert_eq!(val["page"]["bleedMm"], 3.0);
        assert_eq!(val["page"]["safeMm"], 5.0);
        assert_eq!(val["outputDocumentPath"], r"G:\temp\momo_out\poster.psd");
        assert_eq!(
            val["elements"][3]["fontPostScriptName"],
            "MicrosoftYaHei-Bold"
        );

        let decoded: HostLayoutJob = serde_json::from_value(val).unwrap();
        assert_eq!(decoded.elements.len(), 4);
        assert!(validate_job_paths(&decoded).is_ok());
    }

    #[test]
    fn validate_job_paths_accepts_valid_jobs_and_rejects_unsafe_or_mismatched_paths() {
        assert!(validate_job_paths(&sample_job("photoshop", r"G:\交付\海报.psd")).is_ok());
        assert!(validate_job_paths(&sample_job("coreldraw", r"G:\交付\海报.CDR")).is_ok());
        assert!(validate_job_paths(&sample_job("illustrator", r"G:\交付\海报.ai")).is_ok());

        // 拒绝扩展名与宿主不匹配
        assert!(validate_job_paths(&sample_job("photoshop", r"G:\交付\海报.ai")).is_err());
        assert!(validate_job_paths(&sample_job("coreldraw", r"G:\交付\海报.psd")).is_err());
        assert!(validate_job_paths(&sample_job("illustrator", r"G:\交付\海报.cdr")).is_err());

        // 拒绝空路径、控制字符、超长路径、相对路径、裸盘符、UNC、父目录穿越与保留设备名
        let long_path = format!(r"G:\{}\poster.psd", "a".repeat(1030));
        for invalid in [
            "",
            "   ",
            "relative/poster.psd",
            r".\poster.psd",
            "G:",
            "G:poster.psd",
            r"\poster.psd",
            r"\\server\share\poster.psd",
            r"\\?\G:\poster.psd",
            r"G:\out\..\poster.psd",
            "G:\\out\\bad\0name.psd",
            "G:\\out\\bad\nname.psd",
            r"G:\out\CON.psd",
            r"G:\out\poster.psd ",
            long_path.as_str(),
        ] {
            let job = sample_job("photoshop", invalid);
            assert!(
                validate_job_paths(&job).is_err(),
                "应当拒绝非法路径: {invalid:?}"
            );
        }

        // 拒绝非 .png 预览路径与覆盖输入素材
        let mut bad_preview = sample_job("photoshop", r"G:\交付\海报.psd");
        bad_preview.preview_png_path = Some(r"G:\交付\海报.jpg".to_string());
        assert!(validate_job_paths(&bad_preview).is_err());

        let mut overwrite_asset = sample_job("photoshop", r"G:\交付\海报.psd");
        overwrite_asset.preview_png_path =
            Some(r"G:\temp\momo_assets\hero_4x_300dpi.png".to_string());
        assert!(validate_job_paths(&overwrite_asset).is_err());

        // 拒绝非法 asset_path（相对路径或非 .svg/.png 后缀）
        let mut bad_asset = sample_job("photoshop", r"G:\交付\海报.psd");
        bad_asset.elements[1].asset_path = Some("relative/logo.svg".to_string());
        assert!(validate_job_paths(&bad_asset).is_err());
        bad_asset.elements[1].asset_path = Some(r"G:\temp\momo_assets\logo.exe".to_string());
        assert!(validate_job_paths(&bad_asset).is_err());

        // 拒绝覆盖已存在的非空目录
        let dir = std::env::temp_dir().join(format!(
            "momo-host-layout-nonempty-{}-{}",
            std::process::id(),
            unique_nanos()
        ));
        std::fs::create_dir(&dir).unwrap();
        let inner_file = dir.join("keep.txt");
        std::fs::write(&inner_file, b"keep").unwrap();
        let dir_as_psd_parent = std::env::temp_dir().join(format!(
            "momo-host-layout-dir-{}-{}.psd",
            std::process::id(),
            unique_nanos()
        ));
        std::fs::create_dir(&dir_as_psd_psd_name(&dir_as_psd_parent)).unwrap();
        let inner2 = dir_as_psd_parent.join("existing.dat");
        std::fs::write(&inner2, b"important").unwrap();
        let dir_job = sample_job("photoshop", dir_as_psd_parent.to_str().unwrap());
        let err = validate_job_paths(&dir_job).unwrap_err();
        assert!(err.contains("非空目录"), "{err}");

        let _ = std::fs::remove_file(&inner_file);
        let _ = std::fs::remove_dir(&dir);
        let _ = std::fs::remove_file(&inner2);
        let _ = std::fs::remove_dir(&dir_as_psd_parent);
    }

    fn dir_as_psd_psd_name(p: &Path) -> PathBuf {
        p.to_path_buf()
    }

    #[test]
    fn independent_busy_guards_isolate_each_host_application() {
        let _lock = GUARD_TESTS.lock().unwrap();
        let ps_guard = LayoutApplicationGuard::acquire(HostTargetApp::Photoshop).unwrap();
        assert!(LayoutApplicationGuard::acquire(HostTargetApp::Photoshop).is_err());
        // Photoshop 忙碌时，CorelDRAW 与 Illustrator 锁互不干扰
        let cdr_guard = LayoutApplicationGuard::acquire(HostTargetApp::Coreldraw).unwrap();
        let ai_guard = LayoutApplicationGuard::acquire(HostTargetApp::Illustrator).unwrap();
        assert!(LayoutApplicationGuard::acquire(HostTargetApp::Coreldraw).is_err());
        assert!(LayoutApplicationGuard::acquire(HostTargetApp::Illustrator).is_err());
        drop(ps_guard);
        drop(cdr_guard);
        drop(ai_guard);
        assert!(LayoutApplicationGuard::acquire(HostTargetApp::Photoshop).is_ok());
        assert!(LayoutApplicationGuard::acquire(HostTargetApp::Coreldraw).is_ok());
        assert!(LayoutApplicationGuard::acquire(HostTargetApp::Illustrator).is_ok());
    }

    #[test]
    fn detect_host_apps_queries_registry_without_launching_gui() {
        let started = Instant::now();
        let status = detect_host_apps();
        let val = serde_json::to_value(&status).unwrap();
        assert!(val["photoshop"].is_boolean());
        assert!(val["coreldraw"].is_boolean());
        assert!(val["illustrator"].is_boolean());
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
