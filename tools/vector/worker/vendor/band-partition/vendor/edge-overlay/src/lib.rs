//! Geometry-only local even-odd patch. No image/material/source authority.
use i_overlay::core::edge_data::{EdgeDataMerge, OverlayEdgeData};
use i_overlay::core::edge_overlay::{EdgeOverlay, InputEdge};
use i_overlay::core::fill_rule::FillRule;
use i_overlay::core::overlay::ShapeType;
use i_overlay::core::overlay_rule::OverlayRule;
use i_overlay::i_float::int::point::IntPoint;
use std::collections::{BTreeMap, BTreeSet};
use std::time::{Duration, Instant};

pub type Point = [i64; 2];
pub type Ring = Vec<Point>;
pub const COORD_LIMIT: i64 = 1 << 40;
pub const MAX_INPUT_EDGES: usize = 512;
pub const MAX_OUTPUT_EDGES: usize = 250_000;
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Role {
    Foreground,
    Background,
    Patch,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceEdge {
    pub role: Role,
    pub ring: usize,
    pub edge: usize,
    pub a: Point,
    pub b: Point,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Provenance(pub [u64; 8]);
impl Provenance {
    fn one(i: usize) -> Self {
        let mut a = [0; 8];
        a[i / 64] = 1u64 << (i % 64);
        Self(a)
    }
    pub fn union(self, rhs: Self) -> Self {
        let mut a = self.0;
        for (v, b) in a.iter_mut().zip(rhs.0) {
            *v |= b;
        }
        Self(a)
    }
    pub fn contains(self, i: usize) -> bool {
        i < 512 && self.0[i / 64] & (1u64 << (i % 64)) != 0
    }
}
impl OverlayEdgeData for Provenance {
    type Store = ();
    fn merge(
        ctx: EdgeDataMerge<i_overlay::segm::boolean::ShapeCountBoolean, Self>,
        _: &mut (),
    ) -> Self {
        ctx.lhs_data.union(ctx.rhs_data)
    }
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoundaryEdge {
    pub a: Point,
    pub b: Point,
    pub identity: usize,
    pub provenance: Provenance,
}
pub type Shapes = Vec<Vec<Vec<BoundaryEdge>>>;
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedBoundary {
    pub key: (Point, Point),
    pub foreground: bool,
    pub background: bool,
    pub provenance: Provenance,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PatchResult {
    pub foreground: Shapes,
    pub background: Shapes,
    pub boundaries: Vec<SharedBoundary>,
    pub sources: Vec<SourceEdge>,
    pub retired_source_ids: Vec<usize>,
    pub visits: usize,
}
pub struct Work<'a> {
    pub used: usize,
    pub limit: usize,
    pub cancel: Option<&'a dyn Fn() -> bool>,
    end: Instant,
}
impl Default for Work<'_> {
    fn default() -> Self {
        Self {
            used: 0,
            limit: 4_000_000,
            cancel: None,
            end: Instant::now() + Duration::from_secs(90),
        }
    }
}
impl Work<'_> {
    fn tick(&mut self, n: usize) -> Result<(), String> {
        self.used = self.used.checked_add(n).ok_or("work overflow")?;
        if self.used > self.limit || Instant::now() > self.end || self.cancel.is_some_and(|f| f()) {
            Err("local wrapper budget/deadline/cancel; no partial result".into())
        } else {
            Ok(())
        }
    }
}
fn key(a: Point, b: Point) -> (Point, Point) {
    if a < b { (a, b) } else { (b, a) }
}
fn validate(groups: [&[Ring]; 3], w: &mut Work<'_>) -> Result<usize, String> {
    w.tick(1)?;
    let mut count = 0usize;
    // Counts before catalog/overlay allocation or any library call.
    for rings in groups {
        if rings.len() > MAX_INPUT_EDGES {
            return Err("ring budget".into());
        }
        for ring in rings {
            w.tick(1)?;
            if ring.len() < 3 {
                return Err("implicit closed ring needs >=3 vertices".into());
            }
            count = count.checked_add(ring.len()).ok_or("edge count overflow")?;
            if count > MAX_INPUT_EDGES {
                return Err("input edge budget512".into());
            }
        }
    }
    for rings in groups {
        for ring in rings {
            for i in 0..ring.len() {
                w.tick(1)?;
                let a = ring[i];
                let b = ring[(i + 1) % ring.len()];
                if a.iter()
                    .any(|&v| !(-COORD_LIMIT..=COORD_LIMIT).contains(&v))
                {
                    return Err("coordinate range +-2^40".into());
                }
                if a == b {
                    return Err("zero edge including implicit closing seam".into());
                }
            }
        }
    }
    Ok(count)
}
fn overlay(
    sources: &[SourceEdge],
    subject: &[Role],
    clip: Role,
    rule: OverlayRule,
    w: &mut Work<'_>,
) -> Result<Shapes, String> {
    w.tick(sources.len() + 1)?;
    let mut ov = EdgeOverlay::<i64, Provenance>::new(sources.len());
    for (i, e) in sources.iter().enumerate() {
        if !subject.contains(&e.role) && e.role != clip {
            continue;
        }
        ov.add_edge(
            InputEdge {
                a: IntPoint::new(e.a[0], e.a[1]),
                b: IntPoint::new(e.b[0], e.b[1]),
                data: Provenance::one(i),
            },
            if subject.contains(&e.role) {
                ShapeType::Subject
            } else {
                ShapeType::Clip
            },
        );
    }
    // Mature kernel does splitting/booleans. Its calls have no per-step callback;
    // pre/post checks plus <=512 input and owned process deadline bound this probe.
    let output = ov.build_vector_shapes(rule, FillRule::EvenOdd);
    w.tick(1)?;
    let mut count = 0usize;
    for shape in &output {
        for ring in shape {
            count = count.checked_add(ring.len()).ok_or("output overflow")?;
            if count > MAX_OUTPUT_EDGES {
                return Err("output250k budget".into());
            }
        }
    }
    w.tick(count)?;
    let mut out = Vec::new();
    for shape in output {
        let mut ss = Vec::new();
        for ring in shape {
            if ring.len() < 3 {
                return Err("degenerate output ring".into());
            }
            let mut rr = Vec::with_capacity(ring.len());
            for e in ring {
                let a = [e.a.x, e.a.y];
                let b = [e.b.x, e.b.y];
                if a == b
                    || a.iter()
                        .chain(b.iter())
                        .any(|&v| !(-COORD_LIMIT..=COORD_LIMIT).contains(&v))
                {
                    return Err("invalid output edge".into());
                }
                rr.push(BoundaryEdge {
                    a,
                    b,
                    identity: 0,
                    provenance: e.data,
                });
            }
            for i in 0..rr.len() {
                if rr[i].b != rr[(i + 1) % rr.len()].a {
                    return Err("output ring not exactly closed".into());
                }
            }
            ss.push(rr);
        }
        out.push(ss);
    }
    Ok(out)
}
type LineKey = (i64, i64, i128);
fn line(a: Point, b: Point) -> LineKey {
    let mut dx = b[0] - a[0];
    let mut dy = b[1] - a[1];
    let (mut x, mut y) = (dx.abs(), dy.abs());
    while y != 0 {
        (x, y) = (y, x % y);
    }
    dx /= x;
    dy /= x;
    if dx < 0 || (dx == 0 && dy < 0) {
        dx = -dx;
        dy = -dy;
    }
    (
        dx,
        dy,
        a[0] as i128 * dy as i128 - a[1] as i128 * dx as i128,
    )
}
fn align(fg: &mut Shapes, bg: &mut Shapes, w: &mut Work<'_>) -> Result<(), String> {
    let mut lines: BTreeMap<LineKey, BTreeSet<Point>> = BTreeMap::new();
    let mut total = 0usize;
    for shapes in [&*fg, &*bg] {
        for shape in shapes {
            for ring in shape {
                for e in ring {
                    w.tick(1)?;
                    let set = lines.entry(line(e.a, e.b)).or_default();
                    set.insert(e.a);
                    set.insert(e.b);
                }
            }
        }
    }
    for shapes in [fg, bg] {
        for shape in shapes {
            for ring in shape {
                let mut split = Vec::new();
                for e in ring.iter() {
                    w.tick(1)?;
                    let (a, b) = key(e.a, e.b);
                    let set = &lines[&line(e.a, e.b)];
                    let mut pts = Vec::new();
                    for p in set.range(a..=b) {
                        w.tick(1)?;
                        if total
                            .checked_add(pts.len())
                            .is_none_or(|z| z > MAX_OUTPUT_EDGES)
                        {
                            return Err("aligned output250k budget".into());
                        }
                        pts.push(*p);
                    }
                    if pts.len() < 2 {
                        return Err("aligned edge missing endpoints".into());
                    }
                    total += pts.len() - 1;
                    if e.a > e.b {
                        pts.reverse()
                    }
                    for p in pts.windows(2) {
                        split.push(BoundaryEdge {
                            a: p[0],
                            b: p[1],
                            identity: 0,
                            provenance: e.provenance,
                        });
                    }
                }
                *ring = split;
            }
        }
    }
    Ok(())
}
/// All inputs are local even-odd contour sets; vertices have an implicit closing
/// edge (do not repeat the first vertex). Explicit patch geometry only.
pub fn apply_patch(
    foreground: &[Ring],
    background: &[Ring],
    patch: &[Ring],
    w: &mut Work<'_>,
) -> Result<PatchResult, String> {
    let count = validate([foreground, background, patch], w)?;
    let mut sources = Vec::with_capacity(count);
    for (role, rings) in [
        (Role::Foreground, foreground),
        (Role::Background, background),
        (Role::Patch, patch),
    ] {
        for (ri, ring) in rings.iter().enumerate() {
            for i in 0..ring.len() {
                w.tick(1)?;
                sources.push(SourceEdge {
                    role,
                    ring: ri,
                    edge: i,
                    a: ring[i],
                    b: ring[(i + 1) % ring.len()],
                });
            }
        }
    }
    let mut fg = overlay(
        &sources,
        &[Role::Foreground],
        Role::Patch,
        OverlayRule::Union,
        w,
    )?;
    let mut bg = overlay(
        &sources,
        &[Role::Background],
        Role::Patch,
        OverlayRule::Difference,
        w,
    )?;
    align(&mut fg, &mut bg, w)?;
    let mut bykey: BTreeMap<(Point, Point), SharedBoundary> = BTreeMap::new();
    for (is_fg, shapes) in [(true, &fg), (false, &bg)] {
        for shape in shapes {
            for ring in shape {
                for e in ring {
                    w.tick(1)?;
                    let k = key(e.a, e.b);
                    let b = bykey.entry(k).or_insert(SharedBoundary {
                        key: k,
                        foreground: false,
                        background: false,
                        provenance: Provenance([0; 8]),
                    });
                    b.foreground |= is_fg;
                    b.background |= !is_fg;
                    b.provenance = b.provenance.union(e.provenance);
                }
            }
        }
    }
    w.tick(bykey.len())?;
    let ids: BTreeMap<_, _> = bykey.keys().enumerate().map(|(i, k)| (*k, i)).collect();
    let boundaries: Vec<_> = bykey.into_values().collect();
    let mut used = Provenance([0; 8]);
    for shapes in [&mut fg, &mut bg] {
        for shape in shapes {
            for ring in shape {
                for e in ring {
                    w.tick(1)?;
                    e.identity = ids[&key(e.a, e.b)];
                    e.provenance = boundaries[e.identity].provenance;
                    used = used.union(e.provenance);
                }
            }
        }
    }
    w.tick(sources.len() + 1)?;
    let retired_source_ids = (0..sources.len()).filter(|&i| !used.contains(i)).collect();
    Ok(PatchResult {
        foreground: fg,
        background: bg,
        boundaries,
        sources,
        retired_source_ids,
        visits: w.used,
    })
}

/// Additional integer-kernel partition checks; never an image/source authority.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PartitionPatchResult {
    pub result: PatchResult,
}
pub fn apply_partition_patch(
    foreground: &[Ring],
    background: &[Ring],
    patch: &[Ring],
    w: &mut Work<'_>,
) -> Result<PartitionPatchResult, String> {
    let mut result = apply_patch(foreground, background, patch, w)?;
    if !overlay(
        &result.sources,
        &[Role::Foreground],
        Role::Background,
        OverlayRule::Intersect,
        w,
    )?
    .is_empty()
    {
        return Err("baseline foreground/background overlap".into());
    }
    if !overlay(
        &result.sources,
        &[Role::Foreground, Role::Background],
        Role::Patch,
        OverlayRule::InverseDifference,
        w,
    )?
    .is_empty()
    {
        return Err("patch outside baseline two-material domain".into());
    }
    w.tick(result.boundaries.len())?;
    let mut directions = vec![[None, None]; result.boundaries.len()];
    for (is_fg, shapes) in [(true, &result.foreground), (false, &result.background)] {
        for shape in shapes {
            for ring in shape {
                for e in ring {
                    w.tick(1)?;
                    if directions[e.identity][usize::from(!is_fg)]
                        .replace(e.a < e.b)
                        .is_some()
                    {
                        return Err("duplicate material boundary incidence".into());
                    }
                }
            }
        }
    }
    for v in directions {
        w.tick(1)?;
        paired_orientation(v)?;
    }
    result.visits = w.used;
    Ok(PartitionPatchResult { result })
}

fn paired_orientation(v: [Option<bool>; 2]) -> Result<(), String> {
    if matches!(v,[Some(a),Some(b)]if a==b) {
        Err("shared boundary traversal not opposite".into())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod incidence_tests {
    #[test]
    fn same_direction_shared_key_rejected() {
        assert!(super::paired_orientation([Some(true), Some(true)]).is_err());
        assert!(super::paired_orientation([Some(true), Some(false)]).is_ok());
    }
}
