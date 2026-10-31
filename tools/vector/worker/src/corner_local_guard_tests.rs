use super::*;
use crate::document::{Face, Reference, SharedEdge};
fn two_rects() -> Document {
    let sources = [
        vec![
            Point { x: 10., y: 10. },
            Point { x: 30., y: 10. },
            Point { x: 30., y: 30. },
            Point { x: 10., y: 30. },
            Point { x: 10., y: 10. },
        ],
        vec![
            Point { x: 100., y: 100. },
            Point { x: 106., y: 100. },
            Point { x: 106., y: 110. },
            Point { x: 100., y: 110. },
            Point { x: 100., y: 100. },
        ],
    ];
    let edges = sources
        .into_iter()
        .enumerate()
        .map(|(id, source_points)| SharedEdge {
            id,
            start_node: id as u32,
            end_node: id as u32,
            left: Some(id),
            right: None,
            closed: true,
            fit: crate::preserve_polyline(&source_points, 0.5).unwrap(),
            source_points,
        })
        .collect();
    let d = Document {
        schema_version: 1,
        coordinate_version: 1,
        source_hash: None,
        width: 256,
        height: 256,
        generation: 0,
        source_boundary_fallback: None,
        flat_profile: None,
        fallback_edges: vec![],
        edges,
        faces: (0..2)
            .map(|id| Face {
                id,
                fill: "#000000".into(),
                opacity: 1.,
                rings: vec![vec![Reference {
                    edge: id,
                    reverse: false,
                }]],
            })
            .collect(),
    };
    document::validate(&d).unwrap();
    d
}
fn change_far(d: &Document, shift: f64) -> Document {
    let mut n = d.clone();
    let mut pts = n.edges[1].source_points.clone();
    pts[1].x -= shift;
    pts[2].x -= shift;
    let mut fit = crate::preserve_polyline(&pts, 0.5).unwrap();
    let (m, p, s, c) = crate::measure(&n.edges[1].source_points, &fit.segments, 0.5).unwrap();
    fit.max_error = m;
    fit.p95_error = p;
    fit.sampling_step = s;
    fit.convergence_delta = c;
    n.edges[1].fit = fit;
    document::validate(&n).unwrap();
    n
}
#[test]
fn non_adjacent_legal_fit_over_five_percent_is_rejected() {
    let b = two_rects();
    let n = change_far(&b, 0.4);
    let bytes = serde_json::to_vec(&b).unwrap();
    assert!(
        corner_detail_guard(&b, &n, 0, &Default::default()).is_err(),
        "全图optional改变非相邻合法Fit约6.67%必须拒绝"
    );
    assert_eq!(bytes, serde_json::to_vec(&b).unwrap());
}
#[test]
fn non_adjacent_legal_fit_inside_band_is_allowed() {
    let b = two_rects();
    let n = change_far(&b, 0.2);
    corner_detail_guard(&b, &n, 0, &Default::default()).unwrap();
}
#[test]
fn cumulative_far_change_is_measured_from_immutable_base() {
    let b = two_rects();
    let first = change_far(&b, 0.2);
    corner_detail_guard(&b, &first, 0, &Default::default()).unwrap();
    let n = change_far(&b, 0.4);
    assert!(corner_detail_guard(&b, &n, 0, &Default::default()).is_err());
}
