//! 固定raw几何窗口的原PNG尖角取证；不授予连续性source或专业质量通过。
use crate::{
    Point,
    corner_recovery::{CornerEvidence, CoverageReport, ProtectedRect},
    document::Document,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeometryWindow {
    pub edge: usize,
    pub point_index: usize,
    pub axis: u8,
    pub direction: i8,
    pub rect: [usize; 4],
    pub angles: [f64; 3],
    pub material_pair: [u16; 2],
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Calibration {
    pub material: u16,
    pub count: usize,
    pub mask_sha256: String,
    pub rgb_sha256: String,
    pub median: [u8; 3],
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalCoverageReport {
    pub version: u8,
    pub full_source_sha256: String,
    pub width: usize,
    pub height: usize,
    pub raw_graph_sha256: String,
    pub material_sha256: String,
    pub window: GeometryWindow,
    pub calibration: [Calibration; 2],
    pub crop_rgba_sha256: String,
    pub report: CoverageReport,
}

struct Work {
    used: usize,
    limit: usize,
}
impl Work {
    fn take(&mut self, n: usize) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.used = self.used.checked_add(n).ok_or("局部尖角工作溢出")?;
        if self.used > self.limit {
            Err("局部尖角工作超过预算".into())
        } else {
            Ok(())
        }
    }
}
fn key(p: Point) -> (u64, u64) {
    (
        if p.x == 0. { 0 } else { p.x.to_bits() },
        if p.y == 0. { 0 } else { p.y.to_bits() },
    )
}
fn sample(
    points: &[Point],
    arc: &[f64],
    mut t: f64,
    closed: bool,
    work: &mut Work,
) -> Result<Option<Point>, String> {
    let length = *arc.last().unwrap();
    if closed {
        t = t.rem_euclid(length);
    } else if t < 0. || t > length {
        return Ok(None);
    }
    let (mut lo, mut hi) = (0, arc.len());
    while lo < hi {
        work.take(1)?;
        let m = (lo + hi) / 2;
        if arc[m] <= t {
            lo = m + 1;
        } else {
            hi = m;
        }
    }
    let j = lo.saturating_sub(1);
    if j + 1 >= arc.len() {
        return Ok(points.last().copied());
    }
    let a = points[j];
    let b = points[(j + 1) % points.len()];
    let den = arc[j + 1] - arc[j];
    if den <= 0. {
        return Ok(None);
    }
    let z = (t - arc[j]) / den;
    Ok(Some(Point {
        x: a.x + (b.x - a.x) * z,
        y: a.y + (b.y - a.y) * z,
    }))
}
fn lower(a: &[f64], v: f64, work: &mut Work) -> Result<usize, String> {
    let (mut l, mut h) = (0, a.len());
    while l < h {
        work.take(1)?;
        let m = (l + h) / 2;
        if a[m] < v { l = m + 1 } else { h = m }
    }
    Ok(l)
}
fn support_contact(
    a: &[f64],
    u: f64,
    length: f64,
    closed: bool,
    work: &mut Work,
) -> Result<bool, String> {
    if a.is_empty() {
        return Ok(false);
    }
    let inside = |lo: f64, hi: f64, work: &mut Work| -> Result<bool, String> {
        let k = lower(a, lo, work)?;
        Ok(a.get(k).is_some_and(|v| *v <= hi))
    };
    if inside((u - 24.).max(0.), (u + 24.).min(length), work)? {
        return Ok(true);
    }
    if closed && u < 24. && inside(length + u - 24., length, work)? {
        return Ok(true);
    }
    if closed && u + 24. > length && inside(0., u + 24. - length, work)? {
        return Ok(true);
    }
    Ok(false)
}
fn oriented(p: Point, axis: u8, direction: i8, w: usize, h: usize) -> (f64, f64) {
    let (u, v, n) = if axis == 0 {
        (p.x, p.y, w)
    } else {
        (p.y, p.x, h)
    };
    (if direction > 0 { u } else { n as f64 - u }, v)
}
pub(crate) fn select(
    raw: &Document,
    classes: &[u16],
    materials: &[u16],
    protected: &[ProtectedRect],
) -> Result<Vec<GeometryWindow>, String> {
    let mut work = Work {
        used: 0,
        limit: 16_000_000,
    };
    if raw.width < 5
        || raw.height < 5
        || raw.width > 16384
        || raw.height > 16384
        || raw
            .width
            .checked_mul(raw.height)
            .is_none_or(|v| v > 64_000_000 || v != classes.len())
        || raw.edges.len() > 40_000
        || raw.faces.len() > 20_000
        || materials.len() != raw.faces.len()
        || materials.iter().any(|m| *m >= 16)
        || protected.len() > 256
    {
        return Err("局部尖角输入数量/尺寸不合法".into());
    }
    let count = raw
        .edges
        .iter()
        .try_fold(0usize, |n, e| n.checked_add(e.source_points.len()))
        .ok_or("局部尖角源点数溢出")?;
    if count > 1_000_000
        || raw
            .edges
            .iter()
            .any(|e| e.source_points.len() > 100_000 || e.source_points.len() < 2)
    {
        return Err("局部尖角源点预算不合法".into());
    }
    for r in protected {
        if [r.x, r.y, r.width, r.height].iter().any(|v| !v.is_finite())
            || r.x < 0.
            || r.y < 0.
            || r.width <= 0.
            || r.height <= 0.
            || r.x + r.width > raw.width as f64
            || r.y + r.height > raw.height as f64
        {
            return Err("局部尖角保护框不合法".into());
        }
    }
    let mut counts = std::collections::HashMap::<(u64, u64), usize>::new();
    for (id, e) in raw.edges.iter().enumerate() {
        if e.id != id
            || e.left.is_some_and(|i| i >= materials.len())
            || e.right.is_some_and(|i| i >= materials.len())
            || (e.closed && e.source_points.first() != e.source_points.last())
        {
            return Err("局部尖角原图索引/闭环不合法".into());
        }
        for &v in &e.source_points {
            work.take(1)?;
            if !v.x.is_finite()
                || !v.y.is_finite()
                || v.x < 0.
                || v.y < 0.
                || v.x > raw.width as f64
                || v.y > raw.height as f64
            {
                return Err("局部尖角源坐标不合法".into());
            }
        }
        let n = e.source_points.len() - usize::from(e.closed);
        for &v in &e.source_points[..n] {
            *counts.entry(key(v)).or_default() += 1;
        }
    }
    let mut candidates = Vec::new();
    for e in &raw.edges {
        let (Some(l), Some(r)) = (e.left, e.right) else {
            continue;
        };
        let pair = [materials[l], materials[r]];
        if pair[0] == pair[1] {
            continue;
        }
        let n = e.source_points.len() - usize::from(e.closed);
        let points = &e.source_points[..n];
        let mut arc = Vec::with_capacity(n + 1);
        arc.push(0.);
        for i in 1..n {
            work.take(1)?;
            arc.push(
                arc[i - 1] + (points[i].x - points[i - 1].x).hypot(points[i].y - points[i - 1].y),
            );
        }
        if e.closed {
            arc.push(
                arc[n - 1] + (points[0].x - points[n - 1].x).hypot(points[0].y - points[n - 1].y),
            );
        }
        let length = *arc.last().unwrap();
        if !length.is_finite() || length < 48. {
            continue;
        }
        let contact_arc = (0..n)
            .filter(|&i| counts[&key(points[i])] > 1)
            .map(|i| arc[i])
            .collect::<Vec<_>>();
        for i in 0..n {
            work.take(1)?;
            let u = arc[i];
            if (!e.closed && (u < 24. || u + 24. > length))
                || support_contact(&contact_arc, u, length, e.closed, &mut work)?
            {
                continue;
            }
            let center = points[i];
            let mut angles = [0.; 3];
            let mut bisectors = [(0., 0.); 3];
            let mut ok = true;
            for (k, s) in [8., 16., 24.].into_iter().enumerate() {
                let (Some(a), Some(b)) = (
                    sample(points, &arc, u - s, e.closed, &mut work)?,
                    sample(points, &arc, u + s, e.closed, &mut work)?,
                ) else {
                    ok = false;
                    break;
                };
                let av = (a.x - center.x, a.y - center.y);
                let bv = (b.x - center.x, b.y - center.y);
                let an = av.0.hypot(av.1);
                let bn = bv.0.hypot(bv.1);
                if an < s * 0.5 || bn < s * 0.5 {
                    ok = false;
                    break;
                }
                let a = (av.0 / an, av.1 / an);
                let b = (bv.0 / bn, bv.1 / bn);
                let angle = (a.0 * b.0 + a.1 * b.1).clamp(-1., 1.).acos().to_degrees();
                let z = (a.0 + b.0, a.1 + b.1);
                let zn = z.0.hypot(z.1);
                if !(5. ..=70.).contains(&angle) || zn <= 0. {
                    ok = false;
                    break;
                }
                angles[k] = angle;
                bisectors[k] = (z.0 / zn, z.1 / zn);
            }
            if !ok {
                continue;
            }
            let spread = angles.iter().copied().fold(f64::NEG_INFINITY, f64::max)
                - angles.iter().copied().fold(f64::INFINITY, f64::min);
            if spread > 20. {
                continue;
            }
            if bisectors[..2].iter().any(|a| {
                (a.0 * bisectors[2].0 + a.1 * bisectors[2].1)
                    .clamp(-1., 1.)
                    .acos()
                    .to_degrees()
                    > 10.
            }) {
                continue;
            }
            let b = bisectors[2];
            let axis = u8::from(b.1.abs() > b.0.abs());
            let direction = if (if axis == 0 { b.0 } else { b.1 }) > 0. {
                1
            } else {
                -1
            };
            let (tip_u, tip_v) = oriented(center, axis, direction, raw.width, raw.height);
            if tip_u.floor() < 12. || tip_v.floor() < 80. {
                continue;
            }
            let ou = tip_u.floor() as usize - 12;
            let ov = tip_v.floor() as usize - 80;
            let (ow, oh) = if axis == 0 {
                (raw.width, raw.height)
            } else {
                (raw.height, raw.width)
            };
            if ou.checked_add(48).is_none_or(|v| v > ow)
                || ov.checked_add(160).is_none_or(|v| v > oh)
            {
                continue;
            }
            let base_u = if direction > 0 { ou } else { ow - ou - 48 };
            let rect = if axis == 0 {
                [base_u, ov, 48, 160]
            } else {
                [ov, base_u, 160, 48]
            };
            if protected.iter().any(|r| {
                rect[0] as f64 <= r.x + r.width
                    && (rect[0] + rect[2]) as f64 >= r.x
                    && rect[1] as f64 <= r.y + r.height
                    && (rect[1] + rect[3]) as f64 >= r.y
            }) {
                continue;
            }
            let mut fg = None;
            for s in [4., 8., 12.] {
                work.take(1)?;
                let (x, y) = ((center.x + b.0 * s).floor(), (center.y + b.1 * s).floor());
                if x < 0. || y < 0. || x >= raw.width as f64 || y >= raw.height as f64 {
                    ok = false;
                    break;
                }
                let m = classes[y as usize * raw.width + x as usize];
                if !pair.contains(&m) || fg.is_some_and(|p| p != m) {
                    ok = false;
                    break;
                }
                fg = Some(m);
            }
            if !ok {
                continue;
            }
            let fg = fg.unwrap();
            let material_pair = [fg, if pair[0] == fg { pair[1] } else { pair[0] }];
            let window = GeometryWindow {
                edge: e.id,
                point_index: i,
                axis,
                direction,
                rect,
                angles,
                material_pair,
            };
            work.take(1)?;
            candidates.push((
                spread,
                angles.iter().copied().fold(0., f64::max),
                u,
                length,
                e.closed,
                window,
            ));
        }
    }
    work.take(
        candidates
            .len()
            .checked_mul((usize::BITS - candidates.len().max(1).leading_zeros()) as usize)
            .ok_or("局部排序预算溢出")?,
    )?;
    candidates.sort_by(|a, b| {
        a.0.total_cmp(&b.0)
            .then(a.1.total_cmp(&b.1))
            .then(a.5.edge.cmp(&b.5.edge))
            .then(a.5.point_index.cmp(&b.5.point_index))
    });
    let mut out: Vec<(f64, f64, bool, GeometryWindow)> = vec![];
    for (_, _, u, length, closed, w) in candidates {
        work.take(out.len() + 1)?;
        if out.iter().any(|(v, _, _, q)| {
            let d = (u - v).abs();
            (q.edge == w.edge && (d <= 8. || (closed && (length - d).abs() <= 8.)))
                || (q.rect == w.rect
                    && q.axis == w.axis
                    && q.direction == w.direction
                    && q.material_pair == w.material_pair)
        }) {
            continue;
        }
        out.push((u, length, closed, w));
        if out.len() == 4 {
            break;
        }
    }
    Ok(out.into_iter().map(|(_, _, _, w)| w).collect())
}

#[cfg(test)]
#[path = "corner_coverage_tests.rs"]
mod tests;

fn hash64(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
impl LocalCoverageReport {
    /// 仅数据资源/形状门；不证明像素、材料或raw图真实性。
    pub fn finite(&self) -> bool {
        let q = &self.window;
        let dims = if q.axis == 0 { [48, 160] } else { [160, 48] };
        if self.version != 1
            || !(5..=16384).contains(&self.width)
            || !(5..=16384).contains(&self.height)
            || self
                .width
                .checked_mul(self.height)
                .is_none_or(|n| n > 64_000_000)
            || ![
                &self.full_source_sha256,
                &self.raw_graph_sha256,
                &self.material_sha256,
                &self.crop_rgba_sha256,
            ]
            .iter()
            .all(|s| hash64(s))
            || q.edge >= 40_000
            || q.point_index >= 100_000
            || q.axis > 1
            || ![-1, 1].contains(&q.direction)
            || q.rect[2..] != dims
            || q.rect[0]
                .checked_add(q.rect[2])
                .is_none_or(|n| n > self.width)
            || q.rect[1]
                .checked_add(q.rect[3])
                .is_none_or(|n| n > self.height)
            || q.material_pair[0] >= 16
            || q.material_pair[1] >= 16
            || q.material_pair[0] == q.material_pair[1]
            || q.angles
                .iter()
                .any(|a| !a.is_finite() || !(5. ..=70.).contains(a))
            || q.angles.iter().copied().fold(f64::NEG_INFINITY, f64::max)
                - q.angles.iter().copied().fold(f64::INFINITY, f64::min)
                > 20.
        {
            return false;
        }
        for (i, c) in self.calibration.iter().enumerate() {
            if c.material != q.material_pair[i]
                || !(6..=1280).contains(&c.count)
                || !hash64(&c.mask_sha256)
                || !hash64(&c.rgb_sha256)
            {
                return false;
            }
        }
        let inks = self.calibration.each_ref().map(|c| c.median);
        let contrast = (0..3)
            .map(|i| (f64::from(inks[0][i]) - f64::from(inks[1][i])).powi(2))
            .sum::<f64>();
        let r = &self.report;
        if contrast < 64f64.powi(2)
            || r.version != "coverage-corner-proposal-v1.2"
            || r.status != "EVIDENCE_ONLY_NOT_SOURCE_AUTHORITY"
            || r.width != q.rect[2]
            || r.height != q.rect[3]
            || r.inks != inks
            || !hash64(&r.source_sha256)
            || r.work > 16_000_000
            || r.candidates.len() > 64
            || r.refused.len() > 16_384
        {
            return false;
        }
        for c in &r.candidates {
            let vals = [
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
            if vals.iter().any(|v| !v.is_finite())
                || c.axis > 1
                || ![-1, 1].contains(&c.direction)
                || c.component == 0
                || c.component > 4096
                || !hash64(&c.heldout_sha256)
                || c.authority.len() > 64
                || c.rounded.len() != 9
                || [c.tip, c.second_tip]
                    .iter()
                    .any(|p| p.x < 0. || p.y < 0. || p.x > r.width as f64 || p.y > r.height as f64)
                || c.heldout_bounds[2].checked_mul(c.heldout_bounds[3]) != Some(c.heldout_pixels)
                || c.heldout_pixels == 0
                || c.heldout_bounds[0]
                    .checked_add(c.heldout_bounds[2])
                    .is_none_or(|n| n > r.width)
                || c.heldout_bounds[1]
                    .checked_add(c.heldout_bounds[3])
                    .is_none_or(|n| n > r.height)
            {
                return false;
            }
            let ow = if c.axis == 0 { r.width } else { r.height };
            if c.training_columns[0][1].checked_sub(c.training_columns[0][0]) != Some(12)
                || c.training_columns[1][0] != c.training_columns[0][1]
                || c.training_columns[1][1].checked_sub(c.training_columns[1][0]) != Some(12)
                || c.training_columns[1][1] > ow
            {
                return false;
            }
            for a in &c.rounded {
                if [
                    a.radius,
                    a.rmse,
                    a.tip_shift,
                    a.sampling_max,
                    a.score_difference,
                    a.score_uncertainty,
                ]
                .iter()
                .any(|v| !v.is_finite())
                {
                    return false;
                }
            }
        }
        r.refused.iter().all(|r| {
            r.reason.len() <= 128
                && r.axis <= 1
                && [-1, 1].contains(&r.direction)
                && r.component <= 4096
        })
    }
}

fn digest(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
pub(crate) fn clone_preflight(doc: &Document) -> Result<(), String> {
    crate::optional_budget::check()?;
    if doc.edges.len() > 40_000
        || doc.faces.len() > 20_000
        || doc.fallback_edges.len() > doc.edges.len()
    {
        return Err("局部图metadata超过预算".into());
    }
    let p = doc.flat_profile.as_ref().ok_or("局部尖角无profile")?;
    if !matches!(p.version, 3 | 4)
        || p.source_repairs.len() > 128
        || p.continuity_authority.as_ref().is_none_or(|a| !a.finite())
    {
        return Err("局部尖角profile前检不合法".into());
    }
    match (p.version, &p.source_measurement) {
        (3, None) => {}
        (4, Some(m)) => {
            m.finite(doc.width, doc.height)?;
            if !p.source_repairs.is_empty()
                || m.protected_regions != p.continuity_authority.as_ref().unwrap().protected_regions
            {
                return Err("局部尖角测量marker/保护快照不一致".into());
            }
        }
        _ => return Err("局部尖角测量marker/版本不一致".into()),
    }
    let mut total = 0usize;
    for e in &doc.edges {
        total = total
            .checked_add(e.source_points.len())
            .and_then(|n| n.checked_add(e.fit.segments.len()))
            .ok_or("局部源与Fit计数溢出")?;
    }
    if total > 2_000_000 {
        return Err("局部源与Fit超过预算".into());
    }
    let mut refs = 0usize;
    for f in &doc.faces {
        if f.fill.len() > 9 || f.rings.len() > 2_000_000 {
            return Err("局部face元数据超预算".into());
        }
        for r in &f.rings {
            refs = refs.checked_add(r.len()).ok_or("局部引用计数溢出")?;
            if refs > 2_000_000 {
                return Err("局部引用超过预算".into());
            }
        }
    }
    let mut repairs = 0usize;
    for r in &p.source_repairs {
        repairs = repairs
            .checked_add(r.original_points.len())
            .ok_or("旧测量计数溢出")?;
        if repairs > 1_000_000 || r.original_points.len() > 100_000 {
            return Err("旧测量点超过预算".into());
        }
    }
    if let Some(a) = &p.corner_authority {
        if a.version != 2
            || !a.reports.is_empty()
            || a.local_reports.len() > 4
            || a.local_reports.iter().any(|r| !r.finite())
            || a.edges.len() > 64
            || a.protected_regions.len() > 256
        {
            return Err("局部authority前检不合法".into());
        }
        let mut n = 0usize;
        for e in &a.edges {
            n = n
                .checked_add(e.original_points.len())
                .ok_or("旧角点计数溢出")?;
            if n > 1_000_000 || e.original_points.len() > 100_000 {
                return Err("旧角点超过预算".into());
            }
        }
    }
    Ok(())
}
fn base(doc: &Document) -> Result<Document, String> {
    clone_preflight(doc)?;
    if doc.edges.len() > 40_000 || doc.faces.len() > 20_000 {
        return Err("局部尖角图超过预算".into());
    }
    let profile = doc.flat_profile.as_ref().ok_or("局部尖角缺少平面profile")?;
    let mut old = 0usize;
    let mut current = 0usize;
    let mut segments = 0usize;
    for e in &doc.edges {
        let n = crate::corner_source::base_points(profile, e.id, &e.source_points).len();
        old = old.checked_add(n).ok_or("旧源点溢出")?;
        current = current
            .checked_add(e.source_points.len())
            .ok_or("源点溢出")?;
        segments = segments
            .checked_add(e.fit.segments.len())
            .ok_or("曲线数溢出")?;
        if n > 100_000 {
            return Err("局部尖角单边超过预算".into());
        }
    }
    if old > 1_000_000 || current.checked_add(segments).is_none_or(|v| v > 2_000_000) {
        return Err("局部尖角clone前资源门拒绝".into());
    }
    let mut d = doc.clone();
    for e in &mut d.edges {
        e.source_points =
            crate::corner_source::base_points(profile, e.id, &doc.edges[e.id].source_points)
                .to_vec();
    }
    Ok(d)
}
fn same_lineage(raw: &Document, measured: &Document) -> Result<(), String> {
    if raw.width != measured.width
        || raw.height != measured.height
        || raw.edges.len() != measured.edges.len()
        || raw.faces.len() != measured.faces.len()
    {
        return Err("局部尖角raw/measured数量谱系不一致".into());
    }
    let mut work = Work {
        used: 0,
        limit: 16_000_000,
    };
    for (a, b) in raw.edges.iter().zip(&measured.edges) {
        work.take(
            a.source_points
                .len()
                .checked_add(1)
                .ok_or("raw谱系计数溢出")?,
        )?;
        if a.id != b.id
            || a.left != b.left
            || a.right != b.right
            || a.closed != b.closed
            || a.start_node != b.start_node
            || a.end_node != b.end_node
            || a.source_points.len() != b.source_points.len()
        {
            return Err("局部尖角raw/measured边方向或点索引谱系不一致".into());
        }
    }
    for (a, b) in raw.faces.iter().zip(&measured.faces) {
        work.take(1)?;
        if a.id != b.id || a.rings.len() != b.rings.len() {
            return Err("局部尖角raw面谱系不一致".into());
        }
        for (r, t) in a.rings.iter().zip(&b.rings) {
            work.take(r.len())?;
            if r.len() != t.len()
                || r.iter()
                    .zip(t)
                    .any(|(x, y)| x.edge != y.edge || x.reverse != y.reverse)
            {
                return Err("局部尖角raw环有向引用不一致".into());
            }
        }
    }
    Ok(())
}
pub(crate) struct PreparedLocal {
    pub raw: Document,
    pub reports: Vec<LocalCoverageReport>,
}
#[derive(Clone)]
struct Context {
    raw: Document,
    pixels: image::RgbaImage,
    classes: Vec<u16>,
    materials: Vec<u16>,
    material_hash: String,
    source_hash: String,
}
/// 只重放native palette/labels；不递归调用continuity/corner验证。
/// 原完整continuity验证仍由trace::verify_source串联执行，负责UF/raw/spans真实性。
fn replay(doc: &Document, bytes: &[u8]) -> Result<Context, String> {
    crate::optional_budget::check()?;
    use image::ImageDecoder;
    if bytes.len() > 96 * 1024 * 1024 || bytes.get(..8) != Some(b"\x89PNG\r\n\x1a\n") {
        return Err("局部尖角仅支持有限PNG".into());
    }
    let mut at = 8usize;
    while at + 12 <= bytes.len() {
        let n = u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
        let end = at
            .checked_add(n)
            .and_then(|n| n.checked_add(12))
            .ok_or("PNG块溢出")?;
        if end > bytes.len() {
            return Err("PNG截断".into());
        }
        if [&b"iCCP"[..], &b"eXIf"[..]].contains(&&bytes[at + 4..at + 8]) {
            return Err("局部尖角不处理ICC/EXIF".into());
        }
        at = end;
    }
    let decoder = image::codecs::png::PngDecoder::new(std::io::Cursor::new(bytes))
        .map_err(|e| e.to_string())?;
    let (w, h) = decoder.dimensions();
    if w as usize != doc.width
        || h as usize != doc.height
        || u64::from(w) * u64::from(h) > 4_194_304
        || decoder.color_type().bits_per_pixel() / u16::from(decoder.color_type().channel_count())
            > 8
    {
        return Err("局部尖角原PNG尺寸/位深不支持".into());
    }
    let hash = digest(bytes);
    if doc.source_hash.as_deref() != Some(&hash) {
        return Err("局部尖角fullPNG身份不一致".into());
    }
    let before = base(doc)?;
    let profile = doc.flat_profile.as_ref().unwrap();
    let a = profile
        .continuity_authority
        .as_ref()
        .ok_or("局部尖角需原连续性来源绑定")?;
    if !matches!(profile.version, 3 | 4)
        || !a.finite()
        || a.width != doc.width
        || a.height != doc.height
        || a.source_sha256 != hash
        || a.new_face_to_ink.len() != doc.faces.len()
    {
        return Err("局部尖角连续性材料身份不合法".into());
    }
    let pixels = image::DynamicImage::from_decoder(decoder)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    if pixels.pixels().any(|p| p[3] != 255) {
        return Err("局部尖角只支持不透明PNG".into());
    }
    let image = inkvec_trace::decode_image(bytes).map_err(|e| e.to_string())?;
    let opts = inkvec_trace::ColorOptions {
        max_colors: profile.colors,
        min_region: 0,
        gradients: false,
        native_alpha: true,
        simplify_faint: false,
        absorb_blends: true,
        lossy_intake: inkvec_trace::lossy_container(bytes).unwrap_or(true),
        ..Default::default()
    };
    let alpha = image.data.chunks_exact(4).map(|p| p[3]).collect::<Vec<_>>();
    crate::optional_budget::check()?;
    let traced = inkvec_trace::trace_color_full_with_alpha(&image, &opts, Some(&alpha));
    crate::optional_budget::check()?;
    if traced.map.n_labels > 20_000
        || traced.map.edges.len() > 40_000
        || traced.labels.len() != doc.width * doc.height
        || traced.palette.rgb.len() > 16
    {
        return Err("局部尖角native分区超过原预算".into());
    }
    let palette = traced
        .palette
        .rgb
        .iter()
        .map(|p| p.map(f64::from))
        .collect::<Vec<_>>();
    let face = traced
        .face_color
        .iter()
        .map(|p| *p as u16)
        .collect::<Vec<_>>();
    let mut labels_hash = Sha256::new();
    for l in &traced.labels {
        labels_hash.update(l.to_le_bytes());
    }
    let labels_hash = format!("{:x}", labels_hash.finalize());
    if labels_hash != a.labels_sha256
        || palette != a.palette
        || face != a.face_to_ink
        || traced.sigma_noise != a.sigma_noise
    {
        return Err("局部尖角native材料独立重放不一致".into());
    }
    // 原PNG独立组图；measured去corner基线仅用于同序谱系核对，绝不授raw几何。
    let built = crate::continuity::make_assembly(a, &traced.labels)?;
    if built.old_face_to_new != a.old_face_to_new
        || built.new_face_to_ink != a.new_face_to_ink
        || crate::continuity::source_hash(&crate::continuity::raw_doc(&built.raw_map))
            != a.raw_graph_sha256
    {
        return Err("局部尖角独立raw组图不一致".into());
    }
    let raw = crate::continuity::raw_doc(&built.raw_map);
    let cuts = crate::pixel_contacts::contact_points(&raw);
    let (raw, spans) = crate::continuity::split_expected(raw, &cuts)?;
    if spans != a.source_spans {
        return Err("局部尖角独立raw拆边谱系不一致".into());
    }
    same_lineage(&raw, &before)?;
    let classes = traced
        .labels
        .iter()
        .map(|v| {
            face.get(*v as usize)
                .copied()
                .ok_or("native标签越界".into())
        })
        .collect::<Result<Vec<_>, String>>()?;
    let mut binding = Sha256::new();
    binding.update(b"local-corner-source-material-v1");
    binding.update(hash.as_bytes());
    binding.update(labels_hash.as_bytes());
    for p in &traced.palette.rgb {
        for c in p {
            binding.update(c.to_bits().to_le_bytes());
        }
    }
    for group in [&a.face_to_ink, &a.old_face_to_new, &a.new_face_to_ink] {
        binding.update((group.len() as u64).to_le_bytes());
        for v in group {
            binding.update(v.to_le_bytes());
        }
    }
    Ok(Context {
        raw,
        pixels,
        classes,
        materials: a.new_face_to_ink.clone(),
        material_hash: format!("{:x}", binding.finalize()),
        source_hash: hash,
    })
}
fn crop_index(q: &GeometryWindow, u: usize, v: usize) -> (usize, usize) {
    let ow = if q.axis == 0 { q.rect[2] } else { q.rect[3] };
    let u = if q.direction > 0 { u } else { ow - 1 - u };
    if q.axis == 0 { (u, v) } else { (v, u) }
}
fn calibrate(
    ctx: &Context,
    q: &GeometryWindow,
    material: u16,
    work: &mut Work,
) -> Result<Option<Calibration>, String> {
    let mut rgb = Vec::with_capacity(1280);
    let mut mask = Sha256::new();
    let mut scan = Sha256::new();
    for v in 0..160 {
        for u in 40..48 {
            work.take(10)?;
            let (x, y) = crop_index(q, u, v);
            let (x, y) = (x + q.rect[0], y + q.rect[1]);
            if x == 0 || y == 0 || x + 1 >= ctx.raw.width || y + 1 >= ctx.raw.height {
                continue;
            }
            if !(0..9)
                .all(|j| ctx.classes[(y + j / 3 - 1) * ctx.raw.width + x + j % 3 - 1] == material)
            {
                continue;
            }
            let p = ctx.pixels.get_pixel(x as u32, y as u32);
            let i = y * ctx.raw.width + x;
            mask.update((i as u64).to_le_bytes());
            scan.update(&p.0[..3]);
            rgb.push([p[0], p[1], p[2]]);
        }
    }
    if rgb.len() < 6 {
        return Ok(None);
    }
    let mut median = [0; 3];
    for i in 0..3 {
        work.take(rgb.len() * 11)?;
        let mut values = rgb.iter().map(|p| p[i]).collect::<Vec<_>>();
        values.sort_unstable();
        median[i] = values[values.len() / 2];
    }
    Ok(Some(Calibration {
        material,
        count: rgb.len(),
        mask_sha256: format!("{:x}", mask.finalize()),
        rgb_sha256: format!("{:x}", scan.finalize()),
        median,
    }))
}
fn measure(
    ctx: &Context,
    q: &GeometryWindow,
    protected: &[ProtectedRect],
) -> Result<Option<LocalCoverageReport>, String> {
    let mut work = Work {
        used: 0,
        limit: 16_000_000,
    };
    let (Some(a), Some(b)) = (
        calibrate(ctx, q, q.material_pair[0], &mut work)?,
        calibrate(ctx, q, q.material_pair[1], &mut work)?,
    ) else {
        return Ok(None);
    };
    if (0..3)
        .map(|i| (f64::from(a.median[i]) - f64::from(b.median[i])).powi(2))
        .sum::<f64>()
        < 64f64.powi(2)
    {
        return Ok(None);
    }
    work.take(7680)?;
    let mut crop = image::RgbaImage::new(q.rect[2] as u32, q.rect[3] as u32);
    for y in 0..q.rect[3] {
        for x in 0..q.rect[2] {
            crop.put_pixel(
                x as u32,
                y as u32,
                *ctx.pixels
                    .get_pixel((x + q.rect[0]) as u32, (y + q.rect[1]) as u32),
            );
        }
    }
    let rgba_hash = digest(crop.as_raw());
    let mut png = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(crop)
        .write_to(&mut png, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    // 任何显式保护框与整个窗口相交已经在select拒；不伪造裁切后的保护框。
    if protected.iter().any(|r| {
        q.rect[0] as f64 <= r.x + r.width
            && (q.rect[0] + q.rect[2]) as f64 >= r.x
            && q.rect[1] as f64 <= r.y + r.height
            && (q.rect[1] + q.rect[3]) as f64 >= r.y
    }) {
        return Err("局部尖角保护窗不一致".into());
    }
    let report = crate::corner_recovery::propose_png(
        png.get_ref(),
        [a.median, b.median],
        &[],
        16_000_000 - work.used,
    )?;
    let r = LocalCoverageReport {
        version: 1,
        full_source_sha256: ctx.source_hash.clone(),
        width: ctx.raw.width,
        height: ctx.raw.height,
        raw_graph_sha256: crate::continuity::source_hash(&ctx.raw),
        material_sha256: ctx.material_hash.clone(),
        window: q.clone(),
        calibration: [a, b],
        crop_rgba_sha256: rgba_hash,
        report,
    };
    if !r.finite() {
        return Err("局部尖角报告未通过资源/数值门".into());
    }
    Ok(Some(r))
}
fn collect(ctx: &Context, protected: &[ProtectedRect]) -> Result<Vec<LocalCoverageReport>, String> {
    let windows = select(&ctx.raw, &ctx.classes, &ctx.materials, protected)?;
    eprintln!("LOCAL_CORNER geometry_windows={}", windows.len());
    let mut reports = Vec::with_capacity(4);
    for q in windows {
        if let Some(r) = measure(ctx, &q, protected)? {
            eprintln!(
                "LOCAL_CORNER edge={} point={} axis={} dir={} candidates={} eligible={} refused={}",
                q.edge,
                q.point_index,
                q.axis,
                q.direction,
                r.report.candidates.len(),
                (0..r.report.candidates.len())
                    .filter(|&i| eligible(&r, i))
                    .count(),
                r.report.refused.len()
            );
            reports.push(r);
        }
    }
    Ok(reports)
}
pub(crate) fn prepare(
    doc: &Document,
    bytes: &[u8],
    protected: &[ProtectedRect],
) -> Result<PreparedLocal, String> {
    let ctx = replay(doc, bytes)?;
    let reports = collect(&ctx, protected)?;
    Ok(PreparedLocal {
        raw: ctx.raw,
        reports,
    })
}
pub(crate) fn propose(
    doc: &Document,
    bytes: &[u8],
    protected: &[ProtectedRect],
) -> Result<Vec<LocalCoverageReport>, String> {
    let ctx = replay(doc, bytes)?;
    collect(&ctx, protected)
}
fn verify_claimed(
    ctx: &Context,
    protected: &[ProtectedRect],
    claimed: &[LocalCoverageReport],
) -> Result<(), String> {
    if claimed.is_empty() || claimed.len() > 4 || claimed.iter().any(|r| !r.finite()) {
        return Err("局部尖角声明预算/数值不合法".into());
    }
    let expected = collect(ctx, protected)?;
    let mut previous = None;
    for r in claimed {
        let Some(i) = expected.iter().position(|q| q == r) else {
            return Err("局部尖角声明与fullPNG独立重放不一致".into());
        };
        if previous.is_some_and(|p| p >= i) {
            return Err("局部尖角窗口重复或乱序".into());
        }
        previous = Some(i);
    }
    Ok(())
}
pub(crate) fn verify(
    doc: &Document,
    bytes: &[u8],
    protected: &[ProtectedRect],
    claimed: &[LocalCoverageReport],
) -> Result<(), String> {
    if claimed.is_empty() || claimed.len() > 4 || claimed.iter().any(|r| !r.finite()) {
        return Err("局部尖角声明预算/数值不合法".into());
    }
    let ctx = replay(doc, bytes)?;
    verify_claimed(&ctx, protected, claimed)?;
    crate::corner_source::validate_local_raw(doc, &ctx.raw)
}
pub(crate) fn eligible(r: &LocalCoverageReport, index: usize) -> bool {
    if !r.finite() {
        return false;
    }
    let Some(c) = r.report.candidates.get(index) else {
        return false;
    };
    let q = &r.window;
    if c.axis != q.axis
        || c.direction != q.direction
        || c.training_columns[0][0]
            .checked_sub(1)
            .is_none_or(|u| !(8..=16).contains(&u))
    {
        return false;
    }
    // 固定校准strip u>=40绝不和heldout共像素；原报告其它方向完整保留但不采用。
    let b = c.heldout_bounds;
    let ow = if c.axis == 0 {
        r.report.width
    } else {
        r.report.height
    };
    let (start, end) = if c.axis == 0 {
        (b[0], b[0] + b[2])
    } else {
        (b[1], b[1] + b[3])
    };
    let end = if c.direction > 0 { end } else { ow - start };
    end <= 40
}
pub fn view(r: &LocalCoverageReport, index: usize) -> Result<CornerEvidence, String> {
    if !eligible(r, index) {
        return Err("局部尖角候选不属于固定窗口/方向/完整证据".into());
    }
    let mut c = r.report.candidates[index].clone();
    let q = &r.window;
    let (uoff, voff) = if q.axis == 0 {
        (
            if q.direction > 0 {
                q.rect[0]
            } else {
                r.width - q.rect[0] - q.rect[2]
            },
            q.rect[1],
        )
    } else {
        (
            if q.direction > 0 {
                q.rect[1]
            } else {
                r.height - q.rect[1] - q.rect[3]
            },
            q.rect[0],
        )
    };
    for p in [&mut c.tip, &mut c.second_tip] {
        p.x += q.rect[0] as f64;
        p.y += q.rect[1] as f64;
    }
    for a in &mut c.arms {
        a.intercept += voff as f64 - a.slope * uoff as f64;
    }
    for row in &mut c.training_columns {
        row[0] += uoff;
        row[1] += uoff;
    }
    c.heldout_bounds[0] += q.rect[0];
    c.heldout_bounds[1] += q.rect[1];
    if c.arms.iter().any(|a| !a.intercept.is_finite()) {
        return Err("局部尖角全坐标推导溢出".into());
    }
    Ok(c)
}

pub fn recover(doc: &mut Document, bytes: &[u8], options: &crate::document::Options) {
    if crate::optional_budget::check().is_err() {
        return;
    }
    if doc
        .flat_profile
        .as_ref()
        .is_none_or(|p| !matches!(p.version, 3 | 4) || p.corner_authority.is_some())
        || crate::document::validate(doc).is_err()
        || crate::trace::verify_source(doc, bytes).is_err()
    {
        return;
    }
    let before = doc.clone();
    crate::corner_source::apply_local(doc, bytes, options);
    if doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.corner_authority.as_ref())
        .is_some_and(|a| a.version == 2)
    {
        if let Err(e) = crate::trace::verify_source(doc, bytes) {
            eprintln!("LOCAL_CORNER complete source replay rejected: {e}");
            *doc = before;
        }
    }
}

#[cfg(test)]
#[path = "corner_coverage_integration_tests.rs"]
pub(crate) mod integration_tests;
