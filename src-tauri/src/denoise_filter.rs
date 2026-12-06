//! Edge-aware, undecimated multiscale filtering on the original pixel grid.
//! Only the first two scales affect luminance. Coarser scales reduce chroma variation.
//! Fixed-point working buffers keep the temporary storage below 14 bytes per pixel.

const FP: f32 = 16.0;
const SCALES: [usize; 9] = [1, 2, 4, 8, 16, 32, 64, 96, 144];

fn quantile(hist: &[u32], count: u32, fraction: u32) -> usize {
    let rank = (u64::from(count).saturating_sub(1) * u64::from(fraction) / 100) as u32;
    let mut cumulative = 0;
    for (value, &n) in hist.iter().enumerate() {
        cumulative += n;
        if cumulative > rank {
            return value;
        }
    }
    0
}

fn luma(rgb: [f32; 3]) -> f32 {
    0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
}

#[derive(Clone, Copy)]
struct Region {
    left: usize,
    top: usize,
    right: usize,
    bottom: usize,
}

fn estimate_noise(rgba: &[u8], width: usize, region: Region, step: usize) -> (f32, f32) {
    // Measure diagonal residuals in relatively flat 2×2 patches. Coarse contrast
    // helps distinguish texture on hair or type from a patch of noisy background.
    let mut patches = Vec::new();
    let mut activity_hist = [0u32; 1021];
    let mut contrast_hist = [0u32; 256];
    for y in (region.top..region.bottom.saturating_sub(1)).step_by(step) {
        for x in (region.left..region.right.saturating_sub(1)).step_by(step) {
            let pos = 4 * (y * width + x);
            let a = &rgba[pos..pos + 4];
            let b = &rgba[pos + 4..pos + 8];
            let c = &rgba[pos + 4 * width..pos + 4 * width + 4];
            let d = &rgba[pos + 4 * width + 4..pos + 4 * width + 8];
            if [a[3], b[3], c[3], d[3]] != [255; 4] {
                continue;
            }
            let mut activity = 0;
            let mut diagonal = [0.0; 3];
            for k in 0..3 {
                let (a, b, c, d) = (a[k] as i32, b[k] as i32, c[k] as i32, d[k] as i32);
                activity =
                    activity.max((a - b).abs() + (a - c).abs() + (d - b).abs() + (d - c).abs());
                diagonal[k] = (a + d - b - c) as f32 * 0.5;
            }
            let l = luma(diagonal);
            let chroma = (diagonal[0] - l).abs().max((diagonal[2] - l).abs());
            let bin = |v: f32| (v.abs() * 8.0).round().min(2040.0) as usize;
            activity_hist[activity as usize] += 1;
            patches.push((activity as usize, bin(l), bin(chroma)));
            let far_x = (x + 4).min(region.right - 1);
            let far_y = (y + 4).min(region.bottom - 1);
            let diagonal = 4 * (far_y * width + far_x);
            // Only opaque pixels participate in this filter. RGB beneath a cutout
            // must not decide whether an adjacent visible patch is denoised.
            let far = if rgba[diagonal + 3] == 255 {
                diagonal
            } else {
                [4 * (y * width + far_x), 4 * (far_y * width + x)]
                    .into_iter()
                    .find(|&i| rgba[i + 3] == 255)
                    .unwrap_or(pos + 4 * width + 4)
            };
            let contrast = (0..3)
                .map(|k| a[k].abs_diff(rgba[far + k]))
                .max()
                .unwrap_or(0);
            contrast_hist[contrast as usize] += 1;
        }
    }
    let limit = quantile(&activity_hist, patches.len() as u32, 65);
    let contrast = quantile(&contrast_hist, patches.len() as u32, 70);
    let mut residual = [0u32; 2041];
    let mut chroma_residual = [0u32; 2041];
    let mut count = 0;
    for (activity, hp, cp) in patches {
        if activity <= limit {
            residual[hp] += 1;
            chroma_residual[cp] += 1;
            count += 1;
        }
    }
    let l = quantile(&residual, count, 65) as f32;
    let c = quantile(&chroma_residual, count, 65) as f32;
    (l.max(0.8 * c) / (8.0 * 0.935), contrast as f32)
}

const REGION_SIZE: usize = 128;

fn local_mix(grid: &[f32], cols: usize, rows: usize, x: usize, y: usize) -> f32 {
    if grid.is_empty() {
        return 0.0;
    }
    let coord = |v: usize, n: usize| {
        ((v as f32 + 0.5) / REGION_SIZE as f32 - 0.5).clamp(0.0, (n - 1) as f32)
    };
    let gx = coord(x, cols);
    let gy = coord(y, rows);
    let ix = gx as usize;
    let iy = gy as usize;
    let jx = (ix + 1).min(cols - 1);
    let jy = (iy + 1).min(rows - 1);
    let fx = gx - ix as f32;
    let fy = gy - iy as f32;
    let u = grid[iy * cols + ix] * (1.0 - fx) + grid[iy * cols + jx] * fx;
    let v = grid[jy * cols + ix] * (1.0 - fx) + grid[jy * cols + jx] * fx;
    u * (1.0 - fy) + v * fy
}

/// A wide color pass is useful only for spatially correlated color speckles.
fn chroma_pass_count(
    current: &[[u16; 3]],
    fine_y: &[u16],
    rgba: &[u8],
    width: usize,
    height: usize,
) -> usize {
    let radius = 12;
    if width <= 2 * radius || height <= 2 * radius {
        return 3;
    }
    let stride = ((width * height) as f64 / 20_000.0).sqrt().ceil().max(4.0) as usize;
    let mut samples = 0;
    let mut blobs = 0;
    let mut inspected = 0;
    for y in (radius..height - radius).step_by(stride) {
        for x in (radius..width - radius).step_by(stride) {
            let i = y * width + x;
            inspected += 1;
            if rgba[4 * i + 3] != 255 {
                continue;
            }
            let neighbors = [
                i - radius,
                i + radius,
                i - radius * width,
                i + radius * width,
            ];
            if !neighbors
                .iter()
                .all(|&j| rgba[4 * j + 3] == 255 && fine_y[j].abs_diff(fine_y[i]) < 6 * 16)
            {
                continue;
            }
            samples += 1;
            let mut diff = [0i32; 2];
            for j in neighbors {
                for (k, channel) in [0, 2].into_iter().enumerate() {
                    diff[k] += i32::from(current[j][channel])
                        - i32::from(current[i][channel])
                        - i32::from(fine_y[j])
                        + i32::from(fine_y[i]);
                }
            }
            if diff[0].abs().max(diff[1].abs()) > 4 * 16 * 3 {
                blobs += 1;
            }
        }
    }
    if samples >= 24 && blobs * 100 > samples * 9 {
        SCALES.len()
    } else if inspected > 0 && samples * 2 > inspected {
        5
    } else {
        3
    }
}

fn structure_weight(
    luma_grid: &[u16],
    width: usize,
    height: usize,
    x: usize,
    y: usize,
    sigma: f32,
) -> f32 {
    let at = |dx: isize, dy: isize| {
        let px = x.saturating_add_signed(dx).min(width - 1);
        let py = y.saturating_add_signed(dy).min(height - 1);
        f32::from(luma_grid[py * width + px]) / FP
    };
    let gx = (at(2, 0) - at(-2, 0)).abs();
    let gy = (at(0, 2) - at(0, -2)).abs();
    let edge = gx
        .max(gy)
        .max((at(0, 0) - (at(2, 0) + at(-2, 0) + at(0, 2) + at(0, -2)) * 0.25).abs() * 1.5);
    let ratio = edge / (6.0 + sigma * 0.9);
    1.0 / (1.0 + ratio * ratio)
}

/// Processes opaque RGB and never changes the alpha channel or the RGB of translucent pixels.
/// The callback can cancel between scanline groups, including before the no-op return.
pub(super) fn cleanup(
    rgba: &mut [u8],
    width: usize,
    height: usize,
    strength: u8,
    mut progress: impl FnMut(f32) -> Result<(), String>,
) -> Result<u32, String> {
    if width == 0
        || height == 0
        || width.checked_mul(height).and_then(|n| n.checked_mul(4)) != Some(rgba.len())
    {
        return Err("去噪像素缓冲区尺寸无效".into());
    }
    progress(0.0)?;
    let full = Region {
        left: 0,
        top: 0,
        right: width,
        bottom: height,
    };
    let step = 2 * (((width * height) as f64 / 262144.0).sqrt().ceil().max(1.0) as usize);
    let (sigma, _) = estimate_noise(rgba, width, full, step);
    let auto = ((sigma - 0.95) / 0.75).clamp(0.0, 1.0);
    let strength = f32::from(strength.min(100));
    let intensity = if strength <= 55.0 {
        0.93 * strength / 55.0
    } else {
        0.93 + 0.07 * (strength - 55.0) / 45.0
    };
    let cols = width.div_ceil(REGION_SIZE);
    let rows = height.div_ceil(REGION_SIZE);
    let mut local = Vec::new();
    if auto < 1.0 && (cols > 1 || rows > 1) {
        for iy in 0..rows {
            progress(0.0)?;
            for ix in 0..cols {
                let region = Region {
                    left: ix * REGION_SIZE,
                    top: iy * REGION_SIZE,
                    right: ((ix + 1) * REGION_SIZE).min(width),
                    bottom: ((iy + 1) * REGION_SIZE).min(height),
                };
                let (noise, contrast) = estimate_noise(rgba, width, region, 4);
                local.push(
                    ((noise - 2.6) / 2.5).clamp(0.0, 1.0)
                        * ((15.0 - contrast) / 6.0).clamp(0.0, 1.0),
                );
            }
        }
    }
    let strong_local =
        !local.is_empty() && local.iter().filter(|v| **v > 0.08).count() * 10 >= local.len();
    if (auto == 0.0 && local.iter().all(|&v| v == 0.0)) || width < 2 || height < 2 {
        progress(1.0)?;
        return Ok(1);
    }
    let mut current: Vec<[u16; 3]> = rgba
        .chunks_exact(4)
        .map(|p| {
            [
                u16::from(p[0]) * 16,
                u16::from(p[1]) * 16,
                u16::from(p[2]) * 16,
            ]
        })
        .collect();
    let mut next = vec![[0u16; 3]; current.len()];
    let mut fine_luma = vec![0u16; current.len()];
    // Bound scale to image size. After the first pass a tiny image can still finish normally.
    let scales = &SCALES[..SCALES
        .iter()
        .take_while(|&&v| v < width.max(height))
        .count()];
    let mut passes_target = 3;
    let mut passes = 0;
    let mut table = [0.0f32; 256];
    for (level, &step) in scales.iter().enumerate() {
        if level == 2 {
            passes_target = chroma_pass_count(&current, &fine_luma, rgba, width, height);
        }
        if level >= passes_target {
            break;
        }
        passes += 1;
        let range = if level == 0 {
            17.0
        } else if level == 1 {
            14.0
        } else {
            17.0
        };
        let range = range * (0.80 + 0.20 * strength / 55.0) * (sigma / 3.0).clamp(1.0, 2.0);
        for (delta, w) in table.iter_mut().enumerate() {
            *w = (-(delta as f32 / range).powi(2)).exp();
        }
        for y in 0..height {
            if y % 32 == 0 {
                progress((level as f32 + y as f32 / height as f32) / scales.len() as f32 * 0.94)?;
            }
            let yp = y.saturating_sub(step) * width;
            let row = y * width;
            let yn = (y + step).min(height - 1) * width;
            for x in 0..width {
                let i = row + x;
                let c = current[i];
                if rgba[i * 4 + 3] != 255 {
                    next[i] = c;
                    continue;
                }
                let xp = x.saturating_sub(step);
                let xn = (x + step).min(width - 1);
                let mut sum = c.map(|v| 2.0 * f32::from(v));
                let mut total = 2.0f32;
                for (p, spatial) in [
                    (row + xp, 1.0),
                    (row + xn, 1.0),
                    (yp + x, 1.0),
                    (yn + x, 1.0),
                    (yp + xp, 0.6),
                    (yp + xn, 0.6),
                    (yn + xp, 0.6),
                    (yn + xn, 0.6),
                ] {
                    if rgba[p * 4 + 3] != 255 {
                        continue;
                    }
                    let v = current[p];
                    let delta = c[0]
                        .abs_diff(v[0])
                        .max(c[1].abs_diff(v[1]))
                        .max(c[2].abs_diff(v[2]));
                    let delta = if level > 1 {
                        let luma_dist = fine_luma[i].abs_diff(fine_luma[p]);
                        luma_dist.max(((u32::from(delta) * 64) / 100) as u16)
                    } else {
                        delta
                    };
                    let w = table[((delta + 8) / 16) as usize] * spatial;
                    for k in 0..3 {
                        sum[k] += w * f32::from(v[k]);
                    }
                    total += w;
                }
                let inv = 1.0 / total;
                let color = sum.map(|v| (v * inv).round() as u16);
                next[i] = color;
                if level == 1 || scales.len() == 1 {
                    fine_luma[i] = luma(color.map(f32::from)).round() as u16;
                }
            }
        }
        std::mem::swap(&mut current, &mut next);
    }
    drop(next);
    for y in 0..height {
        if y % 32 == 0 {
            progress(0.94 + 0.06 * y as f32 / height as f32)?;
        }
        for x in 0..width {
            let i = y * width + x;
            let p = &mut rgba[i * 4..i * 4 + 4];
            if p[3] != 255 {
                continue;
            }
            let local_strength = local_mix(&local, cols, rows, x, y);
            let local_strength = if strong_local {
                local_strength.sqrt()
            } else {
                local_strength
            };
            let mix = intensity * auto.max(local_strength);
            let base = [p[0], p[1], p[2]].map(f32::from);
            let clean = current[i].map(|v| f32::from(v) / FP);
            let original_y = luma(base);
            let wide_y = luma(clean);
            let luminance_change = f32::from(fine_luma[i]) / FP - original_y;
            let chroma = [0, 1, 2].map(|k| clean[k] - base[k] - (wide_y - original_y));
            let max_chroma = chroma.iter().fold(0.0f32, |m, v| m.max(v.abs()));
            let flat = structure_weight(&fine_luma, width, height, x, y, sigma);
            let mix = (mix * (1.0 + 0.045 * flat)).min(1.0);
            let cap = 14.0 + 15.0 * flat;
            let protect = if passes_target == SCALES.len() {
                0.58 + 0.42 * flat
            } else {
                0.9 + 0.1 * flat
            };
            let limit = cap / max_chroma.max(cap) * protect;
            let luminance_change = luminance_change * (0.22 + 0.78 * flat);
            for k in 0..3 {
                p[k] = (base[k] + mix * (luminance_change + limit * chroma[k]))
                    .round()
                    .clamp(0.0, 255.0) as u8;
            }
        }
    }
    progress(1.0)?;
    Ok(passes)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uniform_color_and_transparent_rgb_remain_exact() {
        let mut pixels = [61, 128, 212, 255].repeat(97 * 73);
        for pixel in pixels.chunks_exact_mut(4).take(97 * 20) {
            pixel.copy_from_slice(&[25, 90, 120, 97]);
        }
        let original = pixels.clone();
        assert_eq!(cleanup(&mut pixels, 97, 73, 55, |_| Ok(())).unwrap(), 1);
        assert_eq!(pixels, original);
    }

    #[test]
    fn noise_drops_but_equal_luminance_color_boundary_survives() {
        let w = 191;
        let h = 126;
        let mut data = Vec::with_capacity(w * h * 4);
        let mut reference = Vec::new();
        let mut state = 37u32;
        for i in 0..w * h {
            let c = if i % w < w / 2 {
                [141i32, 104, 99]
            } else {
                [38, 149, 130]
            };
            let mut pixel = c;
            for channel in &mut pixel {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                *channel += ((state >> 24) % 17) as i32 - 8;
                data.push(*channel as u8);
            }
            data.push(255);
            reference.extend(c.map(|x| x as u8));
            reference.push(255u8);
        }
        let error = |rgb: &[u8]| -> i64 {
            rgb.iter()
                .zip(&reference)
                .map(|(&v, &g)| i64::from(v).abs_diff(i64::from(g)) as i64)
                .sum()
        };
        let before = error(&data);
        cleanup(&mut data, w, h, 55, |_| Ok(())).unwrap();
        assert!(error(&data) < before / 2);
        for y in 0..h {
            let left = (w * y + w / 2 - 1) * 4;
            assert!(data[left] > 125 && data[left + 4] < 52);
        }
    }

    #[test]
    fn accepts_cancellation_and_rejects_inconsistent_buffers() {
        let mut p = [0u8; 4];
        assert!(cleanup(&mut p, 2, 1, 55, |_| Ok(())).is_err());
        assert_eq!(
            cleanup(&mut p, 1, 1, 55, |_| Err("cancel".into())).unwrap_err(),
            "cancel"
        );
    }

    #[test]
    fn hidden_rgb_cannot_change_noise_cleanup_in_opaque_stripes() {
        let (w, h) = (256, 384);
        let mut state = 0x41cd_u32;
        let mut pixels = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for _ in 0..w {
                let alpha = if y < 128 && y % 8 >= 2 { 0 } else { 255 };
                let mut rgb = [128; 3];
                if y < 128 && alpha == 255 {
                    for c in &mut rgb {
                        state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                        *c = 121 + ((state >> 24) % 15) as u8;
                    }
                }
                pixels.extend(rgb);
                pixels.push(alpha);
            }
        }
        let mut dark = pixels.clone();
        for p in dark.chunks_exact_mut(4).filter(|p| p[3] == 0) {
            p[..3].fill(0);
        }
        let mut neutral = pixels.clone();
        cleanup(&mut neutral, w, h, 55, |_| Ok(())).unwrap();
        cleanup(&mut dark, w, h, 55, |_| Ok(())).unwrap();
        let mut changed = 0;
        for ((before, light), dark) in pixels
            .chunks_exact(4)
            .zip(neutral.chunks_exact(4))
            .zip(dark.chunks_exact(4))
        {
            if before[3] == 255 {
                assert_eq!(light, dark);
                changed += usize::from(light != before);
            } else {
                assert_eq!(light, before);
                assert_eq!(dark, [0; 4]);
            }
        }
        assert!(changed > w, "opaque noise should still be treated");
    }
}
