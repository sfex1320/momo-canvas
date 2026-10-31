//! 专项共享边界拟合模块；源坐标为图像像素，不把sigma倍数当像素容差。
//! Inkvec区域图是唯一拓扑来源，SVG仅为派生输出。
use serde::{Deserialize, Serialize};
mod adapter;
mod bounded_curves;
mod continuity;
pub mod continuity_profile;
mod continuous_source;
#[cfg(test)]
mod continuous_source_integration_tests;
pub mod corner_coverage;
mod corner_recovery;
mod corner_source;
pub mod document;
mod flat_logo;
mod guarded_smoothing;
mod guarded_source;
mod material_feasibility;
mod material_model;
mod measured_source;
mod micro_ring_guard;
#[cfg(test)]
mod micro_ring_guard_tests;
mod native_ridge;
mod optional_budget;
#[cfg(test)]
mod optional_budget_tests;
mod partial_fallback;
mod pixel_contacts;
mod ridge_guided_source;
#[cfg(test)]
mod ridge_guided_tests;
mod ring_area_rollback;
#[cfg(test)]
mod ring_area_rollback_tests;
mod shared_tangent;
#[cfg(test)]
mod shared_tangent_tests;
mod simplify_fallback;
mod smooth_fallback;
mod source_assembler;
mod topology;
pub mod trace;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Region {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Segment {
    Line {
        to: Point,
    },
    Cubic {
        control1: Point,
        control2: Point,
        to: Point,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fit {
    pub start: Point,
    pub segments: Vec<Segment>,
    pub max_error: f64,
    pub p95_error: f64,
    pub sampling_step: f64,
    pub convergence_delta: f64,
    pub tolerance: f64,
}

/// 点序列连续，闭环调用方须追加首点；端点与显式保护点必须保留。
pub fn constrained_fit(
    points: &[Point],
    tolerance: f64,
    protected_indices: &[usize],
) -> Result<Fit, String> {
    if points.len() < 2
        || points.len() > 100_000
        || points.iter().any(|p| !p.x.is_finite() || !p.y.is_finite())
        || !tolerance.is_finite()
        || !(0.05..=2.0).contains(&tolerance)
        || protected_indices.iter().any(|&i| i >= points.len())
    {
        return Err("轮廓、像素容差或保护点不合法".into());
    }
    let mut cuts = vec![0, points.len() - 1];
    cuts.extend_from_slice(protected_indices);
    cuts.sort_unstable();
    cuts.dedup();
    let mut segments = Vec::new();
    for span in cuts.windows(2) {
        fit_span(&points[span[0]..=span[1]], tolerance, 0, &mut segments)?;
    }
    let (max_error, p95_error, sampling_step, convergence_delta) =
        measure(points, &segments, tolerance)?;
    if max_error > tolerance {
        return Err("完整轮廓复检超过像素容差，未采用拟合".into());
    }
    Ok(Fit {
        start: points[0],
        segments,
        max_error,
        p95_error,
        sampling_step,
        convergence_delta,
        tolerance,
    })
}
pub(crate) fn preserve_polyline(points: &[Point], tolerance: f64) -> Result<Fit, String> {
    let segments = points
        .iter()
        .skip(1)
        .map(|&to| Segment::Line { to })
        .collect::<Vec<_>>();
    let (max_error, p95_error, sampling_step, convergence_delta) =
        measure(points, &segments, tolerance)?;
    Ok(Fit {
        start: points[0],
        segments,
        max_error,
        p95_error,
        sampling_step,
        convergence_delta,
        tolerance,
    })
}

fn fit_span(
    points: &[Point],
    tolerance: f64,
    depth: usize,
    out: &mut Vec<Segment>,
) -> Result<(), String> {
    optional_budget::check()?;
    if depth > 32 {
        return Err("轮廓细分超过预算".into());
    }
    let line = vec![Segment::Line {
        to: *points.last().unwrap(),
    }];
    if measure(points, &line, tolerance).is_ok_and(|m| m.0 <= tolerance) {
        out.extend(line);
        return Ok(());
    }
    // 成熟的Inkvec/kurbo拟合器只产生候选；硬容差由独立双向复检决定。
    if points.len() <= 512 {
        let input: Vec<_> = points
            .iter()
            .map(|p| inkvec_core::Point::new(p.x, p.y))
            .collect();
        // 使用有界小区间的快速候选器；最优DP在真实圆形测试中超时。
        // 候选仍须经过同一硬容差复检，复杂度收益不能抵消细节偏差。
        if let Some(candidate) = bounded_curves::fit_cubics(&input, tolerance * 0.25) {
            let mapped: Option<Vec<Segment>> = candidate
                .into_iter()
                .map(|s| match s {
                    inkvec_fit::curves::Segment::Line(p) => Some(Segment::Line {
                        to: Point { x: p.x, y: p.y },
                    }),
                    inkvec_fit::curves::Segment::Cubic(a, b, p) => Some(Segment::Cubic {
                        control1: Point { x: a.x, y: a.y },
                        control2: Point { x: b.x, y: b.y },
                        to: Point { x: p.x, y: p.y },
                    }),
                    _ => None,
                })
                .collect();
            if let Some(candidate) = mapped {
                let last = candidate.last().map(|s| match s {
                    Segment::Line { to } | Segment::Cubic { to, .. } => *to,
                });
                if last == points.last().copied()
                    && measure(points, &candidate, tolerance).is_ok_and(|m| m.0 <= tolerance)
                {
                    out.extend(candidate);
                    return Ok(());
                }
            }
        }
    }
    // 拟合不合格时在原测量相对弦的最大偏差处分段；必要时保留原折线。
    if points.len() == 2 {
        out.extend(line);
        return Ok(());
    }
    let a = points[0];
    let b = *points.last().unwrap();
    let split = (1..points.len() - 1)
        .max_by(|&i, &j| point_segment(points[i], a, b).total_cmp(&point_segment(points[j], a, b)))
        .unwrap();
    fit_span(&points[..=split], tolerance, depth + 1, out)?;
    fit_span(&points[split..], tolerance, depth + 1, out)
}

fn point_segment(p: Point, a: Point, b: Point) -> f64 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let norm = dx * dx + dy * dy;
    let t = if norm == 0. {
        0.
    } else {
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / norm
    }
    .clamp(0., 1.);
    (p.x - a.x - t * dx).hypot(p.y - a.y - t * dy)
}
fn midpoint(a: Point, b: Point) -> Point {
    Point {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
    }
}
fn flatten_cubic(
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    error: f64,
    depth: usize,
    out: &mut Vec<Point>,
) -> Result<(), String> {
    optional_budget::check()?;
    if depth > 24 || out.len() > 200_000 {
        return Err("曲线展开超过预算".into());
    }
    if [a, b, c, d]
        .iter()
        .any(|p| !p.x.is_finite() || !p.y.is_finite())
    {
        return Err("拟合器返回无效坐标".into());
    }
    if point_segment(b, a, d).max(point_segment(c, a, d)) <= error {
        out.push(d);
        return Ok(());
    }
    let ab = midpoint(a, b);
    let bc = midpoint(b, c);
    let cd = midpoint(c, d);
    let abc = midpoint(ab, bc);
    let bcd = midpoint(bc, cd);
    let m = midpoint(abc, bcd);
    flatten_cubic(a, ab, abc, m, error, depth + 1, out)?;
    flatten_cubic(m, bcd, cd, d, error, depth + 1, out)
}

/// 线段AABB树只加速最近距离；不参与几何简化或放宽误差。
struct BoundsTree {
    bounds: [f64; 4],
    leaves: Vec<(Point, Point)>,
    children: Option<(Box<Self>, Box<Self>)>,
}
impl BoundsTree {
    fn build(mut lines: Vec<(Point, Point)>) -> Self {
        let mut bounds = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        for (a, b) in &lines {
            for p in [a, b] {
                bounds[0] = bounds[0].min(p.x);
                bounds[1] = bounds[1].min(p.y);
                bounds[2] = bounds[2].max(p.x);
                bounds[3] = bounds[3].max(p.y);
            }
        }
        if lines.len() <= 8 {
            return Self {
                bounds,
                leaves: lines,
                children: None,
            };
        }
        let x = bounds[2] - bounds[0] >= bounds[3] - bounds[1];
        lines.sort_by(|(a, b), (c, d)| {
            if x {
                (a.x + b.x).total_cmp(&(c.x + d.x))
            } else {
                (a.y + b.y).total_cmp(&(c.y + d.y))
            }
        });
        let right = lines.split_off(lines.len() / 2);
        Self {
            bounds,
            leaves: vec![],
            children: Some((Box::new(Self::build(lines)), Box::new(Self::build(right)))),
        }
    }
    fn lower(&self, p: Point) -> f64 {
        let dx = (self.bounds[0] - p.x).max(0.).max(p.x - self.bounds[2]);
        let dy = (self.bounds[1] - p.y).max(0.).max(p.y - self.bounds[3]);
        dx.hypot(dy)
    }
    fn nearest(&self, p: Point, best: &mut f64) {
        if self.lower(p) >= *best {
            return;
        }
        if let Some((a, b)) = &self.children {
            let (first, second) = if a.lower(p) <= b.lower(p) {
                (a, b)
            } else {
                (b, a)
            };
            first.nearest(p, best);
            second.nearest(p, best);
        } else {
            for &(a, b) in &self.leaves {
                *best = (*best).min(point_segment(p, a, b));
            }
        }
    }
}
fn directed_samples(
    points: &[Point],
    target: &BoundsTree,
    step: f64,
    out: &mut Vec<f64>,
) -> Result<(), String> {
    for pair in points.windows(2) {
        optional_budget::check()?;
        let (a, b) = (pair[0], pair[1]);
        let count = ((b.x - a.x).hypot(b.y - a.y) / step).ceil().max(1.) as usize;
        if out.len().saturating_add(count) > 2_000_000 {
            return Err("边界采样超过预算".into());
        }
        for i in 0..=count {
            optional_budget::check()?;
            let t = i as f64 / count as f64;
            let p = Point {
                x: a.x + (b.x - a.x) * t,
                y: a.y + (b.y - a.y) * t,
            };
            let mut best = f64::INFINITY;
            target.nearest(p, &mut best);
            out.push(best);
        }
    }
    Ok(())
}
fn measure(
    points: &[Point],
    segments: &[Segment],
    tolerance: f64,
) -> Result<(f64, f64, f64, f64), String> {
    measure_from_start(points, points[0], segments, tolerance)
}
fn measure_from_start(
    points: &[Point],
    candidate_start: Point,
    segments: &[Segment],
    tolerance: f64,
) -> Result<(f64, f64, f64, f64), String> {
    optional_budget::check()?;
    let flatten_error = tolerance / 64.;
    let mut flat = vec![candidate_start];
    let mut current = candidate_start;
    for s in segments {
        optional_budget::check()?;
        match *s {
            Segment::Line { to } => flat.push(to),
            Segment::Cubic {
                control1,
                control2,
                to,
            } => flatten_cubic(current, control1, control2, to, flatten_error, 0, &mut flat)?,
        }
        current = match s {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        };
    }
    if flat.len() < 2 {
        return Err("候选路径为空".into());
    }
    let original = BoundsTree::build(points.windows(2).map(|p| (p[0], p[1])).collect());
    let fitted = BoundsTree::build(flat.windows(2).map(|p| (p[0], p[1])).collect());
    let mut previous = 0.;
    let mut final_result = None;
    for divisor in [8., 16.] {
        let step = tolerance / divisor;
        let mut errors = Vec::new();
        directed_samples(points, &fitted, step, &mut errors).map_err(|e| {
            format!(
                "{e}（源→候选，source_points={}，flat_points={}，step={step}）",
                points.len(),
                flat.len()
            )
        })?;
        directed_samples(&flat, &original, step, &mut errors).map_err(|e| {
            format!(
                "{e}（候选→源，source_points={}，flat_points={}，step={step}）",
                points.len(),
                flat.len()
            )
        })?;
        errors.sort_by(f64::total_cmp);
        let measured = *errors.last().unwrap_or(&f64::INFINITY);
        // 距离函数为1-Lipschitz，加半采样步长与曲线展开界限，避免稀采样漏峰。
        let bound = measured + step * 0.5 + flatten_error;
        let p95 = errors[((errors.len().saturating_sub(1)) as f64 * 0.95).ceil() as usize];
        final_result = Some((
            bound,
            p95 + flatten_error,
            step,
            (measured - previous).abs(),
        ));
        previous = measured;
    }
    optional_budget::check()?;
    Ok(final_result.unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn point(x: f64, y: f64) -> Point {
        Point { x, y }
    }
    fn endpoints(fit: &Fit) -> Vec<Point> {
        std::iter::once(fit.start)
            .chain(fit.segments.iter().map(|s| match s {
                Segment::Line { to } | Segment::Cubic { to, .. } => *to,
            }))
            .collect()
    }
    #[test]
    fn straight_run_uses_one_segment_and_exact_endpoints() {
        let points: Vec<_> = (0..101).map(|i| point(i as f64, 10.)).collect();
        let fit = constrained_fit(&points, 0.5, &[]).unwrap();
        assert_eq!(fit.segments.len(), 1);
        assert_eq!(endpoints(&fit), vec![points[0], points[100]]);
        assert!(fit.max_error <= 0.5);
    }
    #[test]
    fn protected_point_survives_even_when_collinear() {
        let points = vec![point(0., 0.), point(1., 0.), point(2., 0.)];
        let fit = constrained_fit(&points, 0.5, &[1]).unwrap();
        assert!(endpoints(&fit).contains(&points[1]));
    }
    #[test]
    fn narrow_spike_cannot_be_traded_for_a_smaller_path() {
        let points = vec![
            point(0., 0.),
            point(40., 0.),
            point(40.5, 8.),
            point(41., 0.),
            point(80., 0.),
        ];
        let fit = constrained_fit(&points, 0.25, &[2]).unwrap();
        assert!(endpoints(&fit).contains(&points[2]));
        assert!(fit.max_error <= 0.25);
        assert!(fit.convergence_delta <= 0.025);
    }
    #[test]
    fn rejects_nonfinite_degenerate_and_invalid_constraints() {
        assert!(constrained_fit(&[], 0.5, &[]).is_err());
        assert!(constrained_fit(&[point(0., 0.), point(f64::NAN, 1.)], 0.5, &[]).is_err());
        assert!(constrained_fit(&[point(0., 0.), point(1., 1.)], 0., &[]).is_err());
        assert!(constrained_fit(&[point(0., 0.), point(1., 1.)], 0.5, &[3]).is_err());
    }
    #[test]
    fn persisted_boundary_coordinates_roundtrip_without_ulp_changes() {
        let original = point(60.007853268880204, 0.022508419693074842);
        let encoded = serde_json::to_vec(&original).unwrap();
        let reopened: Point = serde_json::from_slice(&encoded).unwrap();
        assert_eq!(original, reopened);
    }
}

#[cfg(test)]
mod source_span_tests;

#[cfg(test)]
mod topology_pair_tests;

#[cfg(test)]
mod independent_source4_tests;

#[cfg(not(pure_geometry))]
mod band_source;
#[cfg(all(test, not(pure_geometry)))]
mod band_source_tests;

pub mod measured_band_cap_fit;

// 仅未授来源草稿研究；未接入产品执行入口。
pub mod measured_band_assembly;

// 完整供给原生图的研究路径账本；不授整图来源或画质资格。
pub mod measured_feature_trails;

// 逐字段统计文档自有容量；不转移文档所有权。
pub mod measured_document_retained;

// 同父预算下的有界输入与原子证据写入。
pub mod measured_pipeline_io;

// 借用原JSON逐字段复核语义，仍须独立验收来源与画质。
pub mod measured_raw_semantics;

// 同标准CLI的来源6输出表示；不引入研究整图栈。
#[cfg(feature="verified-source6-cli")] pub mod source6_output_cli;
#[cfg(feature="verified-source6-cli")] mod measured_two_material_overlay;

mod global_expansion_smoothing;
#[cfg(test)] mod global_expansion_production_tests;

mod protected_initial_precision;
#[cfg(test)]
mod protected_initial_precision_tests;
