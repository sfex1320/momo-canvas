include!("independent.rs");
#[test]
fn parent_before_every_local_tick_none_legacy_same_and_last_tick_atomic() {
    let p = parse(&fixture(), &mut Work::default());
    let mut local = Work::default();
    let q =
        propose_measured_replacement32_separated(&p, 0, &[1, 2], &band(), &[], &mut local).unwrap();
    let bytes = serde_json::to_vec(&q).unwrap();
    let total = local.used;
    let observed = std::rc::Rc::new(Cell::new(0usize));
    let count = observed.clone();
    let mut cb = move |n: usize| {
        count.set(count.get().checked_add(n).unwrap());
        Ok(())
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    let q = propose_measured_replacement32_separated(&p, 0, &[1, 2], &band(), &[], &mut w).unwrap();
    assert_eq!(w.used, total);
    assert_eq!(observed.get(), total);
    assert_eq!(bytes, serde_json::to_vec(&q).unwrap());
    let mut last = Work::default();
    last.limit = total - 1;
    assert!(
        propose_measured_replacement32_separated(&p, 0, &[1, 2], &band(), &[], &mut last).is_err()
    );
    assert_eq!(last.used, total);
    let mut spent = 0usize;
    let mut denied = |n: usize| {
        spent += n;
        if spent >= total {
            Err("uncertain or touching local geometry".into())
        } else {
            Ok(())
        }
    };
    let mut w = Work::default();
    w.parent = Some(&mut denied);
    assert_eq!(
        propose_measured_replacement32_separated(&p, 0, &[1, 2], &band(), &[], &mut w).unwrap_err(),
        "uncertain or touching local geometry"
    );
    assert_eq!(w.used, total - 1);
}
#[test]
fn callback_error_in_orientation_is_fatal_even_if_geometry_text_matches() {
    let a = [[0., 0.], [2., 0.], [0., -2.]];
    let b = [[3., 0.], [1., 1.], [3., 2.]];
    for msg in [
        "uncertain or touching local geometry",
        "predicate overflow",
        "user stopped",
    ] {
        let mut cb = |n: usize| if n == 16 { Err(msg.to_owned()) } else { Ok(()) };
        let mut w = Work::default();
        w.parent = Some(&mut cb);
        assert_eq!(
            classify_measured_band_pair(&a, &b, &mut w).unwrap_err(),
            msg
        );
    }
    let flag = Cell::new(true);
    let cancel = || flag.get();
    let mut w = Work::default();
    w.cancel = Some(&cancel);
    assert!(classify_measured_band_pair(&a, &b, &mut w).is_err());
}
#[test]
fn pair_terminal_parent_cancel_and_new_api_orientation_failure_have_no_prefix() {
    let a = [[0., 0.], [2., 0.], [0., -2.]];
    let b = [[3., 0.], [1., 1.], [3., 2.]];
    let mut base = Work::default();
    classify_measured_band_pair(&a, &b, &mut base).unwrap();
    let total = base.used;
    let mut short = Work::default();
    short.limit = total - 1;
    assert!(classify_measured_band_pair(&a, &b, &mut short).is_err());
    assert_eq!(short.used, total);
    let mut spent = 0usize;
    let mut cb = |n: usize| {
        spent += n;
        if spent == total {
            Err("uncertain or touching local geometry".into())
        } else {
            Ok(())
        }
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    assert_eq!(
        classify_measured_band_pair(&a, &b, &mut w).unwrap_err(),
        "uncertain or touching local geometry"
    );
    assert_eq!(w.used, total - 1);
    let p = parse(&fixture(), &mut Work::default());
    let mut cb = |n: usize| {
        if n == 16 {
            Err("uncertain or touching local geometry".into())
        } else {
            Ok(())
        }
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    assert_eq!(
        propose_measured_replacement32_separated(&p, 0, &[1, 2], &band(), &[], &mut w).unwrap_err(),
        "uncertain or touching local geometry"
    );
}
