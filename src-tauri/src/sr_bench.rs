//! P14 本地放大诊断；仅编译进测试，不参与产品输出。
use crate::sr::{run_core, EnhanceConfig};
use image::{ImageBuffer, Rgba, RgbaImage};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

const FLAT_STDDEV: f64 = 2.0;
const GRADIENT_RESIDUAL_STDDEV: f64 = 1.0;
const GRADIENT_MAX_SLOPE: f64 = 16.0;
const HARD_EDGE_DELTA: f32 = 24.0;
const MASK_EROSION: usize = 2;
const FFT_MAX_SIDE: usize = 128;
const FFT_MAX_PATCHES: usize = 32;

struct LumaPlane {
    w: usize,
    h: usize,
    pixels: Vec<f32>,
    opaque: Vec<bool>,
}
impl LumaPlane {
    fn new(image: &RgbaImage) -> Self {
        Self {
            w: image.width() as usize,
            h: image.height() as usize,
            pixels: image
                .pixels()
                .map(|p| 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32)
                .collect(),
            opaque: image.pixels().map(|p| p[3] == 255).collect(),
        }
    }
}

struct SourceRegions {
    luma: LumaPlane,
    flat: Vec<bool>,
    smooth: Vec<bool>,
    valid: Vec<bool>,
    low: Vec<f32>,
    high: Vec<f32>,
    // true 为竖边，坐标是边左侧/上侧的源像素。
    edges: Vec<(usize, usize, bool)>,
}
impl SourceRegions {
    fn new(image: &RgbaImage) -> Self {
        let luma = LumaPlane::new(image);
        let (w, h) = (luma.w, luma.h);
        let mut regions = Self {
            flat: vec![false; w * h],
            smooth: vec![false; w * h],
            valid: vec![false; w * h],
            low: vec![0.0; w * h],
            high: vec![0.0; w * h],
            edges: Vec::new(),
            luma,
        };
        for y in 1..h.saturating_sub(1) {
            for x in 1..w.saturating_sub(1) {
                let mut sum = 0.0;
                let mut sum_sq = 0.0;
                let (mut dx_sum, mut dy_sum) = (0.0, 0.0);
                let (mut low, mut high) = (255.0f32, 0.0f32);
                let mut opaque = true;
                for ny in y - 1..=y + 1 {
                    for nx in x - 1..=x + 1 {
                        let i = ny * w + nx;
                        opaque &= regions.luma.opaque[i];
                        let v = regions.luma.pixels[i];
                        low = low.min(v);
                        high = high.max(v);
                        sum += v as f64;
                        sum_sq += (v as f64).powi(2);
                        dx_sum += (nx as f64 - x as f64) * v as f64;
                        dy_sum += (ny as f64 - y as f64) * v as f64;
                    }
                }
                let i = y * w + x;
                regions.valid[i] = opaque;
                regions.low[i] = low;
                regions.high[i] = high;
                let variance = (sum_sq / 9.0 - (sum / 9.0).powi(2)).max(0.0);
                let slope_sq = (dx_sum / 6.0).powi(2) + (dy_sum / 6.0).powi(2);
                let residual = (variance - 2.0 * slope_sq / 3.0).max(0.0);
                regions.flat[i] = opaque && variance < FLAT_STDDEV.powi(2);
                regions.smooth[i] = regions.flat[i]
                    || (opaque
                        && residual < GRADIENT_RESIDUAL_STDDEV.powi(2)
                        && slope_sq <= GRADIENT_MAX_SLOPE.powi(2));
            }
        }
        for y in 1..h.saturating_sub(1) {
            for x in 1..w.saturating_sub(1) {
                let i = y * w + x;
                for (next, vertical) in [(i + 1, true), (i + w, false)] {
                    if regions.valid[i]
                        && regions.valid[next]
                        && (regions.luma.pixels[i] - regions.luma.pixels[next]).abs()
                            >= HARD_EDGE_DELTA
                    {
                        regions.edges.push((x, y, vertical));
                    }
                }
            }
        }
        regions
    }
}

fn erode(mask: &[bool], w: usize, h: usize, radius: usize) -> Vec<bool> {
    let span = radius * 2 + 1;
    let mut horizontal = vec![false; w * h];
    let mut out = vec![false; w * h];
    if w < span || h < span {
        return out;
    }
    for y in 0..h {
        let row = &mask[y * w..(y + 1) * w];
        let mut count = row[..span].iter().filter(|&&v| v).count();
        for x in radius..w - radius {
            horizontal[y * w + x] = count == span;
            if x + radius + 1 < w {
                count = count - row[x - radius] as usize + row[x + radius + 1] as usize;
            }
        }
    }
    for x in 0..w {
        let mut count = (0..span).filter(|&y| horizontal[y * w + x]).count();
        for y in radius..h - radius {
            out[y * w + x] = count == span;
            if y + radius + 1 < h {
                count = count - horizontal[(y - radius) * w + x] as usize
                    + horizontal[(y + radius + 1) * w + x] as usize;
            }
        }
    }
    out
}

fn area_weights(from: usize, to: usize) -> Vec<Vec<(usize, f64)>> {
    (0..to)
        .map(|i| {
            let left = i as f64 * from as f64 / to as f64;
            let right = (i + 1) as f64 * from as f64 / to as f64;
            (left.floor() as usize..(right.ceil() as usize).min(from))
                .filter_map(|j| {
                    let weight =
                        (right.min((j + 1) as f64) - left.max(j as f64)).max(0.0) / (right - left);
                    (weight > 0.0).then_some((j, weight))
                })
                .collect()
        })
        .collect()
}

// 精确积分源像素单元的覆盖面积，不能用 Triangle/Lanczos 冒充面积平均。
fn resize_area(data: &[f32], sw: usize, sh: usize, w: usize, h: usize) -> Vec<f32> {
    if (sw, sh) == (w, h) {
        return data.to_vec();
    }
    let (wx, wy) = (area_weights(sw, w), area_weights(sh, h));
    let mut rows = vec![0.0f32; w * sh];
    for y in 0..sh {
        for x in 0..w {
            rows[y * w + x] = wx[x]
                .iter()
                .map(|&(sx, weight)| data[y * sw + sx] as f64 * weight)
                .sum::<f64>() as f32;
        }
    }
    let mut out = vec![0.0; w * h];
    for y in 0..h {
        for x in 0..w {
            out[y * w + x] = wy[y]
                .iter()
                .map(|&(sy, weight)| rows[sy * w + x] as f64 * weight)
                .sum::<f64>() as f32;
        }
    }
    out
}

fn resize_bilinear(data: &[f32], sw: usize, sh: usize, w: usize, h: usize) -> Vec<f32> {
    let mut out = vec![0.0; w * h];
    for y in 0..h {
        let sy = ((y as f64 + 0.5) * sh as f64 / h as f64 - 0.5).clamp(0.0, (sh - 1) as f64);
        let y0 = sy.floor() as usize;
        let fy = sy - y0 as f64;
        for x in 0..w {
            let sx = ((x as f64 + 0.5) * sw as f64 / w as f64 - 0.5).clamp(0.0, (sw - 1) as f64);
            let x0 = sx.floor() as usize;
            let fx = sx - x0 as f64;
            let top = data[y0 * sw + x0] as f64 * (1.0 - fx)
                + data[y0 * sw + (x0 + 1).min(sw - 1)] as f64 * fx;
            let bottom = data[(y0 + 1).min(sh - 1) * sw + x0] as f64 * (1.0 - fx)
                + data[(y0 + 1).min(sh - 1) * sw + (x0 + 1).min(sw - 1)] as f64 * fx;
            out[y * w + x] = (top * (1.0 - fy) + bottom * fy) as f32;
        }
    }
    out
}

#[derive(Serialize, Debug)]
struct FlatTexture {
    samples: usize,
    laplacian_mean: Option<f64>,
    reference_laplacian_mean: Option<f64>,
    reference_method: &'static str,
    ratio: Option<f64>,
}

fn flat_texture(source: &SourceRegions, output: &LumaPlane, flat: &[bool]) -> FlatTexture {
    let reference_method = if (source.luma.w, source.luma.h) == (output.w, output.h) {
        "identity"
    } else if output.w < source.luma.w || output.h < source.luma.h {
        "area_average"
    } else {
        "bilinear"
    };
    let baseline = if reference_method == "area_average" {
        resize_area(
            &source.luma.pixels,
            source.luma.w,
            source.luma.h,
            output.w,
            output.h,
        )
    } else {
        resize_bilinear(
            &source.luma.pixels,
            source.luma.w,
            source.luma.h,
            output.w,
            output.h,
        )
    };
    let (mut sum, mut ref_sum, mut count) = (0.0, 0.0, 0usize);
    for y in 1..output.h.saturating_sub(1) {
        for x in 1..output.w.saturating_sub(1) {
            let i = y * output.w + x;
            if !flat[i] {
                continue;
            }
            let lap = |data: &[f32]| {
                (4.0 * data[i] as f64
                    - data[i - 1] as f64
                    - data[i + 1] as f64
                    - data[i - output.w] as f64
                    - data[i + output.w] as f64)
                    .abs()
            };
            sum += lap(&output.pixels);
            ref_sum += lap(&baseline);
            count += 1;
        }
    }
    FlatTexture {
        samples: count,
        laplacian_mean: (count > 0).then(|| sum / count as f64),
        reference_laplacian_mean: (count > 0).then(|| ref_sum / count as f64),
        reference_method,
        ratio: (count > 0 && ref_sum / count as f64 > 1e-6).then(|| sum / ref_sum),
    }
}

#[derive(Serialize, Debug)]
struct EdgeRinging {
    samples: usize,
    hard_edges: usize,
    overshoot_mean: Option<f64>,
    overshoot_p99: Option<f64>,
}

fn edge_ringing(source: &SourceRegions, output: &LumaPlane, indices: &[usize]) -> EdgeRinging {
    let mut band = vec![false; output.w * output.h];
    let (rx, ry) = (
        output.w as f64 / source.luma.w as f64,
        output.h as f64 / source.luma.h as f64,
    );
    for &(x, y, vertical) in &source.edges {
        let (boundary, start, end, limit) = if vertical {
            (
                (x + 1) as f64 * rx,
                (y as f64 * ry).floor() as usize,
                ((y + 1) as f64 * ry).ceil() as usize,
                output.w,
            )
        } else {
            (
                (y + 1) as f64 * ry,
                (x as f64 * rx).floor() as usize,
                ((x + 1) as f64 * rx).ceil() as usize,
                output.h,
            )
        };
        let low = (boundary - 6.5).floor().max(0.0) as usize;
        let high = ((boundary + 6.5).ceil() as usize).min(limit);
        for p in low..high {
            if !((1.0..=6.0).contains(&(p as f64 + 0.5 - boundary).abs())) {
                continue;
            }
            for along in start..end.min(if vertical { output.h } else { output.w }) {
                let i = if vertical {
                    along * output.w + p
                } else {
                    p * output.w + along
                };
                band[i] = true;
            }
        }
    }
    let mut values = Vec::new();
    let mut sum = 0.0;
    for (i, &in_band) in band.iter().enumerate() {
        let si = indices[i];
        if in_band && output.opaque[i] && source.valid[si] {
            let overshoot = (source.low[si] - output.pixels[i])
                .max(output.pixels[i] - source.high[si])
                .max(0.0);
            sum += overshoot as f64;
            values.push(overshoot);
        }
    }
    values.sort_unstable_by(f32::total_cmp);
    let count = values.len();
    EdgeRinging {
        samples: count,
        hard_edges: source.edges.len(),
        overshoot_mean: (count > 0).then(|| sum / count as f64),
        overshoot_p99: (count > 0)
            .then(|| values[(0.99 * count as f64).ceil() as usize - 1] as f64),
    }
}

use crate::sr::frequency::{fft, Complex};

#[derive(Serialize, Debug)]
struct PeriodicTexture {
    patch_side: usize,
    eligible_patches: usize,
    patches: Vec<[usize; 2]>,
    highpass_rms: Option<f64>,
    narrow_peak_energy_ratio: Option<f64>,
    period_4px_energy_ratio: Option<f64>,
    peak_period_px: Option<f64>,
    peak_period_x_px: Option<f64>,
    peak_period_y_px: Option<f64>,
}

fn periodic_texture(output: &LumaPlane, smooth: &[bool]) -> PeriodicTexture {
    let mut n = FFT_MAX_SIDE;
    while n + 8 > output.w || n + 8 > output.h {
        n /= 2;
        if n < 32 {
            break;
        }
    }
    let mut report = PeriodicTexture {
        patch_side: n,
        eligible_patches: 0,
        patches: Vec::new(),
        highpass_rms: None,
        narrow_peak_energy_ratio: None,
        period_4px_energy_ratio: None,
        peak_period_px: None,
        peak_period_x_px: None,
        peak_period_y_px: None,
    };
    if n < 32 {
        return report;
    }
    let mut candidates = Vec::new();
    for y in (4..=output.h - n - 4).step_by(n / 2) {
        for x in (4..=output.w - n - 4).step_by(n / 2) {
            if (y..y + n).all(|py| {
                smooth[py * output.w + x..py * output.w + x + n]
                    .iter()
                    .all(|&v| v)
            }) {
                candidates.push([x, y]);
            }
        }
    }
    report.eligible_patches = candidates.len();
    if candidates.is_empty() {
        return report;
    }
    let count = candidates.len().min(FFT_MAX_PATCHES);
    report.patches = (0..count)
        .map(|i| candidates[(2 * i + 1) * candidates.len() / (2 * count)])
        .collect();
    let hann: Vec<f64> = (0..n)
        .map(|i| 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / (n - 1) as f64).cos())
        .collect();
    let center = (n - 1) as f64 / 2.0;
    let slope_denom = (0..n).map(|x| (x as f64 - center).powi(2)).sum::<f64>() * n as f64;
    let mut power = vec![0.0; n * n];
    let mut hp_sum_sq = 0.0;
    for &[x, y] in &report.patches {
        let mut plane = vec![0.0; n * n];
        let (mut sum, mut dx, mut dy) = (0.0, 0.0, 0.0);
        for py in 0..n {
            for px in 0..n {
                let v = output.pixels[(y + py) * output.w + x + px] as f64;
                plane[py * n + px] = v;
                sum += v;
                dx += (px as f64 - center) * v;
                dy += (py as f64 - center) * v;
            }
        }
        for py in 0..n {
            for px in 0..n {
                plane[py * n + px] -= sum / (n * n) as f64
                    + dx / slope_denom * (px as f64 - center)
                    + dy / slope_denom * (py as f64 - center);
            }
        }
        let mut rows = vec![0.0; n * n];
        for py in 0..n {
            for px in 0..n {
                rows[py * n + px] = (-4..=4)
                    .map(|k| plane[py * n + (px as isize + k).clamp(0, n as isize - 1) as usize])
                    .sum::<f64>()
                    / 9.0;
            }
        }
        let mut spectrum = vec![Complex::default(); n * n];
        for py in 0..n {
            for px in 0..n {
                let low = (-4..=4)
                    .map(|k| rows[(py as isize + k).clamp(0, n as isize - 1) as usize * n + px])
                    .sum::<f64>()
                    / 9.0;
                let high = plane[py * n + px] - low;
                hp_sum_sq += high * high;
                spectrum[py * n + px].re = high * hann[py] * hann[px];
            }
        }
        for row in spectrum.chunks_exact_mut(n) {
            fft(row);
        }
        let mut column = vec![Complex::default(); n];
        for x in 0..n {
            for y in 0..n {
                column[y] = spectrum[y * n + x];
            }
            fft(&mut column);
            for y in 0..n {
                power[y * n + x] += column[y].re.powi(2) + column[y].im.powi(2);
            }
        }
    }
    report.highpass_rms = Some((hp_sum_sq / (count * n * n) as f64).sqrt());
    let frequency = |k: usize| {
        if k <= n / 2 {
            k as f64
        } else {
            k as f64 - n as f64
        }
    };
    let radius = |x: usize, y: usize| frequency(x).hypot(frequency(y));
    let valid = |x: usize, y: usize| radius(x, y) >= 2.0 && radius(x, y) < n as f64 / 2.0;
    let mut rings = vec![Vec::new(); n / 2 + 1];
    let mut total = 0.0;
    for y in 0..n {
        for x in 0..n {
            if valid(x, y) {
                rings[radius(x, y) as usize].push(power[y * n + x]);
                total += power[y * n + x];
            }
        }
    }
    let background: Vec<f64> = rings
        .into_iter()
        .map(|mut ring| {
            ring.sort_unstable_by(f64::total_cmp);
            if ring.is_empty() {
                0.0
            } else {
                ring[ring.len() / 2]
            }
        })
        .collect();
    let mut selected = vec![false; n * n];
    let mut peak = None;
    if report.highpass_rms.unwrap() > 1e-6 && total > 1e-12 {
        for y in 0..n {
            for x in 0..n {
                if !valid(x, y) {
                    continue;
                }
                let p = power[y * n + x];
                if p <= (8.0 * background[radius(x, y) as usize]).max(total * 0.001) {
                    continue;
                }
                let wrap = |v: isize| (v + n as isize) as usize % n;
                let maximum = (-1..=1).all(|dy| {
                    (-1..=1).all(|dx| power[wrap(y as isize + dy) * n + wrap(x as isize + dx)] <= p)
                });
                if !maximum {
                    continue;
                }
                if peak.is_none_or(|(_, _, best)| p > best) {
                    peak = Some((x, y, p));
                }
                for dy in -1..=1 {
                    for dx in -1..=1 {
                        let (nx, ny) = (wrap(x as isize + dx), wrap(y as isize + dy));
                        if valid(nx, ny)
                            && power[ny * n + nx] > 4.0 * background[radius(nx, ny) as usize]
                        {
                            selected[ny * n + nx] = true;
                        }
                    }
                }
            }
        }
    }
    let (mut energy, mut four) = (0.0, 0.0);
    for y in 0..n {
        for x in 0..n {
            if selected[y * n + x] {
                let excess = (power[y * n + x] - background[radius(x, y) as usize]).max(0.0);
                energy += excess;
                let axis_four =
                    |f: f64| f.abs() > 0.0 && (3.5..=4.5).contains(&(n as f64 / f.abs()));
                if axis_four(frequency(x)) || axis_four(frequency(y)) {
                    four += excess;
                }
            }
        }
    }
    report.narrow_peak_energy_ratio = Some(if total > 1e-12 {
        (energy / total).min(1.0)
    } else {
        0.0
    });
    report.period_4px_energy_ratio = Some(if total > 1e-12 {
        (four / total).min(1.0)
    } else {
        0.0
    });
    if let Some((x, y, _)) = peak {
        report.peak_period_px = Some(n as f64 / radius(x, y));
        report.peak_period_x_px = (frequency(x) != 0.0).then(|| n as f64 / frequency(x).abs());
        report.peak_period_y_px = (frequency(y) != 0.0).then(|| n as f64 / frequency(y).abs());
    }
    report
}

fn gaussian11(data: &[f32], w: usize, h: usize) -> Vec<f32> {
    let mut kernel: Vec<f64> = (-5i32..=5)
        .map(|i| (-(i * i) as f64 / (2.0 * 1.5f64.powi(2))).exp())
        .collect();
    let norm: f64 = kernel.iter().sum();
    for v in &mut kernel {
        *v /= norm;
    }
    let mut rows = vec![0.0; w * h];
    let mut out = vec![0.0; w * h];
    for y in 0..h {
        for x in 0..w {
            rows[y * w + x] = kernel
                .iter()
                .enumerate()
                .map(|(k, &weight)| {
                    data[y * w + (x as isize + k as isize - 5).clamp(0, w as isize - 1) as usize]
                        as f64
                        * weight
                })
                .sum::<f64>() as f32;
        }
    }
    for y in 0..h {
        for x in 0..w {
            out[y * w + x] = kernel
                .iter()
                .enumerate()
                .map(|(k, &weight)| {
                    rows[(y as isize + k as isize - 5).clamp(0, h as isize - 1) as usize * w + x]
                        as f64
                        * weight
                })
                .sum::<f64>() as f32;
        }
    }
    out
}

#[derive(Serialize, Debug)]
struct GroundTruthMetrics {
    original_dimensions: [usize; 2],
    aligned_by_area_average: bool,
    samples: usize,
    mse: Option<f64>,
    psnr_db: Option<f64>,
    exact_match: bool,
    ssim_samples: usize,
    ssim: Option<f64>,
}
fn ground_truth_metrics(output: &LumaPlane, original: &LumaPlane) -> GroundTruthMetrics {
    let aligned = (original.w, original.h) != (output.w, output.h);
    let gt = resize_area(&original.pixels, original.w, original.h, output.w, output.h);
    let alpha: Vec<f32> = original
        .opaque
        .iter()
        .map(|&v| if v { 1.0 } else { 0.0 })
        .collect();
    let alpha = resize_area(&alpha, original.w, original.h, output.w, output.h);
    let valid: Vec<bool> = output
        .opaque
        .iter()
        .zip(alpha)
        .map(|(&a, b)| a && b >= 1.0 - 1e-6)
        .collect();
    let samples = valid.iter().filter(|&&v| v).count();
    let mse = (samples > 0).then(|| {
        output
            .pixels
            .iter()
            .zip(&gt)
            .zip(&valid)
            .filter(|(_, &v)| v)
            .map(|((&a, &b), _)| (a as f64 - b as f64).powi(2))
            .sum::<f64>()
            / samples as f64
    });
    let exact_match = mse.is_some_and(|v| v <= 1e-12);
    let ssim_valid = erode(&valid, output.w, output.h, 5);
    let ssim_samples = ssim_valid.iter().filter(|&&v| v).count();
    let ssim = if ssim_samples == 0 {
        None
    } else {
        let blur = |p: &[f32]| gaussian11(p, output.w, output.h);
        let a_mean = blur(&output.pixels);
        let b_mean = blur(&gt);
        let a_sq = blur(&output.pixels.iter().map(|&v| v * v).collect::<Vec<_>>());
        let b_sq = blur(&gt.iter().map(|&v| v * v).collect::<Vec<_>>());
        let cross = blur(
            &output
                .pixels
                .iter()
                .zip(&gt)
                .map(|(&a, &b)| a * b)
                .collect::<Vec<_>>(),
        );
        let (c1, c2) = ((0.01f64 * 255.0).powi(2), (0.03f64 * 255.0).powi(2));
        let sum: f64 = (0..gt.len())
            .filter(|&i| ssim_valid[i])
            .map(|i| {
                let (a, b) = (a_mean[i] as f64, b_mean[i] as f64);
                let av = (a_sq[i] as f64 - a * a).max(0.0);
                let bv = (b_sq[i] as f64 - b * b).max(0.0);
                let cov = cross[i] as f64 - a * b;
                (((2.0 * a * b + c1) * (2.0 * cov + c2)) / ((a * a + b * b + c1) * (av + bv + c2)))
                    .clamp(-1.0, 1.0)
            })
            .sum();
        Some(sum / ssim_samples as f64)
    };
    GroundTruthMetrics {
        original_dimensions: [original.w, original.h],
        aligned_by_area_average: aligned,
        samples,
        mse,
        psnr_db: mse
            .filter(|v| *v > 1e-12)
            .map(|v| 10.0 * (255.0f64.powi(2) / v).log10()),
        exact_match,
        ssim_samples,
        ssim,
    }
}

#[derive(Serialize, Debug)]
struct DiagnosticMetrics {
    dimensions: [usize; 2],
    flat_texture: FlatTexture,
    edge_ringing: EdgeRinging,
    periodic_texture: PeriodicTexture,
    ground_truth: Option<GroundTruthMetrics>,
}
fn measure(source: &SourceRegions, image: &RgbaImage, gt: Option<&LumaPlane>) -> DiagnosticMetrics {
    let output = LumaPlane::new(image);
    let (sw, sh) = (source.luma.w, source.luma.h);
    let xmap: Vec<_> = (0..output.w)
        .map(|x| ((2 * x + 1) * sw / (2 * output.w)).min(sw - 1))
        .collect();
    let ymap: Vec<_> = (0..output.h)
        .map(|y| ((2 * y + 1) * sh / (2 * output.h)).min(sh - 1) * sw)
        .collect();
    let indices: Vec<usize> = ymap
        .iter()
        .flat_map(|&y| xmap.iter().map(move |&x| y + x))
        .collect();
    let mapped = |mask: &[bool]| {
        erode(
            &indices
                .iter()
                .enumerate()
                .map(|(i, &si)| mask[si] && output.opaque[i])
                .collect::<Vec<_>>(),
            output.w,
            output.h,
            MASK_EROSION,
        )
    };
    let flat = mapped(&source.flat);
    let smooth = mapped(&source.smooth);
    DiagnosticMetrics {
        dimensions: [output.w, output.h],
        flat_texture: flat_texture(source, &output, &flat),
        edge_ringing: edge_ringing(source, &output, &indices),
        periodic_texture: periodic_texture(&output, &smooth),
        ground_truth: gt.map(|gt| ground_truth_metrics(&output, gt)),
    }
}

fn gray_image(w: u32, h: u32, pixel: impl Fn(u32, u32) -> u8) -> RgbaImage {
    ImageBuffer::from_fn(w, h, |x, y| {
        let v = pixel(x, y);
        Rgba([v, v, v, 255])
    })
}

#[test]
fn metrics_detect_flat_four_pixel_texture_and_noninteger_moire() {
    let source = SourceRegions::new(&gray_image(64, 64, |_, _| 128));
    let pattern = gray_image(256, 256, |x, _| {
        (128i32 + [0, 12, 0, -12][x as usize % 4]) as u8
    });
    let metrics = measure(&source, &pattern, None);
    assert!((11.5..12.5).contains(&metrics.flat_texture.laplacian_mean.unwrap()));
    assert_eq!(metrics.flat_texture.reference_laplacian_mean, Some(0.0));
    assert_eq!(metrics.flat_texture.ratio, None, "零分母不能伪造有限比值");
    assert!(
        metrics.periodic_texture.narrow_peak_energy_ratio.unwrap() > 0.85,
        "{metrics:?}"
    );
    assert!((metrics.periodic_texture.peak_period_px.unwrap() - 4.0).abs() < 0.05);
    let resized =
        image::imageops::resize(&pattern, 350, 350, image::imageops::FilterType::Lanczos3);
    let moire = measure(&source, &resized, None);
    assert!(
        (moire.periodic_texture.peak_period_px.unwrap() - 4.0 * 350.0 / 256.0).abs() < 0.3,
        "{moire:?}"
    );
}

#[test]
fn metrics_reject_broadband_noise_and_accept_smooth_gradients() {
    let source = SourceRegions::new(&gray_image(64, 64, |_, _| 128));
    let noisy = gray_image(384, 384, |x, y| {
        let mut k = (x + y * 384).wrapping_add(17);
        k ^= k >> 16;
        k = k.wrapping_mul(0x7feb352d);
        k ^= k >> 15;
        (116 + k % 25) as u8
    });
    let noise = measure(&source, &noisy, None);
    assert!(
        noise.periodic_texture.narrow_peak_energy_ratio.unwrap() < 0.15,
        "{noise:?}"
    );
    let gradient = SourceRegions::new(&gray_image(64, 64, |x, _| (x * 4) as u8));
    let output = gray_image(256, 256, |x, _| {
        (x as f64 * 0.8 + 20.0 + 8.0 * (x as f64 * std::f64::consts::FRAC_PI_2).sin()).round() as u8
    });
    let metrics = measure(&gradient, &output, None);
    assert_eq!(metrics.flat_texture.samples, 0);
    assert!(metrics.periodic_texture.eligible_patches > 0);
    assert!((metrics.periodic_texture.peak_period_px.unwrap() - 4.0).abs() < 0.05);
}

#[test]
fn metrics_keep_hard_edges_out_of_flat_regions_and_measure_overshoot() {
    let source = SourceRegions::new(&gray_image(32, 24, |x, _| if x < 16 { 80 } else { 180 }));
    let clean = gray_image(128, 96, |x, _| if x < 64 { 80 } else { 180 });
    let clean_metrics = measure(&source, &clean, None);
    assert_eq!(clean_metrics.flat_texture.laplacian_mean, Some(0.0));
    assert_eq!(clean_metrics.edge_ringing.overshoot_mean, Some(0.0));
    let bad = gray_image(128, 96, |x, _| match x {
        60 => 40,
        67 => 220,
        _ if x < 64 => 80,
        _ => 180,
    });
    let bad_metrics = measure(&source, &bad, None);
    assert!(bad_metrics.edge_ringing.overshoot_mean.unwrap() > 4.0);
    assert!((bad_metrics.edge_ringing.overshoot_p99.unwrap() - 40.0).abs() < 1e-4);
}

#[test]
fn ground_truth_uses_area_alignment_and_known_luminance_scores() {
    assert_eq!(resize_area(&[0.0, 60.0, 120.0], 3, 1, 2, 1), [20.0, 100.0]);
    let gt = LumaPlane::new(&gray_image(
        32,
        32,
        |x, y| if (x + y) % 2 == 0 { 90 } else { 110 },
    ));
    let metrics = ground_truth_metrics(&LumaPlane::new(&gray_image(16, 16, |_, _| 110)), &gt);
    assert!(metrics.aligned_by_area_average);
    assert_eq!(metrics.original_dimensions, [32, 32]);
    assert!((metrics.psnr_db.unwrap() - 28.1308036087).abs() < 1e-5);
    let expected_ssim = (22000.0 + 6.5025) / (22100.0 + 6.5025);
    assert!(
        (metrics.ssim.unwrap() - expected_ssim).abs() < 1e-5,
        "{metrics:?}"
    );
    let exact = ground_truth_metrics(&LumaPlane::new(&gray_image(16, 16, |_, _| 100)), &gt);
    assert!(exact.exact_match);
    assert_eq!(exact.psnr_db, None);
    assert!((exact.ssim.unwrap() - 1.0).abs() < 1e-6);
    let tiny = measure(
        &SourceRegions::new(&gray_image(1, 1, |_, _| 128)),
        &gray_image(1, 1, |_, _| 128),
        None,
    );
    assert_eq!(tiny.flat_texture.laplacian_mean, None);
    assert_eq!(tiny.periodic_texture.narrow_peak_energy_ratio, None);
    serde_json::to_vec(&tiny).unwrap();
}

fn project_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf()
}

fn model_file(name: &str) -> String {
    project_root()
        .join("models/sr")
        .join(name)
        .to_string_lossy()
        .into_owned()
}

fn benchmark_tile(value: Option<&str>) -> u32 {
    let tile = value
        .map(|s| s.parse::<u32>().expect("MOMO_SR_BENCH_TILE 必须是正整数"))
        .unwrap_or(384);
    assert!(tile > 0, "MOMO_SR_BENCH_TILE 必须大于 0");
    tile
}

#[test]
fn tile_override_preserves_default_and_validates_input() {
    assert_eq!(benchmark_tile(None), 384);
    assert_eq!(benchmark_tile(Some("256")), 256);
    assert_eq!(benchmark_tile(Some("512")), 512);
    for invalid in ["0", "-1", "abc", "4294967296", ""] {
        assert!(std::panic::catch_unwind(|| benchmark_tile(Some(invalid))).is_err());
    }
}

fn frontend_config(preset: &str, target: u32) -> (String, EnhanceConfig) {
    // runner.runEnhanceLocal + recommendedEnhanceTile；默认节点 tileSize=0、detailStrength=0。
    assert!(matches!(preset, "fast" | "balanced" | "portrait" | "professional"));
    let main = "4xLocalSRPhoto_PULSE-64x8.onnx";
    let main = std::env::var("MOMO_SR_BENCH_MAIN_MODEL").unwrap_or_else(|_| main.into());
    assert!(
        !main.is_empty()
            && !main.contains('/')
            && !main.contains(char::from(92))
            && !main.contains(':')
            && main != "..",
        "主模型必须是 models/sr 下的文件名"
    );
    (
        model_file(&main),
        EnhanceConfig {
            scale: 4,
            tile_size: benchmark_tile(std::env::var("MOMO_SR_BENCH_TILE").ok().as_deref()),
            tile_overlap: 32,
            target_long_edge: Some(target),
            detail_model_path: None,
            detail_weight: 0.0,
            dejpeg: "off".into(),
            dejpeg_model_path: None,
            bit_depth: 8,
            face_detect_model_path: None,
            face_upscale_model_path: None,
            face_restore: "identity".into(),
            face_restore_model_path: None,
            output_format: "png".into(),
            output_dpi: Some(72),
            emit_assets: true,
        },
    )
}

#[derive(Deserialize)]
struct Fixture {
    file: String,
    #[serde(rename = "groundTruth")]
    ground_truth: Option<String>,
}

fn env_path(name: &str, default: &str) -> PathBuf {
    let path = std::env::var_os(name)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(default));
    if path.is_absolute() {
        path
    } else {
        project_root().join(path)
    }
}

fn fixture_path(base: &Path, relative: &str) -> Result<PathBuf, String> {
    if Path::new(relative).is_absolute() {
        return Err(format!("夹具路径必须相对清单：{relative}"));
    }
    let path = base
        .join(relative)
        .canonicalize()
        .map_err(|e| format!("读取夹具 {relative}：{e}"))?;
    if !path.starts_with(project_root().canonicalize().map_err(|e| e.to_string())?) {
        return Err(format!("夹具超出当前工作区：{relative}"));
    }
    Ok(path)
}

fn json_file(path: &Path) -> Result<serde_json::Value, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("{}：{e}", path.display()))?;
    serde_json::from_slice(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&bytes))
        .map_err(|e| e.to_string())
}

// 无导出时只用于报告；有导出时还要与 00-model-input 的实际尺寸交叉检查。
fn expected_model_input(w: u32, h: u32, cfg: &EnhanceConfig) -> Option<[u32; 2]> {
    let longest = w.max(h);
    if cfg.target_long_edge.is_some_and(|target| target <= longest) {
        return None;
    }
    Some([w, h])
}

fn bench_case(
    source: &SourceRegions,
    bytes: &[u8],
    gt: Option<&LumaPlane>,
    preset: &str,
    stem: &str,
    out: &Path,
    main: &str,
    cfg: &EnhanceConfig,
) -> Result<serde_json::Value, String> {
    use crate::sr::SrEvent;
    use sha2::{Digest, Sha256};
    let subdir = Path::new(preset).join(stem);
    let dump_dir = crate::sr::sr_dump_root().map(|root| root.join(&subdir));
    if let Some(dir) = &dump_dir {
        if crate::sr::dump_conflicts_with_output(dir, out.to_str().ok_or("输出路径不是 UTF-8")?)
            .map_err(|e| e.to_string())?
        {
            return Err("诊断目录与正式输出冲突，不创建或清理该目录".into());
        }
        // 避免重跑时把旧的未经过阶段当成本轮产物；只清理本基准的固定诊断文件名。
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        for stage in [
            "00-model-input",
            "01-after-dejpg",
            "02-main-up",
            "03-fused",
            "04-edge-protected",
            "05-faces",
            "05b-flat-smoothed",
            "06-consistency",
            "07-final",
        ] {
            let file = dir.join(format!("{stage}.png"));
            if file.exists() {
                std::fs::remove_file(file).map_err(|e| e.to_string())?;
            }
        }
        let manifest = dir.join("stages.json");
        if manifest.exists() {
            std::fs::remove_file(manifest).map_err(|e| e.to_string())?;
        }
    }
    for path in std::iter::once(main)
        .chain(cfg.dejpeg_model_path.as_deref())
        .chain(cfg.face_detect_model_path.as_deref())
    {
        if !Path::new(path).is_file() {
            return Err(format!("本地模型缺失（不下载、不换模型）：{path}"));
        }
    }
    let logs = std::cell::RefCell::new(Vec::new());
    let started = std::time::Instant::now();
    let result = crate::sr::with_dump_subdir(&subdir, || {
        run_core(
            &format!("p14-{preset}-{stem}"),
            bytes,
            out.to_str().ok_or("输出路径不是 UTF-8")?,
            main,
            cfg,
            &|event| match event {
                SrEvent::Stage { stage, pct } => {
                    eprintln!("{preset}/{stem} {:.0}% {stage}", pct * 100.0)
                }
                SrEvent::Log { msg } => {
                    eprintln!("{preset}/{stem} {msg}");
                    logs.borrow_mut().push(msg);
                }
                _ => {}
            },
        )
    })?;
    let run_wall_ms = started.elapsed().as_millis() as u64;
    let metrics_start = std::time::Instant::now();
    let final_bytes = std::fs::read(out).map_err(|e| e.to_string())?;
    let final_image = crate::image_readback::decode_bytes(&final_bytes)
        .map_err(|e| e.to_string())?
        .into_rgba8();
    let mut stages = serde_json::Map::new();
    stages.insert(
        "07-final".into(),
        serde_json::to_value(measure(source, &final_image, gt)).map_err(|e| e.to_string())?,
    );
    let model_in = expected_model_input(source.luma.w as u32, source.luma.h as u32, cfg);
    let mut dump_manifest = None;
    if let Some(dir) = &dump_dir {
        let manifest = json_file(&dir.join("stages.json"))?;
        if manifest["model_in"] != serde_json::json!(model_in) {
            return Err("模型输入报告与实际阶段尺寸不一致".into());
        }
        if manifest["errors"]
            .as_array()
            .is_none_or(|errors| !errors.is_empty())
        {
            return Err(format!("诊断导出不完整：{}", manifest["errors"]));
        }
        let dumped_stages = manifest["stages"].as_array().ok_or("阶段清单缺少 stages")?;
        for name in [
            "02-main-up",
            "04-edge-protected",
            "05b-flat-smoothed",
            "06-consistency",
        ] {
            if let Some(stage) = dumped_stages.iter().find(|s| s["name"] == name) {
                if stage["written"] != true {
                    return Err(format!("阶段未写出：{name}"));
                }
                let image = crate::image_readback::decode_file(&dir.join(format!("{name}.png")))
                    .map_err(|e| e.to_string())?
                    .into_rgba8();
                stages.insert(
                    name.into(),
                    serde_json::to_value(measure(source, &image, gt)).map_err(|e| e.to_string())?,
                );
            }
        }
        let dumped_final = crate::image_readback::decode_file(&dir.join("07-final.png"))
            .map_err(|e| e.to_string())?
            .into_rgba8();
        if dumped_final != final_image {
            return Err("07-final 与正式输出像素不一致".into());
        }
        dump_manifest = Some(manifest);
    }
    Ok(serde_json::json!({
        "output": out, "output_sha256": format!("{:x}", Sha256::digest(&final_bytes)),
        "model_in": model_in, "pre_downscaled": model_in.is_some_and(|dims| dims != [source.luma.w as u32, source.luma.h as u32]),
        "model_in_source": if dump_dir.is_some() { "verified_against_dump" } else { "original_source_dimensions" },
        "stageTimings": result.stage_timings, "steps": result.steps, "modelInput": result.model_input,
        "elapsed_ms": result.elapsed_ms, "run_wall_ms": run_wall_ms,
        "metrics_ms": metrics_start.elapsed().as_millis() as u64,
        "pipeline": result.pipeline, "backend_reported": result.backend, "backend_verified": false,
        "tile_size_used": result.tile_size_used, "tiles": result.tiles,
        "quality": result.quality, "fidelity": result.fidelity, "face_report": result.face_report,
        "logs": logs.into_inner(), "dump_dir": dump_dir, "dump_manifest": dump_manifest, "stages": stages,
    }))
}

#[test]
#[ignore = "读取 MOMO_SR_BENCH_*，仅运行本地已有模型；真实显卡全量基准请在沙箱外执行"]
fn upscale_benchmark() {
    // 独立基准进程先固定 CPU 环境；产品缓存的后续 init 不会覆盖已提交的环境。
    let force_cpu = std::env::var("MOMO_SR_BENCH_CPU").is_ok_and(|v| v == "1");
    if force_cpu {
        crate::sr::test_cpu_environment();
        eprintln!("P14 基准执行提供者：显式 CPU（无 DirectML 提供者）");
    }
    let manifest_path = env_path(
        "MOMO_SR_BENCH_MANIFEST",
        "work/build-cache/p14/upscale-fixtures/manifest.json",
    );
    let out_root = env_path("MOMO_SR_BENCH_OUT", "work/build-cache/p14-u1a/bench");
    let fixtures: Vec<Fixture> =
        serde_json::from_value(json_file(&manifest_path).expect("清单读取失败"))
            .expect("清单必须是 {file, groundTruth?} 数组");
    let target: u32 = std::env::var("MOMO_SR_BENCH_TARGET")
        .unwrap_or_else(|_| "3840".into())
        .parse()
        .expect("目标长边必须是整数");
    assert!(target >= 64, "与前端相同，目标长边至少 64");
    let only = std::env::var("MOMO_SR_BENCH_ONLY").ok();
    let mut presets = Vec::new();
    for preset in std::env::var("MOMO_SR_BENCH_PRESETS")
        .unwrap_or_else(|_| "balanced,portrait".into())
        .split(',')
        .map(str::trim)
    {
        assert!(
            matches!(preset, "balanced" | "portrait"),
            "未知基准档位：{preset}"
        );
        if !presets.iter().any(|p| p == preset) {
            presets.push(preset.to_owned());
        }
    }
    let fixtures: Vec<_> = fixtures
        .into_iter()
        .filter(|f| {
            only.as_ref().is_none_or(|filter| {
                Path::new(&f.file)
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .contains(filter)
            })
        })
        .collect();
    assert!(!fixtures.is_empty(), "筛选后没有测试图");
    let mut names = std::collections::HashSet::new();
    for fixture in &fixtures {
        let stem = Path::new(&fixture.file)
            .file_stem()
            .expect("夹具缺少文件名")
            .to_string_lossy()
            .into_owned();
        assert!(
            names.insert(stem),
            "同名输出会覆盖，请消除清单中的重复文件名"
        );
    }
    std::fs::create_dir_all(&out_root).expect("创建输出目录失败");
    let parameters = serde_json::json!({
        "luminance": "Y'=0.299R+0.587G+0.114B, sRGB code values, 0..255; opaque only",
        "flat_stddev_lt": FLAT_STDDEV, "flat_window": 3, "mask_erosion_output_px": MASK_EROSION,
        "gradient_plane_residual_stddev_lt": GRADIENT_RESIDUAL_STDDEV, "gradient_max_slope": GRADIENT_MAX_SLOPE,
        "hard_edge_adjacent_delta_ge": HARD_EDGE_DELTA, "ring_band_output_px": [1, 6],
        "fft_max_side": FFT_MAX_SIDE, "fft_max_patches": FFT_MAX_PATCHES,
        "fft_highpass_box_side": 9, "fft_radial_median_peak_multiplier": 8,
        "fft_min_peak_fraction": 0.001, "ssim_window": "11x11 Gaussian, sigma=1.5, K1=.01, K2=.03, L=255",
    });
    let mut report = serde_json::json!({
        "schema_version": 1, "manifest": manifest_path, "out": out_root,
        "target_long_edge": target, "presets": presets, "only": only, "metric_parameters": parameters,
        "backend_note": "产品 directml 标签不是设备证明；CPU 基准以独立进程在模型加载前固定 CPU EP",
        "cpu_environment_committed": force_cpu,
        "cpu_threads_available": std::thread::available_parallelism().map_or(1,|n|n.get()),
        "entries": [],
    });
    let mut failures = 0;
    for fixture in &fixtures {
        let loaded = (|| -> Result<_, String> {
            let file = fixture_path(manifest_path.parent().unwrap(), &fixture.file)?;
            let bytes = std::fs::read(file).map_err(|e| e.to_string())?;
            let image = image::load_from_memory(&bytes)
                .map_err(|e| e.to_string())?
                .to_rgba8();
            let gt = fixture
                .ground_truth
                .as_ref()
                .map(|file| {
                    let path = fixture_path(manifest_path.parent().unwrap(), file)?;
                    Ok::<_, String>(LumaPlane::new(
                        &image::open(path).map_err(|e| e.to_string())?.to_rgba8(),
                    ))
                })
                .transpose()?;
            Ok((bytes, SourceRegions::new(&image), gt))
        })();
        let stem = Path::new(&fixture.file)
            .file_stem()
            .unwrap()
            .to_string_lossy();
        for preset in &presets {
            let (main, cfg) = frontend_config(preset, target);
            let preset_dir = out_root.join(preset);
            std::fs::create_dir_all(&preset_dir).expect("创建档位目录失败");
            let out = preset_dir.join(format!("{stem}.png"));
            let result = match &loaded {
                Ok((bytes, regions, gt)) => bench_case(
                    regions,
                    bytes,
                    gt.as_ref(),
                    preset,
                    &stem,
                    &out,
                    &main,
                    &cfg,
                ),
                Err(error) => Err(error.clone()),
            };
            let mut entry = serde_json::json!({ "file": fixture.file, "ground_truth_file": fixture.ground_truth,
                "preset": preset, "main_model": main, "config": cfg });
            match result {
                Ok(value) => {
                    entry
                        .as_object_mut()
                        .unwrap()
                        .extend(value.as_object().unwrap().clone());
                    entry["status"] = "ok".into();
                }
                Err(error) => {
                    eprintln!("{preset}/{stem} 失败：{error}");
                    entry["status"] = "error".into();
                    entry["error"] = error.into();
                    failures += 1;
                }
            }
            report["entries"].as_array_mut().unwrap().push(entry);
            std::fs::write(
                out_root.join("metrics.json"),
                serde_json::to_vec_pretty(&report).unwrap(),
            )
            .expect("写指标汇总失败");
        }
    }
    eprintln!(
        "基准完成：{}，失败 {} 项",
        out_root.join("metrics.json").display(),
        failures
    );
    assert_eq!(failures, 0, "基准含失败项，实际结果已保存到 metrics.json");
}

#[test]
#[ignore = "由 dump_does_not_change_output_bytes 在隔离环境变量的子测试进程调用"]
fn dump_probe() {
    let out = PathBuf::from(std::env::var_os("MOMO_SR_DUMP_PROBE_OUT").expect("缺少探针输出"));
    let case = std::env::var("MOMO_SR_DUMP_PROBE_CASE").unwrap();
    let (width, height) = if case == "cap" { (1600, 4) } else { (48, 32) };
    let source: RgbaImage = ImageBuffer::from_fn(width, height, |x, y| {
        if (12..36).contains(&x) && (8..24).contains(&y) {
            Rgba([210, 190, 70, 255])
        } else {
            Rgba([
                (70 + x) as u8,
                (60 + y) as u8,
                96,
                if x < 3 { 100 } else { 255 },
            ])
        }
    });
    let mut bytes = std::io::Cursor::new(Vec::new());
    source
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    let target = match case.as_str() {
        "resample" => 24,
        "cap" => 1601,
        _ => 233,
    };
    let (mut main, mut cfg) = frontend_config("balanced", target);
    cfg.tile_size = 64;
    cfg.tile_overlap = 16;
    cfg.dejpeg = "off".into();
    cfg.emit_assets = false;
    if case == "model16" {
        cfg.bit_depth = 16;
    }
    if case == "cap" {
        main = model_file("4xLocalSRPhoto_PULSE-64x8.onnx");
    }
    if case == "branches" {
        cfg.dejpeg_model_path = Some(model_file("1xDeJPG_realplksr_otf_60_fp32_opset17.onnx"));
        cfg.dejpeg = "on".into();
        cfg.detail_model_path = Some(model_file("4xLocalSRPhoto_PULSE-64x8.onnx"));
        cfg.detail_weight = 0.14;
    }
    run_core(
        "p14-dump-probe",
        bytes.get_ref(),
        out.to_str().unwrap(),
        &main,
        &cfg,
        &|_| {},
    )
    .expect("合成图管线必须完成");
    if case == "resample" {
        // 本探针进程只运行此一个测试，修改环境不会触及其他测试线程。
        let changed = out.parent().unwrap().join("must-not-reread-env");
        std::env::set_var("MOMO_SR_DUMP_DIR", &changed);
        let repeat = out.with_extension("repeat.png");
        run_core(
            "p14-cached-dump-probe",
            bytes.get_ref(),
            repeat.to_str().unwrap(),
            &main,
            &cfg,
            &|_| {},
        )
        .expect("缓存环境后的重复运行必须完成");
        assert!(!changed.exists(), "诊断环境变量被重复读取");
        assert_eq!(std::fs::read(&out).unwrap(), std::fs::read(repeat).unwrap());
    }
}

fn run_dump_probe(case: &str, out: &Path, dump: Option<&Path>) {
    let mut command = Command::new(std::env::current_exe().unwrap());
    command
        .args([
            "--ignored",
            "--exact",
            "sr_bench::dump_probe",
            "--nocapture",
        ])
        .env("MOMO_SR_DUMP_PROBE_OUT", out)
        .env("MOMO_SR_DUMP_PROBE_CASE", case)
        .env_remove("MOMO_SR_DUMP_DIR");
    if let Some(dir) = dump {
        command.env("MOMO_SR_DUMP_DIR", dir);
    }
    let output = command.output().expect("启动隔离测试进程失败");
    assert!(
        output.status.success(),
        "探针失败：{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn dump_does_not_change_output_bytes() {
    // 子测试进程各自读取一次环境，避免并行测试修改进程环境或污染 OnceLock。
    let root = project_root().join(format!(
        "work/build-cache/p14-u1b/dump-invariance-{}",
        std::process::id()
    ));
    for case in ["resample", "model8", "model16", "branches", "cap"] {
        let dir = root.join(case);
        std::fs::create_dir_all(&dir).unwrap();
        let plain = dir.join("plain.png");
        let observed = dir.join("observed.png");
        let dump = dir.join("stages");
        run_dump_probe(case, &plain, None);
        run_dump_probe(case, &observed, Some(&dump));
        assert_eq!(
            std::fs::read(&plain).unwrap(),
            std::fs::read(&observed).unwrap(),
            "{case} 输出字节改变"
        );
        let manifest: serde_json::Value = serde_json::from_slice(
            &std::fs::read(dump.join("stages.json")).expect("启用后必须有阶段清单"),
        )
        .unwrap();
        assert!(manifest["qa"].is_object());
        let stages = manifest["stages"].as_array().unwrap();
        assert!(stages.iter().any(|s| s["name"] == "07-final"));
        assert!(!stages.iter().any(|s| s["name"] == "05-faces"));
        for optional in ["01-after-dejpg", "03-fused"] {
            assert_eq!(
                stages.iter().any(|s| s["name"] == optional),
                case == "branches"
            );
        }
        if case == "resample" {
            assert_eq!(stages.len(), 1, "只重采样时不应伪造模型阶段");
            assert!(manifest["model_in"].is_null());
            let blocked = dir.join("blocked-directory");
            std::fs::write(&blocked, b"regular file").unwrap();
            let failed_dump = dir.join("dump-error.png");
            run_dump_probe(case, &failed_dump, Some(&blocked));
            assert_eq!(
                std::fs::read(&plain).unwrap(),
                std::fs::read(failed_dump).unwrap(),
                "诊断 I/O 失败不能影响正式输出"
            );
        } else {
            assert_eq!(
                manifest["model_in"],
                if case == "cap" {
                    serde_json::json!([1600, 4])
                } else {
                    serde_json::json!([48, 32])
                }
            );
            assert_eq!(manifest["pre_downscaled"], false);
            for name in [
                "00-model-input",
                "02-main-up",
                "05b-flat-smoothed",
                "06-consistency",
            ] {
                assert!(dump.join(format!("{name}.png")).exists());
            }
        }
        let saved = image::open(&observed).unwrap().to_rgba8();
        let diagnostic = image::open(dump.join("07-final.png")).unwrap();
        assert_eq!(diagnostic.color(), image::ColorType::Rgba8);
        assert_eq!(saved, diagnostic.to_rgba8(), "末阶段必须来自实际写盘图");
        eprintln!("{case}: 输出 PNG 字节一致，{} 个真实阶段", stages.len());
    }
}

#[test]
fn dump_path_collision_keeps_formal_output_intact() {
    let root = project_root().join(format!(
        "work/build-cache/p14-u1b/dump-collision-{}",
        std::process::id()
    ));
    std::fs::create_dir_all(&root).unwrap();
    let plain = root.join("plain.png");
    let reserved = root.join("07-final.png");
    run_dump_probe("model16", &plain, None);
    run_dump_probe("model16", &reserved, Some(&root));
    assert_eq!(
        std::fs::read(&plain).unwrap(),
        std::fs::read(&reserved).unwrap(),
        "诊断快照不能覆盖同名正式文件"
    );
    assert_eq!(
        std::fs::read(&reserved).unwrap()[24],
        16,
        "正式 PNG 位深不能被诊断改成 8 位"
    );
    assert!(!root.join("stages.json").exists(), "冲突目录应禁用诊断");
    let same_as_file = root.join("output-path.png");
    run_dump_probe("resample", &same_as_file, Some(&same_as_file));
    assert!(
        same_as_file.is_file(),
        "诊断不能把输出文件路径提前创建为目录"
    );
}


#[test]
#[ignore]
fn verify_v41_production_entry() {
    let root = project_root();
    let model = root.join("models/sr/4xLocalSRPhoto_PULSE-64x8.onnx");
    assert!(model.is_file(), "缺少主模型 {}", model.display());
    assert!(
        root.join("models/sr/ffdnet-color.onnx").is_file(),
        "缺少可选去噪模型 ffdnet-color.onnx"
    );
    let out_dir = root.join("work/agent-runs/long-sr-20261202/verify/momo-entry-v41");
    std::fs::create_dir_all(&out_dir).unwrap();
    let manifest_text = std::fs::read_to_string(
        root.join("work/agent-runs/long-sr-20261202/plan/frozen-manifest.json"),
    )
    .unwrap();
    let manifest: serde_json::Value = serde_json::from_str(&manifest_text).unwrap();
    let samples = manifest["samples"].as_array().unwrap();
    for sid in ["N01", "S01"] {
        let item = samples
            .iter()
            .find(|s| s["id"].as_str() == Some(sid))
            .unwrap();
        for (kind, key) in [("dirty", "dirty1"), ("clean", "clean1")] {
            let input_path = item[key].as_str().unwrap();
            let input_bytes = std::fs::read(input_path).unwrap();
            let out_path = out_dir.join(format!("{sid}-{kind}.png"));
            let cfg = EnhanceConfig {
                scale: 4,
                tile_size: 256,
                tile_overlap: 32,
                target_long_edge: None,
                detail_model_path: None,
                detail_weight: 0.0,
                dejpeg: "off".into(),
                dejpeg_model_path: None,
                bit_depth: 8,
                face_detect_model_path: None,
                face_upscale_model_path: None,
                face_restore: "off".into(),
                face_restore_model_path: None,
                output_format: "png".into(),
                output_dpi: None,
                emit_assets: false,
            };
            let res = run_core(
                &format!("verify-v41-{sid}-{kind}"),
                &input_bytes,
                out_path.to_str().unwrap(),
                model.to_str().unwrap(),
                &cfg,
                &|_| {},
            )
            .unwrap();
            eprintln!(
                "MOMO_ENTRY {sid} {kind} => {}x{} elapsed={}ms steps={:?}",
                res.width, res.height, res.elapsed_ms, res.steps
            );
        }
    }
}
