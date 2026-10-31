use super::*;
#[test]
fn final_tick_cancel_no_half_proposal() {
    use std::cell::Cell;
    let v = parent();
    let mut parse = Work::default();
    let p = frozen(&v, &mut parse);
    let count = Cell::new(0usize);
    let no = || {
        count.set(count.get() + 1);
        false
    };
    let mut w = Work::default();
    w.cancel = Some(&no);
    assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_ok());
    let last = count.get();
    let count2 = Cell::new(0usize);
    let last_cancel = || {
        count2.set(count2.get() + 1);
        count2.get() >= last
    };
    let mut w = Work::default();
    w.cancel = Some(&last_cancel);
    assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    assert_eq!(count2.get(), last);
    assert_eq!(p.value(), &v);
}
#[test]
fn untouched_separate_hole_dense_remap_keeps_fit_and_nonq_source() {
    let mut v = parent();
    let p = [[10.1, 6.], [11., 6.], [11., 7.], [10.1, 7.], [10.1, 6.]];
    v["edges"]
        .as_array_mut()
        .unwrap()
        .push(edge(3, 3, Some(0), &p));
    v["faces"][0]["rings"]
        .as_array_mut()
        .unwrap()
        .push(json!([{"edge":3,"reverse":true}]));
    v["faces"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":3,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":3,"reverse":false}]]}));
    let mut w = Work::default();
    let d = frozen(&v, &mut w);
    let q = propose(&d, 0, &[1, 2], &band(), &[], &mut w).unwrap();
    let e = &q.graph["edges"][q.old_edge_to_new[3].unwrap()];
    assert_eq!(e["sourcePoints"], v["edges"][3]["sourcePoints"]);
    assert_eq!(e["fit"], v["edges"][3]["fit"]);
    assert_eq!(
        e["sourcePoints"][0]["x"].as_f64().unwrap().to_bits(),
        10.1f64.to_bits()
    );
    assert_eq!(q.old_face_to_new, vec![0, 1, 1, 2]);
    assert_eq!(e["left"], json!(2));
    assert_eq!(q.graph["faces"][2]["fill"], v["faces"][3]["fill"]);
}
fn edge(id: usize, left: usize, right: Option<usize>, p: &[P]) -> Value {
    json!({"id":id,"left":left,"right":right,"startNode":id,"endNode":id,"closed":true,
 "sourcePoints":p.iter().map(|q|json!({"x":q[0],"y":q[1]})).collect::<Vec<_>>(),"fit":{"start":{"x":p[0][0],"y":p[0][1]},"segments":p.iter().skip(1).map(|q|json!({"kind":"line","to":{"x":q[0],"y":q[1]}})).collect::<Vec<_>>(),"maxError":0.,"p95Error":0.,"samplingStep":0.01,"convergenceDelta":0.,"tolerance":0.5}})
}
fn parent() -> Value {
    let outer = [[0.1, 0.1], [12., 0.1], [12., 10.], [0.1, 10.], [0.1, 0.1]];
    let a = [[2., 3.], [4., 3.], [4., 5.], [2., 5.], [2., 3.]];
    let b = [[7., 3.], [9., 3.], [9., 5.], [7., 5.], [7., 3.]];
    json!({"schemaVersion":1,"coordinateVersion":1,"width":12,"height":10,"generation":4,"sourceHash":"original-untrusted","flatProfile":{"version":4,"sourceMeasurement":{"test":"not re-sealed"}},
 "edges":[edge(0,0,None,&outer),edge(1,1,Some(0),&a),edge(2,2,Some(0),&b)],"faces":[{"id":0,"fill":"#ccaa55","opacity":1.,"rings":[[{"edge":0,"reverse":false}],[{"edge":1,"reverse":true}],[{"edge":2,"reverse":true}]]},{"id":1,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":1,"reverse":false}]]},{"id":2,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":2,"reverse":false}]]}]})
}
fn band() -> Vec<P> {
    vec![[3., 3.5], [8., 3.5], [8., 4.5], [3., 4.5]]
}
fn frozen(v: &Value, w: &mut Work<'_>) -> FrozenParentDoc {
    FrozenParentDoc::parse(&serde_json::to_vec(v).unwrap(), w).unwrap()
}
#[test]
fn original_identity_is_not_two_to_one_red() {
    let v = parent();
    assert_eq!(
        v["faces"].as_array().unwrap().len(),
        3,
        "old identity baseline remains two White islands"
    );
}
#[test]
fn enclosed_two_to_one_shared_reverse_and_nonq_bits() {
    let v = parent();
    let bytes = serde_json::to_vec(&v).unwrap();
    let mut w = Work::default();
    let p = frozen(&v, &mut w);
    let q = propose(&p, 0, &[1, 2], &band(), &[], &mut w).unwrap();
    assert_eq!(q.graph["faces"].as_array().unwrap().len(), 2);
    assert_eq!(q.retired_edges, vec![1, 2]);
    assert_eq!(q.old_edge_to_new, vec![Some(0), None, None]);
    assert_eq!(q.graph["edges"][0], v["edges"][0]);
    assert_eq!(q.graph["faces"][0]["fill"], v["faces"][0]["fill"]);
    assert_eq!(
        q.graph["faces"][0]["rings"][1],
        json!([{"edge":1,"reverse":true}])
    );
    assert_eq!(
        q.graph["faces"][1]["rings"][0],
        json!([{"edge":1,"reverse":false}])
    );
    assert!(!q.source_approved && q.untrusted);
    assert!(q.graph.get("flatProfile").is_none());
    assert_eq!(
        q.graph["edges"][0]["sourcePoints"][0]["x"]
            .as_f64()
            .unwrap()
            .to_bits(),
        0.1f64.to_bits()
    );
    assert_eq!(bytes, serde_json::to_vec(p.value()).unwrap());
}
#[test]
fn gold_microhole_third_ink_and_other_island_rejected() {
    for color in ["#ccaa55", "#ff0000", "#ffffff"] {
        let mut v = parent();
        let p = [[5., 3.8], [6., 3.8], [6., 4.2], [5., 4.2], [5., 3.8]];
        v["edges"]
            .as_array_mut()
            .unwrap()
            .push(edge(3, 3, Some(0), &p));
        v["faces"][0]["rings"]
            .as_array_mut()
            .unwrap()
            .push(json!([{"edge":3,"reverse":true}]));
        v["faces"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":3,"fill":color,"opacity":1.,"rings":[[{"edge":3,"reverse":false}]]}));
        let mut w = Work::default();
        let p = frozen(&v, &mut w);
        assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    }
}
#[test]
fn protection_multiparent_frame_nonisland_rejected() {
    let v = parent();
    let mut w = Work::default();
    let p = frozen(&v, &mut w);
    assert!(
        propose(
            &p,
            0,
            &[1, 2],
            &band(),
            &[Rect {
                x: 5.,
                y: 3.5,
                width: 1.,
                height: 1.
            }],
            &mut w
        )
        .is_err()
    );
    for mode in 0..3 {
        let mut v = parent();
        if mode == 0 {
            v["edges"][1]["right"] = json!(2)
        } else if mode == 1 {
            v["edges"][1]["right"] = Value::Null
        } else {
            v["faces"][1]["rings"]
                .as_array_mut()
                .unwrap()
                .push(json!([{"edge":1,"reverse":false}]))
        }
        let mut w = Work::default();
        let p = frozen(&v, &mut w);
        assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    }
}
#[test]
fn header_budget_cancel_atomic() {
    let v = parent();
    let mut w = Work::default();
    let p = frozen(&v, &mut w);
    let before = serde_json::to_vec(p.value()).unwrap();
    w.limit = w.used;
    assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    assert_eq!(before, serde_json::to_vec(p.value()).unwrap());
    let mut w = Work::default();
    let yes = || true;
    w.cancel = Some(&yes);
    assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
    assert_eq!(w.used, 1);
    let mut w = Work::default();
    let oversized = vec![[0., 0.]; 513];
    assert!(propose(&p, 0, &[1, 2], &oversized, &[], &mut w).is_err());
    assert_eq!(w.used, 1);
}
#[test]
fn local_count_preallocation_and_invalid_fit() {
    let mut v = parent();
    v["edges"][1]["sourcePoints"] = json!(
        (0..514)
            .map(|i| json!({"x":2.+i as f64*0.001,"y":3.}))
            .collect::<Vec<_>>()
    );
    let mut w = Work::default();
    let p = frozen(&v, &mut w);
    let err = propose(&p, 0, &[1, 2], &band(), &[], &mut w).unwrap_err();
    assert!(err.contains("before ring allocation"));
    let mut v = parent();
    v["edges"][0]["fit"]["segments"][0]["kind"] = json!("unknown");
    let mut w = Work::default();
    let p = frozen(&v, &mut w);
    assert!(propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err());
}
#[test]
fn declared_gold_holes_outside_gold_outer_are_not_islands() {
    let mut v = parent();
    v["edges"][0] = edge(
        0,
        0,
        None,
        &[[0., 0.], [1., 0.], [1., 1.], [0., 1.], [0., 0.]],
    );
    let mut w = Work::default();
    let p = frozen(&v, &mut w);
    assert!(
        propose(&p, 0, &[1, 2], &band(), &[], &mut w).is_err(),
        "shared-ID declarations do not prove physical Gold enclosure"
    );
}
