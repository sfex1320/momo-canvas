use crate::{
    Fit, Point, Segment,
    document::{Document, Face, Reference, SharedEdge},
    ring_area_rollback,
};
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn arch(height: f64) -> Document {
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
            source_points: vec![p(0., 0.), p(1., 0.), p(0., 0.)],
            fit: Fit {
                start: p(0., 0.),
                segments: vec![
                    Segment::Cubic {
                        control1: p(0., height),
                        control2: p(1., height),
                        to: p(1., 0.),
                    },
                    Segment::Line { to: p(0., 0.) },
                ],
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
fn changed(mut d: Document, h: f64) -> Document {
    if let Segment::Cubic {
        control1, control2, ..
    } = &mut d.edges[0].fit.segments[0]
    {
        control1.y = h;
        control2.y = h;
    }
    d
}
#[test]
fn actual_frozen_plus40_and_minus18_must_witness() {
    let pairs: Vec<(Document, Document)> = serde_json::from_str(include_str!(
        "../tests/fixtures/ring-area/actual-area-pairs.json"
    ))
    .unwrap();
    assert_eq!(pairs.len(), 2);
    for (a, b) in pairs {
        let rows = ring_area_rollback::changed_ring_witnesses(&a, &b).unwrap();
        assert!(!rows.is_empty(), "实际+40.86%/-18.56%环不能通过");
        assert!(!rows[0].changed_edges.is_empty());
    }
}
#[test]
fn shared_hole_does_not_cancel_against_its_other_side() {
    let mut a = arch(10.);
    a.edges[0].right = Some(1);
    a.faces.push(Face {
        id: 1,
        fill: "#000".into(),
        opacity: 1.,
        rings: vec![vec![Reference {
            edge: 0,
            reverse: true,
        }]],
    });
    let b = changed(a.clone(), 14.);
    let rows = ring_area_rollback::changed_ring_witnesses(&a, &b).unwrap();
    assert_eq!(rows.len(), 2);
    for r in rows {
        assert_eq!(r.changed_edges, std::collections::BTreeSet::from([0]));
    }
}
#[test]
fn within_band_same_sign_passes_both_orientations() {
    for reverse in [false, true] {
        let mut a = arch(10.);
        if reverse {
            a.edges[0].left = None;
            a.edges[0].right = Some(0);
            a.faces[0].rings[0][0].reverse = true;
        }
        for h in [9.6, 10., 10.4] {
            assert!(
                ring_area_rollback::changed_ring_witnesses(&a, &changed(a.clone(), h))
                    .unwrap()
                    .is_empty()
            );
        }
    }
}
#[test]
fn boundary_uncertainty_and_sign_change_are_conservative() {
    let a = arch(10.);
    for h in [9.5, 10.5, -10., 0.] {
        assert!(
            !ring_area_rollback::changed_ring_witnesses(&a, &changed(a.clone(), h))
                .unwrap()
                .is_empty(),
            "区间边界或变号必须拒绝: {h}"
        );
    }
}
#[test]
fn unchanged_fit_identity_does_not_create_false_witness() {
    let a = arch(1e-100);
    assert!(
        ring_area_rollback::changed_ring_witnesses(&a, &a)
            .unwrap()
            .is_empty()
    );
}
#[test]
fn reference_or_source_changes_and_nonfinite_reject() {
    let a = arch(10.);
    let mut b = a.clone();
    b.faces[0].rings[0][0].edge = usize::MAX;
    assert!(ring_area_rollback::changed_ring_witnesses(&a, &b).is_err());
    let mut b = a.clone();
    b.edges[0].source_points[1].x = 2.;
    assert!(ring_area_rollback::changed_ring_witnesses(&a, &b).is_err());
    let b = changed(a.clone(), f64::NAN);
    assert!(ring_area_rollback::changed_ring_witnesses(&a, &b).is_err());
}
#[test]
fn resource_length_gate_precedes_bad_reference() {
    let a = arch(10.);
    let mut b = a.clone();
    b.faces[0].rings[0] = vec![
        Reference {
            edge: usize::MAX,
            reverse: false
        };
        3
    ];
    assert!(
        ring_area_rollback::changed_ring_witnesses(&a, &b)
            .unwrap_err()
            .contains("引用数量")
    );
}
#[test]
fn zero_budget_is_error_not_partial_witness() {
    let a = arch(10.);
    let b = changed(a.clone(), 14.);
    let _scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(ring_area_rollback::changed_ring_witnesses(&a, &b).is_err());
}
