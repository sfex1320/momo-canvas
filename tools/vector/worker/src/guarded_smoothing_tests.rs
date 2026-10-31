use super::*;
use crate::{
    Region,
    document::{self, Face, Reference, SharedEdge},
};
thread_local! {static EXPIRE:std::cell::Cell<Option<usize>>=const{std::cell::Cell::new(None)};}
pub(super) fn committed() {
    EXPIRE.with(|v| {
        if let Some(n) = v.get() {
            v.set(Some(n + 1));
            crate::optional_budget::expire_now_for_test();
        }
    });
}
fn baseline() -> (Document, Options) {
    let circle = |radius: f64| {
        let mut p = (0..64)
            .map(|i| {
                let t = i as f64 / 64. * std::f64::consts::TAU;
                Point {
                    x: 32. + radius * t.cos(),
                    y: 32. + radius * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        p.push(p[0]);
        p
    };
    let edges = [circle(20.), circle(0.8)]
        .into_iter()
        .enumerate()
        .map(|(id, source)| SharedEdge {
            id,
            left: if id == 0 { Some(0) } else { None },
            right: if id == 0 { None } else { Some(0) },
            start_node: id as u32,
            end_node: id as u32,
            closed: true,
            fit: crate::preserve_polyline(&source, 0.5).unwrap(),
            source_points: source,
        })
        .collect();
    let doc = Document {
        schema_version: 1,
        source_hash: Some("synthetic-only".into()),
        coordinate_version: 1,
        fallback_edges: vec![0, 1],
        source_boundary_fallback: None,
        flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
        width: 64,
        height: 64,
        generation: 3,
        edges,
        faces: vec![Face {
            id: 0,
            fill: "#ffcc66".into(),
            opacity: 1.,
            rings: vec![
                vec![Reference {
                    edge: 0,
                    reverse: false,
                }],
                vec![Reference {
                    edge: 1,
                    reverse: true,
                }],
            ],
        }],
    };
    document::validate(&doc).unwrap();
    (
        doc,
        Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
    )
}
fn value(doc: &Document) -> serde_json::Value {
    serde_json::to_value(doc).unwrap()
}
#[test]
fn reduces_real_curves_and_keeps_hole_source_and_every_non_fit_field() {
    let (mut doc, options) = baseline();
    let before = value(&doc);
    let hole = serde_json::to_value(&doc.edges[1].fit).unwrap();
    let count = attempt(&mut doc, &options, Duration::from_secs(5)).unwrap();
    assert!(count > 0);
    assert!(doc.edges[0].fit.segments.len() < 64);
    assert_eq!(serde_json::to_value(&doc.edges[1].fit).unwrap(), hole);
    let mut after = value(&doc);
    let mut baseline = before;
    for v in [&mut after, &mut baseline] {
        for e in v["edges"].as_array_mut().unwrap() {
            e.as_object_mut().unwrap().remove("fit");
        }
    }
    assert_eq!(after, baseline);
    document::validate(&doc).unwrap();
    assert!(
        crate::ring_area_rollback::changed_ring_witnesses(&baseline_doc(), &doc)
            .unwrap()
            .is_empty()
    );
}
fn baseline_doc() -> Document {
    baseline().0
}
#[test]
fn explicit_region_preserves_whole_intersecting_edge() {
    let (mut doc, mut options) = baseline();
    options.protected_regions = vec![Region {
        x: 50.,
        y: 31.,
        width: 4.,
        height: 2.,
    }];
    let before = value(&doc);
    assert_eq!(
        attempt(&mut doc, &options, Duration::from_secs(5)).unwrap(),
        0
    );
    assert_eq!(value(&doc), before);
}
#[test]
fn zero_budget_atomically_keeps_the_existing_document() {
    let (mut doc, options) = baseline();
    let before = value(&doc);
    assert!(attempt(&mut doc, &options, Duration::ZERO).is_err());
    assert_eq!(value(&doc), before);
}
#[test]
fn generic_document_does_not_enter_flat_postprocess() {
    let (mut doc, options) = baseline();
    doc.flat_profile = None;
    let before = value(&doc);
    assert_eq!(
        attempt(&mut doc, &options, Duration::from_secs(5)).unwrap(),
        0
    );
    assert_eq!(value(&doc), before);
}
#[test]
fn expiry_after_real_fit_proposal_never_changes_original_bits() {
    let (mut doc, options) = baseline();
    doc.edges[0].fit.start.x = -0.;
    // 使用有效基线，另将可保持符号位的原文档字段设为负零。
    doc.edges[0].fit.start = doc.edges[0].source_points[0];
    doc.edges[0].fit.convergence_delta = -0.;
    let before = value(&doc);
    let bits = doc.edges[0].fit.convergence_delta.to_bits();
    EXPIRE.with(|v| v.set(Some(0)));
    let outcome = attempt(&mut doc, &options, Duration::from_secs(5));
    let n = EXPIRE.with(|v| v.replace(None).unwrap());
    assert!(n > 0);
    assert!(outcome.is_err());
    assert_eq!(value(&doc), before);
    assert_eq!(doc.edges[0].fit.convergence_delta.to_bits(), bits);
}
#[test]
fn authority_and_control_hull_regions_are_excluded() {
    let (mut doc, mut options) = baseline();
    let p = doc.flat_profile.as_mut().unwrap();
    p.corner_authority = Some(crate::corner_source::CornerAuthority {
        version: 1,
        protected_regions: vec![],
        reports: vec![],
        local_reports: vec![],
        edges: vec![crate::corner_source::EdgeRecovery {
            edge: 0,
            original_points: doc.edges[0].source_points.clone(),
            rotation: 0,
            start: 0,
            end: 2,
            report: 0,
            candidate: 0,
        }],
    });
    assert!(excluded(&doc, &options).unwrap().contains(&0));
    doc.flat_profile.as_mut().unwrap().corner_authority = None;
    doc.edges[0].fit.segments[0] = crate::Segment::Cubic {
        control1: Point { x: 62., y: 62. },
        control2: Point { x: 62., y: 62. },
        to: doc.edges[0].source_points[1],
    };
    options.protected_regions.push(Region {
        x: 60.,
        y: 60.,
        width: 3.,
        height: 3.,
    });
    assert!(excluded(&doc, &options).unwrap().contains(&0));
}
#[test]
fn shared_source_owner_normalizes_zero_and_excludes_same_edge_repeats() {
    let (mut doc, _) = baseline();
    let p = Point { x: 0., y: 9. };
    doc.edges[0].source_points.extend([p, p]);
    assert!(!owners(&doc).unwrap()[&key(p)].1);
    doc.edges[1].source_points.push(Point { x: -0., y: 9. });
    assert!(owners(&doc).unwrap()[&key(p)].1);
}
#[test]
fn invalid_records_are_refused_even_when_detail_guard_is_disabled() {
    let (mut doc, mut options) = baseline();
    options.protect_details = false;
    doc.edges[0].id = 99;
    let before = value(&doc);
    assert!(attempt(&mut doc, &options, Duration::from_secs(5)).is_err());
    assert_eq!(value(&doc), before);
}

mod independent_resource_regression {

    use super::*;
    use crate::document::{Face, Reference, SharedEdge};
    fn circle(x: f64, r: f64, n: usize) -> Vec<Point> {
        let mut p = (0..n)
            .map(|i| {
                let t = i as f64 / n as f64 * std::f64::consts::TAU;
                Point {
                    x: x + r * t.cos(),
                    y: 32. + r * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        p.push(p[0]);
        p
    }
    #[test]
    fn later_resource_error_must_discard_prior_success() {
        let a = circle(32., 20., 64);
        let b = circle(80., 1., 65_536);
        let error = match crate::shared_tangent::candidate(&b, 0.5, &[]) {
            Err(e) => e,
            Ok(_) => panic!("高密度源必须真实触发资源拒绝"),
        };
        eprintln!("INDEPENDENT later candidate error={error}");
        assert!(
            error.contains("2M") || error.contains("预算"),
            "必须是真资源拒绝: {error}"
        );
        let edges = [a, b]
            .into_iter()
            .enumerate()
            .map(|(id, source)| SharedEdge {
                id,
                left: Some(id),
                right: None,
                start_node: id as u32,
                end_node: id as u32,
                closed: true,
                fit: crate::preserve_polyline(&source, 0.5).unwrap(),
                source_points: source,
            })
            .collect();
        let mut doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![0, 1],
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
            width: 128,
            height: 64,
            generation: 0,
            edges,
            faces: (0..2)
                .map(|id| Face {
                    id,
                    fill: if id == 0 { "#fff" } else { "#000" }.into(),
                    opacity: 1.,
                    rings: vec![vec![Reference {
                        edge: id,
                        reverse: false,
                    }]],
                })
                .collect(),
        };
        document::validate(&doc).unwrap();
        let before = serde_json::to_value(&doc).unwrap();
        let options = Options {
            tolerance: 0.5,
            protect_details: false,
            protected_regions: vec![],
        };
        let result = attempt(&mut doc, &options, Duration::from_secs(60));
        eprintln!(
            "INDEPENDENT attempt={result:?}; first segments={}",
            doc.edges[0].fit.segments.len()
        );
        assert!(result.is_err(), "后续资源拒绝不能变为部分成功");
        assert_eq!(
            serde_json::to_value(&doc).unwrap(),
            before,
            "任何中间资源错误必须保留全部baseline"
        );
    }
}

#[test]
fn only_explicit_geometry_rejections_are_recoverable() {
    for s in [
        "有序候选访问超过2M",
        "有序候选超过512段",
        "有序细分超过32层",
        "有序候选超过2048次独立测量调用",
        "有序源输入不合法",
        "未知拒绝",
        "有序候选丢失精确保点",
    ] {
        assert!(!geometric_rejection(s), "资源/未知错误不得被吞掉: {s}");
    }
    assert!(geometric_rejection(
        "两点span无法同时满足共享非零切线/有序/原内门: 0..1"
    ));
    assert!(geometric_rejection("完整原source门拒绝有序候选: 0.61"));
}

#[test]
fn local_v2_authority_preflight_keeps_corner_edge_exclusion_and_strict_invalid_rejection() {
    let b = crate::corner_coverage::integration_tests::joint_png();
    let o = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let d = crate::trace::trace_flat_logo(&b, &o, &[], 2).unwrap();
    let a = d
        .flat_profile
        .as_ref()
        .unwrap()
        .corner_authority
        .as_ref()
        .unwrap();
    assert_eq!(a.version, 2);
    preflight(&d, &o).unwrap();
    let locks = excluded(&d, &o).unwrap();
    assert!(a.edges.iter().all(|e| locks.contains(&e.edge)));
    let mut next = d.clone();
    let bits = serde_json::to_vec(&next).unwrap();
    assert!(attempt(&mut next, &o, Duration::ZERO).is_err());
    assert_eq!(bits, serde_json::to_vec(&next).unwrap());
    let mut bad = d.clone();
    bad.flat_profile
        .as_mut()
        .unwrap()
        .corner_authority
        .as_mut()
        .unwrap()
        .local_reports
        .clear();
    assert!(preflight(&bad, &o).is_err());
    let mut bad = d.clone();
    bad.flat_profile
        .as_mut()
        .unwrap()
        .corner_authority
        .as_mut()
        .unwrap()
        .reports
        .push(a.local_reports[0].report.clone());
    assert!(preflight(&bad, &o).is_err());
    let mut bad = d.clone();
    bad.flat_profile
        .as_mut()
        .unwrap()
        .corner_authority
        .as_mut()
        .unwrap()
        .local_reports[0]
        .window
        .point_index = usize::MAX;
    assert!(preflight(&bad, &o).is_err());
    let mut bad = d.clone();
    bad.flat_profile
        .as_mut()
        .unwrap()
        .corner_authority
        .as_mut()
        .unwrap()
        .version = 3;
    assert!(preflight(&bad, &o).is_err());
    crate::trace::verify_source(&d, &b).unwrap();
    document::validate(&d).unwrap();
}
