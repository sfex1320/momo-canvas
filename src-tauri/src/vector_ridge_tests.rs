//! 来源6长期协议回归；直接调用产品函数，不复制能力或文档校验实现。
use super::*;

fn provenance() -> InkvecProvenance {
    InkvecProvenance {
        version: "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build18-ridge-guided-source-v2"
            .into(),
        sha256: "a".repeat(64),
    }
}

fn capabilities() -> serde_json::Value {
    serde_json::json!({
        "workerVersion":provenance().version,"sha256":"a".repeat(64),
        "flatProfileVersion":5,"capabilities":{
            "continuousMaterialSource":true,
            "continuousMaterialSourceRecipe":"native-two-material-center-ms-v1",
            "ridgeGuidedSource":{
                "profileVersion":6,"markerVersion":2,
                "recipe":"native-two-material-ridge-guided-ms-v2",
                "rootRecipe":"native-certified-root-piecewise-unique-v3"
            }
        }
    })
}

fn profile() -> serde_json::Value {
    let h = "a".repeat(64);
    serde_json::json!({
        "version":6,"colors":2,"pinnedSamples":0,"maxPinShift":0.,"sourceRepairs":[],
        "ridgeGuidedSource":{
            "version":2,"recipe":"native-two-material-ridge-guided-ms-v2",
            "coordinateVersion":1,"width":17,"height":17,"threshold":0.5,
            "materialRgb":[[0.,0.,0.],[1.,1.,1.]],
            "backgroundInk":0,"foregroundInk":1,"brightTargetHigh":true,
            "sourceSha256":h,"scalarF64Sha256":h,"guideGraphSha256":h,
            "baselineOriginalSegmentsSha256":h,"geometrySha256":h,"pixelClassSha256":h,
            "candidateCount":0,"saddles":[],"protectedRegions":[],
            "ringCount":1,"boundarySegments":4
        }
    })
}

#[test]
fn capability_requires_same_executable_identity_and_complete_recipe() {
    let p = provenance();
    let v = capabilities();
    assert!(ridge_source_capability(&v, &p).unwrap());
    let mut a = v.clone();
    a.as_object_mut().unwrap().remove("capabilities");
    assert!(!ridge_source_capability(&a, &p).unwrap());
    let mut a = v.clone();
    a["capabilities"]["ridgeGuidedSource"] = false.into();
    assert!(!ridge_source_capability(&a, &p).unwrap());
    for value in [
        serde_json::json!(true),
        serde_json::json!(null),
        serde_json::json!("true"),
        serde_json::json!([]),
    ] {
        let mut a = v.clone();
        a["capabilities"]["ridgeGuidedSource"] = value;
        assert!(ridge_source_capability(&a, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(5)),
        ("markerVersion", serde_json::json!(1)),
        ("recipe", serde_json::json!("old")),
        ("rootRecipe", serde_json::json!("old")),
        ("profileVersion", serde_json::json!("6")),
        ("unknown", serde_json::json!(true)),
    ] {
        let mut a = v.clone();
        a["capabilities"]["ridgeGuidedSource"][key] = value;
        assert!(ridge_source_capability(&a, &p).is_err(), "{key}");
    }
    for key in ["sha256", "workerVersion"] {
        let mut a = v.clone();
        a[key] = serde_json::json!("wrong");
        assert!(ridge_source_capability(&a, &p).is_err());
    }
    for value in [
        serde_json::json!("x"),
        serde_json::json!([]),
        serde_json::json!(null),
    ] {
        let mut a = v.clone();
        a["capabilities"] = value;
        assert!(ridge_source_capability(&a, &p).is_err());
    }
}

#[test]
fn source_profile_is_immutable_and_refuses_mixed_or_outside_evidence() {
    let p = profile();
    assert!(unchanged_flat_profile(&p, &p));
    let d = serde_json::json!({
        "width":17,"height":17,"sourceHash":"a".repeat(64),"flatProfile":p
    });
    assert!(validate_ridge_document(&d).is_ok());
    for (key, value) in [
        (
            "sourceBoundaryFallback",
            serde_json::json!("pixel-label-grid-v1"),
        ),
        ("sourceHash", serde_json::json!("b".repeat(64))),
        ("width", serde_json::json!(18)),
    ] {
        let mut a = d.clone();
        a[key] = value;
        assert!(validate_ridge_document(&a).is_err(), "{key}");
    }
    for (key, value) in [
        ("version", serde_json::json!(1)),
        ("unknown", serde_json::json!(1)),
        ("width", serde_json::json!(18)),
    ] {
        let mut a = p.clone();
        a["ridgeGuidedSource"][key] = value;
        assert!(!unchanged_flat_profile(&p, &a));
    }
    for r in [
        serde_json::json!({"x":-1,"y":0,"width":1,"height":1}),
        serde_json::json!({"x":0,"y":0,"width":0,"height":1}),
        serde_json::json!({"x":16,"y":0,"width":2,"height":1}),
    ] {
        let mut a = p.clone();
        a["ridgeGuidedSource"]["protectedRegions"] = serde_json::json!([r]);
        assert!(!unchanged_flat_profile(&a, &a));
    }
    let mut a = p;
    a["continuousSource"] = serde_json::json!({});
    assert!(!unchanged_flat_profile(&a, &a));
}

fn png(alpha: u8) -> Vec<u8> {
    let im = image::RgbaImage::from_pixel(7, 7, image::Rgba([200, 100, 30, alpha]));
    let mut b = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut b, image::ImageFormat::Png)
        .unwrap();
    b.into_inner()
}

#[test]
fn input_eligibility_preserves_transparency_and_honors_cancel() {
    let cancel = AtomicBool::new(false);
    assert!(ridge_input_opaque_png(&png(255), &cancel).unwrap());
    for alpha in [0, 1, 254] {
        assert!(!ridge_input_opaque_png(&png(alpha), &cancel).unwrap());
    }
    assert!(!ridge_input_opaque_png(b"not PNG", &cancel).unwrap());
    assert!(ridge_input_opaque_png(&png(255), &AtomicBool::new(true)).is_err());
}

#[test]
#[ignore = "显式提供MOMO_VECTOR_RIDGE_WORKER_EXE验收真实来源6 trace/refit与后加保护"]
fn real_source6_roundtrip_keeps_point_hole_and_source_snapshot() {
    let exe = PathBuf::from(std::env::var("MOMO_VECTOR_RIDGE_WORKER_EXE").unwrap());
    let verified = worker_provenance(&exe).unwrap();
    assert!(worker_ridge_source_capability(&exe, &verified).unwrap());
    let mut image = image::RgbaImage::from_pixel(41, 41, image::Rgba([230, 220, 190, 255]));
    for y in 4..37 {
        for x in 4..37 {
            if (x as f64 - 20.1).hypot(y as f64 - 20.3) < 13.7 {
                image.put_pixel(x, y, image::Rgba([182, 60, 45, 255]));
            }
        }
    }
    image.put_pixel(20, 20, image::Rgba([230, 220, 190, 255]));
    image.put_pixel(2, 2, image::Rgba([182, 60, 45, 255]));
    let mut encoded = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut encoded, image::ImageFormat::Png)
        .unwrap();
    let bytes = encoded.into_inner();
    let base = Path::new(env!("OUT_DIR")).join(format!(
        "source6_real_{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let trace = base.join("trace");
    let local = base.join("refit");
    std::fs::create_dir_all(&trace).unwrap();
    std::fs::create_dir(&local).unwrap();
    let mut config: VectorRebuildConfig = serde_json::from_value(serde_json::json!({
        "engine":"inkvec-constrained","operation":"trace","tolerance":0.5,
        "protectDetails":true,"flatColors":2
    }))
    .unwrap();
    let cancel = AtomicBool::new(false);
    let before = run_worker(&exe, &trace, &bytes, &config, &cancel).unwrap();
    let request: serde_json::Value =
        serde_json::from_slice(&std::fs::read(trace.join("request.json")).unwrap()).unwrap();
    assert_eq!(request["ridgeGuidedSource"], true);
    assert!(request.get("continuousMaterialSource").is_none());
    let profile = &before.document["flatProfile"];
    assert_eq!(profile["version"], 6);
    assert_eq!(profile["ridgeGuidedSource"]["version"], 2);
    assert_eq!(profile["ridgeGuidedSource"]["ringCount"], 3);
    assert_eq!(before.document["faces"].as_array().unwrap().len(), 4);
    let face = before
        .objects
        .iter()
        .filter(|o| o.fill.as_deref() == Some("#b63c2d"))
        .max_by_key(|o| o.path.as_ref().map_or(0, String::len))
        .unwrap();
    config.operation = "refit".into();
    config.selected_faces = vec![face.id.clone()];
    config.document = Some(before.document.clone());
    config.protected_regions = vec![VectorProtectedRegion {
        id: None,
        x: 10.,
        y: 10.,
        width: 3.,
        height: 3.,
    }];
    let after = run_worker(&exe, &local, &bytes, &config, &cancel).unwrap();
    let request: serde_json::Value =
        serde_json::from_slice(&std::fs::read(local.join("request.json")).unwrap()).unwrap();
    assert!(request.get("ridgeGuidedSource").is_none());
    assert!(request.get("continuousMaterialSource").is_none());
    assert!(unchanged_flat_profile(
        profile,
        &after.document["flatProfile"]
    ));
    assert!(unchanged_faces(
        &before.document["faces"],
        &after.document["faces"]
    ));
    let a = before.document["edges"].as_array().unwrap();
    let b = after.document["edges"].as_array().unwrap();
    assert_eq!(a.len(), b.len());
    for (a, b) in a.iter().zip(b) {
        assert_eq!(a["sourcePoints"], b["sourcePoints"]);
        assert_eq!(a["startNode"], b["startNode"]);
        assert_eq!(a["endNode"], b["endNode"]);
    }
    assert_eq!(
        after.document["generation"].as_u64(),
        before.document["generation"].as_u64().map(|n| n + 1)
    );
    assert_eq!(after.quality.status, "NEEDS_REVIEW");
    assert!(audit_svg(&after.svg).is_ok());
    eprintln!("来源6真实宿主闭环证据：{}", base.display());
}

#[test]
fn source6_build22_requires_verified_representation_and_exact_identity() {
    let p = InkvecProvenance { version: "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build22-source6-minimal-verified-cli-pending-review".into(), sha256: "a".repeat(64) };
    let mut v = capabilities();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(ridge_source_capability(&v, &p).unwrap());
    for key in [
        "enabled",
        "recipe",
        "postTraceBudgetTakeover",
        "source8Approved",
        "qualityStatus",
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"]
            .as_object_mut()
            .unwrap()
            .remove(key);
        assert!(ridge_source_capability(&bad, &p).is_err(), "missing {key}");
    }
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("enabled", serde_json::json!("true")),
        ("recipe", serde_json::json!("old")),
        ("postTraceBudgetTakeover", serde_json::json!(false)),
        ("postTraceBudgetTakeover", serde_json::json!(1)),
        ("source8Approved", serde_json::json!(true)),
        ("source8Approved", serde_json::json!("false")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("qualityStatus", serde_json::json!(null)),
        ("extra", serde_json::json!(false)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err(), "wrong {key}");
    }
    for value in [
        serde_json::json!(true),
        serde_json::json!([]),
        serde_json::json!(null),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(ridge_source_capability(&bad, &p).is_err());
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(7)),
        ("markerVersion", serde_json::json!(3)),
        ("rootRecipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["ridgeGuidedSource"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for version in [provenance().version, band_profile::WORKER_VERSION.into()] {
        let old = InkvecProvenance {
            version,
            sha256: "a".repeat(64),
        };
        let mut old_value = capabilities();
        old_value["workerVersion"] = serde_json::json!(old.version);
        assert!(ridge_source_capability(&old_value, &old).unwrap());
    }
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(ridge_source_capability(&bad, &unknown).is_err());
}

#[test]
fn source6_build22_invalid_representation_cannot_hide_behind_disabled_capabilities() {
    let p = InkvecProvenance { version: band_profile::VERIFIED_WORKER_VERSION.into(), sha256: "a".repeat(64) };
    let representation = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    for missing in [false, true] {
        let mut valid = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256,"capabilities":{"verifiedSource6Representation":representation,"ridgeGuidedSource":false,"bandGuidedSource":false}});
        if missing { let caps=valid["capabilities"].as_object_mut().unwrap();caps.remove("ridgeGuidedSource");caps.remove("bandGuidedSource"); }
        assert!(!ridge_source_capability(&valid,&p).unwrap());
        assert!(!band_source_capability(&valid,&p).unwrap());
        for bad in [serde_json::json!({"enabled":false,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"}), serde_json::Value::Null] {
            let mut invalid=valid.clone();invalid["capabilities"]["verifiedSource6Representation"]=bad;
            assert!(ridge_source_capability(&invalid,&p).is_err());
            assert!(band_source_capability(&invalid,&p).is_err());
        }
        let mut invalid=valid.clone();invalid["capabilities"].as_object_mut().unwrap().remove("verifiedSource6Representation");
        assert!(ridge_source_capability(&invalid,&p).is_err());
        assert!(band_source_capability(&invalid,&p).is_err());
    }
    let no_caps=serde_json::json!({"workerVersion":p.version,"sha256":p.sha256});
    assert!(ridge_source_capability(&no_caps,&p).is_err());
    assert!(band_source_capability(&no_caps,&p).is_err());
}
// build23沿用完整严格断言，旧22/20/18控制原样保留。

#[test]
fn source6_build23_requires_verified_representation_and_exact_identity() {
    let p = InkvecProvenance { version: "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build23-source4-global-verified-source6-cli-pending-review".into(), sha256: "a".repeat(64) };
    let mut v = capabilities();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(ridge_source_capability(&v, &p).unwrap());
    for key in [
        "enabled",
        "recipe",
        "postTraceBudgetTakeover",
        "source8Approved",
        "qualityStatus",
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"]
            .as_object_mut()
            .unwrap()
            .remove(key);
        assert!(ridge_source_capability(&bad, &p).is_err(), "missing {key}");
    }
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("enabled", serde_json::json!("true")),
        ("recipe", serde_json::json!("old")),
        ("postTraceBudgetTakeover", serde_json::json!(false)),
        ("postTraceBudgetTakeover", serde_json::json!(1)),
        ("source8Approved", serde_json::json!(true)),
        ("source8Approved", serde_json::json!("false")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("qualityStatus", serde_json::json!(null)),
        ("extra", serde_json::json!(false)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err(), "wrong {key}");
    }
    for value in [
        serde_json::json!(true),
        serde_json::json!([]),
        serde_json::json!(null),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(ridge_source_capability(&bad, &p).is_err());
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(7)),
        ("markerVersion", serde_json::json!(3)),
        ("rootRecipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["ridgeGuidedSource"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for version in [provenance().version, band_profile::WORKER_VERSION.into()] {
        let old = InkvecProvenance {
            version,
            sha256: "a".repeat(64),
        };
        let mut old_value = capabilities();
        old_value["workerVersion"] = serde_json::json!(old.version);
        assert!(ridge_source_capability(&old_value, &old).unwrap());
    }
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(ridge_source_capability(&bad, &unknown).is_err());
}

#[test]
fn source6_build23_invalid_representation_cannot_hide_behind_disabled_capabilities() {
    let p = InkvecProvenance {
        version: band_profile::GLOBAL_VERIFIED_WORKER_VERSION.into(),
        sha256: "a".repeat(64),
    };
    let representation = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    for missing in [false, true] {
        let mut valid = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256,"capabilities":{"verifiedSource6Representation":representation,"ridgeGuidedSource":false,"bandGuidedSource":false}});
        if missing {
            let caps = valid["capabilities"].as_object_mut().unwrap();
            caps.remove("ridgeGuidedSource");
            caps.remove("bandGuidedSource");
        }
        assert!(!ridge_source_capability(&valid, &p).unwrap());
        assert!(!band_source_capability(&valid, &p).unwrap());
        for bad in [
            serde_json::json!({"enabled":false,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"}),
            serde_json::Value::Null,
        ] {
            let mut invalid = valid.clone();
            invalid["capabilities"]["verifiedSource6Representation"] = bad;
            assert!(ridge_source_capability(&invalid, &p).is_err());
            assert!(band_source_capability(&invalid, &p).is_err());
        }
        let mut invalid = valid.clone();
        invalid["capabilities"]
            .as_object_mut()
            .unwrap()
            .remove("verifiedSource6Representation");
        assert!(ridge_source_capability(&invalid, &p).is_err());
        assert!(band_source_capability(&invalid, &p).is_err());
    }
    let no_caps = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256});
    assert!(ridge_source_capability(&no_caps, &p).is_err());
    assert!(band_source_capability(&no_caps, &p).is_err());
}
// build24保留全部严格能力断言和旧版本控制。
#[test]
fn source6_build24_requires_verified_representation_and_exact_identity() {
    let p = InkvecProvenance { version: "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build24-source4-global-protected-refit-verified-source6-cli-pending-review".into(), sha256: "a".repeat(64) };
    let mut v = capabilities();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(ridge_source_capability(&v, &p).unwrap());
    for key in [
        "enabled",
        "recipe",
        "postTraceBudgetTakeover",
        "source8Approved",
        "qualityStatus",
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"]
            .as_object_mut()
            .unwrap()
            .remove(key);
        assert!(ridge_source_capability(&bad, &p).is_err(), "missing {key}");
    }
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("enabled", serde_json::json!("true")),
        ("recipe", serde_json::json!("old")),
        ("postTraceBudgetTakeover", serde_json::json!(false)),
        ("postTraceBudgetTakeover", serde_json::json!(1)),
        ("source8Approved", serde_json::json!(true)),
        ("source8Approved", serde_json::json!("false")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("qualityStatus", serde_json::json!(null)),
        ("extra", serde_json::json!(false)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err(), "wrong {key}");
    }
    for value in [
        serde_json::json!(true),
        serde_json::json!([]),
        serde_json::json!(null),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(ridge_source_capability(&bad, &p).is_err());
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(7)),
        ("markerVersion", serde_json::json!(3)),
        ("rootRecipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["ridgeGuidedSource"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for version in [provenance().version, band_profile::WORKER_VERSION.into()] {
        let old = InkvecProvenance {
            version,
            sha256: "a".repeat(64),
        };
        let mut old_value = capabilities();
        old_value["workerVersion"] = serde_json::json!(old.version);
        assert!(ridge_source_capability(&old_value, &old).unwrap());
    }
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(ridge_source_capability(&bad, &unknown).is_err());
}
#[test]
fn source6_build24_invalid_representation_cannot_hide_behind_disabled_capabilities() {
    let p = InkvecProvenance {
        version: band_profile::PROTECTED_REFIT_VERIFIED_WORKER_VERSION.into(),
        sha256: "a".repeat(64),
    };
    let representation = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    for missing in [false, true] {
        let mut valid = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256,"capabilities":{"verifiedSource6Representation":representation,"ridgeGuidedSource":false,"bandGuidedSource":false}});
        if missing {
            let caps = valid["capabilities"].as_object_mut().unwrap();
            caps.remove("ridgeGuidedSource");
            caps.remove("bandGuidedSource");
        }
        assert!(!ridge_source_capability(&valid, &p).unwrap());
        assert!(!band_source_capability(&valid, &p).unwrap());
        for bad in [
            serde_json::json!({"enabled":false,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"}),
            serde_json::Value::Null,
        ] {
            let mut invalid = valid.clone();
            invalid["capabilities"]["verifiedSource6Representation"] = bad;
            assert!(ridge_source_capability(&invalid, &p).is_err());
            assert!(band_source_capability(&invalid, &p).is_err());
        }
        let mut invalid = valid.clone();
        invalid["capabilities"]
            .as_object_mut()
            .unwrap()
            .remove("verifiedSource6Representation");
        assert!(ridge_source_capability(&invalid, &p).is_err());
        assert!(band_source_capability(&invalid, &p).is_err());
    }
    let no_caps = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256});
    assert!(ridge_source_capability(&no_caps, &p).is_err());
    assert!(band_source_capability(&no_caps, &p).is_err());
}
// build25严格版本协商；原测试与断言全部保留。
#[test]
fn source6_build25_requires_verified_representation_and_exact_identity() {
    let p = InkvecProvenance { version: "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review".into(), sha256: "a".repeat(64) };
    let mut v = capabilities();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(ridge_source_capability(&v, &p).unwrap());
    for key in [
        "enabled",
        "recipe",
        "postTraceBudgetTakeover",
        "source8Approved",
        "qualityStatus",
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"]
            .as_object_mut()
            .unwrap()
            .remove(key);
        assert!(ridge_source_capability(&bad, &p).is_err(), "missing {key}");
    }
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("enabled", serde_json::json!("true")),
        ("recipe", serde_json::json!("old")),
        ("postTraceBudgetTakeover", serde_json::json!(false)),
        ("postTraceBudgetTakeover", serde_json::json!(1)),
        ("source8Approved", serde_json::json!(true)),
        ("source8Approved", serde_json::json!("false")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("qualityStatus", serde_json::json!(null)),
        ("extra", serde_json::json!(false)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err(), "wrong {key}");
    }
    for value in [
        serde_json::json!(true),
        serde_json::json!([]),
        serde_json::json!(null),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(ridge_source_capability(&bad, &p).is_err());
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(7)),
        ("markerVersion", serde_json::json!(3)),
        ("rootRecipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["ridgeGuidedSource"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    for version in [provenance().version, band_profile::WORKER_VERSION.into()] {
        let old = InkvecProvenance {
            version,
            sha256: "a".repeat(64),
        };
        let mut old_value = capabilities();
        old_value["workerVersion"] = serde_json::json!(old.version);
        assert!(ridge_source_capability(&old_value, &old).unwrap());
    }
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(ridge_source_capability(&bad, &unknown).is_err());
}
#[test]
fn source6_build25_invalid_representation_cannot_hide_behind_disabled_capabilities() {
    let p = InkvecProvenance {
        version: "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review".into(),
        sha256: "a".repeat(64),
    };
    let representation = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    for missing in [false, true] {
        let mut valid = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256,"capabilities":{"verifiedSource6Representation":representation,"ridgeGuidedSource":false,"bandGuidedSource":false}});
        if missing {
            let caps = valid["capabilities"].as_object_mut().unwrap();
            caps.remove("ridgeGuidedSource");
            caps.remove("bandGuidedSource");
        }
        assert!(!ridge_source_capability(&valid, &p).unwrap());
        assert!(!band_source_capability(&valid, &p).unwrap());
        for bad in [
            serde_json::json!({"enabled":false,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"}),
            serde_json::Value::Null,
        ] {
            let mut invalid = valid.clone();
            invalid["capabilities"]["verifiedSource6Representation"] = bad;
            assert!(ridge_source_capability(&invalid, &p).is_err());
            assert!(band_source_capability(&invalid, &p).is_err());
        }
        let mut invalid = valid.clone();
        invalid["capabilities"]
            .as_object_mut()
            .unwrap()
            .remove("verifiedSource6Representation");
        assert!(ridge_source_capability(&invalid, &p).is_err());
        assert!(band_source_capability(&invalid, &p).is_err());
    }
    let no_caps = serde_json::json!({"workerVersion":p.version,"sha256":p.sha256});
    assert!(ridge_source_capability(&no_caps, &p).is_err());
    assert!(band_source_capability(&no_caps, &p).is_err());
}

#[test]
fn source6_build25_case_alias_sha_and_near_version_are_rejected() {
    let p=InkvecProvenance{version:"momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review".into(),sha256:"a".repeat(64)};
    let mut v = capabilities();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(ridge_source_capability(&v, &p).unwrap());
    for (key, value) in [
        ("sha256", serde_json::json!("A".repeat(64))),
        ("workerVersion", serde_json::json!(p.version.to_uppercase())),
    ] {
        let mut bad = v.clone();
        bad[key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    let mut bad = v.clone();
    let m = bad["capabilities"]["ridgeGuidedSource"]
        .as_object_mut()
        .unwrap();
    let profile = m.remove("profileVersion").unwrap();
    m.insert("ProfileVersion".into(), profile);
    assert!(ridge_source_capability(&bad, &p).is_err());
    for (key, value) in [
        ("qualityStatus", serde_json::json!("needs_review")),
        ("Enabled", serde_json::json!(true)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(ridge_source_capability(&bad, &p).is_err());
    }
    let near = InkvecProvenance {
        version: format!("{}-near", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(near.version);
    assert!(ridge_source_capability(&bad, &near).is_err());
}
