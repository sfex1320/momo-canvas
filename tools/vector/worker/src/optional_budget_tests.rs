use crate::{
    Point, Region, Segment,
    document::{self, Document, Face, Options, Reference, SharedEdge},
    optional_budget,
};
use std::time::Duration;

thread_local! {
    static EXPIRE_ON_FIRST_COMMIT: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
}
pub(crate) fn candidate_committed() {
    EXPIRE_ON_FIRST_COMMIT.with(|count| {
        if let Some(previous) = count.get() {
            count.set(Some(previous + 1));
            if previous == 0 {
                optional_budget::expire_now_for_test();
            }
        }
    });
}
fn exact_bits(value: serde_json::Value) -> serde_json::Value {
    match value {
        serde_json::Value::Number(n) if n.is_f64() => {
            serde_json::json!({"$bits":format!("{:016x}",n.as_f64().unwrap().to_bits())})
        }
        serde_json::Value::Array(a) => {
            serde_json::Value::Array(a.into_iter().map(exact_bits).collect())
        }
        serde_json::Value::Object(o) => {
            serde_json::Value::Object(o.into_iter().map(|(k, v)| (k, exact_bits(v))).collect())
        }
        v => v,
    }
}

fn baseline() -> (Document, Options) {
    let circle = |r: f64| {
        let mut p = (0..64)
            .map(|i| {
                let t = i as f64 / 64. * std::f64::consts::TAU;
                Point {
                    x: 32. + r * t.cos(),
                    y: 32. + r * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        p.push(p[0]);
        p
    };
    let edges = [circle(20.), circle(2.)]
        .into_iter()
        .enumerate()
        .map(|(id, source)| SharedEdge {
            id,
            left: if id == 0 { Some(0) } else { None },
            right: if id == 0 { None } else { Some(0) },
            start_node: id as u32,
            end_node: id as u32,
            closed: true,
            fit: crate::preserve_polyline(&source, 0.5).unwrap(),
            source_points: source,
        })
        .collect();
    let doc = Document {
        schema_version: 1,
        source_hash: Some("synthetic-only".into()),
        coordinate_version: 1,
        fallback_edges: vec![0, 1],
        source_boundary_fallback: None,
        flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
        width: 64,
        height: 64,
        generation: 3,
        edges,
        faces: vec![Face {
            id: 0,
            fill: "#ffcc66".into(),
            opacity: 1.,
            rings: vec![
                vec![Reference {
                    edge: 0,
                    reverse: false,
                }],
                vec![Reference {
                    edge: 1,
                    reverse: true,
                }],
            ],
        }],
    };
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![Region {
            x: 50.,
            y: 31.,
            width: 4.,
            height: 2.,
        }],
    };
    document::validate(&doc).unwrap();
    (doc, options)
}

#[test]
fn zero_budget_keeps_full_good_doc_hole_protection_and_original_svg() {
    let (mut doc, options) = baseline();
    let before = serde_json::to_value(&doc).unwrap();
    let before_bits = exact_bits(before.clone());
    let svg = document::export_svg(&doc).unwrap();
    {
        let _scope = optional_budget::Scope::new(Duration::ZERO);
        document::optimize_flat_fallbacks(&mut doc, &options);
    }
    assert_eq!(
        serde_json::to_value(&doc).unwrap(),
        before,
        "耗尽预算不得泄漏部分或完整新Fit"
    );
    assert_eq!(exact_bits(serde_json::to_value(&doc).unwrap()), before_bits);
    assert_eq!(document::export_svg(&doc).unwrap(), svg);
    assert_eq!(doc.faces[0].rings.len(), 2);
}

#[test]
fn expiration_after_first_real_candidate_restores_all_fit_bits_and_other_fields() {
    let (mut doc, options) = baseline();
    doc.edges[0].fit.convergence_delta = -0.0;
    document::validate(&doc).unwrap();
    let before = exact_bits(serde_json::to_value(&doc).unwrap());
    let svg = document::export_svg(&doc).unwrap();
    EXPIRE_ON_FIRST_COMMIT.with(|count| count.set(Some(0)));
    document::optimize_flat_fallbacks(&mut doc, &options);
    let commits = EXPIRE_ON_FIRST_COMMIT.with(|count| count.take());
    assert_eq!(commits, Some(1), "必须确实写入过一个新Fit后才模拟资源耗尽");
    assert_eq!(
        exact_bits(serde_json::to_value(&doc).unwrap()),
        before,
        "部分优化不可泄漏，负零和所有其它字段均须逐位保留"
    );
    assert_eq!(document::export_svg(&doc).unwrap(), svg);
    assert!(!optional_budget::exhausted());
}
#[test]
fn exhausted_scope_interrupts_measure_and_normal_call_recovers_after_drop() {
    let p = [Point { x: 0., y: 0. }, Point { x: 1., y: 0. }];
    let s = [Segment::Line { to: p[1] }];
    {
        let _scope = optional_budget::Scope::new(Duration::ZERO);
        assert!(
            crate::measure(&p, &s, 0.5).is_err(),
            "可选预算耗尽后测量不可继续返回成功"
        );
    }
    let m = crate::measure(&p, &s, 0.5).unwrap();
    assert_eq!(m, (0.0234375, 0.0078125, 0.03125, 0.));
}
#[test]
fn exhausted_scope_interrupts_existing_curve_sampler_without_moving_source() {
    let points = (0..29)
        .map(|i| {
            let x = i as f64 * 0.7;
            inkvec_core::Point::new(527. + x, 803. + x * 0.5 + (i as f64 * 0.8).sin() * 0.6)
        })
        .collect::<Vec<_>>();
    let before = points.clone();
    {
        let _scope = optional_budget::Scope::new(Duration::ZERO);
        assert!(crate::bounded_curves::fit_cubics(&points, 0.125).is_none());
        assert!(optional_budget::exhausted());
    }
    assert_eq!(points, before);
    assert!(crate::bounded_curves::fit_cubics(&points, 0.125).is_some());
}
#[test]
fn inner_exhaustion_restores_live_outer_and_inherits_expired_outer() {
    {
        let _outer = optional_budget::Scope::new(Duration::from_secs(60));
        assert!(!optional_budget::exhausted());
        {
            let _inner = optional_budget::Scope::new(Duration::ZERO);
            assert!(optional_budget::exhausted());
        }
        assert!(!optional_budget::exhausted());
    }
    {
        let _outer = optional_budget::Scope::new(Duration::ZERO);
        {
            let _inner = optional_budget::Scope::new(Duration::from_secs(60));
            assert!(optional_budget::exhausted());
        }
        assert!(optional_budget::exhausted());
    }
    assert!(!optional_budget::exhausted());
}
#[test]
fn scope_unwind_does_not_swallow_true_panic_and_restores_prior_state() {
    let result = std::panic::catch_unwind(|| {
        let _scope = optional_budget::Scope::new(Duration::ZERO);
        panic!("real unrelated failure");
    });
    assert!(result.unwrap_err().downcast_ref::<&str>().is_some());
    assert!(!optional_budget::exhausted());
}
#[test]
fn expired_scope_is_thread_local() {
    let _scope = optional_budget::Scope::new(Duration::ZERO);
    assert!(optional_budget::exhausted());
    assert!(
        !std::thread::spawn(optional_budget::exhausted)
            .join()
            .unwrap()
    );
}
#[test]
fn ample_scope_preserves_original_independent_measure_values_bitwise() {
    let p = [Point { x: 0., y: 0. }, Point { x: 1., y: 0. }];
    let s = [Segment::Line { to: p[1] }];
    let original = crate::measure(&p, &s, 0.5).unwrap();
    let _scope = optional_budget::Scope::new(Duration::from_secs(60));
    let actual = crate::measure(&p, &s, 0.5).unwrap();
    assert_eq!(
        [
            actual.0.to_bits(),
            actual.1.to_bits(),
            actual.2.to_bits(),
            actual.3.to_bits()
        ],
        [
            original.0.to_bits(),
            original.1.to_bits(),
            original.2.to_bits(),
            original.3.to_bits()
        ]
    );
}
