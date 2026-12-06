use image::RgbaImage;
use std::sync::atomic::{AtomicBool, Ordering};

/// Give the RGB-only model an extension of the visible edge under transparent
/// pixels. Two raster passes find a nearest nontransparent pixel in L1 distance.
/// The alpha plane and every visible source pixel retain their original bytes.
pub(super) fn extend_edge_colors(image: &mut RgbaImage, cancel: &AtomicBool) -> Result<(), String> {
    let width = image.width() as usize;
    let height = image.height() as usize;
    let pixels = image.as_mut();
    if cancel.load(Ordering::Relaxed) {
        return Err("已取消".into());
    }
    if pixels.chunks_exact(4).all(|p| p[3] == 0) {
        pixels.fill(0);
        return Ok(());
    }
    let mut distance: Vec<u32> = pixels
        .chunks_exact(4)
        .map(|p| if p[3] == 0 { u32::MAX } else { 0 })
        .collect();
    for y in 0..height {
        if cancel.load(Ordering::Relaxed) {
            return Err("已取消".into());
        }
        for x in 0..width {
            let i = y * width + x;
            if distance[i] == 0 {
                continue;
            }
            if x > 0 {
                inherit(pixels, &mut distance, i, i - 1);
            }
            if y > 0 {
                inherit(pixels, &mut distance, i, i - width);
            }
        }
    }
    for y in (0..height).rev() {
        if cancel.load(Ordering::Relaxed) {
            return Err("已取消".into());
        }
        for x in (0..width).rev() {
            let i = y * width + x;
            if distance[i] == 0 {
                continue;
            }
            if x + 1 < width {
                inherit(pixels, &mut distance, i, i + 1);
            }
            if y + 1 < height {
                inherit(pixels, &mut distance, i, i + width);
            }
        }
    }
    Ok(())
}

fn inherit(pixels: &mut [u8], distance: &mut [u32], dst: usize, src: usize) {
    let candidate = distance[src].saturating_add(1);
    if candidate < distance[dst] {
        distance[dst] = candidate;
        pixels.copy_within(4 * src..4 * src + 3, 4 * dst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn pad_finds_a_nearest_visible_color_and_preserves_alpha() {
        let cancel = AtomicBool::new(false);
        let seeds: [(u32, u32); 4] = [(0, 4), (4, 0), (3, 7), (6, 2)];
        let mut image = RgbaImage::from_fn(7, 8, |x, y| {
            let alpha = seeds
                .iter()
                .position(|&s| s == (x, y))
                .map_or(0, |i| [1, 127, 254, 255][i]);
            Rgba([x as u8, y as u8, 18, alpha])
        });
        let original = image.clone();
        extend_edge_colors(&mut image, &cancel).unwrap();
        for (x, y, p) in image.enumerate_pixels() {
            let src = original.get_pixel(x, y);
            assert_eq!(p[3], src[3]);
            if src[3] > 0 {
                assert_eq!(p, src);
            } else {
                let nearest = seeds
                    .iter()
                    .map(|&(a, b)| a.abs_diff(x) + b.abs_diff(y))
                    .min()
                    .unwrap();
                let (a, b) = (u32::from(p[0]), u32::from(p[1]));
                assert!(seeds.contains(&(a, b)));
                assert_eq!(a.abs_diff(x) + b.abs_diff(y), nearest);
            }
        }
        let mut transparent = RgbaImage::from_pixel(5, 1, Rgba([155, 39, 80, 0]));
        extend_edge_colors(&mut transparent, &cancel).unwrap();
        assert!(transparent.as_raw().iter().all(|&v| v == 0));
        cancel.store(true, Ordering::Relaxed);
        assert!(extend_edge_colors(&mut transparent, &cancel).is_err());
    }
}
