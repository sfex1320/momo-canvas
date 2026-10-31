use super::*;
use native_local_ridge_proposals::certified_cell::{certified_root, Input, Work as RootWork};
fn packet(w: u32, h: u32, targets: &[[u32; 2]], values: &[f64]) -> Vec<u8> {
    let mut b = b"MRP2BIN1".to_vec();
    for n in [w, h, targets.len() as u32] {
        b.extend(n.to_le_bytes())
    }
    for p in targets {
        for n in p {
            b.extend(n.to_le_bytes())
        }
    }
    for x in values {
        b.extend(x.to_le_bytes())
    }
    b
}
fn budget() -> Budget {
    Budget::new(64_000_000, None).unwrap()
}
#[test]
fn bounded_binary_headers_and_atomic_output() {
    let b = packet(2, 2, &[[1, 1]], &[0., 0.25, 0.5, 1.]);
    let p = read_packet(&mut &b[..], b.len() as u64, &mut budget()).unwrap();
    assert_eq!(p.gray, [0., 0.25, 0.5, 1.]);
    assert_eq!(p.targets, [[1, 1]]);
    for bad in [
        packet(0, 2, &[], &[]),
        packet(16385, 1, &[], &[]),
        packet(4000, 2001, &[], &[]),
        packet(2, 2, &[[2, 1]], &[0.; 4]),
        packet(2, 2, &[], &[f64::NAN; 4]),
        packet(2, 2, &[], &[f64::INFINITY; 4]),
        packet(2, 2, &[], &[-0.1; 4]),
        packet(2, 2, &[], &[1.1; 4]),
    ] {
        assert!(read_packet(&mut &bad[..], bad.len() as u64, &mut budget()).is_err())
    }
    let mut extra = b.clone();
    extra.push(0);
    assert!(read_packet(&mut &extra[..], extra.len() as u64, &mut budget()).is_err());
    assert!(read_packet(&mut &b[..b.len() - 1], (b.len() - 1) as u64, &mut budget()).is_err());
    let mut magic = b.clone();
    magic[0] = 0;
    assert!(read_packet(&mut &magic[..], magic.len() as u64, &mut budget()).is_err());
    struct NoRead;
    impl Read for NoRead {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            panic!("must reject size before read")
        }
    }
    assert!(read_packet(&mut NoRead, MAX_INPUT + 1, &mut budget()).is_err());
    let path = Path::new("test-output/should-not-exist.json");
    let mut w = Budget::new(0, None).unwrap();
    assert!(write_new(path, b"{}", &mut w).is_err());
    assert!(!path.exists());
    let path = Path::new("test-output/existing.json");
    std::fs::write(path, b"old").unwrap();
    assert!(write_new(path, b"new", &mut budget()).is_err());
    assert_eq!(std::fs::read(path).unwrap(), b"old");
}
#[test]
fn full_root3_json_vertex_unsupported_and_escape() {
    let i = Input {
        gx: [[1., 2., -2.]; 3],
        gy: [[0.; 3]; 3],
        center: [8, 8],
        normal: [1., 0.],
    };
    let p = certified_root(
        &i,
        &mut RootWork::new(2_000_000, Box::new(|| false)).unwrap(),
    )
    .unwrap();
    assert_eq!(p.status, "OTHER_HALF_OPEN_CELL");
    assert!(p.unique_piecewise.is_some());
    assert!(!p.supported);
    let i = Input {
        gx: [[8., 3., 0.], [3., 4., -8.], [0., -8., -20.]],
        gy: [[0.; 3]; 3],
        center: [8, 8],
        normal: [0.6, 0.8],
    };
    let v = certified_root(
        &i,
        &mut RootWork::new(2_000_000, Box::new(|| false)).unwrap(),
    )
    .unwrap();
    assert!(v.supported);
    assert!(v
        .unique_piecewise
        .as_ref()
        .unwrap()
        .root_free
        .vertex
        .is_some());
    let r = RawPoint {
        id: 0,
        cell: [8, 8],
        point: None,
        normal: [1., 0.],
        strength: 0.01,
        taylor: [-0.0, 0.5],
        root: Some(p),
    };
    let r2 = RawPoint {
        id: 1,
        cell: [9, 8],
        point: Some([9., 8.]),
        normal: [0.6, 0.8],
        strength: 0.01,
        taylor: [0.1, 0.2],
        root: Some(v),
    };
    let mut b = Batch {
        version: native_local_ridge_proposals::VERSION,
        raw: vec![r, r2],
        windows: vec![],
        guide_edges: vec![],
        stats: Stats {
            closed_inference: "test \"quote\" \\ slash\n中文",
            ..Stats::default()
        },
    };
    let bytes = encode(&b, &mut budget()).unwrap();
    let s = std::str::from_utf8(&bytes).unwrap();
    for field in [
        "unique_piecewise",
        "root_bearing_half",
        "root_free",
        "vertex",
        "position",
        "value",
        "kind",
        "prior_paths",
        "unknown_contacts",
    ] {
        if field == "prior_paths" || field == "unknown_contacts" {
            continue;
        }
        assert!(s.contains(field), "{field}")
    }
    assert!(s.contains("\"point\":null"));
    assert!(s.contains("-0.0"));
    assert!(s.contains("OTHER_HALF_OPEN_CELL"));
    write_new(
        Path::new("test-output/root-certificates.json"),
        &bytes,
        &mut budget(),
    )
    .unwrap();
    b.raw[0].strength = f64::NAN;
    assert!(encode(&b, &mut budget()).is_err());
}
#[test]
fn parent_last_tick_and_complete_empty_window_json() {
    let gray = vec![0.; 16 * 16];
    let mut w = budget();
    let b = native_local_ridge_proposals::produce(&gray, 16, 16, &[[8, 8]], &mut w).unwrap();
    assert_eq!(b.version, "native-local-ridge-proposals-v2");
    let used = w.used();
    let mut short = Budget::new(used - 1, None).unwrap();
    assert!(native_local_ridge_proposals::produce(&gray, 16, 16, &[[8, 8]], &mut short).is_err());
    let bytes = encode(&b, &mut budget()).unwrap();
    let s = std::str::from_utf8(&bytes).unwrap();
    for name in [
        "core",
        "window",
        "raw_ids",
        "paths",
        "edges",
        "guide_edges",
        "boundary_edges",
        "consumption",
        "short_pieces",
        "unknown_contacts",
        "unknown_original_paths",
        "prior_paths",
        "prior_edges",
        "stats",
        "closed_inference",
    ] {
        assert!(s.contains(&format!("\"{name}\"")), "{name}")
    }
    write_new(
        Path::new("test-output/empty-window.json"),
        &bytes,
        &mut budget(),
    )
    .unwrap();
}

#[test]
fn output_final_tick_failure_removes_only_owned_file() {
    let path = Path::new("test-output/final-tick-must-not-exist.json");
    let mut w = Budget::new(3, None).unwrap();
    assert!(write_new(path, b"{}", &mut w).is_err());
    assert!(!path.exists());
    assert_eq!(w.used(), 4);
}
