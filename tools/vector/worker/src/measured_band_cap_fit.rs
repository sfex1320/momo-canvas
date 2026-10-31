//! 原闭环索引约束的cap研究拟合；不授权source、物理宽度或画质。
use crate::{Fit, Point, Segment};
use serde::Serialize;
use std::time::{Duration, Instant};
pub const TOLERANCES: [f64; 4] = [0.5, 0.25, 0.125, 0.05];
pub const KERNEL_PRECHARGE: usize = 2_000_000;
#[derive(Debug, Clone, Copy)]
pub struct SideEndpoints {
    pub first: [usize; 2],
    pub second: [usize; 2],
}
#[derive(Debug)]
pub enum Error {
    Input(&'static str),
    Parent(String),
    Budget,
    Deadline,
    Cancelled,
    Kernel(String),
    Invariant(&'static str),
}
pub type Result<T> = std::result::Result<T, Error>;
pub struct Work<'a> {
    pub used: usize,
    pub limit: usize,
    pub deadline: Instant,
    pub parent: Option<&'a mut dyn FnMut(usize) -> std::result::Result<(), String>>,
    pub cancel: Option<&'a dyn Fn() -> bool>,
    pub phase: &'static str,
}
impl Default for Work<'_> {
    fn default() -> Self {
        Self {
            used: 0,
            limit: 64_000_000,
            deadline: Instant::now() + Duration::from_secs(90),
            parent: None,
            cancel: None,
            phase: "init",
        }
    }
}
impl Work<'_> {
    pub fn tick(&mut self, n: usize, phase: &'static str) -> Result<()> {
        self.phase = phase;
        if let Some(p) = self.parent.as_mut() {
            p(n).map_err(Error::Parent)?;
        }
        self.used = self.used.checked_add(n).ok_or(Error::Budget)?;
        if self.used > self.limit.min(64_000_000) {
            return Err(Error::Budget);
        }
        if Instant::now() >= self.deadline {
            return Err(Error::Deadline);
        }
        if self.cancel.is_some_and(|f| f()) {
            return Err(Error::Cancelled);
        }
        Ok(())
    }
}
#[derive(Debug, Serialize)]
pub struct Rational {
    pub n: String,
    pub d: String,
}
#[derive(Debug, Serialize)]
pub struct CapIdentity {
    pub source_indices: [usize; 2],
    pub fit_segment_index: usize,
    pub endpoints: [Point; 2],
    pub endpoint_bits: [[String; 2]; 2],
    pub nonzero_cap_chord: bool,
    pub exact_chord_normal: [Rational; 2],
    pub self_projection: Rational,
    pub evidence_kind: &'static str,
}
#[derive(Debug, Serialize)]
pub struct SourceSpan {
    pub fit_segment_index: usize,
    pub source_start: usize,
    pub source_end: usize,
    pub role: &'static str,
}
#[derive(Debug, Serialize)]
pub struct Candidate {
    pub fit: Fit,
    pub anchors: [usize; 4],
    pub cap_identities: [CapIdentity; 2],
    pub source_spans: Vec<SourceSpan>,
    pub side_protected: [Vec<usize>; 2],
    pub kernel_visits: usize,
    pub kernel_precharged: usize,
    pub mature_measurement_calls: usize,
}
#[derive(Debug, Serialize)]
pub struct Generated {
    pub version: &'static str,
    pub source_snapshot: Vec<Point>,
    pub candidates: Vec<Candidate>,
    pub candidate_count: usize,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
    pub work_precharged: usize,
}
fn key(p: Point) -> (u64, u64) {
    (p.x.to_bits(), p.y.to_bits())
}
fn end(s: &Segment) -> Point {
    match *s {
        Segment::Line { to } | Segment::Cubic { to, .. } => to,
    }
}
fn arc(a: usize, b: usize, n: usize, w: &mut Work<'_>) -> Result<Vec<usize>> {
    let mut out = vec![a];
    let mut i = a;
    while i != b {
        w.tick(1, "source_arc")?;
        i = (i + 1) % n;
        out.push(i);
        if out.len() > n {
            return Err(Error::Input("side cyclic order"));
        }
    }
    Ok(out)
}
fn ratio(x: &num_rational::BigRational) -> Rational {
    Rational {
        n: x.numer().to_string(),
        d: x.denom().to_string(),
    }
}
fn cap_identity(
    source: &[Point],
    indices: [usize; 2],
    segment: usize,
    w: &mut Work<'_>,
) -> Result<CapIdentity> {
    use num_rational::BigRational as R;
    use num_traits::Zero;
    w.tick(20_000, "cap_exact_projection")?;
    let [a, b] = indices.map(|i| source[i]);
    let dx = R::from_float(b.x).ok_or(Error::Invariant("finite cap"))?
        - R::from_float(a.x).ok_or(Error::Invariant("finite cap"))?;
    let dy = R::from_float(b.y).ok_or(Error::Invariant("finite cap"))?
        - R::from_float(a.y).ok_or(Error::Invariant("finite cap"))?;
    let span = &dx * &dx + &dy * &dy;
    if span <= R::zero() {
        return Err(Error::Input("zero cap chord"));
    }
    let bits = |p: Point| {
        [
            format!("{:016x}", p.x.to_bits()),
            format!("{:016x}", p.y.to_bits()),
        ]
    };
    Ok(CapIdentity {
        source_indices: indices,
        fit_segment_index: segment,
        endpoints: [a, b],
        endpoint_bits: [bits(a), bits(b)],
        nonzero_cap_chord: true,
        exact_chord_normal: [ratio(&dx), ratio(&dy)],
        self_projection: ratio(&span),
        evidence_kind: "nonzeroCapChord-self-projection-only",
    })
}
struct Piece {
    segment: Segment,
    start: usize,
    end: usize,
    role: &'static str,
    cap: Option<usize>,
}
fn one(
    source: &[Point],
    arcs: &[Vec<usize>; 2],
    cuts: &[Vec<usize>; 2],
    caps: [[usize; 2]; 2],
    anchors: [usize; 4],
    hard: &[usize],
    t: f64,
    w: &mut Work<'_>,
) -> Result<Candidate> {
    let mut pieces = Vec::new();
    let mut protected = [Vec::new(), Vec::new()];
    let (mut visits, mut measurements, mut prepaid) = (0, 0, 0);
    for side in 0..2 {
        let ids = &arcs[side];
        protected[side] = cuts[side].iter().map(|&i| ids[i]).collect();
        for cut in cuts[side].windows(2) {
            let (lo, hi) = (cut[0], cut[1]);
            w.tick((hi - lo + 1) * 128, "side_allocation")?;
            let points: Vec<_> = ids[lo..=hi].iter().map(|&i| source[i]).collect();
            w.tick(KERNEL_PRECHARGE, "before_side_fit")?;
            prepaid += KERNEL_PRECHARGE;
            let c = crate::shared_tangent::candidate(&points, t, &[]).map_err(Error::Kernel)?;
            w.tick(1, "after_side_fit")?;
            if c.end_indices.len() != c.fit.segments.len()
                || c.fit.segments.is_empty()
                || c.fit.segments.len() > points.len() - 1
                || key(c.fit.start) != key(points[0])
                || c.protected.iter().any(|&j| j >= points.len())
            {
                return Err(Error::Invariant("mature mapping shape"));
            }
            visits += c.visits;
            measurements += c.measurement_calls;
            protected[side].extend(c.protected.iter().map(|&j| ids[lo + j]));
            let mut previous = 0;
            for (segment, &j) in c.fit.segments.into_iter().zip(&c.end_indices) {
                w.tick(1, "side_mapping")?;
                if j <= previous || j >= points.len() {
                    return Err(Error::Invariant("mature source mapping"));
                }
                pieces.push(Piece {
                    segment,
                    start: ids[lo + previous],
                    end: ids[lo + j],
                    role: if side == 0 { "firstSide" } else { "secondSide" },
                    cap: None,
                });
                previous = j;
            }
            if previous != points.len() - 1
                || key(end(&pieces.last().unwrap().segment)) != key(source[ids[hi]])
            {
                return Err(Error::Invariant("side endpoint identity"));
            }
        }
        protected[side].sort_unstable();
        protected[side].dedup();
        pieces.push(Piece {
            segment: Segment::Line {
                to: source[caps[side][1]],
            },
            start: caps[side][0],
            end: caps[side][1],
            role: "cap",
            cap: Some(side),
        });
    }
    let start = pieces
        .iter()
        .position(|p| p.start == 0)
        .ok_or(Error::Invariant("original seam not anchored"))?;
    pieces.rotate_left(start);
    let n = source.len() - 1;
    let mut cursor = 0;
    let mut spans = Vec::with_capacity(pieces.len());
    let mut cap_segments = [usize::MAX; 2];
    for (i, p) in pieces.iter().enumerate() {
        w.tick(1, "complete_mapping")?;
        if p.start != cursor % n {
            return Err(Error::Invariant("source order"));
        }
        let finish = if p.end == 0 { n } else { p.end };
        if finish <= cursor || finish > n {
            return Err(Error::Invariant("source complete partition"));
        }
        spans.push(SourceSpan {
            fit_segment_index: i,
            source_start: cursor,
            source_end: finish,
            role: p.role,
        });
        cursor = finish;
        if let Some(k) = p.cap {
            if cap_segments[k] != usize::MAX {
                return Err(Error::Invariant("duplicate cap"));
            }
            cap_segments[k] = i;
        }
    }
    if cursor != n
        || cap_segments.contains(&usize::MAX)
        || key(end(&pieces.last().unwrap().segment)) != key(source[0])
    {
        return Err(Error::Invariant("full closure/caps"));
    }
    let segments: Vec<_> = pieces.into_iter().map(|p| p.segment).collect();
    for &i in anchors.iter().chain(hard).chain(std::iter::once(&0)) {
        if !segments.iter().any(|s| key(end(s)) == key(source[i])) {
            return Err(Error::Invariant("hard anchor lost"));
        }
    }
    w.tick(KERNEL_PRECHARGE, "before_full_measure")?;
    let m = crate::measure(source, &segments, t).map_err(Error::Kernel)?;
    w.tick(1, "after_full_measure")?;
    if [m.0, m.1, m.2, m.3].iter().any(|x| !x.is_finite()) || m.0 > t {
        return Err(Error::Invariant("complete mature measure"));
    }
    let identities = [
        cap_identity(source, caps[0], cap_segments[0], w)?,
        cap_identity(source, caps[1], cap_segments[1], w)?,
    ];
    Ok(Candidate {
        fit: Fit {
            start: source[0],
            segments,
            max_error: m.0,
            p95_error: m.1,
            sampling_step: m.2,
            convergence_delta: m.3,
            tolerance: t,
        },
        anchors,
        cap_identities: identities,
        source_spans: spans,
        side_protected: protected,
        kernel_visits: visits,
        kernel_precharged: prepaid,
        mature_measurement_calls: measurements + 1,
    })
}
pub fn fit_cap_preserving(
    source: &[Point],
    sides: SideEndpoints,
    hard: &[usize],
    w: &mut Work<'_>,
) -> Result<Generated> {
    use std::collections::BTreeSet;
    w.tick(1, "preflight")?;
    if !(5..=513).contains(&source.len()) || hard.len() > 512 {
        return Err(Error::Input("complete closed band count"));
    }
    let n = source.len() - 1;
    let anchors = [
        sides.first[0],
        sides.first[1],
        sides.second[0],
        sides.second[1],
    ];
    if anchors.iter().any(|&i| i >= n)
        || anchors.iter().copied().collect::<BTreeSet<_>>().len() != 4
        || hard.iter().any(|&i| i >= n)
    {
        return Err(Error::Input("endpoint/hard index"));
    }
    if (anchors[1] + 1) % n != anchors[2] || (anchors[3] + 1) % n != anchors[0] {
        return Err(Error::Input("caps must be adjacent original edges"));
    }
    w.tick(source.len() * 256, "input_allocation")?;
    let mut seen = BTreeSet::new();
    for (i, &p) in source.iter().enumerate() {
        w.tick(1, "input_point")?;
        if [p.x, p.y]
            .iter()
            .any(|&v| !v.is_finite() || v.abs() > 65552. || (v == 0. && v.is_sign_negative()))
        {
            return Err(Error::Input("finite coordinate domain or negative zero"));
        }
        if i < n && !seen.insert(key(p)) {
            return Err(Error::Input("repeated source point"));
        }
    }
    if key(source[0]) != key(source[n]) {
        return Err(Error::Input("exact closure"));
    }
    let arcs = [
        arc(anchors[0], anchors[1], n, w)?,
        arc(anchors[2], anchors[3], n, w)?,
    ];
    if arcs.iter().any(|x| x.len() < 2) || arcs[0].len() + arcs[1].len() != n {
        return Err(Error::Input("complete two-side partition"));
    }
    let _scope =
        crate::optional_budget::Scope::new(w.deadline.saturating_duration_since(Instant::now()));
    let mut cuts = [Vec::new(), Vec::new()];
    for side in 0..2 {
        let ids = &arcs[side];
        let points: Vec<_> = ids.iter().map(|&i| source[i]).collect();
        let hard_local: Vec<_> = ids
            .iter()
            .enumerate()
            .filter_map(|(j, &i)| (i == 0 || hard.contains(&i)).then_some(j))
            .collect();
        w.tick(KERNEL_PRECHARGE, "before_stable_corners")?;
        cuts[side] =
            crate::shared_tangent::stable_indices(&points, &hard_local).map_err(Error::Kernel)?;
        w.tick(1, "after_stable_corners")?;
        if cuts[side].first() != Some(&0)
            || cuts[side].last() != Some(&(points.len() - 1))
            || cuts[side].windows(2).any(|p| p[0] >= p[1])
        {
            return Err(Error::Invariant("stable corner partition"));
        }
    }
    let mut candidates = Vec::with_capacity(4);
    for t in TOLERANCES {
        w.tick(1, "candidate")?;
        candidates.push(one(
            source,
            &arcs,
            &cuts,
            [[anchors[1], anchors[2]], [anchors[3], anchors[0]]],
            anchors,
            hard,
            t,
            w,
        )?);
    }
    let precharged = 2 * KERNEL_PRECHARGE
        + 4 * KERNEL_PRECHARGE
        + candidates
            .iter()
            .map(|c| c.kernel_precharged)
            .sum::<usize>();
    w.tick(1, "commit")?;
    Ok(Generated {
        version: "measured-band-explicit-cap-mature-fit-v1",
        source_snapshot: source.to_vec(),
        candidate_count: candidates.len(),
        candidates,
        source_approved: false,
        physical_width_approved: false,
        design_endpoints_approved: false,
        quality_accepted: false,
        work_precharged: precharged,
    })
}

#[cfg(test)]
#[path = "measured_band_cap_fit_tests.rs"]
mod tests;
