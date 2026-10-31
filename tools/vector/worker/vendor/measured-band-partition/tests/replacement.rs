include!("independent.rs");
#[test]
fn replacement_complete_band_removes_original_rectangular_bulges() {
    let v = fixture();
    let p = parse(&v, &mut Work::default());
    let before = serde_json::to_vec(p.value()).unwrap();
    let q =
        propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut Work::default()).unwrap();
    let id = q.lineage["newEdge"].as_u64().unwrap() as usize;
    let pts = q.graph["edges"][id]["sourcePoints"].as_array().unwrap();
    let maxy = pts
        .iter()
        .map(|v| v["y"].as_f64().unwrap())
        .fold(f64::NEG_INFINITY, f64::max);
    assert_eq!(
        maxy, 4.5,
        "replacement must not retain old White box at y=5"
    );
    assert_eq!(before, serde_json::to_vec(p.value()).unwrap());
}
#[test]
fn overlay_empty_foreground_produces_exact_patch_only() {
    let ring = vec![
        [3 * (1 << 20), 3 * (1 << 20)],
        [8 * (1 << 20), 3 * (1 << 20)],
        [8 * (1 << 20), 4 * (1 << 20)],
        [3 * (1 << 20), 4 * (1 << 20)],
    ];
    let q = momo_overlay_topology_probe::apply_patch(
        &[],
        &[],
        &[ring.clone()],
        &mut momo_overlay_topology_probe::Work::default(),
    )
    .unwrap();
    assert_eq!(q.foreground.len(), 1);
    assert_eq!(q.foreground[0].len(), 1);
    assert_eq!(q.foreground[0][0].len(), 4);
    for s in &q.sources {
        assert_eq!(format!("{:?}", s.role), "Patch");
    }
    let got: std::collections::BTreeSet<_> = q.foreground[0][0].iter().map(|e| e.a).collect();
    assert_eq!(got, ring.into_iter().collect());
}

#[test]
fn replacement_keeps_non_target_payload_shared_reverse_and_pending_authority() {
    let v = fixture();
    let p = parse(&v, &mut Work::default());
    let q =
        propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut Work::default()).unwrap();
    assert!(q.untrusted && !q.source_approved);
    assert!(q.graph.get("schemaVersion").is_none() && q.graph.get("flatProfile").is_none());
    assert_eq!(q.retired_edges, vec![1, 2]);
    assert_eq!(q.retired_faces, vec![2]);
    let fresh = q.lineage["newEdge"].as_u64().unwrap() as usize;
    assert_eq!(
        q.graph["faces"][q.old_face_to_new[1]]["rings"],
        json!([[{"edge":fresh,"reverse":false}]])
    );
    assert_eq!(
        q.graph["faces"][q.old_face_to_new[0]]["rings"]
            .as_array()
            .unwrap()
            .last()
            .unwrap(),
        &json!([{"edge":fresh,"reverse":true}])
    );
    for old in [0, 3] {
        let now = q.old_edge_to_new[old].unwrap();
        for field in ["sourcePoints", "fit", "closed", "startNode", "endNode"] {
            assert_eq!(
                serde_json::to_vec(&q.graph["edges"][now][field]).unwrap(),
                serde_json::to_vec(&v["edges"][old][field]).unwrap()
            );
        }
    }
    for old in 0..v["faces"].as_array().unwrap().len() {
        let now = q.old_face_to_new[old];
        for field in ["fill", "opacity"] {
            assert_eq!(
                serde_json::to_vec(&q.graph["faces"][now][field]).unwrap(),
                serde_json::to_vec(&v["faces"][old][field]).unwrap()
            );
        }
    }
    let scope = q.measured_replacement.unwrap();
    assert_eq!(scope.expected_component_change, [2, 1]);
    assert_eq!(scope.input_white_faces, vec![1, 2]);
    assert!(scope.geometry_only && !scope.measurement_replayed && !scope.forward_checked);
    for token in [
        "RGBA", "forward", "contour", "topology", "micro", "R5", "5%",
    ] {
        assert!(
            q.pending_gates.iter().any(|s| s.contains(token)),
            "pending {token}"
        );
    }
}
#[test]
fn replacement_may_remove_complete_old_islands_disjoint_from_new_band() {
    let v = fixture();
    let p = parse(&v, &mut Work::default());
    let remote = vec![[4.5, 6.], [6.5, 6.], [6.5, 7.], [4.5, 7.]];
    let q =
        propose_measured_replacement(&p, 0, &[1, 2], &remote, &[], &mut Work::default()).unwrap();
    let id = q.lineage["newEdge"].as_u64().unwrap() as usize;
    for pt in q.graph["edges"][id]["sourcePoints"].as_array().unwrap() {
        assert!(pt["y"].as_f64().unwrap() >= 6.);
    }
    assert_eq!(p.value(), &v);
}
#[test]
fn replacement_rejects_non_target_holes_third_ink_and_incomplete_or_wrong_material() {
    for color in ["#ffffff", "#ff0033"] {
        let mut v = fixture();
        add_island(
            &mut v,
            color,
            &[[5.1, 3.8], [5.4, 3.8], [5.4, 4.2], [5.1, 4.2], [5.1, 3.8]],
        );
        let p = parse(&v, &mut Work::default());
        assert!(
            propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut Work::default())
                .is_err()
        );
        assert_eq!(p.value(), &v);
    }
    for which in 0..4 {
        let mut v = fixture();
        match which {
            0 => v["faces"][1]["rings"]
                .as_array_mut()
                .unwrap()
                .push(json!([{"edge":1,"reverse":false}])),
            1 => v["faces"][2]["fill"] = json!("#ff0000"),
            2 => v["edges"][2]["right"] = json!(3),
            _ => v["faces"][2]["opacity"] = json!(0.99),
        };
        let p = parse(&v, &mut Work::default());
        assert!(
            propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut Work::default())
                .is_err()
        );
    }
    for ids in [vec![], vec![1, 1], vec![0, 1], vec![1, 99]] {
        let v = fixture();
        let p = parse(&v, &mut Work::default());
        assert!(
            propose_measured_replacement(&p, 0, &ids, &band(), &[], &mut Work::default()).is_err()
        );
    }
}
#[test]
fn replacement_rechecks_protection_and_non_target_hole_after_band_quantization() {
    let v = fixture();
    let p = parse(&v, &mut Work::default());
    for r in [
        Rect {
            x: 5.,
            y: 3.8,
            width: 0.2,
            height: 0.2,
        },
        Rect {
            x: 2.2,
            y: 3.1,
            width: 0.2,
            height: 0.2,
        },
    ] {
        assert!(
            propose_measured_replacement(&p, 0, &[1, 2], &band(), &[r], &mut Work::default())
                .is_err()
        );
    }
    let low = 3.5 + 0.4 / Q;
    let near = vec![[3., low], [8., low], [8., 4.5], [3., 4.5]];
    let r = Rect {
        x: 5.,
        y: 3.5 - 0.1 / Q,
        width: 0.2,
        height: 0.3 / Q,
    };
    assert!(r.y + r.height < low);
    let err = propose_measured_replacement(&p, 0, &[1, 2], &near, &[r], &mut Work::default())
        .unwrap_err();
    assert_eq!(err, "quantized replacement protected");
    let mut v = fixture();
    add_island(
        &mut v,
        "#172b41",
        &[
            [5., 3.5 + 0.1 / Q],
            [5.2, 3.5 + 0.1 / Q],
            [5.2, 3.5 + 0.2 / Q],
            [5., 3.5 + 0.2 / Q],
            [5., 3.5 + 0.1 / Q],
        ],
    );
    let p = parse(&v, &mut Work::default());
    let err =
        propose_measured_replacement(&p, 0, &[1, 2], &near, &[], &mut Work::default()).unwrap_err();
    assert!(err.starts_with("quantized replacement"), "{err}");
    assert_eq!(p.value(), &v);
}
#[test]
fn replacement_shared_parent_final_tick_cancel_and_count_limits_are_atomic() {
    let v = fixture();
    let mut w = Work::default();
    let p = parse(&v, &mut w);
    let q = propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut w).unwrap();
    let total = w.used;
    assert_eq!(q.work_used, total);
    let mut exact = Work::default();
    exact.limit = total;
    let p = parse(&v, &mut exact);
    assert!(propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut exact).is_ok());
    let mut short = Work::default();
    short.limit = total - 1;
    let p = parse(&v, &mut short);
    assert!(
        propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut short)
            .unwrap_err()
            .starts_with("fatal budget")
    );
    assert_eq!(short.used, total);
    assert_eq!(p.value(), &v);
    let c = Cell::new(false);
    let cancel = || c.get();
    let mut w = Work::default();
    w.cancel = Some(&cancel);
    let p = parse(&v, &mut w);
    c.set(true);
    assert!(propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    assert_eq!(p.value(), &v);
    let p = parse(&v, &mut Work::default());
    let too_many = vec![[3., 3.5]; 513];
    assert!(
        propose_measured_replacement(&p, 0, &[1, 2], &too_many, &[], &mut Work::default()).is_err()
    );
}
#[test]
fn legacy_union_has_no_new_scope_and_retains_its_original_quantization_recipe() {
    let v = fixture();
    let p = parse(&v, &mut Work::default());
    let q = propose(&p, 0, &[1, 2], &band(), &[], &mut Work::default()).unwrap();
    let value = serde_json::to_value(q).unwrap();
    assert!(value.get("measuredReplacement").is_none());
    assert_eq!(
        value["quantization"]["recipe"],
        json!("local-Q2^20-nearest-only-retired-islands-and-band-v1")
    );
    assert_eq!(value["pendingGates"].as_array().unwrap().len(), 3);
}

#[test]
fn replacement_final_cancel_callback_has_no_partial_proposal() {
    let v = fixture();
    let p = parse(&v, &mut Work::default());
    let calls = Cell::new(0usize);
    let observe = || {
        calls.set(calls.get() + 1);
        false
    };
    let mut first = Work::default();
    first.cancel = Some(&observe);
    propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut first).unwrap();
    let last = calls.get();
    let stopped = Cell::new(0usize);
    let cancel_last = || {
        stopped.set(stopped.get() + 1);
        stopped.get() >= last
    };
    let mut w = Work::default();
    w.cancel = Some(&cancel_last);
    assert!(propose_measured_replacement(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    assert_eq!(stopped.get(), last);
    assert_eq!(p.value(), &v);
}
