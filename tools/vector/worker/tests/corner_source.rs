//! 解析GT只用于最终断言；检测器只接收原PNG，不接收GT或人工ROI。
use momo_vector_worker::{Segment, document::Options, trace};
fn input(name: &str) -> Vec<u8> {
    std::fs::read(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/corner/base")
            .join(format!("{name}.png")),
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
#[test]
fn real_trace_recovers_evidenced_sharp_tip_and_binds_original_bytes() {
    let bytes = input("band-s-corners");
    let doc = trace::trace_flat_logo(&bytes, &options(), &[], 2).unwrap();
    let value = serde_json::to_value(&doc).unwrap();
    assert!(
        value["flatProfile"]["cornerAuthority"].is_object(),
        "提案必须真正接入可编辑SVG路径，不只输出旁路报告"
    );
    let edge_id = value["flatProfile"]["cornerAuthority"]["edges"][0]["edge"]
        .as_u64()
        .unwrap() as usize;
    let fit = &doc.edges[edge_id].fit;
    let end = |s: &Segment| match s {
        Segment::Line { to } | Segment::Cubic { to, .. } => *to,
    };
    let anchors = std::iter::once(fit.start)
        .chain(fit.segments.iter().map(end))
        .collect::<Vec<_>>();
    let angle = |a: (f64, f64), b: (f64, f64)| {
        let norm = a.0.hypot(a.1) * b.0.hypot(b.1);
        if norm == 0. {
            180.
        } else {
            ((a.0 * b.0 + a.1 * b.1) / norm)
                .clamp(-1., 1.)
                .acos()
                .to_degrees()
        }
    };
    let mut nearest = f64::INFINITY;
    for i in 0..fit.segments.len() {
        let p = anchors[i];
        let previous = if i == 0 {
            fit.segments.len() - 1
        } else {
            i - 1
        };
        let incoming = match fit.segments[previous] {
            Segment::Line { .. } => anchors[previous],
            Segment::Cubic { control2, .. } => control2,
        };
        let outgoing = match fit.segments[i] {
            Segment::Line { to } => to,
            Segment::Cubic { control1, .. } => control1,
        };
        let a = (incoming.x - p.x, incoming.y - p.y);
        let b = (outgoing.x - p.x, outgoing.y - p.y);
        let matches = (angle(a, (72., 18.)).max(angle(b, (78., 42.))))
            .min(angle(b, (72., 18.)).max(angle(a, (78., 42.))));
        if matches <= 3.5 {
            nearest = nearest.min((p.x - 12.).hypot(p.y - 18.));
        }
    }
    assert!(
        nearest <= 0.5,
        "真实关联边上同一锚点的两臂方向及原0.5关键点门必须共同通过，不能用无关小点替代: {nearest}"
    );
    trace::verify_source(&doc, &bytes).unwrap();
    let mut fake = value.clone();
    fake["flatProfile"]["cornerAuthority"]["reports"][0]["candidates"][0]["tip"]["x"] =
        serde_json::json!(12.25);
    let tampered = serde_json::from_value(fake).unwrap();
    assert!(
        trace::verify_source(&tampered, &bytes).is_err(),
        "来源哈希相同仍必须重算尖角证据，不能信任序列化坐标"
    );
}
#[test]
fn real_trace_does_not_force_true_rounds_or_protected_tips_sharp() {
    for name in ["round-0.3", "round-0.75", "round-1.5"] {
        let doc = trace::trace_flat_logo(&input(name), &options(), &[], 2).unwrap();
        assert!(
            serde_json::to_value(&doc).unwrap()["flatProfile"]["cornerAuthority"].is_null(),
            "{name}必须保留真圆角"
        );
    }
    let mut opts = options();
    opts.protected_regions.push(momo_vector_worker::Region {
        x: 10.,
        y: 16.,
        width: 8.,
        height: 8.,
    });
    let doc = trace::trace_flat_logo(&input("protected"), &opts, &[], 2).unwrap();
    assert!(serde_json::to_value(&doc).unwrap()["flatProfile"]["cornerAuthority"].is_null());
}
