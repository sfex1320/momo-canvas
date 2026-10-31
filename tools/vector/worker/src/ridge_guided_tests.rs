use crate::ridge_guided_source::{GuidePoint, Protection, decisions};
use crate::{Point, continuous_source as c};
fn work() -> c::Work {
    c::Work {
        used: 0,
        limit: 64_000_000,
    }
}
fn field() -> Vec<f64> {
    let mut f = vec![0.; 49];
    f[3 * 7 + 3] = 0.9;
    f[4 * 7 + 4] = 0.9;
    f
}
fn guide() -> (Vec<GuidePoint>, Vec<[usize; 2]>) {
    let n = [-0.5_f64.sqrt(), 0.5_f64.sqrt()];
    (
        vec![
            GuidePoint {
                id: 41,
                point: Point { x: 2.9, y: 3.1 },
                normal: n,
            },
            GuidePoint {
                id: 43,
                point: Point { x: 3.4, y: 3.6 },
                normal: n,
            },
            GuidePoint {
                id: 45,
                point: Point { x: 3.9, y: 4.1 },
                normal: n,
            },
        ],
        vec![[0, 1], [1, 2]],
    )
}
#[test]
fn source6_only_canonical_saddle_pairing() {
    let f = field();
    let candidates = c::saddle_candidates(&f, 7, 7, &mut work()).unwrap();
    assert_eq!(candidates, vec![([3, 3], false)]);
    let (p, e) = guide();
    let d = decisions(&f, 7, 7, &candidates, &p, &e, &[], true, &mut work()).unwrap();
    assert_eq!(d.len(), 1);
    assert!(d[0].guided_high);
    let base = c::extract(&f, 7, 7).unwrap();
    let override_ = std::collections::BTreeMap::from([((3, 3), true)]);
    let after = c::extract_with_pairing(&f, 7, 7, &mut work(), Some(&override_)).unwrap();
    assert_eq!(base.loops.len(), 2);
    assert_eq!(after.loops.len(), 1);
    assert_eq!(base.pixel_class_sha256, after.pixel_class_sha256);
}
#[test]
fn source6_protection_forces_original_pairing() {
    let f = field();
    let (p, e) = guide();
    let d = decisions(
        &f,
        7,
        7,
        &[([3, 3], false)],
        &p,
        &e,
        &[Protection {
            x: 3.5,
            y: 3.5,
            width: 1.,
            height: 1.,
        }],
        true,
        &mut work(),
    )
    .unwrap();
    assert_eq!(d[0].reason, "PROTECTED");
    assert!(!d[0].guided_high);
}
#[test]
fn source6_bright_low_does_not_complement_field() {
    let mut f = vec![0.; 49];
    f[3 * 7 + 4] = 0.9;
    f[4 * 7 + 3] = 0.9;
    f[3 * 7 + 3] = 0.2;
    f[4 * 7 + 4] = 0.2;
    let before = f.iter().map(|v: &f64| v.to_bits()).collect::<Vec<_>>();
    let (p, e) = guide();
    let d = decisions(&f, 7, 7, &[([3, 3], true)], &p, &e, &[], false, &mut work()).unwrap();
    assert!(!d[0].guided_high);
    assert_eq!(
        before,
        f.iter().map(|v: &f64| v.to_bits()).collect::<Vec<_>>()
    );
}
#[test]
fn source6_branch_and_corner_stay_baseline() {
    let f = field();
    let (mut p, mut e) = guide();
    p.push(GuidePoint {
        id: 99,
        point: Point { x: 3.8, y: 3.3 },
        normal: p[0].normal,
    });
    e.push([1, 3]);
    let d = decisions(&f, 7, 7, &[([3, 3], false)], &p, &e, &[], true, &mut work()).unwrap();
    assert!(!d[0].guided_high);
    let n = [-0.5_f64.sqrt(), 0.5_f64.sqrt()];
    let p = vec![
        GuidePoint {
            id: 0,
            point: Point { x: 3., y: 3. },
            normal: n,
        },
        GuidePoint {
            id: 1,
            point: Point { x: 4., y: 4. },
            normal: n,
        },
    ];
    let d = decisions(
        &f,
        7,
        7,
        &[([3, 3], false)],
        &p,
        &[[0, 1]],
        &[],
        true,
        &mut work(),
    )
    .unwrap();
    assert_eq!(d[0].reason, "POINT_TOUCH");
    assert!(!d[0].guided_high);
}
#[test]
fn source6_no_guide_golden_and_true_dot_hole_unchanged() {
    let mut f = vec![0.; 17 * 17];
    for y in 2..15 {
        for x in 2..15 {
            f[y * 17 + x] = 1.;
        }
    }
    f[8 * 17 + 8] = 0.;
    f[0 * 17 + 0] = 0.;
    let base = c::extract(&f, 17, 17).unwrap();
    let after = c::extract_with_pairing(&f, 17, 17, &mut work(), None).unwrap();
    assert_eq!(base.loops, after.loops);
    assert_eq!(base.parents, after.parents);
    assert_eq!(base.pixel_class_sha256, after.pixel_class_sha256);
}
#[test]
fn source6_budget_atomic_and_unknown_marker_refused() {
    let f = field();
    let (p, e) = guide();
    let mut w = c::Work { used: 0, limit: 0 };
    assert!(decisions(&f, 7, 7, &[([3, 3], false)], &p, &e, &[], true, &mut w).is_err());
    let mut value = serde_json::to_value(crate::flat_logo::FlatProfile::new(2).unwrap()).unwrap();
    value["version"] = 6.into();
    assert!(value.get("ridgeGuidedSource").is_none());
    let p: crate::flat_logo::FlatProfile = serde_json::from_value(value).unwrap();
    let d = crate::document::Document {
        schema_version: 1,
        source_hash: None,
        coordinate_version: 1,
        flat_profile: Some(p),
        fallback_edges: vec![],
        source_boundary_fallback: None,
        width: 7,
        height: 7,
        generation: 0,
        edges: vec![],
        faces: vec![],
    };
    assert!(crate::flat_logo::validate_profile(&d, d.flat_profile.as_ref().unwrap()).is_err());
    let mut im = image::RgbaImage::from_pixel(17, 17, image::Rgba([240, 220, 180, 255]));
    for y in 4..13 {
        for x in 4..13 {
            im.put_pixel(x, y, image::Rgba([180, 50, 30, 255]));
        }
    }
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    let options = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::ridge_guided_source::create(bytes.get_ref(), &options)
        .map_err(|_| "source6 create")
        .unwrap();
    crate::ridge_guided_source::verify_source(&doc, bytes.get_ref()).unwrap();
    let mut tampered = doc.clone();
    tampered
        .flat_profile
        .as_mut()
        .unwrap()
        .ridge_guided_source
        .as_mut()
        .unwrap()
        .candidate_count += 1;
    assert!(crate::ridge_guided_source::verify_source(&tampered, bytes.get_ref()).is_err());
    let before = serde_json::to_vec(&doc.flat_profile).unwrap();
    let next = crate::document::refit_local(&doc, &[1], &options).unwrap();
    assert_eq!(before, serde_json::to_vec(&next.flat_profile).unwrap());
}

fn fixture6() -> (crate::document::Document, Vec<u8>, crate::document::Options) {
    let mut im = image::RgbaImage::from_pixel(17, 17, image::Rgba([240, 220, 180, 255]));
    for y in 4..13 {
        for x in 4..13 {
            im.put_pixel(x, y, image::Rgba([180, 50, 30, 255]));
        }
    }
    let mut b = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut b, image::ImageFormat::Png)
        .unwrap();
    let o = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = crate::ridge_guided_source::create(b.get_ref(), &o)
        .map_err(|_| "fixture6 create")
        .unwrap();
    (d, b.into_inner(), o)
}
fn fit_bits(f: &crate::Fit) -> Vec<u64> {
    let mut v = vec![
        f.start.x.to_bits(),
        f.start.y.to_bits(),
        f.max_error.to_bits(),
        f.p95_error.to_bits(),
        f.sampling_step.to_bits(),
        f.convergence_delta.to_bits(),
        f.tolerance.to_bits(),
    ];
    for s in &f.segments {
        match s {
            crate::Segment::Line { to } => v.extend([0, to.x.to_bits(), to.y.to_bits()]),
            crate::Segment::Cubic {
                control1: a,
                control2: b,
                to: c,
            } => v.extend([
                1,
                a.x.to_bits(),
                a.y.to_bits(),
                b.x.to_bits(),
                b.y.to_bits(),
                c.x.to_bits(),
                c.y.to_bits(),
            ]),
        }
    }
    v
}
#[test]
fn source6_repair_protection_three_entry_validation() {
    let (d, bytes, o) = fixture6();
    for r in [
        crate::Region {
            x: -1.,
            y: 0.,
            width: 1.,
            height: 1.,
        },
        crate::Region {
            x: 0.,
            y: 0.,
            width: 0.,
            height: 1.,
        },
        crate::Region {
            x: 16.,
            y: 0.,
            width: 2.,
            height: 1.,
        },
        crate::Region {
            x: 0.,
            y: 0.,
            width: 1.,
            height: f64::NAN,
        },
    ] {
        let mut bad = o.clone();
        bad.protected_regions = vec![r];
        assert!(crate::ridge_guided_source::create(&bytes, &bad).is_err());
        assert!(crate::document::refit_local(&d, &[1], &bad).is_err());
        let mut m = d.clone();
        m.flat_profile
            .as_mut()
            .unwrap()
            .ridge_guided_source
            .as_mut()
            .unwrap()
            .protected_regions = vec![Protection {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        }];
        assert!(crate::document::validate(&m).is_err());
        assert!(
            decisions(
                &field(),
                7,
                7,
                &[([3, 3], false)],
                &guide().0,
                &guide().1,
                &[Protection {
                    x: r.x,
                    y: r.y,
                    width: r.width,
                    height: r.height
                }],
                true,
                &mut work()
            )
            .is_err()
        );
    }
}
#[test]
fn source6_repair_rejects_old_pixel_grid_marker() {
    let (mut d, b, _) = fixture6();
    d.source_boundary_fallback = Some("pixel-label-grid-v1".into());
    assert!(crate::document::validate(&d).is_err());
    assert!(crate::ridge_guided_source::verify_source(&d, &b).is_err());
}
#[test]
fn source6_repair_area_rollback_keeps_all_fit_bits_and_identity() {
    let (d, _, o) = fixture6();
    let next = crate::document::refit_local(&d, &[1], &o).unwrap();
    assert_eq!(next.generation, d.generation + 1);
    for (a, b) in d.edges.iter().zip(&next.edges) {
        assert_eq!(fit_bits(&a.fit), fit_bits(&b.fit));
    }
    let mut restored = next.clone();
    restored.generation = d.generation;
    assert_eq!(
        serde_json::to_vec(&restored).unwrap(),
        serde_json::to_vec(&d).unwrap()
    );
}
#[test]
fn source6_repair_legal_fit_edit_kept_but_identity_cancel_fatal() {
    let (d, _, o) = fixture6();
    let mut n = d.clone();
    n.generation += 1;
    let edge = &mut n.edges[1];
    let mut from = edge.fit.start;
    let mut done = false;
    for i in 0..edge.fit.segments.len() {
        if let crate::Segment::Line { to } = edge.fit.segments[i] {
            if from != to {
                let middle = Point {
                    x: (from.x + to.x) * 0.5,
                    y: (from.y + to.y) * 0.5,
                };
                edge.fit
                    .segments
                    .insert(i, crate::Segment::Line { to: middle });
                done = true;
                break;
            }
            from = to;
        } else {
            break;
        }
    }
    assert!(done);
    let expected = fit_bits(&n.edges[1].fit);
    let kept = crate::ridge_guided_source::finish_local(&d, n.clone(), &o).unwrap();
    assert_eq!(expected, fit_bits(&kept.edges[1].fit));
    assert_ne!(expected, fit_bits(&d.edges[1].fit));
    let mut bad = n;
    bad.edges[1].source_points[0].x += 0.01;
    assert!(crate::ridge_guided_source::finish_local(&d, bad, &o).is_err());
    let scope = crate::optional_budget::Scope::new(std::time::Duration::from_secs(1));
    crate::optional_budget::expire_now_for_test();
    assert!(crate::ridge_guided_source::finish_local(&d, kept, &o).is_err());
    drop(scope);
}
#[test]
fn source6_repair_mature_extra_is_typed_not_blanket() {
    let (d, _, _) = fixture6();
    assert!(crate::guarded_smoothing::mature_extra_eligible(&d).unwrap());
    for version in 1..=5 {
        let mut x = d.clone();
        let p = x.flat_profile.as_mut().unwrap();
        p.version = version;
        p.ridge_guided_source = None;
        assert_eq!(
            crate::guarded_smoothing::mature_extra_eligible(&x).unwrap(),
            version == 5
        );
    }
    let mut x = d;
    x.source_boundary_fallback = Some("pixel-label-grid-v1".into());
    assert!(crate::guarded_smoothing::mature_extra_eligible(&x).is_err());
}

#[test]
fn source6_v2_complete_root3_canonical_each_new_field_and_unsupported() {
    use crate::native_ridge::{self as n, certified_cell as r};
    let i = r::Input {
        gx: [[1., 2., -6.]; 3],
        gy: [[0.; 3]; 3],
        center: [8, 8],
        normal: [1., 0.],
    };
    let mut rw = r::Work::new(2_000_000, Box::new(|| false)).unwrap();
    let mut proof = r::certified_root(&i, &mut rw).unwrap();
    assert!(proof.supported);
    assert_eq!(proof.version, 3);
    proof.unique_piecewise.as_mut().unwrap().root_free.vertex = Some(r::VertexCertificate {
        position: "-1/2".into(),
        value: "1".into(),
        kind: "minimum",
    });
    let batch = n::Batch {
        version: n::VERSION,
        raw: vec![n::RawPoint {
            id: 0,
            cell: [8, 8],
            point: None,
            normal: [1., 0.],
            strength: 1.,
            taylor: [0., 0.],
            root: Some(proof),
        }],
        windows: vec![],
        guide_edges: vec![],
        stats: n::Stats::default(),
    };
    let hash = crate::ridge_guided_source::guide_hash(&batch, &mut work()).unwrap();
    for k in 0..14 {
        let mut b = batch.clone();
        let p = b.raw[0].root.as_mut().unwrap();
        match k {
            0 => p.version += 1,
            1 => p.recipe = "bad-root-recipe",
            2 => p.unique_piecewise = None,
            _ => {
                let u = p.unique_piecewise.as_mut().unwrap();
                match k {
                    3 => u.root_bearing_half *= -1,
                    4 => u.root_free_half *= -1,
                    5 => u.junction_value.push('1'),
                    6 => u.root_free.interval[0] = 0,
                    7 => u.root_free.expected_sign *= -1,
                    8 => u.root_free.endpoint_values[0].push('1'),
                    9 => u.root_free.vertex = None,
                    10 => u.root_free.vertex.as_mut().unwrap().position.push('1'),
                    11 => u.root_free.vertex.as_mut().unwrap().value.push('1'),
                    12 => u.root_free.vertex.as_mut().unwrap().kind = "maximum",
                    13 => u.bearing_slope_endpoints[0].push('1'),
                    _ => unreachable!(),
                }
            }
        }
        assert_ne!(
            hash,
            crate::ridge_guided_source::guide_hash(&b, &mut work()).unwrap(),
            "new field {k} must be bound"
        );
    }
    let mut b = batch;
    b.raw[0].root.as_mut().unwrap().supported = false;
    let before = crate::ridge_guided_source::guide_hash(&b, &mut work()).unwrap();
    b.raw[0].root.as_mut().unwrap().coefficients[0][0].push('1');
    assert_ne!(
        before,
        crate::ridge_guided_source::guide_hash(&b, &mut work()).unwrap()
    );
}
#[test]
fn source6_v2_marker_identity_rejects_research_v1() {
    let (d, b, _) = fixture6();
    let m = d
        .flat_profile
        .as_ref()
        .unwrap()
        .ridge_guided_source
        .as_ref()
        .unwrap();
    assert_eq!(m.version, 2);
    assert_eq!(m.recipe, "native-two-material-ridge-guided-ms-v2");
    let mut old = d;
    old.flat_profile
        .as_mut()
        .unwrap()
        .ridge_guided_source
        .as_mut()
        .unwrap()
        .version = 1;
    assert!(crate::ridge_guided_source::verify_source(&old, &b).is_err());
}
