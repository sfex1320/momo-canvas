use super::*;
#[test]
fn schneider_reduces_analytic_circle_with_exact_seam_and_source_gate() {
    let mut p = (0..400)
        .map(|i| {
            let a = i as f64 / 400. * std::f64::consts::TAU;
            Point {
                x: 64. + 40. * a.cos(),
                y: 64. + 40. * a.sin(),
            }
        })
        .collect::<Vec<_>>();
    p.push(p[0]);
    let f = crate::adapter::candidate(&p, 0.5, &[]).expect("成熟候选必须能减少解析圆节点");
    assert!(f.segments.len() < 40);
    assert_eq!(f.start, p[0]);
    assert_eq!(
        match f.segments.last().unwrap() {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        },
        p[0]
    );
    let m = crate::measure(&p, &f.segments, 0.5).unwrap();
    assert!(m.0 <= 0.5);
}

fn point(x: f64, y: f64) -> Point {
    Point { x, y }
}
#[test]
fn schneider_linear_blocks_overlap_without_dropping_a_boundary_link() {
    let p = (0..401).map(|i| point(i as f64, 7.)).collect::<Vec<_>>();
    let f = crate::adapter::candidate(&p, 0.5, &[]).unwrap();
    assert!(f.segments.len() <= 8);
    assert_eq!(f.start, p[0]);
    assert_eq!(
        match f.segments.last().unwrap() {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        },
        p[400]
    );
    let m = crate::measure(&p, &f.segments, 0.5).unwrap();
    assert!(m.0 <= 0.5);
    assert_eq!(m.0.to_bits(), f.max_error.to_bits());
}
#[test]
fn schneider_exact_sharp_tip_and_user_pins_are_not_smoothed_away() {
    let mut p = (0..100)
        .map(|i| point(10. + i as f64 * 0.2, 10. + i as f64 * 0.2))
        .collect::<Vec<_>>();
    p.extend((0..100).map(|i| point(30. + i as f64 * 0.2, 30. - i as f64 * 0.2)));
    let tip = p[100];
    let f = crate::adapter::candidate(&p, 0.5, &[100, 25, 25]).unwrap();
    assert!(f.segments.len() < p.len() / 2);
    let ends = std::iter::once(f.start)
        .chain(f.segments.iter().map(|s| match s {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        }))
        .collect::<Vec<_>>();
    assert!(ends.contains(&tip) && ends.contains(&p[25]));
    assert!(crate::measure(&p, &f.segments, 0.5).unwrap().0 <= 0.5);
}
#[test]
fn schneider_invalid_nan_duplicate_and_hard_index_inputs_refuse_atomically() {
    for p in [
        vec![],
        vec![point(0., 0.)],
        vec![point(0., 0.), point(f64::NAN, 1.)],
        vec![point(3., 4.); 3],
    ] {
        assert!(crate::adapter::candidate(&p, 0.5, &[]).is_err());
    }
    let p = vec![point(0., 0.), point(2., 0.)];
    let bytes = serde_json::to_vec(&p).unwrap();
    assert!(crate::adapter::candidate(&p, 0.5, &[usize::MAX]).is_err());
    assert!(crate::adapter::candidate(&p, f64::INFINITY, &[]).is_err());
    assert_eq!(serde_json::to_vec(&p).unwrap(), bytes);
    let too_many = vec![point(f64::NAN, 0.); 100_001];
    assert!(crate::adapter::candidate(&too_many, 0.5, &[]).is_err());
}
#[test]
fn schneider_expired_scope_is_not_a_geometric_rejection() {
    let p = (0..100).map(|i| point(i as f64, 0.)).collect::<Vec<_>>();
    let _s = crate::optional_budget::Scope::new(Duration::ZERO);
    let err = crate::adapter::candidate(&p, 0.5, &[]).unwrap_err();
    assert!(err.contains("预算"));
    assert!(!geometric_rejection(&err));
}
#[test]
fn schneider_source_five_full_png_replay_and_micro_hole_fits_stay_unchanged() {
    let mut im = image::RgbaImage::from_pixel(65, 65, image::Rgba([250, 250, 250, 255]));
    for y in 8..57 {
        for x in 8..57 {
            im.put_pixel(x, y, image::Rgba([210, 150, 60, 255]));
        }
    }
    im.put_pixel(32, 32, image::Rgba([250, 250, 250, 255]));
    let mut encoded = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut encoded, image::ImageFormat::Png)
        .unwrap();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let mut doc = crate::continuous_source::create(encoded.get_ref(), &options).unwrap();
    let before = doc.clone();
    let protected = crate::micro_ring_guard::protected_micro_edges(&doc, true).unwrap();
    assert!(!protected.is_empty());
    attempt(&mut doc, &options, Duration::from_secs(30)).unwrap();
    for id in protected {
        assert_eq!(
            serde_json::to_vec(&doc.edges[id].fit).unwrap(),
            serde_json::to_vec(&before.edges[id].fit).unwrap()
        );
    }
    let mut a = serde_json::to_value(&doc).unwrap();
    let mut b = serde_json::to_value(&before).unwrap();
    for v in [&mut a, &mut b] {
        for e in v["edges"].as_array_mut().unwrap() {
            e.as_object_mut().unwrap().remove("fit");
        }
    }
    assert_eq!(a, b);
    document::validate(&doc).unwrap();
    crate::trace::verify_source(&doc, encoded.get_ref()).unwrap();
    assert!(
        crate::ring_area_rollback::changed_ring_witnesses(&before, &doc)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn schneider_static_kernel_work_is_charged_before_fitting_and_bad_lengths_do_not_visit() {
    let p = (0..64).map(|i| point(i as f64, 0.)).collect::<Vec<_>>();
    let dirs = vec![Some(point(1., 0.)); 64];
    let mut used = 0usize;
    let r = crate::adapter::fit_segments(&p, &[0, 63], &dirs, &dirs, 0.1, &mut |n| {
        used = used.checked_add(n).unwrap();
        if used > 200 {
            Err("test bounded work".into())
        } else {
            Ok(())
        }
    });
    assert!(r.is_err());
    assert_eq!(used, 64 * 3 + 2 + 1 + 25 * 64 * 64);
    let mut charged = false;
    assert!(
        crate::adapter::fit_segments(&p, &[0, 63], &[], &dirs, 0.1, &mut |_| {
            charged = true;
            Ok(())
        })
        .is_err()
    );
    assert!(!charged);
}
#[test]
fn schneider_candidate_does_not_authorize_a_crossing_or_change_original_source() {
    let p = vec![
        point(10., 10.),
        point(40., 40.),
        point(10., 40.),
        point(40., 10.),
        point(10., 10.),
    ];
    let f = crate::adapter::candidate(&p, 0.5, &[0, 1, 2, 3, 4]).unwrap();
    let d = Document {
        schema_version: 1,
        source_hash: None,
        coordinate_version: 1,
        width: 64,
        height: 64,
        generation: 0,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        edges: vec![crate::document::SharedEdge {
            id: 0,
            left: None,
            right: None,
            start_node: 0,
            end_node: 0,
            closed: true,
            source_points: p.clone(),
            fit: f,
        }],
        faces: vec![],
    };
    let err = crate::topology::fit_problem_with_curve_proof(&d).expect_err("原严格交叉门必须拒绝");
    assert_eq!(err.layer, crate::topology::TopologyLayer::Fitted);
    assert_eq!(d.edges[0].source_points, p);
}
