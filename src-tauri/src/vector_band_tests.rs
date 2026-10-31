//! 来源7宿主协议控制；显式固定合成PNG闭环不构成真实图品质验收。
use super::*;
use sha2::{Digest, Sha256};
fn h() -> String {
    "a".repeat(64)
}
fn band_provenance() -> InkvecProvenance {
    InkvecProvenance {
        version: band_profile::WORKER_VERSION.into(),
        sha256: h(),
    }
}
fn band_cap() -> serde_json::Value {
    serde_json::json!({"workerVersion":band_profile::WORKER_VERSION,"sha256":h(),"capabilities":{"bandGuidedSource":{"profileVersion":7,"markerVersion":3,"recipe":band_profile::RECIPE}}})
}
fn source7() -> serde_json::Value {
    let mut plan = serde_json::json!({"version":1,"resource_recipe":"whole-fixed32-h8192m-600s-record256m-v1","generator_version":"native-bright-island-band-generator-whole-v1-core32","native_version":"native-local-ridge-proposals-v2-sparse16-v1","rgba_sha256":h(),"parent_bytes_sha256":h(),"declared_parent_source_hash":h(),"style_sha256":h(),"options_sha256":h(),"width":17,"height":17,"counts":{"pixels":289,"rgba_bytes":1156,"parent_bytes":100,"edges":3,"faces":3,"source_and_fit_points":27,"targets":1,"groups":1},"targets":[[0,0]],"groups":[[[0,0]]],"capacity":0,"hard_max":8192000000u64,"preparation_work_before_plan":1000,"max_seconds":600,"native_local_work":64000000,"native_local_seconds":90,"max_native_records":1000000,"max_nested_units":8000000,"max_observation_bytes":268435456,"global_raw_cap":100000,"global_guide_cap":400000,"global_width_sample_cap":100000});
    // 固定独立fixture容量，由brief的资源合同计数，不是实际完成成本。
    plan["capacity"] = serde_json::json!(473887440u64);
    let typed: band_profile::BandWholePlan = serde_json::from_value(plan.clone()).unwrap();
    let planhash = format!("{:x}", Sha256::digest(serde_json::to_vec(&typed).unwrap()));
    let patch = serde_json::json!({"parentBytesSha256":h(),"retiredEdges":[1],"retiredFaces":[1],"lineage":{"newEdge":1,"oldWhiteFaces":[1],"overlaySources":[{"role":"Foreground","ring":0,"edge":0,"a":[0,0],"b":[1,1]}],"newSegments":[{"a":[0,0],"b":[1,1],"sourceBitset":["1000000000000001","0000000000000000","0000000000000000","0000000000000000","0000000000000000","0000000000000000","0000000000000000","0000000000000000"]}]},"quantization":{"recipe":"local-Q2^20-nearest-only-retired-islands-and-band-v1","maxInputShift":0.0,"outputIntersectionErrorBound":null,"unaffectedGeometryQuantized":false},"bandSvg":[[1.0,1.0],[2.0,1.0],[1.0,2.0]],"chainRawIds":[1,2],"oldFaceToNew":[0,1],"oldEdgeToNew":[0,null]});
    serde_json::json!({"version":3,"recipe":band_profile::RECIPE,"parentRecipe":"source4-verified-source-line-parent-v1","generatorVersion":"native-bright-island-band-generator-whole-v1-core32","generatorLibSha256":"955352af8cf0717803aa8fd3e288552008afb6ca5b853b8edcc70e8d03b65051","wholePlan":plan,"wholePlanSha256":planhash,"generatorWorkUsed":2000,"parentWorkBeforeWhole":100,"parentWorkUsed":2100,"observations":{"raw_records":10,"nested_units":64,"estimated_bytes":2048},"sourceSha256":h(),"parentSourceSha256":h(),"parentBytesSha256":h(),"generatorSha256":h(),"geometrySha256":h(),"options":{"tolerance":0.5,"protectDetails":true,"protectedRegions":[]},"colors":4,"proposalCount":1,"unknownCount":2,"patches":[patch],"oldFaceToNew":[0,1],"oldEdgeToNew":[0,null]})
}
fn profile7() -> serde_json::Value {
    serde_json::json!({"version":7,"colors":4,"pinnedSamples":0,"maxPinShift":0.0,"sourceRepairs":[],"bandSource":source7()})
}
#[test]
fn source7_capability_requires_strict_same_executable_identity() {
    let a = band_cap();
    let p = band_provenance();
    assert!(band_source_capability(&a, &p).unwrap());
    for k in ["profileVersion", "markerVersion", "recipe"] {
        let mut b = a.clone();
        b["capabilities"]["bandGuidedSource"]
            .as_object_mut()
            .unwrap()
            .remove(k);
        assert!(band_source_capability(&b, &p).is_err());
    }
    for (k, v) in [
        ("profileVersion", serde_json::json!("7")),
        ("markerVersion", serde_json::json!(2)),
        ("extra", serde_json::json!(null)),
    ] {
        let mut b = a.clone();
        b["capabilities"]["bandGuidedSource"][k] = v;
        assert!(band_source_capability(&b, &p).is_err());
    }
    let mut b = a.clone();
    b["sha256"] = serde_json::json!("b".repeat(64));
    assert!(band_source_capability(&b, &p).is_err());
    let mut b = a.clone();
    b["workerVersion"] = serde_json::json!(format!("{}-other", p.version));
    assert!(band_source_capability(&b, &p).is_err());
    let mut b = a.clone();
    b["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("bandGuidedSource");
    assert!(!band_source_capability(&b, &p).unwrap());
    b["capabilities"]["bandGuidedSource"] = serde_json::json!(false);
    assert!(!band_source_capability(&b, &p).unwrap());
}
#[test]
fn source7_typed_profile_exact_fields_and_document_binding() {
    let a = profile7();
    let parsed: band_profile::BandSource = serde_json::from_value(a["bandSource"].clone()).unwrap();
    assert!(parsed.finite(17, 17));
    assert!(unchanged_flat_profile(&a, &a));
    let mut doc = serde_json::json!({"width":17,"height":17,"sourceHash":h(),"flatProfile":a});
    assert!(validate_ridge_document(&doc).is_ok());
    doc["sourceHash"] = serde_json::json!("b".repeat(64));
    assert!(validate_ridge_document(&doc).is_err());
    doc["sourceHash"] = serde_json::json!(h());
    doc["sourceBoundaryFallback"] = serde_json::json!("old-pixels");
    assert!(validate_ridge_document(&doc).is_err());
    for path in [
        "/bandSource",
        "/bandSource/wholePlan",
        "/bandSource/wholePlan/counts",
        "/bandSource/observations",
        "/bandSource/patches/0",
        "/bandSource/patches/0/lineage",
        "/bandSource/patches/0/lineage/newSegments/0",
        "/bandSource/options",
    ] {
        let mut b = a.clone();
        b.pointer_mut(path)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .insert("unexpected".into(), serde_json::json!(null));
        assert!(!unchanged_flat_profile(&b, &b), "{path}");
    }
    for key in [
        "ridgeGuidedSource",
        "continuousSource",
        "sourceMeasurement",
        "cornerAuthority",
        "continuityAuthority",
        "pinRoundoff",
    ] {
        let mut b = a.clone();
        b[key] = serde_json::json!({});
        assert!(!unchanged_flat_profile(&b, &b));
    }
    let mut b = a.clone();
    b["bandSource"]["patches"][0]["bandSvg"][0][0] = serde_json::json!(1.0f64.next_up());
    assert!(!unchanged_flat_profile(&a, &b));
    let mut b = a.clone();
    b["bandSource"]["unknownCount"] = serde_json::json!(3);
    assert!(!unchanged_flat_profile(&a, &b));
    for path in [
        "/bandSource/patches/0/bandSvg/0/0",
        "/bandSource/patches/0/quantization/maxInputShift",
    ] {
        let mut b = a.clone();
        *b.pointer_mut(path).unwrap() = serde_json::json!(-0.0);
        assert!(!unchanged_flat_profile(&b, &b));
    }
    let mut b = a.clone();
    b["bandSource"]["options"]["protectedRegions"] =
        serde_json::json!([{"x":-0.0,"y":0.0,"width":1.0,"height":1.0}]);
    assert!(!unchanged_flat_profile(&b, &b));
    b["bandSource"]["options"]["protectedRegions"][0]["x"] = serde_json::json!(0.0);
    assert!(unchanged_flat_profile(&b, &b));
}
#[test]
fn source7_real_node_integer_kind_and_lossless_hex() {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let a = profile7();
    let mut c=Command::new("C:/Program Files/nodejs/node.exe").args(["-e","let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s))))"]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    c.stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&a).unwrap())
        .unwrap();
    let out = c.wait_with_output().unwrap();
    assert!(out.status.success());
    let b: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        b["bandSource"]["patches"][0]["bandSvg"][0][0].as_u64(),
        Some(1)
    );
    assert!(unchanged_flat_profile(&a, &b));
    assert_eq!(
        b["bandSource"]["patches"][0]["lineage"]["newSegments"][0]["sourceBitset"][0],
        "1000000000000001"
    );
    let parsed: band_profile::BandSource = serde_json::from_value(b["bandSource"].clone()).unwrap();
    assert_eq!(
        parsed.patches[0].lineage.new_segments[0].source_bitset[0].value(),
        (1u64 << 60) + 1
    );
}
#[test]
fn source7_retains_source6_on_new_exact_worker() {
    let p = band_provenance();
    let a = serde_json::json!({"workerVersion":p.version,"sha256":h(),"capabilities":{"ridgeGuidedSource":{"profileVersion":6,"markerVersion":2,"recipe":"native-two-material-ridge-guided-ms-v2","rootRecipe":"native-certified-root-piecewise-unique-v3"}}});
    assert!(ridge_source_capability(&a, &p).unwrap());
    let mut b = a.clone();
    b["capabilities"]["ridgeGuidedSource"]["rootRecipe"] = serde_json::json!("other");
    assert!(ridge_source_capability(&b, &p).is_err());
}
#[test]
fn source7_request_route_preserves_refit_palette_and_two_color_paths() {
    for colors in [3usize, 4, 16] {
        assert!(band_profile::request_eligible("trace", Some(colors), true));
        assert!(!band_profile::request_eligible("refit", Some(colors), true));
        assert!(!band_profile::request_eligible(
            "trace",
            Some(colors),
            false
        ));
    }
    for colors in [None, Some(0), Some(1), Some(2), Some(17)] {
        assert!(!band_profile::request_eligible("trace", colors, true));
    }
}
#[test]
fn source7_plan_rehash_cannot_hide_resource_or_group_violation() {
    let a = profile7();
    for (path, value) in [
        (
            "/bandSource/wholePlan/capacity",
            serde_json::json!(473887441u64),
        ),
        (
            "/bandSource/wholePlan/preparation_work_before_plan",
            serde_json::json!(64000001u64),
        ),
        ("/bandSource/wholePlan/counts/groups", serde_json::json!(2)),
        ("/bandSource/wholePlan/groups/0/0/0", serde_json::json!(16)),
        (
            "/bandSource/wholePlan/global_raw_cap",
            serde_json::json!(100001),
        ),
        (
            "/bandSource/observations/raw_records",
            serde_json::json!(1000001),
        ),
        ("/bandSource/parentWorkUsed", serde_json::json!(2099)),
        (
            "/bandSource/parentWorkBeforeWhole",
            serde_json::json!(u64::MAX),
        ),
    ] {
        let mut b = a.clone();
        *b.pointer_mut(path).unwrap() = value;
        let typed: band_profile::BandWholePlan =
            serde_json::from_value(b["bandSource"]["wholePlan"].clone()).unwrap();
        b["bandSource"]["wholePlanSha256"] = serde_json::json!(format!(
            "{:x}",
            Sha256::digest(serde_json::to_vec(&typed).unwrap())
        ));
        assert!(!unchanged_flat_profile(&b, &b), "{path}");
    }
    let mut b = a.clone();
    b["bandSource"]["wholePlan"]["rgba_sha256"] = serde_json::json!("b".repeat(64));
    assert!(!unchanged_flat_profile(&b, &b), "stale full plan SHA");
}

#[test]
#[ignore = "显式提供MOMO_VECTOR_BAND_WORKER_EXE及MOMO_VECTOR_BAND_FIXED_PNG运行真实宿主来源7闭环"]
fn real_source7_host_negotiates_trace_and_refits_authoritative_document() {
    let exe = PathBuf::from(std::env::var("MOMO_VECTOR_BAND_WORKER_EXE").unwrap());
    let input = PathBuf::from(std::env::var("MOMO_VECTOR_BAND_FIXED_PNG").unwrap());
    let bytes = std::fs::read(input).unwrap();
    assert_eq!(
        format!("{:x}", Sha256::digest(&bytes)),
        "049eb6859a34b613a12b5688ddaca69d0d3dd2d0a87e64d394a22cb1989b7d71",
        "只运行已留证的公开合成图，不读取客户素材"
    );
    let provenance = worker_provenance(&exe).unwrap();
    assert!(worker_band_source_capability(&exe, &provenance).unwrap());
    let base = Path::new(env!("OUT_DIR")).join(format!(
        "source7_real_{}_{}",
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
        "protectDetails":true,"flatColors":3
    }))
    .unwrap();
    let cancel = AtomicBool::new(false);
    let before = run_worker(&exe, &trace, &bytes, &config, &cancel).unwrap();
    let request: serde_json::Value =
        serde_json::from_slice(&std::fs::read(trace.join("request.json")).unwrap()).unwrap();
    assert_eq!(request["bandGuidedSource"], true);
    assert!(request.get("ridgeGuidedSource").is_none());
    assert_eq!(before.document["flatProfile"]["version"], 7);
    assert_eq!(before.document["flatProfile"]["bandSource"]["version"], 3);
    let old_edges = before.document["edges"].as_array().unwrap();
    let (selected, selected_face, protected_edge, protected_point) = before
        .objects
        .iter()
        .find_map(|object| {
            let face: u64 = object.id.strip_prefix("face-")?.parse().ok()?;
            let unrelated = old_edges.iter().any(|edge| {
                edge["left"].as_u64() != Some(face) && edge["right"].as_u64() != Some(face)
            });
            if !unrelated {
                return None;
            }
            old_edges.iter().find_map(|edge| {
                if edge["left"].as_u64() != Some(face) && edge["right"].as_u64() != Some(face) {
                    return None;
                }
                let points = edge["sourcePoints"].as_array()?;
                if points.len() < 20 {
                    return None;
                }
                let point = points[points.len() / 2].clone();
                let (x, y) = (point["x"].as_f64()?, point["y"].as_f64()?);
                (x > 1. && y > 1. && x < 63. && y < 63.).then_some((
                    object.id.clone(),
                    face,
                    edge["id"].as_u64()? as usize,
                    point,
                ))
            })
        })
        .expect("公开合成图必须实际包含可保护的目标边和未选中边");
    config.operation = "refit".into();
    config.selected_faces = vec![selected];
    config.document = Some(before.document.clone());
    // 宿主拒绝与已有来源矛盾的颜色数，不允许局部重算偷偷重分色。
    config.flat_colors = Some(2);
    config.protected_regions = vec![VectorProtectedRegion {
        id: None,
        x: protected_point["x"].as_f64().unwrap() - 0.125,
        y: protected_point["y"].as_f64().unwrap() - 0.125,
        width: 0.25,
        height: 0.25,
    }];
    let rejected_path = base.join("rejected-color-change");
    std::fs::create_dir(&rejected_path).unwrap();
    let rejected = run_worker(&exe, &rejected_path, &bytes, &config, &cancel);
    assert!(
        matches!(rejected, Err(ref message) if message.contains("局部重算主体色数必须与原文档一致"))
    );
    // 界面从原文档派生三色参数后，才运行真正的局部重算正例。
    config.flat_colors = Some(3);
    let after = run_worker(&exe, &local, &bytes, &config, &cancel).unwrap();
    let request: serde_json::Value =
        serde_json::from_slice(&std::fs::read(local.join("request.json")).unwrap()).unwrap();
    assert!(request.get("bandGuidedSource").is_none());
    assert!(request.get("ridgeGuidedSource").is_none());
    assert_eq!(
        request["options"]["protectedRegions"],
        serde_json::to_value(&config.protected_regions).unwrap(),
        "保护框必须实际传给worker"
    );
    assert!(unchanged_flat_profile(
        &before.document["flatProfile"],
        &after.document["flatProfile"]
    ));
    assert!(unchanged_faces(
        &before.document["faces"],
        &after.document["faces"]
    ));
    let old = before.document["edges"].as_array().unwrap();
    let new = after.document["edges"].as_array().unwrap();
    assert_eq!(old.len(), new.len());
    let mut untouched = 0;
    for (a, b) in old.iter().zip(new) {
        for key in [
            "sourcePoints",
            "startNode",
            "endNode",
            "left",
            "right",
            "closed",
        ] {
            assert_eq!(a[key], b[key], "局部重算不得改变来源字段{key}");
        }
        if a["left"].as_u64() != Some(selected_face) && a["right"].as_u64() != Some(selected_face) {
            assert_eq!(a, b, "未选中边的来源、Fit和元数据必须完整保持");
            untouched += 1;
        }
    }
    assert!(untouched > 0, "必须实际验证至少一条未选中边");
    let protected_fit = &new[protected_edge]["fit"];
    assert!(protected_fit["tolerance"].as_f64().unwrap() <= 0.25);
    assert!(
        protected_fit["start"] == protected_point
            || protected_fit["segments"]
                .as_array()
                .unwrap()
                .iter()
                .any(|segment| segment["to"] == protected_point),
        "保护框内真实来源点必须成为精确曲线锚点"
    );
    assert_eq!(
        after.document["generation"].as_u64(),
        before.document["generation"].as_u64().map(|n| n + 1)
    );
    assert_eq!(after.quality.status, "NEEDS_REVIEW");
    assert!(audit_svg(&after.svg).is_ok());
    eprintln!("来源7真实宿主闭环证据：{}", base.display());
}

#[test]
fn source7_build22_requires_verified_representation_and_preserves_old_policy() {
    let p=InkvecProvenance{version:"momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build22-source6-minimal-verified-cli-pending-review".into(),sha256:h()};
    let mut v = band_cap();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(band_source_capability(&v, &p).unwrap());
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(band_source_capability(&bad, &p).is_err());
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("recipe", serde_json::json!("old")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("extra", serde_json::json!(true)),
        ("source8Approved", serde_json::json!(true)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(6)),
        ("markerVersion", serde_json::json!(2)),
        ("profileVersion", serde_json::json!("7")),
        ("recipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["bandGuidedSource"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(band_source_capability(&bad, &p).is_err());
    }
    assert!(band_source_capability(&band_cap(), &band_provenance()).unwrap());
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(band_source_capability(&bad, &unknown).is_err());
    v["capabilities"]["bandGuidedSource"] = serde_json::json!(false);
    assert!(!band_source_capability(&v, &p).unwrap());
}
// build23沿用完整严格断言，旧22/20/18控制原样保留。

#[test]
fn source7_build23_requires_verified_representation_and_preserves_old_policy() {
    let p=InkvecProvenance{version:"momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build23-source4-global-verified-source6-cli-pending-review".into(),sha256:h()};
    let mut v = band_cap();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(band_source_capability(&v, &p).unwrap());
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(band_source_capability(&bad, &p).is_err());
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("recipe", serde_json::json!("old")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("extra", serde_json::json!(true)),
        ("source8Approved", serde_json::json!(true)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(6)),
        ("markerVersion", serde_json::json!(2)),
        ("profileVersion", serde_json::json!("7")),
        ("recipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["bandGuidedSource"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(band_source_capability(&bad, &p).is_err());
    }
    assert!(band_source_capability(&band_cap(), &band_provenance()).unwrap());
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(band_source_capability(&bad, &unknown).is_err());
    v["capabilities"]["bandGuidedSource"] = serde_json::json!(false);
    assert!(!band_source_capability(&v, &p).unwrap());
}
// build24保留全部严格能力断言和旧版本控制。
#[test]
fn source7_build24_requires_verified_representation_and_preserves_old_policy() {
    let p=InkvecProvenance{version:"momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build24-source4-global-protected-refit-verified-source6-cli-pending-review".into(),sha256:h()};
    let mut v = band_cap();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(band_source_capability(&v, &p).unwrap());
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(band_source_capability(&bad, &p).is_err());
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("recipe", serde_json::json!("old")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("extra", serde_json::json!(true)),
        ("source8Approved", serde_json::json!(true)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(6)),
        ("markerVersion", serde_json::json!(2)),
        ("profileVersion", serde_json::json!("7")),
        ("recipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["bandGuidedSource"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(band_source_capability(&bad, &p).is_err());
    }
    assert!(band_source_capability(&band_cap(), &band_provenance()).unwrap());
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(band_source_capability(&bad, &unknown).is_err());
    v["capabilities"]["bandGuidedSource"] = serde_json::json!(false);
    assert!(!band_source_capability(&v, &p).unwrap());
}
// build25严格版本协商；原测试与断言全部保留。
#[test]
fn source7_build25_requires_verified_representation_and_preserves_old_policy() {
    let p=InkvecProvenance{version:"momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review".into(),sha256:h()};
    let mut v = band_cap();
    v["workerVersion"] = serde_json::json!(p.version);
    v["capabilities"]["verifiedSource6Representation"] = serde_json::json!({"enabled":true,"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":true,"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"});
    assert!(band_source_capability(&v, &p).unwrap());
    let mut bad = v.clone();
    bad["capabilities"]
        .as_object_mut()
        .unwrap()
        .remove("verifiedSource6Representation");
    assert!(band_source_capability(&bad, &p).is_err());
    for (key, value) in [
        ("enabled", serde_json::json!(false)),
        ("recipe", serde_json::json!("old")),
        ("qualityStatus", serde_json::json!("PASS")),
        ("extra", serde_json::json!(true)),
        ("source8Approved", serde_json::json!(true)),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["verifiedSource6Representation"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for (key, value) in [
        ("profileVersion", serde_json::json!(6)),
        ("markerVersion", serde_json::json!(2)),
        ("profileVersion", serde_json::json!("7")),
        ("recipe", serde_json::json!("old")),
    ] {
        let mut bad = v.clone();
        bad["capabilities"]["bandGuidedSource"][key] = value;
        assert!(band_source_capability(&bad, &p).is_err());
    }
    for key in ["workerVersion", "sha256"] {
        let mut bad = v.clone();
        bad[key] = serde_json::json!("wrong");
        assert!(band_source_capability(&bad, &p).is_err());
    }
    assert!(band_source_capability(&band_cap(), &band_provenance()).unwrap());
    let unknown = InkvecProvenance {
        version: format!("{}-other", p.version),
        sha256: p.sha256.clone(),
    };
    let mut bad = v.clone();
    bad["workerVersion"] = serde_json::json!(unknown.version);
    assert!(band_source_capability(&bad, &unknown).is_err());
    v["capabilities"]["bandGuidedSource"] = serde_json::json!(false);
    assert!(!band_source_capability(&v, &p).unwrap());
}
