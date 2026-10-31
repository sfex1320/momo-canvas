//! 完整已供原生图的组合路径分解研究；不创建连接，不授来源／设计／画质资格。
use serde::Serialize;
use sha2::{Digest, Sha256};
use source7_ridge::{Batch, gaussian::Work};
use std::{
    fmt::{self, Write},
    time::Instant,
};
pub const RECIPE: &str = "complete-supplied-native-graph-canonical-trails-v1";
pub const MAX_RECIPE_BYTES: u64 = 32 * 1024 * 1024;
pub const COMMON_BYTES: u64 = 256 * 1024 * 1024;
#[derive(Debug)]
pub enum Fatal {
    Input(&'static str),
    Parent(source7_ridge::gaussian::Error),
    Budget,
    Cancelled,
    Deadline,
    Capacity,
    Invariant(&'static str),
}
type R<T> = Result<T, Fatal>;
pub struct Budget<'a, W: Work> {
    pub parent: &'a mut W,
    pub deadline: Instant,
    pub cancel: Option<&'a dyn Fn() -> bool>,
    pub retained_baseline: u64,
    pub used: u64,
}
impl<W: Work> Budget<'_, W> {
    fn tick(&mut self, n: u64) -> R<()> {
        self.parent.charge(n).map_err(Fatal::Parent)?;
        self.used = self.used.checked_add(n).ok_or(Fatal::Budget)?;
        if self.used > 8_192_000_000 {
            return Err(Fatal::Budget);
        }
        if Instant::now() >= self.deadline {
            return Err(Fatal::Deadline);
        }
        if self.cancel.is_some_and(|c| c()) {
            return Err(Fatal::Cancelled);
        }
        Ok(())
    }
    fn reserve(&mut self, n: u64) -> R<()> {
        self.tick(n)?;
        if n > MAX_RECIPE_BYTES
            || self
                .retained_baseline
                .checked_add(n)
                .is_none_or(|v| v > COMMON_BYTES)
        {
            return Err(Fatal::Capacity);
        }
        Ok(())
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum TrailKind {
    OpenAnchorToAnchor,
    ClosedAtAnchor,
    PureDegree2Cycle,
}
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Trail {
    pub component: usize,
    pub kind: TrailKind,
    pub raw_ids: Vec<usize>,
    pub guide_keys: Vec<[usize; 2]>,
}
#[derive(Debug, Serialize)]
pub struct Component {
    pub raw_ids: Vec<usize>,
    pub guide_keys: Vec<[usize; 2]>,
    pub trail_ids: Vec<usize>,
    pub cycle_rank: usize,
}
#[derive(Debug, Serialize)]
pub struct GuideOwner {
    pub original_guide_index: usize,
    pub original_endpoints: [usize; 2],
    pub key: [usize; 2],
    pub component: usize,
    pub trail: usize,
    pub position: usize,
    pub forward: bool,
    pub native_window_witnesses: Vec<[usize; 2]>,
}
#[derive(Debug, Serialize)]
pub struct Junction {
    pub raw_id: usize,
    pub degree: usize,
    pub incident_guides: Vec<[usize; 2]>,
    pub trail_ports: Vec<[usize; 2]>,
    pub semantic_junction_approved: bool,
}
#[derive(Debug, Clone, Copy, Serialize)]
pub enum Coverage {
    CompleteSuppliedGraph,
    NoSampledGraph,
}
#[derive(Debug, Serialize)]
pub struct Plan<'a> {
    #[serde(skip)]
    pub evidence: Option<&'a Batch>,
    pub recipe: &'static str,
    pub coverage: Coverage,
    pub coverage_domain: &'static str,
    pub trails: Vec<Trail>,
    pub components: Vec<Component>,
    pub owners: Vec<GuideOwner>,
    pub junctions: Vec<Junction>,
    pub raw_component: Vec<Option<usize>>,
    pub unlinked: Vec<usize>,
    pub unlinked_point_unavailable: Vec<usize>,
    pub native_evidence_sha256: String,
    pub canonical_topology_sha256: String,
    pub binding_verified: bool,
    pub planner_recipe_bytes: u64,
    pub common_recipe_bytes: u64,
    pub allocator_peak_proven: bool,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
    pub pending: Vec<&'static str>,
}
#[derive(Clone, Copy)]
struct Edge {
    key: [usize; 2],
    input: usize,
    original: [usize; 2],
}
fn key(e: [usize; 2]) -> [usize; 2] {
    [e[0].min(e[1]), e[0].max(e[1])]
}
fn sort_charge<W: Work>(n: usize, b: &mut Budget<W>) -> R<()> {
    let log = usize::BITS - (n.max(1) - 1).leading_zeros();
    b.tick(
        (n as u64)
            .checked_mul((log as u64 + 1) * 8)
            .ok_or(Fatal::Budget)?,
    )
}
/// 数组、CSR、临时排序、owner/witness和所有输出的同时存活估算；非allocator上界。
pub fn retained_recipe(raw: usize, guides: usize, witnesses: usize, windows: usize) -> R<u64> {
    (raw as u64)
        .checked_mul(256)
        .and_then(|n| n.checked_add((guides as u64).checked_mul(384)?))
        .and_then(|n| n.checked_add((witnesses as u64).checked_mul(64)?))
        .and_then(|n| n.checked_add((windows as u64).checked_mul(128)?))
        .and_then(|n| n.checked_add(4 * 1024 * 1024))
        .ok_or(Fatal::Capacity)
}
struct HashWriter<'a, 'b, W: Work> {
    hash: Sha256,
    budget: &'a mut Budget<'b, W>,
    fatal: Option<Fatal>,
}
impl<W: Work> fmt::Write for HashWriter<'_, '_, W> {
    fn write_str(&mut self, s: &str) -> fmt::Result {
        if let Err(e) = self.budget.tick(s.len() as u64) {
            self.fatal = Some(e);
            return Err(fmt::Error);
        }
        self.hash.update(s.as_bytes());
        Ok(())
    }
}
fn hash_debug<W: Work, T: fmt::Debug>(value: &T, b: &mut Budget<W>) -> R<String> {
    let mut out = HashWriter {
        hash: Sha256::new(),
        budget: b,
        fatal: None,
    };
    let result = write!(&mut out, "{value:?}");
    if let Some(e) = out.fatal {
        return Err(e);
    }
    if result.is_err() {
        return Err(Fatal::Invariant("streaming identity hash"));
    }
    Ok(format!("{:x}", out.hash.finalize()))
}
fn other(e: Edge, at: usize) -> R<usize> {
    if e.key[0] == at {
        Ok(e.key[1])
    } else if e.key[1] == at {
        Ok(e.key[0])
    } else {
        Err(Fatal::Invariant("trail adjacency"))
    }
}
fn walk<W: Work>(
    start: usize,
    first: usize,
    pure: bool,
    edges: &[Edge],
    offset: &[usize],
    incident: &[usize],
    seen: &mut [bool],
    b: &mut Budget<W>,
) -> R<(Vec<usize>, Vec<usize>)> {
    let (mut raw, mut ids) = (vec![start], Vec::new());
    let (mut at, mut e) = (start, first);
    loop {
        b.tick(1)?;
        if seen[e] {
            return Err(Fatal::Invariant("guide visited twice"));
        }
        seen[e] = true;
        ids.push(e);
        at = other(edges[e], at)?;
        raw.push(at);
        if (pure && at == start) || offset[at + 1] - offset[at] != 2 {
            break;
        }
        let a = incident[offset[at]];
        let z = incident[offset[at] + 1];
        e = if a == e {
            z
        } else if z == e {
            a
        } else {
            return Err(Fatal::Invariant("degree2 incidence"));
        };
        if ids.len() > edges.len() {
            return Err(Fatal::Invariant("trail closure"));
        }
    }
    b.tick(raw.len() as u64)?;
    if raw.iter().rev().cmp(raw.iter()).is_lt() {
        raw.reverse();
        ids.reverse();
    }
    Ok((raw, ids))
}
pub fn plan<'a, W: Work>(batch: &'a Batch, b: &mut Budget<W>) -> R<Plan<'a>> {
    plan_bound(Some(batch), None, b)
}
/// expected_evidence_sha256仅绑定完整输入；不授予native／像素来源权威。
pub fn plan_bound<'a, W: Work>(
    batch: Option<&'a Batch>,
    expected_evidence_sha256: Option<&str>,
    b: &mut Budget<W>,
) -> R<Plan<'a>> {
    b.tick(1)?;
    if expected_evidence_sha256
        .is_some_and(|s| s.len() != 64 || !s.bytes().all(|v| v.is_ascii_hexdigit()))
    {
        return Err(Fatal::Input("evidence hash header"));
    }
    let Some(batch) = batch else {
        if expected_evidence_sha256.is_some() {
            return Err(Fatal::Input("binding requires complete sampled graph"));
        }
        b.reserve(2048)?;
        b.tick(1)?;
        return Ok(Plan {
            evidence: None,
            recipe: RECIPE,
            coverage: Coverage::NoSampledGraph,
            coverage_domain: "no supplied graph; not evidence of no image features",
            trails: vec![],
            components: vec![],
            owners: vec![],
            junctions: vec![],
            raw_component: vec![],
            unlinked: vec![],
            unlinked_point_unavailable: vec![],
            native_evidence_sha256: String::new(),
            canonical_topology_sha256: String::new(),
            binding_verified: false,
            planner_recipe_bytes: 2048,
            common_recipe_bytes: b.retained_baseline + 2048,
            allocator_peak_proven: false,
            source_approved: false,
            physical_width_approved: false,
            design_endpoints_approved: false,
            quality_accepted: false,
            pending: vec!["sampled domain and original image coverage unknown"],
        });
    };
    let (n, m) = (batch.raw.len(), batch.guide_edges.len());
    if n > source7_ridge::MAX_POINTS
        || m > source7_ridge::MAX_EDGES
        || batch.windows.len() > 4096
        || batch.version != "native-ridge-existing-edge-union-whole-core32-v1"
        || batch.stats.closed_inference != "NOT_ADDED_OPEN_WALK"
    {
        return Err(Fatal::Input("complete merged graph header"));
    }
    let mut witness_count = 0usize;
    for w in &batch.windows {
        b.tick(1)?;
        if w.raw_ids.len() > n
            || w.edges.len() > source7_ridge::MAX_EDGES
            || w.guide_edges.len() > source7_ridge::MAX_EDGES
        {
            return Err(Fatal::Input("window header"));
        }
        witness_count = witness_count
            .checked_add(w.guide_edges.len())
            .ok_or(Fatal::Capacity)?;
    }
    let recipe = retained_recipe(n, m, witness_count, batch.windows.len())?;
    b.reserve(recipe)?;
    let mut cells = Vec::with_capacity(n);
    for (i, r) in batch.raw.iter().enumerate() {
        b.tick(1)?;
        if r.id != i
            || r.cell.iter().any(|&v| v >= 16384)
            || r.point
                .as_ref()
                .into_iter()
                .flatten()
                .chain(r.normal.iter())
                .chain(r.taylor.iter())
                .chain([r.strength].iter())
                .any(|v| !v.is_finite())
        {
            return Err(Fatal::Input("raw identity/finite/cell"));
        }
        cells.push((r.cell[1], r.cell[0]));
    }
    sort_charge(n, b)?;
    cells.sort_unstable();
    b.tick(n as u64 + 1)?;
    if cells.windows(2).any(|p| p[0] == p[1]) {
        return Err(Fatal::Input("duplicate raw cell"));
    }
    let mut edges = Vec::with_capacity(m);
    for (i, &e) in batch.guide_edges.iter().enumerate() {
        b.tick(1)?;
        if e[0] >= n
            || e[1] >= n
            || e[0] == e[1]
            || batch.raw[e[0]].point.is_none()
            || batch.raw[e[1]].point.is_none()
        {
            return Err(Fatal::Input("guide endpoint/self/unsupported"));
        }
        edges.push(Edge {
            key: key(e),
            input: i,
            original: e,
        });
    }
    sort_charge(m, b)?;
    edges.sort_unstable_by_key(|e| e.key);
    b.tick(m as u64 + 1)?;
    if edges.windows(2).any(|p| p[0].key == p[1].key) {
        return Err(Fatal::Input("duplicate undirected guide"));
    }
    let mut witnesses = vec![Vec::new(); m];
    for (wi, w) in batch.windows.iter().enumerate() {
        for &id in &w.raw_ids {
            b.tick(1)?;
            if id >= n {
                return Err(Fatal::Input("window raw index"));
            }
        }
        for (gi, &g) in w.guide_edges.iter().enumerate() {
            b.tick((w.raw_ids.len() as u64) * 2 + (w.edges.len() as u64) * 4 + 32)?;
            let k = key(g);
            if !w.raw_ids.contains(&g[0])
                || !w.raw_ids.contains(&g[1])
                || !w.edges.iter().any(|&e| key(e) == k)
            {
                return Err(Fatal::Input("guide lacks original window edge witness"));
            }
            let index = edges
                .binary_search_by_key(&k, |e| e.key)
                .map_err(|_| Fatal::Input("window guide not in complete merged graph"))?;
            witnesses[index].push([wi, gi]);
        }
    }
    b.tick(m as u64)?;
    if witnesses.iter().any(Vec::is_empty) {
        return Err(Fatal::Input("merged guide missing native witness"));
    }
    let native_hash = hash_debug(batch, b)?;
    if expected_evidence_sha256.is_some_and(|s| s != native_hash) {
        return Err(Fatal::Input("complete evidence binding mismatch"));
    }
    let mut degree = vec![0usize; n];
    for e in &edges {
        b.tick(1)?;
        degree[e.key[0]] += 1;
        degree[e.key[1]] += 1;
    }
    let mut offset = vec![0usize; n + 1];
    for i in 0..n {
        b.tick(1)?;
        offset[i + 1] = offset[i] + degree[i];
    }
    let mut cursor = offset[..n].to_vec();
    let mut incident = vec![0usize; 2 * m];
    for (i, e) in edges.iter().enumerate() {
        b.tick(1)?;
        for &v in &e.key {
            incident[cursor[v]] = i;
            cursor[v] += 1;
        }
    }
    let mut raw_component = vec![None; n];
    let (mut components, mut unlinked, mut unavailable) = (Vec::new(), Vec::new(), Vec::new());
    for start in 0..n {
        b.tick(1)?;
        if degree[start] == 0 {
            unlinked.push(start);
            if batch.raw[start].point.is_none() {
                unavailable.push(start);
            }
            continue;
        }
        if raw_component[start].is_some() {
            continue;
        }
        let ci = components.len();
        let (mut raw_ids, mut edge_ids, mut stack) = (Vec::new(), Vec::new(), vec![start]);
        raw_component[start] = Some(ci);
        while let Some(v) = stack.pop() {
            b.tick(1)?;
            raw_ids.push(v);
            for &ei in &incident[offset[v]..offset[v + 1]] {
                b.tick(1)?;
                let e = edges[ei];
                if v == e.key[0] {
                    edge_ids.push(ei);
                }
                let z = other(e, v)?;
                if raw_component[z].is_none() {
                    raw_component[z] = Some(ci);
                    stack.push(z);
                }
            }
        }
        sort_charge(raw_ids.len() + edge_ids.len(), b)?;
        raw_ids.sort_unstable();
        edge_ids.sort_unstable();
        let rank = edge_ids
            .len()
            .checked_add(1)
            .and_then(|e| e.checked_sub(raw_ids.len()))
            .ok_or(Fatal::Invariant("component Euler rank"))?;
        components.push(Component {
            raw_ids,
            guide_keys: edge_ids.iter().map(|&i| edges[i].key).collect(),
            trail_ids: Vec::new(),
            cycle_rank: rank,
        });
    }
    let (mut trails, mut trail_edge_ids) = (Vec::new(), Vec::new());
    let mut seen = vec![false; m];
    for (ci, c) in components.iter_mut().enumerate() {
        for &start in &c.raw_ids {
            b.tick(1)?;
            if degree[start] == 2 {
                continue;
            }
            for &first in &incident[offset[start]..offset[start + 1]] {
                b.tick(1)?;
                if seen[first] {
                    continue;
                }
                let (raw_ids, ids) = walk(
                    start, first, false, &edges, &offset, &incident, &mut seen, b,
                )?;
                let kind = if raw_ids.first() == raw_ids.last() {
                    TrailKind::ClosedAtAnchor
                } else {
                    TrailKind::OpenAnchorToAnchor
                };
                c.trail_ids.push(trails.len());
                trails.push(Trail {
                    component: ci,
                    kind,
                    raw_ids,
                    guide_keys: ids.iter().map(|&i| edges[i].key).collect(),
                });
                trail_edge_ids.push(ids);
            }
        }
        b.tick(c.raw_ids.len() as u64)?;
        if c.raw_ids.iter().all(|&v| degree[v] == 2) {
            let start = c.raw_ids[0];
            let first = incident[offset[start]];
            let (raw_ids, ids) =
                walk(start, first, true, &edges, &offset, &incident, &mut seen, b)?;
            if raw_ids.first() != raw_ids.last() {
                return Err(Fatal::Invariant("pure cycle not closed"));
            }
            c.trail_ids.push(trails.len());
            trails.push(Trail {
                component: ci,
                kind: TrailKind::PureDegree2Cycle,
                raw_ids,
                guide_keys: ids.iter().map(|&i| edges[i].key).collect(),
            });
            trail_edge_ids.push(ids);
        }
    }
    b.tick(m as u64)?;
    if seen.iter().any(|v| !*v) {
        return Err(Fatal::Invariant(
            "unowned guide after complete decomposition",
        ));
    }
    let mut owners: Vec<Option<GuideOwner>> = (0..m).map(|_| None).collect();
    for (ti, (t, ids)) in trails.iter().zip(&trail_edge_ids).enumerate() {
        if t.raw_ids.len() != ids.len() + 1 {
            return Err(Fatal::Invariant("trail cardinality"));
        }
        for (pos, &ei) in ids.iter().enumerate() {
            b.tick(1)?;
            let e = edges[ei];
            if key([t.raw_ids[pos], t.raw_ids[pos + 1]]) != e.key || owners[e.input].is_some() {
                return Err(Fatal::Invariant("guide owner/continuity"));
            }
            owners[e.input] = Some(GuideOwner {
                original_guide_index: e.input,
                original_endpoints: e.original,
                key: e.key,
                component: t.component,
                trail: ti,
                position: pos,
                forward: t.raw_ids[pos] == e.original[0],
                native_window_witnesses: std::mem::take(&mut witnesses[ei]),
            });
        }
    }
    b.tick(m as u64)?;
    let owners = owners
        .into_iter()
        .collect::<Option<Vec<_>>>()
        .ok_or(Fatal::Invariant("missing guide owner"))?;
    let mut all_ports = vec![Vec::new(); n];
    for (ti, t) in trails.iter().enumerate() {
        b.tick(1)?;
        let start = t.raw_ids[0];
        let end = *t.raw_ids.last().ok_or(Fatal::Invariant("empty trail"))?;
        if degree[start] > 2 {
            all_ports[start].push([ti, 0]);
        }
        if degree[end] > 2 {
            all_ports[end].push([ti, 1]);
        }
    }
    let mut junctions = Vec::new();
    for raw_id in 0..n {
        b.tick(1)?;
        if degree[raw_id] <= 2 {
            continue;
        }
        let ports = std::mem::take(&mut all_ports[raw_id]);
        if ports.len() != degree[raw_id] {
            return Err(Fatal::Invariant("junction port degree"));
        }
        junctions.push(Junction {
            raw_id,
            degree: degree[raw_id],
            incident_guides: incident[offset[raw_id]..offset[raw_id + 1]]
                .iter()
                .map(|&i| edges[i].key)
                .collect(),
            trail_ports: ports,
            semantic_junction_approved: false,
        });
    }
    let topology_hash = hash_debug(&(&components, &trails, &unlinked, &junctions), b)?;
    b.tick(1)?;
    Ok(Plan {
        evidence: Some(batch),
        recipe: RECIPE,
        coverage: Coverage::CompleteSuppliedGraph,
        coverage_domain: "complete supplied native graph; not all image pixels",
        trails,
        components,
        owners,
        junctions,
        raw_component,
        unlinked,
        unlinked_point_unavailable: unavailable,
        native_evidence_sha256: native_hash,
        canonical_topology_sha256: topology_hash,
        binding_verified: expected_evidence_sha256.is_some(),
        planner_recipe_bytes: recipe,
        common_recipe_bytes: b.retained_baseline + recipe,
        allocator_peak_proven: false,
        source_approved: false,
        physical_width_approved: false,
        design_endpoints_approved: false,
        quality_accepted: false,
        pending: vec![
            "native evidence validity and full original A8 binding are caller obligations",
            "complete supplied graph is not complete image coverage",
            "no White/Gold/width/region/physical/endpoint inference",
            "finite2D and original image quality gates pending",
        ],
    })
}
