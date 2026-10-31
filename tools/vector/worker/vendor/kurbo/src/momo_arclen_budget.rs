//! MOMO 智能画布本地补丁：cubic 弧长递归的线程级工作量预算。
//!
//! 来源：基于 kurbo 0.13.1（linebender/kurbo，Apache-2.0 OR MIT，根端从本地 Cargo 缓存
//! 复制到 vendor 目录）。feature显式启用时，cubic递归入口tick计费；
//! common::solve_itp仅在活跃scope中拒绝不支持的精度、非有限输入和浮点不进展。
//! 正常支持范围内的浮点表达式、运算顺序和递归结构保持上游原样；
//! 不支持的候选返回受控拒绝，不将溢出/停滞冒充有效拟合。
//!
//! 预算语义：[`with_cubic_arclen_budget`] 在本线程启用按 `arclen_rec` 进入次数计量的
//! 工作量预算（覆盖 arclen 与 inv_arclen 触发的全部递归，按递归访问次数计费，
//! 不是整图墙钟时限）。本模块仅在显式启用 `momo-work-budget` Cargo feature
//! （隐含 `std`）时编译；未启用该 feature 时（普通调用、no_std 构建、
//! 未打补丁的 panic = "abort" 构建）`tick` 不存在，行为与上游 0.13.1 完全一致。

// 本补丁依赖 catch_unwind/resume_unwind 做受控展开；仅在启用 momo-work-budget feature 时
// 参与编译，该组合下 panic = "abort" 会让预算耗尽直接 abort 进程而不是返回错误，
// 因此拒绝该组合，避免静默失效（未启用本 feature 的 std/no_std 构建不受任何影响）。
#[cfg(all(feature = "momo-work-budget", panic = "abort"))]
compile_error!(
    "kurbo MOMO arclen budget (momo_arclen_budget) requires panic = \"unwind\": \
     it catches a private payload with catch_unwind, and with panic = \"abort\" budget \
     exhaustion would abort the process instead of returning CubicArclenBudgetExceeded"
);

use std::cell::Cell;
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};

thread_local! {
    /// 当前线程激活预算的剩余进入次数；`None` = 无 scope（库默认行为）。
    static VISITS_REMAINING: Cell<Option<usize>> = const { Cell::new(None) };
}

/// 私有零尺寸 payload：唯一标识「本 scope 预算耗尽」。
///
/// 模块私有，外部无法构造或 downcast 识别；公开的 [`CubicArclenBudgetExceeded`]
/// 与之分离，scope 只吞本类型，其它 panic（含外部取消）一律原样重抛。
struct BudgetExceededPayload;

/// 预算耗尽的公开报告类型（与内部私有 payload 完全分离，外部无法伪造）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct CubicArclenBudgetExceeded;

/// RAII 守卫：无论正常返回、预算耗尽还是真正的 panic，都还原进入 scope 前的线程预算。
struct RestoreBudget {
    prev: Option<usize>,
}

impl Drop for RestoreBudget {
    fn drop(&mut self) {
        VISITS_REMAINING.with(|cell| cell.set(self.prev));
    }
}

/// 每次进入 `arclen_rec` 首先调用。无激活预算时为空操作。
#[inline]
pub(crate) fn tick() {
    VISITS_REMAINING.with(|cell| {
        if let Some(remaining) = cell.get() {
            if remaining == 0 {
                // 预算耗尽：以本 scope 专属私有 payload 展开。resume_unwind 不触发
                // panic hook，也不经过全局 hook，调用方（本模块）负责捕获并转为公开错误。
                resume_unwind(Box::new(BudgetExceededPayload));
            }
            cell.set(Some(remaining - 1));
        }
    });
}

/// 仅活跃的MOMO候选scope：ITP不能满足原浮点/精度前提或已不再进展时拒绝候选。
/// 不捕获其它panic；scope之外为空操作，保留库原调用合同与运算。
#[inline]
pub(crate) fn reject_itp_precision_if_active() {
    VISITS_REMAINING.with(|cell| {
        if cell.get().is_some() {
            resume_unwind(Box::new(BudgetExceededPayload));
        }
    });
}

/// 在本线程启用 cubic 弧长递归工作量预算，执行 `operation`。
///
/// 预算按 `arclen_rec` 进入次数计量，覆盖 `arclen` 与 `inv_arclen` 触发的全部递归
/// （每次进入递归函数首先消耗 1 次）。`max_visits` 为 0 时第一次进入即报告耗尽。
///
/// - 预算耗尽返回 `Err(CubicArclenBudgetExceeded)`；
/// - `operation` 内的其它 panic（含外部取消）以原 payload 继续传播；
/// - 不支持嵌套：同线程已有激活 scope 时立即 panic，不会默默重置外层预算；
/// - scope 结束（正常、耗尽或 panic）总是把线程预算还原为进入前的状态。
///
/// 不更改全局 panic hook；预算耗尽不经过 panic hook（`resume_unwind`）。
///
/// # Panics
/// - 同线程嵌套调用本函数；
/// - `operation` 自身 panic 时原样传播（本函数不拦截非预算 panic）。
#[doc(hidden)]
pub fn with_cubic_arclen_budget<T>(
    max_visits: usize,
    operation: impl FnOnce() -> T,
) -> Result<T, CubicArclenBudgetExceeded> {
    // 先检查是否已有激活预算，再决定是否安装：嵌套时不得先 replace 再 panic，
    // 否则 panic hook 观察到的已是新预算、外层预算被悄悄覆盖。仅在无激活预算时写入。
    let prev = VISITS_REMAINING.with(|cell| {
        let prev = cell.get();
        if prev.is_none() {
            cell.set(Some(max_visits));
        }
        prev
    });
    if prev.is_some() {
        panic!("kurbo momo_arclen_budget: nested cubic arclen budget scopes are not supported");
    }
    // 嵌套拒绝未写入TLS，不能安装会回滚外层hook期间真实扣费的守卫。
    let _restore = RestoreBudget { prev };
    match catch_unwind(AssertUnwindSafe(operation)) {
        Ok(value) => Ok(value),
        Err(payload) => {
            if payload.downcast_ref::<BudgetExceededPayload>().is_some() {
                Err(CubicArclenBudgetExceeded)
            } else {
                // 真正的 panic / 外部取消：原封重抛。
                resume_unwind(payload)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{CubicArclenBudgetExceeded, with_cubic_arclen_budget};
    use crate::{
        BezPath, CubicBez, CurveFitSample, ParamCurve, ParamCurveArclen, ParamCurveDeriv,
        ParamCurveFit, Point, Vec2, fit_to_bezpath,
    };

    /// 双拐点曲线：配合 0.0 精度会顶到 depth=20 的满二叉递归（确定性深树）。
    fn deep_curve() -> CubicBez {
        CubicBez::new((0.0, 0.0), (0.5, 1.0), (0.5, -1.0), (1.0, 0.0))
    }

    /// y = x^2 曲线（与 cubicbez.rs 既有测试同源），常规精度下递归很浅。
    fn gentle_curve() -> CubicBez {
        CubicBez::new(
            (0.0, 0.0),
            (1.0 / 3.0, 0.0),
            (2.0 / 3.0, 1.0 / 3.0),
            (1.0, 1.0),
        )
    }

    #[test]
    fn budget_zero_and_one_return_from_deep_arclen() {
        let c = deep_curve();
        // 预算 0：第一次进入 arclen_rec 即报告耗尽。
        let err =
            with_cubic_arclen_budget(0, || c.arclen(0.0)).expect_err("预算 0 必须立即返回预算耗尽");
        assert_eq!(err, CubicArclenBudgetExceeded);
        // 预算 1：根节点消耗唯一一次，第一层递归即耗尽；深树必须快速返回而非展开。
        let err = with_cubic_arclen_budget(1, || c.arclen(0.0))
            .expect_err("预算 1 必须在第一层递归返回预算耗尽");
        assert_eq!(err, CubicArclenBudgetExceeded);
        // 小额预算：足以越过根节点、不足以完成整棵树 → 递归中途耗尽。
        let err =
            with_cubic_arclen_budget(1000, || c.arclen(0.0)).expect_err("小额预算应在递归中途耗尽");
        assert_eq!(err, CubicArclenBudgetExceeded);
    }

    #[test]
    fn generous_budget_arclen_and_inv_arclen_match_unscoped_bitwise() {
        let c = gentle_curve();
        let accuracy = 1e-9;
        let expected = c.arclen(accuracy);
        let got =
            with_cubic_arclen_budget(usize::MAX, || c.arclen(accuracy)).expect("足额预算必须成功");
        assert_eq!(
            got.to_bits(),
            expected.to_bits(),
            "scoped arclen 与原值必须逐位一致"
        );

        // inv_arclen 内部多次调用 arclen / subsegment arclen，同样被预算覆盖。
        let arc = expected * 0.37;
        let expected_t = c.inv_arclen(arc, accuracy);
        let got_t = with_cubic_arclen_budget(usize::MAX, || c.inv_arclen(arc, accuracy))
            .expect("足额预算必须成功");
        assert_eq!(
            got_t.to_bits(),
            expected_t.to_bits(),
            "scoped inv_arclen 与原值必须逐位一致"
        );
    }

    /// 合成拟合源：直接包裹一条三次曲线（合成数据，非客户素材）。
    struct SyntheticSource(CubicBez);

    impl ParamCurveFit for SyntheticSource {
        fn sample_pt_tangent(&self, t: f64, _sign: f64) -> CurveFitSample {
            let (p, d) = self.sample_pt_deriv(t);
            CurveFitSample { p, tangent: d }
        }

        fn sample_pt_deriv(&self, t: f64) -> (Point, Vec2) {
            (self.0.eval(t), self.0.deriv().eval(t).to_vec2())
        }

        fn break_cusp(&self, _range: std::ops::Range<f64>) -> Option<f64> {
            None
        }
    }

    #[test]
    fn fit_to_bezpath_under_budget_matches_unscoped() {
        let source = SyntheticSource(gentle_curve());
        let accuracy = 1e-6;
        let expected: BezPath = fit_to_bezpath(&source, accuracy);
        let got = with_cubic_arclen_budget(usize::MAX, || fit_to_bezpath(&source, accuracy))
            .expect("足额预算下 fit 必须成功");
        assert_eq!(got, expected, "scoped fit_to_bezpath 与原结果必须逐值一致");
    }

    #[test]
    fn real_panic_propagates_and_tls_is_restored() {
        let c = gentle_curve();
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            with_cubic_arclen_budget(usize::MAX, || {
                let _ = c.arclen(1e-9);
                panic!("operation-failure");
            })
        }));
        let payload = result.expect_err("非预算 panic 必须继续传播");
        let msg = payload
            .downcast_ref::<&str>()
            .expect("原始 panic payload 必须原封不动");
        assert_eq!(*msg, "operation-failure");
        // TLS 已恢复：新的 0 预算 scope 立即生效（不被残留预算污染）。
        let err = with_cubic_arclen_budget(0, || c.arclen(1e-9))
            .expect_err("panic 后线程预算必须已还原为无 scope");
        assert_eq!(err, CubicArclenBudgetExceeded);
    }

    /// 模拟外部取消的自定义 payload 类型（与预算私有 payload 无关）。
    #[derive(Debug)]
    struct CancelSignal {
        code: u32,
        detail: String,
    }

    #[test]
    fn custom_panic_any_payload_passes_through_untouched() {
        let c = gentle_curve();
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            with_cubic_arclen_budget(usize::MAX, || {
                let _ = c.arclen(1e-9);
                std::panic::panic_any(CancelSignal {
                    code: 42,
                    detail: String::from("native-side cancellation"),
                });
            })
        }));
        let payload = outcome.expect_err("自定义 panic payload 必须继续传播");
        // 原型（自定义类型）保持不变成原样穿透，不得被吞或改型。
        let signal = payload
            .downcast_ref::<CancelSignal>()
            .expect("payload 原型必须是原始自定义类型");
        assert_eq!(signal.code, 42, "payload 内容必须原样穿透");
        assert_eq!(signal.detail, "native-side cancellation");
        // TLS 已恢复：scope 结束后预算不残留。
        let err = with_cubic_arclen_budget(0, || c.arclen(1e-9))
            .expect_err("自定义 payload panic 后线程预算必须已还原");
        assert_eq!(err, CubicArclenBudgetExceeded);
    }

    /// 共线退化直线：lp_lc == 0，arclen_rec 在 depth 0 即命中基例，
    /// 每次 `arclen` 恰好消耗 1 次进入（确定性计费单位）。
    fn unit_line() -> CubicBez {
        CubicBez::new((0.0, 0.0), (1.0 / 3.0, 0.0), (2.0 / 3.0, 0.0), (1.0, 0.0))
    }

    #[test]
    fn adjacent_scopes_do_not_pollute_each_other() {
        let c = gentle_curve();
        let line = unit_line();
        let plain = c.arclen(1e-9);
        assert!(plain.is_finite() && plain > 0.0);
        let plain_line = line.arclen(1e-9);
        assert!(plain_line.is_finite() && plain_line > 0.0);
        // 同一 scope、预算 1：第一次直线 arclen 恰好用掉唯一一次进入并成功，
        // 第二次调用在同一 scope 内立即耗尽 → 精确证明预算按进入次数累计收费。
        let mut first_len = None;
        let err = with_cubic_arclen_budget(1, || {
            first_len = Some(line.arclen(1e-9));
            line.arclen(1e-9)
        })
        .expect_err("同 scope 第二次调用必须耗尽预算");
        assert_eq!(err, CubicArclenBudgetExceeded);
        let first = first_len.expect("同 scope 第一次调用必须在预算内成功");
        assert_eq!(
            first.to_bits(),
            plain_line.to_bits(),
            "scoped 直线 arclen 与原值必须逐位一致"
        );
        // scope 外普通调用：无任何预算，行为与上游一致。
        assert_eq!(c.arclen(1e-9).to_bits(), plain.to_bits());
        // 其后独立 scope 全新生效。
        let got = with_cubic_arclen_budget(usize::MAX, || c.arclen(1e-9))
            .expect("相邻 scope 不得互相污染");
        assert_eq!(got.to_bits(), plain.to_bits());
    }

    #[test]
    fn budgets_are_thread_local() {
        let c = deep_curve();
        let handle = std::thread::spawn(move || with_cubic_arclen_budget(0, || c.arclen(0.0)));
        // join 先拿到线程结果（内层 panic 会返回 join Err），再取 scope 的 Result。
        let err = handle
            .join()
            .expect("子线程正常返回")
            .expect_err("子线程的 0 预算 scope 应返回耗尽");
        assert_eq!(err, CubicArclenBudgetExceeded);
        // 主线程不受子线程 scope 影响。
        with_cubic_arclen_budget(usize::MAX, || c.arclen(1e-9)).expect("线程本地预算不得串线");
    }

    #[test]
    fn nested_scope_is_rejected_explicitly() {
        let c = gentle_curve();
        let mut inner_ran = false;
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _ = with_cubic_arclen_budget(usize::MAX, || {
                let _ = with_cubic_arclen_budget(usize::MAX, || {
                    inner_ran = true;
                    c.arclen(1e-9)
                });
            });
        }));
        let payload = result.expect_err("嵌套 scope 必须被拒绝并 panic");
        let msg = payload
            .downcast_ref::<&str>()
            .expect("拒绝 panic 应携带可读信息");
        assert!(msg.contains("nested"), "拒绝信息应说明嵌套不受支持: {msg}");
        // 拒绝必须先于安装新预算：inner closure 不得运行，外层预算未被触碰。
        assert!(!inner_ran, "嵌套拒绝时 inner closure 不得运行");
        // 外层 scope 的预算在拒绝 panic 传播后仍被 RAII 还原。
        let err = with_cubic_arclen_budget(0, || c.arclen(1e-9))
            .expect_err("拒绝嵌套后线程预算必须已还原");
        assert_eq!(err, CubicArclenBudgetExceeded);
    }

    /// 合成退化/非有限输入：仅验证工作量防护（预算耗尽能返回），不代表任何客户图复现。
    #[test]
    fn synthetic_non_finite_curve_is_contained_by_budget() {
        let bad = CubicBez::new(
            (0.0, 0.0),
            (f64::NAN, 1.0),
            (f64::INFINITY, -1.0),
            (1.0, f64::NEG_INFINITY),
        );
        let err = with_cubic_arclen_budget(64, || bad.arclen(1e-11))
            .expect_err("非有限曲线在预算内必须返回耗尽而非挂起");
        assert_eq!(err, CubicArclenBudgetExceeded);
    }
}
