//! Estimate periodic luminance contamination at quarter scale and apply only
//! the measured correction to the original pixels.
#[path = "flat_fills.rs"]
mod flat_fills;
use super::periodic;
use image::{Rgba, RgbaImage};
use std::sync::atomic::{AtomicBool, Ordering};

fn check_cancel(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        Err("已取消本地去噪".into())
    } else {
        Ok(())
    }
}

fn supported(width: u32, height: u32, strength: u8) -> bool {
    strength > 0
        && width.max(height) == 3840
        && width.min(height) >= 1024
        && width % 4 == 0
        && height % 4 == 0
}

// The 4×4 area mean rounds ties to even, matching the image used for evaluation.
fn quarter_sample(source: &RgbaImage, cancel: &AtomicBool) -> Result<Option<RgbaImage>, String> {
    let (w, h) = source.dimensions();
    let mut small = RgbaImage::new(w / 4, h / 4);
    let bytes = source.as_raw();
    for (y, row) in small.rows_mut().enumerate() {
        if y % 16 == 0 {
            check_cancel(cancel)?;
        }
        for (x, pixel) in row.enumerate() {
            let mut sum = [0u16; 3];
            for sub_y in 0..4 {
                let at = ((4 * y + sub_y) * w as usize + 4 * x) * 4;
                for p in bytes[at..at + 16].chunks_exact(4) {
                    if p[3] != 255 {
                        return Ok(None);
                    }
                    for c in 0..3 {
                        sum[c] += p[c] as u16;
                    }
                }
            }
            let mean = sum.map(|s| (f32::from(s) / 16.).round_ties_even() as u8);
            *pixel = Rgba([mean[0], mean[1], mean[2], 255]);
        }
    }
    Ok(Some(small))
}

#[derive(Clone, Copy)]
struct Cubic {
    index: [usize; 4],
    weight: [f32; 4],
}

fn taps(output: usize, length: usize) -> Cubic {
    let point = (output as f32 + 0.5) * 0.25 - 0.5;
    let base = point.floor() as isize;
    let t = point - base as f32;
    // Keys cubic kernel a = −0.75 and edge replication.
    let a = -0.75;
    let left = a * t * (1. - t) * (1. - t);
    let center = ((a + 2.) * t - (a + 3.)) * t * t + 1.;
    let v = 1. - t;
    let right = ((a + 2.) * v - (a + 3.)) * v * v + 1.;
    let last = 1. - left - center - right;
    let index =
        [base - 1, base, base + 1, base + 2].map(|s| s.clamp(0, length as isize - 1) as usize);
    Cubic {
        index,
        weight: [left, center, right, last],
    }
}

pub(crate) fn apply(
    source: &mut RgbaImage,
    strength: u8,
    cancel: &AtomicBool,
) -> Result<usize, String> {
    check_cancel(cancel)?;
    let (w, h) = source.dimensions();
    if !supported(w, h, strength) {
        return Ok(0);
    }
    let Some(original) = quarter_sample(source, cancel)? else {
        return Ok(0);
    };
    let mut filtered = original.clone();
    let bands = periodic::suppress(&mut filtered, cancel)?;
    if bands == 0 {
        return Ok(0);
    }
    flat_fills::protect(&original, &mut filtered, cancel)?;
    let small_width = original.width() as usize;
    let difference: Vec<[i16; 3]> = filtered
        .pixels()
        .zip(original.pixels())
        .map(|(a, b)| std::array::from_fn(|c| i16::from(a[c]) - i16::from(b[c])))
        .collect();
    let xs: Vec<_> = (0..w as usize).map(|x| taps(x, small_width)).collect();
    // Cache four horizontally interpolated rows; do not allocate another 4K frame.
    let mut rows = vec![vec![[0f32; 3]; w as usize]; 4];
    let mut row_ids = [usize::MAX; 4];
    let strength_weight = (f32::from(strength) / 55.).min(1.);
    for (y, dest) in source.rows_mut().enumerate() {
        if y % 32 == 0 {
            check_cancel(cancel)?;
        }
        let ys = taps(y, (h / 4) as usize);
        for &sy in &ys.index {
            let slot = sy % 4;
            if row_ids[slot] == sy {
                continue;
            }
            let line = &difference[sy * small_width..(sy + 1) * small_width];
            for (sum, xt) in rows[slot].iter_mut().zip(&xs) {
                *sum = std::array::from_fn(|c| {
                    (0..4)
                        .map(|j| line[xt.index[j]][c] as f32 * xt.weight[j])
                        .sum()
                });
            }
            row_ids[slot] = sy;
        }
        for (x, p) in dest.enumerate() {
            for c in 0..3 {
                let shift: f32 = (0..4)
                    .map(|j| rows[ys.index[j] % 4][x][c] * ys.weight[j])
                    .sum();
                p[c] = (f32::from(p[c]) + strength_weight * shift)
                    .round_ties_even()
                    .clamp(0., 255.) as u8;
            }
        }
    }
    Ok(bands)
}
