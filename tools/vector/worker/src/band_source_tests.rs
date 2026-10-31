use super::*;
#[test]
fn source7_partition_parent_account_precedes_local_parse() {
    let mut charged = 0usize;
    {
        let mut hook = |n| {
            charged += n;
            Err("parent denied".to_string())
        };
        let mut work = band_partition::Work::default();
        work.parent = Some(&mut hook);
        assert!(band_partition::FrozenParentDoc::parse(b"{}", &mut work).is_err());
        assert_eq!(work.used, 0);
    }
    assert_eq!(charged, 1);
}
#[test]
fn source7_partition_default_hook_absent_keeps_legacy_parse() {
    let mut work = band_partition::Work::default();
    let value = band_partition::FrozenParentDoc::parse(b"{}", &mut work).unwrap();
    assert_eq!(value.value(), &serde_json::json!({}));
    assert_eq!(work.used, 3);
}
#[test]
fn source7_input_header_rejects_before_decode() {
    let o = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    assert!(crate::band_source::create(b"not PNG", &o, 4).is_err());
}

fn source_doc() -> document::Document {
    document::Document {
        schema_version: 1,
        coordinate_version: 1,
        source_hash: Some("a".repeat(64)),
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: 16,
        height: 16,
        generation: 0,
        edges: vec![],
        faces: vec![],
    }
}
#[test]
fn source7_parent_hash_keeps_source_and_discards_only_generation_fit_history() {
    let a = source_doc();
    let mut b = a.clone();
    b.generation = 1;
    b.fallback_edges = vec![1];
    assert_eq!(
        crate::band_source::hash_source(&a, true).unwrap(),
        crate::band_source::hash_source(&b, true).unwrap()
    );
    b.source_hash = Some("b".repeat(64));
    assert_ne!(
        crate::band_source::hash_source(&a, true).unwrap(),
        crate::band_source::hash_source(&b, true).unwrap()
    );
}
#[test]
fn source7_without_marker_never_validates_as_old_profile() {
    let mut d = source_doc();
    let mut p = crate::flat_logo::FlatProfile::new(4).unwrap();
    p.version = 7;
    d.flat_profile = Some(p);
    assert!(crate::document::validate(&d).is_err());
}
#[test]
fn source7_budget_parent_last_tick_never_parses_a_partial_result() {
    let mut budget = 3usize;
    let mut hook = |n: usize| {
        budget = budget.checked_sub(n).ok_or("shared exhausted")?;
        if budget == 0 {
            Err("last tick denied".into())
        } else {
            Ok(())
        }
    };
    let mut w = band_partition::Work::default();
    w.parent = Some(&mut hook);
    assert!(band_partition::FrozenParentDoc::parse(b"{}", &mut w).is_err());
    assert_eq!(w.used, 1);
}
#[test]
fn source7_synthetic_png_double_parent_and_real_create_replay_refit() {
    let bytes = source7_fixed_png();
    let options = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let a = crate::trace::band_parent(&bytes, &options, 3).unwrap();
    let b = crate::trace::band_parent(&bytes, &options, 3).unwrap();
    assert_eq!(
        a.flat_profile.as_ref().unwrap().version,
        4,
        "PNG must truly establish Source4 before generator"
    );
    assert_eq!(
        crate::band_source::hash_source(&a, true).unwrap(),
        crate::band_source::hash_source(&b, true).unwrap()
    );
    let ca = crate::band_source::canonical_parent(a).unwrap();
    let cb = crate::band_source::canonical_parent(b).unwrap();
    assert_eq!(
        serde_json::to_vec(&ca).unwrap(),
        serde_json::to_vec(&cb).unwrap()
    );
    let doc = crate::band_source::create(&bytes, &options, 3)
        .unwrap()
        .expect("fixed PNG must yield a real automatic Source7 proposal");
    crate::trace::verify_source(&doc, &bytes).unwrap();
    document::validate(&doc).unwrap();
    let marker = serde_json::to_value(&doc.flat_profile.as_ref().unwrap().band_source).unwrap();
    let source = crate::band_source::hash_source(&doc, false).unwrap();
    let next = document::refit_local(&doc, &[0], &options).unwrap();
    assert_eq!(next.generation, doc.generation + 1);
    assert_eq!(
        serde_json::to_value(&next.flat_profile.as_ref().unwrap().band_source).unwrap(),
        marker
    );
    assert_eq!(
        crate::band_source::hash_source(&next, false).unwrap(),
        source
    );
    crate::trace::verify_source(&next, &bytes).unwrap();
}

fn source7_fixed_png() -> Vec<u8> {
    use std::io::Cursor;
    let mut rgba = vec![128u8; 64 * 64 * 4];
    for p in rgba.chunks_exact_mut(4) {
        p[3] = 255;
    }
    for y in 4..12 {
        for x in 4..12 {
            rgba[(y * 64 + x) * 4..(y * 64 + x) * 4 + 3].copy_from_slice(&[200, 0, 0]);
        }
    }
    for y in 5..13 {
        for x in 42..50 {
            rgba[(y * 64 + x) * 4..(y * 64 + x) * 4 + 3].copy_from_slice(&[255; 3]);
        }
    }
    for x in 10..31 {
        rgba[(32 * 64 + x) * 4..(32 * 64 + x) * 4 + 3].copy_from_slice(&[190; 3]);
    }
    // 使用既有Source4独立合成的同一解析coverage（固定参数），仅使父来源前提真实成立。
    for y in 34..62 {
        for x in 34..62 {
            let a = crate::material_model::coverage(
                [x as f64 - 47., y as f64 - 47.],
                [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
            )
            .unwrap();
            let v = (128. + 127. * a).round() as u8;
            rgba[(y * 64 + x) * 4..(y * 64 + x) * 4 + 3].copy_from_slice(&[v; 3]);
        }
    }
    for x in [12, 28] {
        rgba[(32 * 64 + x) * 4..(32 * 64 + x) * 4 + 3].copy_from_slice(&[255; 3]);
    }
    let image = image::RgbaImage::from_raw(64, 64, rgba).unwrap();
    let mut bytes = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    bytes.into_inner()
}

#[test]
fn source7_real_png_javascript_number_kind_bridge_must_replay() {
    let bytes = source7_fixed_png();
    let o = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::band_source::create(&bytes, &o, 3).unwrap().unwrap();
    let mut wire = serde_json::to_value(&doc).unwrap();
    assert!(
        wire["flatProfile"]["maxPinShift"]
            .as_number()
            .unwrap()
            .is_f64()
    );
    wire = node_bridge(&wire);
    assert!(
        !wire["flatProfile"]["maxPinShift"]
            .as_number()
            .unwrap()
            .is_f64(),
        "actual Node must normalize an integral float field"
    );
    let bridged: document::Document = serde_json::from_value(wire).unwrap();
    // 强断言不放宽：同数值的浏览器JSON必须能PNG重放；当前Vec<Value>真实失败待typed修复。
    crate::trace::verify_source(&bridged, &bytes).unwrap();
}

fn node_bridge(v: &serde_json::Value) -> serde_json::Value {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let mut child=Command::new("C:/Program Files/nodejs/node.exe").args(["-e","let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s))))"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(v).unwrap())
        .unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(
        out.status.success(),
        "Node failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    serde_json::from_slice(&out.stdout).unwrap()
}
fn protocol_patch() -> crate::flat_logo::BandPatch {
    let sources=(0..61).map(|edge|serde_json::json!({"role":"Foreground","ring":0,"edge":edge,"a":[0,0],"b":[1,1]})).collect::<Vec<_>>();
    serde_json::from_value(serde_json::json!({"parentBytesSha256":"a".repeat(64),"retiredEdges":[1],"retiredFaces":[2],"lineage":{"newEdge":1,"oldWhiteFaces":[1,2],"overlaySources":sources,"newSegments":[{"a":[0,0],"b":[1,1],"sourceBitset":["1000000000000001","0000000000000000","0000000000000000","0000000000000000","0000000000000000","0000000000000000","0000000000000000","0000000000000000"]}]},"quantization":{"recipe":"local-Q2^20-nearest-only-retired-islands-and-band-v1","maxInputShift":0.0,"outputIntersectionErrorBound":null,"unaffectedGeometryQuantized":false},"bandSvg":[[1.0,2.5],[3.0,4.0],[5.0,6.0]],"chainRawIds":[10,11],"oldFaceToNew":[0,1,1],"oldEdgeToNew":[0,null]})).unwrap()
}
#[test]
fn source7_typed_protocol_actual_node_lossless_and_strict() {
    use crate::flat_logo::BandPatch;
    let patch = protocol_patch();
    patch.finite(32, 32).unwrap();
    let raw = serde_json::to_value(&patch).unwrap();
    let bridged = node_bridge(&raw);
    assert!(raw["bandSvg"][0][0].as_number().unwrap().is_f64());
    assert!(!bridged["bandSvg"][0][0].as_number().unwrap().is_f64());
    assert!(
        raw["quantization"]["maxInputShift"]
            .as_number()
            .unwrap()
            .is_f64()
    );
    assert!(
        !bridged["quantization"]["maxInputShift"]
            .as_number()
            .unwrap()
            .is_f64()
    );
    let after: BandPatch = serde_json::from_value(bridged).unwrap();
    assert_eq!(
        after.lineage.new_segments[0].source_bitset[0].value(),
        1152921504606846977
    );
    assert_eq!(
        serde_json::to_vec(&patch).unwrap(),
        serde_json::to_vec(&after).unwrap()
    );
    for path in ["/extra", "/lineage/extra", "/quantization/extra"] {
        let mut bad = raw.clone();
        let mut parts = path.trim_start_matches('/').split('/').collect::<Vec<_>>();
        let key = parts.pop().unwrap();
        let mut v = &mut bad;
        for k in parts {
            v = &mut v[k];
        }
        v.as_object_mut()
            .unwrap()
            .insert(key.into(), serde_json::json!(1));
        assert!(serde_json::from_value::<BandPatch>(bad).is_err());
    }
    for parent in ["overlaySources", "newSegments"] {
        let mut bad = raw.clone();
        bad["lineage"][parent][0]["unknown"] = serde_json::json!(1);
        assert!(serde_json::from_value::<BandPatch>(bad).is_err());
    }
    for word in [
        serde_json::json!(1152921504606846977u64),
        serde_json::json!("100000000000001"),
        serde_json::json!("10000000000000001"),
        serde_json::json!("A000000000000001"),
        serde_json::json!("0x00000000000001"),
        serde_json::json!("gggggggggggggggg"),
    ] {
        let mut bad = raw.clone();
        bad["lineage"]["newSegments"][0]["sourceBitset"][0] = word;
        assert!(serde_json::from_value::<BandPatch>(bad).is_err());
    }
    let mut bad = raw.clone();
    bad["lineage"]["newSegments"][0]["sourceBitset"]
        .as_array_mut()
        .unwrap()
        .pop();
    assert!(serde_json::from_value::<BandPatch>(bad).is_err());
    for path in [
        "/quantization/outputIntersectionErrorBound",
        "/oldFaceToNew/0",
        "/lineage/newEdge",
    ] {
        let mut bad = raw.clone();
        *bad.pointer_mut(path).unwrap() = serde_json::json!(-1);
        assert!(serde_json::from_value::<BandPatch>(bad).is_err());
    }
}
#[test]
fn source7_all_typed_patch_metadata_changes_stay_observable() {
    let original = protocol_patch();
    let bytes = serde_json::to_vec(&original).unwrap();
    let raw = serde_json::to_value(&original).unwrap();
    let paths = [
        "/parentBytesSha256",
        "/retiredEdges/0",
        "/retiredFaces/0",
        "/lineage/newEdge",
        "/lineage/oldWhiteFaces/0",
        "/lineage/overlaySources/0/role",
        "/lineage/overlaySources/0/ring",
        "/lineage/overlaySources/0/edge",
        "/lineage/overlaySources/0/a/0",
        "/lineage/overlaySources/0/b/1",
        "/lineage/newSegments/0/a/0",
        "/lineage/newSegments/0/b/1",
        "/lineage/newSegments/0/sourceBitset/0",
        "/quantization/recipe",
        "/quantization/maxInputShift",
        "/quantization/unaffectedGeometryQuantized",
        "/bandSvg/0/0",
        "/chainRawIds/0",
        "/oldFaceToNew/0",
        "/oldEdgeToNew/0",
    ];
    for path in paths {
        let mut changed = raw.clone();
        let slot = changed.pointer_mut(path).unwrap();
        *slot = match path {
            "/parentBytesSha256" => serde_json::json!("b".repeat(64)),
            "/lineage/overlaySources/0/role" => serde_json::json!("Patch"),
            "/lineage/newSegments/0/sourceBitset/0" => serde_json::json!("1000000000000000"),
            "/quantization/recipe" => serde_json::json!("bad"),
            "/quantization/unaffectedGeometryQuantized" => serde_json::json!(true),
            "/quantization/maxInputShift" => serde_json::json!(0f64.next_up()),
            "/bandSvg/0/0" => serde_json::json!(1f64.next_up()),
            _ => serde_json::json!(slot.as_u64().unwrap() + 1),
        };
        let dto: crate::flat_logo::BandPatch = serde_json::from_value(changed).unwrap();
        assert!(
            dto.finite(32, 32).is_err() || serde_json::to_vec(&dto).unwrap() != bytes,
            "metadata mutation ignored: {path}"
        );
    }
    let mut reordered = original.clone();
    reordered.chain_raw_ids.reverse();
    assert_ne!(serde_json::to_vec(&reordered).unwrap(), bytes);
    let mut signed_zero = original.clone();
    signed_zero.quantization.max_input_shift = -0.;
    assert_ne!(serde_json::to_vec(&signed_zero).unwrap(), bytes);
}

#[test]
fn source7_real_node_negative_zero_is_rejected_before_normalization() {
    let mut patch = protocol_patch();
    patch.quantization.max_input_shift = -0.;
    assert!(patch.finite(32, 32).is_err());
    let wire = serde_json::to_value(&patch).unwrap();
    let normalized = node_bridge(&wire);
    assert_ne!(
        serde_json::to_vec(&wire).unwrap(),
        serde_json::to_vec(&normalized).unwrap()
    );
    assert!(
        wire["quantization"]["maxInputShift"]
            .as_f64()
            .unwrap()
            .is_sign_negative()
    );
    assert!(
        !normalized["quantization"]["maxInputShift"]
            .as_f64()
            .unwrap()
            .is_sign_negative()
    );
    let mut patch = protocol_patch();
    patch.band_svg[0][0] = -0.;
    assert!(patch.finite(32, 32).is_err());
}

#[test]
fn source7_whole_plan_typed_all_fields_and_node_bridge_observable() {
    let bytes = source7_fixed_png();
    let options = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::band_source::create(&bytes, &options, 3)
        .unwrap()
        .unwrap();
    let m = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .band_source
        .as_ref()
        .unwrap();
    assert_eq!(m.version, 3);
    assert!(m.parent_work_before_whole > 0);
    assert!(m.parent_work_used > m.parent_work_before_whole + m.generator_work_used);
    assert_eq!(
        m.whole_plan.generator_version,
        bright_island_generator::whole::VERSION
    );
    let raw = serde_json::to_value(m).unwrap();
    let after: crate::flat_logo::BandSource = serde_json::from_value(node_bridge(&raw)).unwrap();
    assert_eq!(
        serde_json::to_vec(m).unwrap(),
        serde_json::to_vec(&after).unwrap()
    );
    let mut unknown = raw.clone();
    unknown["wholePlan"]["unknown"] = serde_json::json!(1);
    assert!(serde_json::from_value::<crate::flat_logo::BandSource>(unknown).is_err());
    for path in [
        "/generatorWorkUsed",
        "/parentWorkBeforeWhole",
        "/parentWorkUsed",
        "/observations/raw_records",
        "/observations/nested_units",
        "/observations/estimated_bytes",
        "/wholePlan/counts/edges",
        "/wholePlan/targets/0/0",
        "/wholePlan/groups/0/0/0",
        "/wholePlan/preparation_work_before_plan",
    ] {
        let mut changed = raw.clone();
        let slot = changed.pointer_mut(path).unwrap();
        *slot = serde_json::json!(slot.as_u64().unwrap() + 1);
        let altered: crate::flat_logo::BandSource = serde_json::from_value(changed).unwrap();
        assert_ne!(
            serde_json::to_vec(m).unwrap(),
            serde_json::to_vec(&altered).unwrap(),
            "ignored {path}"
        );
        let mut rejected = doc.clone();
        rejected.flat_profile.as_mut().unwrap().band_source = Some(altered);
        assert!(
            crate::trace::verify_source(&rejected, &bytes).is_err(),
            "PNG replay ignored {path}"
        );
    }
}

#[test]
fn source7_real_node_options_negative_zero_rejects_positive_zero_allowed() {
    let mut options = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![crate::Region {
            x: 0.,
            y: 0.,
            width: 2.,
            height: 2.,
        }],
    };
    crate::band_source::valid_options(&options, 32, 32).unwrap();
    options.protected_regions[0].x = -0.;
    assert!(crate::band_source::valid_options(&options, 32, 32).is_err());
    let raw = serde_json::to_value(&options).unwrap();
    let after: document::Options = serde_json::from_value(node_bridge(&raw)).unwrap();
    assert!(options.protected_regions[0].x.is_sign_negative());
    assert!(!after.protected_regions[0].x.is_sign_negative());
    crate::band_source::valid_options(&after, 32, 32).unwrap();
}

#[test]
fn source7_certificate_options_and_regions_unknown_reject_legacy_domain_unchanged() {
    let bytes = source7_fixed_png();
    let options = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![crate::Region {
            x: 0.,
            y: 0.,
            width: 2.,
            height: 2.,
        }],
    };
    let doc = crate::band_source::create(&bytes, &options, 3)
        .unwrap()
        .unwrap();
    let marker = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .band_source
        .as_ref()
        .unwrap();
    let raw = serde_json::to_value(marker).unwrap();
    let after: crate::flat_logo::BandSource = serde_json::from_value(node_bridge(&raw)).unwrap();
    assert_eq!(
        serde_json::to_vec(marker).unwrap(),
        serde_json::to_vec(&after).unwrap()
    );
    for path in ["/options", "/options/protectedRegions/0"] {
        let mut bad = raw.clone();
        bad.pointer_mut(path)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .insert(
                "undocumentedCertificateField".into(),
                serde_json::json!(null),
            );
        assert!(
            serde_json::from_value::<crate::flat_logo::BandSource>(bad.clone()).is_err(),
            "{path}"
        );
        let mut wire = serde_json::to_value(&doc).unwrap();
        wire["flatProfile"]["bandSource"] = bad;
        assert!(
            serde_json::from_value::<document::Document>(wire).is_err(),
            "Doc certificate path {path}"
        );
    }
    let legacy = serde_json::json!({"tolerance":0.5,"protectDetails":true,"protectedRegions":[{"x":0,"y":0,"width":2,"height":2,"legacyUnknown":true}],"legacyUnknown":true});
    assert!(serde_json::from_value::<document::Options>(legacy).is_ok());
    assert_eq!(
        serde_json::to_string(&options).unwrap(),
        r#"{"tolerance":0.5,"protectDetails":true,"protectedRegions":[{"x":0.0,"y":0.0,"width":2.0,"height":2.0}]}"#
    );
    crate::trace::verify_source(&doc, &bytes).unwrap();
}

#[test]
fn source7_certificate_strict_options_required_fields_and_types() {
    let bytes = source7_fixed_png();
    let options = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let doc = crate::band_source::create(&bytes, &options, 3)
        .unwrap()
        .unwrap();
    let raw = serde_json::to_value(
        doc.flat_profile
            .as_ref()
            .unwrap()
            .band_source
            .as_ref()
            .unwrap(),
    )
    .unwrap();
    for name in ["tolerance", "protectDetails", "protectedRegions"] {
        let mut bad = raw.clone();
        bad["options"].as_object_mut().unwrap().remove(name);
        assert!(
            serde_json::from_value::<crate::flat_logo::BandSource>(bad).is_err(),
            "missing {name}"
        );
    }
    for (name, value) in [
        ("tolerance", serde_json::json!("0.5")),
        ("protectDetails", serde_json::json!(1)),
        ("protectedRegions", serde_json::json!({})),
    ] {
        let mut bad = raw.clone();
        bad["options"][name] = value;
        assert!(
            serde_json::from_value::<crate::flat_logo::BandSource>(bad).is_err(),
            "type {name}"
        );
    }
    let mut integer = raw;
    integer["options"]["tolerance"] = serde_json::json!(1);
    let parsed: crate::flat_logo::BandSource = serde_json::from_value(integer).unwrap();
    assert_eq!(parsed.options.tolerance, 1.0);
}
