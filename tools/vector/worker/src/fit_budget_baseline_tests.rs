use super::*;
fn recorded_failure() -> Document {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/fit-budget/generated-source-v2-INVALID.json");
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(p).unwrap()).unwrap();
    assert_eq!(v["INVALID_UNVALIDATED_DIAGNOSTIC_ONLY"], true);
    serde_json::from_value(v["document"].clone()).unwrap()
}
#[test]
fn real_first_fitted_budget_can_return_only_a_fully_validated_same_measured_source() {
    let original = recorded_failure();
    let failure = crate::topology::fitted_conflicts_and_rings(&original).unwrap_err();
    assert_eq!(failure.layer, crate::topology::TopologyLayer::Budget);
    assert_eq!(failure.message, "拓扑线段超过预算");
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let mut out = finish_flat_fits(original.clone(), &options)
        .expect("首次初始Fit资源拒绝后应可保留通过全部原门的同测量source基线，不能更改source/门");
    validate(&out).unwrap();
    for (a, b) in original.edges.iter().zip(&out.edges) {
        assert_eq!(a.source_points.len(), b.source_points.len());
        for (p, q) in a.source_points.iter().zip(&b.source_points) {
            assert_eq!(
                (p.x.to_bits(), p.y.to_bits()),
                (q.x.to_bits(), q.y.to_bits())
            );
        }
    }
    for (a, b) in out.edges.iter_mut().zip(&original.edges) {
        a.fit = b.fit.clone();
    }
    assert_eq!(
        serde_json::to_value(&out).unwrap(),
        serde_json::to_value(&original).unwrap(),
        "除Fit以外完整对象必须逐值不变"
    );
}
#[test]
fn only_first_exact_budget_of_new_measured_source_is_admitted() {
    let doc = recorded_failure();
    let mut p = crate::topology::TopologyFailure {
        layer: crate::topology::TopologyLayer::Budget,
        message: "拓扑线段超过预算".into(),
        edges: None,
        segments: None,
    };
    assert!(initial_measured_fit_budget(&doc, 0, &p));
    assert!(!initial_measured_fit_budget(&doc, 1, &p));
    for text in [
        "拓扑空间索引遍历超过预算",
        "局部曲线证明超过工作预算",
        "候选出现自交、非关联边交叉或重叠",
    ] {
        p.message = text.into();
        assert!(!initial_measured_fit_budget(&doc, 0, &p));
    }
    p.message = "拓扑线段超过预算".into();
    for layer in [
        crate::topology::TopologyLayer::Source,
        crate::topology::TopologyLayer::Fitted,
        crate::topology::TopologyLayer::Structure,
    ] {
        p.layer = layer;
        assert!(!initial_measured_fit_budget(&doc, 0, &p));
    }
    p.layer = crate::topology::TopologyLayer::Budget;
    let mut old = doc.clone();
    old.flat_profile
        .as_mut()
        .unwrap()
        .source_measurement
        .as_mut()
        .unwrap()
        .version = 1;
    assert!(!initial_measured_fit_budget(&old, 0, &p));
    old.flat_profile = None;
    assert!(!initial_measured_fit_budget(&old, 0, &p));
}
#[test]
fn baseline_cannot_hide_source_failure_or_cancellation() {
    let mut doc = recorded_failure();
    doc.edges[0].source_points[0].x = f64::NAN;
    assert!(measured_source_line_baseline(doc).is_err());
    let doc = recorded_failure();
    let scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(measured_source_line_baseline(doc).is_err());
    drop(scope);
}
