//! 噪声门控 FFDNet 推理与结构保护细节融合（v0.4.1）。
//!
//! - 仅在 `NoiseMap::active()` 为真时加载可选权重 `ffdnet-color.onnx`（MIT, 3.26 MB），用后即放。
//! - 推理强度按 `1.98 * sigma`（限幅 `2.0..=13.0`）自适应缩放；
//! - 扣除 12 像素尺度低频色漂后，按局部结构张量与去噪引导协方差解耦压噪与细节回注。
use super::noise_gate::NoiseMap;
use crate::model_cache;
use image::RgbaImage;
use ndarray::{Array4, Ix4};
use ort::{session::Session, value::TensorRef};

const CORE: usize = 224;
const HALO: usize = 32;
const CELL: usize = 6;

fn err(e: impl std::fmt::Display) -> String {
    format!("FFDNet: {e}")
}

/// 按全局 2 像素反洗牌网格对齐分块推理；丢弃感受野光环，无需块边混合。
fn infer(image: &RgbaImage, session: &mut Session, sigma: f32) -> Result<Vec<[f32; 3]>, String> {
    let (w, h) = (image.width() as usize, image.height() as usize);
    let mut delta = vec![[0.0; 3]; w * h];
    let strength = (1.98 * sigma).clamp(2.0, 13.0);
    let strength = Array4::from_elem((1, 1, 1, 1), strength / 255.0);
    for y in (0..h).step_by(CORE) {
        for x in (0..w).step_by(CORE) {
            let (left, top) = (x.saturating_sub(HALO), y.saturating_sub(HALO));
            let (right, bottom) = ((x + CORE).min(w), (y + CORE).min(h));
            let tw = ((right + HALO).min(w) - left).next_multiple_of(2);
            let th = ((bottom + HALO).min(h) - top).next_multiple_of(2);
            let input = Array4::from_shape_fn((1, 3, th, tw), |(_, k, j, i)| {
                let pixel = (top + j).min(h - 1) * w + (left + i).min(w - 1);
                image.as_raw()[4 * pixel + k] as f32 / 255.0
            });
            let outputs = session
                .run(ort::inputs![
                    "image" => TensorRef::from_array_view(&input).map_err(err)?,
                    "sigma" => TensorRef::from_array_view(&strength).map_err(err)?
                ])
                .map_err(err)?;
            let output = outputs
                .get("output")
                .ok_or_else(|| err("missing output"))?
                .try_extract_array::<f32>()
                .map_err(err)?
                .into_dimensionality::<Ix4>()
                .map_err(err)?;
            if output.dim() != (1, 3, th, tw) {
                return Err(err("unexpected output dimensions"));
            }
            for j in y..bottom {
                for i in x..right {
                    let p = j * w + i;
                    if image.as_raw()[p * 4 + 3] == 255 {
                        delta[p] = std::array::from_fn(|k| {
                            output[[0, k, j - top, i - left]] * 255.0
                                - image.as_raw()[p * 4 + k] as f32
                        });
                    }
                }
            }
        }
    }
    Ok(delta)
}

/// 6 像素网格积分 + 可分离 σ=2 高斯平滑（约 12 源像素），估算并扣除低频色漂。
fn drift(image: &RgbaImage, delta: &[[f32; 3]]) -> Vec<[f32; 4]> {
    let (w, h) = (image.width() as usize, image.height() as usize);
    let (cols, rows) = (w.div_ceil(CELL), h.div_ceil(CELL));
    let mut grid = vec![[0.0; 4]; rows * cols];
    for (y, row) in delta.chunks_exact(w).enumerate() {
        for (x, d) in row.iter().enumerate() {
            if image.as_raw()[4 * (y * w + x) + 3] != 255 {
                continue;
            }
            let cell = &mut grid[(y / CELL) * cols + x / CELL];
            for k in 0..3 {
                cell[k] += d[k];
            }
            cell[3] += 1.0;
        }
    }
    let kernel: [f32; 13] = std::array::from_fn(|i| (-((i as f32 - 6.0).powi(2)) / 8.0).exp());
    for vertical in [false, true] {
        let src = grid.clone();
        for y in 0..rows {
            for x in 0..cols {
                let mut sum = [0.0; 4];
                for (i, weight) in kernel.iter().enumerate() {
                    let offset = i as isize - 6;
                    let xx = if vertical {
                        x
                    } else {
                        x.saturating_add_signed(offset).min(cols - 1)
                    };
                    let yy = if vertical {
                        y.saturating_add_signed(offset).min(rows - 1)
                    } else {
                        y
                    };
                    for k in 0..4 {
                        sum[k] += weight * src[yy * cols + xx][k];
                    }
                }
                grid[y * cols + x] = sum;
            }
        }
    }
    for cell in &mut grid {
        let n = cell[3].max(1.0);
        for k in 0..3 {
            cell[k] /= n;
        }
    }
    grid
}

fn axis(pos: usize, count: usize) -> (usize, usize, f32) {
    let u = ((pos as f32 + 0.5) / CELL as f32 - 0.5).clamp(0.0, (count - 1) as f32);
    (u as usize, (u as usize + 1).min(count - 1), u.fract())
}

fn luma(c: [f32; 3]) -> f32 {
    0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
}

/// 四象限梯度 + 结构张量：使用 0.5 σ² 噪底与 +24 归一化，保留弱微纹理与肤质/云层。
fn structure(p: [f32; 9], sigma: f32) -> f32 {
    let gradients = [
        (
            (p[1] + p[4] - p[0] - p[3]) * 0.5,
            (p[3] + p[4] - p[0] - p[1]) * 0.5,
        ),
        (
            (p[2] + p[5] - p[1] - p[4]) * 0.5,
            (p[4] + p[5] - p[1] - p[2]) * 0.5,
        ),
        (
            (p[4] + p[7] - p[3] - p[6]) * 0.5,
            (p[6] + p[7] - p[3] - p[4]) * 0.5,
        ),
        (
            (p[5] + p[8] - p[4] - p[7]) * 0.5,
            (p[7] + p[8] - p[4] - p[5]) * 0.5,
        ),
    ];
    let (mut sx, mut sy, mut xx, mut xy, mut yy) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for (gx, gy) in gradients {
        sx += gx;
        sy += gy;
        xx += gx * gx;
        xy += gx * gy;
        yy += gy * gy;
    }
    let coherence = ((xx - yy).powi(2) + 4.0 * xy * xy).sqrt() / (xx + yy + 1.0);
    let mean = p.iter().sum::<f32>() / 9.0;
    let variance = p.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / 9.0;
    let contrast = (variance - sigma * sigma * 0.5).max(0.0);
    let energy =
        contrast + ((sx * sx + sy * sy) / 16.0 - sigma * sigma).max(0.0) * (1.0 + coherence);
    energy / (energy + 24.0)
}

/// 将被去噪削弱的亮度高频投影回与去噪引导图方向一致的分量，避免平坦区噪点反弹。
fn aligned_detail(src: &[f32], delta: &[[f32; 3]], image: &RgbaImage, sigma: f32) -> Vec<f32> {
    let (w, h) = (image.width() as usize, image.height() as usize);
    let guide: Vec<_> = src.iter().zip(delta).map(|(&y, d)| y + luma(*d)).collect();
    let mut hp = vec![0.0; w * h];
    let mut moments = vec![[0.0f32; 2]; w * h];
    for y in 0..h {
        for x in 0..w {
            let p = y * w + x;
            let mut smooth = [0.0; 2];
            let mut opaque = true;
            for (dy, wy) in [1., 2., 1.].into_iter().enumerate() {
                let yy = (y + dy).saturating_sub(1).min(h - 1);
                for (dx, wx) in [1., 2., 1.].into_iter().enumerate() {
                    let q = yy * w + (x + dx).saturating_sub(1).min(w - 1);
                    opaque &= image.as_raw()[4 * q + 3] == 255;
                    smooth[0] += wy * wx * guide[q];
                    smooth[1] += wy * wx * src[q];
                }
            }
            if !opaque {
                continue;
            }
            let g = guide[p] - smooth[0] / 16.;
            let removed = (src[p] - smooth[1] / 16.) - g;
            hp[p] = g;
            moments[p] = [g * g, g * removed];
        }
    }
    for y in 0..h {
        for x in 0..w {
            let mut sum = [0.; 2];
            for yy in y.saturating_sub(2)..=(y + 2).min(h - 1) {
                for xx in x.saturating_sub(2)..=(x + 2).min(w - 1) {
                    let m = moments[yy * w + xx];
                    sum[0] += m[0];
                    sum[1] += m[1];
                }
            }
            let slope = (sum[1] / (sum[0] + sigma * sigma * 0.035 + 1e-4)).clamp(0., 1.6);
            hp[y * w + x] *= slope;
        }
    }
    hp
}

/// 按结构权重与引导细节回注融合去噪残差，保持半透明像素原样不动。
fn fuse(image: &mut RgbaImage, map: &NoiseMap, delta: &[[f32; 3]]) {
    let (w, h) = (image.width() as usize, image.height() as usize);
    let (cols, rows) = (w.div_ceil(CELL), h.div_ceil(CELL));
    let bias = drift(image, delta);
    let luminance: Vec<_> = image
        .as_raw()
        .chunks_exact(4)
        .map(|p| luma([p[0] as f32, p[1] as f32, p[2] as f32]))
        .collect();
    let sigma = map.estimated_sigma();
    let restore = aligned_detail(&luminance, delta, image, sigma);
    crate::enhance2::for_rows(image.as_mut(), w * 4, |y, row| {
        let (a, b, v) = axis(y, rows);
        for (x, p) in row.chunks_exact_mut(4).enumerate() {
            if p[3] != 255 {
                continue;
            }
            let gate = (2.0 * map.weight(x, y, w, h)).min(1.0);
            let (i, j, u) = axis(x, cols);
            let high: [f32; 3] = std::array::from_fn(|k| {
                let lo = bias[a * cols + i][k] * (1.0 - u) + bias[a * cols + j][k] * u;
                let hi = bias[b * cols + i][k] * (1.0 - u) + bias[b * cols + j][k] * u;
                delta[y * w + x][k] - (lo * (1.0 - v) + hi * v)
            });
            let patch = std::array::from_fn(|n| {
                let xx = (x + n % 3).saturating_sub(1).min(w - 1);
                let yy = (y + n / 3).saturating_sub(1).min(h - 1);
                luminance[yy * w + xx]
            });
            let detail = structure(patch, sigma);
            let dy = luma(high);
            let restored = restore[y * w + x];
            let luma_weight = (0.92 + 0.08 * gate) * (0.89 - 0.51 * detail);
            let luma_residual = luma_weight * dy + (0.35 + 0.55 * detail) * restored;
            let chroma_weight = 1.0 - 0.04 * detail;
            for k in 0..3 {
                let adjustment = luma_residual + chroma_weight * (high[k] - dy);
                p[k] = (p[k] as f32 + adjustment).round().clamp(0.0, 255.0) as u8;
            }
        }
    });
}

/// 若 `NoiseMap` 激活，加载并运行可选 FFDNet 权重，结束后立即释放缓存。
pub(super) fn apply(image: &mut RgbaImage, map: &NoiseMap, path: &str) -> Result<bool, String> {
    if !map.active() {
        return Ok(false);
    }
    let arc = model_cache::get_or_load_without_memory_pattern(path)?;
    let result = arc
        .lock()
        .map_err(err)
        .and_then(|mut session| infer(image, &mut session, map.estimated_sigma()));
    model_cache::release(path);
    drop(arc);
    fuse(image, map, &result?);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn clean_gate_precedes_model_loading() {
        let mut image = RgbaImage::from_pixel(127, 129, Rgba([125, 128, 132, 255]));
        let original = image.clone();
        let map = NoiseMap::measure(&image);
        assert!(!apply(&mut image, &map, "missing.onnx").unwrap());
        assert_eq!(original, image);
    }

    #[test]
    fn structure_recognizes_edges_and_weak_contrast() {
        assert_eq!(structure([90.0; 9], 3.0), 0.0);
        assert!(structure([50., 50., 160., 50., 50., 160., 50., 50., 160.], 3.0) > 0.95);
        let patch = [97., 103., 97., 103., 97., 103., 97., 103., 97.];
        let contrast = 80.0 / 9.0 - 4.5;
        assert!((structure(patch, 3.0) - contrast / (contrast + 24.0)).abs() < 1e-5);
    }

    #[test]
    fn uniform_color_drift_and_partial_alpha_are_preserved() {
        let mut seed = 1u32;
        let mut image = RgbaImage::from_fn(129, 139, |_, _| {
            let mut c = [255; 4];
            for value in &mut c[..3] {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                *value = 120 + (seed >> 28) as u8;
            }
            Rgba(c)
        });
        image.get_pixel_mut(63, 64)[3] = 7;
        let map = NoiseMap::measure(&image);
        assert!(map.active() && map.estimated_sigma() > 2.0);
        let original = image.clone();
        let mut residual = vec![[4., -3., 2.]; 129 * 139];
        residual[64 * 129 + 63] = [100.; 3];
        fuse(&mut image, &map, &residual);
        assert_eq!(original, image);
    }
}
