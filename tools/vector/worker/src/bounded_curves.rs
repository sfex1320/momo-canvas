//! 成熟 kurbo 拟合的有界适配：不改原测量点、拟合容差或独立复核。
//!
//! 弧长参数与切线计算沿用 Inkvec 0.3.1/0633985 的 curves.rs 中
//! PolylineCurve / fit_cubics_with（Apache-2.0，原许可证及 NOTICE 随工具分发）。
//! 原接口对数值不稳定的局部段可能递归极久；限制采样及弧长递归候选工作量，
//! 仅预算耗尽时用局部原点重试。两次均失败由已有有限分段/原折线路径兜底。
use inkvec_core::Point;
use inkvec_fit::curves::Segment;
use kurbo::{BezPath, CurveFitSample, ParamCurveFit, PathEl, Point as KPoint, Vec2};
use std::cell::Cell;
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};

const MAX_SAMPLES: usize = 65_536;
// 每次拟合内所有弧长/逆弧长计算累计计费；不改变精度或误差分支。
const MAX_ARCLEN_VISITS: usize = 32_768;
struct SampleBudget;
struct PolylineCurve<'a> {
    pts: &'a [Point],
    cum: Vec<f64>,
    remaining: Cell<usize>,
}
impl<'a> PolylineCurve<'a> {
    fn new(pts: &'a [Point], budget: usize) -> Option<Self> {
        if pts.len() < 2 {
            return None;
        }
        let mut cum = Vec::with_capacity(pts.len());
        let mut acc = 0.;
        cum.push(0.);
        for k in 1..pts.len() {
            acc += pts[k].dist(pts[k - 1]);
            cum.push(acc);
        }
        if !acc.is_finite() || acc <= 1e-12 {
            return None;
        }
        Some(Self {
            pts,
            cum,
            remaining: Cell::new(budget),
        })
    }
    fn tick(&self) {
        crate::optional_budget::sampling_tick();
        let left = self.remaining.get();
        if left == 0 {
            // 专属控制流载荷，不触发 panic hook；真实panic绝不伪装为无候选。
            resume_unwind(Box::new(SampleBudget));
        }
        self.remaining.set(left - 1);
    }
    fn total(&self) -> f64 {
        *self.cum.last().unwrap()
    }
    fn pos(&self, t: f64) -> KPoint {
        let s = t.clamp(0., 1.) * self.total();
        let (mut lo, mut hi) = (0usize, self.cum.len() - 1);
        while hi - lo > 1 {
            let mid = (lo + hi) / 2;
            if self.cum[mid] <= s {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        let length = (self.cum[hi] - self.cum[lo]).max(1e-12);
        let u = ((s - self.cum[lo]) / length).clamp(0., 1.);
        let (a, b) = (self.pts[lo], self.pts[hi]);
        KPoint::new(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u)
    }
    fn at(&self, t: f64) -> (KPoint, Vec2) {
        let p = self.pos(t);
        let (a, b) = (self.pos((t - 1e-4).max(0.)), self.pos((t + 1e-4).min(1.)));
        let d = Vec2::new(b.x - a.x, b.y - a.y);
        let n = d.hypot();
        if n < 1e-12 {
            (p, Vec2::new(1., 0.))
        } else {
            (p, d / n)
        }
    }
}
impl ParamCurveFit for PolylineCurve<'_> {
    fn sample_pt_tangent(&self, t: f64, _sign: f64) -> CurveFitSample {
        self.tick();
        let (p, tangent) = self.at(t);
        CurveFitSample { p, tangent }
    }
    fn sample_pt_deriv(&self, t: f64) -> (KPoint, Vec2) {
        self.tick();
        let (p, tan) = self.at(t);
        (p, tan * self.total())
    }
    fn break_cusp(&self, _range: std::ops::Range<f64>) -> Option<f64> {
        self.tick();
        None
    }
}
enum Attempt {
    Complete(Option<Vec<Segment>>),
    Exhausted,
}
fn segments(path: BezPath, first: Point) -> Option<Vec<Segment>> {
    let mut out: Vec<Segment> = Vec::new();
    for element in path.elements() {
        let point = |p: KPoint| Point::new(p.x, p.y);
        match *element {
            PathEl::MoveTo(_) | PathEl::ClosePath => {}
            PathEl::LineTo(p) => out.push(Segment::Line(point(p))),
            PathEl::CurveTo(a, b, p) => out.push(Segment::Cubic(point(a), point(b), point(p))),
            PathEl::QuadTo(a, b) => {
                let p0 = out.last().map(|s| s.end()).unwrap_or(first);
                let (a, b) = (point(a), point(b));
                let c1 = Point::new(p0.x + 2. / 3. * (a.x - p0.x), p0.y + 2. / 3. * (a.y - p0.y));
                let c2 = Point::new(b.x + 2. / 3. * (a.x - b.x), b.y + 2. / 3. * (a.y - b.y));
                out.push(Segment::Cubic(c1, c2, b));
            }
        }
    }
    if out.is_empty() { None } else { Some(out) }
}
fn attempt(pts: &[Point], accuracy: f64, budget: usize) -> Attempt {
    let Some(curve) = PolylineCurve::new(pts, budget) else {
        return Attempt::Complete(None);
    };
    match catch_unwind(AssertUnwindSafe(|| {
        kurbo::with_cubic_arclen_budget(MAX_ARCLEN_VISITS, || {
            kurbo::fit_to_bezpath(&curve, accuracy.max(1e-4))
        })
    })) {
        Ok(Ok(path)) => Attempt::Complete(segments(path, pts[0])),
        Ok(Err(_)) => Attempt::Exhausted,
        Err(payload) if payload.is::<SampleBudget>() => Attempt::Exhausted,
        Err(payload) if payload.is::<crate::optional_budget::Exhausted>() => Attempt::Exhausted,
        Err(payload) => resume_unwind(payload),
    }
}
pub(crate) fn fit_cubics(pts: &[Point], accuracy: f64) -> Option<Vec<Segment>> {
    if crate::optional_budget::exhausted() {
        return None;
    }
    if !accuracy.is_finite()
        || accuracy <= 0.
        || pts.iter().any(|p| !p.x.is_finite() || !p.y.is_finite())
    {
        return None;
    }
    match attempt(pts, accuracy, MAX_SAMPLES) {
        Attempt::Complete(value) => value,
        Attempt::Exhausted => {
            if crate::optional_budget::exhausted() {
                return None;
            }
            let origin = pts[0];
            let local: Vec<_> = pts
                .iter()
                .map(|p| Point::new(p.x - origin.x, p.y - origin.y))
                .collect();
            let Attempt::Complete(Some(value)) = attempt(&local, accuracy, MAX_SAMPLES) else {
                return None;
            };
            let map = |p: Point| Point::new(p.x + origin.x, p.y + origin.y);
            let mut value: Vec<_> = value
                .into_iter()
                .map(|s| match s {
                    Segment::Line(p) => Segment::Line(map(p)),
                    Segment::Cubic(a, b, p) => Segment::Cubic(map(a), map(b), map(p)),
                    other => other,
                })
                .collect();
            // 源端点使用原值，避免局部坐标往返产生ULP而被端点守卫误拒。
            match value.last_mut()? {
                Segment::Line(p) | Segment::Cubic(_, _, p) => *p = *pts.last()?,
                Segment::Arc { .. } => return None,
            }
            Some(value)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn points() -> Vec<Point> {
        (0..29)
            .map(|i| {
                let x = i as f64 * 0.7;
                Point::new(527. + x, 803. + x * 0.5 + (i as f64 * 0.8).sin() * 0.6)
            })
            .collect()
    }
    #[test]
    fn normal_candidate_is_value_identical_to_fixed_upstream() {
        let p = points();
        assert_eq!(
            format!("{:?}", fit_cubics(&p, 0.125)),
            format!(
                "{:?}",
                inkvec_fit::curves::fit_cubics_with(&p, 0.125, false)
            )
        );
    }
    #[test]
    fn exhausted_kernel_returns_control_without_changing_source() {
        let p = points();
        let before = p.clone();
        assert!(matches!(attempt(&p, 0.125, 2), Attempt::Exhausted));
        assert_eq!(p, before);
        assert!(fit_cubics(&p, 0.125).is_some());
    }
    #[test]
    fn invalid_or_degenerate_input_does_not_enter_the_kernel() {
        assert!(fit_cubics(&[], 0.125).is_none());
        assert!(fit_cubics(&[Point::new(1., 1.); 2], 0.125).is_none());
        assert!(fit_cubics(&[Point::new(f64::NAN, 1.), Point::new(2., 3.)], 0.125).is_none());
    }
}
