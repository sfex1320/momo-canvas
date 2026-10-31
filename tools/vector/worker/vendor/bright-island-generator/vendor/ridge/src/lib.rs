//! 研究局部proposal；不授予RGB、物理线宽、拓扑或source权威。
pub mod certified_cell;
pub mod gaussian;
mod tracker;
use gaussian::{Error, Work};
use std::collections::{BTreeMap, BTreeSet};
pub use tracker::{Consumption, UnknownContact};
pub const VERSION: &str = "native-local-ridge-proposals-v2-sparse16-v1";
pub const MAX_POINTS: usize = 100_000;
pub const MAX_EDGES: usize = 400_000;
#[derive(Debug, Clone, PartialEq)]
pub enum ProposalError {
    Header(&'static str),
    Work(Error),
    Root(String),
}
impl From<Error> for ProposalError {
    fn from(e: Error) -> Self {
        Self::Work(e)
    }
}
#[derive(Clone, Debug)]
pub struct RawPoint {
    pub id: usize,
    pub cell: [usize; 2],
    pub point: Option<[f64; 2]>,
    pub normal: [f64; 2],
    pub strength: f64,
    pub taylor: [f64; 2],
    pub root: Option<certified_cell::Proof>,
}
#[derive(Clone, Debug)]
pub struct WindowProposal {
    pub core: [usize; 4],
    pub window: [usize; 4],
    pub raw_ids: Vec<usize>,
    pub paths: Vec<Vec<usize>>,
    pub edges: Vec<[usize; 2]>,
    pub guide_edges: Vec<[usize; 2]>,
    pub boundary_edges: Vec<[usize; 2]>,
    pub consumption: Vec<Consumption>,
    pub short_pieces: Vec<Vec<usize>>,
    pub unknown_contacts: Vec<UnknownContact>,
    pub unknown_original_paths: Vec<Vec<usize>>,
    pub prior_paths: Vec<Vec<usize>>,
    pub prior_edges: Vec<[usize; 2]>,
}
#[derive(Clone, Debug, Default)]
pub struct Stats {
    pub scanned_cells: usize,
    pub taylor_points: usize,
    pub certified_points: usize,
    pub unsupported_roots: usize,
    pub unknown_successor_sides: usize,
    pub closed_inference: &'static str,
}
#[derive(Clone, Debug)]
pub struct Batch {
    pub version: &'static str,
    pub raw: Vec<RawPoint>,
    pub windows: Vec<WindowProposal>,
    pub guide_edges: Vec<[usize; 2]>,
    pub stats: Stats,
}
fn tree_cost(n: usize) -> u64 {
    (usize::BITS - (n + 1).leading_zeros()) as u64 + 1
}
fn produce_inner<'a, W: Work, C: gaussian::LocalCache<'a>>(
    gray: &'a [f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    work: &mut W,
) -> Result<Batch, ProposalError> {
    work.charge(1)?;
    if targets.len() > 4096 {
        return Err(ProposalError::Header("target count"));
    }
    let n = width
        .checked_mul(height)
        .ok_or(ProposalError::Header("dimensions overflow"))?;
    if width == 0
        || height == 0
        || width > 16384
        || height > 16384
        || n > 8_000_000
        || gray.len() != n
    {
        return Err(ProposalError::Header("16k/8MP/gray length"));
    }
    work.charge(targets.len() as u64 * 20)?;
    let mut tiles = BTreeSet::new();
    for &[x, y] in targets {
        if x >= width || y >= height {
            return Err(ProposalError::Header("target outside image"));
        }
        tiles.insert((y / 16 * 16, x / 16 * 16));
    }
    if tiles.len() > 256 {
        return Err(ProposalError::Header("256 canonical windows"));
    }
    let mut cache = C::make(gray, width, height, work)?;
    let mut cells: BTreeMap<(usize, usize), Option<usize>> = BTreeMap::new();
    let mut out = Batch {
        version: VERSION,
        raw: vec![],
        windows: vec![],
        guide_edges: vec![],
        stats: Stats {
            closed_inference: "NOT_ADDED_OPEN_WALK",
            ..Stats::default()
        },
    };
    let mut all_edges = BTreeSet::new();
    for (cy, cx) in tiles {
        work.charge(1)?;
        let x0 = cx.saturating_sub(8);
        let y0 = cy.saturating_sub(8);
        let x1 = (cx + 24).min(width);
        let y1 = (cy + 24).min(height);
        let mut ids = vec![];
        for y in y0..y1 {
            for x in x0..x1 {
                work.charge(tree_cost(cells.len()))?;
                let id = if let Some(v) = cells.get(&(y, x)) {
                    *v
                } else {
                    if cells.len() >= 262144 {
                        return Err(ProposalError::Header("scan/cache count"));
                    }
                    out.stats.scanned_cells += 1;
                    let bright = cache.at(x, y, work)?;
                    let id = if let Some(b) = bright {
                        if out.raw.len() >= MAX_POINTS {
                            return Err(ProposalError::Header("raw point count"));
                        }
                        let (point, root) = if b.taylor_inside_cell {
                            out.stats.taylor_points += 1;
                            (Some([x as f64 + b.taylor[0], y as f64 + b.taylor[1]]), None)
                        } else {
                            let (gx, gy) = cache.grad(x, y, work)?;
                            let proof = {
                                let mut parent = |u| work.charge(u).map_err(|e| format!("{e:?}"));
                                let mut rw = certified_cell::Work::with_parent(
                                    2_000_000,
                                    Box::new(|| false),
                                    &mut parent,
                                )
                                .map_err(ProposalError::Root)?;
                                certified_cell::certified_root(
                                    &certified_cell::Input {
                                        gx,
                                        gy,
                                        center: [x as i32, y as i32],
                                        normal: b.normal,
                                    },
                                    &mut rw,
                                )
                                .map_err(ProposalError::Root)?
                            };
                            let p = if proof.supported {
                                out.stats.certified_points += 1;
                                let d = proof.offset.ok_or_else(|| {
                                    ProposalError::Root("supported without offset".into())
                                })?;
                                Some([x as f64 + d[0], y as f64 + d[1]])
                            } else {
                                out.stats.unsupported_roots += 1;
                                None
                            };
                            (p, Some(proof))
                        };
                        let id = out.raw.len();
                        work.charge(1)?;
                        out.raw.push(RawPoint {
                            id,
                            cell: [x, y],
                            point,
                            normal: b.normal,
                            strength: -b.lambda,
                            taylor: b.taylor,
                            root,
                        });
                        Some(id)
                    } else {
                        None
                    };
                    work.charge(tree_cost(cells.len()))?;
                    cells.insert((y, x), id);
                    id
                };
                if let Some(id) = id {
                    work.charge(1)?;
                    ids.push(id)
                }
            }
        }
        let mut win = tracker::track(&out.raw, ids, work)?;
        win.core = [cx, cy, 16.min(width - cx), 16.min(height - cy)];
        win.window = [x0, y0, x1 - x0, y1 - y0];
        for e in &win.edges {
            work.charge(32)?;
            let boundary = e.iter().any(|&id| {
                let [x, y] = out.raw[id].cell;
                x < x0 + 2 || y < y0 + 2 || x >= x1.saturating_sub(2) || y >= y1.saturating_sub(2)
            });
            if boundary {
                win.boundary_edges.push(*e)
            } else {
                work.charge(tree_cost(all_edges.len()))?;
                all_edges.insert(*e);
                win.guide_edges.push(*e);
            }
        }
        if all_edges.len() > MAX_EDGES {
            return Err(ProposalError::Header("guide edge count"));
        }
        work.charge(win.consumption.len() as u64)?;
        out.stats.unknown_successor_sides += win
            .consumption
            .iter()
            .filter(|c| c.eligible.len() > 1)
            .count();
        out.windows.push(win);
    }
    work.charge(all_edges.len() as u64)?;
    out.guide_edges = all_edges.into_iter().collect();
    work.charge(1)?;
    Ok(out)
}
#[cfg(test)]
mod new_tests;

// 外部账本不可信时仍保本调用64M/90s上限；每次操作先向同一parent预付。
struct CallWork<'a, W: Work> {
    parent: &'a mut W,
    local: gaussian::Budget,
}
impl<W: Work> Work for CallWork<'_, W> {
    fn charge(&mut self, n: u64) -> Result<(), Error> {
        self.parent.charge(n)?;
        self.local.charge(n)
    }
}
pub fn produce<W: Work>(
    gray: &[f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    work: &mut W,
) -> Result<Batch, ProposalError> {
    let mut call = CallWork {
        parent: work,
        local: gaussian::Budget::new(64_000_000, None)?,
    };
    produce_inner::<_, gaussian::SparseCached<'_>>(gray, width, height, targets, &mut call)
}

#[cfg(test)]
fn produce_reference<W: Work>(
    gray: &[f64],
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    work: &mut W,
) -> Result<Batch, ProposalError> {
    let mut call = CallWork {
        parent: work,
        local: gaussian::Budget::new(64_000_000, None)?,
    };
    produce_inner::<_, gaussian::Cached<'_>>(gray, width, height, targets, &mut call)
}
