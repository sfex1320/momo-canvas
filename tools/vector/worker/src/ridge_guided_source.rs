//! 来源6是新的条件结构来源：只在既有4-cross quad更换配对，不创建交点或桥线。
use crate::continuous_source::{self, Work};
use crate::{
    Point, Region,
    document::{Document, Options},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
pub(crate) const RECIPE: &str = "native-two-material-ridge-guided-ms-v2";
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Protection {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
impl Protection {
    fn valid(&self, w: usize, h: usize) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.is_finite())
            && self.x >= 0.
            && self.y >= 0.
            && self.width > 0.
            && self.height > 0.
            && self.x + self.width <= w as f64
            && self.y + self.height <= h as f64
    }
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Saddle {
    pub cell: [usize; 2],
    pub baseline_high: bool,
    pub guided_high: bool,
    pub reason: String,
    pub ridge_edges: Vec<usize>,
    pub ridge_path: Vec<usize>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RidgeGuidedSource {
    pub version: u8,
    pub recipe: String,
    pub coordinate_version: u8,
    pub width: usize,
    pub height: usize,
    pub threshold: f64,
    pub material_rgb: [[f64; 3]; 2],
    pub background_ink: usize,
    pub foreground_ink: usize,
    pub bright_target_high: bool,
    pub source_sha256: String,
    pub scalar_f64_sha256: String,
    pub guide_graph_sha256: String,
    pub baseline_original_segments_sha256: String,
    pub geometry_sha256: String,
    pub pixel_class_sha256: String,
    pub candidate_count: usize,
    pub saddles: Vec<Saddle>,
    pub protected_regions: Vec<Protection>,
    pub ring_count: usize,
    pub boundary_segments: usize,
}
fn hash_ok(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
impl RidgeGuidedSource {
    fn finite(&self, w: usize, h: usize) -> bool {
        self.version == 2
            && self.recipe == RECIPE
            && self.coordinate_version == 1
            && self.width == w
            && self.height == h
            && w >= 5
            && h >= 5
            && w <= 16384
            && h <= 16384
            && w.saturating_mul(h) <= 8_000_000
            && self.threshold == 0.5
            && self.background_ink < 2
            && self.foreground_ink == 1 - self.background_ink
            && self
                .material_rgb
                .iter()
                .flatten()
                .all(|v| v.is_finite() && (0. ..=1.).contains(v))
            && self.candidate_count == self.saddles.len()
            && self.saddles.len() <= 4096
            && self.protected_regions.len() <= 256
            && self.ring_count < 20_000
            && (4..=250_000).contains(&self.boundary_segments)
            && [
                &self.source_sha256,
                &self.scalar_f64_sha256,
                &self.guide_graph_sha256,
                &self.baseline_original_segments_sha256,
                &self.geometry_sha256,
                &self.pixel_class_sha256,
            ]
            .into_iter()
            .all(|s| hash_ok(s))
            && self.protected_regions.iter().all(|p| p.valid(w, h))
            && self.saddles.iter().all(|s| {
                s.cell[0].checked_add(1).is_some_and(|x| x < w)
                    && s.cell[1].checked_add(1).is_some_and(|y| y < h)
                    && s.reason.len() <= 64
                    && s.ridge_edges.len() <= 400_000
                    && s.ridge_path.len() <= 400_000
            })
            && self
                .saddles
                .windows(2)
                .all(|s| (s[0].cell[1], s[0].cell[0]) < (s[1].cell[1], s[1].cell[0]))
    }
}
#[derive(Clone, Debug)]
pub(crate) struct GuidePoint {
    pub id: usize,
    pub point: Point,
    pub normal: [f64; 2],
}
fn clip(a: Point, b: Point, x: usize, y: usize) -> Option<(f64, f64, Point, Point)> {
    let lo = [x as f64, y as f64];
    let hi = [lo[0] + 1., lo[1] + 1.];
    let aa = [a.x, a.y];
    let bb = [b.x, b.y];
    let (mut u, mut v) = (0_f64, 1_f64);
    for k in 0..2 {
        let d = bb[k] - aa[k];
        if d == 0. {
            if aa[k] < lo[k] || aa[k] > hi[k] {
                return None;
            }
        } else {
            let p = (lo[k] - aa[k]) / d;
            let q = (hi[k] - aa[k]) / d;
            u = u.max(p.min(q));
            v = v.min(p.max(q));
        }
    }
    if u >= v {
        return None;
    }
    let at = |t: f64| Point {
        x: a.x + t * (b.x - a.x),
        y: a.y + t * (b.y - a.y),
    };
    let m = at((u + v) * 0.5);
    if !(lo[0] < m.x && m.x < hi[0] && lo[1] < m.y && m.y < hi[1]) {
        return None;
    }
    Some((u, v, at(u), at(v)))
}
#[derive(Clone, Copy, Eq, PartialEq, Ord, PartialOrd)]
struct Key(u8, usize, u8);
fn boundary(p: Point, x: usize, y: usize) -> bool {
    !((x as f64) < p.x && p.x < x as f64 + 1. && (y as f64) < p.y && p.y < y as f64 + 1.)
}
fn corner(p: Point, x: usize, y: usize) -> bool {
    (p.x == x as f64 || p.x == x as f64 + 1.) && (p.y == y as f64 || p.y == y as f64 + 1.)
}
fn dot(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
pub(crate) fn decisions(
    field: &[f64],
    w: usize,
    h: usize,
    candidates: &[([usize; 2], bool)],
    points: &[GuidePoint],
    edges: &[[usize; 2]],
    protections: &[Protection],
    bright_high: bool,
    work: &mut Work,
) -> Result<Vec<Saddle>, String> {
    if w < 5
        || h < 5
        || w > 16384
        || h > 16384
        || w.saturating_mul(h) > 8_000_000
        || field.len() != w * h
    {
        return Err("来源6 field header".into());
    }
    for &(cell, _) in candidates {
        work.tick()?;
        if cell[0].checked_add(1).is_none_or(|v| v >= w)
            || cell[1].checked_add(1).is_none_or(|v| v >= h)
        {
            return Err("来源6 candidate index".into());
        }
    }
    for p in protections {
        work.tick()?;
        if !p.valid(w, h) {
            return Err("来源6 protection header".into());
        }
    }
    if points.len() > 100_000
        || edges.len() > 400_000
        || candidates.len() > 4096
        || protections.len() > 256
    {
        return Err("来源6 guide/header预算".into());
    }
    let mut indexed: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    let mut seen = BTreeSet::new();
    let mut point_ids = BTreeSet::new();
    for p in points {
        work.tick()?;
        if p.point.x < -0.5
            || p.point.y < -0.5
            || p.point.x > w as f64 - 0.5
            || p.point.y > h as f64 - 0.5
            || !point_ids.insert(p.id)
            || ![p.point.x, p.point.y, p.normal[0], p.normal[1]]
                .into_iter()
                .all(f64::is_finite)
            || (p.normal[0].hypot(p.normal[1]) - 1.).abs() > 32. * f64::EPSILON
        {
            return Err("来源6原guide点身份/法向无效".into());
        }
    }
    for (eid, e) in edges.iter().enumerate() {
        work.tick()?;
        if e[0] >= points.len()
            || e[1] >= points.len()
            || e[0] == e[1]
            || !seen.insert((e[0].min(e[1]), e[0].max(e[1])))
        {
            return Err("来源6原guide边索引/重复".into());
        }
        let a = points[e[0]].point;
        let b = points[e[1]].point;
        if a == b {
            return Err("来源6零guide边".into());
        }
        let x0 = (a.x.min(b.x) - 1.).ceil().max(0.) as usize;
        let x1 = a.x.max(b.x).floor().min((w - 2) as f64) as usize;
        let y0 = (a.y.min(b.y) - 1.).ceil().max(0.) as usize;
        let y1 = a.y.max(b.y).floor().min((h - 2) as f64) as usize;
        if x0 <= x1 && y0 <= y1 {
            for y in y0..=y1 {
                for x in x0..=x1 {
                    work.tick()?;
                    if clip(a, b, x, y).is_some() {
                        indexed.entry((x, y)).or_default().push(eid);
                    }
                }
            }
        }
    }
    let mut result = Vec::with_capacity(candidates.len());
    for &(cell, base) in candidates {
        work.tick()?;
        let [x, y] = cell;
        let ids = indexed.get(&(x, y)).cloned().unwrap_or_default();
        let mut record = Saddle {
            cell,
            baseline_high: base,
            guided_high: base,
            reason: "NO_GUIDE".into(),
            ridge_edges: ids.clone(),
            ridge_path: vec![],
        };
        let mut protected = false;
        for p in protections {
            work.tick()?;
            if x as f64 + 1.5 >= p.x
                && x as f64 + 0.5 <= p.x + p.width
                && y as f64 + 1.5 >= p.y
                && y as f64 + 0.5 <= p.y + p.height
            {
                protected = true;
                break;
            }
        }
        if protected {
            record.reason = "PROTECTED".into();
            result.push(record);
            continue;
        }
        if ids.is_empty() {
            result.push(record);
            continue;
        }
        let mut adj: BTreeMap<Key, Vec<(Key, usize)>> = BTreeMap::new();
        let mut positions = BTreeMap::new();
        let mut reason = None;
        for &eid in &ids {
            work.tick()?;
            let [a, b] = edges[eid];
            let (u, v, pa, pb) =
                clip(points[a].point, points[b].point, x, y).ok_or("来源6 guide index不一致")?;
            if corner(pa, x, y) || corner(pb, x, y) {
                reason = Some("POINT_TOUCH");
                break;
            }
            let keys = [
                if u == 0. {
                    Key(0, points[a].id, 0)
                } else {
                    Key(1, eid, 0)
                },
                if v == 1. {
                    Key(0, points[b].id, 0)
                } else {
                    Key(1, eid, 1)
                },
            ];
            for (k, p) in keys.into_iter().zip([pa, pb]) {
                positions.insert(k, p);
            }
            adj.entry(keys[0]).or_default().push((keys[1], eid));
            adj.entry(keys[1]).or_default().push((keys[0], eid));
        }
        if let Some(s) = reason {
            record.reason = s.into();
            result.push(record);
            continue;
        }
        if adj.values().any(|v| v.len() > 2) {
            record.reason = "BRANCH".into();
            result.push(record);
            continue;
        }
        let ends = adj
            .iter()
            .filter_map(|(k, v)| (v.len() == 1).then_some(*k))
            .collect::<Vec<_>>();
        if ends.len() != 2 {
            record.reason = if ends.len() > 2 {
                "COMPETING"
            } else {
                "CYCLE_OR_NOT_THROUGH"
            }
            .into();
            result.push(record);
            continue;
        }
        if ends.iter().any(|k| !boundary(positions[k], x, y))
            || adj
                .iter()
                .any(|(k, v)| boundary(positions[k], x, y) && v.len() != 1)
        {
            record.reason = "BOUNDARY_OR_NOT_THROUGH".into();
            result.push(record);
            continue;
        }
        let mut current = ends[0];
        let mut previous = usize::MAX;
        let mut visited = BTreeSet::new();
        loop {
            work.tick()?;
            let choices = adj[&current]
                .iter()
                .filter(|(_, e)| *e != previous)
                .copied()
                .collect::<Vec<_>>();
            if choices.is_empty() {
                break;
            }
            if choices.len() != 1 || !visited.insert(choices[0].1) {
                reason = Some("COMPETING_OR_CYCLE");
                break;
            }
            record.ridge_path.push(choices[0].1);
            previous = choices[0].1;
            current = choices[0].0;
        }
        if reason.is_some() || visited.len() != ids.len() || !ends.contains(&current) {
            record.reason = "COMPETING_OR_CYCLE".into();
            result.push(record);
            continue;
        }
        let values = [
            field[y * w + x],
            field[y * w + x + 1],
            field[(y + 1) * w + x + 1],
            field[(y + 1) * w + x],
        ];
        let corners = [[0., 0.], [1., 0.], [1., 1.], [0., 1.]];
        let high = (0..4)
            .filter(|k| (values[*k] > 0.5) == bright_high)
            .collect::<Vec<_>>();
        if high.len() != 2 {
            return Err("来源6非鞍候选".into());
        }
        let root2 = 2_f64.sqrt();
        let diag = [
            (corners[high[1]][0] - corners[high[0]][0]) / root2,
            (corners[high[1]][1] - corners[high[0]][1]) / root2,
        ];
        let align = 0.5_f64.sqrt();
        let a = positions[&ends[0]];
        let b = positions[&current];
        let d = [b.x - a.x, b.y - a.y];
        let len = d[0].hypot(d[1]);
        let mut good = len > 0. && dot([d[0] / len, d[1] / len], diag).abs() >= align;
        for &eid in &record.ridge_path {
            work.tick()?;
            let a = &points[edges[eid][0]];
            let b = &points[edges[eid][1]];
            let d = [b.point.x - a.point.x, b.point.y - a.point.y];
            let len = d[0].hypot(d[1]);
            let d = [d[0] / len, d[1] / len];
            good &= dot(d, diag).abs() >= align
                && dot(a.normal, b.normal).abs() >= align
                && dot([-a.normal[1], a.normal[0]], d).abs() >= align
                && dot([-b.normal[1], b.normal[0]], d).abs() >= align;
        }
        if good {
            record.reason = "CONDITIONAL_BRIGHT_CONNECT".into();
            record.guided_high = bright_high
        } else {
            record.reason = "DIRECTION_OR_NORMAL_INCONSISTENT".into()
        }
        result.push(record);
    }
    work.tick()?;
    Ok(result)
}
pub(crate) fn graph_hash(doc: &Document) -> Result<String, String> {
    let old = continuous_source::graph_hash(doc)?;
    let mut h = Sha256::new();
    h.update(RECIPE);
    h.update(old);
    Ok(format!("{:x}", h.finalize()))
}
pub(crate) fn validate_bound(doc: &Document, marker: &RidgeGuidedSource) -> Result<(), String> {
    if !marker.finite(doc.width, doc.height)
        || doc.source_hash.as_deref() != Some(marker.source_sha256.as_str())
        || marker.ring_count + 1 != doc.faces.len()
        || doc.edges.len() != doc.faces.len()
        || doc
            .edges
            .iter()
            .map(|e| e.source_points.len().saturating_sub(1))
            .fold(0usize, usize::saturating_add)
            != marker.boundary_segments
        || graph_hash(doc)? != marker.geometry_sha256
    {
        return Err("来源6独立marker/几何绑定不一致".into());
    }
    Ok(())
}
pub(crate) fn finish_local(
    base: &Document,
    mut next: Document,
    options: &Options,
) -> Result<Document, String> {
    crate::optional_budget::check()?;
    crate::document::validate(base)?;
    crate::document::validate(&next)?;
    if base.generation.checked_add(1) != Some(next.generation) {
        return Err("来源6局部版本身份改变".into());
    }
    // 面积API核验同代图；只暂换私有候选generation，任何Err直接丢弃候选。
    let generation = next.generation;
    next.generation = base.generation;
    let witnesses = crate::ring_area_rollback::changed_ring_witnesses(base, &next)?;
    next.generation = generation;
    if !witnesses.is_empty() {
        // 仅typed面积见证允许撤回；恢复本轮全部Fit，保留旧fallback历史。
        for (edge, original) in next.edges.iter_mut().zip(&base.edges) {
            crate::optional_budget::check()?;
            edge.fit = original.fit.clone();
        }
        next.fallback_edges.clone_from(&base.fallback_edges);
        eprintln!("局部候选未采用，保留已有路径：原逐环面积/方向门拒绝");
    }
    continuous_source::local_detail_guard(base, &next, options)?;
    crate::document::validate(&next)?;
    crate::optional_budget::check()?;
    Ok(next)
}

struct Canonical<'a> {
    hash: Sha256,
    work: &'a mut Work,
}
impl Canonical<'_> {
    fn u(&mut self, v: usize) -> Result<(), String> {
        self.work.tick()?;
        self.hash.update((v as u64).to_le_bytes());
        Ok(())
    }
    fn b(&mut self, v: bool) -> Result<(), String> {
        self.work.tick()?;
        self.hash.update([u8::from(v)]);
        Ok(())
    }
    fn f(&mut self, v: f64) -> Result<(), String> {
        if !v.is_finite() {
            return Err("来源6 guide非有限".into());
        }
        self.work.tick()?;
        self.hash.update(v.to_bits().to_le_bytes());
        Ok(())
    }
    fn text(&mut self, v: &str) -> Result<(), String> {
        if v.len() > 4096 {
            return Err("来源6 proof字符串超限".into());
        }
        self.u(v.len())?;
        for chunk in v.as_bytes().chunks(64) {
            self.work.tick()?;
            self.hash.update(chunk);
        }
        Ok(())
    }
    fn ids(&mut self, v: &[usize]) -> Result<(), String> {
        if v.len() > 400_000 {
            return Err("来源6 guide引用超限".into());
        }
        self.u(v.len())?;
        for &id in v {
            self.u(id)?;
        }
        Ok(())
    }
    fn edges(&mut self, v: &[[usize; 2]]) -> Result<(), String> {
        self.u(v.len())?;
        for e in v {
            self.u(e[0])?;
            self.u(e[1])?;
        }
        Ok(())
    }
    fn paths(&mut self, v: &[Vec<usize>]) -> Result<(), String> {
        self.u(v.len())?;
        for p in v {
            self.ids(p)?;
        }
        Ok(())
    }
}
pub(crate) fn guide_hash(
    batch: &crate::native_ridge::Batch,
    work: &mut Work,
) -> Result<String, String> {
    if batch.raw.len() > 100_000 || batch.windows.len() > 256 || batch.guide_edges.len() > 400_000 {
        return Err("来源6 native batch header".into());
    }
    let mut c = Canonical {
        hash: Sha256::new(),
        work,
    };
    c.text(batch.version)?;
    c.u(batch.raw.len())?;
    for r in &batch.raw {
        c.u(r.id)?;
        for v in r.cell {
            c.u(v)?;
        }
        c.b(r.point.is_some())?;
        if let Some(p) = r.point {
            for v in p {
                c.f(v)?;
            }
        }
        for v in r.normal {
            c.f(v)?;
        }
        c.f(r.strength)?;
        for v in r.taylor {
            c.f(v)?;
        }
        c.b(r.root.is_some())?;
        if let Some(p) = &r.root {
            c.u(p.version as usize)?;
            c.text(p.recipe)?;
            c.b(p.unique_piecewise.is_some())?;
            if let Some(u) = &p.unique_piecewise {
                for sign in [u.root_bearing_half, u.root_free_half] {
                    c.work.tick()?;
                    c.hash.update(sign.to_le_bytes());
                }
                c.text(&u.junction_value)?;
                for sign in u.root_free.interval {
                    c.work.tick()?;
                    c.hash.update(sign.to_le_bytes());
                }
                c.work.tick()?;
                c.hash.update(u.root_free.expected_sign.to_le_bytes());
                for value in &u.root_free.endpoint_values {
                    c.text(value)?;
                }
                c.b(u.root_free.vertex.is_some())?;
                if let Some(vertex) = &u.root_free.vertex {
                    c.text(&vertex.position)?;
                    c.text(&vertex.value)?;
                    c.text(vertex.kind)?;
                }
                for slope in &u.bearing_slope_endpoints {
                    c.text(slope)?;
                }
            }
            c.b(p.supported)?;
            c.text(p.status)?;
            for row in &p.coefficients {
                for s in row {
                    c.text(s)?;
                }
            }
            c.b(p.strict_monotone)?;
            for v in p.signs {
                c.u((i16::from(v) + 1) as usize)?;
            }
            c.b(p.interval.is_some())?;
            if let Some(v) = &p.interval {
                for s in v {
                    c.text(s)?;
                }
            }
            c.b(p.world_box.is_some())?;
            if let Some(v) = &p.world_box {
                for row in v {
                    for s in row {
                        c.text(s)?;
                    }
                }
            }
            c.b(p.owner.is_some())?;
            if let Some(v) = p.owner {
                for x in v {
                    c.work.tick()?;
                    c.hash.update(x.to_le_bytes());
                }
            }
            for v in [p.offset, p.error_upper] {
                c.b(v.is_some())?;
                if let Some(v) = v {
                    for x in v {
                        c.f(x)?;
                    }
                }
            }
            c.b(p.directed.is_some())?;
            if let Some(v) = p.directed {
                for b in v {
                    c.b(b)?;
                }
            }
            c.u(p.iterations)?;
            c.u(p.maxbits as usize)?;
            c.u(p.operations as usize)?;
        }
    }
    c.u(batch.windows.len())?;
    for w in &batch.windows {
        for r in [w.core, w.window] {
            for x in r {
                c.u(x)?;
            }
        }
        c.ids(&w.raw_ids)?;
        for p in [
            &w.paths,
            &w.short_pieces,
            &w.unknown_original_paths,
            &w.prior_paths,
        ] {
            c.paths(p)?;
        }
        for e in [&w.edges, &w.guide_edges, &w.boundary_edges, &w.prior_edges] {
            c.edges(e)?;
        }
        c.u(w.consumption.len())?;
        for v in &w.consumption {
            c.u(v.at)?;
            c.ids(&v.eligible)?;
            c.u(v.chosen)?;
        }
        c.u(w.unknown_contacts.len())?;
        for v in &w.unknown_contacts {
            for x in v.points {
                c.u(x)?;
            }
            for x in v.paths {
                c.u(x)?;
            }
            for x in v.positions {
                c.u(x)?;
            }
            for b in v.endpoint_roles {
                c.b(b)?;
            }
            c.f(v.absolute_normal_dot)?;
        }
    }
    c.edges(&batch.guide_edges)?;
    for v in [
        batch.stats.scanned_cells,
        batch.stats.taylor_points,
        batch.stats.certified_points,
        batch.stats.unsupported_roots,
        batch.stats.unknown_successor_sides,
    ] {
        c.u(v)?;
    }
    c.text(batch.stats.closed_inference)?;
    c.work.tick()?;
    Ok(format!("{:x}", c.hash.finalize()))
}
struct Parent<'a>(&'a mut Work);
impl crate::native_ridge::gaussian::Work for Parent<'_> {
    fn charge(&mut self, units: u64) -> Result<(), crate::native_ridge::gaussian::Error> {
        crate::optional_budget::check().map_err(|_| {
            crate::native_ridge::gaussian::Error::Resource("parent cancel/deadline")
        })?;
        self.0.used = self
            .0
            .used
            .checked_add(
                usize::try_from(units)
                    .map_err(|_| crate::native_ridge::gaussian::Error::Resource("units"))?,
            )
            .ok_or(crate::native_ridge::gaussian::Error::Resource(
                "parent overflow",
            ))?;
        if self.0.used > self.0.limit {
            return Err(crate::native_ridge::gaussian::Error::Resource("parent64M"));
        }
        Ok(())
    }
}
pub(crate) enum CreateError {
    Unsupported(String),
    Fatal(String),
}
pub(crate) fn create(bytes: &[u8], options: &Options) -> Result<Document, CreateError> {
    if bytes.len() < 29
        || &bytes[..8] != b"\x89PNG\r\n\x1a\n"
        || bytes[24] != 8
        || ![2, 6].contains(&bytes[25])
    {
        return Err(CreateError::Unsupported(
            "来源6只接8bit RGB/RGBA PNG".into(),
        ));
    }
    create_inner(bytes, options).map_err(CreateError::Fatal)
}
fn create_inner(bytes: &[u8], options: &Options) -> Result<Document, String> {
    let _scope = crate::optional_budget::Scope::new(std::time::Duration::from_secs(90));
    if bytes.len() < 29
        || &bytes[..8] != b"\x89PNG\r\n\x1a\n"
        || bytes[24] != 8
        || ![2, 6].contains(&bytes[25])
    {
        return Err("来源6只接8bit RGB/RGBA PNG".into());
    }
    let mut work = Work {
        used: 0,
        limit: 64_000_000,
    };
    let p = continuous_source::prepare_material_field(bytes, options, true, &mut work)?;
    let mut protections = Vec::new();
    if options.protected_regions.len() > 256 {
        return Err("来源6保护框预算".into());
    }
    for r in &options.protected_regions {
        work.tick()?;
        let protection = Protection {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        };
        if !protection.valid(p.w, p.h) {
            return Err("来源6保护参数".into());
        }
        protections.push(Protection {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        });
    }
    protections.sort_by_key(|r| {
        [
            r.x.to_bits(),
            r.y.to_bits(),
            r.width.to_bits(),
            r.height.to_bits(),
        ]
    });
    protections.dedup();
    let candidates = continuous_source::saddle_candidates(&p.field, p.w, p.h, &mut work)?;
    if candidates.len() > 4096 {
        return Err("来源6全部saddle超过4096 target预算；不截断".into());
    }
    let mut scalar = Sha256::new();
    for v in &p.field {
        work.tick()?;
        scalar.update(v.to_bits().to_le_bytes());
    }
    let scalar_f64_sha256 = format!("{:x}", scalar.finalize());
    let mut gray = Vec::with_capacity(p.w * p.h);
    for pixel in p.rgba.data.chunks_exact(4) {
        work.tick()?;
        let mut sum = 0_u16;
        for &v in &pixel[..3] {
            let byte = (f64::from(v) * 255.).round() as u8;
            if ((f32::from(byte)) / 255.).to_bits() != v.to_bits() {
                return Err("来源6解码非原8bit分量".into());
            }
            sum += u16::from(byte);
        }
        gray.push(f64::from(sum) / 3. / 255.);
    }
    let means = p.materials.map(|v| (v[0] + v[1] + v[2]) / 3.);
    if means[0] == means[1] {
        return Err("来源6亮材质类别退化".into());
    }
    let bright_target_high = means[1 - p.bg] > means[p.bg];
    let targets = candidates.iter().map(|(p, _)| *p).collect::<Vec<_>>();
    let batch = crate::native_ridge::produce(&gray, p.w, p.h, &targets, &mut Parent(&mut work))
        .map_err(|e| format!("来源6原生proposal整批拒绝：{e:?}"))?;
    let guide_graph_sha256 = guide_hash(&batch, &mut work)?;
    let mut points = Vec::new();
    let mut indices = BTreeMap::new();
    let mut edges = Vec::new();
    for e in &batch.guide_edges {
        work.tick()?;
        let mut pair = [0; 2];
        for k in 0..2 {
            let raw = batch.raw.get(e[k]).ok_or("来源6原guide索引")?;
            let point = raw.point.ok_or("来源6原guide引用unsupported点")?;
            let id = if let Some(&id) = indices.get(&raw.id) {
                id
            } else {
                let id = points.len();
                points.push(GuidePoint {
                    id: raw.id,
                    point: Point {
                        x: point[0],
                        y: point[1],
                    },
                    normal: raw.normal,
                });
                indices.insert(raw.id, id);
                id
            };
            pair[k] = id;
        }
        edges.push(pair);
    }
    let saddles = decisions(
        &p.field,
        p.w,
        p.h,
        &candidates,
        &points,
        &edges,
        &protections,
        bright_target_high,
        &mut work,
    )?;
    let pairing = saddles
        .iter()
        .map(|s| ((s.cell[0], s.cell[1]), s.guided_high))
        .collect::<BTreeMap<_, _>>();
    let baseline_original_segments_sha256 =
        continuous_source::canonical_segments_hash(&p.field, p.w, p.h, None, &mut work)?;
    let geometry =
        continuous_source::extract_with_pairing(&p.field, p.w, p.h, &mut work, Some(&pairing))?;
    let pixel_class_sha256 = geometry.pixel_class_sha256.clone();
    let mut doc = continuous_source::build_unsealed(
        geometry,
        p.materials,
        p.bg,
        p.hash.clone(),
        p.w,
        p.h,
        options,
    )?;
    let marker = RidgeGuidedSource {
        version: 2,
        recipe: RECIPE.into(),
        coordinate_version: 1,
        width: p.w,
        height: p.h,
        threshold: 0.5,
        material_rgb: p.materials,
        background_ink: p.bg,
        foreground_ink: 1 - p.bg,
        bright_target_high,
        source_sha256: p.hash,
        scalar_f64_sha256,
        guide_graph_sha256,
        baseline_original_segments_sha256,
        geometry_sha256: graph_hash(&doc)?,
        pixel_class_sha256,
        candidate_count: candidates.len(),
        saddles,
        protected_regions: protections,
        ring_count: doc.faces.len() - 1,
        boundary_segments: doc.edges.iter().map(|e| e.source_points.len() - 1).sum(),
    };
    let mut profile = crate::flat_logo::FlatProfile::new(2)?;
    profile.version = 6;
    profile.ridge_guided_source = Some(marker);
    doc.flat_profile = Some(profile);
    crate::topology::source_problem(&doc).map_err(|e| e.message)?;
    crate::document::validate(&doc)?;
    work.tick()?;
    Ok(doc)
}
pub(crate) fn verify_source(doc: &Document, bytes: &[u8]) -> Result<(), String> {
    let p = doc.flat_profile.as_ref().ok_or("来源6缺profile")?;
    crate::flat_logo::validate_profile(doc, p)?;
    let marker = p.ridge_guided_source.as_ref().ok_or("来源6缺独立marker")?;
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: marker
            .protected_regions
            .iter()
            .map(|p| Region {
                x: p.x,
                y: p.y,
                width: p.width,
                height: p.height,
            })
            .collect(),
    };
    let replay = create_inner(bytes, &options)?;
    let expected = replay
        .flat_profile
        .as_ref()
        .unwrap()
        .ridge_guided_source
        .as_ref()
        .unwrap();
    if marker != expected || graph_hash(doc)? != graph_hash(&replay)? {
        return Err("来源6未通过原PNG完整guide/canonical/源几何独立重放".into());
    }
    Ok(())
}
