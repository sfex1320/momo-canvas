include!("independent.rs");
fn remote() -> Vec<[f64; 2]> {
    vec![[4.5, 6.], [6.5, 6.], [6.5, 7.], [4.5, 7.]]
}
#[test]
fn every_retired_island_must_have_nonzero_area_independent_of_selection_order() {
    let mut v = fixture();
    v["edges"][2] = edge(2, 2, Some(0), &[[7., 3.], [8., 3.], [9., 3.], [7., 3.]]);
    let p = parse(&v, &mut Work::default());
    for ids in [[1, 2], [2, 1]] {
        let out = propose_measured_replacement(&p, 0, &ids, &remote(), &[], &mut Work::default());
        println!(
            "AREA-CONTROL ids={ids:?} accepted={} reason={:?}",
            out.is_ok(),
            out.as_ref().err()
        );
        assert!(
            out.is_err(),
            "zero-area retired island must not be counted as a complete White component; ids={ids:?}"
        );
    }
    assert_eq!(p.value(), &v);
}
#[test]
fn zero_area_in_first_position_rejects_but_tiny_positive_area_detail_survives() {
    let mut v = fixture();
    v["edges"][2] = edge(2, 2, Some(0), &[[7., 3.], [8., 3.], [9., 3.], [7., 3.]]);
    let p = parse(&v, &mut Work::default());
    let reason = propose_measured_replacement(&p, 0, &[2, 1], &remote(), &[], &mut Work::default())
        .unwrap_err();
    assert_eq!(reason, "uncertain/zero oriented area");
    let eps = 2f64.powi(-20);
    v["edges"][2] = edge(
        2,
        2,
        Some(0),
        &[[7., 3.], [8., 3.], [9., 3. + eps], [7., 3.]],
    );
    let p = parse(&v, &mut Work::default());
    for ids in [[1, 2], [2, 1]] {
        let q = propose_measured_replacement(&p, 0, &ids, &remote(), &[], &mut Work::default())
            .unwrap();
        assert_eq!(
            q.measured_replacement.unwrap().expected_component_change,
            [2, 1]
        );
    }
}
#[test]
fn multiple_gold_components_and_nested_non_target_domains_preserve_holes() {
    let mut v = fixture();
    // Add a second real outer component of the same Gold face, outside the first one.
    v["edges"][0] = edge(
        0,
        0,
        None,
        &[
            [0.125, 0.25],
            [10.5, 0.25],
            [10.5, 10.5],
            [0.125, 10.5],
            [0.125, 0.25],
        ],
    );
    // The untouched third face remains inside a separate Gold component.
    let id = v["edges"].as_array().unwrap().len();
    v["edges"].as_array_mut().unwrap().push(edge(
        id,
        0,
        None,
        &[[10.8, 6.8], [13., 6.8], [13., 9.], [10.8, 9.], [10.8, 6.8]],
    ));
    v["faces"][0]["rings"]
        .as_array_mut()
        .unwrap()
        .push(json!([{"edge":id,"reverse":false}]));
    let p = parse(&v, &mut Work::default());
    let q =
        propose_measured_replacement(&p, 0, &[1, 2], &remote(), &[], &mut Work::default()).unwrap();
    for e in [0, 3, id] {
        assert_eq!(
            q.graph["edges"][q.old_edge_to_new[e].unwrap()]["sourcePoints"],
            v["edges"][e]["sourcePoints"]
        );
    }
    assert_eq!(
        q.graph["faces"][q.old_face_to_new[0]]["rings"]
            .as_array()
            .unwrap()
            .len(),
        4
    );
    // Retired White1 nested inside a non-target domain must fail even without crossing.
    add_island(
        &mut v,
        "#172b41",
        &[[1.5, 2.5], [4.5, 2.5], [4.5, 5.5], [1.5, 5.5], [1.5, 2.5]],
    );
    let p = parse(&v, &mut Work::default());
    assert!(
        propose_measured_replacement(&p, 0, &[1, 2], &remote(), &[], &mut Work::default()).is_err()
    );
}

#[test]
fn zero_area_first_second_and_last_of_sixteen_retired_islands_reject() {
    let mut original = fixture();
    for i in 0..14 {
        let x = 0.8 + i as f64 * 0.95;
        add_island(
            &mut original,
            "#ffffff",
            &[[x, 9.5], [x + 0.2, 9.5], [x + 0.2, 9.8], [x, 9.5]],
        );
    }
    let mut ids = vec![1, 2];
    ids.extend(4..18);
    assert_eq!(ids.len(), 16);
    for bad in [1, 2, 17] {
        let mut v = original.clone();
        let x = if bad == 1 {
            2.
        } else if bad == 2 {
            7.
        } else {
            13.15
        };
        let y = if bad == 17 { 9.5 } else { 3. };
        v["edges"][bad] = edge(
            bad,
            bad,
            Some(0),
            &[[x, y], [x + 0.1, y], [x + 0.2, y], [x, y]],
        );
        let p = parse(&v, &mut Work::default());
        let err = propose_measured_replacement(&p, 0, &ids, &remote(), &[], &mut Work::default())
            .unwrap_err();
        assert_eq!(err, "uncertain/zero oriented area", "bad face{bad}");
        assert_eq!(p.value(), &v);
    }
}
#[test]
fn near_degenerate_interval_uncertain_old_ring_is_not_counted_as_component() {
    let mut v = fixture();
    let y = 5f64.next_up();
    assert!(y > 5.);
    v["edges"][2] = edge(2, 2, Some(0), &[[7., 3.], [8., 4.], [9., y], [7., 3.]]);
    let p = parse(&v, &mut Work::default());
    for ids in [[1, 2], [2, 1]] {
        let err = propose_measured_replacement(&p, 0, &ids, &remote(), &[], &mut Work::default())
            .unwrap_err();
        assert_eq!(err, "uncertain/zero oriented area");
    }
    assert_eq!(p.value(), &v);
}
#[test]
fn valid_tiny_triangles_in_every_retired_position_accept_both_orientations() {
    for reverse in [false, true] {
        let mut v = fixture();
        let eps = 2f64.powi(-20);
        for (id, x) in [(1, 2.), (2, 7.)] {
            let mut pts = vec![[x, 3.], [x + 1., 3.], [x + 2., 3. + eps]];
            if reverse {
                pts.reverse();
            }
            pts.push(pts[0]);
            v["edges"][id] = edge(id, id, Some(0), &pts);
        }
        let p = parse(&v, &mut Work::default());
        for ids in [[1, 2], [2, 1]] {
            let q = propose_measured_replacement(&p, 0, &ids, &remote(), &[], &mut Work::default())
                .unwrap();
            assert_eq!(
                q.measured_replacement.unwrap().expected_component_change,
                [2, 1]
            );
            assert!(q.untrusted && !q.source_approved);
        }
        assert_eq!(p.value(), &v);
    }
}
