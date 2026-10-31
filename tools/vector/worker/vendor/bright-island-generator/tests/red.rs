use native_bright_island_band_generator::*;
use serde_json::{Value, json};
fn edge(id: usize, left: usize, right: Option<usize>, p: &[[f64; 2]]) -> Value {
    json!({"id":id,"left":left,"right":right,"startNode":id,"endNode":id,"closed":true,"sourcePoints":p.iter().map(|p|json!({"x":p[0],"y":p[1]})).collect::<Vec<_>>(),"fit":{"start":{"x":p[0][0],"y":p[0][1]},"segments":p.iter().skip(1).map(|p|json!({"kind":"line","to":{"x":p[0],"y":p[1]}})).collect::<Vec<_>>(),"maxError":0.,"p95Error":0.,"samplingStep":0.01,"convergenceDelta":0.,"tolerance":0.5}})
}
fn fixture_at(end: usize) -> (Vec<u8>, Vec<u8>) {
    let mut rgba = vec![128u8; 64 * 64 * 4];
    for p in rgba.chunks_exact_mut(4) {
        p[3] = 255
    }
    for x in 10..=end + 2 {
        for c in 0..3 {
            rgba[(32 * 64 + x) * 4 + c] = 190;
        }
    }
    for x in [12, end] {
        for c in 0..3 {
            rgba[(32 * 64 + x) * 4 + c] = 255;
        }
    }
    let outer = [[0., 0.], [64., 0.], [64., 64.], [0., 64.], [0., 0.]];
    let a = [[12., 32.], [13., 32.], [13., 33.], [12., 33.], [12., 32.]];
    let b = [
        [end as f64, 32.],
        [end as f64 + 1., 32.],
        [end as f64 + 1., 33.],
        [end as f64, 33.],
        [end as f64, 32.],
    ];
    let d = json!({"schemaVersion":1,"coordinateVersion":1,"flatProfile":{"version":4},"sourceHash":"a".repeat(64),"width":64,"height":64,"generation":0,"edges":[edge(0,0,None,&outer),edge(1,1,Some(0),&a),edge(2,2,Some(0),&b)],"faces":[{"id":0,"fill":"#808080","opacity":1.,"rings":[[{"edge":0,"reverse":false}],[{"edge":1,"reverse":true}],[{"edge":2,"reverse":true}]]},{"id":1,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":1,"reverse":false}]]},{"id":2,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":2,"reverse":false}]]}]});
    (rgba, serde_json::to_vec(&d).unwrap())
}
fn fixture() -> (Vec<u8>, Vec<u8>) {
    fixture_at(48)
}
fn run(rgba: &[u8], doc: &[u8]) -> Generated {
    let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
    generate(
        rgba,
        64,
        64,
        doc,
        &Options {
            protected: &[],
            protect_details: true,
        },
        &mut w,
    )
    .unwrap()
}
#[test]
fn automatic_two_white_islands_weak_existing_chain() {
    let (rgba, doc) = fixture_at(28);
    let before = doc.clone();
    let out = run(&rgba, &doc);
    println!(
        "ISLANDS {:?} TARGETS {:?} UNKNOWN {:?} proposals {}",
        out.islands.iter().map(|i| i.face).collect::<Vec<_>>(),
        out.targets,
        out.unknown
            .iter()
            .map(|r| (&r.raw_ids, r.reason))
            .collect::<Vec<_>>(),
        out.proposals.len()
    );
    assert!(
        !out.proposals.is_empty(),
        "automatic real native chain required"
    );
    assert_eq!(out.islands.len(), 2);
    assert_eq!(out.proposals[0].white_faces, vec![1, 2]);
    assert!(!out.source_approved && !out.quality_accepted);
    assert_eq!(doc, before);
    for p in &out.proposals {
        assert!(p.band_raw.artificial_caps.iter().all(|b| *b));
        assert!(p.width_inputs.len() == p.chain_raw_ids.len());
        assert!(
            p.observations
                .iter()
                .all(|x| matches!(x, width::Outcome::Conditional(_)))
        );
    }
}
#[test]
fn no_white_and_multi_parent_are_not_forced() {
    let (rgba, doc) = fixture();
    let mut d: Value = serde_json::from_slice(&doc).unwrap();
    d["faces"][1]["fill"] = json!("#ffff00");
    d["faces"][2]["fill"] = json!("#ffff00");
    let out = run(&rgba, &serde_json::to_vec(&d).unwrap());
    assert!(out.proposals.is_empty() && out.batch.is_none());
    let mut d: Value = serde_json::from_slice(&doc).unwrap();
    d["edges"][1]["right"] = json!(2);
    let out = run(&rgba, &serde_json::to_vec(&d).unwrap());
    assert!(out.proposals.is_empty());
}
#[test]
fn invalid_header_budget_cancel_and_protection() {
    let (rgba, doc) = fixture();
    let mut zero = ridge::gaussian::Budget::new(0, None).unwrap();
    assert!(
        generate(
            &rgba,
            64,
            64,
            &doc,
            &Options {
                protected: &[],
                protect_details: true
            },
            &mut zero
        )
        .is_err()
    );
    let mut cancel = ridge::gaussian::Budget::new(64_000_000, Some(|| true)).unwrap();
    assert!(
        generate(
            &rgba,
            64,
            64,
            &doc,
            &Options {
                protected: &[],
                protect_details: true
            },
            &mut cancel
        )
        .is_err()
    );
    let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
    assert!(
        generate(
            &rgba[..3],
            64,
            64,
            &doc,
            &Options {
                protected: &[],
                protect_details: true
            },
            &mut w
        )
        .is_err()
    );
    let r = [Rect {
        x: 0.,
        y: 0.,
        width: 64.,
        height: 64.,
    }];
    let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
    let out = generate(
        &rgba,
        64,
        64,
        &doc,
        &Options {
            protected: &r,
            protect_details: true,
        },
        &mut w,
    )
    .unwrap();
    assert!(out.proposals.is_empty() && out.batch.is_none());
}

#[test]
fn far_island_core_gap_is_not_bridged() {
    let (rgba, doc) = fixture_at(48);
    let out = run(&rgba, &doc);
    assert!(out.proposals.is_empty());
    assert!(!out.unknown.is_empty());
    assert_eq!(out.islands.len(), 2);
}

#[test]
fn gray_identical_third_material_and_unknown_width_do_not_bridge() {
    let (mut rgba, doc) = fixture_at(28);
    let baseline = run(&rgba, &doc);
    assert!(!baseline.proposals.is_empty());
    let mut d: Value = serde_json::from_slice(&doc).unwrap();
    let r = [[20., 32.], [23., 32.], [23., 33.], [20., 33.], [20., 32.]];
    d["edges"]
        .as_array_mut()
        .unwrap()
        .push(edge(3, 3, Some(0), &r));
    d["faces"][0]["rings"]
        .as_array_mut()
        .unwrap()
        .push(json!([{"edge":3,"reverse":true}]));
    d["faces"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":3,"fill":"#ffff3c","opacity":1.,"rings":[[{"edge":3,"reverse":false}]]}));
    for x in 20..23 {
        let pos = (32 * 64 + x) * 4;
        assert_eq!(rgba[pos], 190);
        rgba[pos] = 255;
        rgba[pos + 1] = 255;
        rgba[pos + 2] = 60;
        assert_eq!(
            (rgba[pos] as u32 + rgba[pos + 1] as u32 + rgba[pos + 2] as u32) / 3,
            190
        );
    }
    let out = run(&rgba, &serde_json::to_vec(&d).unwrap());
    assert!(out.proposals.is_empty());
    assert!(
        out.unknown
            .iter()
            .any(|u| u.reason == "third/non-target material bbox")
    );
    assert_eq!(
        out.batch.as_ref().unwrap().guide_edges,
        baseline.batch.as_ref().unwrap().guide_edges
    );
    let (rgba, doc) = fixture_at(28);
    let mut d: Value = serde_json::from_slice(&doc).unwrap();
    d["faces"][0]["fill"] = json!("#fafafa");
    let out = run(&rgba, &serde_json::to_vec(&d).unwrap());
    assert!(out.proposals.is_empty());
    assert!(
        out.unknown
            .iter()
            .any(|u| u.reason == "at least one width UNKNOWN")
    );
    assert!(
        out.unknown
            .iter()
            .flat_map(|u| &u.observations)
            .any(|o| matches!(o, width::Outcome::Unknown(_)))
    );
}
#[test]
fn malformed_source_style_does_not_panic() {
    let (rgba, doc) = fixture_at(28);
    let mut d: Value = serde_json::from_slice(&doc).unwrap();
    d["faces"][1]["fill"] = json!("#😀xx");
    let out = run(&rgba, &serde_json::to_vec(&d).unwrap());
    assert!(out.proposals.is_empty());
}

#[test]
fn whole_stage_lasttick_and_original_inputs_unchanged() {
    let (rgba, doc) = fixture_at(28);
    let rr = rgba.clone();
    let dd = doc.clone();
    let opt = Options {
        protected: &[],
        protect_details: true,
    };
    let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
    let out = generate(&rgba, 64, 64, &doc, &opt, &mut w).unwrap();
    assert!(!out.proposals.is_empty());
    let used = w.used();
    let mut short = ridge::gaussian::Budget::new(used - 1, None).unwrap();
    assert!(generate(&rgba, 64, 64, &doc, &opt, &mut short).is_err());
    assert_eq!(short.used(), used);
    assert_eq!(rgba, rr);
    assert_eq!(doc, dd);
    let mut alpha = rgba.clone();
    alpha[3] = 0;
    let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
    assert!(generate(&alpha, 64, 64, &doc, &opt, &mut w).is_err());
}
#[test]
fn short_opaque_rgba_fill_keeps_automatic_white_eligibility() {
    let (rgba, doc) = fixture_at(28);
    let mut d: Value = serde_json::from_slice(&doc).unwrap();
    d["faces"][1]["fill"] = json!("#ffff");
    d["faces"][2]["fill"] = json!("#FFF");
    let out = run(&rgba, &serde_json::to_vec(&d).unwrap());
    assert!(!out.proposals.is_empty());
    assert_eq!(out.islands.len(), 2);
}
