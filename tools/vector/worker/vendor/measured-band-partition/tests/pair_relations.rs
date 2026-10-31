use momo_island_band_proposal::*;
fn relation(a: &[[f64; 2]], b: &[[f64; 2]]) -> MeasuredBandPairRelation {
    classify_measured_band_pair(a, b, &mut Work::default()).unwrap()
}
#[test]
fn pair_true_cross_strict_containment_and_disjoint_bbox_overlap() {
    let a = [[0., 0.], [4., 0.], [4., 4.], [0., 4.]];
    assert_eq!(
        relation(&a, &[[2., -1.], [5., 2.], [2., 5.]]),
        MeasuredBandPairRelation::Conflict
    );
    assert_eq!(
        relation(&a, &[[1., 1.], [2., 1.], [2., 2.], [1., 2.]]),
        MeasuredBandPairRelation::Conflict
    );
    assert_eq!(
        relation(
            &[[0., 0.], [2., 0.], [0., -2.]],
            &[[3., 0.], [1., 1.], [3., 2.]]
        ),
        MeasuredBandPairRelation::Disjoint
    );
}
#[test]
fn pair_real_touch_overlap_invalid_area_stay_unknown_and_fatal_is_not_swallowed() {
    let a = [[0., 0.], [2., 0.], [2., 2.], [0., 2.]];
    for b in [
        vec![[2., 0.], [4., 0.], [4., 2.], [2., 2.]],
        vec![[2., 2.], [3., 3.], [1., 3.]],
        vec![[0., 0.], [1., 0.], [2., 0.]],
    ] {
        assert_eq!(relation(&a, &b), MeasuredBandPairRelation::Unknown);
    }
    for msg in [
        "uncertain or touching local geometry",
        "predicate overflow",
        "fatal budget/deadline/cancel; no proposal",
    ] {
        let mut cb = |_: usize| Err(msg.to_string());
        let mut w = Work::default();
        w.parent = Some(&mut cb);
        assert_eq!(
            classify_measured_band_pair(&a, &a, &mut w).unwrap_err(),
            msg
        );
        assert_eq!(w.used, 0);
    }
    let mut w = Work::default();
    w.used = usize::MAX;
    assert_eq!(
        classify_measured_band_pair(&a, &a, &mut w).unwrap_err(),
        "work overflow"
    );
}
