include!("independent.rs");
#[test]
fn supporting_line_extension_has_strict_other_line_separation() {
    let a = [[0., 0.], [2., 0.], [0., -2.]];
    let b = [[3., 0.], [1., 1.], [3., 2.]];
    for mirror in [-1., 1.] {
        for flip in [-1., 1.] {
            for reverse in [false, true] {
                let mut a = a.map(|p| [p[0] * mirror, p[1] * flip]).to_vec();
                let mut b = b.map(|p| [p[0] * mirror, p[1] * flip]).to_vec();
                if reverse {
                    a.reverse();
                    b.reverse()
                }
                for (x, y) in [(&a, &b), (&b, &a)] {
                    assert_eq!(
                        classify_measured_band_pair(x, y, &mut Work::default()).unwrap(),
                        MeasuredBandPairRelation::Disjoint
                    );
                }
            }
        }
    }
}
fn separated_fixture() -> (Value, Vec<[f64; 2]>) {
    let mut v = fixture();
    add_island(
        &mut v,
        "#ff0033",
        &[[7.5, 6.], [5.5, 7.], [7.5, 8.], [7.5, 6.]],
    );
    (v, vec![[4.5, 6.], [6.5, 6.], [4.5, 4.]])
}
#[test]
fn separated_new_api_succeeds_only_with_explicit_identity_keeps_source_fit() {
    let (v, b) = separated_fixture();
    let p = parse(&v, &mut Work::default());
    let original = serde_json::to_vec(p.value()).unwrap();
    assert_eq!(
        propose_measured_replacement32(&p, 0, &[1, 2], &b, &[], &mut Work::default()).unwrap_err(),
        "uncertain or touching local geometry"
    );
    let mut w = Work::default();
    let q = propose_measured_replacement32_separated(&p, 0, &[1, 2], &b, &[], &mut w).unwrap();
    assert!(!q.source_approved && q.untrusted);
    assert_eq!(q.work_used, w.used);
    let m = q.measured_replacement.as_ref().unwrap();
    assert_eq!(m.recipe, MEASURED_SEPARATED_RECIPE);
    let id = m.separation_predicate.as_ref().unwrap();
    assert_eq!(id.predicate, MEASURED_SEPARATED_PREDICATE);
    assert!(!id.physical_width_approved && !id.design_endpoints_approved && !id.quality_accepted);
    for old in [0, 3, 4] {
        let n = q.old_edge_to_new[old].unwrap();
        for key in ["sourcePoints", "fit", "closed", "startNode", "endNode"] {
            assert_eq!(q.graph["edges"][n][key], v["edges"][old][key]);
        }
    }
    assert_eq!(original, serde_json::to_vec(p.value()).unwrap());
    // 策略恢复：同一Work调用旧API仍然在同一旧不确定门拒绝。
    assert_eq!(
        propose_measured_replacement32(&p, 0, &[1, 2], &b, &[], &mut w).unwrap_err(),
        "uncertain or touching local geometry"
    );
}
#[test]
fn separated_api_keeps_microhole_protection_crossing_and_failed_strategy_restore() {
    let (v, b) = separated_fixture();
    let p = parse(&v, &mut Work::default());
    let r = Rect {
        x: 4.8,
        y: 5.2,
        width: 0.1,
        height: 0.1,
    };
    let mut w = Work::default();
    assert!(propose_measured_replacement32_separated(&p, 0, &[1, 2], &b, &[r], &mut w).is_err());
    assert_eq!(
        propose_measured_replacement32(&p, 0, &[1, 2], &b, &[], &mut w).unwrap_err(),
        "uncertain or touching local geometry"
    );
    let mut v = v;
    add_island(
        &mut v,
        "#ffffff",
        &[[4.7, 5.], [4.8, 5.], [4.8, 5.1], [4.7, 5.1], [4.7, 5.]],
    );
    let p = parse(&v, &mut Work::default());
    assert!(
        propose_measured_replacement32_separated(&p, 0, &[1, 2], &b, &[], &mut Work::default())
            .is_err()
    );
    let cross = vec![[4.5, 6.], [7.5, 7.5], [4.5, 8.]];
    assert!(
        propose_measured_replacement32_separated(&p, 0, &[1, 2], &cross, &[], &mut Work::default())
            .is_err()
    );
}
#[test]
fn separated_api_touch_overlap_and_full_32_513_caps_remain_rejected() {
    let (v, _) = separated_fixture();
    let p = parse(&v, &mut Work::default());
    for b in [
        vec![[4.5, 6.], [7.5, 6.], [4.5, 4.]],
        vec![[5.5, 7.], [7.5, 6.], [8., 5.]],
    ] {
        assert!(
            propose_measured_replacement32_separated(&p, 0, &[1, 2], &b, &[], &mut Work::default())
                .is_err()
        );
    }
    for count in [21, 32, 33] {
        let mut v = fixture();
        let mut ids = vec![1, 2];
        for i in 0..count - 2 {
            let x = 0.8 + (i % 15) as f64 * 0.4;
            let y = 8. + (i / 15) as f64 * 0.8;
            let id = v["faces"].as_array().unwrap().len();
            add_island(
                &mut v,
                "#ffffff",
                &[[x, y], [x + 0.2, y], [x + 0.1, y + 0.2], [x, y]],
            );
            ids.push(id);
        }
        let p = parse(&v, &mut Work::default());
        let remote = [[4.5, 6.], [6.5, 6.], [6.5, 7.], [4.5, 7.]];
        let out = propose_measured_replacement32_separated(
            &p,
            0,
            &ids,
            &remote,
            &[],
            &mut Work::default(),
        );
        if count <= 32 {
            assert_eq!(
                out.unwrap()
                    .measured_replacement
                    .unwrap()
                    .input_white_faces
                    .len(),
                count
            );
        } else {
            assert_eq!(out.unwrap_err(), "scope count header");
        }
        if count == 21 {
            let dense = (0..448)
                .map(|i| {
                    let a = i as f64 * std::f64::consts::TAU / 448.;
                    [5.5 + 0.2 * a.cos(), 6.5 + 0.2 * a.sin()]
                })
                .collect::<Vec<_>>();
            assert_eq!(
                propose_measured_replacement32_separated(
                    &p,
                    0,
                    &ids,
                    &dense,
                    &[],
                    &mut Work::default()
                )
                .unwrap_err(),
                "actual local source+band edges exceed512 before ring allocation"
            );
        }
    }
}
