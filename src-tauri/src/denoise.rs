//! CPU-only original-resolution denoising with adaptive luminance and chroma filtering.
#[path = "denoise_color.rs"]
pub(crate) mod color;
#[path = "denoise_filter.rs"]
mod filter;
use color::ColorEncoding;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use image::{DynamicImage, RgbaImage};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::Manager;

const MAX_INPUT_BYTES: usize = 128 * 1024 * 1024;
const MAX_PIXELS: u64 = 64_000_000;
const MAX_SIDE: u32 = 32_768;
const MAX_WORKING_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const CANCELLED: &str = "已取消本地去噪";

type SResult<T> = Result<T, String>;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase", tag = "kind", content = "data")]
pub enum DenoiseEvent {
    Stage { stage: String, pct: f32 },
    Progress { pct: f32 },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DenoiseResult {
    pub out_path: String,
    pub width: u32,
    pub height: u32,
    pub elapsed_ms: u64,
    pub tiles: u32,
    pub strength: u8,
    pub model: String,
    pub backend: String,
}

#[tauri::command]
pub async fn denoise_run(
    app: tauri::AppHandle,
    task_id: String,
    input_bytes: Vec<u8>,
    strength: u8,
    on_event: Channel<DenoiseEvent>,
) -> Result<DenoiseResult, String> {
    let assets = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位资产目录：{e}"))?
        .join("assets");
    tauri::async_runtime::spawn_blocking(move || {
        run(&task_id, &input_bytes, strength, &assets, &|event| {
            let _ = on_event.send(event);
        })
    })
    .await
    .map_err(|e| format!("本地去噪任务异常：{e}"))?
}

#[tauri::command]
pub fn denoise_cancel(task_id: String) {
    request_cancel(&task_id);
}

struct CancelEntry {
    cancelled: Arc<AtomicBool>,
    active: bool,
    touched: Instant,
}
type CancelMap = Mutex<HashMap<String, CancelEntry>>;
static CANCELS: OnceLock<CancelMap> = OnceLock::new();
const MAX_PENDING_CANCELS: usize = 128;
const PENDING_CANCEL_TTL: Duration = Duration::from_secs(60);

fn cancels() -> &'static CancelMap {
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
    cancelled: Arc<AtomicBool>,
}

impl Task {
    fn start(id: &str) -> SResult<Self> {
        if !valid_task_id(id) {
            return Err("本地去噪任务 ID 无效".into());
        }
        let mut tasks = cancels().lock().map_err(|_| "取消状态锁已损坏")?;
        let entry = tasks.entry(id.to_string()).or_insert_with(|| CancelEntry {
            cancelled: Arc::new(AtomicBool::new(false)),
            active: false,
            touched: Instant::now(),
        });
        if entry.active {
            return Err("本地去噪任务 ID 已在运行".into());
        }
        // 保留 invoke 前到达的取消标记；每次前端任务使用全新 ID，不会污染后续重试。
        entry.active = true;
        entry.touched = Instant::now();
        Ok(Self {
            id: id.to_string(),
            cancelled: entry.cancelled.clone(),
        })
    }

    fn check(&self) -> SResult<()> {
        if self.cancelled.load(Ordering::SeqCst) {
            Err(CANCELLED.into())
        } else {
            Ok(())
        }
    }
}

impl Drop for Task {
    fn drop(&mut self) {
        if let Ok(mut tasks) = cancels().lock() {
            if tasks
                .get(&self.id)
                .is_some_and(|entry| Arc::ptr_eq(&entry.cancelled, &self.cancelled))
            {
                tasks.remove(&self.id);
            }
        }
    }
}

fn request_cancel(task_id: &str) {
    if !valid_task_id(task_id) {
        return;
    }
    if let Ok(mut tasks) = cancels().lock() {
        let now = Instant::now();
        // 已开始的任务始终可取消，且不受 pending 容量或过期清理影响。
        if let Some(entry) = tasks.get_mut(task_id) {
            entry.cancelled.store(true, Ordering::SeqCst);
            entry.touched = now;
            return;
        }
        tasks.retain(|_, entry| {
            entry.active || now.duration_since(entry.touched) < PENDING_CANCEL_TTL
        });
        if tasks.len() >= MAX_PENDING_CANCELS {
            return;
        }
        tasks.insert(
            task_id.to_string(),
            CancelEntry {
                cancelled: Arc::new(AtomicBool::new(true)),
                active: false,
                touched: now,
            },
        );
    }
}

static OUTPUT_SERIAL: AtomicU64 = AtomicU64::new(0);

fn reject_link(path: &Path) -> SResult<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err(format!("拒绝使用链接路径：{}", path.display()))
        }
        Ok(meta) if !meta.is_file() => Err(format!("路径不是普通文件：{}", path.display())),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("检查文件失败 {}：{e}", path.display())),
    }
}

struct RemoveOnDrop {
    path: PathBuf,
    armed: bool,
}
impl RemoveOnDrop {
    fn new(path: PathBuf) -> Self {
        Self { path, armed: true }
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}
impl Drop for RemoveOnDrop {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn validate_dimensions(width: u32, height: u32, input_bytes: usize) -> SResult<()> {
    let pixels = width as u64 * height as u64;
    let working = pixels
        .checked_mul(32)
        .and_then(|v| v.checked_add(input_bytes as u64))
        .ok_or("图片工作集尺寸溢出")?;
    if width == 0
        || height == 0
        || width > MAX_SIDE
        || height > MAX_SIDE
        || pixels > MAX_PIXELS
        || working > MAX_WORKING_BYTES
    {
        return Err("图片尺寸或工作集超出本地去噪上限（6400 万像素 / 32768 边长 / 2GiB）".into());
    }
    Ok(())
}

fn decode_input(bytes: &[u8]) -> SResult<(RgbaImage, ColorEncoding)> {
    if bytes.is_empty() || bytes.len() > MAX_INPUT_BYTES {
        return Err("输入图片为空或超过 128MiB 上限".into());
    }
    // 先读容器头并限制工作集，避免压缩炸弹在完整解码分配后才被尺寸检查拒绝。
    let (width, height) = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| format!("读取输入图格式失败：{e}"))?
        .into_dimensions()
        .map_err(|e| format!("读取输入图尺寸失败：{e}"))?;
    validate_dimensions(width, height, bytes.len())?;
    let decoded = image::load_from_memory(bytes).map_err(|e| format!("解码输入图失败：{e}"))?;
    let encoding = ColorEncoding::read(bytes)?;
    encoding.validate_source(&decoded)?;
    let rgba = match decoded {
        DynamicImage::ImageRgba8(image) => image,
        DynamicImage::ImageRgb8(image) => DynamicImage::ImageRgb8(image).to_rgba8(),
        DynamicImage::ImageLuma8(image) => DynamicImage::ImageLuma8(image).to_rgba8(),
        DynamicImage::ImageLumaA8(image) => DynamicImage::ImageLumaA8(image).to_rgba8(),
        _ => return Err("本地去噪目前支持 8 位 PNG/JPEG/WebP/BMP/TIFF/ICO 图片".into()),
    };
    if rgba.dimensions() != (width, height) {
        return Err("输入图解码前后尺寸不一致".into());
    }
    Ok((rgba, encoding))
}

fn verify_png(path: &Path, expected: (u32, u32), encoding: &ColorEncoding) -> SResult<()> {
    let bytes = fs::read(path).map_err(|e| format!("回读 PNG 失败：{e}"))?;
    let decoded = image::load_from_memory(&bytes).map_err(|e| format!("回读 PNG 解码失败：{e}"))?;
    if (decoded.width(), decoded.height()) != expected {
        return Err(format!(
            "PNG 尺寸复核失败：原图 {}×{}，输出 {}×{}",
            expected.0,
            expected.1,
            decoded.width(),
            decoded.height()
        ));
    }
    if ColorEncoding::read(&bytes)? != *encoding {
        return Err("输出 PNG 色彩信息与原图不一致".into());
    }
    encoding.validate_source(&decoded)?;
    Ok(())
}

fn run_decoded_core(
    task: &Task,
    mut source: RgbaImage,
    encoding: ColorEncoding,
    out_path: &Path,
    strength: u8,
    report: &dyn Fn(DenoiseEvent),
) -> SResult<DenoiseResult> {
    let started = Instant::now();
    if !(1..=100).contains(&strength) {
        return Err("去噪强度须为 1–100".into());
    }
    task.check()?;
    reject_link(out_path)?;
    if out_path.exists() {
        return Err("输出文件已存在，拒绝覆盖".into());
    }
    let temporary = out_path.with_extension("png.tmp");
    reject_link(&temporary)?;
    if temporary.exists() {
        return Err("临时输出文件已存在，拒绝覆盖".into());
    }
    let _cleanup = RemoveOnDrop::new(temporary.clone());
    let (width, height) = source.dimensions();
    let removed_bands = crate::sr::original_periodic::apply(&mut source, strength, &task.cancelled)?;
    report(DenoiseEvent::Stage {
        stage: if removed_bands > 0 {
            format!("已抑制 {removed_bands} 组波纹，正在检测颗粒和背景杂色")
        } else {
            "检测颗粒和背景杂色".into()
        },
        pct: 0.02,
    });
    let mut last_report = Instant::now();
    let tiles = filter::cleanup(
        source.as_mut(),
        width as usize,
        height as usize,
        strength,
        |fraction| {
            task.check()?;
            if last_report.elapsed() >= Duration::from_millis(120) {
                report(DenoiseEvent::Progress {
                    pct: 0.02 + fraction * 0.90,
                });
                last_report = Instant::now();
            }
            Ok(())
        },
    )?;
    task.check()?;
    report(DenoiseEvent::Stage {
        stage: "原子写入并复核 PNG".into(),
        pct: 0.96,
    });
    let file = fs::File::create(&temporary).map_err(|e| format!("创建去噪 PNG 失败：{e}"))?;
    let mut writer = std::io::BufWriter::new(file);
    encoding.write(&mut writer, &source)?;
    std::io::Write::flush(&mut writer).map_err(|e| format!("写入去噪 PNG 失败：{e}"))?;
    drop(writer);
    task.check()?;
    fs::rename(&temporary, out_path).map_err(|e| format!("原子保存 PNG 失败：{e}"))?;
    // 最终复核或取消失败时，已经落位但尚未返回的 PNG 也不能成为可见资产。
    let mut output_cleanup = RemoveOnDrop::new(out_path.to_path_buf());
    verify_png(out_path, (width, height), &encoding)?;
    task.check()?;
    report(DenoiseEvent::Stage {
        stage: "本地去噪完成".into(),
        pct: 1.0,
    });
    let result = DenoiseResult {
        out_path: out_path.to_string_lossy().into_owned(),
        width,
        height,
        elapsed_ms: started.elapsed().as_millis() as u64,
        tiles,
        strength,
        model: "local/adaptive-denoise".into(),
        backend: "cpu".into(),
    };
    output_cleanup.disarm();
    Ok(result)
}

fn next_output(assets: &Path) -> SResult<PathBuf> {
    fs::create_dir_all(assets).map_err(|e| format!("创建资产目录失败：{e}"))?;
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    for _ in 0..16 {
        let serial = OUTPUT_SERIAL.fetch_add(1, Ordering::Relaxed);
        let path = assets.join(format!("denoise-{millis}-{serial}.png"));
        if !path.exists() {
            return Ok(path);
        }
    }
    Err("无法分配唯一的本地去噪输出文件".into())
}

fn run(
    task_id: &str,
    input_bytes: &[u8],
    strength: u8,
    assets_dir: &Path,
    report: &dyn Fn(DenoiseEvent),
) -> SResult<DenoiseResult> {
    let task = Task::start(task_id)?;
    task.check()?;
    let (source, encoding) = decode_input(input_bytes)?;
    let output = next_output(assets_dir)?;
    run_decoded_core(&task, source, encoding, &output, strength, report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_before_task_start_is_not_lost() {
        let id = "denoise-test-cancel-before-start";
        request_cancel(id);
        let task = Task::start(id).unwrap();
        assert_eq!(task.check().unwrap_err(), CANCELLED);
    }

    #[test]
    fn dimensions_are_bounded_before_pixel_allocation() {
        assert!(validate_dimensions(1, 1, 16).is_ok());
        assert!(validate_dimensions(MAX_SIDE + 1, 1, 16).is_err());
        assert!(validate_dimensions(32_768, 32_768, 16).is_err());
        assert!(validate_dimensions(8_000, 8_000, MAX_INPUT_BYTES).is_err());
    }

    #[test]
    fn accepts_transparent_rgba() {
        let image = image::RgbaImage::from_pixel(5, 3, image::Rgba([12, 24, 36, 128]));
        let mut bytes = std::io::Cursor::new(Vec::new());
        image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let (decoded, _) = decode_input(&bytes.into_inner()).unwrap();
        assert_eq!(decoded, image);
    }

    #[test]
    fn denoise_keeps_linear_light_png_and_partial_alpha() {
        let pixels = [128, 96, 64, 255, 128, 96, 64, 79];
        let mut input = Vec::new();
        let mut encoder = png::Encoder::new(&mut input, 2, 1);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_source_gamma(png::ScaledFloat::from_scaled(100_000));
        let mut png = encoder.write_header().unwrap();
        png.write_image_data(&pixels).unwrap();
        png.finish().unwrap();

        let dir = std::env::temp_dir().join(format!("momo-denoise-linear-{}", std::process::id()));
        let result = run("denoise-linear-alpha", &input, 55, &dir, &|_| {}).unwrap();
        let file = PathBuf::from(result.out_path);
        let _cleanup = RemoveOnDrop::new(file.clone());
        let bytes = fs::read(file).unwrap();
        let png = png::Decoder::new(std::io::Cursor::new(&bytes)).read_info().unwrap();
        assert_eq!(png.info().gama_chunk.unwrap().into_scaled(), 100_000);
        assert!(png.info().srgb.is_none());
        let (decoded, _) = decode_input(&bytes).unwrap();
        assert_eq!(decoded.as_raw(), &pixels);
    }

    #[test]
    fn tiff_icc_larger_than_its_pixels_survives_or_fails_explicitly_for_cmyk() {
        use tiff::encoder::{colortype, TiffEncoder};
        for space in [b"RGB ", b"CMYK"] {
            let mut profile = vec![0; 588];
            profile[16..20].copy_from_slice(space);
            let mut bytes = std::io::Cursor::new(Vec::new());
            let mut tiff = TiffEncoder::new(&mut bytes).unwrap();
            let mut image = tiff.new_image::<colortype::RGB8>(1, 1).unwrap();
            image.encoder().write_tag(tiff::tags::Tag::IccProfile, profile.as_slice()).unwrap();
            image.write_data(&[12, 34, 56]).unwrap();
            let result = decode_input(bytes.get_ref());
            if space == b"RGB " {
                assert_eq!(result.unwrap().1.icc, Some(profile));
            } else {
                assert!(result.unwrap_err().contains("CMYK"));
            }
        }
    }

    #[test]
    fn denoise_preserves_pixels_and_profile_through_png_io() {
        let dir = std::env::temp_dir().join(format!("momo-denoise-io-{}", std::process::id()));
        let file = next_output(&dir).unwrap();
        let _cleanup = RemoveOnDrop::new(file.clone());
        let image = image::RgbaImage::from_pixel(32, 31, image::Rgba([12, 24, 36, 255]));
        let task = Task::start("denoise-png-test").unwrap();
        let mut profile = vec![7; 256];
        profile[16..20].copy_from_slice(b"RGB ");
        let result = run_decoded_core(
            &task,
            image.clone(),
            ColorEncoding::with_icc(Some(profile.clone())),
            &file,
            55,
            &|_| {},
        )
        .unwrap();
        let bytes = fs::read(file).unwrap();
        let (roundtrip, encoding) = decode_input(&bytes).unwrap();
        assert_eq!(roundtrip, image);
        assert_eq!(encoding.icc, Some(profile));
        assert_eq!(result.model, "local/adaptive-denoise");
    }
}
