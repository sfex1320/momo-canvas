include!("independent.rs");

#[test]
fn quantized_protection_touch_containment_and_disjoint_control() {
    let mut near = fixture();
    let x = 2. + 0.4 / Q;
    near["edges"][1] = edge(
        1,
        1,
        Some(0),
        &[[x, 3.], [4., 3.], [4., 5.], [x, 5.], [x, 3.]],
    );
    for (r, reject) in [
        (
            Rect {
                x: 2. - 0.2 / Q,
                y: 3.25,
                width: 0.2 / Q,
                height: 0.5,
            },
            true,
        ),
        (
            Rect {
                x: 2. + 0.1 / Q,
                y: 3.25,
                width: 0.1 / Q,
                height: 0.5,
            },
            true,
        ),
        (
            Rect {
                x: 2. - 0.6 / Q,
                y: 3.25,
                width: 0.2 / Q,
                height: 0.5,
            },
            false,
        ),
    ] {
        assert!(
            r.x + r.width < x,
            "all controls must miss original White geometry"
        );
        let p = parse(&near, &mut Work::default());
        let before = p.value().clone();
        let out = propose(&p, 0, &[1, 2], &band(), &[r], &mut Work::default());
        assert_eq!(out.is_err(), reject);
        assert_eq!(p.value(), &before);
        if reject {
            assert_eq!(out.unwrap_err(), "quantized Union protected");
        }
    }
}

#[test]
fn only_selected_materials_require_exact_opacity_one() {
    let mut v = fixture();
    v["faces"][3]["opacity"] = json!(0.5);
    let p = parse(&v, &mut Work::default());
    let out = propose(&p, 0, &[1, 2], &band(), &[], &mut Work::default()).unwrap();
    assert_eq!(
        out.graph["faces"][out.old_face_to_new[3]]["opacity"],
        json!(0.5)
    );
    for target in [0, 1, 2] {
        let mut v = fixture();
        v["faces"][target]["opacity"] = json!(1.0 - f64::EPSILON);
        let p = parse(&v, &mut Work::default());
        assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut Work::default()).is_err());
        assert_eq!(p.value(), &v);
    }
}
