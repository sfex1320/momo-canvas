include!("feasible_whole.rs");
fn with_other(crossing: bool) -> (Vec<u8>, Vec<u8>) {
    let (rgba, raw) = fixture_at(28);
    let mut d: Value = serde_json::from_slice(&raw).unwrap();
    let points = if crossing {
        vec![
            [20., 31.5],
            [21., 31.5],
            [21., 33.5],
            [20., 33.5],
            [20., 31.5],
        ]
    } else {
        vec![
            [8., 28.],
            [34., 28.],
            [34., 29.],
            [9., 29.],
            [9., 37.],
            [34., 37.],
            [34., 38.],
            [8., 38.],
            [8., 28.],
        ]
    };
    d["edges"]
        .as_array_mut()
        .unwrap()
        .push(edge(3, 3, Some(0), &points));
    d["faces"][0]["rings"]
        .as_array_mut()
        .unwrap()
        .push(json!([{"edge":3,"reverse":true}]));
    d["faces"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":3,"fill":"#ff0000","opacity":1.,"rings":[[{"edge":3,"reverse":false}]]}));
    (rgba, serde_json::to_vec(&d).unwrap())
}
fn measured(
    rgba: &[u8],
    parent: &[u8],
    options: &Options<'_>,
    w: &mut Meter,
) -> measured_candidates::MeasuredCandidatesGenerated {
    generate_measured_candidates_whole(rgba, 64, 64, parent, options, w).unwrap()
}
#[test]
fn separate_measured_type_keeps_all_bbox_hits_pending_and_legacy_rejects() {
    let (rgba, parent) = with_other(false);
    let options = Options {
        protected: &[],
        protect_details: true,
    };
    let mut w = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let old = calibrated_whole::generate_feasible_whole(&rgba, 64, 64, &parent, &options, &mut w)
        .unwrap();
    assert!(old.generated.proposals.is_empty());
    assert!(
        old.generated
            .unknown
            .iter()
            .any(|c| c.reason == "third/non-target material bbox")
    );
    let mut separate_work = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let separate = measured(&rgba, &parent, &options, &mut separate_work);
    assert!(separate.calibrated.generated.proposals.is_empty());
    assert!(
        separate
            .candidates
            .iter()
            .any(|c| c.bbox_hits == vec![3] && !c.quality_accepted)
    );
    let mut d: Value = serde_json::from_slice(&parent).unwrap();
    let points = [
        [20., 31.5],
        [21., 31.5],
        [21., 33.5],
        [20., 33.5],
        [20., 31.5],
    ];
    d["edges"]
        .as_array_mut()
        .unwrap()
        .push(edge(4, 4, Some(0), &points));
    d["faces"][0]["rings"]
        .as_array_mut()
        .unwrap()
        .push(json!([{"edge":4,"reverse":true}]));
    d["faces"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":4,"fill":"#0000ff","opacity":1.,"rings":[[{"edge":4,"reverse":false}]]}));
    let parent = serde_json::to_vec(&d).unwrap();
    let mut w = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let out = measured(&rgba, &parent, &options, &mut w);
    assert!(out.calibrated.generated.proposals.is_empty());
    assert!(!out.candidates.is_empty());
    assert_eq!(out.calibrated.plan.version, 3);
    assert_eq!(
        out.calibrated.plan.generator_version,
        measured_candidates::VERSION
    );
    assert_eq!(
        out.calibrated
            .plan
            .measured_candidate_policy
            .as_ref()
            .unwrap()
            .max_white_islands,
        32
    );
    assert_eq!(out.calibrated.work_used, w.used);
    assert!(out.candidate_estimated_bytes > 0);
    assert!(
        out.candidate_estimated_bytes
            + out.calibrated.measurement_bytes
            + out.calibrated.native_observations.estimated_bytes
            <= whole::MAX_OBSERVATION_BYTES
    );
    for c in &out.candidates {
        assert_eq!(
            c.bbox_hits,
            vec![3, 4],
            "must retain every potential edge, not first bbox hit"
        );
        assert_eq!(c.pending_geometry.len(), 10);
        assert!(
            !c.source_approved
                && !c.physical_width_approved
                && !c.design_endpoints_approved
                && !c.quality_accepted
        );
        assert_eq!(
            c.band_proposal.chain_raw_ids.len(),
            c.band_proposal.width_inputs.len()
        );
        assert_eq!(
            c.band_proposal.chain_raw_ids.len(),
            c.band_proposal.observations.len()
        );
    }
    let mut short = Meter {
        used: 0,
        limit: w.used - 1,
    };
    assert!(
        generate_measured_candidates_whole(&rgba, 64, 64, &parent, &options, &mut short).is_err()
    );
    assert_eq!(short.used, w.used);
}
fn many_whites(n: usize) -> (Vec<u8>, Vec<u8>) {
    let (rgba, raw) = fixture_at(28);
    let mut d: Value = serde_json::from_slice(&raw).unwrap();
    d["edges"].as_array_mut().unwrap().truncate(1);
    d["faces"].as_array_mut().unwrap().truncate(1);
    d["faces"][0]["rings"].as_array_mut().unwrap().truncate(1);
    for i in 1..=n {
        let x = 12. + 16. * (i - 1) as f64 / (n - 1) as f64;
        let points = [
            [x, 32.4],
            [x + 0.2, 32.4],
            [x + 0.2, 32.6],
            [x, 32.6],
            [x, 32.4],
        ];
        d["edges"]
            .as_array_mut()
            .unwrap()
            .push(edge(i, i, Some(0), &points));
        d["faces"][0]["rings"]
            .as_array_mut()
            .unwrap()
            .push(json!([{"edge":i,"reverse":true}]));
        d["faces"].as_array_mut().unwrap().push(
            json!({"id":i,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":i,"reverse":false}]]}),
        );
    }
    (rgba, serde_json::to_vec(&d).unwrap())
}
#[test]
fn full_seventeen_to_thirty_two_islands_allowed_but_thirty_three_and_actual_513_reject() {
    let options = Options {
        protected: &[],
        protect_details: true,
    };
    for n in [17, 32] {
        let (rgba, parent) = many_whites(n);
        let mut w = Meter {
            used: 0,
            limit: whole::HARD_MAX,
        };
        let out = measured(&rgba, &parent, &options, &mut w);
        assert!(
            out.candidates
                .iter()
                .any(|c| c.band_proposal.white_faces.len() == n),
            "full {n} islands must be retained"
        );
        if n == 17 {
            let chain = out
                .candidates
                .iter()
                .find(|c| c.band_proposal.white_faces.len() == n)
                .unwrap()
                .band_proposal
                .chain_raw_ids
                .len();
            let segments = 513 - 2 * chain - 4 * (n - 1);
            assert!(segments <= 502 && segments >= 4);
            let mut d: Value = serde_json::from_slice(&parent).unwrap();
            let x = 12.;
            let mut pts = Vec::new();
            for k in 0..segments {
                let t = k as f64 / segments as f64 * 4.;
                let p = if t < 1. {
                    [x + 0.2 * t, 32.4]
                } else if t < 2. {
                    [x + 0.2, 32.4 + 0.2 * (t - 1.)]
                } else if t < 3. {
                    [x + 0.2 * (3. - t), 32.6]
                } else {
                    [x, 32.6 - 0.2 * (t - 3.)]
                };
                pts.push(p);
            }
            pts.push(pts[0]);
            d["edges"][1] = edge(1, 1, Some(0), &pts);
            let dense = serde_json::to_vec(&d).unwrap();
            let mut w = Meter {
                used: 0,
                limit: whole::HARD_MAX,
            };
            let refused = measured(&rgba, &dense, &options, &mut w);
            assert!(refused.candidates.is_empty());
            assert!(
                refused
                    .calibrated
                    .generated
                    .unknown
                    .iter()
                    .any(|r| r.reason == "complete White+2chain exceedsB512")
            );
            let mut w = Meter {
                used: 0,
                limit: whole::HARD_MAX,
            };
            let old =
                calibrated_whole::generate_feasible_whole(&rgba, 64, 64, &parent, &options, &mut w)
                    .unwrap();
            assert!(old.generated.proposals.is_empty());
            assert!(
                old.generated
                    .unknown
                    .iter()
                    .any(|r| r.reason == "third/multiple-parent association")
            );
        }
    }
    let (rgba, parent) = many_whites(33);
    let mut w = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let out = measured(&rgba, &parent, &options, &mut w);
    assert!(out.candidates.is_empty());
    assert!(
        out.calibrated
            .generated
            .unknown
            .iter()
            .any(|r| r.reason == "measured candidate White islands exceed32")
    );
}
#[test]
fn protection_and_one_unknown_width_reject_complete_candidate_chain() {
    let (rgba, parent) = fixture_at(28);
    let regions = [Rect {
        x: 20.,
        y: 31.,
        width: 1.,
        height: 3.,
    }];
    let mut w = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let out = measured(
        &rgba,
        &parent,
        &Options {
            protected: &regions,
            protect_details: true,
        },
        &mut w,
    );
    assert!(out.candidates.is_empty());
    assert!(
        out.calibrated
            .generated
            .unknown
            .iter()
            .any(|r| r.reason == "protected band")
    );
    let mut thick = rgba.clone();
    for y in 31..=33 {
        for x in 10..=30 {
            for c in 0..3 {
                thick[(y * 64 + x) * 4 + c] = 245;
            }
        }
    }
    let mut w = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let out = measured(
        &thick,
        &parent,
        &Options {
            protected: &[],
            protect_details: true,
        },
        &mut w,
    );
    assert!(out.candidates.is_empty());
    assert!(out.calibrated.generated.unknown.iter().any(|r| {
        r.reason == "at least one width UNKNOWN"
            && r.width_inputs.len() == r.raw_ids.len()
            && r.observations
                .iter()
                .any(|o| matches!(o, width::Outcome::Unknown(_)))
    }));
}
