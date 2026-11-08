//! 阶段二算法：质量分析 + 内容掩膜 + 拉普拉斯金字塔多频段融合（文档 §4.2 / §4.6）
//!
//! 全部是确定性的像素/数值运算，不碰 ort、不碰 IO，便于 `cargo test` 独立验证。
//! sr.rs 在「标准/专业」预设下调用这些函数做主模型(NomosWebPhoto)+细节模型(UltraSharp)融合。
use image::{ImageBuffer, Luma, RgbaImage};
use ndarray::{s, Array2, Array3, ArrayView3};
use serde::Serialize;

// 输出行互不依赖；每行内部的浮点运算顺序不变。小缓冲直接串行，避免线程开销。
// 横条仍串行推进并保留原始 halo，内存上限与原管线相同。
pub(crate) fn for_rows<T: Send>(data: &mut [T], stride: usize, f: impl Fn(usize, &mut [T]) + Sync) {
    if data.is_empty() {
        return;
    }
    assert!(stride > 0 && data.len() % stride == 0);
    static THREADS: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    let workers =
        *THREADS.get_or_init(|| std::thread::available_parallelism().map_or(1, |n| n.get()));
    let workers = workers
        .min((data.len() / 16384).max(1))
        .min(data.len() / stride);
    #[cfg(test)]
    let workers = if SERIAL_ROWS.get() { 1 } else { workers };
    if workers <= 1 {
        for (y, row) in data.chunks_mut(stride).enumerate() {
            f(y, row);
        }
    } else {
        let rows = (data.len() / stride).div_ceil(workers);
        std::thread::scope(|scope| {
            for (i, chunk) in data.chunks_mut(rows * stride).enumerate() {
                let f = &f;
                scope.spawn(move || {
                    for (y, row) in chunk.chunks_mut(stride).enumerate() {
                        f(i * rows + y, row);
                    }
                });
            }
        });
    }
}
#[cfg(test)]
std::thread_local! { static SERIAL_ROWS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
#[cfg(test)]
pub(crate) fn serial_rows<T>(f: impl FnOnce() -> T) -> T {
    struct Reset(bool);
    impl Drop for Reset {
        fn drop(&mut self) {
            SERIAL_ROWS.set(self.0);
        }
    }
    let _reset = Reset(SERIAL_ROWS.replace(true));
    f()
}

/* ============================ 质量分析（§4.2）============================ */

/// 质量分析报告。决定是否跳过去 JPEG、用何种融合权重。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityReport {
    pub width: u32,
    pub height: u32,
    pub has_alpha: bool,
    /// JPEG 块效应评分 0..1（>0.3 视为明显压缩 → 阶段三接条件 DeJPG）
    pub jpeg_score: f32,
    /// 噪声估计 0..1
    pub noise: f32,
    /// 边缘密度 0..1（高 → 纹理/插画/线条，细节分支权重大）
    pub edge_density: f32,
    /// 高对比硬边占比 0..1：文字、Logo、规则几何边界的结构保护信号
    pub hard_edge_ratio: f32,
    /// 模糊度 0..1（越大约糊）
    pub blur: f32,
    /// 平坦色块占比 0..1（analysisMap 的 flatColor 信号：海报/文化墙高、照片低；矢量化参考）
    pub flat_ratio: f32,
    /// 平均亮度 0..1
    pub brightness: f32,
    /// 内容类型推断（文档要求的内容感知路由）
    pub content_type: String,
}

/// 最终输出的保真守卫报告。所有数值都在 0..1 浮点色域内统计，
/// 用于判断学习模型是否偏离原图，而不是宣称恢复了原图中已经不存在的信息。
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FidelityReport {
    /// 质量守卫前，把高清结果按模型倍率缩回源尺寸后的平均绝对误差。
    pub source_mae_before: f32,
    /// 低频残差回投后的平均绝对误差。
    pub source_mae_after: f32,
    /// 实际被修正的输出像素比例；保留字段名兼容旧稿。
    pub corrected_block_ratio: f32,
    /// 细节候选因色偏、反相边缘或异常高频而被削弱的像素比例。
    pub candidate_rejected_ratio: f32,
    /// 单通道最大低频校正量。
    pub max_correction: f32,
    /// 面向 UI 的保真评分；只反映缩回源尺寸的一致性，不等同于主观清晰度。
    pub score: f32,
}

/// 在缩略图上做轻量分析（原图解码后即可，无需推理结果）
pub fn analyze(rgba: &RgbaImage) -> QualityReport {
    let (w, h) = rgba.dimensions();
    // 缩到最长边 256 加速（质量分析不需要全分辨率）
    let thumb = downsample_rgba(rgba, 256);
    let (tw, th) = thumb.dimensions();
    let mut lum: Array2<f32> = Array2::zeros((th as usize, tw as usize));
    let mut sum_b = 0f64;
    for y in 0..th {
        for x in 0..tw {
            let p = thumb.get_pixel(x, y);
            let r = p.0[0] as f32 / 255.;
            let g = p.0[1] as f32 / 255.;
            let b = p.0[2] as f32 / 255.;
            let l = 0.299 * r + 0.587 * g + 0.114 * b;
            lum[[y as usize, x as usize]] = l;
            sum_b += l as f64;
        }
    }
    let brightness = (sum_b / (tw * th) as f64) as f32;

    let jpeg_score = jpeg_block_score(&lum);
    let (edge_density, blur, hard_edge_ratio) = edge_and_blur(&lum);
    let noise = noise_estimate(&lum);
    let flat_ratio = flat_color_ratio(&lum);

    let has_alpha = rgba.as_raw().iter().step_by(4).any(|&a| a < 255);
    let content_type = classify(edge_density, jpeg_score, flat_ratio, hard_edge_ratio);
    QualityReport {
        width: w,
        height: h,
        has_alpha,
        jpeg_score,
        noise,
        edge_density,
        hard_edge_ratio,
        blur,
        flat_ratio,
        brightness,
        content_type,
    }
}

fn downsample_rgba(rgba: &RgbaImage, max_side: u32) -> RgbaImage {
    use image::imageops;
    let longest = rgba.width().max(rgba.height());
    if longest <= max_side {
        return rgba.clone();
    }
    let r = max_side as f32 / longest as f32;
    let nw = (rgba.width() as f32 * r).round().max(1.0) as u32;
    let nh = (rgba.height() as f32 * r).round().max(1.0) as u32;
    imageops::resize(rgba, nw, nh, imageops::FilterType::Nearest)
}

/// 8×8 块边界不连续性（JPEG 痕迹）：相邻 8px 块的边界处灰度跳变均值
fn jpeg_block_score(lum: &Array2<f32>) -> f32 {
    let (h, w) = lum.dim();
    // 超宽横幅/超长竖条缩到分析图后，短边可能不足 16px。usize 的 h-8/w-8
    // 会在 debug 直接下溢 panic；这种尺寸也没有足够的 8×8 块可可靠判断 JPEG 痕迹。
    if h <= 16 || w <= 16 {
        return 0.0;
    }
    let mut acc = 0f64;
    let mut n = 0u64;
    for y in (8..h - 8).step_by(8) {
        for x in 0..w {
            acc += (lum[[y, x]] - lum[[y - 1, x]]).abs() as f64;
            n += 1;
        }
    }
    for x in (8..w - 8).step_by(8) {
        for y in 0..h {
            acc += (lum[[y, x]] - lum[[y, x - 1]]).abs() as f64;
            n += 1;
        }
    }
    if n == 0 {
        return 0.0;
    }
    // 归一化到 0..1：典型干净图 <0.03，重度 JPEG ~0.1+
    ((acc / n as f64) * 6.0).min(1.0) as f32
}

/// Sobel 边缘密度 + 高频能量（模糊度的反指）
fn edge_and_blur(lum: &Array2<f32>) -> (f32, f32, f32) {
    let (h, w) = lum.dim();
    if h < 4 || w < 4 {
        return (0.0, 0.0, 0.0);
    }
    let mut mag_sum = 0f64;
    let mut hf_sum = 0f64;
    let mut hard = 0u64;
    let mut n = 0u64;
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let gx = -lum[[y - 1, x - 1]] - 2.0 * lum[[y, x - 1]] - lum[[y + 1, x - 1]]
                + lum[[y - 1, x + 1]]
                + 2.0 * lum[[y, x + 1]]
                + lum[[y + 1, x + 1]];
            let gy = -lum[[y - 1, x - 1]] - 2.0 * lum[[y - 1, x]] - lum[[y - 1, x + 1]]
                + lum[[y + 1, x - 1]]
                + 2.0 * lum[[y + 1, x]]
                + lum[[y + 1, x + 1]];
            let mag = (gx * gx + gy * gy).sqrt();
            mag_sum += mag as f64;
            // Sobel 的理论范围约 0..5.66；0.72 能稳定抓到字边/Logo 边，
            // 又不会把照片里的轻纹理、胶片颗粒都当成需锁定的结构。
            if mag >= 0.72 {
                hard += 1;
            }
            // 拉普拉斯高频：|中心 - 4邻|
            let c = lum[[y, x]];
            let lap =
                (4.0 * c - lum[[y - 1, x]] - lum[[y + 1, x]] - lum[[y, x - 1]] - lum[[y, x + 1]])
                    .abs();
            hf_sum += lap as f64;
            n += 1;
        }
    }
    let mean_mag = (mag_sum / n as f64) as f32;
    let mean_hf = (hf_sum / n as f64) as f32;
    // 边缘密度归一：典型 0.05~0.4
    let edge_density = (mean_mag * 3.0).min(1.0);
    // 模糊度：高频越低越糊
    let blur = (1.0 - mean_hf * 4.0).max(0.0).min(1.0);
    let hard_edge_ratio = hard as f32 / n.max(1) as f32;
    (edge_density, blur, hard_edge_ratio)
}

/// 平滑区局部方差均值（噪声估计）
fn noise_estimate(lum: &Array2<f32>) -> f32 {
    let (h, w) = lum.dim();
    if h < 4 || w < 4 {
        return 0.0;
    }
    let mut acc = 0f64;
    let mut n = 0u64;
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let c = lum[[y, x]];
            let mean =
                (lum[[y - 1, x]] + lum[[y + 1, x]] + lum[[y, x - 1]] + lum[[y, x + 1]] + c) / 5.0;
            let var = ((lum[[y - 1, x]] - mean).powi(2)
                + (lum[[y + 1, x]] - mean).powi(2)
                + (lum[[y, x - 1]] - mean).powi(2)
                + (lum[[y, x + 1]] - mean).powi(2)
                + (c - mean).powi(2))
                / 5.0;
            acc += var as f64;
            n += 1;
        }
    }
    ((acc / n as f64).sqrt() * 8.0).min(1.0) as f32
}

fn classify(edge_density: f32, jpeg_score: f32, flat_ratio: f32, hard_edge_ratio: f32) -> String {
    // 海报/文化墙的关键不是“边多”，而是大片平色中夹着高对比硬边；先识别这一组合，
    // 避免把密集小字海报误判成普通照片，也避免把草木纹理照片误判成插画。
    if flat_ratio > 0.58 && hard_edge_ratio > 0.018 {
        "poster".into()
    } else if edge_density > 0.55 {
        "illustration".into()
    } else if edge_density > 0.3 || jpeg_score > 0.4 {
        "poster".into()
    } else {
        "photo".into()
    }
}

/// 文字/Logo/规则几何的高对比硬边掩膜。与 `content_mask` 的相对归一不同，这里使用绝对阈值，
/// 不会因为一张低对比照片里“最强的那条边”而误触发整图结构回注。
pub fn hard_edge_mask(rgb: &Array3<f32>) -> Array2<f32> {
    let (h, w, c) = rgb.dim();
    let standard = rgb.as_standard_layout();
    let rgb = standard.as_slice().unwrap();
    let mut lum = Array2::<f32>::zeros((h, w));
    for_rows(lum.as_slice_mut().unwrap(), w, |y, row| {
        for (x, v) in row.iter_mut().enumerate() {
            let i = (y * w + x) * c;
            *v = 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2];
        }
    });
    let lum = lum.as_slice().unwrap();
    let mut mask = Array2::<f32>::zeros((h, w));
    if h > 2 && w > 2 {
        for_rows(mask.as_slice_mut().unwrap(), w, |y, row| {
            if y == 0 || y + 1 == h {
                return;
            }
            for x in 1..w - 1 {
                let gx = (lum[y * w + x + 1] - lum[y * w + x - 1]).abs();
                let gy = (lum[(y + 1) * w + x] - lum[(y - 1) * w + x]).abs();
                row[x] = (((gx * gx + gy * gy).sqrt() - 0.055) / 0.22).clamp(0.0, 1.0);
            }
        });
    }
    blur2d(&mask, 1)
}

/// 平坦色块占比：局部 3×3 灰度标准差 < 阈值 的像素比例（色块内部平滑 → 高；纹理/照片 → 低）
fn flat_color_ratio(lum: &Array2<f32>) -> f32 {
    let (h, w) = lum.dim();
    if h < 4 || w < 4 {
        return 0.0;
    }
    let mut flat = 0u64;
    let mut n = 0u64;
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let c = lum[[y, x]];
            let m =
                (lum[[y - 1, x]] + lum[[y + 1, x]] + lum[[y, x - 1]] + lum[[y, x + 1]] + c) / 5.0;
            let v = ((lum[[y - 1, x]] - m).powi(2)
                + (lum[[y + 1, x]] - m).powi(2)
                + (lum[[y, x - 1]] - m).powi(2)
                + (lum[[y, x + 1]] - m).powi(2)
                + (c - m).powi(2))
                / 5.0;
            if v.sqrt() < 0.02 {
                flat += 1;
            }
            n += 1;
        }
    }
    if n > 0 {
        flat as f32 / n as f32
    } else {
        0.0
    }
}

/* ============================ 内容掩膜（§4.4 ROI 路由）============================ */

/// 由主模型放大结果计算「细节分支贡献掩膜」：高边缘/纹理区 → 1（细节模型补高频），
/// 平滑区（皮肤/天空/渐变）→ 0（主模型保色与结构，避免塑料化）。
pub fn content_mask(rgb: &Array3<f32>) -> Array2<f32> {
    let (h, w, _) = rgb.dim();
    let mut lum: Array2<f32> = Array2::zeros((h, w));
    for y in 0..h {
        for x in 0..w {
            lum[[y, x]] = 0.299 * rgb[(y, x, 0)] + 0.587 * rgb[(y, x, 1)] + 0.114 * rgb[(y, x, 2)];
        }
    }
    let mut mag = Array2::zeros((h, w));
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let gx = lum[[y, x + 1]] - lum[[y, x - 1]];
            let gy = lum[[y + 1, x]] - lum[[y - 1, x]];
            mag[[y, x]] = (gx * gx + gy * gy).sqrt();
        }
    }
    // 软归一 + 模糊羽化（避免拼接/斑块）
    let maxm = mag.iter().cloned().fold(0.0f32, f32::max).max(1e-6);
    let mut m = mag.mapv(|v| (v / maxm).clamp(0.0, 1.0));
    // 软阈值：低于 0.08 的边缘压制到 0（平滑区彻底不给细节模型权重）
    m.mapv_inplace(|v| {
        if v < 0.08 {
            0.0
        } else {
            ((v - 0.08) / 0.92).clamp(0.0, 1.0)
        }
    });
    blur2d(&m, 2)
}

/* ============================ 拉普拉斯金字塔多频段融合（§4.6）============================ */

/// 三层拉普拉斯金字塔融合：低频/颜色来自 main，高频细节按 weight 掺入 detail。
/// `weight` 形状与 main/detail 相同（已 ×detail_weight 缩放），值域 0..1。
/// 融合结果与 main 同尺寸。
pub fn pyramid_fuse(
    main: &Array3<f32>,
    detail: &Array3<f32>,
    weight: &Array2<f32>,
    levels: usize,
) -> Array3<f32> {
    assert_eq!(main.dim(), detail.dim());
    let lv = levels.max(1).min(4);
    // 各层构建（对 main/detail 的每通道做 2D 金字塔）
    let g_main = gauss_pyramid3(main, lv);
    let g_detail = gauss_pyramid3(detail, lv);
    let w_pyr = gauss_pyramid2(weight, lv);
    // 拉普拉斯层 = G_i - up(G_{i+1})；最顶层保留 G_last
    let mut lap_main: Vec<Array3<f32>> = Vec::with_capacity(lv);
    let mut lap_det: Vec<Array3<f32>> = Vec::with_capacity(lv);
    for i in 0..lv - 1 {
        let up = up3(&g_main[i + 1], g_main[i].dim());
        lap_main.push(&g_main[i] - &up);
        let upd = up3(&g_detail[i + 1], g_detail[i].dim());
        lap_det.push(&g_detail[i] - &upd);
    }
    // 最顶层（基带）直接做加权平均（颜色/结构来自 main，detail 少掺）
    let base_w = w_pyr[lv - 1].mapv(|v| (v * 0.25).clamp(0.0, 1.0)); // 基带细节权重压到 1/4，保色
    let mut cur = mix3(&g_main[lv - 1], &g_detail[lv - 1], &base_w);
    // 自顶向下重建：每层把 detail 的拉普拉斯按权重掺进 main 的拉普拉斯
    for i in (0..lv - 1).rev() {
        let w = &w_pyr[i];
        let fused_lap = mix3(&lap_main[i], &lap_det[i], w);
        let up = up3(&cur, fused_lap.dim());
        cur = &fused_lap + &up;
    }
    cur
}

fn mix3(a: &Array3<f32>, b: &Array3<f32>, w: &Array2<f32>) -> Array3<f32> {
    let (h, ww, c) = a.dim();
    let mut out = Array3::zeros((h, ww, c));
    for y in 0..h {
        for x in 0..ww {
            let wi = w[[y, x]].clamp(0.0, 1.0);
            for ch in 0..c {
                out[(y, x, ch)] = a[(y, x, ch)] * (1.0 - wi) + b[(y, x, ch)] * wi;
            }
        }
    }
    out
}

/* ---- 金字塔下采样 / 上采样工具 ---- */

fn gauss_pyramid3(img: &Array3<f32>, levels: usize) -> Vec<Array3<f32>> {
    let mut pyr = Vec::with_capacity(levels);
    pyr.push(img.clone());
    for _ in 1..levels {
        let last = pyr.last().unwrap();
        pyr.push(down3(last));
    }
    pyr
}
fn gauss_pyramid2(img: &Array2<f32>, levels: usize) -> Vec<Array2<f32>> {
    let mut pyr = Vec::with_capacity(levels);
    pyr.push(img.clone());
    for _ in 1..levels {
        let last = pyr.last().unwrap();
        pyr.push(down2(last));
    }
    pyr
}

fn down3(a: &Array3<f32>) -> Array3<f32> {
    let (h, w, c) = a.dim();
    let nh = ((h + 1) / 2).max(1);
    let nw = ((w + 1) / 2).max(1);
    let mut out = Array3::zeros((nh, nw, c));
    for ch in 0..c {
        let ch2 = a.slice(ndarray::s![.., .., ch]).to_owned();
        let r = resize2(&blur2d(&ch2, 1), nh, nw);
        for y in 0..nh {
            for x in 0..nw {
                out[(y, x, ch)] = r[[y, x]];
            }
        }
    }
    out
}
fn down2(a: &Array2<f32>) -> Array2<f32> {
    let (h, w) = a.dim();
    let nh = ((h + 1) / 2).max(1);
    let nw = ((w + 1) / 2).max(1);
    resize2(&blur2d(a, 1), nh, nw)
}
fn up3(a: &Array3<f32>, target: (usize, usize, usize)) -> Array3<f32> {
    let (th, tw, c) = target;
    let mut out = Array3::zeros((th, tw, c));
    for ch in 0..c {
        let ch2 = a.slice(ndarray::s![.., .., ch]).to_owned();
        let r = blur2d(&resize2(&ch2, th, tw), 1);
        for y in 0..th {
            for x in 0..tw {
                out[(y, x, ch)] = r[[y, x]];
            }
        }
    }
    out
}

/// [1,4,6,4,1]/16 可分离模糊；radius 控制迭代次数
fn blur2d(a: &Array2<f32>, radius: usize) -> Array2<f32> {
    let mut cur = a.clone();
    for _ in 0..radius.max(1) {
        cur = blur_once(&cur);
    }
    cur
}
fn blur_once(a: &Array2<f32>) -> Array2<f32> {
    let (h, w) = a.dim();
    let standard = a.as_standard_layout();
    let a = standard.as_slice().unwrap();
    let k = [1f32, 4.0, 6.0, 4.0, 1.0];
    let mut tmp = Array2::zeros((h, w));
    for_rows(tmp.as_slice_mut().unwrap(), w, |y, row| {
        for (x, v) in row.iter_mut().enumerate() {
            let mut acc = 0.0;
            for (i, &kv) in k.iter().enumerate() {
                let xx = (x as isize + (i as isize - 2)).clamp(0, w as isize - 1) as usize;
                acc += a[y * w + xx] * kv;
            }
            *v = acc / 16.0;
        }
    });
    let tmp = tmp.as_slice().unwrap();
    let mut out = Array2::zeros((h, w));
    for_rows(out.as_slice_mut().unwrap(), w, |y, row| {
        for (x, v) in row.iter_mut().enumerate() {
            let mut acc = 0.0;
            for (i, &kv) in k.iter().enumerate() {
                let yy = (y as isize + (i as isize - 2)).clamp(0, h as isize - 1) as usize;
                acc += tmp[yy * w + x] * kv;
            }
            *v = acc / 16.0;
        }
    });
    out
}

/// 双线性 resize
fn resize2(a: &Array2<f32>, th: usize, tw: usize) -> Array2<f32> {
    let (h, w) = a.dim();
    if h == th && w == tw {
        return a.clone();
    }
    let mut out = Array2::zeros((th, tw));
    let sy = if th > 1 {
        (h - 1) as f32 / (th - 1).max(1) as f32
    } else {
        0.0
    };
    let sx = if tw > 1 {
        (w - 1) as f32 / (tw - 1).max(1) as f32
    } else {
        0.0
    };
    for y in 0..th {
        let gy = sy * y as f32;
        let y0 = gy.floor() as usize;
        let y1 = (y0 + 1).min(h - 1);
        let fy = gy - y0 as f32;
        for x in 0..tw {
            let gx = sx * x as f32;
            let x0 = gx.floor() as usize;
            let x1 = (x0 + 1).min(w - 1);
            let fx = gx - x0 as f32;
            let v = a[[y0, x0]] * (1.0 - fx) * (1.0 - fy)
                + a[[y0, x1]] * fx * (1.0 - fy)
                + a[[y1, x0]] * (1.0 - fx) * fy
                + a[[y1, x1]] * fx * fy;
            out[[y, x]] = v;
        }
    }
    out
}

/// 边缘密度图（0..1，Sobel 归一 + 羽化）：细节模型 ROI 用——平坦区 → 0，跳过细节推理（文档 §21.4）。
/// 取 RgbaImage 直接算（避免外部转换）。
pub fn edge_density_map(rgba: &RgbaImage) -> Array2<f32> {
    let (w, h) = rgba.dimensions();
    let mut lum: Array2<f32> = Array2::zeros((h as usize, w as usize));
    for y in 0..h {
        for x in 0..w {
            let p = rgba.get_pixel(x, y);
            lum[[y as usize, x as usize]] =
                (0.299 * p.0[0] as f32 + 0.587 * p.0[1] as f32 + 0.114 * p.0[2] as f32) / 255.0;
        }
    }
    let mut mag: Array2<f32> = Array2::zeros((h as usize, w as usize));
    if h > 2 && w > 2 {
        for y in 1..h - 1 {
            for x in 1..w - 1 {
                let gx = lum[[y as usize, (x + 1) as usize]] - lum[[y as usize, (x - 1) as usize]];
                let gy = lum[((y + 1) as usize, x as usize)] - lum[((y - 1) as usize, x as usize)];
                mag[[y as usize, x as usize]] = (gx * gx + gy * gy).sqrt();
            }
        }
    }
    let maxm = mag.iter().cloned().fold(0.0f32, f32::max).max(1e-6);
    blur2d(&mag.mapv(|v| (v / maxm).clamp(0.0, 1.0)), 1)
}

/// 生成 analysisMap 的像素级掩膜 PNG（flat 色块掩膜 + edge 边缘掩膜），≤256 分辨率。
/// 返回掩膜尺寸（供 analysisMap 记录 analysisWidth/Height + 坐标变换）。
pub fn write_analysis_masks(
    rgba: &RgbaImage,
    flat_path: &str,
    edge_path: &str,
) -> Result<(u32, u32), String> {
    let (w, h) = (rgba.width(), rgba.height());
    let longest = w.max(h).max(1);
    let scale = if longest > 256 {
        256.0 / longest as f32
    } else {
        1.0
    };
    let (tw, th) = (
        ((w as f32 * scale).round() as u32).max(1),
        ((h as f32 * scale).round() as u32).max(1),
    );
    let thumb = if scale < 1.0 {
        image::imageops::resize(rgba, tw, th, image::imageops::FilterType::Nearest)
    } else {
        rgba.clone()
    };
    let mut lum = Array2::zeros((th as usize, tw as usize));
    for y in 0..th {
        for x in 0..tw {
            let p = thumb.get_pixel(x, y);
            lum[[y as usize, x as usize]] =
                (0.299 * p.0[0] as f32 + 0.587 * p.0[1] as f32 + 0.114 * p.0[2] as f32) / 255.0;
        }
    }
    let mut flat: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(tw, th);
    let mut edge: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(tw, th);
    for y in 0..th {
        for x in 0..tw {
            // edge：Sobel 幅度
            let gx = if x > 0 && x + 1 < tw {
                lum[[y as usize, (x + 1) as usize]] - lum[[y as usize, (x - 1) as usize]]
            } else {
                0.0
            };
            let gy = if y > 0 && y + 1 < th {
                lum[[(y + 1) as usize, x as usize]] - lum[[(y - 1) as usize, x as usize]]
            } else {
                0.0
            };
            let e = (gx * gx + gy * gy).sqrt().min(1.0);
            edge.put_pixel(x, y, Luma([(e * 255.0) as u8]));
            // flat：3×3 局部方差低 → 白（色块内部）
            let (mut s, mut ss, mut n) = (0.0f32, 0.0f32, 0.0f32);
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    let yy = (y as i32 + dy).clamp(0, th as i32 - 1) as usize;
                    let xx = (x as i32 + dx).clamp(0, tw as i32 - 1) as usize;
                    let v = lum[[yy, xx]];
                    s += v;
                    ss += v * v;
                    n += 1.0;
                }
            }
            let mean = s / n;
            let var = (ss / n - mean * mean).max(0.0);
            let f = 1.0 - (var * 60.0).min(1.0);
            flat.put_pixel(x, y, Luma([(f * 255.0) as u8]));
        }
    }
    flat.save(flat_path)
        .map_err(|e| format!("写 flat mask 失败：{}", e))?;
    edge.save(edge_path)
        .map_err(|e| format!("写 edge mask 失败：{}", e))?;
    Ok((tw, th))
}

/* ============================ 双频段融合（大图用，更快）============================ */
/// 低频(颜色/结构)来自 main 的强模糊；高频按 weight 在 main/detail 间取。
/// 比 pyramid_fuse 快约 3x（只 2 次全图模糊），大图（4K+）用它避免融合阶段长时间卡顿。
/// 文档 §4.6 允许「或等价多频段融合」——这是其轻量版。
/// `prog` 按阶段回报 0..1（两次三通道模糊各占 ~40%，逐像素混合占 ~20%）——
/// 融合是超分全程最重的单线程 CPU 段，没有它进度条会长时间钉住不动。
pub fn fuse_2band(
    main: &Array3<f32>,
    detail: &Array3<f32>,
    weight: &Array2<f32>,
    prog: &dyn Fn(f32),
) -> Array3<f32> {
    let (h, w, c) = main.dim();
    prog(0.0);
    let low_main = blur3d(main, 2);
    prog(0.4);
    let low_det = blur3d(detail, 2);
    prog(0.8);
    let main = main.as_standard_layout();
    let detail = detail.as_standard_layout();
    let weight = weight.as_standard_layout();
    let (main, detail, weight) = (
        main.as_slice().unwrap(),
        detail.as_slice().unwrap(),
        weight.as_slice().unwrap(),
    );
    let (low_main, low_det) = (low_main.as_slice().unwrap(), low_det.as_slice().unwrap());
    let mut out = Array3::zeros((h, w, c));
    for_rows(out.as_slice_mut().unwrap(), w * c, |y, row| {
        for x in 0..w {
            let wi = weight[y * w + x].clamp(0.0, 1.0);
            for ch in 0..c {
                let i = (y * w + x) * c + ch;
                let lm = low_main[i];
                let hm = main[i] - lm;
                let hd = detail[i] - low_det[i];
                row[x * c + ch] = (lm + hm * (1.0 - wi) + hd * wi).clamp(0.0, 1.0);
            }
        }
    });
    prog(1.0);
    out
}

fn blur3d(a: &Array3<f32>, radius: usize) -> Array3<f32> {
    let (h, w, c) = a.dim();
    let mut cur = a.as_standard_layout().into_owned();
    let k = [1f32, 4.0, 6.0, 4.0, 1.0];
    for _ in 0..radius.max(1) {
        let input = cur.as_slice().unwrap();
        let mut tmp = Array3::zeros((h, w, c));
        for_rows(tmp.as_slice_mut().unwrap(), w * c, |y, row| {
            for x in 0..w {
                for ch in 0..c {
                    let mut acc = 0.0;
                    for (i, &kv) in k.iter().enumerate() {
                        let xx = (x as isize + (i as isize - 2)).clamp(0, w as isize - 1) as usize;
                        acc += input[(y * w + xx) * c + ch] * kv;
                    }
                    row[x * c + ch] = acc / 16.0;
                }
            }
        });
        let input = tmp.as_slice().unwrap();
        let mut out = Array3::zeros((h, w, c));
        for_rows(out.as_slice_mut().unwrap(), w * c, |y, row| {
            for (x, v) in row.iter_mut().enumerate() {
                let mut acc = 0.0;
                for (i, &kv) in k.iter().enumerate() {
                    let yy = (y as isize + (i as isize - 2)).clamp(0, h as isize - 1) as usize;
                    acc += input[yy * w * c + x] * kv;
                }
                *v = acc / 16.0;
            }
        });
        cur = out;
    }
    cur
}

/// 光晕抑制（文档 §16.3）：在强边处把融合结果向结构基带回收 30%，压掉边缘过冲/振铃；
/// 平滑与纹理区不动（不误伤合法高频）。保守默认，不改变整体观感。
pub fn suppress_halos(fused: &Array3<f32>, base: &Array3<f32>, edge: &Array2<f32>) -> Array3<f32> {
    let (h, w, c) = fused.dim();
    let fused = fused.as_standard_layout();
    let base = base.as_standard_layout();
    let edge = edge.as_standard_layout();
    let (fused, base, edge) = (
        fused.as_slice().unwrap(),
        base.as_slice().unwrap(),
        edge.as_slice().unwrap(),
    );
    let mut out = Array3::zeros((h, w, c));
    for_rows(out.as_slice_mut().unwrap(), w * c, |y, row| {
        for x in 0..w {
            for ch in 0..c {
                let i = (y * w + x) * c + ch;
                row[x * c + ch] = if edge[y * w + x] > 0.4 {
                    let d = fused[i] - base[i];
                    base[i] + d * 0.7
                } else {
                    fused[i]
                };
            }
        }
    });
    out
}

/// 生产质量守卫：限制细节分支相对主模型的逐像素偏移。
///
/// 双模型在渐变/平坦色块上最容易注入棋盘纹、彩边和假纹理；这些区域允许的偏移应很小，
/// 真正强边缘处再逐渐放宽。守卫不改变主模型，只约束附加细节，因此异常时天然退回稳定基带。
pub fn guard_detail_deviation(
    fused: &Array3<f32>,
    base: &Array3<f32>,
    edge: &Array2<f32>,
) -> Array3<f32> {
    let (h, w, c) = fused.dim();
    let fused = fused.as_standard_layout();
    let base = base.as_standard_layout();
    let edge = edge.as_standard_layout();
    let (fused, base, edge) = (
        fused.as_slice().unwrap(),
        base.as_slice().unwrap(),
        edge.as_slice().unwrap(),
    );
    let mut out = Array3::zeros((h, w, c));
    for_rows(out.as_slice_mut().unwrap(), w * c, |y, row| {
        for x in 0..w {
            let limit = 0.006 + 0.060 * edge[y * w + x].clamp(0.0, 1.0);
            for ch in 0..c {
                let i = (y * w + x) * c + ch;
                row[x * c + ch] = fused[i]
                    .clamp(base[i] - limit, base[i] + limit)
                    .clamp(0.0, 1.0);
            }
        }
    });
    out
}

/// 候选细节质量门控：在真正融合前逐像素检查候选模型。
///
/// - 大幅颜色漂移不作为“细节”注入；
/// - 与保真基底反相的强边会形成双描边，直接压低权重；
/// - 候选局部高频远高于基底时视为砂纸纹/振铃，只保留一小部分；
/// - 已经接近基底且边缘方向一致的高频不受影响。
///
/// 返回门控后的权重与被明显削弱（保留不足一半）的像素比例。
pub fn gate_candidate_weight(
    base: &Array3<f32>,
    candidate: &Array3<f32>,
    proposed: &Array2<f32>,
) -> (Array2<f32>, f32) {
    assert_eq!(base.dim(), candidate.dim());
    let (h, w, _) = base.dim();
    assert_eq!(proposed.dim(), (h, w));
    let mut out = proposed.clone();
    use std::sync::atomic::{AtomicUsize, Ordering};
    let considered_total = AtomicUsize::new(0);
    let rejected_total = AtomicUsize::new(0);
    let base = base.as_standard_layout();
    let candidate = candidate.as_standard_layout();
    let proposed = proposed.as_standard_layout();
    let (base, candidate, proposed) = (
        base.as_slice().unwrap(),
        candidate.as_slice().unwrap(),
        proposed.as_slice().unwrap(),
    );

    for_rows(out.as_slice_mut().unwrap(), w, |y, row| {
        let (mut considered, mut rejected) = (0usize, 0usize);
        for x in 0..w {
            let pw = proposed[y * w + x].clamp(0.0, 1.0);
            if pw <= 1e-5 {
                row[x] = 0.0;
                continue;
            }
            considered += 1;
            let bl = 0.299 * base[(y * w + x) * 3 + 0]
                + 0.587 * base[(y * w + x) * 3 + 1]
                + 0.114 * base[(y * w + x) * 3 + 2];
            let cl = 0.299 * candidate[(y * w + x) * 3 + 0]
                + 0.587 * candidate[(y * w + x) * 3 + 1]
                + 0.114 * candidate[(y * w + x) * 3 + 2];
            let mut rgb_delta = 0.0f32;
            let mut chroma_delta = 0.0f32;
            let mut clipped = false;
            for c in 0..3 {
                let b = base[(y * w + x) * 3 + c];
                let d = candidate[(y * w + x) * 3 + c];
                rgb_delta += (d - b).abs() / 3.0;
                chroma_delta += ((d - cl) - (b - bl)).abs() / 3.0;
                clipped |= (d < 0.003 || d > 0.997) && b > 0.02 && b < 0.98;
            }

            let smooth_reject = |v: f32, lo: f32, hi: f32| -> f32 {
                let t = ((v - lo) / (hi - lo)).clamp(0.0, 1.0);
                1.0 - t * t * (3.0 - 2.0 * t)
            };
            let mut confidence =
                smooth_reject(rgb_delta, 0.025, 0.14) * smooth_reject(chroma_delta, 0.010, 0.055);
            if clipped {
                confidence *= 0.55;
            }

            if y > 0 && y + 1 < h && x > 0 && x + 1 < w {
                let lum = |img: &[f32], yy: usize, xx: usize| {
                    0.299 * img[(yy * w + xx) * 3 + 0]
                        + 0.587 * img[(yy * w + xx) * 3 + 1]
                        + 0.114 * img[(yy * w + xx) * 3 + 2]
                };
                let base_lap = bl
                    - (lum(base, y - 1, x)
                        + lum(base, y + 1, x)
                        + lum(base, y, x - 1)
                        + lum(base, y, x + 1))
                        * 0.25;
                let cand_lap = cl
                    - (lum(candidate, y - 1, x)
                        + lum(candidate, y + 1, x)
                        + lum(candidate, y, x - 1)
                        + lum(candidate, y, x + 1))
                        * 0.25;
                if base_lap.abs() > 0.012
                    && cand_lap.abs() > 0.018
                    && base_lap.signum() != cand_lap.signum()
                {
                    confidence *= 0.18;
                }
                let inflation = cand_lap.abs() / (base_lap.abs() + 0.012);
                if inflation > 3.0 {
                    confidence *= (3.0 / inflation).clamp(0.12, 1.0);
                }
            }

            if confidence < 0.5 {
                rejected += 1;
            }
            row[x] = pw * confidence.clamp(0.0, 1.0);
        }
        considered_total.fetch_add(considered, Ordering::Relaxed);
        rejected_total.fetch_add(rejected, Ordering::Relaxed);
    });
    let considered = considered_total.load(Ordering::Relaxed);
    let rejected = rejected_total.load(Ordering::Relaxed);
    let ratio = if considered == 0 {
        0.0
    } else {
        rejected as f32 / considered as f32
    };
    (out, ratio)
}

// 横条限制临时滤波缓冲，不降低模型输入分辨率。半径以对应图像的像素计。
pub(crate) const POST_STRIP_ROWS: usize = 256;
const FLAT_SIGMA: f32 = 1.5;
const FLAT_RADIUS: usize = 5;
const FLAT_STD_FULL: f32 = 2.0 / 255.0;
const FLAT_STD_ZERO: f32 = 6.0 / 255.0;
const PLANE_RESIDUAL_FULL: f32 = 1.0 / 255.0;
const PLANE_RESIDUAL_ZERO: f32 = 3.0 / 255.0;
const PLANE_MAX_SLOPE: f32 = 16.0 / 255.0;
const HARD_DELTA: f32 = 24.0 / 255.0;
const FLAT_EROSION: usize = 2;
const RESIDUAL_SIGMA: f32 = 1.0;
const RESIDUAL_RADIUS: usize = 3;
pub(crate) const EDGE_MARGIN: f32 = 2.0 / 255.0;
const FUSION_HALO: usize = 8; // 梯度 1 + 两次半径 2 模糊共 5，留 3 像素余量。

/// 融合的全局归一化不随横条改变；临时掩膜、候选门控和模糊均只分配当前横条。
pub(crate) fn fuse_guarded_strips(
    main: &mut Array3<f32>,
    detail: &Array3<f32>,
    weight: f32,
    adjust: &dyn Fn(&mut Array2<f32>, usize),
    progress: &dyn Fn(f32),
) -> f32 {
    fuse_guarded_rows(main, detail, weight, adjust, progress, POST_STRIP_ROWS)
}

fn fuse_guarded_rows(
    main: &mut Array3<f32>,
    detail: &Array3<f32>,
    weight: f32,
    adjust: &dyn Fn(&mut Array2<f32>, usize),
    progress: &dyn Fn(f32),
    rows: usize,
) -> f32 {
    assert_eq!(main.dim(), detail.dim());
    let (h, w, _) = main.dim();
    let lum = |a: &[f32], y: usize, x: usize| {
        0.299 * a[(y * w + x) * 3 + 0]
            + 0.587 * a[(y * w + x) * 3 + 1]
            + 0.114 * a[(y * w + x) * 3 + 2]
    };
    let mag = |a: &[f32], y: usize, x: usize| {
        (lum(a, y, x + 1) - lum(a, y, x - 1)).hypot(lum(a, y + 1, x) - lum(a, y - 1, x))
    };
    let mut maximum = 1e-6f32;
    for y in 1..h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            maximum = maximum.max(mag(main.as_slice().unwrap(), y, x));
        }
    }
    let (mut rejected, mut considered, mut core_start) = (0usize, 0usize, 0usize);
    filter_strips(main, rows, FUSION_HALO, |a, start| {
        let bh = a.dim().0;
        let det = detail.slice(s![start..start + bh, .., ..]).to_owned();
        let base = a.to_owned();
        let mut m = Array2::<f32>::zeros((bh, w));
        for_rows(m.as_slice_mut().unwrap(), w, |y, row| {
            if y == 0 || y + 1 >= bh {
                return;
            }
            for x in 1..w.saturating_sub(1) {
                row[x] =
                    ((mag(a.as_slice().unwrap(), y, x) / maximum - 0.08) / 0.92).clamp(0.0, 1.0);
            }
        });
        let mask = blur2d(&m, 2);
        let proposed = mask.mapv(|v| v * weight);
        let (mut gated, _) = gate_candidate_weight(&base, &det, &proposed);
        let core_end = (core_start + rows.max(1)).min(h);
        let proposed_pixels = proposed.as_slice().unwrap();
        let gated_pixels = gated.as_slice().unwrap();
        for y in core_start - start..core_end - start {
            for x in 0..w {
                let pw = proposed_pixels[y * w + x];
                if pw > 1e-5 {
                    considered += 1;
                    rejected += usize::from(gated_pixels[y * w + x] < pw * 0.5);
                }
            }
        }
        adjust(&mut gated, start);
        let fused = fuse_2band(&base, &det, &gated, &|_| {});
        let mut guarded = fused;
        let base = base.as_slice().unwrap();
        let mask = mask.as_slice().unwrap();
        for_rows(guarded.as_slice_mut().unwrap(), w * 3, |y, row| {
            for x in 0..w {
                let edge = mask[y * w + x];
                let limit = 0.006 + 0.060 * edge.clamp(0.0, 1.0);
                for ch in 0..3 {
                    let b = base[(y * w + x) * 3 + ch];
                    let v = &mut row[x * 3 + ch];
                    if edge > 0.4 {
                        let d = *v - b;
                        *v = b + d * 0.7;
                    }
                    *v = v.clamp(b - limit, b + limit).clamp(0.0, 1.0);
                }
            }
        });
        core_start = core_end;
        progress(core_end as f32 / h.max(1) as f32);
        guarded
    });
    rejected as f32 / considered.max(1) as f32
}

fn smooth_fall(value: f32, full: f32, zero: f32) -> f32 {
    let t = ((value - full) / (zero - full)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// 原图 RGB 分别拟合平面，兼顾亮度和色度；等亮异色硬边也不能抹平。
pub(crate) fn flat_weights(source: &RgbaImage) -> Array2<f32> {
    let (w, h) = (source.width() as usize, source.height() as usize);
    let mut raw = Array2::<f32>::zeros((h, w));
    let padded = ImageBuffer::from_fn(w as u32 + 2, h as u32 + 2, |x, y| {
        *source.get_pixel(
            x.saturating_sub(1).min(w as u32 - 1),
            y.saturating_sub(1).min(h as u32 - 1),
        )
    });
    let source = &padded;
    for_rows(raw.as_slice_mut().unwrap(), w, |row_y, row| {
        let y = row_y + 1;
        for x in 1..=w {
            let (mut sum, mut dx, mut dy) = ([0.0f32; 3], [0.0f32; 3], [0.0f32; 3]);
            let (mut valid, mut hard) = (true, false);
            for yy in y - 1..=y + 1 {
                for xx in x - 1..=x + 1 {
                    let p = source.get_pixel(xx as u32, yy as u32);
                    valid &= p[3] == 255;
                    for c in 0..3 {
                        let v = p[c] as f32 / 255.0;
                        sum[c] += v;
                        dx[c] += v * (xx as f32 - x as f32);
                        dy[c] += v * (yy as f32 - y as f32);
                        if xx < x + 1 {
                            hard |= (p[c] as f32
                                - source.get_pixel(xx as u32 + 1, yy as u32)[c] as f32)
                                .abs()
                                / 255.0
                                >= HARD_DELTA;
                        }
                        if yy < y + 1 {
                            hard |= (p[c] as f32
                                - source.get_pixel(xx as u32, yy as u32 + 1)[c] as f32)
                                .abs()
                                / 255.0
                                >= HARD_DELTA;
                        }
                    }
                }
            }
            if !valid || hard {
                continue;
            }
            let (mut std, mut residual, mut slope) = (0.0f32, 0.0f32, 0.0f32);
            for c in 0..3 {
                let (mean, gx, gy) = (sum[c] / 9.0, dx[c] / 6.0, dy[c] / 6.0);
                let (mut variance, mut error) = (0.0, 0.0);
                for yy in y - 1..=y + 1 {
                    for xx in x - 1..=x + 1 {
                        let v = source.get_pixel(xx as u32, yy as u32)[c] as f32 / 255.0 - mean;
                        variance += v * v;
                        let r = v - gx * (xx as f32 - x as f32) - gy * (yy as f32 - y as f32);
                        error += r * r;
                    }
                }
                std = std.max((variance / 9.0).sqrt());
                residual = residual.max((error / 9.0).sqrt());
                slope = slope.max(gx.hypot(gy));
            }
            row[x - 1] = smooth_fall(std, FLAT_STD_FULL, FLAT_STD_ZERO).max(
                smooth_fall(residual, PLANE_RESIDUAL_FULL, PLANE_RESIDUAL_ZERO)
                    * smooth_fall(slope, PLANE_MAX_SLOPE * 0.75, PLANE_MAX_SLOPE),
            );
        }
    });
    // 源尺度收缩后再映射；双线性羽化不会侵入硬边。
    let mut eroded = raw.clone();
    let raw = raw.as_slice().unwrap();
    for_rows(eroded.as_slice_mut().unwrap(), w, |y, row| {
        for x in 0..w {
            let mut value = 1.0f32;
            for yy in y.saturating_sub(FLAT_EROSION)..=(y + FLAT_EROSION).min(h - 1) {
                for xx in x.saturating_sub(FLAT_EROSION)..=(x + FLAT_EROSION).min(w - 1) {
                    value = value.min(raw[yy * w + xx]);
                }
            }
            row[x] = value;
        }
    });
    eroded
}

/// 像素中心坐标；边界复制，正权双线性本身不产生过冲。
pub(crate) fn linear_axis(index: usize, src: usize, dst: usize) -> (usize, usize, f32) {
    let p = ((index as f64 + 0.5) * src as f64 / dst as f64 - 0.5).clamp(0.0, (src - 1) as f64);
    let lo = p.floor() as usize;
    (lo, (lo + 1).min(src - 1), (p - lo as f64) as f32)
}

fn sample2(a: &Array2<f32>, y: usize, x: usize, h: usize, w: usize) -> f32 {
    let (sh, sw) = a.dim();
    let (y0, y1, fy) = linear_axis(y, sh, h);
    let (x0, x1, fx) = linear_axis(x, sw, w);
    (a[(y0, x0)] * (1.0 - fx) + a[(y0, x1)] * fx) * (1.0 - fy)
        + (a[(y1, x0)] * (1.0 - fx) + a[(y1, x1)] * fx) * fy
}

pub(crate) fn sample_linear(
    a: ArrayView3<'_, f32>,
    y: usize,
    x: usize,
    h: usize,
    w: usize,
    c: usize,
) -> f32 {
    let (sh, sw, _) = a.dim();
    let (y0, y1, fy) = linear_axis(y, sh, h);
    let (x0, x1, fx) = linear_axis(x, sw, w);
    (a[(y0, x0, c)] * (1.0 - fx) + a[(y0, x1, c)] * fx) * (1.0 - fy)
        + (a[(y1, x0, c)] * (1.0 - fx) + a[(y1, x1, c)] * fx) * fy
}

/// 缩小用精确面积覆盖；放大用 Catmull-Rom，钳制到中心相邻 2×2 像素范围。
fn axis_weights(src: usize, dst: usize) -> Vec<Vec<(usize, f32)>> {
    (0..dst)
        .map(|i| {
            if dst <= src {
                let a = i as f64 * src as f64 / dst as f64;
                let b = (i + 1) as f64 * src as f64 / dst as f64;
                (a.floor() as usize..(b.ceil() as usize).min(src))
                    .map(|j| {
                        (
                            j,
                            ((b.min((j + 1) as f64) - a.max(j as f64)) / (b - a)) as f32,
                        )
                    })
                    .collect()
            } else {
                let p = (i as f64 + 0.5) * src as f64 / dst as f64 - 0.5;
                let base = p.floor() as isize;
                (-1..=2)
                    .map(|d| {
                        let t = (p - (base + d) as f64).abs() as f32;
                        let weight = if t < 1.0 {
                            1.5 * t * t * t - 2.5 * t * t + 1.0
                        } else if t < 2.0 {
                            -0.5 * t * t * t + 2.5 * t * t - 4.0 * t + 2.0
                        } else {
                            0.0
                        };
                        ((base + d).clamp(0, src as isize - 1) as usize, weight)
                    })
                    .collect()
            }
        })
        .collect()
}

pub(crate) fn resize_array(a: ArrayView3<'_, f32>, th: usize, tw: usize) -> Array3<f32> {
    let (h, w, c) = a.dim();
    assert!(h > 0 && w > 0 && th > 0 && tw > 0);
    let standard = a.as_standard_layout();
    let input = standard.as_slice().unwrap();
    let (xs, ys) = (axis_weights(w, tw), axis_weights(h, th));
    let mut out = Array3::<f32>::zeros((th, tw, c));
    let clamp = tw >= w && th >= h && (tw > w || th > h);
    let x_axes: Vec<_> = (0..tw).map(|x| linear_axis(x, w, tw)).collect();
    for_rows(out.as_slice_mut().unwrap(), tw * c, |y, row| {
        // 输出行直接作累加器；每个像素仍按原先的 sy/sx 顺序求和。
        for &(sy, wy) in &ys[y] {
            for x in 0..tw {
                for ch in 0..c {
                    let mut value = 0.0;
                    for &(sx, wx) in &xs[x] {
                        value += input[(sy * w + sx) * c + ch] * wx;
                    }
                    row[x * c + ch] += value * wy;
                }
            }
        }
        if clamp {
            let (y0, y1, _) = linear_axis(y, h, th);
            for x in 0..tw {
                let (x0, x1, _) = x_axes[x];
                for ch in 0..c {
                    let v = [
                        input[(y0 * w + x0) * c + ch],
                        input[(y0 * w + x1) * c + ch],
                        input[(y1 * w + x0) * c + ch],
                        input[(y1 * w + x1) * c + ch],
                    ];
                    row[x * c + ch] = row[x * c + ch].clamp(
                        v.iter().copied().fold(f32::INFINITY, f32::min),
                        v.iter().copied().fold(f32::NEG_INFINITY, f32::max),
                    );
                }
            }
        }
    });
    out
}

/// 保留下一条需要的原始 halo，不能读取上一条已改过的像素。
fn filter_strips(
    a: &mut Array3<f32>,
    rows: usize,
    halo: usize,
    mut filter: impl FnMut(ArrayView3<'_, f32>, usize) -> Array3<f32>,
) {
    let (h, _, _) = a.dim();
    let mut carry: Option<(usize, Array3<f32>)> = None;
    for top in (0..h).step_by(rows.max(1)) {
        let end = (top + rows.max(1)).min(h);
        let start = top.saturating_sub(halo);
        let bottom = (end + halo).min(h);
        let mut input = a.slice(s![start..bottom, .., ..]).to_owned();
        if let Some((old_start, old)) = &carry {
            let from = start.max(*old_start);
            input
                .slice_mut(s![from - start..top - start, .., ..])
                .assign(&old.slice(s![from - old_start..top - old_start, .., ..]));
        }
        let keep = end.saturating_sub(halo);
        carry = Some((
            keep,
            input
                .slice(s![keep - start..end - start, .., ..])
                .to_owned(),
        ));
        let result = filter(input.view(), start);
        a.slice_mut(s![top..end, .., ..]).assign(&result.slice(s![
            top - start..end - start,
            ..,
            ..
        ]));
    }
}

fn gaussian_rgb(a: ArrayView3<'_, f32>, sigma: f32, radius: usize) -> Array3<f32> {
    let (h, w, c) = a.dim();
    let standard = a.as_standard_layout();
    let input = standard.as_slice().unwrap();
    let mut kernel: Vec<f32> = (0..radius * 2 + 1)
        .map(|i| (-0.5 * ((i as f32 - radius as f32) / sigma).powi(2)).exp())
        .collect();
    let sum: f32 = kernel.iter().sum();
    for v in &mut kernel {
        *v /= sum;
    }
    let mut tmp = Array3::<f32>::zeros((h, w, c));
    let mut out = Array3::<f32>::zeros((h, w, c));
    for_rows(tmp.as_slice_mut().unwrap(), w * c, |y, row| {
        for x in 0..w {
            for ch in 0..c {
                let mut v = 0.0;
                for (i, k) in kernel.iter().enumerate() {
                    let xx = (x as isize + i as isize - radius as isize).clamp(0, w as isize - 1)
                        as usize;
                    v += input[(y * w + xx) * c + ch] * k;
                }
                row[x * c + ch] = v;
            }
        }
    });
    let tmp = tmp.as_slice().unwrap();
    for_rows(out.as_slice_mut().unwrap(), w * c, |y, row| {
        for (x, v) in row.iter_mut().enumerate() {
            for (i, k) in kernel.iter().enumerate() {
                let yy =
                    (y as isize + i as isize - radius as isize).clamp(0, h as isize - 1) as usize;
                *v += tmp[yy * w * c + x] * k;
            }
        }
    });
    out
}

pub(crate) fn smooth_flat_areas(output: &mut Array3<f32>, source: &RgbaImage) {
    smooth_flat_strips(output, source, POST_STRIP_ROWS);
}

fn smooth_flat_strips(output: &mut Array3<f32>, source: &RgbaImage, rows: usize) {
    let weights = flat_weights(source);
    let (sh, sw) = weights.dim();
    let weights = weights.as_slice().unwrap();
    let (h, w, c) = output.dim();
    let xs: Vec<_> = (0..w).map(|x| linear_axis(x, sw, w)).collect();
    filter_strips(output, rows, FLAT_RADIUS, |a, start| {
        let mut low = gaussian_rgb(a, FLAT_SIGMA, FLAT_RADIUS);
        let input = a.as_slice().unwrap();
        for_rows(low.as_slice_mut().unwrap(), w * c, |y, row| {
            let (y0, y1, fy) = linear_axis(y + start, sh, h);
            for x in 0..w {
                let (x0, x1, fx) = xs[x];
                let weight = (weights[y0 * sw + x0] * (1.0 - fx) + weights[y0 * sw + x1] * fx)
                    * (1.0 - fy)
                    + (weights[y1 * sw + x0] * (1.0 - fx) + weights[y1 * sw + x1] * fx) * fy;
                for ch in 0..c {
                    let original = input[(y * w + x) * c + ch];
                    row[x * c + ch] = if weight == 0.0 {
                        original
                    } else {
                        original + (row[x * c + ch] - original) * weight
                    };
                }
            }
        });
        low
    });
}

pub(crate) fn source_bounds(source: &RgbaImage, y: usize, x: usize) -> ([f32; 3], [f32; 3]) {
    let (mut low, mut high) = ([1.0f32; 3], [0.0f32; 3]);
    for yy in y.saturating_sub(1)..=(y + 1).min(source.height() as usize - 1) {
        for xx in x.saturating_sub(1)..=(x + 1).min(source.width() as usize - 1) {
            for c in 0..3 {
                let v = source.get_pixel(xx as u32, yy as u32)[c] as f32 / 255.0;
                low[c] = low[c].min(v);
                high[c] = high[c].max(v);
            }
        }
    }
    (low, high)
}

struct EdgeConstraints {
    mask: Vec<f32>,
    bounds: Vec<([f32; 3], [f32; 3])>,
    width: usize,
}

fn edge_constraints(source: &RgbaImage) -> EdgeConstraints {
    let (sh, sw) = (source.height() as usize, source.width() as usize);
    let mut rgb = Array3::zeros((sh, sw, 3));
    let pixels = source.as_raw();
    for_rows(rgb.as_slice_mut().unwrap(), sw * 3, |y, row| {
        for x in 0..sw {
            for c in 0..3 {
                row[x * 3 + c] = pixels[(y * sw + x) * 4 + c] as f32 / 255.0;
            }
        }
    });
    let mask = hard_edge_mask(&rgb);
    let mut bounds = vec![([0.0; 3], [0.0; 3]); sh * sw];
    for_rows(&mut bounds, sw, |y, row| {
        for (x, p) in row.iter_mut().enumerate() {
            *p = source_bounds(source, y, x);
        }
    });
    EdgeConstraints {
        mask: mask.into_raw_vec_and_offset().0,
        bounds,
        width: sw,
    }
}

fn clamp_edge_pixel(value: f32, y: usize, x: usize, c: usize, limits: &EdgeConstraints) -> f32 {
    let i = y * limits.width + x;
    if limits.mask[i] <= 0.0 {
        value
    } else {
        let (low, high) = limits.bounds[i];
        value
            .clamp(low[c] - EDGE_MARGIN, high[c] + EDGE_MARGIN)
            .clamp(0.0, 1.0)
    }
}

pub(crate) fn clamp_source_edges(output: &mut Array3<f32>, source: &RgbaImage) {
    let (h, w, _) = output.dim();
    let (sh, sw) = (source.height() as usize, source.width() as usize);
    let limits = edge_constraints(source);
    let xs: Vec<_> = (0..w)
        .map(|x| (((x as f64 + 0.5) * sw as f64 / w as f64).floor() as usize).min(sw - 1))
        .collect();
    for_rows(output.as_slice_mut().unwrap(), w * 3, |y, row| {
        let sy = (((y as f64 + 0.5) * sh as f64 / h as f64).floor() as usize).min(sh - 1);
        for x in 0..w {
            for c in 0..3 {
                row[x * 3 + c] = clamp_edge_pixel(row[x * 3 + c], sy, xs[x], c, &limits);
            }
        }
    });
}

/// 面积平均缩回原图，平滑残差后连续回投；不再给 4×4 块加常数。
/// scale 保留调用兼容，实际映射取输出/原图尺寸，非整数倍率也成立。
pub fn enforce_source_consistency(
    output: &mut Array3<f32>,
    source: &RgbaImage,
    scale: u32,
    strength: f32,
    candidate_rejected_ratio: f32,
) -> FidelityReport {
    use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
    let (h, w, c) = output.dim();
    let (sw, sh) = (source.width() as usize, source.height() as usize);
    if c != 3 || scale == 0 || w == 0 || h == 0 || sw == 0 || sh == 0 {
        return FidelityReport {
            candidate_rejected_ratio,
            ..FidelityReport::default()
        };
    }
    let mut residual = resize_array(output.view(), sh, sw);
    let pixels = &source.as_raw()[..sw * sh * 4];
    let (mut before_sum, mut visible) = (0.0f64, 0usize);
    let residual_pixels = residual.as_slice_mut().unwrap();
    // 浮点求和仍严格按原来的 y/x/ch 顺序，不能按线程分组归约。
    for (i, p) in pixels.chunks_exact(4).enumerate() {
        visible += usize::from(p[3] > 0);
        for ch in 0..3 {
            let v = &mut residual_pixels[i * 3 + ch];
            let delta = p[ch] as f32 / 255.0 - *v;
            if p[3] > 0 {
                before_sum += delta.abs() as f64;
            }
            *v = if p[3] > 0 { delta } else { 0.0 };
        }
    }
    filter_strips(&mut residual, POST_STRIP_ROWS, RESIDUAL_RADIUS, |a, _| {
        gaussian_rgb(a, RESIDUAL_SIGMA, RESIDUAL_RADIUS)
    });
    for_rows(residual.as_slice_mut().unwrap(), sw * 3, |y, row| {
        for x in 0..sw {
            let (low, high) = source_bounds(source, y, x);
            let edge = (0..3).map(|c| high[c] - low[c]).fold(0.0f32, f32::max);
            let err = (0..3).map(|c| row[x * 3 + c].abs()).sum::<f32>() / 3.0;
            let trigger = 1.0 - smooth_fall(err, 0.006 + 0.022 * edge, 0.061 + 0.022 * edge);
            for ch in 0..3 {
                row[x * 3 + ch] = (row[x * 3 + ch] * strength.clamp(0.0, 1.0) * trigger)
                    .clamp(-0.035 - 0.070 * edge, 0.035 + 0.070 * edge);
            }
        }
    });
    let limits = edge_constraints(source);
    let residual = residual.as_slice().unwrap();
    let xs: Vec<_> = (0..w).map(|x| linear_axis(x, sw, w)).collect();
    let sx: Vec<_> = (0..w)
        .map(|x| (((x as f64 + 0.5) * sw as f64 / w as f64).floor() as usize).min(sw - 1))
        .collect();
    let corrected = AtomicUsize::new(0);
    let maximum = AtomicU32::new(0);
    for_rows(output.as_slice_mut().unwrap(), w * 3, |y, row| {
        let (y0, y1, fy) = linear_axis(y, sh, h);
        let sy = (((y as f64 + 0.5) * sh as f64 / h as f64).floor() as usize).min(sh - 1);
        let (mut n, mut max_delta) = (0usize, 0.0f32);
        for x in 0..w {
            let (x0, x1, fx) = xs[x];
            let mut changed = false;
            for ch in 0..3 {
                let correction = (residual[(y0 * sw + x0) * 3 + ch] * (1.0 - fx)
                    + residual[(y0 * sw + x1) * 3 + ch] * fx)
                    * (1.0 - fy)
                    + (residual[(y1 * sw + x0) * 3 + ch] * (1.0 - fx)
                        + residual[(y1 * sw + x1) * 3 + ch] * fx)
                        * fy;
                let v = &mut row[x * 3 + ch];
                let before = *v;
                *v = clamp_edge_pixel(
                    (before + correction).clamp(0.0, 1.0),
                    sy,
                    sx[x],
                    ch,
                    &limits,
                );
                let delta = (*v - before).abs();
                changed |= delta > 1e-5;
                max_delta = max_delta.max(delta);
            }
            n += usize::from(changed);
        }
        // 正的有限绝对差：按位最大值等价于 f32::max；NaN 已由原来的 max 忽略。
        corrected.fetch_add(n, Ordering::Relaxed);
        maximum.fetch_max(max_delta.to_bits(), Ordering::Relaxed);
    });
    let after = resize_array(output.view(), sh, sw);
    let after = after.as_slice().unwrap();
    let mut after_sum = 0.0f64;
    for (i, p) in pixels.chunks_exact(4).enumerate() {
        if p[3] == 0 {
            continue;
        }
        for ch in 0..3 {
            after_sum += (p[ch] as f32 / 255.0 - after[i * 3 + ch]).abs() as f64;
        }
    }
    let denom = (visible.max(1) * 3) as f64;
    let source_mae_before = (before_sum / denom) as f32;
    let source_mae_after = (after_sum / denom) as f32;
    FidelityReport {
        source_mae_before,
        source_mae_after,
        corrected_block_ratio: corrected.load(Ordering::Relaxed) as f32 / (h * w).max(1) as f32,
        candidate_rejected_ratio,
        max_correction: f32::from_bits(maximum.load(Ordering::Relaxed)),
        score: (1.0 - source_mae_after * 12.0).clamp(0.0, 1.0),
    }
}

/// 轻量输出锐化（文档 §17 USM）：仅在有边缘处增强高频，平坦色块内部不锐化（避免噪点/色带）。
pub fn unsharp(img: &Array3<f32>, edge: &Array2<f32>, amount: f32) -> Array3<f32> {
    let (h, w, c) = img.dim();
    let blur = blur3d(img, 1);
    let mut out = img.clone();
    for y in 0..h {
        for x in 0..w {
            let g = edge[[y, x]].clamp(0.0, 1.0);
            for ch in 0..c {
                let high = img[(y, x, ch)] - blur[(y, x, ch)];
                out[(y, x, ch)] = (img[(y, x, ch)] + amount * high * g).clamp(0.0, 1.0);
            }
        }
    }
    out
}

/* ============================ 单测 ============================ */
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn p14_consistency_supports_noninteger_output() {
        let src = ImageBuffer::from_pixel(7, 5, image::Rgba([80, 110, 140, 255]));
        let mut out = Array3::from_shape_fn((17, 23, 3), |(_, _, c)| {
            [80.0, 110.0, 140.0][c] / 255.0 + 0.08
        });
        let rep = enforce_source_consistency(&mut out, &src, 4, 0.92, 0.25);
        assert!(rep.source_mae_before > 0.07, "必须测量实际非整数尺寸");
        assert!(rep.source_mae_after < rep.source_mae_before * 0.7);
        assert!(rep.corrected_block_ratio > 0.99);
        assert_eq!(rep.candidate_rejected_ratio, 0.25);
    }

    #[test]
    fn p14_area_resampling_and_clamped_interpolation_include_alpha() {
        // 三个等宽单元压到两个：权重分别为 2/3、1/3，Alpha 同样面积平均。
        let a = Array3::from_shape_vec(
            (1, 3, 4),
            vec![0.0, 0.2, 0.4, 0.0, 0.6, 0.5, 0.4, 1.0, 0.3, 0.8, 0.4, 0.0],
        )
        .unwrap();
        let small = resize_array(a.view(), 1, 2);
        assert!((small[(0, 0, 0)] - 0.2).abs() < 1e-6);
        assert!((small[(0, 1, 0)] - 0.4).abs() < 1e-6);
        assert!((small[(0, 0, 3)] - 1.0 / 3.0).abs() < 1e-6);
        assert!((small[(0, 1, 3)] - 1.0 / 3.0).abs() < 1e-6);
        let step =
            Array3::from_shape_fn(
                (5, 7, 4),
                |(y, x, c)| if (x + 2 * y + c) % 4 == 0 { 0.9 } else { 0.1 },
            );
        for (h, w) in [(5, 7), (19, 27), (29, 43)] {
            let out = resize_array(step.view(), h, w);
            assert_eq!(out.dim(), (h, w, 4));
            for y in 0..h {
                for x in 0..w {
                    for c in 0..4 {
                        let (y0, y1, _) = linear_axis(y, 5, h);
                        let (x0, x1, _) = linear_axis(x, 7, w);
                        let values = [
                            step[(y0, x0, c)],
                            step[(y0, x1, c)],
                            step[(y1, x0, c)],
                            step[(y1, x1, c)],
                        ];
                        assert!(
                            out[(y, x, c)]
                                >= values.iter().copied().fold(f32::INFINITY, f32::min) - 1e-6
                        );
                        assert!(
                            out[(y, x, c)]
                                <= values.iter().copied().fold(f32::NEG_INFINITY, f32::max) + 1e-6
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn p14_flat_smoothing_preserves_zero_weight_edges_and_chroma() {
        let source = ImageBuffer::from_fn(32, 24, |x, _| {
            if x < 16 {
                image::Rgba([20, 100, 180, 255])
            } else {
                image::Rgba([180, 40, 30, 255])
            }
        });
        let weights = flat_weights(&source);
        let mut out = Array3::from_shape_fn((96, 128, 3), |(y, x, c)| {
            ((x * 3 + y * 7 + c) % 31) as f32 / 31.0
        });
        let before = out.clone();
        smooth_flat_areas(&mut out, &source);
        let mut untouched = 0;
        for y in 0..96 {
            for x in 0..128 {
                if sample2(&weights, y, x, 96, 128) == 0.0 {
                    for c in 0..3 {
                        assert_eq!(out[(y, x, c)].to_bits(), before[(y, x, c)].to_bits());
                    }
                    untouched += 1;
                }
            }
        }
        assert!(untouched >= 96 * 16, "硬边附近必须留下足够的零权重保护带");
        assert_eq!(weights[(12, 15)], 0.0);
        assert!(weights[(12, 5)] > 0.99);
    }

    #[test]
    fn p14_flat_gradient_checkerboard_is_near_bilinear_reference() {
        let source = ImageBuffer::from_fn(48, 40, |x, y| {
            image::Rgba([(60 + x + y) as u8, (100 + x) as u8, 130, 255])
        });
        let src = Array3::from_shape_fn((40, 48, 3), |(y, x, c)| {
            source.get_pixel(x as u32, y as u32)[c] as f32 / 255.0
        });
        let base = Array3::from_shape_fn((160, 192, 3), |(y, x, c)| {
            sample_linear(src.view(), y, x, 160, 192, c)
        });
        for period in [2, 4] {
            let mut out = Array3::from_shape_fn((160, 192, 3), |(y, x, c)| {
                base[(y, x, c)]
                    + if (x / (period / 2) + y / (period / 2)) % 2 == 0 {
                        0.04
                    } else {
                        -0.04
                    }
            });
            smooth_flat_areas(&mut out, &source);
            let lap = |a: &Array3<f32>| {
                let mut sum = 0.0f64;
                for y in 16..144 {
                    for x in 16..176 {
                        sum += (4.0 * a[(y, x, 0)]
                            - a[(y - 1, x, 0)]
                            - a[(y + 1, x, 0)]
                            - a[(y, x - 1, 0)]
                            - a[(y, x + 1, 0)])
                            .abs() as f64;
                    }
                }
                sum / (128 * 160) as f64
            };
            let hf = lap(&out);
            assert!(
                hf <= lap(&base) * 3.0 + 0.001,
                "周期 {period} 高频 {hf} 未接近双线性参照"
            );
            let mean_delta = out
                .slice(s![16..144, 16..176, ..])
                .iter()
                .zip(base.slice(s![16..144, 16..176, ..]).iter())
                .map(|(a, b)| (a - b).abs())
                .sum::<f32>()
                / (128 * 160 * 3) as f32;
            assert!(mean_delta < 0.0003, "低频色调不能漂移：{mean_delta}");
        }
    }

    #[test]
    fn p14_strips_match_whole_filters_and_fusion() {
        let source = ImageBuffer::from_fn(31, 29, |x, y| {
            image::Rgba([(50 + x + y) as u8, 100, 130, 255])
        });
        let model = Array3::from_shape_fn((116, 124, 3), |(y, x, c)| {
            0.3 + ((x * 17 + y * 31 + c * 7) % 57) as f32 / 300.0
        });
        let mut whole = model.clone();
        smooth_flat_strips(&mut whole, &source, 116);
        for rows in [1, 3, 17, 32] {
            let mut strips = model.clone();
            smooth_flat_strips(&mut strips, &source, rows);
            let max = strips
                .iter()
                .zip(whole.iter())
                .map(|(a, b)| (a - b).abs())
                .fold(0.0f32, f32::max);
            assert!(max <= 1e-6, "去纹理横条 {rows} 与整图差异 {max}");
        }
        let detail = model.mapv(|v| (v * 1.03 + 0.01).min(1.0));
        let mut whole = model.clone();
        let rejected = fuse_guarded_rows(&mut whole, &detail, 0.25, &|_, _| {}, &|_| {}, 116);
        // 与既有整图语义比较，避免只检验横条函数自己的两个参数。
        let mask = content_mask(&model);
        let (gate, expected_rejected) =
            gate_candidate_weight(&model, &detail, &mask.mapv(|v| v * 0.25));
        let raw = fuse_2band(&model, &detail, &gate, &|_| {});
        let expected = guard_detail_deviation(&suppress_halos(&raw, &model, &mask), &model, &mask);
        assert!((rejected - expected_rejected).abs() < 1e-6);
        assert!(whole
            .iter()
            .zip(expected.iter())
            .all(|(a, b)| (a - b).abs() <= 1e-6));
        for rows in [1, 3, 17, 32] {
            let mut strips = model.clone();
            let ratio = fuse_guarded_rows(&mut strips, &detail, 0.25, &|_, _| {}, &|_| {}, rows);
            let max = strips
                .iter()
                .zip(whole.iter())
                .map(|(a, b)| (a - b).abs())
                .fold(0.0f32, f32::max);
            assert!(max <= 1e-6, "融合横条 {rows} 与整图差异 {max}");
            assert!((ratio - rejected).abs() < 1e-6);
        }
    }

    #[test]
    fn p14_residual_has_no_four_pixel_steps_and_counts_output_pixels() {
        let source = ImageBuffer::from_pixel(16, 8, image::Rgba([100, 110, 120, 255]));
        let mut out = Array3::from_shape_fn((29, 59, 3), |(_, x, c)| {
            [100.0, 110.0, 120.0][c] / 255.0 + 0.02 + 0.08 * x as f32 / 58.0
        });
        let before = out.clone();
        let rep = enforce_source_consistency(&mut out, &source, 4, 0.92, 0.0);
        assert!(rep.source_mae_after < rep.source_mae_before);
        let mut count = 0;
        let mut max_step = 0.0f32;
        for y in 0..29 {
            for x in 0..59 {
                if (0..3).any(|c| (before[(y, x, c)] - out[(y, x, c)]).abs() > 1e-5) {
                    count += 1;
                }
                if x > 0 {
                    max_step = max_step.max(
                        ((out[(y, x, 0)] - before[(y, x, 0)])
                            - (out[(y, x - 1, 0)] - before[(y, x - 1, 0)]))
                            .abs(),
                    );
                }
            }
        }
        assert!((rep.corrected_block_ratio - count as f32 / (29 * 59) as f32).abs() < 1e-6);
        assert!(max_step < 0.003, "平滑残差不应产生像素块台阶：{max_step}");
    }

    fn gradient_rgb(w: usize, h: usize) -> Array3<f32> {
        let mut a = Array3::zeros((h, w, 3));
        for y in 0..h {
            for x in 0..w {
                a[(y, x, 0)] = x as f32 / w as f32;
                a[(y, x, 1)] = y as f32 / h as f32;
                a[(y, x, 2)] = 0.5;
            }
        }
        a
    }

    #[test]
    fn fuse_identity() {
        // main == detail → 融合结果应 == main（任意权重）
        let m = gradient_rgb(64, 48);
        let w = Array2::from_shape_fn((48, 64), |(y, x)| ((x + y) % 7) as f32 / 7.0);
        let fused = pyramid_fuse(&m, &m, &w, 3);
        assert_eq!(fused.dim(), m.dim());
        let max_diff = fused
            .iter()
            .zip(m.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f32, f32::max);
        assert!(
            max_diff < 1e-3,
            "main==detail 融合应等于 main，最大偏差 {} 应 < 1e-3",
            max_diff
        );
    }

    #[test]
    fn fuse_dims() {
        let m = gradient_rgb(80, 60);
        let d = gradient_rgb(80, 60);
        let w = Array2::ones((60, 80));
        let fused = pyramid_fuse(&m, &d, &w, 3);
        assert_eq!(fused.dim(), (60, 80, 3));
    }

    #[test]
    fn content_mask_shape() {
        let m = gradient_rgb(64, 48);
        let mask = content_mask(&m);
        assert_eq!(mask.dim(), (48, 64));
        // 渐变图边缘弱，掩膜整体偏低
        let mx = mask.iter().cloned().fold(0.0f32, f32::max);
        assert!(mx <= 1.0 + 1e-5);
    }

    #[test]
    fn suppress_halos_reduces_overshoot() {
        let base = gradient_rgb(64, 48);
        let mut fused = base.clone();
        fused.mapv_inplace(|v| (v + 0.4).min(1.0)); // 全图 +0.4（模拟边缘过冲）
        let edge = Array2::ones((48, 64)); // 全强边
        let out = suppress_halos(&fused, &base, &edge);
        let dev = (out[(0, 0, 0)] - base[(0, 0, 0)]).abs();
        assert!(dev < 0.35, "光晕抑制后偏移应减小到 ~0.28，得 {}", dev);
    }

    #[test]
    fn unsharp_preserves_flat() {
        let flat = Array3::from_shape_fn((10, 10, 3), |(_, _, _)| 0.5);
        let edge = Array2::ones((10, 10));
        let out = unsharp(&flat, &edge, 0.2);
        let maxdiff = out
            .iter()
            .zip(flat.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f32, f32::max);
        assert!(maxdiff < 1e-4, "平坦图锐化应无变化，得 {}", maxdiff);
    }

    #[test]
    fn detail_guard_clamps_flat_artifacts_but_keeps_edges() {
        let base = Array3::<f32>::from_elem((8, 8, 3), 0.5);
        let bad = Array3::<f32>::from_elem((8, 8, 3), 0.8);
        let mut edge = Array2::<f32>::zeros((8, 8));
        edge[[4, 4]] = 1.0;
        let out = guard_detail_deviation(&bad, &base, &edge);
        assert!(
            (out[(0, 0, 0)] - 0.5).abs() <= 0.009,
            "平坦区应强约束假纹理"
        );
        // 生产阈值主动压低高反差细节，仍保留可见边缘，但不再要求
        // 旧版容易产生砂纸纹理的 0.09 以上增益。
        assert!(out[(4, 4, 0)] - 0.5 > 0.05, "真边缘仍应保留可见的细节贡献");
    }

    #[test]
    fn fuse_2band_identity() {
        // main == detail → 双频段融合应 == main（低频相同、高频相同 → 还原）
        let m = gradient_rgb(64, 48);
        let w = Array2::from_shape_fn((48, 64), |(y, x)| ((x + y) % 5) as f32 / 5.0);
        let fused = fuse_2band(&m, &m, &w, &|_| {});
        assert_eq!(fused.dim(), m.dim());
        let max_diff = fused
            .iter()
            .zip(m.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f32, f32::max);
        assert!(
            max_diff < 1e-3,
            "双频段 main==detail 应等于 main，最大偏差 {}",
            max_diff
        );
    }

    #[test]
    fn analyze_sanity() {
        let img: RgbaImage =
            image::DynamicImage::ImageRgb8(image::RgbImage::from_fn(64, 64, |x, y| {
                image::Rgb([(x * 4) as u8, (y * 4) as u8, 128])
            }))
            .to_rgba8();
        let q = analyze(&img);
        assert_eq!((q.width, q.height), (64, 64));
        assert!(q.jpeg_score >= 0.0 && q.jpeg_score <= 1.0);
        assert!(q.edge_density >= 0.0 && q.edge_density <= 1.0);
        assert!(q.hard_edge_ratio >= 0.0 && q.hard_edge_ratio <= 1.0);
        assert!(
            q.flat_ratio >= 0.0 && q.flat_ratio <= 1.0,
            "flat_ratio 应在 0..1"
        );
        assert!(matches!(
            q.content_type.as_str(),
            "photo" | "illustration" | "poster"
        ));
    }

    #[test]
    fn hard_edge_mask_distinguishes_logo_edge_from_gradient() {
        let gradient = gradient_rgb(96, 64);
        let mut logo = Array3::<f32>::zeros((64, 96, 3));
        for y in 0..64 {
            for x in 0..96 {
                let v = if x < 48 { 0.05 } else { 0.95 };
                for c in 0..3 {
                    logo[(y, x, c)] = v;
                }
            }
        }
        let gm = hard_edge_mask(&gradient);
        let lm = hard_edge_mask(&logo);
        let gmax = gm.iter().copied().fold(0.0f32, f32::max);
        let lmax = lm.iter().copied().fold(0.0f32, f32::max);
        assert!(gmax < 0.25, "平滑渐变不应触发强结构保护，得 {}", gmax);
        assert!(lmax > 0.55, "高对比 Logo 边应触发结构保护，得 {}", lmax);
    }

    #[test]
    fn candidate_gate_rejects_color_shift_and_reversed_edge() {
        let mut base = Array3::<f32>::from_elem((16, 16, 3), 0.2);
        let mut candidate = base.clone();
        for y in 0..16 {
            for x in 8..16 {
                for c in 0..3 {
                    base[(y, x, c)] = 0.8;
                    candidate[(y, x, c)] = 0.8;
                }
            }
        }
        // 左上区域制造明显色偏；边界两侧制造反相高频。
        for y in 0..8 {
            for x in 0..8 {
                candidate[(y, x, 0)] = 0.65;
                candidate[(y, x, 1)] = 0.05;
            }
        }
        for y in 0..16 {
            candidate[(y, 7, 0)] = 0.95;
            candidate[(y, 7, 1)] = 0.95;
            candidate[(y, 7, 2)] = 0.95;
            candidate[(y, 8, 0)] = 0.05;
            candidate[(y, 8, 1)] = 0.05;
            candidate[(y, 8, 2)] = 0.05;
        }
        let proposed = Array2::<f32>::ones((16, 16));
        let (gated, ratio) = gate_candidate_weight(&base, &candidate, &proposed);
        assert!(gated[(2, 2)] < 0.15, "明显色偏应被拒绝");
        assert!(gated[(10, 12)] > 0.95, "一致区域应完整保留");
        assert!(gated[(10, 7)] < 0.35, "反相边缘应被压低，避免双描边");
        assert!(ratio > 0.2, "应报告被拒绝候选区域");
    }

    #[test]
    fn source_consistency_back_projection_reduces_error_without_erasing_detail() {
        let src: RgbaImage = ImageBuffer::from_fn(4, 3, |x, y| {
            image::Rgba([(30 + x * 30) as u8, (50 + y * 35) as u8, 120, 255])
        });
        let mut out = Array3::<f32>::zeros((12, 16, 3));
        for y in 0..12 {
            for x in 0..16 {
                let p = src.get_pixel((x / 4) as u32, (y / 4) as u32);
                for c in 0..3 {
                    // 统一色偏 + 块内交替纹理；反投影应修正前者但保留后者。
                    let texture = if (x + y) % 2 == 0 { 0.025 } else { -0.025 };
                    out[(y, x, c)] = (p.0[c] as f32 / 255.0 + 0.08 + texture).clamp(0.0, 1.0);
                }
            }
        }
        // 连续残差允许一阶低频变化；二阶差分才检验局部高频是否被抹掉。
        let before_detail = out[(2, 3, 0)] - (out[(2, 2, 0)] + out[(2, 4, 0)]) * 0.5;
        let rep = enforce_source_consistency(&mut out, &src, 4, 1.0, 0.25);
        let after_detail = out[(2, 3, 0)] - (out[(2, 2, 0)] + out[(2, 4, 0)]) * 0.5;
        assert!(rep.source_mae_after < rep.source_mae_before * 0.7);
        assert!(rep.corrected_block_ratio > 0.9);
        assert!(
            (after_detail - before_detail).abs() < 1e-4,
            "平滑残差不应抹掉局部二阶高频"
        );
        assert_eq!(rep.candidate_rejected_ratio, 0.25);
    }
}

#[cfg(test)]
mod p15_tests {
    use super::*;
    use sha2::{Digest, Sha256};

    fn digest(a: &Array3<f32>) -> String {
        let mut hash = Sha256::new();
        for v in a {
            hash.update(v.to_bits().to_le_bytes());
        }
        format!("{:x}", hash.finalize())
    }

    // 同时覆盖透明边、平滑区、硬边、彩色纹理，以及横条边界和非整数缩放。
    fn fixture() -> (RgbaImage, Array3<f32>, Array3<f32>) {
        let source = ImageBuffer::from_fn(33, 75, |x, y| {
            image::Rgba([
                if x < 20 {
                    (60 + x + y / 10) as u8
                } else {
                    ((x * 37 + y * 19) % 256) as u8
                },
                (100 + y / 3) as u8,
                if x < 20 { 180 } else { 30 },
                if x < 2 && y < 4 { 0 } else { 255 },
            ])
        });
        let main = Array3::from_shape_fn((300, 132, 3), |(y, x, c)| {
            source.get_pixel(x as u32 / 4, y as u32 / 4)[c] as f32 / 255.0
                + ((x + y * 3 + c) % 4) as f32 * 0.004
                - 0.006
        });
        let detail = Array3::from_shape_fn(main.dim(), |(y, x, c)| {
            (main[(y, x, c)] + ((x * 7 + y * 11 + c) % 9) as f32 * 0.017 - 0.05).clamp(0.0, 1.0)
        });
        (source, main, detail)
    }

    fn snapshot() -> Vec<String> {
        let (source, main, detail) = fixture();
        let mut result = Vec::new();
        let mut smoothed = main.clone();
        smooth_flat_areas(&mut smoothed, &source);
        result.push(digest(&smoothed));
        let report = enforce_source_consistency(&mut smoothed, &source, 4, 0.82, 0.125);
        result.push(digest(&smoothed));
        result.push(serde_json::to_string(&report).unwrap());
        for (h, w) in [(79, 41), (300, 132), (367, 157), (1, 1)] {
            result.push(digest(&resize_array(main.view(), h, w)));
        }
        let mut fused = main.clone();
        let ratio = fuse_guarded_strips(&mut fused, &detail, 0.37, &|_, _| {}, &|_| {});
        result.push(digest(&fused));
        result.push(format!("{}", ratio.to_bits()));
        result
    }

    #[test]
    fn original_postprocess_snapshot() {
        let expected: Vec<String> = serde_json::from_str(r#"["5d6b449836b7603daf48eaa5ceca2a84e34f151b1752675e4e17072572d926c2","3d0b5809cef1cb54aeb520a2a1c5e9f4d55d5b1a10c434cc617700dd9b372082","{\"sourceMaeBefore\":0.00008573805,\"sourceMaeAfter\":0.00008880203,\"correctedBlockRatio\":0.0027272727,\"candidateRejectedRatio\":0.125,\"maxCorrection\":0.006,\"score\":0.9989344}","87a739eb7c4fbcbf4399a960bc4649ea5f469751341a9b0ff46bb636c034ed8f","7189648b32b6fdd075ddb8c371a227715f77364ca21c8b4aa303c904f21b3d18","ea00b3dc0c41c091f00fdd53b879d79ed3b06674554e3b6e760b5331d2b0a663","7ebc444a91b143c79ee41ad4969d14db84a19f151b38d8e18639ace9e6a47b2d","a680b54a4c9395ff719b36f2520ce5d4dc2db9f07752b22e32ba77e428f4bc7c","1048730028"]"#).unwrap();
        assert_eq!(
            snapshot(),
            expected,
            "并行改写必须保持优化前的逐位浮点结果和报告"
        );
    }
    fn same(a: &Array3<f32>, b: &Array3<f32>) {
        assert_eq!(a.dim(), b.dim());
        assert!(
            a.iter().zip(b).all(|(a, b)| a.to_bits() == b.to_bits()),
            "浮点输出必须逐字节相同"
        );
    }

    #[test]
    fn parallel_flat_matches_serial() {
        let (source, main, _) = fixture();
        let mut serial = main.clone();
        serial_rows(|| smooth_flat_areas(&mut serial, &source));
        let mut parallel = main;
        smooth_flat_areas(&mut parallel, &source);
        same(&parallel, &serial);
    }

    #[test]
    fn parallel_residual_matches_serial() {
        let (source, mut main, _) = fixture();
        serial_rows(|| smooth_flat_areas(&mut main, &source));
        let mut parallel = main.clone();
        let serial = serial_rows(|| enforce_source_consistency(&mut main, &source, 4, 0.82, 0.125));
        let report = enforce_source_consistency(&mut parallel, &source, 4, 0.82, 0.125);
        same(&parallel, &main);
        assert_eq!(
            serde_json::to_string(&serial).unwrap(),
            serde_json::to_string(&report).unwrap()
        );
    }

    #[test]
    fn parallel_resize_matches_serial() {
        for channels in [1, 3, 4] {
            let source = Array3::from_shape_fn((93, 101, channels), |(y, x, c)| {
                ((y * 173 + x * 127 + c * 19) % 1021) as f32 / 1020.0
            });
            // 非连续 view 也要保留坐标语义。
            for view in [source.view(), source.slice(s![..;-1,..;-1,..])] {
                for (h, w) in [(1, 1), (17, 47), (93, 101), (193, 219), (193, 47)] {
                    let serial = serial_rows(|| resize_array(view, h, w));
                    same(&resize_array(view, h, w), &serial);
                }
            }
        }
    }

    #[test]
    fn parallel_fusion_matches_serial() {
        let (_, mut main, detail) = fixture();
        let mut parallel = main.clone();
        let adjustment = |weight: &mut Array2<f32>, start| {
            // 验证外部人脸权重回调依然在相同的横条位置调用。
            for ((y, x), v) in weight.indexed_iter_mut() {
                if (y + start + x) % 13 == 0 {
                    *v *= 0.6;
                }
            }
        };
        let serial =
            serial_rows(|| fuse_guarded_strips(&mut main, &detail, 0.37, &adjustment, &|_| {}));
        let ratio = fuse_guarded_strips(&mut parallel, &detail, 0.37, &adjustment, &|_| {});
        same(&parallel, &main);
        assert_eq!(ratio.to_bits(), serial.to_bits());
    }
}
