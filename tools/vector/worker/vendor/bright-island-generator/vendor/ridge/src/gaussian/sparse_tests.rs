use super::*;
fn budget() -> Budget {
    Budget::new(64_000_000, None).unwrap()
}
fn bright_bits(v: Option<Bright>) -> Option<(u64, [u64; 2], [u64; 2], bool)> {
    v.map(|b| {
        (
            b.lambda.to_bits(),
            b.normal.map(f64::to_bits),
            b.taylor.map(f64::to_bits),
            b.taylor_inside_cell,
        )
    })
}
#[test]
fn all_orders_centers_gradients_bits_across_tiles_and_reflect() {
    let mut compared = 0;
    for (width, height) in [(33, 17), (1, 19), (19, 1), (17, 17)] {
        let mut data: Vec<f64> = (0..width * height)
            .map(|i| ((i * 17 + (i / width) * 3) % 251) as f64 / 255.)
            .collect();
        data[0] = -0.;
        let mut a = budget();
        let mut b = budget();
        let mut old = Cached::new(&data, width, height, &mut a).unwrap();
        let mut new = SparseCached::new(&data, width, height, &mut b).unwrap();
        for y in 0..height {
            for x in 0..width {
                for (oy, ox) in [(0, 1), (1, 0), (0, 2), (1, 1), (2, 0)] {
                    assert_eq!(
                        old.derivative(x, y, oy, ox, &mut a).unwrap().to_bits(),
                        new.derivative(x, y, oy, ox, &mut b).unwrap().to_bits()
                    );
                    compared += 1;
                }
                assert_eq!(
                    bright_bits(old.center(x, y, &mut a).unwrap()),
                    bright_bits(new.center(x, y, &mut b).unwrap())
                );
                let ga = old.gradients(x, y, &mut a).unwrap();
                let gb = new.gradients(x, y, &mut b).unwrap();
                for (aa, bb) in [(ga.0, gb.0), (ga.1, gb.1)] {
                    for j in 0..3 {
                        assert_eq!(aa[j].map(f64::to_bits), bb[j].map(f64::to_bits));
                        compared += 3;
                    }
                }
            }
        }
        assert_eq!(old.vertical.len(), new.vertical_count);
        assert_eq!(old.derivatives.len(), new.derivative_count);
        println!(
            "shape={width}x{height} old={} new={} vertical={} derivatives={}",
            a.used(),
            b.used(),
            new.vertical_count,
            new.derivative_count
        );
    }
    assert_eq!(compared, 888 * 23); // 561+19+19+289=888，每点5阶及18梯度值。
}
#[test]
fn complete_batch_proof_windows_tracker_guide_equal() {
    let n = 48;
    let data: Vec<f64> = (0..n * n)
        .map(|i| {
            let x = i % n;
            let y = i / n;
            if (2 * x + y) % 31 < 3 {
                0.85
            } else {
                0.15
            }
        })
        .collect();
    let mut a = budget();
    let mut b = budget();
    let old =
        crate::produce_reference(&data, n, n, &[[16, 16], [32, 16], [16, 32]], &mut a).unwrap();
    let new = crate::produce(&data, n, n, &[[16, 16], [32, 16], [16, 32]], &mut b).unwrap();
    assert_eq!(format!("{old:?}"), format!("{new:?}"));
    for (p, q) in old.raw.iter().zip(&new.raw) {
        assert_eq!(
            p.point.map(|v| v.map(f64::to_bits)),
            q.point.map(|v| v.map(f64::to_bits))
        );
        assert_eq!(p.normal.map(f64::to_bits), q.normal.map(f64::to_bits));
        assert_eq!(p.strength.to_bits(), q.strength.to_bits());
        assert_eq!(p.taylor.map(f64::to_bits), q.taylor.map(f64::to_bits));
        if let (Some(p), Some(q)) = (&p.root, &q.root) {
            assert_eq!(
                p.offset.map(|v| v.map(f64::to_bits)),
                q.offset.map(|v| v.map(f64::to_bits))
            );
            assert_eq!(
                p.error_upper.map(|v| v.map(f64::to_bits)),
                q.error_upper.map(|v| v.map(f64::to_bits))
            );
        }
    }
    println!(
        "completeBatch raw={} roots={} windows={} guides={} old={} new={}",
        old.raw.len(),
        old.raw.iter().filter(|r| r.root.is_some()).count(),
        old.windows.len(),
        old.guide_edges.len(),
        a.used(),
        b.used()
    );
    assert!(b.used() < a.used());
}
struct RejectAllocation {
    calls: usize,
}
impl Work for RejectAllocation {
    fn charge(&mut self, n: u64) -> Result<(), Error> {
        self.calls += 1;
        if n == TILE_INIT_WORK {
            Err(Error::Resource("prepaid tile allocation reject"))
        } else {
            Ok(())
        }
    }
}
#[test]
fn allocation_prepaid_headers_caps_and_no_lane_alias() {
    let mut w = budget();
    assert!(SparseCached::new(&[f64::NAN], 16385, 1, &mut w).is_err());
    assert_eq!(w.used(), 1);
    let data = [0.5];
    let mut w = budget();
    let _ = SparseCached::new(&data, 1, 1, &mut w).unwrap();
    let cost = w.used();
    assert!(SparseCached::new(&data, 1, 1, &mut Budget::new(cost - 1, None).unwrap()).is_err());
    let mut c = SparseCached::new(&data, 1, 1, &mut budget()).unwrap();
    let mut reject = RejectAllocation { calls: 0 };
    assert!(c.center(0, 0, &mut reject).is_err());
    assert!(c.tiles.iter().all(Option::is_none));
    assert_eq!((c.vertical_count, c.derivative_count), (0, 0));
    c.derivative_count = CACHE_CAP;
    assert!(c.center(0, 0, &mut budget()).is_err());
    assert!(c.tiles.iter().all(Option::is_none));
    c.derivative_count = 0;
    c.vertical_count = CACHE_CAP;
    assert!(c.center(0, 0, &mut budget()).is_err());
    assert!(c.tiles.iter().all(Option::is_none));
    c.vertical_count = 0;
    c.center(0, 0, &mut budget()).unwrap();
    c.vertical_count = CACHE_CAP;
    c.derivative_count = CACHE_CAP;
    assert!(c.center(0, 0, &mut budget()).is_ok());
    assert!(c.slot(0, 0, 8, &mut budget()).is_err());
    assert!(c.derivative(0, 0, 0, 0, &mut budget()).is_err());
}
#[test]
fn final_tick_cancel_outside_and_inputs_unchanged() {
    let data = vec![0.25; 17 * 17];
    let before = data.iter().map(|x| f64::to_bits(*x)).collect::<Vec<_>>();
    let mut c = SparseCached::new(&data, 17, 17, &mut budget()).unwrap();
    c.center(16, 16, &mut budget()).unwrap();
    let mut w = budget();
    c.center(16, 16, &mut w).unwrap();
    assert!(c
        .center(16, 16, &mut Budget::new(w.used() - 1, None).unwrap())
        .is_err());
    assert!(c
        .center(16, 16, &mut Budget::new(64_000_000, Some(|| true)).unwrap())
        .is_err());
    assert!(c.center(17, 0, &mut budget()).is_err());
    assert!(c.gradients(0, usize::MAX, &mut budget()).is_err());
    assert_eq!(
        data.iter().map(|x| f64::to_bits(*x)).collect::<Vec<_>>(),
        before
    );
}
