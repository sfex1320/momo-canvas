//! 失败边的保守直线简化候选；不修改原测量点，调用方仍须执行完整拓扑门。
use crate::{Fit, Point, Segment};

#[cfg(test)]
pub(crate) fn simplify(points: &[Point], tolerance: f64) -> Result<Fit, String> {
    simplify_with_protected(points, tolerance, &[])
}

pub(crate) fn simplify_with_protected(
    points: &[Point],
    tolerance: f64,
    protected: &[usize],
) -> Result<Fit, String> {
    inner(points, tolerance, protected, 2_000_000)
}

#[cfg(test)]
fn simplify_with_work_limit(points: &[Point], tolerance: f64, limit: usize) -> Result<Fit, String> {
    inner(points, tolerance, &[], limit)
}

fn inner(
    points: &[Point],
    tolerance: f64,
    protected: &[usize],
    limit: usize,
) -> Result<Fit, String> {
    counted(points, tolerance, protected, limit).map(|(fit, _)| fit)
}

// 新的多段候选共享既有RDP的实际访问预算；原入口及严格0.05门完全不变。
pub(crate) fn counted(
    points: &[Point],
    tolerance: f64,
    protected: &[usize],
    limit: usize,
) -> Result<(Fit, usize), String> {
    counted_with_limit(points, tolerance, protected, limit, tolerance.min(0.05))
}

/// 独立可选候选，最多使用原容差的一半；既有simplify仍固定走0.05门。
pub(crate) fn available_error_candidate(
    points: &[Point],
    tolerance: f64,
    protected: &[usize],
    limit: usize,
) -> Result<(Fit, usize), String> {
    counted_with_limit(points, tolerance, protected, limit, tolerance * 0.5)
}

fn counted_with_limit(
    points: &[Point],
    tolerance: f64,
    protected: &[usize],
    limit: usize,
    error_limit: f64,
) -> Result<(Fit, usize), String> {
    // 与现有文档/拟合器相同的点数、容差和最大有限坐标范围；先验完再分配。
    if !(2..=100_000).contains(&points.len())
        || protected.len() > 100_000
        || !tolerance.is_finite()
        || !(0.05..=2.).contains(&tolerance)
    {
        return Err("简化输入点数或容差不合法".into());
    }
    let mut work = Work { used: 0, limit };
    let mut nonconstant = false;
    for &point in points {
        work.tick()?;
        if !point.x.is_finite()
            || !point.y.is_finite()
            || point.x.abs() > 16384. * 4. + 16.
            || point.y.abs() > 16384. * 4. + 16.
        {
            return Err("简化坐标超过文档有限范围".into());
        }
        nonconstant |= point != points[0];
    }
    if !nonconstant {
        return Err("简化源折线退化".into());
    }
    for &index in protected {
        work.tick()?;
        if index >= points.len() {
            return Err("简化保护索引越界".into());
        }
    }
    // 给独立measure的采样/展开上界留余量，不能仅用RDP顶点偏差自证。
    let rdp_limit = error_limit * 0.5;
    let mut keep = vec![false; points.len()];
    keep[0] = true;
    keep[points.len() - 1] = true;
    for &index in protected {
        work.tick()?;
        keep[index] = true;
    }
    // bitmap去重后按源顺序建立保护邻段；所有span共用这一个Work，不逐段重置。
    let mut stack = Vec::new();
    let mut previous = 0;
    for (index, &retained) in keep.iter().enumerate().skip(1) {
        work.tick()?;
        if retained {
            stack.push((previous, index));
            previous = index;
        }
    }
    while let Some((start, end)) = stack.pop() {
        work.tick()?;
        if end - start < 2 {
            continue;
        }
        let (a, b) = (points[start], points[end]);
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let norm = dx * dx + dy * dy;
        let mut previous = 0.;
        let mut order_split = None;
        let mut maximum = 0.;
        let mut farthest = None;
        for (index, &point) in points.iter().enumerate().take(end).skip(start + 1) {
            work.tick()?;
            let distance = crate::point_segment(point, a, b);
            let projection = (point.x - a.x) * dx + (point.y - a.y) * dy;
            if !distance.is_finite() || !projection.is_finite() || !norm.is_finite() {
                return Err("简化距离计算不是有限值".into());
            }
            if distance > maximum {
                maximum = distance;
                farthest = Some(index);
            }
            // RDP距离对共线往返为0；投影逆序仍须分段，不抹掉真实折返。
            if norm > 0. && projection < previous && order_split.is_none() {
                order_split = Some((index - 1).max(start + 1));
            }
            previous = projection;
        }
        if norm > 0. && previous > norm && order_split.is_none() {
            order_split = Some(end - 1);
        }
        let split = order_split.or_else(|| {
            // 同端点的非恒定span必须先拆开，不能将闭环缩为零长弦。
            if maximum > rdp_limit || (norm == 0. && maximum > 0.) {
                farthest
            } else {
                None
            }
        });
        if let Some(index) = split {
            keep[index] = true;
            if stack.len().saturating_add(2) > points.len() {
                return Err("简化显式栈超过点数预算".into());
            }
            stack.push((index, end));
            stack.push((start, index));
        }
    }
    let mut segments = Vec::new();
    for (index, &point) in points.iter().enumerate().skip(1) {
        work.tick()?;
        if keep[index] {
            segments.push(Segment::Line { to: point });
        }
    }
    if segments.is_empty() || (points[0] == *points.last().unwrap() && segments.len() < 3) {
        return Err("简化候选退化，保留原折线".into());
    }
    let (strict_max, strict_p95, strict_step, strict_delta) =
        crate::measure(points, &segments, error_limit)?;
    if [strict_max, strict_p95, strict_step, strict_delta]
        .iter()
        .any(|v| !v.is_finite())
        || strict_max >= error_limit
        || strict_max > tolerance
    {
        return Err("简化未通过完整源折线双向硬误差复核".into());
    }
    // 文档会按Fit.tolerance重新measure；其采样/展开补偿随档位变化。
    // 当前候选的细档门必须独立通过，持久指标则记录原档，不能把细档上界伪记为原档指标。
    let (max_error, p95_error, sampling_step, convergence_delta) =
        crate::measure(points, &segments, tolerance)?;
    if [max_error, p95_error, sampling_step, convergence_delta]
        .iter()
        .any(|v| !v.is_finite())
        || max_error > tolerance
    {
        return Err("简化记录未通过原容差档位的完整复核".into());
    }
    Ok((
        Fit {
            start: points[0],
            segments,
            max_error,
            p95_error,
            sampling_step,
            convergence_delta,
            tolerance,
        },
        work.used,
    ))
}

struct Work {
    used: usize,
    limit: usize,
}
impl Work {
    fn tick(&mut self) -> Result<(), String> {
        self.used = self.used.checked_add(1).ok_or("简化工作计数溢出")?;
        if self.used > self.limit {
            return Err("简化超过工作预算".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }
    fn endpoints(fit: &Fit) -> Vec<Point> {
        std::iter::once(fit.start)
            .chain(fit.segments.iter().map(|s| match *s {
                Segment::Line { to } => to,
                Segment::Cubic { .. } => panic!("保守fallback不能造C"),
            }))
            .collect()
    }
    fn verified(points: &[Point], fit: &Fit, tolerance: f64) {
        assert_eq!(fit.start.x.to_bits(), points[0].x.to_bits());
        assert_eq!(fit.start.y.to_bits(), points[0].y.to_bits());
        let ends = endpoints(fit);
        let last = *ends.last().unwrap();
        assert_eq!(last.x.to_bits(), points.last().unwrap().x.to_bits());
        assert_eq!(last.y.to_bits(), points.last().unwrap().y.to_bits());
        assert_eq!(fit.tolerance, tolerance);
        let limit = tolerance.min(0.05);
        let strict = crate::measure(points, &fit.segments, limit).unwrap();
        assert!(strict.0.is_finite() && strict.0 < limit && strict.0 <= tolerance);
        assert!(fit.max_error.is_finite() && fit.max_error <= tolerance);
        let measured = crate::measure(points, &fit.segments, tolerance).unwrap();
        assert_eq!(fit.max_error.to_bits(), measured.0.to_bits());
        assert_eq!(fit.p95_error.to_bits(), measured.1.to_bits());
        assert_eq!(fit.sampling_step.to_bits(), measured.2.to_bits());
        assert_eq!(fit.convergence_delta.to_bits(), measured.3.to_bits());
    }
    #[test]
    fn near_straight_reduces_nodes_and_keeps_input_and_endpoint_bits() {
        let mut points = (0..=1000)
            .map(|i| p(i as f64 / 10., (i as f64 / 21.).sin() * 0.005))
            .collect::<Vec<_>>();
        points[0] = p(-0., -0.);
        let before = points.clone();
        let fit = simplify(&points, 0.5).unwrap();
        assert!(fit.segments.len() < 10);
        verified(&points, &fit, 0.5);
        assert_eq!(points, before);
        assert_eq!(points[0].x.to_bits(), (-0_f64).to_bits());
        eprintln!(
            "near-line source={} output={} max={}",
            points.len(),
            fit.segments.len(),
            fit.max_error
        );
    }
    #[test]
    fn sampled_circle_arc_reduces_nodes_with_strict_full_source_measure() {
        let points = (0..=1000)
            .map(|i| {
                let t = i as f64 / 1000. * std::f64::consts::FRAC_PI_2;
                p(20. * t.cos(), 20. * t.sin())
            })
            .collect::<Vec<_>>();
        let fit = simplify(&points, 0.5).unwrap();
        assert!(fit.segments.len() < 100);
        verified(&points, &fit, 0.5);
        eprintln!(
            "arc source={} output={} max={}",
            points.len(),
            fit.segments.len(),
            fit.max_error
        );
    }
    #[test]
    fn closed_circle_keeps_exact_closure_without_collapsing_ring() {
        let mut points = (0..720)
            .map(|i| {
                let t = i as f64 / 720. * std::f64::consts::TAU;
                p(10. * t.cos(), 10. * t.sin())
            })
            .collect::<Vec<_>>();
        points.push(points[0]);
        let fit = simplify(&points, 0.25).unwrap();
        assert!(fit.segments.len() >= 3 && fit.segments.len() < 180);
        verified(&points, &fit, 0.25);
        assert_eq!(endpoints(&fit).first(), endpoints(&fit).last());
        eprintln!(
            "circle source={} output={} max={}",
            points.len(),
            fit.segments.len(),
            fit.max_error
        );
    }
    #[test]
    fn collinear_retrace_and_sharp_corner_are_not_erased() {
        for points in [
            vec![p(0., 0.), p(3., 0.), p(1., 0.), p(4., 0.)],
            vec![p(0., 0.), p(5., 0.), p(5., 5.), p(10., 5.)],
        ] {
            let fit = simplify(&points, 0.75).unwrap();
            verified(&points, &fit, 0.75);
            assert_eq!(endpoints(&fit), points);
        }
    }
    #[test]
    fn duplicate_samples_can_be_removed_but_tiny_closed_degeneration_is_rejected() {
        let points = [p(0., 0.), p(0., 0.), p(1., 0.), p(1., 0.), p(2., 0.)];
        let fit = simplify(&points, 0.5).unwrap();
        verified(&points, &fit, 0.5);
        assert_eq!(fit.segments.len(), 1);
        assert!(simplify(&[p(0., 0.), p(0.001, 0.), p(0.001, 0.001), p(0., 0.)], 0.5).is_err());
    }
    #[test]
    fn invalid_numbers_degenerate_input_and_point_budget_are_rejected() {
        for points in [
            vec![],
            vec![p(0., 0.)],
            vec![p(1., 1.), p(1., 1.)],
            vec![p(f64::NAN, 0.), p(1., 1.)],
            vec![p(0., 0.), p(f64::INFINITY, 1.)],
            vec![p(f64::MAX, 0.), p(-f64::MAX, 0.)],
            vec![p(0., 0.); 100_001],
        ] {
            assert!(simplify(&points, 0.5).is_err());
        }
        for tolerance in [0., -1., f64::NAN, f64::INFINITY, 2.01] {
            assert!(simplify(&[p(0., 0.), p(1., 0.)], tolerance).is_err());
        }
    }
    #[test]
    fn work_exhaustion_returns_error_and_does_not_mutate_input() {
        let points = (0..300)
            .map(|i| p(i as f64, if i % 2 == 0 { 0. } else { 1. }))
            .collect::<Vec<_>>();
        let before = points.clone();
        assert!(simplify_with_work_limit(&points, 0.5, 0).is_err());
        assert!(simplify_with_work_limit(&points, 0.5, 1000).is_err());
        assert_eq!(points, before);
    }
    #[test]
    fn smaller_original_tolerance_is_still_the_returned_tolerance() {
        let points = (0..=100)
            .map(|i| p(i as f64 / 10., (i as f64).sin() * 0.001))
            .collect::<Vec<_>>();
        let fit = simplify(&points, 0.05).unwrap();
        verified(&points, &fit, 0.05);
    }
    #[test]
    fn recorded_metrics_match_original_tolerance_while_strict_gate_keeps_its_own_tier() {
        let points = [p(0., 0.), p(1., 0.), p(2., 0.), p(4., 0.)];
        for tolerance in [0.05, 0.25, 0.5, 2.] {
            let fit = simplify(&points, tolerance).unwrap();
            verified(&points, &fit, tolerance);
            let strict = crate::measure(&points, &fit.segments, tolerance.min(0.05)).unwrap();
            if tolerance > 0.05 {
                assert!(
                    fit.max_error > strict.0,
                    "返回原档位的采样上界不能伪记为细档误差"
                );
                assert!(fit.sampling_step > strict.2);
            }
            eprintln!(
                "metrics tolerance={} strict={} recorded={} step={}",
                tolerance, strict.0, fit.max_error, fit.sampling_step
            );
        }
    }
    #[test]
    fn protected_shallow_vertices_survive_unsorted_duplicate_indices_exactly() {
        let points = [p(0., 0.), p(1., 0.01), p(2., 0.), p(3., 0.009), p(4., 0.)];
        let plain = simplify(&points, 0.5).unwrap();
        assert_eq!(plain.segments.len(), 1);
        let fit = simplify_with_protected(&points, 0.5, &[3, 1, 3, 1, 0, 4]).unwrap();
        verified(&points, &fit, 0.5);
        assert_eq!(
            endpoints(&fit),
            vec![points[0], points[1], points[3], points[4]]
        );
        assert_eq!(
            points,
            [p(0., 0.), p(1., 0.01), p(2., 0.), p(3., 0.009), p(4., 0.)]
        );
    }
    #[test]
    fn invalid_protected_indices_are_rejected_without_touching_source() {
        let points = [p(0., 0.), p(1., 0.01), p(2., 0.)];
        let before = points;
        for protected in [vec![usize::MAX], vec![points.len()], vec![0; 100_001]] {
            assert!(simplify_with_protected(&points, 0.5, &protected).is_err());
            assert_eq!(points, before);
        }
    }
    #[test]
    fn all_protected_spans_share_the_same_work_budget() {
        let points = (0..300)
            .map(|i| p(i as f64, if i % 2 == 0 { 0. } else { 1. }))
            .collect::<Vec<_>>();
        let protected = (0..points.len()).collect::<Vec<_>>();
        let before = points.clone();
        assert!(
            inner(&points, 0.5, &protected, 1000)
                .unwrap_err()
                .contains("工作预算")
        );
        assert_eq!(points, before);
        let fit = inner(&points, 0.5, &protected, 2_000_000).unwrap();
        assert_eq!(endpoints(&fit), points);
        verified(&points, &fit, 0.5);
    }
}
