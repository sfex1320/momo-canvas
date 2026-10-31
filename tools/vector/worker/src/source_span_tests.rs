use crate::{
    Point, Segment,
    document::{self, Options},
    measure, measure_from_start, shared_tangent,
};
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn raw_circle() -> Vec<Point> {
    let (w, h) = (48, 48);
    let mut labels = vec![0; w * h];
    for y in 0..h {
        for x in 0..w {
            labels[y * w + x] = u16::from((x as f64 - 23.37).hypot(y as f64 - 23.2) <= 10.3);
        }
    }
    let map = inkvec_trace::planar::build(&labels, w, h, 2);
    let edge = map
        .edges
        .iter()
        .find(|e| e.closed && e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let mut source = edge
        .points
        .iter()
        .map(|q| p(q.x + 0.5, q.y + 0.5))
        .collect::<Vec<_>>();
    source.push(source[0]);
    source
}
#[test]
fn explicit_start_measures_real_candidate_not_source_first() {
    let source = [p(0., 0.), p(10., 0.)];
    let curve = [Segment::Line { to: p(10., 0.) }];
    let implicit = measure(&source, &curve, 0.5).unwrap();
    let actual = measure_from_start(&source, p(0., 1.), &curve, 0.5).unwrap();
    assert!(implicit.0 < 0.5);
    assert!(
        actual.0 > 1.,
        "错起点若仍隐式用原source[0]会假通过: {}",
        actual.0
    );
}
#[test]
fn legacy_measure_same_start_is_bit_exact() {
    let source = [p(0., 0.), p(1., 0.25), p(2., 0.)];
    let s = [Segment::Cubic {
        control1: p(0.5, 0.3),
        control2: p(1.5, 0.3),
        to: p(2., 0.),
    }];
    let a = measure(&source, &s, 0.5).unwrap();
    let b = measure_from_start(&source, source[0], &s, 0.5).unwrap();
    assert_eq!(
        [a.0.to_bits(), a.1.to_bits(), a.2.to_bits(), a.3.to_bits()],
        [b.0.to_bits(), b.1.to_bits(), b.2.to_bits(), b.3.to_bits()]
    );
}
#[test]
fn staircase_circle_uses_same_analytic_candidate_before_recursing() {
    let source = raw_circle();
    let before = source.clone();
    let c = shared_tangent::candidate(&source, 0.5, &[]).unwrap();
    assert!(
        c.fit.segments.len() < 35,
        "原冻结R5为35段；同候选原source门应避免已实证过细分，实得{}",
        c.fit.segments.len()
    );
    assert!(c.fit.max_error <= 0.5);
    assert_eq!(source, before);
    assert!(c.visits <= 2_000_000);
    assert!(c.measurement_calls <= 2048);
}
#[test]
fn independent_analytic_circle_and_acute_anchor_keep_original_gates() {
    let mut circle = (0..720)
        .map(|i| {
            let t = i as f64 * std::f64::consts::TAU / 720.;
            p(23.37 + 10.3 * t.cos(), 23.2 + 10.3 * t.sin())
        })
        .collect::<Vec<_>>();
    circle.push(circle[0]);
    let fit = shared_tangent::candidate(&circle, 0.5, &[]).unwrap();
    assert!(fit.fit.max_error <= 0.5);
    let acute = [p(7., 37.), p(23.37, 5.), p(27., 37.)];
    let fit = shared_tangent::candidate(&acute, 0.5, &[1]).unwrap();
    let ends = std::iter::once(fit.fit.start)
        .chain(fit.fit.segments.iter().map(|s| match s {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        }))
        .collect::<Vec<_>>();
    assert!(ends.contains(&acute[1]));
    assert!(fit.fit.max_error <= 0.5);
}
#[test]
fn explicit_interior_target_is_exact_final_endpoint() {
    let source = raw_circle();
    let c = shared_tangent::candidate(&source, 0.5, &[12]).unwrap();
    assert!(
        std::iter::once(c.fit.start)
            .chain(c.fit.segments.iter().map(|s| match s {
                Segment::Line { to } | Segment::Cubic { to, .. } => *to,
            }))
            .any(|q| q.x.to_bits() == source[12].x.to_bits()
                && q.y.to_bits() == source[12].y.to_bits())
    );
    assert!(c.fit.max_error <= 0.5);
}
#[test]
fn one_pixel_channel_and_micro_hole_keep_raw_locked_fits() {
    for hole in [false, true] {
        let (w, h) = (32, 32);
        let mut labels = vec![0; w * h];
        for y in 0..h {
            for x in 0..w {
                labels[y * w + x] = if hole {
                    u16::from(
                        (x as f64 - 15.37).hypot(y as f64 - 15.2) <= 8.
                            && (x as f64 - 15.37).hypot(y as f64 - 15.2) >= 0.7,
                    )
                } else {
                    u16::from((5..27).contains(&x) && y == 15)
                };
            }
        }
        let map = inkvec_trace::planar::build(&labels, w, h, 2);
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc =
            document::from_pixel_map(&map, &[("#fff".into(), 1.), ("#000".into(), 1.)], &options)
                .unwrap();
        let locked = crate::micro_ring_guard::protected_micro_edges(&doc, true).unwrap();
        if hole {
            assert!(!locked.is_empty());
        }
        let mut next = doc.clone();
        for e in &mut next.edges {
            if locked.contains(&e.id) {
                continue;
            }
            if let Ok(c) = shared_tangent::candidate(&e.source_points, 0.5, &[]) {
                e.fit = c.fit;
            }
        }
        for &id in &locked {
            assert_eq!(
                serde_json::to_vec(&doc.edges[id].fit).unwrap(),
                serde_json::to_vec(&next.edges[id].fit).unwrap()
            );
        }
        assert!(
            doc.edges
                .iter()
                .zip(&next.edges)
                .all(|(a, b)| a.source_points == b.source_points)
        );
        assert_eq!(
            serde_json::to_vec(&doc.faces).unwrap(),
            serde_json::to_vec(&next.faces).unwrap()
        );
        crate::topology::validate_with_curve_proof(&next).unwrap();
        assert!(
            crate::ring_area_rollback::ring_assessments(&doc, &next)
                .unwrap()
                .iter()
                .all(|r| r.passes)
        );
    }
}
#[test]
fn exhausted_optional_scope_stops_new_measure_and_candidate() {
    let source = raw_circle();
    let scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(
        measure_from_start(
            &source,
            source[0],
            &[Segment::Line {
                to: *source.last().unwrap()
            }],
            0.5
        )
        .is_err()
    );
    assert!(shared_tangent::candidate(&source, 0.5, &[]).is_err());
    drop(scope);
    assert!(shared_tangent::candidate(&source, 0.5, &[]).is_ok());
}
