use crate::*;
pub(crate) fn joint_png() -> Vec<u8> {
    let old = image::load_from_memory(
        &std::fs::read(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("tests/fixtures/corner/base/band-s-corners.png"),
        )
        .unwrap(),
    )
    .unwrap()
    .to_rgba8();
    let mut im = image::RgbaImage::from_pixel(512, 512, image::Rgba([255, 255, 255, 255]));
    for y in 0..old.height() {
        for x in 0..old.width() {
            im.put_pixel(x + 32, y + 96, *old.get_pixel(x, y));
        }
    }
    for y in 400..464 {
        for x in 400..464 {
            let a = if (403..=413).contains(&x) && (443..=453).contains(&y) {
                1.
            } else if (418..=445).contains(&x) && (418..=445).contains(&y) {
                material_model::coverage(
                    [x as f64 - 431., y as f64 - 431.],
                    [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
                )
                .unwrap()
            } else {
                0.
            };
            let v = (a * 255.).round() as u8;
            im.put_pixel(x, y, image::Rgba([v, v, v, 255]));
        }
    }
    let mut out = std::io::Cursor::new(vec![]);
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut out, image::ImageFormat::Png)
        .unwrap();
    out.into_inner()
}
#[test]
fn actual_native_source4_local_corner_joint_replay() {
    let b = joint_png();
    let o = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = trace::trace_flat_logo(&b, &o, &[], 2).unwrap();
    let p = d.flat_profile.as_ref().unwrap();
    assert_eq!(p.version, 4, "must execute actual measured source recipe");
    trace::verify_source(&d, &b).unwrap();
    document::validate(&d).unwrap();
    assert_eq!(
        serde_json::to_value(p).unwrap()["cornerAuthority"]["version"],
        serde_json::json!(2),
        "native measured source and accepted local corner must occur in the SAME document"
    );
    let svg = document::export_svg(&d).unwrap();
    if let Some(directory) = std::env::var_os("MOMO_VECTOR_QA_EVIDENCE_DIR") {
        let out = std::path::PathBuf::from(directory).join("source4-local2");
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(out.join("source.png"), &b).unwrap();
        std::fs::write(
            out.join("source4-local2.doc.json"),
            serde_json::to_vec_pretty(&d).unwrap(),
        )
        .unwrap();
        std::fs::write(out.join("source4-local2.svg"), svg).unwrap();
    }
}

#[test]
fn source4_local_certificate_tamper_and_cancel_are_not_resealed_into_authority() {
    let b = joint_png();
    let o = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = trace::trace_flat_logo(&b, &o, &[], 2).unwrap();
    let a = d
        .flat_profile
        .as_ref()
        .unwrap()
        .corner_authority
        .as_ref()
        .unwrap();
    assert_eq!(a.version, 2);
    assert!(!a.edges.is_empty());
    let restored = super::base(&d).unwrap();
    let ctx = super::replay(&d, &b).unwrap();
    assert_ne!(
        continuity::source_hash(&restored),
        continuity::source_hash(&ctx.raw),
        "measured source must not be confused with raw geometry"
    );
    for e in &a.edges {
        assert_eq!(e.original_points, restored.edges[e.edge].source_points);
    }
    let mut forged = d.clone();
    forged
        .flat_profile
        .as_mut()
        .unwrap()
        .corner_authority
        .as_mut()
        .unwrap()
        .local_reports[0]
        .window
        .point_index += 1;
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &b).is_err());
    let mut forged = d.clone();
    forged
        .flat_profile
        .as_mut()
        .unwrap()
        .source_measurement
        .as_mut()
        .unwrap()
        .recipe = "unknown".into();
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &b).is_err());
    let mut forged = d.clone();
    let id = forged
        .edges
        .iter()
        .find(|e| !a.edges.iter().any(|q| q.edge == e.id) && e.source_points.len() > 3)
        .unwrap()
        .id;
    forged.edges[id].source_points[1].x = forged.edges[id].source_points[1].x.next_up();
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &b).is_err());
    let mut forged = d.clone();
    forged
        .flat_profile
        .as_mut()
        .unwrap()
        .corner_authority
        .as_mut()
        .unwrap()
        .protected_regions
        .push(corner_recovery::ProtectedRect {
            x: 1.,
            y: 1.,
            width: 1.,
            height: 1.,
        });
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &b).is_err());
    let saved = serde_json::to_vec(&d).unwrap();
    let mut unchanged = d.clone();
    let scope = optional_budget::Scope::new(std::time::Duration::ZERO);
    super::recover(&mut unchanged, &b, &o);
    drop(scope);
    assert_eq!(saved, serde_json::to_vec(&unchanged).unwrap());
    // 完整来源验证后序列化重开仍保留source4/local2，不依赖内存临时上下文。
    let roundtrip: document::Document = serde_json::from_slice(&saved).unwrap();
    trace::verify_source(&roundtrip, &b).unwrap();
    document::export_svg(&roundtrip).unwrap();
}
#[test]
fn native_version3_raw_baseline_replays_and_refuses_unassociated_tip_atomically() {
    let b = joint_png();
    let o = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let mut d = trace::trace_flat_logo(&b, &o, &[], 2).unwrap();
    let ctx = super::replay(&d, &b).unwrap();
    for (e, r) in d.edges.iter_mut().zip(&ctx.raw.edges) {
        e.source_points = r.source_points.clone();
        e.fit = preserve_polyline(&e.source_points, 0.5).unwrap();
    }
    let p = d.flat_profile.as_mut().unwrap();
    p.version = 3;
    p.corner_authority = None;
    p.source_measurement = None;
    p.source_repairs.clear();
    continuity::seal_final_source(&mut d);
    document::validate(&d).unwrap();
    trace::verify_source(&d, &b).unwrap();
    let before = serde_json::to_vec(&d).unwrap();
    super::recover(&mut d, &b, &o);
    let p = d.flat_profile.as_ref().unwrap();
    assert_eq!(p.version, 3);
    // 该原raw台阶不满足原.25双臂唯一关联；保留实际FAIL，不拿source4成功拼成v3成功。
    assert!(p.corner_authority.is_none());
    assert_eq!(before, serde_json::to_vec(&d).unwrap());
    trace::verify_source(&d, &b).unwrap();
    document::validate(&d).unwrap();
    let out = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("joint-evidence");
    std::fs::create_dir_all(&out).unwrap();
    std::fs::write(
        out.join("source3-raw-refused.doc.json"),
        serde_json::to_vec_pretty(&d).unwrap(),
    )
    .unwrap();
}
