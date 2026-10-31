use super::*;
use inkvec_core::Point;
fn fixture(hole: bool) -> PlanarMap {
    let (w, h) = (40, 40);
    let mut labels = vec![0; w * h];
    for y in 12..28 {
        for x in 12..28 {
            labels[y * w + x] = 1;
        }
    }
    if hole {
        labels[20 * w + 20] = 0;
    }
    inkvec_trace::planar::build(&labels, w, h, 2)
}
fn shifted(raw: &PlanarMap, d: f64) -> PlanarMap {
    let mut m = raw.clone();
    for e in &mut m.edges {
        if e.left != u16::MAX && e.right != u16::MAX {
            for p in &mut e.points {
                p.x += d;
            }
        }
    }
    m
}
fn bits(m: &PlanarMap) -> Vec<u64> {
    m.edges
        .iter()
        .flat_map(|e| e.points.iter().flat_map(|p| [p.x.to_bits(), p.y.to_bits()]))
        .collect()
}
fn move_max(a: &PlanarMap, b: &PlanarMap) -> f64 {
    a.edges
        .iter()
        .zip(&b.edges)
        .flat_map(|(a, b)| a.points.iter().zip(&b.points).map(|(a, b)| a.dist(*b)))
        .fold(0., f64::max)
}
#[test]
fn fixed_whole_edge_scale_moves_safe_large_ring_but_never_exceeds_half_pixel() {
    let r = fixture(false);
    let m = shifted(&r, 0.8);
    let before = bits(&r);
    let out = apply_candidate(&r, &m, &[], &SourceMeasurement::new(&[])).unwrap();
    assert!(move_max(&r, &out) > 0.49);
    assert!(move_max(&r, &out) <= 0.5);
    assert_eq!(bits(&r), before);
}
#[test]
fn region_snapshot_quarters_entire_crossing_edge_not_just_inside_vertices() {
    let r = fixture(false);
    let m = shifted(&r, 0.8);
    let marker = SourceMeasurement::new(&[Region {
        x: 20.,
        y: 4.,
        width: 3.,
        height: 30.,
    }]);
    let out = apply_candidate(&r, &m, &[], &marker).unwrap();
    assert!(move_max(&r, &out) > 0.24);
    assert!(move_max(&r, &out) <= 0.25);
}
#[test]
fn original_raw_micro_ring_and_explicit_shared_targets_are_literal() {
    let r = fixture(true);
    let m = shifted(&r, 0.3);
    let id = r
        .edges
        .iter()
        .position(|e| e.closed && e.points.len() <= 5 && e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let large = r
        .edges
        .iter()
        .position(|e| e.closed && e.points.len() > 20 && e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let anchors = [Anchor {
        edge: large,
        point_index: 3,
        proposal: 0,
        branch: 0,
        node: r.edges[large].start_node,
        target: r.edges[large].points[3],
    }];
    let out = apply_candidate(&r, &m, &anchors, &SourceMeasurement::new(&[])).unwrap();
    assert_eq!(out.edges[id].points, r.edges[id].points);
    assert_eq!(out.edges[large].points[3], anchors[0].target);
    assert!(move_max(&r, &out) > 0.);
}
#[test]
fn nonfinite_or_changed_lineage_rejects_before_authorizing_source() {
    let r = fixture(false);
    let mut m = r.clone();
    m.edges[0].points[0].x = f64::NAN;
    assert!(apply_candidate(&r, &m, &[], &SourceMeasurement::new(&[])).is_err());
    let mut m = r.clone();
    m.edges[0].start_node = m.edges[0].start_node.wrapping_add(1);
    assert!(apply_candidate(&r, &m, &[], &SourceMeasurement::new(&[])).is_err());
    let mut m = r.clone();
    m.edges[0].points.push(Point::new(0., 0.));
    assert!(apply_candidate(&r, &m, &[], &SourceMeasurement::new(&[])).is_err());
}
#[test]
fn marker_version_unknown_fields_bad_regions_and_missing_anchor_reject() {
    let marker = SourceMeasurement::new(&[]);
    assert!(serde_json::from_value::<SourceMeasurement>(serde_json::json!({"version":1,"recipe":marker.recipe,"protectedRegions":[],"unknown":1})).is_err());
    let r = fixture(false);
    let mut bad = SourceMeasurement::new(&[]);
    bad.version = 3;
    assert!(apply_candidate(&r, &r, &[], &bad).is_err());
    let bad = SourceMeasurement::new(&[Region {
        x: 0.,
        y: 0.,
        width: f64::NAN,
        height: 1.,
    }]);
    assert!(apply_candidate(&r, &r, &[], &bad).is_err());
    let anchor = Anchor {
        edge: usize::MAX,
        point_index: 0,
        proposal: 0,
        branch: 0,
        node: 0,
        target: Point::new(0., 0.),
    };
    assert!(apply_candidate(&r, &r, &[anchor], &SourceMeasurement::new(&[])).is_err());
}
#[test]
fn expired_scope_cannot_authorize_even_an_unchanged_candidate() {
    let r = fixture(false);
    let before = bits(&r);
    let scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(apply_candidate(&r, &r, &[], &SourceMeasurement::new(&[])).is_err());
    drop(scope);
    assert_eq!(bits(&r), before);
}
fn encoded_band() -> Vec<u8> {
    let mut im = image::RgbaImage::new(64, 64);
    for y in 0..64 {
        for x in 0..64 {
            let a = if (3..=13).contains(&x) && (43..=53).contains(&y) {
                1.
            } else if (18..=45).contains(&x) && (18..=45).contains(&y) {
                crate::material_model::coverage(
                    [x as f64 - 31., y as f64 - 31.],
                    [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
                )
                .unwrap()
            } else {
                0.
            };
            im.put_pixel(
                x,
                y,
                image::Rgba([
                    ((0.8 + 0.2 * a) * 255.).round() as u8,
                    ((0.05 + 0.95 * a) * 255.).round() as u8,
                    ((0.03 + 0.97 * a) * 255.).round() as u8,
                    255,
                ]),
            );
        }
    }
    let mut out = std::io::Cursor::new(vec![]);
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut out, image::ImageFormat::Png)
        .unwrap();
    out.into_inner()
}
#[test]
fn real_worker_production_path_issues_new_marker_and_original_png_replays_it() {
    let bytes = encoded_band();
    let options = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::trace::trace_flat_logo(&bytes, &options, &[], 2).unwrap();
    let profile = doc.flat_profile.as_ref().unwrap();
    assert!(
        profile.source_measurement.is_some(),
        "生产原PNG新recipe必须真实接入，不能只编译测试裸kernel"
    );
    assert_eq!(profile.version, 4);
    crate::document::validate(&doc).unwrap();
    crate::trace::verify_source(&doc, &bytes).unwrap();
    let wire = serde_json::to_vec(&doc).unwrap();
    let d = serde_json::from_slice(&wire).unwrap();
    crate::trace::verify_source(&d, &bytes).unwrap();
    let mut bad = doc.clone();
    bad.flat_profile
        .as_mut()
        .unwrap()
        .source_measurement
        .as_mut()
        .unwrap()
        .recipe = "unknown".into();
    assert!(crate::trace::verify_source(&bad, &bytes).is_err());
    let mut changed = bytes.clone();
    changed.push(0);
    assert!(crate::trace::verify_source(&doc, &changed).is_err());
}
#[test]
fn many_disjoint_regions_must_charge_actual_segment_visits_and_fail_atomically() {
    let mut r = fixture(false);
    for e in &mut r.edges {
        if e.left != u16::MAX && e.right != u16::MAX {
            let old = e.points.clone();
            e.points.clear();
            for i in 0..old.len() {
                let a = old[i];
                let b = old[(i + 1) % old.len()];
                for j in 0..300 {
                    e.points.push(Point::new(
                        a.x + (b.x - a.x) * j as f64 / 300.,
                        a.y + (b.y - a.y) * j as f64 / 300.,
                    ));
                }
            }
            e.sigma = vec![1.; e.points.len()];
        }
    }
    let before = bits(&r);
    let m = shifted(&r, 0.1);
    let far = Region {
        x: 1.,
        y: 1.,
        width: 0.01,
        height: 0.01,
    };
    let control = apply_candidate(&r, &m, &[], &SourceMeasurement::new(&[far])).unwrap();
    assert!(move_max(&r, &control) > 0.09);
    let regions = vec![far; 256];
    let result = apply_candidate(&r, &m, &[], &SourceMeasurement::new(&regions));
    assert!(result.is_err(), "256×双source实际segment访问不能绕过8M预算");
    assert_eq!(bits(&r), before);
}
fn polygon_area(p: &[Point]) -> f64 {
    p.iter()
        .zip(p.iter().cycle().skip(1))
        .take(p.len())
        .map(|(a, b)| a.x * b.y - a.y * b.x)
        .sum::<f64>()
        * 0.5
}
#[test]
fn changed_source_ring_flip_and_over_five_percent_shrink_restore_raw_whole_edge() {
    let (w, h) = (40, 40);
    let mut labels = vec![0; w * h];
    for y in 10..30 {
        labels[y * w + 20] = 1;
    }
    let mut r = inkvec_trace::planar::build(&labels, w, h, 2);
    let id = r
        .edges
        .iter()
        .position(|e| e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    // 独立解析宽0.5×高20环，raw面积10>4微环阈值，避免用micro跳过冒充面积门。
    for p in &mut r.edges[id].points {
        p.x = if p.x < 20. { 19.75 } else { 20.25 };
    }
    let raw_area = polygon_area(&r.edges[id].points);
    assert!((raw_area.abs() - 10.).abs() < 1e-9);
    for shift in [0.1, 0.4] {
        let mut m = r.clone();
        for p in &mut m.edges[id].points {
            p.x += if p.x < 20. { shift } else { -shift };
        }
        let measured_area = polygon_area(&m.edges[id].points);
        if shift == 0.4 {
            assert!(raw_area * measured_area < 0., "必须是真翻向输入");
        } else {
            assert!((measured_area / raw_area - 1.).abs() > 0.05);
        }
        let before = bits(&r);
        let out = apply_candidate(&r, &m, &[], &SourceMeasurement::new(&[])).unwrap();
        assert_eq!(
            bits(&out),
            before,
            "原SourceTopo/逐ring方向与±5%门须撤回真实改变，不能只测拟合环"
        );
        assert_eq!(bits(&r), before);
    }
}
#[test]
fn frozen_real_v3_none_source_png_roundtrip_and_local_refit_remain_compatible() {
    let root =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/guarded-source");
    let bytes = std::fs::read(root.join("old-v3-band.png")).unwrap();
    let response: serde_json::Value =
        serde_json::from_slice(&std::fs::read(root.join("old-v3-response.json")).unwrap()).unwrap();
    let doc: crate::document::Document =
        serde_json::from_value(response["document"].clone()).unwrap();
    let p = doc.flat_profile.as_ref().unwrap();
    assert_eq!(p.version, 3);
    assert!(p.source_measurement.is_none());
    assert!(p.continuity_authority.is_some());
    crate::trace::verify_source(&doc, &bytes).unwrap();
    let wire = serde_json::to_vec(&doc).unwrap();
    assert!(!String::from_utf8_lossy(&wire).contains("sourceMeasurement"));
    let copy: crate::document::Document = serde_json::from_slice(&wire).unwrap();
    crate::trace::verify_source(&copy, &bytes).unwrap();
    let options = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let next = crate::document::refit_local(&copy, &[0], &options).unwrap();
    assert_eq!(next.flat_profile.as_ref().unwrap().version, 3);
    assert!(
        next.flat_profile
            .as_ref()
            .unwrap()
            .source_measurement
            .is_none()
    );
    assert_eq!(
        next.edges
            .iter()
            .map(|e| &e.source_points)
            .collect::<Vec<_>>(),
        doc.edges
            .iter()
            .map(|e| &e.source_points)
            .collect::<Vec<_>>()
    );
    crate::trace::verify_source(&next, &bytes).unwrap();
}
#[test]
fn source_marker_protection_material_and_resealed_nonanchor_source_tampering_reject() {
    let bytes = encoded_band();
    let options = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::trace::trace_flat_logo(&bytes, &options, &[], 2).unwrap();
    let mut changed = doc.clone();
    changed
        .flat_profile
        .as_mut()
        .unwrap()
        .source_measurement
        .as_mut()
        .unwrap()
        .protected_regions
        .push([1., 1., 1., 1.]);
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
    let mut changed = doc.clone();
    changed
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap()
        .palette[0][0] = 0.;
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
    let mut changed = doc.clone();
    let a = changed
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    let edge = changed
        .edges
        .iter()
        .find(|e| e.source_points.len() > 3 && !a.anchors.iter().any(|a| a.edge == e.id))
        .unwrap()
        .id;
    changed.edges[edge].source_points[1].x += 0.01;
    crate::continuity::seal_final_source(&mut changed);
    assert!(
        crate::trace::verify_source(&changed, &bytes).is_err(),
        "重seal不能给非anchor原PNG测量授权"
    );
    let mut changed = doc.clone();
    changed.flat_profile.as_mut().unwrap().source_measurement = None;
    changed.flat_profile.as_mut().unwrap().version = 4;
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
    let mut changed = doc;
    changed.flat_profile.as_mut().unwrap().continuity_authority = None;
    assert!(crate::trace::verify_source(&changed, &bytes).is_err());
}
