//! v3局部两材质连续性；仅显式条件提案可改组图，未知保持原路线。
use crate::continuity_profile::*;
use crate::{
    Point,
    document::{Document, Face, Options, Reference, SharedEdge},
};
use crate::{material_model as model, source_assembler as assembler};
use inkvec_trace::{
    ColorOptions, ColorTrace,
    coverage::Rgba,
    planar::{self, PlanarMap},
};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
#[path = "local_calibration.rs"]
mod local_calibration;
/// 所有current读者共用corner解析映射，raw authority不变。
fn anchor_indices(
    profile: Option<&crate::flat_logo::FlatProfile>,
    anchor: &SourceAnchor,
    points: &[Point],
    closed: bool,
) -> Result<Vec<usize>, String> {
    crate::optional_budget::check()?;
    if profile
        .and_then(|p| p.corner_authority.as_ref())
        .is_some_and(|c| c.edges.len() > 64)
    {
        return Err("连续性尖角记录超过预算".into());
    }
    if points.len() < 2 || points.len() > 100_000 {
        return Err("连续性当前点数超限".into());
    }
    let mut records = profile
        .and_then(|p| p.corner_authority.as_ref())
        .map(|a| a.edges.iter().filter(|r| r.edge == anchor.edge));
    let record = records.as_mut().and_then(|r| r.next());
    if records.as_mut().is_some_and(|r| r.next().is_some()) {
        return Err("连续性尖角记录重复".into());
    }
    let indices = if let Some(record) = record {
        let old = record
            .original_points
            .get(anchor.point_index)
            .ok_or("连续性原anchor索引失效")?;
        if [old.x, old.y] != anchor.target {
            return Err("连续性原anchor目标改变".into());
        }
        crate::corner_source::retained_indices(record, closed, anchor.point_index, points)?
    } else {
        vec![anchor.point_index]
    };
    for &i in &indices {
        let q = points.get(i).ok_or("连续性当前anchor索引失效")?;
        if !q.x.is_finite() || !q.y.is_finite() || [q.x, q.y] != anchor.target {
            return Err("连续性双边目标被移动".into());
        }
    }
    Ok(indices)
}
pub(crate) fn hard_indices(
    profile: Option<&crate::flat_logo::FlatProfile>,
    edge: usize,
    points: &[Point],
    closed: bool,
) -> Result<Vec<usize>, String> {
    let Some(a) = profile.and_then(|p| p.continuity_authority.as_ref()) else {
        return Ok(vec![]);
    };
    // 与原schema容量相同，不把v2合法2048缩成v1的512。
    let limit = match a.version {
        1 => 512,
        2 => 2048,
        _ => return Err("连续性来源版本无效".into()),
    };
    if a.anchors.len() > limit
        || profile
            .and_then(|p| p.corner_authority.as_ref())
            .is_some_and(|c| c.edges.len() > 64)
    {
        return Err("连续性anchor/尖角记录超过预算".into());
    }
    let mut result = vec![];
    for anchor in a.anchors.iter().filter(|a| a.edge == edge) {
        result.extend(anchor_indices(profile, anchor, points, closed)?);
    }
    result.sort_unstable();
    result.dedup();
    Ok(result)
}

pub(crate) struct Prepared {
    pub assembly: assembler::Assembly,
    pub authority: ContinuityAuthority,
}
fn hash_bytes(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn number(h: &mut Sha256, n: usize) {
    h.update((n as u64).to_le_bytes());
}
fn scalar(h: &mut Sha256, v: f64) {
    h.update(if v == 0. { 0u64 } else { v.to_bits() }.to_le_bytes());
}
pub(crate) fn source_hash(doc: &Document) -> String {
    let mut h = Sha256::new();
    h.update(b"continuity-source-graph-v1");
    number(&mut h, doc.width);
    number(&mut h, doc.height);
    number(&mut h, doc.edges.len());
    number(&mut h, doc.faces.len());
    for e in &doc.edges {
        number(&mut h, e.id);
        number(&mut h, e.left.map_or(usize::MAX, |v| v));
        number(&mut h, e.right.map_or(usize::MAX, |v| v));
        h.update(e.start_node.to_le_bytes());
        h.update(e.end_node.to_le_bytes());
        h.update([u8::from(e.closed)]);
        number(&mut h, e.source_points.len());
        for p in &e.source_points {
            scalar(&mut h, p.x);
            scalar(&mut h, p.y);
        }
    }
    for f in &doc.faces {
        number(&mut h, f.id);
        number(&mut h, f.rings.len());
        for r in &f.rings {
            number(&mut h, r.len());
            for x in r {
                number(&mut h, x.edge);
                h.update([u8::from(x.reverse)]);
            }
        }
    }
    format!("{:x}", h.finalize())
}
fn labels_hash(labels: &[u16]) -> String {
    let mut h = Sha256::new();
    for l in labels {
        h.update(l.to_le_bytes());
    }
    format!("{:x}", h.finalize())
}
pub(crate) fn raw_doc(map: &PlanarMap) -> Document {
    let edges = map
        .edges
        .iter()
        .enumerate()
        .map(|(id, e)| {
            let mut p = e
                .points
                .iter()
                .map(|p| Point {
                    x: p.x + 0.5,
                    y: p.y + 0.5,
                })
                .collect::<Vec<_>>();
            if e.closed && p.first() != p.last() {
                p.push(p[0]);
            }
            SharedEdge {
                id,
                left: (usize::from(e.left) < map.n_labels).then_some(usize::from(e.left)),
                right: (usize::from(e.right) < map.n_labels).then_some(usize::from(e.right)),
                start_node: e.start_node,
                end_node: e.end_node,
                closed: e.closed,
                source_points: p,
                fit: crate::Fit {
                    start: Point { x: 0., y: 0. },
                    segments: vec![],
                    max_error: 0.,
                    p95_error: 0.,
                    sampling_step: 0.,
                    convergence_delta: 0.,
                    tolerance: 0.5,
                },
            }
        })
        .collect();
    let rings = planar::face_edge_order(map);
    let faces = rings
        .into_iter()
        .enumerate()
        .map(|(id, rs)| Face {
            id,
            fill: String::new(),
            opacity: 1.,
            rings: rs
                .into_iter()
                .map(|r| {
                    r.into_iter()
                        .map(|(edge, reverse)| Reference { edge, reverse })
                        .collect()
                })
                .collect(),
        })
        .collect();
    Document {
        schema_version: 1,
        coordinate_version: 1,
        source_hash: None,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: map.width,
        height: map.height,
        generation: 0,
        edges,
        faces,
    }
}
fn rgba(image: &Rgba, x: usize, y: usize) -> [u8; 4] {
    image
        .pixel(x, y)
        .map(|v| (f64::from(v) * 255.).round() as u8)
}
fn classes(traced: &ColorTrace) -> Result<Vec<u16>, String> {
    if traced.face_color.len() > 20_000
        || traced.labels.len() > 8_000_000
        || !(2..=16).contains(&traced.palette.rgb.len())
        || traced
            .face_color
            .iter()
            .any(|i| *i >= traced.palette.rgb.len())
    {
        return Err("连续性标签预算或色板索引".into());
    }
    traced
        .labels
        .iter()
        .map(|l| {
            traced
                .face_color
                .get(usize::from(*l))
                .and_then(|i| u16::try_from(*i).ok())
                .ok_or_else(|| "连续性标签索引".into())
        })
        .collect()
}
fn quadrants(c: &[u16], w: usize, x: usize, y: usize) -> [u16; 4] {
    [
        c[(y - 1) * w + x - 1],
        c[(y - 1) * w + x],
        c[y * w + x - 1],
        c[y * w + x],
    ]
}
fn candidate_windows(c: &[u16], w: usize, h: usize) -> Vec<([usize; 2], [u16; 2])> {
    candidate_set(c, w, h, 512).0
}
fn candidate_set(
    c: &[u16],
    w: usize,
    h: usize,
    cap: usize,
) -> (Vec<([usize; 2], [u16; 2])>, usize) {
    let mut corners = vec![];
    let mut total = 0;
    for y in 2..h - 2 {
        for x in 2..w - 2 {
            let q = quadrants(c, w, x, y);
            if q[0] == q[3] && q[1] == q[2] && q[0] != q[1] {
                let pair = [q[0].min(q[1]), q[0].max(q[1])];
                if (0..25).all(|i| pair.contains(&c[(y + i / 5 - 2) * w + x + i % 5 - 2])) {
                    total += 1;
                    if corners.len() < cap {
                        corners.push(([x, y], pair));
                    }
                }
            }
        }
    }
    (corners, total)
}
fn train(corner: [usize; 2]) -> [bool; 25] {
    std::array::from_fn(|i| ((corner[0] + i % 5 - 2) + 2 * (corner[1] + i / 5 - 2)) % 4 != 0)
}
fn patch(p: &PatchEvidence) -> model::Patch {
    model::Patch {
        rgb: p
            .rgba
            .map(|p| [p[0], p[1], p[2]].map(|v| f64::from(v) / 255.)),
        train: p.train,
        coords: std::array::from_fn(|i| {
            [
                (p.corner[0] + i % 5 - 2) as f64,
                (p.corner[1] + i / 5 - 2) as f64,
            ]
        }),
        raw_corner: [p.corner[0] as f64 - 0.5, p.corner[1] as f64 - 0.5],
    }
}
fn bbox(c: &Calibration) -> model::RgbBox {
    model::RgbBox { lo: c.lo, hi: c.hi }
}
fn initial(a: &model::Initial) -> InitialEvidence {
    InitialEvidence {
        params: a.params,
        lower: a.lower,
        upper: a.upper,
        centroid: a.centroid,
        covariance: a.covariance,
        eigenvalues: a.eigenvalues,
        axis: a.axis,
        weights: a.weights.clone(),
    }
}
fn hypothesis(
    fg: u16,
    bg: u16,
    f: &model::Fit,
    cert: Option<&crate::material_feasibility::Certificate>,
) -> Hypothesis {
    let certificate = match cert.map(|c| c.kind) {
        Some(crate::material_feasibility::Kind::Converged) => "converged-original-gates",
        Some(crate::material_feasibility::Kind::BoundedFeasibleUnprovenOptimality) => {
            "bounded-feasible-unproven-optimality"
        }
        None => "none",
    };
    Hypothesis {
        foreground: fg,
        background: bg,
        initial: f.initial.as_ref().map(initial),
        solver: f.solver.as_ref().map(|s| SolverEvidence {
            params: s.params,
            calls: s.calls,
            iterations: s.iterations,
            cost: s.cost,
            converged: s.converged,
            budget_exhausted: s.budget_exhausted,
            reason: s.reason.into(),
        }),
        supported: cert.is_some(),
        certificate: certificate.into(),
        reasons: f.reasons.iter().map(|s| (*s).into()).collect(),
    }
}
fn targets(p: &PatchEvidence, h: usize, e: &model::Evaluation) -> Option<Connection> {
    let q = [p.classes[6], p.classes[7], p.classes[11], p.classes[12]];
    let diagonal = if q[0] == p.ink_pair[h] { 0 } else { 1 };
    let c = [p.corner[0] as f64 - 0.5, p.corner[1] as f64 - 0.5];
    let belongs = |v: [f64; 2], branch: usize| {
        let dx = v[0] - c[0];
        let dy = v[1] - c[1];
        match (diagonal, branch) {
            (0, 0) => dx > 0. && dy < 0.,
            (0, 1) => dx < 0. && dy > 0.,
            (1, 0) => dx < 0. && dy < 0.,
            (1, 1) => dx > 0. && dy > 0.,
            _ => false,
        }
    };
    let t = e.projections_global;
    let ordered = if belongs(t[0], 0) && belongs(t[1], 1) {
        t
    } else if belongs(t[1], 0) && belongs(t[0], 1) {
        [t[1], t[0]]
    } else {
        return None;
    };
    Some(Connection {
        hypothesis: h as u8,
        diagonal,
        targets: ordered,
    })
}
fn proposals(a: &ContinuityAuthority) -> (Vec<assembler::Proposal>, Vec<usize>) {
    let mut ids = vec![];
    let ps = a
        .patches
        .iter()
        .enumerate()
        .filter_map(|(i, p)| {
            p.selected.as_ref().map(|s| {
                ids.push(i);
                assembler::Proposal {
                    corner: (p.corner[0], p.corner[1]),
                    chosen: if s.diagonal == 0 {
                        assembler::Diagonal::NWSE
                    } else {
                        assembler::Diagonal::NESW
                    },
                    targets: s.targets.map(|p| inkvec_core::Point::new(p[0], p[1])),
                    opaque_id: Some(format!("patch-{i}")),
                }
            })
        })
        .collect();
    (ps, ids)
}
fn protected(rs: &[[f64; 4]]) -> Vec<assembler::ProtectedRect> {
    rs.iter()
        .map(|r| assembler::ProtectedRect {
            x0: r[0] - 0.5,
            y0: r[1] - 0.5,
            x1: r[0] + r[2] - 0.5,
            y1: r[1] + r[3] - 0.5,
        })
        .collect()
}
fn calibrate(image: &Rgba, c: &[u16], corners: &[[usize; 2]], inks: usize) -> Vec<Calibration> {
    let (w, h) = (image.width, image.height);
    let mut forbidden = vec![false; w * h];
    for p in corners {
        for y in p[1].saturating_sub(3)..=(p[1] + 3).min(h - 1) {
            for x in p[0].saturating_sub(3)..=(p[0] + 3).min(w - 1) {
                forbidden[y * w + x] = true;
            }
        }
    }
    let mut state = (0..inks)
        .map(|ink| {
            (
                Calibration {
                    ink: ink as u16,
                    domain: None,
                    witnesses: vec![],
                    sample_count: 0,
                    scan_sha256: String::new(),
                    lo: [1.; 3],
                    hi: [0.; 3],
                },
                Sha256::new(),
            )
        })
        .collect::<Vec<_>>();
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            if forbidden[y * w + x] {
                continue;
            }
            let ink = c[y * w + x];
            if !(0..9).all(|i| c[(y + i / 3 - 1) * w + x + i % 3 - 1] == ink) {
                continue;
            }
            let pixels: [[u8; 4]; 9] =
                std::array::from_fn(|i| rgba(image, x + i % 3 - 1, y + i / 3 - 1));
            let (s, hash) = &mut state[usize::from(ink)];
            let witness = CalibrationWitness {
                center: [x, y],
                rgba: pixels,
            };
            if s.witnesses.is_empty() {
                s.witnesses = vec![witness.clone(); 6];
            }
            s.sample_count += 1;
            number(hash, x);
            number(hash, y);
            for p in pixels {
                hash.update(p);
            }
            // 合格样本是pure3x3中心本身；9像素只证明纯度/隔离，不扩成未合格边缘样本。
            for j in 0..3 {
                let lo = f64::from(pixels[4][j]) / 255.;
                let hi = lo;
                if lo < s.lo[j] {
                    s.lo[j] = lo;
                    s.witnesses[2 * j] = witness.clone();
                }
                if hi > s.hi[j] {
                    s.hi[j] = hi;
                    s.witnesses[2 * j + 1] = witness.clone();
                }
            }
        }
    }
    state
        .into_iter()
        .filter_map(|(mut c, h)| {
            c.scan_sha256 = format!("{:x}", h.finalize());
            (c.sample_count > 0).then_some(c)
        })
        .collect()
}
pub(crate) fn make_assembly(
    a: &ContinuityAuthority,
    labels: &[u16],
) -> Result<assembler::Assembly, String> {
    let (ps, _) = proposals(a);
    let assemble = if a.version == 1 {
        assembler::assemble
    } else {
        assembler::assemble_extended
    };
    assemble(
        labels,
        a.width,
        a.height,
        &a.face_to_ink,
        &ps,
        &protected(&a.protected_regions),
    )
}
pub(crate) fn prepare(
    bytes: &[u8],
    image: &Rgba,
    traced: &ColorTrace,
    options: &Options,
) -> Result<Option<Prepared>, String> {
    let (w, h) = (image.width, image.height);
    if w < 5
        || h < 5
        || w.checked_mul(h).is_none_or(|n| n > 8_000_000)
        || traced.map.edges.len() > 40_000
    {
        return Ok(None);
    }
    if traced.labels.len() != w * h
        || image.data.len() != w * h * 4
        || traced.face_color.len() != traced.map.n_labels
    {
        return Err("连续性输入维度/标签/通道数量不一致".into());
    }
    if image
        .data
        .iter()
        .enumerate()
        .any(|(i, v)| i % 4 == 3 && *v != 1.)
        || !traced.sigma_noise.is_finite()
        || traced.sigma_noise <= 0.
    {
        return Ok(None);
    }
    // 本合同只存原8bit RGBA；更高精度输入不静默量化为来源证书。
    if image
        .data
        .iter()
        .any(|v| f32::from((f64::from(*v) * 255.).round() as u8) / 255. != *v)
    {
        return Ok(None);
    }
    let c = classes(traced)?;
    let mut cracks = 2 * w + 2 * h;
    for y in 0..h {
        for x in 0..w {
            let k = y * w + x;
            if x + 1 < w && traced.labels[k] != traced.labels[k + 1] {
                cracks += 1;
            }
            if y + 1 < h && traced.labels[k] != traced.labels[k + w] {
                cracks += 1;
            }
        }
    }
    if cracks > 250_000 {
        return Ok(None);
    }
    let (corners, total_candidates) = candidate_set(&c, w, h, 512);
    if total_candidates > 512 {
        eprintln!(
            "局部连续性：合格窗口{total_candidates}个，本轮512个；其余保留原连接并记录未覆盖"
        );
    }
    if corners.is_empty() {
        return Ok(None);
    }
    let tau = (3. * traced.sigma_noise).max(0.025);
    let context = local_calibration::contexts(image, &c, &corners, traced.palette.rgb.len(), 2)?;
    let calibrations = context.calibrations;
    let mut patches = vec![];
    for (window, (corner, pair)) in corners.into_iter().enumerate() {
        let refs = context.patch_calibrations[window];
        let empty = |i| Hypothesis {
            foreground: pair[i],
            background: pair[1 - i],
            initial: None,
            solver: None,
            supported: false,
            certificate: "none".into(),
            reasons: vec![],
        };
        let mut p = PatchEvidence {
            corner,
            ink_pair: pair,
            rgba: std::array::from_fn(|i| {
                rgba(image, corner[0] + i % 5 - 2, corner[1] + i / 5 - 2)
            }),
            classes: std::array::from_fn(|i| {
                c[(corner[1] + i / 5 - 2) * w + corner[0] + i % 5 - 2]
            }),
            train: train(corner),
            calibrations: refs.unwrap_or([1024; 2]),
            hypotheses: [empty(0), empty(1)],
            selected: None,
            unknown: String::new(),
        };
        let Some([a, b]) = refs else {
            p.unknown = "原标签支持不足，无完整双材质局部域；未连接".into();
            for h in &mut p.hypotheses {
                h.reasons = vec!["NO_PURE_MATERIAL_DOMAIN".into()];
            }
            patches.push(p);
            continue;
        };
        let input = patch(&p);
        let boxes = [bbox(&calibrations[a]), bbox(&calibrations[b])];
        let fits = [
            model::fit(&input, &boxes[0], &boxes[1], traced.sigma_noise, tau),
            model::fit(&input, &boxes[1], &boxes[0], traced.sigma_noise, tau),
        ];
        let certs = [
            crate::material_feasibility::certify(
                &fits[0],
                &input,
                &boxes[0],
                &boxes[1],
                traced.sigma_noise,
                tau,
            )?,
            crate::material_feasibility::certify(
                &fits[1],
                &input,
                &boxes[1],
                &boxes[0],
                traced.sigma_noise,
                tau,
            )?,
        ];
        p.hypotheses =
            std::array::from_fn(|i| hypothesis(pair[i], pair[1 - i], &fits[i], certs[i].as_ref()));
        let valid = (0..2).filter(|i| certs[*i].is_some()).collect::<Vec<_>>();
        if valid.len() == 1 {
            p.selected = certs[valid[0]]
                .as_ref()
                .and_then(|e| targets(&p, valid[0], &e.evaluation));
        }
        if p.selected.is_none() {
            p.unknown = if valid.len() == 2 {
                "两条件假设同时可行，未连接"
            } else if valid.is_empty() {
                "两条件假设均未通过，未连接"
            } else {
                "投影未明确落在配对双臂，未连接"
            }
            .into();
        }
        patches.push(p);
    }
    if patches.iter().all(|p| p.selected.is_none()) {
        eprintln!("局部连续性：{}个条件窗口均未知，保留原组图", patches.len());
        return Ok(None);
    }
    let mut a = ContinuityAuthority {
        version: 2,
        condition: CONDITION_V2.into(),
        source_sha256: hash_bytes(bytes),
        width: w,
        height: h,
        palette: traced
            .palette
            .rgb
            .iter()
            .map(|p| p.map(f64::from))
            .collect(),
        face_to_ink: traced.face_color.iter().map(|v| *v as u16).collect(),
        labels_sha256: labels_hash(&traced.labels),
        sigma_noise: traced.sigma_noise,
        tau,
        protected_regions: options
            .protected_regions
            .iter()
            .map(|r| [r.x, r.y, r.width, r.height])
            .collect(),
        calibrations,
        patches,
        candidate_count: Some(total_candidates),
        old_face_to_new: vec![],
        new_face_to_ink: vec![],
        raw_graph_sha256: "0".repeat(64),
        final_source_sha256: "0".repeat(64),
        source_spans: vec![],
        anchors: vec![],
    };
    let assembly = make_assembly(&a, &traced.labels)?;
    if assembly.provenance.applied.is_empty() {
        return Ok(None);
    }
    let (_, ids) = proposals(&a);
    a.old_face_to_new = assembly.old_face_to_new.clone();
    a.new_face_to_ink = assembly.new_face_to_ink.clone();
    a.raw_graph_sha256 = source_hash(&raw_doc(&assembly.raw_map));
    a.anchors = assembly
        .provenance
        .anchors
        .iter()
        .map(|t| SourceAnchor {
            edge: t.edge,
            point_index: t.point_index,
            patch: ids[t.proposal],
            branch: t.branch as u8,
            target: [t.target.x + 0.5, t.target.y + 0.5],
        })
        .collect();
    eprintln!(
        "局部连续性：{}窗口，{}个条件连接；未知不重画",
        a.patches.len(),
        assembly.provenance.applied.len()
    );
    Ok(Some(Prepared {
        assembly,
        authority: a,
    }))
}

/// 由旧拆边算法的确定cuts推导谱系，未复制/改变其拟合行为。
pub(crate) fn split_expected(
    mut d: Document,
    cuts: &[Vec<usize>],
) -> Result<(Document, Vec<SourceSpan>), String> {
    let mut spans = vec![];
    if cuts.iter().all(Vec::is_empty) {
        for e in &mut d.edges {
            e.closed = e.source_points.first() == e.source_points.last();
            spans.push(SourceSpan {
                raw_edge: e.id,
                start: 0,
                end: e.source_points.len() - 1,
            });
        }
        return Ok((d, spans));
    }
    let mut node = d
        .edges
        .iter()
        .map(|e| e.start_node.max(e.end_node))
        .max()
        .unwrap_or(0)
        .checked_add(1)
        .ok_or("连续性node溢出")?;
    let mut edges = vec![];
    let mut remap = vec![];
    for e in &d.edges {
        let mut bounds = vec![0];
        bounds.extend_from_slice(&cuts[e.id]);
        bounds.push(e.source_points.len() - 1);
        let mut refs = vec![];
        let mut start = e.start_node;
        for p in bounds.windows(2) {
            if edges.len() >= 40_000 {
                return Err("连续性拆边预算".into());
            }
            let mut n = e.clone();
            n.id = edges.len();
            n.source_points = e.source_points[p[0]..=p[1]].to_vec();
            n.start_node = start;
            n.end_node = if p[1] + 1 == e.source_points.len() {
                e.end_node
            } else {
                let old = node;
                node = node.checked_add(1).ok_or("连续性node溢出")?;
                old
            };
            start = n.end_node;
            n.closed = n.source_points.first() == n.source_points.last();
            refs.push(n.id);
            spans.push(SourceSpan {
                raw_edge: e.id,
                start: p[0],
                end: p[1],
            });
            edges.push(n);
        }
        remap.push(refs);
    }
    d.edges = edges;
    for f in &mut d.faces {
        for r in &mut f.rings {
            let mut n = vec![];
            for x in r.iter() {
                if x.reverse {
                    n.extend(remap[x.edge].iter().rev().map(|i| Reference {
                        edge: *i,
                        reverse: true,
                    }));
                } else {
                    n.extend(remap[x.edge].iter().map(|i| Reference {
                        edge: *i,
                        reverse: false,
                    }));
                }
            }
            *r = n;
        }
    }
    Ok((d, spans))
}
fn mapped_anchors(raw: &[SourceAnchor], spans: &[SourceSpan]) -> Vec<SourceAnchor> {
    let mut result = vec![];
    for (edge, s) in spans.iter().enumerate() {
        for a in raw {
            if a.edge == s.raw_edge && a.point_index >= s.start && a.point_index <= s.end {
                let mut n = a.clone();
                n.edge = edge;
                n.point_index -= s.start;
                result.push(n);
            }
        }
    }
    result
}
pub(crate) fn bind_split(
    doc: &mut Document,
    original: &Document,
    cuts: &[Vec<usize>],
) -> Result<(), String> {
    let Some(a) = doc
        .flat_profile
        .as_mut()
        .and_then(|p| p.continuity_authority.as_mut())
    else {
        return Ok(());
    };
    if a.raw_graph_sha256 != source_hash(original) {
        return Err("连续性原组图指纹不一致".into());
    }
    let (_, spans) = split_expected(original.clone(), cuts)?;
    a.anchors = mapped_anchors(&a.anchors, &spans);
    a.source_spans = spans;
    Ok(())
}
pub(crate) fn seal_final_source(doc: &mut Document) {
    let hash = source_hash(doc);
    if let Some(a) = doc
        .flat_profile
        .as_mut()
        .and_then(|p| p.continuity_authority.as_mut())
    {
        a.final_source_sha256 = hash;
    }
}
pub(crate) fn validate_bound(doc: &Document, a: &ContinuityAuthority) -> Result<(), String> {
    if !a.finite()
        || a.width != doc.width
        || a.height != doc.height
        || a.source_spans.len() != doc.edges.len()
        || a.final_source_sha256 != source_hash(doc)
    {
        return Err("连续性来源版本/预算/最终图指纹不一致".into());
    }
    let key = |p: Point| {
        (
            if p.x == 0. { 0 } else { p.x.to_bits() },
            if p.y == 0. { 0 } else { p.y.to_bits() },
        )
    };
    let mut endpoints = BTreeMap::<usize, std::collections::BTreeSet<(u64, u64)>>::new();
    for t in &a.anchors {
        let edge = doc.edges.get(t.edge).ok_or("连续性目标边失效")?;
        let indices = anchor_indices(
            doc.flat_profile.as_ref(),
            t,
            &edge.source_points,
            edge.closed,
        )?;
        let ends = endpoints.entry(t.edge).or_insert_with(|| {
            let e = &doc.edges[t.edge];
            std::iter::once(key(e.fit.start))
                .chain(e.fit.segments.iter().map(|s| {
                    key(match *s {
                        crate::Segment::Line { to } | crate::Segment::Cubic { to, .. } => to,
                    })
                }))
                .collect()
        });
        for i in indices {
            if !ends.contains(&key(edge.source_points[i])) {
                return Err("连续性双边目标未被最终曲线精确通过".into());
            }
        }
    }
    Ok(())
}
pub(crate) fn verify_source(doc: &Document, bytes: &[u8]) -> Result<(), String> {
    let Some(a) = doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.continuity_authority.as_ref())
    else {
        if doc
            .flat_profile
            .as_ref()
            .is_some_and(|p| p.source_measurement.is_some() || p.version == 4)
        {
            return Err("新测量marker缺少原PNG连续性来源".into());
        }
        return Ok(());
    };
    validate_bound(doc, a)?;
    if a.source_sha256 != hash_bytes(bytes)
        || doc.source_hash.as_deref() != Some(a.source_sha256.as_str())
    {
        return Err("连续性原PNG不一致".into());
    }
    let image = inkvec_trace::decode_image(bytes).map_err(|e| e.to_string())?;
    if image.width != a.width
        || image.height != a.height
        || image.data.chunks_exact(4).any(|p| p[3] != 1.)
    {
        return Err("连续性原PNG尺寸/Alpha不一致".into());
    }
    let opts = ColorOptions {
        max_colors: doc.flat_profile.as_ref().unwrap().colors,
        min_region: 0,
        gradients: false,
        native_alpha: true,
        simplify_faint: false,
        absorb_blends: true,
        lossy_intake: inkvec_trace::lossy_container(bytes).unwrap_or(true),
        ..ColorOptions::default()
    };
    let alpha = image.data.chunks_exact(4).map(|p| p[3]).collect::<Vec<_>>();
    let traced = inkvec_trace::trace_color_full_with_alpha(&image, &opts, Some(&alpha));
    let c = classes(&traced)?;
    if labels_hash(&traced.labels) != a.labels_sha256
        || traced
            .face_color
            .iter()
            .map(|v| *v as u16)
            .collect::<Vec<_>>()
            != a.face_to_ink
        || traced
            .palette
            .rgb
            .iter()
            .map(|p| p.map(f64::from))
            .collect::<Vec<_>>()
            != a.palette
        || traced.sigma_noise != a.sigma_noise
    {
        return Err("连续性生产palette/label/sigma重验不一致".into());
    }
    let (windows, total) = candidate_set(
        &c,
        a.width,
        a.height,
        if a.version == 1 { 128 } else { 512 },
    );
    if windows
        != a.patches
            .iter()
            .map(|p| (p.corner, p.ink_pair))
            .collect::<Vec<_>>()
    {
        return Err("连续性完整有序候选窗口/校准排除集合不一致".into());
    }
    if a.version == 2 && a.candidate_count != Some(total) {
        return Err("连续性总候选/未覆盖计数不一致".into());
    }
    let context = local_calibration::contexts(&image, &c, &windows, a.palette.len(), a.version)?;
    if context.calibrations != a.calibrations {
        return Err("连续性全图隔离pure3x3范围/六极值见证/计数/扫描指纹不一致".into());
    }
    for (window, p) in a.patches.iter().enumerate() {
        if p.train != train(p.corner) {
            return Err("连续性训练留出mask变更".into());
        }
        for i in 0..25 {
            let x = p.corner[0] + i % 5 - 2;
            let y = p.corner[1] + i / 5 - 2;
            if rgba(&image, x, y) != p.rgba[i] || c[y * a.width + x] != p.classes[i] {
                return Err("连续性25原RGB/class不一致".into());
            }
        }
        let q = quadrants(&c, a.width, p.corner[0], p.corner[1]);
        if q[0] != q[3] || q[1] != q[2] || q[0] == q[1] {
            return Err("连续性原配对不成立".into());
        }
        let Some(refs) = context.patch_calibrations[window] else {
            if a.version != 2 || p.calibrations != [1024; 2] {
                return Err("连续性未知局部域来源不一致".into());
            }
            continue;
        };
        if p.calibrations != refs {
            return Err("连续性最小局部域校准关联不一致".into());
        }
        let input = patch(p);
        let boxes = p.calibrations.map(|i| bbox(&a.calibrations[i]));
        for i in 0..2 {
            if a.calibrations[p.calibrations[i]].ink != p.ink_pair[i] {
                return Err("连续性校准ink关联不一致".into());
            }
            let f = model::fit(&input, &boxes[i], &boxes[1 - i], a.sigma_noise, a.tau);
            let cert = crate::material_feasibility::certify(
                &f,
                &input,
                &boxes[i],
                &boxes[1 - i],
                a.sigma_noise,
                a.tau,
            )?;
            if hypothesis(p.ink_pair[i], p.ink_pair[1 - i], &f, cert.as_ref()) != p.hypotheses[i] {
                return Err("连续性条件模型来源重算不一致".into());
            }
            if let Some(s) = &p.selected {
                if usize::from(s.hypothesis) == i {
                    let e = model::evaluate(
                        &input,
                        &boxes[i],
                        &boxes[1 - i],
                        p.hypotheses[i].solver.as_ref().ok_or("缺少参数")?.params,
                        a.tau,
                    )
                    .map_err(str::to_string)?;
                    if targets(p, i, &e).as_ref() != Some(s) {
                        return Err("连续性实际双臂/原1px/参数目标不一致".into());
                    }
                }
            }
        }
        if let Some(s) = &p.selected {
            if p.hypotheses[1 - usize::from(s.hypothesis)].supported {
                return Err("连续性双可行假设冒称唯一".into());
            }
        }
    }
    let built = make_assembly(a, &traced.labels)?;
    if built.old_face_to_new != a.old_face_to_new
        || built.new_face_to_ink != a.new_face_to_ink
        || source_hash(&raw_doc(&built.raw_map)) != a.raw_graph_sha256
    {
        return Err("连续性连接组图重建不一致".into());
    }
    let raw = raw_doc(&built.raw_map);
    let cuts = crate::pixel_contacts::contact_points(&raw);
    let (mut expected, spans) = split_expected(raw, &cuts)?;
    if spans != a.source_spans {
        return Err("连续性原拆边谱系不一致".into());
    }
    let (_, ids) = proposals(a);
    let raw_anchors = built
        .provenance
        .anchors
        .iter()
        .map(|t| SourceAnchor {
            edge: t.edge,
            point_index: t.point_index,
            patch: ids[t.proposal],
            branch: t.branch as u8,
            target: [t.target.x + 0.5, t.target.y + 0.5],
        })
        .collect::<Vec<_>>();
    if mapped_anchors(&raw_anchors, &spans) != a.anchors {
        return Err("连续性目标谱系重建不一致".into());
    }
    let profile = doc.flat_profile.as_ref().unwrap();
    if let Some(marker) = &profile.source_measurement {
        marker.finite(doc.width, doc.height)?;
        if profile.version != 4
            || marker.protected_regions != a.protected_regions
            || !profile.source_repairs.is_empty()
        {
            return Err("受保护测量版本/保护快照或旧backoff来源不一致".into());
        }
        let replay = crate::guarded_source::replay(
            &built.raw_map,
            &image,
            &traced,
            &built.old_face_to_new,
            &built.new_face_to_ink,
            &built.provenance.anchors,
            opts.lossy_intake,
            marker,
        )?;
        if replay.pinned_samples != profile.pinned_samples
            || replay.max_pin_shift != profile.max_pin_shift
            || replay.pin_roundoff != profile.pin_roundoff
        {
            return Err("受保护测量固定helper接点记录重放不一致".into());
        }
        let (measured, measured_spans) = split_expected(raw_doc(&replay.map), &cuts)?;
        if measured_spans != spans {
            return Err("受保护测量重放改变原拆边谱系".into());
        }
        expected = measured;
    } else if profile.version == 4 {
        return Err("新测量来源版本缺少marker".into());
    }
    let mut before = doc.clone();
    before.flat_profile = None;
    for e in &mut before.edges {
        e.source_points =
            crate::corner_source::base_points(profile, e.id, &e.source_points).to_vec();
    }
    // 无新marker时仍严格重放v3 raw；新marker仅允许同一PNG固定recipe的真实测量。
    if source_hash(&before) != source_hash(&expected) {
        return Err("连续性最终source并非可重建原谱系（去除已独立证明尖角后）".into());
    }
    Ok(())
}

#[cfg(test)]
#[path = "continuity_tests.rs"]
mod tests;
