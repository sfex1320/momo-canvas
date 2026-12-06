//! 源图噪声门控（v0.4.1）：5×5 邻域平坦采样 + lag=2/3 自相关排斥 + 两档高置信色噪门控。
//!
//! 纯 Rust 无桌面依赖，用于保护未加扰干净原图（含高颗粒纸纹、油画笔触、规则细纹）
//! 达到 0 误触发，同时稳定识别彩色随机噪点污染图。
use image::RgbaImage;

/// 源图分块噪声分布与全局色度/跨通道统计结果。
pub(super) struct NoiseMap {
    cols: usize,
    rows: usize,
    levels: Vec<f32>,
    sigma: f32,
}

/// 2×2 对角二阶差分：消去仿射渐变，仅保留局部高频残差。
fn diagonal(pixels: &[u8], stride: usize, i: usize) -> [f32; 3] {
    std::array::from_fn(|k| {
        (pixels[i + k] as f32 + pixels[i + stride + 4 + k] as f32
            - pixels[i + 4 + k] as f32
            - pixels[i + stride + k] as f32)
            * 0.5
    })
}

/// 5×5 邻域 12 点低对比平坦检验：过滤强边缘、高密度细纹与半透明像素。
fn flat_neighborhood(pixels: &[u8], stride: usize, i: usize) -> bool {
    [0, 12, stride * 3].into_iter().all(|offset| {
        [0, 4, stride, stride + 4].into_iter().all(|neighbor| {
            let j = i + offset + neighbor;
            pixels[j + 3] == 255 && (0..3).all(|k| pixels[j + k].abs_diff(pixels[i + k]) <= 24)
        })
    })
}

impl NoiseMap {
    /// 测量源图噪声图谱（v0.4.1 方向对称分块 + 5×5 采样 + 色度/互相关双保险）。
    pub(super) fn measure(image: &RgbaImage) -> Self {
        fn bounds(index: usize, count: usize, length: usize) -> (usize, usize) {
            let mirror = count - 1 - index;
            let edge = |idx: usize| idx * length / count;
            if index < mirror {
                (edge(index), edge(index + 1))
            } else if index == mirror {
                (edge(index), length - edge(index))
            } else {
                (length - edge(mirror + 1), length - edge(mirror))
            }
        }
        fn median(hist: &[u64], count: u64) -> f64 {
            if count == 0 {
                return 0.0;
            }
            let mut seen = 0;
            let mut lower = 0;
            for (bin, &freq) in hist.iter().enumerate() {
                if seen <= (count - 1) / 2 {
                    lower = bin;
                }
                seen += freq;
                if seen > count / 2 {
                    return (lower + bin) as f64 / 2.0;
                }
            }
            unreachable!()
        }

        let (width, height) = (image.width() as usize, image.height() as usize);
        if width < 6 || height < 6 {
            return Self {
                cols: 1,
                rows: 1,
                levels: vec![0.0],
                sigma: 0.0,
            };
        }
        let (cols, rows) = (width.div_ceil(64), height.div_ceil(64));
        let mut levels = vec![0.0; cols * rows];
        let mut rgb_hist = [0u64; 73];
        let mut chroma_hist = [0u64; 145];
        let mut sums = [0i64; 3];
        let mut squares = [0i64; 3];
        let mut products = [0i64; 3];
        let pairs = [(0, 1), (2, 1), (0, 2)];
        let mut chroma_energy = 0i64;
        let mut luma_energy = 0i128;
        let mut count = 0u64;

        for by in 0..rows {
            let (top, bottom) = bounds(by, rows, height);
            for bx in 0..cols {
                let (left, right) = bounds(bx, cols, width);
                let (wide, high) = (
                    right.saturating_sub(left + 1),
                    bottom.saturating_sub(top + 1),
                );
                if wide == 0 || high == 0 {
                    continue;
                }
                let mut residuals = vec![None; wide * high];
                let mut amplitude = [0u64; 73];
                let mut samples = 0u64;
                for row in 0..high {
                    for col in 0..wide {
                        let (x, y) = (left + col, top + row);
                        if x + 4 >= width || y + 4 >= height {
                            continue;
                        }
                        let i = (y * width + x) * 4;
                        if !flat_neighborhood(image.as_raw(), width * 4, i) {
                            continue;
                        }
                        let diff = diagonal(image.as_raw(), width * 4, i).map(|d| (2.0 * d) as i64);
                        amplitude[diff.map(i64::unsigned_abs).into_iter().max().unwrap() as usize] += 1;
                        residuals[row * wide + col] = Some(diff);
                        samples += 1;
                    }
                }
                if samples < 48 || samples * 3 < (wide * high) as u64 {
                    continue;
                }
                let level = ((median(&amplitude, samples) * 0.5 - 1.5) / 4.0).clamp(0.0, 1.0) as f32;
                if level == 0.0 {
                    continue;
                }
                // 排斥空间自相关高频纹理（纸纹/布纹/细斜纹）
                let correlated = [(2, 0.25), (3, 0.30)].into_iter().any(|(lag, limit)| {
                    [(lag, 0), (0, lag)].into_iter().any(|(dx, dy)| {
                        let (mut cross, mut first, mut second) = (0i64, 0i64, 0i64);
                        for row in 0..high.saturating_sub(dy) {
                            for col in 0..wide.saturating_sub(dx) {
                                if let (Some(src), Some(dst)) = (
                                    residuals[row * wide + col],
                                    residuals[(row + dy) * wide + col + dx],
                                ) {
                                    for channel in 0..3 {
                                        cross += src[channel] * dst[channel];
                                        first += src[channel] * src[channel];
                                        second += dst[channel] * dst[channel];
                                    }
                                }
                            }
                        }
                        cross.abs() as f64 > limit * (first as f64 * second as f64).sqrt()
                    })
                });
                if correlated {
                    continue;
                }
                levels[by * cols + bx] = level;
                count += samples;
                for diff in residuals.into_iter().flatten() {
                    for channel in 0..3 {
                        sums[channel] += diff[channel];
                        squares[channel] += diff[channel].pow(2);
                        rgb_hist[diff[channel].unsigned_abs() as usize] += 1;
                    }
                    for (index, (lhs, rhs)) in pairs.into_iter().enumerate() {
                        products[index] += diff[lhs] * diff[rhs];
                        if index < 2 {
                            let delta = diff[lhs] - diff[rhs];
                            chroma_hist[delta.unsigned_abs() as usize] += 1;
                            chroma_energy += delta.pow(2);
                        }
                    }
                    luma_energy += i128::from(299 * diff[0] + 587 * diff[1] + 114 * diff[2]).pow(2);
                }
            }
        }

        let chroma_sigma = (median(&chroma_hist, 2 * count) / (2.0 * 2f64.sqrt() * 0.67449)) as f32;
        let chroma_luma_ratio =
            (500.0 * (chroma_energy as f64 / luma_energy.max(1) as f64).sqrt()) as f32;
        let variance = std::array::from_fn::<_, 3, _>(|index| {
            squares[index] as f64 * count as f64 - (sums[index] as f64).powi(2)
        });
        let rgb_corr = (pairs
            .into_iter()
            .enumerate()
            .map(|(index, (lhs, rhs))| {
                let denom = (variance[lhs] * variance[rhs]).sqrt();
                if denom > 0.0 {
                    (products[index] as f64 * count as f64 - sums[lhs] as f64 * sums[rhs] as f64)
                        / denom
                } else {
                    0.0
                }
            })
            .sum::<f64>()
            / 3.0) as f32;

        let total = levels.len();
        let strong = levels.iter().filter(|&&level| level >= 0.5).count();
        let regular = chroma_sigma >= 1.45 && strong >= total.div_ceil(8);
        let high_confidence = chroma_sigma >= 2.20 && strong >= total.div_ceil(32).max(3);
        let sigma = if (regular || high_confidence) && chroma_luma_ratio >= 0.56 && rgb_corr <= 0.66
        {
            (median(&rgb_hist, 3 * count) * 0.5 / 0.67449) as f32
        } else {
            levels.fill(0.0);
            0.0
        };
        Self {
            cols,
            rows,
            levels,
            sigma,
        }
    }

    /// 源图是否确认存在彩色随机噪点污染。
    pub(super) fn active(&self) -> bool {
        self.levels.iter().any(|&v| v > 0.0)
    }

    /// 全局估计噪声标准差（0–255 码值域）。
    pub(super) fn estimated_sigma(&self) -> f32 {
        self.sigma
    }

    /// 按双线性插值查询像素 `(x, y)` 处的局部噪声门控权重 `[0, 1]`。
    pub(super) fn weight(&self, x: usize, y: usize, w: usize, h: usize) -> f32 {
        self.level(
            (x as f32 + 0.5) * self.cols as f32 / w as f32 - 0.5,
            (y as f32 + 0.5) * self.rows as f32 / h as f32 - 0.5,
        )
    }

    fn level(&self, gx: f32, gy: f32) -> f32 {
        let x = gx.clamp(0.0, (self.cols - 1) as f32);
        let y = gy.clamp(0.0, (self.rows - 1) as f32);
        let ix = x as usize;
        let iy = y as usize;
        let jx = (ix + 1).min(self.cols - 1);
        let jy = (iy + 1).min(self.rows - 1);
        let at = |a: usize, b: usize| self.levels[b * self.cols + a];
        let u = x - ix as f32;
        let v = y - iy as f32;
        (at(ix, iy) * (1.0 - u) + at(jx, iy) * u) * (1.0 - v)
            + (at(ix, jy) * (1.0 - u) + at(jx, jy) * u) * v
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{imageops, Rgba};

    #[test]
    fn clean_monochrome_paper_grain_does_not_trigger() {
        let mut seed = 17u32;
        let image = RgbaImage::from_fn(256, 256, |_, _| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let grain = ((seed >> 27) as i16 - 16).clamp(-10, 10);
            let v = (130 + grain) as u8;
            Rgba([v, v, v, 255])
        });
        assert!(!NoiseMap::measure(&image).active());
    }

    #[test]
    fn fine_clean_diagonal_texture_does_not_trigger() {
        let image = RgbaImage::from_fn(256, 256, |x, y| {
            let stripe = if (x + y) % 2 == 0 { 6i16 } else { -6i16 };
            Rgba([
                (128 + stripe) as u8,
                (128 - stripe / 2) as u8,
                (128 + stripe) as u8,
                255,
            ])
        });
        assert!(!NoiseMap::measure(&image).active());
    }

    #[test]
    fn color_noisy_gradient_triggers_symmetrically() {
        let mut seed = 42u32;
        let image = RgbaImage::from_fn(256, 192, |x, y| {
            let base_r = (60 + x / 3) as i16;
            let base_g = (90 + y / 3) as i16;
            let base_b = (160 - x / 4) as i16;
            let mut next = || {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                ((seed >> 28) as i16) - 8
            };
            Rgba([
                (base_r + next()).clamp(0, 255) as u8,
                (base_g + next()).clamp(0, 255) as u8,
                (base_b + next()).clamp(0, 255) as u8,
                255,
            ])
        });
        let base = NoiseMap::measure(&image);
        assert!(base.active() && base.estimated_sigma() > 2.0);
        let rot = NoiseMap::measure(&imageops::rotate90(&image));
        assert!(rot.active());
        assert!((base.estimated_sigma() - rot.estimated_sigma()).abs() < 0.35);
    }
}
