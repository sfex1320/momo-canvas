use super::*;
fn point(id: usize, x: usize, y: usize, n: [f64; 2], strength: f64) -> RawPoint {
    RawPoint {
        id,
        cell: [x, y],
        point: Some([x as f64, y as f64]),
        normal: n,
        strength,
        taylor: [0., 0.],
        root: None,
    }
}
#[test]
fn shared_root_prepaid_before_local_cap() {
    let mut called = 0;
    let mut parent = |_: u64| {
        called += 1;
        Err("parent rejects before local".to_string())
    };
    let mut rw =
        certified_cell::Work::with_parent(2_000_000, Box::new(|| false), &mut parent).unwrap();
    assert!(rw.tick(1).is_err());
    assert_eq!(rw.used, 0);
    drop(rw);
    drop(parent);
    assert_eq!(called, 1);
    assert!(certified_cell::Work::new(2_000_001, Box::new(|| false)).is_err());
    let mut paid = 0;
    let mut parent = |n| {
        paid += n;
        Ok(())
    };
    let mut rw = certified_cell::Work::with_parent(0, Box::new(|| false), &mut parent).unwrap();
    assert!(rw.tick(1).is_err());
    assert_eq!(rw.used, 1);
    drop(rw);
    drop(parent);
    assert_eq!(paid, 1);
}
#[test]
fn branch_unknown_keeps_raw_and_only_removes_edges() {
    let mut raw = vec![];
    for x in 2..7 {
        raw.push(point(raw.len(), x, 10, [0., 1.], 0.1))
    }
    for y in 11..16 {
        raw.push(point(raw.len(), 7, y, [1., 0.], 0.1))
    }
    let before = raw.clone();
    let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
    let out = tracker::track(&raw, (0..raw.len()).collect(), &mut w).unwrap();
    assert_eq!(out.prior_paths.len(), 2);
    assert!(!out.unknown_contacts.is_empty());
    assert_eq!(out.unknown_original_paths.len(), 2);
    assert!(out.edges.iter().all(|e| out.prior_edges.contains(e)));
    assert!(out.paths.is_empty());
    assert_eq!(
        raw.iter()
            .map(|p| (p.cell, p.point, p.normal, p.strength))
            .collect::<Vec<_>>(),
        before
            .iter()
            .map(|p| (p.cell, p.point, p.normal, p.strength))
            .collect::<Vec<_>>()
    );
    // 真gap：不补造跨越两pixel的边；远处非接触分支不标UNKNOWN。
    let mut separate = vec![];
    for x in 2..8 {
        separate.push(point(separate.len(), x, 4, [0., 1.], 0.1))
    }
    for x in 10..16 {
        separate.push(point(separate.len(), x, 4, [0., 1.], 0.1))
    }
    let out = tracker::track(&separate, (0..separate.len()).collect(), &mut w).unwrap();
    assert_eq!(out.paths.len(), 2);
    assert!(out.unknown_contacts.is_empty());
    assert!(!out.edges.contains(&[5, 6]));
}
fn clipped(mut p: Vec<[f64; 2]>, n: [f64; 2], b: f64) -> Vec<[f64; 2]> {
    let mut out = vec![];
    p.push(p[0]);
    for v in p.windows(2) {
        let a = v[0];
        let c = v[1];
        let da = a[0] * n[0] + a[1] * n[1] - b;
        let dc = c[0] * n[0] + c[1] * n[1] - b;
        if da <= 0. {
            out.push(a)
        }
        if (da <= 0.) != (dc <= 0.) {
            let t = da / (da - dc);
            out.push([a[0] + t * (c[0] - a[0]), a[1] + t * (c[1] - a[1])]);
        }
    }
    out
}
#[test]
fn slanted_area_line_cached_derivatives_and_window_identity() {
    let size = 48;
    let norm = [-1. / 5_f64.sqrt(), 2. / 5_f64.sqrt()];
    let b = 12.;
    let mut data = vec![];
    for y in 0..size {
        for x in 0..size {
            let xx = x as f64;
            let yy = y as f64;
            let p = vec![
                [xx - 0.5, yy - 0.5],
                [xx + 0.5, yy - 0.5],
                [xx + 0.5, yy + 0.5],
                [xx - 0.5, yy + 0.5],
            ];
            let p = clipped(p, norm, b + 0.3);
            let p = if p.is_empty() {
                p
            } else {
                clipped(p, [-norm[0], -norm[1]], -b + 0.3)
            };
            let mut area = 0.;
            for i in 0..p.len() {
                let j = (i + 1) % p.len();
                area += p[i][0] * p[j][1] - p[j][0] * p[i][1];
            }
            data.push(area.abs() * 0.5);
        }
    }
    let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
    let out = produce(&data, size, size, &[[24, 24], [24, 24]], &mut w).unwrap();
    assert_eq!(out.windows.len(), 1);
    assert!(out.raw.iter().any(|p| p.point.is_some()));
    assert!(!out.guide_edges.is_empty());
    assert!(out.windows[0].paths.iter().any(|p| p.len() >= 5));
    assert!(
        out.guide_edges
            .iter()
            .all(|e| out.windows[0].edges.contains(e))
    );
    assert_eq!(out.stats.closed_inference, "NOT_ADDED_OPEN_WALK");
    println!(
        "raw={} paths={} edges={} work={}",
        out.raw.len(),
        out.windows[0].paths.len(),
        out.guide_edges.len(),
        w.used()
    );
    // 同一中心：缓存轴0后轴1的结果必须逐位保持原运算。
    let mut a = gaussian::Budget::new(64_000_000, None).unwrap();
    let old = gaussian::ValidatedGray::new(&data, size, size, &mut a)
        .unwrap()
        .local((24, 24), &mut a)
        .unwrap();
    let mut cache = gaussian::Cached::new(&data, size, size, &mut a).unwrap();
    let (gx, gy) = cache.gradients(24, 24, &mut a).unwrap();
    assert_eq!(
        gx.map(|v| v.map(f64::to_bits)),
        old.gx.map(|v| v.map(f64::to_bits))
    );
    assert_eq!(
        gy.map(|v| v.map(f64::to_bits)),
        old.gy.map(|v| v.map(f64::to_bits))
    );
}
#[test]
fn final_tick_budget_cancel_and_headers_are_atomic() {
    let data = vec![0.; 16 * 16];
    let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
    let ok = produce(&data, 16, 16, &[[8, 8]], &mut w).unwrap();
    assert!(ok.raw.is_empty());
    let used = w.used();
    let mut short = gaussian::Budget::new(used - 1, None).unwrap();
    assert!(produce(&data, 16, 16, &[[8, 8]], &mut short).is_err());
    let mut cancel = gaussian::Budget::new(64_000_000, Some(|| true)).unwrap();
    assert!(produce(&data, 16, 16, &[], &mut cancel).is_err());
    let mut zero = gaussian::Budget::new(0, None).unwrap();
    assert!(produce(&[], 0, 0, &[], &mut zero).is_err());
    let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
    assert!(produce(&data, 16, 16, &[[16, 0]], &mut w).is_err());
}
