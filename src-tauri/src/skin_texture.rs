//! FaceUpDAT 只提供皮肤亮度细纹；底图的结构、色度和 Alpha 继续沿用。
#[path = "skin_texture/pixels.rs"]
mod pixels;

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use image::{
    DynamicImage, GenericImageView, GrayImage, ImageDecoder, ImageFormat, Rgba, RgbaImage,
};
use ndarray::{Array4, Ix4};
use ort::value::TensorRef;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{ipc::Channel, Manager};

use pixels::{Geometry, Patch, Settings, CROP, GRID};

type SResult<T> = Result<T, String>;
const MODEL_NAME: &str = "4xFaceUpDAT_fp32_opset17.onnx";
const MODEL_BYTES: u64 = 64_531_231;
const MODEL_SHA: &str = "e02a5ac062cc5bee619a3b01bd294064063e090fbdab7dede98cf32cd353a05f";
const DETECTOR_NAME: &str = "scrfd_2.5g_bnkps.onnx";
const DETECTOR_BYTES: u64 = 3_290_207;
const DETECTOR_SHA: &str = "bc24bb349491481c3ca793cf89306723162c280cb284c5a5e49df3760bf5c2ce";
const MAX_SIDE: u32 = 16_384;
const MAX_PIXELS: u64 = 268_435_456;
const MAX_SOURCE_PIXELS: u64 = 64_000_000;
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_FACES: usize = 8;
const CANCELLED: &str = "已取消皮肤纹理处理";
// 这是防错图/错裁片的保守策略阈值，并非已在真实人像集上标定的识别准确率：
// 同源缩放与亮度线性变化相关性接近1，正交结构接近0（见 pixels 的合成用例）。
// 源图→底图须≥.85，供体→底图须≥.80；低频标准差<.5则无充分对齐证据。
const SOURCE_CORRELATION: f32 = 0.85;
const DONOR_CORRELATION: f32 = 0.80;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase", tag = "kind", content = "data")]
pub enum SkinTextureEvent {
    Stage { stage: String, pct: f32 },
    Progress { pct: f32 },
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Timings {
    detection_ms: u64,
    load_ms: u64,
    inference_ms: u64,
    composite_ms: u64,
    write_ms: u64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SkinTextureResult {
    out_path: String,
    width: u32,
    height: u32,
    applied: bool,
    reason: String,
    face_count: usize,
    /// 首张可信人脸的归一化范围，只用于前端小裁片对照，不返回大图像素。
    #[serde(skip_serializing_if = "Option::is_none")]
    preview_rect: Option<PreviewRect>,
    /// 实际接受了非零整数亮度增量的底图像素数，不把眼唇/透明像素计入。
    skin_pixels: u64,
    /// 固定4×脸部分析网格、有效皮肤权重>.05处的亮度高频RMS（sigma=1.6）。
    luma_hf_rms_before: f64,
    luma_hf_rms_after: f64,
    elapsed_ms: u64,
    model: String,
    backend: String,
    timings: Timings,
}

#[derive(Serialize, Debug)]
pub struct PreviewRect {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

fn first_preview_rect(
    faces: &[crate::face::FaceDetection],
    width: u32,
    height: u32,
) -> Option<PreviewRect> {
    let (width, height) = (width as f32, height as f32);
    if width == 0.0 || height == 0.0 {
        return None;
    }
    faces.iter().find_map(|face| {
        let b = face.bounds;
        Geometry::new([b.x1, b.y1, b.x2, b.y2], face.landmarks?)?;
        let (x, y) = (b.x1.clamp(0.0, width), b.y1.clamp(0.0, height));
        let (x2, y2) = (b.x2.clamp(x, width), b.y2.clamp(y, height));
        (x2 > x && y2 > y).then_some(PreviewRect {
            x: x / width,
            y: y / height,
            w: (x2 - x) / width,
            h: (y2 - y) / height,
        })
    })
}

#[tauri::command]
pub async fn skin_texture_run(
    app: tauri::AppHandle,
    task_id: String,
    base_path: String,
    original_path: String,
    tier: String,
    strength: Option<f32>,
    mask_path: Option<String>,
    on_event: Channel<SkinTextureEvent>,
) -> SResult<SkinTextureResult> {
    let data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位本地目录：{e}"))?;
    let mut roots = vec![data.join("models")];
    if let Ok(resources) = app.path().resource_dir() {
        roots.push(resources.join("models"));
    }
    // 开发版只读复用既有权重；发行版没有工作区路径，也不会自动下载其他模型。
    #[cfg(debug_assertions)]
    roots.push(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("models/sr"),
    );
    tauri::async_runtime::spawn_blocking(move || {
        run(
            &task_id,
            Path::new(&base_path),
            Path::new(&original_path),
            &tier,
            strength,
            mask_path.as_deref().map(Path::new),
            &roots,
            &data.join("assets"),
            &|e| {
                let _ = on_event.send(e);
            },
        )
    })
    .await
    .map_err(|e| format!("皮肤纹理任务异常：{e}"))?
}

#[tauri::command]
pub fn skin_texture_cancel(task_id: String) {
    request_cancel(&task_id);
}

struct CancelEntry {
    flag: Arc<AtomicBool>,
    active: bool,
    touched: Instant,
}
static CANCELS: OnceLock<Mutex<HashMap<String, CancelEntry>>> = OnceLock::new();
fn cancels() -> &'static Mutex<HashMap<String, CancelEntry>> {
    CANCELS.get_or_init(|| Mutex::new(HashMap::new()))
}
fn valid_task_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'_' | b'-'))
}
struct Task {
    id: String,
    flag: Arc<AtomicBool>,
}
impl Task {
    fn start(id: &str) -> SResult<Self> {
        if !valid_task_id(id) {
            return Err("皮肤纹理任务 ID 无效".into());
        }
        let mut map = cancels().lock().map_err(|_| "取消状态锁已损坏")?;
        let e = map.entry(id.into()).or_insert_with(|| CancelEntry {
            flag: Arc::new(AtomicBool::new(false)),
            active: false,
            touched: Instant::now(),
        });
        if e.active {
            return Err("皮肤纹理任务 ID 已在运行".into());
        }
        e.active = true;
        Ok(Self {
            id: id.into(),
            flag: e.flag.clone(),
        })
    }
    fn check(&self) -> SResult<()> {
        if self.flag.load(Ordering::SeqCst) {
            Err(CANCELLED.into())
        } else {
            Ok(())
        }
    }
}
impl Drop for Task {
    fn drop(&mut self) {
        if let Ok(mut map) = cancels().lock() {
            if map
                .get(&self.id)
                .is_some_and(|e| Arc::ptr_eq(&e.flag, &self.flag))
            {
                map.remove(&self.id);
            }
        }
    }
}
fn request_cancel(id: &str) {
    if !valid_task_id(id) {
        return;
    }
    if let Ok(mut map) = cancels().lock() {
        let now = Instant::now();
        map.retain(|_, e| e.active || now.duration_since(e.touched) < Duration::from_secs(60));
        if let Some(e) = map.get_mut(id) {
            e.flag.store(true, Ordering::SeqCst);
            e.touched = now;
        } else if map.len() < 128 {
            map.insert(
                id.into(),
                CancelEntry {
                    flag: Arc::new(AtomicBool::new(true)),
                    active: false,
                    touched: now,
                },
            );
        }
    }
}

fn stage(report: &dyn Fn(SkinTextureEvent), text: &str, pct: f32) {
    report(SkinTextureEvent::Stage {
        stage: text.into(),
        pct,
    });
}
fn millis(t: Instant) -> u64 {
    t.elapsed().as_millis() as u64
}

fn settings(tier: &str, strength: Option<f32>) -> SResult<Settings> {
    let mut s = match tier {
        "light" => pixels::LIGHT,
        "medium" => pixels::MEDIUM,
        _ => return Err("皮肤纹理档位须为轻或中".into()),
    };
    if let Some(v) = strength {
        if !v.is_finite() || !(0.0..=1.0).contains(&v) {
            return Err("皮肤纹理强度须为 0–1 的有限数值".into());
        }
        s.amount = v;
    }
    Ok(s)
}

fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_type().is_symlink() || meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}
fn validate_local_path(path: &Path) -> SResult<()> {
    if !path.is_absolute() {
        return Err("皮肤纹理只接受本机绝对路径".into());
    }
    for component in path.components() {
        if matches!(component, Component::ParentDir) {
            return Err("路径不得包含上级目录跳转".into());
        }
        #[cfg(windows)]
        if let Component::Prefix(p) = component {
            use std::path::Prefix;
            if !matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) {
                return Err("皮肤纹理不读取网络盘或设备路径".into());
            }
            // verbatim 盘符的 absolute 判定含隐式根，仍须拒绝没有根分隔符的写法。
            if !matches!(path.components().nth(1), Some(Component::RootDir)) {
                return Err("皮肤纹理只接受本机绝对路径".into());
            }
        }
    }
    Ok(())
}
fn reject_links(path: &Path) -> SResult<()> {
    reject_links_with_metadata(path, |path| fs::symlink_metadata(path))
}
fn reject_links_with_metadata(
    path: &Path,
    metadata: impl FnOnce(&Path) -> std::io::Result<fs::Metadata>,
) -> SResult<()> {
    validate_local_path(path)?;
    // 盘符和根只做语法检查；与去噪一致，允许祖先目录经 junction 重定向。
    if !matches!(path.components().next_back(), Some(Component::Normal(_))) {
        return Ok(());
    }
    match metadata(path) {
        Ok(meta) if linked(&meta) => Err(format!("拒绝使用链接路径：{}", path.display())),
        Ok(meta) if !meta.is_file() => Err(format!("路径不是普通文件：{}", path.display())),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("检查路径失败：{e}")),
    }
}
fn local_file(path: &Path) -> SResult<PathBuf> {
    reject_links(path)?;
    let meta = fs::metadata(path).map_err(|e| format!("读取本地图片失败：{e}"))?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_FILE_BYTES {
        return Err("本地文件为空、不是普通文件或超过 2GiB".into());
    }
    let resolved = fs::canonicalize(path).map_err(|e| format!("解析本地路径失败：{e}"))?;
    validate_local_path(&resolved)?;
    Ok(resolved)
}

fn dimensions(w: u32, h: u32, max_pixels: u64) -> SResult<()> {
    if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE || w as u64 * h as u64 > max_pixels {
        return Err("图片超出皮肤纹理尺寸上限（底图16K、原图6400万像素）".into());
    }
    Ok(())
}
fn decoder(path: &Path) -> SResult<(impl ImageDecoder, ImageFormat)> {
    let mut reader = image::ImageReader::open(path)
        .map_err(|e| e.to_string())?
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let format = reader.format().ok_or("无法识别图片格式")?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(MAX_PIXELS * 4 + 64 * 1024 * 1024);
    reader.limits(limits);
    let d = reader
        .into_decoder()
        .map_err(|e| format!("读取图片头失败：{e}"))?;
    Ok((d, format))
}
fn decode_image(path: &Path, source: bool) -> SResult<(RgbaImage, Option<Vec<u8>>)> {
    let (mut d, _) = decoder(path)?;
    let (w, h) = d.dimensions();
    dimensions(
        w,
        h,
        if source {
            MAX_SOURCE_PIXELS
        } else {
            MAX_PIXELS
        },
    )?;
    if d.color_type().bits_per_pixel() / d.color_type().channel_count() as u16 != 8 {
        return Err("皮肤纹理目前只支持8位图片，未修改底图".into());
    }
    let icc = d
        .icc_profile()
        .map_err(|e| format!("读取底图 ICC 失败：{e}"))?;
    if icc.as_ref().is_some_and(|v| v.len() > 16 * 1024 * 1024) {
        return Err("ICC 配置超出16MiB上限".into());
    }
    let image = DynamicImage::from_decoder(d).map_err(|e| format!("解码本地图片失败：{e}"))?;
    let rgba = match image {
        DynamicImage::ImageRgba8(i) => i,
        i => i.into_rgba8(),
    };
    Ok((rgba, icc))
}

fn decode_mask(path: &Path, expected: (u32, u32)) -> SResult<GrayImage> {
    let (d, format) = decoder(path)?;
    if format != ImageFormat::Png || d.dimensions() != expected {
        return Err("皮肤蒙版须为底图坐标系的同尺寸 PNG（不接受原图坐标或自动拉伸）".into());
    }
    if d.color_type().bits_per_pixel() / d.color_type().channel_count() as u16 != 8 {
        return Err("皮肤蒙版须为8位 PNG".into());
    }
    let image = DynamicImage::from_decoder(d).map_err(|e| format!("解码皮肤蒙版失败：{e}"))?;
    // 白色为选中、黑色为不处理；有 Alpha 时再乘 Alpha，不将透明白视为有效蒙版。
    if let DynamicImage::ImageLuma8(gray) = image {
        return Ok(gray);
    }
    // 保留解码后的原色型逐像素转换，16K蒙版不再额外展开一个整图RGBA副本。
    Ok(GrayImage::from_fn(expected.0, expected.1, |x, y| {
        let p = image.get_pixel(x, y);
        image::Luma([
            (pixels::luma([p[0] as f32, p[1] as f32, p[2] as f32]) * p[3] as f32 / 255.0).round()
                as u8,
        ])
    }))
}

fn verified_model(
    roots: &[PathBuf],
    name: &str,
    size: u64,
    hash: &str,
    task: &Task,
) -> SResult<PathBuf> {
    for root in roots {
        let p = root.join(name);
        reject_links(&p)?;
        let mut file = match File::open(&p) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(format!("读取模型失败：{e}")),
        };
        if file.metadata().map_err(|e| e.to_string())?.len() != size {
            return Err(format!("{name} 大小与模型清单不符，请在模型管理中重新下载"));
        }
        let mut digest = Sha256::new();
        let mut buffer = [0u8; 128 * 1024];
        loop {
            task.check()?;
            let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            digest.update(&buffer[..n]);
        }
        if format!("{:x}", digest.finalize()) != hash {
            return Err(format!("{name} SHA-256 校验失败，未加载模型"));
        }
        return Ok(p);
    }
    Err(format!("缺少 {name}，请先在本地模型管理中安装；底图未修改"))
}

fn infer(crop: &RgbaImage, model: &Path, task: &Task, timings: &mut Timings) -> SResult<RgbaImage> {
    task.check()?;
    let start = Instant::now();
    let model = model.to_string_lossy();
    // 沿用同一路径会话缓存，避免每张脸重复加载；不请求纹理时此函数根本不会被调用。
    let cached = crate::model_cache::get_or_load_without_memory_pattern(&model)?;
    let mut session = cached.lock().map_err(|_| "FaceUpDAT 会话锁已损坏")?;
    timings.load_ms += millis(start);
    task.check()?;
    if session.inputs().len() != 1 || session.outputs().len() != 1 {
        return Err("FaceUpDAT 输入输出节点数量不符".into());
    }
    let tensor = Array4::from_shape_fn((1, 3, CROP, CROP), |(_, c, y, x)| {
        crop.get_pixel(x as u32, y as u32)[c] as f32 / 255.0
    });
    let name = session.inputs()[0].name().to_string();
    let start = Instant::now();
    task.check()?;
    let outputs = session
        .run(ort::inputs![name => TensorRef::from_array_view(&tensor).map_err(|e| e.to_string())?])
        .map_err(|e| format!("FaceUpDAT 推理失败：{e}"))?;
    timings.inference_ms += millis(start);
    task.check()?;
    let binding = outputs.iter().next().ok_or("FaceUpDAT 没有输出")?;
    let output = binding
        .1
        .try_extract_array::<f32>()
        .map_err(|e| e.to_string())?
        .into_dimensionality::<Ix4>()
        .map_err(|e| e.to_string())?;
    if output.dim() != (1, 3, GRID, GRID) || output.iter().any(|v| !v.is_finite()) {
        return Err("FaceUpDAT 输出尺寸或像素无效，底图未修改".into());
    }
    Ok(RgbaImage::from_fn(GRID as u32, GRID as u32, |x, y| {
        Rgba([
            (output[(0, 0, y as usize, x as usize)] * 255.0)
                .round()
                .clamp(0.0, 255.0) as u8,
            (output[(0, 1, y as usize, x as usize)] * 255.0)
                .round()
                .clamp(0.0, 255.0) as u8,
            (output[(0, 2, y as usize, x as usize)] * 255.0)
                .round()
                .clamp(0.0, 255.0) as u8,
            255,
        ])
    }))
}

fn patch_luma(image: &RgbaImage, patch: Patch, scale: [f32; 2], size: usize) -> Vec<f32> {
    (0..size * size)
        .map(|i| {
            let (x, y) = patch.position(i % size, i / size, size);
            pixels::luma(pixels::sample_rgb(image, x * scale[0], y * scale[1]))
        })
        .collect()
}

#[derive(Default)]
struct Processed {
    pixels: u64,
    before: f64,
    after: f64,
    samples: u64,
    misaligned: bool,
    preview_rect: Option<PreviewRect>,
}

fn process_faces(
    task: &Task,
    base: &mut RgbaImage,
    original: &RgbaImage,
    mask: Option<&GrayImage>,
    faces: &[crate::face::FaceDetection],
    settings: Settings,
    size: usize,
    donor: &mut dyn FnMut(&RgbaImage, &mut Timings) -> SResult<RgbaImage>,
    timings: &mut Timings,
    report: &dyn Fn(SkinTextureEvent),
) -> SResult<Processed> {
    let scale = [
        base.width() as f32 / original.width() as f32,
        base.height() as f32 / original.height() as f32,
    ];
    if (scale[0] / scale[1] - 1.0).abs() > 0.005 {
        return Err("底图与原图比例不一致，无法对齐皮肤纹理".into());
    }
    let mut stats = Processed::default();
    let mut claimed = Vec::new();
    let protections: Vec<Geometry> = faces
        .iter()
        .filter_map(|f| {
            f.landmarks.and_then(|p| {
                Geometry::new([f.bounds.x1, f.bounds.y1, f.bounds.x2, f.bounds.y2], p)
            })
        })
        .collect();
    let uncertain: Vec<[f32; 4]> = faces
        .iter()
        .filter_map(|f| {
            let b = [f.bounds.x1, f.bounds.y1, f.bounds.x2, f.bounds.y2];
            f.landmarks
                .and_then(|p| Geometry::new(b, p))
                .is_none()
                .then_some(b)
        })
        .collect();
    // 每张脸只保留固定1024²供体、权重和亮度网格，底图无全尺寸浮点副本。
    for (index, f) in faces.iter().take(MAX_FACES).enumerate() {
        task.check()?;
        let start = Instant::now();
        let b = [f.bounds.x1, f.bounds.y1, f.bounds.x2, f.bounds.y2];
        let Some(g) = f.landmarks.and_then(|p| Geometry::new(b, p)) else {
            continue;
        };
        // 无法可靠定位五官的另一张脸与本脸相交时，整张本脸保守跳过。
        if uncertain
            .iter()
            .any(|u| b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1])
        {
            continue;
        }
        let patch = Patch::for_face(b);
        let weight = pixels::skin_grid(base, patch, g, scale, mask, size);
        task.check()?;
        if !weight.iter().any(|v| *v > 0.05) {
            timings.composite_ms += millis(start);
            continue;
        }
        let base_y = patch_luma(base, patch, scale, size);
        let source_y = patch_luma(original, patch, [1.0; 2], size);
        if pixels::correlation(&base_y, &source_y, size).is_none_or(|r| r < SOURCE_CORRELATION) {
            stats.misaligned = true;
            timings.composite_ms += millis(start);
            continue;
        }
        let crop = RgbaImage::from_fn(CROP as u32, CROP as u32, |x, y| {
            let (sx, sy) = patch.position(x as usize, y as usize, CROP);
            let p = pixels::sample_rgb(original, sx, sy);
            Rgba([
                p[0].round() as u8,
                p[1].round() as u8,
                p[2].round() as u8,
                255,
            ])
        });
        timings.composite_ms += millis(start);
        stage(
            report,
            &format!("提取第{}张脸的皮肤细纹", index + 1),
            0.20 + 0.65 * index as f32 / faces.len().min(MAX_FACES).max(1) as f32,
        );
        task.check()?;
        let rendered = donor(&crop, timings)?;
        task.check()?;
        let start = Instant::now();
        if rendered.dimensions() != (size as u32, size as u32) {
            return Err("FaceUpDAT 供体必须是256裁片的4倍结果".into());
        }
        let donor_y: Vec<f32> = rendered
            .pixels()
            .map(|p| pixels::luma([p[0] as f32, p[1] as f32, p[2] as f32]))
            .collect();
        if pixels::correlation(&base_y, &donor_y, size).is_none_or(|r| r < DONOR_CORRELATION) {
            stats.misaligned = true;
            timings.composite_ms += millis(start);
            continue;
        }
        let correction = pixels::corrections(&base_y, &donor_y, size, settings);
        task.check()?;
        let changed = pixels::composite(
            base,
            patch,
            g,
            scale,
            mask,
            &weight,
            &correction,
            size,
            &protections,
            &claimed,
            &|| task.check(),
        )?;
        // 相交的皮肤只交给先处理的人脸，避免叠加超过单档限幅、重复统计像素。
        if changed > 0 {
            claimed.push(g);
            if stats.preview_rect.is_none() {
                stats.preview_rect = first_preview_rect(
                    std::slice::from_ref(f),
                    original.width(),
                    original.height(),
                );
            }
        }
        let after_y = patch_luma(base, patch, scale, size);
        let (before, count) = pixels::weighted_energy(&base_y, &weight, size);
        let (after, _) = pixels::weighted_energy(&after_y, &weight, size);
        stats.pixels += changed;
        stats.before += before;
        stats.after += after;
        stats.samples += count;
        timings.composite_ms += millis(start);
        report(SkinTextureEvent::Progress {
            pct: 0.20 + 0.65 * (index + 1) as f32 / faces.len().min(MAX_FACES).max(1) as f32,
        });
    }
    task.check()?;
    Ok(stats)
}

struct RemoveOnDrop(PathBuf, bool);
impl Drop for RemoveOnDrop {
    fn drop(&mut self) {
        if self.1 {
            let _ = fs::remove_file(&self.0);
        }
    }
}
static SERIAL: AtomicU64 = AtomicU64::new(0);

fn save_output(
    task: &Task,
    base: &RgbaImage,
    icc: Option<&[u8]>,
    assets: &Path,
    report: &dyn Fn(SkinTextureEvent),
) -> SResult<PathBuf> {
    task.check()?;
    validate_local_path(assets)?;
    fs::create_dir_all(assets).map_err(|e| format!("创建资产目录失败：{e}"))?;
    // 资产目录本身也可为 junction；解析后仍须是本机路径，只在其中创建新文件。
    let assets = fs::canonicalize(assets).map_err(|e| format!("解析资产目录失败：{e}"))?;
    validate_local_path(&assets)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let out = assets.join(format!(
        "skin-faceupdat-{now}-{}.png",
        SERIAL.fetch_add(1, Ordering::Relaxed)
    ));
    let temp = out.with_extension("png.tmp");
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|e| format!("创建皮肤纹理半成品失败：{e}"))?;
    let _temp = RemoveOnDrop(temp.clone(), true);
    stage(report, "写入并复核皮肤纹理成品", 0.92);
    task.check()?;
    crate::sr::save_image(base, &temp.to_string_lossy(), "png", 72, icc)?;
    task.check()?;
    // 有界整图回读验证尺寸、ICC及RGBA；释放验证图后再落位，不持有浮点大图。
    let (check, actual_icc) = decode_image(&temp, false)?;
    if check != *base || actual_icc.as_deref() != icc {
        return Err("皮肤纹理 PNG 回读、Alpha 或 ICC 校验失败".into());
    }
    drop(check);
    task.check()?;
    // 先保留新文件名，拒绝覆盖已有资产；取消或落位失败自动删除本任务文件。
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&out)
        .map_err(|e| format!("预留新资产失败：{e}"))?;
    let mut cleanup = RemoveOnDrop(out.clone(), true);
    fs::rename(&temp, &out).map_err(|e| format!("原子保存皮肤纹理失败：{e}"))?;
    task.check()?;
    stage(report, "皮肤纹理处理完成", 1.0);
    task.check()?;
    cleanup.1 = false;
    Ok(out)
}

fn run(
    task_id: &str,
    base_path: &Path,
    original_path: &Path,
    tier: &str,
    strength: Option<f32>,
    mask_path: Option<&Path>,
    roots: &[PathBuf],
    assets: &Path,
    report: &dyn Fn(SkinTextureEvent),
) -> SResult<SkinTextureResult> {
    let started = Instant::now();
    let task = Task::start(task_id)?;
    task.check()?;
    let config = settings(tier, strength)?;
    let base_path = local_file(base_path)?;
    let original_path = local_file(original_path)?;
    stage(report, "读取底图与原图", 0.02);
    let (mut base, icc) = decode_image(&base_path, false)?;
    task.check()?;
    let mut result = SkinTextureResult {
        out_path: base_path.to_string_lossy().into_owned(),
        width: base.width(),
        height: base.height(),
        applied: false,
        reason: "empty-mask".into(),
        face_count: 0,
        preview_rect: None,
        skin_pixels: 0,
        luma_hf_rms_before: 0.0,
        luma_hf_rms_after: 0.0,
        elapsed_ms: 0,
        model: MODEL_NAME.into(),
        backend: String::new(),
        timings: Timings::default(),
    };
    if config.amount == 0.0 {
        result.reason = "zero-strength".into();
        result.elapsed_ms = millis(started);
        return Ok(result);
    }
    let mask = mask_path
        .map(|p| local_file(p).and_then(|p| decode_mask(&p, base.dimensions())))
        .transpose()?;
    task.check()?;
    if mask
        .as_ref()
        .is_some_and(|m| m.as_raw().iter().all(|v| *v == 0))
    {
        result.elapsed_ms = millis(started);
        return Ok(result);
    }
    let (original, _) = decode_image(&original_path, true)?;
    let ratio = base.width() as f32 * original.height() as f32
        / (base.height() as f32 * original.width() as f32);
    if (ratio - 1.0).abs() > 0.005 {
        return Err("底图与原图比例不一致，无法对齐皮肤纹理".into());
    }
    task.check()?;
    stage(report, "定位人脸与眼唇保护区", 0.08);
    let load = Instant::now();
    let detector_path = verified_model(roots, DETECTOR_NAME, DETECTOR_BYTES, DETECTOR_SHA, &task)?;
    let cached =
        crate::model_cache::get_or_load_without_memory_pattern(&detector_path.to_string_lossy())?;
    let mut detector = cached.lock().map_err(|_| "SCRFD 会话锁已损坏")?;
    result.timings.load_ms += millis(load);
    task.check()?;
    let detection = Instant::now();
    let faces = crate::face::detect_faces_with_landmarks(&mut detector, &original)?;
    result.timings.detection_ms = millis(detection);
    drop(detector);
    drop(cached);
    task.check()?;
    result.face_count = faces.len();
    result.preview_rect = first_preview_rect(&faces, original.width(), original.height());
    if faces.is_empty() {
        result.reason = "no-face".into();
        result.elapsed_ms = millis(started);
        return Ok(result);
    }
    // 供体延迟到非空皮肤、源图对齐成功后才校验和加载，不在未开启纹理的主放大链预加载。
    let mut model_path = None;
    let stats = process_faces(
        &task,
        &mut base,
        &original,
        mask.as_ref(),
        &faces,
        config,
        GRID,
        &mut |crop, timings| {
            if model_path.is_none() {
                let t = Instant::now();
                model_path = Some(verified_model(
                    roots,
                    MODEL_NAME,
                    MODEL_BYTES,
                    MODEL_SHA,
                    &task,
                )?);
                timings.load_ms += millis(t);
            }
            infer(crop, model_path.as_ref().unwrap(), &task, timings)
        },
        &mut result.timings,
        report,
    )?;
    result.skin_pixels = stats.pixels;
    if stats.samples > 0 {
        result.luma_hf_rms_before = (stats.before / stats.samples as f64).sqrt();
        result.luma_hf_rms_after = (stats.after / stats.samples as f64).sqrt();
    }
    if stats.pixels == 0 {
        result.reason = if stats.misaligned {
            "misaligned"
        } else {
            "empty-mask"
        }
        .into();
    } else {
        // 应用后的对照应指向真正改变的首张脸，避免蒙版跳过第一脸时展示未改区域。
        result.preview_rect = stats.preview_rect.or(result.preview_rect);
        task.check()?;
        let write = Instant::now();
        result.out_path = save_output(&task, &base, icc.as_deref(), assets, report)?
            .to_string_lossy()
            .into_owned();
        result.timings.write_ms = millis(write);
        result.applied = true;
        result.reason = "applied".into();
    }
    if model_path.is_some() {
        result.backend = "ort".into();
    }
    result.elapsed_ms = millis(started);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(name: &str) -> PathBuf {
        let p = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("work/build-cache/up-s3/native-tests")
            .join(format!(
                "{name}-{}-{}",
                std::process::id(),
                SERIAL.fetch_add(1, Ordering::Relaxed)
            ));
        fs::create_dir_all(&p).unwrap();
        p
    }
    fn task(name: &str) -> Task {
        Task::start(&format!(
            "skin-test-{name}-{}",
            SERIAL.fetch_add(1, Ordering::Relaxed)
        ))
        .unwrap()
    }
    fn sample() -> RgbaImage {
        RgbaImage::from_fn(128, 128, |x, y| {
            let slope = ((x + 2 * y) / 10) as u8;
            Rgba([
                140 + slope,
                95 + slope,
                72 + slope,
                ((x + y) % 255 + 1) as u8,
            ])
        })
    }
    fn face() -> crate::face::FaceDetection {
        crate::face::FaceDetection {
            bounds: crate::face::FaceBox {
                x1: 8.0,
                y1: 0.0,
                x2: 120.0,
                y2: 128.0,
                score: 0.95,
            },
            landmarks: Some([
                [40.0, 44.0],
                [88.0, 44.0],
                [64.0, 68.0],
                [47.0, 92.0],
                [81.0, 92.0],
            ]),
        }
    }

    #[test]
    fn presets_are_the_study_settings_and_strength_is_bounded() {
        let light = settings("light", None).unwrap();
        let medium = settings("medium", None).unwrap();
        assert_eq!((light.amount, light.gain, light.cap), (0.8, 1.0, 4.0));
        assert_eq!((medium.amount, medium.gain, medium.cap), (0.8, 1.30, 4.0));
        for invalid in [f32::NAN, f32::INFINITY, -0.01, 1.01] {
            assert!(settings("medium", Some(invalid)).is_err());
        }
        assert!(settings("strong", None).is_err());
        assert_eq!(settings("light", Some(0.0)).unwrap().amount, 0.0);
    }

    #[test]
    fn preview_rect_uses_first_trustworthy_face_in_normalized_coordinates() {
        assert!(first_preview_rect(&[], 128, 128).is_none());
        let mut untrusted = face();
        untrusted.landmarks = None;
        let r = first_preview_rect(&[untrusted, face()], 128, 128).unwrap();
        assert_eq!((r.x, r.y, r.w, r.h), (0.0625, 0.0, 0.875, 1.0));
        assert!(first_preview_rect(&[face()], 0, 128).is_none());
        let mut out_of_bounds = face();
        out_of_bounds.bounds.x1 = -8.0;
        out_of_bounds.bounds.x2 = 140.0;
        let r = first_preview_rect(&[out_of_bounds], 128, 128).unwrap();
        assert_eq!((r.x, r.w), (0.0, 1.0));
        let json = serde_json::to_value(&r).unwrap();
        assert!(json.get("x").is_some() && json.get("w").is_some());
    }

    #[test]
    fn cancellation_before_start_duplicate_ids_and_cleanup_are_safe() {
        let id = "skin-test-early-cancel";
        request_cancel(id);
        let t = Task::start(id).unwrap();
        assert_eq!(t.check().unwrap_err(), CANCELLED);
        assert!(Task::start(id).is_err());
        drop(t);
        assert!(Task::start(id).unwrap().check().is_ok());
        assert!(Task::start("../unsafe").is_err());
        assert!(Task::start(&"x".repeat(129)).is_err());
    }

    #[test]
    fn mask_requires_png_in_base_coordinates_and_respects_alpha() {
        let dir = test_dir("masks");
        let p = dir.join("mask.png");
        let mask = RgbaImage::from_fn(8, 4, |x, _| {
            if x < 4 {
                Rgba([255, 255, 255, 0])
            } else {
                Rgba([255, 255, 255, 128])
            }
        });
        crate::sr::save_image(&mask, &p.to_string_lossy(), "png", 72, None).unwrap();
        assert!(decode_mask(&p, (16, 8)).is_err());
        let decoded = decode_mask(&p, (8, 4)).unwrap();
        assert_eq!(decoded.get_pixel(0, 0)[0], 0);
        assert_eq!(decoded.get_pixel(7, 0)[0], 128);
        let jpeg = dir.join("fake-png.png");
        crate::sr::save_image(&mask, &jpeg.to_string_lossy(), "jpeg", 72, None).unwrap();
        assert!(decode_mask(&jpeg, (8, 4)).is_err());
        assert!(dimensions(MAX_SIDE, MAX_SIDE, MAX_PIXELS).is_ok());
        assert!(dimensions(MAX_SIDE + 1, 1, MAX_PIXELS).is_err());
        assert!(dimensions(8001, 8000, MAX_SOURCE_PIXELS).is_err());
    }

    #[test]
    fn no_op_strength_and_empty_mask_skip_all_models_and_never_create_assets() {
        let dir = test_dir("no-op");
        let p = dir.join("base.png");
        crate::sr::save_image(&sample(), &p.to_string_lossy(), "png", 72, None).unwrap();
        let assets = dir.join("assets");
        let r = run(
            "skin-test-zero-strength",
            &p,
            &p,
            "medium",
            Some(0.0),
            None,
            &[],
            &assets,
            &|_| {},
        )
        .unwrap();
        assert!(!r.applied);
        assert_eq!(r.reason, "zero-strength");
        assert!(!assets.exists());
        assert_eq!(PathBuf::from(r.out_path), fs::canonicalize(&p).unwrap());
        let mask = dir.join("empty.png");
        GrayImage::new(128, 128).save(&mask).unwrap();
        let r = run(
            "skin-test-empty-mask",
            &p,
            &p,
            "light",
            None,
            Some(&mask),
            &[],
            &assets,
            &|_| {},
        )
        .unwrap();
        assert!(!r.applied);
        assert_eq!(r.reason, "empty-mask");
        assert!(!assets.exists());
        assert!(r.backend.is_empty());
        assert_eq!(r.timings.inference_ms, 0);
    }

    #[test]
    fn absent_faces_missing_landmarks_and_misalignment_do_not_invoke_texture_model() {
        let t = task("no-donor");
        let original = sample();
        let mut base = original.clone();
        let mut timings = Timings::default();
        let mut calls = 0;
        let mut never = |_: &RgbaImage, _: &mut Timings| -> SResult<RgbaImage> {
            calls += 1;
            Err("不应调用纹理模型".into())
        };
        assert_eq!(
            process_faces(
                &t,
                &mut base,
                &original,
                None,
                &[],
                pixels::MEDIUM,
                64,
                &mut never,
                &mut timings,
                &|_| {}
            )
            .unwrap()
            .pixels,
            0
        );
        let mut f = face();
        f.landmarks = None;
        assert_eq!(
            process_faces(
                &t,
                &mut base,
                &original,
                None,
                &[f],
                pixels::MEDIUM,
                64,
                &mut never,
                &mut timings,
                &|_| {}
            )
            .unwrap()
            .pixels,
            0
        );
        // 水平与竖直低频结构相互正交，颜色仍落在皮肤候选区。
        let source = RgbaImage::from_fn(128, 128, |x, _| {
            Rgba([
                130 + (x / 2) as u8,
                80 + (x / 2) as u8,
                60 + (x / 2) as u8,
                255,
            ])
        });
        let mut other = RgbaImage::from_fn(128, 128, |_, y| {
            Rgba([
                130 + (y / 2) as u8,
                80 + (y / 2) as u8,
                60 + (y / 2) as u8,
                255,
            ])
        });
        let before = other.clone();
        let stats = process_faces(
            &t,
            &mut other,
            &source,
            None,
            &[face()],
            pixels::MEDIUM,
            64,
            &mut never,
            &mut timings,
            &|_| {},
        )
        .unwrap();
        assert!(stats.misaligned);
        assert_eq!(stats.pixels, 0);
        assert_eq!(other, before);
        drop(never);
        assert_eq!(calls, 0);
    }

    #[test]
    fn donor_misalignment_returns_without_changing_pixels() {
        let t = task("bad-donor");
        let original = RgbaImage::from_fn(128, 128, |x, _| {
            Rgba([
                130 + (x / 2) as u8,
                80 + (x / 2) as u8,
                60 + (x / 2) as u8,
                255,
            ])
        });
        let mut base = original.clone();
        let mut timings = Timings::default();
        let mut calls = 0;
        let stats = process_faces(
            &t,
            &mut base,
            &original,
            None,
            &[face()],
            pixels::MEDIUM,
            64,
            &mut |_, _| {
                calls += 1;
                Ok(RgbaImage::from_fn(64, 64, |_, y| {
                    Rgba([100 + y as u8, 70 + y as u8, 50 + y as u8, 255])
                }))
            },
            &mut timings,
            &|_| {},
        )
        .unwrap();
        assert_eq!(calls, 1);
        assert!(stats.misaligned);
        assert_eq!(stats.pixels, 0);
        assert_eq!(base, original);
    }

    #[test]
    fn complete_roi_pipeline_changes_only_skin_and_reports_measured_energy() {
        let t = task("complete-roi");
        let original = sample();
        let mut base = original.clone();
        let f = face();
        let g = Geometry::new(
            [f.bounds.x1, f.bounds.y1, f.bounds.x2, f.bounds.y2],
            f.landmarks.unwrap(),
        )
        .unwrap();
        let mut timings = Timings::default();
        let mut calls = 0;
        let stats = process_faces(
            &t,
            &mut base,
            &original,
            None,
            &[f],
            pixels::MEDIUM,
            256,
            &mut |crop, _| {
                calls += 1;
                // 替身仅提供同一裁片的有限细纹，实际模型张量另由ignored smoke验证。
                Ok(RgbaImage::from_fn(256, 256, |x, y| {
                    pixels::add_luma(*crop.get_pixel(x, y), if x % 5 < 2 { 12.0 } else { -12.0 })
                }))
            },
            &mut timings,
            &|_| {},
        )
        .unwrap();
        assert_eq!(calls, 1);
        assert!(stats.pixels > 0 && stats.samples > 0 && !stats.misaligned);
        assert!(stats.after > stats.before);
        let mut counted = 0;
        for y in 0..128 {
            for x in 0..128 {
                let before = original.get_pixel(x, y);
                let after = base.get_pixel(x, y);
                assert_eq!(before[3], after[3]);
                let delta = after[0] as i16 - before[0] as i16;
                assert_eq!(delta, after[1] as i16 - before[1] as i16);
                assert_eq!(delta, after[2] as i16 - before[2] as i16);
                assert!(delta.abs() <= 3);
                if g.weight(x as f32 + 0.5, y as f32 + 0.5) == 0.0 {
                    assert_eq!(before, after);
                }
                if before != after {
                    counted += 1;
                }
            }
        }
        assert_eq!(counted, stats.pixels);
    }

    #[test]
    fn applied_preview_skips_first_masked_face_and_uses_the_changed_second_face() {
        let t = task("preview-second-face");
        let original = RgbaImage::from_fn(288, 128, |x, y| {
            let local_x = (x % 160).min(127);
            let slope = ((local_x + 2 * y) / 10) as u8;
            Rgba([
                140 + slope,
                95 + slope,
                72 + slope,
                ((local_x + y) % 255 + 1) as u8,
            ])
        });
        let mut base = original.clone();
        let first = face();
        let mut second = face();
        second.bounds.x1 += 160.0;
        second.bounds.x2 += 160.0;
        for p in second.landmarks.as_mut().unwrap() {
            p[0] += 160.0;
        }
        let mask = GrayImage::from_fn(288, 128, |x, _| {
            image::Luma([if x >= 160 { 255 } else { 0 }])
        });
        let mut calls = 0;
        let stats = process_faces(
            &t,
            &mut base,
            &original,
            Some(&mask),
            &[first, second],
            pixels::MEDIUM,
            256,
            &mut |crop, _| {
                calls += 1;
                Ok(RgbaImage::from_fn(256, 256, |x, y| {
                    pixels::add_luma(*crop.get_pixel(x, y), if x % 5 < 2 { 12.0 } else { -12.0 })
                }))
            },
            &mut Timings::default(),
            &|_| {},
        )
        .unwrap();
        assert_eq!(calls, 1, "第一脸为空蒙版，不应调用供体");
        assert!(stats.pixels > 0);
        let rect = stats.preview_rect.unwrap();
        assert_eq!(
            (rect.x, rect.y, rect.w, rect.h),
            (168.0 / 288.0, 0.0, 112.0 / 288.0, 1.0),
            "应用后的预览必须使用实际改动的第二脸"
        );
        for y in 0..128 {
            for x in 0..160 {
                assert_eq!(base.get_pixel(x, y), original.get_pixel(x, y));
            }
        }
    }

    #[test]
    fn overlap_with_unlocatable_face_skips_instead_of_guessing_its_eyes() {
        let t = task("unknown-overlap");
        let original = sample();
        let mut base = original.clone();
        let mut unknown = face();
        unknown.landmarks = None;
        unknown.bounds.x1 = 20.0;
        unknown.bounds.x2 = 76.0;
        unknown.bounds.y1 = 52.0;
        unknown.bounds.y2 = 116.0;
        let mut calls = 0;
        let stats = process_faces(
            &t,
            &mut base,
            &original,
            None,
            &[face(), unknown],
            pixels::MEDIUM,
            64,
            &mut |_, _| {
                calls += 1;
                Err("不得绕过未知五官的保护".into())
            },
            &mut Timings::default(),
            &|_| {},
        )
        .unwrap();
        assert_eq!(calls, 0);
        assert_eq!(stats.pixels, 0);
        assert_eq!(base, original);
    }

    #[test]
    fn output_preserves_rgba_dimensions_icc_and_cancellation_leaves_no_asset() {
        let dir = test_dir("save");
        let image = sample();
        let profile = b"MOMO skin texture ICC roundtrip test";
        let t = task("save");
        let path = save_output(&t, &image, Some(profile), &dir, &|_| {}).unwrap();
        let (read, icc) = decode_image(&path, false).unwrap();
        assert_eq!(read, image);
        assert_eq!(icc.as_deref(), Some(profile.as_slice()));
        let entries_before = fs::read_dir(&dir).unwrap().count();
        let cancelled = task("save-cancel");
        let on_event = |e| {
            if let SkinTextureEvent::Stage { pct, .. } = e {
                if pct >= 0.92 {
                    request_cancel(&cancelled.id);
                }
            }
        };
        assert_eq!(
            save_output(&cancelled, &image, None, &dir, &on_event).unwrap_err(),
            CANCELLED
        );
        assert_eq!(fs::read_dir(&dir).unwrap().count(), entries_before);
        let late = task("save-late-cancel");
        assert_eq!(
            save_output(
                &late,
                &image,
                None,
                &dir,
                &|e| if let SkinTextureEvent::Stage { pct, .. } = e {
                    if pct == 1.0 {
                        request_cancel(&late.id);
                    }
                }
            )
            .unwrap_err(),
            CANCELLED
        );
        assert_eq!(fs::read_dir(&dir).unwrap().count(), entries_before);
    }

    #[test]
    fn local_file_accepts_a_real_file_on_the_worktree_drive() {
        let dir = test_dir("local-file-drive");
        let path = dir.join("base.png");
        let image = sample();
        image.save(&path).unwrap();
        let resolved = local_file(&path).unwrap();
        assert_eq!(resolved, fs::canonicalize(&path).unwrap());
        assert_eq!(decode_image(&resolved, false).unwrap().0, image);
        assert_eq!(
            crate::image_readback::decode_file(&path)
                .unwrap()
                .into_rgba8(),
            image
        );
        #[cfg(windows)]
        assert_eq!(
            path.components().next(),
            Path::new(env!("CARGO_MANIFEST_DIR")).components().next()
        );
    }

    #[cfg(windows)]
    #[test]
    fn path_checks_never_query_a_drive_prefix_or_root() {
        for (path, accepted) in [
            (r"G:", false),
            (r"G:\", true),
            (r"\\?\G:", false),
            (r"\\?\G:\", true),
            (r"\", false),
        ] {
            assert_eq!(
                reject_links_with_metadata(Path::new(path), |queried| {
                    panic!("不得查询盘符或根的 metadata：{}", queried.display())
                })
                .is_ok(),
                accepted,
                "{path}"
            );
        }
        for path in [r"G:\folder\base.png", r"\\?\G:\folder\base.png"] {
            let path = Path::new(path);
            let mut queries = 0;
            reject_links_with_metadata(path, |queried| {
                assert_eq!(queried, path);
                queries += 1;
                Err(std::io::ErrorKind::NotFound.into())
            })
            .unwrap();
            assert_eq!(queries, 1);
        }
    }

    #[cfg(windows)]
    #[test]
    fn non_local_paths_are_rejected_before_querying_metadata() {
        for path in [
            r"G:relative.png",
            r"\\?\G:relative.png",
            r"G:\folder\..\base.png",
            r"\\?\G:\folder\..\base.png",
            r"\\server\share\base.png",
            r"\\?\UNC\server\share\base.png",
            r"\\.\PhysicalDrive0",
            r"\\?\Volume{00000000-0000-0000-0000-000000000000}\base.png",
        ] {
            assert!(
                reject_links_with_metadata(Path::new(path), |queried| {
                    panic!("非法路径不得查询 metadata：{}", queried.display())
                })
                .is_err(),
                "{path}"
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn local_file_accepts_a_verbatim_disk_path() {
        let dir = test_dir("local-file-verbatim");
        let path = dir.join("base.png");
        let image = sample();
        image.save(&path).unwrap();
        let verbatim = fs::canonicalize(&path).unwrap();
        assert!(matches!(
            verbatim.components().next(),
            Some(Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::VerbatimDisk(_))
        ));
        assert_eq!(local_file(&verbatim).unwrap(), verbatim);
        assert_eq!(
            crate::image_readback::decode_file(&verbatim)
                .unwrap()
                .into_rgba8(),
            image
        );
    }

    #[test]
    fn local_file_rejects_directories_empty_and_missing_files() {
        let dir = test_dir("local-file-invalid");
        assert!(local_file(&dir).is_err());
        let empty = dir.join("empty.png");
        fs::write(&empty, []).unwrap();
        assert!(local_file(&empty).is_err());
        assert!(local_file(&dir.join("missing.png")).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn local_file_rejects_final_file_symlinks_including_dangling_links() {
        let dir = test_dir("local-file-symlinks");
        let path = dir.join("base.png");
        sample().save(&path).unwrap();
        let link = dir.join("linked.png");
        if let Err(error) = std::os::windows::fs::symlink_file(&path, &link) {
            eprintln!("跳过文件符号链接验收：当前环境无法创建符号链接：{error}");
            return;
        }
        let error = local_file(&link).unwrap_err();
        fs::remove_file(&link).unwrap();
        assert!(error.contains("链接"), "{error}");
        std::os::windows::fs::symlink_file(dir.join("missing.png"), &link).unwrap();
        let error = local_file(&link).unwrap_err();
        fs::remove_file(&link).unwrap();
        assert!(error.contains("链接"), "{error}");
    }

    #[cfg(windows)]
    struct TestJunction(PathBuf);

    #[cfg(windows)]
    impl Drop for TestJunction {
        fn drop(&mut self) {
            // 只移除本测试创建的 junction 入口，不递归删除它指向的目录。
            fs::remove_dir(&self.0).unwrap();
        }
    }

    #[cfg(windows)]
    fn test_junction(target: &Path, link: &Path) -> Option<TestJunction> {
        use std::os::windows::process::CommandExt;
        let output = std::process::Command::new("cmd.exe")
            .args(["/D", "/C", "mklink", "/J"])
            .arg(link.to_string_lossy().replace('/', "\\"))
            .arg(target.to_string_lossy().replace('/', "\\"))
            .creation_flags(0x08000000)
            .output();
        match output {
            Ok(output) if output.status.success() => {
                let junction = TestJunction(link.to_path_buf());
                assert!(linked(&fs::symlink_metadata(link).unwrap()));
                Some(junction)
            }
            Ok(output) => {
                eprintln!(
                    "跳过 junction 验收：当前环境无法创建 junction（{}）：{}{}",
                    output.status,
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                );
                None
            }
            Err(error) => {
                eprintln!("跳过 junction 验收：无法启动本地链接创建命令：{error}");
                None
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn local_file_and_output_accept_junction_ancestors_but_not_a_final_junction() {
        let dir = test_dir("local-file-junction");
        let target = dir.join("redirected-assets");
        fs::create_dir(&target).unwrap();
        let path = target.join("base.png");
        let image = sample();
        image.save(&path).unwrap();
        fs::write(target.join("existing.png"), "已有资产不得覆盖".as_bytes()).unwrap();
        let link = dir.join("assets-junction");
        let Some(_junction) = test_junction(&target, &link) else {
            return;
        };
        assert!(local_file(&link).unwrap_err().contains("链接"));
        assert_eq!(
            local_file(&link.join("base.png")).unwrap(),
            fs::canonicalize(&path).unwrap()
        );
        let t = task("save-junction");
        let out = save_output(&t, &image, None, &link, &|_| {}).unwrap();
        assert_eq!(out.parent().unwrap(), fs::canonicalize(&target).unwrap());
        assert_eq!(decode_image(&out, false).unwrap().0, image);
        assert_eq!(
            fs::read(target.join("existing.png")).unwrap(),
            "已有资产不得覆盖".as_bytes()
        );
        assert_eq!(fs::read_dir(&target).unwrap().count(), 3);
    }

    #[test]
    fn fixed_model_hash_and_path_rejections_happen_before_session_load() {
        let dir = test_dir("hash");
        fs::write(dir.join(MODEL_NAME), b"broken").unwrap();
        let t = task("hash");
        assert!(
            verified_model(&[dir], MODEL_NAME, MODEL_BYTES, MODEL_SHA, &t)
                .unwrap_err()
                .contains("大小")
        );
        assert!(local_file(Path::new("relative.png")).is_err());
        #[cfg(windows)]
        {
            assert!(reject_links(Path::new(r"\\server\share\file.png")).is_err());
            assert!(reject_links(Path::new(r"G:\folder\..\file.png")).is_err());
            // 祖先 junction 与去噪模块一致，允许访问其中的普通文件或新文件位置。
            let node_modules = Path::new(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap()
                .join("node_modules");
            if fs::symlink_metadata(&node_modules).is_ok_and(|m| linked(&m)) {
                assert!(reject_links(&node_modules.join("file.png")).is_ok());
            }
        }
    }

    /// 真实固定权重、256²合成裁片、DirectML冷/热推理；不使用ComfyUI或真实照片。
    /// 运行：cargo test --lib skin_texture::tests::faceupdat_real_inference -- --ignored --nocapture
    /// CPU可先设 MOMO_SR_BENCH_CPU=1，须在独立进程中首次初始化ORT前设置。
    #[test]
    #[ignore = "需要本机FaceUpDAT权重和可用DirectML/CPU执行环境"]
    fn faceupdat_real_inference() {
        crate::sr::test_cpu_environment();
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("models/sr");
        let t = task("real-infer");
        let path = verified_model(&[dir], MODEL_NAME, MODEL_BYTES, MODEL_SHA, &t).unwrap();
        let crop = RgbaImage::from_fn(CROP as u32, CROP as u32, |x, y| {
            Rgba([
                120 + (x / 4) as u8,
                90 + (y / 4) as u8,
                65 + ((x + y) / 8) as u8,
                255,
            ])
        });
        let mut prior = None;
        for round in ["cold", "hot"] {
            let mut timings = Timings::default();
            let result = infer(&crop, &path, &t, &mut timings).unwrap();
            assert_eq!(result.dimensions(), (1024, 1024));
            assert!(result.pixels().all(|p| p[3] == 255));
            if let Some(p) = prior {
                assert_eq!(result, p);
            }
            prior = Some(result);
            eprintln!("FaceUpDAT {round}: {timings:?}");
        }
    }

    /// 真实SCRFD无脸路径，不请求FaceUpDAT、不写新资产；不使用真实照片。
    /// 运行：cargo test --lib skin_texture::tests::scrfd_no_face_keeps_base -- --ignored --nocapture
    #[test]
    #[ignore = "需要固定SCRFD权重与可用DirectML/CPU执行环境"]
    fn scrfd_no_face_keeps_base() {
        crate::sr::test_cpu_environment();
        let dir = test_dir("real-no-face");
        let base = dir.join("base.png");
        let image = RgbaImage::from_pixel(128, 128, Rgba([180, 180, 180, 255]));
        crate::sr::save_image(&image, &base.to_string_lossy(), "png", 72, None).unwrap();
        let models = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("models/sr");
        let assets = dir.join("assets");
        let result = run(
            "skin-test-real-no-face",
            &base,
            &base,
            "medium",
            None,
            None,
            &[models],
            &assets,
            &|_| {},
        )
        .unwrap();
        assert!(!result.applied);
        assert_eq!(result.reason, "no-face");
        assert_eq!(result.face_count, 0);
        assert!(!assets.exists());
        assert!(result.backend.is_empty());
        assert_eq!(decode_image(&base, false).unwrap().0, image);
        eprintln!("SCRFD无脸原生命令：{result:?}");
    }

    /// 真人样张由沙箱外显式提供；运行完整原生检测、供体推理、保护合成和 PNG 回读。
    /// MOMO_SKIN_BASE、MOMO_SKIN_SOURCE、MOMO_SKIN_OUT_DIR 必填；
    /// MOMO_SKIN_MASK 可选，MOMO_SKIN_TIER 缺省 light，MOMO_SKIN_STRENGTH 可选0–1。
    /// 输出目录须为本机 G 盘绝对路径，每次新建独立子目录，不覆盖样张或旧证据。
    #[test]
    #[ignore = "需要显式样张路径、固定模型权重与可用DirectML/CPU环境"]
    fn real_sample_from_environment() {
        let required = ["MOMO_SKIN_BASE", "MOMO_SKIN_SOURCE", "MOMO_SKIN_OUT_DIR"];
        let missing: Vec<_> = required
            .iter()
            .filter(|name| std::env::var(name).map_or(true, |v| v.trim().is_empty()))
            .copied()
            .collect();
        if !missing.is_empty() {
            eprintln!("跳过真人样张验收：缺少环境变量 {}", missing.join(" / "));
            return;
        }
        let base = PathBuf::from(std::env::var("MOMO_SKIN_BASE").unwrap());
        let source = PathBuf::from(std::env::var("MOMO_SKIN_SOURCE").unwrap());
        let out = PathBuf::from(std::env::var("MOMO_SKIN_OUT_DIR").unwrap());
        let out_text = out.to_string_lossy().replace('\\', "/");
        let out_text = out_text.strip_prefix("//?/").unwrap_or(&out_text);
        assert!(
            out.is_absolute()
                && out_text
                    .get(..3)
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("G:/")),
            "MOMO_SKIN_OUT_DIR 必须是 G 盘绝对路径"
        );
        validate_local_path(&out).unwrap();
        fs::create_dir_all(&out).unwrap();
        let out = fs::canonicalize(&out).unwrap();
        validate_local_path(&out).unwrap();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let run_dir = out.join(format!("skin-real-{stamp}-{}", std::process::id()));
        fs::create_dir(&run_dir).unwrap();
        validate_local_path(&run_dir).unwrap();
        let tier = std::env::var("MOMO_SKIN_TIER").unwrap_or_else(|_| "light".into());
        let strength = std::env::var("MOMO_SKIN_STRENGTH")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(|v| v.parse::<f32>().expect("MOMO_SKIN_STRENGTH 须为0–1数值"));
        let config = settings(&tier, strength).unwrap();
        let mask = std::env::var("MOMO_SKIN_MASK")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(PathBuf::from);
        let models = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("models/sr");
        let base = local_file(&base).unwrap();
        let source = local_file(&source).unwrap();
        let base_dimensions = decoder(&base).unwrap().0.dimensions();
        dimensions(base_dimensions.0, base_dimensions.1, MAX_PIXELS).unwrap();
        pixels::begin_support_trace(base_dimensions.0, base_dimensions.1);
        crate::sr::test_cpu_environment();
        let events = std::cell::RefCell::new(Vec::new());
        let result = run(
            &format!("skin-real-{stamp}"),
            &base,
            &source,
            &tier,
            strength,
            mask.as_deref(),
            &[models],
            &run_dir,
            &|event| {
                eprintln!("皮肤质感阶段：{}", serde_json::to_string(&event).unwrap());
                events.borrow_mut().push(event);
            },
        );
        let support = pixels::take_support_trace();
        let result = match result {
            Ok(result) => result,
            Err(error) => {
                let report = serde_json::json!({
                    "base": base, "source": source, "mask": mask,
                    "tier": tier, "strength": config.amount,
                    "gain": config.gain, "cap": config.cap,
                    "error": error, "events": events.into_inner(),
                });
                fs::write(
                    run_dir.join("result.json"),
                    serde_json::to_vec_pretty(&report).unwrap(),
                )
                .unwrap();
                panic!("原生样张流程失败，证据位于 {}：{error}", run_dir.display());
            }
        };
        let (before, icc) = decode_image(&base, false).unwrap();
        let (after, _) = decode_image(Path::new(&result.out_path), false).unwrap();
        assert_eq!(before.dimensions(), after.dimensions());
        let (mut changed, mut outside_skin, mut alpha_changed, mut support_pixels) =
            (0u64, 0u64, 0u64, 0u64);
        for y in 0..before.height() {
            for x in 0..before.width() {
                let a = before.get_pixel(x, y);
                let b = after.get_pixel(x, y);
                let selected = support.selected(x, y);
                support_pixels += u64::from(selected);
                alpha_changed += u64::from(a[3] != b[3]);
                if a != b {
                    changed += 1;
                    outside_skin += u64::from(!selected);
                }
            }
        }
        // 未应用时原生命令返回原底图；证据目录也留一张明确的 PNG 供人工局部检查。
        let image_path = if result.applied {
            PathBuf::from(&result.out_path)
        } else {
            let path = run_dir.join("skin-unchanged.png");
            crate::sr::save_image(&after, &path.to_string_lossy(), "png", 72, icc.as_deref())
                .unwrap();
            path
        };
        let report = serde_json::json!({
            "base": base, "source": source, "mask": mask,
            "tier": tier, "strength": config.amount,
            "gain": config.gain, "cap": config.cap,
            "result": &result, "outputImage": image_path,
            "changedPixels": changed,
            "changedOutsideSkinPixels": outside_skin,
            "alphaChangedPixels": alpha_changed,
            "effectiveSkinSupportPixels": support_pixels,
            "supportDefinition": "composite真实有效支持域：通过几何/五官/重叠/Alpha/手工蒙版保护且采样皮肤权重>0；不要求量化增量非0",
            "events": events.into_inner(),
        });
        fs::write(
            run_dir.join("result.json"),
            serde_json::to_vec_pretty(&report).unwrap(),
        )
        .unwrap();
        eprintln!(
            "样张完成：{}；变动像素={changed}；权重为0处变动={outside_skin}；Alpha变动={alpha_changed}；RMS={}→{}；阶段耗时={:?}",
            run_dir.display(), result.luma_hf_rms_before, result.luma_hf_rms_after, result.timings
        );
        assert_eq!(outside_skin, 0, "皮肤有效支持域外必须逐像素不变");
        assert_eq!(alpha_changed, 0, "Alpha 必须逐像素不变");
        assert_eq!(
            changed, result.skin_pixels,
            "统计应与原生命令变动像素数一致"
        );
        if !result.applied {
            assert_eq!(changed, 0, "未应用时必须保留底图");
        }
    }
}
