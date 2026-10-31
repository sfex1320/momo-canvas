use crate::{
    Fit, Point, Segment,
    document::{Document, Face, Reference, SharedEdge},
    micro_ring_guard::{self, Interval},
};
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn doc(start: Point, segments: Vec<Segment>) -> Document {
    let mut source = vec![start];
    source.extend(segments.iter().map(|s| match s {
        Segment::Line { to } | Segment::Cubic { to, .. } => *to,
    }));
    Document {
        schema_version: 1,
        source_hash: None,
        coordinate_version: 1,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: 100,
        height: 100,
        generation: 0,
        edges: vec![SharedEdge {
            id: 0,
            left: Some(0),
            right: None,
            start_node: 0,
            end_node: 0,
            closed: true,
            source_points: source,
            fit: Fit {
                start,
                segments,
                max_error: 0.,
                p95_error: 0.,
                sampling_step: 0.05,
                convergence_delta: 0.,
                tolerance: 0.5,
            },
        }],
        faces: vec![Face {
            id: 0,
            fill: "#fff".into(),
            opacity: 1.,
            rings: vec![vec![Reference {
                edge: 0,
                reverse: false,
            }]],
        }],
    }
}
fn rect(x: f64, y: f64, w: f64, h: f64) -> Document {
    doc(
        p(x, y),
        vec![
            Segment::Line { to: p(x + w, y) },
            Segment::Line {
                to: p(x + w, y + h),
            },
            Segment::Line { to: p(x, y + h) },
            Segment::Line { to: p(x, y) },
        ],
    )
}
fn bounds(d: &Document) -> Interval {
    micro_ring_guard::ring_area20(d, &d.faces[0].rings[0]).unwrap()
}
fn has(d: &Document) -> bool {
    micro_ring_guard::protected_micro_edges(d, true)
        .unwrap()
        .contains(&0)
}
#[test]
fn r5_actual_small_closed_rewrite_must_be_blocked() {
    let points = (0..=32)
        .map(|i| {
            let t = std::f64::consts::TAU * (i % 32) as f64 / 32.;
            p(5. + 0.2 * t.cos(), 5. + 0.2 * t.sin())
        })
        .collect::<Vec<_>>();
    let fit = crate::preserve_polyline(&points, 0.5).unwrap();
    let mut d = doc(fit.start, fit.segments.clone());
    d.edges[0].source_points = points.clone();
    d.edges[0].fit = fit;
    crate::document::validate(&d).unwrap();
    let candidate = crate::shared_tangent::candidate(&points, 0.5, &[]).unwrap();
    assert!(
        candidate.fit.segments.len() < d.edges[0].fit.segments.len(),
        "必须证实原R5真实会减段"
    );
    let before = serde_json::to_value(&d.edges[0].fit).unwrap();
    let locked = micro_ring_guard::protected_micro_edges(&d, true).unwrap();
    if !locked.contains(&0) {
        d.edges[0].fit = candidate.fit;
    }
    assert_eq!(
        serde_json::to_value(&d.edges[0].fit).unwrap(),
        before,
        "微环整个Fit必须只读"
    );
}
#[test]
fn shared_hole_reverse_cubic_and_negative_orientation() {
    let mut d = doc(
        p(0., 0.),
        vec![
            Segment::Cubic {
                control1: p(0., 1.),
                control2: p(1., 1.),
                to: p(1., 0.),
            },
            Segment::Line { to: p(0., 0.) },
        ],
    );
    let a = bounds(&d);
    assert!(a.lo <= -12. && a.hi >= -12.);
    d.edges[0].right = Some(1);
    d.faces.push(Face {
        id: 1,
        fill: "#000".into(),
        opacity: 1.,
        rings: vec![vec![Reference {
            edge: 0,
            reverse: true,
        }]],
    });
    let b = micro_ring_guard::ring_area20(&d, &d.faces[1].rings[0]).unwrap();
    assert!(b.lo <= 12. && b.hi >= 12.);
    assert!(has(&d));
}
#[test]
fn rectangle_line_z_closure_and_orientation() {
    let mut d = rect(1., 2., 2., 2.);
    d.edges[0].fit.segments.pop();
    let a = bounds(&d);
    assert!(a.lo <= 80. && a.hi >= 80.);
    assert!(has(&rect(1., 2., 2., 2.)));
    d.faces[0].rings[0][0].reverse = true;
    d.edges[0].left = None;
    d.edges[0].right = Some(0);
    let b = bounds(&d);
    assert!(b.lo <= -80. && b.hi >= -80.);
}
#[test]
fn exact_four_adjacent_and_clearly_larger() {
    assert!(has(&rect(0., 0., 2., 2.)));
    assert!(has(&rect(0., 0., 2., 2f64.next_down())));
    assert!(
        has(&rect(0., 0., 2., 2f64.next_up())),
        "临界上方不确定区间也保守保护"
    );
    assert!(!has(&rect(0., 0., 2., 2.0001)));
    assert!(!has(&rect(0., 0., 3., 3.)));
}
#[test]
fn translated_large_coordinates_enclose_exact_area() {
    let d = rect(1e12, -1e12, 2., 2.);
    let a = bounds(&d);
    assert!(a.lo <= 80. && a.hi >= 80.);
    assert!(a.hi - a.lo < 0.001, "平移应抑制大坐标抵消");
    assert!(has(&d));
}
#[test]
fn disabled_switch_does_not_scan_invalid_document() {
    let mut d = rect(0., 0., 1., 1.);
    d.faces[0].rings[0][0].edge = usize::MAX;
    assert!(
        micro_ring_guard::protected_micro_edges(&d, false)
            .unwrap()
            .is_empty()
    );
    assert!(micro_ring_guard::protected_micro_edges(&d, true).is_err());
}
#[test]
fn nonfinite_and_discontinuous_references_reject() {
    let mut d = rect(0., 0., 1., 1.);
    d.edges[0].fit.start.x = f64::NAN;
    assert!(micro_ring_guard::protected_micro_edges(&d, true).is_err());
    let mut d = rect(0., 0., 1., 1.);
    d.faces[0].rings[0].push(Reference {
        edge: 0,
        reverse: false,
    });
    assert!(micro_ring_guard::protected_micro_edges(&d, true).is_err());
}
#[test]
fn resource_preflight_precedes_bad_reference_scan() {
    let mut d = rect(0., 0., 1., 1.);
    d.faces[0].rings[0] = vec![
        Reference {
            edge: usize::MAX,
            reverse: false
        };
        3
    ];
    let error = micro_ring_guard::protected_micro_edges(&d, true).unwrap_err();
    assert!(error.contains("引用数量"), "先长度门后引用扫描: {error}");
}
#[test]
fn exhausted_budget_rejects_without_mutating_doc() {
    let d = rect(0., 0., 1., 1.);
    let before = serde_json::to_value(&d).unwrap();
    {
        let _scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
        assert!(micro_ring_guard::protected_micro_edges(&d, true).is_err());
    }
    assert_eq!(serde_json::to_value(&d).unwrap(), before);
    assert!(has(&d));
}
#[test]
fn validated_shared_micro_hole_locks_only_its_shared_edge() {
    let mut d = rect(0., 0., 10., 10.);
    let mut inner = rect(2., 2., 1., 1.).edges.remove(0);
    inner.id = 1;
    inner.left = Some(1);
    inner.right = Some(0);
    inner.start_node = 1;
    inner.end_node = 1;
    d.edges.push(inner);
    d.faces[0].rings.push(vec![Reference {
        edge: 1,
        reverse: true,
    }]);
    d.faces.push(Face {
        id: 1,
        fill: "#000".into(),
        opacity: 1.,
        rings: vec![vec![Reference {
            edge: 1,
            reverse: false,
        }]],
    });
    for e in &mut d.edges {
        e.fit = crate::preserve_polyline(&e.source_points, 0.5).unwrap();
    }
    crate::document::validate(&d).unwrap();
    assert_eq!(
        micro_ring_guard::protected_micro_edges(&d, true).unwrap(),
        std::collections::BTreeSet::from([1])
    );
}
#[test]
fn geometry_preflight_and_arithmetic_overflow_reject() {
    let mut d = rect(0., 0., 1., 1.);
    d.edges[0].source_points = vec![p(f64::NAN, 0.); 2_000_001];
    d.faces[0].rings[0][0].edge = usize::MAX;
    assert!(
        micro_ring_guard::protected_micro_edges(&d, true)
            .unwrap_err()
            .contains("几何数量")
    );
    let d = rect(0., 0., 1e200, 1e200);
    assert!(micro_ring_guard::protected_micro_edges(&d, true).is_err());
}
