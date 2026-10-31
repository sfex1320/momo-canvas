use super::*;
use serde_json::json;
struct Budget {
    used: u64,
    limit: u64,
}
impl Default for Budget {
    fn default() -> Self {
        Self {
            used: 0,
            limit: 8_192_000_000,
        }
    }
}
impl Work for Budget {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.used += n;
        if self.used > self.limit {
            Err(gaussian::Error::Resource("synthetic parent"))
        } else {
            Ok(())
        }
    }
}
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn edge(id: usize, left: usize, right: Option<usize>, q: Vec<Point>) -> SharedEdge {
    SharedEdge {
        id,
        left: Some(left),
        right,
        start_node: if id == 0 { 1000 } else { id as u32 },
        end_node: if id == 0 { 1000 } else { id as u32 },
        closed: true,
        fit: crate::preserve_polyline(&q, 0.5).unwrap(),
        source_points: q,
    }
}
fn rectangle(x: f64, y: f64, w: f64, h: f64) -> Vec<Point> {
    vec![p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h), p(x, y)]
}
fn fixture() -> Document {
    let e = vec![
        edge(0, 0, None, rectangle(0.5, 0.5, 30., 20.)),
        edge(1, 1, Some(0), rectangle(2.5, 3.5, 1., 1.)),
        edge(2, 2, Some(0), rectangle(12.5, 3.5, 1., 1.)),
        edge(3, 3, Some(0), rectangle(22.5, 14.5, 1., 1.)),
    ];
    let fs = vec![
        json!({"id":0,"fill":"#c5a351","opacity":1.,"rings":[[{"edge":0,"reverse":false}],[{"edge":1,"reverse":true}],[{"edge":2,"reverse":true}],[{"edge":3,"reverse":true}]]}),
        json!({"id":1,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":1,"reverse":false}]]}),
        json!({"id":2,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":2,"reverse":false}]]}),
        json!({"id":3,"fill":"#172b41","opacity":1.,"rings":[[{"edge":3,"reverse":false}]]}),
    ];
    serde_json::from_value(json!({"schemaVersion":1,"coordinateVersion":1,"width":32,"height":24,"generation":5,"sourceHash":"synthetic-no-pixel-authority","fallbackEdges":[3],"edges":e,"faces":fs})).unwrap()
}
fn options() -> Options {
    Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    }
}
fn bands() -> [Vec<[f64; 2]>; 2] {
    [
        vec![[4.5, 6.5], [6.5, 6.5], [6.5, 7.5], [4.5, 7.5]],
        vec![[14.5, 10.5], [16.5, 10.5], [16.5, 11.5], [14.5, 11.5]],
    ]
}
#[test]
fn two_disjoint_patches_accumulate_current_maps_and_high_water() {
    let parent = fixture();
    let raw = bytes(&parent).unwrap();
    let bb = bands();
    let inputs = [
        Input {
            gold: 0,
            whites: &[1],
            band: &bb[0],
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[2],
            band: &bb[1],
            chain_len: 2,
        },
    ];
    let mut p = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0).unwrap();
    let out = assemble_core(&parent, &inputs, &options(), &mut b).unwrap();
    assert_eq!(out.stages.len(), 2);
    assert_eq!(
        out.stages.iter().map(|x| x.new_node).collect::<Vec<_>>(),
        vec![1001, 1002]
    );
    assert_eq!(out.draft.edges.len(), 4);
    assert_eq!(bytes(&parent).unwrap(), raw);
    let blue = out.edge_map[3].unwrap();
    assert_eq!(
        bytes(&out.draft.edges[blue].source_points).unwrap(),
        bytes(&parent.edges[3].source_points).unwrap()
    );
    assert_eq!(
        bytes(&out.draft.edges[blue].fit).unwrap(),
        bytes(&parent.edges[3].fit).unwrap()
    );
    assert!(out.stages.iter().all(|s| !s.source_profile_validated));
    assert_eq!(out.draft.faces[out.face_map[0]].rings.len(), 4);
}
#[test]
fn shared_white_and_touching_pairs_refuse_entire_group_before_mutation() {
    let parent = fixture();
    let bb = bands();
    for shared in [true, false] {
        let touching = vec![[6.5, 6.5], [8.5, 6.5], [8.5, 7.5], [6.5, 7.5]];
        let second = if shared { &bb[1] } else { &touching };
        let inputs = [
            Input {
                gold: 0,
                whites: &[1],
                band: &bb[0],
                chain_len: 2,
            },
            Input {
                gold: 0,
                whites: if shared { &[1] } else { &[2] },
                band: second,
                chain_len: 2,
            },
        ];
        let mut p = Budget::default();
        let mut b =
            BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0)
                .unwrap();
        let out = assemble_core(&parent, &inputs, &options(), &mut b).unwrap();
        assert!(out.stages.is_empty());
        assert_eq!(out.groups.len(), 1);
        assert!(out.groups[0].refused);
        assert_eq!(bytes(&out.draft).unwrap(), bytes(&parent).unwrap());
    }
}
#[test]
fn exact_q_mapping_handles_rotation_reverse_and_rejects_missing_points() {
    let raw = bands()[0].clone();
    for reverse in [false, true] {
        for offset in 0..raw.len() {
            let mut pp = (0..raw.len())
                .map(|j| {
                    raw[if reverse {
                        (offset + raw.len() - j) % raw.len()
                    } else {
                        (offset + j) % raw.len()
                    }]
                })
                .map(|a| p(a[0], a[1]))
                .collect::<Vec<_>>();
            pp.push(pp[0]);
            let (s, m, _) = map_band(&raw, &pp, 2).unwrap();
            assert_eq!(m.len(), 4);
            assert_eq!((s.first[1] + 1) % 4, s.second[0]);
            assert_eq!((s.second[1] + 1) % 4, s.first[0]);
        }
    }
    let mut pp = rectangle(4.5, 6.5, 2., 1.);
    pp.remove(1);
    assert!(map_band(&raw, &pp, 2).is_err());
}
#[test]
fn parent_commit_failure_and_retained_cap_return_no_draft() {
    let parent = fixture();
    let bb = bands();
    let inputs = [Input {
        gold: 0,
        whites: &[1],
        band: &bb[0],
        chain_len: 2,
    }];
    let mut p = Budget::default();
    {
        let mut b =
            BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0)
                .unwrap();
        assemble_core(&parent, &inputs, &options(), &mut b).unwrap();
    }
    let mut p = Budget {
        used: 0,
        limit: p.used - 1,
    };
    let mut b =
        BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0).unwrap();
    assert!(matches!(
        assemble_core(&parent, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Parent(_))
    ));
    assert_eq!(b.phase, "commit");
    let mut p = Budget::default();
    let mut b = BorrowedAssemblyBudget::new(
        &mut p,
        Instant::now() + Duration::from_secs(120),
        256 * 1024 * 1024,
    )
    .unwrap();
    assert!(matches!(
        assemble_core(&parent, &inputs, &options(), &mut b),
        Err(AssemblyFatal::RetainedCapacity)
    ));
}

#[test]
fn overlapping_bboxes_do_not_create_false_atomic_conflict() {
    let a = vec![[1., 1.], [5., 5.], [5.1, 4.9], [1.1, 0.9]];
    let z = vec![[1., 2.], [5., 6.], [5.1, 5.9], [1.1, 1.9]];
    let inputs = [
        Input {
            gold: 0,
            whites: &[1],
            band: &a,
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[2],
            band: &z,
            chain_len: 2,
        },
    ];
    let mut parent = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut parent, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let (g, p) = ownership(&inputs, &mut b).unwrap();
    assert_eq!(g.len(), 2);
    assert!(g.iter().all(|x| !x.refused));
    assert_eq!(p[0].decision, PairDecision::Disjoint);
}
#[test]
fn malformed_maps_fail_closed_without_panics() {
    let parent = fixture();
    let bb = bands();
    let view = kernel_view(&parent).unwrap();
    let data = bytes(&view).unwrap();
    let mut w = kernel::Work::default();
    let frozen = kernel::FrozenParentDoc::parse(&data, &mut w).unwrap();
    let mut q =
        kernel::propose_measured_replacement32_separated(&frozen, 0, &[1], &bb[0], &[], &mut w)
            .unwrap();
    let mut next = new_graph(&parent, &q, &options()).unwrap();
    q.old_edge_to_new[0] = Some(usize::MAX);
    assert!(matches!(
        verify_maps(&parent, &mut next, &q, &[1], 0),
        Err(AssemblyFatal::Invariant(_))
    ));
}
#[test]
fn last_group_parent_failure_never_returns_first_patch() {
    struct Stop {
        overlays: usize,
    }
    impl Work for Stop {
        fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
            if n == 4_000_000 {
                self.overlays += 1;
                if self.overlays == 2 {
                    return Err(gaussian::Error::Resource("synthetic last group"));
                }
            }
            Ok(())
        }
    }
    let doc = fixture();
    let original = bytes(&doc).unwrap();
    let bb = bands();
    let inputs = [
        Input {
            gold: 0,
            whites: &[1],
            band: &bb[0],
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[2],
            band: &bb[1],
            chain_len: 2,
        },
    ];
    let mut p = Stop { overlays: 0 };
    let mut b =
        BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0).unwrap();
    assert!(matches!(
        assemble_core(&doc, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Parent(_))
    ));
    assert_eq!(bytes(&doc).unwrap(), original);
}
#[test]
fn borrowed_deadline_cancel_and_node_overflow_fail_closed() {
    let mut doc = fixture();
    let bb = bands();
    let inputs = [Input {
        gold: 0,
        whites: &[1],
        band: &bb[0],
        chain_len: 2,
    }];
    let mut p = Budget::default();
    let mut b = BorrowedAssemblyBudget::new(&mut p, Instant::now(), 0).unwrap();
    assert!(matches!(
        assemble_core(&doc, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Deadline)
    ));
    let mut p = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0).unwrap();
    b.cancel = Some(&|| true);
    assert!(matches!(
        assemble_core(&doc, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Cancelled)
    ));
    doc.edges[0].start_node = u32::MAX;
    doc.edges[0].end_node = u32::MAX;
    let mut p = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0).unwrap();
    assert!(matches!(
        assemble_core(&doc, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Invariant("node high-water overflow"))
    ));
}

fn typed_inputs<'a>(bb: &'a [Vec<[f64; 2]>; 2]) -> [Input<'a>; 2] {
    [
        Input {
            gold: 0,
            whites: &[1],
            band: &bb[0],
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[2],
            band: &bb[1],
            chain_len: 2,
        },
    ]
}
fn typed_bands() -> [Vec<[f64; 2]>; 2] {
    [
        vec![[22., 14.], [24., 14.], [24., 16.], [22., 16.]],
        vec![[14.5, 10.5], [16.5, 10.5], [16.5, 11.5], [14.5, 11.5]],
    ]
}
#[test]
fn typed_geometry_refusal_keeps_later_independent_candidate() {
    let parent = fixture();
    let raw = bytes(&parent).unwrap();
    let bb = typed_bands();
    let inputs = typed_inputs(&bb);
    let mut old = Budget::default();
    let mut b = BorrowedAssemblyBudget::new(&mut old, Instant::now() + Duration::from_secs(120), 0)
        .unwrap();
    assert!(matches!(
        assemble_core(&parent, &inputs, &options(), &mut b),
        Err(AssemblyFatal::KernelUnclassified(_))
    ));
    let mut typed = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut typed, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let out = assemble_core_typed(&parent, &inputs, &options(), &mut b).unwrap();
    assert!(out.groups[0].refused);
    assert!(!out.groups[1].refused);
    assert_eq!(out.stages.len(), 1);
    assert_eq!(out.stages[0].candidate, 1);
    assert_eq!(bytes(&parent).unwrap(), raw);
    let mut expected = parent.edges[3].clone();
    expected.id = out.edge_map[3].unwrap();
    expected.left = expected.left.map(|i| out.face_map[i]);
    expected.right = expected.right.map(|i| out.face_map[i]);
    assert_eq!(
        bytes(&out.draft.edges[expected.id]).unwrap(),
        bytes(&expected).unwrap()
    );
    let refusal = out.groups[0].geometry_refusal.as_ref().unwrap();
    assert!(!refusal.kind.is_empty() && !refusal.message.is_empty());
    assert_eq!(refusal.kernel_recipe, kernel::typed_outcome::RECIPE);
    assert!(out.groups[1].geometry_refusal.is_none());
}
#[test]
fn typed_last_parent_failure_and_malformed_input_never_return_group_prefix() {
    let parent = fixture();
    let bb = typed_bands();
    let inputs = typed_inputs(&bb);
    let mut meter = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    assert_eq!(
        assemble_core_typed(&parent, &inputs, &options(), &mut b)
            .unwrap()
            .stages
            .len(),
        1
    );
    drop(b);
    let mut fail = Budget {
        used: 0,
        limit: meter.used - 1,
    };
    let mut b =
        BorrowedAssemblyBudget::new(&mut fail, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    assert!(matches!(
        assemble_core_typed(&parent, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Parent(_))
    ));
    drop(b);
    assert_eq!(fail.used, meter.used);
    let mut malformed = parent.clone();
    malformed.faces[3].rings[0][0].edge = usize::MAX;
    let mut fail = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut fail, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    assert!(assemble_core_typed(&malformed, &inputs, &options(), &mut b).is_err());
}

#[test]
fn typed_none_ledger_preserves_legacy_json_and_last_refused_group_commit_is_fatal() {
    let group = GroupLedger {
        geometry_refusal: None,
        members: vec![0],
        refused: false,
        reason: "independent",
    };
    assert_eq!(
        serde_json::to_string(&group).unwrap(),
        r#"{"members":[0],"refused":false,"reason":"independent"}"#
    );
    let parent = fixture();
    let bb = typed_bands();
    let inputs = typed_inputs(&bb);
    let only = &inputs[..1];
    let mut count = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut count, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let out = assemble_core_typed(&parent, only, &options(), &mut b).unwrap();
    assert!(out.stages.is_empty() && out.groups[0].refused);
    drop(b);
    let mut fail = Budget {
        used: 0,
        limit: count.used - 1,
    };
    let mut b =
        BorrowedAssemblyBudget::new(&mut fail, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    assert!(matches!(
        assemble_core_typed(&parent, only, &options(), &mut b),
        Err(AssemblyFatal::Parent(_))
    ));
}

#[test]
fn independent_late_bad_owned_group_must_be_fatal_before_any_patch() {
    let parent = fixture();
    let raw = bytes(&parent).unwrap();
    let good = bands();
    let bad = vec![[33., 2.], [35., 2.], [35., 3.], [33., 3.]];
    // B8完整合同将此输入判为Fatal，不能降级成几何拒绝。
    let view = kernel_view(&parent).unwrap();
    let data = bytes(&view).unwrap();
    let mut kw = kernel::Work::default();
    let frozen = kernel::FrozenParentDoc::parse(&data, &mut kw).unwrap();
    assert!(
        kernel::propose_measured_replacement32_separated_typed(
            &frozen,
            0,
            &[2],
            &bad,
            &[],
            &mut kw
        )
        .is_err()
    );
    let inputs = [
        Input {
            gold: 0,
            whites: &[1],
            band: &good[0],
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[2],
            band: &bad,
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[2],
            band: &good[1],
            chain_len: 2,
        },
    ];
    let mut meter = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let out = assemble_core_typed(&parent, &inputs, &options(), &mut b);
    if let Ok(ref d) = out {
        println!(
            "COUNTEREXAMPLE late bad shared group returned stages={} groups={} refused={:?} draftChanged={}",
            d.stages.len(),
            d.groups.len(),
            d.groups.iter().map(|g| g.refused).collect::<Vec<_>>(),
            bytes(&d.draft).unwrap() != raw
        );
    }
    assert!(
        out.is_err(),
        "a later malformed/out-of-frame candidate must be Fatal even if SharedWhite ownership refuses its group"
    );
    assert_eq!(bytes(&parent).unwrap(), raw);
}
#[test]
fn independent_parent_after_prior_refusal_never_returns_prefix() {
    struct Stop {
        overlay: usize,
    }
    impl Work for Stop {
        fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
            if n == 4_000_000 {
                self.overlay += 1;
                return Err(gaussian::Error::Resource(
                    "independent parent after prior refusal",
                ));
            }
            Ok(())
        }
    }
    let parent = fixture();
    let raw = bytes(&parent).unwrap();
    let bb = typed_bands();
    let inputs = typed_inputs(&bb);
    let mut parent_budget = Stop { overlay: 0 };
    let mut b = BorrowedAssemblyBudget::new(
        &mut parent_budget,
        Instant::now() + Duration::from_secs(120),
        0,
    )
    .unwrap();
    assert!(matches!(
        assemble_core_typed(&parent, &inputs, &options(), &mut b),
        Err(AssemblyFatal::Parent(_))
    ));
    assert_eq!(b.phase, "typed_geometry");
    drop(b);
    assert_eq!(parent_budget.overlay, 1);
    assert_eq!(bytes(&parent).unwrap(), raw);
}
#[test]
fn independent_refusal_consumes_no_source_fit_maps_or_highwater() {
    let parent = fixture();
    let raw = bytes(&parent).unwrap();
    let bb = typed_bands();
    let inputs = typed_inputs(&bb);
    let mut meter = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let only = assemble_core_typed(&parent, &inputs[..1], &options(), &mut b).unwrap();
    assert_eq!(bytes(&only.draft).unwrap(), raw);
    assert!(only.stages.is_empty());
    assert_eq!(
        only.edge_map,
        (0..parent.edges.len()).map(Some).collect::<Vec<_>>()
    );
    assert_eq!(only.face_map, (0..parent.faces.len()).collect::<Vec<_>>());
    let mut meter = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let both = assemble_core_typed(&parent, &inputs, &options(), &mut b).unwrap();
    assert_eq!(both.stages.len(), 1);
    assert_eq!(both.stages[0].candidate, 1);
    assert_eq!(both.stages[0].new_node, 1001);
}
#[test]
fn independent_captured_parent_has_priority_over_returned_refusal() {
    struct Stop;
    impl Work for Stop {
        fn charge(&mut self, _: u64) -> Result<(), gaussian::Error> {
            Err(gaussian::Error::Resource(
                "typed geometry refusal text collision",
            ))
        }
    }
    let mut p = Stop;
    let mut b =
        BorrowedAssemblyBudget::new(&mut p, Instant::now() + Duration::from_secs(120), 0).unwrap();
    let out = geometric_typed(&mut b, |w| {
        let _ = w.tick(1);
        Ok(kernel::typed_outcome::MeasuredOutcome::GeometryRefused(
            kernel::typed_outcome::GeometryRefusal {
                kind: kernel::typed_outcome::GeometryRefusalKind::Protected,
                message: "protected".into(),
            },
        ))
    });
    assert!(matches!(out, Err(AssemblyFatal::Parent(_))));
}

#[test]
fn independent_typed_all_refused_inputs_still_preflight_zero_opacity_and_material() {
    for case in 0..6 {
        let mut parent = fixture();
        let bb = bands();
        let mut bad = bb[1].clone();
        if case == 0 {
            bad[1] = bad[0];
        }
        if case == 1 {
            parent.faces[2].opacity = 0.5;
        }
        let selected: &[usize] = if case == 2 { &[2, 3] } else { &[2] };
        if case == 3 {
            let point = parent.edges[2].source_points[0];
            parent.edges[2].source_points.insert(1, point);
        }
        if case == 4 {
            parent.edges[2].source_points.clear();
        }
        if case == 5 {
            parent.edges[2].fit.max_error = f64::NAN;
        }
        let inputs = [
            Input {
                gold: 0,
                whites: &[1],
                band: &bb[0],
                chain_len: 2,
            },
            Input {
                gold: 0,
                whites: selected,
                band: &bad,
                chain_len: 2,
            },
            Input {
                gold: 0,
                whites: &[2],
                band: &bb[1],
                chain_len: 2,
            },
        ];
        let mut meter = Budget::default();
        let mut b =
            BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
                .unwrap();
        assert!(
            assemble_core_typed(&parent, &inputs, &options(), &mut b).is_err(),
            "late refused-group malformed case {case} must be Fatal"
        );
    }
}
#[test]
fn independent_typed_frame_limits_finite_and_boundary_legal() {
    for value in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -0.01, 32.000001] {
        let parent = fixture();
        let good = bands();
        let mut bad = vec![[30., 22.], [32., 22.], [32., 24.], [30., 24.]];
        bad[3][0] = value;
        let inputs = [
            Input {
                gold: 0,
                whites: &[1],
                band: &good[0],
                chain_len: 2,
            },
            Input {
                gold: 0,
                whites: &[2],
                band: &bad,
                chain_len: 2,
            },
            Input {
                gold: 0,
                whites: &[2],
                band: &good[1],
                chain_len: 2,
            },
        ];
        let mut meter = Budget::default();
        let mut b =
            BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
                .unwrap();
        assert!(assemble_core_typed(&parent, &inputs, &options(), &mut b).is_err());
    }
    let parent = fixture();
    let good = bands();
    let boundary = vec![[30., 22.], [32., 22.], [32., 24.], [30., 24.]];
    let inputs = [
        Input {
            gold: 0,
            whites: &[1],
            band: &boundary,
            chain_len: 2,
        },
        Input {
            gold: 0,
            whites: &[1],
            band: &good[0],
            chain_len: 2,
        },
    ];
    let mut meter = Budget::default();
    let mut b =
        BorrowedAssemblyBudget::new(&mut meter, Instant::now() + Duration::from_secs(120), 0)
            .unwrap();
    let out = assemble_core_typed(&parent, &inputs, &options(), &mut b).unwrap();
    assert!(out.stages.is_empty() && out.groups.iter().all(|g| g.refused));
    assert_eq!(bytes(&out.draft).unwrap(), bytes(&parent).unwrap());
}

#[test]
fn independent_legacy_full_core_json_and_work_capture() {
    let mut rows = Vec::new();
    let doc = fixture();
    let bb = bands();
    for shared in [false, true] {
        let ins = [
            Input {
                gold: 0,
                whites: &[1],
                band: &bb[0],
                chain_len: 2,
            },
            Input {
                gold: 0,
                whites: if shared { &[1] } else { &[2] },
                band: &bb[1],
                chain_len: 2,
            },
        ];
        let mut parent = Budget::default();
        let mut budget =
            BorrowedAssemblyBudget::new(&mut parent, Instant::now() + Duration::from_secs(120), 0)
                .unwrap();
        let out = assemble_core(&doc, &ins, &options(), &mut budget).unwrap();
        rows.push(json!({"shared":shared,"draft":out.draft,"groups":out.groups,"pairs":out.pairs,"stages":out.stages,"edgeMap":out.edge_map,"faceMap":out.face_map,"deltaUsed":budget.delta_used,"retainedBytes":budget.retained_bytes,"phase":budget.phase}));
    }
    // 完整金字节始终验收；环境变量仅用于额外保存证据。
    let actual = serde_json::to_vec(&rows).unwrap();
    assert_eq!(actual.len(), 6726);
    assert_eq!(
        digest(&actual),
        "0cdf61c3fe80f5b70e60ebf24c07b0e7edf6caa46e72206fc1cb18363b168eed"
    );
    if let Some(path) = std::env::var_os("LEGACY_ASSEMBLY_GOLDEN") {
        std::fs::write(path, &actual).unwrap();
    }
}
