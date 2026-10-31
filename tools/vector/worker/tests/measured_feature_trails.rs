use momo_vector_worker::measured_feature_trails::*;
use source7_ridge::gaussian::{Error, Work};
use source7_ridge::{Batch, RawPoint, Stats, WindowProposal};
use std::time::{Duration, Instant};
struct Meter {
    used: u64,
    limit: u64,
}
impl Work for Meter {
    fn charge(&mut self, n: u64) -> Result<(), Error> {
        self.used += n;
        if self.used > self.limit {
            Err(Error::Resource("same parent"))
        } else {
            Ok(())
        }
    }
}
fn fixture(edges: Vec<[usize; 2]>) -> Batch {
    let n = 11;
    Batch {
        version: "native-ridge-existing-edge-union-whole-core32-v1",
        raw: (0..n)
            .map(|id| RawPoint {
                id,
                cell: [id, 0],
                point: if id == 10 {
                    None
                } else {
                    Some([id as f64, 1.])
                },
                normal: [0., 1.],
                strength: 0.1,
                taylor: [0., 0.],
                root: None,
            })
            .collect(),
        guide_edges: edges.clone(),
        windows: vec![WindowProposal {
            core: [0, 0, 16, 16],
            window: [0, 0, 16, 16],
            raw_ids: (0..n).collect(),
            paths: vec![],
            edges: edges.clone(),
            guide_edges: edges,
            boundary_edges: vec![],
            consumption: vec![],
            short_pieces: vec![],
            unknown_contacts: vec![],
            unknown_original_paths: vec![],
            prior_paths: vec![],
            prior_edges: vec![],
        }],
        stats: Stats {
            closed_inference: "NOT_ADDED_OPEN_WALK",
            ..Default::default()
        },
    }
}
fn graph() -> Vec<[usize; 2]> {
    vec![
        [0, 1],
        [1, 2],
        [2, 0],
        [0, 3],
        [3, 4],
        [3, 5],
        [6, 7],
        [7, 8],
        [8, 6],
    ]
}
fn run(b: &Batch) -> Result<Plan, Fatal> {
    let mut m = Meter {
        used: 0,
        limit: 8_192_000_000,
    };
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: None,
        retained_baseline: 0,
        used: 0,
    };
    plan(b, &mut w)
}
#[test]
fn branch_ring_small_spurs_and_unlinked_are_all_preserved() {
    let batch = fixture(graph());
    let p = run(&batch).unwrap();
    assert_eq!(
        p.trails.iter().map(|t| t.guide_keys.len()).sum::<usize>(),
        9
    );
    assert_eq!(p.trails.len(), 5);
    assert_eq!(p.unlinked, vec![9, 10]);
    assert!(p.trails.iter().any(|t| t.raw_ids == vec![0, 1, 2, 0]));
    assert!(p.trails.iter().any(|t| t.raw_ids == vec![3, 4]));
    assert!(p.trails.iter().any(|t| t.raw_ids == vec![6, 7, 8, 6]));
    assert_eq!(
        p.components
            .iter()
            .map(|c| c.cycle_rank)
            .collect::<Vec<_>>(),
        vec![1, 1]
    );
    assert_eq!(
        p.junctions.iter().map(|j| j.degree).collect::<Vec<_>>(),
        vec![3, 3]
    );
    assert_eq!(p.raw_component[9], None);
    assert_eq!(p.unlinked_point_unavailable, vec![10]);
    assert!(!p.source_approved && !p.design_endpoints_approved && !p.quality_accepted);
}
#[test]
fn canonical_identity_ignores_input_guide_order_and_direction() {
    let original = fixture(graph());
    let a = run(&original).unwrap();
    for rotate in 0..9 {
        for reverse in [false, true] {
            let mut e = graph();
            e.rotate_left(rotate);
            if reverse {
                e.reverse();
                for p in &mut e {
                    p.swap(0, 1);
                }
            }
            let batch = fixture(e.clone());
            let b = run(&batch).unwrap();
            assert_eq!(a.trails, b.trails);
            assert_eq!(a.canonical_topology_sha256, b.canonical_topology_sha256);
            for (owner, input) in b.owners.iter().zip(e) {
                assert_eq!(owner.original_endpoints, input);
                assert_eq!(owner.native_window_witnesses.len(), 1);
            }
        }
    }
}
#[test]
fn invalid_late_endpoint_duplicate_self_or_missing_witness_reject_whole_call() {
    let mut cases = Vec::new();
    let mut e = graph();
    e.push([0, 99]);
    cases.push(fixture(e));
    let mut e = graph();
    e.push([1, 0]);
    cases.push(fixture(e));
    let mut e = graph();
    e.push([9, 9]);
    cases.push(fixture(e));
    let mut e = graph();
    e.push([0, 10]);
    cases.push(fixture(e));
    let mut b = fixture(graph());
    b.windows[0].guide_edges.pop();
    cases.push(b);
    let mut b = fixture(graph());
    b.raw[10].cell = b.raw[9].cell;
    cases.push(b);
    for b in cases {
        assert!(matches!(run(&b), Err(Fatal::Input(_))));
    }
}
#[test]
fn final_parent_work_cancel_and_retained_last_byte_never_return_prefix() {
    let batch = fixture(graph());
    let mut m = Meter {
        used: 0,
        limit: 8_192_000_000,
    };
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: None,
        retained_baseline: 0,
        used: 0,
    };
    let out = plan(&batch, &mut w).unwrap();
    let total = w.used;
    let recipe = out.planner_recipe_bytes;
    let mut m = Meter {
        used: 0,
        limit: total - 1,
    };
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: None,
        retained_baseline: 0,
        used: 0,
    };
    assert!(matches!(plan(&batch, &mut w), Err(Fatal::Parent(_))));
    assert_eq!(w.used, total - 1);
    for extra in [0, 1] {
        let mut m = Meter {
            used: 0,
            limit: 8_192_000_000,
        };
        let mut w = Budget {
            parent: &mut m,
            deadline: Instant::now() + Duration::from_secs(120),
            cancel: None,
            retained_baseline: COMMON_BYTES - recipe + extra,
            used: 0,
        };
        let result = plan(&batch, &mut w);
        if extra == 0 {
            assert!(result.is_ok());
        } else {
            assert!(matches!(result, Err(Fatal::Capacity)));
        }
    }
    use std::cell::Cell;
    let cancelled = Cell::new(false);
    struct Stop<'a> {
        used: u64,
        total: u64,
        c: &'a Cell<bool>,
    }
    impl Work for Stop<'_> {
        fn charge(&mut self, n: u64) -> Result<(), Error> {
            self.used += n;
            if self.used == self.total {
                self.c.set(true);
            }
            Ok(())
        }
    }
    let mut m = Stop {
        used: 0,
        total,
        c: &cancelled,
    };
    let callback = || cancelled.get();
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: Some(&callback),
        retained_baseline: 0,
        used: 0,
    };
    assert!(matches!(plan(&batch, &mut w), Err(Fatal::Cancelled)));
    assert_eq!(w.used, total);
}
#[test]
fn no_sampled_graph_is_unknown_and_evidence_binding_is_exact() {
    let mut m = Meter {
        used: 0,
        limit: 8_192_000_000,
    };
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: None,
        retained_baseline: 0,
        used: 0,
    };
    let p = plan_bound(None, None, &mut w).unwrap();
    assert!(matches!(p.coverage, Coverage::NoSampledGraph));
    assert!(!p.binding_verified);
    assert!(p.evidence.is_none());
    let batch = fixture(graph());
    let p = run(&batch).unwrap();
    let mut m = Meter {
        used: 0,
        limit: 8_192_000_000,
    };
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: None,
        retained_baseline: 0,
        used: 0,
    };
    assert!(
        plan_bound(Some(&batch), Some(&p.native_evidence_sha256), &mut w)
            .unwrap()
            .binding_verified
    );
    let mut m = Meter {
        used: 0,
        limit: 8_192_000_000,
    };
    let mut w = Budget {
        parent: &mut m,
        deadline: Instant::now() + Duration::from_secs(120),
        cancel: None,
        retained_baseline: 0,
        used: 0,
    };
    assert!(matches!(
        plan_bound(Some(&batch), Some(&"0".repeat(64)), &mut w),
        Err(Fatal::Input(_))
    ));
}
