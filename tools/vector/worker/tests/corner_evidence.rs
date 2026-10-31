fn fixtures_dir() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/corner/base")
}
// 直接引用真实新模块。GT坐标只出现在验收断言，不传给检测函数。
#[path = "../src/corner_recovery.rs"]
mod corner_recovery;
use corner_recovery::*;
fn local_fixture(name: &str) -> Vec<u8> {
    std::fs::read(
        fixtures_dir()
            .parent()
            .unwrap()
            .join("r3")
            .join(format!("{name}.png")),
    )
    .unwrap()
}
#[test]
fn unrelated_distant_third_color_does_not_destroy_local_coverage_evidence() {
    let bytes = local_fixture("far-third-color");
    let r = propose_png(&bytes, [[0; 3], [255; 3]], &[], 16_000_000)
        .expect("无关远处第三色不可全图拒绝");
    assert!(
        r.candidates
            .iter()
            .any(|c| (c.tip.x - 12.).hypot(c.tip.y - 18.) <= 0.5)
    );
    verify_from_source(&bytes, [[0; 3], [255; 3]], &[], 16_000_000, &r).unwrap();
}
#[test]
fn unknown_training_or_heldout_and_foreign_component_never_become_zero_coverage() {
    for name in [
        "training-third-color",
        "heldout-third-color",
        "training-foreign-component",
    ] {
        let r = propose_png(&local_fixture(name), [[0; 3], [255; 3]], &[], 16_000_000);
        assert!(
            r.as_ref().map_or(true, |r| r.candidates.is_empty()),
            "{name}不能用缺失覆盖造尖角"
        );
    }
}
#[test]
fn local_gradients_and_low_contrast_are_not_relaxed_into_coverage_noise() {
    for name in ["chromatic-gradient", "achromatic-gradient"] {
        let r = propose_png(&local_fixture(name), [[0; 3], [255; 3]], &[], 16_000_000);
        assert!(
            r.as_ref().map_or(true, |r| r.candidates.is_empty()),
            "{name}不能按任意纹理降为噪声"
        );
    }
    assert!(
        propose_png(
            &local_fixture("low-contrast"),
            [[120; 3], [130; 3]],
            &[],
            16_000_000
        )
        .is_err()
    );
}
fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(
        std::path::Path::new(&fixtures_dir().display().to_string()).join(format!("{name}.png")),
    )
    .unwrap()
}
fn counter(name: &str) -> Vec<u8> {
    std::fs::read(
        std::path::Path::new(&fixtures_dir().display().to_string())
            .parent()
            .unwrap()
            .join("counter")
            .join(format!("{name}.png")),
    )
    .unwrap()
}
#[test]
fn independent_round_0075_cannot_be_hidden_by_best_smaller_radius() {
    let r = propose_png(
        &counter("tip-12-round-0.075"),
        [[0; 3], [255; 3]],
        &[],
        16_000_000,
    )
    .unwrap();
    assert!(
        r.candidates.is_empty(),
        "独立真圆角前点相对虚拟tip .5290587px，旧提案误差.526523>.5，必须保留拒绝"
    );
}
#[test]
fn independent_small_rounded_alternative_is_not_forced_sharp() {
    let r = propose_png(
        &counter("tip-12-round-0.05"),
        [[0; 3], [255; 3]],
        &[],
        16_000_000,
    )
    .unwrap();
    assert!(r.candidates.is_empty(), "不确定圆角不能按较小tipShift忽略");
}
#[test]
fn independent_outside_frame_015_is_not_recovered_from_truncated_evidence() {
    let r = propose_png(
        &counter("tip--2-round-0.15"),
        [[0; 3], [255; 3]],
        &[],
        16_000_000,
    )
    .unwrap();
    assert!(
        r.candidates.is_empty(),
        "画外tip和截断持出证据必须拒绝，旧误差.874476>.5"
    );
}
#[test]
fn all_eighteen_independent_counterexamples_preserve_original_half_pixel_gate() {
    for tip in ["12", "-2"] {
        for radius in [
            "0", "0.05", "0.075", "0.08", "0.09", "0.1", "0.125", "0.15", "0.2",
        ] {
            let name = format!("tip-{tip}-round-{radius}");
            let report = propose_png(&counter(&name), [[0; 3], [255; 3]], &[], 16_000_000).unwrap();
            if tip == "12" && radius == "0" {
                assert_eq!(report.candidates.len(), 1);
                let p = report.candidates[0].tip;
                assert!((p.x - 12.).hypot(p.y - 18.) <= 0.5);
            } else {
                assert!(
                    report.candidates.is_empty(),
                    "{name}不能将不确定圆角/画外tip强行锐化"
                );
            }
        }
    }
}
fn analyze(name: &str, protected: &[ProtectedRect]) -> CoverageReport {
    propose_png(&fixture(name), [[0; 3], [255; 3]], protected, 16_000_000).unwrap()
}
#[test]
fn band_has_automatic_coverage_tip_within_original_half_pixel_gate() {
    let r = analyze("band-s-corners", &[]);
    let c = r
        .candidates
        .iter()
        .find(|c| c.tip.x < 30. && c.tip.y < 35.)
        .expect("必须自动提出原丢失的左尖");
    assert!((c.tip.x - 12.).hypot(c.tip.y - 18.) <= 0.5);
    assert_eq!(c.authority, "proposal-only-original-measurement-unchanged");
}
#[test]
fn light_noise_retains_same_identified_tip() {
    let r = analyze("sharp-noise", &[]);
    assert!(
        r.candidates
            .iter()
            .any(|c| (c.tip.x - 12.).hypot(c.tip.y - 18.) <= 0.5)
    );
}
#[test]
fn real_round_tips_are_not_sharpened() {
    for name in ["round-0.3", "round-0.75", "round-1.5"] {
        let r = analyze(name, &[]);
        assert!(r.candidates.is_empty(), "{name}不得锐化");
    }
}
#[test]
fn parallel_circle_dot_gap_and_near_contact_are_not_recovered() {
    for name in [
        "parallel",
        "circle",
        "small-dot",
        "narrow-gap",
        "near-contact",
    ] {
        assert!(
            analyze(name, &[]).candidates.is_empty(),
            "{name}必须保守拒绝"
        );
    }
}
#[test]
fn protection_intersecting_candidate_is_refused() {
    let r = analyze(
        "protected",
        &[ProtectedRect {
            x: 10.,
            y: 16.,
            width: 8.,
            height: 8.,
        }],
    );
    assert!(r.candidates.is_empty());
}
#[test]
fn exact_original_input_hash_is_bound() {
    let bytes = fixture("band-s-corners");
    let r = propose_png(&bytes, [[0; 3], [255; 3]], &[], 16_000_000).unwrap();
    use sha2::{Digest, Sha256};
    assert_eq!(r.source_sha256, format!("{:x}", Sha256::digest(&bytes)));
}
#[test]
fn budget_and_invalid_palette_refuse_without_faking_candidate() {
    assert!(propose_png(&fixture("band-s-corners"), [[0; 3], [255; 3]], &[], 2).is_err());
    assert!(
        propose_png(
            &fixture("band-s-corners"),
            [[0; 3], [0; 3]],
            &[],
            16_000_000
        )
        .is_err()
    );
}
#[test]
fn source_verify_recomputes_and_roundtrips_exact_typed_proof() {
    let bytes = fixture("band-s-corners");
    let r = analyze("band-s-corners", &[]);
    let json = serde_json::to_string(&r).unwrap();
    let round: CoverageReport = serde_json::from_str(&json).unwrap();
    assert_eq!(
        verify_from_source(&bytes, [[0; 3], [255; 3]], &[], 16_000_000, &round).unwrap(),
        r
    );
}
#[test]
fn source_verify_rejects_small_point_change_and_nonfinite() {
    let bytes = fixture("band-s-corners");
    let r = analyze("band-s-corners", &[]);
    for value in [r.candidates[0].tip.x + 1e-15, f64::NAN, f64::INFINITY] {
        let mut bad = r.clone();
        bad.candidates[0].tip.x = value;
        assert!(verify_from_source(&bytes, [[0; 3], [255; 3]], &[], 16_000_000, &bad).is_err());
    }
}
#[test]
fn source_verify_rejects_changed_bytes_ink_protection_and_budget() {
    let bytes = fixture("band-s-corners");
    let r = analyze("band-s-corners", &[]);
    let mut changed = bytes.clone();
    changed.push(0);
    assert!(verify_from_source(&changed, [[0; 3], [255; 3]], &[], 16_000_000, &r).is_err());
    assert!(verify_from_source(&bytes, [[1; 3], [255; 3]], &[], 16_000_000, &r).is_err());
    assert!(
        verify_from_source(
            &bytes,
            [[0; 3], [255; 3]],
            &[ProtectedRect {
                x: 10.,
                y: 16.,
                width: 8.,
                height: 8.
            }],
            16_000_000,
            &r
        )
        .is_err()
    );
    assert!(verify_from_source(&bytes, [[0; 3], [255; 3]], &[], 2, &r).is_err());
}
#[test]
fn typed_schema_rejects_unknown_fields_and_changed_model() {
    let bytes = fixture("band-s-corners");
    let r = analyze("band-s-corners", &[]);
    let mut value = serde_json::to_value(&r).unwrap();
    value["untrusted"] = serde_json::json!(true);
    assert!(serde_json::from_value::<CoverageReport>(value).is_err());
    let mut value = serde_json::to_value(&r).unwrap();
    value["candidates"][0]["untrusted"] = serde_json::json!(true);
    assert!(serde_json::from_value::<CoverageReport>(value).is_err());
    let mut bad = r.clone();
    bad.candidates[0].rounded[0].rmse += 1e-15;
    assert!(verify_from_source(&bytes, [[0; 3], [255; 3]], &[], 16_000_000, &bad).is_err());
}
