use super::*;
fn field(w: usize, h: usize, f: impl Fn(usize, usize) -> f64) -> Vec<f64> {
    (0..h)
        .flat_map(|y| {
            (0..w).map({
                let f = &f;
                move |x| f(x, y)
            })
        })
        .collect()
}
#[test]
fn isolated_real_pixel_has_interpolated_diamond_not_a_deleted_or_square_face() {
    let a = field(7, 7, |x, y| if (x, y) == (3, 3) { 1. } else { 0. });
    let g = extract(&a, 7, 7).unwrap();
    assert_eq!(g.loops.len(), 1);
    assert_eq!(g.parents, vec![None]);
    assert_eq!(g.loops[0].len(), 5);
    for p in &g.loops[0] {
        assert_eq!((p.x - 3.5).abs() + (p.y - 3.5).abs(), 0.5);
    }
}
#[test]
fn true_hole_and_nested_island_are_retained_with_parent_lineage() {
    let a = field(17, 17, |x, y| {
        if (2..15).contains(&x)
            && (2..15).contains(&y)
            && (!((5..12).contains(&x) && (5..12).contains(&y))
                || ((7..10).contains(&x) && (7..10).contains(&y)))
        {
            1.
        } else {
            0.
        }
    });
    let g = extract(&a, 17, 17).unwrap();
    assert_eq!(g.loops.len(), 3);
    let mut depths = Vec::new();
    for i in 0..g.loops.len() {
        let mut d = 0;
        let mut p = g.parents[i];
        while let Some(j) = p {
            d += 1;
            p = g.parents[j];
            assert!(d < 4);
        }
        depths.push(d);
    }
    depths.sort();
    assert_eq!(depths, vec![0, 1, 2]);
}
#[test]
fn both_saddle_sides_use_virtual_center_and_preserve_all_sample_classes() {
    for (other, want) in [(0.2, 1), (0., 2)] {
        let a = field(7, 7, |x, y| {
            if (x, y) == (3, 3) || (x, y) == (4, 4) {
                0.9
            } else if (x, y) == (4, 3) || (x, y) == (3, 4) {
                other
            } else {
                0.
            }
        });
        let g = extract(&a, 7, 7).unwrap();
        assert_eq!(g.saddle_quads, 1);
        assert_eq!(g.loops.len(), want);
    }
}
#[test]
fn circle_and_noncontact_gap_keep_their_pixel_center_classification() {
    let a = field(41, 41, |x, y| {
        (11.73 - (x as f64 - 20.1).hypot(y as f64 - 19.8)).clamp(0., 1.)
    });
    assert_eq!(extract(&a, 41, 41).unwrap().loops.len(), 1);
    let a = field(17, 17, |x, y| {
        if (2..15).contains(&y) && ((2..7).contains(&x) || (8..13).contains(&x)) {
            1.
        } else {
            0.
        }
    });
    assert_eq!(extract(&a, 17, 17).unwrap().loops.len(), 2);
}
#[test]
fn exact_level_or_symmetric_saddle_is_explicitly_uncertain_not_welded() {
    let a = field(7, 7, |x, y| if (x, y) == (3, 3) { 0.5 } else { 0. });
    assert!(extract(&a, 7, 7).unwrap_err().contains("阈值"));
    let a = field(7, 7, |x, y| {
        if (x, y) == (3, 3) || (x, y) == (4, 4) {
            1.
        } else {
            0.
        }
    });
    assert!(extract(&a, 7, 7).unwrap_err().contains("鞍"));
}
#[test]
fn invalid_dimensions_nonfinite_and_nonbackground_frame_are_rejected() {
    assert!(extract(&[], usize::MAX, usize::MAX).is_err());
    let mut a = vec![0.; 49];
    a[24] = f64::NAN;
    assert!(extract(&a, 7, 7).is_err());
    let a = field(7, 7, |x, y| if x == 0 && y == 3 { 1. } else { 0. });
    assert!(extract(&a, 7, 7).is_err());
}
#[test]
fn robust_parent_query_distinguishes_one_ulp_gap_and_exact_boundary() {
    let ring = vec![
        Point { x: 8., y: 8. },
        Point { x: 12., y: 8. },
        Point { x: 12., y: 12. },
        Point { x: 8., y: 12. },
        Point { x: 8., y: 8. },
    ];
    let mut work = Work {
        used: 0,
        limit: MAX_WORK,
    };
    assert!(
        contains(
            &ring,
            Point {
                x: 8f64.next_up(),
                y: 10.
            },
            &mut work
        )
        .unwrap()
    );
    assert!(
        !contains(
            &ring,
            Point {
                x: 8f64.next_down(),
                y: 10.
            },
            &mut work
        )
        .unwrap()
    );
    assert!(contains(&ring, Point { x: 8., y: 10. }, &mut work).is_err());
}
#[test]
fn global_ring_xor_cannot_hide_a_wrong_hole_parent_and_budget_is_atomic() {
    let a = field(17, 17, |x, y| {
        if (2..15).contains(&x)
            && (2..15).contains(&y)
            && !((5..12).contains(&x) && (5..12).contains(&y))
        {
            1.
        } else {
            0.
        }
    });
    let g = extract(&a, 17, 17).unwrap();
    assert_eq!(g.loops.len(), 2);
    let mut work = Work {
        used: 0,
        limit: MAX_WORK,
    };
    assert!(
        verify_pixels(&a, 17, 17, &g.loops, &[None, None], &mut work)
            .unwrap_err()
            .contains("逐face")
    );
    let before = a.clone();
    let mut work = Work { used: 0, limit: 1 };
    assert!(
        extract_with_work(&a, 17, 17, &mut work)
            .unwrap_err()
            .contains("预算")
    );
    assert_eq!(a, before);
    let _scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(extract(&a, 17, 17).is_err());
}
#[test]
fn uncertain_virtual_center_and_rounded_intersection_never_choose_or_weld() {
    let e = 2f64.powi(-27);
    let q = [0.5 + 0.25 * (1. + e), 0.25, 0.5 + 0.25 * (1. - e), 0.25];
    let a = field(7, 7, |x, y| match (x, y) {
        (3, 3) => q[0],
        (4, 3) => q[1],
        (4, 4) => q[2],
        (3, 4) => q[3],
        _ => 0.,
    });
    assert!(extract(&a, 7, 7).unwrap_err().contains("鞍"));
    let mut a = vec![0.; 105 * 7];
    a[3 * 105 + 100] = 0.5f64.next_down();
    a[3 * 105 + 101] = 1.;
    assert!(extract(&a, 105, 7).unwrap_err().contains("塌缩"));
}
#[test]
fn mean_saddle_policy_is_explicit_and_not_the_bilinear_asymptotic_decider() {
    let q = [0.99, 0.4, 0.51, 0.4];
    let determinant = (q[0] - 0.5) * (q[2] - 0.5) - (q[1] - 0.5) * (q[3] - 0.5);
    assert!(determinant < 0.);
    assert!(q.iter().sum::<f64>() / 4. > 0.5);
    let a = field(7, 7, |x, y| match (x, y) {
        (3, 3) => q[0],
        (4, 3) => q[1],
        (4, 4) => q[2],
        (3, 4) => q[3],
        _ => 0.,
    });
    assert_eq!(
        extract(&a, 7, 7).unwrap().loops.len(),
        1,
        "本recipe固定ContourPy虚拟中心均值拓扑，不能称bilinear语义真值"
    );
}
