use super::*;
use crate::document::{Face, SharedEdge};
use inkvec_trace::planar;
fn polygon(poly: &[[f64; 2]], w: usize, h: usize) -> (Document, Vec<u16>) {
    let mut labels = vec![0u16; w * h];
    for y in 0..h {
        for x in 0..w {
            let (px, py) = (x as f64 + 0.5, y as f64 + 0.5);
            let mut inside = false;
            for i in 0..poly.len() {
                let (a, b) = (poly[i], poly[(i + 1) % poly.len()]);
                if (a[1] > py) != (b[1] > py)
                    && px < (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]) + a[0]
                {
                    inside = !inside;
                }
            }
            if inside {
                labels[y * w + x] = 1;
            }
        }
    }
    doc_from_labels(labels, w, h)
}
fn doc_from_labels(labels: Vec<u16>, w: usize, h: usize) -> (Document, Vec<u16>) {
    let map = planar::build(&labels, w, h, 2);
    let edges = map
        .edges
        .iter()
        .enumerate()
        .map(|(id, e)| {
            let mut points = e
                .points
                .iter()
                .map(|p| Point {
                    x: p.x + 0.5,
                    y: p.y + 0.5,
                })
                .collect::<Vec<_>>();
            if e.closed && points.first() != points.last() {
                points.push(points[0]);
            }
            let fit = crate::preserve_polyline(&points, 0.5).unwrap();
            SharedEdge {
                id,
                start_node: e.start_node as u32,
                end_node: e.end_node as u32,
                left: (e.left < 2).then_some(e.left as usize),
                right: (e.right < 2).then_some(e.right as usize),
                closed: e.closed,
                source_points: points,
                fit,
            }
        })
        .collect();
    let d = Document {
        schema_version: 1,
        coordinate_version: 1,
        source_hash: None,
        width: w,
        height: h,
        generation: 0,
        edges,
        faces: (0..2)
            .map(|id| Face {
                id,
                fill: if id == 0 { "#ffffff" } else { "#000000" }.into(),
                opacity: 1.,
                rings: vec![],
            })
            .collect(),
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
    };
    (d, labels)
}

fn inner_tip() -> Vec<[f64; 2]> {
    vec![
        [20., 20.],
        [240., 20.],
        [240., 40.],
        [80., 40.],
        [80., 110.],
        [220., 128.],
        [80., 146.],
        [80., 236.],
        [20., 236.],
    ]
}
fn near_tip(v: &[GeometryWindow], d: &Document, tip: [f64; 2]) -> bool {
    v.iter().any(|c| {
        let p = d.edges[c.edge].source_points[c.point_index];
        (p.x - tip[0]).hypot(p.y - tip[1]) < 8.
    })
}
#[test]
fn internal_component_tip_is_selected_without_global_axis_extrema() {
    let (d, c) = polygon(&inner_tip(), 256, 256);
    let windows = select(&d, &c, &[0, 1], &[]).unwrap();
    assert!(
        near_tip(&windows, &d, [220., 128.]),
        "内部真实急角应获局部窗：{windows:?}"
    );
    assert!(windows.len() <= 4);
    for w in windows {
        assert_eq!(w.rect[2] * w.rect[3], 7680);
    }
}
#[test]
fn quarter_turn_keeps_original_pixels_and_selects_the_rotated_tip() {
    let p = inner_tip()
        .iter()
        .map(|p| [256. - p[1], p[0]])
        .collect::<Vec<_>>();
    let (d, c) = polygon(&p, 256, 256);
    let a = select(&d, &c, &[0, 1], &[]).unwrap();
    assert!(near_tip(&a, &d, [128., 220.]));
    assert!(
        a.iter()
            .all(|a| a.axis <= 1 && [-1, 1].contains(&a.direction))
    );
}
#[test]
fn a_true_circle_does_not_become_a_raw_sharp_trigger() {
    let p = (0..256)
        .map(|i| {
            let a = i as f64 * std::f64::consts::TAU / 256.;
            [128. + 64. * a.cos(), 128. + 64. * a.sin()]
        })
        .collect::<Vec<_>>();
    let (d, c) = polygon(&p, 256, 256);
    assert!(select(&d, &c, &[0, 1], &[]).unwrap().is_empty());
}
#[test]
fn truncated_window_and_protected_window_do_not_get_padded_or_cropped() {
    let p = vec![[2., 128.], [120., 112.], [120., 144.]];
    let (d, c) = polygon(&p, 256, 256);
    assert!(select(&d, &c, &[0, 1], &[]).unwrap().is_empty());
    let (d, c) = polygon(&inner_tip(), 256, 256);
    let r = ProtectedRect {
        x: 190.,
        y: 120.,
        width: 30.,
        height: 20.,
    };
    assert!(!near_tip(
        &select(&d, &c, &[0, 1], &[r]).unwrap(),
        &d,
        [220., 128.]
    ));
}
#[test]
fn repeated_physical_contact_cannot_be_used_as_a_new_tip() {
    let (mut d, c) = polygon(&inner_tip(), 256, 256);
    let e = d
        .edges
        .iter()
        .find(|e| {
            e.source_points
                .iter()
                .any(|p| (p.x - 220.).hypot(p.y - 128.) < 8.)
        })
        .unwrap()
        .clone();
    d.edges.push(SharedEdge {
        id: d.edges.len(),
        ..e
    });
    assert!(select(&d, &c, &[0, 1], &[]).unwrap().is_empty());
}
#[test]
fn input_budgets_reject_before_allocating_windows() {
    let (mut d, c) = polygon(&inner_tip(), 256, 256);
    d.edges[0].source_points[0].x = f64::NAN;
    assert!(select(&d, &c, &[0, 1], &[]).is_err());
    let (d, c) = polygon(&inner_tip(), 256, 256);
    assert!(select(&d, &c[..c.len() - 1], &[0, 1], &[]).is_err());
}

/// 单元Context来自明确合成标签，不冒充独立native/continuity来源证明。
fn pixel_context(group: &str, name: &str) -> Context {
    let bytes = std::fs::read(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/corner")
            .join(group)
            .join(format!("{name}.png")),
    )
    .unwrap();
    let old = image::load_from_memory(&bytes).unwrap().to_rgba8();
    let mut pixels = image::RgbaImage::from_pixel(512, 512, image::Rgba([255, 255, 255, 255]));
    for y in 0..old.height() {
        for x in 0..old.width() {
            pixels.put_pixel(x + 32, y + 96, *old.get_pixel(x, y));
        }
    }
    let classes = pixels
        .pixels()
        .map(|p| u16::from(p[0] < 128))
        .collect::<Vec<_>>();
    let (mut raw, classes) = doc_from_labels(classes, 512, 512);
    let mut png = std::io::Cursor::new(vec![]);
    image::DynamicImage::ImageRgba8(pixels.clone())
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    let hash = digest(png.get_ref());
    raw.source_hash = Some(hash.clone());
    Context {
        raw,
        pixels,
        classes,
        materials: vec![0, 1],
        material_hash: "d".repeat(64),
        source_hash: hash,
    }
}
fn useful(ctx: &Context) -> LocalCoverageReport {
    let reports = collect(ctx, &[]).unwrap();
    for r in reports {
        if r.report
            .candidates
            .iter()
            .enumerate()
            .any(|(i, _)| eligible(&r, i))
        {
            return r;
        }
    }
    panic!("固定合成急角须保留原完整heldout/9圆角证据");
}
#[test]
fn fixed_window_replays_complete_original_pixel_evidence_and_keeps_hash_domains() {
    let ctx = pixel_context("base", "band-s-corners");
    let r = useful(&ctx);
    assert!(r.finite());
    assert_ne!(r.report.source_sha256, r.full_source_sha256);
    let serialized = serde_json::to_vec(&r).unwrap();
    let i = (0..r.report.candidates.len())
        .find(|&i| eligible(&r, i))
        .unwrap();
    let local = &r.report.candidates[i];
    assert_eq!(local.rounded.len(), 9);
    let global = view(&r, i).unwrap();
    assert_eq!(global.tip.x, local.tip.x + r.window.rect[0] as f64);
    assert_eq!(global.tip.y, local.tip.y + r.window.rect[1] as f64);
    assert_eq!(
        serialized,
        serde_json::to_vec(&r).unwrap(),
        "view不得篡改原crop证据"
    );
    verify_claimed(&ctx, &[], &[r]).unwrap();
}
#[test]
fn final_output_palette_does_not_select_or_calibrate_source_material() {
    let ctx = pixel_context("base", "band-s-corners");
    let expected = collect(&ctx, &[]).unwrap();
    let mut changed = ctx.clone();
    changed.raw.faces[0].fill = "#ff0000".into();
    changed.raw.faces[1].fill = "#00ff00".into();
    assert_eq!(expected, collect(&changed, &[]).unwrap());
}
#[test]
fn heldout_rgb_changes_cannot_change_the_fixed_training_calibration_or_be_omitted() {
    let ctx = pixel_context("base", "band-s-corners");
    let r = useful(&ctx);
    let i = (0..r.report.candidates.len())
        .find(|&i| eligible(&r, i))
        .unwrap();
    let b = r.report.candidates[i].heldout_bounds;
    let mut bad = ctx.clone();
    bad.pixels.put_pixel(
        (r.window.rect[0] + b[0]) as u32,
        (r.window.rect[1] + b[1]) as u32,
        image::Rgba([255, 0, 255, 255]),
    );
    let mut w = Work {
        used: 0,
        limit: 16_000_000,
    };
    for j in 0..2 {
        assert_eq!(
            calibrate(&bad, &r.window, r.window.material_pair[j], &mut w)
                .unwrap()
                .unwrap(),
            r.calibration[j]
        );
    }
    assert!(verify_claimed(&bad, &[], &[r]).is_err());
}
#[test]
fn serialization_hash_roi_and_unknown_field_tampering_are_rejected() {
    let ctx = pixel_context("base", "band-s-corners");
    let r = useful(&ctx);
    for field in [
        "fullSourceSha256",
        "rawGraphSha256",
        "materialSha256",
        "cropRgbaSha256",
    ] {
        let mut value = serde_json::to_value(&r).unwrap();
        value[field] = serde_json::json!("a".repeat(64));
        let bad: LocalCoverageReport = serde_json::from_value(value).unwrap();
        assert!(verify_claimed(&ctx, &[], &[bad]).is_err(), "{field}");
    }
    let mut value = serde_json::to_value(&r).unwrap();
    value["window"]["unexpected"] = serde_json::json!(1);
    assert!(serde_json::from_value::<LocalCoverageReport>(value).is_err());
    let mut bad = r.clone();
    bad.window.point_index = usize::MAX;
    assert!(!bad.finite());
    let mut bad = r.clone();
    bad.window.rect[0] = usize::MAX;
    assert!(!bad.finite());
    let mut bad = r;
    bad.calibration[0].count = 1281;
    assert!(!bad.finite());
}
#[test]
fn original_real_round_and_third_color_controls_are_not_relaxed_by_local_window() {
    for (group, name) in [
        ("counter", "tip-12-round-0.075"),
        ("r3", "training-third-color"),
        ("r3", "heldout-third-color"),
    ] {
        let ctx = pixel_context(group, name);
        let reports = collect(&ctx, &[]).unwrap();
        assert!(
            reports
                .iter()
                .all(|r| !(0..r.report.candidates.len()).any(|i| eligible(r, i))),
            "{group}/{name}不能被crop洗成尖角"
        );
    }
}

fn native_band() -> Vec<u8> {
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
    out.into_inner()
}
#[test]
fn native_binding_replay_is_independent_of_output_fill_and_wrong_pixel_identity_rejects() {
    let bytes = native_band();
    let doc = crate::trace::trace_flat_logo(
        &bytes,
        &crate::document::Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
        &[],
        2,
    )
    .unwrap();
    crate::trace::verify_source(&doc, &bytes).unwrap();
    let ctx = replay(&doc, &bytes).unwrap();
    assert!(
        collect(&ctx, &[]).unwrap().is_empty(),
        "64px图不能虚构160px高的窗口"
    );
    let mut render = doc.clone();
    for f in &mut render.faces {
        f.fill = "#00ff00".into();
    }
    assert_eq!(
        ctx.material_hash,
        replay(&render, &bytes).unwrap().material_hash
    );
    let mut corrupt = bytes.clone();
    let n = corrupt.len();
    corrupt[n - 1] ^= 1;
    assert!(replay(&doc, &corrupt).is_err());
    let mut wrong = doc.clone();
    let a = wrong
        .flat_profile
        .as_mut()
        .unwrap()
        .continuity_authority
        .as_mut()
        .unwrap();
    a.new_face_to_ink[0] = (a.new_face_to_ink[0] + 1) % 2;
    assert!(
        crate::trace::verify_source(&wrong, &bytes).is_err(),
        "wrapper不授UF来源；原完整continuity来源门必须独立拒错误material映射"
    );
}
#[test]
fn all_four_axis_directions_keep_raw_geometry_not_rotated_pixels() {
    let mut poly = inner_tip();
    let mut tip = [220., 128.];
    for _ in 0..4 {
        let (d, c) = polygon(&poly, 256, 256);
        assert!(near_tip(&select(&d, &c, &[0, 1], &[]).unwrap(), &d, tip));
        poly = poly.iter().map(|p| [256. - p[1], p[0]]).collect();
        tip = [256. - tip[1], tip[0]];
    }
}

#[test]
fn a_tip_between_two_raw_edges_with_a_same_material_micro_contact_is_not_claimed() {
    use crate::document::{Face, Reference, SharedEdge};
    let p = Point { x: 128., y: 128. };
    let a = Point { x: 240., y: 110. };
    let b = Point { x: 240., y: 146. };
    let line = |a: Point, b: Point| {
        let n = (a.x - b.x).hypot(a.y - b.y).ceil() as usize;
        (0..=n)
            .map(|i| {
                let t = i as f64 / n as f64;
                Point {
                    x: a.x + (b.x - a.x) * t,
                    y: a.y + (b.y - a.y) * t,
                }
            })
            .collect::<Vec<_>>()
    };
    let sources = [
        line(a, p),
        line(p, b),
        vec![p, Point { x: 127., y: 127. }, Point { x: 127., y: 128. }, p],
        line(b, a),
        vec![
            Point { x: 0., y: 0. },
            Point { x: 256., y: 0. },
            Point { x: 256., y: 256. },
            Point { x: 0., y: 256. },
            Point { x: 0., y: 0. },
        ],
    ];
    let nodes = [
        (1, 0, false, Some(0), Some(1)),
        (0, 2, false, Some(0), Some(1)),
        (0, 0, true, Some(2), Some(1)),
        (2, 1, false, Some(0), Some(1)),
        (3, 3, true, Some(1), None),
    ];
    let edges = sources
        .into_iter()
        .zip(nodes)
        .enumerate()
        .map(
            |(id, (source_points, (start_node, end_node, closed, left, right)))| SharedEdge {
                id,
                start_node,
                end_node,
                closed,
                left,
                right,
                fit: crate::preserve_polyline(&source_points, 0.5).unwrap(),
                source_points,
            },
        )
        .collect();
    let r = |edge, reverse| Reference { edge, reverse };
    let d = Document {
        schema_version: 1,
        coordinate_version: 1,
        source_hash: None,
        width: 256,
        height: 256,
        generation: 0,
        source_boundary_fallback: None,
        flat_profile: None,
        fallback_edges: vec![],
        edges,
        faces: vec![
            Face {
                id: 0,
                fill: "#000000".into(),
                opacity: 1.,
                rings: vec![vec![r(0, false), r(1, false), r(3, false)]],
            },
            Face {
                id: 1,
                fill: "#ffffff".into(),
                opacity: 1.,
                rings: vec![
                    vec![r(4, false)],
                    vec![r(3, true), r(1, true), r(0, true)],
                    vec![r(2, true)],
                ],
            },
            Face {
                id: 2,
                fill: "#000000".into(),
                opacity: 1.,
                rings: vec![vec![r(2, false)]],
            },
        ],
    };
    let (_, classes) = polygon(&[[128., 128.], [240., 110.], [240., 146.]], 256, 256);
    crate::document::validate(&d).unwrap();
    let before = serde_json::to_vec(&d).unwrap();
    assert!(
        crate::micro_ring_guard::protected_micro_edges(&d, true)
            .unwrap()
            .contains(&2)
    );
    assert!(
        select(&d, &classes, &[1, 0, 1], &[]).unwrap().is_empty(),
        "跨edge物理接点不是单边双臂：需先continuity重建，不能抹微面/放宽contact门"
    );
    assert_eq!(before, serde_json::to_vec(&d).unwrap());
}
#[test]
fn cancelled_local_replay_leaves_the_original_document_untouched() {
    let bytes = native_band();
    let mut d = crate::trace::trace_flat_logo(
        &bytes,
        &crate::document::Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
        &[],
        2,
    )
    .unwrap();
    let before = serde_json::to_vec(&d).unwrap();
    let cancel = crate::optional_budget::Scope::new(std::time::Duration::ZERO);
    recover(
        &mut d,
        &bytes,
        &crate::document::Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        },
    );
    assert_eq!(before, serde_json::to_vec(&d).unwrap());
    drop(cancel);
}
