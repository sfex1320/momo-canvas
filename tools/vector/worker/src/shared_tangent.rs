//! W-only候选。完整原source/Doc门由宿主原样复核；不更改产品。
use crate::{Fit, Point, Segment};
use std::collections::BTreeSet;
const MAX_WORK: usize = 2_000_000;
const LEGACY_MAX_SEGMENTS: usize = 512;
const MAX_SEGMENTS: usize = 4096;
const MAX_DEPTH: usize = 32;
const LEGACY_MAX_MEASUREMENTS: usize = 2048;
const MAX_MEASUREMENTS: usize = 16_384;
/// 仅按已验证原测量折线复杂度分配容量，不改变拟合/误差/访问门。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Capacity {
    segments: usize,
    measurements: usize,
}
fn capacity_for_source(source_len: usize) -> Result<Capacity, String> {
    if !(2..=100_000).contains(&source_len) {
        return Err("有序容量的原测量点数不合法".into());
    }
    let segments = (source_len - 1).clamp(LEGACY_MAX_SEGMENTS, MAX_SEGMENTS);
    let measurements = segments
        .checked_mul(4)
        .ok_or("有序容量溢出")?
        .clamp(LEGACY_MAX_MEASUREMENTS, MAX_MEASUREMENTS);
    Ok(Capacity {
        segments,
        measurements,
    })
}
fn sub(a: Point, b: Point) -> Point {
    Point {
        x: a.x - b.x,
        y: a.y - b.y,
    }
}
fn add(a: Point, b: Point) -> Point {
    Point {
        x: a.x + b.x,
        y: a.y + b.y,
    }
}
fn scale(a: Point, t: f64) -> Point {
    Point {
        x: a.x * t,
        y: a.y * t,
    }
}
fn dot(a: Point, b: Point) -> f64 {
    a.x * b.x + a.y * b.y
}
fn length(a: Point) -> f64 {
    a.x.hypot(a.y)
}
fn key(p: Point) -> (u64, u64) {
    (p.x.to_bits(), p.y.to_bits())
}
fn endpoint(s: &Segment) -> Point {
    match *s {
        Segment::Line { to } | Segment::Cubic { to, .. } => to,
    }
}
struct Work {
    used: usize,
}
impl Work {
    fn charge(&mut self, n: usize) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.used = self.used.checked_add(n).ok_or("有序访问溢出")?;
        if self.used > MAX_WORK {
            return Err("有序候选访问超过2M".into());
        }
        Ok(())
    }
}
fn arm(
    points: &[Point],
    i: usize,
    span: f64,
    left: bool,
    work: &mut Work,
) -> Result<Option<Point>, String> {
    let mut at = points[i];
    let mut remaining = span;
    let mut j = i;
    loop {
        work.charge(1)?;
        let k = if left {
            let Some(k) = j.checked_sub(1) else {
                return Ok(None);
            };
            k
        } else {
            if j + 1 >= points.len() {
                return Ok(None);
            }
            j + 1
        };
        let b = points[k];
        let d = length(sub(b, at));
        if d >= remaining && d > 0. {
            return Ok(Some(add(at, scale(sub(b, at), remaining / d))));
        }
        remaining -= d;
        at = b;
        j = k;
    }
}
fn cosine(a: Point, b: Point, c: Point) -> Option<f64> {
    let (u, v) = (sub(b, a), sub(c, b));
    let n = length(u) * length(v);
    (n > 1e-10).then_some(dot(u, v) / n)
}
fn validate_hard(source_len: usize, hard: &[usize]) -> Result<(), String> {
    if hard.len() > 100_000 {
        return Err("稳定角保护数量超限".into());
    }
    if hard.iter().any(|&i| i >= source_len) {
        return Err("稳定角输入不合法".into());
    }
    Ok(())
}
pub fn stable_indices(source: &[Point], hard: &[usize]) -> Result<Vec<usize>, String> {
    stable_with_work(source, hard, &mut Work { used: 0 })
}
// 闭环臂最多走一圈；数组seam不是几何端点，零长段也逐步计费。
fn closed_arm(
    points: &[Point],
    i: usize,
    span: f64,
    left: bool,
    work: &mut Work,
) -> Result<Option<Point>, String> {
    let n = points.len() - 1;
    let mut at = points[i];
    let mut remaining = span;
    let mut j = i;
    for _ in 0..n {
        work.charge(1)?;
        let k = if left {
            if j == 0 { n - 1 } else { j - 1 }
        } else {
            if j + 1 == n { 0 } else { j + 1 }
        };
        let b = points[k];
        let d = length(sub(b, at));
        if d >= remaining && d > 0. {
            return Ok(Some(add(at, scale(sub(b, at), remaining / d))));
        }
        remaining -= d;
        at = b;
        j = k;
    }
    Ok(None)
}
fn closed_stable_with_work(
    source: &[Point],
    hard: &[usize],
    work: &mut Work,
) -> Result<Vec<usize>, String> {
    let n = source.len() - 1;
    let mut indices = BTreeSet::from([0, n]);
    indices.extend(hard.iter().copied());
    for i in 0..n {
        work.charge(1)?;
        let previous = if i == 0 { n - 1 } else { i - 1 };
        let next = if i + 1 == n { 0 } else { i + 1 };
        if cosine(source[previous], source[i], source[next]).is_none_or(|v| v >= 0.35) {
            continue;
        }
        let mut keep = true;
        for span in [2., 4., 8.] {
            let (a, b) = (
                closed_arm(source, i, span, true, work)?,
                closed_arm(source, i, span, false, work)?,
            );
            if let (Some(a), Some(b)) = (a, b) {
                if cosine(a, source[i], b).is_none_or(|v| v >= 0.35) {
                    keep = false;
                    break;
                }
            } else {
                // 实际一圈仍不足该尺度时继续保守；不因数组边界缺臂。
                break;
            }
        }
        if keep {
            indices.insert(i);
        }
    }
    Ok(indices.into_iter().collect())
}
fn stable_with_work(
    source: &[Point],
    hard: &[usize],
    work: &mut Work,
) -> Result<Vec<usize>, String> {
    if source.len() < 2 || source.len() > 100_000 {
        return Err("稳定角输入不合法".into());
    }
    validate_hard(source.len(), hard)?;
    work.charge(hard.len())?;
    if key(source[0]) == key(*source.last().unwrap()) {
        return closed_stable_with_work(source, hard, work);
    }
    let mut indices = BTreeSet::from([0, source.len() - 1]);
    indices.extend(hard.iter().copied());
    for i in 1..source.len() - 1 {
        work.charge(1)?;
        if cosine(source[i - 1], source[i], source[i + 1]).is_none_or(|v| v >= 0.35) {
            continue;
        }
        let mut keep = true;
        for span in [2., 4., 8.] {
            let (a, b) = (
                arm(source, i, span, true, work)?,
                arm(source, i, span, false, work)?,
            );
            if let (Some(a), Some(b)) = (a, b) {
                if cosine(a, source[i], b).is_none_or(|v| v >= 0.35) {
                    keep = false;
                    break;
                }
            } else {
                break;
            }
        }
        if keep {
            indices.insert(i);
        }
    }
    Ok(indices.into_iter().collect())
}

fn unit(v: Point) -> Option<Point> {
    let n = length(v);
    (n.is_finite() && n > 0.).then(|| scale(v, 1. / n))
}
fn aligned(a: Point, b: Point, degrees: f64) -> bool {
    let c = a.x * b.y - a.y * b.x;
    let d = dot(a, b);
    length(a) > 0.
        && length(b) > 0.
        && c.is_finite()
        && d.is_finite()
        && d > 0.
        && c.abs().atan2(d).to_degrees() <= degrees
}
fn arc_sample(
    points: &[Point],
    positions: &[f64],
    s: f64,
    work: &mut Work,
) -> Result<Point, String> {
    let mut lo = 0usize;
    let mut hi = positions.len() - 1;
    while lo + 1 < hi {
        work.charge(1)?;
        let middle = (lo + hi) / 2;
        if positions[middle] <= s {
            lo = middle
        } else {
            hi = middle
        }
    }
    let distance = positions[hi] - positions[lo];
    Ok(if distance > 0. {
        add(
            points[lo],
            scale(
                sub(points[hi], points[lo]),
                ((s - positions[lo]) / distance).clamp(0., 1.),
            ),
        )
    } else {
        points[lo]
    })
}
// 每个固定保护跨度只建立一次弧长切线，不按递归子span重新估计。
fn field_interval(
    indices: &[usize],
    seed: &[Point],
    incoming: &mut [Option<Point>],
    outgoing: &mut [Option<Point>],
    work: &mut Work,
) -> Result<(), String> {
    let points = indices.iter().map(|&i| seed[i]).collect::<Vec<_>>();
    work.charge(indices.len())?;
    let mut positions = vec![0.];
    for pair in points.windows(2) {
        work.charge(1)?;
        positions.push(positions.last().unwrap() + length(sub(pair[1], pair[0])));
    }
    let total = *positions.last().unwrap();
    let d = 2f64.min(total / 4.);
    if d <= 0. {
        return Err("保护跨度没有可定义的切线".into());
    }
    for (k, &i) in indices.iter().enumerate() {
        work.charge(1)?;
        let a = arc_sample(&points, &positions, (positions[k] - d).max(0.), work)?;
        let b = arc_sample(&points, &positions, (positions[k] + d).min(total), work)?;
        let t = unit(sub(b, a)).ok_or("全局种子切向退化")?;
        if k > 0 {
            incoming[i] = Some(t)
        }
        if k + 1 < indices.len() {
            outgoing[i] = Some(t)
        }
    }
    Ok(())
}
fn seam_corner(source: &[Point], work: &mut Work) -> Result<bool, String> {
    let n = source.len() - 1;
    if cosine(source[n - 1], source[0], source[1]).is_none_or(|c| c >= 0.35) {
        return Ok(false);
    }
    let mut cycle = Vec::with_capacity(n * 3);
    for _ in 0..3 {
        for &p in &source[..n] {
            work.charge(1)?;
            cycle.push(p)
        }
    }
    for d in [2., 4., 8.] {
        let (a, b) = (
            arm(&cycle, n, d, true, work)?,
            arm(&cycle, n, d, false, work)?,
        );
        if let (Some(a), Some(b)) = (a, b) {
            if cosine(a, source[0], b).is_none_or(|c| c >= 0.35) {
                return Ok(false);
            }
        } else {
            return Ok(true);
        }
    }
    Ok(true)
}
fn tangent_field(
    seed: &[Point],
    protected: &[usize],
    free_seam: bool,
    work: &mut Work,
) -> Result<(Vec<Option<Point>>, Vec<Option<Point>>), String> {
    let n = seed.len();
    let mut incoming = vec![None; n];
    let mut outgoing = vec![None; n];
    for cuts in protected.windows(2) {
        let indices = (cuts[0]..=cuts[1]).collect::<Vec<_>>();
        field_interval(&indices, seed, &mut incoming, &mut outgoing, work)?;
    }
    if free_seam {
        let internal = protected
            .iter()
            .copied()
            .filter(|&i| i > 0 && i + 1 < n)
            .collect::<Vec<_>>();
        work.charge(protected.len())?;
        if let (Some(&first), Some(&last)) = (internal.first(), internal.last()) {
            let indices = (last..n - 1).chain(0..=first).collect::<Vec<_>>();
            field_interval(&indices, seed, &mut incoming, &mut outgoing, work)?;
        } else {
            let mut positions = vec![0.];
            for pair in seed.windows(2) {
                work.charge(1)?;
                positions.push(positions.last().unwrap() + length(sub(pair[1], pair[0])));
            }
            let total = *positions.last().unwrap();
            let d = 2f64.min(total / 4.);
            if d <= 0. {
                return Err("自由闭环没有切向".into());
            }
            for i in 0..n - 1 {
                work.charge(1)?;
                let a = arc_sample(seed, &positions, (positions[i] - d).rem_euclid(total), work)?;
                let b = arc_sample(seed, &positions, (positions[i] + d).rem_euclid(total), work)?;
                let t = unit(sub(b, a)).ok_or("循环种子切向退化")?;
                incoming[i] = Some(t);
                outgoing[i] = Some(t);
            }
        }
        incoming[n - 1] = incoming[0];
        outgoing[n - 1] = outgoing[0];
    }
    Ok((incoming, outgoing))
}
pub fn ordered(start: Point, c1: Point, c2: Point, end: Point) -> bool {
    let chord = sub(end, start);
    let n = dot(chord, chord);
    let p1 = dot(sub(c1, start), chord);
    let p2 = dot(sub(c2, start), chord);
    [n, p1, p2].iter().all(|v| v.is_finite()) && n > 0. && 0. <= p1 && p1 <= p2 && p2 <= n
}
fn at(start: Point, s: &Segment, t: f64) -> Point {
    match *s {
        Segment::Line { to } => add(start, scale(sub(to, start), t)),
        Segment::Cubic {
            control1: a,
            control2: b,
            to: c,
        } => add(
            add(
                scale(start, (1. - t).powi(3)),
                scale(a, 3. * (1. - t).powi(2) * t),
            ),
            add(scale(b, 3. * (1. - t) * t * t), scale(c, t.powi(3))),
        ),
    }
}
// 以正柄长h1/h2为变量：h>=0,d1*h1+d2*h2<=|D|²。d=0无需除零。
fn solve(points: &[Point], t1: Point, t2: Point, work: &mut Work) -> Result<Vec<Segment>, String> {
    let (first, last) = (points[0], *points.last().unwrap());
    let chord = sub(last, first);
    let n = dot(chord, chord);
    if n <= 0. || !n.is_finite() {
        return Ok(vec![]);
    }
    let (d1, d2) = (dot(t1, chord), dot(t2, chord));
    if d1 < 0. || d2 < 0. {
        return Ok(vec![]);
    }
    let mut times = vec![0.];
    let mut total = 0.;
    for pair in points.windows(2) {
        work.charge(1)?;
        total += length(sub(pair[1], pair[0]));
        times.push(total)
    }
    if total <= 0. || !total.is_finite() {
        return Ok(vec![]);
    }
    let (mut aa, mut ab, mut bb, mut ar, mut br) = (0., 0., 0., 0., 0.);
    for (&p, &s) in points.iter().zip(&times) {
        work.charge(1)?;
        let t = s / total;
        let b1 = 3. * (1. - t).powi(2) * t;
        let b2 = 3. * (1. - t) * t * t;
        let base = add(
            scale(first, (1. - t).powi(3) + b1),
            scale(last, b2 + t.powi(3)),
        );
        let (a, b, r) = (scale(t1, b1), scale(t2, -b2), sub(p, base));
        aa += dot(a, a);
        ab += dot(a, b);
        bb += dot(b, b);
        ar += dot(a, r);
        br += dot(b, r);
    }
    if ![aa, ab, bb, ar, br].iter().all(|v| v.is_finite()) {
        return Ok(vec![]);
    }
    let mut choices = vec![];
    let det = aa * bb - ab * ab;
    if det > 0. {
        choices.push(((ar * bb - br * ab) / det, (br * aa - ar * ab) / det));
    }
    if aa > 0. {
        choices.push((
            (ar / aa).clamp(0., if d1 > 0. { n / d1 } else { f64::INFINITY }),
            0.,
        ));
    }
    if bb > 0. {
        choices.push((
            0.,
            (br / bb).clamp(0., if d2 > 0. { n / d2 } else { f64::INFINITY }),
        ));
    }
    if d1 > 0. && d2 > 0. {
        let r = d1 / d2;
        let z = n / d2;
        let denominator = aa - 2. * ab * r + bb * r * r;
        if denominator > 0. {
            let h = ((ar - br * r - ab * z + bb * r * z) / denominator).clamp(0., n / d1);
            choices.push((h, (n - d1 * h) / d2));
        }
    } else if d1 == 0. && d2 > 0. && aa > 0. {
        let h2 = n / d2;
        choices.push((((ar - ab * h2) / aa).max(0.), h2));
    } else if d2 == 0. && d1 > 0. && bb > 0. {
        let h1 = n / d1;
        choices.push((h1, ((br - ab * h1) / bb).max(0.)));
    }
    let construct = |h1: f64, h2: f64| -> Option<Segment> {
        if !h1.is_finite() || !h2.is_finite() || h1 <= 0. || h2 <= 0. || d1 * h1 + d2 * h2 > n {
            return None;
        }
        let c1 = add(first, scale(t1, h1));
        let c2 = sub(last, scale(t2, h2));
        if !ordered(first, c1, c2, last)
            || !aligned(sub(c1, first), t1, 0.05)
            || !aligned(sub(last, c2), t2, 0.05)
        {
            return None;
        }
        Some(Segment::Cubic {
            control1: c1,
            control2: c2,
            to: last,
        })
    };
    let mut best = None;
    let mut minimum = f64::INFINITY;
    for (h1, h2) in choices {
        work.charge(1)?;
        if let Some(s) = construct(h1, h2) {
            let mut error = 0.;
            for (&p, &t) in points.iter().zip(&times) {
                work.charge(1)?;
                let delta = sub(p, at(first, &s, t / total));
                error += dot(delta, delta)
            }
            if error.is_finite() && error < minimum {
                minimum = error;
                best = Some(s)
            }
        }
    }
    let mut results = best.into_iter().collect::<Vec<_>>();
    // 单一解析后备：每端投影至多n/3，正柄且总投影严格有余量，不扫描柄长。
    let h = if d1 + d2 > 0. {
        (n.sqrt() / 3.).min(n / (3. * (d1 + d2)))
    } else {
        n.sqrt() / 3.
    };
    if let Some(s) = construct(h, h) {
        if !results.contains(&s) {
            results.push(s)
        }
    }
    Ok(results)
}
struct Builder<'a> {
    source: &'a [Point],
    seed: &'a [Point],
    incoming: &'a [Option<Point>],
    outgoing: &'a [Option<Point>],
    tolerance: f64,
    source_tolerance: f64,
    output: Vec<Segment>,
    end_indices: Vec<usize>,
    work: Work,
    measurements: usize,
    capacity: Capacity,
}
fn original_line_is_monotone(points: &[Point], work: &mut Work) -> Result<bool, String> {
    let (first, last) = (points[0], *points.last().unwrap());
    let chord = sub(last, first);
    if chord.x == 0. && chord.y == 0. {
        return Ok(false);
    }
    let axis = |p: Point| {
        if chord.x.abs() >= chord.y.abs() {
            p.x
        } else {
            p.y
        }
    };
    let (from, to) = (axis(first), axis(last));
    let mut previous = from;
    let core = |p: Point| inkvec_core::Point::new(p.x, p.y);
    for &p in points {
        work.charge(1)?;
        let at = axis(p);
        if inkvec_core::predicates::orient2d(core(first), core(last), core(p)) != 0.
            || at < from.min(to)
            || at > from.max(to)
            || (to > from && at < previous)
            || (to < from && at > previous)
        {
            return Ok(false);
        }
        previous = at;
    }
    Ok(true)
}
impl Builder<'_> {
    fn measure(
        &mut self,
        p: &[Point],
        s: &[Segment],
        t: f64,
    ) -> Result<(f64, f64, f64, f64), String> {
        self.measurements += 1;
        if self.measurements > self.capacity.measurements {
            return Err(format!(
                "有序候选超过{}次独立测量调用",
                self.capacity.measurements
            ));
        }
        crate::measure(p, s, t)
    }
    fn push(&mut self, s: Segment, b: usize) -> Result<(), String> {
        if self.output.len() >= self.capacity.segments {
            return Err(format!("有序候选超过{}段", self.capacity.segments));
        }
        self.output.push(s);
        self.end_indices.push(b);
        Ok(())
    }
    fn span(&mut self, a: usize, b: usize, depth: usize) -> Result<(), String> {
        self.work.charge(1)?;
        if depth > MAX_DEPTH {
            return Err("有序细分超过32层".into());
        }
        if a >= b {
            return Err("有序细分索引不前进".into());
        }
        self.work.charge(b - a + 1)?;
        let points = self.seed[a..=b].to_vec();
        let chord = sub(points[points.len() - 1], points[0]);
        let n = dot(chord, chord);
        if n == 0. {
            if b == a + 1 {
                return Err(format!("相邻anchor重合且无切线: {a}..{b}"));
            }
            let split = (1..points.len() - 1)
                .max_by(|&i, &j| {
                    length(sub(points[i], points[0])).total_cmp(&length(sub(points[j], points[0])))
                })
                .unwrap();
            self.work.charge(points.len())?;
            self.span(a, a + split, depth + 1)?;
            return self.span(a + split, b, depth + 1);
        }
        let (t1, t2) = (
            self.outgoing[a].ok_or("起始全局切线缺失")?,
            self.incoming[b].ok_or("终止全局切线缺失")?,
        );
        let line = Segment::Line { to: self.seed[b] };
        if aligned(chord, t1, 0.05)
            && aligned(chord, t2, 0.05)
            && original_line_is_monotone(&self.source[a..=b], &mut self.work)?
            && self
                .measure(&points, std::slice::from_ref(&line), self.tolerance)?
                .0
                <= self.tolerance
        {
            return self.push(line, b);
        }
        let candidates = solve(&points, t1, t2, &mut self.work)?;
        for s in &candidates {
            if self
                .measure(&points, std::slice::from_ref(s), self.tolerance)?
                .0
                <= self.tolerance
            {
                return self.push(s.clone(), b);
            }
            // 仍为同一解析候选；用真实seed起点复测完整原source跨度，
            // 不把seed误差预算扩成原误差门，也不替换任何测量源点。
            self.measurements += 1;
            if self.measurements > self.capacity.measurements {
                return Err(format!(
                    "有序候选超过{}次独立测量调用",
                    self.capacity.measurements
                ));
            }
            let measured = crate::measure_from_start(
                &self.source[a..=b],
                self.seed[a],
                std::slice::from_ref(s),
                self.source_tolerance,
            )?;
            if measured.0 <= self.source_tolerance {
                return self.push(s.clone(), b);
            }
        }
        if b == a + 1 {
            return Err(format!(
                "两点span无法同时满足共享非零切线/有序/原内门: {a}..{b}"
            ));
        }
        let mut maximum = -1.;
        let mut split = points.len() / 2;
        let mut cumulative = 0.;
        let total = points
            .windows(2)
            .map(|p| length(sub(p[1], p[0])))
            .sum::<f64>();
        self.work.charge(points.len())?;
        for i in 1..points.len() - 1 {
            self.work.charge(1)?;
            cumulative += length(sub(points[i], points[i - 1]));
            let expected = if let Some(s) = candidates.first() {
                at(
                    points[0],
                    s,
                    if total > 0. { cumulative / total } else { 0. },
                )
            } else {
                let t = (dot(sub(points[i], points[0]), chord) / n).clamp(0., 1.);
                add(points[0], scale(chord, t))
            };
            let error = length(sub(points[i], expected));
            if error > maximum {
                maximum = error;
                split = i;
            }
        }
        self.span(a, a + split, depth + 1)?;
        self.span(a + split, b, depth + 1)
    }
}
fn forward(start: Point, s: &Segment, left: bool) -> Option<Point> {
    match *s {
        Segment::Line { to } => unit(sub(to, start)),
        Segment::Cubic {
            control1,
            control2,
            to,
        } => unit(if left {
            sub(control1, start)
        } else {
            sub(to, control2)
        }),
    }
}
pub struct Candidate {
    pub fit: Fit,
    pub protected: Vec<usize>,
    pub visits: usize,
    pub measurement_calls: usize,
    pub max_seed_shift: f64,
    pub end_indices: Vec<usize>,
    pub free_seam: bool,
}
pub fn candidate(
    source: &[Point],
    original_tolerance: f64,
    hard: &[usize],
) -> Result<Candidate, String> {
    candidate_kind(source, original_tolerance, hard, false)
}
pub(crate) fn schneider_candidate(
    source: &[Point],
    original_tolerance: f64,
    hard: &[usize],
) -> Result<Candidate, String> {
    candidate_kind(source, original_tolerance, hard, true)
}
fn candidate_kind(
    source: &[Point],
    original_tolerance: f64,
    hard: &[usize],
    schneider: bool,
) -> Result<Candidate, String> {
    if !(2..=100_000).contains(&source.len())
        || !original_tolerance.is_finite()
        || !(0.05..=2.).contains(&original_tolerance)
        || source.iter().any(|p| {
            !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > 65552. || p.y.abs() > 65552.
        })
    {
        return Err("有序源输入不合法".into());
    }
    validate_hard(source.len(), hard)?;
    let capacity = capacity_for_source(source.len())?;
    let mut work = Work { used: 0 };
    work.charge(source.len())?;
    let mut hard_all = hard.to_vec();
    let closed = key(source[0]) == key(*source.last().unwrap());
    let mut by = std::collections::BTreeMap::new();
    for (i, &p) in source.iter().enumerate() {
        work.charge(1)?;
        by.entry(key(p)).or_insert_with(Vec::new).push(i);
    }
    for indices in by.values() {
        work.charge(indices.len())?;
        let mut repeated = indices.len() > 3;
        if !repeated {
            for &i in indices {
                for &j in indices {
                    work.charge(1)?;
                    if i.abs_diff(j) > 1
                        && !(closed && i.min(j) == 0 && i.max(j) + 1 == source.len())
                    {
                        repeated = true;
                    }
                }
            }
        }
        if repeated {
            hard_all.extend(indices.iter().copied());
        }
    }
    hard_all.sort_unstable();
    hard_all.dedup();
    let protected = stable_with_work(source, &hard_all, &mut work)?;
    work.charge(source.len())?;
    let mut seed = source.to_vec();
    let hard_set = protected.iter().copied().collect::<BTreeSet<_>>();
    let mut max_seed_shift = 0f64;
    let radius = original_tolerance * 0.5;
    if !schneider {
        for i in 1..source.len() - 1 {
            work.charge(1)?;
            if !hard_set.contains(&i) {
                let q = scale(
                    add(add(source[i - 1], scale(source[i], 2.)), source[i + 1]),
                    0.25,
                );
                let delta = sub(q, source[i]);
                let scale_factor = (radius / length(delta)).min(1.);
                seed[i] = add(source[i], scale(delta, scale_factor));
                for _ in 0..16 {
                    work.charge(1)?;
                    if length(sub(seed[i], source[i])) <= radius {
                        break;
                    }
                    let d = sub(seed[i], source[i]);
                    if d.x.abs() >= d.y.abs() {
                        seed[i].x = if d.x > 0. {
                            seed[i].x.next_down()
                        } else {
                            seed[i].x.next_up()
                        };
                    } else {
                        seed[i].y = if d.y > 0. {
                            seed[i].y.next_down()
                        } else {
                            seed[i].y.next_up()
                        };
                    }
                }
                let moved = length(sub(seed[i], source[i]));
                if moved > radius {
                    return Err("候选种子实际位移超过半tol".into());
                }
                max_seed_shift = max_seed_shift.max(moved);
            }
        }
    }
    let free_seam = closed
        && !hard_all.contains(&0)
        && !hard_all.contains(&(source.len() - 1))
        && !seam_corner(source, &mut work)?;
    let (incoming, outgoing) = tangent_field(&seed, &protected, free_seam, &mut work)?;
    let mut builder = Builder {
        source,
        seed: &seed,
        incoming: &incoming,
        outgoing: &outgoing,
        tolerance: original_tolerance * 7. / 16.,
        source_tolerance: original_tolerance,
        output: vec![],
        end_indices: vec![],
        work,
        measurements: 0,
        capacity,
    };
    if schneider {
        let generated = crate::adapter::fit_segments(
            &seed,
            &protected,
            &incoming,
            &outgoing,
            original_tolerance * 0.25,
            &mut |n| builder.work.charge(n),
        )?;
        builder.output = generated.segments;
        builder.end_indices = generated.end_indices;
    } else {
        for cut in protected.windows(2) {
            builder.span(cut[0], cut[1], 0)?;
        }
    }
    let mut starts = vec![];
    let mut start = source[0];
    for s in &builder.output {
        starts.push(start);
        if let Segment::Cubic {
            control1,
            control2,
            to,
        } = *s
        {
            if !ordered(start, control1, control2, to) {
                return Err("有序投影复检失败".into());
            }
            if forward(start, s, true).is_none() || forward(start, s, false).is_none() {
                return Err("最终C一阶导数为零".into());
            }
            let c = |p: Point| inkvec_core::Point::new(p.x, p.y);
            if inkvec_fit::curves::cubic_self_intersects(c(start), c(control1), c(control2), c(to))
            {
                return Err("原上游仍指出单C自交".into());
            }
        }
        start = endpoint(s);
    }
    for j in 0..builder.output.len().saturating_sub(1) {
        builder.work.charge(1)?;
        if !hard_set.contains(&builder.end_indices[j]) {
            let a = forward(starts[j], &builder.output[j], false).ok_or("接缝入射一阶退化")?;
            let b =
                forward(starts[j + 1], &builder.output[j + 1], true).ok_or("接缝出射一阶退化")?;
            if !aligned(a, b, 0.1) {
                return Err("最终非保护切线偏角超过0.1度".into());
            }
        }
    }
    if free_seam {
        let last = builder.output.len() - 1;
        let a = forward(starts[last], &builder.output[last], false).ok_or("闭合入射退化")?;
        let b = forward(starts[0], &builder.output[0], true).ok_or("闭合出射退化")?;
        if !aligned(a, b, 0.1) {
            return Err("最终自由闭合切线偏角超过0.1度".into());
        }
    }
    let ends = std::iter::once(source[0])
        .chain(builder.output.iter().map(endpoint))
        .map(key)
        .collect::<BTreeSet<_>>();
    for &i in &protected {
        if !ends.contains(&key(source[i])) {
            return Err("有序候选丢失精确保点".into());
        }
    }
    builder.measurements += 1;
    if builder.measurements > builder.capacity.measurements {
        return Err(format!(
            "有序候选超过{}次独立测量调用",
            builder.capacity.measurements
        ));
    }
    let m = crate::measure(source, &builder.output, original_tolerance)?;
    if [m.0, m.1, m.2, m.3].iter().any(|v| !v.is_finite()) || m.0 > original_tolerance {
        return Err(format!("完整原source门拒绝有序候选: {}", m.0));
    }
    Ok(Candidate {
        fit: Fit {
            start: source[0],
            segments: builder.output,
            max_error: m.0,
            p95_error: m.1,
            sampling_step: m.2,
            convergence_delta: m.3,
            tolerance: original_tolerance,
        },
        protected,
        visits: builder.work.used,
        measurement_calls: builder.measurements,
        max_seed_shift,
        end_indices: builder.end_indices,
        free_seam,
    })
}

#[cfg(test)]
mod capacity_tests {
    use super::*;
    #[test]
    fn capacity_scales_from_source_and_keeps_legacy_lower_bound() {
        for (n, segments, measurements) in [
            (2, 512, 2048),
            (513, 512, 2048),
            (514, 513, 2052),
            (1319, 1318, 5272),
            (4097, 4096, 16384),
            (100_000, 4096, 16384),
        ] {
            assert_eq!(
                capacity_for_source(n).unwrap(),
                Capacity {
                    segments,
                    measurements
                }
            );
        }
        for n in [0, 1, 100_001, usize::MAX] {
            assert!(capacity_for_source(n).is_err());
        }
        let mut previous = 0;
        for n in 2..=100_000 {
            let c = capacity_for_source(n).unwrap();
            assert!(c.segments >= previous && c.segments <= 4096 && c.measurements <= 16384);
            previous = c.segments;
        }
    }
    #[test]
    fn exact_capacity_allows_last_push_and_measure_then_rejects() {
        let p = [Point { x: 0., y: 0. }, Point { x: 1., y: 0. }];
        let tangent = [Some(Point { x: 1., y: 0. }); 2];
        for n in [2, 1319, 100_000] {
            let cap = capacity_for_source(n).unwrap();
            let mut b = Builder {
                source: &p,
                seed: &p,
                incoming: &tangent,
                outgoing: &tangent,
                tolerance: 0.5,
                source_tolerance: 0.5,
                output: vec![],
                end_indices: vec![],
                work: Work { used: 0 },
                measurements: 0,
                capacity: cap,
            };
            for _ in 0..cap.segments {
                b.push(Segment::Line { to: p[1] }, 1).unwrap();
            }
            assert!(b.push(Segment::Line { to: p[1] }, 1).is_err());
            assert_eq!(b.output.len(), cap.segments);
            assert_eq!(b.end_indices.len(), cap.segments);
            b.measurements = cap.measurements - 1;
            assert!(b.measure(&p, &[Segment::Line { to: p[1] }], 0.5).is_ok());
            assert_eq!(b.measurements, cap.measurements);
            assert!(b.measure(&p, &[Segment::Line { to: p[1] }], 0.5).is_err());
        }
    }
    #[test]
    fn work_limit_stays_exactly_two_million() {
        let mut work = Work { used: MAX_WORK - 1 };
        work.charge(1).unwrap();
        assert_eq!(work.used, 2_000_000);
        assert!(work.charge(1).is_err());
    }
}

#[cfg(test)]
#[path = "closed_stable_tests.rs"]
mod closed_stable_tests;
