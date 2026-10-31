//! 原PNG的官方测量候选；不拟合，不授予source authority/hash。
use inkvec_trace::{
    ColorTrace,
    coverage::Rgba,
    gradient::FillModel,
    planar::{self, PlanarMap},
};
use std::collections::BTreeMap;
const MAX_POINTS: usize = 1_000_000;
pub struct Measured {
    pub map: PlanarMap,
    pub pinned_samples: usize,
    pub max_pin_shift: f64,
    pub pin_roundoff: Option<crate::flat_logo::PinRoundoff>,
}
fn same(a: inkvec_core::Point, b: inkvec_core::Point) -> bool {
    a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits()
}
fn rgb(c: &[f32; 3]) -> bool {
    c.iter().all(|v| v.is_finite() && (0. ..=1.).contains(v))
}
fn map_check(map: &PlanarMap) -> Result<(), String> {
    if map.edges.len() > 40_000 || map.n_labels == 0 || map.n_labels > 20_000 {
        return Err("测量map数量预算无效".into());
    }
    let mut count = 0usize;
    for e in &map.edges {
        count = count.checked_add(e.points.len()).ok_or("测量点数溢出")?;
        if e.points.len() < 2
            || e.points.len() > 100_000
            || count > MAX_POINTS
            || e.points.len() != e.sigma.len()
        {
            return Err("测量点/sigma单边100k全图1m预算或长度无效".into());
        }
    }
    let mut nodes = BTreeMap::new();
    for e in &map.edges {
        if e.left == e.right
            || [e.left, e.right]
                .iter()
                .any(|&f| f != u16::MAX && usize::from(f) >= map.n_labels)
            || !e.lambda_scale.is_finite()
            || e.lambda_scale <= 0.
            || e.sigma.iter().any(|v| !v.is_finite() || *v <= 0.)
            || e.points.iter().any(|p| {
                !p.x.is_finite()
                    || !p.y.is_finite()
                    || p.x < -2.
                    || p.y < -2.
                    || p.x > map.width as f64 + 2.
                    || p.y > map.height as f64 + 2.
            })
        {
            return Err("测量map数值/面引用无效".into());
        }
        if e.closed && (e.points.len() < 3 || e.start_node != e.end_node) {
            return Err("测量closed节点约定无效".into());
        }
        for (n, p) in [
            (e.start_node, e.points[0]),
            (
                e.end_node,
                if e.closed {
                    e.points[0]
                } else {
                    *e.points.last().unwrap()
                },
            ),
        ] {
            if nodes.insert(n, p).is_some_and(|q| !same(q, p)) {
                return Err("测量原共享node坐标不一致".into());
            }
        }
    }
    Ok(())
}
fn model_size(m: &FillModel) -> usize {
    match m {
        FillModel::Flat(_) => 0,
        FillModel::Linear { mids, .. } | FillModel::Radial { mids, .. } => mids.len(),
    }
}
fn model_ok(m: &FillModel, limit: f64) -> bool {
    let coord = |p: (f64, f64)| {
        p.0.is_finite() && p.1.is_finite() && p.0.abs() <= limit && p.1.abs() <= limit
    };
    let stops = |a: &Vec<(f64, [f32; 3])>| {
        a.iter()
            .all(|(t, c)| t.is_finite() && *t > 0. && *t < 1. && rgb(c))
            && a.windows(2).all(|w| w[0].0 < w[1].0)
    };
    match m {
        FillModel::Flat(c) => rgb(c),
        FillModel::Linear {
            p0,
            p1,
            c0,
            c1,
            mids,
            ..
        } => coord(*p0) && coord(*p1) && rgb(c0) && rgb(c1) && stops(mids),
        FillModel::Radial {
            c,
            r,
            c0,
            c1,
            aspect,
            angle,
            mids,
            ..
        } => {
            coord(*c)
                && r.is_finite()
                && *r > 0.
                && *r <= limit
                && aspect.is_finite()
                && *aspect > 0.
                && angle.is_finite()
                && rgb(c0)
                && rgb(c1)
                && stops(mids)
        }
    }
}
fn preflight(
    raw: &PlanarMap,
    image: &Rgba,
    traced: &ColorTrace,
    old: &[u16],
    inks: &[u16],
    anchors: &[crate::source_assembler::Anchor],
) -> Result<(), String> {
    let (w, h) = (image.width, image.height);
    let n = w.checked_mul(h).ok_or("测量图像尺寸溢出")?;
    if w == 0
        || h == 0
        || w > 16384
        || h > 16384
        || n > 8_000_000
        || n.checked_mul(4) != Some(image.data.len())
        || raw.width != w
        || raw.height != h
        || traced.map.width != w
        || traced.map.height != h
    {
        return Err("测量二维/通道尺寸预算不一致".into());
    }
    if old.len() != traced.map.n_labels
        || old.is_empty()
        || old.len() > 20_000
        || inks.len() != raw.n_labels
        || inks.is_empty()
        || inks.len() > 20_000
        || anchors.len() > 2048
        || traced.face_color.len() != old.len()
        || traced.face_fill.len() != old.len()
        || traced.face_rgb.len() != old.len()
        || traced.labels.len() != n
        || !traced.sigma_noise.is_finite()
        || traced.sigma_noise <= 0.
        || traced.sigma_noise > 1.
    {
        return Err("测量face/model/anchor预算或noise无效".into());
    }
    let p = traced.palette.rgb.len();
    if p == 0
        || p > 256
        || traced.palette.alpha.len() != p
        || traced.palette.colors.len() != p
        || traced.palette.weight.len() != p
        || !traced.palette.rgb.iter().all(rgb)
        || traced
            .palette
            .alpha
            .iter()
            .any(|v| !v.is_finite() || !(0. ..=1.).contains(v))
        || inks.iter().any(|&i| usize::from(i) >= p)
        || traced.face_color.iter().any(|&i| i >= p)
        || old
            .iter()
            .any(|&i| i != u16::MAX && usize::from(i) >= inks.len())
    {
        return Err("测量原palette/alpha/face索引缺失".into());
    }
    if !traced.face_fade.is_empty()
        && (traced.face_fade.len() != old.len() || traced.face_fade.iter().any(Option::is_some))
    {
        return Err("测量helper不支持native fade".into());
    }
    map_check(raw)?;
    map_check(&traced.map)?;
    let mut stops = 0usize;
    for f in &traced.face_fill {
        let len = model_size(&f.model);
        stops = stops.checked_add(len).ok_or("测量model计数溢出")?;
        if len > 256 || stops > MAX_POINTS {
            return Err("测量model stop预算超限".into());
        }
    }
    let limit = w.max(h) as f64 * 4. + 16.;
    if !traced.face_fill.iter().all(|f| model_ok(&f.model, limit))
        || image
            .data
            .iter()
            .any(|v| !v.is_finite() || !(0. ..=1.).contains(v))
    {
        return Err("测量RGBA/原native FillModel数值无效".into());
    }
    let mut used = vec![false; old.len()];
    for &f in &traced.labels {
        let i = usize::from(f);
        if i >= old.len() || old[i] == u16::MAX {
            return Err("测量labels/oldFaceToNew缺失".into());
        }
        used[i] = true;
    }
    if used
        .iter()
        .zip(old)
        .any(|(&used, &f)| used != (f != u16::MAX))
    {
        return Err("测量有像素旧face与代表映射不一致".into());
    }
    for a in anchors {
        let point = raw
            .edges
            .get(a.edge)
            .and_then(|e| e.points.get(a.point_index))
            .ok_or("测量raw anchor索引越界")?;
        if a.branch > 1 || !same(*point, a.target) {
            return Err("测量raw anchor target不精确匹配".into());
        }
    }
    Ok(())
}
fn models(
    traced: &ColorTrace,
    old: &[u16],
    inks: &[u16],
) -> Result<(Vec<FillModel>, Vec<f32>), String> {
    let mut groups = vec![vec![]; inks.len()];
    for (i, &new) in old.iter().enumerate() {
        if new != u16::MAX {
            groups
                .get_mut(usize::from(new))
                .ok_or("测量新face越界")?
                .push(i);
        }
    }
    let mut models = Vec::with_capacity(inks.len());
    let mut alpha = Vec::with_capacity(inks.len());
    for (new, g) in groups.iter().enumerate() {
        let &representative = g.first().ok_or("测量新face缺原代表")?;
        let ink = usize::from(inks[new]);
        if g.iter()
            .any(|&i| traced.face_color.get(i).copied() != Some(ink))
        {
            return Err("测量合并组不是原sameink".into());
        }
        let c = *traced.palette.rgb.get(ink).ok_or("测量原palette色缺失")?;
        let a = *traced
            .palette
            .alpha
            .get(ink)
            .ok_or("测量原sameink alpha缺失")?;
        models.push(if g.len() > 1 {
            FillModel::Flat(c)
        } else {
            traced
                .face_fill
                .get(representative)
                .ok_or("测量原native model缺失")?
                .model
                .clone()
        });
        alpha.push(a);
    }
    Ok((models, alpha))
}
/// anchors为assembler最终raw edge/index/target；全函数只写独立clone，Err不回写。
pub fn measure(
    raw: &PlanarMap,
    image: &Rgba,
    traced: &ColorTrace,
    old_face_to_new: &[u16],
    new_face_to_ink: &[u16],
    anchors: &[crate::source_assembler::Anchor],
    lossy: bool,
) -> Result<Measured, String> {
    preflight(
        raw,
        image,
        traced,
        old_face_to_new,
        new_face_to_ink,
        anchors,
    )?;
    let (models, face_alpha) = models(traced, old_face_to_new, new_face_to_ink)?;
    let mut pins = crate::flat_logo::pins(raw);
    for a in anchors {
        pins[a.edge].push(a.point_index);
    }
    for p in &mut pins {
        p.sort_unstable();
        p.dedup();
    }
    let pinned_samples = pins.iter().map(Vec::len).sum();
    let rgb = image.composited([1., 1., 1.]);
    let alpha = image.data.chunks_exact(4).map(|p| p[3]).collect::<Vec<_>>();
    let alpha_pair = Some((alpha.as_slice(), face_alpha.as_slice()));
    let mut map = raw.clone();
    planar::refine_subpixel_alpha(
        &mut map,
        &rgb,
        &models,
        traced.sigma_noise,
        false,
        alpha_pair,
    );
    let mut max_pin_shift = crate::flat_logo::restore_pins(raw, &mut map, &pins)?;
    let previous = (!lossy).then(|| map.clone());
    if !lossy {
        inkvec_trace::boundary_opt::optimise_alpha(&mut map, &rgb, &models, None, alpha_pair);
    }
    let (maximum, pin_roundoff) =
        crate::trace::finish_flat_boundary_candidate(raw, &pins, &mut map, previous)?;
    max_pin_shift = max_pin_shift.max(maximum);
    map_check(&map)?;
    if map.width != raw.width
        || map.height != raw.height
        || map.n_labels != raw.n_labels
        || map.edges.len() != raw.edges.len()
    {
        return Err("测量后map lineage改变".into());
    }
    for (a, b) in raw.edges.iter().zip(&map.edges) {
        if a.points.len() != b.points.len()
            || a.left != b.left
            || a.right != b.right
            || a.start_node != b.start_node
            || a.end_node != b.end_node
            || a.closed != b.closed
            || a.lambda_scale.to_bits() != b.lambda_scale.to_bits()
        {
            return Err("测量后edge lineage改变".into());
        }
    }
    for a in anchors {
        if !same(map.edges[a.edge].points[a.point_index], a.target) {
            return Err("测量后anchor target不精确".into());
        }
    }
    if !max_pin_shift.is_finite() || max_pin_shift > 1. {
        return Err("测量后pin门未通过".into());
    }
    Ok(Measured {
        map,
        pinned_samples,
        max_pin_shift,
        pin_roundoff,
    })
}
#[cfg(test)]
#[path = "measured_source_tests.rs"]
mod tests;
