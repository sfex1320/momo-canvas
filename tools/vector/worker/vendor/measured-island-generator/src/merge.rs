//! 全观测合并：不增加任何原批没有的guide边。
use super::{Error, R};
use ridge::{Batch, RawPoint, Stats, WindowProposal, certified_cell::Proof, gaussian::Work};
use std::collections::{BTreeMap, BTreeSet};
pub const CORE_GROUP_SIZE: usize = 256;
pub const MAX_TOTAL_CORES: usize = 4096;
pub const MERGED_VERSION: &str =
    "native-local-ridge-proposals-v2-exact-existing-edge-union-core256";
#[derive(Debug)]
pub struct Merged {
    pub batch: Batch,
    pub duplicates: usize,
    pub local_to_global: Vec<Vec<usize>>,
}
fn header(b: bool, s: &'static str) -> R<()> {
    if b { Ok(()) } else { Err(Error::Header(s)) }
}
fn proof_bytes(p: &Proof) -> R<u64> {
    header(
        p.offset
            .iter()
            .chain(p.error_upper.iter())
            .flatten()
            .all(|x| x.is_finite()),
        "proof finite f64",
    )?;
    let mut n = 128u64;
    let mut add = |s: &str| -> R<()> {
        header(s.len() <= 4096, "proof string4096")?;
        n = n
            .checked_add(s.len() as u64)
            .ok_or(Error::Header("proof size"))?;
        Ok(())
    };
    add(p.recipe)?;
    add(p.status)?;
    for s in p.coefficients.iter().flatten() {
        add(s)?
    }
    if let Some(v) = &p.interval {
        for s in v {
            add(s)?
        }
    }
    if let Some(v) = &p.world_box {
        for s in v.iter().flatten() {
            add(s)?
        }
    }
    if let Some(u) = &p.unique_piecewise {
        add(&u.junction_value)?;
        for s in &u.bearing_slope_endpoints {
            add(s)?
        }
        for s in &u.root_free.endpoint_values {
            add(s)?
        }
        if let Some(v) = &u.root_free.vertex {
            add(&v.position)?;
            add(&v.value)?;
            add(v.kind)?
        }
    }
    Ok(n)
}
fn raw_cost(p: &RawPoint) -> R<u64> {
    Ok(64 + p.root.as_ref().map(proof_bytes).transpose()?.unwrap_or(0))
}
fn fb(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits()
}
fn opt2(a: Option<[f64; 2]>, b: Option<[f64; 2]>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(a), Some(b)) => a.map(f64::to_bits) == b.map(f64::to_bits),
        _ => false,
    }
}
fn proof_same(a: &Proof, b: &Proof) -> bool {
    a.version == b.version
        && a.recipe == b.recipe
        && a.unique_piecewise == b.unique_piecewise
        && a.supported == b.supported
        && a.status == b.status
        && a.coefficients == b.coefficients
        && a.strict_monotone == b.strict_monotone
        && a.signs == b.signs
        && a.interval == b.interval
        && a.world_box == b.world_box
        && a.owner == b.owner
        && opt2(a.offset, b.offset)
        && a.directed == b.directed
        && opt2(a.error_upper, b.error_upper)
        && a.iterations == b.iterations
        && a.maxbits == b.maxbits
        && a.operations == b.operations
}
fn raw_same(a: &RawPoint, b: &RawPoint) -> bool {
    a.cell == b.cell
        && opt2(a.point, b.point)
        && a.normal.map(f64::to_bits) == b.normal.map(f64::to_bits)
        && fb(a.strength, b.strength)
        && a.taylor.map(f64::to_bits) == b.taylor.map(f64::to_bits)
        && match (&a.root, &b.root) {
            (None, None) => true,
            (Some(a), Some(b)) => proof_same(a, b),
            _ => false,
        }
}
fn key(e: [usize; 2]) -> [usize; 2] {
    [e[0].min(e[1]), e[0].max(e[1])]
}
fn map_id(id: usize, map: &[usize]) -> R<usize> {
    map.get(id)
        .copied()
        .ok_or(Error::Header("window raw index"))
}
fn map_ids(v: &mut [usize], map: &[usize]) -> R<()> {
    for id in v {
        *id = map_id(*id, map)?
    }
    Ok(())
}
fn window_units<W: Work>(v: &WindowProposal, w: &mut W) -> R<u64> {
    // 先给有界嵌套头遍历付费，再读取每个子向量长度。
    let mut heads = 64u64;
    for n in [
        v.paths.len(),
        v.short_pieces.len(),
        v.unknown_original_paths.len(),
        v.prior_paths.len(),
        v.consumption.len(),
    ] {
        heads = heads
            .checked_add(n as u64)
            .ok_or(Error::Header("window header work"))?;
    }
    w.charge(heads)?;
    header(
        v.raw_ids.len() <= ridge::MAX_POINTS
            && v.consumption.len() <= ridge::MAX_EDGES
            && v.unknown_contacts.len() <= ridge::MAX_EDGES,
        "window native counts",
    )?;
    for paths in [
        &v.paths,
        &v.short_pieces,
        &v.unknown_original_paths,
        &v.prior_paths,
    ] {
        header(
            paths.len() <= ridge::MAX_POINTS && paths.iter().all(|p| p.len() <= ridge::MAX_POINTS),
            "window native paths",
        )?;
    }
    for es in [&v.edges, &v.guide_edges, &v.boundary_edges, &v.prior_edges] {
        header(es.len() <= ridge::MAX_EDGES, "window native edges")?;
    }
    header(
        v.consumption
            .iter()
            .all(|c| c.eligible.len() <= ridge::MAX_POINTS),
        "eligible native count",
    )?;

    let mut n = 64u64;
    let mut add = |m: usize| -> R<()> {
        n = n
            .checked_add(m as u64)
            .ok_or(Error::Header("window counts"))?;
        Ok(())
    };
    add(v.raw_ids.len())?;
    for vv in [
        &v.paths,
        &v.short_pieces,
        &v.unknown_original_paths,
        &v.prior_paths,
    ] {
        for x in vv {
            add(x.len() + 1)?
        }
    }
    for e in [&v.edges, &v.guide_edges, &v.boundary_edges, &v.prior_edges] {
        add(e.len().checked_mul(2).ok_or(Error::Header("edge count"))?)?
    }
    for c in &v.consumption {
        add(c.eligible.len() + 2)?
    }
    add(v
        .unknown_contacts
        .len()
        .checked_mul(12)
        .ok_or(Error::Header("contact count"))?)?;
    Ok(n)
}
fn remap_window(v: &WindowProposal, map: &[usize]) -> R<WindowProposal> {
    let mut v = v.clone();
    map_ids(&mut v.raw_ids, map)?;
    for vv in [
        &mut v.paths,
        &mut v.short_pieces,
        &mut v.unknown_original_paths,
        &mut v.prior_paths,
    ] {
        for ids in vv {
            map_ids(ids, map)?
        }
    }
    for vv in [
        &mut v.edges,
        &mut v.guide_edges,
        &mut v.boundary_edges,
        &mut v.prior_edges,
    ] {
        for e in vv {
            map_ids(e, map)?
        }
    }
    for c in &mut v.consumption {
        c.at = map_id(c.at, map)?;
        c.chosen = map_id(c.chosen, map)?;
        map_ids(&mut c.eligible, map)?
    }
    for c in &mut v.unknown_contacts {
        map_ids(&mut c.points, map)?;
    }
    Ok(v)
}
/// 输入应仅为实际produce返回值。独立helper也验证所有索引及现有edge见证；不授来源。
fn merge_inner<W: Work>(batches: &[Batch], w: &mut W, whole: bool) -> R<Merged> {
    merge_inner_version(batches, w, whole, ridge::VERSION)
}
fn merge_inner_version<W: Work>(
    batches: &[Batch],
    w: &mut W,
    whole: bool,
    expected_version: &str,
) -> R<Merged> {
    w.charge(1)?;
    header(
        batches.len() <= if whole { 128 } else { 16 },
        if whole {
            "group count128"
        } else {
            "group count16"
        },
    )?;
    let mut windows_count = 0usize;
    for b in batches {
        w.charge(1)?;
        header(
            b.version == expected_version
                && b.raw.len() <= ridge::MAX_POINTS
                && b.guide_edges.len() <= ridge::MAX_EDGES
                && b.windows.len() <= if whole { 32 } else { 256 },
            "native batch header",
        )?;
        windows_count = windows_count
            .checked_add(b.windows.len())
            .ok_or(Error::Header("windows sum"))?;
        header(windows_count <= MAX_TOTAL_CORES, "windows4096")?;
    }
    let mut by_cell = BTreeMap::<(usize, usize), RawPoint>::new();
    let mut duplicates = 0usize;
    for b in batches {
        let mut own = BTreeSet::new();
        for (i, p) in b.raw.iter().enumerate() {
            let c = raw_cost(p)?;
            w.charge(c + 32)?;
            header(
                p.id == i && p.cell[0] < 16384 && p.cell[1] < 16384 && own.insert(p.cell),
                "raw dense/cell",
            )?;
            header(
                p.normal
                    .iter()
                    .chain(p.taylor.iter())
                    .chain([p.strength].iter())
                    .chain(p.point.as_ref().into_iter().flatten())
                    .all(|x| x.is_finite()),
                "raw finite",
            )?;
            let k = (p.cell[1], p.cell[0]);
            if let Some(old) = by_cell.get(&k) {
                w.charge(raw_cost(old)? + c)?;
                header(raw_same(old, p), "duplicate complete raw/root bits differ")?;
                duplicates += 1;
            } else {
                header(by_cell.len() < ridge::MAX_POINTS, "merged raw100k")?;
                by_cell.insert(k, p.clone());
            }
        }
    }
    w.charge(by_cell.len() as u64 * 32 + 1)?;
    let mut raw = Vec::with_capacity(by_cell.len());
    let mut ids = BTreeMap::new();
    for (k, mut p) in by_cell {
        w.charge(32)?;
        p.id = raw.len();
        ids.insert(k, p.id);
        raw.push(p);
    }
    w.charge(windows_count as u64 + batches.len() as u64 + 1)?;
    let mut maps = vec![];
    let mut windows = Vec::with_capacity(windows_count);
    let mut guide = BTreeSet::new();
    let mut stats = Stats {
        closed_inference: "NOT_ADDED_OPEN_WALK",
        ..Stats::default()
    };
    for b in batches {
        w.charge(b.raw.len() as u64 * 32 + 1)?;
        let map: Vec<_> = b.raw.iter().map(|p| ids[&(p.cell[1], p.cell[0])]).collect();
        let mut witnessed = BTreeSet::new();
        for win in &b.windows {
            let units = window_units(win, w)?;
            w.charge(units.checked_mul(32).ok_or(Error::Header("window work"))?)?;
            let mut present = BTreeSet::new();
            for &id in &win.raw_ids {
                header(
                    id < map.len() && present.insert(id),
                    "window raw duplicate/index",
                )?;
            }
            let mut existing = BTreeSet::new();
            for &e in &win.edges {
                header(
                    e[0] != e[1] && present.contains(&e[0]) && present.contains(&e[1]),
                    "window edge membership",
                )?;
                existing.insert(key(e));
            }
            for &e in &win.guide_edges {
                header(existing.contains(&key(e)), "guide not original window edge")?;
                witnessed.insert(key(e));
            }
            windows.push(remap_window(win, &map)?);
        }
        w.charge(b.guide_edges.len() as u64 * 32 + 1)?;
        let declared: BTreeSet<_> = b.guide_edges.iter().copied().map(key).collect();
        header(
            declared == witnessed,
            "batch guide lacks exact window witness",
        )?;
        for &e in &b.guide_edges {
            w.charge(32)?;
            let a = map_id(e[0], &map)?;
            let z = map_id(e[1], &map)?;
            header(
                a != z && raw[a].point.is_some() && raw[z].point.is_some(),
                "guide supported endpoints",
            )?;
            guide.insert(key([a, z]));
            header(guide.len() <= ridge::MAX_EDGES, "merged guide400k")?;
        }
        macro_rules! sum {
            ($f:ident) => {
                stats.$f = stats
                    .$f
                    .checked_add(b.stats.$f)
                    .ok_or(Error::Header("stats overflow"))?;
            };
        }
        sum!(scanned_cells);
        sum!(taylor_points);
        sum!(certified_points);
        sum!(unsupported_roots);
        sum!(unknown_successor_sides);
        header(
            b.stats.closed_inference == "NOT_ADDED_OPEN_WALK",
            "closed inference changed",
        )?;
        maps.push(map);
    }
    w.charge(guide.len() as u64 + 1)?;
    let guide_edges = guide.into_iter().collect();
    w.charge(1)?;
    Ok(Merged {
        batch: Batch {
            version: if whole {
                crate::whole::MERGED_VERSION
            } else {
                MERGED_VERSION
            },
            raw,
            windows,
            guide_edges,
            stats,
        },
        duplicates,
        local_to_global: maps,
    })
}
/// 只调固定native API；每组256，所有组使用同一个caller父账。Err不返回前组结果。
fn produce_grouped_inner<W: Work>(
    gray: &[f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    w: &mut W,
) -> R<(Vec<Batch>, Vec<Vec<[usize; 2]>>, Merged)> {
    w.charge(1)?;
    header(
        targets.len() <= MAX_TOTAL_CORES,
        "total canonical cores4096",
    )?;
    let mut prev = None;
    for &[x, y] in targets {
        w.charge(1)?;
        let k = (y, x);
        header(
            x < width && y < height && x % 16 == 0 && y % 16 == 0 && prev.is_none_or(|p| p < k),
            "canonical row-major unique targets",
        )?;
        prev = Some(k)
    }
    w.charge(targets.len() as u64 + 1)?;
    let groups: Vec<Vec<_>> = targets
        .chunks(CORE_GROUP_SIZE)
        .map(|g| g.to_vec())
        .collect();
    let mut batches = Vec::with_capacity(groups.len());
    for group in &groups {
        w.charge(1)?;
        batches.push(ridge::produce(gray, width, height, group, w).map_err(Error::Native)?);
    }
    let merged = merge_batches(&batches, w)?;
    w.charge(1)?;
    Ok((batches, groups, merged))
}

pub fn merge_batches<W: Work>(batches: &[Batch], parent: &mut W) -> R<Merged> {
    let mut w = super::Shared {
        parent,
        local: ridge::gaussian::Budget::new(64_000_000, None)?,
    };
    merge_inner(batches, &mut w, false)
}
pub fn produce_grouped<W: Work>(
    gray: &[f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    parent: &mut W,
) -> R<(Vec<Batch>, Vec<Vec<[usize; 2]>>, Merged)> {
    let mut w = super::Shared {
        parent,
        local: ridge::gaussian::Budget::new(64_000_000, None)?,
    };
    produce_grouped_inner(gray, width, height, targets, &mut w)
}

/// 仅新Whole入口，原merge_batches保持16组门。
pub fn merge_whole_batches<W: Work>(batches: &[Batch], parent: &mut W) -> R<Merged> {
    if batches.len() > 128 {
        return Err(Error::Header("group count128"));
    }
    let mut w = super::Shared {
        parent,
        local: ridge::gaussian::Budget::new(64_000_000, None)?,
    };
    let mut total = crate::whole::ObservationTotals::default();
    for b in batches {
        observe_batch(b, &mut total, &mut w)?;
    }
    merge_inner(batches, &mut w, true)
}
pub(crate) fn observe_batch<W: Work>(
    b: &Batch,
    total: &mut crate::whole::ObservationTotals,
    w: &mut W,
) -> R<()> {
    w.charge(1)?;
    header(
        b.raw.len() <= ridge::MAX_POINTS
            && b.guide_edges.len() <= ridge::MAX_EDGES
            && b.windows.len() <= 32,
        "whole batch header",
    )?;
    let mut bytes = 0u64;
    let mut units = 0u64;
    for p in &b.raw {
        let c = raw_cost(p)?;
        w.charge(c + 1)?;
        bytes = bytes
            .checked_add(c + 1024)
            .ok_or(Error::Header("observations bytes"))?;
    }
    for v in &b.windows {
        let n = window_units(v, w)?;
        w.charge(n)?;
        units = units
            .checked_add(n)
            .ok_or(Error::Header("observation units"))?;
    }
    bytes = bytes
        .checked_add(
            units
                .checked_mul(32)
                .ok_or(Error::Header("observation byte product"))?,
        )
        .ok_or(Error::Header("observation byte sum"))?;
    total.add(b.raw.len() as u64, units, bytes)
}
pub fn produce_whole_grouped<W: Work>(
    gray: &[f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    parent: &mut W,
) -> R<(Vec<Batch>, Vec<Vec<[usize; 2]>>, Merged)> {
    let groups = crate::whole::canonical_groups(width, height, targets, parent)?;
    parent.charge(groups.len() as u64 + 1)?;
    let mut batches = Vec::with_capacity(groups.len());
    let mut total = crate::whole::ObservationTotals::default();
    for group in &groups {
        parent.charge(1)?;
        let b = ridge::produce(gray, width, height, group, parent).map_err(Error::Native)?;
        observe_batch(&b, &mut total, parent)?;
        batches.push(b);
    }
    let merged = merge_whole_batches(&batches, parent)?;
    parent.charge(1)?;
    Ok((batches, groups, merged))
}

/// 仅新borrowed入口：每次完整单core native调用，32 core完整逻辑组再合并。
pub(crate) fn produce_whole_grouped_borrowed<W: Work>(
    gray: &[f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    parent: &mut W,
    ledger: &mut crate::borrowed_retained::Ledger,
) -> R<(Vec<Batch>, Vec<Vec<[usize; 2]>>, Merged)> {
    let groups = crate::whole::canonical_groups(width, height, targets, parent)?;
    let mut batches = Vec::with_capacity(groups.len());
    let mut totals = crate::whole::ObservationTotals::default();
    let scratch = crate::borrowed_retained::native_single_core_recipe(width, height)?;
    for group in &groups {
        let mut subs = Vec::with_capacity(group.len());
        let mut sub = crate::whole::ObservationTotals::default();
        for core in group {
            ledger.gate(
                totals
                    .estimated_bytes
                    .checked_add(sub.estimated_bytes)
                    .ok_or(Error::Header("borrowed sub overflow"))?,
                scratch,
            )?;
            parent.charge(1)?;
            let b = ridge::produce(gray, width, height, std::slice::from_ref(core), parent)
                .map_err(Error::Native)?;
            let mut next = sub.clone();
            observe_batch(&b, &mut next, parent)?;
            ledger.gate(
                totals
                    .estimated_bytes
                    .checked_add(next.estimated_bytes)
                    .ok_or(Error::Header("borrowed retained overflow"))?,
                0,
            )?;
            sub = next;
            subs.push(b);
        }
        let scratch = sub
            .estimated_bytes
            .checked_mul(2)
            .and_then(|n| n.checked_add(4 * 1024 * 1024))
            .ok_or(Error::Header("borrowed group merge overflow"))?;
        ledger.gate(
            totals
                .estimated_bytes
                .checked_add(sub.estimated_bytes)
                .ok_or(Error::Header("borrowed group retained"))?,
            scratch,
        )?;
        let mut merged = merge_whole_batches(&subs, parent)?;
        merged.batch.version = crate::borrowed_retained::BATCH_VERSION;
        let mut next = totals.clone();
        observe_batch(&merged.batch, &mut next, parent)?;
        ledger.gate(next.estimated_bytes, sub.estimated_bytes)?;
        totals = next;
        batches.push(merged.batch);
    }
    let scratch = totals
        .estimated_bytes
        .checked_mul(2)
        .and_then(|n| n.checked_add(4 * 1024 * 1024))
        .ok_or(Error::Header("borrowed final merge overflow"))?;
    ledger.gate(totals.estimated_bytes, scratch)?;
    let mut local = super::Shared {
        parent,
        local: ridge::gaussian::Budget::new(64_000_000, None)?,
    };
    let merged = merge_inner_version(
        &batches,
        &mut local,
        true,
        crate::borrowed_retained::BATCH_VERSION,
    )?;
    ledger.processing_recipe_bytes = scratch;
    parent.charge(1)?;
    Ok((batches, groups, merged))
}
