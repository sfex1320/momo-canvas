//! NAS 文件的本地图像处理入口。输入扩展名不可信，一律按文件头解码。
use image::{DynamicImage, GenericImageView, ImageFormat, ImageReader, RgbaImage};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::{BufWriter, Cursor, Write},
    path::Path,
    sync::{atomic::AtomicBool, OnceLock},
};

// 直接编译桌面端的像素算法与色彩处理，避免两份实现逐渐出现差异。
#[allow(dead_code)]
#[path = "../../../src-tauri/src/denoise_color.rs"]
mod color;
#[path = "../../../src-tauri/src/denoise_filter.rs"]
mod filter;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/sr/deband.rs"]
mod deband;
#[path = "../../../src-tauri/src/sr/frequency.rs"]
mod frequency;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/sr/noise_gate.rs"]
mod noise_gate;
#[path = "../../../src-tauri/src/sr/original_periodic.rs"]
mod original_periodic;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/sr/periodic.rs"]
mod periodic;

const MAX_PIXELS: u64 = 64_000_000;
const MAX_SIDE: u32 = 32_768;
pub(crate) const MAX_INPUT_BYTES: u64 = 128 << 20;

// 仅供本机启动代码注册经配置的 ONNX 后端，请求参数不能指定模型路径或可执行程序。
type UpscaleBackend = fn(&RgbaImage, u32, u32) -> Result<RgbaImage, String>;
pub(crate) static UPSCALE_BACKEND: OnceLock<UpscaleBackend> = OnceLock::new();

pub fn validate(kind: &str, params: &Value) -> Result<(), &'static str> {
    let keys: &[&str] = match kind {
        "local_upscale" => &["targetLongEdge", "scale", "format"],
        "local_denoise" => &["strength", "preserveDetail"],
        "vectorize_image" => &[],
        _ => return Err("不支持的图像处理器"),
    };
    if !params.is_null() && !params.is_object() {
        return Err("图像处理参数须为对象");
    }
    if params
        .as_object()
        .is_some_and(|p| p.keys().any(|k| !keys.contains(&k.as_str())))
    {
        return Err("图像处理请求包含不支持的参数");
    }
    if params.get("targetLongEdge").is_some() && params.get("scale").is_some() {
        return Err("目标长边与放大倍率只能指定一项");
    }
    if params.get("targetLongEdge").is_some_and(|v| {
        !v.as_u64()
            .is_some_and(|n| (1..=u64::from(MAX_SIDE)).contains(&n))
    }) {
        return Err("目标长边须为 1–32768 之间的整数");
    }
    if params.get("scale").is_some_and(|v| {
        !v.as_f64()
            .is_some_and(|s| s > 1.0 && s <= f64::from(MAX_SIDE))
    }) {
        return Err("放大倍率须大于 1 且不超过 32768");
    }
    if params
        .get("format")
        .is_some_and(|v| !matches!(v.as_str(), Some("png" | "webp" | "jpeg")))
    {
        return Err("图像输出格式须为 png、webp 或 jpeg");
    }
    if params
        .get("strength")
        .is_some_and(|v| !v.as_f64().is_some_and(|s| (1.0..=100.0).contains(&s)))
    {
        return Err("去噪强度须为 1–100");
    }
    if params
        .get("preserveDetail")
        .is_some_and(|v| !v.is_boolean())
    {
        return Err("保留细节参数须为布尔值");
    }
    Ok(())
}

fn check_dimensions(w: u32, h: u32, max_pixels: u64) -> Result<(), String> {
    if w == 0 || h == 0 || w.max(h) > MAX_SIDE || u64::from(w) * u64::from(h) > max_pixels {
        return Err(format!(
            "图片尺寸超出本地处理上限（边长 {MAX_SIDE}，{max_pixels} 像素）"
        ));
    }
    Ok(())
}

// 每个输出位置仅需四个源样点；预先计算水平与垂直 Catmull-Rom 权重。
fn cubic_taps(input: u32, output: u32) -> Vec<[(u32, f32); 4]> {
    (0..output)
        .map(|i| {
            let pos = (f64::from(i) + 0.5) * f64::from(input) / f64::from(output) - 0.5;
            let base = pos.floor() as i32;
            let t = (pos - pos.floor()) as f32;
            let tt = t * t;
            let ttt = tt * t;
            let weights = [
                (-t + 2.0 * tt - ttt) * 0.5,
                1.0 - 2.5 * tt + 1.5 * ttt,
                (t + 4.0 * tt - 3.0 * ttt) * 0.5,
                (-tt + ttt) * 0.5,
            ];
            std::array::from_fn(|k| {
                (
                    (base + k as i32 - 1).clamp(0, input as i32 - 1) as u32,
                    weights[k],
                )
            })
        })
        .collect()
}

fn resize_cpu(source: &RgbaImage, w: u32, h: u32) -> Result<RgbaImage, String> {
    let xs = cubic_taps(source.width(), w);
    let ys = cubic_taps(source.height(), h);
    let threads = std::thread::available_parallelism()
        .map_or(1, |c| c.get())
        .min(16);
    let stride = w as usize * 4;
    let rows = (h as usize).div_ceil(threads);
    let mut output = RgbaImage::new(w, h);
    std::thread::scope(|scope| {
        for (group, chunk) in output.as_mut().chunks_mut(stride * rows).enumerate() {
            let xs = &xs;
            let ys = &ys[group * rows..];
            scope.spawn(move || {
                for (row, taps_y) in chunk.chunks_mut(stride).zip(ys) {
                    for (dest, taps_x) in row.chunks_exact_mut(4).zip(xs) {
                        let mut sum = [0.0; 4];
                        for &(y, wy) in taps_y {
                            for &(x, wx) in taps_x {
                                let p = source.get_pixel(x, y);
                                let alpha = wx * wy * f32::from(p[3]);
                                sum[3] += alpha;
                                for k in 0..3 {
                                    sum[k] += alpha * f32::from(p[k]);
                                }
                            }
                        }
                        // 在预乘空间插值，透明像素下藏着的颜色不会扩散至可见边缘。
                        dest[3] = sum[3].round() as u8;
                        if dest[3] > 0 {
                            for k in 0..3 {
                                dest[k] = (sum[k] / sum[3]).round() as u8;
                            }
                        }
                    }
                }
            });
        }
    });
    Ok(output)
}

fn upscale(mut source: RgbaImage, params: &Value, output: &Path) -> Result<&'static str, String> {
    let (w, h) = source.dimensions();
    let factor = params["targetLongEdge"]
        .as_u64()
        .map(|edge| edge as f64 / f64::from(w.max(h)))
        .unwrap_or_else(|| params["scale"].as_f64().unwrap_or(2.0));
    let out_w = (f64::from(w) * factor).round() as u32;
    let out_h = (f64::from(h) * factor).round() as u32;
    if factor <= 1.0 || (out_w, out_h) == (w, h) {
        return Err("目标图片尺寸必须大于原图".into());
    }
    check_dimensions(out_w, out_h, MAX_PIXELS)?;
    // 与桌面端 v0.4.1 保持双端同源：放大前执行 5×5 双保险噪声门控 + 方向对称抑纹（干净图零改动），
    // 放大后对确认污染图执行 4K 平坦区有序抖动防色带。
    let noisy = noise_gate::NoiseMap::measure(&source).active();
    periodic::suppress(&mut source, &AtomicBool::new(false))?;
    let mut resized = UPSCALE_BACKEND.get().copied().unwrap_or(resize_cpu)(&source, out_w, out_h)?;
    if resized.dimensions() != (out_w, out_h) {
        return Err("本机放大后端返回的尺寸与目标不一致".into());
    }
    if noisy {
        deband::apply(&mut resized, true);
    }
    let (image, format, mime) = match params["format"].as_str().unwrap_or("png") {
        "jpeg" => {
            let rgb = image::RgbImage::from_fn(out_w, out_h, |x, y| {
                let p = resized.get_pixel(x, y);
                let a = u32::from(p[3]);
                image::Rgb(std::array::from_fn(|k| {
                    ((u32::from(p[k]) * a + 255 * (255 - a) + 127) / 255) as u8
                }))
            });
            (
                DynamicImage::ImageRgb8(rgb),
                ImageFormat::Jpeg,
                "image/jpeg",
            )
        }
        "webp" => (
            DynamicImage::ImageRgba8(resized),
            ImageFormat::WebP,
            "image/webp",
        ),
        _ => (
            DynamicImage::ImageRgba8(resized),
            ImageFormat::Png,
            "image/png",
        ),
    };
    image
        .save_with_format(output, format)
        .map_err(|e| format!("保存放大图片失败：{e}"))?;
    Ok(mime)
}

pub fn process(
    kind: &str,
    params: &Value,
    input: &Path,
    output: &Path,
) -> Result<&'static str, String> {
    validate(kind, params)?;
    let metadata = fs::metadata(input).map_err(|e| format!("读取图片文件信息失败：{e}"))?;
    if metadata.len() == 0 || metadata.len() > MAX_INPUT_BYTES {
        return Err("图片为空或超过 128 MiB 上限".into());
    }
    let bytes = fs::read(input).map_err(|e| format!("读取图片失败：{e}"))?;
    let reader = ImageReader::new(Cursor::new(&bytes))
        .with_guessed_format()
        .map_err(|e| format!("读取图片格式失败：{e}"))?;
    let (w, h) = reader
        .into_dimensions()
        .map_err(|e| format!("读取图片尺寸失败：{e}"))?;
    check_dimensions(
        w,
        h,
        if kind == "vectorize_image" {
            8_000_000
        } else {
            MAX_PIXELS
        },
    )?;
    let decoded = image::load_from_memory(&bytes).map_err(|e| format!("解码图片失败：{e}"))?;
    if decoded.dimensions() != (w, h) {
        return Err("解码后的图片尺寸与文件头不一致".into());
    }
    match kind {
        "local_upscale" => upscale(decoded.into_rgba8(), params, output),
        "local_denoise" => {
            if decoded.color().bits_per_pixel() / u16::from(decoded.color().channel_count()) != 8 {
                return Err("本地去噪目前仅支持 8 位图片".into());
            }
            let encoding = color::ColorEncoding::read(&bytes)?;
            encoding.validate_source(&decoded)?;
            let mut rgba = decoded.into_rgba8();
            let strength = params["strength"].as_f64().unwrap_or(55.0).round() as u8;
            original_periodic::apply(&mut rgba, strength, &AtomicBool::new(false))?;
            filter::cleanup(rgba.as_mut(), w as usize, h as usize, strength, |_| Ok(()))?;
            if params["preserveDetail"] == false {
                // 用户关闭细节保护时，对残留噪点再执行一遍同源边缘感知滤波。
                filter::cleanup(rgba.as_mut(), w as usize, h as usize, strength, |_| Ok(()))?;
            }
            let mut writer = output_writer(output)?;
            encoding.write(&mut writer, &rgba)?;
            writer
                .flush()
                .map_err(|e| format!("保存去噪图片失败：{e}"))?;
            Ok("image/png")
        }
        "vectorize_image" => {
            // 只传像素。VTracer 的序列化器仅输出数值、颜色、固定 SVG 元素与属性。
            let img = vtracer::ColorImage {
                pixels: decoded.into_rgba8().into_raw(),
                width: w as usize,
                height: h as usize,
            };
            let svg = vtracer::convert(img, vtracer::Config::default())
                .map_err(|e| format!("矢量化失败：{e}"))?;
            let mut writer = output_writer(output)?;
            write!(writer, "{svg}")
                .and_then(|_| writer.flush())
                .map_err(|e| format!("保存 SVG 失败：{e}"))?;
            Ok("image/svg+xml")
        }
        _ => Err("不支持的图像处理器".into()),
    }
}

fn output_writer(output: &Path) -> Result<BufWriter<File>, String> {
    File::create(output)
        .map(BufWriter::new)
        .map_err(|e| format!("创建输出文件失败：{e}"))
}
