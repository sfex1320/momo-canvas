use crate::{
    Fit, Point, Segment,
    document::{Document, SharedEdge},
};
use std::collections::BTreeSet;
fn document(paths: Vec<Vec<Point>>) -> Document {
    Document {
        schema_version: 1,
        source_hash: None,
        coordinate_version: 1,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: 8192,
        height: 4096,
        generation: 0,
        edges: paths
            .into_iter()
            .enumerate()
            .map(|(i, p)| SharedEdge {
                id: i,
                left: None,
                right: None,
                start_node: (2 * i) as u32,
                end_node: (2 * i + 1) as u32,
                closed: p[0] == *p.last().unwrap(),
                fit: Fit {
                    start: p[0],
                    segments: p[1..].iter().map(|&to| Segment::Line { to }).collect(),
                    max_error: 0.0234375,
                    p95_error: 0.,
                    sampling_step: 0.03125,
                    convergence_delta: 0.,
                    tolerance: 0.5,
                },
                source_points: p,
            })
            .collect(),
        faces: vec![],
    }
}
fn parallel() -> Document {
    document(
        (0usize..4096)
            .map(|i| {
                let y = (i.reverse_bits() >> (usize::BITS - 12)) as f64;
                vec![Point { x: 0., y }, Point { x: 8192., y }]
            })
            .collect(),
    )
}
fn verify(bounds: &[[f64; 4]]) {
    let mut expected = BTreeSet::new();
    for i in 0..bounds.len() {
        for j in i + 1..bounds.len() {
            let (a, b) = (bounds[i], bounds[j]);
            if a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3] {
                expected.insert((i, j));
            }
        }
    }
    let (pairs, _) = crate::topology::test_pair_list(bounds, 16_000_000).unwrap();
    assert!(pairs.iter().all(|(i, j)| i < j));
    assert_eq!(
        pairs.len(),
        pairs.iter().collect::<BTreeSet<_>>().len(),
        "每个无序叶对只能出现一次"
    );
    assert_eq!(pairs.into_iter().collect::<BTreeSet<_>>(), expected);
}
#[test]
fn default_budget_old_root_revisit_fails_but_same_pair_set_new_passes() {
    let d = parallel();
    let old = crate::topology::test_fitted_query(&d, 16_000_000, true).unwrap_err();
    assert!(old.contains("空间索引遍历超过预算"));
    assert!(
        crate::topology::test_fitted_query(&d, 16_000_000, false).is_ok(),
        "新遍历必须在原16M内检查同一完整空交集，而非调低人工预算"
    );
}
#[test]
fn exhaustive_random_aabb_pairs_exact_once() {
    let mut state = 0x123456789abcdef0u64;
    for n in [0, 1, 2, 3, 17, 64] {
        let mut bounds = vec![];
        for _ in 0..n {
            let mut next = || {
                state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
                ((state >> 32) % 97) as f64
            };
            let (x, y, w, h) = (next(), next(), next() % 12., next() % 12.);
            bounds.push([x, y, x + w, y + h]);
        }
        verify(&bounds);
    }
}
#[test]
fn exhaustive_degenerate_and_identical_bounds_pairs() {
    verify(&[[0., 0., 0., 0.]; 31]);
    verify(&[
        [0., 0., 10., 0.],
        [5., 0., 5., 9.],
        [5., 0., 5., 0.],
        [20., 20., 21., 21.],
    ]);
}
#[test]
fn pair_pop_budget_is_real_three_rejects_four_accepts() {
    let d = document(vec![
        vec![Point { x: 0., y: 0. }, Point { x: 3., y: 0. }],
        vec![Point { x: 0., y: 0.0005 }, Point { x: 3., y: 0.0005 }],
    ]);
    assert!(
        crate::topology::test_fitted_query(&d, 3, false)
            .unwrap_err()
            .contains("空间索引遍历超过预算")
    );
    assert!(crate::topology::test_fitted_query(&d, 4, false).is_ok());
}
#[test]
fn scope_cancellation_stops_no_overlap_pair_walk() {
    let _scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    let error = crate::topology::test_pair_list(&[[0., 0., 1., 0.], [0., 2., 1., 2.]], 16_000_000)
        .unwrap_err();
    assert!(error.contains("协作预算耗尽"));
}
#[test]
fn full_original_geometry_queries_agree_and_conflicts_stay_bounded() {
    let d = document(
        (0..70)
            .map(|i| {
                vec![
                    Point { x: 0., y: i as f64 },
                    Point {
                        x: 70.,
                        y: 70. - i as f64,
                    },
                ]
            })
            .collect(),
    );
    assert!(crate::topology::test_fitted_query(&d, 16_000_000, true).is_err());
    assert!(crate::topology::test_fitted_query(&d, 16_000_000, false).is_err());
    assert_eq!(crate::topology::test_conflict_count(&d, true).unwrap(), 64);
    assert_eq!(crate::topology::test_conflict_count(&d, false).unwrap(), 64);
}
#[test]
fn closed_adjacent_and_parallel_geometry_match_oracle_without_source_mutation() {
    let mut d = document(vec![
        vec![
            Point { x: 1., y: 1. },
            Point { x: 3., y: 1. },
            Point { x: 3., y: 3. },
            Point { x: 1., y: 1. },
        ],
        vec![Point { x: 10., y: 1. }, Point { x: 12., y: 1. }],
    ]);
    d.edges[0].end_node = d.edges[0].start_node;
    let before = serde_json::to_vec(&d).unwrap();
    assert!(crate::topology::test_fitted_query(&d, 16_000_000, true).is_ok());
    assert!(crate::topology::test_fitted_query(&d, 16_000_000, false).is_ok());
    assert_eq!(before, serde_json::to_vec(&d).unwrap());
}
