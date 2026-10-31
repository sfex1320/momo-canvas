//! 完整孤岛Union与显式测量带替换的未信任几何图；不是Document/Source7证书。
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    time::{Duration, Instant},
};
pub mod typed_outcome;
pub use typed_outcome::propose_measured_replacement32_separated_typed;
use typed_outcome::{Failure, Fatal, FatalKind, GeometryRefusalKind};
type R<T> = Result<T, Failure>;
type LegacyResult<T> = Result<T, String>;
type P = [f64; 2];
#[cfg(test)]
mod tests;
pub const Q: f64 = 1048576.;
pub struct Work<'a> {
    pub used: usize,
    pub limit: usize,
    pub cancel: Option<&'a dyn Fn() -> bool>,
    end: Instant,
    pub parent: Option<&'a mut dyn FnMut(usize) -> LegacyResult<()>>,
    separated_predicate: bool,
}
impl Default for Work<'_> {
    fn default() -> Self {
        Self {
            used: 0,
            limit: 64_000_000,
            cancel: None,
            parent: None,
            separated_predicate: false,
            end: Instant::now() + Duration::from_secs(90),
        }
    }
}
impl Work<'_> {
    pub fn tick(&mut self, n: usize) -> LegacyResult<()> {
        self.tick_typed(n).map_err(|e| e.to_string())
    }
    fn tick_typed(&mut self, n: usize) -> R<()> {
        if let Some(parent) = self.parent.as_mut() {
            parent(n).map_err(|message| {
                Failure::Fatal(Fatal {
                    kind: FatalKind::Parent,
                    message,
                })
            })?;
        }
        self.used = self
            .used
            .checked_add(n)
            .ok_or_else(|| Failure::fatal(FatalKind::Overflow, "work overflow"))?;
        if self.used > self.limit.min(64_000_000)
            || self.end < Instant::now()
            || self.cancel.is_some_and(|f| f())
        {
            Err(Failure::fatal(
                FatalKind::BudgetDeadlineCancel,
                "fatal budget/deadline/cancel; no proposal",
            ))
        } else {
            Ok(())
        }
    }
}
#[derive(Debug)]
pub struct FrozenParentDoc {
    value: Value,
    sha: String,
}
impl FrozenParentDoc {
    pub fn parse(bytes: &[u8], w: &mut Work<'_>) -> LegacyResult<Self> {
        w.tick(1)?;
        if bytes.len() > 64_000_000 {
            return Err("parent byte header".into());
        }
        w.tick(bytes.len())?;
        let value = serde_json::from_slice(bytes).map_err(|e| format!("parent JSON: {e}"))?;
        Ok(Self {
            value,
            sha: format!("{:x}", Sha256::digest(bytes)),
        })
    }
    pub fn value(&self) -> &Value {
        &self.value
    }
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    pub untrusted: bool,
    pub source_approved: bool,
    pub parent_sha256: String,
    pub graph: Value,
    pub old_edge_to_new: Vec<Option<usize>>,
    pub old_face_to_new: Vec<usize>,
    pub retired_edges: Vec<usize>,
    pub retired_faces: Vec<usize>,
    pub lineage: Value,
    pub quantization: Value,
    pub work_used: usize,
    pub pending_gates: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub measured_replacement: Option<MeasuredReplacement>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredReplacement {
    pub recipe: &'static str,
    pub input_white_faces: Vec<usize>,
    pub expected_component_change: [usize; 2],
    pub geometry_only: bool,
    pub measurement_replayed: bool,
    pub forward_checked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub separation_predicate: Option<MeasuredSeparationIdentity>,
}

#[derive(Clone, Copy, PartialEq)]
enum LocalMode {
    Union,
    MeasuredReplacement,
    MeasuredReplacement32,
    MeasuredReplacement32Separated,
}
fn geometry_need(kind: GeometryRefusalKind, b: bool, s: &str) -> R<()> {
    if b {
        Ok(())
    } else {
        Err(Failure::geometry(kind, s))
    }
}
fn need(b: bool, s: &str) -> R<()> {
    if b { Ok(()) } else { Err(s.into()) }
}
fn arr<'a>(v: &'a Value, s: &str) -> R<&'a Vec<Value>> {
    v.as_array().ok_or(s.into())
}
fn ui(v: &Value) -> R<usize> {
    v.as_u64()
        .and_then(|x| usize::try_from(x).ok())
        .ok_or("integer header".into())
}
fn f(v: &Value) -> R<f64> {
    let x = v.as_f64().ok_or("number")?;
    need(x.is_finite(), "finite number")?;
    Ok(x)
}
fn pt(v: &Value) -> R<P> {
    Ok([f(&v["x"])?, f(&v["y"])?])
}
fn eq(a: P, b: P) -> bool {
    a[0].to_bits() == b[0].to_bits() && a[1].to_bits() == b[1].to_bits()
}
fn points(e: &Value, w: &mut Work<'_>) -> R<Vec<P>> {
    let a = arr(&e["sourcePoints"], "source points")?;
    w.tick_typed(a.len() + 1)?;
    a.iter().map(pt).collect()
}
fn idopt(v: &Value) -> R<Option<usize>> {
    if v.is_null() {
        Ok(None)
    } else {
        Ok(Some(ui(v)?))
    }
}
fn ring_points(edges: &[Value], refs: &[Value], w: &mut Work<'_>) -> R<Vec<P>> {
    let mut out = Vec::new();
    for r in refs {
        w.tick_typed(1)?;
        let id = ui(&r["edge"])?;
        let rev = r["reverse"].as_bool().ok_or("reference reverse")?;
        let mut p = points(edges.get(id).ok_or("missing edge")?, w)?;
        w.tick_typed(p.len())?;
        if rev {
            p.reverse()
        }
        if let Some(prev) = out.last() {
            need(eq(*prev, p[0]), "exact source seam mismatch; no welding")?;
            out.pop();
        }
        out.extend(p)
    }
    need(
        out.len() >= 4 && eq(out[0], *out.last().unwrap()),
        "exact closed source ring",
    )?;
    out.pop();
    Ok(out)
}
// Outward binary64 intervals. An uncertain/touching predicate rejects the patch.
#[derive(Clone, Copy)]
struct I(f64, f64);
fn sub(a: f64, b: f64) -> I {
    let q = a - b;
    I(q.next_down(), q.next_up())
}
fn mul(a: I, b: I) -> I {
    let z = [a.0 * b.0, a.0 * b.1, a.1 * b.0, a.1 * b.1];
    I(
        z.into_iter().fold(f64::INFINITY, f64::min).next_down(),
        z.into_iter().fold(f64::NEG_INFINITY, f64::max).next_up(),
    )
}
fn orient(a: P, b: P, c: P, w: &mut Work<'_>) -> R<i8> {
    w.tick_typed(16)?;
    let x = mul(sub(b[0], a[0]), sub(c[1], a[1]));
    let y = mul(sub(b[1], a[1]), sub(c[0], a[0]));
    let lo = (x.0 - y.1).next_down();
    let hi = (x.1 - y.0).next_up();
    need(lo.is_finite() && hi.is_finite(), "predicate overflow")?;
    if lo > 0. {
        Ok(1)
    } else if hi < 0. {
        Ok(-1)
    } else {
        Err(Failure::geometry(
            GeometryRefusalKind::UncertainOrTouching,
            "uncertain or touching local geometry",
        ))
    }
}
fn bbox(p: &[P]) -> [f64; 4] {
    p.iter().fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |a, p| {
            [
                a[0].min(p[0]),
                a[1].min(p[1]),
                a[2].max(p[0]),
                a[3].max(p[1]),
            ]
        },
    )
}
fn overlap(a: [f64; 4], b: [f64; 4]) -> bool {
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
}
fn intersects_legacy(a: P, b: P, c: P, d: P, w: &mut Work<'_>) -> R<bool> {
    w.tick_typed(1)?;
    if !overlap(bbox(&[a, b]), bbox(&[c, d])) {
        return Ok(false);
    }
    let x = orient(a, b, c, w)?;
    let y = orient(a, b, d, w)?;
    let z = orient(c, d, a, w)?;
    let t = orient(c, d, b, w)?;
    Ok(x != y && z != t)
}
fn inside(p: P, r: &[P], w: &mut Work<'_>) -> R<bool> {
    let mut yes = false;
    for i in 0..r.len() {
        w.tick_typed(1)?;
        let (a, b) = (r[i], r[(i + 1) % r.len()]);
        if (a[1] > p[1]) != (b[1] > p[1]) {
            let s = orient(a, b, p, w)?;
            if (s > 0) == (b[1] > a[1]) {
                yes = !yes
            }
        }
    }
    Ok(yes)
}
fn simple(r: &[P], w: &mut Work<'_>) -> R<()> {
    need(r.len() >= 3, "ring size")?;
    for i in 0..r.len() {
        need(!eq(r[i], r[(i + 1) % r.len()]), "zero source segment")?;
        for j in i + 1..r.len() {
            if j == i + 1 || (i == 0 && j == r.len() - 1) {
                continue;
            }
            geometry_need(
                GeometryRefusalKind::SelfIntersection,
                !intersects(r[i], r[(i + 1) % r.len()], r[j], r[(j + 1) % r.len()], w)?,
                "ring self intersection",
            )?
        }
    }
    Ok(())
}
fn area_sign(p: &[P], w: &mut Work<'_>) -> R<bool> {
    let mut sum = I(0., 0.);
    let o = p[0];
    for i in 1..p.len() - 1 {
        w.tick_typed(20)?;
        let a = mul(sub(p[i][0], o[0]), sub(p[i + 1][1], o[1]));
        let b = mul(sub(p[i][1], o[1]), sub(p[i + 1][0], o[0]));
        sum = I(
            (sum.0 + (a.0 - b.1).next_down()).next_down(),
            (sum.1 + (a.1 - b.0).next_up()).next_up(),
        );
    }
    need(sum.0.is_finite() && sum.1.is_finite(), "area range")?;
    if sum.0 > 0. {
        Ok(true)
    } else if sum.1 < 0. {
        Ok(false)
    } else {
        Err(Failure::geometry(
            GeometryRefusalKind::UncertainOrZeroArea,
            "uncertain/zero oriented area",
        ))
    }
}
fn same_ref_ring(a: &[Value], b: &[Value], w: &mut Work<'_>) -> R<bool> {
    w.tick_typed(1)?;
    if a.len() != b.len() {
        return Ok(false);
    }
    for off in 0..b.len() {
        w.tick_typed(1)?;
        let mut yes = true;
        for i in 0..a.len() {
            w.tick_typed(1)?;
            let x = &a[i];
            let y = &b[(off + b.len() - i) % b.len()];
            if ui(&x["edge"])? != ui(&y["edge"])?
                || x["reverse"].as_bool().ok_or("ref")? == y["reverse"].as_bool().ok_or("ref")?
            {
                yes = false;
                break;
            }
        }
        if yes {
            return Ok(true);
        }
    }
    Ok(false)
}
fn finite_json(v: &Value, w: &mut Work<'_>) -> R<()> {
    w.tick_typed(1)?;
    match v {
        Value::Number(n) => {
            if let Some(q) = n.as_f64() {
                need(q.is_finite(), "nonfinite JSON")?
            }
        }
        Value::Array(a) => {
            for x in a {
                finite_json(x, w)?
            }
        }
        Value::Object(a) => {
            for x in a.values() {
                finite_json(x, w)?
            }
        }
        _ => {}
    }
    Ok(())
}
fn preflight(doc: &Value, w: &mut Work<'_>) -> R<(usize, usize)> {
    w.tick_typed(1)?;
    let width = ui(&doc["width"])?;
    let height = ui(&doc["height"])?;
    need(
        ui(&doc["schemaVersion"])? == 1
            && ui(&doc["coordinateVersion"])? == 1
            && width > 0
            && height > 0
            && width <= 16384
            && height <= 16384
            && width.checked_mul(height).is_some_and(|n| n <= 8_000_000),
        "parent header",
    )?;
    let es = arr(&doc["edges"], "edges")?;
    let fs = arr(&doc["faces"], "faces")?;
    need(
        es.len() <= 40_000 && fs.len() <= 20_000,
        "parent count before candidate allocation",
    )?;
    let mut total = 0usize;
    for e in es {
        w.tick_typed(1)?;
        let n = arr(&e["sourcePoints"], "source")?.len();
        let m = arr(&e["fit"]["segments"], "fit segments")?.len();
        need((2..=100_000).contains(&n) && m > 0, "edge point header")?;
        total = total.checked_add(n + m).ok_or("count overflow")?;
        need(total <= 2_000_000, "source+Fit header")?;
    }
    let mut refs = 0;
    for face in fs {
        for r in arr(&face["rings"], "rings")? {
            refs += arr(r, "ring refs")?.len();
            need(refs <= es.len() * 2, "reference header")?;
        }
    }
    finite_json(doc, w)?;
    Ok((width, height))
}
// 替换会整片退休旧岛；不能只验证远处新band而信任声明的Gold逆孔。
fn validate_retired_scope(
    local: &[Vec<P>],
    edges: &[Value],
    gold_rings: &[Value],
    selected_holes: &BTreeSet<usize>,
    retired: &BTreeSet<usize>,
    width: usize,
    height: usize,
    w: &mut Work<'_>,
) -> R<()> {
    for ring in local {
        w.tick_typed(ring.len() + 1)?;
        // 每个退休原环都须有非零面积证据；正反方向均允许。
        area_sign(ring, w)?;
        geometry_need(
            GeometryRefusalKind::Frame,
            ring.iter()
                .all(|p| p[0] > 0. && p[1] > 0. && p[0] < width as f64 && p[1] < height as f64),
            "retired island reaches or leaves image frame",
        )?;
    }
    // 所有非退休source边都检查，含Gold外边、微孔、第三材及未选White。
    for (i, edge) in edges.iter().enumerate() {
        if retired.contains(&i) {
            continue;
        }
        let p = points(edge, w)?;
        for ring in local {
            for ab in p.windows(2) {
                for j in 0..ring.len() {
                    geometry_need(
                        GeometryRefusalKind::Intersection,
                        !intersects(ab[0], ab[1], ring[j], ring[(j + 1) % ring.len()], w)?,
                        "retired island crosses non-target boundary",
                    )?;
                }
            }
            geometry_need(
                GeometryRefusalKind::Containment,
                !inside(p[0], ring, w)?,
                "retired island engulfs non-target boundary/hole",
            )?;
        }
    }
    // 去除全部选中逆孔后才是原Gold加所选岛的真实even-odd可用域。
    // 已排除全部非目标边界接触/穿越，因此一点的域成员关系覆盖整个简单旧岛。
    w.tick_typed(local.len() + 1)?;
    let mut in_domain = vec![false; local.len()];
    for (i, refs) in gold_rings.iter().enumerate() {
        if selected_holes.contains(&i) {
            continue;
        }
        let boundary = ring_points(edges, arr(refs, "Gold ring")?, w)?;
        for (j, ring) in local.iter().enumerate() {
            if inside(ring[0], &boundary, w)? {
                in_domain[j] = !in_domain[j];
            }
        }
    }
    geometry_need(
        GeometryRefusalKind::OutsideDomain,
        in_domain.into_iter().all(|v| v),
        "retired island outside actual Gold domain",
    )?;
    // 声明为不同完整岛不代表几何确实分离；互交、接触或嵌套均不允许退休合并。
    for i in 0..local.len() {
        for j in i + 1..local.len() {
            for a in 0..local[i].len() {
                for b in 0..local[j].len() {
                    geometry_need(
                        GeometryRefusalKind::Intersection,
                        !intersects(
                            local[i][a],
                            local[i][(a + 1) % local[i].len()],
                            local[j][b],
                            local[j][(b + 1) % local[j].len()],
                            w,
                        )?,
                        "retired islands cross or touch each other",
                    )?;
                }
            }
            geometry_need(
                GeometryRefusalKind::Containment,
                !inside(local[i][0], &local[j], w)? && !inside(local[j][0], &local[i], w)?,
                "retired islands overlap or nest",
            )?;
        }
    }
    Ok(())
}

/// Parent is borrowed and never mutated; all count checks precede proposal cloning.
pub fn propose(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> LegacyResult<Proposal> {
    propose_inner(parent, gold, whites, band, protected, w, LocalMode::Union)
        .map_err(|e| e.to_string())
}

/// 仅替换完整所选孤岛的未信任几何；调用者band不构成像素测量或来源权威。
pub fn propose_measured_replacement32(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> LegacyResult<Proposal> {
    propose_inner(
        parent,
        gold,
        whites,
        band,
        protected,
        w,
        LocalMode::MeasuredReplacement32,
    )
    .map_err(|e| e.to_string())
}

pub fn propose_measured_replacement(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> LegacyResult<Proposal> {
    propose_inner(
        parent,
        gold,
        whites,
        band,
        protected,
        w,
        LocalMode::MeasuredReplacement,
    )
    .map_err(|e| e.to_string())
}

fn full_structure(
    es: &[Value],
    fs: &[Value],
    width: usize,
    height: usize,
    w: &mut Work<'_>,
) -> R<()> {
    // Full source graph structure/finite/fit fields; not a claim of worker Fit error/Topo validation.
    w.tick_typed(es.len() + 1)?;
    let mut incidence = vec![[0usize; 2]; es.len()];
    let mut node = BTreeMap::<u64, P>::new();
    for (i, e) in es.iter().enumerate() {
        w.tick_typed(1)?;
        need(ui(&e["id"])? == i, "edge.id index")?;
        let p = points(e, w)?;
        need(e["closed"].is_boolean(), "closed flag")?;
        for a in &p {
            w.tick_typed(1)?;
            need(
                a[0] >= -2.
                    && a[1] >= -2.
                    && a[0] <= width as f64 + 2.
                    && a[1] <= height as f64 + 2.,
                "source bounds",
            )?;
        }
        for side in ["left", "right"] {
            need(
                idopt(&e[side])?.is_none_or(|id| id < fs.len()),
                "face incidence",
            )?;
        }
        for (k, a) in [("startNode", p[0]), ("endNode", *p.last().unwrap())] {
            let key = e[k].as_u64().ok_or("node")?;
            need(key < u32::MAX as u64, "node range/reserve")?;
            if let Some(old) = node.insert(key, a) {
                need(eq(old, a), "node exact key")?;
            }
        }
        let fit = &e["fit"];
        need(eq(pt(&fit["start"])?, p[0]), "Fit source start")?;
        let mut last = p[0];
        for s in arr(&fit["segments"], "fit segments")? {
            w.tick_typed(1)?;
            let kind = s["kind"].as_str().ok_or("Fit kind")?;
            need(matches!(kind, "line" | "cubic"), "Fit kind")?;
            last = pt(&s["to"])?;
            for k in if kind == "cubic" {
                &["control1", "control2", "to"][..]
            } else {
                &["to"][..]
            } {
                let c = pt(&s[*k])?;
                need(
                    c.iter()
                        .all(|v| v.abs() <= width.max(height) as f64 * 4. + 16.),
                    "Fit control bound",
                )?;
            }
        }
        need(eq(last, *p.last().unwrap()), "Fit source end")?;
        need(
            (0.05..=2.).contains(&f(&fit["tolerance"])?)
                && (0. ..=2.).contains(&f(&fit["maxError"])?),
            "Fit numeric contract",
        )?;
        for k in ["p95Error", "samplingStep", "convergenceDelta"] {
            need(f(&fit[k])? >= 0., "Fit measurement field")?;
        }
    }
    for (i, face) in fs.iter().enumerate() {
        w.tick_typed(1)?;
        need(
            ui(&face["id"])? == i
                && face["fill"].as_str().is_some_and(|s| {
                    s.starts_with('#')
                        && matches!(s.len(), 4 | 5 | 7 | 9)
                        && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
                })
                && (0. ..=1.).contains(&f(&face["opacity"])?),
            "face type",
        )?;
        let rings = arr(&face["rings"], "face rings")?;
        need(!rings.is_empty(), "empty face")?;
        for ring in rings {
            let refs = arr(ring, "refs")?;
            ring_points(es, refs, w)?;
            for r in refs {
                let id = ui(&r["edge"])?;
                let rev = r["reverse"].as_bool().ok_or("reverse")?;
                need(
                    idopt(&es[id][if rev { "right" } else { "left" }])? == Some(i),
                    "reference side",
                )?;
                incidence[id][usize::from(rev)] += 1;
            }
        }
    }
    for (i, e) in es.iter().enumerate() {
        need(
            incidence[i]
                == [
                    usize::from(!e["left"].is_null()),
                    usize::from(!e["right"].is_null()),
                ],
            "exact incidence count",
        )?;
    }
    Ok(())
}

fn propose_inner(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
    mode: LocalMode,
) -> R<Proposal> {
    w.tick_typed(1)?;
    need(
        !whites.is_empty()
            && whites.len()
                <= if matches!(
                    mode,
                    LocalMode::MeasuredReplacement32 | LocalMode::MeasuredReplacement32Separated
                ) {
                    32
                } else {
                    16
                }
            && band.len() >= 3
            && band.len() <= 512
            && protected.len() <= 256,
        "scope count header",
    )?;
    let doc = &parent.value;
    let (width, height) = preflight(doc, w)?;
    let es = arr(&doc["edges"], "edges")?;
    let fs = arr(&doc["faces"], "faces")?;
    need(gold < fs.len(), "Gold face ID")?;
    let selected: BTreeSet<usize> = whites.iter().copied().collect();
    need(
        selected.len() == whites.len()
            && !selected.contains(&gold)
            && selected.iter().all(|&i| i < fs.len()),
        "White face IDs",
    )?;
    w.tick_typed(1)?;
    need(f(&fs[gold]["opacity"])? == 1., "local Gold must be opaque")?;
    for &id in whites {
        w.tick_typed(1)?;
        need(f(&fs[id]["opacity"])? == 1., "local White must be opaque")?;
    }
    let mut local_header = band.len();
    for &id in whites {
        let rings = arr(&fs[id]["rings"], "White rings")?;
        need(rings.len() == 1, "White is not complete hole-free island")?;
        for r in arr(&rings[0], "White refs")? {
            let eid = ui(&r["edge"])?;
            let e = es.get(eid).ok_or("target edge ID")?;
            local_header = local_header
                .checked_add(arr(&e["sourcePoints"], "source")?.len() - 1)
                .ok_or("local count overflow")?;
            need(
                local_header <= 512,
                "actual local source+band edges exceed512 before ring allocation",
            )?;
        }
    }
    for p in band {
        need(
            p.iter().all(|v| v.is_finite())
                && p[0] >= 0.
                && p[1] >= 0.
                && p[0] <= width as f64
                && p[1] <= height as f64,
            "band domain",
        )?;
        w.tick_typed(1)?
    }
    simple(band, w)?;
    for r in protected {
        w.tick_typed(1)?;
        need(
            [r.x, r.y, r.width, r.height].iter().all(|v| v.is_finite())
                && r.x >= 0.
                && r.y >= 0.
                && r.width > 0.
                && r.height > 0.
                && r.x + r.width <= width as f64
                && r.y + r.height <= height as f64,
            "protection bounds",
        )?;
        geometry_need(
            GeometryRefusalKind::Protected,
            !overlap(bbox(band), [r.x, r.y, r.x + r.width, r.y + r.height]),
            "band protected",
        )?;
    }
    full_structure(es, fs, width, height, w)?;
    let gold_rings = arr(&fs[gold]["rings"], "Gold rings")?;
    let mut retired = BTreeSet::new();
    let mut holes = BTreeSet::new();
    let mut local = Vec::new();
    let first = whites[0];
    for &id in whites {
        w.tick_typed(1)?;
        need(
            fs[id]["fill"] == fs[first]["fill"]
                && f(&fs[id]["opacity"])?.to_bits() == f(&fs[first]["opacity"])?.to_bits()
                && fs[id]["fill"] != fs[gold]["fill"],
            "target material mismatch",
        )?;
        let rings = arr(&fs[id]["rings"], "White rings")?;
        need(rings.len() == 1, "White is not complete hole-free island")?;
        let refs = arr(&rings[0], "White ring")?;
        for r in refs {
            let e = &es[ui(&r["edge"])?];
            need(
                (idopt(&e["left"])? == Some(id) && idopt(&e["right"])? == Some(gold))
                    || (idopt(&e["right"])? == Some(id) && idopt(&e["left"])? == Some(gold)),
                "island nonunique Gold parent/frame/third material",
            )?;
            retired.insert(ui(&r["edge"])?);
        }
        let mut found = Vec::new();
        for (i, r) in gold_rings.iter().enumerate() {
            if same_ref_ring(refs, arr(r, "Gold references")?, w)? {
                found.push(i);
            }
        }
        need(
            found.len() == 1 && holes.insert(found[0]),
            "Gold island hole not exact reverse",
        )?;
        let p = ring_points(es, refs, w)?;
        simple(&p, w)?;
        for r in protected {
            w.tick_typed(p.len() + 1)?;
            geometry_need(
                GeometryRefusalKind::Protected,
                !overlap(bbox(&p), [r.x, r.y, r.x + r.width, r.y + r.height]),
                "island protected",
            )?;
        }
        local.push(p);
    }
    let local_count = local.iter().map(Vec::len).sum::<usize>() + band.len();
    need(
        local_count <= 512,
        "actual local source+band edges exceed512",
    )?;
    if mode != LocalMode::Union {
        validate_retired_scope(&local, es, gold_rings, &holes, &retired, width, height, w)?;
    }
    // No non-target boundary may intersect or be swallowed. This also preserves Gold microholes and third inks.
    for (i, e) in es.iter().enumerate() {
        if retired.contains(&i) {
            continue;
        }
        let p = points(e, w)?;
        for ab in p.windows(2) {
            for j in 0..band.len() {
                geometry_need(
                    GeometryRefusalKind::Intersection,
                    !intersects(ab[0], ab[1], band[j], band[(j + 1) % band.len()], w)?,
                    "band hits non-target source",
                )?;
            }
        }
        geometry_need(
            GeometryRefusalKind::Containment,
            !inside(p[0], band, w)?,
            "band engulfs non-target boundary/hole",
        )?;
    }
    // Gold union selected White is exactly the Gold ring set with these holes removed.
    // Do not trust declared White/Gold adjacency to prove physical enclosure.
    let mut domain = false;
    for (i, r) in gold_rings.iter().enumerate() {
        if holes.contains(&i) {
            continue;
        }
        if inside(band[0], &ring_points(es, arr(r, "Gold ring")?, w)?, w)? {
            domain = !domain
        }
    }
    geometry_need(
        GeometryRefusalKind::OutsideDomain,
        domain,
        "band outside Gold plus selected White domain",
    )?;
    let mut max_shift = 0f64;
    let mut quant = |r: &[P]| -> R<Vec<[i64; 2]>> {
        r.iter()
            .map(|p| {
                let a = [(p[0] * Q).round() as i64, (p[1] * Q).round() as i64];
                need(a.iter().all(|&v| v.abs() <= 1i64 << 40), "Q range")?;
                max_shift = max_shift.max((p[0] - a[0] as f64 / Q).hypot(p[1] - a[1] as f64 / Q));
                Ok(a)
            })
            .collect()
    };
    // 替换模式只量化新band；旧完整岛仅用于作用域/退休/保护/映射验证。
    let qlocal: Vec<_> = if mode == LocalMode::Union {
        local.iter().map(|p| quant(p)).collect::<R<_>>()?
    } else {
        Vec::new()
    };
    let qb = quant(band)?;
    w.tick_typed(4_000_000)?;
    let mut ow = momo_overlay_topology_probe::Work::default();
    let end = w.end;
    let cancel = w.cancel;
    let check = || Instant::now() > end || cancel.is_some_and(|c| c());
    ow.cancel = Some(&check);
    let result = momo_overlay_topology_probe::apply_patch(&qlocal, &[], &[qb], &mut ow)?;
    w.tick_typed(1)?;
    geometry_need(
        GeometryRefusalKind::Topology,
        result.foreground.len() == 1 && result.foreground[0].len() == 1,
        if mode == LocalMode::Union {
            "Union did not form one hole-free island"
        } else {
            "replacement band did not form one hole-free island"
        },
    )?;
    let rr = &result.foreground[0][0];
    w.tick_typed(rr.len() + 1)?;
    let mut joined: Vec<P> = rr
        .iter()
        .map(|e| [e.a[0] as f64 / Q, e.a[1] as f64 / Q])
        .collect();
    simple(&joined, w)?;
    // 量化可把原本未接触保护区的点移进去；最终几何仍须服从原保护快照。
    if !protected.is_empty() {
        w.tick_typed(joined.len() + 1)?;
        let bounds = bbox(&joined);
        for r in protected {
            w.tick_typed(1)?;
            geometry_need(
                GeometryRefusalKind::Protected,
                !overlap(bounds, [r.x, r.y, r.x + r.width, r.y + r.height]),
                if mode == LocalMode::Union {
                    "quantized Union protected"
                } else {
                    "quantized replacement protected"
                },
            )?;
        }
    }
    // Recheck the quantized result against every non-retired source, not only pre-quantization band.
    for (i, e) in es.iter().enumerate() {
        if retired.contains(&i) {
            continue;
        }
        let p = points(e, w)?;
        for ab in p.windows(2) {
            for j in 0..joined.len() {
                geometry_need(
                    GeometryRefusalKind::Intersection,
                    !intersects(ab[0], ab[1], joined[j], joined[(j + 1) % joined.len()], w)?,
                    if mode == LocalMode::Union {
                        "quantized Union contacts non-target source"
                    } else {
                        "quantized replacement contacts non-target source"
                    },
                )?;
            }
        }
        geometry_need(
            GeometryRefusalKind::Containment,
            !inside(p[0], &joined, w)?,
            if mode == LocalMode::Union {
                "quantized Union engulfs old hole"
            } else {
                "quantized replacement engulfs old hole"
            },
        )?;
    }
    // Match the original White orientation; integer overlay ring order is not source authority.
    if area_sign(&local[0], w)? != area_sign(&joined, w)? {
        joined.reverse();
    }
    w.tick_typed(fs.len() + es.len() + rr.len() * 16 + result.sources.len() * 16 + 1)?;
    let mut fmap = vec![0; fs.len()];
    let mut nf = Vec::new();
    for (i, face) in fs.iter().enumerate() {
        w.tick_typed(1)?;
        if selected.contains(&i) && i != first {
            continue;
        }
        fmap[i] = nf.len();
        finite_json(face, w)?;
        nf.push(face.clone())
    }
    let white_new = fmap[first];
    for &id in whites {
        fmap[id] = white_new
    }
    let gold_new = fmap[gold];
    let mut emap = vec![None; es.len()];
    let mut ne = Vec::new();
    for (i, e) in es.iter().enumerate() {
        w.tick_typed(1)?;
        if retired.contains(&i) {
            continue;
        }
        finite_json(e, w)?;
        let mut e = e.clone();
        emap[i] = Some(ne.len());
        e["id"] = json!(ne.len());
        for side in ["left", "right"] {
            if let Some(id) = idopt(&e[side])? {
                e[side] = json!(fmap[id]);
            }
        }
        ne.push(e)
    }
    for face in &mut nf {
        let old = ui(&face["id"])?;
        face["id"] = json!(fmap[old]);
        if old == first {
            continue;
        }
        let mut rings = Vec::new();
        for (ri, ring) in arr(&face["rings"], "ring")?.iter().enumerate() {
            if old == gold && holes.contains(&ri) {
                continue;
            }
            let mut r = ring.clone();
            for x in r.as_array_mut().unwrap() {
                x["edge"] = json!(emap[ui(&x["edge"])?].ok_or("unexpected retired reference")?);
            }
            rings.push(r)
        }
        face["rings"] = json!(rings);
    }
    let new_edge = ne.len();
    let maxnode = es
        .iter()
        .flat_map(|e| {
            [
                e["startNode"].as_u64().unwrap(),
                e["endNode"].as_u64().unwrap(),
            ]
        })
        .max()
        .unwrap_or(0);
    let node = maxnode.checked_add(1).ok_or("node overflow")?;
    joined.push(joined[0]);
    let newpoints: Vec<_> = joined.iter().map(|p| json!({"x":p[0],"y":p[1]})).collect();
    ne.push(json!({"id":new_edge,"left":white_new,"right":gold_new,"startNode":node,"endNode":node,"closed":true,"sourcePoints":newpoints,"fit":null,"fitStatus":"unfitted-new-source"}));
    nf[white_new]["rings"] = json!([[{"edge":new_edge,"reverse":false}]]);
    nf[gold_new]["rings"]
        .as_array_mut()
        .unwrap()
        .push(json!([{"edge":new_edge,"reverse":true}]));
    let total: usize = ne
        .iter()
        .map(|e| e["sourcePoints"].as_array().unwrap().len() - 1)
        .sum();
    need(total <= 250_000, "whole proposal source segment250k")?;
    w.tick_typed(ne.len() + nf.len() + 1)?;
    if mode != LocalMode::Union {
        w.tick_typed(whites.len() + 8)?;
    }
    let mut proposal = Proposal {
        untrusted: true,
        source_approved: false,
        parent_sha256: parent.sha.clone(),
        graph: json!({"width":width,"height":height,"edges":ne,"faces":nf}),
        old_edge_to_new: emap,
        old_face_to_new: fmap,
        retired_edges: retired.into_iter().collect(),
        retired_faces: whites.iter().copied().filter(|&i| i != first).collect(),
        lineage: json!({"newEdge":new_edge,"oldWhiteFaces":whites,"overlaySources":result.sources.iter().map(|s|json!({"role":format!("{:?}",s.role),"ring":s.ring,"edge":s.edge,"a":s.a,"b":s.b})).collect::<Vec<_>>(),"newSegments":rr.iter().map(|e|json!({"a":e.a,"b":e.b,"sourceBitset":e.provenance.0})).collect::<Vec<_>>()}),
        quantization: json!({"recipe":if mode == LocalMode::Union {"local-Q2^20-nearest-only-retired-islands-and-band-v1"} else {"local-Q2^20-nearest-band-only-measured-replacement-v1"},"maxInputShift":max_shift,"outputIntersectionErrorBound":null,"unaffectedGeometryQuantized":false}),
        work_used: w.used,
        pending_gates: if mode == LocalMode::Union {
            vec![
                "full original worker source/Fit error+typed topology not executed".into(),
                "new Source7 PNG replay/marker not implemented".into(),
                "Union may preserve old island bulges; not a replacement/refinement claim".into(),
            ]
        } else {
            vec![
                "original RGBA measurement and complete49/25 records not replayed".into(),
                "full changed-pixel support RGB forward non-worsening not checked".into(),
                "original-image contour and confirmed-keypoint bounds not measured".into(),
                "full worker Document/source+Fit typed topology not executed".into(),
                "micro-feature guard and final per-ring area +/-5% not executed".into(),
                "final mature R5 fitting and target-software visual review not executed".into(),
                "design endpoints unknown; caller band is not source authority".into(),
                "new PNG replay/marker not implemented".into(),
            ]
        },
        measured_replacement: if mode != LocalMode::Union {
            Some(MeasuredReplacement {
                recipe: if mode == LocalMode::MeasuredReplacement32Separated {
                    MEASURED_SEPARATED_RECIPE
                } else if mode == LocalMode::MeasuredReplacement32 {
                    "local-complete-islands-measured-band-replacement32-v1"
                } else {
                    "local-complete-islands-measured-band-replacement-v1"
                },
                input_white_faces: whites.to_vec(),
                expected_component_change: [whites.len(), 1],
                geometry_only: true,
                measurement_replayed: false,
                forward_checked: false,
                separation_predicate: (mode == LocalMode::MeasuredReplacement32Separated).then(
                    || MeasuredSeparationIdentity {
                        version: 2,
                        predicate: MEASURED_SEPARATED_PREDICATE,
                        physical_width_approved: false,
                        design_endpoints_approved: false,
                        quality_accepted: false,
                    },
                ),
            })
        } else {
            None
        },
    };
    w.tick_typed(1)?;
    proposal.work_used = w.used;
    Ok(proposal)
}

pub const MEASURED_SEPARATED_RECIPE: &str =
    "local-complete-islands-measured-band-replacement32-separated-v2";
pub const MEASURED_SEPARATED_PREDICATE: &str =
    "outward-binary64-strict-either-supporting-line-separation-v2";
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredSeparationIdentity {
    pub version: u32,
    pub predicate: &'static str,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
}

/// 显式派生策略；所有Result路径恢复旧策略，parent错误不改写或吞掉。
pub fn propose_measured_replacement32_separated(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> LegacyResult<Proposal> {
    let previous = w.separated_predicate;
    w.separated_predicate = true;
    let result = propose_inner(
        parent,
        gold,
        whites,
        band,
        protected,
        w,
        LocalMode::MeasuredReplacement32Separated,
    );
    w.separated_predicate = previous;
    result.map_err(|e| e.to_string())
}

// 与旧orient逐项相同的区间和16 tick；仅把几何不确定显式变成None。
// parent/local错误及overflow始终Err，不按String内容分类。
fn measured_orientation(a: P, b: P, c: P, w: &mut Work<'_>) -> R<Option<i8>> {
    w.tick_typed(16)?;
    let x = mul(sub(b[0], a[0]), sub(c[1], a[1]));
    let y = mul(sub(b[1], a[1]), sub(c[0], a[0]));
    let lo = (x.0 - y.1).next_down();
    let hi = (x.1 - y.0).next_up();
    need(lo.is_finite() && hi.is_finite(), "predicate overflow")?;
    Ok(if lo > 0. {
        Some(1)
    } else if hi < 0. {
        Some(-1)
    } else {
        None
    })
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum SegmentRelation {
    Disjoint,
    Cross,
    Unknown,
}
fn measured_segment_relation(a: P, b: P, c: P, d: P, w: &mut Work<'_>) -> R<SegmentRelation> {
    w.tick_typed(1)?;
    if !overlap(bbox(&[a, b]), bbox(&[c, d])) {
        return Ok(SegmentRelation::Disjoint);
    }
    let x = measured_orientation(a, b, c, w)?;
    let y = measured_orientation(a, b, d, w)?;
    if matches!((x,y),(Some(u),Some(v)) if u==v) {
        return Ok(SegmentRelation::Disjoint);
    }
    let z = measured_orientation(c, d, a, w)?;
    let t = measured_orientation(c, d, b, w)?;
    if matches!((z,t),(Some(u),Some(v)) if u==v) {
        return Ok(SegmentRelation::Disjoint);
    }
    Ok(match (x, y, z, t) {
        (Some(x), Some(y), Some(z), Some(t)) if x != y && z != t => SegmentRelation::Cross,
        _ => SegmentRelation::Unknown,
    })
}
fn intersects(a: P, b: P, c: P, d: P, w: &mut Work<'_>) -> R<bool> {
    if !w.separated_predicate {
        return intersects_legacy(a, b, c, d, w);
    }
    match measured_segment_relation(a, b, c, d, w)? {
        SegmentRelation::Disjoint => Ok(false),
        SegmentRelation::Cross => Ok(true),
        SegmentRelation::Unknown => Err(Failure::geometry(
            GeometryRefusalKind::UncertainOrTouching,
            "uncertain or touching local geometry",
        )),
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum MeasuredBandPairRelation {
    Disjoint,
    Conflict,
    Unknown,
}
fn measured_strict_inside(p: P, r: &[P], w: &mut Work<'_>) -> R<Option<bool>> {
    // 先显式排除位于有限边上的不确定点，水平边亦不能算严格内部。
    for i in 0..r.len() {
        w.tick_typed(1)?;
        let (a, b) = (r[i], r[(i + 1) % r.len()]);
        if overlap(bbox(&[p]), bbox(&[a, b])) && measured_orientation(a, b, p, w)?.is_none() {
            return Ok(None);
        }
    }
    let mut yes = false;
    for i in 0..r.len() {
        w.tick_typed(1)?;
        let (a, b) = (r[i], r[(i + 1) % r.len()]);
        if (a[1] > p[1]) != (b[1] > p[1]) {
            let Some(s) = measured_orientation(a, b, p, w)? else {
                return Ok(None);
            };
            if (s > 0) == (b[1] > a[1]) {
                yes = !yes
            }
        }
    }
    Ok(Some(yes))
}
// 两个完整输入必须先过结构/坐标门；几何阶段不能短路隐藏另一个ring的非法输入。
fn measured_pair_preflight(a: &[P], b: &[P], w: &mut Work<'_>) -> R<()> {
    w.tick_typed(1)?;
    need(
        (3..=512).contains(&a.len()) && (3..=512).contains(&b.len()),
        "measured pair ring header",
    )?;
    for ring in [a, b] {
        for p in ring {
            w.tick_typed(1)?;
            need(
                p.iter().all(|v| v.is_finite() && v.abs() <= 16386.),
                "measured pair coordinate",
            )?;
        }
    }
    Ok(())
}
fn measured_ring_valid(r: &[P], w: &mut Work<'_>) -> R<bool> {
    for i in 0..r.len() {
        w.tick_typed(1)?;
        if eq(r[i], r[(i + 1) % r.len()]) {
            return Ok(false);
        }
        for j in i + 1..r.len() {
            if j == i + 1 || (i == 0 && j == r.len() - 1) {
                continue;
            }
            if measured_segment_relation(r[i], r[(i + 1) % r.len()], r[j], r[(j + 1) % r.len()], w)?
                != SegmentRelation::Disjoint
            {
                return Ok(false);
            }
        }
    }
    // 非零面积与旧区间计算一致，但不把几何Unknown和parent Err混为一谈。
    let mut sum = I(0., 0.);
    let o = r[0];
    for i in 1..r.len() - 1 {
        w.tick_typed(20)?;
        let a = mul(sub(r[i][0], o[0]), sub(r[i + 1][1], o[1]));
        let b = mul(sub(r[i][1], o[1]), sub(r[i + 1][0], o[0]));
        sum = I(
            (sum.0 + (a.0 - b.1).next_down()).next_down(),
            (sum.1 + (a.1 - b.0).next_up()).next_up(),
        );
    }
    need(
        sum.0.is_finite() && sum.1.is_finite(),
        "measured pair area overflow",
    )?;
    Ok(sum.0 > 0. || sum.1 < 0.)
}
fn classify_pair_inner(a: &[P], b: &[P], w: &mut Work<'_>) -> R<MeasuredBandPairRelation> {
    w.tick_typed(1)?;
    measured_pair_preflight(a, b, w)?;
    if !measured_ring_valid(a, w)? || !measured_ring_valid(b, w)? {
        return Ok(MeasuredBandPairRelation::Unknown);
    }
    if !overlap(bbox(a), bbox(b)) {
        return Ok(MeasuredBandPairRelation::Disjoint);
    }
    let mut uncertain = false;
    for i in 0..a.len() {
        for j in 0..b.len() {
            match measured_segment_relation(
                a[i],
                a[(i + 1) % a.len()],
                b[j],
                b[(j + 1) % b.len()],
                w,
            )? {
                SegmentRelation::Cross => return Ok(MeasuredBandPairRelation::Conflict),
                SegmentRelation::Unknown => uncertain = true,
                SegmentRelation::Disjoint => (),
            }
        }
    }
    if uncertain {
        return Ok(MeasuredBandPairRelation::Unknown);
    }
    let x = measured_strict_inside(a[0], b, w)?;
    let y = measured_strict_inside(b[0], a, w)?;
    Ok(match (x, y) {
        (Some(true), _) | (_, Some(true)) => MeasuredBandPairRelation::Conflict,
        (Some(false), Some(false)) => MeasuredBandPairRelation::Disjoint,
        _ => MeasuredBandPairRelation::Unknown,
    })
}
/// 只读完整有界band对；bbox相交不等于Conflict，严格包含才证明重叠。
pub fn classify_measured_band_pair(
    a: &[P],
    b: &[P],
    w: &mut Work<'_>,
) -> LegacyResult<MeasuredBandPairRelation> {
    let result = classify_pair_inner(a, b, w).map_err(|e| e.to_string())?;
    w.tick(1)?;
    Ok(result)
}
