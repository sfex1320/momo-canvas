//! 新source5的PNG重放/Doc桥；无旧raw位移证书、无wedge恢复。
use super::{ContinuousSource, Geometry, MAX_WORK, RECIPE, Work};
use crate::{
    Point,
    document::{self, Document, Face, Options, Reference, SharedEdge},
};
use inkvec_trace::{ColorOptions, Rgba, color, coverage, gradient};
use sha2::{Digest, Sha256};
fn material_palette(image: &Rgba, lossy: bool) -> Result<[[f64; 3]; 2], String> {
    crate::optional_budget::check()?;
    let rgb = image.composited([1.; 3]);
    let lum = rgb
        .iter()
        .map(|c| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])
        .collect::<Vec<_>>();
    let sigma = coverage::estimate_noise(&lum, image.width, image.height);
    let ew = coverage::intake_scale(&rgb, image.width, image.height);
    let ringing = coverage::ringing_score(&rgb, image.width, image.height);
    let gate = if image.width.min(image.height) >= color::RINGING_MIN_DIM {
        color::SOFT_RINGING_LARGE
    } else {
        color::SOFT_RINGING
    };
    let soft = ew > color::SOFT_INTAKE_EDGE || lossy || ringing > gate;
    let p = color::extract_palette_mdl(
        &rgb,
        image.width,
        image.height,
        ColorOptions::default().merge_distance,
        2,
        color::PaletteEvidence {
            sigma_noise: sigma,
            lambda: gradient::bic_lambda(image.width * image.height),
            noise_sigmas: if soft {
                color::SOFT_NOISE_SIGMAS
            } else {
                color::NOISE_SIGMAS
            },
            same_ink_de00: if soft {
                color::SOFT_SAME_INK_DE00
            } else {
                color::SAME_INK_DE00
            },
        },
    );
    crate::optional_budget::check()?;
    if p.rgb.len() != 2 || p.alpha.len() != 2 || p.alpha.iter().any(|&a| a != 1.) {
        return Err("连续来源的显式两主色量化palette未产生两个不透明端点".into());
    }
    Ok([p.rgb[0].map(f64::from), p.rgb[1].map(f64::from)])
}
// 这里只核固定0.5量化类别闭合，不授物理材质纯色或Alpha证书。
fn frame_background(
    image: &Rgba,
    materials: &[[f64; 3]; 2],
    work: &mut Work,
) -> Result<usize, String> {
    let (w, h) = (image.width, image.height);
    let mut candidates = [false; 2];
    for bg in 0..2 {
        let b = materials[bg];
        let d = std::array::from_fn::<_, 3, _>(|i| materials[1 - bg][i] - b[i]);
        let den = d.iter().map(|v| v * v).sum::<f64>();
        if !den.is_finite() || den <= 0. {
            return Err("连续来源两量化端点对比退化".into());
        }
        let mut same_class = true;
        for (x, y) in (0..w)
            .map(|x| (x, 0))
            .chain((0..w).map(|x| (x, h - 1)))
            .chain((1..h - 1).flat_map(|y| [(0, y), (w - 1, y)]))
        {
            work.tick()?;
            let p = &image.data[4 * (y * w + x)..4 * (y * w + x) + 3];
            let a = (0..3).map(|i| (f64::from(p[i]) - b[i]) * d[i]).sum::<f64>() / den;
            if !a.is_finite() || a == 0.5 {
                return Err("连续来源画框投影非有限或恰在0.5分界".into());
            }
            same_class &= a < 0.5;
        }
        candidates[bg] = same_class;
    }
    match candidates {
        [true, false] => Ok(0),
        [false, true] => Ok(1),
        _ => Err("连续来源画框没有唯一同一量化背景类".into()),
    }
}
pub(crate) fn prepare_material_field(
    bytes: &[u8],
    options: &Options,
    allow_protected: bool,
    work: &mut Work,
) -> Result<MaterialField, String> {
    crate::optional_budget::check()?;
    if !allow_protected && !options.protected_regions.is_empty() {
        return Err("连续来源首版不接显式保护框，保留旧来源".into());
    }
    if !options.tolerance.is_finite() || !(0.05..=2.).contains(&options.tolerance) {
        return Err("连续来源容差不合法".into());
    }
    let (hash, w, h) = crate::trace::input_identity(bytes)?;
    if w < 5 || h < 5 || w.saturating_mul(h) > 8_000_000 {
        return Err("连续来源尺寸或8M像素预算不合法".into());
    }
    let image = inkvec_trace::decode_image(bytes).map_err(|e| e.to_string())?;
    if (image.width, image.height) != (w, h) || image.data.len() != w * h * 4 {
        return Err("连续来源解码方向尺寸不一致".into());
    }
    for pixel in image.data.chunks_exact(4) {
        work.tick()?;
        if pixel[3] != 1.
            || pixel
                .iter()
                .any(|v| !v.is_finite() || !(0. ..=1.).contains(v))
        {
            return Err("连续来源只接完全不透明且有限的原图".into());
        }
    }
    let materials = material_palette(&image, inkvec_trace::lossy_container(bytes).unwrap_or(true))?;
    let bg = frame_background(&image, &materials, work)?;
    let b = materials[bg];
    let f = materials[1 - bg];
    let d = std::array::from_fn::<_, 3, _>(|i| f[i] - b[i]);
    let den = d.iter().map(|v| v * v).sum::<f64>();
    if !den.is_finite() || den <= 0. {
        return Err("连续来源两材质对比退化".into());
    }
    let mut field = Vec::with_capacity(w * h);
    for p in image.data.chunks_exact(4) {
        work.tick()?;
        let a = (0..3).map(|i| (f64::from(p[i]) - b[i]) * d[i]).sum::<f64>() / den;
        if !a.is_finite() {
            return Err("连续来源投影非有限".into());
        }
        field.push(a.clamp(0., 1.));
    }
    Ok(MaterialField {
        field,
        materials,
        bg,
        hash,
        w,
        h,
        rgba: image,
    })
}
pub(crate) struct MaterialField {
    pub(crate) field: Vec<f64>,
    pub(crate) materials: [[f64; 3]; 2],
    pub(crate) bg: usize,
    pub(crate) hash: String,
    pub(crate) w: usize,
    pub(crate) h: usize,
    pub(crate) rgba: Rgba,
}
fn prepare(
    bytes: &[u8],
    options: &Options,
) -> Result<(Geometry, [[f64; 3]; 2], usize, String, usize, usize), String> {
    let mut work = Work {
        used: 0,
        limit: MAX_WORK,
    };
    let p = prepare_material_field(bytes, options, false, &mut work)?;
    let geometry = super::extract_with_work(&p.field, p.w, p.h, &mut work)?;
    Ok((geometry, p.materials, p.bg, p.hash, p.w, p.h))
}
fn fill(rgb: [f64; 3]) -> String {
    let q = rgb.map(|v| (v * 255.).round() as u8);
    format!("#{:02x}{:02x}{:02x}", q[0], q[1], q[2])
}
pub(crate) fn graph_hash(doc: &Document) -> Result<String, String> {
    if doc.edges.len() > 40_000 || doc.faces.len() > 20_000 {
        return Err("连续来源图数量超过预算".into());
    }
    let mut points = 0usize;
    let mut refs = 0usize;
    let mut h = Sha256::new();
    h.update(RECIPE.as_bytes());
    for n in [doc.width, doc.height, doc.edges.len(), doc.faces.len()] {
        h.update((n as u64).to_le_bytes());
    }
    for e in &doc.edges {
        crate::optional_budget::check()?;
        points = points.saturating_add(e.source_points.len());
        if e.source_points.len() > 100_000 || points > 1_000_000 {
            return Err("连续来源source点超过原1M/单边100k预算".into());
        }
        for n in [
            e.id,
            e.left.unwrap_or(usize::MAX),
            e.right.unwrap_or(usize::MAX),
            e.source_points.len(),
        ] {
            h.update((n as u64).to_le_bytes());
        }
        h.update(e.start_node.to_le_bytes());
        h.update(e.end_node.to_le_bytes());
        h.update([u8::from(e.closed)]);
        for p in &e.source_points {
            crate::optional_budget::check()?;
            h.update(p.x.to_bits().to_le_bytes());
            h.update(p.y.to_bits().to_le_bytes());
        }
    }
    for f in &doc.faces {
        if f.fill.len() > 9 || f.rings.len() > doc.edges.len() {
            return Err("连续来源face记录超过预算".into());
        }
        for n in [f.id, f.fill.len(), f.rings.len()] {
            h.update((n as u64).to_le_bytes());
        }
        h.update(f.fill.as_bytes());
        h.update(f.opacity.to_bits().to_le_bytes());
        for ring in &f.rings {
            refs = refs.saturating_add(ring.len());
            if refs > 2 * doc.edges.len() {
                return Err("连续来源ring引用预算".into());
            }
            h.update((ring.len() as u64).to_le_bytes());
            for r in ring {
                crate::optional_budget::check()?;
                h.update((r.edge as u64).to_le_bytes());
                h.update([u8::from(r.reverse)]);
            }
        }
    }
    Ok(format!("{:x}", h.finalize()))
}
pub(crate) fn build_unsealed(
    geometry: Geometry,
    materials: [[f64; 3]; 2],
    bg: usize,
    hash: String,
    w: usize,
    h: usize,
    options: &Options,
) -> Result<Document, String> {
    eprintln!(
        "连续材质分界候选：{w}×{h}，{}个轮廓环，{}个虚拟中心saddle；仅flat2量化假设，非物理Alpha",
        geometry.loops.len(),
        geometry.saddle_quads
    );
    let frame = vec![
        Point { x: 0., y: 0. },
        Point { x: w as f64, y: 0. },
        Point {
            x: w as f64,
            y: h as f64,
        },
        Point { x: 0., y: h as f64 },
        Point { x: 0., y: 0. },
    ];
    let mut faces = vec![Face {
        id: 0,
        fill: fill(materials[bg]),
        opacity: 1.,
        rings: vec![vec![Reference {
            edge: 0,
            reverse: false,
        }]],
    }];
    for i in 0..geometry.loops.len() {
        crate::optional_budget::check()?;
        let mut depth = 0;
        let mut p = geometry.parents[i];
        while let Some(parent) = p {
            depth += 1;
            if depth > geometry.loops.len() {
                return Err("连续来源parent循环".into());
            }
            p = geometry.parents[parent];
        }
        faces.push(Face {
            id: i + 1,
            fill: fill(materials[if depth % 2 == 0 { 1 - bg } else { bg }]),
            opacity: 1.,
            rings: vec![vec![Reference {
                edge: i + 1,
                reverse: false,
            }]],
        });
    }
    let mut edges = vec![];
    let mut boundary_segments = 0usize;
    for (id, points) in std::iter::once(frame).chain(geometry.loops).enumerate() {
        crate::optional_budget::check()?;
        let right = if id == 0 {
            None
        } else {
            Some(geometry.parents[id - 1].map_or(0, |p| p + 1))
        };
        if let Some(parent) = right {
            faces[parent].rings.push(vec![Reference {
                edge: id,
                reverse: true,
            }]);
        }
        boundary_segments = boundary_segments
            .checked_add(points.len() - 1)
            .ok_or("连续来源段数溢出")?;
        let fit = crate::preserve_polyline(&points, options.tolerance)?;
        edges.push(SharedEdge {
            id,
            left: Some(id),
            right,
            start_node: id as u32,
            end_node: id as u32,
            closed: true,
            source_points: points,
            fit,
        });
    }
    let doc = Document {
        schema_version: 1,
        source_hash: Some(hash.clone()),
        coordinate_version: 1,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: w,
        height: h,
        generation: 0,
        edges,
        faces,
    };
    Ok(doc)
}
fn build(
    geometry: Geometry,
    materials: [[f64; 3]; 2],
    bg: usize,
    hash: String,
    w: usize,
    h: usize,
    options: &Options,
) -> Result<Document, String> {
    let pixel_class_sha256 = geometry.pixel_class_sha256.clone();
    let mut doc = build_unsealed(geometry, materials, bg, hash.clone(), w, h, options)?;
    let boundary_segments = doc.edges.iter().map(|e| e.source_points.len() - 1).sum();
    let marker = ContinuousSource {
        version: 1,
        recipe: RECIPE.into(),
        threshold: 0.5,
        width: w,
        height: h,
        background_ink: bg,
        foreground_ink: 1 - bg,
        material_rgb: materials,
        source_sha256: hash,
        geometry_sha256: graph_hash(&doc)?,
        pixel_class_sha256,
        ring_count: doc.faces.len() - 1,
        boundary_segments,
    };
    let mut profile = crate::flat_logo::FlatProfile::new(2)?;
    profile.version = 5;
    profile.continuous_source = Some(marker);
    doc.flat_profile = Some(profile);
    // 完整source几何/Line/环门先实际通过，再给任何曲线优化。
    crate::topology::source_problem(&doc).map_err(|e| e.message)?;
    document::validate(&doc)?;
    Ok(doc)
}
pub(crate) fn create(bytes: &[u8], options: &Options) -> Result<Document, String> {
    let (g, p, b, s, w, h) = prepare(bytes, options)?;
    build(g, p, b, s, w, h, options)
}
pub(crate) fn validate_bound(doc: &Document, marker: &ContinuousSource) -> Result<(), String> {
    if !marker.finite(doc.width, doc.height)
        || doc.source_hash.as_deref() != Some(marker.source_sha256.as_str())
        || marker.ring_count + 1 != doc.faces.len()
        || doc.edges.len() != doc.faces.len()
        || doc
            .edges
            .iter()
            .map(|e| e.source_points.len().saturating_sub(1))
            .fold(0usize, usize::saturating_add)
            != marker.boundary_segments
        || graph_hash(doc)? != marker.geometry_sha256
    {
        return Err("连续来源版本/源图/点节点面环绑定不一致".into());
    }
    Ok(())
}
pub(crate) fn verify_source(doc: &Document, bytes: &[u8]) -> Result<(), String> {
    let marker = doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.continuous_source.as_ref())
        .ok_or("连续来源5缺独立标记")?;
    crate::flat_logo::validate_profile(
        doc,
        doc.flat_profile.as_ref().ok_or("连续来源5缺profile")?,
    )?;
    let options = Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let replay = create(bytes, &options)?;
    let expected = replay
        .flat_profile
        .as_ref()
        .unwrap()
        .continuous_source
        .as_ref()
        .unwrap();
    if marker != expected || graph_hash(doc)? != graph_hash(&replay)? {
        return Err("连续来源未通过同一PNG独立材质/网格/节点/环重放".into());
    }
    Ok(())
}
// 所有操作仍在调用方的私有next上；失败不返回任何局部结果。
pub(crate) fn finish_local(
    base: &Document,
    next: Document,
    options: &Options,
) -> Result<Document, String> {
    if !base
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 5 || p.continuous_source.is_some())
    {
        return Ok(next);
    }
    if let Err(reason) = local_detail_guard(base, &next, options) {
        eprintln!("连续来源局部候选原子拒绝：{reason}");
        return Err(reason);
    }
    Ok(next)
}
struct LocalWork(usize);
impl LocalWork {
    fn charge(&mut self, count: usize) -> Result<(), String> {
        crate::optional_budget::check()?;
        self.0 = self
            .0
            .checked_add(count)
            .ok_or("连续来源局部面积访问溢出")?;
        if self.0 > 8_000_000 {
            return Err("连续来源局部面积访问预算耗尽".into());
        }
        Ok(())
    }
}
fn same_fit(a: &crate::Fit, b: &crate::Fit) -> bool {
    let p = |a: Point, b: Point| a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits();
    p(a.start, b.start)
        && a.segments.len() == b.segments.len()
        && [
            (a.max_error, b.max_error),
            (a.p95_error, b.p95_error),
            (a.sampling_step, b.sampling_step),
            (a.convergence_delta, b.convergence_delta),
            (a.tolerance, b.tolerance),
        ]
        .iter()
        .all(|(a, b)| a.to_bits() == b.to_bits())
        && a.segments
            .iter()
            .zip(&b.segments)
            .all(|(a, b)| match (a, b) {
                (crate::Segment::Line { to: a }, crate::Segment::Line { to: b }) => p(*a, *b),
                (
                    crate::Segment::Cubic {
                        control1: a,
                        control2: b,
                        to: c,
                    },
                    crate::Segment::Cubic {
                        control1: x,
                        control2: y,
                        to: z,
                    },
                ) => p(*a, *x) && p(*b, *y) && p(*c, *z),
                _ => false,
            })
}
pub(crate) fn local_detail_guard(
    base: &Document,
    next: &Document,
    options: &Options,
) -> Result<(), String> {
    let mut work = LocalWork(0);
    // 全部只读长度门先于Fit扫描、微环集合和变化集合的分配。
    for d in [base, next] {
        work.charge(1)?;
        if d.edges.len() > 40_000 || d.faces.len() > 20_000 {
            return Err("连续来源局部图数量超限".into());
        }
        let mut count = 0usize;
        let mut refs = 0usize;
        for e in &d.edges {
            work.charge(1)?;
            count = count
                .saturating_add(e.source_points.len())
                .saturating_add(e.fit.segments.len());
            if count > 2_000_000 || e.source_points.len() > 100_000 || e.fit.segments.is_empty() {
                return Err("连续来源局部几何预算".into());
            }
        }
        for f in &d.faces {
            work.charge(1)?;
            if f.rings.is_empty() || f.rings.len() > d.edges.len() {
                return Err("连续来源局部环数量不合法".into());
            }
            for r in &f.rings {
                work.charge(1)?;
                refs = refs.saturating_add(r.len());
                if r.is_empty() || refs > d.edges.len().saturating_mul(2) {
                    return Err("连续来源局部引用预算".into());
                }
            }
        }
    }
    let a = base
        .flat_profile
        .as_ref()
        .ok_or("连续来源局部原profile缺失")?;
    let b = next
        .flat_profile
        .as_ref()
        .ok_or("连续来源局部新profile缺失")?;
    crate::flat_logo::validate_profile(base, a)?;
    crate::flat_logo::validate_profile(next, b)?;
    if a.continuous_source != b.continuous_source
        || a.ridge_guided_source != b.ridge_guided_source
        || base.schema_version != next.schema_version
        || base.coordinate_version != next.coordinate_version
        || base.source_hash != next.source_hash
        || base.width != next.width
        || base.height != next.height
        || base.edges.len() != next.edges.len()
        || base.faces.len() != next.faces.len()
        || base.generation.checked_add(1) != Some(next.generation)
    {
        return Err("连续来源局部身份或源标记改变".into());
    }
    let micro = crate::micro_ring_guard::protected_micro_edges(base, options.protect_details)?;
    let mut changed = std::collections::BTreeSet::new();
    for (id, (a, b)) in base.edges.iter().zip(&next.edges).enumerate() {
        work.charge(1 + a.fit.segments.len() + b.fit.segments.len())?;
        if !same_fit(&a.fit, &b.fit) {
            if micro.contains(&id) {
                return Err("连续来源局部改动已有微环Fit".into());
            }
            changed.insert(id);
        }
    }
    // graph_hash/profile已核源/节点/refs/face绑定；这里只访问真实变化环。
    for (a, b) in base.faces.iter().zip(&next.faces) {
        work.charge(1)?;
        for (r, s) in a.rings.iter().zip(&b.rings) {
            let mut affected = false;
            for reference in r {
                work.charge(1)?;
                affected |= changed.contains(&reference.edge);
            }
            if affected {
                for reference in r {
                    let a = base
                        .edges
                        .get(reference.edge)
                        .ok_or("连续来源局部旧引用越界")?;
                    let b = next
                        .edges
                        .get(reference.edge)
                        .ok_or("连续来源局部新引用越界")?;
                    work.charge(a.fit.segments.len() + b.fit.segments.len())?;
                }
                let before = crate::micro_ring_guard::ring_area20(base, r)?;
                let after = crate::micro_ring_guard::ring_area20(next, s)?;
                if !crate::ring_area_rollback::proven_band(before, after)? {
                    return Err("连续来源局部未通过原逐环±5%面积/方向门".into());
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod frame_tests {
    use super::*;
    fn image(v: f32) -> Rgba {
        Rgba {
            width: 5,
            height: 5,
            data: (0..25).flat_map(|_| [v, v, v, 1.]).collect(),
        }
    }
    #[test]
    fn frame_quantized_class_accepts_texture_but_rejects_crossing_and_exact_tie() {
        let materials = [[0., 0., 0.], [1., 1., 1.]];
        let mut work = Work {
            used: 0,
            limit: 1000,
        };
        let mut im = image(0.2);
        im.data[4] = 0.3;
        assert_eq!(frame_background(&im, &materials, &mut work).unwrap(), 0);
        im.data[0..3].fill(0.9);
        assert!(frame_background(&im, &materials, &mut work).is_err());
        let im = image(0.5);
        assert!(
            frame_background(&im, &materials, &mut work)
                .unwrap_err()
                .contains("0.5")
        );
        let mut work = Work { used: 0, limit: 0 };
        assert!(frame_background(&image(0.2), &materials, &mut work).is_err());
    }
}
