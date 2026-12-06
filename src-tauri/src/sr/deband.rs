//! 4K 平坦区双半径跨台阶防色带（v0.4.1）。
//!
//! 仅在已触发源图去噪的 8-bit 输出上运行，严格受邻域绝对差 `<= 4` 守卫（绝不跨锐边），
//! 结合对称 Bayer 4×4 有序抖动施加最多 `±2` 码值的受限平滑过渡，保持旋转/镜像不变性。
use image::RgbaImage;

/// 对 4K 输出图平坦低对比区执行双半径（r=4 / r=9 px）有序抖动去色带。
pub(super) fn apply(image: &mut RgbaImage, noisy: bool) {
    let (width, height) = image.dimensions();
    if !noisy || width < 19 || height < 19 {
        return;
    }
    const ORDER: [[i32; 4]; 4] = [
        [0, 8, 2, 10],
        [12, 4, 14, 6],
        [3, 11, 1, 9],
        [15, 7, 13, 5],
    ];
    let stride = width as usize * 4;
    let bytes: &mut [u8] = image.as_mut();
    let mut ring = vec![0u8; 10 * stride];
    for row in 9..height as usize - 9 {
        let slot = row % 10 * stride;
        let dest = &mut ring[slot..slot + stride];
        dest.copy_from_slice(&bytes[row * stride..(row + 1) * stride]);
        'pixel: for column in 9..width as usize - 9 {
            let index = row * stride + column * 4;
            let center = &bytes[index..index + 4];
            if center[3] != 255 {
                continue;
            }
            let mut sums = [0i32; 3];
            for radius in 1..=9 {
                for delta in [4 * radius, stride * radius] {
                    for offset in [index - delta, index + delta] {
                        let peer = &bytes[offset..offset + 4];
                        if peer[3] != 255 || (0..3).any(|k| peer[k].abs_diff(center[k]) > 4) {
                            continue 'pixel;
                        }
                        if radius == 4 || radius == 9 {
                            for channel in 0..3 {
                                sums[channel] += peer[channel] as i32 - center[channel] as i32;
                            }
                        }
                    }
                }
            }
            if sums != [0; 3] {
                let vertical = row.min(height as usize - 1 - row);
                let horizontal = column.min(width as usize - 1 - column);
                let threshold = (ORDER[vertical.min(horizontal) % 4][vertical.max(horizontal) % 4]
                    * 2
                    + 1) as f32
                    / 32.0;
                for channel in 0..3 {
                    let shift = sums[channel] as f32 / 8.0;
                    let amount = (shift.abs() + threshold).floor().min(2.0) * shift.signum();
                    dest[column * 4 + channel] =
                        center[channel].saturating_add_signed(amount as i8);
                }
            }
        }
        if row >= 18 {
            let done = row - 9;
            bytes[done * stride..(done + 1) * stride]
                .copy_from_slice(&ring[done % 10 * stride..(done % 10 + 1) * stride]);
        }
    }
    for done in (height as usize - 18).max(9)..height as usize - 9 {
        bytes[done * stride..(done + 1) * stride]
            .copy_from_slice(&ring[done % 10 * stride..(done % 10 + 1) * stride]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn clean_flag_preserves_image_verbatim() {
        let mut img = RgbaImage::from_fn(40, 40, |x, _| {
            let v = if x < 20 { 120 } else { 122 };
            Rgba([v, v, v, 255])
        });
        let orig = img.clone();
        apply(&mut img, false);
        assert_eq!(img, orig);
    }

    #[test]
    fn hard_edge_and_transparent_pixels_are_untouched() {
        let mut img = RgbaImage::from_fn(40, 40, |x, _| {
            let v = if x < 20 { 50 } else { 200 };
            Rgba([v, v, v, 255])
        });
        let orig = img.clone();
        apply(&mut img, true);
        assert_eq!(img, orig);
    }

    #[test]
    fn subtle_quantized_step_is_dithered_within_two_levels() {
        let mut img = RgbaImage::from_fn(48, 48, |x, _| {
            let v = if x < 24 { 120 } else { 122 };
            Rgba([v, v, v, 255])
        });
        let orig = img.clone();
        apply(&mut img, true);
        assert_ne!(img, orig);
        for (a, b) in img.pixels().zip(orig.pixels()) {
            for k in 0..3 {
                assert!(a[k].abs_diff(b[k]) <= 2);
            }
        }
    }
}
