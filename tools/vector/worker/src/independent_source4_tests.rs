use crate::*;
use inkvec_trace::planar::PlanarMap;

fn raw_box() -> PlanarMap {
    let mut labels = vec![0u16; 40 * 40];
    for y in 8..32 {
        for x in 8..32 {
            labels[y * 40 + x] = 1;
        }
    }
    inkvec_trace::planar::build(&labels, 40, 40, 2)
}
fn bits(m: &PlanarMap) -> Vec<u64> {
    m.edges
        .iter()
        .flat_map(|e| e.points.iter().flat_map(|p| [p.x.to_bits(), p.y.to_bits()]))
        .collect()
}
fn band() -> Vec<u8> {
    let mut im = image::RgbaImage::new(64, 64);
    for y in 0..64 {
        for x in 0..64 {
            let a = if (3..=13).contains(&x) && (43..=53).contains(&y) {
                1.
            } else if (18..=45).contains(&x) && (18..=45).contains(&y) {
                material_model::coverage(
                    [x as f64 - 31., y as f64 - 31.],
                    [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
                )
                .unwrap()
            } else {
                0.
            };
            im.put_pixel(
                x,
                y,
                image::Rgba([
                    ((0.8 + 0.2 * a) * 255.).round() as u8,
                    ((0.05 + 0.95 * a) * 255.).round() as u8,
                    ((0.03 + 0.97 * a) * 255.).round() as u8,
                    255,
                ]),
            );
        }
    }
    let mut b = std::io::Cursor::new(vec![]);
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut b, image::ImageFormat::Png)
        .unwrap();
    b.into_inner()
}
fn options() -> document::Options {
    document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    }
}

#[test]
fn independent_source4_native_and_document_rounding_never_expand_half_pixel() {
    for d in [0.5000000000000001, 0.7071067811865476, 0.8] {
        let r = raw_box();
        let before = bits(&r);
        let mut m = r.clone();
        for e in &mut m.edges {
            if e.left != u16::MAX && e.right != u16::MAX {
                for p in &mut e.points {
                    p.x += d;
                    p.y += d / 7.;
                }
            }
        }
        let out = guarded_source::apply_candidate(
            &r,
            &m,
            &[],
            &guarded_source::SourceMeasurement::new(&[]),
        )
        .unwrap();
        for (a, b) in r.edges.iter().zip(&out.edges) {
            for (p, q) in a.points.iter().zip(&b.points) {
                assert!(p.dist(*q) <= 0.5);
                assert!(((p.x + 0.5) - (q.x + 0.5)).hypot((p.y + 0.5) - (q.y + 0.5)) <= 0.5);
            }
        }
        assert_eq!(bits(&r), before);
    }
}

#[test]
fn independent_source4_closing_segment_crossing_region_is_protected_without_inside_vertex() {
    let mut r = raw_box();
    let id = r
        .edges
        .iter()
        .position(|e| e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let e = &mut r.edges[id];
    e.points = vec![
        inkvec_core::Point::new(7.5, 7.5),
        inkvec_core::Point::new(31.5, 7.5),
        inkvec_core::Point::new(31.5, 31.5),
        inkvec_core::Point::new(7.5, 31.5),
    ];
    e.sigma = vec![1.; 4];
    let mut m = r.clone();
    for p in &mut m.edges[id].points {
        p.x += 0.8;
    }
    let region = Region {
        x: 7.9,
        y: 19.,
        width: 0.2,
        height: 2.,
    };
    assert!(r.edges[id].points.iter().all(|p| !(p.x + 0.5 >= region.x
        && p.x + 0.5 <= region.x + region.width
        && p.y + 0.5 >= region.y
        && p.y + 0.5 <= region.y + region.height)));
    let out = guarded_source::apply_candidate(
        &r,
        &m,
        &[],
        &guarded_source::SourceMeasurement::new(&[region]),
    )
    .unwrap();
    let moved = r.edges[id]
        .points
        .iter()
        .zip(&out.edges[id].points)
        .map(|(a, b)| a.dist(*b))
        .fold(0., f64::max);
    assert!(
        moved > 0.24 && moved <= 0.25,
        "closing segment protection must actually bind: {moved}"
    );
}

#[test]
fn independent_source4_reseal_and_valid_wire_cannot_authorize_nonanchor_source_drift() {
    let bytes = band();
    let d = trace::trace_flat_logo(&bytes, &options(), &[], 2).unwrap();
    assert_eq!(d.flat_profile.as_ref().unwrap().version, 4);
    trace::verify_source(&d, &bytes).unwrap();
    let mut forged = d.clone();
    let authority = forged
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .unwrap();
    let id = forged
        .edges
        .iter()
        .find(|e| e.source_points.len() > 3 && !authority.anchors.iter().any(|a| a.edge == e.id))
        .unwrap()
        .id;
    forged.edges[id].source_points[1].x = forged.edges[id].source_points[1].x.next_up();
    continuity::seal_final_source(&mut forged);
    let wire = serde_json::to_vec(&forged).unwrap();
    let copy = serde_json::from_slice(&wire).unwrap();
    assert!(
        trace::verify_source(&copy, &bytes).is_err(),
        "one-ulp reseal must not turn user geometry into measured source"
    );
    let mut forged = d;
    forged.flat_profile.as_mut().unwrap().pinned_samples += 1;
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &bytes).is_err());
}

#[test]
fn independent_source4_expired_scope_neither_issues_marker_nor_mutates_raw() {
    let bytes = band();
    let r = raw_box();
    let before = bits(&r);
    let scope = optional_budget::Scope::new(std::time::Duration::ZERO);
    assert!(
        guarded_source::apply_candidate(&r, &r, &[], &guarded_source::SourceMeasurement::new(&[]))
            .is_err()
    );
    assert!(
        trace::trace_flat_logo(&bytes, &options(), &[], 2).is_err(),
        "expired scope cannot be swallowed into a successful source4 document"
    );
    drop(scope);
    assert_eq!(bits(&r), before);
}

#[test]
fn independent_source4_wrong_source_span_and_marker_version_fail_after_reseal() {
    let bytes = band();
    let d = trace::trace_flat_logo(&bytes, &options(), &[], 2).unwrap();
    let mut forged = d.clone();
    forged
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap()
        .source_spans[0]
        .end -= 1;
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &bytes).is_err());
    let mut forged = d;
    forged
        .flat_profile
        .as_mut()
        .unwrap()
        .source_measurement
        .as_mut()
        .unwrap()
        .version = 3;
    continuity::seal_final_source(&mut forged);
    assert!(trace::verify_source(&forged, &bytes).is_err());
}

#[test]
fn independent_source4_actual_scaled_segment_crossing_region_also_requires_quarter_pixel() {
    let r = raw_box();
    let id = r
        .edges
        .iter()
        .position(|e| e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let mut m = r.clone();
    for p in &mut m.edges[id].points {
        p.x += 0.8;
    }
    let region = Region {
        x: 8.45,
        y: 19.,
        width: 0.1,
        height: 2.,
    };
    let docp = |p: inkvec_core::Point| Point {
        x: p.x + 0.5,
        y: p.y + 0.5,
    };
    let meets = |e: &inkvec_trace::planar::Edge| {
        e.points
            .iter()
            .zip(e.points.iter().cycle().skip(1))
            .take(e.points.len())
            .any(|(&a, &b)| document::segment_meets_region(docp(a), docp(b), &region))
    };
    assert!(!meets(&r.edges[id]));
    assert!(!meets(&m.edges[id]));
    let out = guarded_source::apply_candidate(
        &r,
        &m,
        &[],
        &guarded_source::SourceMeasurement::new(&[region]),
    )
    .unwrap();
    let shift = r.edges[id]
        .points
        .iter()
        .zip(&out.edges[id].points)
        .map(|(a, b)| a.dist(*b))
        .fold(0., f64::max);
    assert!(
        shift <= 0.25,
        "actual accepted protected segment moved {shift}, expected original quarter-pixel limit"
    );
}

#[test]
fn quarter_candidate_still_crossing_another_protected_frame_is_bounded_and_atomic() {
    let r = raw_box();
    let id = r
        .edges
        .iter()
        .position(|e| e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let before = bits(&r);
    let mut m = r.clone();
    for p in &mut m.edges[id].points {
        p.x += 0.8;
    }
    let regions = [
        Region {
            x: 8.45,
            y: 19.,
            width: 0.1,
            height: 2.,
        },
        Region {
            x: 8.2,
            y: 19.,
            width: 0.1,
            height: 2.,
        },
    ];
    let out = guarded_source::apply_candidate(
        &r,
        &m,
        &[],
        &guarded_source::SourceMeasurement::new(&regions),
    )
    .unwrap();
    let shift = r.edges[id]
        .points
        .iter()
        .zip(&out.edges[id].points)
        .map(|(a, b)| a.dist(*b))
        .fold(0., f64::max);
    assert!(shift > 0.24 && shift <= 0.25);
    let e = &out.edges[id];
    assert!(
        e.points
            .iter()
            .zip(e.points.iter().cycle().skip(1))
            .take(e.points.len())
            .any(|(&a, &b)| document::segment_meets_region(
                Point {
                    x: a.x + 0.5,
                    y: a.y + 0.5
                },
                Point {
                    x: b.x + 0.5,
                    y: b.y + 0.5
                },
                &regions[1]
            ))
    );
    assert_eq!(bits(&r), before);
}


// 真实入口计数只存在于测试构建；线程局部避免并行回归相互干扰。
std::thread_local! {
    static FULL_TRACE_CALLS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}
pub(crate) fn record_full_trace() {
    FULL_TRACE_CALLS.with(|n| n.set(n.get() + 1));
}
fn take_full_trace_calls() -> usize {
    FULL_TRACE_CALLS.with(|n| n.replace(0))
}
fn no_band_png() -> Vec<u8> {
    let mut image = image::RgbaImage::from_pixel(48, 32, image::Rgba([255, 255, 255, 255]));
    for y in 5..27 {
        for x in 5..20 {
            image.put_pixel(x, y, image::Rgba([180, 20, 30, 255]));
        }
        for x in 28..43 {
            image.put_pixel(x, y, image::Rgba([20, 70, 100, 255]));
        }
    }
    let mut encoded = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut encoded, image::ImageFormat::Png)
        .unwrap();
    encoded.into_inner()
}
#[test]
fn source7_no_proposal_reuses_one_full_trace_with_exact_flat_fallback() {
    let bytes = no_band_png();
    let options = options();
    let expected = trace::trace_flat_logo(&bytes, &options, &[], 3).unwrap();
    assert_eq!(take_full_trace_calls(), 1);
    let actual = trace::trace_band_logo(&bytes, &options, 3).unwrap();
    assert_eq!(
        serde_json::to_vec(&actual).unwrap(),
        serde_json::to_vec(&expected).unwrap(),
        "复用父稿不能改变旧fallback文档的任何字段"
    );
    assert_eq!(
        document::export_svg(&actual).unwrap(),
        document::export_svg(&expected).unwrap()
    );
    let calls = take_full_trace_calls();
    eprintln!("NO_BAND_REAL_FULL_TRACE_CALLS={calls}; full Doc/SVG exact");
    assert_eq!(calls, 1, "没有提案时不能完整描摹原图两次");
}

#[test]
fn source7_profile4_no_proposal_reuses_all_optional_fit_steps() {
    // 与既有来源7成功回归相同的真实三色/解析覆盖夹具；仅保护孤岛细线，保留下方来源4校准区域。
    let mut rgba = vec![128u8; 64 * 64 * 4];
    for p in rgba.chunks_exact_mut(4) {
        p[3] = 255;
    }
    for y in 4..12 {
        for x in 4..12 {
            rgba[(y * 64 + x) * 4..(y * 64 + x) * 4 + 3].copy_from_slice(&[200, 0, 0]);
        }
    }
    for y in 5..13 {
        for x in 42..50 {
            rgba[(y * 64 + x) * 4..(y * 64 + x) * 4 + 3].copy_from_slice(&[255; 3]);
        }
    }
    for x in 10..31 {
        rgba[(32 * 64 + x) * 4..(32 * 64 + x) * 4 + 3].copy_from_slice(&[190; 3]);
    }
    for y in 34..62 {
        for x in 34..62 {
            let a = material_model::coverage(
                [x as f64 - 47., y as f64 - 47.],
                [-std::f64::consts::FRAC_PI_4, 0., 0.8, 0.],
            )
            .unwrap();
            let v = (128. + 127. * a).round() as u8;
            rgba[(y * 64 + x) * 4..(y * 64 + x) * 4 + 3].copy_from_slice(&[v; 3]);
        }
    }
    for x in [12, 28] {
        rgba[(32 * 64 + x) * 4..(32 * 64 + x) * 4 + 3].copy_from_slice(&[255; 3]);
    }
    let image = image::RgbaImage::from_raw(64, 64, rgba).unwrap();
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    let bytes = bytes.into_inner();
    let options = document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![Region {
            x: 8.,
            y: 30.,
            width: 25.,
            height: 4.,
        }],
    };
    let parent = trace::band_parent(&bytes, &options, 3).unwrap();
    assert_eq!(parent.flat_profile.as_ref().unwrap().version, 4);
    assert_eq!(take_full_trace_calls(), 1);
    let expected = trace::trace_flat_logo(&bytes, &options, &[], 3).unwrap();
    assert_eq!(take_full_trace_calls(), 1);
    let actual = trace::trace_band_logo(&bytes, &options, 3).unwrap();
    assert_eq!(
        actual.flat_profile.as_ref().unwrap().version,
        4,
        "本夹具必须真实无来源7提案，不能用成功分支代替回退验收"
    );
    assert_eq!(
        serde_json::to_vec(&actual).unwrap(),
        serde_json::to_vec(&expected).unwrap(),
        "来源4回退必须补齐原可选Fit优化、尖角和最终平滑的完整顺序"
    );
    assert_eq!(
        document::export_svg(&actual).unwrap(),
        document::export_svg(&expected).unwrap()
    );
    let calls = take_full_trace_calls();
    eprintln!(
        "PROFILE4_NO_BAND_REAL_FULL_TRACE_CALLS={calls}; full Doc/SVG exact; parent_fallback_edges={}",
        parent.fallback_edges.len()
    );
    assert_eq!(calls, 1, "来源4未形成提案时不能重新描摹整图");
}
