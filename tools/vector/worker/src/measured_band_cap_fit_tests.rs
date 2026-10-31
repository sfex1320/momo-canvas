use super::*;
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn band() -> (Vec<Point>, SideEndpoints) {
    let mut pts: Vec<_> = (0..=32)
        .map(|i| {
            let x = i as f64 / 4.;
            p(x, 0.02 * x * x)
        })
        .collect();
    pts.extend((0..=32).rev().map(|i| {
        let x = i as f64 / 4.;
        p(x, 0.02 * x * x + 0.2)
    }));
    pts.push(pts[0]);
    (
        pts,
        SideEndpoints {
            first: [0, 32],
            second: [33, 65],
        },
    )
}
fn endpoint(s: &Segment) -> Point {
    match s {
        Segment::Line { to } | Segment::Cubic { to, .. } => *to,
    }
}
fn verify(out: &Generated, source: &[Point]) {
    assert_eq!(
        serde_json::to_vec(&out.source_snapshot).unwrap(),
        serde_json::to_vec(source).unwrap()
    );
    assert_eq!(out.candidate_count, 4);
    assert!(
        !out.source_approved
            && !out.physical_width_approved
            && !out.design_endpoints_approved
            && !out.quality_accepted
    );
    for (c, t) in out.candidates.iter().zip(TOLERANCES) {
        assert_eq!(c.fit.start, source[0]);
        assert_eq!(endpoint(c.fit.segments.last().unwrap()), source[0]);
        assert_eq!(c.fit.tolerance, t);
        assert!(c.fit.max_error <= t);
        let mut last = 0;
        for (i, s) in c.source_spans.iter().enumerate() {
            assert_eq!(s.fit_segment_index, i);
            assert_eq!(s.source_start, last);
            assert!(s.source_end > s.source_start);
            last = s.source_end;
        }
        assert_eq!(last, source.len() - 1);
        for cap in &c.cap_identities {
            assert!(cap.nonzero_cap_chord);
            assert_eq!(cap.evidence_kind, "nonzeroCapChord-self-projection-only");
            assert_eq!(cap.endpoints[0], source[cap.source_indices[0]]);
            assert_eq!(cap.endpoints[1], source[cap.source_indices[1]]);
            assert!(matches!(
                c.fit.segments[cap.fit_segment_index],
                Segment::Line { .. }
            ));
            assert_eq!(
                endpoint(&c.fit.segments[cap.fit_segment_index]),
                cap.endpoints[1]
            );
        }
    }
}
#[test]
fn gradual_band_preserves_caps_and_reduces_segments() {
    let (s, e) = band();
    let out = fit_cap_preserving(&s, e, &[], &mut Work::default()).unwrap();
    verify(&out, &s);
    assert!(
        out.candidates
            .iter()
            .all(|c| c.fit.segments.len() < s.len() / 2)
    );
}
#[test]
fn narrow_cap_exact_not_rounded_or_expanded() {
    let s = vec![
        p(0., 0.),
        p(4., 0.),
        p(4., 2f64.powi(-35)),
        p(0., 2f64.powi(-35)),
        p(0., 0.),
    ];
    let e = SideEndpoints {
        first: [0, 1],
        second: [2, 3],
    };
    let out = fit_cap_preserving(&s, e, &[], &mut Work::default()).unwrap();
    verify(&out, &s);
    assert_eq!(out.candidates[0].fit.segments.len(), 4);
}
#[test]
fn arbitrary_seam_and_reverse_keep_complete_original_order() {
    let (s, e) = band();
    let n = s.len() - 1;
    let mut r = s[..n].to_vec();
    r.rotate_left(7);
    r.push(r[0]);
    let map = |i: usize| (i + n - 7) % n;
    let e = SideEndpoints {
        first: e.first.map(map),
        second: e.second.map(map),
    };
    verify(
        &fit_cap_preserving(&r, e, &[], &mut Work::default()).unwrap(),
        &r,
    );
    let mut v = r[..n].to_vec();
    v.reverse();
    v.push(v[0]);
    let map = |i: usize| n - 1 - i;
    let rev = SideEndpoints {
        first: [map(e.second[1]), map(e.second[0])],
        second: [map(e.first[1]), map(e.first[0])],
    };
    verify(
        &fit_cap_preserving(&v, rev, &[], &mut Work::default()).unwrap(),
        &v,
    );
}
#[test]
fn explicit_intentional_corner_survives() {
    let s = vec![
        p(0., 0.),
        p(2., 0.),
        p(2.1, 1.),
        p(2.2, 0.),
        p(4., 0.),
        p(4., 2.),
        p(0., 2.),
        p(0., 0.),
    ];
    let e = SideEndpoints {
        first: [0, 4],
        second: [5, 6],
    };
    let out = fit_cap_preserving(&s, e, &[2], &mut Work::default()).unwrap();
    verify(&out, &s);
    for c in out.candidates {
        assert!(c.fit.segments.iter().any(|x| endpoint(x) == s[2]));
    }
}
#[test]
fn unrelated_hole_and_input_bytes_unchanged() {
    let (s, e) = band();
    let hole = vec![p(1., 1.), p(1.1, 1.), p(1., 1.1), p(1., 1.)];
    let before = serde_json::to_vec(&(s.clone(), hole.clone())).unwrap();
    fit_cap_preserving(&s, e, &[], &mut Work::default()).unwrap();
    assert_eq!(before, serde_json::to_vec(&(s, hole)).unwrap());
}
#[test]
fn bad_indices_nonadjacent_cap_closure_duplicates_and_numbers_refused() {
    let (s, e) = band();
    for x in [
        SideEndpoints {
            first: [0, 0],
            second: e.second,
        },
        SideEndpoints {
            first: [0, 31],
            second: e.second,
        },
        SideEndpoints {
            first: [0, 1000],
            second: e.second,
        },
    ] {
        assert!(matches!(
            fit_cap_preserving(&s, x, &[], &mut Work::default()),
            Err(Error::Input(_))
        ));
    }
    for x in [f64::NAN, f64::INFINITY, -0.] {
        let mut b = s.clone();
        b[5].x = x;
        assert!(matches!(
            fit_cap_preserving(&b, e, &[], &mut Work::default()),
            Err(Error::Input(_))
        ));
    }
    let mut b = s.clone();
    b.pop();
    assert!(fit_cap_preserving(&b, e, &[], &mut Work::default()).is_err());
    let mut b = s.clone();
    b[4] = b[3];
    assert!(fit_cap_preserving(&b, e, &[], &mut Work::default()).is_err());
    assert!(fit_cap_preserving(&s, e, &[s.len()], &mut Work::default()).is_err());
}
#[test]
fn parent_first_cancellation_deadline_and_commit_no_prefix() {
    let (s, e) = band();
    let mut seen = 0;
    let mut parent = |n| {
        seen += n;
        Err("coplanar_segment budget string collision".into())
    };
    let mut w = Work {
        parent: Some(&mut parent),
        ..Work::default()
    };
    assert!(matches!(
        fit_cap_preserving(&s, e, &[], &mut w),
        Err(Error::Parent(_))
    ));
    assert_eq!(w.used, 0);
    drop(w);
    assert!(seen > 0);
    let mut w = Work {
        cancel: Some(&|| true),
        ..Work::default()
    };
    assert!(matches!(
        fit_cap_preserving(&s, e, &[], &mut w),
        Err(Error::Cancelled)
    ));
    let mut w = Work {
        deadline: Instant::now(),
        ..Work::default()
    };
    assert!(matches!(
        fit_cap_preserving(&s, e, &[], &mut w),
        Err(Error::Deadline)
    ));
    let mut w = Work::default();
    fit_cap_preserving(&s, e, &[], &mut w).unwrap();
    let used = w.used;
    let mut w = Work {
        limit: used - 1,
        ..Work::default()
    };
    assert!(matches!(
        fit_cap_preserving(&s, e, &[], &mut w),
        Err(Error::Budget)
    ));
    assert_eq!(w.phase, "commit");
}
#[test]
fn precharge_is_conservative_not_claimed_actual() {
    let (s, e) = band();
    let mut w = Work::default();
    let out = fit_cap_preserving(&s, e, &[], &mut w).unwrap();
    assert_eq!(
        out.candidates
            .iter()
            .map(|c| c.kernel_precharged)
            .sum::<usize>(),
        16_000_000
    );
    assert!(
        out.candidates
            .iter()
            .all(|c| c.kernel_visits <= c.kernel_precharged)
    );
}

#[test]
fn exact_cap_start_bits_and_final_parent_failure_are_explicit() {
    let (s, e) = band();
    let mut work = Work::default();
    let out = fit_cap_preserving(&s, e, &[], &mut work).unwrap();
    for c in &out.candidates {
        let mut starts = vec![c.fit.start];
        starts.extend(c.fit.segments.iter().map(endpoint));
        for cap in &c.cap_identities {
            assert_eq!(key(starts[cap.fit_segment_index]), key(cap.endpoints[0]));
            assert_eq!(
                key(starts[cap.fit_segment_index + 1]),
                key(cap.endpoints[1])
            );
            for j in 0..2 {
                assert_eq!(
                    cap.endpoint_bits[j],
                    [
                        format!("{:016x}", cap.endpoints[j].x.to_bits()),
                        format!("{:016x}", cap.endpoints[j].y.to_bits())
                    ]
                );
            }
        }
    }
    let target = work.used;
    let mut sum = 0;
    let mut parent = |n| {
        sum += n;
        if sum == target {
            Err("not_exactly_two_roots".into())
        } else {
            Ok(())
        }
    };
    let mut work = Work {
        parent: Some(&mut parent),
        ..Work::default()
    };
    assert!(matches!(
        fit_cap_preserving(&s, e, &[], &mut work),
        Err(Error::Parent(_))
    ));
    assert_eq!(work.phase, "commit");
    println!(
        "CAP_FIT_COUNTS {:?}",
        out.candidates
            .iter()
            .map(|c| (
                c.fit.tolerance,
                c.fit.segments.len(),
                c.kernel_visits,
                c.kernel_precharged
            ))
            .collect::<Vec<_>>()
    );
}
