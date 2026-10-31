//! 自动White孤岛→既有native ridge链→条件band。不是PNG replay或Source7证书。
use ridge::{
    Batch,
    gaussian::{self, Work},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
pub const VERSION: &str = "native-bright-island-band-generator-v4-core256-unpruned-sparse16";
pub mod background_lmeds;
pub mod calibrated_whole;
pub mod measured_candidates;
pub use measured_candidates::generate_measured_candidates_whole;
pub mod merge;
pub mod whole;
#[derive(Debug)]
pub enum Error {
    Header(&'static str),
    Resource(gaussian::Error),
    Native(ridge::ProposalError),
    Width(width::Fatal),
}
impl From<gaussian::Error> for Error {
    fn from(e: gaussian::Error) -> Self {
        Self::Resource(e)
    }
}
type R<T> = Result<T, Error>;
type P = [f64; 2];
#[derive(Debug, Clone, Copy)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
pub struct Options<'a> {
    pub protected: &'a [Rect],
    pub protect_details: bool,
}
#[derive(Debug, Clone)]
pub struct Island {
    pub face: usize,
    pub parent: usize,
    pub ring: Vec<P>,
    pub source_edges: Vec<usize>,
    pub source_segments: usize,
    pub bbox: [f64; 4],
    pub fill: [u8; 3],
    pub parent_fill: [u8; 3],
    pub parent_hole: usize,
}
#[derive(Debug, Clone)]
pub struct Skipped {
    pub face: usize,
    pub reason: &'static str,
}
#[derive(Debug, Clone)]
pub struct WidthInput {
    pub raw_id: usize,
    pub gray25: [f64; 25],
    pub pixel_ids: [u64; 25],
    pub origin: P,
    pub axis: P,
    pub normal: P,
    pub background: [f64; 3],
}
#[derive(Debug)]
pub struct ComponentRecord {
    pub raw_ids: Vec<usize>,
    pub associated_white_faces: Vec<usize>,
    pub reason: &'static str,
    pub width_inputs: Vec<WidthInput>,
    pub observations: Vec<width::Outcome<width::Observation>>,
}
#[derive(Debug)]
pub struct BandProposal {
    pub parent_face: usize,
    pub white_faces: Vec<usize>,
    pub chain_raw_ids: Vec<usize>,
    pub width_inputs: Vec<WidthInput>,
    pub observations: Vec<width::Outcome<width::Observation>>,
    pub band_raw: width::Band,
    pub band_svg: Vec<P>,
    pub conditional_assumptions: Vec<&'static str>,
}
#[derive(Debug)]
pub struct Generated {
    pub version: &'static str,
    pub parent_bytes_sha256: String,
    pub rgba_sha256: String,
    pub declared_parent_source_hash: String,
    pub style_sha256: String,
    pub style: Value,
    pub protect_details: bool,
    pub islands: Vec<Island>,
    pub skipped: Vec<Skipped>,
    pub targets: Vec<[usize; 2]>,
    pub batch: Option<Batch>,
    pub native_batches: Vec<Batch>,
    pub native_group_targets: Vec<Vec<[usize; 2]>>,
    pub exact_duplicate_records: usize,
    pub native_local_to_global: Vec<Vec<usize>>,
    pub unknown: Vec<ComponentRecord>,
    pub proposals: Vec<BandProposal>,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub quality_accepted: bool,
}
struct Shared<'a, W: Work> {
    parent: &'a mut W,
    local: gaussian::Budget,
}
impl<W: Work> Work for Shared<'_, W> {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.parent.charge(n)?;
        self.local.charge(n)
    }
}
struct WidthWork<'a, W: Work>(&'a mut W);
impl<W: Work> width::Work for WidthWork<'_, W> {
    fn tick(&mut self) -> Result<(), width::Fatal> {
        self.0
            .charge(1)
            .map_err(|_| width::Fatal("shared generator budget/cancel"))
    }
}
fn need(b: bool, s: &'static str) -> R<()> {
    if b { Ok(()) } else { Err(Error::Header(s)) }
}
fn ui(v: &Value) -> R<usize> {
    v.as_u64()
        .and_then(|x| usize::try_from(x).ok())
        .ok_or(Error::Header("integer field"))
}
fn arr(v: &Value) -> R<&Vec<Value>> {
    v.as_array().ok_or(Error::Header("array field"))
}
fn num(v: &Value) -> R<f64> {
    let x = v.as_f64().ok_or(Error::Header("number"))?;
    need(x.is_finite(), "finite")?;
    Ok(x)
}
fn point(v: &Value) -> R<P> {
    Ok([num(&v["x"])?, num(&v["y"])?])
}
fn eq(a: P, b: P) -> bool {
    a[0].to_bits() == b[0].to_bits() && a[1].to_bits() == b[1].to_bits()
}
fn fill(v: &Value) -> Option<[u8; 3]> {
    if v["opacity"].as_f64()? != 1. {
        return None;
    }
    let s = v["fill"].as_str()?;
    let h = s.strip_prefix('#')?;
    if !h.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    match h.len() {
        4 => {
            if h.as_bytes()[3].to_ascii_lowercase() != b'f' {
                return None;
            }
            Some([
                u8::from_str_radix(&h[0..1], 16).ok()? * 17,
                u8::from_str_radix(&h[1..2], 16).ok()? * 17,
                u8::from_str_radix(&h[2..3], 16).ok()? * 17,
            ])
        }
        3 => {
            let z: Vec<_> = h
                .chars()
                .map(|c| c.to_digit(16).map(|x| x as u8 * 17))
                .collect();
            Some([z[0]?, z[1]?, z[2]?])
        }
        6 => Some([
            u8::from_str_radix(&h[0..2], 16).ok()?,
            u8::from_str_radix(&h[2..4], 16).ok()?,
            u8::from_str_radix(&h[4..6], 16).ok()?,
        ]),
        8 => {
            if &h[6..8] != "ff" && &h[6..8] != "FF" {
                return None;
            }
            Some([
                u8::from_str_radix(&h[0..2], 16).ok()?,
                u8::from_str_radix(&h[2..4], 16).ok()?,
                u8::from_str_radix(&h[4..6], 16).ok()?,
            ])
        }
        _ => None,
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
        |b, p| {
            [
                b[0].min(p[0]),
                b[1].min(p[1]),
                b[2].max(p[0]),
                b[3].max(p[1]),
            ]
        },
    )
}
fn overlap(a: [f64; 4], r: Rect) -> bool {
    a[0] <= r.x + r.width && r.x <= a[2] && a[1] <= r.y + r.height && r.y <= a[3]
}
fn refs<W: Work>(v: &Value, w: &mut W) -> R<Vec<(usize, bool)>> {
    let a = arr(v)?;
    w.charge(a.len() as u64 + 1)?;
    a.iter()
        .map(|r| {
            Ok((
                ui(&r["edge"])?,
                r["reverse"].as_bool().ok_or(Error::Header("reverse"))?,
            ))
        })
        .collect()
}
fn inverse_hole(a: &[(usize, bool)], b: &[(usize, bool)]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let inv: Vec<_> = a.iter().rev().map(|&(id, r)| (id, !r)).collect();
    (0..a.len()).any(|shift| (0..a.len()).all(|k| inv[k] == b[(k + shift) % a.len()]))
}
fn ring<W: Work>(rr: &[(usize, bool)], edges: &[Value], w: &mut W) -> R<Vec<P>> {
    let mut out = vec![];
    for &(id, rev) in rr {
        let e = edges.get(id).ok_or(Error::Header("edge ref"))?;
        let pp = arr(&e["sourcePoints"])?;
        w.charge(pp.len() as u64 * 4 + 1)?;
        let iter: Box<dyn Iterator<Item = &Value>> = if rev {
            Box::new(pp.iter().rev())
        } else {
            Box::new(pp.iter())
        };
        let p: Vec<P> = iter.map(point).collect::<R<_>>()?;
        if let Some(last) = out.last() {
            need(eq(*last, p[0]), "exact source seam")?;
            out.pop();
        }
        out.extend(p)
    }
    need(
        out.len() >= 4 && eq(out[0], *out.last().unwrap()),
        "exact closed ring",
    )?;
    out.pop();
    Ok(out)
}
fn parent_preflight<W: Work>(d: &Value, width: usize, height: usize, w: &mut W) -> R<()> {
    need(
        ui(&d["schemaVersion"])? == 1
            && ui(&d["coordinateVersion"])? == 1
            && ui(&d["flatProfile"]["version"])? == 4
            && ui(&d["width"])? == width
            && ui(&d["height"])? == height,
        "Source4 parent dimensions/schema",
    )?;
    let es = arr(&d["edges"])?;
    let fs = arr(&d["faces"])?;
    need(es.len() <= 40_000 && fs.len() <= 20_000, "parent count")?;
    let mut total = 0usize;
    for (i, e) in es.iter().enumerate() {
        w.charge(1)?;
        need(ui(&e["id"])? == i, "dense edges")?;
        let pp = arr(&e["sourcePoints"])?;
        let ff = arr(&e["fit"]["segments"])?;
        need(
            (2..=100_000).contains(&pp.len()) && !ff.is_empty(),
            "source/Fit count",
        )?;
        total = total
            .checked_add(pp.len() + ff.len())
            .ok_or(Error::Header("count overflow"))?;
        need(total <= 2_000_000, "2MsourceFit")?;
        for p in pp {
            w.charge(4)?;
            let p = point(p)?;
            need(
                p[0] >= 0. && p[1] >= 0. && p[0] <= width as f64 && p[1] <= height as f64,
                "point domain",
            )?;
        }
        for side in ["left", "right"] {
            if !e[side].is_null() {
                need(ui(&e[side])? < fs.len(), "face side")?
            }
        }
    }
    let mut totalrefs = 0usize;
    for (i, f) in fs.iter().enumerate() {
        w.charge(1)?;
        need(ui(&f["id"])? == i, "dense faces")?;
        let opacity = num(&f["opacity"])?;
        need((0.0..=1.).contains(&opacity), "face opacity")?;
        for r in arr(&f["rings"])? {
            let r = arr(r)?;
            totalrefs = totalrefs
                .checked_add(r.len())
                .ok_or(Error::Header("ref overflow"))?;
            need(totalrefs <= 2 * es.len(), "ref2E")?;
            for r in r {
                w.charge(2)?;
                need(
                    ui(&r["edge"])? < es.len() && r["reverse"].is_boolean(),
                    "reference",
                )?;
            }
        }
    }
    Ok(())
}
fn near_reference<W: Work>(p: P, island: &Island, w: &mut W) -> R<bool> {
    let mut inside = false;
    let mut nearest = f64::INFINITY;
    for k in 0..island.ring.len() {
        w.charge(32)?;
        let (a, b) = (island.ring[k], island.ring[(k + 1) % island.ring.len()]);
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let den = dx * dx + dy * dy;
        if den == 0. {
            return Err(Error::Header("zero island edge"));
        }
        let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / den).clamp(0., 1.);
        nearest = nearest.min((p[0] - (a[0] + t * dx)).hypot(p[1] - (a[1] + t * dy)));
        if (a[1] > p[1]) != (b[1] > p[1])
            && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]
        {
            inside = !inside
        }
    }
    Ok(inside || nearest <= 1.)
}
fn near<W: Work>(p: P, island: &Island, w: &mut W) -> R<bool> {
    // 删除无法覆盖长边投影消去误差的bbox早拒；原距离/inside参考逐字不变。
    // 保留既有保守dispatch计费，不以删除优化抬高资源上限。
    w.charge(12)?;
    near_reference(p, island, w)
}

#[derive(Clone, Copy, PartialEq)]
enum Policy {
    Legacy,
    Whole,
}
struct Prepared {
    out: Generated,
    gray: Vec<f64>,
    document: Value,
}
fn prepare<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent: &[u8],
    options: &Options,
    w: &mut W,
) -> R<Prepared> {
    w.charge(1)?;
    let count = width
        .checked_mul(height)
        .ok_or(Error::Header("size overflow"))?;
    need(
        width > 0
            && height > 0
            && width <= 16384
            && height <= 16384
            && count <= 8_000_000
            && rgba.len() == count.checked_mul(4).ok_or(Error::Header("rgba size"))?
            && parent.len() <= 64_000_000
            && options.protected.len() <= 256,
        "RGBA/parent header",
    )?;
    for r in options.protected {
        w.charge(8)?;
        need(
            [r.x, r.y, r.width, r.height].iter().all(|x| x.is_finite())
                && r.x >= 0.
                && r.y >= 0.
                && r.width > 0.
                && r.height > 0.
                && r.x + r.width <= width as f64
                && r.y + r.height <= height as f64,
            "protection",
        )?;
    }
    w.charge(parent.len() as u64 + 1)?;
    let d: Value = serde_json::from_slice(parent).map_err(|_| Error::Header("parent JSON"))?;
    parent_preflight(&d, width, height, w)?;
    let source = d["sourceHash"]
        .as_str()
        .ok_or(Error::Header("sourceHash"))?;
    need(
        source.len() == 64 && source.bytes().all(|b| b.is_ascii_hexdigit()),
        "sourceHash format",
    )?;
    let es = arr(&d["edges"])?;
    let fs = arr(&d["faces"])?;
    w.charge(fs.len() as u64 * 2 + 1)?;
    let style = Value::Array(
        fs.iter()
            .map(|f| serde_json::json!({"id":f["id"],"fill":f["fill"],"opacity":f["opacity"]}))
            .collect(),
    );
    let style_bytes = serde_json::to_vec(&style).map_err(|_| Error::Header("style"))?;
    w.charge(style_bytes.len() as u64)?;
    let mut out = Generated {
        version: VERSION,
        parent_bytes_sha256: format!("{:x}", Sha256::digest(parent)),
        rgba_sha256: String::new(),
        declared_parent_source_hash: source.into(),
        style_sha256: format!("{:x}", Sha256::digest(&style_bytes)),
        style,
        protect_details: options.protect_details,
        islands: vec![],
        skipped: vec![],
        targets: vec![],
        batch: None,
        native_batches: vec![],
        native_group_targets: vec![],
        exact_duplicate_records: 0,
        native_local_to_global: vec![],
        unknown: vec![],
        proposals: vec![],
        source_approved: false,
        physical_width_approved: false,
        quality_accepted: false,
    };
    for (i, f) in fs.iter().enumerate() {
        w.charge(1)?;
        let Some(c) = fill(f) else {
            out.skipped.push(Skipped {
                face: i,
                reason: "nonopaque/unsupported fill",
            });
            continue;
        };
        if c.iter().any(|x| *x < 250) {
            out.skipped.push(Skipped {
                face: i,
                reason: "not White>=250",
            });
            continue;
        }
        let rs = arr(&f["rings"])?;
        if rs.len() != 1 {
            out.skipped.push(Skipped {
                face: i,
                reason: "White not single ring",
            });
            continue;
        }
        let rr = refs(&rs[0], w)?;
        let mut parents = BTreeSet::new();
        let mut segs = 0usize;
        for &(id, _) in &rr {
            w.charge(2)?;
            let e = &es[id];
            let l = if e["left"].is_null() {
                None
            } else {
                Some(ui(&e["left"])?)
            };
            let r = if e["right"].is_null() {
                None
            } else {
                Some(ui(&e["right"])?)
            };
            let other = if l == Some(i) {
                r
            } else if r == Some(i) {
                l
            } else {
                return Err(Error::Header("White side mismatch"));
            };
            parents.insert(other);
            segs = segs
                .checked_add(arr(&e["sourcePoints"])?.len() - 1)
                .ok_or(Error::Header("segment count"))?;
        }
        if parents.len() != 1 || parents.contains(&None) {
            out.skipped.push(Skipped {
                face: i,
                reason: "frame/multiple parents",
            });
            continue;
        }
        let parent_id = parents.first().unwrap().unwrap();
        let Some(bg) = fill(&fs[parent_id]) else {
            out.skipped.push(Skipped {
                face: i,
                reason: "parent not opaque8bit",
            });
            continue;
        };
        if bg.iter().map(|x| *x as u32).sum::<u32>() >= c.iter().map(|x| *x as u32).sum::<u32>() {
            out.skipped.push(Skipped {
                face: i,
                reason: "parent not darker",
            });
            continue;
        }
        if segs > 502 {
            out.skipped.push(Skipped {
                face: i,
                reason: "White source>B512 room",
            });
            continue;
        }
        let mut holes = vec![];
        for (hi, hole) in arr(&fs[parent_id]["rings"])?.iter().enumerate().skip(1) {
            let hr = refs(hole, w)?;
            w.charge((rr.len() * hr.len() + 1) as u64)?;
            if inverse_hole(&rr, &hr) {
                holes.push(hi)
            }
        }
        if holes.len() != 1 {
            out.skipped.push(Skipped {
                face: i,
                reason: "no unique reverse parent hole",
            });
            continue;
        }
        let poly = ring(&rr, es, w)?;
        let bb = bbox(&poly);
        w.charge(options.protected.len() as u64 + 1)?;
        if options.protected.iter().any(|r| overlap(bb, *r)) {
            out.skipped.push(Skipped {
                face: i,
                reason: "protected White",
            });
            continue;
        }
        out.islands.push(Island {
            face: i,
            parent: parent_id,
            ring: poly,
            source_edges: rr.iter().map(|r| r.0).collect(),
            source_segments: segs,
            bbox: bb,
            fill: c,
            parent_fill: bg,
            parent_hole: holes[0],
        });
    }
    // opaque验证与gray转换全部来自本次caller原RGBA，不修改或clip。
    w.charge(count as u64)?;
    let mut gray = Vec::with_capacity(count);
    for p in rgba.chunks_exact(4) {
        w.charge(5)?;
        need(p[3] == 255, "original must be opaque RGBA")?;
        gray.push(((p[0] as u32 + p[1] as u32 + p[2] as u32) as f64 / 3.) / 255.);
    }
    w.charge(rgba.len() as u64)?;
    out.rgba_sha256 = format!("{:x}", Sha256::digest(rgba));
    let mut targets = BTreeSet::new();
    for island in &out.islands {
        let b = island.bbox;
        let x0 = ((b[0] - 0.5).floor().max(0.) as usize).min(width - 1) / 16 * 16;
        let y0 = ((b[1] - 0.5).floor().max(0.) as usize).min(height - 1) / 16 * 16;
        let x1 = ((b[2] - 0.5).floor().max(0.) as usize).min(width - 1) / 16 * 16;
        let y1 = ((b[3] - 0.5).floor().max(0.) as usize).min(height - 1) / 16 * 16;
        for y in (y0..=y1).step_by(16) {
            for x in (x0..=x1).step_by(16) {
                w.charge(16)?;
                targets.insert((y, x));
                need(
                    targets.len() <= merge::MAX_TOTAL_CORES,
                    "all island cores exceed4096",
                )?;
            }
        }
    }
    out.targets = targets.into_iter().map(|(y, x)| [x, y]).collect();
    Ok(Prepared {
        out,
        gray,
        document: d,
    })
}
fn complete<W: Work>(
    prepared: Prepared,
    width: usize,
    height: usize,
    options: &Options,
    w: &mut W,
    policy: Policy,
) -> R<Generated> {
    complete_mode(prepared, width, height, options, w, policy, None)
}
fn complete_mode<W: Work>(
    prepared: Prepared,
    width: usize,
    height: usize,
    options: &Options,
    w: &mut W,
    policy: Policy,
    mut measurement: Option<&mut calibrated_whole::Context>,
) -> R<Generated> {
    let measured_only = measurement
        .as_ref()
        .is_some_and(|c| c.candidate_sink.is_some());
    let Prepared {
        mut out,
        gray,
        document: d,
    } = prepared;
    let es = arr(&d["edges"])?;
    if out.targets.is_empty() {
        w.charge(1)?;
        return Ok(out);
    }
    let (native_batches, groups, merged) = match policy {
        Policy::Legacy => merge::produce_grouped(&gray, width, height, &out.targets, w)?,
        Policy::Whole => {
            if let Some(ledger) = measurement.as_deref_mut().and_then(|c| c.borrowed.as_mut()) {
                merge::produce_whole_grouped_borrowed(
                    &gray,
                    width,
                    height,
                    &out.targets,
                    w,
                    ledger,
                )?
            } else {
                merge::produce_whole_grouped(&gray, width, height, &out.targets, w)?
            }
        }
    };
    out.native_batches = native_batches;
    if let Some(context) = measurement.as_deref_mut() {
        context.prepare_native(&out.native_batches, w)?;
    }
    out.native_group_targets = groups;
    out.exact_duplicate_records = merged.duplicates;
    out.native_local_to_global = merged.local_to_global;
    let batch = merged.batch;
    need(
        batch.guide_edges.len()
            <= if policy == Policy::Legacy {
                2048
            } else {
                ridge::MAX_EDGES
            },
        if policy == Policy::Legacy {
            "guide edges2048"
        } else {
            "whole guide400k"
        },
    )?;
    let mut cells = BTreeSet::new();
    for (i, p) in batch.raw.iter().enumerate() {
        w.charge(20)?;
        need(
            p.id == i && cells.insert(p.cell),
            "raw identity/globalcell duplicate",
        )?;
    }
    let mut graph: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for &[a, b] in &batch.guide_edges {
        w.charge(16)?;
        need(
            a < batch.raw.len()
                && b < batch.raw.len()
                && a != b
                && batch.raw[a].point.is_some()
                && batch.raw[b].point.is_some(),
            "guide identity",
        )?;
        graph.entry(a).or_default().push(b);
        graph.entry(b).or_default().push(a);
    }
    let mut seen = BTreeSet::new();
    let mut sampled = 0usize;
    for &start in graph.keys() {
        w.charge(16)?;
        if seen.contains(&start) {
            continue;
        }
        let mut stack = vec![start];
        let mut comp = vec![];
        while let Some(id) = stack.pop() {
            w.charge(16)?;
            if !seen.insert(id) {
                continue;
            }
            comp.push(id);
            for &v in &graph[&id] {
                w.charge(1)?;
                if !seen.contains(&v) {
                    stack.push(v)
                }
            }
        }
        comp.sort_unstable();
        let ends: Vec<_> = comp
            .iter()
            .copied()
            .filter(|i| graph[i].len() == 1)
            .collect();
        w.charge(comp.len() as u64)?;
        let mut record = ComponentRecord {
            raw_ids: comp.clone(),
            associated_white_faces: vec![],
            reason: "",
            width_inputs: vec![],
            observations: vec![],
        };
        if comp.len() < 5 || ends.len() != 2 || comp.iter().any(|id| graph[id].len() > 2) {
            record.reason = "not unique open degree2 chain";
            out.unknown.push(record);
            continue;
        }
        let mut chain = vec![];
        let (mut current, mut prev) = (ends[0], None);
        loop {
            w.charge(8)?;
            chain.push(current);
            let next = graph[&current].iter().copied().find(|x| Some(*x) != prev);
            if let Some(n) = next {
                prev = Some(current);
                current = n;
                if chain.len() > comp.len() {
                    return Err(Error::Header("chain cycle"));
                }
            } else {
                break;
            }
        }
        need(chain.len() == comp.len(), "chain coverage")?;
        let mut assoc = BTreeMap::<usize, Vec<usize>>::new();
        for (ii, island) in out.islands.iter().enumerate() {
            let mut matched = false;
            for &id in &chain {
                w.charge(1)?;
                let p = batch.raw[id].point.unwrap();
                if near([p[0] + 0.5, p[1] + 0.5], island, w)? {
                    matched = true;
                    break;
                }
            }
            if matched {
                assoc.entry(island.parent).or_default().push(ii);
            }
        }
        record.associated_white_faces = assoc
            .values()
            .flatten()
            .map(|ii| out.islands[*ii].face)
            .collect();
        let valid: Vec<_> = assoc.iter().filter(|(_, ids)| ids.len() >= 2).collect();
        w.charge(assoc.len() as u64 + 1)?;
        if valid.len() != 1 {
            record.reason = "not unique same-parent two-island association";
            out.unknown.push(record);
            continue;
        }
        let (&parent_id, chosen) = valid[0];
        if assoc
            .iter()
            .any(|(p, ids)| *p != parent_id && !ids.is_empty())
            || chosen.len()
                > if measured_only {
                    measured_candidates::MAX_WHITE_ISLANDS
                } else {
                    16
                }
        {
            record.reason =
                if measured_only && chosen.len() > measured_candidates::MAX_WHITE_ISLANDS {
                    "measured candidate White islands exceed32"
                } else {
                    "third/multiple-parent association"
                };
            out.unknown.push(record);
            continue;
        }
        let whites: Vec<_> = chosen.iter().map(|i| out.islands[*i].face).collect();
        record.associated_white_faces = whites.clone();
        let source_n: usize = chosen.iter().map(|i| out.islands[*i].source_segments).sum();
        if source_n
            .checked_add(2 * chain.len())
            .is_none_or(|n| n > 512)
        {
            record.reason = "complete White+2chain exceedsB512";
            out.unknown.push(record);
            continue;
        }
        sampled = sampled
            .checked_add(chain.len())
            .ok_or(Error::Header("sample count"))?;
        need(
            sampled
                <= if policy == Policy::Legacy {
                    512
                } else {
                    ridge::MAX_POINTS
                },
            if policy == Policy::Legacy {
                "all width samples512"
            } else {
                "whole width samples100k"
            },
        )?;
        let bg = out.islands[chosen[0]].parent_fill;
        let background = [
            (bg[0] as f64 + bg[1] as f64 + bg[2] as f64) / 3. / 255.,
            0.,
            0.,
        ];
        let mut points = vec![];
        let mut fail = false;
        for &id in &chain {
            let raw = &batch.raw[id];
            let [x, y] = raw.cell;
            w.charge(1)?;
            if x < 2 || y < 2 || x + 2 >= width || y + 2 >= height {
                record.reason = "width25 outside original image";
                fail = true;
                if let Some(context) = measurement.as_deref_mut() {
                    context.reserve(w)?;
                    context.push(
                        background_lmeds::Record::Unknown(background_lmeds::Unknown {
                            completed_winner: None,
                            feasible_selection: None,
                            raw_id: id,
                            reason: "original25 outside frame; complete chain rejected".into(),
                            input49_sha256: String::new(),
                            input25_sha256: String::new(),
                        }),
                        w,
                    )?;
                    continue;
                }
                break;
            }
            let mut gg = [0.; 25];
            let mut ids = [0; 25];
            for row in 0..5 {
                for col in 0..5 {
                    w.charge(2)?;
                    let pos = (y + row - 2) * width + x + col - 2;
                    gg[row * 5 + col] = gray[pos];
                    ids[row * 5 + col] = pos as u64;
                }
            }
            let pp = raw.point.unwrap();
            let mut input = WidthInput {
                raw_id: id,
                gray25: gg,
                pixel_ids: ids,
                origin: [-2., -2.],
                axis: [pp[0] - x as f64, pp[1] - y as f64],
                normal: raw.normal,
                background,
            };
            let result = if let Some(context) = measurement.as_deref_mut() {
                context.reserve(w)?;
                let measured = if context.selection == background_lmeds::Selection::Unconstrained {
                    background_lmeds::measure(context.rgba, width, height, raw.cell, &input, bg, w)?
                } else {
                    background_lmeds::measure_feasible(
                        context.rgba,
                        width,
                        height,
                        raw.cell,
                        &input,
                        bg,
                        w,
                    )?
                };
                if let Some(background) = measured.background {
                    input.background = background;
                }
                context.push(measured.record, w)?;
                measured.observation
            } else {
                width::observe(
                    &width::Input {
                        gray: &input.gray25,
                        pixel_ids: &input.pixel_ids,
                        origin: input.origin,
                        normal: input.normal,
                        axis: input.axis,
                        background: input.background,
                        point_id: id as u64,
                    },
                    &mut WidthWork(w),
                )
                .map_err(Error::Width)?
            };
            if let width::Outcome::Conditional(obs) = &result {
                points.push(width::WidthPoint {
                    id: id as u64,
                    point: pp,
                    normal: raw.normal,
                    width: obs.width,
                });
            } else {
                fail = true;
                record.reason = "at least one width UNKNOWN";
            }
            record.width_inputs.push(input);
            record.observations.push(result);
        }
        if fail {
            out.unknown.push(record);
            continue;
        }
        let chain_u: Vec<_> = chain.iter().map(|x| *x as u64).collect();
        let existing: Vec<_> = chain
            .windows(2)
            .map(|a| [a[0] as u64, a[1] as u64])
            .collect();
        let band = width::construct_band(
            &points,
            &chain_u,
            &existing,
            [true, true],
            &mut WidthWork(w),
        )
        .map_err(Error::Width)?;
        let width::Outcome::Conditional(band) = band else {
            record.reason = "band geometry UNKNOWN";
            out.unknown.push(record);
            continue;
        };
        let svg: Vec<_> = band
            .float_polygon
            .iter()
            .map(|p| [p[0] + 0.5, p[1] + 0.5])
            .collect();
        let bb = bbox(&svg);
        // 不让灰度不可辨的第三材质/非目标岛被已有亮链直接吞入；保守整edge bbox拒绝。
        let mut third = false;
        let candidate_bytes = if measured_only {
            measurement
                .as_deref_mut()
                .unwrap()
                .reserve_candidate(chain.len(), es.len(), w)?
        } else {
            0
        };
        let mut bbox_hits = Vec::new();
        for e in es {
            w.charge(4)?;
            let sides = [&e["left"], &e["right"]];
            let mut other = false;
            for side in sides {
                if !side.is_null() {
                    let id = ui(side)?;
                    if id != parent_id && !whites.contains(&id) {
                        other = true;
                    }
                }
            }
            if other {
                let pp = arr(&e["sourcePoints"])?;
                w.charge(pp.len() as u64 * 4 + 1)?;
                let ep: Vec<P> = pp.iter().map(point).collect::<R<_>>()?;
                let eb = bbox(&ep);
                if bb[0] <= eb[2] && eb[0] <= bb[2] && bb[1] <= eb[3] && eb[1] <= bb[3] {
                    if measured_only {
                        bbox_hits.push(ui(&e["id"])?);
                    } else {
                        third = true;
                        break;
                    }
                }
            }
        }
        if third {
            record.reason = "third/non-target material bbox";
            out.unknown.push(record);
            continue;
        }

        w.charge(options.protected.len() as u64 + 1)?;
        if options.protected.iter().any(|r| overlap(bb, *r)) {
            record.reason = "protected band";
            out.unknown.push(record);
            continue;
        }
        let proposal = BandProposal {
            parent_face: parent_id,
            white_faces: whites,
            chain_raw_ids: chain,
            width_inputs: record.width_inputs,
            observations: record.observations,
            band_raw: band,
            band_svg: svg,
            conditional_assumptions: if measurement.is_some() {
                vec![
                    "idealFG=1 vs sourceWhite channels>=250",
                    "BG original49 encoded RGB full-triple LMedS; conditional far background assumption",
                    "existing native guide only; artificial window caps; design endpoints unapproved",
                    "replacement/PNG replay/Doc/RGB/Topo gates pending",
                ]
            } else {
                vec![
                    "idealFG=1 vs sourceWhite channels>=250",
                    "BG constant is parent output fill mean, not measured affine/RGB evidence",
                    "existing native guide only; artificial window caps",
                    "B overlay/PNG replay/Doc/RGB/Topo gates pending",
                ]
            },
        };
        if measured_only {
            let sink = measurement
                .as_deref_mut()
                .unwrap()
                .candidate_sink
                .as_mut()
                .unwrap();
            sink.bytes = sink
                .bytes
                .checked_add(candidate_bytes)
                .ok_or(Error::Header("candidate bytes overflow"))?;
            sink.candidates
                .push(measured_candidates::MeasuredCandidate {
                    band_proposal: proposal,
                    pending_geometry: measured_candidates::PENDING_GEOMETRY,
                    bbox_hits,
                    source_approved: false,
                    physical_width_approved: false,
                    design_endpoints_approved: false,
                    quality_accepted: false,
                });
        } else {
            out.proposals.push(proposal);
        }
    }
    out.batch = Some(batch);
    w.charge(1)?;
    Ok(out)
}
fn inner<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent: &[u8],
    options: &Options,
    w: &mut W,
) -> R<Generated> {
    let prepared = prepare(rgba, width, height, parent, options, w)?;
    complete(prepared, width, height, options, w, Policy::Legacy)
}

pub fn generate<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent_work: &mut W,
) -> R<Generated> {
    let mut w = Shared {
        parent: parent_work,
        local: gaussian::Budget::new(64_000_000, None)?,
    };
    inner(rgba, width, height, parent_json, options, &mut w)
}

#[cfg(test)]
mod bbox_reference_tests {
    use super::*;
    #[test]
    fn complete_fixed_chains_islands_near_equivalence() {
        let rings = vec![
            vec![[2., 3.], [4., 3.], [4., 5.], [2., 5.]],
            vec![[9.25, 1.5], [12.5, 2.], [11., 8.], [8.5, 5.]],
        ];
        let mut chain = vec![];
        for y in -2..14 {
            for x in -2..18 {
                chain.push([x as f64 * 0.75, y as f64 * 0.75]);
            }
        }
        for ring in rings {
            let b = bbox(&ring);
            let island = Island {
                face: 1,
                parent: 0,
                source_segments: ring.len(),
                ring,
                bbox: b,
                source_edges: vec![],
                fill: [255; 3],
                parent_fill: [128; 3],
                parent_hole: 1,
            };
            let mut points = chain.clone();
            for x in [
                b[0] - 1.,
                (b[0] - 1.).next_down(),
                b[2] + 1.,
                (b[2] + 1.).next_up(),
            ] {
                for y in [b[1], (b[1] + b[3]) / 2., b[3]] {
                    points.push([x, y]);
                }
            }
            let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
            for p in points {
                assert_eq!(
                    near(p, &island, &mut w).unwrap(),
                    near_reference(p, &island, &mut w).unwrap(),
                    "{:?}",
                    p
                );
            }
        }
    }
}

#[cfg(test)]
include!("bbox_probe_frozen.rs");

#[cfg(test)]
mod near_compatibility_tests;

pub mod borrowed_retained;
