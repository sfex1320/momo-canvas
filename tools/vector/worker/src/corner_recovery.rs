//! 原像素coverage尖角提案；不修改测量图、sourcePoints、Fit或质量结论。
//! 当前仅接受无配置文件/EXIF的8bit不透明PNG及调用方已知的两种设计ink。
//! 候选是可复核测量证据，不是设计真值/拓扑或专业保真的证明。
use image::ImageDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Cursor;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PixelPoint {
    pub x: f64,
    pub y: f64,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProtectedRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArmModel {
    pub slope: f64,
    pub intercept: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoundAlternative {
    pub radius: f64,
    pub rmse: f64,
    pub tip_shift: f64,
    pub sampling_max: f64,
    pub score_difference: f64,
    pub score_uncertainty: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CornerEvidence {
    pub component: usize,
    pub axis: u8,
    pub direction: i8,
    pub tip: PixelPoint,
    pub second_tip: PixelPoint,
    pub arms: [ArmModel; 2],
    pub training_columns: [[usize; 2]; 2],
    pub heldout_bounds: [usize; 4],
    pub heldout_pixels: usize,
    pub heldout_sha256: String,
    pub window_delta: f64,
    pub angle_degrees: f64,
    pub width_residual: f64,
    pub center_residual: f64,
    pub empirical_uncertainty: f64,
    pub sharp_rmse: f64,
    pub sampling_max: f64,
    pub rounded: Vec<RoundAlternative>,
    pub authority: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Refusal {
    pub component: usize,
    pub axis: u8,
    pub direction: i8,
    pub reason: String,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CoverageReport {
    pub version: String,
    pub source_sha256: String,
    pub width: usize,
    pub height: usize,
    pub inks: [[u8; 3]; 2],
    pub work: usize,
    pub candidates: Vec<CornerEvidence>,
    pub refused: Vec<Refusal>,
    pub status: String,
}

/// 必须重新读取原始输入并完整检测；返回重算值，不把序列化声明当权威。
/// f64使用typed精确等值，无epsilon；整数/float的JSON表现由serde正常归一。
pub fn verify_from_source(
    bytes: &[u8],
    inks: [[u8; 3]; 2],
    protected: &[ProtectedRect],
    work_limit: usize,
    claimed: &CoverageReport,
) -> Result<CoverageReport, String> {
    if claimed.candidates.len() > 64
        || claimed.refused.len() > 4096 * 4
        || claimed.source_sha256.len() != 64
        || claimed.version.len() > 64
        || claimed.status.len() > 64
    {
        return Err("coverage声明超过预算".into());
    }
    for c in &claimed.candidates {
        let scalars = [
            c.tip.x,
            c.tip.y,
            c.second_tip.x,
            c.second_tip.y,
            c.window_delta,
            c.angle_degrees,
            c.width_residual,
            c.center_residual,
            c.empirical_uncertainty,
            c.sharp_rmse,
            c.sampling_max,
            c.arms[0].slope,
            c.arms[0].intercept,
            c.arms[1].slope,
            c.arms[1].intercept,
        ];
        if scalars.iter().any(|v| !v.is_finite())
            || c.rounded.len() != 9
            || c.rounded.iter().any(|r| {
                [
                    r.radius,
                    r.rmse,
                    r.tip_shift,
                    r.sampling_max,
                    r.score_difference,
                    r.score_uncertainty,
                ]
                .iter()
                .any(|v| !v.is_finite())
            })
            || c.authority.len() > 64
            || c.heldout_sha256.len() != 64
        {
            return Err("coverage声明非有限或结构超限".into());
        }
    }
    if claimed.refused.iter().any(|r| r.reason.len() > 128) {
        return Err("coverage拒绝记录超过预算".into());
    }
    let actual = propose_png(bytes, inks, protected, work_limit)?;
    if &actual != claimed {
        return Err("coverage声明与原始字节独立重算不一致".into());
    }
    Ok(actual)
}

/// 两ink由调用方传递，不读取GT、手选ROI或旧候选SVG。预算耗尽只拒绝本提案。
pub fn propose_png(
    bytes: &[u8],
    inks: [[u8; 3]; 2],
    protected: &[ProtectedRect],
    work_limit: usize,
) -> Result<CoverageReport, String> {
    if bytes.len() > 96 * 1024 * 1024 || work_limit > 64_000_000 || protected.len() > 256 {
        return Err("coverage输入或预算超限".into());
    }
    // 不把带色彩管理或方向变换的原字节当作已知sRGB像素。
    if bytes.get(..8) != Some(b"\x89PNG\r\n\x1a\n") {
        return Err("coverage原型仅支持PNG".into());
    }
    let mut cursor = 8usize;
    while cursor + 12 <= bytes.len() {
        let size = u32::from_be_bytes(bytes[cursor..cursor + 4].try_into().unwrap()) as usize;
        let end = cursor
            .checked_add(size)
            .and_then(|v| v.checked_add(12))
            .ok_or("PNG长度溢出")?;
        if end > bytes.len() {
            return Err("PNG截断".into());
        }
        if [&b"iCCP"[..], &b"eXIf"[..]].contains(&&bytes[cursor + 4..cursor + 8]) {
            return Err("coverage不处理ICC/EXIF变换".into());
        }
        cursor = end;
    }
    let decoder =
        image::codecs::png::PngDecoder::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let (w, h) = decoder.dimensions();
    let (w, h) = (w as usize, h as usize);
    if w < 3
        || h < 3
        || w.checked_mul(h).is_none_or(|n| n > 4_194_304)
        || decoder.color_type().bits_per_pixel() / u16::from(decoder.color_type().channel_count())
            > 8
    {
        return Err("coverage尺寸或原始位深不支持".into());
    }
    for r in protected {
        if [r.x, r.y, r.width, r.height].iter().any(|v| !v.is_finite())
            || r.x < 0.
            || r.y < 0.
            || r.width <= 0.
            || r.height <= 0.
            || r.x + r.width > w as f64
            || r.y + r.height > h as f64
        {
            return Err("保护区不合法".into());
        }
    }
    let image = image::DynamicImage::from_decoder(decoder)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    let mut work = Work {
        used: 0,
        limit: work_limit,
    };
    work.take(w * h)?;
    let delta = std::array::from_fn::<_, 3, _>(|i| f64::from(inks[0][i]) - f64::from(inks[1][i]));
    let norm = delta.iter().map(|v| v * v).sum::<f64>();
    if norm < 64f64.powi(2) {
        return Err("两ink对比不足".into());
    }
    let mut coverage = Vec::with_capacity(w * h);
    for pixel in image.pixels() {
        if pixel[3] != 255 {
            return Err("coverage尖角只接受不透明原图".into());
        }
        let t = (0..3)
            .map(|i| (f64::from(pixel[i]) - f64::from(inks[1][i])) * delta[i])
            .sum::<f64>()
            / norm;
        let t = t.clamp(0., 1.);
        // 不兼容第三色保留为未知，绝不当作0覆盖；只在具体提案取证窗内拒绝。
        let compatible = !(0..3)
            .any(|i| (f64::from(inks[1][i]) + delta[i] * t - f64::from(pixel[i])).abs() > 2.);
        coverage.push(compatible.then_some(t));
    }
    let mut labels = vec![0usize; w * h];
    let mut components = Vec::new();
    for seed in 0..coverage.len() {
        if coverage[seed].is_none_or(|c| c < 0.5) || labels[seed] != 0 {
            continue;
        }
        if components.len() >= 4096 {
            return Err("coverage组件超过预算".into());
        }
        let id = components.len() + 1;
        let mut queue = vec![seed];
        labels[seed] = id;
        let mut pos = 0;
        while pos < queue.len() {
            let i = queue[pos];
            pos += 1;
            let (x, y) = (i % w, i / w);
            for n in [
                x.checked_sub(1).map(|x| y * w + x),
                (x + 1 < w).then_some(i + 1),
                y.checked_sub(1).map(|y| y * w + x),
                (y + 1 < h).then_some(i + w),
            ]
            .into_iter()
            .flatten()
            {
                work.take(1)?;
                if coverage[n].is_some_and(|c| c >= 0.5) && labels[n] == 0 {
                    labels[n] = id;
                    queue.push(n);
                }
            }
        }
        components.push(queue);
    }
    let mut report = CoverageReport {
        version: "coverage-corner-proposal-v1.2".into(),
        source_sha256: format!("{:x}", Sha256::digest(bytes)),
        width: w,
        height: h,
        inks,
        work: 0,
        candidates: vec![],
        refused: vec![],
        status: "EVIDENCE_ONLY_NOT_SOURCE_AUTHORITY".into(),
    };
    let raster = Raster {
        w,
        h,
        coverage: &coverage,
        labels: &labels,
        rgba: image.as_raw(),
    };
    for (i, component) in components.iter().enumerate() {
        for axis in [0, 1] {
            for direction in [1, -1] {
                work.take(component.len())?;
                match fit_candidate(
                    &raster,
                    component,
                    i + 1,
                    axis,
                    direction,
                    protected,
                    &mut work,
                )? {
                    Ok(candidate) => {
                        if report.candidates.len() >= 64 {
                            return Err("coverage提案超过64项".into());
                        }
                        report.candidates.push(candidate)
                    }
                    Err(reason) => report.refused.push(Refusal {
                        component: i + 1,
                        axis,
                        direction,
                        reason: reason.into(),
                    }),
                }
            }
        }
    }
    report.work = work.used;
    Ok(report)
}

struct Work {
    used: usize,
    limit: usize,
}
impl Work {
    fn take(&mut self, n: usize) -> Result<(), String> {
        self.used = self.used.checked_add(n).ok_or("coverage工作溢出")?;
        if self.used > self.limit {
            Err("coverage工作超过预算，未改动原测量".into())
        } else {
            Ok(())
        }
    }
}
struct Raster<'a> {
    w: usize,
    h: usize,
    coverage: &'a [Option<f64>],
    labels: &'a [usize],
    rgba: &'a [u8],
}
impl Raster<'_> {
    fn dimensions(&self, axis: u8) -> (usize, usize) {
        if axis == 0 {
            (self.w, self.h)
        } else {
            (self.h, self.w)
        }
    }
    fn index(&self, axis: u8, direction: i8, u: usize, v: usize) -> usize {
        let (ow, _) = self.dimensions(axis);
        let u = if direction > 0 { u } else { ow - 1 - u };
        if axis == 0 {
            v * self.w + u
        } else {
            u * self.w + v
        }
    }
    fn world(&self, axis: u8, direction: i8, u: f64, v: f64) -> PixelPoint {
        let (ow, _) = self.dimensions(axis);
        let u = if direction > 0 { u } else { ow as f64 - u };
        if axis == 0 {
            PixelPoint { x: u, y: v }
        } else {
            PixelPoint { x: v, y: u }
        }
    }
}
#[derive(Clone, Copy)]
struct Regression {
    a: f64,
    b: f64,
    residual: f64,
}
fn regression(rows: &[[f64; 3]], column: usize) -> Regression {
    let n = rows.len() as f64;
    let mx = rows.iter().map(|r| r[0]).sum::<f64>() / n;
    let my = rows.iter().map(|r| r[column]).sum::<f64>() / n;
    let a = rows
        .iter()
        .map(|r| (r[0] - mx) * (r[column] - my))
        .sum::<f64>()
        / rows.iter().map(|r| (r[0] - mx).powi(2)).sum::<f64>();
    let b = my - a * mx;
    let residual = rows
        .iter()
        .map(|r| (r[column] - (a * r[0] + b)).abs())
        .fold(0., f64::max);
    Regression { a, b, residual }
}
#[derive(Clone, Copy)]
struct Model {
    u: f64,
    v: f64,
    width: Regression,
    center: Regression,
}
fn model(rows: &[[f64; 3]]) -> Option<Model> {
    let width = regression(rows, 1);
    let center = regression(rows, 2);
    if width.a <= 0.1 || width.residual > 0.10 || center.residual > 0.10 {
        return None;
    }
    let u = -width.b / width.a;
    Some(Model {
        u,
        v: center.a * u + center.b,
        width,
        center,
    })
}
fn predict(model: Model, x: usize, y: usize, radius: f64, scale: usize) -> f64 {
    let upper = model.center.a - model.width.a / 2.;
    let lower = model.center.a + model.width.a / 2.;
    let ua = (1. + upper * upper).sqrt();
    let va = (1. + lower * lower).sqrt();
    let (mut bx, mut by) = (1. / ua + 1. / va, upper / ua + lower / va);
    let length = bx.hypot(by);
    bx /= length;
    by /= length;
    let theta = lower.atan() - upper.atan();
    let sin = (theta / 2.).sin();
    let (cx, cy) = (model.u + bx * radius / sin, model.v + by * radius / sin);
    let chord = radius * (theta / 2.).cos().powi(2) / sin;
    let mut count = 0usize;
    for sy in 0..scale {
        for sx in 0..scale {
            let (x, y) = (
                x as f64 + (sx as f64 + 0.5) / scale as f64,
                y as f64 + (sy as f64 + 0.5) / scale as f64,
            );
            let inside = y >= upper * x + model.center.b - model.width.b / 2.
                && y <= lower * x + model.center.b + model.width.b / 2.;
            if inside
                && (radius == 0.
                    || (x - model.u) * bx + (y - model.v) * by >= chord
                    || (x - cx).powi(2) + (y - cy).powi(2) <= radius * radius)
            {
                count += 1;
            }
        }
    }
    count as f64 / (scale * scale) as f64
}
fn fit_candidate(
    raster: &Raster<'_>,
    component: &[usize],
    label: usize,
    axis: u8,
    direction: i8,
    protected: &[ProtectedRect],
    work: &mut Work,
) -> Result<Result<CornerEvidence, &'static str>, String> {
    let (ow, oh) = raster.dimensions(axis);
    let (mut u0, mut v0, mut u1, mut v1) = (usize::MAX, usize::MAX, 0, 0);
    for &index in component {
        let (x, y) = (index % raster.w, index / raster.w);
        let (u, v) = if axis == 0 { (x, y) } else { (y, x) };
        let u = if direction > 0 { u } else { ow - 1 - u };
        u0 = u0.min(u);
        u1 = u1.max(u);
        v0 = v0.min(v);
        v1 = v1.max(v);
    }
    if component.len() < 24 || u1 - u0 < 30 {
        return Ok(Err("insufficient-component"));
    }
    if u0 + 24 >= ow {
        return Ok(Err("frame"));
    }
    if v0 < 3 || v1 + 4 > oh {
        return Ok(Err("frame-truncated-evidence"));
    }
    let (lo, hi) = (v0 - 3, v1 + 4);
    // 两组12列的整个矩形都是训练证据，不能只验当前主体像素或积分窄条。
    // 远处第三色不涉及本窗；窗内未知/其它组件则拒绝这一个proposal。
    for u in u0 + 1..=u0 + 24 {
        for v in lo..hi {
            work.take(1)?;
            let i = raster.index(axis, direction, u, v);
            if raster.coverage[i].is_none() {
                return Ok(Err("incompatible-color-in-training"));
            }
            if raster.labels[i] != 0 && raster.labels[i] != label {
                return Ok(Err("foreign-component-in-training"));
            }
        }
    }
    let mut columns = Vec::with_capacity(24);
    for u in u0 + 1..=u0 + 24 {
        let mut first = None;
        let mut last = 0;
        for v in v0..=v1 {
            work.take(1)?;
            if raster.labels[raster.index(axis, direction, u, v)] == label {
                first.get_or_insert(v);
                last = v;
            }
        }
        let Some(first) = first else {
            return Ok(Err("missing-arm-column"));
        };
        let low = first.saturating_sub(1);
        let high = (last + 2).min(oh);
        let (mut mass, mut moment) = (0., 0.);
        for v in low..high {
            work.take(1)?;
            let Some(c) = raster.coverage[raster.index(axis, direction, u, v)] else {
                return Ok(Err("incompatible-color-in-training"));
            };
            mass += c;
            moment += c * (v as f64 + 0.5);
        }
        if mass <= 0. {
            return Ok(Err("empty-arm"));
        }
        columns.push([u as f64 + 0.5, mass, moment / mass]);
    }
    let Some(primary) = model(&columns[..12]) else {
        return Ok(Err("nonlinear-arms"));
    };
    let Some(second) = model(&columns[12..]) else {
        return Ok(Err("nonlinear-independent-arms"));
    };
    let delta = (primary.u - second.u).hypot(primary.v - second.v);
    let upper = primary.center.a - primary.width.a / 2.;
    let lower = primary.center.a + primary.width.a / 2.;
    let angle = (lower.atan() - upper.atan()).to_degrees();
    let uncertainty = delta
        + primary.width.residual.max(second.width.residual) / primary.width.a
        + primary.center.residual.max(second.center.residual);
    if delta > 0.25
        || !(8. ..=35.).contains(&angle)
        || primary.u < u0 as f64 - 8.
        || primary.u > u0 as f64 + 1.
        || uncertainty > 0.5
    {
        return Ok(Err("uncertain-intersection"));
    }
    let tip = raster.world(axis, direction, primary.u, primary.v);
    let second_tip = raster.world(axis, direction, second.u, second.v);
    // 先在浮点域拒绝画外或缺少完整两像素持出前沿，不能as usize静默截成0。
    if [tip, second_tip].iter().any(|p| {
        !p.x.is_finite()
            || !p.y.is_finite()
            || p.x < 0.
            || p.y < 0.
            || p.x > raster.w as f64
            || p.y > raster.h as f64
    }) || primary.u.floor() < 2.
        || second.u.floor() < 2.
    {
        return Ok(Err("outside-frame-or-truncated-tip"));
    }
    let start = primary.u.floor() as usize - 2;
    let end = u0 + 1;
    if start >= end {
        return Ok(Err("no-heldout-pixels"));
    }
    let p = raster.world(axis, direction, start as f64, lo as f64);
    let q = raster.world(axis, direction, end as f64, hi as f64);
    let bounds = [
        p.x.min(q.x) as usize,
        p.y.min(q.y) as usize,
        (p.x - q.x).abs() as usize,
        (p.y - q.y).abs() as usize,
    ];
    // 保守拒绝与任意保护区相交的完整取证范围，不仅判断候选顶点。
    let a = raster.world(axis, direction, start as f64, lo as f64);
    let b = raster.world(axis, direction, (u0 + 25) as f64, hi as f64);
    if protected.iter().any(|r| {
        a.x.min(b.x) <= r.x + r.width
            && a.x.max(b.x) >= r.x
            && a.y.min(b.y) <= r.y + r.height
            && a.y.max(b.y) >= r.y
    }) {
        return Ok(Err("protected-evidence-region"));
    }
    let count = (end - start) * (hi - lo);
    let mut actual = Vec::with_capacity(count);
    let mut block = Vec::with_capacity(count * 4);
    let mut coords = Vec::with_capacity(count);
    for v in lo..hi {
        for u in start..end {
            work.take(1)?;
            let i = raster.index(axis, direction, u, v);
            let Some(coverage) = raster.coverage[i] else {
                return Ok(Err("incompatible-color-in-heldout"));
            };
            if raster.labels[i] != 0 && raster.labels[i] != label {
                return Ok(Err("foreign-component-in-heldout"));
            }
            actual.push(coverage);
            block.extend_from_slice(&raster.rgba[i * 4..i * 4 + 4]);
            coords.push((u, v));
        }
    }
    let mut sharp_squares = 0.;
    let mut sampling_max = 0f64;
    let mut sharp_values = Vec::with_capacity(count);
    for (&(u, v), &actual) in coords.iter().zip(&actual) {
        work.take(16 * 16 + 32 * 32)?;
        let a = predict(primary, u, v, 0., 16);
        let b = predict(primary, u, v, 0., 32);
        sharp_squares += (b - actual).powi(2);
        sampling_max = sampling_max.max((a - b).abs());
        sharp_values.push((b, 2. * (a - b).abs()));
    }
    let sharp_rmse = (sharp_squares / count as f64).sqrt();
    let mut rounded = Vec::new();
    for radius in [0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1., 1.5] {
        let mut squares = 0.;
        let mut round_sampling = 0f64;
        let mut score_uncertainty = 0.;
        // 量化半LSB+本轮明确支持的±1LSB轻噪；仅在两模型不同的像素传播，
        // 不用大量相同白像素稀释误差。采样项为2×16→32观测差，仍是经验裕量。
        let noise = 1.5 / 255.;
        for ((&(u, v), &actual), &(sharp, sharp_error)) in
            coords.iter().zip(&actual).zip(&sharp_values)
        {
            work.take(16 * 16 + 32 * 32)?;
            let coarse = predict(primary, u, v, radius, 16);
            let fine = predict(primary, u, v, radius, 32);
            let round_error = 2. * (fine - coarse).abs();
            round_sampling = round_sampling.max((fine - coarse).abs());
            squares += (fine - actual).powi(2);
            score_uncertainty += 2. * noise * (fine - sharp).abs()
                + 2. * ((fine - actual).abs() + noise) * round_error
                + round_error.powi(2)
                + 2. * ((sharp - actual).abs() + noise) * sharp_error
                + sharp_error.powi(2);
        }
        rounded.push(RoundAlternative {
            radius,
            rmse: (squares / count as f64).sqrt(),
            tip_shift: radius * (1. / (angle.to_radians() / 2.).sin() - 1.),
            sampling_max: round_sampling,
            score_difference: squares - sharp_squares,
            score_uncertainty,
        });
    }
    if sharp_rmse > 0.012 {
        return Ok(Err("heldout-mismatch"));
    }
    // 每一个替代都须被持出证据排除；较小圆角的最佳分数不能掩盖其它关键半径。
    if rounded
        .iter()
        .any(|r| r.score_difference <= r.score_uncertainty)
    {
        return Ok(Err("rounded-alternative"));
    }
    Ok(Ok(CornerEvidence {
        component: label,
        axis,
        direction,
        tip,
        second_tip,
        arms: [
            ArmModel {
                slope: upper,
                intercept: primary.center.b - primary.width.b / 2.,
            },
            ArmModel {
                slope: lower,
                intercept: primary.center.b + primary.width.b / 2.,
            },
        ],
        training_columns: [[u0 + 1, u0 + 13], [u0 + 13, u0 + 25]],
        heldout_bounds: bounds,
        heldout_pixels: count,
        heldout_sha256: format!("{:x}", Sha256::digest(&block)),
        window_delta: delta,
        angle_degrees: angle,
        width_residual: primary.width.residual.max(second.width.residual),
        center_residual: primary.center.residual.max(second.center.residual),
        empirical_uncertainty: uncertainty,
        sharp_rmse,
        sampling_max,
        rounded,
        authority: "proposal-only-original-measurement-unchanged".into(),
    }))
}
