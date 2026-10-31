//! 连续材质来源5：只新增来源，旧位移证书不适用。
use crate::Point;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub(crate) const RECIPE: &str = "native-two-material-center-ms-v1";
const MAX_SEGMENTS: usize = 250_000;
const MAX_WORK: usize = 64_000_000;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContinuousSource {
    pub version: u8,
    pub recipe: String,
    pub threshold: f64,
    pub width: usize,
    pub height: usize,
    pub background_ink: usize,
    pub foreground_ink: usize,
    pub material_rgb: [[f64; 3]; 2],
    pub source_sha256: String,
    pub geometry_sha256: String,
    pub pixel_class_sha256: String,
    pub ring_count: usize,
    pub boundary_segments: usize,
}
impl ContinuousSource {
    pub(crate) fn finite(&self, width: usize, height: usize) -> bool {
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        };
        self.version == 1
            && self.recipe == RECIPE
            && self.threshold == 0.5
            && self.width == width
            && self.height == height
            && width >= 5
            && height >= 5
            && width <= 16384
            && height <= 16384
            && width.saturating_mul(height) <= 8_000_000
            && self.background_ink < 2
            && self.foreground_ink < 2
            && self.background_ink != self.foreground_ink
            && self
                .material_rgb
                .iter()
                .flatten()
                .all(|v| v.is_finite() && (0. ..=1.).contains(v))
            && [
                self.source_sha256.as_str(),
                self.geometry_sha256.as_str(),
                self.pixel_class_sha256.as_str(),
            ]
            .into_iter()
            .all(hash)
            && self.ring_count < 20_000
            && (4..=MAX_SEGMENTS).contains(&self.boundary_segments)
    }
}
pub(crate) struct Work {
    pub(crate) used: usize,
    pub(crate) limit: usize,
}
impl Work {
    pub(crate) fn tick(&mut self) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.used = self.used.checked_add(1).ok_or("连续来源访问溢出")?;
        if self.used > self.limit {
            return Err("连续来源访问超过64M预算".into());
        }
        Ok(())
    }
}
#[derive(Debug)]
pub(crate) struct Geometry {
    pub loops: Vec<Vec<Point>>,
    pub parents: Vec<Option<usize>>,
    pub saddle_quads: usize,
    pub pixel_class_sha256: String,
}
pub(crate) fn extract(field: &[f64], w: usize, h: usize) -> Result<Geometry, String> {
    extract_with_work(
        field,
        w,
        h,
        &mut Work {
            used: 0,
            limit: MAX_WORK,
        },
    )
}
#[cfg(not(pure_geometry))]
#[path = "continuous_document.rs"]
mod document_bridge;
#[cfg(not(pure_geometry))]
pub(crate) use document_bridge::{
    build_unsealed, graph_hash, local_detail_guard, prepare_material_field,
};
#[cfg(not(pure_geometry))]
pub(crate) use document_bridge::{create, finish_local, validate_bound, verify_source};
// Grid-edge身份；不同key即使浮点坐标偶合也不能焊接。
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct GridEdge {
    axis: u8,
    x: usize,
    y: usize,
}
struct Graph {
    ids: BTreeMap<GridEdge, usize>,
    coordinates: BTreeMap<(u64, u64), usize>,
    points: Vec<Point>,
    neighbors: Vec<[Option<usize>; 2]>,
    segments: usize,
}
impl Graph {
    fn crossing(
        &mut self,
        key: GridEdge,
        a: &[f64],
        w: usize,
        work: &mut Work,
    ) -> Result<usize, String> {
        work.tick()?;
        if let Some(&id) = self.ids.get(&key) {
            return Ok(id);
        }
        if self.points.len() >= MAX_SEGMENTS {
            return Err("连续来源交点超过250k预算".into());
        }
        let j = key.y * w + key.x;
        let (va, vb) = (a[j], a[j + if key.axis == 0 { 1 } else { w }]);
        if (va > 0.5) == (vb > 0.5) {
            return Err("连续来源grid-edge未跨阈值".into());
        }
        let t = (0.5 - va) / (vb - va);
        if !t.is_finite() || !(0. ..1.).contains(&t) || t == 0. {
            return Err("连续来源阈值交点不能精确位于开边".into());
        }
        let x = key.x as f64 + 0.5;
        let y = key.y as f64 + 0.5;
        let p = if key.axis == 0 {
            Point { x: x + t, y }
        } else {
            Point { x, y: y + t }
        };
        let coordinate = if key.axis == 0 { p.x } else { p.y };
        let start = if key.axis == 0 { x } else { y };
        if coordinate <= start || coordinate >= start + 1. {
            return Err("连续来源插值浮点塌缩到采样点".into());
        }
        let id = self.points.len();
        if self
            .coordinates
            .insert((p.x.to_bits(), p.y.to_bits()), id)
            .is_some()
        {
            return Err("连续来源不同grid-edge发生精确坐标重合".into());
        }
        self.ids.insert(key, id);
        self.points.push(p);
        self.neighbors.push([None, None]);
        Ok(id)
    }
    fn connect(&mut self, a: usize, b: usize, work: &mut Work) -> Result<(), String> {
        work.tick()?;
        if a == b || self.segments >= MAX_SEGMENTS - 4 {
            return Err("连续来源零段或250k分段预算".into());
        }
        for (id, other) in [(a, b), (b, a)] {
            let slots = &mut self.neighbors[id];
            if slots.contains(&Some(other)) {
                return Err("连续来源重复连接".into());
            }
            let slot = slots
                .iter_mut()
                .find(|v| v.is_none())
                .ok_or("连续来源grid-edge度数不是2")?;
            *slot = Some(other);
        }
        self.segments += 1;
        Ok(())
    }
}
fn area(ring: &[Point], work: &mut Work) -> Result<f64, String> {
    let origin = ring[0];
    let mut sum = 0.;
    for s in ring.windows(2) {
        work.tick()?;
        sum +=
            (s[0].x - origin.x) * (s[1].y - origin.y) - (s[0].y - origin.y) * (s[1].x - origin.x);
    }
    Ok(sum * 0.5)
}
fn bounds(ring: &[Point], work: &mut Work) -> Result<[f64; 4], String> {
    let mut b = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for p in ring {
        work.tick()?;
        b[0] = b[0].min(p.x);
        b[1] = b[1].min(p.y);
        b[2] = b[2].max(p.x);
        b[3] = b[3].max(p.y);
    }
    Ok(b)
}
fn contains(ring: &[Point], p: Point, work: &mut Work) -> Result<bool, String> {
    let mut inside = false;
    for s in ring.windows(2) {
        work.tick()?;
        let (a, b) = (s[0], s[1]);
        let c = inkvec_core::predicates::orient2d(
            inkvec_core::Point::new(a.x, a.y),
            inkvec_core::Point::new(b.x, b.y),
            inkvec_core::Point::new(p.x, p.y),
        );
        if c == 0.
            && p.x >= a.x.min(b.x)
            && p.x <= a.x.max(b.x)
            && p.y >= a.y.min(b.y)
            && p.y <= a.y.max(b.y)
        {
            return Err("连续来源环包含点碰到其它边界".into());
        }
        if (a.y > p.y) != (b.y > p.y) && ((c > 0.) == (b.y > a.y)) {
            inside = !inside;
        }
    }
    Ok(inside)
}
#[derive(Clone, Copy)]
struct Interval {
    lo: f64,
    hi: f64,
}
impl Interval {
    fn exact(v: f64) -> Self {
        Self { lo: v, hi: v }
    }
    fn add(self, b: Self) -> Self {
        Self {
            lo: (self.lo + b.lo).next_down(),
            hi: (self.hi + b.hi).next_up(),
        }
    }
    fn sub(self, b: Self) -> Self {
        Self {
            lo: (self.lo - b.hi).next_down(),
            hi: (self.hi - b.lo).next_up(),
        }
    }
    fn mul(self, b: Self) -> Self {
        let p = [
            self.lo * b.lo,
            self.lo * b.hi,
            self.hi * b.lo,
            self.hi * b.hi,
        ];
        Self {
            lo: p.into_iter().fold(f64::INFINITY, f64::min).next_down(),
            hi: p.into_iter().fold(f64::NEG_INFINITY, f64::max).next_up(),
        }
    }
    fn div(self, b: Self) -> Result<Self, String> {
        if b.lo <= 0. && b.hi >= 0. {
            return Err("连续来源行交点分母区间含零".into());
        }
        Ok(self.mul(Self {
            lo: (1. / b.hi).next_down(),
            hi: (1. / b.lo).next_up(),
        }))
    }
}
#[derive(Clone, Copy)]
struct RowCross {
    range: Interval,
    a: Point,
    b: Point,
    ring: usize,
}
fn verify_pixels(
    field: &[f64],
    w: usize,
    h: usize,
    rings: &[Vec<Point>],
    parents: &[Option<usize>],
    work: &mut Work,
) -> Result<String, String> {
    // MS每条段只跨一个采样单元；按半开y规则投影到原像素中心行，绝不O(pixels*rings)。
    let mut rows = vec![Vec::<RowCross>::new(); h];
    for (id, ring) in rings.iter().enumerate() {
        for s in ring.windows(2) {
            work.tick()?;
            let (a, b) = (s[0], s[1]);
            if a.y == b.y {
                continue;
            }
            let start = (a.y.min(b.y) - 0.5).ceil().max(0.) as usize;
            let end = (a.y.max(b.y) - 0.5).ceil().min(h as f64) as usize;
            for (y, row) in rows.iter_mut().enumerate().take(end).skip(start) {
                work.tick()?;
                let q = y as f64 + 0.5;
                if (a.y > q) != (b.y > q) {
                    let n = Interval::exact;
                    let range = n(a.x).add(
                        n(q).sub(n(a.y))
                            .mul(n(b.x).sub(n(a.x)))
                            .div(n(b.y).sub(n(a.y)))?,
                    );
                    row.push(RowCross {
                        range,
                        a,
                        b,
                        ring: id,
                    });
                }
            }
        }
    }
    let mut hash = Sha256::new();
    let mut active = vec![false; rings.len()];
    for (y, row) in rows.iter_mut().enumerate() {
        work.tick()?;
        row.sort_by(|a, b| a.range.lo.total_cmp(&b.range.lo));
        if row.len() % 2 != 0 {
            return Err("连续来源像素行非偶数交叉".into());
        }
        for pair in row.windows(2) {
            work.tick()?;
            if pair[0].range.hi >= pair[1].range.lo {
                return Err("连续来源行交叉顺序区间不分离".into());
            }
        }
        let mut j = 0;
        let mut stack = Vec::new();
        let toggle =
            |c: RowCross, stack: &mut Vec<usize>, active: &mut [bool]| -> Result<(), String> {
                if active[c.ring] {
                    if stack.pop() != Some(c.ring) {
                        return Err("连续来源逐face离开顺序与父子孔洞不一致".into());
                    }
                } else {
                    if parents[c.ring] != stack.last().copied() {
                        return Err("连续来源逐face进入顺序与父子孔洞不一致".into());
                    }
                    stack.push(c.ring);
                }
                active[c.ring] = !active[c.ring];
                Ok(())
            };
        for x in 0..w {
            work.tick()?;
            let q = x as f64 + 0.5;
            while j < row.len() {
                let c = row[j];
                let side = inkvec_core::predicates::orient2d(
                    inkvec_core::Point::new(c.a.x, c.a.y),
                    inkvec_core::Point::new(c.b.x, c.b.y),
                    inkvec_core::Point::new(q, y as f64 + 0.5),
                );
                if side == 0. {
                    return Err("连续来源边界通过原像素中心".into());
                }
                let left = (side < 0.) == (c.b.y > c.a.y);
                if !left {
                    break;
                }
                work.tick()?;
                toggle(c, &mut stack, &mut active)?;
                j += 1;
            }
            let inside = stack.len() % 2 == 1;
            if inside != (field[y * w + x] > 0.5) {
                return Err("连续来源逐face材质未保持每个原像素中心阈值类别".into());
            }
            hash.update([u8::from(inside)]);
        }
        for &c in &row[j..] {
            work.tick()?;
            toggle(c, &mut stack, &mut active)?;
        }
        if !stack.is_empty() {
            return Err("连续来源逐face像素行未闭合".into());
        }
    }
    Ok(format!("{:x}", hash.finalize()))
}
pub(crate) fn extract_with_work(
    field: &[f64],
    w: usize,
    h: usize,
    work: &mut Work,
) -> Result<Geometry, String> {
    extract_with_pairing(field, w, h, work, None)
}
pub(crate) fn extract_with_pairing(
    field: &[f64],
    w: usize,
    h: usize,
    work: &mut Work,
    pairing: Option<&BTreeMap<(usize, usize), bool>>,
) -> Result<Geometry, String> {
    if w < 5
        || h < 5
        || w > 16384
        || h > 16384
        || w.saturating_mul(h) > 8_000_000
        || field.len() != w * h
    {
        return Err("连续来源尺寸或8M预算不合法".into());
    }
    for (y, row) in field.chunks_exact(w).enumerate() {
        for (x, &v) in row.iter().enumerate() {
            work.tick()?;
            if !v.is_finite() || !(0. ..=1.).contains(&v) {
                return Err("连续来源标量非有限或越界".into());
            }
            if v == 0.5 {
                return Err("连续来源阈值恰等于采样值，拒绝零宽歧义".into());
            }
            if (x == 0 || y == 0 || x + 1 == w || y + 1 == h) && v > 0.5 {
                return Err("连续来源画框不是同一背景".into());
            }
        }
    }
    let mut g = Graph {
        ids: BTreeMap::new(),
        coordinates: BTreeMap::new(),
        points: vec![],
        neighbors: vec![],
        segments: 0,
    };
    let mut saddle = 0;
    for y in 0..h - 1 {
        for x in 0..w - 1 {
            work.tick()?;
            let values = [
                field[y * w + x],
                field[y * w + x + 1],
                field[(y + 1) * w + x + 1],
                field[(y + 1) * w + x],
            ];
            let keys = [
                GridEdge { axis: 0, x, y },
                GridEdge {
                    axis: 1,
                    x: x + 1,
                    y,
                },
                GridEdge {
                    axis: 0,
                    x,
                    y: y + 1,
                },
                GridEdge { axis: 1, x, y },
            ];
            let mut crossings = [None; 4];
            let mut count = 0;
            for i in 0..4 {
                if (values[i] > 0.5) != (values[(i + 1) % 4] > 0.5) {
                    crossings[i] = Some(g.crossing(keys[i], field, w, work)?);
                    count += 1;
                }
            }
            if count == 2 {
                let p = crossings.into_iter().flatten().collect::<Vec<_>>();
                g.connect(p[0], p[1], work)?;
            } else if count == 4 {
                saddle += 1;
                // ContourPy linear quad virtual center，固定SW+SE+NW+NE加法顺序。
                let n = Interval::exact;
                let middle = n(values[3])
                    .add(n(values[2]))
                    .add(n(values[0]))
                    .add(n(values[1]))
                    .mul(n(0.25));
                if middle.lo <= 0.5 && middle.hi >= 0.5 {
                    return Err("连续来源鞍单元中心区间含阈值，拓扑歧义".into());
                }
                let baseline_high = middle.lo > 0.5;
                let high = pairing
                    .and_then(|p| p.get(&(x, y)).copied())
                    .unwrap_or(baseline_high);
                for i in 0..4 {
                    if (values[i] > 0.5) != high {
                        g.connect(crossings[(i + 3) % 4].unwrap(), crossings[i].unwrap(), work)?;
                    }
                }
            } else if count != 0 {
                return Err("连续来源单元交点数不是0/2/4".into());
            }
        }
    }
    if g.neighbors.iter().any(|v| v.iter().any(Option::is_none)) {
        return Err("连续来源有未闭合端点".into());
    }
    let mut visited = vec![false; g.points.len()];
    let mut rings = vec![];
    for start in 0..g.points.len() {
        work.tick()?;
        if visited[start] {
            continue;
        }
        if rings.len() >= 19_999 {
            return Err("连续来源环/区域数超过20k预算".into());
        }
        let mut ring = vec![];
        let (mut previous, mut current) = (usize::MAX, start);
        loop {
            work.tick()?;
            if ring.len() >= 99_999 {
                return Err("连续来源单环超过100k点".into());
            }
            if visited[current] {
                if current != start {
                    return Err("连续来源回路重复接点".into());
                }
                break;
            }
            visited[current] = true;
            ring.push(g.points[current]);
            let n = g.neighbors[current];
            let next = if n[0] != Some(previous) {
                n[0].unwrap()
            } else {
                n[1].unwrap()
            };
            previous = current;
            current = next;
        }
        if ring.len() < 3 {
            return Err("连续来源退化闭环".into());
        }
        ring.push(ring[0]);
        let a = area(&ring, work)?;
        if !a.is_finite() || a.abs() <= 1e-8 {
            return Err("连续来源环面积未过原非零门".into());
        }
        if a < 0. {
            ring.reverse();
        }
        rings.push(ring);
    }
    let boxes = rings
        .iter()
        .map(|r| bounds(r, work))
        .collect::<Result<Vec<_>, _>>()?;
    let areas = rings
        .iter()
        .map(|r| area(r, work))
        .collect::<Result<Vec<_>, _>>()?;
    let mut parents = vec![None; rings.len()];
    for i in 0..rings.len() {
        let p = rings[i][0];
        let mut best = f64::INFINITY;
        for j in 0..rings.len() {
            work.tick()?;
            if i == j || areas[j] <= areas[i] || areas[j] >= best {
                continue;
            }
            let b = boxes[j];
            if p.x < b[0] || p.x > b[2] || p.y < b[1] || p.y > b[3] {
                continue;
            }
            if contains(&rings[j], p, work)? {
                parents[i] = Some(j);
                best = areas[j];
            }
        }
    }
    let pixel_class_sha256 = verify_pixels(field, w, h, &rings, &parents, work)?;
    Ok(Geometry {
        loops: rings,
        parents,
        saddle_quads: saddle,
        pixel_class_sha256,
    })
}
#[cfg(test)]
#[path = "continuous_source_tests.rs"]
mod tests;

pub(crate) fn saddle_candidates(
    field: &[f64],
    w: usize,
    h: usize,
    work: &mut Work,
) -> Result<Vec<([usize; 2], bool)>, String> {
    if w < 5
        || h < 5
        || w > 16384
        || h > 16384
        || w.saturating_mul(h) > 8_000_000
        || field.len() != w * h
    {
        return Err("来源6 field尺寸预算".into());
    }
    let mut out = Vec::new();
    for y in 0..h - 1 {
        for x in 0..w - 1 {
            work.tick()?;
            let v = [
                field[y * w + x],
                field[y * w + x + 1],
                field[(y + 1) * w + x + 1],
                field[(y + 1) * w + x],
            ];
            if (0..4).all(|k| (v[k] > 0.5) != (v[(k + 1) % 4] > 0.5)) {
                if out.len() >= 250_000 {
                    return Err("来源6 saddle预算".into());
                }
                let n = Interval::exact;
                let c = n(v[3]).add(n(v[2])).add(n(v[0])).add(n(v[1])).mul(n(0.25));
                if c.lo <= 0.5 && c.hi >= 0.5 {
                    return Err("来源6原baseline鞍均值含阈值".into());
                }
                out.push(([x, y], c.lo > 0.5));
            }
        }
    }
    Ok(out)
}

pub(crate) fn canonical_segments_hash(
    field: &[f64],
    w: usize,
    h: usize,
    pairing: Option<&BTreeMap<(usize, usize), bool>>,
    work: &mut Work,
) -> Result<String, String> {
    let candidates = saddle_candidates(field, w, h, work)?;
    let baseline: BTreeMap<_, _> = candidates
        .into_iter()
        .map(|(c, b)| ((c[0], c[1]), b))
        .collect();
    let mut g = Graph {
        ids: BTreeMap::new(),
        coordinates: BTreeMap::new(),
        points: vec![],
        neighbors: vec![],
        segments: 0,
    };
    let mut hash = Sha256::new();
    hash.update(b"canonical-ms-grid-segments-v1");
    for y in 0..h - 1 {
        for x in 0..w - 1 {
            work.tick()?;
            let values = [
                field[y * w + x],
                field[y * w + x + 1],
                field[(y + 1) * w + x + 1],
                field[(y + 1) * w + x],
            ];
            let keys = [
                GridEdge { axis: 0, x, y },
                GridEdge {
                    axis: 1,
                    x: x + 1,
                    y,
                },
                GridEdge {
                    axis: 0,
                    x,
                    y: y + 1,
                },
                GridEdge { axis: 1, x, y },
            ];
            let cross = (0..4)
                .filter(|k| (values[*k] > 0.5) != (values[(*k + 1) % 4] > 0.5))
                .collect::<Vec<_>>();
            let mut pairs = vec![];
            if cross.len() == 2 {
                pairs.push((cross[0], cross[1]));
            } else if cross.len() == 4 {
                let high = pairing
                    .and_then(|p| p.get(&(x, y)))
                    .copied()
                    .unwrap_or(baseline[&(x, y)]);
                for k in 0..4 {
                    if (values[k] > 0.5) != high {
                        pairs.push(((k + 3) % 4, k));
                    }
                }
            }
            for (a, b) in pairs {
                work.tick()?;
                hash.update((x as u64).to_le_bytes());
                hash.update((y as u64).to_le_bytes());
                let mut kk = [keys[a], keys[b]];
                kk.sort();
                for key in kk {
                    let id = g.crossing(key, field, w, work)?;
                    let p = g.points[id];
                    hash.update([key.axis]);
                    hash.update((key.x as u64).to_le_bytes());
                    hash.update((key.y as u64).to_le_bytes());
                    hash.update(p.x.to_bits().to_le_bytes());
                    hash.update(p.y.to_bits().to_le_bytes());
                }
            }
        }
    }
    work.tick()?;
    Ok(format!("{:x}", hash.finalize()))
}
