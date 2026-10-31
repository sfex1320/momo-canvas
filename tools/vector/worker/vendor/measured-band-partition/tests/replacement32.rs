include!("independent.rs");

fn many_islands(count: usize) -> (Value, Vec<usize>) {
    let mut value = fixture();
    let mut ids = vec![1, 2];
    for i in 0..count - 2 {
        let x = 0.8 + (i % 15) as f64 * 0.4;
        let y = 8. + (i / 15) as f64 * 0.8;
        let id = value["faces"].as_array().unwrap().len();
        add_island(
            &mut value,
            "#ffffff",
            &[[x, y], [x + 0.2, y], [x + 0.1, y + 0.2], [x, y]],
        );
        ids.push(id);
    }
    (value, ids)
}

fn replacement_band() -> Vec<[f64; 2]> {
    vec![[4.5, 6.], [6.5, 6.], [6.5, 7.], [4.5, 7.]]
}

#[test]
fn new_32_contract_replaces_all_21_and_32_islands_while_old_contracts_reject() {
    for count in [21, 32] {
        let (value, ids) = many_islands(count);
        let parent = parse(&value, &mut Work::default());
        let band = replacement_band();
        for old in [propose, propose_measured_replacement] {
            assert_eq!(
                old(&parent, 0, &ids, &band, &[], &mut Work::default()).unwrap_err(),
                "scope count header"
            );
        }
        let proposal =
            propose_measured_replacement32(&parent, 0, &ids, &band, &[], &mut Work::default())
                .unwrap();
        assert!(proposal.untrusted && !proposal.source_approved);
        assert_eq!(proposal.retired_edges.len(), count);
        assert_eq!(proposal.retired_faces.len(), count - 1);
        let replacement = proposal.measured_replacement.unwrap();
        assert_eq!(replacement.expected_component_change, [count, 1]);
        assert_eq!(replacement.input_white_faces, ids);
        assert_eq!(
            replacement.recipe,
            "local-complete-islands-measured-band-replacement32-v1"
        );
        assert!(replacement.geometry_only);
        assert!(!replacement.measurement_replayed && !replacement.forward_checked);
        assert_eq!(parent.value(), &value);
    }
}

#[test]
fn new_32_contract_rejects_33_and_actual_total_over_512_before_allocation() {
    let (value, ids) = many_islands(33);
    let parent = parse(&value, &mut Work::default());
    assert_eq!(
        propose_measured_replacement32(
            &parent,
            0,
            &ids,
            &replacement_band(),
            &[],
            &mut Work::default()
        )
        .unwrap_err(),
        "scope count header"
    );
    let (value, ids) = many_islands(32);
    let parent = parse(&value, &mut Work::default());
    let band = (0..450)
        .map(|i| {
            let angle = i as f64 * std::f64::consts::TAU / 450.;
            [5.5 + 0.4 * angle.cos(), 6.5 + 0.4 * angle.sin()]
        })
        .collect::<Vec<_>>();
    assert_eq!(
        propose_measured_replacement32(&parent, 0, &ids, &band, &[], &mut Work::default())
            .unwrap_err(),
        "actual local source+band edges exceed512 before ring allocation"
    );
}

#[test]
fn new_32_contract_keeps_nonzero_scope_protection_and_fatal_budget_guards() {
    let (mut value, ids) = many_islands(21);
    let protected = Rect {
        x: 2.2,
        y: 3.2,
        width: 0.1,
        height: 0.1,
    };
    let parent = parse(&value, &mut Work::default());
    assert_eq!(
        propose_measured_replacement32(
            &parent,
            0,
            &ids,
            &replacement_band(),
            &[protected],
            &mut Work::default()
        )
        .unwrap_err(),
        "island protected"
    );
    let mut denied = Work::default();
    denied.limit = 0;
    assert!(
        propose_measured_replacement32(&parent, 0, &ids, &replacement_band(), &[], &mut denied)
            .is_err()
    );
    value["edges"][2] = edge(2, 2, Some(0), &[[7., 3.], [8., 3.], [9., 3.], [7., 3.]]);
    let parent = parse(&value, &mut Work::default());
    assert_eq!(
        propose_measured_replacement32(
            &parent,
            0,
            &ids,
            &replacement_band(),
            &[],
            &mut Work::default()
        )
        .unwrap_err(),
        "uncertain/zero oriented area"
    );
}
