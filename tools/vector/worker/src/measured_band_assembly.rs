//! 私有未授来源草稿组装；不是marker4/PNG/画质证书。
use crate::{
    Fit, Point, Segment,
    document::{Document, Options, Reference, SharedEdge},
};
use measured_band_partition as kernel;
use measured_island_generator::measured_candidates::MeasuredCandidatesGenerated;
use serde::Serialize;
use sha2::{Digest, Sha256};
use source7_ridge::gaussian::{self, Work};
use std::{
    collections::BTreeSet,
    time::{Duration, Instant},
};
#[derive(Debug)]
pub enum AssemblyFatal {
    Parent(gaussian::Error),
    Deadline,
    Cancelled,
    RetainedCapacity,
    Input(&'static str),
    Invariant(&'static str),
    KernelUnclassified(String),
    KernelTyped(kernel::typed_outcome::Fatal),
    Fit(crate::measured_band_cap_fit::Error),
    Geometry(String),
    Json(String),
}
type R<T> = Result<T, AssemblyFatal>;
pub struct BorrowedAssemblyBudget<'a, W: Work> {
    parent: &'a mut W,
    pub deadline: Instant,
    pub cancel: Option<&'a dyn Fn() -> bool>,
    pub retained_bytes: u64,
    pub delta_used: u64,
    pub phase: &'static str,
}
impl<'a, W: Work> BorrowedAssemblyBudget<'a, W> {
    pub fn new(parent: &'a mut W, deadline: Instant, retained_bytes: u64) -> R<Self> {
        if retained_bytes > 256 * 1024 * 1024
            || deadline > Instant::now() + Duration::from_secs(600)
        {
            return Err(AssemblyFatal::Input("borrowed whole scope"));
        }
        Ok(Self {
            parent,
            deadline,
            cancel: None,
            retained_bytes,
            delta_used: 0,
            phase: "init",
        })
    }
    fn tick(&mut self, n: u64, phase: &'static str) -> R<()> {
        self.phase = phase;
        self.parent.charge(n).map_err(AssemblyFatal::Parent)?;
        self.delta_used = self
            .delta_used
            .checked_add(n)
            .ok_or(AssemblyFatal::RetainedCapacity)?;
        if Instant::now() >= self.deadline {
            return Err(AssemblyFatal::Deadline);
        }
        if self.cancel.is_some_and(|f| f()) {
            return Err(AssemblyFatal::Cancelled);
        }
        Ok(())
    }
    fn reserve(&mut self, n: u64) -> R<()> {
        self.tick(n, "reserve")?;
        let total = self
            .retained_bytes
            .checked_add(n)
            .ok_or(AssemblyFatal::RetainedCapacity)?;
        if total > 256 * 1024 * 1024 {
            return Err(AssemblyFatal::RetainedCapacity);
        }
        self.retained_bytes = total;
        Ok(())
    }
}
#[derive(Debug, Serialize, Clone, PartialEq)]
pub enum PairDecision {
    SharedWhite,
    Disjoint,
    Conflict,
    Unknown,
}
#[derive(Debug, Serialize)]
pub struct PairLedger {
    pub a: usize,
    pub b: usize,
    pub decision: PairDecision,
}
#[derive(Debug, Serialize)]
pub struct GroupLedger {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub geometry_refusal: Option<TypedGeometryRefusalEvidence>,
    pub members: Vec<usize>,
    pub refused: bool,
    pub reason: &'static str,
}
#[derive(Debug, Serialize)]
pub struct StageLedger {
    pub candidate: usize,
    pub parent_bytes_sha256: String,
    pub before_geometry_sha256: String,
    pub after_geometry_sha256: String,
    pub old_edge_to_new: Vec<Option<usize>>,
    pub old_face_to_new: Vec<usize>,
    pub new_edge: usize,
    pub current_new_edge: usize,
    pub new_node: u32,
    pub raw_band_to_source: Vec<usize>,
    pub reversed: bool,
    pub selected_tolerance: f64,
    pub source_profile_validated: bool,
}
pub struct UntrustedMeasuredDraft<'a> {
    draft: Document,
    pub evidence: &'a MeasuredCandidatesGenerated,
    pub groups: Vec<GroupLedger>,
    pub pairs: Vec<PairLedger>,
    pub stages: Vec<StageLedger>,
    pub original_edge_to_current: Vec<Option<usize>>,
    pub original_face_to_current: Vec<usize>,
    pub pending: Vec<&'static str>,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
}
impl UntrustedMeasuredDraft<'_> {
    pub(crate) fn untrusted_geometry(&self) -> &Document {
        &self.draft
    }
}
#[derive(Clone, Copy)]
struct Input<'a> {
    gold: usize,
    whites: &'a [usize],
    band: &'a [[f64; 2]],
    chain_len: usize,
}
struct CoreDraft {
    draft: Document,
    groups: Vec<GroupLedger>,
    pairs: Vec<PairLedger>,
    stages: Vec<StageLedger>,
    edge_map: Vec<Option<usize>>,
    face_map: Vec<usize>,
}
fn digest(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
fn bytes<T: Serialize>(v: &T) -> R<Vec<u8>> {
    serde_json::to_vec(v).map_err(|e| AssemblyFatal::Json(e.to_string()))
}
fn same<T: Serialize>(a: &T, b: &T) -> R<bool> {
    Ok(bytes(a)? == bytes(b)?)
}
fn geometric<W: Work, T>(
    budget: &mut BorrowedAssemblyBudget<W>,
    f: impl FnOnce(&mut kernel::Work<'_>) -> Result<T, String>,
) -> R<T> {
    let mut captured = None;
    let deadline = budget.deadline;
    let cancel = budget.cancel;
    let check = || Instant::now() >= deadline || cancel.is_some_and(|f| f());
    let mut hook = |n: usize| match budget.tick(n as u64, "geometry") {
        Ok(()) => Ok(()),
        Err(e) => {
            captured = Some(e);
            Err("assembly shared parent refused".into())
        }
    };
    let mut w = kernel::Work::default();
    w.parent = Some(&mut hook);
    w.cancel = Some(&check);
    let out = f(&mut w);
    drop(w);
    drop(hook);
    if let Some(e) = captured {
        return Err(e);
    }
    out.map_err(AssemblyFatal::KernelUnclassified)
}
fn root(p: &mut [usize], mut i: usize) -> usize {
    while p[i] != i {
        i = p[i]
    }
    i
}
fn ownership<W: Work>(
    inputs: &[Input<'_>],
    b: &mut BorrowedAssemblyBudget<W>,
) -> R<(Vec<GroupLedger>, Vec<PairLedger>)> {
    let mut parents = (0..inputs.len()).collect::<Vec<_>>();
    let mut pairs = Vec::new();
    for i in 0..inputs.len() {
        for j in i + 1..inputs.len() {
            b.tick(1, "ownership")?;
            let decision = if inputs[i]
                .whites
                .iter()
                .any(|x| inputs[j].whites.contains(x))
            {
                PairDecision::SharedWhite
            } else {
                match geometric(b, |w| {
                    kernel::classify_measured_band_pair(inputs[i].band, inputs[j].band, w)
                })? {
                    kernel::MeasuredBandPairRelation::Disjoint => PairDecision::Disjoint,
                    kernel::MeasuredBandPairRelation::Conflict => PairDecision::Conflict,
                    kernel::MeasuredBandPairRelation::Unknown => PairDecision::Unknown,
                }
            };
            if decision != PairDecision::Disjoint {
                let (a, z) = (root(&mut parents, i), root(&mut parents, j));
                parents[z] = a;
            }
            pairs.push(PairLedger {
                a: i,
                b: j,
                decision,
            });
        }
    }
    let mut groups = Vec::<GroupLedger>::new();
    for i in 0..inputs.len() {
        let r = root(&mut parents, i);
        if let Some(g) = groups
            .iter_mut()
            .find(|g| root(&mut parents, g.members[0]) == r)
        {
            g.members.push(i)
        } else {
            groups.push(GroupLedger {
                geometry_refusal: None,
                members: vec![i],
                refused: false,
                reason: "independent",
            });
        }
    }
    for g in &mut groups {
        g.refused = g.members.len() > 1;
        if g.refused {
            g.reason = "atomic shared-island/conflict/unknown component";
        }
    }
    Ok((groups, pairs))
}
fn map_band(
    raw: &[[f64; 2]],
    source: &[Point],
    count: usize,
) -> R<(
    crate::measured_band_cap_fit::SideEndpoints,
    Vec<usize>,
    bool,
)> {
    let n = raw.len();
    if count < 2 || n != 2 * count || source.len() != n + 1 {
        return Err(AssemblyFatal::Input("complete band mapping count"));
    }
    let q = |p: [f64; 2]| Point {
        x: (p[0] * 1048576.).round() / 1048576.,
        y: (p[1] * 1048576.).round() / 1048576.,
    };
    let key = |p: Point| (p.x.to_bits(), p.y.to_bits());
    if key(source[0]) != key(source[n]) {
        return Err(AssemblyFatal::Invariant("new band closure"));
    }
    let keys = raw.iter().copied().map(|p| key(q(p))).collect::<Vec<_>>();
    if keys.iter().copied().collect::<BTreeSet<_>>().len() != n {
        return Err(AssemblyFatal::Input("quantized band duplicate vertices"));
    }
    for reverse in [false, true] {
        for offset in 0..n {
            let m = (0..n)
                .map(|i| {
                    if reverse {
                        (offset + n - i) % n
                    } else {
                        (offset + i) % n
                    }
                })
                .collect::<Vec<_>>();
            if (0..n).all(|i| keys[i] == key(source[m[i]])) {
                let s = if !reverse {
                    crate::measured_band_cap_fit::SideEndpoints {
                        first: [m[0], m[count - 1]],
                        second: [m[count], m[n - 1]],
                    }
                } else {
                    crate::measured_band_cap_fit::SideEndpoints {
                        first: [m[n - 1], m[count]],
                        second: [m[count - 1], m[0]],
                    }
                };
                return Ok((s, m, reverse));
            }
        }
    }
    Err(AssemblyFatal::Invariant(
        "complete rotation/reversal Q mapping not proven",
    ))
}
fn kernel_view(current: &Document) -> R<Document> {
    let mut view = current.clone();
    view.flat_profile = None;
    view.generation = 0;
    view.fallback_edges.clear();
    for e in &mut view.edges {
        e.fit = crate::preserve_polyline(&e.source_points, e.fit.tolerance)
            .map_err(AssemblyFatal::Geometry)?;
    }
    Ok(view)
}
fn verify_maps(
    previous: &Document,
    next: &mut Document,
    p: &kernel::Proposal,
    selected: &[usize],
    gold: usize,
) -> R<usize> {
    if p.old_face_to_new.iter().any(|&id| id >= next.faces.len()) {
        return Err(AssemblyFatal::Invariant("face map range"));
    }
    if p.old_edge_to_new.len() != previous.edges.len()
        || p.old_face_to_new.len() != previous.faces.len()
    {
        return Err(AssemblyFatal::Invariant("map lengths"));
    }
    let retired = p.retired_edges.iter().copied().collect::<BTreeSet<_>>();
    if retired.len() != p.retired_edges.len() {
        return Err(AssemblyFatal::Invariant("retired duplicates"));
    }
    let mut used = BTreeSet::new();
    for (old, m) in p.old_edge_to_new.iter().enumerate() {
        match m {
            Some(id) => {
                if *id >= next.edges.len() || !used.insert(*id) || retired.contains(&old) {
                    return Err(AssemblyFatal::Invariant("map range/injection"));
                }
                let a = &previous.edges[old];
                let e = &mut next.edges[*id];
                e.fit = a.fit.clone();
                let mut expected = a.clone();
                expected.id = *id;
                expected.left = a.left.map(|x| p.old_face_to_new[x]);
                expected.right = a.right.map(|x| p.old_face_to_new[x]);
                if !same(&expected, e)? {
                    return Err(AssemblyFatal::Invariant("non-target full edge changed"));
                }
            }
            None => {
                if !retired.contains(&old) {
                    return Err(AssemblyFatal::Invariant("unexpected edge retired"));
                }
            }
        }
    }
    for (id, f) in previous.faces.iter().enumerate() {
        let mapped = *p
            .old_face_to_new
            .get(id)
            .ok_or(AssemblyFatal::Invariant("face map"))?;
        let out = next
            .faces
            .get(mapped)
            .ok_or(AssemblyFatal::Invariant("face map range"))?;
        if selected.contains(&id) || id == gold {
            if f.fill != out.fill || f.opacity.to_bits() != out.opacity.to_bits() {
                return Err(AssemblyFatal::Invariant("target style changed"));
            }
            continue;
        }
        let mut expected = f.clone();
        expected.id = mapped;
        for ring in &mut expected.rings {
            for r in ring {
                r.edge = p.old_edge_to_new[r.edge]
                    .ok_or(AssemblyFatal::Invariant("non-target hole retired"))?
            }
        }
        if !same(&expected, out)? {
            return Err(AssemblyFatal::Invariant("non-target face/hole changed"));
        }
    }
    let ge = &previous.faces[gold];
    let ng = &next.faces[p.old_face_to_new[gold]];
    let mut remaining = Vec::new();
    for ring in &ge.rings {
        if ring.iter().all(|r| retired.contains(&r.edge)) {
            continue;
        }
        let mut rr = ring.clone();
        for r in &mut rr {
            r.edge = p.old_edge_to_new[r.edge]
                .ok_or(AssemblyFatal::Invariant("partial Gold hole retired"))?
        }
        remaining.push(rr);
    }
    if ng.rings.len() != remaining.len() + 1
        || !same(&remaining, &ng.rings[..remaining.len()].to_vec())?
    {
        return Err(AssemblyFatal::Invariant(
            "Gold outer/non-target holes changed",
        ));
    }
    let id = p.lineage["newEdge"]
        .as_u64()
        .and_then(|x| usize::try_from(x).ok())
        .ok_or(AssemblyFatal::Invariant("new edge lineage"))?;
    if id >= next.edges.len() || used.contains(&id) || next.edges.len() != used.len() + 1 {
        return Err(AssemblyFatal::Invariant("fresh edge count"));
    }
    Ok(id)
}
fn document_cost<W: Work>(d: &Document, b: &mut BorrowedAssemblyBudget<W>) -> R<u64> {
    if d.edges.len() > 40_000 || d.faces.len() > 20_000 {
        return Err(AssemblyFatal::Input("document count"));
    }
    let mut c = 8192u64;
    for e in &d.edges {
        b.tick(1, "header")?;
        c = c
            .checked_add(
                512 + e.source_points.len() as u64 * 128 + e.fit.segments.len() as u64 * 256,
            )
            .ok_or(AssemblyFatal::RetainedCapacity)?;
    }
    for f in &d.faces {
        for r in &f.rings {
            b.tick(1, "header")?;
            c = c
                .checked_add(256 + r.len() as u64 * 128)
                .ok_or(AssemblyFatal::RetainedCapacity)?;
        }
    }
    Ok(c)
}
fn new_graph(previous: &Document, p: &kernel::Proposal, options: &Options) -> R<Document> {
    if p.graph["width"].as_u64() != Some(previous.width as u64)
        || p.graph["height"].as_u64() != Some(previous.height as u64)
    {
        return Err(AssemblyFatal::Invariant("graph frame"));
    }
    let mut v = serde_json::to_value(previous).map_err(|e| AssemblyFatal::Json(e.to_string()))?;
    v["edges"] = p.graph["edges"].clone();
    v["faces"] = p.graph["faces"].clone();
    for e in v["edges"]
        .as_array_mut()
        .ok_or(AssemblyFatal::Invariant("graph edges"))?
    {
        if e["fit"].is_null() {
            let points: Vec<Point> = serde_json::from_value(e["sourcePoints"].clone())
                .map_err(|e| AssemblyFatal::Json(e.to_string()))?;
            let fit = crate::preserve_polyline(&points, options.tolerance)
                .map_err(AssemblyFatal::Geometry)?;
            e["fit"] = serde_json::to_value(fit).map_err(|e| AssemblyFatal::Json(e.to_string()))?;
        }
        e.as_object_mut()
            .ok_or(AssemblyFatal::Invariant("graph edge object"))?
            .remove("fitStatus");
    }
    v["fallbackEdges"] = serde_json::json!(
        previous
            .fallback_edges
            .iter()
            .filter_map(|&i| p.old_edge_to_new.get(i).copied().flatten())
            .collect::<Vec<_>>()
    );
    serde_json::from_value(v).map_err(|e| AssemblyFatal::Json(e.to_string()))
}
fn fit_new<W: Work>(
    baseline: &Document,
    new_edge: usize,
    sides: crate::measured_band_cap_fit::SideEndpoints,
    b: &mut BorrowedAssemblyBudget<W>,
) -> R<Option<(Document, f64)>> {
    let mut captured = None;
    let deadline = b.deadline.min(Instant::now() + Duration::from_secs(90));
    let cancel = b.cancel;
    let mut hook = |n: usize| match b.tick(n as u64, "cap_fit") {
        Ok(()) => Ok(()),
        Err(e) => {
            captured = Some(e);
            Err("assembly parent refused".into())
        }
    };
    let mut cw = crate::measured_band_cap_fit::Work {
        parent: Some(&mut hook),
        deadline,
        cancel,
        ..Default::default()
    };
    let out = crate::measured_band_cap_fit::fit_cap_preserving(
        &baseline.edges[new_edge].source_points,
        sides,
        &[],
        &mut cw,
    );
    drop(cw);
    drop(hook);
    if let Some(e) = captured {
        return Err(e);
    }
    let out = out.map_err(AssemblyFatal::Fit)?;
    for c in out.candidates {
        b.tick(1, "fit_candidate")?;
        let mut trial = baseline.clone();
        let tol = c.fit.tolerance;
        trial.edges[new_edge].fit = c.fit;
        b.tick(8_000_000, "area_precharge")?;
        let aa = crate::ring_area_rollback::ring_assessments(baseline, &trial)
            .map_err(AssemblyFatal::Geometry)?;
        if aa.iter().any(|a| !a.passes) {
            continue;
        }
        b.tick(32_000_000, "topology_precharge")?;
        match crate::topology::validate_with_curve_proof(&trial) {
            Ok(()) => return Ok(Some((trial, tol))),
            Err(e) => match e.layer {
                crate::topology::TopologyLayer::Budget
                | crate::topology::TopologyLayer::Structure => {
                    return Err(AssemblyFatal::Geometry(e.message));
                }
                _ => continue,
            },
        }
    }
    Ok(None)
}
fn assemble_core_mode<W: Work>(
    parent: &Document,
    inputs: &[Input<'_>],
    options: &Options,
    b: &mut BorrowedAssemblyBudget<W>,
    typed: bool,
) -> R<CoreDraft> {
    b.tick(1, "preflight")?;
    if inputs.len() > 1024
        || !options.tolerance.is_finite()
        || !(0.05..=2.).contains(&options.tolerance)
        || options.protected_regions.len() > 256
    {
        return Err(AssemblyFatal::Input("assembly header/options"));
    }
    for r in &options.protected_regions {
        if [r.x, r.y, r.width, r.height]
            .iter()
            .any(|v| !v.is_finite() || (*v == 0. && v.is_sign_negative()))
            || r.x < 0.
            || r.y < 0.
            || r.width <= 0.
            || r.height <= 0.
            || r.x + r.width > parent.width as f64
            || r.y + r.height > parent.height as f64
        {
            return Err(AssemblyFatal::Input("protected region"));
        }
    }
    let cost = document_cost(parent, b)?;
    let ledger = (inputs.len() as u64)
        .checked_mul((parent.edges.len() + parent.faces.len()) as u64 * 32 + 32_768)
        .and_then(|x| x.checked_add((inputs.len() as u64).pow(2) * 64))
        .ok_or(AssemblyFatal::RetainedCapacity)?;
    let transient = cost
        .checked_mul(6)
        .and_then(|x| x.checked_add(4 * 1024 * 1024))
        .ok_or(AssemblyFatal::RetainedCapacity)?;
    b.reserve(
        cost.checked_add(ledger)
            .and_then(|x| x.checked_add(transient))
            .ok_or(AssemblyFatal::RetainedCapacity)?,
    )?;
    for i in inputs {
        b.tick(1, "input_candidate")?;
        if typed && (i.chain_len > 256 || i.chain_len.checked_mul(2) != Some(i.band.len())) {
            return Err(AssemblyFatal::Input("complete candidate roles/band"));
        }
        if i.gold >= parent.faces.len()
            || i.whites.is_empty()
            || i.whites.len() > 32
            || i.whites
                .iter()
                .any(|&x| x >= parent.faces.len() || x == i.gold)
            || i.whites.iter().copied().collect::<BTreeSet<_>>().len() != i.whites.len()
            || i.chain_len < 2
            || i.band.len() != i.chain_len * 2
            || i.band.len() > 512
            || i.band
                .iter()
                .flatten()
                .any(|x| !x.is_finite() || (*x == 0. && x.is_sign_negative()) || x.abs() > 65552.)
        {
            return Err(AssemblyFatal::Input("complete candidate roles/band"));
        }
    }
    if typed {
        // 所有候选必须先过B8同一完整Fatal预检；ownership拒绝不能隐藏非法输入。
        // 临时view/bytes/Value复用已预付的transient范围，离开本块即释放。
        let data = bytes(parent)?;
        b.tick(data.len() as u64, "typed_preflight_bytes")?;
        let frozen = geometric_typed(b, |w| {
            kernel::FrozenParentDoc::parse(&data, w).map_err(|message| {
                kernel::typed_outcome::Fatal {
                    kind: kernel::typed_outcome::FatalKind::Unclassified,
                    message,
                }
            })
        })?;
        let protected = options
            .protected_regions
            .iter()
            .map(|r| kernel::Rect {
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
            })
            .collect::<Vec<_>>();
        for input in inputs {
            geometric_typed(b, |w| {
                kernel::typed_outcome::preflight_measured_replacement32_separated(
                    &frozen,
                    input.gold,
                    input.whites,
                    input.band,
                    &protected,
                    w,
                )
            })?;
        }
    }
    let _scope =
        crate::optional_budget::Scope::new(b.deadline.saturating_duration_since(Instant::now()));
    let (mut groups, pairs) = ownership(inputs, b)?;
    let mut current = parent.clone();
    let mut edge_map = (0..parent.edges.len()).map(Some).collect::<Vec<_>>();
    let mut face_map = (0..parent.faces.len()).collect::<Vec<_>>();
    let mut high = parent
        .edges
        .iter()
        .flat_map(|e| [e.start_node, e.end_node])
        .max()
        .unwrap_or(0);
    let mut stages = Vec::new();
    let mut order = (0..groups.len())
        .filter(|&g| !groups[g].refused)
        .collect::<Vec<_>>();
    order.sort_by_key(|&g| {
        let i = groups[g].members[0];
        (inputs[i].gold, inputs[i].whites.to_vec(), i)
    });
    for gi in order {
        b.tick(1, "group")?;
        let ci = groups[gi].members[0];
        let input = inputs[ci];
        let node = high
            .checked_add(1)
            .ok_or(AssemblyFatal::Invariant("node high-water overflow"))?;
        let whites = input
            .whites
            .iter()
            .map(|&x| face_map[x])
            .collect::<Vec<_>>();
        let gold = face_map[input.gold];
        let view = kernel_view(&current)?;
        let parent_bytes = bytes(&view)?;
        b.tick(parent_bytes.len() as u64, "stage_hash")?;
        let hash = digest(&parent_bytes);
        let protected = options
            .protected_regions
            .iter()
            .map(|r| kernel::Rect {
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
            })
            .collect::<Vec<_>>();
        let proposal = if typed {
            match geometric_typed(b, |w| {
                let frozen =
                    kernel::FrozenParentDoc::parse(&parent_bytes, w).map_err(|message| {
                        kernel::typed_outcome::Fatal {
                            kind: kernel::typed_outcome::FatalKind::Unclassified,
                            message,
                        }
                    })?;
                kernel::typed_outcome::propose_measured_replacement32_separated_typed(
                    &frozen, gold, &whites, input.band, &protected, w,
                )
            })? {
                kernel::typed_outcome::MeasuredOutcome::Proposed(p) => p,
                kernel::typed_outcome::MeasuredOutcome::GeometryRefused(refusal) => {
                    // 枚举决定跳过；字符串仅保留证据，绝不从文字猜测错误种类。
                    let kind = format!("{:?}", refusal.kind);
                    b.reserve(
                        (kind.len() as u64)
                            .checked_add(refusal.message.len() as u64)
                            .and_then(|n| n.checked_add(256))
                            .ok_or(AssemblyFatal::RetainedCapacity)?,
                    )?;
                    groups[gi].refused = true;
                    groups[gi].reason = "typed kernel geometry refusal";
                    groups[gi].geometry_refusal = Some(TypedGeometryRefusalEvidence {
                        kind,
                        message: refusal.message,
                        kernel_recipe: kernel::typed_outcome::RECIPE,
                    });
                    b.tick(1, "typed_refusal_commit")?;
                    continue;
                }
            }
        } else {
            geometric(b, |w| {
                let frozen = kernel::FrozenParentDoc::parse(&parent_bytes, w)?;
                kernel::propose_measured_replacement32_separated(
                    &frozen, gold, &whites, input.band, &protected, w,
                )
            })?
        };
        if !proposal.untrusted || proposal.source_approved || proposal.parent_sha256 != hash {
            return Err(AssemblyFatal::Invariant("kernel source/parent identity"));
        }
        let mut next = new_graph(&current, &proposal, options)?;
        if proposal
            .old_face_to_new
            .iter()
            .any(|&x| x >= next.faces.len())
        {
            return Err(AssemblyFatal::Invariant("face map range"));
        }
        let fresh = verify_maps(&current, &mut next, &proposal, &whites, gold)?;
        if next.edges[fresh].start_node != node || next.edges[fresh].end_node != node {
            return Err(AssemblyFatal::Invariant("new node high-water collision"));
        }
        let (sides, mapping, reversed) = map_band(
            input.band,
            &next.edges[fresh].source_points,
            input.chain_len,
        )?;
        b.tick(16_000_000, "source_geometry_precharge")?;
        match crate::topology::source_problem(&next) {
            Ok(()) => {}
            Err(e) => match e.layer {
                crate::topology::TopologyLayer::Budget
                | crate::topology::TopologyLayer::Structure => {
                    return Err(AssemblyFatal::Geometry(e.message));
                }
                _ => {
                    groups[gi].refused = true;
                    groups[gi].reason = "new source geometry unknown/refused";
                    continue;
                }
            },
        }
        let Some((next, tolerance)) = fit_new(&next, fresh, sides, b)? else {
            groups[gi].refused = true;
            groups[gi].reason = "all mature fit area/topology candidates refused";
            continue;
        };
        let before =
            crate::band_source::hash_source(&current, false).map_err(AssemblyFatal::Geometry)?;
        let after =
            crate::band_source::hash_source(&next, false).map_err(AssemblyFatal::Geometry)?;
        for m in &mut edge_map {
            if let Some(i) = *m {
                *m = proposal.old_edge_to_new[i];
            }
        }
        for m in &mut face_map {
            *m = proposal.old_face_to_new[*m];
        }
        for stage in &mut stages {
            let _: &mut StageLedger = stage;
            stage.current_new_edge = proposal.old_edge_to_new[stage.current_new_edge]
                .ok_or(AssemblyFatal::Invariant("earlier new edge retired"))?;
        }
        stages.push(StageLedger {
            candidate: ci,
            parent_bytes_sha256: hash,
            before_geometry_sha256: before,
            after_geometry_sha256: after,
            old_edge_to_new: proposal.old_edge_to_new,
            old_face_to_new: proposal.old_face_to_new,
            new_edge: fresh,
            current_new_edge: fresh,
            new_node: node,
            raw_band_to_source: mapping,
            reversed,
            selected_tolerance: tolerance,
            source_profile_validated: false,
        });
        high = node;
        current = next;
    }
    b.tick(1, "release_transient")?;
    b.retained_bytes = b
        .retained_bytes
        .checked_sub(transient)
        .ok_or(AssemblyFatal::Invariant("retained accounting"))?;
    b.tick(1, "commit")?;
    Ok(CoreDraft {
        draft: current,
        groups,
        pairs,
        stages,
        edge_map,
        face_map,
    })
}
fn assemble_mode<'a, W: Work>(
    parent: &Document,
    generated: &'a MeasuredCandidatesGenerated,
    options: &Options,
    budget: &mut BorrowedAssemblyBudget<W>,
    typed: bool,
) -> R<UntrustedMeasuredDraft<'a>> {
    budget.tick(1, "a8_binding")?;
    let base = &generated.calibrated.generated;
    if generated.calibrated.source_approved
        || generated.calibrated.physical_width_approved
        || generated.calibrated.design_endpoints_approved
        || generated.calibrated.quality_accepted
        || base.source_approved
        || base.physical_width_approved
        || base.quality_accepted
        || base.protect_details != options.protect_details
        || generated.source_approved
        || generated.physical_width_approved
        || generated.design_endpoints_approved
        || generated.quality_accepted
        || !base.proposals.is_empty()
        || digest(&bytes(parent)?) != base.parent_bytes_sha256
    {
        return Err(AssemblyFatal::Input("A8 original parent/source binding"));
    }
    let retained = generated
        .calibrated
        .measurement_bytes
        .checked_add(generated.calibrated.native_observations.estimated_bytes)
        .and_then(|x| x.checked_add(generated.candidate_estimated_bytes))
        .ok_or(AssemblyFatal::RetainedCapacity)?;
    if budget.retained_bytes < retained {
        return Err(AssemblyFatal::Input(
            "A8 retained bytes not in common ledger",
        ));
    }
    let mut inputs = Vec::with_capacity(generated.candidates.len());
    for c in &generated.candidates {
        budget.tick(1, "a8_candidate")?;
        let p = &c.band_proposal;
        if c.source_approved
            || c.physical_width_approved
            || c.design_endpoints_approved
            || c.quality_accepted
            || p.band_raw.point_ids.len() != p.chain_raw_ids.len()
            || p.band_raw.float_polygon.len() != p.band_svg.len()
            || p.band_raw
                .float_polygon
                .iter()
                .zip(&p.band_svg)
                .any(|(a, z)| {
                    (a[0] + 0.5).to_bits() != z[0].to_bits()
                        || (a[1] + 0.5).to_bits() != z[1].to_bits()
                })
        {
            return Err(AssemblyFatal::Input("complete A8 band identity"));
        }
        inputs.push(Input {
            gold: p.parent_face,
            whites: &p.white_faces,
            band: &p.band_svg,
            chain_len: p.chain_raw_ids.len(),
        });
    }
    let out = assemble_core_mode(parent, &inputs, options, budget, typed)?;
    Ok(UntrustedMeasuredDraft {
        draft: out.draft,
        evidence: generated,
        groups: out.groups,
        pairs: out.pairs,
        stages: out.stages,
        original_edge_to_current: out.edge_map,
        original_face_to_current: out.face_map,
        pending: vec![
            "new marker4 provenance not sealed; retained original profile is stale on this private draft",
            "full original PNG replay pending",
            "full changed-support RGB/contour/keypoint forward pending",
            "continuous width and endpoint interior stations retain their Unknowns",
            "physical/design/quality unapproved",
        ],
        source_approved: false,
        physical_width_approved: false,
        design_endpoints_approved: false,
        quality_accepted: false,
    })
}

#[cfg(test)]
#[path = "measured_band_assembly_tests.rs"]
mod tests;

pub const TYPED_ASSEMBLY_RECIPE: &str = "untrusted-measured-atomic-typed-refusal-v1-research";
#[derive(Debug, Serialize)]
pub struct TypedGeometryRefusalEvidence {
    pub kind: String,
    pub message: String,
    pub kernel_recipe: &'static str,
}
pub struct TypedUntrustedMeasuredDraft<'a> {
    pub recipe: &'static str,
    pub draft: UntrustedMeasuredDraft<'a>,
}
pub fn assemble<'a, W: Work>(
    parent: &Document,
    generated: &'a MeasuredCandidatesGenerated,
    options: &Options,
    budget: &mut BorrowedAssemblyBudget<W>,
) -> R<UntrustedMeasuredDraft<'a>> {
    assemble_mode(parent, generated, options, budget, false)
}
pub fn assemble_typed<'a, W: Work>(
    parent: &Document,
    generated: &'a MeasuredCandidatesGenerated,
    options: &Options,
    budget: &mut BorrowedAssemblyBudget<W>,
) -> R<TypedUntrustedMeasuredDraft<'a>> {
    let draft = assemble_mode(parent, generated, options, budget, true)?;
    Ok(TypedUntrustedMeasuredDraft {
        recipe: TYPED_ASSEMBLY_RECIPE,
        draft,
    })
}
fn assemble_core<W: Work>(
    parent: &Document,
    inputs: &[Input<'_>],
    options: &Options,
    b: &mut BorrowedAssemblyBudget<W>,
) -> R<CoreDraft> {
    assemble_core_mode(parent, inputs, options, b, false)
}
fn assemble_core_typed<W: Work>(
    parent: &Document,
    inputs: &[Input<'_>],
    options: &Options,
    b: &mut BorrowedAssemblyBudget<W>,
) -> R<CoreDraft> {
    assemble_core_mode(parent, inputs, options, b, true)
}
fn geometric_typed<W: Work, T>(
    budget: &mut BorrowedAssemblyBudget<W>,
    f: impl FnOnce(&mut kernel::Work<'_>) -> Result<T, kernel::typed_outcome::Fatal>,
) -> R<T> {
    let mut captured = None;
    let deadline = budget.deadline;
    let cancel = budget.cancel;
    let check = || Instant::now() >= deadline || cancel.is_some_and(|f| f());
    let mut hook = |n: usize| match budget.tick(n as u64, "typed_geometry") {
        Ok(()) => Ok(()),
        Err(e) => {
            captured = Some(e);
            Err("assembly shared parent refused".into())
        }
    };
    let mut w = kernel::Work::default();
    w.parent = Some(&mut hook);
    w.cancel = Some(&check);
    let out = f(&mut w);
    drop(w);
    drop(hook);
    if let Some(e) = captured {
        return Err(e);
    }
    out.map_err(AssemblyFatal::KernelTyped)
}
