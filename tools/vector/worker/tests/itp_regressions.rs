// 内部曲线候选违反原ITP精度前提时必须有界拒绝；不扩张公共求解器精度承诺。
#[test]
fn scoped_unsupported_itp_precision_returns_typed_budget_failure() {
    let result = kurbo::with_cubic_arclen_budget(1000, || {
        kurbo::common::solve_itp(|x| x - 0.5, 0., 1., 1e-25, 1, 0.2, -0.5, 0.5)
    });
    assert!(result.is_err());
}
#[test]
fn scoped_unrepresentable_bracket_stops_without_fake_convergence() {
    let mut calls = 0;
    let result = kurbo::with_cubic_arclen_budget(1000, || {
        kurbo::common::solve_itp(
            |x| {
                calls += 1;
                assert!(calls <= 100, "旧循环不进展的探针硬限");
                x * x - 2.
            },
            1.,
            2.,
            1e-18,
            1,
            0.2,
            -1.,
            2.,
        )
    });
    assert!(result.is_err());
    assert!(calls < 100);
}
#[test]
fn scoped_nonfinite_residual_is_not_a_successful_root() {
    let result = kurbo::with_cubic_arclen_budget(1000, || {
        kurbo::common::solve_itp(|_| f64::NAN, 0., 1., 1e-6, 1, 0.2, -1., 1.)
    });
    assert!(result.is_err());
}
#[test]
fn ordinary_itp_values_remain_bitwise_equal_inside_scope() {
    let operation = || kurbo::common::solve_itp(|x| x * x - 2., 1., 2., 1e-9, 1, 0.2, -1., 2.);
    let old = operation();
    let scoped = kurbo::with_cubic_arclen_budget(1000, operation).unwrap();
    assert_eq!(old.to_bits(), scoped.to_bits());
}
#[test]
fn scoped_invalid_input_cannot_skip_the_loop_and_claim_success() {
    for epsilon in [f64::NAN, f64::INFINITY, 0., -1.] {
        assert!(
            kurbo::with_cubic_arclen_budget(1000, || kurbo::common::solve_itp(
                |x| x - 0.5,
                0.,
                1.,
                epsilon,
                1,
                0.2,
                -0.5,
                0.5
            ))
            .is_err()
        );
    }
    assert!(
        kurbo::with_cubic_arclen_budget(1000, || kurbo::common::solve_itp(
            |x| x - 0.5,
            0.,
            1.,
            1e-3,
            usize::MAX,
            0.2,
            -0.5,
            0.5
        ))
        .is_err()
    );
}
