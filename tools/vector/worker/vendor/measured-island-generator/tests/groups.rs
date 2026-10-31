use native_bright_island_band_generator::{Error, merge::*};
use ridge::{
    Batch, Consumption, RawPoint, Stats, UnknownContact, WindowProposal,
    certified_cell::{Proof, StrictSignCertificate, UniquePiecewise, VertexCertificate},
    gaussian::{Budget, Error as GError, Work},
};
fn work() -> Budget {
    Budget::new(64_000_000, None).unwrap()
}
fn proof() -> Proof {
    Proof {
        version: 3,
        recipe: ridge::certified_cell::RECIPE,
        unique_piecewise: Some(UniquePiecewise {
            root_bearing_half: 1,
            root_free_half: -1,
            junction_value: "1/2".into(),
            root_free: StrictSignCertificate {
                interval: [-1, 0],
                expected_sign: 1,
                endpoint_values: ["1".into(), "1/2".into()],
                vertex: Some(VertexCertificate {
                    position: "-1/2".into(),
                    value: "3/4".into(),
                    kind: "MINIMUM",
                }),
            },
            bearing_slope_endpoints: ["-1".into(), "-1".into()],
        }),
        supported: false,
        status: "UNSUPPORTED_OWNER",
        coefficients: std::array::from_fn(|_| std::array::from_fn(|_| "0".into())),
        strict_monotone: false,
        signs: [1, -1],
        interval: Some(["0".into(), "1/2".into()]),
        world_box: Some([["4".into(), "5".into()], ["4".into(), "5".into()]]),
        owner: Some([9, 5]),
        offset: Some([0., -0.]),
        directed: Some([false, true]),
        error_upper: Some([0., 1e-15]),
        iterations: 128,
        maxbits: 123,
        operations: 100,
    }
}
fn batch(reverse: bool) -> Batch {
    let mut raw: Vec<_> = (0..3)
        .map(|i| RawPoint {
            id: i,
            cell: [i + 7, 5],
            point: if i == 2 {
                None
            } else {
                Some([i as f64 + 7., 5.1])
            },
            normal: [0., 1.],
            strength: 0.1,
            taylor: [0., 0.1],
            root: if i == 2 { Some(proof()) } else { None },
        })
        .collect();
    let e = if reverse { [1, 2] } else { [0, 1] };
    if reverse {
        raw.reverse();
        for (i, p) in raw.iter_mut().enumerate() {
            p.id = i;
        }
    }
    let win = WindowProposal {
        core: [0, 0, 16, 16],
        window: [0, 0, 24, 24],
        raw_ids: vec![0, 1, 2],
        paths: vec![vec![e[0], e[1]]],
        edges: vec![e],
        guide_edges: vec![e],
        boundary_edges: vec![],
        consumption: vec![Consumption {
            at: e[0],
            eligible: vec![e[1]],
            chosen: e[1],
        }],
        short_pieces: vec![vec![0]],
        unknown_contacts: vec![UnknownContact {
            points: e,
            paths: [0, 1],
            positions: [2, 3],
            endpoint_roles: [true, false],
            absolute_normal_dot: 0.1,
        }],
        unknown_original_paths: vec![vec![0, 1]],
        prior_paths: vec![vec![2, 1, 0]],
        prior_edges: vec![e],
    };
    Batch {
        version: ridge::VERSION,
        raw,
        windows: vec![win],
        guide_edges: vec![e],
        stats: Stats {
            closed_inference: "NOT_ADDED_OPEN_WALK",
            ..Stats::default()
        },
    }
}
#[test]
fn exact_duplicate_full_root_remap_and_reverse_existing_edge() {
    let bs = vec![batch(false), batch(true)];
    let before = format!("{:?}", bs);
    let m = merge_batches(&bs, &mut work()).unwrap();
    assert_eq!(m.duplicates, 3);
    assert_eq!(m.batch.raw.len(), 3);
    assert_eq!(m.batch.guide_edges, vec![[0, 1]]);
    assert_eq!(m.local_to_global, vec![vec![0, 1, 2], vec![2, 1, 0]]);
    assert!(m.batch.raw[2].point.is_none());
    assert_eq!(
        m.batch.raw[2].root.as_ref().unwrap().offset.unwrap()[1].to_bits(),
        (-0.0f64).to_bits()
    );
    assert_eq!(m.batch.windows[1].consumption[0].at, 1);
    assert_eq!(m.batch.windows[1].consumption[0].chosen, 0);
    assert_eq!(m.batch.windows[1].unknown_contacts[0].paths, [0, 1]);
    assert_eq!(m.batch.windows[1].unknown_contacts[0].positions, [2, 3]);
    assert_eq!(format!("{:?}", bs), before);
}
#[test]
fn one_bit_or_complete_root_field_change_is_fatal() {
    for k in 0..5 {
        let a = batch(false);
        let mut b = batch(false);
        match k {
            0 => b.raw[0].strength = f64::from_bits(b.raw[0].strength.to_bits() + 1),
            1 => b.raw[0].normal[0] = -0.,
            2 => b.raw[2].root.as_mut().unwrap().offset = Some([f64::from_bits(1), -0.]),
            3 => {
                b.raw[2]
                    .root
                    .as_mut()
                    .unwrap()
                    .unique_piecewise
                    .as_mut()
                    .unwrap()
                    .root_free
                    .vertex
                    .as_mut()
                    .unwrap()
                    .value = "7/8".into()
            }
            _ => b.raw[2].root.as_mut().unwrap().operations += 1,
        };
        assert!(merge_batches(&[a, b], &mut work()).is_err(), "field{}", k);
    }
}
#[test]
fn no_new_or_unsupported_edges_and_lasttick_atomic() {
    let a = batch(false);
    let mut b = batch(false);
    b.guide_edges = vec![[0, 2]];
    assert!(merge_batches(&[b], &mut work()).is_err());
    let mut b = batch(false);
    b.windows[0].guide_edges = vec![[0, 2]];
    assert!(merge_batches(&[b], &mut work()).is_err());
    let mut b = batch(false);
    b.raw[1].point = None;
    assert!(merge_batches(&[b], &mut work()).is_err());
    let bs = vec![a];
    let before = format!("{:?}", bs);
    let mut w = work();
    merge_batches(&bs, &mut w).unwrap();
    let n = w.used();
    assert!(merge_batches(&bs, &mut Budget::new(n - 1, None).unwrap()).is_err());
    assert!(merge_batches(&bs, &mut Budget::new(64_000_000, Some(|| true)).unwrap()).is_err());
    assert_eq!(format!("{:?}", bs), before);
}
struct Group2Stop {
    budget: Budget,
    validations: usize,
    stop: u8,
    seen_at: u64,
}
impl Work for Group2Stop {
    fn charge(&mut self, n: u64) -> Result<(), GError> {
        if n == 3 * 4112 {
            self.validations += 1;
            self.seen_at = self.budget.used() + n;
        }
        self.budget.charge(n)?;
        if self.validations >= 2 && self.stop == 1 {
            return Err(GError::Resource("owned group2 cancel"));
        }
        Ok(())
    }
}
#[test]
fn more_than256_all_targets_reach_group2_shared_cancel_and_budget() {
    let gray = vec![0.; 4112];
    let targets: Vec<_> = (0..257).map(|x| [x * 16, 0]).collect();
    let mut w = Group2Stop {
        budget: work(),
        validations: 0,
        stop: 1,
        seen_at: 0,
    };
    let result = produce_grouped(&gray, 4112, 1, &targets, &mut w);
    assert!(matches!(
        result,
        Err(Error::Native(ridge::ProposalError::Work(GError::Resource(
            _
        ))))
    ));
    assert_eq!(w.validations, 2);
    let stop_at = w.seen_at;
    assert!(stop_at < 64_000_000);
    let mut w = Group2Stop {
        budget: Budget::new(stop_at - 1, None).unwrap(),
        validations: 0,
        stop: 0,
        seen_at: 0,
    };
    assert!(produce_grouped(&gray, 4112, 1, &targets, &mut w).is_err());
    assert_eq!(w.validations, 2);
    assert_eq!(w.budget.used(), stop_at);
    println!(
        "group2 actual validation reached; parent cumulative used={}",
        stop_at
    );
}

#[test]
fn nonfinite_complete_proof_is_never_accepted() {
    let mut b = batch(false);
    b.raw[2].root.as_mut().unwrap().error_upper = Some([f64::NAN, 0.]);
    assert!(merge_batches(&[b], &mut work()).is_err());
}
