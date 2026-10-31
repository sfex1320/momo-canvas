use super::*;
fn island(mut ring: Vec<P>, reverse: bool, transpose: bool) -> Island {
    if reverse {
        ring.reverse();
    }
    if transpose {
        for p in &mut ring {
            p.swap(0, 1);
        }
    }
    Island {
        face: 1,
        parent: 0,
        source_segments: ring.len(),
        bbox: bbox(&ring),
        ring,
        source_edges: vec![],
        fill: [255; 3],
        parent_fill: [128; 3],
        parent_hole: 1,
    }
}
fn work() -> gaussian::Budget {
    gaussian::Budget::new(64_000_000, None).unwrap()
}
#[test]
fn fixed_scales_directions_axes_and_ulp_match_unchanged_reference() {
    let boxes = [
        [4.0000000000006, 16000., 10., 11.],
        [1e-12, 3e-12, 2e-12, 4e-12],
        [8191.999999999999, 16382., 1., 4.],
        [0., 1., 0., 1.],
    ];
    let mut count = 0;
    for [x0, x1, y0, y1] in boxes {
        let ring = vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        let left: f64 = x0 - 1.;
        let right: f64 = x1 + 1.;
        let queries = [
            [left.next_down(), y1],
            [left, y1],
            [left.next_up(), y1],
            [right.next_down(), y0],
            [right, y0],
            [right.next_up(), y0],
            [x0, y0],
            [x1, y1],
            [(x0 + x1) * 0.5, (y0 + y1) * 0.5],
            [x0, (y0 - 1.).next_down()],
            [x1, (y1 + 1.).next_up()],
            [3.0000000000001, 11.],
        ];
        for reverse in [false, true] {
            for transpose in [false, true] {
                let i = island(ring.clone(), reverse, transpose);
                for mut p in queries {
                    if transpose {
                        p.swap(0, 1);
                    }
                    let a = near_reference(p, &i, &mut work()).unwrap();
                    let b = near(p, &i, &mut work()).unwrap();
                    assert_eq!(a, b, "p={p:?} ring={:?}", i.ring);
                    count += 1;
                }
            }
        }
    }
    assert_eq!(count, 192);
}
#[test]
fn no_always_accept_and_original_work_cancel_or_budget_propagates() {
    let i = island(vec![[0., 0.], [1., 0.], [1., 1.], [0., 1.]], false, false);
    assert!(!near([4., 4.], &i, &mut work()).unwrap());
    assert!(near([0.5, 0.5], &i, &mut work()).unwrap());
    let mut ref_work = work();
    near_reference([0.5, 0.5], &i, &mut ref_work).unwrap();
    let mut actual_work = work();
    near([0.5, 0.5], &i, &mut actual_work).unwrap();
    assert_eq!(actual_work.used(), ref_work.used() + 12);
    assert!(
        near(
            [0.5, 0.5],
            &i,
            &mut gaussian::Budget::new(actual_work.used() - 1, None).unwrap()
        )
        .is_err()
    );
    assert!(
        near(
            [0.5, 0.5],
            &i,
            &mut gaussian::Budget::new(64_000_000, Some(|| true)).unwrap()
        )
        .is_err()
    );
}
