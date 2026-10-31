use super::*;
#[test]
fn same_ink_remote_appearance_must_use_unique_label_domain() {
    let (w, h) = (64, 32);
    let mut image = Rgba {
        width: w,
        height: h,
        data: vec![0.; w * h * 4],
    };
    let mut c = vec![0u16; w * h];
    for y in 0..h {
        for x in 0..w {
            let ink = u16::from(y >= 16);
            c[y * w + x] = ink;
            let rgb = match (x < 32, ink) {
                (true, 0) => [0.9, 0.9, 0.9],
                (true, _) => [0.8, 0.5, 0.1],
                (false, 0) => [0.4, 0.4, 0.4],
                _ => [0.95, 0.95, 0.95],
            };
            for j in 0..3 {
                image.data[(y * w + x) * 4 + j] = rgb[j];
            }
            image.data[(y * w + x) * 4 + 3] = 1.;
        }
    }
    let corners = [([15, 15], [0, 1]), ([47, 15], [0, 1])];
    let old = calibrate(&image, &c, &[[15, 15], [47, 15]], 2);
    let sep = |a: &Calibration, b: &Calibration| {
        (0..3)
            .map(|i| (a.lo[i] - b.hi[i]).max(b.lo[i] - a.hi[i]).max(0.).powi(2))
            .sum::<f64>()
            .sqrt()
    };
    assert_eq!(sep(&old[0], &old[1]), 0., "合成旧全图盒必须真实重叠");
    let local = local_calibration::contexts(&image, &c, &corners, 2, 2).unwrap();
    assert_eq!(
        local.calibrations.len(),
        4,
        "远隔对象应按两个独立域给同ink各留原RGB证据，不能共用全图盒"
    );
    assert_eq!(
        local
            .calibrations
            .iter()
            .map(|c| c.domain)
            .collect::<Vec<_>>(),
        vec![
            Some([0, 0, 32, 32]),
            Some([0, 0, 32, 32]),
            Some([32, 0, 32, 32]),
            Some([32, 0, 32, 32])
        ]
    );
    for refs in &local.patch_calibrations {
        let refs = refs.unwrap();
        assert!(sep(&local.calibrations[refs[0]], &local.calibrations[refs[1]]) > 0.05);
    }
    let mut changed = image.clone();
    for p in changed.data.chunks_exact_mut(4) {
        p[0] = 0.1;
        p[1] = 0.2;
        p[2] = 0.3;
    }
    let changed = local_calibration::contexts(&changed, &c, &corners, 2, 2).unwrap();
    assert_eq!(
        local
            .calibrations
            .iter()
            .map(|c| c.domain)
            .collect::<Vec<_>>(),
        changed
            .calibrations
            .iter()
            .map(|c| c.domain)
            .collect::<Vec<_>>(),
        "域不能因RGB是否可分而改变"
    );
    assert!(local_calibration::contexts(&image, &c, &[([usize::MAX, 15], [0, 1])], 2, 2).is_err());
    let cancelled = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(local_calibration::contexts(&image, &c, &corners, 2, 2).is_err());
    drop(cancelled);
}
#[test]
fn new_canonical_cap_covers_more_than_128_without_lowering_ink_gate() {
    let (w, h) = (24, 24);
    let c = (0..h)
        .flat_map(|y| (0..w).map(move |x| ((x + y) % 2) as u16))
        .collect::<Vec<_>>();
    assert_eq!(
        candidate_windows(&c, w, h).len(),
        400,
        "不应只返回旧前128窗口"
    );
    assert_eq!(
        candidate_set(&c, w, h, 128).0.len(),
        128,
        "v1必须保留旧前128"
    );
    let (w, h) = (32, 32);
    let c = (0..h)
        .flat_map(|y| (0..w).map(move |x| ((x + y) % 2) as u16))
        .collect::<Vec<_>>();
    let (windows, total) = candidate_set(&c, w, h, 512);
    assert_eq!(windows.len(), 512);
    assert_eq!(total, 784, ">512不截断总统计");
}
#[test]
fn local_authority_domain_tampering_and_legacy_v1_replay() {
    let bytes = encoded_band();
    let doc = crate::trace::trace_flat_logo(&bytes, &options(), &[], 2).unwrap();
    let a = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    assert_eq!(a.version, 2);
    assert_eq!(a.candidate_count, Some(a.patches.len()));
    for changed in [0, 1, 2, 3] {
        let mut d = doc.clone();
        let a = d
            .flat_profile
            .as_mut()
            .unwrap()
            .continuity_authority
            .as_mut()
            .unwrap();
        match changed {
            0 => a.calibrations[0].domain = Some([0, 0, usize::MAX, 64]),
            1 => a.calibrations[0].domain = Some([1, 0, 63, 64]),
            2 => a.candidate_count = Some(a.patches.len() + 1),
            _ => {
                a.version = 1;
                a.condition = CONDITION.into();
                a.candidate_count = None;
            }
        }
        assert!(
            crate::trace::verify_source(&d, &bytes).is_err(),
            "域/版本/统计篡改应拒绝"
        );
    }
    let mut deleted = doc.clone();
    let a = deleted
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap();
    let unknown = a.patches.iter().position(|p| p.selected.is_none()).unwrap();
    a.patches.remove(unknown);
    assert!(crate::trace::verify_source(&deleted, &bytes).is_err());
    // 此小PNG的所有最小域均为完整64²，旧global支持RGB相同；仅重建旧证据形状，源图/Fit不改。
    let image = inkvec_trace::decode_image(&bytes).unwrap();
    let alpha = vec![1.; 4096];
    let t = inkvec_trace::trace_color_full_with_alpha(
        &image,
        &ColorOptions {
            max_colors: 2,
            min_region: 0,
            gradients: false,
            native_alpha: true,
            simplify_faint: false,
            absorb_blends: true,
            lossy_intake: false,
            ..ColorOptions::default()
        },
        Some(&alpha),
    );
    let c = classes(&t).unwrap();
    let mut legacy = doc.clone();
    let a = legacy
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap();
    let windows = candidate_set(&c, 64, 64, 128).0;
    let context = local_calibration::contexts(&image, &c, &windows, 2, 1).unwrap();
    assert_eq!(
        context
            .calibrations
            .iter()
            .map(|c| (c.lo, c.hi))
            .collect::<Vec<_>>(),
        a.calibrations
            .iter()
            .map(|c| (c.lo, c.hi))
            .collect::<Vec<_>>()
    );
    a.version = 1;
    a.condition = CONDITION.into();
    a.candidate_count = None;
    a.calibrations = context.calibrations;
    for (p, refs) in a.patches.iter_mut().zip(context.patch_calibrations) {
        p.calibrations = refs.unwrap();
    }
    crate::trace::verify_source(&legacy, &bytes).unwrap();
    let serialized = serde_json::to_string(&legacy).unwrap();
    assert!(!serialized.contains("\"candidateCount\""));
    assert!(!serialized.contains("\"domain\""));
    let legacy: Document = serde_json::from_str(&serialized).unwrap();
    crate::trace::verify_source(&legacy, &bytes).unwrap();
}
fn options() -> Options {
    Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    }
}
fn encoded_band() -> Vec<u8> {
    let mut image = image::RgbaImage::new(64, 64);
    for y in 0..64 {
        for x in 0..64 {
            let alpha = if (3..=13).contains(&x) && (43..=53).contains(&y) {
                1.
            } else if (18..=45).contains(&x) && (18..=45).contains(&y) {
                model::coverage(
                    [x as f64 - 31., y as f64 - 31.],
                    [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
                )
                .unwrap()
            } else {
                0.
            };
            image.put_pixel(
                x,
                y,
                image::Rgba([
                    ((0.8 + 0.2 * alpha) * 255.).round() as u8,
                    ((0.05 + 0.95 * alpha) * 255.).round() as u8,
                    ((0.03 + 0.97 * alpha) * 255.).round() as u8,
                    255,
                ]),
            );
        }
    }
    let mut out = std::io::Cursor::new(vec![]);
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut out, image::ImageFormat::Png)
        .unwrap();
    out.into_inner()
}
#[test]
fn real_worker_band_uses_rebuildable_v3_source_not_legacy_grid() {
    let bytes = encoded_band();
    let doc = crate::trace::trace_flat_logo(&bytes, &options(), &[], 2).unwrap();
    assert_eq!(
        doc.flat_profile.as_ref().unwrap().version,
        4,
        "新trace升级为可由原PNG重放的受保护测量来源，旧版本兼容由冻结真实v3夹具另验"
    );
    let marker = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .source_measurement
        .as_ref()
        .unwrap();
    assert_eq!(marker.version, 2);
    assert_eq!(marker.recipe, "native-alpha-bounded-edge-v2");
    assert_eq!(marker.protected_regions, Vec::<[f64; 4]>::new());
    assert!(
        doc.flat_profile
            .as_ref()
            .unwrap()
            .continuity_authority
            .is_some()
    );
    let a = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    assert!(!a.anchors.is_empty());
    assert!(a.finite());
    crate::trace::verify_source(&doc, &bytes).unwrap();
    crate::document::validate(&doc).unwrap();
    crate::document::export_svg(&doc).unwrap();
    let mut changed = doc.clone();
    let a = changed
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap();
    a.patches[0].rgba[0][0] ^= 1;
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
    let mut moved = doc.clone();
    let a = moved
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap()
        .anchors[0]
        .clone();
    moved.edges[a.edge].source_points[a.point_index].x += 0.01;
    seal_final_source(&mut moved);
    assert!(
        crate::trace::verify_source(&moved, &bytes).is_err(),
        "重封hash不能为移动目标授予权威"
    );
    let mut forged = doc.clone();
    let a = forged
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap();
    a.calibrations[0].lo[0] = 0.;
    assert!(crate::trace::verify_source(&forged, &bytes).is_err());
    let mut changed_refs = doc.clone();
    changed_refs.faces[0].rings[0][0].reverse = !changed_refs.faces[0].rings[0][0].reverse;
    seal_final_source(&mut changed_refs);
    assert!(
        crate::trace::verify_source(&changed_refs, &bytes).is_err(),
        "改变refs后自行重封最终hash不能绕原组图重建"
    );
    let a = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    let mut invalid = a.clone();
    invalid.calibrations[0].witnesses[0].center = [usize::MAX; 2];
    assert!(!invalid.finite());
    let mut invalid = a.clone();
    invalid.sigma_noise = 0.;
    invalid.tau = 0.025;
    assert!(!invalid.finite());
    let mut invalid = a.clone();
    invalid.width = 1;
    invalid.height = 1;
    assert!(!invalid.finite());
    let mut invalid = a.clone();
    invalid.anchors[0].point_index = usize::MAX;
    assert!(!invalid.finite());
    let mut invalid = a.clone();
    invalid.patches[0].hypotheses[0].certificate = "invented".into();
    assert!(!invalid.finite());
    let json = serde_json::to_string(&doc).unwrap();
    let roundtrip: Document = serde_json::from_str(&json).unwrap();
    crate::trace::verify_source(&roundtrip, &bytes).unwrap();
    let mut value = serde_json::to_value(a).unwrap();
    value["calibrations"][0]["witnesses"][0]["unreviewed"] = serde_json::json!(true);
    assert!(serde_json::from_value::<ContinuityAuthority>(value).is_err());
    let selected = doc.edges[a.anchors[0].edge]
        .left
        .or(doc.edges[a.anchors[0].edge].right)
        .unwrap();
    let local = crate::document::refit_local(&doc, &[selected], &options()).unwrap();
    crate::trace::verify_source(&local, &bytes).unwrap();
    assert_eq!(
        serde_json::to_value(&local.flat_profile).unwrap(),
        serde_json::to_value(&doc.flat_profile).unwrap()
    );
    for (before, after) in doc.edges.iter().zip(&local.edges) {
        assert_eq!(before.source_points, after.source_points);
        if before.left != Some(selected) && before.right != Some(selected) {
            assert_eq!(
                serde_json::to_value(&before.fit).unwrap(),
                serde_json::to_value(&after.fit).unwrap()
            );
        }
    }
    for anchor in &a.anchors {
        let e = &local.edges[anchor.edge];
        let p = Point {
            x: anchor.target[0],
            y: anchor.target[1],
        };
        assert!(
            e.fit.start == p
                || e.fit.segments.iter().any(|s| match s {
                    crate::Segment::Line { to } | crate::Segment::Cubic { to, .. } => *to == p,
                }),
            "局部重算不能让新双边目标在曲线中消失"
        );
    }
}
#[test]
fn calibration_uses_entire_disjoint_pure_stencils_not_first_or_palette_tau() {
    let mut image = Rgba {
        width: 20,
        height: 20,
        data: vec![0.; 20 * 20 * 4],
    };
    let c = vec![0; 400];
    for y in 0..20 {
        for x in 0..20 {
            let v = if x < 8 { 0.2 } else { 0.8 };
            for j in 0..3 {
                image.data[(y * 20 + x) * 4 + j] = v;
            }
            image.data[(y * 20 + x) * 4 + 3] = 1.;
        }
    }
    let a = calibrate(&image, &c, &[[10, 10]], 2);
    assert_eq!(a.len(), 1);
    assert_eq!(a[0].lo, [51. / 255.; 3]);
    assert_eq!(a[0].hi, [204. / 255.; 3]);
    assert!(a[0].sample_count > 1);
    assert_eq!(a[0].witnesses.len(), 6);
    for witness in &a[0].witnesses {
        for i in 0..9 {
            let x = witness.center[0] + i % 3 - 1;
            let y = witness.center[1] + i / 3 - 1;
            assert!(
                x.abs_diff(10) > 2 || y.abs_diff(10) > 2,
                "全3x3均须避测试5x5"
            );
        }
    }
    assert_eq!(
        train([20, 20]),
        std::array::from_fn(|i| ((18 + i % 5) + 2 * (18 + i / 5)) % 4 != 0)
    );
}
#[test]
fn calibration_extrema_are_eligible_centers_not_unqualified_neighbors() {
    let mut image = Rgba {
        width: 8,
        height: 8,
        data: vec![0.5; 8 * 8 * 4],
    };
    for y in 0..8 {
        for x in 0..8 {
            for j in 0..3 {
                image.data[(y * 8 + x) * 4 + j] = if x == 0 { 0. } else { 0.5 };
            }
            image.data[(y * 8 + x) * 4 + 3] = 1.;
        }
    }
    let c = calibrate(&image, &vec![0; 64], &[], 2);
    assert_eq!(c[0].lo, [128. / 255.; 3]);
    assert_eq!(c[0].hi, [128. / 255.; 3]);
}
#[test]
fn malformed_classes_and_too_large_scan_reject_before_indexing() {
    let bytes = encoded_band();
    let image = inkvec_trace::decode_image(&bytes).unwrap();
    let alpha = vec![1.; 4096];
    let mut t =
        inkvec_trace::trace_color_full_with_alpha(&image, &ColorOptions::default(), Some(&alpha));
    t.labels[0] = u16::MAX;
    assert!(prepare(&bytes, &image, &t, &options()).is_err());
    let huge = Rgba {
        width: usize::MAX,
        height: 5,
        data: vec![],
    };
    assert!(prepare(&bytes, &huge, &t, &options()).unwrap().is_none());
}
#[test]
fn protected_whole_source_does_not_gain_connections() {
    let bytes = encoded_band();
    let mut opt = options();
    opt.protected_regions.push(crate::Region {
        x: 0.,
        y: 0.,
        width: 64.,
        height: 64.,
    });
    let image = inkvec_trace::decode_image(&bytes).unwrap();
    let alpha = vec![1.; 64 * 64];
    let opts = ColorOptions {
        max_colors: 2,
        min_region: 0,
        gradients: false,
        native_alpha: true,
        simplify_faint: false,
        absorb_blends: true,
        lossy_intake: false,
        ..ColorOptions::default()
    };
    let t = inkvec_trace::trace_color_full_with_alpha(&image, &opts, Some(&alpha));
    assert!(prepare(&bytes, &image, &t, &opt).unwrap().is_none());
}
