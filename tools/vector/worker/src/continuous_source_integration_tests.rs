use crate::{
    continuous_source as source,
    document::{self, Options},
};
fn encoded(im: image::RgbaImage) -> Vec<u8> {
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    bytes.into_inner()
}
fn png() -> Vec<u8> {
    let mut im = image::RgbaImage::from_pixel(31, 31, image::Rgba([230, 220, 190, 255]));
    for y in 0..31 {
        for x in 0..31 {
            if (x as f64 - 15.1).hypot(y as f64 - 15.3) < 8.7 {
                im.put_pixel(x, y, image::Rgba([182, 60, 45, 255]));
            }
        }
    }
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    bytes.into_inner()
}
#[test]
fn real_point_hole_and_double_hole_survive_new_source_and_micro_guards() {
    let mut im = image::RgbaImage::from_pixel(31, 31, image::Rgba([230, 220, 190, 255]));
    for y in 5..26 {
        for x in 5..26 {
            im.put_pixel(x, y, image::Rgba([182, 60, 45, 255]));
        }
    }
    im.put_pixel(2, 2, image::Rgba([182, 60, 45, 255]));
    for (x, y) in [(12, 12), (19, 18)] {
        im.put_pixel(x, y, image::Rgba([230, 220, 190, 255]));
    }
    let bytes = encoded(im);
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = source::create(&bytes, &options).unwrap();
    assert_eq!(d.faces.len(), 5);
    assert_eq!(
        d.flat_profile
            .as_ref()
            .unwrap()
            .continuous_source
            .as_ref()
            .unwrap()
            .ring_count,
        4
    );
    let protected = crate::micro_ring_guard::protected_micro_edges(&d, true).unwrap();
    assert!(protected.len() >= 3);
    let mut after = d.clone();
    crate::guarded_smoothing::optimize(&mut after, &options);
    document::validate(&after).unwrap();
    crate::trace::verify_source(&after, &bytes).unwrap();
    for id in protected {
        assert_eq!(
            serde_json::to_vec(&d.edges[id].fit).unwrap(),
            serde_json::to_vec(&after.edges[id].fit).unwrap()
        );
    }
}
#[test]
fn source5_rejects_tampered_source_profile_and_unknown_nested_fields() {
    let bytes = png();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = source::create(&bytes, &options).unwrap();
    let mut changed = d.clone();
    changed.edges[1].source_points[1].x = changed.edges[1].source_points[1].x.next_up();
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
    let mut changed = d.clone();
    changed.faces[1].rings[0][0].reverse = true;
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
    let mut changed = d.clone();
    changed.flat_profile.as_mut().unwrap().version = 4;
    assert!(document::validate(&changed).is_err());
    let mut v = serde_json::to_value(&d).unwrap();
    v["flatProfile"]["continuousSource"]["unknown"] = true.into();
    assert!(serde_json::from_value::<document::Document>(v).is_err());
    let mut changed_bytes = bytes.clone();
    changed_bytes.push(0);
    assert!(crate::trace::verify_source(&d, &changed_bytes).is_err());
}
#[test]
fn explicit_protection_transparency_and_nonflat2_do_not_silently_use_source5() {
    let bytes = png();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let mut protected = options.clone();
    protected.protected_regions.push(crate::Region {
        x: 8.,
        y: 8.,
        width: 3.,
        height: 3.,
    });
    assert!(
        source::create(&bytes, &protected)
            .unwrap_err()
            .contains("保护")
    );
    let mut im = image::load_from_memory(&bytes).unwrap().to_rgba8();
    im.put_pixel(15, 15, image::Rgba([182, 60, 45, 254]));
    assert!(
        source::create(&encoded(im), &options)
            .unwrap_err()
            .contains("不透明")
    );
    let (old, reason) = crate::trace::trace_continuous_logo(&bytes, &options, &[], 4).unwrap();
    assert!(reason.is_some());
    assert!(
        old.flat_profile
            .as_ref()
            .unwrap()
            .continuous_source
            .is_none()
    );
    let old = crate::trace::trace_flat_logo(&bytes, &options, &[], 2).unwrap();
    assert!(
        old.flat_profile
            .as_ref()
            .unwrap()
            .continuous_source
            .is_none()
    );
}
#[test]
fn explicit_new_capability_runs_original_fit_without_legacy_corner_recovery() {
    let bytes = png();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let (d, reason) = crate::trace::trace_continuous_logo(&bytes, &options, &[], 2).unwrap();
    assert!(reason.is_none());
    assert_eq!(d.flat_profile.as_ref().unwrap().version, 5);
    assert!(d.flat_profile.as_ref().unwrap().corner_authority.is_none());
    assert!(
        d.edges
            .iter()
            .flat_map(|e| &e.fit.segments)
            .any(|s| matches!(s, crate::Segment::Cubic { .. }))
    );
    document::validate(&d).unwrap();
    crate::trace::verify_source(&d, &bytes).unwrap();
}
#[test]
fn same_quantized_background_texture_does_not_require_physical_purity() {
    let bytes = png();
    let mut im = image::load_from_memory(&bytes).unwrap().to_rgba8();
    for y in 0..31 {
        for x in 0..31 {
            if x == 0 || y == 0 || x == 30 || y == 30 {
                im.put_pixel(x, y, image::Rgba([245, 230, 200, 255]));
            }
        }
    }
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let b = encoded(im);
    let d = source::create(&b, &options).unwrap();
    assert_eq!(d.flat_profile.as_ref().unwrap().version, 5);
    crate::trace::verify_source(&d, &b).unwrap();
}
fn scaled_fit(d: &document::Document, scale: f64) -> document::Document {
    let mut n = d.clone();
    n.generation += 1;
    let e = &mut n.edges[1];
    let mut p = e.source_points.clone();
    let last = p.len() - 1;
    for q in &mut p[1..last] {
        q.x = 15.1 + (q.x - 15.1) * scale;
        q.y = 15.3 + (q.y - 15.3) * scale;
    }
    e.fit.segments = p
        .iter()
        .skip(1)
        .map(|&to| crate::Segment::Line { to })
        .collect();
    let (m, p, s, c) = crate::measure(&e.source_points, &e.fit.segments, 0.5).unwrap();
    e.fit.max_error = m;
    e.fit.p95_error = p;
    e.fit.sampling_step = s;
    e.fit.convergence_delta = c;
    e.fit.tolerance = 0.5;
    n
}
#[test]
fn verified_local_area_counter_must_be_rejected_atomically_but_small_change_allowed() {
    let bytes = png();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let base = source::create(&bytes, &options).unwrap();
    let before = serde_json::to_vec(&base).unwrap();
    let bad = scaled_fit(&base, 0.96);
    document::validate(&bad).unwrap();
    crate::trace::verify_source(&bad, &bytes).unwrap();
    let a = crate::micro_ring_guard::ring_area20(&base, &base.faces[1].rings[0]).unwrap();
    let b = crate::micro_ring_guard::ring_area20(&bad, &bad.faces[1].rings[0]).unwrap();
    assert!(!crate::ring_area_rollback::proven_band(a, b).unwrap());
    assert!(
        source::finish_local(&base, bad, &options).is_err(),
        "原Doc门允许的>5%局部面积变化仍须额外拒绝"
    );
    assert_eq!(serde_json::to_vec(&base).unwrap(), before);
    let good = scaled_fit(&base, 0.99);
    document::validate(&good).unwrap();
    let out = source::finish_local(&base, good, &options).unwrap();
    assert_eq!(out.generation, 1);
    crate::trace::verify_source(&out, &bytes).unwrap();
}
#[test]
fn verify_api_rejects_source5_version_disguise_and_all_legacy_certificate_kinds() {
    let bytes = png();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = source::create(&bytes, &options).unwrap();
    for kind in 0..10 {
        let mut n = d.clone();
        let p = n.flat_profile.as_mut().unwrap();
        match kind {
            0 => p.version = 4,
            1 => p.source_measurement = Some(crate::guarded_source::SourceMeasurement::new(&[])),
            2 => {
                p.corner_authority = Some(crate::corner_source::CornerAuthority {
                    version: 1,
                    protected_regions: vec![],
                    reports: vec![],
                    local_reports: vec![],
                    edges: vec![],
                })
            }
            3 => {
                p.pin_roundoff = Some(crate::flat_logo::PinRoundoff {
                    rejected_max: 1.0000000000001,
                    accepted_max: 1.,
                    corrected_points: 1,
                    max_correction: 1e-12,
                })
            }
            4 => p.source_repairs.push(crate::flat_logo::SourceRepair {
                edge: 1,
                original_points: n.edges[1].source_points.clone(),
                max_shift: 0.,
            }),
            5 => p.max_pin_shift = 0.25,
            6 => p.pinned_samples = 1,
            7 => p.colors = 4,
            8 => p.continuous_source = None,
            _ => p.version = 3,
        }
        assert!(
            crate::trace::verify_source(&n, &bytes).is_err(),
            "legacy/mixed kind {kind}"
        );
    }
}
#[test]
fn real_png_source5_passes_document_export_replay_and_local_refit_without_old_authority() {
    let bytes = png();
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = source::create(&bytes, &options).unwrap();
    assert_eq!(d.flat_profile.as_ref().unwrap().version, 5);
    assert!(
        d.flat_profile
            .as_ref()
            .unwrap()
            .source_measurement
            .is_none()
    );
    assert!(
        d.flat_profile
            .as_ref()
            .unwrap()
            .continuity_authority
            .is_none()
    );
    document::validate(&d).unwrap();
    document::export_svg(&d).unwrap();
    crate::trace::verify_source(&d, &bytes).unwrap();
    let decoded: document::Document =
        serde_json::from_slice(&serde_json::to_vec(&d).unwrap()).unwrap();
    crate::trace::verify_source(&decoded, &bytes).unwrap();
    let local = document::refit_local(&decoded, &[1], &options).unwrap();
    crate::trace::verify_source(&local, &bytes).unwrap();
    document::export_svg(&local).unwrap();
}

#[test]
fn local_keeps_real_micro_fit_bits_and_failure_does_not_mutate_source() {
    let mut im = image::RgbaImage::from_pixel(31, 31, image::Rgba([230, 220, 190, 255]));
    for y in 6..24 {
        for x in 6..24 {
            im.put_pixel(x, y, image::Rgba([182, 60, 45, 255]));
        }
    }
    im.put_pixel(2, 2, image::Rgba([182, 60, 45, 255]));
    let bytes = encoded(im);
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = source::create(&bytes, &options).unwrap();
    let frozen = serde_json::to_vec(&d).unwrap();
    let micro = crate::micro_ring_guard::protected_micro_edges(&d, true).unwrap();
    assert!(!micro.is_empty());
    let mut n = d.clone();
    n.generation += 1;
    let e = *micro.iter().next().unwrap();
    // 即使几何完全相同，已有微Fit的原记录也必须逐位保留。
    n.edges[e].fit.max_error = n.edges[e].fit.max_error.next_up();
    assert!(
        source::finish_local(&d, n, &options)
            .unwrap_err()
            .contains("微环")
    );
    assert_eq!(serde_json::to_vec(&d).unwrap(), frozen);
    let mut n = d.clone();
    n.generation += 1;
    n.edges[1].source_points[1].x = n.edges[1].source_points[1].x.next_up();
    assert!(source::finish_local(&d, n, &options).is_err());
    assert_eq!(serde_json::to_vec(&d).unwrap(), frozen);
    let mut n = d.clone();
    n.generation += 1;
    let out = source::finish_local(&d, n, &options).unwrap();
    for i in micro {
        assert_eq!(
            serde_json::to_vec(&out.edges[i].fit).unwrap(),
            serde_json::to_vec(&d.edges[i].fit).unwrap()
        );
    }
    crate::trace::verify_source(&out, &bytes).unwrap();
}

#[test]
fn source5_local_tolerance_change_fits_main_but_preserves_one_pixel_hole() {
    let bytes = png();
    let mut im = image::load_from_memory(&bytes).unwrap().to_rgba8();
    im.put_pixel(15, 15, image::Rgba([230, 220, 190, 255]));
    let bytes = encoded(im);
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let (base, reason) = crate::trace::trace_continuous_logo(&bytes, &options, &[], 2).unwrap();
    assert!(reason.is_none());
    assert_eq!(base.faces.len(), 3);
    let frozen = serde_json::to_vec(&base).unwrap();
    let micro = crate::micro_ring_guard::protected_micro_edges(&base, true).unwrap();
    assert_eq!(micro.len(), 1);
    assert!(micro.contains(&2));
    let smaller = Options {
        tolerance: 0.25,
        ..options
    };
    let out = document::refit_local(&base, &[1], &smaller)
        .expect("局部主轮廓可改容差，原1px孔Fit逐位保留");
    assert_eq!(out.edges[1].fit.tolerance, 0.25);
    assert_eq!(
        serde_json::to_vec(&out.edges[2].fit).unwrap(),
        serde_json::to_vec(&base.edges[2].fit).unwrap()
    );
    assert_eq!(serde_json::to_vec(&base).unwrap(), frozen);
    for (a, b) in base.edges.iter().zip(&out.edges) {
        assert_eq!(a.source_points, b.source_points);
    }
    document::validate(&out).unwrap();
    document::export_svg(&out).unwrap();
    crate::trace::verify_source(&out, &bytes).unwrap();
}
