//! 仅可选减点的保守微环只读守卫，不改变源几何或原验收门。
use crate::{
    Point, Segment,
    document::{Document, Reference},
};
use std::collections::BTreeSet;

const MAX_VISITS: usize = 5_000_000;
// 版本1：2×2源像素面积；比较20A避免额外除法舍入。
const MICRO_AREA20: f64 = 80.;
struct Work(usize);
impl Work {
    fn tick(&mut self) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.0 = self.0.checked_add(1).ok_or("微环访问预算溢出")?;
        if self.0 > MAX_VISITS {
            return Err("微环访问预算耗尽".into());
        }
        Ok(())
    }
}
#[derive(Debug, Clone, Copy)]
pub(crate) struct Interval {
    pub lo: f64,
    pub hi: f64,
}
impl Interval {
    fn exact(x: f64) -> Result<Self, String> {
        if !x.is_finite() {
            return Err("微环坐标非有限".into());
        }
        Ok(Self { lo: x, hi: x })
    }
    fn outward(lo: f64, hi: f64) -> Result<Self, String> {
        let (lo, hi) = (lo.next_down(), hi.next_up());
        if !lo.is_finite() || !hi.is_finite() || lo > hi {
            return Err("微环面积区间非有限或不一致".into());
        }
        Ok(Self { lo, hi })
    }
    fn add(self, b: Self) -> Result<Self, String> {
        Self::outward(self.lo + b.lo, self.hi + b.hi)
    }
    fn sub(self, b: Self) -> Result<Self, String> {
        Self::outward(self.lo - b.hi, self.hi - b.lo)
    }
    fn mul(self, b: Self) -> Result<Self, String> {
        let products = [
            self.lo * b.lo,
            self.lo * b.hi,
            self.hi * b.lo,
            self.hi * b.hi,
        ];
        if products.iter().any(|v| !v.is_finite()) {
            return Err("微环面积乘法非有限".into());
        }
        Self::outward(
            products.into_iter().fold(f64::INFINITY, f64::min),
            products.into_iter().fold(f64::NEG_INFINITY, f64::max),
        )
    }
    fn abs_lower(self) -> f64 {
        if self.lo > 0. {
            self.lo
        } else if self.hi < 0. {
            -self.hi
        } else {
            0.
        }
    }
}
type Pair = (Interval, Interval);
fn translated(p: Point, origin: Point) -> Result<Pair, String> {
    Ok((
        Interval::exact(p.x)?.sub(Interval::exact(origin.x)?)?,
        Interval::exact(p.y)?.sub(Interval::exact(origin.y)?)?,
    ))
}
fn cross(a: Pair, b: Pair) -> Result<Interval, String> {
    a.0.mul(b.1)?.sub(a.1.mul(b.0)?)
}
fn end(s: &Segment) -> Point {
    match s {
        Segment::Line { to } | Segment::Cubic { to, .. } => *to,
    }
}
fn add_segment(area: Interval, at: Point, s: Segment, origin: Point) -> Result<Interval, String> {
    let a = translated(at, origin)?;
    let contribution = match s {
        Segment::Line { to } => cross(a, translated(to, origin)?)?.mul(Interval::exact(10.)?)?,
        Segment::Cubic {
            control1,
            control2,
            to,
        } => {
            let p = [
                a,
                translated(control1, origin)?,
                translated(control2, origin)?,
                translated(to, origin)?,
            ];
            // Green积分独立解析系数：20A=6c01+3c02+c03+3c12+3c13+6c23。
            let mut value = Interval::exact(0.)?;
            for (i, j, k) in [
                (0, 1, 6.),
                (0, 2, 3.),
                (0, 3, 1.),
                (1, 2, 3.),
                (1, 3, 3.),
                (2, 3, 6.),
            ] {
                value = value.add(cross(p[i], p[j])?.mul(Interval::exact(k)?)?)?;
            }
            value
        }
    };
    area.add(contribution)
}
fn preflight(doc: &Document, work: &mut Work) -> Result<(), String> {
    if doc.edges.len() > 40_000 || doc.faces.len() > 20_000 {
        return Err("微环文档数量超限".into());
    }
    let mut geometry = 0usize;
    for e in &doc.edges {
        work.tick()?;
        geometry = geometry
            .saturating_add(e.source_points.len())
            .saturating_add(e.fit.segments.len());
        if geometry > 2_000_000 || e.fit.segments.is_empty() {
            return Err("微环几何数量超限或空边".into());
        }
    }
    let mut references = 0usize;
    for f in &doc.faces {
        work.tick()?;
        if f.rings.len() > doc.edges.len() || f.rings.is_empty() {
            return Err("微环环数量超限或空面".into());
        }
        for ring in &f.rings {
            work.tick()?;
            references = references.saturating_add(ring.len());
            if ring.is_empty() || references > doc.edges.len().saturating_mul(2) {
                return Err("微环引用数量超限或空环".into());
            }
        }
    }
    Ok(())
}
fn area20(doc: &Document, ring: &[Reference], work: &mut Work) -> Result<Interval, String> {
    if ring.is_empty() || ring.len() > doc.edges.len().saturating_mul(2) {
        return Err("微环引用数量不合法".into());
    }
    let mut first = None;
    let mut at = None;
    let mut area = Interval::exact(0.)?;
    for r in ring {
        work.tick()?;
        let e = doc.edges.get(r.edge).ok_or("微环引用缺失边界")?;
        if e.fit.segments.is_empty() || e.fit.segments.len() > 2_000_000 {
            return Err("微环分段数量不合法".into());
        }
        let start = if r.reverse {
            end(e.fit.segments.last().unwrap())
        } else {
            e.fit.start
        };
        let origin = *first.get_or_insert(start);
        translated(start, origin)?;
        let mut current = at.unwrap_or(start);
        // SVG只在环首写M；后续引用的实际起点是上一段终点。
        if (current.x - start.x).hypot(current.y - start.y) >= 1e-7 {
            return Err("微环引用不连续".into());
        }
        for n in 0..e.fit.segments.len() {
            work.tick()?;
            let i = if r.reverse {
                e.fit.segments.len() - 1 - n
            } else {
                n
            };
            let original = e.fit.segments[i].clone();
            let s = if r.reverse {
                let to = if i == 0 {
                    e.fit.start
                } else {
                    end(&e.fit.segments[i - 1])
                };
                match original {
                    Segment::Line { .. } => Segment::Line { to },
                    Segment::Cubic {
                        control1, control2, ..
                    } => Segment::Cubic {
                        control1: control2,
                        control2: control1,
                        to,
                    },
                }
            } else {
                original
            };
            let next = end(&s);
            area = add_segment(area, current, s, origin)?;
            current = next;
        }
        at = Some(current);
    }
    // 实际Z线段，包括非完全相等但原Doc门容许的闭合末点。
    add_segment(
        area,
        at.unwrap(),
        Segment::Line { to: first.unwrap() },
        first.unwrap(),
    )
}
pub(crate) fn ring_area20(doc: &Document, ring: &[Reference]) -> Result<Interval, String> {
    area20(doc, ring, &mut Work(0))
}
pub(crate) fn protected_micro_edges(
    doc: &Document,
    protect_details: bool,
) -> Result<BTreeSet<usize>, String> {
    if !protect_details {
        return Ok(BTreeSet::new());
    }
    let mut work = Work(0);
    work.tick()?;
    preflight(doc, &mut work)?;
    // 全部数量门已过，之后才分配计数和读取引用值。
    let mut references = vec![(0usize, 0usize); doc.edges.len()];
    for (id, e) in doc.edges.iter().enumerate() {
        work.tick()?;
        if id != e.id {
            return Err("微环边ID不一致".into());
        }
    }
    for (id, f) in doc.faces.iter().enumerate() {
        work.tick()?;
        if id != f.id {
            return Err("微环面ID不一致".into());
        }
        for ring in &f.rings {
            for r in ring {
                work.tick()?;
                let e = doc.edges.get(r.edge).ok_or("微环引用缺失边界")?;
                if (if r.reverse { e.right } else { e.left }) != Some(id) {
                    return Err("微环有向引用不一致".into());
                }
                let count = if r.reverse {
                    &mut references[r.edge].1
                } else {
                    &mut references[r.edge].0
                };
                *count += 1;
                if *count > 1 {
                    return Err("微环重复引用边界".into());
                }
            }
        }
    }
    for (e, (a, b)) in doc.edges.iter().zip(references) {
        work.tick()?;
        if a != usize::from(e.left.is_some()) || b != usize::from(e.right.is_some()) {
            return Err("微环边界引用次数不一致".into());
        }
    }
    let mut result = BTreeSet::new();
    for f in &doc.faces {
        for ring in &f.rings {
            let interval = area20(doc, ring, &mut work)?;
            let a = &doc.edges[ring[0].edge];
            let first = if ring[0].reverse {
                end(a.fit.segments.last().unwrap())
            } else {
                a.fit.start
            };
            let r = ring.last().unwrap();
            let b = &doc.edges[r.edge];
            let last = if r.reverse {
                b.fit.start
            } else {
                end(b.fit.segments.last().unwrap())
            };
            if (first.x - last.x).hypot(first.y - last.y) >= 1e-7 {
                return Err("微环没有闭合".into());
            }
            if interval.abs_lower() <= MICRO_AREA20 {
                for r in ring {
                    work.tick()?;
                    result.insert(r.edge);
                }
            }
        }
    }
    Ok(result)
}
