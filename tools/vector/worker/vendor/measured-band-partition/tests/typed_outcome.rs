include!("independent.rs");
use momo_island_band_proposal::typed_outcome::{FatalKind, GeometryRefusalKind, MeasuredOutcome};
#[test]
fn typed_success_and_explicit_geometry_refusal() {
    let p = parse(&fixture(), &mut Work::default());
    let out = propose_measured_replacement32_separated_typed(
        &p,
        0,
        &[1, 2],
        &band(),
        &[],
        &mut Work::default(),
    )
    .unwrap();
    assert!(matches!(out, MeasuredOutcome::Proposed(_)));
    let touch = vec![[3., 3.], [8., 3.], [5., 3.], [5., 4.]];
    let out = propose_measured_replacement32_separated_typed(
        &p,
        0,
        &[1, 2],
        &touch,
        &[],
        &mut Work::default(),
    )
    .unwrap();
    assert!(
        matches!(out,MeasuredOutcome::GeometryRefused(ref g) if g.kind==GeometryRefusalKind::UncertainOrTouching)
    );
    let r = Rect {
        x: 5.,
        y: 3.7,
        width: 0.2,
        height: 0.2,
    };
    let out = propose_measured_replacement32_separated_typed(
        &p,
        0,
        &[1, 2],
        &band(),
        &[r],
        &mut Work::default(),
    )
    .unwrap();
    assert!(
        matches!(out,MeasuredOutcome::GeometryRefused(ref g) if g.kind==GeometryRefusalKind::Protected)
    );
}
#[test]
fn malformed_later_input_cannot_hide_behind_unknown_geometry() {
    let degenerate = vec![[3., 3.], [8., 3.], [5., 3.], [5., 4.]];
    for field in ["id", "fit"] {
        let mut v = fixture();
        v["edges"][3][field] = json!("invalid");
        let p = parse(&v, &mut Work::default());
        assert!(
            propose_measured_replacement32_separated_typed(
                &p,
                0,
                &[1, 2],
                &degenerate,
                &[],
                &mut Work::default()
            )
            .is_err()
        );
    }
    let p = parse(&fixture(), &mut Work::default());
    let rs = [
        Rect {
            x: 5.,
            y: 3.7,
            width: 0.2,
            height: 0.2,
        },
        Rect {
            x: f64::NAN,
            y: 1.,
            width: 1.,
            height: 1.,
        },
    ];
    assert!(
        propose_measured_replacement32_separated_typed(
            &p,
            0,
            &[1, 2],
            &band(),
            &rs,
            &mut Work::default()
        )
        .is_err()
    );
}
#[test]
fn parent_message_collision_is_always_fatal() {
    let p = parse(&fixture(), &mut Work::default());
    for msg in [
        "uncertain or touching local geometry",
        "band protected",
        "ring self intersection",
        "work overflow",
    ] {
        let mut parent = |_: usize| Err(msg.to_string());
        let mut w = Work::default();
        w.parent = Some(&mut parent);
        let e =
            propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &band(), &[], &mut w)
                .unwrap_err();
        assert_eq!(e.kind, FatalKind::Parent);
        assert_eq!(e.message, msg);
        assert_eq!(w.used, 0);
    }
}
#[test]
fn typed_last_parent_last_local_cancel_and_overflow_are_atomic() {
    let p = parse(&fixture(), &mut Work::default());
    let before = serde_json::to_vec(p.value()).unwrap();
    let mut base = Work::default();
    propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &band(), &[], &mut base)
        .unwrap();
    let total = base.used;
    let mut w = Work::default();
    w.limit = total - 1;
    assert_eq!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &band(), &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::BudgetDeadlineCancel
    );
    assert_eq!(w.used, total);
    let mut spent = 0;
    let mut cb = |n: usize| {
        spent += n;
        if spent == total {
            Err("band protected".to_string())
        } else {
            Ok(())
        }
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    assert_eq!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &band(), &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::Parent
    );
    assert_eq!(w.used, total - 1);
    let cancel = || true;
    let mut w = Work::default();
    w.cancel = Some(&cancel);
    assert_eq!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &band(), &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::BudgetDeadlineCancel
    );
    let mut w = Work::default();
    w.used = usize::MAX;
    assert_eq!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &band(), &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::Overflow
    );
    assert_eq!(before, serde_json::to_vec(p.value()).unwrap());
}

#[test]
fn refused_terminal_tick_is_still_fatal_and_legacy_strategy_restores() {
    let p = parse(&fixture(), &mut Work::default());
    let bad = vec![[3., 3.], [8., 3.], [5., 3.], [5., 4.]];
    let mut w = Work::default();
    assert!(matches!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &bad, &[], &mut w).unwrap(),
        MeasuredOutcome::GeometryRefused(_)
    ));
    let total = w.used;
    let mut short = Work::default();
    short.limit = total - 1;
    assert_eq!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &bad, &[], &mut short)
            .unwrap_err()
            .kind,
        FatalKind::BudgetDeadlineCancel
    );
    assert_eq!(short.used, total);
    let mut spent = 0;
    let mut cb = |n: usize| {
        spent += n;
        if spent == total {
            Err("uncertain or touching local geometry".to_string())
        } else {
            Ok(())
        }
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    assert_eq!(
        propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &bad, &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::Parent
    );
    assert_eq!(w.used, total - 1);
    let mut reused = Work::default();
    propose_measured_replacement32_separated_typed(&p, 0, &[1, 2], &bad, &[], &mut reused).unwrap();
    // Existing Legacy remains usable after the typed scoped predicate exits.
    assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut reused).is_ok());
}
#[test]
fn complete_headers_late_coordinates_and_local_structure_are_fatal() {
    let p = parse(&fixture(), &mut Work::default());
    for count in [0, 2, 513] {
        let b = vec![[3., 3.]; count];
        assert!(
            propose_measured_replacement32_separated_typed(
                &p,
                0,
                &[1, 2],
                &b,
                &[],
                &mut Work::default()
            )
            .is_err()
        );
    }
    for n in [f64::NAN, f64::INFINITY, -1., 17.] {
        let mut b = vec![[3., 3.], [8., 3.], [5., 3.], [5., 4.]];
        b.push([n, 4.]);
        assert!(
            propose_measured_replacement32_separated_typed(
                &p,
                0,
                &[1, 2],
                &b,
                &[],
                &mut Work::default()
            )
            .is_err()
        );
    }
    assert!(
        propose_measured_replacement32_separated_typed(
            &p,
            0,
            &vec![1; 33],
            &band(),
            &[],
            &mut Work::default()
        )
        .is_err()
    );
    let mut v = fixture();
    let sp = v["edges"][2]["sourcePoints"].as_array_mut().unwrap();
    sp.insert(1, sp[0].clone());
    let p = parse(&v, &mut Work::default());
    let unknown = vec![[3., 3.], [8., 3.], [5., 3.], [5., 4.]];
    assert!(
        propose_measured_replacement32_separated_typed(
            &p,
            0,
            &[1, 2],
            &unknown,
            &[],
            &mut Work::default()
        )
        .is_err()
    );
}
#[test]
fn crossing_and_nontarget_containment_are_explicit_refusals() {
    let p = parse(&fixture(), &mut Work::default());
    let crossing = vec![[3., 3.], [8., 4.], [3., 4.], [8., 3.]];
    assert!(
        matches!(propose_measured_replacement32_separated_typed(&p,0,&[1,2],&crossing,&[],&mut Work::default()).unwrap(),MeasuredOutcome::GeometryRefused(ref g) if g.kind==GeometryRefusalKind::SelfIntersection)
    );
    let mut v = fixture();
    add_island(
        &mut v,
        "#000000",
        &[[5.2, 3.8], [5.6, 3.8], [5.6, 4.2], [5.2, 4.2], [5.2, 3.8]],
    );
    let p = parse(&v, &mut Work::default());
    assert!(matches!(
        propose_measured_replacement32_separated_typed(
            &p,
            0,
            &[1, 2],
            &band(),
            &[],
            &mut Work::default()
        )
        .unwrap(),
        MeasuredOutcome::GeometryRefused(_)
    ));
}

#[test]
fn pure_preflight_exports_complete_checks_and_final_tick_parent() {
    use momo_island_band_proposal::typed_outcome::preflight_measured_replacement32_separated as check;
    let p = parse(&fixture(), &mut Work::default());
    let mut meter = Work::default();
    check(&p, 0, &[1, 2], &band(), &[], &mut meter).unwrap();
    let total = meter.used;
    let mut short = Work::default();
    short.limit = total - 1;
    assert_eq!(
        check(&p, 0, &[1, 2], &band(), &[], &mut short)
            .unwrap_err()
            .kind,
        FatalKind::BudgetDeadlineCancel
    );
    assert_eq!(short.used, total);
    let mut spent = 0;
    let mut cb = |n: usize| {
        spent += n;
        if spent == total {
            Err("band protected".to_string())
        } else {
            Ok(())
        }
    };
    let mut w = Work::default();
    w.parent = Some(&mut cb);
    assert_eq!(
        check(&p, 0, &[1, 2], &band(), &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::Parent
    );
    assert_eq!(w.used, total - 1);
    let cancel = || true;
    let mut w = Work::default();
    w.cancel = Some(&cancel);
    assert_eq!(
        check(&p, 0, &[1, 2], &band(), &[], &mut w)
            .unwrap_err()
            .kind,
        FatalKind::BudgetDeadlineCancel
    );
}
#[test]
fn pure_preflight_accepts_geometry_unknown_but_not_structure_or_frame() {
    use momo_island_band_proposal::typed_outcome::preflight_measured_replacement32_separated as check;
    let p = parse(&fixture(), &mut Work::default());
    let unknown = vec![[3., 3.], [8., 3.], [5., 3.], [5., 4.]];
    check(&p, 0, &[1, 2], &unknown, &[], &mut Work::default()).unwrap();
    let boundary = vec![[0., 0.], [16., 0.], [16., 12.], [0., 12.]];
    check(&p, 0, &[1, 2], &boundary, &[], &mut Work::default()).unwrap();
    let mut bad = boundary.clone();
    bad[3][1] = 12.0001;
    assert!(check(&p, 0, &[1, 2], &bad, &[], &mut Work::default()).is_err());
    let mut zero = band();
    zero[1] = zero[0];
    assert!(check(&p, 0, &[1, 2], &zero, &[], &mut Work::default()).is_err());
}
