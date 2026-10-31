include!("independent.rs");

fn remote() -> Vec<[f64; 2]> {
    vec![[4.5, 6.], [6.5, 6.], [6.5, 7.], [4.5, 7.]]
}

fn check_scope(v: &Value, label: &str) {
    let parent = parse(v, &mut Work::default());
    let before = serde_json::to_vec(parent.value()).unwrap();
    let out =
        propose_measured_replacement(&parent, 0, &[1, 2], &remote(), &[], &mut Work::default());
    assert_eq!(before, serde_json::to_vec(parent.value()).unwrap());
    if let Ok(q) = &out {
        println!(
            "COUNTEREXAMPLE {label}: ACCEPTED retired={:?} faces={:?} untrusted={} approved={}",
            q.retired_edges, q.retired_faces, q.untrusted, q.source_approved
        );
    }
    assert!(
        out.is_err(),
        "retired original island scope must reject {label}, even with disjoint new band"
    );
}

#[test]
fn independent_valid_disjoint_whole_islands_are_allowed() {
    let v = fixture();
    let parent = parse(&v, &mut Work::default());
    let q = propose_measured_replacement(&parent, 0, &[1, 2], &remote(), &[], &mut Work::default())
        .unwrap();
    assert!(q.untrusted && !q.source_approved);
    assert_eq!(q.retired_edges, [1, 2]);
    assert_eq!(
        q.measured_replacement
            .as_ref()
            .unwrap()
            .expected_component_change,
        [2, 1]
    );
    for source in q.lineage["overlaySources"].as_array().unwrap() {
        assert_eq!(source["role"], "Patch");
    }
}

#[test]
fn independent_disjoint_original_island_must_not_engulf_third_ink() {
    let mut v = fixture();
    add_island(
        &mut v,
        "#172b41",
        &[[2.5, 3.5], [2.8, 3.5], [2.8, 3.8], [2.5, 3.8], [2.5, 3.5]],
    );
    check_scope(&v, "non-target third ink enclosed by retired White1");
}

#[test]
fn independent_disjoint_original_island_must_not_cross_other_boundary() {
    let mut v = fixture();
    add_island(
        &mut v,
        "#ff0033",
        &[[3.5, 4.7], [4.3, 4.7], [4.3, 5.3], [3.5, 5.3], [3.5, 4.7]],
    );
    check_scope(&v, "non-target boundary crossing retired White1");
}

#[test]
fn independent_disjoint_original_islands_must_be_physically_in_gold() {
    let mut v = fixture();
    v["edges"][0] = edge(
        0,
        0,
        None,
        &[
            [0.125, 5.5],
            [15.75, 5.5],
            [15.75, 11.5],
            [0.125, 11.5],
            [0.125, 5.5],
        ],
    );
    check_scope(&v, "both retired White islands outside declared Gold outer");
}

#[test]
fn independent_disjoint_original_island_protection_is_still_checked() {
    let v = fixture();
    let parent = parse(&v, &mut Work::default());
    let r = Rect {
        x: 2.2,
        y: 3.2,
        width: 0.1,
        height: 0.1,
    };
    let e =
        propose_measured_replacement(&parent, 0, &[1, 2], &remote(), &[r], &mut Work::default())
            .unwrap_err();
    assert_eq!(e, "island protected");
}

#[test]
fn replacement_selected_islands_must_not_overlap_nest_or_touch_each_other() {
    for (label, ring) in [
        (
            "nested",
            vec![[2.5, 3.5], [3.5, 3.5], [3.5, 4.5], [2.5, 4.5], [2.5, 3.5]],
        ),
        (
            "crossing",
            vec![[3.5, 4.], [5., 4.], [5., 6.], [3.5, 6.], [3.5, 4.]],
        ),
        (
            "touching",
            vec![[4., 3.], [6., 3.], [6., 5.], [4., 5.], [4., 3.]],
        ),
    ] {
        let mut v = fixture();
        v["edges"][2] = edge(2, 2, Some(0), &ring);
        check_scope(&v, label);
    }
}
#[test]
fn replacement_retired_island_cannot_reach_or_leave_image_frame_even_with_large_gold() {
    for x in [0., -0.5] {
        let mut v = fixture();
        v["edges"][0] = edge(
            0,
            0,
            None,
            &[[-1., -1.], [17., -1.], [17., 13.], [-1., 13.], [-1., -1.]],
        );
        v["edges"][1] = edge(
            1,
            1,
            Some(0),
            &[[x, 3.], [1., 3.], [1., 5.], [x, 5.], [x, 3.]],
        );
        check_scope(&v, "retired island reaches/leaves physical image frame");
    }
}

#[test]
fn replacement_retired_island_cannot_be_inside_or_touch_non_target_region() {
    for (label, ring) in [
        (
            "retired White nested in non-target region",
            vec![[1.5, 2.5], [4.5, 2.5], [4.5, 5.5], [1.5, 5.5], [1.5, 2.5]],
        ),
        (
            "retired White touches non-target source",
            vec![[4., 3.5], [4.5, 3.5], [4.5, 4.5], [4., 4.5], [4., 3.5]],
        ),
    ] {
        let mut v = fixture();
        add_island(&mut v, "#172b41", &ring);
        check_scope(&v, label);
    }
}
