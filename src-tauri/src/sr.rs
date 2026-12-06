//! 本地超分推理引擎（阶段二 + §5 倍率策略 + 双频段融合）
//!
//! 关键决策（对照实施文档）：
//! - ort 2.x + DirectML（5090 是 sm_120，CUDA EP 无 kernel，DirectML 走 DX12 唯一稳路）。
//! - 模型始终读取原图分辨率；整数倍率完成融合/保护/去纹理/一致性，最后面积缩小或防振铃放大。
//! - 滤波使用带重叠的横条缓冲，保留完整整数倍率结果，不用预缩小掩盖资源开销。
//! - LocalSR Photo S 供普通本地放大使用；按实际输入处理规则条纹，
//!   双频段融合（比拉普拉斯金字塔快 ~3x，文档 §4.6 允许的等价多频段）。
//! - 笨 Tile + 三角窗无缝拼接；Alpha 单独缩放回贴；精确缩放到目标长边（可上采到目标）；原子写。
mod alpha;
mod deband;
mod ffdnet;
pub(crate) mod frequency;
mod noise_gate;
pub(crate) mod original_periodic;
mod periodic;
mod precision;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::denoise::color::ColorEncoding;
use crate::enhance2::{
    analyze, enforce_source_consistency, for_rows, resize_array, smooth_flat_areas, source_bounds,
    FidelityReport, QualityReport, EDGE_MARGIN,
};
use image::{imageops, GenericImageView, ImageBuffer, Luma, Rgba, RgbaImage};
use ndarray::{Array2, Array3, Array4, Ix4};
use ort::{session::Session, value::TensorRef};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::ipc::Channel;

type SResult<T> = Result<T, String>;
const DETAIL_TIMEOUT_MSG: &str = "细节模型超过安全时限，已自动回退主模型";
fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

type SharedSession = Arc<Mutex<Session>>;

type CancelMap = Mutex<HashMap<String, std::sync::Arc<AtomicBool>>>;
static CANCELS: OnceLock<CancelMap> = OnceLock::new();
fn cancels() -> &'static CancelMap {
    CANCELS.get_or_init(|| Mutex::new(HashMap::new()))
}
fn register_task(id: &str) -> std::sync::Arc<AtomicBool> {
    let flag = std::sync::Arc::new(AtomicBool::new(false));
    cancels()
        .lock()
        .unwrap()
        .insert(id.to_string(), flag.clone());
    flag
}
fn unregister_task(id: &str) {
    cancels().lock().unwrap().remove(id);
}
pub fn request_cancel(task_id: &str) {
    if let Some(flag) = cancels().lock().unwrap().get(task_id) {
        flag.store(true, Ordering::SeqCst);
    }
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EnhanceConfig {
    pub scale: u32,
    pub tile_size: u32,
    pub tile_overlap: u32,
    pub target_long_edge: Option<u32>,
    pub detail_model_path: Option<String>,
    pub detail_weight: f32,
    /// 去压缩预处理："auto"(jpegScore>0.3 触发) | "on"(强制) | "off"(关闭)
    #[serde(default = "default_dejpeg")]
    pub dejpeg: String,
    /// DeJPG 1x 模型路径（None = 不跑预处理）
    pub dejpeg_model_path: Option<String>,
    /// 输出位深：8=普通；16=专业印刷无损（仅 PNG/TIFF 生效，JPEG 强制 8 位）
    #[serde(default = "default_bit_depth")]
    pub bit_depth: u8,
    /// 人脸检测（SCRFD）模型路径：Some 时启用人脸分支（人像档）
    #[serde(default)]
    pub face_detect_model_path: Option<String>,
    /// FaceUpDAT 4x 人脸增强模型路径（中等人脸 ROI 用）
    #[serde(default)]
    pub face_upscale_model_path: Option<String>,
    /// 小脸生成式修复："identity"(不修复) | "gfpgan" | "codeformer"
    #[serde(default = "default_face_restore")]
    pub face_restore: String,
    /// GFPGAN / CodeFormer 模型路径（可选模型，未下载为 None → 跳过生成式修复）
    #[serde(default)]
    pub face_restore_model_path: Option<String>,
    /// 输出格式 "png"|"jpeg"|"tiff"（印刷/无损工作流用 TIFF）
    pub output_format: String,
    /// 输出 DPI 元数据；印刷尺寸使用用户设置，普通屏幕输出通常为 72。
    pub output_dpi: Option<u32>,
    /// 是否额外输出 vectorGuide（保结构引导图）+ analysisMap（内容分析 JSON）资产供矢量化节点复用
    pub emit_assets: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase", tag = "kind", content = "data")]
pub enum SrEvent {
    Stage { stage: String, pct: f32 },
    Progress { pct: f32 },
    Log { msg: String },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageTiming {
    pub stage: String,
    pub ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnhanceResult {
    pub out_path: String,
    pub width: u32,
    pub height: u32,
    pub elapsed_ms: u64,
    pub stage_timings: Vec<StageTiming>,
    pub steps: Vec<String>,
    /// 未运行模型时为 [0, 0]；其余为实际模型输入宽高。
    pub model_input: [u32; 2],
    pub tiles: u32,
    /// 主模型实际使用的 Tile；显存回退后可能小于请求值
    pub tile_size_used: u32,
    /// 基于实际 Tile 与管线复杂度的保守显存估算（不是驱动实时读数）
    pub estimated_vram_mb: u32,
    pub backend: String,
    pub pipeline: String,
    pub quality: Option<QualityReport>,
    /// 缩回源尺寸的一致性与候选细节拒绝统计；用于生产质量门禁和 UI 报告。
    pub fidelity: Option<FidelityReport>,
    /// analysisMap JSON 资产路径（内容分析契约，供矢量化节点复用）
    pub analysis_path: Option<String>,
    /// vectorGuide PNG 资产路径（保结构引导图契约）
    pub vector_guide_path: Option<String>,
    /// 人脸分支报告（人像档）：检测数 / ROI 增强数 / 生成式修复数 / 小脸警告
    pub face_report: Option<String>,
}

pub fn run(
    task_id: &str,
    input_bytes: &[u8],
    out_path: &str,
    model_path: &str,
    cfg: &EnhanceConfig,
    on_event: &Channel<SrEvent>,
) -> SResult<EnhanceResult> {
    let result = run_core(task_id, input_bytes, out_path, model_path, cfg, &|e| {
        let _ = on_event.send(e);
    });
    if result.is_err() {
        cleanup_failed_outputs(out_path);
    }
    result
}

fn cleanup_failed_outputs(out_path: &str) {
    // 任务取消/超时/失败时清理尚未成为正式资产的中间文件，避免 AppData 长期堆积孤儿文件。
    for path in [
        format!("{}.tmp", out_path),
        format!("{}.guide.png.tmp.png", out_path),
        format!("{}.analysis.json", out_path),
        format!("{}.guide.png", out_path),
        format!("{}.guide.json", out_path),
        format!("{}.mask.flat.png", out_path),
        format!("{}.mask.edge.png", out_path),
    ] {
        let _ = std::fs::remove_file(path);
    }
}

fn deadline_expired(deadline: Option<Instant>) -> bool {
    deadline.is_some_and(|at| Instant::now() >= at)
}

fn round2(v: f32) -> f32 {
    (v * 100.0).round() / 100.0
}

fn default_dejpeg() -> String {
    "auto".into()
}

fn default_bit_depth() -> u8 {
    8
}

fn default_face_restore() -> String {
    "identity".into()
}

/// 去压缩触发判定（纯函数便于单测）：off=关 / on=强制 / auto=jpegScore>0.3（文档 §4.3：>0.3 视为明显压缩）
fn should_dejpg(mode: &str, jpeg_score: f32, has_model: bool) -> bool {
    if !has_model || mode == "off" {
        return false;
    }
    mode == "on" || jpeg_score > 0.3
}

/// 写 analysisMap JSON + 像素级掩膜 PNG（flat 色块 / edge 边缘），供矢量化节点复用（文档 §7.1）
fn write_analysis_map(
    qa: &QualityReport,
    rgba: &RgbaImage,
    out_json: &str,
    source_id: &str,
    w: u32,
    h: u32,
) -> SResult<()> {
    let stem = out_json.trim_end_matches(".analysis.json");
    let flat_path = format!("{}.mask.flat.png", stem);
    let edge_path = format!("{}.mask.edge.png", stem);
    let (mw, mh) = crate::enhance2::write_analysis_masks(rgba, &flat_path, &edge_path)?;
    let sx = w as f32 / mw.max(1) as f32;
    let sy = h as f32 / mh.max(1) as f32;
    let m = serde_json::json!({
        "schemaVersion": 1,
        "sourceAssetId": source_id,
        "analysisWidth": mw, "analysisHeight": mh,
        "masks": { "flat": flat_path, "edge": edge_path },
        "degradation": { "jpegScore": round2(qa.jpeg_score), "noiseScore": round2(qa.noise), "blurScore": round2(qa.blur), "ringingScore": 0.0 },
        "content": { "type": qa.content_type, "edgeDensity": round2(qa.edge_density), "hardEdgeRatio": round2(qa.hard_edge_ratio), "flatRatio": round2(qa.flat_ratio), "brightness": round2(qa.brightness) },
        // 掩膜在 mw×mh 坐标系；映射回原图的缩放变换
        "modelSpaceTransform": [sx, 0.0, 0.0, 0.0, sy, 0.0, 0.0, 0.0, 1.0]
    });
    std::fs::write(out_json, m.to_string()).map_err(|e| format!("写 analysisMap 失败：{}", e))
}

/// 写 vectorGuide：保结构引导图（≤2x、≤4096、无最终锐化/生成修复/纹理增强）+ 元数据 JSON（文档 §7.2）
fn write_vector_guide(
    rgba: &RgbaImage,
    out_png: &str,
    out_json: &str,
    source_id: &str,
) -> SResult<()> {
    let (iw, ih) = (rgba.width(), rgba.height());
    let src_long = iw.max(ih);
    // 文档 §7.2 尺寸策略：<2048 翻倍(封顶4096)；2048-4096 原尺寸；>4096 缩到4096
    let guide_long = if src_long < 2048 {
        (src_long * 2).min(4096)
    } else {
        src_long.min(4096)
    };
    let r = guide_long as f32 / src_long.max(1) as f32;
    let (gw, gh) = (
        ((iw as f32 * r).round() as u32).max(1),
        ((ih as f32 * r).round() as u32).max(1),
    );
    let guide = imageops::resize(rgba, gw, gh, imageops::FilterType::Lanczos3);
    let tmp = format!("{}.tmp.png", out_png);
    guide
        .save(&tmp)
        .map_err(|e| format!("写 vectorGuide 失败：{}", e))?;
    std::fs::rename(&tmp, out_png).map_err(|e| format!("移动 vectorGuide 失败：{}", e))?;
    let meta = serde_json::json!({
        "schemaVersion": 1,
        "sourceAssetId": source_id,
        "imageAssetId": source_id,
        "width": gw, "height": gh,
        "processing": {
            "scale": r, "dejpeg": false, "denoiseStrength": 0.0,
            "edgePreserving": false, "finalSharpenApplied": false,
            "generativeRestorationApplied": false, "textureEnhancementApplied": false
        },
        "sourceToGuideTransform": [r, 0.0, 0.0, 0.0, r, 0.0, 0.0, 0.0, 1.0],
        "guideToSourceTransform": [1.0 / r.max(1e-6), 0.0, 0.0, 0.0, 1.0 / r.max(1e-6), 0.0, 0.0, 0.0, 1.0],
        "algorithmVersions": { "resize": "lanczos3" }
    });
    std::fs::write(out_json, meta.to_string())
        .map_err(|e| format!("写 vectorGuide 元数据失败：{}", e))
}

/// 把 (iw,ih) 按长边缩到 t（保宽高比，t 为新长边；可上采或下采）
fn target_dims(iw: u32, ih: u32, t: u32) -> (u32, u32) {
    let longest = iw.max(ih);
    if longest == 0 || longest == t {
        return (iw.max(1), ih.max(1));
    }
    let r = t as f32 / longest as f32;
    (
        (iw as f32 * r).round().max(1.0) as u32,
        (ih as f32 * r).round().max(1.0) as u32,
    )
}

fn resize_rgba(input: &RgbaImage, w: u32, h: u32) -> RgbaImage {
    if input.dimensions() == (w, h) {
        return input.clone();
    }
    let mut a = Array3::<f32>::zeros((input.height() as usize, input.width() as usize, 4));
    for_rows(
        a.as_slice_mut().unwrap(),
        input.width() as usize * 4,
        |y, row| {
            let offset = y * row.len();
            for (i, v) in row.iter_mut().enumerate() {
                *v = input.as_raw()[offset + i] as f32 / 255.0;
            }
        },
    );
    let out = resize_array(a.view(), h as usize, w as usize);
    let mut bytes = vec![0u8; w as usize * h as usize * 4];
    for_rows(&mut bytes, w as usize * 4, |y, row| {
        let offset = y * row.len();
        let pixels = out.as_slice().unwrap();
        for (i, v) in row.iter_mut().enumerate() {
            *v = (pixels[offset + i].clamp(0.0, 1.0) * 255.0).round() as u8;
        }
    });
    ImageBuffer::from_raw(w, h, bytes).unwrap()
}

fn resize_rgba16(
    source: ImageBuffer<Rgba<u16>, Vec<u16>>,
    w: u32,
    h: u32,
) -> ImageBuffer<Rgba<u16>, Vec<u16>> {
    if source.dimensions() == (w, h) {
        return source;
    }
    // In units of 1/dest_len source pixels, every overlap is integral.
    // This keeps the last 16-bit code even for noninteger reduction ratios.
    fn spans(src_len: u32, dest_len: u32) -> Vec<Vec<(usize, u64)>> {
        let src = u64::from(src_len);
        let dest = u64::from(dest_len);
        (0..dest).map(|i| {
            let left = i * src;
            let right = left + src;
            (left / dest..right.div_ceil(dest)).map(|s| {
                (s as usize, right.min((s + 1) * dest) - left.max(s * dest))
            }).collect()
        }).collect()
    }
    let (sw, sh) = source.dimensions();
    let xs = spans(sw, w);
    let ys = spans(sh, h);
    let area = u64::from(sw) * u64::from(sh);
    let mut output = ImageBuffer::new(w, h);
    for_rows(output.as_mut(), w as usize * 4, |y, row| {
        for (x, out) in row.chunks_exact_mut(4).enumerate() {
            let mut sums = [0u64; 4];
            for &(sy, wy) in &ys[y] {
                for &(sx, wx) in &xs[x] {
                    let offset = 4 * (sy * sw as usize + sx);
                    let weight = wy * wx;
                    for c in 0..4 {
                        sums[c] += weight * u64::from(source.as_raw()[offset + c]);
                    }
                }
            }
            for c in 0..4 {
                out[c] = ((sums[c] + area / 2) / area) as u16;
            }
        }
    });
    output
}

fn resize_alpha(
    input: &ImageBuffer<Luma<u8>, Vec<u8>>,
    w: u32,
    h: u32,
) -> ImageBuffer<Luma<u8>, Vec<u8>> {
    if input.dimensions() == (w, h) {
        return input.clone();
    }
    let a = Array3::from_shape_fn(
        (input.height() as usize, input.width() as usize, 1),
        |(y, x, _)| input.get_pixel(x as u32, y as u32)[0] as f32 / 255.0,
    );
    let out = resize_array(a.view(), h as usize, w as usize);
    ImageBuffer::from_fn(w, h, |x, y| {
        Luma([(out[(y as usize, x as usize, 0)].clamp(0.0, 1.0) * 255.0).round() as u8])
    })
}

/// 与前端估算保持相同保守上界；安全门仍为 2.68 亿最终像素、24GB 内存。
fn validate_working_set(iw: u32, ih: u32, cfg: &EnhanceConfig) -> SResult<()> {
    let scale = cfg.scale.max(1) as u64;
    let (fw, fh) = cfg.target_long_edge.map_or(
        (
            iw.saturating_mul(scale as u32),
            ih.saturating_mul(scale as u32),
        ),
        |t| target_dims(iw, ih, t),
    );
    let pixels = fw as u64 * fh as u64;
    let sr = cfg.target_long_edge.is_none_or(|t| t > iw.max(ih));
    let intermediate = if sr {
        iw as u64 * ih as u64 * scale * scale
    } else {
        0
    };
    let fusion = cfg.detail_weight != 0.0 && cfg.detail_model_path.is_some();
    let strip = if sr {
        iw as u64 * scale * (ih as u64 * scale).min(crate::enhance2::POST_STRIP_ROWS as u64 + 16)
    } else {
        0
    };
    let ram = intermediate * if fusion { 36 } else { 16 }
        + pixels * if cfg.bit_depth == 16 { 32 } else { 24 }
        + iw as u64 * ih as u64 * 80
        + strip * 192;
    if pixels > 268_000_000
        || fw > 32768
        || fh > 32768
        || ram > 24_000 * 1048576
        || iw as u64 * scale > u32::MAX as u64
        || ih as u64 * scale > u32::MAX as u64
    {
        return Err(
            "原图整数倍率中间图或目标尺寸超出生产安全上限（2.68亿像素 / 24GB），请分区放大".into(),
        );
    }
    Ok(())
}

pub(crate) fn extract_icc(input: &[u8]) -> Option<Vec<u8>> {
    use img_parts::{DynImage, ImageICC};
    DynImage::from_bytes(input.to_vec().into())
        .ok()??
        .icc_profile()
        .map(|bytes| bytes.to_vec())
}

fn decode_sr_input(bytes: &[u8]) -> SResult<(image::DynamicImage, ColorEncoding)> {
    use image::{codecs::tiff::TiffDecoder, DynamicImage, ImageDecoder, Limits};
    use std::io::Cursor;
    // The generic format guesser recognizes classic TIFF, but misses BigTIFF.
    let tiff = matches!(bytes.get(..4), Some(b"II*\0" | b"MM\0*" | b"II+\0" | b"MM\0+"));
    if !tiff {
        let img = image::load_from_memory(bytes).map_err(es)?;
        let encoding = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            ColorEncoding::read(bytes)?
        } else {
            ColorEncoding::with_icc(extract_icc(bytes))
        };
        return Ok((img, encoding));
    }
    let mut decoder = TiffDecoder::new(Cursor::new(bytes)).map_err(es)?;
    let profile = decoder.icc_profile().ok().flatten();
    // Keep the same output-buffer budget as ImageReader::decode.
    let mut limits = Limits::default();
    limits.reserve(decoder.total_bytes()).map_err(es)?;
    decoder.set_limits(limits).map_err(es)?;
    Ok((DynamicImage::from_decoder(decoder).map_err(es)?, ColorEncoding::with_icc(profile)))
}

fn jpeg_white_rgb(p: &Rgba<u8>) -> image::Rgb<u8> {
    let a = u32::from(p[3]);
    image::Rgb(std::array::from_fn(|c| {
        ((u32::from(p[c]) * a + 255 * (255 - a) + 127) / 255) as u8
    }))
}

/// 按指定格式写图（PNG/TIFF 保 Alpha；JPEG 先压平到白底）。不依赖文件扩展名。
pub(crate) fn save_image(img: &RgbaImage, path: &str, fmt: &str, dpi: u32, icc: Option<&[u8]>) -> SResult<()> {
    use std::fs::File;
    use std::io::BufWriter;
    if matches!(fmt.to_ascii_lowercase().as_str(), "tiff" | "tif") {
        use tiff::encoder::{colortype, Compression, Rational, TiffEncoder};
        use tiff::tags::Tag;
        let f = File::create(path).map_err(|e| format!("创建输出文件失败：{}", e))?;
        let mut enc = TiffEncoder::new(BufWriter::new(f))
            .map_err(|e| format!("初始化 TIFF 失败：{}", e))?
            .with_compression(Compression::Deflate(Default::default()));
        let mut image = enc
            .new_image::<colortype::RGB8>(img.width(), img.height())
            .map_err(|e| e.to_string())?;
        image.extra_samples(&[tiff::tags::ExtraSamples::UnassociatedAlpha])
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(Tag::Software, "MOMO Canvas")
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(
                Tag::XResolution,
                Rational {
                    n: dpi.max(1),
                    d: 1,
                },
            )
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(
                Tag::YResolution,
                Rational {
                    n: dpi.max(1),
                    d: 1,
                },
            )
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(Tag::ResolutionUnit, 2u16)
            .map_err(|e| e.to_string())?;
        if let Some(profile) = icc {
            image
                .encoder()
                .write_tag(Tag::IccProfile, profile)
                .map_err(|e| e.to_string())?;
        }
        return image
            .write_data(img.as_raw())
            .map_err(|e| format!("编码 TIFF 失败：{}", e));
    }
    let format = match fmt.to_ascii_lowercase().as_str() {
        "tiff" | "tif" => image::ImageFormat::Tiff,
        "jpeg" | "jpg" => image::ImageFormat::Jpeg,
        _ => image::ImageFormat::Png,
    };
    let f = File::create(path).map_err(|e| format!("创建输出文件失败：{}", e))?;
    let w = BufWriter::new(f);
    if matches!(format, image::ImageFormat::Jpeg) {
        use image::ImageEncoder;
        // JPEG 不支持 Alpha → 压平到 RGB（白底）
        let rgb = image::RgbImage::from_fn(img.width(), img.height(), |x, y| {
            jpeg_white_rgb(img.get_pixel(x, y))
        });
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(w, 95);
        if let Some(profile) = icc {
            encoder
                .set_icc_profile(profile.to_vec())
                .map_err(|e| format!("写入 JPEG ICC 失败：{}", e))?;
        }
        encoder
            .write_image(
                rgb.as_raw(),
                rgb.width(),
                rgb.height(),
                image::ExtendedColorType::Rgb8,
            )
            .map_err(|e| format!("编码 JPEG 失败：{}", e))
    } else {
        use image::ImageEncoder;
        let mut encoder = image::codecs::png::PngEncoder::new(w);
        if let Some(profile) = icc {
            encoder
                .set_icc_profile(profile.to_vec())
                .map_err(|e| format!("写入 PNG ICC 失败：{}", e))?;
        }
        encoder
            .write_image(
                img.as_raw(),
                img.width(),
                img.height(),
                image::ExtendedColorType::Rgba8,
            )
            .map_err(|e| format!("编码 PNG 失败：{}", e))
    }
}

/// 16 位无损输出（专业印刷档）：PNG/TIFF 支持 16 位 RGBA
fn save_image_16(
    img: &ImageBuffer<Rgba<u16>, Vec<u16>>,
    path: &str,
    fmt: &str,
    dpi: u32,
    icc: Option<&[u8]>,
) -> SResult<()> {
    use std::fs::File;
    use std::io::BufWriter;
    if matches!(fmt.to_ascii_lowercase().as_str(), "tiff" | "tif") {
        use tiff::encoder::{colortype, Compression, Rational, TiffEncoder};
        use tiff::tags::Tag;
        let f = File::create(path).map_err(|e| format!("创建输出文件失败：{}", e))?;
        let mut enc = TiffEncoder::new(BufWriter::new(f))
            .map_err(|e| format!("初始化 TIFF 失败：{}", e))?
            .with_compression(Compression::Deflate(Default::default()));
        let mut image = enc
            .new_image::<colortype::RGB16>(img.width(), img.height())
            .map_err(|e| e.to_string())?;
        image.extra_samples(&[tiff::tags::ExtraSamples::UnassociatedAlpha])
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(Tag::Software, "MOMO Canvas")
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(
                Tag::XResolution,
                Rational {
                    n: dpi.max(1),
                    d: 1,
                },
            )
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(
                Tag::YResolution,
                Rational {
                    n: dpi.max(1),
                    d: 1,
                },
            )
            .map_err(|e| e.to_string())?;
        image
            .encoder()
            .write_tag(Tag::ResolutionUnit, 2u16)
            .map_err(|e| e.to_string())?;
        if let Some(profile) = icc {
            image
                .encoder()
                .write_tag(Tag::IccProfile, profile)
                .map_err(|e| e.to_string())?;
        }
        return image
            .write_data(img.as_raw())
            .map_err(|e| format!("编码 TIFF (16位) 失败：{}", e));
    }
    use image::ImageEncoder;
    let f = File::create(path).map_err(|e| format!("创建输出文件失败：{}", e))?;
    let w = BufWriter::new(f);
    let mut encoder = image::codecs::png::PngEncoder::new(w);
    if let Some(profile) = icc {
        encoder
            .set_icc_profile(profile.to_vec())
            .map_err(|e| format!("写入 PNG ICC 失败：{}", e))?;
    }
    let raw = bytemuck_u16_bytes(img.as_raw());
    encoder
        .write_image(
            raw.as_slice(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgba16,
        )
        .map_err(|e| format!("编码 PNG (16位) 失败：{}", e))
}

fn bytemuck_u16_bytes(data: &[u16]) -> Vec<u8> {
    data.iter().flat_map(|value| value.to_ne_bytes()).collect()
}

// 诊断开关在每个进程内只读一次。关闭时只判断 Option，不复制/转换任何像素。
static SR_DUMP_ROOT: OnceLock<Option<PathBuf>> = OnceLock::new();
pub(crate) fn sr_dump_root() -> Option<&'static Path> {
    SR_DUMP_ROOT
        .get_or_init(|| {
            std::env::var_os("MOMO_SR_DUMP_DIR")
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        })
        .as_deref()
}

#[cfg(test)]
thread_local! {
    // 基准逐项分目录，不反复修改进程环境，也不干扰其他测试线程。
    static SR_DUMP_SUBDIR: std::cell::RefCell<PathBuf> = std::cell::RefCell::new(PathBuf::new());
}
#[cfg(test)]
pub(crate) fn with_dump_subdir<T>(subdir: &Path, run: impl FnOnce() -> T) -> T {
    struct Restore(PathBuf);
    impl Drop for Restore {
        fn drop(&mut self) {
            SR_DUMP_SUBDIR.with(|p| *p.borrow_mut() = self.0.clone());
        }
    }
    let _restore = Restore(SR_DUMP_SUBDIR.with(|p| p.replace(subdir.to_path_buf())));
    run()
}

#[derive(Serialize)]
struct SrDumpStage {
    name: &'static str,
    file: String,
    width: u32,
    height: u32,
    written: bool,
}

#[derive(Serialize)]
struct SrDump {
    #[serde(skip)]
    dir: PathBuf,
    schema_version: u32,
    source: [u32; 2],
    model_in: Option<[u32; 2]>,
    pre_downscaled: bool,
    scale: u32,
    qa: QualityReport,
    stages: Vec<SrDumpStage>,
    errors: Vec<String>,
}

// 解析尚未创建的尾部，并识别现有目录/文件别名；诊断文件不得占据正式输出路径。
fn dump_resolved_path(path: &Path) -> std::io::Result<PathBuf> {
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()?.join(path)
    };
    let mut normalized = PathBuf::new();
    for part in absolute.components() {
        match part {
            std::path::Component::ParentDir => {
                normalized.pop();
            }
            std::path::Component::CurDir => {}
            part => normalized.push(part.as_os_str()),
        }
    }
    if let Ok(resolved) = normalized.canonicalize() {
        return Ok(resolved);
    }
    let invalid = || std::io::Error::new(std::io::ErrorKind::InvalidInput, "无法解析诊断路径");
    let parent = normalized.parent().ok_or_else(invalid)?;
    let name = normalized.file_name().ok_or_else(invalid)?;
    Ok(dump_resolved_path(parent)?.join(name))
}

pub(crate) fn dump_conflicts_with_output(dir: &Path, out_path: &str) -> std::io::Result<bool> {
    let comparable = |path: PathBuf| {
        #[cfg(windows)]
        {
            PathBuf::from(path.to_string_lossy().to_lowercase())
        }
        #[cfg(not(windows))]
        {
            path
        }
    };
    let output = comparable(dump_resolved_path(Path::new(out_path))?);
    let dir = dump_resolved_path(dir)?;
    if comparable(dir.clone()).starts_with(&output) {
        return Ok(true);
    }
    for name in [
        "00-model-input.png",
        "01-after-dejpg.png",
        "02-main-up.png",
        "03-fused.png",
        "04-edge-protected.png",
        "05-faces.png",
        "05b-flat-smoothed.png",
        "06-consistency.png",
        "07-final.png",
        "stages.json",
    ] {
        if comparable(dump_resolved_path(&dir.join(name))?) == output {
            return Ok(true);
        }
    }
    Ok(false)
}

impl SrDump {
    fn from_env(qa: &QualityReport, scale: u32, out_path: &str) -> Option<Self> {
        let root = sr_dump_root()?;
        let dir = root.to_path_buf();
        #[cfg(test)]
        let dir = SR_DUMP_SUBDIR.with(|p| dir.join(&*p.borrow()));
        match dump_conflicts_with_output(&dir, out_path) {
            Ok(false) => {}
            _ => {
                eprintln!("SR 诊断路径与输出冲突或无法解析，跳过导出，原任务继续");
                return None;
            }
        }
        if let Err(e) = std::fs::create_dir_all(&dir) {
            eprintln!("SR 诊断目录不可用，原任务继续：{}：{e}", dir.display());
            return None;
        }
        Some(Self {
            dir,
            schema_version: 1,
            source: [qa.width, qa.height],
            model_in: None,
            pre_downscaled: false,
            scale,
            qa: qa.clone(),
            stages: Vec::new(),
            errors: Vec::new(),
        })
    }

    fn record(&mut self, name: &'static str, image: &RgbaImage) {
        let file = format!("{name}.png");
        let result = image.save_with_format(self.dir.join(&file), image::ImageFormat::Png);
        self.stages.push(SrDumpStage {
            name,
            file,
            width: image.width(),
            height: image.height(),
            written: result.is_ok(),
        });
        if let Err(e) = result {
            self.error(format!("{name}：{e}"));
        }
        // 每阶段刷新清单，失败/取消时也保留已经实际经过的阶段。
        match serde_json::to_vec_pretty(self) {
            Ok(json) => {
                if let Err(e) = std::fs::write(self.dir.join("stages.json"), json) {
                    self.error(format!("stages.json：{e}"));
                }
            }
            Err(e) => self.error(format!("阶段清单编码：{e}")),
        }
    }

    fn record_rgb(
        &mut self,
        name: &'static str,
        rgb: &Array3<f32>,
        alpha: &ImageBuffer<Luma<u8>, Vec<u8>>,
    ) {
        let (h, w, _) = rgb.dim();
        let alpha = resize_alpha(alpha, w as u32, h as u32);
        self.record(name, &array3_to_rgba(rgb, &alpha));
    }

    fn record_final(&mut self, out_path: &str) {
        // 回读正式文件，确保 JPEG 编码、16→8 位转换也与最终写盘内容对应。
        match crate::image_readback::decode_file(Path::new(out_path)) {
            Ok(image) => self.record("07-final", &image.into_rgba8()),
            Err(e) => self.error(format!("最终图回读：{e}")),
        }
    }

    fn error(&mut self, message: String) {
        eprintln!("SR 诊断导出失败，原任务继续：{message}");
        self.errors.push(message);
    }
}

// 单调时钟只记录实际经过的阶段；推理与分块开销分开，不重复累计。
struct StageClock {
    last: Instant,
    timings: Vec<StageTiming>,
}
impl StageClock {
    fn new() -> Self {
        Self {
            last: Instant::now(),
            timings: Vec::new(),
        }
    }
    fn finish(&mut self, stage: impl Into<String>) {
        let now = Instant::now();
        self.timings.push(StageTiming {
            stage: stage.into(),
            ms: now.duration_since(self.last).as_millis() as u64,
        });
        self.last = now;
    }
    fn model(&mut self, name: &str, stats: &TileStats) {
        let now = Instant::now();
        self.timings.push(StageTiming {
            stage: format!("{}推理（{} 块）", name, stats.tiles),
            ms: stats.inference.as_millis() as u64,
        });
        self.timings.push(StageTiming {
            stage: format!("{}分块拼接", name),
            ms: now
                .duration_since(self.last)
                .saturating_sub(stats.inference)
                .as_millis() as u64,
        });
        self.last = now;
    }
}
#[derive(Default)]
struct TileStats {
    tiles: u32,
    inference: Duration,
}

#[cfg(test)]
pub(crate) fn test_cpu_environment() {
    if std::env::var("MOMO_SR_BENCH_CPU").is_ok_and(|v| v == "1") {
        static CPU: OnceLock<()> = OnceLock::new();
        CPU.get_or_init(|| {
            assert!(
                ort::init()
                    .with_execution_providers([ort::ep::CPU::default().build()])
                    .commit(),
                "CPU 测试必须在 ORT 初始化前固定执行提供者"
            );
            eprintln!(
                "P15 测试执行提供者：显式 CPU，可用逻辑核 {}",
                std::thread::available_parallelism().map_or(1, |n| n.get())
            );
        });
    }
}

/// 定位可选 FFDNet 源图去噪模型（优先主模型同级目录 → 程序同级 models/ → 开发期 models/sr/）。
fn locate_ffdnet_model(main_model_path: &str) -> Option<PathBuf> {
    if let Some(dir) = Path::new(main_model_path).parent() {
        let sibling = dir.join("ffdnet-color.onnx");
        if sibling.is_file() {
            return Some(sibling);
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("models").join("ffdnet-color.onnx");
            if bundled.is_file() {
                return Some(bundled);
            }
        }
    }
    #[cfg(debug_assertions)]
    {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("models")
            .join("sr")
            .join("ffdnet-color.onnx");
        if dev.is_file() {
            return Some(dev);
        }
    }
    None
}

pub fn run_core(
    task_id: &str,
    input_bytes: &[u8],
    out_path: &str,
    model_path: &str,
    cfg: &EnhanceConfig,
    progress: &dyn Fn(SrEvent),
) -> SResult<EnhanceResult> {
    #[cfg(test)]
    test_cpu_environment();
    let start = Instant::now();
    let mut clock = StageClock::new();
    let mut steps = Vec::new();
    let cancel = register_task(task_id);
    struct Clean(String);
    impl Drop for Clean {
        fn drop(&mut self) {
            unregister_task(&self.0);
        }
    }
    let _clean = Clean(task_id.to_string());
    crate::model_cache::ensure_env();

    progress(SrEvent::Stage {
        stage: "解码输入".into(),
        pct: 0.05,
    });
    let (img, encoding) = decode_sr_input(input_bytes).map_err(|e| format!("解码输入图失败：{}", e))?;
    let (iw, ih) = img.dimensions();
    validate_working_set(iw, ih, cfg)?;
    let managed_png = cfg.output_format.eq_ignore_ascii_case("png") && encoding.needs_png_color_encoding();
    if managed_png {
        encoding.validate_source(&img)?;
    }
    let save_output = |output: image::DynamicImage, path: &str| -> SResult<()> {
        let dpi = cfg.output_dpi.unwrap_or(72);
        let file = || std::fs::File::create(path).map(std::io::BufWriter::new).map_err(es);
        match output {
            image::DynamicImage::ImageRgba16(img) if managed_png => encoding.encode16(file()?, &img).map_err(es),
            image::DynamicImage::ImageRgba8(img) if managed_png => encoding.encode(file()?, &img).map_err(es),
            image::DynamicImage::ImageRgba16(img) => save_image_16(&img, path, &cfg.output_format, dpi, encoding.icc.as_deref()),
            image::DynamicImage::ImageRgba8(img) => save_image(&img, path, &cfg.output_format, dpi, encoding.icc.as_deref()),
            _ => unreachable!("SR produces RGBA8 or RGBA16"),
        }
    };
    let has_alpha_channel = img.color().has_alpha();
    let jpeg_out = cfg.output_format.eq_ignore_ascii_case("jpg")
        || cfg.output_format.eq_ignore_ascii_case("jpeg");
    let resample_16 = cfg.bit_depth == 16 && !jpeg_out
        && cfg.target_long_edge.is_some_and(|edge| edge <= iw.max(ih));
    // Quality analysis uses 8-bit samples. A 16-bit exact-size export or
    // area reduction must retain the decoded source precision independently.
    let (mut rgba, resample_source, input_precision) = if resample_16 {
        (img.to_rgba8(), Some(img), None)
    } else if cfg.bit_depth == 16 && !jpeg_out && precision::supports(img.color()) {
        let rgba = img.to_rgba8();
        let precision = precision::InputPrecision::new(img.into_rgba16(), &rgba);
        (rgba, None, precision)
    } else {
        (img.into_rgba8(), None, None)
    };
    // JPEG has a white matte. Analysis and inference must see the same visible
    // input as a pre-flattened poster, including the antialiased edges.
    let matte_jpeg = jpeg_out && has_alpha_channel && rgba.pixels().any(|p| p[3] < 255);
    let upscale = cfg.target_long_edge.map_or(cfg.scale > 1, |t| t > iw.max(ih));
    let pad_edges = !jpeg_out && upscale && has_alpha_channel && rgba.pixels().any(|p| p[3] == 0);
    let guide_source = (cfg.emit_assets && (matte_jpeg || pad_edges)).then(|| rgba.clone());
    if matte_jpeg {
        for p in rgba.pixels_mut().filter(|p| p[3] < 255) {
            let [r, g, b] = jpeg_white_rgb(p).0;
            *p = Rgba([r, g, b, 255]);
        }
    } else if pad_edges {
        alpha::extend_edge_colors(&mut rgba, &cancel)?;
    }
    clock.finish("解码输入");
    let qa = analyze(&rgba);
    clock.finish("质量分析");
    let mut dump = SrDump::from_env(&qa, cfg.scale.max(1), out_path);
    // detail_weight<0 表示“自动”：前端只给保守基准，最终按本次输入的真实分析结果调节。
    // 显式内容模式/手动强度传正数，不在这里擅自改用户选择。
    let detail_weight = if cfg.detail_weight < 0.0 {
        let base = cfg.detail_weight.abs();
        let type_factor = match qa.content_type.as_str() {
            "photo" => 0.75,
            "illustration" => 1.15,
            _ => 1.0,
        };
        // 平色块与硬边越多，越应减少学习型细节贡献，避免给字体灌纹理或产生双描边。
        let flat_factor = if qa.flat_ratio > 0.72 { 0.72 } else { 1.0 };
        let hard_edge_factor = if qa.hard_edge_ratio > 0.04 { 0.68 } else { 1.0 };
        (base * type_factor * flat_factor * hard_edge_factor).clamp(0.05, 0.45)
    } else {
        cfg.detail_weight.clamp(0.0, 0.65)
    };

    // 额外资产：analysisMap(内容分析 JSON) + vectorGuide(保结构引导图)，供下游矢量化节点复用（文档 §5.3/§7）
    let (analysis_path, vector_guide_path) = if cfg.emit_assets {
        let ap = format!("{}.analysis.json", out_path);
        let gp = format!("{}.guide.png", out_path);
        let gj = format!("{}.guide.json", out_path);
        let guide_image = guide_source.as_ref().unwrap_or(&rgba);
        let source_analysis = guide_source.as_ref().map(analyze);
        let analysis = match write_analysis_map(
            source_analysis.as_ref().unwrap_or(&qa), guide_image, &ap, task_id, iw, ih,
        ) {
            Ok(()) => Some(ap),
            Err(e) => {
                progress(SrEvent::Log {
                    msg: format!("analysisMap 生成失败，主任务继续：{}", e),
                });
                None
            }
        };
        let guide = match write_vector_guide(guide_image, &gp, &gj, task_id) {
            Ok(()) => Some(gp),
            Err(e) => {
                progress(SrEvent::Log {
                    msg: format!("vectorGuide 生成失败，主任务继续：{}", e),
                });
                None
            }
        };
        (analysis, guide)
    } else {
        (None, None)
    };
    drop(guide_source);

    if cfg.emit_assets {
        clock.finish("生成分析与矢量引导资产");
    }
    let src_long = iw.max(ih);
    let scale = cfg.scale.max(1);
    // 文档 §5：目标 ≤ 源长边 → 不跑超分，仅高质量重采样（可选修复留阶段三）
    if let Some(t) = cfg.target_long_edge {
        if t <= src_long {
            progress(SrEvent::Stage {
                stage: "精确缩放".into(),
                pct: 0.5,
            });
            let (tw, th) = target_dims(iw, ih, t);
            let output = if let Some(source) = resample_source {
                drop(rgba);
                image::DynamicImage::ImageRgba16(resize_rgba16(source.into_rgba16(), tw, th))
            } else if (tw, th) == (iw, ih) {
                image::DynamicImage::ImageRgba8(rgba)
            } else {
                image::DynamicImage::ImageRgba8(resize_rgba(&rgba, tw, th))
            };
            clock.finish("面积平均缩放");
            steps.push(if (tw, th) == (iw, ih) {
                "原尺寸输出".into()
            } else {
                format!("面积平均缩放至 {}×{}", tw, th)
            });
            progress(SrEvent::Stage {
                stage: "编码输出".into(),
                pct: 0.97,
            });
            let tmp = format!("{}.tmp", out_path);
            save_output(output, &tmp)?;
            std::fs::rename(&tmp, out_path).map_err(|e| format!("移动输出文件失败：{}", e))?;
            clock.finish("转换 RGBA 与编码输出");
            if let Some(dump) = &mut dump {
                dump.record_final(out_path);
                clock.finish("诊断导出");
            }
            progress(SrEvent::Stage {
                stage: "完成".into(),
                pct: 1.0,
            });
            return Ok(EnhanceResult {
                out_path: out_path.to_string(),
                width: tw,
                height: th,
                elapsed_ms: start.elapsed().as_millis() as u64,
                stage_timings: clock.timings,
                steps,
                model_input: [0, 0],
                tiles: 0,
                tile_size_used: 0,
                estimated_vram_mb: 0,
                backend: "cpu(重采样)".into(),
                pipeline: "目标≤原图，仅面积平均缩放(未跑超分)".into(),
                quality: Some(qa),
                fidelity: None,
                analysis_path,
                vector_guide_path,
                face_report: None,
            });
        }
    }

    // 仅在真正放大时检查全画面重复的规则纹与源图彩色随机噪点；矢量高清参考保留独立的去压缩配方。
    let mut rgba = rgba;
    let is_pulse_default = cfg.dejpeg_model_path.is_none()
        && Path::new(model_path)
            .file_name()
            .is_some_and(|name| name == "4xLocalSRPhoto_PULSE-64x8.onnx");
    let source_noise = if is_pulse_default {
        let map = noise_gate::NoiseMap::measure(&rgba);
        clock.finish("源图噪声门控评估");
        Some(map)
    } else {
        None
    };
    if is_pulse_default {
        progress(SrEvent::Stage { stage: "检查规则条纹".into(), pct: 0.075 });
        let count = periodic::suppress(&mut rgba, cancel.as_ref())?;
        if count > 0 {
            steps.push(format!("规则条纹抑制（{} 组）", count));
        }
        clock.finish("检查并抑制规则条纹");
    }
    let mut ffdnet_applied = false;
    if let Some(map) = source_noise.as_ref().filter(|m| m.active()) {
        if let Some(path) = locate_ffdnet_model(model_path) {
            match ffdnet::apply(&mut rgba, map, &path.to_string_lossy()) {
                Ok(applied) => {
                    ffdnet_applied = applied;
                    if applied {
                        steps.push("结构保护去噪".into());
                    }
                }
                Err(error) => steps.push(format!("跳过不可用的 FFDNet：{error}")),
            }
        } else {
            steps.push("跳过缺失的 FFDNet 模型".into());
        }
        clock.finish("结构保护去噪");
    }

    // ---- 加载模型（走 Session 缓存：同路径复用，常驻 ≤2）----
    progress(SrEvent::Stage {
        stage: "加载主模型".into(),
        pct: 0.08,
    });
    let main_arc = crate::model_cache::get_or_load(model_path)?;
    let (main_in, main_out_name) = session_names(&main_arc);
    clock.finish("加载主模型");

    let mut detail_arc: Option<SharedSession> = None;
    let mut detail_names: Option<(String, String)> = None;
    if detail_weight > 0.0 {
        if let Some(p) = &cfg.detail_model_path {
            progress(SrEvent::Stage {
                stage: "加载细节模型".into(),
                pct: 0.12,
            });
            match crate::model_cache::get_or_load(p) {
                Ok(a) => {
                    detail_names = Some(session_names(&a));
                    detail_arc = Some(a);
                }
                Err(e) => {
                    progress(SrEvent::Log {
                        msg: format!("细节模型加载失败，降级单模型：{}", e),
                    });
                }
            }
        }
    }

    if detail_weight > 0.0 && cfg.detail_model_path.is_some() {
        clock.finish("加载细节模型");
    }

    // 模型输入保持原图尺寸；只允许最后一步改变输出尺寸。
    let (miw, mih) = (iw, ih);
    let model_rgba = rgba.clone();
    if let Some(dump) = &mut dump {
        dump.model_in = Some([miw, mih]);
        dump.pre_downscaled = false;
        dump.record("00-model-input", &model_rgba);
        clock.finish("诊断导出模型输入");
    }

    // alpha plane（与模型输入同尺寸）
    let mut alpha: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(miw, mih);
    for_rows(alpha.as_mut(), miw as usize, |y, row| {
        for (x, v) in row.iter_mut().enumerate() {
            *v = model_rgba.as_raw()[(y * miw as usize + x) * 4 + 3];
        }
    });
    let has_transparency = alpha.as_raw().iter().any(|&a| a < 255)
        || input_precision.as_ref().is_some_and(|p| p.alpha.is_some());

    clock.finish("提取 Alpha");
    let tile = if cfg.tile_size == 0 {
        miw.max(mih)
    } else {
        cfg.tile_size
    };
    let overlap = cfg.tile_overlap.min(tile.saturating_sub(1));

    // ---- 条件 DeJPG（1x 去压缩预处理；文档 §4.3：超分前，jpegScore 明显才跑）----
    let mut model_rgba = model_rgba;
    if should_dejpg(&cfg.dejpeg, qa.jpeg_score, cfg.dejpeg_model_path.is_some()) {
        if let Some(dp) = &cfg.dejpeg_model_path {
            let mut stats = TileStats::default();
            progress(SrEvent::Stage {
                stage: "去压缩(DeJPG)".into(),
                pct: 0.13,
            });
            match crate::model_cache::get_or_load(dp) {
                Ok(da) => {
                    let (din, dout) = session_names(&da);
                    // 失败/尺寸异常仅记日志回退原图，不阻断主超分（文档：预处理不得拖垮主流程）
                    match upscale_tiled(
                        &mut da.lock().unwrap(),
                        &din,
                        &dout,
                        &model_rgba,
                        miw,
                        mih,
                        tile,
                        overlap,
                        1,
                        cancel.as_ref(),
                        progress,
                        0.13,
                        0.15,
                        None,
                        None,
                        &mut stats,
                    ) {
                        Ok(rgb) if rgb.dim() == (mih as usize, miw as usize, 3) => {
                            model_rgba = array3_to_rgba(&rgb, &alpha);
                            steps.push("去 JPEG".into());
                            if let Some(dump) = &mut dump {
                                dump.record("01-after-dejpg", &model_rgba);
                            }
                            progress(SrEvent::Log {
                                msg: "去压缩完成（JPEG 块效应已抑制）".into(),
                            });
                        }
                        Ok(_) => progress(SrEvent::Log {
                            msg: "去压缩输出尺寸异常，已跳过（继续原图超分）".into(),
                        }),
                        Err(e) => {
                            if e == "已取消" {
                                return Err(e);
                            }
                            progress(SrEvent::Log {
                                msg: format!("去压缩失败，已跳过：{}", e),
                            });
                        }
                    }
                }
                Err(e) => progress(SrEvent::Log {
                    msg: format!("DeJPG 模型加载失败，已跳过：{}", e),
                }),
            }
            clock.model("去 JPEG 模型", &stats);
        }
    }

    // ---- 人脸检测（人像档；文档 §11。在 DeJPG 之后、主超分之前，检测坐标为模型输入空间）----
    let mut faces: Vec<crate::face::FaceBox> = Vec::new();
    let mut face_detection_done = false;
    if let Some(fp) = &cfg.face_detect_model_path {
        progress(SrEvent::Stage {
            stage: "人脸检测".into(),
            pct: 0.14,
        });
        match crate::model_cache::get_or_load(fp) {
            Ok(fa) => {
                match crate::face::detect_faces(&mut fa.lock().unwrap(), &model_rgba) {
                    Ok(f) => {
                        progress(SrEvent::Log {
                            msg: if f.is_empty() {
                                "未检测到人脸，按普通超分处理".into()
                            } else {
                                format!("检测到 {} 张人脸", f.len())
                            },
                        });
                        faces = f;
                        face_detection_done = true;
                    }
                    Err(e) => progress(SrEvent::Log {
                        msg: format!("人脸检测失败，按无人脸继续：{}", e),
                    }),
                }
                // SCRFD 仅 3MB 但用完即放——常驻位（≤2）留给主/细节大模型
                crate::model_cache::release(fp);
            }
            Err(e) => progress(SrEvent::Log {
                msg: format!("人脸检测模型加载失败，按无人脸继续：{}", e),
            }),
        }
    }

    if cfg.face_detect_model_path.is_some() {
        clock.finish("人脸检测");
        if face_detection_done {
            steps.push(format!("人脸检测 {} 处", faces.len()));
        }
    }

    // ---- 主放大（OOM/推理异常 → Tile 减半重试一次，文档 §21.6 OOM 降级链）----
    let has_detail = detail_arc.is_some();
    let (lo, hi) = if has_detail {
        (0.15, 0.5)
    } else {
        (0.15, 0.82)
    };
    let mut try_tile = tile;
    let mut main_stats = TileStats::default();
    let main_up = loop {
        match upscale_tiled(
            &mut main_arc.lock().unwrap(),
            &main_in,
            &main_out_name,
            &model_rgba,
            miw,
            mih,
            try_tile,
            overlap.min(try_tile.saturating_sub(1)),
            scale,
            cancel.as_ref(),
            progress,
            lo,
            hi,
            None,
            None,
            &mut main_stats,
        ) {
            Ok(r) => break r,
            Err(e) => {
                if e == "已取消" {
                    return Err(e);
                }
                if try_tile > 256 {
                    try_tile /= 2;
                    progress(SrEvent::Log {
                        msg: format!(
                            "推理失败（疑似显存不足），Tile 降为 {} 重试：{}",
                            try_tile, e
                        ),
                    });
                    continue;
                }
                return Err(format!("主模型推理失败：{}", e));
            }
        }
    };

    clock.model("主模型", &main_stats);
    steps.push(format!("主模型放大 {} 倍", scale));

    // ---- 细节放大 + 双频段融合 ----
    if let Some(dump) = &mut dump {
        dump.record_rgb("02-main-up", &main_up, &alpha);
        clock.finish("诊断导出主模型");
    }
    let mut candidate_rejected_ratio = 0.0f32;
    let (mut fused, pipeline_desc): (Array3<f32>, &'static str) =
        if let (Some(da), Some((din, dout))) = (detail_arc.as_ref(), detail_names.as_ref()) {
            progress(SrEvent::Stage {
                stage: "细节放大".into(),
                pct: 0.52,
            });
            let edge_map = crate::enhance2::edge_density_map(&model_rgba);
            let mut detail_tile = try_tile;
            let detail_budget = if cfg
                .detail_model_path
                .as_deref()
                .unwrap_or_default()
                .to_ascii_lowercase()
                .contains("dat2")
            {
                Duration::from_secs(240)
            } else {
                Duration::from_secs(180)
            };
            let detail_deadline = Some(Instant::now() + detail_budget);
            clock.finish("细节区域分析");
            let mut detail_stats = TileStats::default();
            let detail_res = loop {
                match upscale_tiled(
                    &mut da.lock().unwrap(),
                    din,
                    dout,
                    &model_rgba,
                    miw,
                    mih,
                    detail_tile,
                    overlap.min(detail_tile.saturating_sub(1)),
                    scale,
                    cancel.as_ref(),
                    progress,
                    0.52,
                    0.78,
                    Some(&edge_map),
                    detail_deadline,
                    &mut detail_stats,
                ) {
                    Ok(r) => break Ok(r),
                    Err(e) if e == "已取消" => break Err(e),
                    Err(e) if e == DETAIL_TIMEOUT_MSG => break Err(e),
                    Err(e) if detail_tile > 256 => {
                        detail_tile /= 2;
                        progress(SrEvent::Log {
                            msg: format!("细节模型显存不足，Tile 降为 {} 重试：{}", detail_tile, e),
                        });
                    }
                    Err(e) => break Err(e),
                }
            };
            clock.model("细节模型", &detail_stats);
            match detail_res {
                Ok(detail_up) => {
                    progress(SrEvent::Stage {
                        stage: "融合(细节掩膜)".into(),
                        pct: 0.82,
                    });
                    let mut fused = main_up;
                    candidate_rejected_ratio = crate::enhance2::fuse_guarded_strips(
                        &mut fused,
                        &detail_up,
                        detail_weight,
                        &|weight, start| {
                            if faces.is_empty() {
                                return;
                            }
                            let local: Vec<_> = faces
                                .iter()
                                .map(|f| {
                                    let mut f = scale_face(f, scale);
                                    f.y1 -= start as f32;
                                    f.y2 -= start as f32;
                                    f
                                })
                                .collect();
                            let (h, w) = weight.dim();
                            let mask = crate::face::face_mask(w as u32, h as u32, &local, 24);
                            ndarray::Zip::from(weight)
                                .and(&mask)
                                .for_each(|w, &m| *w *= 1.0 - 0.4 * m);
                        },
                        &|f| {
                            progress(SrEvent::Progress {
                                pct: 0.84 + f * 0.07,
                            })
                        },
                    );
                    clock.finish("双模型融合");
                    steps.push("双模型细节融合".into());
                    if let Some(dump) = &mut dump {
                        dump.record_rgb("03-fused", &fused, &alpha);
                        clock.finish("诊断导出融合");
                    }
                    // 两个学习模型本身都带高频倾向，末端不再追加 USM；避免文字双边、皮肤砂纸和发丝假纹理。
                    progress(SrEvent::Progress { pct: 0.91 });
                    (fused, "主模型+细节模型(保守双频段融合+光晕抑制)")
                }
                Err(e) => {
                    if e == "已取消" {
                        return Err(e);
                    }
                    progress(SrEvent::Log {
                        msg: format!("细节放大失败，回退单模型：{}", e),
                    });
                    (main_up, "单模型直放大(细节失败回退)")
                }
            }
        } else {
            (main_up, "单模型直放大")
        };

    // 所有内容都限制已有硬边附近的过冲，不掺插值基线、不重画字形。
    protect_source_edges(&mut fused, &rgba, scale, 0.42);
    clock.finish("硬边防振铃");
    steps.push("硬边防振铃".into());
    if let Some(dump) = &mut dump {
        dump.record_rgb("04-edge-protected", &fused, &alpha);
        clock.finish("诊断导出硬边");
    }

    // ---- 人脸 ROI 增强（人像档；文档 §11 脸宽路由。在融合之后、转 RGBA 之前贴回）----
    let protected_faces =
        if !faces.is_empty() && matches!(cfg.face_restore.as_str(), "identity" | "faceup") {
            // identity：全部人脸回注原图结构；faceup：仅保护不适合 FaceUpDAT 的小脸。
            protect_face_identity(
                &mut fused,
                &model_rgba,
                &faces,
                scale,
                cfg.face_restore == "faceup",
            )
        } else {
            0
        };
    if protected_faces > 0 {
        clock.finish("人脸防振铃");
        steps.push(format!("人脸防振铃 {} 处", protected_faces));
    }
    let mut face_report: Option<String> = None;
    if !faces.is_empty() {
        match face_enhance(
            &mut fused,
            &model_rgba,
            &faces,
            scale,
            cfg,
            cancel.as_ref(),
            progress,
        ) {
            Ok((mut rep, enhanced)) => {
                if enhanced > 0 {
                    steps.push(format!("人脸增强 {} 处", enhanced));
                }
                if protected_faces > 0 {
                    rep.push_str(&format!("；{} 张已按原图邻域钳制五官过冲", protected_faces));
                }
                progress(SrEvent::Log { msg: rep.clone() });
                face_report = Some(rep);
            }
            Err(e) => {
                if e == "已取消" {
                    return Err(e);
                }
                progress(SrEvent::Log {
                    msg: format!("人脸增强失败，保留融合结果：{}", e),
                });
            }
        }
        clock.finish("人脸增强处理");
        if let Some(dump) = &mut dump {
            dump.record_rgb("05-faces", &fused, &alpha);
            clock.finish("诊断导出人脸");
        }
    }

    // 若已完成源图 FFDNet 结构保护去噪，跳过重复平坦区模糊以避免微纹理叠加平滑。
    if !ffdnet_applied {
        progress(SrEvent::Stage {
            stage: "平坦区去纹理".into(),
            pct: 0.912,
        });
        smooth_flat_areas(&mut fused, &rgba);
        clock.finish("平坦区去纹理");
        steps.push("平坦区去纹理".into());
    }
    if let Some(dump) = &mut dump {
        dump.record_rgb("05b-flat-smoothed", &fused, &alpha);
        clock.finish("诊断导出去纹理");
    }

    // 学习型分支结束后，平滑低频残差连续回投；不再按 4×4 块加常数。
    progress(SrEvent::Stage {
        stage: "保真一致性校验".into(),
        pct: 0.915,
    });
    let consistency_strength = match qa.content_type.as_str() {
        "poster" => 0.92,
        "illustration" => 0.82,
        _ => 0.68,
    };
    let fidelity = enforce_source_consistency(
        &mut fused,
        &rgba,
        scale,
        consistency_strength,
        candidate_rejected_ratio,
    );
    clock.finish("平滑残差校正");
    steps.push("平滑残差校正".into());
    if let Some(dump) = &mut dump {
        dump.record_rgb("06-consistency", &fused, &alpha);
        clock.finish("诊断导出残差");
    }

    // ---- → RGBA（8 位或 16 位，专业印刷档可选 16 位无损）----
    let out_w = miw * scale;
    let out_h = mih * scale;
    progress(SrEvent::Stage {
        stage: "合并".into(),
        pct: 0.92,
    });
    let use16 = cfg.bit_depth == 16 && !jpeg_out;
    if cfg.bit_depth == 16 && jpeg_out {
        progress(SrEvent::Log {
            msg: "JPEG 不支持 16 位，已按 8 位输出".into(),
        });
    }
    let (fw, fh) = match cfg.target_long_edge {
        Some(t) => target_dims(out_w, out_h, t),
        None => (out_w, out_h),
    };
    progress(SrEvent::Stage {
        stage: "精确缩放".into(),
        pct: 0.95,
    });
    let mut final_rgb = if (fw, fh) == (out_w, out_h) {
        fused
    } else {
        let resized = resize_array(fused.view(), fh as usize, fw as usize);
        drop(fused);
        resized
    };
    let retained_input_precision = input_precision.is_some();
    let exact_alpha = input_precision.and_then(|precision| {
        precision.restore_rgb(&mut final_rgb);
        precision.alpha
    });
    clock.finish("最终尺寸缩放");
    steps.push(if (fw, fh) == (out_w, out_h) {
        "整数尺寸直出".into()
    } else if fw <= out_w && fh <= out_h {
        format!("面积平均缩放至 {}×{}", fw, fh)
    } else {
        format!("钳制插值缩放至 {}×{}", fw, fh)
    });
    // Alpha 与 RGB 使用相同倍率路径，避免振铃造成透明轮廓白边；保持浮点到编码。
    let final_alpha = if has_transparency {
        let mut a = Array3::zeros((mih as usize, miw as usize, 1));
        let stride = miw as usize;
        for_rows(a.as_slice_mut().unwrap(), stride, |y, row| {
            let start = y * stride;
            if let Some(exact) = &exact_alpha {
                for (x, v) in row.iter_mut().enumerate() {
                    *v = f32::from(exact[start + x]) / 65535.0;
                }
            } else {
                for (x, v) in row.iter_mut().enumerate() {
                    *v = f32::from(alpha.as_raw()[start + x]) / 255.0;
                }
            }
        });
        let big = resize_array(a.view(), out_h as usize, out_w as usize);
        Some(if (fw, fh) == (out_w, out_h) {
            big
        } else {
            resize_array(big.view(), fh as usize, fw as usize)
        })
    } else {
        None
    };
    if has_transparency {
        clock.finish("Alpha 缩放");
        steps.push("保留透明通道".into());
    }
    progress(SrEvent::Stage {
        stage: "编码输出".into(),
        pct: 0.97,
    });
    let tmp = format!("{}.tmp", out_path);
    if use16 {
        let final16 = ImageBuffer::<Rgba<u16>, _>::from_raw(
            fw,
            fh,
            output_rgba(&final_rgb, final_alpha.as_ref(), 65535.0, |v| v as u16),
        )
        .unwrap();
        clock.finish("转换 RGBA");
        save_output(image::DynamicImage::ImageRgba16(final16), &tmp)?;
    } else {
        let mut final_image = ImageBuffer::<Rgba<u8>, _>::from_raw(
            fw,
            fh,
            output_rgba(&final_rgb, final_alpha.as_ref(), 255.0, |v| v as u8),
        )
        .unwrap();
        clock.finish("转换 RGBA");
        if ffdnet_applied {
            deband::apply(&mut final_image, true);
            clock.finish("平坦区防色带");
            steps.push("平坦区防色带".into());
        }
        save_output(image::DynamicImage::ImageRgba8(final_image), &tmp)?;
    }
    std::fs::rename(&tmp, out_path).map_err(|e| format!("移动输出文件失败：{}", e))?;
    clock.finish("编码输出");
    if let Some(dump) = &mut dump {
        dump.record_final(out_path);
        clock.finish("诊断导出最终图");
    }

    progress(SrEvent::Stage {
        stage: "完成".into(),
        pct: 1.0,
    });
    let mut final_pipeline = pipeline_desc.to_string();
    let flat_stage_desc = if ffdnet_applied {
        "结构保护去噪、硬边/人脸防振铃钳制、平滑残差一致性校正、平坦区防色带"
    } else {
        "硬边/人脸防振铃钳制、平坦区去纹理、平滑残差一致性校正"
    };
    final_pipeline.push_str(&format!("；模型输入为原图 {}×{}；整数 {}× 完成{}",
        iw, ih, scale, flat_stage_desc));
    final_pipeline.push_str(&format!(
        "；最终 {}×{}→{}×{}（{}）",
        out_w,
        out_h,
        fw,
        fh,
        if (fw, fh) == (out_w, out_h) {
            "整数尺寸直出"
        } else if fw <= out_w && fh <= out_h {
            "面积平均缩小"
        } else {
            "邻域钳制插值放大"
        }
    ));
    if use16 {
        final_pipeline.push_str("；16位输出容器（模型管线为8位源采样）");
        if retained_input_precision {
            final_pipeline.push_str("；已保留原稿的细微色阶或透明度");
        }
    }
    if encoding.icc.is_some() {
        final_pipeline.push_str("；已保留输入 ICC 色彩配置");
    } else if managed_png {
        final_pipeline.push_str("；已保留 PNG 原色彩标记");
    }
    final_pipeline.push_str(&format!(
        "；保真守卫 {:.0}分(缩回误差 {:.2}%→{:.2}%，修正像素 {:.0}%，候选拒绝 {:.0}%)",
        fidelity.score * 100.0,
        fidelity.source_mae_before * 100.0,
        fidelity.source_mae_after * 100.0,
        fidelity.corrected_block_ratio * 100.0,
        fidelity.candidate_rejected_ratio * 100.0,
    ));
    let fusion_used = pipeline_desc.contains("细节模型");
    let estimated_vram_mb = estimate_vram_mb(try_tile, fusion_used, model_path);
    Ok(EnhanceResult {
        out_path: out_path.to_string(),
        width: fw,
        height: fh,
        elapsed_ms: start.elapsed().as_millis() as u64,
        stage_timings: clock.timings,
        steps,
        model_input: [miw, mih],
        tiles: tiles_count(miw, mih, try_tile, overlap.min(try_tile.saturating_sub(1))),
        tile_size_used: try_tile,
        estimated_vram_mb,
        backend: "ONNX Runtime".into(),
        pipeline: final_pipeline,
        quality: Some(qa),
        fidelity: Some(fidelity),
        analysis_path,
        vector_guide_path,
        face_report,
    })
}

fn tiles_count(iw: u32, ih: u32, tile: u32, overlap: u32) -> u32 {
    (tile_starts(iw, tile, overlap).len() * tile_starts(ih, tile, overlap).len()) as u32
}

fn estimate_vram_mb(tile: u32, fusion: bool, model_path: &str) -> u32 {
    let is_span = model_path.to_ascii_lowercase().contains("span");
    let factor = if fusion {
        13.5
    } else if is_span {
        5.2
    } else {
        10.5
    };
    let resident = if fusion {
        420.0
    } else if is_span {
        120.0
    } else {
        260.0
    };
    (resident + (tile as f32 * tile as f32 * factor) / 1024.0).ceil() as u32
}

/// 固定形状 Tile 起点：尾块向前对齐到边界，不生成 64px 之类的动态小尾块。
/// DirectML 对固定输入形状能做更多预处理和图优化，也避免不同尾块形状反复准备内核。
fn tile_starts(len: u32, tile: u32, overlap: u32) -> Vec<u32> {
    if tile == 0 || tile >= len {
        return vec![0];
    }
    let step = tile.saturating_sub(overlap.min(tile - 1)).max(1);
    let tail = len - tile;
    let intervals = tail.div_ceil(step).max(1);
    let mut out = Vec::with_capacity((intervals + 1) as usize);
    // 固定块数量下均匀铺满首尾，避免“倒数第二块 + 贴尾块”出现接近整块的重复区；
    // 既不复制大段边缘像素，也不增加 Tile 数量，是质量与吞吐的稳定折中。
    for i in 0..=intervals {
        out.push(((tail as u64 * i as u64 + intervals as u64 / 2) / intervals as u64) as u32);
    }
    out
}

/// 读取缓存 Session 的输入/输出节点名（锁内快速拷贝，不持锁推理）
fn session_names(s: &SharedSession) -> (String, String) {
    let g = s.lock().unwrap();
    (
        g.inputs()[0].name().to_string(),
        g.outputs()[0].name().to_string(),
    )
}

/// f32 RGB(0..1) + alpha 平面 → RgbaImage（DeJPG 等 1x 预处理回写用，透明度不动）
fn output_rgba<T: Send + Default + Clone>(
    rgb: &Array3<f32>,
    alpha: Option<&Array3<f32>>,
    maximum: f32,
    convert: impl Fn(f32) -> T + Sync,
) -> Vec<T> {
    let (h, w, _) = rgb.dim();
    let rgb = rgb.as_slice().unwrap();
    let alpha = alpha.map(|a| a.as_slice().unwrap());
    let mut out = vec![T::default(); h * w * 4];
    for_rows(&mut out, w * 4, |y, row| {
        for x in 0..w {
            for c in 0..3 {
                row[x * 4 + c] =
                    convert((rgb[(y * w + x) * 3 + c].clamp(0.0, 1.0) * maximum).round());
            }
            row[x * 4 + 3] =
                convert((alpha.map_or(1.0, |a| a[y * w + x]).clamp(0.0, 1.0) * maximum).round());
        }
    });
    out
}

fn array3_to_rgba(rgb: &Array3<f32>, alpha: &ImageBuffer<Luma<u8>, Vec<u8>>) -> RgbaImage {
    let (h, w, _) = rgb.dim();
    let standard = rgb.as_standard_layout();
    let rgb = standard.as_slice().unwrap();
    let alpha = alpha.as_raw();
    let mut bytes = vec![0u8; w * h * 4];
    for_rows(&mut bytes, w * 4, |y, row| {
        for x in 0..w {
            for c in 0..3 {
                row[x * 4 + c] = (rgb[(y * w + x) * 3 + c].clamp(0.0, 1.0) * 255.0) as u8;
            }
            row[x * 4 + 3] = alpha[y * w + x];
        }
    });
    ImageBuffer::from_raw(w as u32, h as u32, bytes).unwrap()
}

/* ---------------- 人脸分支（人像档，文档 §11） ---------------- */

/// 输入空间人脸框 → 输出空间（×scale）
fn scale_face(f: &crate::face::FaceBox, scale: u32) -> crate::face::FaceBox {
    let s = scale as f32;
    crate::face::FaceBox {
        x1: f.x1 * s,
        y1: f.y1 * s,
        x2: f.x2 * s,
        y2: f.y2 * s,
        score: f.score,
    }
}

/// 把 ROI 结果重采样到目标尺寸（scale≠4 或生成式模型固定 512² 输出时对齐用）
fn fit_array3(a: &Array3<f32>, tw: u32, th: u32) -> Array3<f32> {
    let (h, w, _) = a.dim();
    if w == tw as usize && h == th as usize {
        return a.clone();
    }
    resize_array(a.view(), th as usize, tw as usize)
}

/// 硬边附近只钳制原图 3×3 邻域范围；不混入插值基线。
fn protect_source_edges(fused: &mut Array3<f32>, input: &RgbaImage, scale: u32, amount: f32) {
    let (h, w, _) = fused.dim();
    if amount <= 0.0
        || w != input.width() as usize * scale as usize
        || h != input.height() as usize * scale as usize
    {
        return;
    }
    crate::enhance2::clamp_source_edges(fused, input);
}

/// 人脸原貌保护也采用源邻域钳制，避免插值基线冲淡五官。
fn protect_face_identity(
    fused: &mut Array3<f32>,
    input: &RgbaImage,
    faces: &[crate::face::FaceBox],
    scale: u32,
    tiny_only: bool,
) -> usize {
    let (h, w, _) = fused.dim();
    let selected: Vec<_> = faces
        .iter()
        .filter(|f| !tiny_only || f.w() < 128.0)
        .collect();
    for face in &selected {
        // 只为 ROI 分配掩膜，不分配整幅高清人脸权重图。
        let f = scale_face(face, scale);
        let x1 = (f.x1 - f.w() * 0.2 - 24.0).max(0.0) as usize;
        let y1 = (f.y1 - f.h() * 0.3 - 24.0).max(0.0) as usize;
        let x2 = ((f.x2 + f.w() * 0.2 + 24.0).ceil() as usize).min(w);
        let y2 = ((f.y2 + f.h() * 0.3 + 24.0).ceil() as usize).min(h);
        if x1 >= x2 || y1 >= y2 {
            continue;
        }
        let local = crate::face::FaceBox {
            x1: f.x1 - x1 as f32,
            y1: f.y1 - y1 as f32,
            x2: f.x2 - x1 as f32,
            y2: f.y2 - y1 as f32,
            score: f.score,
        };
        let mask = crate::face::face_mask((x2 - x1) as u32, (y2 - y1) as u32, &[local], 24);
        let mask = mask.as_slice().unwrap();
        for_rows(
            &mut fused.as_slice_mut().unwrap()[y1 * w * 3..y2 * w * 3],
            w * 3,
            |ry, row| {
                let y = y1 + ry;
                for x in x1..x2 {
                    if mask[(y - y1) * (x2 - x1) + x - x1] <= 0.0 {
                        continue;
                    }
                    let (low, high) = source_bounds(input, y / scale as usize, x / scale as usize);
                    for c in 0..3 {
                        row[x * 3 + c] = row[x * 3 + c]
                            .clamp(low[c] - EDGE_MARGIN, high[c] + EDGE_MARGIN)
                            .clamp(0.0, 1.0);
                    }
                }
            },
        );
    }
    selected.len()
}

/// 人脸 ROI 增强主流程：按输入空间脸宽路由（文档 §11）
/// >256px 大脸：主超分已足够；128–256px：FaceUpDAT ROI 4x 贴回；<128px 小脸：生成式修复（可选模型在时）或警告
fn face_enhance(
    fused: &mut Array3<f32>,
    input: &RgbaImage,
    faces: &[crate::face::FaceBox],
    scale: u32,
    cfg: &EnhanceConfig,
    cancel: &AtomicBool,
    progress: &dyn Fn(SrEvent),
) -> SResult<(String, u32)> {
    let mut roi_n = 0u32;
    let mut gen_n = 0u32;
    let mut big_n = 0u32;
    let mut tiny_n = 0u32;
    for (i, f) in faces.iter().enumerate() {
        if cancel.load(Ordering::SeqCst) {
            return Err("已取消".into());
        }
        progress(SrEvent::Stage {
            stage: format!("人脸增强 {}/{}", i + 1, faces.len()),
            pct: 0.91,
        });
        let fw = f.w();
        if fw > 256.0 {
            big_n += 1;
            continue;
        }
        if fw >= 128.0 {
            match &cfg.face_upscale_model_path {
                Some(p) => match face_up_roi(fused, input, f, scale, p) {
                    Ok(()) => roi_n += 1,
                    Err(e) => progress(SrEvent::Log {
                        msg: format!(
                            "第 {} 张人脸 FaceUpDAT 增强失败，保留超分结果：{}",
                            i + 1,
                            e
                        ),
                    }),
                },
                None => progress(SrEvent::Log {
                    msg: "FaceUpDAT 未下载，中等人脸保持主超分结果".into(),
                }),
            }
        } else {
            tiny_n += 1;
            if matches!(cfg.face_restore.as_str(), "gfpgan" | "codeformer") {
                match &cfg.face_restore_model_path {
                    Some(p) => match face_restore_roi(fused, input, f, scale, p) {
                        Ok(()) => gen_n += 1,
                        Err(e) => progress(SrEvent::Log {
                            msg: format!("第 {} 张小脸生成式修复失败，保留超分结果：{}", i + 1, e),
                        }),
                    },
                    None => progress(SrEvent::Log {
                        msg: format!(
                            "{} 模型未下载（设置→本地模型里可下），小脸保持超分结果",
                            cfg.face_restore
                        ),
                    }),
                }
            }
        }
    }
    let mut parts = vec![format!("人脸 {} 张", faces.len())];
    if big_n > 0 {
        parts.push(format!("{} 张大脸随主超分", big_n));
    }
    if roi_n > 0 {
        parts.push(format!("{} 张经 FaceUpDAT 增强", roi_n));
    }
    if gen_n > 0 {
        parts.push(format!("{} 张经 {} 生成式修复", gen_n, cfg.face_restore));
    }
    let tiny_unfixed = tiny_n.saturating_sub(gen_n);
    if tiny_unfixed > 0 && matches!(cfg.face_restore.as_str(), "gfpgan" | "codeformer") {
        parts.push(format!(
            "⚠ {} 张脸过小(<128px)未修复，可在面板开「人脸修复」",
            tiny_unfixed
        ));
    }
    Ok((parts.join("；"), roi_n + gen_n))
}

/// FaceUpDAT ROI：裁脸（1.4x context）→ 4x 增强 → 羽化贴回融合图（输出空间）
fn face_up_roi(
    fused: &mut Array3<f32>,
    input: &RgbaImage,
    f: &crate::face::FaceBox,
    scale: u32,
    model_path: &str,
) -> SResult<()> {
    let (iw, ih) = (input.width(), input.height());
    let (x1, y1, x2, y2) = crate::face::expand_box(f, 1.4, iw, ih);
    let (cw, ch) = (x2 - x1, y2 - y1);
    let crop = imageops::crop_imm(input, x1, y1, cw, ch).to_image();
    let arc = crate::model_cache::get_or_load(model_path)?;
    let (in_n, out_n) = session_names(&arc);
    let out = run_tile(
        &mut arc.lock().unwrap(),
        &in_n,
        &out_n,
        &crate::face::rgba_to_array3(&crop),
    )?;
    let fitted = fit_array3(&out, cw * scale, ch * scale);
    crate::face::paste_feathered(fused, &fitted, x1 * scale, y1 * scale, 16);
    Ok(())
}

/// 生成式人脸修复（GFPGAN / CodeFormer）：裁脸 → 512² [-1,1] → 推理 → 羽化贴回。
/// CodeFormer 的第二输入是 fidelity 权重 w=0.7，按输入个数探测（f32 / f64 标量逐个试）。
fn face_restore_roi(
    fused: &mut Array3<f32>,
    input: &RgbaImage,
    f: &crate::face::FaceBox,
    scale: u32,
    model_path: &str,
) -> SResult<()> {
    const GS: u32 = 512;
    let (iw, ih) = (input.width(), input.height());
    let (x1, y1, x2, y2) = crate::face::expand_box(f, 1.4, iw, ih);
    let (cw, ch) = (x2 - x1, y2 - y1);
    let crop = imageops::crop_imm(input, x1, y1, cw, ch).to_image();
    let sq = resize_rgba(&crop, GS, GS);
    // NCHW RGB [-1,1]
    let mut t: Array4<f32> = Array4::zeros((1, 3, GS as usize, GS as usize));
    for y in 0..GS {
        for x in 0..GS {
            let p = sq.get_pixel(x, y);
            for c in 0..3 {
                t[[0, c, y as usize, x as usize]] = p.0[c] as f32 / 127.5 - 1.0;
            }
        }
    }
    let arc = crate::model_cache::get_or_load(model_path)?;
    let (in_names, out_name) = {
        let g = arc.lock().unwrap();
        (
            g.inputs()
                .iter()
                .map(|i| i.name().to_string())
                .collect::<Vec<_>>(),
            g.outputs()[0].name().to_string(),
        )
    };
    let out: Array4<f32> = {
        let mut g = arc.lock().unwrap();
        // 每次尝试都在同一语句内提取成拥有所有权的 Array4，释放对 Session 的借用（否则 Err 分支无法二次推理）
        let extract = |outputs: &ort::session::SessionOutputs<'_>| -> SResult<Array4<f32>> {
            Ok(outputs[out_name.as_str()]
                .try_extract_array::<f32>()
                .map_err(es)?
                .into_dimensionality::<Ix4>()
                .map_err(es)?
                .to_owned())
        };
        if in_names.len() >= 2 {
            let w32 = ndarray::arr1(&[0.7f32]);
            let first: SResult<Array4<f32>> = g
                .run(ort::inputs![
                    in_names[0].clone() => TensorRef::from_array_view(&t).map_err(es)?,
                    in_names[1].clone() => TensorRef::from_array_view(&w32).map_err(es)?
                ])
                .map_err(es)
                .and_then(|o| extract(&o));
            match first {
                Ok(a) => a,
                Err(_) => {
                    let w64 = ndarray::arr1(&[0.7f64]);
                    let outputs = g
                        .run(ort::inputs![
                            in_names[0].clone() => TensorRef::from_array_view(&t).map_err(es)?,
                            in_names[1].clone() => TensorRef::from_array_view(&w64).map_err(es)?
                        ])
                        .map_err(|e| format!("生成式人脸修复推理失败：{}", e))?;
                    extract(&outputs)?
                }
            }
        } else {
            let outputs = g
                .run(ort::inputs![in_names[0].clone() => TensorRef::from_array_view(&t).map_err(es)?])
                .map_err(|e| format!("生成式人脸修复推理失败：{}", e))?;
            extract(&outputs)?
        }
    };
    // 可选模型（各 ~350MB）用完即放，不挤常驻位（文档 §21.5）
    crate::model_cache::release(model_path);
    let (_, _, oh, ow) = out.dim();
    let mut arr = Array3::<f32>::zeros((oh, ow, 3));
    for c in 0..3 {
        for y in 0..oh {
            for x in 0..ow {
                // [-1,1] → [0,1]
                arr[(y, x, c)] = ((out[[0, c, y, x]] + 1.0) / 2.0).clamp(0., 1.);
            }
        }
    }
    let fitted = fit_array3(&arr, cw * scale, ch * scale);
    crate::face::paste_feathered(fused, &fitted, x1 * scale, y1 * scale, 16);
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn upscale_tiled(
    session: &mut Session,
    in_name: &str,
    out_name: &str,
    rgba: &RgbaImage,
    iw: u32,
    ih: u32,
    tile: u32,
    overlap: u32,
    scale: u32,
    cancel: &AtomicBool,
    progress: &dyn Fn(SrEvent),
    pct_lo: f32,
    pct_hi: f32,
    skip_mask: Option<&Array2<f32>>,
    deadline: Option<Instant>,
    stats: &mut TileStats,
) -> SResult<Array3<f32>> {
    let out_w = iw * scale;
    let out_h = ih * scale;
    let mut acc: Array3<f32> = Array3::zeros((out_h as usize, out_w as usize, 3));
    let mut wsum: Array2<f32> = Array2::zeros((out_h as usize, out_w as usize));
    let xs = tile_starts(iw, tile, overlap);
    let ys = tile_starts(ih, tile, overlap);
    // 同一次任务所有边缘块也使用同一模型输入形状；越界部分复制最外像素填充，输出写回时再裁掉。
    let model_tw = tile.min(iw).max(1);
    let model_th = tile.min(ih).max(1);
    let total = (xs.len() * ys.len()) as u32;
    let mut done = 0u32;
    for &ty in &ys {
        for &tx in &xs {
            if cancel.load(Ordering::SeqCst) {
                return Err("已取消".into());
            }
            if deadline_expired(deadline) {
                return Err(DETAIL_TIMEOUT_MSG.into());
            }
            let tw = model_tw.min(iw - tx);
            let th = model_th.min(ih - ty);
            // ROI（文档 §21.4）：细节模型跳过平坦 tile，不往色块灌纹理
            if let Some(mask) = skip_mask {
                let (mh, mw) = mask.dim();
                let mut sum = 0.0f32;
                let mut n = 0.0f32;
                for yy in ty..ty + th {
                    for xx in tx..tx + tw {
                        if (yy as usize) < mh && (xx as usize) < mw {
                            sum += mask[[yy as usize, xx as usize]];
                            n += 1.0;
                        }
                    }
                }
                if n > 0.0 && sum / n < 0.06 {
                    done += 1;
                    let pct = pct_lo + (pct_hi - pct_lo) * (done as f32) / (total as f32);
                    progress(SrEvent::Progress { pct });
                    continue;
                }
            }
            let rgb = crop_rgb_padded(rgba, tx, ty, model_tw, model_th);
            let inference_start = Instant::now();
            let result = run_tile(session, in_name, out_name, &rgb);
            stats.tiles += 1;
            stats.inference += inference_start.elapsed();
            let out = result?;
            place_tile(
                &mut acc,
                &mut wsum,
                &out,
                tx * scale,
                ty * scale,
                out_w,
                out_h,
                overlap * scale,
            );
            done += 1;
            let pct = pct_lo + (pct_hi - pct_lo) * (done as f32) / (total as f32);
            progress(SrEvent::Progress { pct });
        }
    }
    // 每个像素的块累加顺序不变，只并行最终归一化。
    let weights = wsum.as_slice().unwrap();
    for_rows(acc.as_slice_mut().unwrap(), out_w as usize * 3, |y, row| {
        for x in 0..out_w as usize {
            let w = weights[y * out_w as usize + x];
            for c in 0..3 {
                row[x * 3 + c] = if w > 0.0 {
                    (row[x * 3 + c] / w).clamp(0.0, 1.0)
                } else {
                    0.0
                };
            }
        }
    });
    Ok(acc)
}

fn crop_rgb_padded(rgba: &RgbaImage, tx: u32, ty: u32, tw: u32, th: u32) -> Array3<f32> {
    let (iw, ih) = rgba.dimensions();
    let mut a = Array3::zeros((th as usize, tw as usize, 3));
    for_rows(a.as_slice_mut().unwrap(), tw as usize * 3, |y, row| {
        let sy = (ty + y as u32).min(ih.saturating_sub(1)) as usize;
        for x in 0..tw as usize {
            let sx = (tx + x as u32).min(iw.saturating_sub(1)) as usize;
            for c in 0..3 {
                row[x * 3 + c] = rgba.as_raw()[(sy * iw as usize + sx) * 4 + c] as f32 / 255.0;
            }
        }
    });
    a
}

fn run_tile(
    session: &mut Session,
    in_name: &str,
    out_name: &str,
    rgb: &Array3<f32>,
) -> SResult<Array3<f32>> {
    let (h, w, _) = rgb.dim();
    let mut input: Array4<f32> = Array4::zeros((1, 3, h, w));
    let rgb = rgb.as_slice().unwrap();
    for_rows(input.as_slice_mut().unwrap(), w, |cy, row| {
        let (c, y) = (cy / h, cy % h);
        for x in 0..w {
            row[x] = rgb[(y * w + x) * 3 + c];
        }
    });
    let outputs = session
        .run(ort::inputs![in_name.to_string() => TensorRef::from_array_view(&input).map_err(es)?])
        .map_err(es)?;
    let out: Array4<f32> = outputs[out_name]
        .try_extract_array::<f32>()
        .map_err(es)?
        .into_dimensionality::<Ix4>()
        .map_err(es)?
        .to_owned();
    let (_, _, h2, w2) = out.dim();
    let mut rgb_out = Array3::<f32>::zeros((h2, w2, 3));
    let out = out.as_slice().unwrap();
    for_rows(rgb_out.as_slice_mut().unwrap(), w2 * 3, |y, row| {
        for x in 0..w2 {
            for c in 0..3 {
                row[x * 3 + c] = out[(c * h2 + y) * w2 + x];
            }
        }
    });
    Ok(rgb_out)
}

fn place_tile(
    acc: &mut Array3<f32>,
    wsum: &mut Array2<f32>,
    tile_out: &Array3<f32>,
    ox: u32,
    oy: u32,
    out_w: u32,
    out_h: u32,
    overlap_out: u32,
) {
    let (th, tw, _) = tile_out.dim();
    let th = th as u32;
    let tw = tw as u32;
    let ox1 = (ox + tw).min(out_w);
    let oy1 = (oy + th).min(out_h);
    let wx: Vec<f32> = (0..tw)
        .map(|lx| {
            let mut w = 1.0;
            if ox > 0 && lx < overlap_out {
                w *= (lx as f32 + 1.0) / overlap_out as f32;
            }
            if ox1 < out_w {
                let dr = tw - 1 - lx;
                if dr < overlap_out {
                    w *= (dr as f32 + 1.0) / overlap_out as f32;
                }
            }
            w
        })
        .collect();
    let wy: Vec<f32> = (0..th)
        .map(|ly| {
            let mut w = 1.0;
            if oy > 0 && ly < overlap_out {
                w *= (ly as f32 + 1.0) / overlap_out as f32;
            }
            if oy1 < out_h {
                let dr = th - 1 - ly;
                if dr < overlap_out {
                    w *= (dr as f32 + 1.0) / overlap_out as f32;
                }
            }
            w
        })
        .collect();
    let stride = out_w as usize;
    let rows = (th.min(out_h.saturating_sub(oy))) as usize;
    let cols = (tw.min(out_w.saturating_sub(ox))) as usize;
    if rows == 0 || cols == 0 {
        return;
    }
    let tile_out = tile_out.as_slice().unwrap();
    for_rows(
        &mut acc.as_slice_mut().unwrap()
            [oy as usize * stride * 3..(oy as usize + rows) * stride * 3],
        stride * 3,
        |ly, row| {
            for lx in 0..cols {
                let w = wx[lx] * wy[ly];
                for c in 0..3 {
                    row[(ox as usize + lx) * 3 + c] +=
                        tile_out[(ly * tw as usize + lx) * 3 + c] * w;
                }
            }
        },
    );
    for_rows(
        &mut wsum.as_slice_mut().unwrap()[oy as usize * stride..(oy as usize + rows) * stride],
        stride,
        |ly, row| {
            for lx in 0..cols {
                row[ox as usize + lx] += wx[lx] * wy[ly];
            }
        },
    );
}

/* ---------------- 单测 ---------------- */
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn png_color_roundtrip_keeps_source_gamma_samples_and_alpha() {
        let mut bytes = Vec::new();
        let samples = [67u16, 950, 16021, 0, 12101, 5280, 38751, 31220];
        {
            let mut encoder = png::Encoder::new(&mut bytes, 2, 1);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Sixteen);
            encoder.set_source_gamma(png::ScaledFloat::from_scaled(100000));
            let mut writer = encoder.write_header().unwrap();
            writer.write_image_data(&samples.iter().flat_map(|s| s.to_be_bytes()).collect::<Vec<_>>()).unwrap();
            writer.finish().unwrap();
        }
        let (src, color) = decode_sr_input(&bytes).unwrap();
        assert!(color.needs_png_color_encoding());
        let mut out = Vec::new();
        color.encode16(&mut out, &src.into_rgba16()).unwrap();
        let (decoded, roundtrip) = decode_sr_input(&out).unwrap();
        assert_eq!(roundtrip, color);
        assert_eq!(decoded.into_rgba16().as_raw(), &samples);
    }

    #[test]
    fn bigtiff_preserves_sixteen_bit_channels_and_icc() {
        use tiff::encoder::{colortype::RGB16, TiffEncoder};
        let mut file = Cursor::new(Vec::new());
        let samples = [12001, 32002, 45403, 30004, 27005, 53006];
        let profile = b"momo-test-profile";
        let mut encoder = TiffEncoder::new_big(&mut file).unwrap();
        let mut page = encoder.new_image::<RGB16>(2, 1).unwrap();
        page.encoder().write_tag(tiff::tags::Tag::IccProfile, &profile[..]).unwrap();
        page.write_data(&samples).unwrap();
        let (decoded, icc) = decode_sr_input(file.get_ref()).unwrap();
        assert_eq!(decoded.into_rgb16().as_raw(), &samples);
        assert_eq!(icc.icc.as_deref(), Some(&profile[..]));
        assert!(decode_sr_input(b"II+\0\x08\0\0\0").is_err());
    }

    #[test]
    fn p14_source_edges_clamp_model_overshoot() {
        let src = ImageBuffer::from_fn(12, 8, |x, _| Rgba([if x < 6 { 40 } else { 190 }; 4]));
        let mut out = Array3::from_elem((32, 48, 3), 1.2);
        protect_source_edges(&mut out, &src, 4, 0.42);
        assert!(
            out[(16, 23, 0)] <= 192.0 / 255.0 + 1e-6,
            "硬边只允许原图邻域最大值加 2/255 余量，得 {}",
            out[(16, 23, 0)]
        );
    }

    #[test]
    fn p14_resample_only_area_alpha_and_sixteen_bit() {
        let src: RgbaImage = ImageBuffer::from_fn(3, 1, |x, _| {
            Rgba([
                if x == 1 { 180 } else { 0 },
                90,
                120,
                if x == 1 { 255 } else { 0 },
            ])
        });
        let mut buf = Cursor::new(Vec::new());
        src.write_to(&mut buf, image::ImageFormat::Png).unwrap();
        for bit_depth in [8, 16] {
            let cfg = EnhanceConfig {
                scale: 4,
                tile_size: 64,
                tile_overlap: 16,
                target_long_edge: Some(2),
                detail_model_path: None,
                detail_weight: 0.0,
                dejpeg: "off".into(),
                dejpeg_model_path: None,
                bit_depth,
                face_detect_model_path: None,
                face_upscale_model_path: None,
                face_restore: "identity".into(),
                face_restore_model_path: None,
                output_format: "png".into(),
                output_dpi: Some(72),
                emit_assets: false,
            };
            let out = format!("{}/p14-area-{bit_depth}.png", env!("OUT_DIR"));
            let result = run_core(
                &format!("p14-area-{bit_depth}"),
                buf.get_ref(),
                &out,
                "missing-model-must-not-load",
                &cfg,
                &|_| {},
            )
            .unwrap();
            assert_eq!((result.width, result.height), (2, 1));
            assert_eq!(result.tiles, 0);
            let json = serde_json::to_value(&result).unwrap();
            assert_eq!(json["modelInput"], serde_json::json!([0, 0]));
            assert!(json["stageTimings"]
                .as_array()
                .is_some_and(|v| !v.is_empty()));
            assert!(json["steps"].as_array().is_some_and(|v| !v.is_empty()));
            let image = image::open(out).unwrap();
            if bit_depth == 16 {
                assert_eq!(image.color(), image::ColorType::Rgba16);
                let p = image.to_rgba16();
                assert_eq!(p.get_pixel(0, 0)[3], 21845);
                assert_eq!(p.get_pixel(1, 0)[3], 21845);
            } else {
                let p = image.to_rgba8();
                assert_eq!(p.get_pixel(0, 0)[0], 60);
                assert_eq!(p.get_pixel(1, 0)[0], 60);
                assert_eq!(p.get_pixel(0, 0)[3], 85);
                assert_eq!(p.get_pixel(1, 0)[3], 85);
            }
        }
    }

    #[test]
    fn p14_working_set_checks_full_integer_intermediate() {
        let mut cfg: EnhanceConfig = serde_json::from_value(serde_json::json!({
            "scale":4,"tileSize":384,"tileOverlap":32,"targetLongEdge":8193,
            "detailWeight":0.0,"outputFormat":"png","emitAssets":false
        }))
        .unwrap();
        assert!(
            validate_working_set(8192, 8192, &cfg).is_err(),
            "完整 4× 工作集超 24GB 必须拒绝"
        );
        cfg.target_long_edge = Some(1024);
        assert!(
            validate_working_set(8192, 8192, &cfg).is_ok(),
            "只缩小不分配 4× 工作集"
        );
        cfg.target_long_edge = Some(20000);
        assert!(
            validate_working_set(1024, 1024, &cfg).is_err(),
            "最终像素数上限不得放宽"
        );
    }

    fn model(p: &str) -> String {
        test_cpu_environment();
        format!("{}/../models/sr/{}", env!("CARGO_MANIFEST_DIR"), p)
    }
    fn main_model() -> String {
        model("4xLocalSRPhoto_PULSE-64x8.onnx")
    }
    fn detail_model() -> String {
        model("4xLocalSRPhoto_PULSE-64x8.onnx")
    }
    fn production_detail_model() -> String {
        model("4xLocalSRPhoto_PULSE-64x8.onnx")
    }

    fn synthetic_png(w: u32, h: u32) -> Vec<u8> {
        let mut img: RgbaImage = ImageBuffer::new(w, h);
        for y in 0..h {
            for x in 0..w {
                let r = ((x as f32 / w as f32) * 255.0) as u8;
                let g = ((y as f32 / h as f32) * 255.0) as u8;
                let b = (((x + y) as f32 / (w + h) as f32) * 255.0) as u8;
                img.put_pixel(x, y, Rgba([r, g, b, 255]));
            }
        }
        let mut buf = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut buf, image::ImageFormat::Png)
            .unwrap();
        buf.into_inner()
    }

    #[test]
    fn detail_deadline_and_failed_output_cleanup_work() {
        assert!(deadline_expired(Some(
            Instant::now() - Duration::from_millis(1)
        )));
        assert!(!deadline_expired(Some(
            Instant::now() + Duration::from_secs(30)
        )));
        assert!(!deadline_expired(None));

        let out = format!("{}/cleanup-probe.png", env!("OUT_DIR"));
        let sidecars = [
            format!("{}.tmp", out),
            format!("{}.guide.png.tmp.png", out),
            format!("{}.analysis.json", out),
            format!("{}.guide.png", out),
            format!("{}.guide.json", out),
            format!("{}.mask.flat.png", out),
            format!("{}.mask.edge.png", out),
        ];
        for path in &sidecars {
            std::fs::write(path, b"probe").unwrap();
        }

        cleanup_failed_outputs(&out);
        assert!(sidecars
            .iter()
            .all(|path| !std::path::Path::new(path).exists()));
    }

    fn decode_base64_fixture(encoded: &str) -> Vec<u8> {
        let mut out = Vec::with_capacity(encoded.len() * 3 / 4);
        let mut bits = 0u32;
        let mut count = 0u32;
        for ch in encoded.bytes() {
            let value = match ch {
                b'A'..=b'Z' => ch - b'A',
                b'a'..=b'z' => ch - b'a' + 26,
                b'0'..=b'9' => ch - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' => break,
                _ if ch.is_ascii_whitespace() => continue,
                _ => panic!("真实样本不是有效的 Base64 data URL"),
            } as u32;
            bits = (bits << 6) | value;
            count += 6;
            if count >= 8 {
                count -= 8;
                out.push((bits >> count) as u8);
                bits &= (1u32 << count).saturating_sub(1);
            }
        }
        out
    }

    fn read_real_fixture(path: &str) -> Vec<u8> {
        let raw = std::fs::read(path).expect("无法读取 MOMO_SR_SAMPLE");
        if raw.starts_with(b"data:") {
            let text = std::str::from_utf8(&raw).expect("data URL 必须是 UTF-8");
            let (_, encoded) = text.split_once(',').expect("data URL 缺少逗号");
            decode_base64_fixture(encoded)
        } else {
            raw
        }
    }

    #[test]
    fn parallel_rgba_and_alpha_preserve_original_quantization() {
        let rgb = Array3::from_shape_fn((149, 197, 3), |(y, x, c)| {
            ((y * 71 + x * 23 + c) % 4093) as f32 / 4000.0 - 0.01
        });
        let alpha =
            Array3::from_shape_fn((149, 197, 1), |(y, x, _)| ((y + x) % 256) as f32 / 255.0);
        for a in [None, Some(&alpha)] {
            let bytes = output_rgba(&rgb, a, 255.0, |v| v as u8);
            let words = output_rgba(&rgb, a, 65535.0, |v| v as u16);
            let serial = crate::enhance2::serial_rows(|| output_rgba(&rgb, a, 255.0, |v| v as u8));
            assert_eq!(bytes, serial);
            for y in 0..149 {
                for x in 0..197 {
                    for c in 0..4 {
                        let value = if c == 3 {
                            a.map_or(1.0, |a| a[(y, x, 0)])
                        } else {
                            rgb[(y, x, c)]
                        };
                        let i = (y * 197 + x) * 4 + c;
                        assert_eq!(bytes[i], (value.clamp(0.0, 1.0) * 255.0).round() as u8);
                        assert_eq!(words[i], (value.clamp(0.0, 1.0) * 65535.0).round() as u16);
                    }
                }
            }
        }
        let a = ImageBuffer::from_fn(197, 149, |x, y| Luma([((x + y) % 256) as u8]));
        let converted = array3_to_rgba(&rgb, &a);
        for (x, y, p) in converted.enumerate_pixels() {
            for c in 0..3 {
                assert_eq!(
                    p[c],
                    (rgb[(y as usize, x as usize, c)].clamp(0.0, 1.0) * 255.0) as u8
                );
            }
            assert_eq!(p[3], a.get_pixel(x, y)[0]);
        }
    }

    #[test]
    fn parallel_face_pixels_match_serial() {
        let source = ImageBuffer::from_fn(197, 149, |x, y| {
            Rgba([((x * 7) % 256) as u8, ((y * 9) % 256) as u8, 111, 255])
        });
        let rgb = crate::face::rgba_to_array3(&source);
        let serial = crate::enhance2::serial_rows(|| crate::face::rgba_to_array3(&source));
        assert_eq!(rgb, serial);
        let faces = vec![
            crate::face::FaceBox {
                x1: 10.0,
                y1: 10.0,
                x2: 140.0,
                y2: 120.0,
                score: 0.9,
            },
            crate::face::FaceBox {
                x1: 70.0,
                y1: 40.0,
                x2: 190.0,
                y2: 145.0,
                score: 0.8,
            },
            crate::face::FaceBox {
                x1: 5.0,
                y1: 1000.0,
                x2: 30.0,
                y2: 1100.0,
                score: 0.7,
            },
        ];
        let mask = crate::face::face_mask(197, 149, &faces, 24);
        let serial = crate::enhance2::serial_rows(|| crate::face::face_mask(197, 149, &faces, 24));
        assert_eq!(mask, serial);
        let mut parallel = rgb.clone();
        let mut serial = rgb.clone();
        crate::face::paste_feathered(&mut parallel, &rgb, 13, 17, 24);
        crate::enhance2::serial_rows(|| {
            crate::face::paste_feathered(&mut serial, &rgb, 13, 17, 24)
        });
        assert_eq!(parallel, serial);
        protect_face_identity(&mut parallel, &source, &faces[..2], 1, false);
        crate::enhance2::serial_rows(|| {
            protect_face_identity(&mut serial, &source, &faces[..2], 1, false)
        });
        assert_eq!(parallel, serial);
    }

    #[test]
    fn single_model_runs_twice() {
        let bytes = synthetic_png(96, 64);
        assert!(std::path::Path::new(&detail_model()).exists(), "模型缺失");
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let r1 = run_core(
            "t1",
            &bytes,
            &format!("{}/s1.png", env!("OUT_DIR")),
            &detail_model(),
            &cfg,
            &|_| {},
        )
        .unwrap();
        let r2 = run_core(
            "t2",
            &bytes,
            &format!("{}/s2.png", env!("OUT_DIR")),
            &detail_model(),
            &cfg,
            &|_| {},
        )
        .unwrap();
        assert_eq!((r1.width, r1.height), (384, 256));
        assert_eq!(r1.model_input, [96, 64]);
        assert!(r1
            .stage_timings
            .iter()
            .any(|t| t.stage == "主模型推理（2 块）"));
        for absent in ["去 JPEG", "人脸", "融合"] {
            assert!(!r1.steps.iter().any(|s| s.contains(absent)));
        }
        assert!(r1.steps.iter().any(|s| s == "平坦区去纹理"));
        assert!(r1.steps.iter().any(|s| s == "整数尺寸直出"));
        assert_eq!((r1.width, r1.height), (r2.width, r2.height));
        let fidelity = r1.fidelity.as_ref().expect("超分结果必须带保真报告");
        assert!(
            fidelity.source_mae_after <= fidelity.source_mae_before + 1e-6,
            "一致性反投影不能增加缩回误差"
        );
        assert!((0.0..=1.0).contains(&fidelity.score));
        eprintln!("单模型两遍：{}×{}，{}", r1.width, r1.height, r1.pipeline);
    }

    #[test]
    fn fusion_pipeline_runs_twice() {
        let bytes = synthetic_png(96, 64);
        assert!(std::path::Path::new(&main_model()).exists(), "主模型缺失");
        assert!(
            std::path::Path::new(&production_detail_model()).exists(),
            "生产候选模型缺失"
        );
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: Some(production_detail_model()),
            detail_weight: -0.14,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let r1 = run_core(
            "t3",
            &bytes,
            &format!("{}/f1.png", env!("OUT_DIR")),
            &main_model(),
            &cfg,
            &|_| {},
        )
        .unwrap();
        let mut base_cfg = cfg.clone();
        base_cfg.detail_model_path = None;
        base_cfg.detail_weight = 0.0;
        let base = run_core(
            "t4-base",
            &bytes,
            &format!("{}/f-base.png", env!("OUT_DIR")),
            &main_model(),
            &base_cfg,
            &|_| {},
        )
        .unwrap();
        let _r2 = run_core(
            "t4",
            &bytes,
            &format!("{}/f2.png", env!("OUT_DIR")),
            &main_model(),
            &cfg,
            &|_| {},
        )
        .unwrap();
        assert_eq!((r1.width, r1.height), (384, 256));
        assert!(
            r1.pipeline.contains("融合"),
            "应为融合路径：{}",
            r1.pipeline
        );
        let fidelity = r1.fidelity.as_ref().expect("融合结果必须带保真报告");
        let base_fidelity = base.fidelity.as_ref().expect("主模型必须带保真报告");
        assert!(
            fidelity.source_mae_after <= fidelity.source_mae_before + 1e-6,
            "候选融合后必须通过源图一致性门禁"
        );
        assert!(
            fidelity.source_mae_after <= base_fidelity.source_mae_after + 0.012,
            "候选融合相对主模型的源一致性退化必须受限"
        );
        assert!((0.0..=1.0).contains(&fidelity.candidate_rejected_ratio));
        eprintln!(
            "融合两遍：{}×{}，{}，{}ms",
            r1.width, r1.height, r1.pipeline, r1.elapsed_ms
        );
    }

    #[test]
    #[ignore = "设置 MOMO_SR_SAMPLE=图片路径或 momoblob data URL 文件后运行"]
    fn real_sample_production_fidelity_regression() {
        let sample = std::env::var("MOMO_SR_SAMPLE").expect("必须设置 MOMO_SR_SAMPLE");
        let bytes = read_real_fixture(&sample);
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 320,
            tile_overlap: 48,
            target_long_edge: Some(3840),
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: Some(72),
            emit_assets: false,
        };
        let out = format!("{}/real-production.png", env!("OUT_DIR"));
        let result = run_core("real-production", &bytes, &out, &main_model(), &cfg, &|e| {
            if let SrEvent::Stage { stage, pct } = e {
                eprintln!("{:.0}% {}", pct * 100.0, stage);
            }
        })
        .expect("真实样本生产管线必须完成");
        let fidelity = result.fidelity.expect("真实样本必须有保真报告");
        assert!(fidelity.source_mae_after <= fidelity.source_mae_before + 1e-6);
        assert!(fidelity.score >= 0.80, "真实样本保真分过低: {fidelity:?}");
        assert!(fidelity.max_correction <= 0.11);
        eprintln!("真实样本输出: {out}\n{}", result.pipeline);
    }

    #[test]
    fn target_scaling_completes() {
        // §5 倍率策略：给较大输入 + 4K 目标，必须快速完成（不卡 82%）；输出长边=目标或模型4x取小
        let bytes = synthetic_png(512, 512);
        assert!(std::path::Path::new(&detail_model()).exists());
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 256,
            tile_overlap: 32,
            target_long_edge: Some(3840),
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let t0 = Instant::now();
        let r = run_core(
            "t5",
            &bytes,
            &format!("{}/tk.png", env!("OUT_DIR")),
            &detail_model(),
            &cfg,
            &|_| {},
        )
        .expect("§5 缩放应完成");
        let dur = t0.elapsed().as_secs();
        eprintln!("P15 单独目标缩放：{}", serde_json::to_string(&r).unwrap());
        // 512×4=2048 < 3840 目标 → 精确缩放到 3840（上采）；长边应为 3840
        assert_eq!(r.width, 3840);
        assert_eq!(r.height, 3840);
        // 不应长时间卡住（单模型 512→2048→3840，4K 融合已规避；给 120s 余量）
        assert!(dur < 120, "§5 路径耗时 {}s 过长（疑似卡住）", dur);
        eprintln!(
            "§5 目标缩放：{}×{}，{}，{}s",
            r.width, r.height, r.pipeline, dur
        );
    }

    #[test]
    fn tile_starts_keep_tail_shape_fixed() {
        // 尾块向前贴边，不能从 960 开始后复制 448px 边缘像素，否则右/下边会形成拖影。
        assert_eq!(tile_starts(1024, 512, 32), vec![0, 256, 512]);
        assert_eq!(tile_starts(500, 512, 32), vec![0]);
        assert_eq!(tiles_count(1024, 1024, 512, 32), 9);
    }

    #[test]
    fn ultra_wide_analysis_and_guide_are_bounded() {
        let bytes = synthetic_png(5000, 400);
        let out = format!("{}/wide.png", env!("OUT_DIR"));
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: Some(4000),
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: true,
        };
        let r = run_core("wide", &bytes, &out, "", &cfg, &|_| {}).expect("超宽图不应 panic");
        let guide = image::open(r.vector_guide_path.expect("应有引导图")).unwrap();
        assert!(
            guide.width().max(guide.height()) <= 4096,
            "引导图长边必须封顶 4096"
        );
    }

    #[test]
    fn tiff_output() {
        // 阶段三：TIFF 输出（印刷工作流），文件头校验
        let bytes = synthetic_png(64, 64);
        assert!(std::path::Path::new(&detail_model()).exists());
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "tiff".into(),
            output_dpi: Some(300),
            emit_assets: false,
        };
        let out = format!("{}/tiff_out.tif", env!("OUT_DIR"));
        let r =
            run_core("tt", &bytes, &out, &detail_model(), &cfg, &|_| {}).expect("TIFF 输出应成功");
        assert!(std::path::Path::new(&out).exists(), "TIFF 文件应落盘");
        let head = std::fs::read(&out).unwrap();
        // TIFF 文件头：小端 II*\0 或大端 MM\0*
        assert!(
            head.starts_with(&[0x49, 0x49, 0x2a, 0]) || head.starts_with(&[0x4d, 0x4d, 0, 0x2a]),
            "应为 TIFF 文件头"
        );
        let mut decoder = tiff::decoder::Decoder::new(std::fs::File::open(&out).unwrap()).unwrap();
        let dpi = match decoder.get_tag(tiff::tags::Tag::XResolution).unwrap() {
            tiff::decoder::ifd::Value::Rational(n, d) if d > 0 => n as f32 / d as f32,
            other => panic!("XResolution 应为有理数，实际为 {other:?}"),
        };
        assert!((dpi - 300.0).abs() < 0.01, "应写入 300 DPI");
        eprintln!("TIFF 输出：{} 字节，{}×{}", head.len(), r.width, r.height);
    }

    #[test]
    fn png_preserves_input_icc_profile() {
        let image = ImageBuffer::from_pixel(12, 8, Rgba([30, 90, 160, 255]));
        let mut profile = vec![0u8; 128];
        profile[0..4].copy_from_slice(&128u32.to_be_bytes());
        profile[36..40].copy_from_slice(b"acsp");
        let path = format!("{}/icc_roundtrip.png", env!("OUT_DIR"));
        save_image(&image, &path, "png", 72, Some(&profile)).expect("应写入 ICC");
        let bytes = std::fs::read(path).unwrap();
        assert_eq!(extract_icc(&bytes).as_deref(), Some(profile.as_slice()));
    }

    #[test]
    fn resampling_16bit_keeps_sub_byte_gradients_and_alpha() {
        let values = [21u16, 44, 130, 81, 215];
        let fractional = ImageBuffer::from_fn(5, 1, |x, _| Rgba([values[x as usize]; 4]));
        let fractional = resize_rgba16(fractional, 3, 1);
        for (pixel, expected) in fractional.pixels().zip([30, 103, 161]) {
            assert_eq!(pixel.0, [expected; 4]);
        }
        let source = ImageBuffer::from_fn(8, 4, |x, y| {
            let d = (x * 2 + y * 6) as u16;
            Rgba([10011u16 + d, 20022 + d, 30033 + d, 40044 + d])
        });
        let mut encoded = Cursor::new(Vec::new());
        source.write_to(&mut encoded, image::ImageFormat::Png).unwrap();
        for edge in [8, 4] {
            let cfg = serde_json::from_value(serde_json::json!({
                "scale": 4, "tileSize": 64, "tileOverlap": 16, "targetLongEdge": edge,
                "detailWeight": 0.0, "bitDepth": 16, "outputFormat": "png", "emitAssets": false
            })).unwrap();
            let path = format!("{}/sub-byte-gradient-{edge}.png", env!("OUT_DIR"));
            let result = run_core("sub-byte-gradient", encoded.get_ref(), &path, "", &cfg, &|_| {}).unwrap();
            assert_eq!(result.tiles, 0);
            let output = image::open(path).unwrap().into_rgba16();
            if edge == 8 {
                assert_eq!(output, source);
            } else {
                for (x, y, p) in output.enumerate_pixels() {
                    let start = source.get_pixel(2 * x, 2 * y);
                    for c in 0..4 {
                        assert_eq!(p[c], start[c] + 4);
                    }
                }
            }
        }
    }

    #[test]
    fn tiff_marks_straight_alpha_in_both_depths() {
        use tiff::{decoder::Decoder, tags::Tag};
        for depth in [8, 16] {
            let path = std::path::Path::new(env!("OUT_DIR")).join(format!("straight-alpha-{depth}.tif"));
            let filename = path.to_str().unwrap();
            if depth == 8 {
                let pixel = RgbaImage::from_pixel(3, 2, Rgba([80, 100, 120, 64]));
                save_image(&pixel, filename, "tiff", 300, None).unwrap();
                assert_eq!(image::open(&path).unwrap().into_rgba8(), pixel);
            } else {
                let pixel = ImageBuffer::from_pixel(3, 2, Rgba([20000u16, 30000, 40000, 16000]));
                save_image_16(&pixel, filename, "tiff", 300, None).unwrap();
                assert_eq!(image::open(&path).unwrap().into_rgba16(), pixel);
            }
            let mut decoder = Decoder::new(std::io::BufReader::new(std::fs::File::open(path).unwrap())).unwrap();
            assert_eq!(decoder.get_tag_u16_vec(Tag::ExtraSamples).unwrap(), [2]);
            assert_eq!(decoder.get_tag_unsigned::<u16>(Tag::SamplesPerPixel).unwrap(), 4);
        }
    }

    #[test]
    fn jpeg_export_composites_transparent_and_translucent_pixels_before_resampling() {
        let art = RgbaImage::from_fn(32, 16, |x, y| {
            let a = [0, 80, 191, 255][(x as usize + y as usize) % 4];
            Rgba([26, (9 * x % 255) as u8, 129, a])
        });
        let white = RgbaImage::from_fn(32, 16, |x, y| {
            let p = art.get_pixel(x, y);
            let a = f64::from(p[3]) / 255.0;
            let rgb = [p[0], p[1], p[2]].map(|v| (f64::from(v) * a + 255.0 * (1.0 - a)).round() as u8);
            Rgba([rgb[0], rgb[1], rgb[2], 255])
        });
        let cfg: EnhanceConfig = serde_json::from_value(serde_json::json!({
            "scale": 4, "tileSize": 64, "tileOverlap": 8, "targetLongEdge": 19,
            "detailWeight": 0.0, "outputFormat": "JpEg", "emitAssets": true
        })).unwrap();
        let mut runs = Vec::new();
        for (name, source) in [("cutout", &art), ("white", &white)] {
            let path = format!("{}/matte-{name}.jpg", env!("OUT_DIR"));
            let direct = format!("{}/direct-matte-{name}.jpg", env!("OUT_DIR"));
            save_image(source, &direct, "jpg", 72, None).unwrap();
            let mut buf = Cursor::new(Vec::new());
            source.write_to(&mut buf, image::ImageFormat::Png).unwrap();
            let result = run_core(name, buf.get_ref(), &path, "", &cfg, &|_| {}).unwrap();
            let guide = image::open(result.vector_guide_path.unwrap()).unwrap().into_rgba8();
            assert_eq!(guide.pixels().any(|p| p[3] < 255), name == "cutout");
            runs.push((std::fs::read(path).unwrap(), std::fs::read(direct).unwrap()));
        }
        assert_eq!(runs[0], runs[1]);
    }

    #[test]
    fn identity_protection_moves_tiny_face_toward_source_structure() {
        let input = ImageBuffer::from_fn(40, 40, |x, y| {
            let v = ((x + y) * 3).min(255) as u8;
            Rgba([v, 90, 150, 255])
        });
        let mut fused = Array3::<f32>::ones((160, 160, 3));
        let before = fused[(80, 80, 0)];
        let faces = vec![crate::face::FaceBox {
            x1: 8.0,
            y1: 8.0,
            x2: 32.0,
            y2: 34.0,
            score: 0.99,
        }];
        let count = protect_face_identity(&mut fused, &input, &faces, 4, false);
        let base = crate::face::rgba_to_array3(&imageops::resize(
            &input,
            160,
            160,
            imageops::FilterType::Lanczos3,
        ));
        assert_eq!(count, 1);
        assert!(
            (fused[(80, 80, 0)] - base[(80, 80, 0)]).abs() < (before - base[(80, 80, 0)]).abs()
        );
    }

    #[test]
    fn poster_protection_changes_only_hard_edge_neighborhood() {
        let input = ImageBuffer::from_fn(40, 24, |x, _| {
            if x < 20 {
                Rgba([8, 8, 8, 255])
            } else {
                Rgba([245, 245, 245, 255])
            }
        });
        let mut fused = Array3::<f32>::ones((96, 160, 3));
        protect_source_edges(&mut fused, &input, 4, 0.42);
        assert!(
            (fused[(48, 8, 0)] - 1.0).abs() < 1e-5,
            "平坦区不能被整片回注"
        );
        assert!(fused[(48, 79, 0)] < 0.98, "字形/色块交界应回注源结构");
    }

    #[test]
    fn emits_assets_contract() {
        // 阶段三契约：emit_assets=true 时输出 analysisMap(JSON) + vectorGuide(PNG)，供矢量化节点复用
        let bytes = synthetic_png(96, 64);
        let out = format!("{}/asset_out.png", env!("OUT_DIR"));
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: true,
        };
        let r = run_core("tA", &bytes, &out, &detail_model(), &cfg, &|_| {}).expect("应成功");
        let ap = r.analysis_path.expect("应输出 analysisMap");
        let gp = r.vector_guide_path.expect("应输出 vectorGuide");
        assert!(
            std::path::Path::new(&ap).exists(),
            "analysisMap JSON 应落盘"
        );
        assert!(std::path::Path::new(&gp).exists(), "vectorGuide PNG 应落盘");
        let json = std::fs::read_to_string(&ap).unwrap();
        assert!(
            json.contains("schemaVersion")
                && json.contains("flatRatio")
                && json.contains("sourceAssetId")
                && json.contains("masks"),
            "analysisMap 应含契约字段+掩膜引用"
        );
        // 掩膜 PNG 应落盘
        assert!(
            std::path::Path::new(&format!("{}.mask.flat.png", out)).exists(),
            "flat 掩膜应落盘"
        );
        assert!(
            std::path::Path::new(&format!("{}.mask.edge.png", out)).exists(),
            "edge 掩膜应落盘"
        );
        // guide 元数据 JSON 也应在
        assert!(
            std::path::Path::new(&format!("{}.json", gp.trim_end_matches(".png"))).exists()
                || std::path::Path::new(&(gp.clone() + ".json")).exists()
                || std::path::Path::new(&format!("{}.guide.json", out)).exists(),
            "guide 元数据应落盘"
        );
        eprintln!("资产契约 OK：analysis {} 字节", json.len());
    }

    #[test]
    fn png_16bit_output() {
        // 专业印刷档：16 位 PNG —— IHDR 位深应为 16、颜色类型 6(RGBA)
        let bytes = synthetic_png(64, 64);
        let cfg = EnhanceConfig {
            bit_depth: 16,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let out = format!("{}/out16.png", env!("OUT_DIR"));
        let r =
            run_core("t16", &bytes, &out, &detail_model(), &cfg, &|_| {}).expect("16 位输出应成功");
        let head = std::fs::read(&out).unwrap();
        assert!(
            head.starts_with(&[0x89, 0x50, 0x4e, 0x47]),
            "应为 PNG 文件头"
        );
        assert_eq!(head[24], 16, "PNG 位深应为 16（IHDR 位深字节）");
        assert_eq!(head[25], 6, "颜色类型应为 6（RGBA）");
        eprintln!("16 位 PNG：{}×{}", r.width, r.height);
    }

    #[test]
    fn dejpg_trigger_logic() {
        assert!(should_dejpg("on", 0.0, true));
        assert!(!should_dejpg("off", 0.9, true));
        assert!(should_dejpg("auto", 0.31, true));
        assert!(!should_dejpg("auto", 0.3, true));
        assert!(!should_dejpg("auto", 0.9, false));
    }

    #[test]
    fn dejpg_prepass_runs_and_preserves_dims() {
        // 条件 DeJPG：强制开启时跑 1x 预处理，主超分输出尺寸不变
        let bytes = synthetic_png(96, 64);
        let dejpg = model("1xDeJPG_realplksr_otf_60_fp32_opset17.onnx");
        assert!(std::path::Path::new(&dejpg).exists(), "DeJPG 模型缺失");
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "on".into(),
            dejpeg_model_path: Some(dejpg),
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let r = run_core(
            "td",
            &bytes,
            &format!("{}/dejpg.png", env!("OUT_DIR")),
            &detail_model(),
            &cfg,
            &|_| {},
        )
        .expect("DeJPG 预处理应成功");
        assert_eq!(
            (r.width, r.height),
            (384, 256),
            "DeJPG 不改变最终 4x 输出尺寸"
        );
        eprintln!("DeJPG 预处理：{}×{}，{}", r.width, r.height, r.pipeline);
    }

    #[test]
    fn target_not_larger_than_source_skips_sr() {
        // 目标 ≤ 源 → 不跑超分（快速路径）
        let bytes = synthetic_png(256, 128);
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: Some(200),
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let r = run_core(
            "t6",
            &bytes,
            &format!("{}/skip.png", env!("OUT_DIR")),
            &detail_model(),
            &cfg,
            &|_| {},
        )
        .unwrap();
        assert!(
            r.pipeline.contains("未跑超分"),
            "应跳过超分：{}",
            r.pipeline
        );
        assert_eq!(r.width, 200); // 长边 200
        eprintln!("跳过超分路径：{}×{}，{}", r.width, r.height, r.pipeline);
    }

    fn scrfd_model() -> String {
        model("scrfd_2.5g_bnkps.onnx")
    }
    fn faceup_model() -> String {
        model("4xFaceUpDAT_fp32_opset17.onnx")
    }

    #[test]
    fn scrfd_detect_runs_and_portrait_pipeline_completes() {
        // 人像档端到端：SCRFD 真实推理跑通（DirectML 兼容）→ 无论检出与否管线都须正常完成。
        // 渐变图是 OOD 输入，检出数不定，但必须被 MAX_FACES(64) 限流。
        let bytes = synthetic_png(192, 128);
        assert!(
            std::path::Path::new(&scrfd_model()).exists(),
            "SCRFD 模型缺失"
        );
        let cfg = EnhanceConfig {
            bit_depth: 8,
            scale: 4,
            tile_size: 64,
            tile_overlap: 16,
            target_long_edge: None,
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            face_detect_model_path: Some(scrfd_model()),
            face_upscale_model_path: Some(faceup_model()),
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: None,
            emit_assets: false,
        };
        let r = run_core(
            "tf0",
            &bytes,
            &format!("{}/face0.png", env!("OUT_DIR")),
            &detail_model(),
            &cfg,
            &|_| {},
        )
        .expect("人像档管线应完成（无论检出几张脸）");
        assert_eq!((r.width, r.height), (768, 512));
        if let Some(rep) = &r.face_report {
            // 「人脸 N 张」的 N 不得超过硬上限
            let n: u32 = rep
                .trim_start_matches("人脸 ")
                .split(' ')
                .next()
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);
            assert!(n <= 64, "人脸数应被限流 ≤64，报告：{}", rep);
        }
        eprintln!(
            "人像档端到端：{}×{}，{}，报告 {:?}",
            r.width, r.height, r.pipeline, r.face_report
        );
    }

    #[test]
    fn faceup_roi_pastes_into_fused() {
        // FaceUpDAT ROI：合成脸框直接走 ROI 增强，验证 DirectML 兼容 + 羽化贴回
        assert!(
            std::path::Path::new(&faceup_model()).exists(),
            "FaceUpDAT 模型缺失"
        );
        let input = image::load_from_memory(&synthetic_png(320, 320))
            .unwrap()
            .to_rgba8();
        // 输入空间脸宽 160px（128–256 档），居中
        let f = crate::face::FaceBox {
            x1: 80.0,
            y1: 60.0,
            x2: 240.0,
            y2: 220.0,
            score: 0.9,
        };
        let mut fused = Array3::<f32>::zeros((1280, 1280, 3)); // 4x 输出空间
        face_up_roi(&mut fused, &input, &f, 4, &faceup_model()).expect("FaceUpDAT ROI 应成功");
        // ROI 中心（输出空间 640,560 附近）应非全零（被贴入了增强结果）
        let mut nonzero = 0u32;
        for y in 400..800 {
            for x in 500..900 {
                if fused[(y, x, 0)].abs() > 1e-6 || fused[(y, x, 1)].abs() > 1e-6 {
                    nonzero += 1;
                }
            }
        }
        assert!(nonzero > 10000, "ROI 中心应有大量非零像素，得 {}", nonzero);
        // ROI 远外应保持 0
        assert!(fused[(10, 10, 0)].abs() < 1e-6, "ROI 外不应被改动");
        eprintln!("FaceUpDAT ROI：中心非零像素 {}", nonzero);
    }

    #[test]
    fn codeformer_restore_runs_with_fidelity_probe() {
        // 生成式修复的可选夹具：优先读本工作区 models/sr；主仓没有时只读 AppData 里已下载的模型
        // （worktree 沙箱不许读 AppData，那里会跳过）。都没有则跳过，不强制 377MB 进仓库。
        // model() 同时先固定 CPU 环境，不能让此探针抢先初始化其他执行提供者。
        let workspace = model("codeformer.onnx");
        let appdata = format!(
            "{}/site.jinpengi.momo/models/codeformer.onnx",
            std::env::var("APPDATA").unwrap_or_default()
        );
        let model_path = if std::path::Path::new(&workspace).is_file() {
            workspace
        } else if std::path::Path::new(&appdata).is_file() {
            appdata
        } else {
            eprintln!("跳过真实 CodeFormer 推理：工作区和 AppData 都没有 codeformer.onnx");
            return;
        };
        let input = image::load_from_memory(&synthetic_png(200, 200))
            .unwrap()
            .to_rgba8();
        let f = crate::face::FaceBox {
            x1: 40.0,
            y1: 30.0,
            x2: 120.0,
            y2: 110.0,
            score: 0.9,
        }; // 小脸 80px <128
        let mut fused = Array3::<f32>::zeros((800, 800, 3));
        face_restore_roi(&mut fused, &input, &f, 4, &model_path)
            .expect("CodeFormer 修复应成功（fidelity 探测不炸）");
        let mut nonzero = 0u32;
        for y in 200..600 {
            for x in 200..600 {
                if fused[(y, x, 0)].abs() > 1e-6 {
                    nonzero += 1;
                }
            }
        }
        assert!(nonzero > 5000, "修复结果应贴回 ROI，得 {}", nonzero);
        eprintln!("CodeFormer 修复：ROI 非零像素 {}", nonzero);
    }
}
