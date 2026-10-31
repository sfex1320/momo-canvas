use super::*;
use inkvec_core::Point;
use inkvec_trace::{
    color::{Palette, rgb_to_oklab},
    gradient::{FillFit, FillModel},
    planar, symmetry,
};
#[test]
fn approved_v2_anchor_capacity_accepts_2048_and_rejects_2049_without_truncation() {
    let (raw, image, traced, one) = fixture();
    let a = &one[0];
    let mut anchors = (0..2048)
        .map(|_| crate::source_assembler::Anchor {
            edge: a.edge,
            point_index: a.point_index,
            proposal: 0,
            branch: a.branch,
            node: a.node,
            target: a.target,
        })
        .collect::<Vec<_>>();
    let result = measure(&raw, &image, &traced, &[0, 1], &[0, 1], &anchors, false).unwrap();
    assert_eq!(result.map.edges[a.edge].points[a.point_index], a.target);
    anchors.push(crate::source_assembler::Anchor {
        edge: a.edge,
        point_index: a.point_index,
        proposal: 0,
        branch: a.branch,
        node: a.node,
        target: a.target,
    });
    assert!(measure(&raw, &image, &traced, &[0, 1], &[0, 1], &anchors, false).is_err());
}
fn fingerprint(m: &PlanarMap) -> Vec<u64> {
    let mut v = vec![m.width as u64, m.height as u64, m.n_labels as u64];
    for e in &m.edges {
        v.extend([
            e.left as u64,
            e.right as u64,
            e.start_node as u64,
            e.end_node as u64,
            e.closed as u64,
            e.lambda_scale.to_bits(),
        ]);
        for p in &e.points {
            v.extend([p.x.to_bits(), p.y.to_bits()]);
        }
        for x in &e.sigma {
            v.push(x.to_bits());
        }
    }
    v
}
fn fixture() -> (
    PlanarMap,
    Rgba,
    ColorTrace,
    Vec<crate::source_assembler::Anchor>,
) {
    let (w, h) = (40, 40);
    let mut labels = vec![0; w * h];
    let mut data = vec![];
    for y in 0..h {
        for x in 0..w {
            let inside = |a: f64, b: f64| (a - 19.37).hypot(b - 19.2) <= 10.2;
            labels[y * w + x] = u16::from(inside(x as f64, y as f64));
            let mut n = 0;
            for sy in 0..8 {
                for sx in 0..8 {
                    n += usize::from(inside(
                        x as f64 + (sx as f64 + 0.5) / 8. - 0.5,
                        y as f64 + (sy as f64 + 0.5) / 8. - 0.5,
                    ));
                }
            }
            let c = 1. - n as f32 / 64.;
            data.extend([c, c, c, 1.]);
        }
    }
    let raw = planar::build(&labels, w, h, 2);
    let colors = vec![[1.; 3], [0.; 3]];
    let model = colors
        .iter()
        .map(|&c| FillFit {
            model: FillModel::Flat(c),
            chi2: 0.,
            params: 3.,
            cost: 0.,
        })
        .collect();
    let tr = ColorTrace {
        map: raw.clone(),
        boundary_opt: None,
        symmetry: symmetry::detect(&raw, &labels, &[0, 1]),
        symmetrised: 0,
        palette: Palette {
            colors: colors.iter().map(|&c| rgb_to_oklab(c)).collect(),
            rgb: colors.clone(),
            weight: vec![0.5; 2],
            alpha: vec![1.; 2],
        },
        labels,
        face_color: vec![0, 1],
        face_fill: model,
        face_rgb: colors,
        sigma_noise: 0.00196078431372549,
        face_fade: vec![],
        noise: inkvec_core::noise::NoiseModel::clean(),
    };
    let edge = raw
        .edges
        .iter()
        .position(|e| e.left != u16::MAX && e.right != u16::MAX)
        .unwrap();
    let a = crate::source_assembler::Anchor {
        edge,
        point_index: 3,
        proposal: 0,
        branch: 0,
        node: raw.edges[edge].start_node,
        target: raw.edges[edge].points[3],
    };
    (
        raw,
        Rgba {
            width: w,
            height: h,
            data,
        },
        tr,
        vec![a],
    )
}
#[test]
fn measured_replay_is_bit_exact_and_all_targets_remain_exact() {
    let (raw, img, tr, a) = fixture();
    let original = fingerprint(&raw);
    let m = measure(&raw, &img, &tr, &[0, 1], &[0, 1], &a, false).unwrap();
    let replay = measure(&raw, &img, &tr, &[0, 1], &[0, 1], &a, false).unwrap();
    assert_eq!(fingerprint(&m.map), fingerprint(&replay.map));
    assert_eq!(m.pinned_samples, replay.pinned_samples);
    assert_eq!(m.max_pin_shift.to_bits(), replay.max_pin_shift.to_bits());
    let metadata = |p: &Option<crate::flat_logo::PinRoundoff>| {
        p.as_ref().map(|x| {
            (
                x.rejected_max.to_bits(),
                x.accepted_max.to_bits(),
                x.corrected_points,
                x.max_correction.to_bits(),
            )
        })
    };
    assert_eq!(metadata(&m.pin_roundoff), metadata(&replay.pin_roundoff));
    assert!(m.pinned_samples >= 1);
    assert!(m.max_pin_shift <= 1.);
    assert_ne!(fingerprint(&m.map), original, "旧raw.clone不是测量候选");
    let p = m.map.edges[a[0].edge].points[a[0].point_index];
    assert_eq!(
        (p.x.to_bits(), p.y.to_bits()),
        (a[0].target.x.to_bits(), a[0].target.y.to_bits())
    );
    assert_eq!(fingerprint(&raw), original);
}
#[test]
fn malformed_channels_mappings_anchor_and_counts_reject_without_mutation() {
    let (raw, mut img, tr, mut a) = fixture();
    let before = fingerprint(&raw);
    img.data.pop();
    assert!(measure(&raw, &img, &tr, &[0, 1], &[0, 1], &a, true).is_err());
    assert_eq!(fingerprint(&raw), before);
    let (raw, img, tr, _) = fixture();
    assert!(measure(&raw, &img, &tr, &[0], &[0, 1], &[], true).is_err());
    a[0].point_index = usize::MAX;
    assert!(measure(&raw, &img, &tr, &[0, 1], &[0, 1], &a, true).is_err());
    let mut large = raw.clone();
    large.edges[0].points = vec![Point::new(0., 0.); 100_001];
    large.edges[0].sigma = vec![0.5; 100_001];
    assert!(measure(&large, &img, &tr, &[0, 1], &[0, 1], &[], true).is_err());
    assert_eq!(fingerprint(&raw), before);
}

#[test]
fn singleton_keeps_native_model_merged_uses_native_palette_not_representative() {
    let (_, _, mut tr, _) = fixture();
    let native = FillModel::Linear {
        p0: (0., 0.),
        p1: (10., 0.),
        c0: [0.2; 3],
        c1: [0.8; 3],
        interp: inkvec_trace::gradient::Interp::Srgb,
        mids: vec![],
    };
    tr.face_fill[0].model = native.clone();
    let (m, a) = models(&tr, &[0, 1], &[0, 1]).unwrap();
    assert_eq!(m[0], native);
    assert_eq!(a, [1., 1.]);
    tr.face_color[1] = 0;
    tr.palette.alpha[0] = 0.7;
    let (m, a) = models(&tr, &[0, 0], &[0]).unwrap();
    assert_eq!(m, [FillModel::Flat(tr.palette.rgb[0])]);
    assert_eq!(a, [0.7]);
    assert!(models(&tr, &[0, 0], &[1]).is_err());
    assert!(models(&tr, &[0, 0], &[0, 1]).is_err());
}
#[test]
fn nonfinite_rgba_and_missing_alpha_reject_before_native_measure() {
    let (raw, mut img, mut tr, a) = fixture();
    let before = fingerprint(&raw);
    img.data[0] = f32::NAN;
    assert!(measure(&raw, &img, &tr, &[0, 1], &[0, 1], &a, false).is_err());
    img.data[0] = 1.;
    tr.palette.alpha.clear();
    assert!(measure(&raw, &img, &tr, &[0, 1], &[0, 1], &a, false).is_err());
    assert_eq!(fingerprint(&raw), before);
}
