use momo_island_band_proposal::*;
#[test]
fn both_complete_headers_and_coordinates_precede_any_geometric_unknown() {
    let unknown = [[0., 0.], [1., 0.], [2., 0.]];
    let valid = [[5., 5.], [7., 5.], [5., 7.]];
    let bads = vec![
        vec![],
        vec![[0., 0.]],
        vec![[0., 0.], [1., 1.]],
        vec![[0., 0.]; 513],
        vec![[0., 0.], [0., 0.], [f64::NAN, 1.]],
        vec![[0., 0.], [0., 0.], [1., f64::INFINITY]],
        vec![[0., 0.], [0., 0.], [f64::NEG_INFINITY, 1.]],
        vec![[0., 0.], [0., 0.], [16386f64.next_up(), 1.]],
        vec![[0., 0.], [0., 0.], [-16386f64.next_up(), 1.]],
    ];
    for bad in &bads {
        for good in [&unknown[..], &valid[..]] {
            for (a, b) in [(good, bad.as_slice()), (bad.as_slice(), good)] {
                assert!(
                    classify_measured_band_pair(a, b, &mut Work::default()).is_err(),
                    "illegal complete input cannot become geometry Unknown"
                );
            }
        }
    }
    // 同一ring最早零段不能跳过位于更后面的非法坐标。
    for index in 2..6 {
        for value in [f64::NAN, f64::INFINITY, 20000.] {
            let mut bad = vec![[0., 0.]; 6];
            bad[index] = [value, 1.];
            assert_eq!(
                classify_measured_band_pair(&bad, &valid, &mut Work::default()).unwrap_err(),
                "measured pair coordinate"
            );
        }
    }
}
#[test]
fn full_coordinate_preflight_runs_before_orientation_or_area_and_errors_stay_fatal() {
    let unknown = [[0., 0.], [1., 0.], [2., 0.]];
    let bad = [[0., 0.], [0., 0.], [f64::NAN, 1.]];
    let mut geometry_tick = false;
    let mut cb = |n: usize| {
        if n == 16 || n == 20 {
            geometry_tick = true;
            return Err("geometry evaluated before preflight".into());
        }
        Ok(())
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    assert_eq!(
        classify_measured_band_pair(&unknown, &bad, &mut w).unwrap_err(),
        "measured pair coordinate"
    );
    drop(w);
    assert!(!geometry_tick);
    let valid = [[5., 5.], [7., 5.], [5., 7.]];
    for message in [
        "uncertain or touching local geometry",
        "measured pair coordinate",
        "work overflow",
    ] {
        let mut cb = |_: usize| Err(message.to_owned());
        let mut w = Work::default();
        w.parent = Some(&mut cb);
        assert_eq!(
            classify_measured_band_pair(&unknown, &valid, &mut w).unwrap_err(),
            message
        );
        assert_eq!(w.used, 0);
    }
}
#[test]
fn legal_degeneracy_is_still_unknown_and_exact_coordinate_limit_is_allowed() {
    let unknown = [[0., 0.], [1., 0.], [2., 0.]];
    for valid in [
        vec![[5., 5.], [7., 5.], [5., 7.]],
        vec![[16385., 0.], [16386., 0.], [16385., 1.]],
        vec![[-16385., 0.], [-16386., 0.], [-16385., 1.]],
    ] {
        for (a, b) in [
            (&unknown[..], valid.as_slice()),
            (valid.as_slice(), &unknown[..]),
        ] {
            assert_eq!(
                classify_measured_band_pair(a, b, &mut Work::default()).unwrap(),
                MeasuredBandPairRelation::Unknown
            );
        }
    }
}
