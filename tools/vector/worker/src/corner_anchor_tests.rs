use super::*;
fn rec(len: usize, closed: bool, rotation: usize, start: usize, end: usize) -> EdgeRecovery {
    let mut points = (0..len)
        .map(|i| Point {
            x: i as f64,
            y: 1. + (i * i) as f64 / 100.,
        })
        .collect::<Vec<_>>();
    if closed {
        points[len - 1] = points[0];
    }
    EdgeRecovery {
        edge: 0,
        original_points: points,
        rotation,
        start,
        end,
        report: 0,
        candidate: 0,
    }
}
fn current(r: &EdgeRecovery, closed: bool) -> Vec<Point> {
    let n = r.original_points.len() - usize::from(closed);
    let mut points = if closed {
        (0..n)
            .map(|i| r.original_points[(i + r.rotation) % n])
            .collect::<Vec<_>>()
    } else {
        r.original_points.clone()
    };
    if closed {
        points.push(points[0]);
    }
    let mut next = points[..=r.start].to_vec();
    next.push(Point { x: 3.25, y: 4.75 });
    next.extend_from_slice(&points[r.end..]);
    next
}
#[test]
fn open_prefix_suffix_exact() {
    let r = rec(12, false, 0, 3, 7);
    let c = current(&r, false);
    assert_eq!(retained_indices(&r, false, 1, &c).unwrap(), vec![1]);
    assert_eq!(retained_indices(&r, false, 10, &c).unwrap(), vec![8]);
}
#[test]
fn closed_rotation_exact() {
    let r = rec(11, true, 4, 2, 5);
    let c = current(&r, true);
    assert_eq!(retained_indices(&r, true, 2, &c).unwrap(), vec![7]);
}
#[test]
fn seam_alias_both_preserved() {
    let r = rec(11, true, 0, 2, 5);
    let c = current(&r, true);
    for a in [0, 10] {
        assert_eq!(retained_indices(&r, true, a, &c).unwrap(), vec![0, 9]);
    }
}
#[test]
fn interior_and_boundary_anchor_reject() {
    let r = rec(12, false, 0, 3, 7);
    let c = current(&r, false);
    for a in [3, 4, 7] {
        assert!(retained_indices(&r, false, a, &c).is_err());
    }
}
#[test]
fn seam_one_alias_in_span_reject() {
    let r = rec(11, true, 4, 0, 3);
    let c = current(&r, true);
    assert!(retained_indices(&r, true, 4, &c).is_err());
}
#[test]
fn malformed_metadata_and_changed_target_reject() {
    let r = rec(12, false, 0, 3, 7);
    let mut c = current(&r, false);
    assert!(retained_indices(&r, false, usize::MAX, &c).is_err());
    c[8].x = c[8].x.next_up();
    assert!(retained_indices(&r, false, 10, &c).is_err());
    let mut r = r;
    r.rotation = 1;
    assert!(retained_indices(&r, false, 1, &c).is_err());
}
#[test]
fn exhaustive_matches_explicit_rotation_splice_tokens() {
    let mut checked = 0;
    for len in 3..16 {
        for closed in [false, true] {
            for rotation in 0..if closed { len - 1 } else { 1 } {
                for start in 0..len {
                    for end in start + 2..len {
                        let r = rec(len, closed, rotation, start, end);
                        let c = current(&r, closed);
                        let n = len - usize::from(closed);
                        let mut ids = (0..n)
                            .map(|i| if closed { (i + rotation) % n } else { i })
                            .map(Some)
                            .collect::<Vec<_>>();
                        if closed {
                            ids.push(ids[0]);
                        }
                        for a in 0..len {
                            let id = Some(if closed { a % n } else { a });
                            let result = retained_indices(&r, closed, a, &c);
                            if ids[start..=end].contains(&id) {
                                assert!(result.is_err());
                            } else {
                                let mut next = ids[..=start].to_vec();
                                next.push(None);
                                next.extend_from_slice(&ids[end..]);
                                let want = next
                                    .iter()
                                    .enumerate()
                                    .filter_map(|(i, &x)| (x == id).then_some(i))
                                    .collect::<Vec<_>>();
                                assert_eq!(result.unwrap(), want);
                            }
                            checked += 1;
                        }
                    }
                }
            }
        }
    }
    assert!(checked > 50000);
}

fn binding(record: EdgeRecovery, anchor: usize) -> crate::flat_logo::FlatProfile {
    use crate::continuity_profile::*;
    let target = record.original_points[anchor];
    let mut p = crate::flat_logo::FlatProfile::new(2).unwrap();
    p.version = 3;
    p.corner_authority = Some(CornerAuthority {
        version: 1,
        local_reports: vec![],
        protected_regions: vec![],
        reports: vec![],
        edges: vec![record],
    });
    // 只构造索引单元输入；该空测量证据不能通过finite/source验证，绝不当原PNG证书。
    p.continuity_authority = Some(ContinuityAuthority {
        version: 2,
        condition: CONDITION_V2.into(),
        source_sha256: "0".repeat(64),
        width: 16,
        height: 16,
        palette: vec![[0.; 3], [1.; 3]],
        face_to_ink: vec![],
        labels_sha256: "0".repeat(64),
        sigma_noise: 1. / 255.,
        tau: 0.01,
        protected_regions: vec![],
        calibrations: vec![],
        patches: vec![],
        candidate_count: Some(0),
        old_face_to_new: vec![],
        new_face_to_ink: vec![],
        raw_graph_sha256: "0".repeat(64),
        final_source_sha256: "0".repeat(64),
        source_spans: vec![],
        anchors: vec![SourceAnchor {
            edge: 0,
            point_index: anchor,
            patch: 0,
            branch: 0,
            target: [target.x, target.y],
        }],
    });
    p
}
#[test]
fn hard_indices_must_follow_suffix_and_keep_raw_authority() {
    let r = rec(12, false, 0, 3, 7);
    let c = current(&r, false);
    let p = binding(r, 10);
    let before = serde_json::to_vec(&p).unwrap();
    assert_eq!(
        crate::continuity::hard_indices(Some(&p), 0, &c, false).unwrap(),
        vec![8]
    );
    assert_eq!(serde_json::to_vec(&p).unwrap(), before);
    assert_eq!(c[8], Point { x: 10., y: 2. });
}
#[test]
fn hard_indices_must_cover_closed_seam_aliases() {
    let r = rec(11, true, 0, 2, 5);
    let c = current(&r, true);
    let p = binding(r, 10);
    assert_eq!(
        crate::continuity::hard_indices(Some(&p), 0, &c, true).unwrap(),
        vec![0, 9]
    );
}

#[test]
fn removed_anchor_cannot_be_rediscovered_at_an_equal_coordinate() {
    let r = rec(12, false, 0, 3, 7);
    let mut c = current(&r, false);
    c[4] = r.original_points[4];
    assert!(retained_indices(&r, false, 4, &c).is_err());
}
#[test]
fn protected_anchor_is_an_exact_fit_endpoint_after_suffix_splice() {
    let r = rec(12, false, 0, 3, 7);
    let c = current(&r, false);
    let p = binding(r, 10);
    let hard = crate::continuity::hard_indices(Some(&p), 0, &c, false).unwrap();
    let fit = document::edge_fit_with_hard(
        &c,
        &Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
        &hard,
    )
    .unwrap();
    assert!(fit.segments.iter().any(|s| match s {
        crate::Segment::Line { to } | crate::Segment::Cubic { to, .. } => *to == c[8],
    }));
    assert!(crate::measure(&c, &fit.segments, fit.tolerance).unwrap().0 <= 0.5);
}
#[test]
fn mapper_rejects_large_nonfinite_and_stale_arrays_before_any_clone() {
    let mut r = rec(12, false, 0, 3, 7);
    let c = current(&r, false);
    r.original_points[10].x = f64::NAN;
    assert!(retained_indices(&r, false, 10, &c).is_err());
    r.original_points = vec![Point { x: 1., y: 1. }; 100001];
    assert!(retained_indices(&r, false, 10, &c).is_err());
    let r = rec(12, false, 0, 3, 7);
    assert!(retained_indices(&r, false, 1, &c[..c.len() - 1]).is_err());
}
#[test]
fn duplicate_record_or_shifted_original_target_rejects_instead_of_empty_protection() {
    let r = rec(12, false, 0, 3, 7);
    let c = current(&r, false);
    let mut p = binding(r, 10);
    let duplicate = p.corner_authority.as_ref().unwrap().edges[0].clone();
    p.corner_authority.as_mut().unwrap().edges.push(duplicate);
    assert!(crate::continuity::hard_indices(Some(&p), 0, &c, false).is_err());
    p.corner_authority.as_mut().unwrap().edges.pop();
    p.continuity_authority.as_mut().unwrap().anchors[0].target[0] = 10f64.next_up();
    assert!(crate::continuity::hard_indices(Some(&p), 0, &c, false).is_err());
}
#[test]
fn v3_span_contact_including_endpoint_rejects_but_old_noncontinuity_route_is_unchanged() {
    let r = rec(12, false, 0, 3, 7);
    let p = binding(r.clone(), 10);
    for i in [3, 4, 7] {
        let ownership = Ownership {
            nodes: Default::default(),
            contacts: std::iter::once(key(r.original_points[i])).collect(),
        };
        assert!(continuity_span_clear(Some(&p), &r, false, &ownership).is_err());
        assert!(continuity_span_clear(None, &r, false, &ownership).is_ok());
    }
}
fn template_authority() -> crate::continuity_profile::ContinuityAuthority {
    static VALUE: std::sync::OnceLock<crate::continuity_profile::ContinuityAuthority> =
        std::sync::OnceLock::new();
    VALUE
        .get_or_init(|| {
            let mut image = image::RgbaImage::new(64, 64);
            for y in 0..64 {
                for x in 0..64 {
                    let alpha = if (3..=13).contains(&x) && (43..=53).contains(&y) {
                        1.
                    } else if (18..=45).contains(&x) && (18..=45).contains(&y) {
                        crate::material_model::coverage(
                            [x as f64 - 31., y as f64 - 31.],
                            [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
                        )
                        .unwrap()
                    } else {
                        0.
                    };
                    image.put_pixel(
                        x,
                        y,
                        image::Rgba([
                            ((0.8 + 0.2 * alpha) * 255.).round() as u8,
                            ((0.05 + 0.95 * alpha) * 255.).round() as u8,
                            ((0.03 + 0.97 * alpha) * 255.).round() as u8,
                            255,
                        ]),
                    );
                }
            }
            let mut out = std::io::Cursor::new(vec![]);
            image::DynamicImage::ImageRgba8(image)
                .write_to(&mut out, image::ImageFormat::Png)
                .unwrap();
            crate::trace::trace_flat_logo(
                &out.into_inner(),
                &Options {
                    tolerance: 0.5,
                    protect_details: true,
                    protected_regions: vec![],
                },
                &[],
                2,
            )
            .unwrap()
            .flat_profile
            .unwrap()
            .continuity_authority
            .unwrap()
        })
        .clone()
}
#[test]
fn geometry_only_remote_anchor_allows_real_corner_without_self_attesting_source() {
    let (mut doc, report, bytes) = coordinated_geometry_fixture(true);
    let target = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap()
        .anchors[0]
        .target;
    let target = Point {
        x: target[0],
        y: target[1],
    };
    let original = doc.clone();
    apply(
        &mut doc,
        &bytes,
        &Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
        &[report.inks],
    );
    assert!(
        doc.flat_profile
            .as_ref()
            .unwrap()
            .corner_authority
            .is_some(),
        "同边远端anchor不得整边禁用corner"
    );
    document::validate(&doc).unwrap();
    document::export_svg(&doc).unwrap();
    verify_source(&doc, &bytes).unwrap();
    let old = original
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    let new = doc
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    assert_eq!(old.anchors, new.anchors);
    assert_eq!(old.source_spans, new.source_spans);
    assert_eq!(old.raw_graph_sha256, new.raw_graph_sha256);
    assert_eq!(
        serde_json::to_vec(&doc.faces).unwrap(),
        serde_json::to_vec(&original.faces).unwrap()
    );
    assert_eq!(
        serde_json::to_vec(&doc.edges[1]).unwrap(),
        serde_json::to_vec(&original.edges[1]).unwrap()
    );
    // 模板只供数值协议/Doc几何单元，不是这张PNG的continuity证书；完整验源必须诚实拒绝。
    assert!(crate::continuity::verify_source(&doc, &bytes).is_err());
    let local = document::refit_local(
        &doc,
        &[0],
        &Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
    )
    .unwrap();
    document::validate(&local).unwrap();
    assert_eq!(
        crate::continuity::hard_indices(
            local.flat_profile.as_ref(),
            0,
            &local.edges[0].source_points,
            true
        )
        .unwrap(),
        crate::continuity::hard_indices(
            doc.flat_profile.as_ref(),
            0,
            &doc.edges[0].source_points,
            true
        )
        .unwrap()
    );
    let mut altered = doc.clone();
    altered
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap()
        .anchors[0]
        .target[0] = target.x.next_up();
    assert!(document::validate(&altered).is_err());
}

#[test]
fn v2_original_2048_anchor_capacity_is_not_reduced_to_v1_512() {
    let mut a = template_authority();
    let mut anchor = a.anchors[0].clone();
    anchor.point_index = 0;
    let edge = anchor.edge;
    let points = vec![
        Point {
            x: anchor.target[0],
            y: anchor.target[1]
        };
        2
    ];
    a.anchors = vec![anchor; 513];
    assert!(a.finite(), "v2既有容量协议应允许513");
    let mut profile = crate::flat_logo::FlatProfile::new(2).unwrap();
    profile.version = 3;
    profile.continuity_authority = Some(a.clone());
    assert_eq!(
        crate::continuity::hard_indices(Some(&profile), edge, &points, false).unwrap(),
        vec![0]
    );
    a.anchors = vec![a.anchors[0].clone(); 2048];
    assert!(a.finite());
    profile.continuity_authority = Some(a.clone());
    assert_eq!(
        crate::continuity::hard_indices(Some(&profile), edge, &points, false).unwrap(),
        vec![0]
    );
    a.anchors.push(a.anchors[0].clone());
    assert!(!a.finite());
    profile.continuity_authority = Some(a.clone());
    assert!(crate::continuity::hard_indices(Some(&profile), edge, &points, false).is_err());
    a.version = 1;
    a.condition = crate::continuity_profile::CONDITION.into();
    a.candidate_count = None;
    a.anchors.truncate(513);
    for c in &mut a.calibrations {
        c.domain = None;
    }
    assert!(!a.finite());
    profile.continuity_authority = Some(a);
    assert!(crate::continuity::hard_indices(Some(&profile), edge, &points, false).is_err());
}

#[test]
fn detail_guard_keeps_existing_micro_and_rejects_over_five_percent() {
    let (base, _, _) = super::tests::contact_fixture();
    let before = serde_json::to_vec(&base).unwrap();
    let micro = crate::micro_ring_guard::protected_micro_edges(&base, true).unwrap();
    assert!(micro.contains(&1));
    assert!(corner_detail_guard(&base, &base, 1, &micro).is_err());
    let mut next = base.clone();
    next.edges[0].source_points[2].x += 20.;
    next.edges[0].fit = crate::preserve_polyline(&next.edges[0].source_points, 0.5).unwrap();
    assert!(corner_detail_guard(&base, &next, 0, &micro).is_err());
    assert_eq!(before, serde_json::to_vec(&base).unwrap());
}
#[test]
fn detail_guard_rejects_oriented_reference_identity_change() {
    let (base, _, _) = super::tests::contact_fixture();
    let mut next = base.clone();
    next.faces[0].rings[0][0].reverse = true;
    assert!(corner_detail_guard(&base, &next, 0, &Default::default()).is_err());
}
fn coordinated_geometry_fixture(large: bool) -> (Document, CoverageReport, Vec<u8>) {
    use crate::continuity_profile::{SourceAnchor, SourceSpan};
    let (mut doc, report, bytes) = super::tests::contact_fixture();
    // 删除夹具里的红接点对象只为构造新的独立几何单元；不是产品删面/真实图修复。
    doc.edges.remove(1);
    doc.edges[1].id = 1;
    doc.edges[0].right = Some(1);
    doc.edges[1].left = Some(1);
    doc.faces.remove(1);
    doc.faces[1].id = 1;
    doc.faces[1].rings[0][0].edge = 1;
    doc.faces[1].rings.remove(2);
    if large {
        doc.edges[0].source_points[2].x = 100.;
        doc.edges[0].fit = crate::preserve_polyline(&doc.edges[0].source_points, 0.5).unwrap();
    }
    document::validate(&doc).unwrap();
    let ownership = Ownership::new(&doc).unwrap();
    let (id, rotation, start, end) =
        association(&doc, &report.candidates[0], report.inks, &ownership).unwrap();
    assert_eq!(id, 0);
    let record = EdgeRecovery {
        edge: 0,
        original_points: doc.edges[0].source_points.clone(),
        rotation,
        start,
        end,
        report: 0,
        candidate: 0,
    };
    let current = reconstruct(&record, &report.candidates[0], true).unwrap();
    let anchor = (0..record.original_points.len() - 1)
        .find(|&i| retained_indices(&record, true, i, &current).is_ok())
        .unwrap();
    let target = record.original_points[anchor];
    let mut a = template_authority();
    a.width = doc.width;
    a.height = doc.height;
    a.source_sha256 = doc.source_hash.clone().unwrap();
    a.source_spans = doc
        .edges
        .iter()
        .map(|e| SourceSpan {
            raw_edge: e.id,
            start: 0,
            end: e.source_points.len() - 1,
        })
        .collect();
    a.anchors = vec![SourceAnchor {
        edge: 0,
        point_index: anchor,
        patch: a.anchors[0].patch,
        branch: 0,
        target: [target.x, target.y],
    }];
    a.raw_graph_sha256 = crate::continuity::source_hash(&doc);
    a.final_source_sha256 = a.raw_graph_sha256.clone();
    assert!(a.finite());
    doc.flat_profile.as_mut().unwrap().version = 3;
    doc.flat_profile.as_mut().unwrap().continuity_authority = Some(a);
    document::validate(&doc).unwrap();
    (doc, report, bytes)
}

#[test]
fn formerly_reachable_small_tip_over_five_percent_rejects_atomically() {
    let (mut doc, report, bytes) = coordinated_geometry_fixture(false);
    let before = serde_json::to_vec(&doc).unwrap();
    apply(
        &mut doc,
        &bytes,
        &Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
        &[report.inks],
    );
    assert_eq!(
        before,
        serde_json::to_vec(&doc).unwrap(),
        "source/Fit/profile不得半写；旧>5%变化必须拒绝"
    );
}
#[test]
fn detail_guard_detects_unrelated_protected_fit_bit_change() {
    let (base, _, _) = super::tests::contact_fixture();
    let micro = crate::micro_ring_guard::protected_micro_edges(&base, true).unwrap();
    let mut next = base.clone();
    next.edges[1].fit.max_error = next.edges[1].fit.max_error.next_up();
    assert!(corner_detail_guard(&base, &next, 0, &micro).is_err());
}

#[test]
fn legacy_corner_v1_serialization_has_no_new_field_or_version_rewrite() {
    let a = CornerAuthority {
        version: 1,
        protected_regions: vec![],
        reports: vec![],
        local_reports: vec![],
        edges: vec![],
    };
    assert_eq!(
        serde_json::to_string(&a).unwrap(),
        r#"{"version":1,"protectedRegions":[],"reports":[],"edges":[]}"#
    );
}
#[test]
fn local_trigger_must_be_in_the_selected_raw_span_and_exact_front() {
    let (doc, report, _) = coordinated_geometry_fixture(true);
    let own = Ownership::new(&doc).unwrap();
    let c = &report.candidates[0];
    let (id, rotation, start, end) = association(&doc, c, report.inks, &own).unwrap();
    let record = EdgeRecovery {
        edge: id,
        original_points: doc.edges[id].source_points.clone(),
        rotation,
        start,
        end,
        report: 0,
        candidate: 0,
    };
    let points = rotate(&record.original_points, true, rotation).unwrap();
    let k = (start..=end)
        .min_by(|&a, &b| {
            oriented(points[a], c, doc.width, doc.height)
                .0
                .total_cmp(&oriented(points[b], c, doc.width, doc.height).0)
        })
        .unwrap();
    let n = record.original_points.len() - 1;
    let mut q = crate::corner_coverage::GeometryWindow {
        edge: id,
        point_index: (k + rotation) % n,
        axis: c.axis,
        direction: c.direction,
        rect: [0, 0, 48, 160],
        angles: [20.; 3],
        material_pair: [0, 1],
    };
    assert!(trigger_bound(&record, true, c, &q, doc.width, doc.height));
    q.edge += 1;
    assert!(!trigger_bound(&record, true, c, &q, doc.width, doc.height));
    q.edge = id;
    let bad = (0..n)
        .find(|&i| {
            let mut q = q.clone();
            q.point_index = i;
            !trigger_bound(&record, true, c, &q, doc.width, doc.height)
        })
        .unwrap();
    q.point_index = bad;
    assert!(!trigger_bound(&record, true, c, &q, doc.width, doc.height));
}
