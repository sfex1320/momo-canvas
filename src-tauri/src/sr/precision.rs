use crate::enhance2::{for_rows, linear_axis};
use image::{ColorType, ImageBuffer, Rgba, RgbaImage};
use ndarray::Array3;

pub(super) fn supports(color: ColorType) -> bool {
    matches!(
        color,
        ColorType::L16
            | ColorType::La16
            | ColorType::Rgb16
            | ColorType::Rgba16
            | ColorType::Rgb32F
            | ColorType::Rgba32F
    )
}

pub(super) struct InputPrecision {
    width: usize,
    height: usize,
    rgb: Option<Vec<[i16; 3]>>,
    planes: Option<(ImageBuffer<Rgba<u16>, Vec<u16>>, Vec<u8>)>,
    pub(super) alpha: Option<Vec<u16>>,
}

impl InputPrecision {
    pub(super) fn new(
        source: ImageBuffer<Rgba<u16>, Vec<u16>>,
        quantized: &RgbaImage,
    ) -> Option<Self> {
        let (w, h) = source.dimensions();
        let has_rgb = source
            .pixels()
            .zip(quantized.pixels())
            .any(|(p, q)| q[3] > 0 && (0..3).any(|c| p[c] != u16::from(q[c]) * 257));
        let has_alpha = source.pixels().any(|p| p[3] % 257 != 0);
        if !has_rgb && !has_alpha {
            return None;
        }
        let rgb = has_rgb.then(|| {
            source
                .pixels()
                .zip(quantized.pixels())
                .map(|(p, q)| {
                    if q[3] == 0 {
                        return [0; 3];
                    }
                    std::array::from_fn(|c| (i32::from(p[c]) - 257 * i32::from(q[c])) as i16)
                })
                .collect()
        });
        let alpha = has_alpha.then(|| source.pixels().map(|p| p[3]).collect());
        let planes = if has_rgb && w >= 3 && h >= 3 {
            let mut confidence = vec![0; w as usize * h as usize];
            for_rows(&mut confidence, w as usize, |y, row| {
                if y == 0 || y + 1 == h as usize {
                    return;
                }
                for x in 1..w as usize - 1 {
                    let center = source.get_pixel(x as u32, y as u32);
                    if center[3] != u16::MAX {
                        continue;
                    }
                    let mut curvature = 0;
                    for (dx, dy) in [(1, 0), (0, 1), (1, 1), (1, -1)] {
                        let a = source.get_pixel((x as i64 - dx) as u32, (y as i64 - dy) as u32);
                        let b = source.get_pixel((x as i64 + dx) as u32, (y as i64 + dy) as u32);
                        if a[3] != u16::MAX || b[3] != u16::MAX {
                            curvature = 20;
                            break;
                        }
                        for k in 0..3 {
                            let d = (i32::from(a[k]) + i32::from(b[k]) - 2 * i32::from(center[k]))
                                .abs();
                            curvature = curvature.max(d);
                        }
                    }
                    row[x] = ((20 - curvature).clamp(0, 16) * 255 / 16) as u8;
                }
            });
            confidence
                .iter()
                .any(|&v| v > 0)
                .then_some((source, confidence))
        } else {
            None
        };
        Some(Self {
            width: w as usize,
            height: h as usize,
            rgb,
            planes,
            alpha,
        })
    }

    /// Add the measured rounding residual. In opaque, locally affine regions
    /// use the source plane directly to avoid rendering the 8-bit staircase.
    pub(super) fn restore_rgb(&self, result: &mut Array3<f32>) {
        let Some(rgb) = &self.rgb else { return };
        let (h, w, _) = result.dim();
        let xs: Vec<_> = (0..w).map(|x| linear_axis(x, self.width, w)).collect();
        for_rows(result.as_slice_mut().unwrap(), w * 3, |y, row| {
            let (y0, y1, fy) = linear_axis(y, self.height, h);
            for (x, channels) in row.chunks_exact_mut(3).enumerate() {
                let (x0, x1, fx) = xs[x];
                let a = rgb[y0 * self.width + x0];
                let b = rgb[y0 * self.width + x1];
                let c = rgb[y1 * self.width + x0];
                let d = rgb[y1 * self.width + x1];
                let corners = [
                    y0 * self.width + x0,
                    y0 * self.width + x1,
                    y1 * self.width + x0,
                    y1 * self.width + x1,
                ];
                let plane = self.planes.as_ref().and_then(|(source, confidence)| {
                    let weight = corners.iter().map(|&i| confidence[i]).min().unwrap_or(0);
                    (weight != 0).then_some((source.as_raw(), f32::from(weight) / 255.0))
                });
                for k in 0..3 {
                    let top = f32::from(a[k]) * (1.0 - fx) + f32::from(b[k]) * fx;
                    let bottom = f32::from(c[k]) * (1.0 - fx) + f32::from(d[k]) * fx;
                    channels[k] =
                        (channels[k] + (top * (1.0 - fy) + bottom * fy) / 65535.0).clamp(0.0, 1.0);
                    if let Some((s, weight)) = plane {
                        let [v0, v1, v2, v3] = corners.map(|i| f32::from(s[4 * i + k]));
                        let accurate = ((v0 * (1.0 - fx) + v1 * fx) * (1.0 - fy)
                            + (v2 * (1.0 - fx) + v3 * fx) * fy)
                            / 65535.0;
                        channels[k] += weight * (accurate - channels[k]);
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::DynamicImage;

    fn prepare(src: ImageBuffer<Rgba<u16>, Vec<u16>>) -> Option<InputPrecision> {
        let q = DynamicImage::ImageRgba16(src.clone()).into_rgba8();
        InputPrecision::new(src, &q)
    }

    #[test]
    fn replicated_bytes_and_invisible_rgb_do_not_change_visible_output() {
        let src = ImageBuffer::from_fn(7, 7, |x, _| {
            if x < 2 {
                Rgba([12345u16, 54321, 123, 0])
            } else {
                Rgba([25700, 0, 51400, 65535])
            }
        });
        assert!(prepare(src).is_none());
    }

    #[test]
    fn keeps_fractional_alpha_even_if_quantized_pixels_are_all_opaque() {
        let src = ImageBuffer::from_pixel(3, 4, Rgba([25700u16, 25700, 25700, 65534]));
        let p = prepare(src).unwrap();
        assert_eq!(p.alpha.unwrap(), vec![65534; 12]);
        assert!(p.rgb.is_none());
    }

    #[test]
    fn recovers_measured_subcode_color_on_flat_fields() {
        let src =
            ImageBuffer::from_pixel(11, 9, Rgba([25700u16 + 98, 25700 - 91, 25700 + 37, 65535]));
        let p = prepare(src).unwrap();
        let mut out = Array3::from_elem((36, 44, 3), 100.0 / 255.0);
        p.restore_rgb(&mut out);
        for pixel in out.as_slice().unwrap().chunks_exact(3) {
            for (&v, want) in pixel.iter().zip([25798, 25609, 25737]) {
                assert_eq!((v * 65535.0).round() as u16, want);
            }
        }
    }
}
