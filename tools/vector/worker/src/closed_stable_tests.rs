use super::*;
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn raw_circle() -> Vec<Point> {
    let (w, h) = (48, 48);
    let mut labels = vec![0; w * h];
    for y in 0..h {
        for x in 0..w {
            labels[y * w + x] = u16::from((x as f64 - 23.37).hypot(y as f64 - 23.2) <= 10.3);
        }
    }
    let map = inkvec_trace::planar::build(&labels, w, h, 2);
    let e = map
        .edges
        .iter()
        .filter(|e| e.left != u16::MAX && e.right != u16::MAX)
        .max_by_key(|e| e.points.len())
        .unwrap();
    let mut s = e
        .points
        .iter()
        .map(|q| p(q.x + 0.5, q.y + 0.5))
        .collect::<Vec<_>>();
    assert!(e.closed);
    s.push(s[0]);
    s
}
fn rotated(s: &[Point], offset: usize) -> Vec<Point> {
    let n = s.len() - 1;
    let mut r = (0..n).map(|i| s[(i + offset) % n]).collect::<Vec<_>>();
    r.push(r[0]);
    r
}
fn square() -> Vec<Point> {
    let mut s = vec![];
    for x in 0..20 {
        s.push(p(x as f64, 0.));
    }
    for y in 0..20 {
        s.push(p(20., y as f64));
    }
    for x in (1..=20).rev() {
        s.push(p(x as f64, 20.));
    }
    for y in (1..=20).rev() {
        s.push(p(0., y as f64));
    }
    s.push(s[0]);
    s
}
#[test]
fn closed_circle_index_one_has_actual_cyclic_arms_and_is_not_a_stable_corner() {
    let s = raw_circle();
    assert_eq!(s[1], p(22., 14.));
    assert_eq!(
        stable_indices(&s, &[]).unwrap(),
        vec![0, s.len() - 1],
        "不能因数组前向臂缺失保留像素台阶角"
    );
}
#[test]
fn rotating_closed_circle_seam_cannot_create_new_automatic_corners() {
    let s = raw_circle();
    for i in 0..s.len() - 1 {
        let r = rotated(&s, i);
        assert_eq!(
            stable_indices(&r, &[]).unwrap(),
            vec![0, r.len() - 1],
            "seam rotation {i}"
        );
    }
}
#[test]
fn true_corners_remain_protected_when_crossing_closed_storage_seam() {
    let s = square();
    let corners = BTreeSet::from([
        key(p(0., 0.)),
        key(p(20., 0.)),
        key(p(20., 20.)),
        key(p(0., 20.)),
    ]);
    for offset in [0, 1, 19, 20, 39, 40, 59, 60, 79] {
        let r = rotated(&s, offset);
        let protected = stable_indices(&r, &[]).unwrap();
        let mut actual = protected
            .iter()
            .map(|&i| key(r[i]))
            .collect::<BTreeSet<_>>();
        if !corners.contains(&key(r[0])) {
            actual.remove(&key(r[0]));
        }
        assert_eq!(actual, corners, "seam rotation {offset}");
    }
    let r = rotated(&s, 20);
    assert!(
        seam_corner(&r, &mut Work { used: 0 }).unwrap(),
        "真实角位于seam不能获自由G1"
    );
}
#[test]
fn open_conservative_short_arms_are_unchanged() {
    let s = vec![p(0., 0.), p(1., 0.), p(1., 1.), p(2., 1.)];
    assert_eq!(stable_indices(&s, &[]).unwrap(), vec![0, 1, 2, 3]);
}
#[test]
fn explicit_hard_and_repeated_contact_indices_are_literal() {
    let s = raw_circle();
    let before = s.clone();
    let got = stable_indices(&s, &[1, 12, 1]).unwrap();
    assert!(got.contains(&1) && got.contains(&12));
    assert_eq!(s, before);
    let s = vec![
        p(0., 0.),
        p(10., 0.),
        p(10., 10.),
        p(0., 10.),
        p(0., 0.),
        p(-10., 0.),
        p(-10., -10.),
        p(0., -10.),
        p(0., 0.),
    ];
    let got = stable_indices(&s, &[0, 4, 8]).unwrap();
    for i in [0, 4, 8] {
        assert!(got.contains(&i));
        assert_eq!(s[i], p(0., 0.));
    }
}
#[test]
fn cyclic_walk_is_bounded_for_zero_segments_and_existing_work_limit() {
    let s = vec![
        p(0., 0.),
        p(0., 0.),
        p(3., 0.),
        p(3., 3.),
        p(0., 3.),
        p(0., 0.),
    ];
    let before = s.clone();
    assert!(stable_indices(&s, &[]).is_ok());
    assert_eq!(s, before);
    let mut work = Work { used: MAX_WORK - 1 };
    assert!(stable_with_work(&raw_circle(), &[], &mut work).is_err());
    assert!(work.used > MAX_WORK);
    let s = vec![p(0., 0.), p(0., 0.)];
    assert_eq!(stable_indices(&s, &[]).unwrap(), vec![0, 1]);
}
#[test]
fn closed_scan_obeys_optional_cancel_and_releases_scope() {
    let s = raw_circle();
    let before = s.clone();
    let scope = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(stable_indices(&s, &[]).unwrap_err().contains("预算"));
    drop(scope);
    assert!(stable_indices(&s, &[]).is_ok());
    assert_eq!(s, before);
}
