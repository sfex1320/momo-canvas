use crate::{
    Region, Segment,
    document::{self, Document, Options},
    protected_initial_precision::Policy,
};
fn png() -> &'static [u8] {
    include_bytes!("../tests/fixtures/protected-refit/original.png")
}
fn options() -> Options {
    Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![Region {
            x: 0.,
            y: 0.,
            width: 32.,
            height: 32.,
        }],
    }
}
fn baseline(o: &Options) -> Document {
    match crate::ridge_guided_source::create(png(), o) {
        Ok(d) => d,
        Err(crate::ridge_guided_source::CreateError::Fatal(s)) => panic!("fatal {s}"),
        Err(crate::ridge_guided_source::CreateError::Unsupported(s)) => panic!("unsupported {s}"),
    }
}
fn nonfit(d: &Document) -> serde_json::Value {
    let mut v = serde_json::to_value(d).unwrap();
    for e in v["edges"].as_array_mut().unwrap() {
        e.as_object_mut().unwrap().remove("fit");
    }
    v
}
#[test]
fn original_png_initial_trace_full_region_curves_and_micro_are_preserved() {
    let o = options();
    let base = baseline(&o);
    let (d, reason) = crate::trace::trace_ridge_guided_logo(png(), &o, &[], 2).unwrap();
    assert!(reason.is_none());
    document::validate(&d).unwrap();
    crate::trace::verify_source(&d, png()).unwrap();
    assert_eq!(nonfit(&d), nonfit(&base));
    assert_eq!(d.generation, 0);
    let fit = &d.edges[1].fit;
    println!(
        "INITIAL_PROTECTED {}->{} max={} tol={}",
        base.edges[1].fit.segments.len(),
        fit.segments.len(),
        fit.max_error,
        fit.tolerance
    );
    assert!(fit.segments.len() < 104);
    assert!(
        fit.segments
            .iter()
            .any(|s| matches!(s, Segment::Cubic { .. }))
    );
    assert!(fit.max_error <= 0.25);
    assert_eq!(fit.tolerance.to_bits(), 0.25f64.to_bits());
    assert_eq!(
        serde_json::to_value(&d.edges[3].fit).unwrap(),
        serde_json::to_value(&base.edges[3].fit).unwrap()
    );
}
#[test]
fn actual_crossing_without_inner_vertex_and_tangent_use_precision() {
    let d = baseline(&options());
    let e = &d.edges[1];
    let mut o = options();
    o.protected_regions = vec![Region {
        x: 10.65,
        y: 2.9,
        width: 0.1,
        height: 0.2,
    }];
    assert!(
        !e.source_points
            .iter()
            .any(|p| p.x >= 10.65 && p.x <= 10.75 && p.y >= 2.9 && p.y <= 3.1)
    );
    let p = Policy::new(&d, &o).unwrap();
    assert_eq!(p.candidate_tolerance(e, &o).unwrap(), Some(0.25));
    o.protected_regions = vec![Region {
        x: 10.,
        y: e.source_points[0].y - 1.,
        width: 1.,
        height: 1.,
    }];
    assert_eq!(
        Policy::new(&d, &o)
            .unwrap()
            .candidate_tolerance(e, &o)
            .unwrap(),
        Some(0.25)
    );
    o.tolerance = 0.1;
    assert_eq!(
        Policy::new(&d, &o)
            .unwrap()
            .candidate_tolerance(e, &o)
            .unwrap(),
        Some(0.1)
    );
}
#[test]
fn micro_no_region_distant_and_legacy_policy_do_not_override_locks() {
    let mut d = baseline(&options());
    let mut o = options();
    assert_eq!(
        Policy::new(&d, &o)
            .unwrap()
            .candidate_tolerance(&d.edges[3], &o)
            .unwrap(),
        None
    );
    o.protected_regions.clear();
    assert_eq!(
        Policy::new(&d, &o)
            .unwrap()
            .candidate_tolerance(&d.edges[1], &o)
            .unwrap(),
        None
    );
    o.protected_regions = vec![Region {
        x: 0.,
        y: 0.,
        width: 1.,
        height: 1.,
    }];
    assert_eq!(
        Policy::new(&d, &o)
            .unwrap()
            .candidate_tolerance(&d.edges[1], &o)
            .unwrap(),
        None
    );
    o = options();
    for v in [1, 2, 3, 4, 5, 7] {
        let mut p = crate::flat_logo::FlatProfile::new(2).unwrap();
        p.version = v;
        d.flat_profile = Some(p);
        assert_eq!(
            Policy::new(&d, &o)
                .unwrap()
                .candidate_tolerance(&d.edges[1], &o)
                .unwrap(),
            None
        );
    }
    d.flat_profile = None;
    assert_eq!(
        Policy::new(&d, &o)
            .unwrap()
            .candidate_tolerance(&d.edges[1], &o)
            .unwrap(),
        None
    );
}
#[test]
fn expired_optional_budget_rejects_without_mutating_original() {
    let o = options();
    let d = baseline(&o);
    let before = serde_json::to_vec(&d).unwrap();
    let _s = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(Policy::new(&d, &o).is_err());
    assert_eq!(serde_json::to_vec(&d).unwrap(), before);
}

#[test]
fn source6_precision_requires_original_marker() {
    let o = options();
    let mut d = baseline(&o);
    d.flat_profile.as_mut().unwrap().ridge_guided_source = None;
    assert!(Policy::new(&d, &o).is_err());
}
