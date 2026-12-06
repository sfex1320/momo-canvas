//! Keep the periodic correction from painting new bands into observed flat fills.
use image::RgbaImage;
use std::sync::atomic::{AtomicBool, Ordering};

const RADIUS: usize = 4;
const PAD: u8 = 4;
const FADE: u8 = 4;
const LIMIT: u8 = RADIUS as u8 + PAD + FADE;

fn cancelled(cancel: &AtomicBool, row: usize) -> Result<(), String> {
    if row % 32 == 0 && cancel.load(Ordering::Relaxed) {
        return Err("已取消".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn holds_an_intact_label_and_keeps_the_distant_periodic_correction() {
        let source = RgbaImage::from_fn(160, 70, |x, y| {
            let background = if (x / 4 + y / 5) % 2 == 0 { 86 } else { 93 };
            let ink = (35..38).contains(&x) && (24..46).contains(&y);
            let v = if ink { 36 } else if (12..92).contains(&x) && (10..62).contains(&y) { 180 } else { background };
            Rgba([v, v, v, 255])
        });
        let mut filtered = source.clone();
        for (x, _, p) in filtered.enumerate_pixels_mut() {
            if x % 8 < 4 {
                for c in &mut p.0[..3] { *c += 6; }
            }
        }
        let distant = filtered.get_pixel(144, 35).to_owned();
        assert_ne!(distant, *source.get_pixel(144, 35));
        protect(&source, &mut filtered, &AtomicBool::new(false)).unwrap();
        for y in 18..53 {
            for x in 22..83 {
                assert_eq!(filtered.get_pixel(x, y), source.get_pixel(x, y));
            }
        }
        assert_eq!(*filtered.get_pixel(144, 35), distant);
    }
}

fn bounds(source: &[u8], i: usize, anchor: usize) -> (i16, i16) {
    let delta: [i16; 3] =
        std::array::from_fn(|c| i16::from(source[4 * i + c]) - i16::from(source[4 * anchor + c]));
    (
        delta[0].min(delta[1]).min(delta[2]),
        delta[0].max(delta[1]).max(delta[2]),
    )
}

pub(super) fn protect(
    before: &RgbaImage,
    after: &mut RgbaImage,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let (width, height) = (before.width() as usize, before.height() as usize);
    let source = before.as_raw();
    let mut distance = vec![LIMIT; width * height];
    let mut owner = vec![0u32; width * height];
    let mut runs = vec![0usize; width];
    let mut any = false;
    for y in 0..height {
        cancelled(cancel, y)?;
        let mut horizontal = 0;
        for (x, vertical) in runs.iter_mut().enumerate() {
            let p = (y * width + x) * 4;
            let value = &source[p..p + 4];
            horizontal = if x > 0 && value == &source[p - 4..p] {
                horizontal + 1
            } else {
                1
            };
            *vertical = if horizontal < 2 * RADIUS + 1 {
                0
            } else if y > 0 && value == &source[p - width * 4..p - width * 4 + 4] {
                *vertical + 1
            } else {
                1
            };
            if *vertical > 2 * RADIUS {
                let center = (y - RADIUS) * width + (x - RADIUS);
                distance[center] = 0;
                owner[center] = center as u32;
                any = true;
            }
        }
    }
    if !any {
        return Ok(());
    }

    // Bridge short, high-contrast glyphs enclosed between two verified samples
    // of the same fill. Mark bridges separately until both directions finish.
    for (lines, length, step, stride) in [(height, width, 1, width), (width, height, width, 1)] {
        for line in 0..lines {
            cancelled(cancel, line)?;
            let mut last = None;
            let index = |k: usize| line * stride + k * step;
            for j in 0..length {
                let i = index(j);
                if distance[i] != 0 {
                    continue;
                }
                if let Some(left) = last {
                    let a = index(left) * 4;
                    if j > left + 1
                        && j - left <= 80
                        && source[a..a + 4] == source[i * 4..i * 4 + 4]
                        && (left + 1..j).any(|k| {
                            let (lo, hi) = bounds(source, index(k), i);
                            lo <= -32 || hi >= 32
                        })
                    {
                        for k in left + 1..j {
                            distance[index(k)] = 1;
                            owner[index(k)] = i as u32;
                        }
                    }
                }
                last = Some(j);
            }
        }
    }
    for v in &mut distance {
        if *v == 1 {
            *v = 0;
        }
    }

    // Two directional scans compute capped chessboard distance and carry a
    // representative original fill sample into the narrow transition area.
    let mut visit = |i: usize, j: usize| {
        let next = distance[j] + 1;
        if next < distance[i] {
            distance[i] = next;
            owner[i] = owner[j];
        }
    };
    for y in 0..height {
        cancelled(cancel, y)?;
        for x in 0..width {
            let i = y * width + x;
            if x > 0 {
                visit(i, i - 1);
            }
            if y > 0 {
                visit(i, i - width);
                if x > 0 {
                    visit(i, i - width - 1);
                }
                if x + 1 < width {
                    visit(i, i - width + 1);
                }
            }
        }
    }
    for y in (0..height).rev() {
        cancelled(cancel, y)?;
        for x in (0..width).rev() {
            let i = y * width + x;
            if x + 1 < width {
                visit(i, i + 1);
            }
            if y + 1 < height {
                visit(i, i + width);
                if x > 0 {
                    visit(i, i + width - 1);
                }
                if x + 1 < width {
                    visit(i, i + width + 1);
                }
            }
        }
    }

    let dest = after.as_mut();
    for (i, &d) in distance.iter().enumerate() {
        if i % width == 0 {
            cancelled(cancel, i / width)?;
        }
        if d == LIMIT {
            continue;
        }
        let (x, y, a) = (i % width, i / width, owner[i] as usize);
        let k = f32::from(d.saturating_sub(RADIUS as u8 + PAD)) / f32::from(FADE);
        let gain = k * k * (3.0 - 2.0 * k);
        let (lo, hi) = bounds(source, i, a);
        // A true neutral fluctuation can be present close to clean ink. Accept
        // the part of its correction moving toward the observed fill, unless a
        // strong contrast or chroma edge crosses the immediate neighborhood.
        let neutral = hi - lo <= 2
            && lo >= -26
            && hi <= 26
            && (lo != 0 || hi != 0)
            && (y.saturating_sub(3)..=(y + 3).min(height - 1)).all(|yy| {
                (x.saturating_sub(3)..=(x + 3).min(width - 1)).all(|xx| {
                    let (lo, hi) = bounds(source, yy * width + xx, a);
                    hi - lo < 8 && lo >= -32 && hi <= 32
                })
            });
        for c in 0..3 {
            let j = i * 4 + c;
            let raw = f32::from(dest[j]) - f32::from(source[j]);
            let toward = f32::from(source[4 * a + c]) - f32::from(source[j]);
            let allowed = if neutral {
                raw.clamp(toward.min(0.0), toward.max(0.0))
            } else {
                0.0
            };
            dest[j] =
                (f32::from(source[j]) + allowed + (raw - allowed) * gain).round_ties_even() as u8;
        }
    }
    Ok(())
}
