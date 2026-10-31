// 同断言RED使用原v1数值路径，GREEN使用明确v2；不改变门。
use super::*;
fn marker(regions: Vec<[f64; 4]>) -> SourceMeasurement {
    SourceMeasurement {
        version: if cfg!(red_numeric) { 1 } else { 2 },
        recipe: if cfg!(red_numeric) {
            "native-alpha-bounded-edge-v1"
        } else {
            "native-alpha-bounded-edge-v2"
        }
        .into(),
        protected_regions: regions,
    }
}
fn translated_rectangle() -> (PlanarMap, PlanarMap) {
    let (w, h) = (256, 256);
    let mut labels = vec![0; w * h];
    for y in 200..216 {
        for x in 100..116 {
            labels[y * w + x] = 1;
        }
    }
    let raw = inkvec_trace::planar::build(&labels, w, h, 2);
    let mut measured = raw.clone();
    for e in &mut measured.edges {
        if e.left != u16::MAX && e.right != u16::MAX {
            for p in &mut e.points {
                p.x += 0.3;
                p.y += 0.4;
            }
        }
    }
    (raw, measured)
}
fn source_max(raw: &PlanarMap, out: &PlanarMap) -> (f64, f64) {
    let mut native = 0f64;
    let mut doc = 0f64;
    for (a, b) in raw.edges.iter().zip(&out.edges) {
        for (p, q) in a.points.iter().zip(&b.points) {
            native = native.max(p.dist(*q));
            doc = doc.max(((p.x + 0.5) - (q.x + 0.5)).hypot((p.y + 0.5) - (q.y + 0.5)));
        }
    }
    (native, doc)
}
#[test]
fn v2_keeps_safe_translation_without_epsilon_in_native_or_doc_gate() {
    let (raw, measured) = translated_rectangle();
    let marker = marker(vec![]);
    let out = apply_candidate(&raw, &measured, &[], &marker).unwrap();
    let (n, d) = source_max(&raw, &out);
    assert!(n > 0.49 && d > 0.49, "不能整边保raw冒充修复");
    assert!(n <= 0.5 && d <= 0.5, "两个原strict门不放宽");
}
#[test]
fn v2_crossing_protection_keeps_native_and_doc_under_quarter() {
    let (raw, measured) = translated_rectangle();
    let marker = marker(vec![[105., 195., 2., 30.]]);
    let out = apply_candidate(&raw, &measured, &[], &marker).unwrap();
    let (n, d) = source_max(&raw, &out);
    assert!(n > 0.24 && d > 0.24);
    assert!(n <= 0.25 && d <= 0.25);
}
#[test]
fn original_real_v1_fixture_replays_without_marker_reinterpretation() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/safe-radius");
    let bytes = std::fs::read(root.join("real-old-v1-band.png")).unwrap();
    let response: serde_json::Value =
        serde_json::from_slice(&std::fs::read(root.join("real-old-v1-response.json")).unwrap())
            .unwrap();
    let doc: crate::document::Document =
        serde_json::from_value(response["document"].clone()).unwrap();
    let marker = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .source_measurement
        .as_ref()
        .unwrap();
    assert_eq!(marker.version, 1);
    assert_eq!(marker.recipe, "native-alpha-bounded-edge-v1");
    crate::trace::verify_source(&doc, &bytes).unwrap();
    let json = serde_json::to_vec(&doc).unwrap();
    let same = serde_json::from_slice(&json).unwrap();
    crate::trace::verify_source(&same, &bytes).unwrap();
}

#[test]
fn version_recipe_pairs_strict_and_generation_default_is_v2() {
    let r = translated_rectangle().0;
    let new = SourceMeasurement::new(&[]);
    assert_eq!(new.version, 2);
    assert_eq!(new.recipe, "native-alpha-bounded-edge-v2");
    for (version, recipe) in [
        (1, "native-alpha-bounded-edge-v1"),
        (2, "native-alpha-bounded-edge-v2"),
    ] {
        let m = SourceMeasurement {
            version,
            recipe: recipe.into(),
            protected_regions: vec![],
        };
        m.finite(r.width, r.height).unwrap();
    }
    for (version, recipe) in [
        (1, "native-alpha-bounded-edge-v2"),
        (2, "native-alpha-bounded-edge-v1"),
        (3, "native-alpha-bounded-edge-v2"),
        (2, "unknown"),
    ] {
        let m = SourceMeasurement {
            version,
            recipe: recipe.into(),
            protected_regions: vec![],
        };
        assert!(m.finite(r.width, r.height).is_err());
    }
    assert!(serde_json::from_value::<SourceMeasurement>(serde_json::json!({"version":2,"recipe":"native-alpha-bounded-edge-v2","protectedRegions":[],"unknown":true})).is_err());
}
#[test]
fn large_coordinate_and_both_spaces_remain_inside_strict_gate() {
    let (raw, _) = translated_rectangle();
    let mut a = raw.edges[0].clone();
    let mut b = a.clone();
    for origin in [(-2., -2.), (0.5, 0.5), (16384.5, 16384.5)] {
        for d in [(0.3, 0.4), (-0.3, 0.4), (0.3, -0.4), (-0.3, -0.4)] {
            a.points = vec![inkvec_core::Point::new(origin.0, origin.1)];
            b.points = vec![inkvec_core::Point::new(origin.0 + d.0, origin.1 + d.1)];
            let maximum = a.points[0].dist(b.points[0]);
            let ulp = representation_ulp(&a, &b, &mut Work(0)).unwrap();
            for limit in [0.25, 0.5] {
                let radius = (limit - 32. * ulp).next_down().max(0.);
                let scale = (radius / maximum).min(1.);
                let p = a.points[0];
                let q = b.points[0];
                let out =
                    inkvec_core::Point::new(p.x + (q.x - p.x) * scale, p.y + (q.y - p.y) * scale);
                let native = p.dist(out);
                let doc = ((p.x + 0.5) - (out.x + 0.5)).hypot((p.y + 0.5) - (out.y + 0.5));
                assert!(native <= limit && doc <= limit);
                assert!(native > limit - 1e-8);
            }
        }
    }
}
#[test]
fn range_scan_uses_original_eight_million_budget_and_cancel() {
    let (raw, measured) = translated_rectangle();
    let original = raw.edges[0].points.clone();
    let mut work = Work(7_999_999);
    assert!(representation_ulp(&raw.edges[0], &measured.edges[0], &mut work).is_err());
    assert_eq!(raw.edges[0].points, original);
    let scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(representation_ulp(&raw.edges[0], &measured.edges[0], &mut Work(0)).is_err());
    drop(scope);
}
#[test]
fn zero_shift_and_explicit_anchor_remain_literal_v2() {
    let (raw, measured) = translated_rectangle();
    let marker = marker(vec![]);
    let same = apply_candidate(&raw, &raw, &[], &marker).unwrap();
    assert_eq!(source_max(&raw, &same), (0., 0.));
    let id = raw
        .edges
        .iter()
        .position(|e| e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let anchors = [Anchor {
        edge: id,
        point_index: 3,
        proposal: 0,
        branch: 0,
        node: raw.edges[id].start_node,
        target: raw.edges[id].points[3],
    }];
    let out = apply_candidate(&raw, &measured, &anchors, &marker).unwrap();
    assert_eq!(out.edges[id].points[3], anchors[0].target);
    assert!(source_max(&raw, &out).0 > 0.49);
}
#[test]
fn signed_zero_and_ordinary_zero_shift_are_bit_identical_v2() {
    let (mut raw, _) = translated_rectangle();
    for edge in &mut raw.edges {
        if edge.left != u16::MAX && edge.right != u16::MAX {
            for p in &mut edge.points {
                p.x -= 99.5;
                if p.x == 0. {
                    p.x = -0.0;
                }
            }
        }
    }
    let bits = |map: &PlanarMap| {
        map.edges
            .iter()
            .flat_map(|e| e.points.iter().flat_map(|p| [p.x.to_bits(), p.y.to_bits()]))
            .collect::<Vec<_>>()
    };
    let before = bits(&raw);
    assert!(before.contains(&(-0.0f64).to_bits()));
    let out = apply_candidate(&raw, &raw, &[], &marker(vec![])).unwrap();
    assert_eq!(
        bits(&out),
        before,
        "零位移必须连signed-zero表示一起保留，不能用数值PartialEq替代bits合同"
    );
    assert_eq!(bits(&raw), before);
}
#[test]
fn original_v1_keeps_its_numeric_path_instead_of_silently_reinterpreting_it() {
    let (raw, measured) = translated_rectangle();
    let legacy = SourceMeasurement {
        version: 1,
        recipe: "native-alpha-bounded-edge-v1".into(),
        protected_regions: vec![],
    };
    let out = apply_candidate(&raw, &measured, &[], &legacy).unwrap();
    assert_eq!(
        source_max(&raw, &out),
        (0., 0.),
        "已记录v1整边撤回必须保留为旧recipe身份"
    );
}
#[test]
fn same_document_has_v2_measured_source_and_accepted_local_corner_then_refits() {
    let bytes = crate::corner_coverage::integration_tests::joint_png();
    let options = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::trace::trace_flat_logo(&bytes, &options, &[], 2).unwrap();
    let p = doc.flat_profile.as_ref().unwrap();
    let marker = p.source_measurement.as_ref().unwrap();
    assert_eq!(marker.version, 2);
    assert_eq!(marker.recipe, "native-alpha-bounded-edge-v2");
    let ca = p.corner_authority.as_ref().unwrap();
    assert_eq!(ca.version, 2);
    assert!(!ca.edges.is_empty());
    crate::trace::verify_source(&doc, &bytes).unwrap();
    crate::document::validate(&doc).unwrap();
    let e = &doc.edges[ca.edges[0].edge];
    let face = e.left.or(e.right).unwrap();
    let next = crate::document::refit_local(&doc, &[face], &options).unwrap();
    crate::trace::verify_source(&next, &bytes).unwrap();
    crate::document::validate(&next).unwrap();
    assert_eq!(
        serde_json::to_value(&doc.flat_profile).unwrap(),
        serde_json::to_value(&next.flat_profile).unwrap()
    );
    if let Some(directory) = std::env::var_os("MOMO_VECTOR_QA_EVIDENCE_DIR") {
        let root = std::path::PathBuf::from(directory).join("source-v2-joint");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("source.png"), &bytes).unwrap();
        std::fs::write(
            root.join("trace.doc.json"),
            serde_json::to_vec_pretty(&doc).unwrap(),
        )
        .unwrap();
        std::fs::write(
            root.join("refit.doc.json"),
            serde_json::to_vec_pretty(&next).unwrap(),
        )
        .unwrap();
    }
    let mut forged = doc;
    let marker = forged
        .flat_profile
        .as_mut()
        .unwrap()
        .source_measurement
        .as_mut()
        .unwrap();
    marker.version = 1;
    marker.recipe = "native-alpha-bounded-edge-v1".into();
    crate::continuity::seal_final_source(&mut forged);
    assert!(
        crate::trace::verify_source(&forged, &bytes).is_err(),
        "改marker/重新seal不可把v2几何变成v1来源"
    );
}
