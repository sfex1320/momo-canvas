//! 附加研究门：逐环拒绝本轮减点的明显面积退步；不替代原source/Doc门。
use crate::{
    Fit, Point, Segment,
    document::Document,
    micro_ring_guard::{self, Interval},
};
use serde::Serialize;
use std::collections::BTreeSet;
#[derive(Debug, Serialize)]
pub(crate) struct Witness {
    pub face: usize,
    pub ring: usize,
    pub changed_edges: BTreeSet<usize>,
}
#[derive(Debug, Serialize)]
pub(crate) struct Assessment {
    pub face: usize,
    pub ring: usize,
    pub base_area20: [f64; 2],
    pub candidate_area20: [f64; 2],
    pub changed_edges: BTreeSet<usize>,
    pub passes: bool,
    pub reason: &'static str,
}
struct Work(usize);
impl Work {
    fn tick(&mut self) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.0 = self.0.checked_add(1).ok_or("环面积访问溢出")?;
        if self.0 > 8_000_000 {
            return Err("环面积元数据访问预算耗尽".into());
        }
        Ok(())
    }
}
fn same_point(a: Point, b: Point) -> bool {
    a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits()
}
fn same_fit(a: &Fit, b: &Fit, work: &mut Work) -> Result<bool, String> {
    if !same_point(a.start, b.start) || a.segments.len() != b.segments.len() {
        return Ok(false);
    }
    for (x, y) in [
        (a.max_error, b.max_error),
        (a.p95_error, b.p95_error),
        (a.sampling_step, b.sampling_step),
        (a.convergence_delta, b.convergence_delta),
        (a.tolerance, b.tolerance),
    ] {
        if x.to_bits() != y.to_bits() {
            return Ok(false);
        }
    }
    for (a, b) in a.segments.iter().zip(&b.segments) {
        work.tick()?;
        let equal = match (a, b) {
            (Segment::Line { to: a }, Segment::Line { to: b }) => same_point(*a, *b),
            (
                Segment::Cubic {
                    control1: a,
                    control2: b,
                    to: c,
                },
                Segment::Cubic {
                    control1: x,
                    control2: y,
                    to: z,
                },
            ) => same_point(*a, *x) && same_point(*b, *y) && same_point(*c, *z),
            _ => false,
        };
        if !equal {
            return Ok(false);
        }
    }
    Ok(true)
}
// 只读长度预检必须在引用值扫描、计数数组和结果分配前完成。
fn lengths(doc: &Document, work: &mut Work) -> Result<(), String> {
    if doc.edges.len() > 40_000
        || doc.faces.len() > 20_000
        || doc.fallback_edges.len() > doc.edges.len()
    {
        return Err("环面积文档数量超限".into());
    }
    let mut geometry = 0usize;
    for e in &doc.edges {
        work.tick()?;
        geometry = geometry
            .saturating_add(e.source_points.len())
            .saturating_add(e.fit.segments.len());
        if geometry > 2_000_000 || e.fit.segments.is_empty() {
            return Err("环面积几何数量超限或空边".into());
        }
    }
    let mut references = 0usize;
    for f in &doc.faces {
        work.tick()?;
        if f.rings.is_empty() || f.rings.len() > doc.edges.len() {
            return Err("环面积环数量超限".into());
        }
        for ring in &f.rings {
            work.tick()?;
            references = references.saturating_add(ring.len());
            if ring.is_empty() || references > doc.edges.len().saturating_mul(2) {
                return Err("环面积引用数量超限".into());
            }
        }
    }
    Ok(())
}
fn references(doc: &Document, work: &mut Work) -> Result<(), String> {
    let mut counts = vec![(0u8, 0u8); doc.edges.len()];
    for (id, e) in doc.edges.iter().enumerate() {
        work.tick()?;
        if id != e.id {
            return Err("环面积边ID不一致".into());
        }
    }
    for (id, f) in doc.faces.iter().enumerate() {
        work.tick()?;
        if id != f.id {
            return Err("环面积面ID不一致".into());
        }
        for ring in &f.rings {
            for r in ring {
                work.tick()?;
                let e = doc.edges.get(r.edge).ok_or("环面积引用缺失边界")?;
                if (if r.reverse { e.right } else { e.left }) != Some(id) {
                    return Err("环面积有向引用不一致".into());
                }
                let count = if r.reverse {
                    &mut counts[r.edge].1
                } else {
                    &mut counts[r.edge].0
                };
                *count += 1;
                if *count > 1 {
                    return Err("环面积重复有向引用".into());
                }
            }
        }
    }
    for (e, (a, b)) in doc.edges.iter().zip(counts) {
        work.tick()?;
        if a != u8::from(e.left.is_some()) || b != u8::from(e.right.is_some()) {
            return Err("环面积引用次数不一致".into());
        }
    }
    Ok(())
}
fn positive(a: Interval) -> Option<Interval> {
    if a.lo > 0. {
        Some(a)
    } else if a.hi < 0. {
        Some(Interval {
            lo: -a.hi,
            hi: -a.lo,
        })
    } else {
        None
    }
}
fn scale(a: Interval, k: f64) -> Result<Interval, String> {
    let lo = (a.lo * k).next_down();
    let hi = (a.hi * k).next_up();
    if !lo.is_finite() || !hi.is_finite() || lo > hi {
        return Err("环面积比例区间非有限".into());
    }
    Ok(Interval { lo, hi })
}
pub(crate) fn proven_band(a: Interval, b: Interval) -> Result<bool, String> {
    if !((a.lo > 0. && b.lo > 0.) || (a.hi < 0. && b.hi < 0.)) {
        return Ok(false);
    }
    let a = positive(a).ok_or("原环符号区间不确定")?;
    let b = positive(b).ok_or("候选环符号区间不确定")?;
    let cand100 = scale(b, 100.)?;
    let base95 = scale(a, 95.)?;
    let base105 = scale(a, 105.)?;
    // 对所有原真面积均成立：100*Cmin>=95*Bmax，100*Cmax<=105*Bmin。
    Ok(cand100.lo >= base95.hi && cand100.hi <= base105.lo)
}
pub(crate) fn ring_assessments(
    base: &Document,
    candidate: &Document,
) -> Result<Vec<Assessment>, String> {
    let mut work = Work(0);
    work.tick()?;
    lengths(base, &mut work)?;
    lengths(candidate, &mut work)?;
    if base.edges.len() != candidate.edges.len()
        || base.faces.len() != candidate.faces.len()
        || base.width != candidate.width
        || base.height != candidate.height
        || base.schema_version != candidate.schema_version
        || base.coordinate_version != candidate.coordinate_version
        || base.generation != candidate.generation
        || base.source_hash != candidate.source_hash
    {
        return Err("环面积文档身份改变".into());
    }
    references(base, &mut work)?;
    references(candidate, &mut work)?;
    let mut changed = Vec::with_capacity(base.edges.len());
    for (a, b) in base.edges.iter().zip(&candidate.edges) {
        work.tick()?;
        if a.id != b.id
            || a.left != b.left
            || a.right != b.right
            || a.closed != b.closed
            || a.start_node != b.start_node
            || a.end_node != b.end_node
            || a.source_points.len() != b.source_points.len()
        {
            return Err("环面积边身份或source改变".into());
        }
        for (a, b) in a.source_points.iter().zip(&b.source_points) {
            work.tick()?;
            if !same_point(*a, *b) {
                return Err("环面积source坐标改变".into());
            }
        }
        changed.push(!same_fit(&a.fit, &b.fit, &mut work)?);
    }
    // 先核全部面/环的有向引用身份，不能用别的环面积冒充原环。
    for (a, b) in base.faces.iter().zip(&candidate.faces) {
        work.tick()?;
        if a.id != b.id
            || a.fill != b.fill
            || a.opacity.to_bits() != b.opacity.to_bits()
            || a.rings.len() != b.rings.len()
        {
            return Err("环面积面身份改变".into());
        }
        for (a, b) in a.rings.iter().zip(&b.rings) {
            if a.len() != b.len() {
                return Err("环面积环引用身份改变".into());
            }
            for (a, b) in a.iter().zip(b) {
                work.tick()?;
                if a.edge != b.edge || a.reverse != b.reverse {
                    return Err("环面积环引用方向改变".into());
                }
            }
        }
    }
    let mut result = vec![];
    for face in &base.faces {
        for (index, ring) in face.rings.iter().enumerate() {
            work.tick()?;
            let a = micro_ring_guard::ring_area20(base, ring)?;
            let b =
                micro_ring_guard::ring_area20(candidate, &candidate.faces[face.id].rings[index])?;
            let mut changed_edges = BTreeSet::new();
            for r in ring {
                work.tick()?;
                if changed[r.edge] {
                    changed_edges.insert(r.edge);
                }
            }
            let identity = changed_edges.is_empty();
            let passes = identity || proven_band(a, b)?;
            result.push(Assessment {
                face: face.id,
                ring: index,
                base_area20: [a.lo, a.hi],
                candidate_area20: [b.lo, b.hi],
                changed_edges,
                passes,
                reason: if identity {
                    "unchanged-Fit-identity"
                } else if passes {
                    "same-sign-and-contained-95..105-percent"
                } else {
                    "sign-or-relative-area-not-proven"
                },
            });
        }
    }
    Ok(result)
}
pub(crate) fn changed_ring_witnesses(
    base: &Document,
    candidate: &Document,
) -> Result<Vec<Witness>, String> {
    Ok(ring_assessments(base, candidate)?
        .into_iter()
        .filter(|r| !r.passes)
        .map(|r| Witness {
            face: r.face,
            ring: r.ring,
            changed_edges: r.changed_edges,
        })
        .collect())
}
