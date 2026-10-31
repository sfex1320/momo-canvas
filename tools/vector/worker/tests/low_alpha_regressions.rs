//! Alpha保留实际库回归；夹具为本项目合成真值与固定旧版本基线，不含客户素材。
use momo_vector_worker::{
    Segment,
    document::{Document, Options},
    trace::trace,
};
use std::{fs, path::Path};

fn data(name: &str) -> Vec<u8> {
    fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/alpha-v2")
            .join(name),
    )
    .unwrap()
}
fn options() -> Options {
    Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    }
}
fn faint(doc: &Document) -> impl Iterator<Item = &momo_vector_worker::document::Face> {
    doc.faces
        .iter()
        .filter(|f| f.opacity > 0. && f.opacity <= 0.02)
}
#[test]
fn original_red_low_alpha_and_disconnected_single_pixel_must_be_present() {
    let doc = trace(&data("unsupported-island.png"), &options(), &[]).unwrap();
    assert_eq!(faint(&doc).count(), 5, "四种真实相邻RGBA及独立孤点全部保留");
    assert!(faint(&doc).any(|f| f.fill == "#78280a" && f.opacity == f64::from(1f32 / 255.)));
}
#[test]
fn original_red_unrelated_white_source_and_fit_are_bit_exact() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/alpha-v2/baseline-document.json");
    let old: Document = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    let new = trace(&data("mixed-alpha.png"), &options(), &[]).unwrap();
    assert!(faint(&new).count() >= 4, "先证明真正运行了补全");
    let edge = |d: &Document| {
        let f = d
            .faces
            .iter()
            .find(|f| f.fill == "#ebebeb" && f.opacity == 1.)
            .unwrap();
        assert_eq!(f.rings.len(), 1);
        assert_eq!(f.rings[0].len(), 1);
        serde_json::to_value(&d.edges[f.rings[0][0].edge]).unwrap()
    };
    let (a, b) = (edge(&old), edge(&new));
    assert_eq!(a["sourcePoints"], b["sourcePoints"]);
    assert_eq!(a["fit"], b["fit"]);
}
#[test]
fn rgba_lock_explicitly_rejects_instead_of_skipping_alpha_contract() {
    let err = trace(&data("mixed-alpha.png"), &options(), &["#12345680".into()]).unwrap_err();
    assert!(err.contains("Alpha") && err.contains("锁色"), "{err}");
}
#[test]
fn rgb_lock_uses_existing_color_choice_and_keeps_true_alpha() {
    let doc = trace(&data("mixed-alpha.png"), &options(), &["#123456".into()]).unwrap();
    assert_eq!(faint(&doc).count(), 4);
    assert!(faint(&doc).all(|f| f.fill == "#123456"));
    assert!(faint(&doc).any(|f| f.opacity == f64::from(1f32 / 255.)));
}
#[test]
fn high_tolerance_and_protected_options_cannot_curve_away_low_alpha_pixels() {
    let mut opts = options();
    opts.tolerance = 2.;
    opts.protect_details = false;
    opts.protected_regions.push(momo_vector_worker::Region {
        x: 14.,
        y: 4.,
        width: 55.,
        height: 37.,
    });
    let doc = trace(&data("unsupported-island.png"), &opts, &[]).unwrap();
    assert_eq!(faint(&doc).count(), 5);
    for face in faint(&doc) {
        for ring in &face.rings {
            for r in ring {
                assert!(
                    doc.edges[r.edge]
                        .fit
                        .segments
                        .iter()
                        .all(|s| matches!(s, Segment::Line { .. }))
                );
            }
        }
    }
    assert!(momo_vector_worker::document::export_svg(&doc).is_ok());
}
#[test]
fn transparent_hole_is_a_real_second_ring() {
    let doc = trace(&data("low-alpha-hole.png"), &options(), &[]).unwrap();
    let red = faint(&doc)
        .find(|f| f.fill == "#b4232d")
        .expect("真实环不能消失");
    assert_eq!(red.rings.len(), 2);
}
#[test]
fn unchanged_eight_golden_documents_and_svg_remain_all_values_equal() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/alpha-v2/golden");
    for name in [
        "primitives",
        "holes",
        "junction",
        "small-features",
        "asymmetric",
        "ribbon",
        "wide-windows",
        "alpha",
    ] {
        let bytes = fs::read(root.join(format!("{name}.png"))).unwrap();
        let old: serde_json::Value = serde_json::from_slice(
            &fs::read(root.join(format!("{name}-momo-constrained.json"))).unwrap(),
        )
        .unwrap();
        let doc = trace(&bytes, &options(), &[]).unwrap();
        assert_eq!(
            serde_json::to_value(&doc).unwrap(),
            old["document"],
            "{name}"
        );
        assert_eq!(
            momo_vector_worker::document::export_svg(&doc).unwrap(),
            old["svg"].as_str().unwrap(),
            "{name}"
        );
    }
}
#[test]
fn real_sixteen_bit_input_is_rejected_before_source_rgb_is_quantized() {
    let mut image: image::ImageBuffer<image::Rgba<u16>, Vec<u16>> = image::ImageBuffer::new(32, 24);
    for y in 3..21 {
        for x in 3..14 {
            image.put_pixel(x, y, image::Rgba([65535, 65535, 65535, 65535]));
        }
    }
    for y in 8..18 {
        for x in 18..29 {
            image.put_pixel(x, y, image::Rgba([16384, 9000, 23000, 257]));
        }
    }
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba16(image)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    let err = trace(bytes.get_ref(), &options(), &[]).unwrap_err();
    assert!(err.contains("精确8位RGBA"), "{err}");
}
#[test]
fn single_weak_pixel_without_confirmed_interior_stays_explicitly_unverified() {
    let mut image = image::RgbaImage::new(32, 24);
    for y in 3..21 {
        for x in 3..14 {
            image.put_pixel(x, y, image::Rgba([255, 255, 255, 255]));
        }
    }
    image.put_pixel(24, 12, image::Rgba([180, 35, 45, 1]));
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut bytes, image::ImageFormat::Png)
        .unwrap();
    let doc = trace(bytes.get_ref(), &options(), &[]).unwrap();
    assert_eq!(
        faint(&doc).count(),
        0,
        "未触发不声称保留；由native明确NEEDS_REVIEW"
    );
}
