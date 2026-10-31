use crate::{
    Region,
    document::{self, Document, Options},
    global_expansion_smoothing as global,
};

fn fixture() -> (Document, Options) {
    let mut doc: Document = if let Ok(path) = std::env::var("SOURCE4_PRODUCTION_QA_PARENT") {
        let bytes = std::fs::read(path).unwrap();
        let mut value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        serde_json::from_value(value.get_mut("document").unwrap().take()).unwrap()
    } else {
        use sha2::{Digest, Sha256};
        use std::io::Read;
        let compressed = include_bytes!("../tests/fixtures/source4-public-original.json.gz");
        let mut bytes = Vec::new();
        flate2::read::GzDecoder::new(&compressed[..])
            .take(16 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .unwrap();
        assert!(bytes.len() <= 16 * 1024 * 1024);
        assert_eq!(
            format!("{:x}", Sha256::digest(&bytes)),
            "ef189c4f8c07b18e38891f25008a9d04cdc50aaf0e6f2e35e25f61e92031c051"
        );
        serde_json::from_slice(&bytes).unwrap()
    };
    assert_eq!(doc.flat_profile.as_ref().unwrap().version, 4);
    let options = Options {
        tolerance: 0.25,
        protect_details: true,
        protected_regions: vec![],
    };
    // 真实CLI已走原fallback；逐边原折线构造保留全部实际测量/小孔/引用及来源记录。
    for edge in &mut doc.edges {
        edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance).unwrap();
    }
    document::validate(&doc).unwrap();
    assert!(doc.faces.iter().any(|face| face.rings.len() >= 2));
    (doc, options)
}

fn without_fit(doc: &Document) -> serde_json::Value {
    let mut value = serde_json::to_value(doc).unwrap();
    for edge in value["edges"].as_array_mut().unwrap() {
        edge.as_object_mut().unwrap().remove("fit");
    }
    value
}

#[test]
fn source4_production_dispatch_reduces_curves_preserves_micro_hole_and_source() {
    let (mut doc, options) = fixture();
    let original = doc.clone();
    crate::guarded_smoothing::optimize(&mut doc, &options);
    let before_count: usize = original.edges.iter().map(|e| e.fit.segments.len()).sum();
    let after_count: usize = doc.edges.iter().map(|e| e.fit.segments.len()).sum();
    assert!(after_count < before_count);
    assert!(
        doc.edges
            .iter()
            .flat_map(|e| &e.fit.segments)
            .any(|s| matches!(s, crate::Segment::Cubic { .. }))
    );
    let small = original
        .edges
        .iter()
        .filter(|e| e.closed && e.source_points.len() <= 9)
        .collect::<Vec<_>>();
    assert!(!small.is_empty());
    for edge in small {
        assert_eq!(
            serde_json::to_vec(&doc.edges[edge.id].fit).unwrap(),
            serde_json::to_vec(&edge.fit).unwrap()
        );
    }
    assert_eq!(without_fit(&doc), without_fit(&original));
    assert!(
        crate::ring_area_rollback::changed_ring_witnesses(&original, &doc)
            .unwrap()
            .is_empty()
    );
    document::validate(&doc).unwrap();
}

#[test]
fn source4_production_preserves_all_protected_geometry() {
    let (mut doc, mut options) = fixture();
    options.protected_regions.push(Region {
        x: 0.,
        y: 0.,
        width: doc.width as f64,
        height: doc.height as f64,
    });
    let original = serde_json::to_vec(&doc).unwrap();
    crate::guarded_smoothing::optimize(&mut doc, &options);
    assert_eq!(serde_json::to_vec(&doc).unwrap(), original);
}

#[test]
fn source4_production_does_not_admit_other_profiles_to_new_planner() {
    let (mut doc, options) = fixture();
    doc.flat_profile = None;
    document::validate(&doc).unwrap();
    let original = serde_json::to_vec(&doc).unwrap();
    assert!(global::run(&mut doc, &options).is_err());
    assert_eq!(serde_json::to_vec(&doc).unwrap(), original);
}

#[test]
fn source4_production_reservation_keeps_every_possible_rollback_subset_bounded() {
    // 很大的减点数不能抵扣展开预算；只选正增量之和可容纳的候选。
    let candidates = [(2, 100_000, 0), (1, 30, 7), (0, 20, 4), (3, 2, 1)];
    let (selected, reserved) = global::select(249_990, &candidates).unwrap();
    assert!(selected.contains(&0));
    assert!(reserved <= 250_000);
    assert!(!(selected.contains(&1) && selected.contains(&2)));
    for bits in 0..(1usize << selected.len()) {
        let actual = selected
            .iter()
            .enumerate()
            .filter(|(i, _)| bits & (1 << i) != 0)
            .fold(249_990, |n, (_, &id)| n + candidates[id].2);
        assert!(actual <= reserved && actual <= 250_000);
    }
    assert!(global::select(250_001, &[]).is_err());
}
