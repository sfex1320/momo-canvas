use super::*;
fn fixture() -> (Document, Options, Vec<usize>) {
    let q: serde_json::Value = serde_json::from_slice(include_bytes!(
        "../tests/fixtures/protected-refit/public-source6-request.json"
    ))
    .unwrap();
    (
        serde_json::from_value(q["document"].clone()).unwrap(),
        serde_json::from_value(q["options"].clone()).unwrap(),
        serde_json::from_value(q["selectedFaces"].clone()).unwrap(),
    )
}
fn fit_bits(f: &Fit) -> Vec<u8> {
    serde_json::to_vec(f).unwrap()
}
fn nonfit(d: &Document) -> Vec<u8> {
    let mut v = serde_json::to_value(d).unwrap();
    v.as_object_mut().unwrap().remove("generation");
    for e in v["edges"].as_array_mut().unwrap() {
        e.as_object_mut().unwrap().remove("fit");
    }
    serde_json::to_vec(&v).unwrap()
}
fn source_and_document(d: &Document) {
    validate(d).unwrap();
    export_svg(d).unwrap();
    crate::trace::verify_source(
        d,
        include_bytes!("../tests/fixtures/protected-refit/original.png"),
    )
    .unwrap();
}
#[test]
fn full_region_retains_precision_without_one_anchor_per_pixel() {
    let (d, o, selected) = fixture();
    source_and_document(&d);
    let before = serde_json::to_vec(&d).unwrap();
    let next = refit_local(&d, &selected, &o).unwrap();
    println!(
        "PROTECTED_REFIT edge1 {} -> {}, max {}, tolerance {}",
        d.edges[1].fit.segments.len(),
        next.edges[1].fit.segments.len(),
        next.edges[1].fit.max_error,
        next.edges[1].fit.tolerance
    );
    assert!(
        next.edges[1].fit.segments.len() < 104,
        "regional precision must not lock all104 pixel segments"
    );
    assert_eq!(next.edges[1].fit.tolerance.to_bits(), 0.25f64.to_bits());
    assert!(next.edges[1].fit.max_error <= 0.25);
    assert_eq!(nonfit(&d), nonfit(&next));
    assert_eq!(next.generation, d.generation + 1);
    for id in [2, 3] {
        assert_eq!(fit_bits(&d.edges[id].fit), fit_bits(&next.edges[id].fit));
    }
    source_and_document(&next);
    assert_eq!(serde_json::to_vec(&d).unwrap(), before);
}
#[test]
fn selected_micro_hole_and_faces_survive() {
    let (d, o, _) = fixture();
    let micro = crate::micro_ring_guard::protected_micro_edges(&d, true).unwrap();
    assert!(micro.contains(&3));
    let next = refit_local(&d, &[3], &o).unwrap();
    assert_eq!(fit_bits(&d.edges[3].fit), fit_bits(&next.edges[3].fit));
    assert_eq!(nonfit(&d), nonfit(&next));
    source_and_document(&next);
}
#[test]
fn no_region_and_legacy_dispatch_keep_original_fits() {
    let (d, mut o, _) = fixture();
    o.protected_regions.clear();
    let next = refit_local(&d, &[0], &o).unwrap();
    for id in [0, 1] {
        let e = &d.edges[id];
        let hard = crate::continuity::hard_indices(
            d.flat_profile.as_ref(),
            id,
            &e.source_points,
            e.closed,
        )
        .unwrap();
        assert_eq!(
            fit_bits(&next.edges[id].fit),
            fit_bits(&edge_fit_with_hard(&e.source_points, &o, &hard).unwrap())
        );
    }
    let mut legacy = d.clone();
    legacy.flat_profile = None;
    let (_, full, _) = fixture();
    let old = refit_local(&legacy, &[0], &full).unwrap();
    for id in [0, 1] {
        assert_eq!(
            fit_bits(&old.edges[id].fit),
            fit_bits(&edge_fit_with_hard(&legacy.edges[id].source_points, &full, &[]).unwrap())
        );
    }
    assert_eq!(old.edges[1].fit.segments.len(), 104);
}
#[test]
fn invalid_and_expired_calls_do_not_mutate_original() {
    let (d, mut o, _) = fixture();
    let b = serde_json::to_vec(&d).unwrap();
    assert!(refit_local(&d, &[], &o).is_err());
    assert!(refit_local(&d, &[d.faces.len()], &o).is_err());
    o.tolerance = f64::NAN;
    assert!(refit_local(&d, &[0], &o).is_err());
    o.tolerance = 0.5;
    let _s = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(refit_local(&d, &[0], &o).is_err());
    assert_eq!(serde_json::to_vec(&d).unwrap(), b);
}

#[test]
fn real_hard_indices_and_crossing_partial_region_are_preserved() {
    let (d, _, _) = fixture();
    let e = &d.edges[1];
    let o = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![Region {
            x: 10.,
            y: 2.8,
            width: 1.,
            height: 0.4,
        }],
    };
    let hard = [30];
    let actual = protected_refit_precision(&e.source_points, &o, &hard).unwrap();
    let exact = Options {
        tolerance: 0.25,
        protect_details: true,
        protected_regions: vec![],
    };
    assert_eq!(
        fit_bits(&actual),
        fit_bits(&edge_fit_with_hard(&e.source_points, &exact, &hard).unwrap())
    );
    let ends: Vec<_> = actual
        .segments
        .iter()
        .map(|s| match s {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        })
        .collect();
    assert!(ends.contains(&e.source_points[30]));
    let p = [
        Point { x: 0., y: 0. },
        Point { x: 3., y: 0.2 },
        Point { x: 7., y: 0.2 },
        Point { x: 10., y: 0. },
    ];
    let crossing = Options {
        tolerance: 0.5,
        protect_details: false,
        protected_regions: vec![Region {
            x: 4.,
            y: 0.1,
            width: 2.,
            height: 0.2,
        }],
    };
    let c = protected_refit_precision(&p, &crossing, &[]).unwrap();
    assert_eq!(c.tolerance.to_bits(), 0.25f64.to_bits());
    assert!(c.max_error <= 0.25);
}
#[test]
fn nonintersecting_region_uses_exact_legacy_constraints() {
    let (d, _, _) = fixture();
    let e = &d.edges[1];
    let o = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![Region {
            x: 14.,
            y: 14.,
            width: 1.,
            height: 1.,
        }],
    };
    let hard = [30];
    assert_eq!(
        fit_bits(&protected_refit_precision(&e.source_points, &o, &hard).unwrap()),
        fit_bits(&edge_fit_with_hard(&e.source_points, &o, &hard).unwrap())
    );
}

#[test]
fn partial_region_shared_edge_keeps_unselected_frame_and_hole() {
    let (d, mut o, _) = fixture();
    o.protected_regions = vec![Region {
        x: 10.,
        y: 2.8,
        width: 1.,
        height: 0.4,
    }];
    let next = refit_local(&d, &[0], &o).unwrap();
    assert_eq!(next.edges[1].fit.tolerance.to_bits(), 0.25f64.to_bits());
    assert!(next.edges[1].fit.max_error <= 0.25);
    assert_eq!(next.edges[0].fit.tolerance.to_bits(), 0.5f64.to_bits());
    assert_eq!(
        fit_bits(&next.edges[0].fit),
        fit_bits(&edge_fit_with_hard(&d.edges[0].source_points, &o, &[]).unwrap())
    );
    for i in [2, 3] {
        assert_eq!(fit_bits(&d.edges[i].fit), fit_bits(&next.edges[i].fit));
    }
    assert_eq!(nonfit(&d), nonfit(&next));
    source_and_document(&next);
}
