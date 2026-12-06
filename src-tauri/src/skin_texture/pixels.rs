//! 固定脸部网格上的皮肤保护与亮度纹理合成，不分配整张底图的浮点副本。
use image::{GrayImage, Rgba, RgbaImage};

pub(super) const GRID: usize = 1024;
pub(super) const CROP: usize = 256;

/// 只在样张验收时采集真实有效支持域；按位存储，不给正式管线增加整图内存。
#[cfg(test)]
pub(super) struct SupportTrace {
    width: u32,
    height: u32,
    bits: Vec<u64>,
}

#[cfg(test)]
impl SupportTrace {
    pub fn selected(&self, x: u32, y: u32) -> bool {
        if x >= self.width || y >= self.height {
            return false;
        }
        let i = y as usize * self.width as usize + x as usize;
        self.bits[i / 64] & (1 << (i % 64)) != 0
    }
}

#[cfg(test)]
thread_local! {
    // 原生 run 与 composite 同线程执行；各测试线程独立，逐脸累积而不互相覆盖。
    static SUPPORT_TRACE: std::cell::RefCell<Option<SupportTrace>> = const { std::cell::RefCell::new(None) };
}

#[cfg(test)]
pub(super) fn begin_support_trace(width: u32, height: u32) {
    let len = width as usize * height as usize;
    SUPPORT_TRACE.with(|trace| {
        *trace.borrow_mut() = Some(SupportTrace {
            width,
            height,
            bits: vec![0; len.div_ceil(64)],
        });
    });
}

#[cfg(test)]
pub(super) fn take_support_trace() -> SupportTrace {
    SUPPORT_TRACE.with(|trace| trace.borrow_mut().take().expect("样张支持域尚未初始化"))
}

#[cfg(test)]
fn mark_support(x: u32, y: u32) {
    SUPPORT_TRACE.with(|trace| {
        if let Some(trace) = trace.borrow_mut().as_mut() {
            assert!(x < trace.width && y < trace.height);
            let i = y as usize * trace.width as usize + x as usize;
            trace.bits[i / 64] |= 1 << (i % 64);
        }
    });
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Settings {
    pub amount: f32,
    pub gain: f32,
    pub cap: f32,
}

// 只读评测 bench/local-upscale-study/study_face.py，render_portrait 的 settings：
// faceupdat-matched（轻）=.8/1.0/4，faceupdat-medium（中）=.8/1.30/4。
// patch_overlay/soft_band 默认频带 .72..3，边缘低通2.2，梯度阈值1.5/宽4.5。
pub(super) const LIGHT: Settings = Settings {
    amount: 0.8,
    gain: 1.0,
    cap: 4.0,
};
pub(super) const MEDIUM: Settings = Settings {
    amount: 0.8,
    gain: 1.30,
    cap: 4.0,
};

pub(super) fn add_luma(pixel: Rgba<u8>, delta: f32) -> Rgba<u8> {
    // 同一整数增量并按三个通道的共同余量限幅，避免分别钳制造成色度变化。
    let lo = *pixel.0[..3].iter().min().unwrap() as i16;
    let hi = *pixel.0[..3].iter().max().unwrap() as i16;
    let delta = (delta.round() as i16).clamp(-lo, 255 - hi);
    Rgba([
        (pixel[0] as i16 + delta) as u8,
        (pixel[1] as i16 + delta) as u8,
        (pixel[2] as i16 + delta) as u8,
        pixel[3],
    ])
}

fn smooth(value: f32) -> f32 {
    let t = value.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[derive(Clone, Copy)]
pub(super) struct Geometry {
    bounds: [f32; 4],
    eye_mid: [f32; 2],
    across: [f32; 2],
    down: [f32; 2],
    distance: f32,
    mouth: [f32; 2],
    mouth_radius: f32,
}

impl Geometry {
    pub fn new(bounds: [f32; 4], points: [[f32; 2]; 5]) -> Option<Self> {
        if bounds
            .iter()
            .chain(points.iter().flatten())
            .any(|v| !v.is_finite())
        {
            return None;
        }
        let w = bounds[2] - bounds[0];
        let h = bounds[3] - bounds[1];
        let dx = points[1][0] - points[0][0];
        let dy = points[1][1] - points[0][1];
        let d = dx.hypot(dy);
        if w < 16.0 || h < 16.0 || d < w * 0.15 || d > w * 0.9 {
            return None;
        }
        // 画外/框外关键点、翻转或严重侧脸不猜测皮肤区。
        if points
            .iter()
            .any(|p| p[0] < bounds[0] || p[0] > bounds[2] || p[1] < bounds[1] || p[1] > bounds[3])
        {
            return None;
        }
        let eye_mid = [
            (points[0][0] + points[1][0]) * 0.5,
            (points[0][1] + points[1][1]) * 0.5,
        ];
        let across = [dx / d, dy / d];
        let down = [-across[1], across[0]];
        let project = |p: [f32; 2]| {
            [
                (p[0] - eye_mid[0]) * across[0] / d + (p[1] - eye_mid[1]) * across[1] / d,
                (p[0] - eye_mid[0]) * down[0] / d + (p[1] - eye_mid[1]) * down[1] / d,
            ]
        };
        let nose = project(points[2]);
        let left = project(points[3]);
        let right = project(points[4]);
        let mouth = [(left[0] + right[0]) * 0.5, (left[1] + right[1]) * 0.5];
        if nose[0].abs() > 0.6 || nose[1] < 0.1 || mouth[1] < nose[1] + 0.12 || mouth[1] > 2.0 {
            return None;
        }
        Some(Self {
            bounds,
            eye_mid,
            across,
            down,
            distance: d,
            mouth,
            mouth_radius: ((right[0] - left[0]).abs() * 0.5 + 0.20).max(0.40),
        })
    }

    pub fn weight(&self, x: f32, y: f32) -> f32 {
        let [x1, y1, x2, y2] = self.bounds;
        let w = x2 - x1;
        let h = y2 - y1;
        // 内收6%并羽化，椭圆收在面部轮廓内。上边界由眼线再内收，排除发际线。
        let border = ((x - x1) / w)
            .min((x2 - x) / w)
            .min((y - y1) / h)
            .min((y2 - y) / h);
        if border <= 0.06 {
            return 0.0;
        }
        let ellipse = ((x - (x1 + x2) * 0.5) / (w * 0.43)).powi(2)
            + ((y - (y1 + y2) * 0.5) / (h * 0.47)).powi(2);
        if ellipse >= 1.0 {
            return 0.0;
        }
        let dx = x - self.eye_mid[0];
        let dy = y - self.eye_mid[1];
        let u = (dx * self.across[0] + dy * self.across[1]) / self.distance;
        let v = (dx * self.down[0] + dy * self.down[1]) / self.distance;
        if v <= -0.48 || v >= self.mouth[1] + 0.52 {
            return 0.0;
        }
        let mut protect = 1.0f32;
        for eye in [-0.5, 0.5] {
            protect = protect.min(outside_rectangle(u, v, eye, 0.0, 0.34, 0.22));
            protect = protect.min(outside_rectangle(u, v, eye, -0.24, 0.40, 0.18));
        }
        protect = protect.min(outside_rectangle(
            u,
            v,
            self.mouth[0],
            self.mouth[1],
            self.mouth_radius,
            0.22,
        ));
        protect
            * smooth((border - 0.06) / 0.08)
            * smooth((1.0 - ellipse) / 0.20)
            * smooth((v + 0.48) / 0.14)
            * smooth((self.mouth[1] + 0.52 - v) / 0.18)
    }

    pub fn blocks(&self, x: f32, y: f32) -> bool {
        x >= self.bounds[0]
            && x <= self.bounds[2]
            && y >= self.bounds[1]
            && y <= self.bounds[3]
            && self.weight(x, y) == 0.0
    }
}

fn outside_rectangle(u: f32, v: f32, cx: f32, cy: f32, rx: f32, ry: f32) -> f32 {
    // 矩形核心严格为零，外侧0.10倍瞳距羽化；羽化不向保护区内部泄漏。
    smooth(((u - cx).abs() - rx).max((v - cy).abs() - ry) / 0.10)
}

#[derive(Clone, Copy, Debug)]
pub(super) struct Patch {
    pub x: f32,
    pub y: f32,
    pub side: f32,
}
impl Patch {
    pub fn for_face(bounds: [f32; 4]) -> Self {
        let side = ((bounds[2] - bounds[0]).max(bounds[3] - bounds[1]) * 1.4)
            .ceil()
            .max(CROP as f32);
        Self {
            x: ((bounds[0] + bounds[2] - side) * 0.5).floor(),
            y: ((bounds[1] + bounds[3] - side) * 0.5).floor(),
            side,
        }
    }
    pub fn position(&self, x: usize, y: usize, size: usize) -> (f32, f32) {
        (
            self.x + (x as f32 + 0.5) * self.side / size as f32,
            self.y + (y as f32 + 0.5) * self.side / size as f32,
        )
    }
}

pub(super) fn sample_rgb(image: &RgbaImage, x: f32, y: f32) -> [f32; 3] {
    let x = (x - 0.5).clamp(0.0, (image.width() - 1) as f32);
    let y = (y - 0.5).clamp(0.0, (image.height() - 1) as f32);
    let (x0, y0) = (x.floor() as u32, y.floor() as u32);
    let (x1, y1) = (
        (x0 + 1).min(image.width() - 1),
        (y0 + 1).min(image.height() - 1),
    );
    let (fx, fy) = (x - x0 as f32, y - y0 as f32);
    std::array::from_fn(|c| {
        let a =
            image.get_pixel(x0, y0)[c] as f32 * (1.0 - fx) + image.get_pixel(x1, y0)[c] as f32 * fx;
        let b =
            image.get_pixel(x0, y1)[c] as f32 * (1.0 - fx) + image.get_pixel(x1, y1)[c] as f32 * fx;
        a * (1.0 - fy) + b * fy
    })
}

pub(super) fn luma(rgb: [f32; 3]) -> f32 {
    rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
}

fn skin_color(rgb: [f32; 3]) -> f32 {
    let [r, g, b] = rgb;
    let cb = 128.0 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    let cr = 128.0 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    let range = |v: f32, lo: f32, hi: f32| smooth((v - lo) / 8.0) * smooth((hi - v) / 8.0);
    range(cb, 75.0, 143.0) * range(cr, 128.0, 188.0) * range(luma(rgb), 12.0, 253.0)
}

pub(super) fn mask_value(mask: &GrayImage, x: f32, y: f32) -> f32 {
    if x < 0.0 || y < 0.0 || x >= mask.width() as f32 || y >= mask.height() as f32 {
        return 0.0;
    }
    mask.get_pixel(x.floor() as u32, y.floor() as u32)[0] as f32 / 255.0
}

pub(super) fn skin_grid(
    base: &RgbaImage,
    patch: Patch,
    geometry: Geometry,
    scale: [f32; 2],
    mask: Option<&GrayImage>,
    size: usize,
) -> Vec<f32> {
    let mut weight = vec![0.0; size * size];
    for y in 0..size {
        for x in 0..size {
            let (sx, sy) = patch.position(x, y, size);
            let (bx, by) = (sx * scale[0], sy * scale[1]);
            if bx < 0.0 || by < 0.0 || bx >= base.width() as f32 || by >= base.height() as f32 {
                continue;
            }
            let coverage = mask.map_or_else(
                || skin_color(sample_rgb(base, bx, by)),
                |m| mask_value(m, bx, by),
            );
            weight[y * size + x] = geometry.weight(sx, sy) * coverage;
        }
    }
    // study_face.py skin_weight 的 GaussianBlur(11)；固定网格对应4×裁片。
    let softened = gaussian(&weight, size, size, 11.0);
    for y in 0..size {
        for x in 0..size {
            // 将零值支持域重新交回，空蒙版和眼唇绝不会被高斯羽化扩进去。
            weight[y * size + x] = if weight[y * size + x] > 0.0 {
                softened[y * size + x]
            } else {
                0.0
            };
        }
    }
    weight
}

fn reflect(i: isize, len: usize) -> usize {
    if len <= 1 {
        return 0;
    }
    // scipy.ndimage 默认 reflect（半样本对称），而非镜像整样本。
    let period = 2 * len as isize;
    let p = i.rem_euclid(period);
    if p < len as isize {
        p as usize
    } else {
        (period - 1 - p) as usize
    }
}

pub(super) fn gaussian(data: &[f32], w: usize, h: usize, sigma: f32) -> Vec<f32> {
    let radius = (4.0 * sigma + 0.5).floor() as isize;
    let mut kernel: Vec<f32> = (-radius..=radius)
        .map(|i| (-0.5 * (i as f32 / sigma).powi(2)).exp())
        .collect();
    let sum: f32 = kernel.iter().sum();
    kernel.iter_mut().for_each(|v| *v /= sum);
    let mut temp = vec![0.0; w * h];
    let mut out = vec![0.0; w * h];
    // 反射索引提前算一次；各像素仍按相同核次序归约，复用原生按行并行器。
    let indices_x: Vec<Vec<usize>> = (0..w)
        .map(|x| {
            (-radius..=radius)
                .map(|k| reflect(x as isize + k, w))
                .collect()
        })
        .collect();
    let indices_y: Vec<Vec<usize>> = (0..h)
        .map(|y| {
            (-radius..=radius)
                .map(|k| reflect(y as isize + k, h) * w)
                .collect()
        })
        .collect();
    crate::enhance2::for_rows(&mut temp, w, |y, row| {
        for (x, value) in row.iter_mut().enumerate() {
            *value = kernel
                .iter()
                .zip(&indices_x[x])
                .map(|(k, ix)| k * data[y * w + ix])
                .sum();
        }
    });
    crate::enhance2::for_rows(&mut out, w, |y, row| {
        for (x, value) in row.iter_mut().enumerate() {
            *value = kernel
                .iter()
                .zip(&indices_y[y])
                .map(|(k, iy)| k * temp[iy + x])
                .sum();
        }
    });
    out
}

pub(super) fn band(data: &[f32], size: usize) -> Vec<f32> {
    let fine = gaussian(data, size, size, 0.72);
    let coarse = gaussian(data, size, size, 3.0);
    fine.into_iter().zip(coarse).map(|(a, b)| a - b).collect()
}

pub(super) fn corrections(
    base: &[f32],
    donor: &[f32],
    size: usize,
    settings: Settings,
) -> Vec<f32> {
    let before = band(base, size);
    let detail = band(donor, size);
    let low = gaussian(base, size, size, 2.2);
    let mut result = vec![0.0; size * size];
    for y in 0..size {
        for x in 0..size {
            let gx = (low[y * size + (x + 1).min(size - 1)] - low[y * size + x.saturating_sub(1)])
                / if x == 0 || x + 1 == size { 1.0 } else { 2.0 };
            let gy = (low[(y + 1).min(size - 1) * size + x] - low[y.saturating_sub(1) * size + x])
                / if y == 0 || y + 1 == size { 1.0 } else { 2.0 };
            let edge = 1.0 - ((gx.hypot(gy) - 1.5) / 4.5).clamp(0.0, 1.0);
            let i = y * size + x;
            result[i] = settings.amount
                * edge
                * (settings.gain * detail[i] - before[i]).clamp(-settings.cap, settings.cap);
        }
    }
    result
}

pub(super) fn sample_field(field: &[f32], size: usize, x: f32, y: f32) -> f32 {
    let x = (x - 0.5).clamp(0.0, (size - 1) as f32);
    let y = (y - 0.5).clamp(0.0, (size - 1) as f32);
    let (ix, iy) = (x as usize, y as usize);
    let (nx, ny) = ((ix + 1).min(size - 1), (iy + 1).min(size - 1));
    let (fx, fy) = (x - ix as f32, y - iy as f32);
    (field[iy * size + ix] * (1.0 - fx) + field[iy * size + nx] * fx) * (1.0 - fy)
        + (field[ny * size + ix] * (1.0 - fx) + field[ny * size + nx] * fx) * fy
}

pub(super) fn composite(
    base: &mut RgbaImage,
    patch: Patch,
    geometry: Geometry,
    scale: [f32; 2],
    mask: Option<&GrayImage>,
    weight: &[f32],
    correction: &[f32],
    size: usize,
    protections: &[Geometry],
    claimed: &[Geometry],
    check: &dyn Fn() -> Result<(), String>,
) -> Result<u64, String> {
    let x0 = (patch.x * scale[0]).floor().max(0.0) as u32;
    let y0 = (patch.y * scale[1]).floor().max(0.0) as u32;
    let x1 = ((patch.x + patch.side) * scale[0])
        .ceil()
        .clamp(0.0, base.width() as f32) as u32;
    let y1 = ((patch.y + patch.side) * scale[1])
        .ceil()
        .clamp(0.0, base.height() as f32) as u32;
    let mut count = 0;
    for y in y0..y1 {
        if y % 32 == 0 {
            check()?;
        }
        for x in x0..x1 {
            let sx = (x as f32 + 0.5) / scale[0];
            let sy = (y as f32 + 0.5) / scale[1];
            let protect = geometry.weight(sx, sy);
            if protect == 0.0
                || protections.iter().any(|g| g.blocks(sx, sy))
                || claimed.iter().any(|g| g.weight(sx, sy) > 0.0)
            {
                continue;
            }
            let original = *base.get_pixel(x, y);
            if original[3] == 0 {
                continue;
            }
            let custom = mask.map_or(1.0, |m| m.get_pixel(x, y)[0] as f32 / 255.0);
            if custom == 0.0 {
                continue;
            }
            let gx = (sx - patch.x) * size as f32 / patch.side;
            let gy = (sy - patch.y) * size as f32 / patch.side;
            let w = sample_field(weight, size, gx, gy).min(custom);
            if w <= 0.0 {
                continue;
            }
            #[cfg(test)]
            mark_support(x, y);
            let out = add_luma(original, w * sample_field(correction, size, gx, gy));
            if out != original {
                count += 1;
                base.put_pixel(x, y, out);
            }
        }
    }
    Ok(count)
}

/// 64²以下低频抽样的 Pearson 系数，去掉亮度平移/比例影响。纯平面不能证明对齐。
pub(super) fn correlation(a: &[f32], b: &[f32], size: usize) -> Option<f32> {
    let a = gaussian(a, size, size, 8.0);
    let b = gaussian(b, size, size, 8.0);
    let stride = (size / 64).max(1);
    let mut n = 0.0f64;
    let (mut sa, mut sb, mut aa, mut bb, mut ab) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for y in (0..size).step_by(stride) {
        for x in (0..size).step_by(stride) {
            let (a, b) = (a[y * size + x] as f64, b[y * size + x] as f64);
            n += 1.0;
            sa += a;
            sb += b;
            aa += a * a;
            bb += b * b;
            ab += a * b;
        }
    }
    let va = aa - sa * sa / n;
    let vb = bb - sb * sb / n;
    if va / n < 0.25 || vb / n < 0.25 {
        return None;
    }
    Some(((ab - sa * sb / n) / (va * vb).sqrt()).clamp(-1.0, 1.0) as f32)
}

pub(super) fn weighted_energy(luma: &[f32], weight: &[f32], size: usize) -> (f64, u64) {
    let low = gaussian(luma, size, size, 1.6);
    let mut sum = 0.0;
    let mut count = 0;
    for i in 0..luma.len() {
        if weight[i] > 0.05 {
            sum += (luma[i] as f64 - low[i] as f64).powi(2);
            count += 1;
        }
    }
    (sum, count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgb_gets_one_integer_increment_and_alpha_is_unchanged() {
        assert_eq!(
            add_luma(Rgba([10, 30, 200, 91]), 2.8),
            Rgba([13, 33, 203, 91])
        );
        assert_eq!(add_luma(Rgba([0, 90, 255, 7]), 4.0), Rgba([0, 90, 255, 7]));
        assert_eq!(
            add_luma(Rgba([2, 90, 254, 17]), -4.0),
            Rgba([0, 88, 252, 17])
        );
    }

    fn geometry() -> Geometry {
        Geometry::new(
            [8.0, 0.0, 120.0, 128.0],
            [
                [40.0, 44.0],
                [88.0, 44.0],
                [64.0, 68.0],
                [47.0, 92.0],
                [81.0, 92.0],
            ],
        )
        .unwrap()
    }

    #[test]
    fn eyes_lips_brows_hairline_and_outer_contour_have_exact_zero_weight() {
        let g = geometry();
        for x in 25..=55 {
            for y in 34..=54 {
                assert_eq!(g.weight(x as f32, y as f32), 0.0);
            }
        }
        for x in 73..=103 {
            for y in 34..=54 {
                assert_eq!(g.weight(x as f32, y as f32), 0.0);
            }
        }
        for x in 38..=90 {
            for y in 82..=102 {
                assert_eq!(g.weight(x as f32, y as f32), 0.0);
            }
        }
        for x in 0..128 {
            assert_eq!(g.weight(x as f32, 0.0), 0.0);
            assert_eq!(g.weight(x as f32, 128.0), 0.0);
        }
        assert!(g.weight(36.0, 74.0) > 0.0);
        assert_eq!(g.weight(40.0, 29.0), 0.0);
    }

    #[test]
    fn zero_weights_and_protected_regions_are_byte_identical_with_nonzero_donor() {
        let g = geometry();
        let patch = Patch {
            x: 0.0,
            y: 0.0,
            side: 128.0,
        };
        let mut base =
            RgbaImage::from_fn(128, 128, |x, y| Rgba([150, 95, 75, ((x + y) % 256) as u8]));
        let original = base.clone();
        let mut weights = vec![1.0; 128 * 128];
        for y in 0..128 {
            for x in 0..64 {
                weights[y * 128 + x] = 0.0;
            }
        }
        let count = composite(
            &mut base,
            patch,
            g,
            [1.0, 1.0],
            None,
            &weights,
            &vec![4.0; 128 * 128],
            128,
            &[],
            &[],
            &|| Ok(()),
        )
        .unwrap();
        assert!(count > 0);
        assert_eq!(base.dimensions(), original.dimensions());
        for y in 0..128 {
            for x in 0..128 {
                let a = original.get_pixel(x, y);
                let b = base.get_pixel(x, y);
                assert_eq!(a[3], b[3]);
                if x < 64 || g.weight(x as f32 + 0.5, y as f32 + 0.5) == 0.0 {
                    assert_eq!(a, b);
                }
                assert_eq!(b[0] as i16 - a[0] as i16, b[1] as i16 - a[1] as i16);
                assert_eq!(b[0] as i16 - a[0] as i16, b[2] as i16 - a[2] as i16);
            }
        }
    }

    #[test]
    fn diagnostic_support_accumulates_selected_pixels_even_when_increment_is_zero() {
        let g = geometry();
        let patch = Patch {
            x: 0.0,
            y: 0.0,
            side: 128.0,
        };
        let mut base = RgbaImage::from_pixel(128, 128, Rgba([150, 95, 75, 255]));
        let original = base.clone();
        begin_support_trace(128, 128);
        for left in [true, false] {
            let mask = GrayImage::from_fn(128, 128, |x, _| {
                image::Luma([if (x < 64) == left { 255 } else { 0 }])
            });
            assert_eq!(
                composite(
                    &mut base,
                    patch,
                    g,
                    [1.0, 1.0],
                    Some(&mask),
                    &vec![1.0; 128 * 128],
                    &vec![0.0; 128 * 128],
                    128,
                    &[],
                    &[],
                    &|| Ok(()),
                )
                .unwrap(),
                0
            );
        }
        let trace = take_support_trace();
        assert_eq!(base, original);
        assert!(trace.selected(36, 74));
        for y in 0..128 {
            for x in 0..128 {
                assert_eq!(
                    trace.selected(x, y),
                    g.weight(x as f32 + 0.5, y as f32 + 0.5) > 0.0,
                    "两次局部支持域应累积，零量化增量仍保留支持域 ({x},{y})"
                );
            }
        }
        assert!(!trace.selected(128, 128));
    }

    #[test]
    fn custom_mask_is_intersected_after_feathering_and_cancellation_stops_composite() {
        let patch = Patch {
            x: 0.0,
            y: 0.0,
            side: 128.0,
        };
        let mut base = RgbaImage::from_pixel(128, 128, Rgba([150, 95, 75, 255]));
        let original = base.clone();
        let empty = GrayImage::new(128, 128);
        assert_eq!(
            composite(
                &mut base,
                patch,
                geometry(),
                [1.0; 2],
                Some(&empty),
                &vec![1.0; 128 * 128],
                &vec![4.0; 128 * 128],
                128,
                &[],
                &[],
                &|| Ok(())
            )
            .unwrap(),
            0
        );
        assert_eq!(base, original);
        assert!(composite(
            &mut base,
            patch,
            geometry(),
            [1.0; 2],
            None,
            &vec![1.0; 128 * 128],
            &vec![4.0; 128 * 128],
            128,
            &[],
            &[],
            &|| Err("已取消".into())
        )
        .is_err());
    }

    #[test]
    fn skin_color_is_conservative_and_missing_geometry_does_not_guess() {
        assert!(skin_color([180.0, 125.0, 95.0]) > 0.5);
        assert_eq!(skin_color([50.0, 90.0, 220.0]), 0.0);
        assert!(Geometry::new([0.0, 0.0, 128.0, 128.0], [[0.0; 2]; 5]).is_none());
        let mut points = [
            [40.0, 44.0],
            [88.0, 44.0],
            [64.0, 68.0],
            [47.0, 92.0],
            [81.0, 92.0],
        ];
        points[2][0] = f32::NAN;
        assert!(Geometry::new([8.0, 0.0, 120.0, 128.0], points).is_none());
    }

    #[test]
    fn alignment_accepts_same_structure_and_rejects_swapped_content_and_flat_images() {
        let n = 64;
        let a: Vec<f32> = (0..n * n)
            .map(|i| 40.0 + 80.0 * (i % n) as f32 / n as f32)
            .collect();
        let same: Vec<f32> = a.iter().map(|v| v * 0.9 + 15.0).collect();
        let rotated: Vec<f32> = (0..n * n)
            .map(|i| 40.0 + 80.0 * (i / n) as f32 / n as f32)
            .collect();
        assert!(correlation(&a, &same, n).unwrap() > 0.99);
        assert!(correlation(&a, &rotated, n).unwrap().abs() < 0.1);
        assert!(correlation(&vec![100.0; n * n], &same, n).is_none());
    }

    #[test]
    fn soft_band_preserves_dc_and_correction_is_capped() {
        let n = 32;
        assert!(band(&vec![100.0; n * n], n).iter().all(|v| v.abs() < 0.001));
        let donor: Vec<f32> = (0..n * n)
            .map(|i| if i % 4 == 0 { 255.0 } else { 0.0 })
            .collect();
        let delta = corrections(&vec![100.0; n * n], &donor, n, MEDIUM);
        assert!(delta.iter().any(|v| v.abs() > 0.5));
        assert!(delta.iter().all(|v| v.abs() <= 3.2 + 1e-5));
        assert_eq!(LIGHT.amount, 0.8);
        assert_eq!(LIGHT.gain, 1.0);
        assert_eq!(MEDIUM.gain, 1.30);
    }

    #[test]
    fn overlapping_faces_share_eye_lip_and_brow_protection() {
        let a = geometry();
        let b = Geometry::new(
            [20.0, 52.0, 76.0, 116.0],
            [
                [36.0, 74.0],
                [60.0, 74.0],
                [48.0, 86.0],
                [39.5, 98.0],
                [56.5, 98.0],
            ],
        )
        .unwrap();
        assert!(a.weight(36.5, 74.5) > 0.0);
        assert_eq!(b.weight(36.5, 74.5), 0.0);
        let patch = Patch {
            x: 0.0,
            y: 0.0,
            side: 128.0,
        };
        let mut base = RgbaImage::from_pixel(128, 128, Rgba([160, 110, 80, 255]));
        let before = base.clone();
        let count = composite(
            &mut base,
            patch,
            a,
            [1.0; 2],
            None,
            &vec![1.0; 128 * 128],
            &vec![4.0; 128 * 128],
            128,
            &[a, b],
            &[],
            &|| Ok(()),
        )
        .unwrap();
        assert!(count > 0);
        for y in 0..128 {
            for x in 0..128 {
                if a.blocks(x as f32 + 0.5, y as f32 + 0.5)
                    || b.blocks(x as f32 + 0.5, y as f32 + 0.5)
                {
                    assert_eq!(base.get_pixel(x, y), before.get_pixel(x, y));
                }
            }
        }
        let once = base.clone();
        assert_eq!(
            composite(
                &mut base,
                patch,
                a,
                [1.0; 2],
                None,
                &vec![1.0; 128 * 128],
                &vec![4.0; 128 * 128],
                128,
                &[a, b],
                &[a],
                &|| Ok(())
            )
            .unwrap(),
            0
        );
        assert_eq!(base, once);
    }

    #[test]
    fn custom_soft_mask_is_applied_once_and_full_empty_mask_is_exact_zero() {
        let base = RgbaImage::from_pixel(128, 128, Rgba([160, 110, 80, 255]));
        let patch = Patch {
            x: 0.0,
            y: 0.0,
            side: 128.0,
        };
        let full = GrayImage::from_pixel(128, 128, image::Luma([255]));
        let half = GrayImage::from_pixel(128, 128, image::Luma([128]));
        let empty = GrayImage::new(128, 128);
        let a = skin_grid(&base, patch, geometry(), [1.0; 2], Some(&full), 128);
        let b = skin_grid(&base, patch, geometry(), [1.0; 2], Some(&half), 128);
        let z = skin_grid(&base, patch, geometry(), [1.0; 2], Some(&empty), 128);
        assert!(a.iter().any(|v| *v > 0.05));
        for (a, b) in a.iter().zip(&b) {
            assert!((b - a * (128.0 / 255.0)).abs() < 1e-5);
        }
        assert!(z.iter().all(|v| *v == 0.0));
    }
}
