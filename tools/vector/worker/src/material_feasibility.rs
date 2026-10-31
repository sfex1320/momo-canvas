//! 有限训练搜索后的独立可行性证书；不改变原求解器及其失败/收敛状态。
//! 只处理已完成固定64/320搜索的best training iterate。外部取消/超时/错误不得授证。
use crate::material_model::{
    self, Evaluation, Fit, MAX_ITERATIONS, MAX_RESIDUAL_CALLS, Patch, RgbBox,
};
pub const VERSION: &str = "original-gates-bounded-training-iterate-v1";
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Converged,
    BoundedFeasibleUnprovenOptimality,
}
#[derive(Debug)]
pub struct Certificate {
    pub kind: Kind,
    pub params: [f64; 4],
    pub evaluation: Evaluation,
    pub optimizer_converged: bool,
    pub internal_search_budget_reached: bool,
    pub residual_call_budget_exhausted: bool,
    pub iterations_limit_reached: bool,
}
pub fn certify(
    fit: &Fit,
    patch: &Patch,
    fg: &RgbBox,
    bg: &RgbBox,
    sigma: f64,
    tau: f64,
) -> Result<Option<Certificate>, String> {
    if !sigma.is_finite() || sigma <= 0. || tau != (3. * sigma).max(0.025) {
        return Err("可行性证书不能更改原sigma或完整RGB容差".into());
    }
    let valid_box = |b: &RgbBox| {
        (0..3).all(|i| {
            b.lo[i].is_finite()
                && b.hi[i].is_finite()
                && 0. <= b.lo[i]
                && b.lo[i] <= b.hi[i]
                && b.hi[i] <= 1.
        })
    };
    if !valid_box(fg) || !valid_box(bg) {
        return Err("材质盒必须有限且位于原RGB范围".into());
    }
    let separation = (0..3)
        .map(|i| {
            (fg.lo[i] - bg.hi[i])
                .max(bg.lo[i] - fg.hi[i])
                .max(0.)
                .powi(2)
        })
        .sum::<f64>()
        .sqrt();
    if separation <= 2. * tau {
        return Ok(None);
    }
    let origin = patch.raw_corner.map(|v| v + 0.5);
    if origin
        .iter()
        .any(|v| !v.is_finite() || v.fract() != 0. || *v < 2. || *v > 16381.)
        || patch
            .rgb
            .iter()
            .flatten()
            .any(|v| !v.is_finite() || !(0. ..=1.).contains(v))
        || !patch.train.iter().any(|v| *v)
        || !patch.train.iter().any(|v| !*v)
    {
        return Err("原像素/独立留出/坐标合同无效".into());
    }
    for i in 0..25 {
        let x = origin[0] - 2. + (i % 5) as f64;
        let y = origin[1] - 2. + (i / 5) as f64;
        if patch.coords[i] != [x, y] || patch.train[i] != ((x as usize + 2 * y as usize) % 4 != 0) {
            return Err("像素窗口或固定训练留出掩码改变".into());
        }
    }
    let (Some(initial), Some(solver)) = (&fit.initial, &fit.solver) else {
        return Ok(None);
    };
    let expected = material_model::initialize(patch, fg, bg, tau).map_err(str::to_string)?;
    if *initial != expected {
        return Err("原训练初始化及有界参数证据改变".into());
    }
    if !solver.cost.is_finite()
        || solver.cost < 0.
        || !solver.params.iter().all(|v| v.is_finite())
        || solver.calls > MAX_RESIDUAL_CALLS
        || solver.iterations > MAX_ITERATIONS
    {
        return Err("求解状态非有限或超出原固定预算".into());
    }
    let kind = if fit.supported
        && fit.reasons.is_empty()
        && solver.converged
        && !solver.budget_exhausted
        && matches!(
            solver.reason,
            "GRADIENT_TOLERANCE" | "STEP_TOLERANCE" | "COST_TOLERANCE"
        ) {
        Kind::Converged
    } else {
        if fit.reasons.is_empty()
            || fit
                .reasons
                .iter()
                .any(|r| !matches!(*r, "SOLVER_NOT_CONVERGED" | "RESIDUAL_BUDGET_EXHAUSTED"))
        {
            return Ok(None);
        }
        let bounded = (solver.reason == "RESIDUAL_CALL_BUDGET_EXCEEDED"
            && solver.budget_exhausted
            && solver.calls == MAX_RESIDUAL_CALLS)
            || (solver.reason == "ITERATION_LIMIT"
                && !solver.budget_exhausted
                && solver.iterations == MAX_ITERATIONS);
        if solver.converged || !bounded {
            return Ok(None);
        }
        Kind::BoundedFeasibleUnprovenOptimality
    };
    let eps = 64. * f64::EPSILON;
    if (0..4).any(|i| {
        let margin = eps * 1f64.max(initial.lower[i].abs()).max(initial.upper[i].abs());
        solver.params[i] - initial.lower[i] <= margin
            || initial.upper[i] - solver.params[i] <= margin
    }) {
        return Ok(None);
    }
    // 只重验唯一训练cost所选参数；从未用heldout选择、调参或补跑。
    let e = material_model::evaluate(patch, fg, bg, solver.params, tau).map_err(str::to_string)?;
    if !e
        .alpha
        .iter()
        .chain(e.residual_l2.iter())
        .all(|v| v.is_finite())
        || !e.training_rgb_pass
        || !e.heldout_rgb_pass
        || !e.all_rgb_pass
        || !e.physical_pass
        || !e.movement_pass
        || !e.actual_arm_pass
        || !e.distinct
    {
        return Ok(None);
    }
    Ok(Some(Certificate {
        kind,
        params: solver.params,
        evaluation: e,
        optimizer_converged: solver.converged,
        internal_search_budget_reached: solver.budget_exhausted
            || solver.reason == "ITERATION_LIMIT",
        residual_call_budget_exhausted: solver.budget_exhausted,
        iterations_limit_reached: solver.reason == "ITERATION_LIMIT",
    }))
}
