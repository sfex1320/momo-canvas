//! 全部为本地合成输入；不读取客户图、既有客户结果或外部服务。
use momo_vector_worker::{
    Region, Segment,
    document::{self, Options},
    trace,
};

fn circle_source() -> Vec<u8> {
    let mut image = image::RgbaImage::new(96, 96);
    for y in 0..96 {
        for x in 0..96 {
            let d = (f64::from(x) - 47.3).hypot(f64::from(y) - 46.7);
            let a = (25.7 - d + 0.5).clamp(0., 1.);
            let red = [145. + f64::from(x) * 0.45, 12., 28.];
            let gold = [248., 204., 104.];
            image.put_pixel(
                x,
                y,
                image::Rgba(std::array::from_fn(|i| {
                    if i == 3 {
                        255
                    } else {
                        (red[i] * (1. - a) + gold[i] * a).round() as u8
                    }
                })),
            );
        }
    }
    let mut encoded = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut encoded, image::ImageFormat::Png)
        .unwrap();
    encoded.into_inner()
}

#[test]
fn path_reduction_real_flat_trace_synthetic_circle_and_protection() {
    let input = circle_source();
    for protected in [false, true] {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: if protected {
                vec![Region {
                    x: 44.,
                    y: 18.,
                    width: 8.,
                    height: 10.,
                }]
            } else {
                vec![]
            },
        };
        let started = std::time::Instant::now();
        let doc = trace::trace_flat_logo(&input, &options, &[], 2).unwrap();
        let svg = document::export_svg(&doc).unwrap();
        let lines = doc
            .edges
            .iter()
            .flat_map(|e| &e.fit.segments)
            .filter(|s| matches!(s, Segment::Line { .. }))
            .count();
        let cubics = doc
            .edges
            .iter()
            .flat_map(|e| &e.fit.segments)
            .filter(|s| matches!(s, Segment::Cubic { .. }))
            .count();
        for e in &doc.edges {
            for p in &e.source_points {
                if options.protected_regions.iter().any(|r| {
                    p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
                }) {
                    assert!(
                        std::iter::once(e.fit.start)
                            .chain(e.fit.segments.iter().map(|s| match *s {
                                Segment::Line { to } | Segment::Cubic { to, .. } => to,
                            }))
                            .any(|q| p.x.to_bits() == q.x.to_bits()
                                && p.y.to_bits() == q.y.to_bits())
                    );
                    assert!(e.fit.tolerance <= 0.25);
                }
            }
        }
        eprintln!(
            "SYNTHETIC_FLAT {}",
            serde_json::json!({"protected":protected,"faces":doc.faces.len(),"edges":doc.edges.len(),"fallback":doc.fallback_edges.len(),"source":doc.edges.iter().map(|e|e.source_points.len()).sum::<usize>(),"uniqueL":lines,"uniqueC":cubics,"svgL":svg.matches('L').count(),"svgC":svg.matches('C').count(),"maxRecordedSourceError":doc.edges.iter().map(|e|e.fit.max_error).fold(0_f64,f64::max),"elapsedMs":started.elapsed().as_millis()})
        );
        if !protected {
            assert!(cubics > 0);
        }
        assert!(doc.source_boundary_fallback.is_none());
    }
}
