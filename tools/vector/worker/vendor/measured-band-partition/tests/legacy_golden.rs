include!("independent.rs");
use sha2::Digest;
#[test]
fn capture_legacy_golden() {
    let p = parse(&fixture(), &mut Work::default());
    let mut rows = Vec::new();
    for api in 0..4 {
        for bad in [false, true] {
            let mut w = Work::default();
            let b = if bad {
                vec![[3., 3.], [3., 3.], [8., 4.]]
            } else {
                band()
            };
            let r = match api {
                0 => propose(&p, 0, &[1, 2], &b, &[], &mut w),
                1 => propose_measured_replacement(&p, 0, &[1, 2], &b, &[], &mut w),
                2 => propose_measured_replacement32(&p, 0, &[1, 2], &b, &[], &mut w),
                _ => propose_measured_replacement32_separated(&p, 0, &[1, 2], &b, &[], &mut w),
            };
            rows.push(json!({"api":api,"bad":bad,"work":w.used,"result":match r{Ok(q)=>json!({"ok":q}),Err(e)=>json!({"err":e})}}));
        }
    }
    // 完整金字节始终验收；环境变量仅用于额外保存证据。
    let actual = serde_json::to_vec(&rows).unwrap();
    assert_eq!(actual.len(), 15262);
    assert_eq!(
        format!("{:x}", sha2::Sha256::digest(&actual)),
        "1e0a6cc55f738dcd6a59a8011da748c5bb0f90b03c49e3ccc62211ed3ddb973f"
    );
    if let Some(path) = std::env::var_os("GOLDEN_OUT") {
        std::fs::write(path, &actual).unwrap();
    }
}
