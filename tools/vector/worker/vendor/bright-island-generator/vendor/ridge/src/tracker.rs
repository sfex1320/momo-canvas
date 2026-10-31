// ImageJ Ops BSD-2-Clause open salience walk适配：递归改有限迭代，共享Work。
use crate::gaussian::Work;
use crate::{tree_cost, ProposalError, RawPoint, WindowProposal, MAX_EDGES, MAX_POINTS};
use std::collections::{BTreeMap, BTreeSet};
const ALIGN: f64 = 0.7071067811865476;
#[derive(Clone, Debug, PartialEq)]
pub struct Consumption {
    pub at: usize,
    pub eligible: Vec<usize>,
    pub chosen: usize,
}
#[derive(Clone, Debug, PartialEq)]
pub struct UnknownContact {
    pub points: [usize; 2],
    pub paths: [usize; 2],
    pub positions: [usize; 2],
    pub endpoint_roles: [bool; 2],
    pub absolute_normal_dot: f64,
}
fn dot(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
fn eligible(a: &RawPoint, b: &RawPoint, n: [f64; 2]) -> bool {
    let p = a.point.unwrap();
    let q = b.point.unwrap();
    let d = [q[0] - p[0], q[1] - p[1]];
    let len = d[0].hypot(d[1]);
    len > 0.
        && len <= 1.5
        && dot(d, [-n[1], n[0]]).abs() >= 0.5
        && dot(d, n).abs() <= 0.5
        && dot(b.normal, n).abs() >= ALIGN
}
fn octant(n: [f64; 2]) -> i32 {
    let mut a = n[1].atan2(n[0]).to_degrees().rem_euclid(360.);
    let mut q = 1;
    while a > 22.5 {
        q += 1;
        a -= 45.
    }
    (q - 1) % 8 + 1
}
fn modifier(o: i32) -> (isize, isize) {
    let q = (o - 1).rem_euclid(8) + 1;
    (
        (matches!(q, 1 | 2 | 8) as isize) - (matches!(q, 4 | 5 | 6) as isize),
        (matches!(q, 2 | 3 | 4) as isize) - (matches!(q, 6 | 7 | 8) as isize),
    )
}
fn walk<W: Work>(
    raw: &[RawPoint],
    seed: usize,
    mut n: [f64; 2],
    lookup: &BTreeMap<(usize, usize), usize>,
    active: &mut BTreeSet<usize>,
    consumed: &mut Vec<Consumption>,
    w: &mut W,
) -> Result<Vec<usize>, ProposalError> {
    let mut path = vec![];
    let mut at = seed;
    loop {
        w.charge(20)?;
        let o = octant(n);
        let mut opts = vec![];
        for k in 1..=3 {
            w.charge(40 + tree_cost(lookup.len()) + tree_cost(active.len()))?;
            let (dx, dy) = modifier(o + k);
            let c = raw[at].cell;
            let (x, y) = (c[0] as isize + dx, c[1] as isize + dy);
            if x < 0 || y < 0 {
                continue;
            }
            if let Some(&j) = lookup.get(&(y as usize, x as usize)) {
                if !active.contains(&j)
                    || raw[j].strength <= 0.005
                    || !eligible(&raw[at], &raw[j], n)
                {
                    continue;
                }
                let p = raw[at].point.unwrap();
                let q = raw[j].point.unwrap();
                let ox = (q[0] - raw[j].cell[0] as f64) - (p[0] - c[0] as f64);
                let oy = (q[1] - raw[j].cell[1] as f64) - (p[1] - c[1] as f64);
                let nn = raw[j].normal;
                let score = ox.hypot(oy)
                    + (nn[0] * n[1] - nn[1] * n[0])
                        .abs()
                        .atan2(dot(nn, n).abs())
                        .to_degrees();
                opts.push((score, j, k));
            }
        }
        w.charge(tree_cost(active.len()))?;
        active.remove(&at);
        if opts.is_empty() {
            break;
        }
        w.charge(12)?;
        opts.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.2.cmp(&b.2)));
        let chosen = opts[0].1;
        let mut ids = vec![];
        for &(_, j, _) in &opts {
            w.charge(tree_cost(active.len()) + 1)?;
            active.remove(&j);
            ids.push(j)
        }
        if consumed.len() >= MAX_EDGES || path.len() >= MAX_POINTS {
            return Err(ProposalError::Header("walk reference bound"));
        }
        consumed.push(Consumption {
            at,
            eligible: ids,
            chosen,
        });
        path.push(chosen);
        let mut n2 = raw[chosen].normal;
        if dot(n2, n) < 0. {
            n2 = [-n2[0], -n2[1]]
        }
        at = chosen;
        n = n2;
    }
    Ok(path)
}
fn edge(a: usize, b: usize) -> [usize; 2] {
    if a < b {
        [a, b]
    } else {
        [b, a]
    }
}
pub(crate) fn track<W: Work>(
    raw: &[RawPoint],
    ids: Vec<usize>,
    w: &mut W,
) -> Result<WindowProposal, ProposalError> {
    w.charge(1)?;
    if ids.len() > MAX_POINTS {
        return Err(ProposalError::Header("tracking count"));
    }
    let mut lookup = BTreeMap::new();
    let mut active = BTreeSet::new();
    let mut valid = vec![];
    for &id in &ids {
        w.charge(20 + tree_cost(lookup.len()))?;
        let p = raw.get(id).ok_or(ProposalError::Header("raw id"))?;
        if p.id != id {
            return Err(ProposalError::Header("raw identity"));
        }
        if p.point.is_none() {
            continue;
        }
        if lookup.insert((p.cell[1], p.cell[0]), id).is_some() {
            return Err(ProposalError::Header("duplicate cell"));
        }
        active.insert(id);
        valid.push(id);
    }
    w.charge(valid.len() as u64 * tree_cost(valid.len()))?;
    valid.sort_by(|&a, &b| {
        raw[b]
            .strength
            .total_cmp(&raw[a].strength)
            .then(raw[a].cell[1].cmp(&raw[b].cell[1]))
            .then(raw[a].cell[0].cmp(&raw[b].cell[0]))
    });
    let (mut paths, mut short, mut consumed) = (vec![], vec![], vec![]);
    for seed in valid {
        w.charge(1 + tree_cost(active.len()))?;
        if !active.contains(&seed) || raw[seed].strength <= 0.01 {
            continue;
        }
        let left = walk(
            raw,
            seed,
            raw[seed].normal,
            &lookup,
            &mut active,
            &mut consumed,
            w,
        )?;
        let right = walk(
            raw,
            seed,
            [-raw[seed].normal[0], -raw[seed].normal[1]],
            &lookup,
            &mut active,
            &mut consumed,
            w,
        )?;
        w.charge((left.len() + right.len() + 1) as u64)?;
        let mut p: Vec<_> = left.into_iter().rev().collect();
        p.push(seed);
        p.extend(right);
        if p.len() >= 5 {
            paths.push(p)
        } else {
            short.push(p)
        }
    }
    let mut old = BTreeSet::new();
    for p in &paths {
        for a in p.windows(2) {
            w.charge(tree_cost(old.len()) + 1)?;
            old.insert(edge(a[0], a[1]));
        }
    }
    w.charge(paths.len() as u64)?;
    let refs: usize = paths.iter().map(Vec::len).sum();
    w.charge(refs as u64 * 2 + old.len() as u64)?;
    let prior_paths = paths.clone();
    let prior_edges: Vec<_> = old.iter().copied().collect();
    let mut owner = BTreeMap::new();
    for (pi, p) in paths.iter().enumerate() {
        for (pos, &id) in p.iter().enumerate() {
            w.charge(tree_cost(owner.len()))?;
            if owner.insert(id, (pi, pos)).is_some() {
                return Err(ProposalError::Header("path ownership"));
            }
        }
    }
    let mut cuts: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();
    let mut seen = BTreeSet::new();
    let mut contacts = vec![];
    for (pi, p) in paths.iter().enumerate() {
        for pos in [0, p.len() - 1] {
            let i = p[pos];
            w.charge(1)?;
            if raw[i].strength <= 0.01 {
                continue;
            }
            let c = raw[i].cell;
            for dy in -1..=1 {
                for dx in -1..=1 {
                    w.charge(
                        30 + tree_cost(lookup.len())
                            + tree_cost(owner.len())
                            + tree_cost(seen.len()),
                    )?;
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let (x, y) = (c[0] as isize + dx, c[1] as isize + dy);
                    if x < 0 || y < 0 {
                        continue;
                    }
                    let Some(&j) = lookup.get(&(y as usize, x as usize)) else {
                        continue;
                    };
                    let Some(&(pj, pjpos)) = owner.get(&j) else {
                        continue;
                    };
                    if pi == pj || raw[j].strength <= 0.01 {
                        continue;
                    }
                    let key = edge(i, j);
                    if !seen.insert(key) {
                        continue;
                    }
                    let d = dot(raw[i].normal, raw[j].normal).abs();
                    if d < ALIGN {
                        w.charge(2 * tree_cost(cuts.len()) + 5)?;
                        cuts.entry(pi).or_default().insert(pos);
                        cuts.entry(pj).or_default().insert(pjpos);
                        contacts.push(UnknownContact {
                            points: [i, j],
                            paths: [pi, pj],
                            positions: [pos, pjpos],
                            endpoint_roles: [true, pjpos == 0 || pjpos + 1 == paths[pj].len()],
                            absolute_normal_dot: d,
                        });
                    }
                }
            }
        }
    }
    let mut kept = vec![];
    let mut unknown_original = vec![];
    for (pi, p) in paths.drain(..).enumerate() {
        w.charge(p.len() as u64 + tree_cost(cuts.len()))?;
        if let Some(c) = cuts.get(&pi) {
            w.charge(p.len() as u64 * (tree_cost(c.len()) + 1))?;
            unknown_original.push(p.clone());
            let mut piece = vec![];
            for (pos, id) in p.into_iter().enumerate() {
                if c.contains(&pos) {
                    if piece.len() >= 5 {
                        kept.push(std::mem::take(&mut piece))
                    } else if !piece.is_empty() {
                        short.push(std::mem::take(&mut piece))
                    }
                } else {
                    piece.push(id)
                }
            }
            if piece.len() >= 5 {
                kept.push(piece)
            } else if !piece.is_empty() {
                short.push(piece)
            }
        } else {
            kept.push(p)
        }
    }
    let mut edges = BTreeSet::new();
    for p in &kept {
        for a in p.windows(2) {
            w.charge(2 * tree_cost(old.len()) + 1)?;
            let e = edge(a[0], a[1]);
            if !old.contains(&e) {
                return Err(ProposalError::Header("new edge forbidden"));
            }
            edges.insert(e);
        }
    }
    if edges.len() > MAX_EDGES {
        return Err(ProposalError::Header("edge bound"));
    }
    w.charge(edges.len() as u64 + 1)?;
    Ok(WindowProposal {
        core: [0; 4],
        window: [0; 4],
        raw_ids: ids,
        paths: kept,
        edges: edges.into_iter().collect(),
        guide_edges: vec![],
        boundary_edges: vec![],
        consumption: consumed,
        short_pieces: short,
        unknown_contacts: contacts,
        unknown_original_paths: unknown_original,
        prior_paths,
        prior_edges,
    })
}
