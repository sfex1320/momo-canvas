//! 从固定原PNG测量候选产生受保护source；不授予拟合/视觉通过结论。
use crate::{Region, source_assembler::Anchor};
use inkvec_trace::planar::PlanarMap;
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceMeasurement {
    pub version: u8,
    pub recipe: String,
    pub protected_regions: Vec<[f64; 4]>,
}
impl SourceMeasurement {
    pub(crate) fn new(regions: &[Region]) -> Self {
        Self {
            version: 2,
            recipe: "native-alpha-bounded-edge-v2".into(),
            protected_regions: regions
                .iter()
                .map(|r| [r.x, r.y, r.width, r.height])
                .collect(),
        }
    }
    pub(crate) fn finite(&self, width: usize, height: usize) -> Result<(), String> {
        if !matches!(
            (self.version, self.recipe.as_str()),
            (1, "native-alpha-bounded-edge-v1") | (2, "native-alpha-bounded-edge-v2")
        ) || self.protected_regions.len() > 256
        {
            return Err("受保护测量recipe版本或数量不合法".into());
        }
        for r in &self.protected_regions {
            if r.iter().any(|v| !v.is_finite())
                || r[0] < 0.
                || r[1] < 0.
                || r[2] <= 0.
                || r[3] <= 0.
                || r[0] + r[2] > width as f64
                || r[1] + r[3] > height as f64
            {
                return Err("受保护测量保护快照无效".into());
            }
        }
        Ok(())
    }
    pub(crate) fn regions(&self) -> Vec<Region> {
        self.protected_regions
            .iter()
            .map(|r| Region {
                x: r[0],
                y: r[1],
                width: r[2],
                height: r[3],
            })
            .collect()
    }
}
struct Work(usize);
impl Work {
    fn charge(&mut self, n: usize) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.0 = self.0.checked_add(n).ok_or("受保护测量访问溢出")?;
        if self.0 > 8_000_000 {
            return Err("受保护测量元数据访问预算耗尽".into());
        }
        Ok(())
    }
}
fn same(a: inkvec_core::Point, b: inkvec_core::Point) -> bool {
    a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits()
}
fn preflight(
    raw: &PlanarMap,
    m: &PlanarMap,
    anchors: &[Anchor],
    work: &mut Work,
) -> Result<(), String> {
    work.charge(1)?;
    if raw.width == 0
        || raw.height == 0
        || raw.width > 16384
        || raw.height > 16384
        || raw
            .width
            .checked_mul(raw.height)
            .is_none_or(|n| n > 8_000_000)
        || raw.edges.len() > 40_000
        || raw.n_labels == 0
        || raw.n_labels > 20_000
        || anchors.len() > 2048
        || raw.width != m.width
        || raw.height != m.height
        || raw.n_labels != m.n_labels
        || raw.edges.len() != m.edges.len()
    {
        return Err("受保护测量尺寸/数量/来源不一致".into());
    }
    let mut count = 0usize;
    for (a, b) in raw.edges.iter().zip(&m.edges) {
        work.charge(1)?;
        count = count
            .checked_add(a.points.len())
            .ok_or("受保护测量点数溢出")?;
        if a.points.len() < 2
            || a.points.len() > 100_000
            || count > 1_000_000
            || a.points.len() != b.points.len()
            || a.sigma.len() != a.points.len()
            || b.sigma.len() != b.points.len()
            || a.closed != b.closed
            || a.start_node != b.start_node
            || a.end_node != b.end_node
            || a.left != b.left
            || a.right != b.right
            || a.left == a.right
            || a.lambda_scale.to_bits() != b.lambda_scale.to_bits()
            || !a.lambda_scale.is_finite()
            || a.lambda_scale <= 0.
            || [a.left, a.right]
                .iter()
                .any(|&f| f != u16::MAX && usize::from(f) >= raw.n_labels)
        {
            return Err("受保护测量边或点索引不一致".into());
        }
        for e in [a, b] {
            for (p, s) in e.points.iter().zip(&e.sigma) {
                work.charge(1)?;
                if !p.x.is_finite()
                    || !p.y.is_finite()
                    || p.x < -2.
                    || p.y < -2.
                    || p.x > raw.width as f64 + 2.
                    || p.y > raw.height as f64 + 2.
                    || !s.is_finite()
                    || *s <= 0.
                {
                    return Err("受保护测量含非有限或越界点".into());
                }
            }
        }
    }
    for a in anchors {
        work.charge(1)?;
        let q = raw
            .edges
            .get(a.edge)
            .and_then(|e| e.points.get(a.point_index))
            .ok_or("受保护测量anchor索引越界")?;
        if a.branch > 1 || !same(*q, a.target) {
            return Err("受保护测量anchor目标不一致".into());
        }
    }
    Ok(())
}
fn line_view(
    map: &PlanarMap,
    cuts: &[Vec<usize>],
    work: &mut Work,
) -> Result<
    (
        crate::document::Document,
        Vec<crate::continuity_profile::SourceSpan>,
    ),
    String,
> {
    let (mut d, spans) = crate::continuity::split_expected(crate::continuity::raw_doc(map), cuts)?;
    for e in &mut d.edges {
        work.charge(e.source_points.len())?;
        // 仅临时source/Green积分的精确Line view；不是已认证/待导出的Fit。
        e.fit = crate::Fit {
            start: e.source_points[0],
            segments: e.source_points[1..]
                .iter()
                .map(|&to| crate::Segment::Line { to })
                .collect(),
            max_error: 0.,
            p95_error: 0.,
            sampling_step: 0.,
            convergence_delta: 0.,
            tolerance: 0.5,
        };
    }
    for f in &mut d.faces {
        f.fill = "#000000".into();
    }
    Ok((d, spans))
}
fn region_limit(
    a: &inkvec_trace::planar::Edge,
    b: &inkvec_trace::planar::Edge,
    regions: &[Region],
    work: &mut Work,
) -> Result<f64, String> {
    let docp = |p: inkvec_core::Point| crate::Point {
        x: p.x + 0.5,
        y: p.y + 0.5,
    };
    for r in regions {
        work.charge(1)?;
        for e in [a, b] {
            for s in e.points.windows(2) {
                work.charge(1)?;
                if crate::document::segment_meets_region(docp(s[0]), docp(s[1]), r) {
                    return Ok(0.25);
                }
            }
            if e.closed {
                work.charge(1)?;
                if crate::document::segment_meets_region(
                    docp(*e.points.last().unwrap()),
                    docp(e.points[0]),
                    r,
                ) {
                    return Ok(0.25);
                }
            }
        }
    }
    Ok(0.5)
}
/// 仅v2候选的固定表示余量；每个实际点访问沿用原8M Work/取消界。
/// 最终native和Doc原strict门仍是权威；不是放宽误差或hypot形式证明。
fn representation_ulp(
    a: &inkvec_trace::planar::Edge,
    b: &inkvec_trace::planar::Edge,
    work: &mut Work,
) -> Result<f64, String> {
    let mut range = 1f64;
    for p in a.points.iter().chain(&b.points) {
        work.charge(1)?;
        range = range.max(p.x.abs()).max(p.y.abs());
    }
    let span = (range + 1.).next_up();
    Ok(span.next_up() - span)
}
pub(crate) fn apply_candidate(
    raw: &PlanarMap,
    measured: &PlanarMap,
    anchors: &[Anchor],
    marker: &SourceMeasurement,
) -> Result<PlanarMap, String> {
    let mut work = Work(0);
    preflight(raw, measured, anchors, &mut work)?;
    marker.finite(raw.width, raw.height)?;
    let raw_doc = crate::continuity::raw_doc(raw);
    let cuts = crate::pixel_contacts::contact_points(&raw_doc);
    drop(raw_doc);
    let (baseline, spans) = line_view(raw, &cuts, &mut work)?;
    crate::topology::source_problem(&baseline)
        .map_err(|e| format!("受保护测量raw来源未通过原门：{}", e.message))?;
    let micro = crate::micro_ring_guard::protected_micro_edges(&baseline, true)?;
    work.charge(micro.len())?;
    let locked = micro
        .iter()
        .map(|&i| spans[i].raw_edge)
        .collect::<std::collections::BTreeSet<_>>();
    let mut pins = crate::flat_logo::pins(raw);
    for a in anchors {
        pins[a.edge].push(a.point_index);
    }
    for p in &mut pins {
        p.sort_unstable();
        p.dedup();
    }
    let regions = marker.regions();
    let mut next = raw.clone();
    let mut active = vec![false; raw.edges.len()];
    for (i, (a, b)) in raw.edges.iter().zip(&measured.edges).enumerate() {
        work.charge(1)?;
        if locked.contains(&i) {
            continue;
        }
        let mut maximum = 0f64;
        for (a, b) in a.points.iter().zip(&b.points) {
            work.charge(1)?;
            maximum = maximum.max(a.dist(*b));
        }
        // v2零位移边直接保留raw，包括-0.0的字面表示；v1仍走原表达式。
        if marker.version == 2 && maximum == 0. {
            continue;
        }
        let ulp = if marker.version == 2 && maximum > 0. {
            representation_ulp(a, b, &mut work)?
        } else {
            0.
        };
        let mut limit = region_limit(a, b, &regions, &mut work)?;
        // 原/未缩放测量都不穿框，不能证明实际缩放候选也不穿框。
        // 仅由同一原delta一次重算.25；锁pin后检查实际所有段，含closed seam。
        for pass in 0..2 {
            let radius = if marker.version == 2 && maximum > 0. {
                (limit - 32. * ulp).next_down().max(0.)
            } else {
                limit
            };
            let scale = if maximum > 0. {
                (radius / maximum).min(1.)
            } else {
                1.
            };
            for (j, (p, q)) in a.points.iter().zip(&b.points).enumerate() {
                work.charge(1)?;
                if pins[i].binary_search(&j).is_err() {
                    next.edges[i].points[j] = inkvec_core::Point::new(
                        p.x + (q.x - p.x) * scale,
                        p.y + (q.y - p.y) * scale,
                    );
                }
            }
            if pass == 0
                && limit == 0.5
                && region_limit(a, &next.edges[i], &regions, &mut work)? == 0.25
            {
                limit = 0.25;
                continue;
            }
            break;
        }
        let mut invalid = false;
        let mut changed = false;
        for (p, q) in next.edges[i].points.iter().zip(&a.points) {
            work.charge(1)?;
            let doc_shift = ((p.x + 0.5) - (q.x + 0.5)).hypot((p.y + 0.5) - (q.y + 0.5));
            invalid |=
                !p.x.is_finite() || !p.y.is_finite() || p.dist(*q) > limit || doc_shift > limit;
            changed |= !same(*p, *q);
        }
        if invalid {
            next.edges[i] = a.clone();
        } else {
            active[i] = changed;
        }
    }
    work.charge(active.len())?;
    let scaled_edges = active.iter().filter(|&&v| v).count();
    let mut areas = vec![];
    for f in &baseline.faces {
        for r in &f.rings {
            for x in r {
                work.charge(baseline.edges[x.edge].fit.segments.len())?;
            }
            areas.push(crate::micro_ring_guard::ring_area20(&baseline, r)?);
        }
    }
    for _ in 0..8 {
        work.charge(1)?;
        let (candidate, current_spans) = line_view(&next, &cuts, &mut work)?;
        if current_spans != spans {
            return Err("受保护测量拆边谱系改变".into());
        }
        let mut witnesses = std::collections::BTreeSet::new();
        match crate::topology::source_problem(&candidate) {
            Ok(()) => {}
            Err(e) => {
                if e.layer != crate::topology::TopologyLayer::Source
                    || !matches!(
                        e.message.as_str(),
                        "候选出现自交、非关联边交叉或重叠" | "区域源环退化"
                    )
                {
                    return Err(format!("受保护测量原门全局拒绝：{}", e.message));
                }
                for i in e.edges.ok_or("受保护测量缺少几何见证")? {
                    let id = spans.get(i).ok_or("受保护测量几何见证索引无效")?.raw_edge;
                    if active[id] {
                        witnesses.insert(id);
                    }
                }
                if witnesses.is_empty() {
                    return Err("受保护测量几何见证没有已变边".into());
                }
            }
        }
        let mut index = 0;
        for f in &candidate.faces {
            for r in &f.rings {
                for x in r {
                    work.charge(candidate.edges[x.edge].fit.segments.len())?;
                }
                let after = crate::micro_ring_guard::ring_area20(&candidate, r)?;
                if !crate::ring_area_rollback::proven_band(areas[index], after)? {
                    let mut changed = false;
                    for x in r {
                        let id = spans[x.edge].raw_edge;
                        if active[id] {
                            witnesses.insert(id);
                            changed = true;
                        }
                    }
                    if !changed {
                        return Err("受保护测量面积不确定且没有已变边".into());
                    }
                }
                index += 1;
            }
        }
        if witnesses.is_empty() {
            let mut moved = 0usize;
            let mut maximum = 0f64;
            let mut total = 0usize;
            for (a, b) in raw.edges.iter().zip(&next.edges) {
                work.charge(1)?;
                total = total.checked_add(a.points.len()).ok_or("测量统计溢出")?;
                for (p, q) in a.points.iter().zip(&b.points) {
                    work.charge(1)?;
                    let d = ((p.x + 0.5) - (q.x + 0.5)).hypot((p.y + 0.5) - (q.y + 0.5));
                    maximum = maximum.max(d);
                    if !same(*p, *q) {
                        moved += 1;
                    }
                }
            }
            work.charge(active.len())?;
            let active_final = active.iter().filter(|&&v| v).count();
            eprintln!(
                "PNG测量统计：raw {}边/{}点，split微边{}，锁raw边{}，缩放后active{}，撤回后active{}，移动{}点/max{}px{}",
                raw.edges.len(),
                total,
                micro.len(),
                locked.len(),
                scaled_edges,
                active_final,
                moved,
                maximum,
                if active_final == 0 {
                    "；全部保留raw，未应用亚像素位移"
                } else {
                    "；非视觉通过"
                }
            );
            return Ok(next);
        }
        let mut progress = false;
        for i in witnesses {
            work.charge(1)?;
            if active[i] {
                next.edges[i] = raw.edges[i].clone();
                active[i] = false;
                progress = true;
            }
        }
        if !progress {
            return Err("受保护测量撤回没有进展".into());
        }
    }
    Err("受保护测量八轮未通过全部原门".into())
}
/// 只把已验证raw下标映射回native target；不能用相减重建有舍入差的坐标。
/// node仅为当前helper不消费的占位；此包装器不授予通用assembler junction谱系。
pub(crate) fn native_anchors(
    raw: &PlanarMap,
    anchors: &[crate::continuity_profile::SourceAnchor],
) -> Result<Vec<Anchor>, String> {
    crate::optional_budget::check()?;
    if anchors.len() > 2048 {
        return Err("受保护测量anchor数量超限".into());
    }
    let mut result = Vec::with_capacity(anchors.len());
    for a in anchors {
        crate::optional_budget::check()?;
        let e = raw.edges.get(a.edge).ok_or("受保护测量anchor边缺失")?;
        let &p = e
            .points
            .get(a.point_index)
            .ok_or("受保护测量anchor点缺失")?;
        if [p.x + 0.5, p.y + 0.5] != a.target || a.branch > 1 {
            return Err("受保护测量anchor原坐标不一致".into());
        }
        result.push(Anchor {
            edge: a.edge,
            point_index: a.point_index,
            proposal: a.patch,
            branch: usize::from(a.branch),
            node: e.start_node,
            target: p,
        });
    }
    Ok(result)
}
/// 生产与原PNG验证调用同一固定helper/recipe，不调用trace或verify，避免递归。
pub(crate) fn replay(
    raw: &PlanarMap,
    image: &inkvec_trace::coverage::Rgba,
    traced: &inkvec_trace::ColorTrace,
    old: &[u16],
    inks: &[u16],
    anchors: &[Anchor],
    lossy: bool,
    marker: &SourceMeasurement,
) -> Result<crate::measured_source::Measured, String> {
    crate::optional_budget::check()?;
    marker.finite(raw.width, raw.height)?;
    let mut result =
        crate::measured_source::measure(raw, image, traced, old, inks, anchors, lossy)?;
    crate::optional_budget::check()?;
    result.map = apply_candidate(raw, &result.map, anchors, marker)?;
    Ok(result)
}

#[cfg(test)]
#[path = "guarded_source_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "safe_radius_tests.rs"]
mod safe_radius_tests;
