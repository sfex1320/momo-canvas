use super::*;
use image::{ExtendedColorType, ImageEncoder};
use serde_json::json;
use std::time::Duration;
#[derive(Default)]
struct Meter {
    used: u64,
    limit: u64,
}
impl Work for Meter {
    fn charge(&mut self, n: u64) -> Result<(), source7_ridge::gaussian::Error> {
        self.used += n;
        if self.limit > 0 && self.used > self.limit {
            Err(source7_ridge::gaussian::Error::Resource("parent"))
        } else {
            Ok(())
        }
    }
}
fn png() -> Vec<u8> {
    let mut v = vec![];
    image::codecs::png::PngEncoder::new(&mut v)
        .write_image(&[7, 19, 31, 43, 59, 71], 2, 1, ExtendedColorType::Rgb8)
        .unwrap();
    v
}
fn parent() -> Vec<u8> {
    serde_json::to_vec(&json!({"schemaVersion":1,"coordinateVersion":1,"sourceHash":null,"fallbackEdges":[],"width":2,"height":1,"generation":0,"edges":[],"faces":[]})).unwrap()
}
#[test]
fn mature_png_decode_keeps_real_rgb_and_alpha() {
    let raw = png();
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(raw.len() as u64).unwrap();
    let d = decode_png(&raw, &mut s).unwrap();
    assert_eq!((d.width, d.height), (2, 1));
    assert_eq!(d.rgba, vec![7, 19, 31, 255, 43, 59, 71, 255]);
}
#[test]
fn canonical_complete_values_and_unknown_field_rejection() {
    let raw = parent();
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(raw.len() as u64).unwrap();
    let c = canonicalize(&raw, &mut s).unwrap();
    assert_eq!(c.document.width, 2);
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&raw).unwrap(),
        serde_json::from_slice::<serde_json::Value>(&c.bytes).unwrap()
    );
    let mut v: serde_json::Value = serde_json::from_slice(&raw).unwrap();
    v["unknownLateField"] = json!(1);
    let bad = serde_json::to_vec(&v).unwrap();
    assert!(canonicalize(&bad, &mut s).is_err());
}
#[test]
fn committed_writer_is_complete() {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("tmp");
    let id = format!("write-{}", std::process::id());
    let part = dir.join(format!("{id}.partial"));
    let end = dir.join(format!("{id}.json"));
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    write_json(
        &part,
        &end,
        &json!({"all": [1,2,3],"approved":false}),
        &mut s,
    )
    .unwrap();
    assert_eq!(
        std::fs::read(&end).unwrap(),
        br#"{"all":[1,2,3],"approved":false}"#
    );
}

#[test]
fn unsupported_png_and_truncation_fail_before_decoder() {
    for (offset, value) in [(24, 16), (25, 3), (28, 1)] {
        let mut raw = png();
        raw[offset] = value;
        let mut p = Meter::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        s.reserve(raw.len() as u64).unwrap();
        assert!(matches!(
            decode_png(&raw, &mut s),
            Err(Fatal::Unsupported(_))
        ));
    }
    let mut raw = png();
    raw.truncate(raw.len() - 2);
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(raw.len() as u64).unwrap();
    assert!(decode_png(&raw, &mut s).is_err());
}
#[test]
fn integer_binary64_and_negative_zero_semantics_are_exact() {
    assert!(!number_equal(
        &Number::from(9_007_199_254_740_993u64),
        &Number::from_f64(9_007_199_254_740_992.).unwrap()
    ));
    assert!(number_equal(
        &Number::from(1u64 << 60),
        &Number::from_f64((1u64 << 60) as f64).unwrap()
    ));
    assert!(!number_equal(
        &Number::from_f64(-0.).unwrap(),
        &Number::from(0)
    ));
    assert!(!number_equal(
        &Number::from_f64(0.1).unwrap(),
        &Number::from_f64(0.10000000000000002).unwrap()
    ));
    for raw in [
        br#"{"x":18446744073709551616}"#.as_slice(),
        br#"{"x":1,"x":2}"#.as_slice(),
    ] {
        let mut p = Meter::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        s.reserve(raw.len() as u64).unwrap();
        assert!(canonicalize(raw, &mut s).is_err());
    }
}
#[test]
fn common_capacity_last_byte_and_parent_fail_before_results() {
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(CAP).unwrap();
    assert!(s.reserve(1).is_err());
    assert_eq!(s.retained, CAP);
    let raw = png();
    let mut p = Meter { used: 0, limit: 1 };
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    assert!(s.reserve(raw.len() as u64).is_err());
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() - Duration::from_secs(1));
    assert!(s.reserve(1).is_err());
}
#[test]
fn bounded_read_retains_exact_original_bytes() {
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("tmp")
        .join(format!("raw-read-{}", std::process::id()));
    let raw = png();
    std::fs::write(&path, &raw).unwrap();
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    let input = read_bounded(&path, &mut s).unwrap();
    assert_eq!(input.bytes, raw);
    assert_eq!(input.sha256, hash(&raw));
    let decoded = decode_png(&input.bytes, &mut s).unwrap();
    assert_eq!(decoded.source_sha256, input.sha256);
    assert_eq!(s.retained, input.logical_bytes + decoded.logical_bytes);
}
static CANCEL: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
fn cancelled() -> bool {
    CANCEL.load(std::sync::atomic::Ordering::SeqCst)
}
#[test]
fn writer_late_parent_and_cancel_leave_only_partial_and_never_overwrite() {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("tmp");
    let pid = std::process::id();
    let value = json!({"complete":[1,2,3],"approved":false});
    let mut p = Meter::default();
    {
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        write_json(
            &dir.join(format!("base-{pid}.partial")),
            &dir.join(format!("base-{pid}.json")),
            &value,
            &mut s,
        )
        .unwrap();
    }
    let mut f = Meter {
        used: 0,
        limit: p.used - 1,
    };
    let end = dir.join(format!("parent-fail-{pid}.json"));
    {
        let mut s = Scope::new(&mut f, Instant::now() + Duration::from_secs(60));
        assert!(
            write_json(
                &dir.join(format!("parent-fail-{pid}.partial")),
                &end,
                &value,
                &mut s
            )
            .is_err()
        );
    }
    assert!(!end.exists());
    struct CancelAt {
        used: u64,
        target: u64,
    }
    impl Work for CancelAt {
        fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
            self.used += n;
            if self.used >= self.target {
                CANCEL.store(true, std::sync::atomic::Ordering::SeqCst)
            }
            Ok(())
        }
    }
    CANCEL.store(false, std::sync::atomic::Ordering::SeqCst);
    let mut p = CancelAt {
        used: 0,
        target: p.used,
    };
    let end = dir.join(format!("cancel-fail-{pid}.json"));
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.cancel = Some(cancelled);
    assert!(
        write_json(
            &dir.join(format!("cancel-fail-{pid}.partial")),
            &end,
            &value,
            &mut s
        )
        .is_err()
    );
    assert!(!end.exists());
    CANCEL.store(false, std::sync::atomic::Ordering::SeqCst);
    let end = dir.join(format!("existing-{pid}.json"));
    std::fs::write(&end, b"user-content").unwrap();
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    assert!(
        write_json(
            &dir.join(format!("existing-{pid}.partial")),
            &end,
            &value,
            &mut s
        )
        .is_err()
    );
    assert_eq!(std::fs::read(end).unwrap(), b"user-content");
}
#[test]
fn stream_debug_and_json_respect_artifact_cap_without_large_value_clone() {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("tmp");
    let pid = std::process::id();
    let end = dir.join(format!("cap-{pid}.txt"));
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    assert!(
        write_evidence(
            &dir.join(format!("cap-{pid}.partial")),
            &end,
            &mut s,
            3,
            |e| e.debug(&vec![1, 2, 3])
        )
        .is_err()
    );
    assert!(!end.exists());
}

#[test]
fn opaque_cabx_is_skipped_but_original_bytes_and_rgba_alpha_are_preserved() {
    let mut raw = png();
    let data = [1u8, 2, 3, 4];
    let mut chunk = vec![];
    chunk.extend_from_slice(&(data.len() as u32).to_be_bytes());
    chunk.extend_from_slice(b"caBX");
    chunk.extend_from_slice(&data);
    let mut crc = 0xffffffffu32;
    for b in &chunk[4..] {
        crc ^= *b as u32;
        for _ in 0..8 {
            crc = (crc >> 1) ^ if crc & 1 != 0 { 0xedb88320 } else { 0 };
        }
    }
    chunk.extend_from_slice(&(!crc).to_be_bytes());
    raw.splice(33..33, chunk);
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(raw.len() as u64).unwrap();
    let d = decode_png(&raw, &mut s).unwrap();
    assert_eq!(d.header.chunks, 4);
    assert_eq!(d.source_sha256, hash(&raw));
    assert_eq!(d.rgba, vec![7, 19, 31, 255, 43, 59, 71, 255]);
    let mut raw = vec![];
    image::codecs::png::PngEncoder::new(&mut raw)
        .write_image(&[1, 2, 3, 0, 4, 5, 6, 128], 2, 1, ExtendedColorType::Rgba8)
        .unwrap();
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(raw.len() as u64).unwrap();
    assert_eq!(
        decode_png(&raw, &mut s).unwrap().rgba,
        vec![1, 2, 3, 0, 4, 5, 6, 128]
    );
}
#[test]
fn external_verified_handoff_cannot_release_live_evidence() {
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(100).unwrap();
    s.handoff_live_retained(200, 300).unwrap();
    assert_eq!((s.retained, s.peak), (200, 300));
    assert!(s.handoff_live_retained(199, 300).is_err());
}

fn independent_path(tag: &str) -> (std::path::PathBuf, std::path::PathBuf) {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("tmp");
    let base = format!("own-{tag}-{}", std::process::id());
    (
        root.join(format!("{base}.partial")),
        root.join(format!("{base}.out")),
    )
}
fn independent_chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut b = Vec::new();
    b.extend_from_slice(&(data.len() as u32).to_be_bytes());
    b.extend_from_slice(kind);
    b.extend_from_slice(data);
    let mut c = 0xffffffffu32;
    for x in &b[4..] {
        c ^= *x as u32;
        for _ in 0..8 {
            c = (c >> 1) ^ if c & 1 != 0 { 0xedb88320 } else { 0 };
        }
    }
    b.extend_from_slice(&(!c).to_be_bytes());
    b
}
fn independent_chunks(raw: &[u8]) -> Vec<([u8; 4], Vec<u8>)> {
    let mut result = Vec::new();
    let mut at = 8;
    while at < raw.len() {
        let n = u32::from_be_bytes(raw[at..at + 4].try_into().unwrap()) as usize;
        result.push((
            raw[at + 4..at + 8].try_into().unwrap(),
            raw[at + 8..at + 8 + n].to_vec(),
        ));
        at += 12 + n;
    }
    result
}
fn independent_decode(raw: &[u8]) -> R<Decoded> {
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(raw.len() as u64)?;
    decode_png(raw, &mut s)
}
#[test]
fn independent_writer_ignored_cap_failure_must_not_publish_prefix() {
    let (part, end) = independent_path("ignore-cap");
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    let out = write_evidence(&part, &end, &mut s, 1, |e| {
        let result = e.json(&json!({"prefix":123}));
        assert!(result.is_err());
        Ok(())
    });
    println!(
        "ignored cap resultOk={} endExists={} bytes={:?}",
        out.is_ok(),
        end.exists(),
        std::fs::read(&end).ok()
    );
    assert!(
        out.is_err() && !end.exists(),
        "a caught resource error must never publish an incomplete prefix"
    );
}
#[test]
fn independent_writer_late_serialize_error_cannot_be_swallowed() {
    struct Bad;
    impl serde::Serialize for Bad {
        fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
            use serde::ser::SerializeMap;
            let mut m = s.serialize_map(None)?;
            m.serialize_entry("prefix", &42)?;
            Err(serde::ser::Error::custom(
                "independent late serialize failure",
            ))
        }
    }
    let (part, end) = independent_path("ignore-ser");
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    let out = write_evidence(&part, &end, &mut s, 4096, |e| {
        assert!(e.json(&Bad).is_err());
        Ok(())
    });
    println!(
        "ignored Serialize resultOk={} endExists={}",
        out.is_ok(),
        end.exists()
    );
    assert!(out.is_err() && !end.exists());
}
#[test]
fn independent_png_crc_of_late_iend_and_cabx_must_be_validated() {
    for late in [false, true] {
        let mut raw = png();
        if late {
            let chunk = independent_chunk(b"caBX", &[1, 2, 3, 4]);
            let at = raw.len() - 12;
            raw.splice(at..at, chunk);
            raw[at + 15] ^= 1;
        } else {
            let n = raw.len();
            raw[n - 1] ^= 1;
        }
        let out = independent_decode(&raw);
        println!("bad late CRC cabx={} resultOk={}", late, out.is_ok());
        assert!(
            out.is_err(),
            "all input chunk CRCs must be checked, including after decoded pixels"
        );
    }
}
#[test]
fn independent_png_multi_idat_and_unsupported_metadata() {
    let raw = png();
    let chunks = independent_chunks(&raw);
    let mut split = raw[..8].to_vec();
    for (k, d) in chunks {
        if &k == b"IDAT" {
            let m = d.len() / 2;
            split.extend(independent_chunk(&k, &d[..m]));
            split.extend(independent_chunk(&k, &d[m..]));
        } else {
            split.extend(independent_chunk(&k, &d));
        }
    }
    assert_eq!(
        independent_decode(&split).unwrap().rgba,
        vec![7, 19, 31, 255, 43, 59, 71, 255]
    );
    for k in [b"iCCP", b"tEXt", b"acTL"] {
        let mut bad = png();
        bad.splice(33..33, independent_chunk(k, b"tiny"));
        if k == b"tEXt" {
            assert!(matches!(independent_decode(&bad),Err(Fatal::Input("PNG text separator"))));
        } else {
            assert!(matches!(independent_decode(&bad),Err(Fatal::Unsupported(_))));
        }
    }
}
#[test]
fn independent_full_json_escaped_duplicates_largeints_negative_zero() {
    let base = String::from_utf8(parent()).unwrap();
    let base = base.strip_suffix('}').unwrap();
    for raw in [
        format!(r#"{base},"\u0077idth":2}}"#),
        format!(r#"{base},"width":2}}"#),
    ] {
        let mut p = Meter::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        s.reserve(raw.len() as u64).unwrap();
        assert!(canonicalize(raw.as_bytes(), &mut s).is_err());
    }
    let raw = String::from_utf8(parent()).unwrap();
    for literal in ["9007199254740993", "18446744073709551615"] {
        let input = raw.replace("\"width\":2", &format!("\"width\":{literal}"));
        let mut p = Meter::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        s.reserve(input.len() as u64).unwrap();
        let c = canonicalize(input.as_bytes(), &mut s).unwrap();
        let a: Value = serde_json::from_slice(input.as_bytes()).unwrap();
        let b: Value = serde_json::from_slice(&c.bytes).unwrap();
        assert_eq!(a["width"].as_u64(), b["width"].as_u64());
    }
    assert!(!number_equal(
        &Number::from_f64(-0.).unwrap(),
        &Number::from_f64(0.).unwrap()
    ));
    for rounded in [false, true] {
        let mut v: Value = serde_json::from_slice(&parent()).unwrap();
        v["faces"] = json!([{"id":0,"fill":"#fff","opacity":if rounded { Number::from(9_007_199_254_740_993u64) } else { Number::from_f64(-0.).unwrap() },"rings":[]}]);
        let raw = serde_json::to_vec(&v).unwrap();
        let mut p = Meter::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        s.reserve(raw.len() as u64).unwrap();
        let out = canonicalize(&raw, &mut s);
        if rounded {
            assert!(out.is_err());
        } else {
            assert_eq!(
                out.unwrap().document.faces[0].opacity.to_bits(),
                (-0.0f64).to_bits()
            );
        }
    }
}
#[test]
fn independent_json_nested_unknown_and_missing_default_are_not_equivalent() {
    let raw = String::from_utf8(parent()).unwrap();
    let a = raw.replace("\"generation\":0,", "");
    let mut value: Value = serde_json::from_slice(&parent()).unwrap();
    value["faces"] =
        json!([{"id":0,"fill":"#fff","opacity":1.0,"rings":[],"nestedUnknown":{"x":1}}]);
    let b = serde_json::to_vec(&value).unwrap();
    for raw in [a.into_bytes(), b] {
        let mut p = Meter::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
        s.reserve(raw.len() as u64).unwrap();
        assert!(canonicalize(&raw, &mut s).is_err());
    }
}
#[test]
fn independent_handoff_shared_last_byte_and_parent_sticky() {
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(100).unwrap();
    s.handoff_live_retained(CAP, CAP).unwrap();
    assert!(s.reserve(1).is_err());
    assert!(s.tick(0).is_err());
    assert_eq!(s.retained_bytes(), CAP);
}

#[test]
fn independent_invalid_handoff_error_is_sticky() {
    let mut p = Meter::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(60));
    s.reserve(100).unwrap();
    assert!(s.handoff_live_retained(99, 100).is_err());
    assert_eq!(s.retained_bytes(), 100);
    assert!(
        s.tick(0).is_err(),
        "invalid live-ledger handoff must poison the transaction"
    );
}

#[test]
fn reviewer_work_overflow_must_poison_scope_before_any_later_publication() {
    struct FreeParent;
    impl Work for FreeParent {
        fn charge(&mut self, _: u64) -> Result<(), gaussian::Error> {
            Ok(())
        }
    }
    let (part, end) = independent_path("overflow-sticky");
    let mut parent = FreeParent;
    let mut s = Scope::new(&mut parent, Instant::now() + Duration::from_secs(60));
    s.tick(1).unwrap();
    assert!(matches!(
        s.tick(u64::MAX),
        Err(Fatal::Resource("work overflow"))
    ));
    let output = write_json(
        &part,
        &end,
        &json!({"mustNotPublishAfterFatal":true}),
        &mut s,
    );
    println!(
        "COUNTEREXAMPLE overflow followed by publish={} finalExists={} scopeUsed={} retained={}",
        output.is_ok(),
        end.exists(),
        s.used(),
        s.retained_bytes()
    );
    assert!(
        output.is_err() && !end.exists(),
        "a swallowed Work overflow must poison the same transaction like an invalid handoff"
    );
}

#[test]
fn source6_png_text_valid_crc_separator_and_limit_are_strict() {
    let original = png();
    let add = |data: &[u8]| {
        let mut bytes = original.clone();
        bytes.splice(33..33, independent_chunk(b"tEXt", data));
        bytes
    };
    let valid = add(b"Comment\0bounded text");
    let d = independent_decode(&valid).unwrap();
    assert_eq!(d.rgba, vec![7, 19, 31, 255, 43, 59, 71, 255]);
    let missing = add(b"tiny");
    assert!(matches!(
        independent_decode(&missing),
        Err(Fatal::Input("PNG text separator"))
    ));
    let mut crc = valid.clone();
    crc[33 + 8 + 20] ^= 1;
    assert!(matches!(
        independent_decode(&crc),
        Err(Fatal::Input("PNG chunk CRC mismatch"))
    ));
    let mut large = b"Comment\0".to_vec();
    large.resize(8 + 2 * 1024 * 1024 + 1, b'a');
    let large = add(&large);
    assert!(matches!(
        independent_decode(&large),
        Err(Fatal::Input("PNG aggregate text exceeds2MiB"))
    ));
}
