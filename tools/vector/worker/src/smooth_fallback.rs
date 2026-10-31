//! 已通过拓扑门的flat回退边可选减点；原source仍是独立误差复核的唯一依据。
use crate::{Fit, Point, Segment};
use std::collections::HashSet;

const MAX_WORK: usize = 2_000_000;
const MAX_CALLS: usize = 32;

pub(crate) fn reduce_lines_with_budget(
    source: &[Point],
    current: &Fit,
    protected: &[usize],
) -> Result<Option<Fit>, String> {
    reduce_lines_inner(source, current, protected, false, true)
}
/// 另一个曲线候选可使用半档误差；旧0.05局部门保持不变，最终仍验原source与全拓扑。
pub(crate) fn reduce_curves_with_budget(
    source: &[Point],
    current: &Fit,
    protected: &[usize],
) -> Result<Option<Fit>, String> {
    reduce_lines_inner(source, current, protected, true, true)
}
/// 先产生独立测量合格的Line候选，再拟合曲线；两步仍各验完整原source。
/// 简化只用作数值候选器的输入，不改变误差权威、原Cubic或精确保护点。
/// 每次最多两次已有有限减点流程（合计4M访问/64内核调用），失败交回后续候选。
pub(crate) fn reduce_simplified_with_curves(
    source: &[Point],
    current: &Fit,
    protected: &[usize],
    strict: bool,
) -> Result<Option<Fit>, String> {
    let Some(lines) = reduce_lines_inner(source, current, protected, false, !strict)? else {
        return Ok(None);
    };
    reduce_curves_with_budget(source, &lines, protected)
}
fn key(p: Point) -> (u64, u64) {
    (p.x.to_bits(), p.y.to_bits())
}
fn end(s: &Segment) -> Point {
    match *s {
        Segment::Line { to } | Segment::Cubic { to, .. } => to,
    }
}
fn finite(p: Point) -> bool {
    p.x.is_finite() && p.y.is_finite() && p.x.abs() <= 65552. && p.y.abs() <= 65552.
}
struct Work {
    used: usize,
    calls: usize,
}
impl Work {
    fn charge(&mut self, n: usize) -> Result<(), String> {
        self.used = self.used.checked_add(n).ok_or("减点访问计数溢出")?;
        if self.used > MAX_WORK {
            return Err("减点访问超过预算".into());
        }
        Ok(())
    }
    fn call(&mut self) -> Result<(), String> {
        self.calls += 1;
        if self.calls > MAX_CALLS {
            return Err("减点候选器调用超过预算".into());
        }
        Ok(())
    }
}

pub(crate) fn reduce_lines(
    source: &[Point],
    current: &Fit,
    protected: &[usize],
    curves: bool,
) -> Result<Option<Fit>, String> {
    reduce_lines_inner(source, current, protected, curves, false)
}

fn reduce_lines_inner(
    source: &[Point],
    current: &Fit,
    protected: &[usize],
    curves: bool,
    available_error: bool,
) -> Result<Option<Fit>, String> {
    if !(2..=100_000).contains(&source.len())
        || current.segments.len() > 100_000
        || current.segments.is_empty()
        || protected.len() > 100_000
        || !current.tolerance.is_finite()
        || !(0.05..=2.).contains(&current.tolerance)
    {
        return Err("减点输入数量或容差不合法".into());
    }
    let mut work = Work { used: 0, calls: 0 };
    for &p in source {
        work.charge(1)?;
        if !finite(p) {
            return Err("减点源坐标不合法".into());
        }
    }
    let mut required = HashSet::new();
    for &i in protected {
        work.charge(1)?;
        required.insert(key(*source.get(i).ok_or("减点保护索引越界")?));
    }
    if key(current.start) != key(source[0])
        || key(end(current.segments.last().unwrap())) != key(*source.last().unwrap())
    {
        return Err("减点端点不是原测量精确值".into());
    }
    let mut retained = HashSet::from([key(current.start)]);
    for s in &current.segments {
        work.charge(1)?;
        let valid = match *s {
            Segment::Line { to } => finite(to),
            Segment::Cubic {
                control1,
                control2,
                to,
            } => finite(control1) && finite(control2) && finite(to),
        };
        if !valid {
            return Err("减点候选坐标不合法".into());
        }
        retained.insert(key(end(s)));
    }
    if !required.is_subset(&retained) {
        return Err("现有拟合缺少精确保护点，拒绝减点".into());
    }
    let mut output = Vec::new();
    let mut i = 0;
    let mut start = current.start;
    while i < current.segments.len() {
        work.charge(1)?;
        if matches!(current.segments[i], Segment::Cubic { .. }) {
            output.push(current.segments[i].clone());
            start = end(&current.segments[i]);
            i += 1;
            continue;
        }
        let from = i;
        let mut points = vec![start];
        while i < current.segments.len() && matches!(current.segments[i], Segment::Line { .. }) {
            work.charge(1)?;
            points.push(end(&current.segments[i]));
            i += 1;
        }
        start = *points.last().unwrap();
        if points.len() < 4 {
            output.extend_from_slice(&current.segments[from..i]);
            continue;
        }
        let mut cuts = vec![0];
        for (j, &p) in points.iter().enumerate().skip(1) {
            work.charge(1)?;
            if required.contains(&key(p)) {
                cuts.push(j);
            }
        }
        cuts.push(points.len() - 1);
        cuts.sort_unstable();
        cuts.dedup();
        if !curves {
            work.call()?;
            let fitter = if available_error {
                crate::simplify_fallback::available_error_candidate
            } else {
                crate::simplify_fallback::counted
            };
            let (fit, used) = fitter(&points, current.tolerance, &cuts, MAX_WORK - work.used)?;
            work.charge(used)?;
            output.extend(fit.segments);
            continue;
        }
        for range in cuts.windows(2) {
            let mut a = range[0];
            while a < range[1] {
                work.charge(1)?;
                // 每次成熟内核至多512点；各次有既有采样/弧长硬预算，整边另限调用数。
                let b = range[1].min(a + 511);
                let span = &points[a..=b];
                if span.len() < 4 {
                    output.extend(span[1..].iter().map(|&to| Segment::Line { to }));
                } else {
                    work.call()?;
                    work.charge(span.len())?;
                    let input = span
                        .iter()
                        .map(|p| inkvec_core::Point::new(p.x, p.y))
                        .collect::<Vec<_>>();
                    let candidate = crate::bounded_curves::fit_cubics(
                        &input,
                        if available_error {
                            (current.tolerance * 0.25).min(0.125)
                        } else {
                            (current.tolerance * 0.125).min(0.025)
                        },
                    );
                    let mapped = candidate.and_then(|v| {
                        v.into_iter()
                            .map(|s| match s {
                                inkvec_fit::curves::Segment::Line(p) => Some(Segment::Line {
                                    to: Point { x: p.x, y: p.y },
                                }),
                                inkvec_fit::curves::Segment::Cubic(a, b, p) => {
                                    Some(Segment::Cubic {
                                        control1: Point { x: a.x, y: a.y },
                                        control2: Point { x: b.x, y: b.y },
                                        to: Point { x: p.x, y: p.y },
                                    })
                                }
                                _ => None,
                            })
                            .collect::<Option<Vec<_>>>()
                    });
                    if let Some(mut candidate) =
                        mapped.filter(|v| !v.is_empty() && v.len() < span.len() - 1)
                    {
                        // 仅新候选恢复已知源Line-run端点，随后整条原source独立复测。
                        match candidate.last_mut().unwrap() {
                            Segment::Line { to } | Segment::Cubic { to, .. } => {
                                *to = span[span.len() - 1]
                            }
                        }
                        work.charge(candidate.len())?;
                        // 成熟内核也只是候选；一小段不合格不能抹掉其它已安全缩减段。
                        // 该局部门仍相对旧Line段，不替代下面对真实完整source的最终门。
                        let local_limit = if available_error {
                            current.tolerance * 0.5
                        } else {
                            current.tolerance.min(0.05)
                        };
                        if crate::measure(span, &candidate, local_limit)
                            .is_ok_and(|m| m.0.is_finite() && m.0 < local_limit)
                        {
                            output.extend(candidate);
                        } else {
                            output.extend(span[1..].iter().map(|&to| Segment::Line { to }));
                        }
                    } else {
                        output.extend(span[1..].iter().map(|&to| Segment::Line { to }));
                    }
                }
                a = b;
            }
        }
    }
    if output.len() >= current.segments.len() {
        return Ok(None);
    }
    // 原曲线段不是测量权威。只以完整source_points验双向误差，指标使用原档位。
    let (max_error, p95_error, sampling_step, convergence_delta) =
        crate::measure(source, &output, current.tolerance)?;
    if [max_error, p95_error, sampling_step, convergence_delta]
        .iter()
        .any(|v| !v.is_finite())
        || max_error > current.tolerance
    {
        return Err("减点未通过原测量完整双向误差门".into());
    }
    Ok(Some(Fit {
        start: current.start,
        segments: output,
        max_error,
        p95_error,
        sampling_step,
        convergence_delta,
        tolerance: current.tolerance,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Segment;
    #[test]
    fn measured_simplification_can_seed_curves_without_treating_it_as_source() {
        let source = (0..=800)
            .map(|i| {
                let t = i as f64 / 800. * std::f64::consts::FRAC_PI_2;
                let r = 25. + 0.035 * (t * 120.).sin();
                Point {
                    x: 40. + r * t.cos(),
                    y: 40. + r * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        let original = crate::preserve_polyline(&source, 0.5).unwrap();
        let reduced = reduce_lines_with_budget(&source, &original, &[])
            .unwrap()
            .unwrap();
        let next = reduce_simplified_with_curves(&source, &original, &[], false)
            .unwrap()
            .unwrap();
        assert!(next.segments.len() < reduced.segments.len());
        assert!(
            next.segments
                .iter()
                .any(|s| matches!(s, Segment::Cubic { .. }))
        );
        assert!(crate::measure(&source, &next.segments, 0.5).unwrap().0 < 0.5);
        assert_eq!(next.start, source[0]);
        assert_eq!(end(next.segments.last().unwrap()), *source.last().unwrap());
        let kept = reduce_simplified_with_curves(&source, &original, &[80, 320, 650], false)
            .unwrap()
            .unwrap();
        let ends = std::iter::once(kept.start)
            .chain(kept.segments.iter().map(end))
            .map(key)
            .collect::<HashSet<_>>();
        for i in [80, 320, 650] {
            assert!(ends.contains(&key(source[i])))
        }
        assert!(reduce_simplified_with_curves(&source, &original, &[801], false).is_err());
    }
    #[test]
    fn closed_round_fallback_generates_curves_without_a_zero_length_chord() {
        let source = (0..=240)
            .map(|i| {
                if i == 240 {
                    return Point { x: 70., y: 40. };
                }
                let t = i as f64 / 240. * std::f64::consts::TAU;
                Point {
                    x: 40. + 30. * t.cos(),
                    y: 40. + 30. * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        let before = crate::preserve_polyline(&source, 0.5).unwrap();
        let next = reduce_curves_with_budget(&source, &before, &[])
            .unwrap()
            .unwrap();
        assert!(
            next.segments
                .iter()
                .any(|s| matches!(s, Segment::Cubic { .. })),
            "闭环不能因零弦只留下折线"
        );
        assert!(next.segments.len() < 32);
        assert_eq!(next.start, source[0]);
        assert_eq!(end(next.segments.last().unwrap()), source[240]);
        assert!(crate::measure(&source, &next.segments, 0.5).unwrap().0 < 0.5);
    }
    #[test]
    fn available_curve_is_a_separate_candidate_for_dense_noisy_arc() {
        let source = (0..=800)
            .map(|i| {
                let t = i as f64 / 800. * std::f64::consts::FRAC_PI_2;
                let radius = 25. + 0.035 * (t * 120.).sin();
                Point {
                    x: 40. + radius * t.cos(),
                    y: 40. + radius * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        let before = crate::preserve_polyline(&source, 0.5).unwrap();
        let strict = reduce_lines(&source, &before, &[], true).unwrap().unwrap();
        let smooth = reduce_curves_with_budget(&source, &before, &[])
            .unwrap()
            .unwrap();
        assert!(
            smooth
                .segments
                .iter()
                .any(|s| matches!(s, Segment::Cubic { .. })),
            "减点曲线不能只退成可见折面"
        );
        assert!(
            smooth.segments.len() < strict.segments.len(),
            "独立候选应减少把轻微测量波动拟合成节点的负担"
        );
        assert!(crate::measure(&source, &smooth.segments, 0.5).unwrap().0 <= 0.5);
        assert_eq!(smooth.start, source[0]);
        let protected = [80, 320, 650];
        let kept = reduce_curves_with_budget(&source, &before, &protected)
            .unwrap()
            .unwrap();
        let ends = std::iter::once(kept.start)
            .chain(kept.segments.iter().map(end))
            .map(key)
            .collect::<HashSet<_>>();
        for i in protected {
            assert!(ends.contains(&key(source[i])))
        }
        eprintln!(
            "available-curve strict={} new={} C={} max={}",
            strict.segments.len(),
            smooth.segments.len(),
            smooth
                .segments
                .iter()
                .filter(|s| matches!(s, Segment::Cubic { .. }))
                .count(),
            smooth.max_error
        );
    }
    fn arc() -> Vec<Point> {
        (0..=400)
            .map(|i| {
                let t = i as f64 / 400. * std::f64::consts::FRAC_PI_2;
                Point {
                    x: 30. + 20. * t.cos(),
                    y: 30. + 20. * t.sin(),
                }
            })
            .collect()
    }
    #[test]
    fn path_reduction_dense_fallback_arc_has_bounded_curve_candidate() {
        let started = std::time::Instant::now();
        let source = arc();
        let before = crate::preserve_polyline(&source, 0.5).unwrap();
        let fit = reduce_lines(&source, &before, &[], true)
            .unwrap()
            .expect("已合法的完整圆弧折线应可生成更少节点候选");
        assert!(fit.segments.len() < 20);
        assert!(
            fit.segments
                .iter()
                .any(|s| matches!(s, Segment::Cubic { .. }))
        );
        assert!(
            crate::measure(&source, &fit.segments, fit.tolerance)
                .unwrap()
                .0
                <= 0.5
        );
        assert_eq!(fit.start, source[0]);
        eprintln!(
            "quarter-arc source={} before={} after={} C={} max={} elapsed_ms={}",
            source.len(),
            before.segments.len(),
            fit.segments.len(),
            fit.segments
                .iter()
                .filter(|s| matches!(s, Segment::Cubic { .. }))
                .count(),
            fit.max_error,
            started.elapsed().as_millis()
        );
    }
    fn ends(fit: &Fit) -> Vec<Point> {
        std::iter::once(fit.start)
            .chain(fit.segments.iter().map(end))
            .collect()
    }
    #[test]
    fn path_reduction_keeps_all_protection_bits_and_existing_cubic() {
        let source = arc();
        let mut before = crate::preserve_polyline(&source, 0.25).unwrap();
        // 真正不关联的首段C必须逐值保留；它恰好沿原第一条小弦。
        let (a, b) = (source[0], source[1]);
        let first = Segment::Cubic {
            control1: Point {
                x: a.x + (b.x - a.x) / 3.,
                y: a.y + (b.y - a.y) / 3.,
            },
            control2: Point {
                x: a.x + 2. * (b.x - a.x) / 3.,
                y: a.y + 2. * (b.y - a.y) / 3.,
            },
            to: b,
        };
        before.segments[0] = first.clone();
        for stage in 0..5 {
            let protected = [0, 1, 81, 201, 201, 399, 400];
            let fit = if stage >= 3 {
                reduce_simplified_with_curves(&source, &before, &protected, stage == 4)
            } else if stage == 1 {
                reduce_lines_with_budget(&source, &before, &protected)
            } else {
                reduce_lines(&source, &before, &protected, stage == 0)
            }
            .unwrap()
            .unwrap();
            assert_eq!(fit.segments[0], first);
            let endpoints = ends(&fit);
            for i in [0, 1, 81, 201, 399, 400] {
                assert!(endpoints.iter().any(|&p| key(p) == key(source[i])));
            }
            assert_eq!(fit.tolerance, 0.25);
            assert_eq!(
                fit.max_error.to_bits(),
                crate::measure(&source, &fit.segments, 0.25)
                    .unwrap()
                    .0
                    .to_bits()
            );
            assert!(fit.segments.len() < before.segments.len());
        }
    }
    #[test]
    fn path_reduction_rejects_bad_source_protection_and_budget_without_mutation() {
        let source = arc();
        let before = crate::preserve_polyline(&source, 0.5).unwrap();
        let frozen = serde_json::to_vec(&before).unwrap();
        for curves in [true, false] {
            assert!(reduce_lines(&source, &before, &[usize::MAX], curves).is_err());
            let mut bad = source.clone();
            bad[50].x = f64::NAN;
            assert!(reduce_lines(&bad, &before, &[], curves).is_err());
            let mut fake = source.clone();
            fake[200].y += 5.;
            assert!(
                reduce_lines(&fake, &before, &[], curves).is_err(),
                "不能拿旧拟合自身当测量真值"
            );
        }
        for strict in [false, true] {
            assert!(
                reduce_simplified_with_curves(&source, &before, &[usize::MAX], strict).is_err()
            );
            let mut bad = source.clone();
            bad[50].x = f64::NAN;
            assert!(reduce_simplified_with_curves(&bad, &before, &[], strict).is_err());
            let mut fake = source.clone();
            fake[200].y += 5.;
            assert!(reduce_simplified_with_curves(&fake, &before, &[], strict).is_err());
        }
        let mut work = Work {
            used: MAX_WORK - 1,
            calls: MAX_CALLS,
        };
        assert!(work.charge(1).is_ok());
        assert!(work.charge(1).is_err());
        assert!(work.call().is_err());
        let long = (0..17000)
            .map(|i| Point {
                x: i as f64 * 0.01,
                y: (i as f64 * 0.01).sin(),
            })
            .collect::<Vec<_>>();
        let fit = crate::preserve_polyline(&long, 0.5).unwrap();
        assert!(
            reduce_lines(&long, &fit, &[], true).is_err(),
            "32次候选上限不可逐chunk重置"
        );
        assert_eq!(serde_json::to_vec(&before).unwrap(), frozen);
    }
    #[test]
    fn path_reduction_sharp_protected_backtrack_and_duplicate_prefix_survive() {
        let mut source = vec![Point { x: -0., y: -0. }; 3];
        source.extend((1..=100).map(|i| Point {
            x: i as f64 * 0.1,
            y: 0.,
        }));
        let tip = source.len() - 1;
        source.extend((1..=60).map(|i| Point {
            x: 10. - i as f64 * 0.1,
            y: i as f64 * 0.001,
        }));
        let second = source.len() - 1;
        source.extend((1..=100).map(|i| Point {
            x: 4. + i as f64 * 0.1,
            y: 0.06 + i as f64 * 0.001,
        }));
        let before = crate::preserve_polyline(&source, 0.25).unwrap();
        for stage in 0..3 {
            let protected = [0, 1, 2, tip, second];
            let fit = if stage == 1 {
                reduce_lines_with_budget(&source, &before, &protected)
            } else {
                reduce_lines(&source, &before, &protected, stage == 0)
            }
            .unwrap()
            .unwrap();
            let e = ends(&fit);
            for i in [0, 1, 2, tip, second] {
                assert!(e.iter().any(|&p| key(p) == key(source[i])));
            }
            assert_eq!(key(fit.start), key(source[0]));
            assert!(fit.max_error <= 0.25);
        }
    }
    #[test]
    fn path_reduction_original_metric_tiers_remain_recheckable() {
        let source = arc();
        for tolerance in [0.05, 0.25, 0.5, 2.] {
            let before = crate::preserve_polyline(&source, tolerance).unwrap();
            let next = reduce_lines(&source, &before, &[], true).unwrap().unwrap();
            let actual = crate::measure(&source, &next.segments, tolerance).unwrap();
            assert!(actual.0 <= tolerance);
            assert_eq!(next.max_error.to_bits(), actual.0.to_bits());
            assert_eq!(next.p95_error.to_bits(), actual.1.to_bits());
            assert_eq!(next.sampling_step.to_bits(), actual.2.to_bits());
            assert_eq!(next.convergence_delta.to_bits(), actual.3.to_bits());
        }
    }
    #[test]
    fn path_reduction_available_error_is_a_separate_candidate_not_a_relaxed_old_gate() {
        let source = (0..=1000)
            .map(|i| Point {
                x: i as f64 * 0.1,
                y: 5. + (i as f64 / 3.).sin() * 0.08,
            })
            .collect::<Vec<_>>();
        let original = crate::preserve_polyline(&source, 0.5).unwrap();
        let strict = crate::simplify_fallback::simplify_with_protected(&source, 0.5, &[]).unwrap();
        let candidate = reduce_lines_with_budget(&source, &original, &[])
            .unwrap()
            .unwrap();
        assert!(
            candidate.segments.len() < strict.segments.len(),
            "旧.05门仍保留波动，新独立候选才可使用部分原容差"
        );
        assert!(crate::measure(&source, &strict.segments, 0.05).unwrap().0 < 0.05);
        assert!(candidate.max_error <= 0.5);
        assert_eq!(
            candidate.max_error.to_bits(),
            crate::measure(&source, &candidate.segments, 0.5)
                .unwrap()
                .0
                .to_bits()
        );
        eprintln!(
            "ripple source={} strictL={} candidateL={} max={}",
            source.len(),
            strict.segments.len(),
            candidate.segments.len(),
            candidate.max_error
        );
    }
}
