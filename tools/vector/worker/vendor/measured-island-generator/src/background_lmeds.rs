//! 原49RGB全far三元LMedS；只产生条件测量，无来源/物理/品质权威。
use crate::{Error, WidthInput, WidthWork};
use ridge::gaussian::{self, Work};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
pub const RECIPE: &str = "original-rgb49-lmeds-all-triples-i128-v1";
pub const FEASIBLE_RECIPE: &str = "original-rgb49-lmeds-exact-rgb-feasible-set-v1";
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Selection {
    Unconstrained,
    ExactRgbFeasible,
}
pub const MAX_RECORD_BYTES: u64 = 16_384;
#[derive(Debug, Clone, Serialize)]
pub struct ForwardSummary {
    pub status: String,
    pub reasons: Vec<String>,
    pub width: Option<f64>,
    pub target_mass: Option<f64>,
    pub all25_rgb_forward_sha256: String,
    pub all25_gray_forward_sha256: String,
    pub max_rgb_residual: [f64; 3],
    pub p95_rgb_residual: [f64; 3],
    pub max_gray_residual: Option<f64>,
}
#[derive(Debug, Clone, Serialize)]
pub struct Measurement {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub feasible_selection: Option<FeasibleSelection>,
    pub model_assumptions: [&'static str; 4],
    pub recipe: &'static str,
    pub raw_id: usize,
    pub cell: [usize; 2],
    pub input49_sha256: String,
    pub input25_sha256: String,
    pub selected_source_indices: Vec<u8>,
    pub all_triples: u64,
    pub noncollinear_triples: u64,
    pub unique_models: u64,
    pub complete_triple_ledger_sha256: String,
    pub all_model_scores_sha256: String,
    pub winner_corners_exact_sha256: String,
    pub winning_source_indices: [u8; 3],
    pub winning_numerators: [[String; 3]; 3],
    pub winning_u8_denominator: String,
    pub score_numerator: String,
    pub score_denominator: String,
    pub rgb_coefficients: [[f64; 3]; 3],
    pub mean_background: [f64; 3],
    pub all49_rgb_residuals_sha256: String,
    pub max_far_rgb_residual: [f64; 3],
    pub original_constant: ForwardSummary,
    pub original_ols: ForwardSummary,
    pub lmeds: ForwardSummary,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
}
#[derive(Debug, Clone, Serialize)]
pub struct WinnerEvidence {
    pub all_triples: u64,
    pub noncollinear_triples: u64,
    pub unique_models: u64,
    pub complete_triple_ledger_sha256: String,
    pub all_model_scores_sha256: String,
    pub winning_source_indices: [u8; 3],
    pub numerators: [[String; 3]; 3],
    pub u8_denominator: String,
    pub score_numerator: String,
    pub score_denominator: String,
}
#[derive(Debug, Clone, Serialize)]
pub struct Unknown {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub feasible_selection: Option<FeasibleSelection>,
    pub completed_winner: Option<WinnerEvidence>,
    pub raw_id: usize,
    pub reason: String,
    pub input49_sha256: String,
    pub input25_sha256: String,
}
#[derive(Debug, Clone, Serialize)]
pub enum Record {
    Conditional(Measurement),
    Unknown(Unknown),
}
#[derive(Debug, Clone, Serialize)]
pub struct FeasibleSelection {
    pub recipe: &'static str,
    pub all_triples: u64,
    pub noncollinear_triples: u64,
    pub unique_models: u64,
    pub feasible_models: u64,
    pub infeasible_models: u64,
    pub feasible_triples: u64,
    pub infeasible_triples: u64,
    pub complete_triple_ledger_sha256: String,
    pub all_model_scores_sha256: String,
    pub complete_model_feasibility_sha256: String,
    pub unconstrained_winner: WinnerEvidence,
    pub unconstrained_feasible: bool,
    pub feasible_winner: Option<WinnerEvidence>,
}
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Model {
    d: i128,
    n: [[i128; 3]; 3],
}
#[derive(Debug)]
enum E {
    Unknown(&'static str),
    Resource(gaussian::Error),
}
impl From<gaussian::Error> for E {
    fn from(e: gaussian::Error) -> Self {
        Self::Resource(e)
    }
}
type R<T> = Result<T, E>;
fn t<W: Work>(w: &mut W) -> R<()> {
    w.charge(1)?;
    Ok(())
}
fn add<W: Work>(a: i128, b: i128, w: &mut W) -> R<i128> {
    t(w)?;
    a.checked_add(b).ok_or(E::Unknown("i128 add overflow"))
}
fn sub<W: Work>(a: i128, b: i128, w: &mut W) -> R<i128> {
    t(w)?;
    a.checked_sub(b).ok_or(E::Unknown("i128 sub overflow"))
}
fn mul<W: Work>(a: i128, b: i128, w: &mut W) -> R<i128> {
    t(w)?;
    a.checked_mul(b).ok_or(E::Unknown("i128 mul overflow"))
}
fn det<W: Work>(a: [[i128; 3]; 3], w: &mut W) -> R<i128> {
    let x = sub(mul(a[1][1], a[2][2], w)?, mul(a[1][2], a[2][1], w)?, w)?;
    let y = sub(mul(a[1][0], a[2][2], w)?, mul(a[1][2], a[2][0], w)?, w)?;
    let z = sub(mul(a[1][0], a[2][1], w)?, mul(a[1][1], a[2][0], w)?, w)?;
    add(
        sub(mul(a[0][0], x, w)?, mul(a[0][1], y, w)?, w)?,
        mul(a[0][2], z, w)?,
        w,
    )
}
fn gcd<W: Work>(mut a: i128, mut b: i128, w: &mut W) -> R<i128> {
    a = a.checked_abs().ok_or(E::Unknown("abs overflow"))?;
    b = b.checked_abs().ok_or(E::Unknown("abs overflow"))?;
    while b != 0 {
        t(w)?;
        let r = a % b;
        a = b;
        b = r;
    }
    Ok(a)
}
fn canonical<W: Work>(mut m: Model, w: &mut W) -> R<Model> {
    if m.d < 0 {
        m.d = mul(m.d, -1, w)?;
        for row in &mut m.n {
            for n in row {
                *n = mul(*n, -1, w)?;
            }
        }
    }
    let mut g = m.d;
    for row in m.n {
        for n in row {
            g = gcd(g, n, w)?;
        }
    }
    if g == 0 {
        return Err(E::Unknown("rank0"));
    }
    m.d /= g;
    for row in &mut m.n {
        for n in row {
            t(w)?;
            *n /= g;
        }
    }
    Ok(m)
}
fn solve<W: Work>(a: [[i128; 3]; 3], rhs: [[i128; 3]; 3], w: &mut W) -> R<Option<Model>> {
    let d = det(a, w)?;
    if d == 0 {
        return Ok(None);
    }
    let mut n = [[0; 3]; 3];
    for c in 0..3 {
        for k in 0..3 {
            let mut b = a;
            for r in 0..3 {
                b[r][k] = rhs[c][r];
            }
            n[c][k] = det(b, w)?;
        }
    }
    Ok(Some(canonical(Model { d, n }, w)?))
}
fn model_hash<W: Work>(h: &mut Sha256, m: &Model, w: &mut W) -> R<()> {
    t(w)?;
    h.update(m.d.to_le_bytes());
    for row in m.n {
        for n in row {
            t(w)?;
            h.update(n.to_le_bytes());
        }
    }
    Ok(())
}
#[derive(Clone)]
struct S {
    index: u8,
    offset: [i128; 2],
    id: u64,
    rgb: [u8; 3],
}
struct Samples {
    all: Vec<S>,
    far: Vec<usize>,
    hash49: String,
    hash25: String,
}
fn samples<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    cell: [usize; 2],
    i: &WidthInput,
    w: &mut W,
) -> R<Samples> {
    t(w)?;
    if width == 0
        || height == 0
        || width > 16384
        || height > 16384
        || width.checked_mul(height).is_none_or(|n| n > 8_000_000)
        || width.checked_mul(height).and_then(|n| n.checked_mul(4)) != Some(rgba.len())
        || cell[0] < 3
        || cell[1] < 3
        || cell[0].checked_add(3).is_none_or(|x| x >= width)
        || cell[1].checked_add(3).is_none_or(|y| y >= height)
    {
        return Err(E::Unknown("original opaque49/frame"));
    }
    if i.axis.iter().chain(i.normal.iter()).any(|v| !v.is_finite())
        || i.axis.iter().any(|v| v.abs() > 0.5)
        || (i.normal[0].hypot(i.normal[1]) - 1.).abs() > 32. * f64::EPSILON
        || i.origin != [-2., -2.]
    {
        return Err(E::Unknown("original axis/normal domain"));
    }
    let mut all = Vec::with_capacity(49);
    let mut far = Vec::with_capacity(49);
    let mut h = Sha256::new();
    h.update(RECIPE.as_bytes());
    let mut h25 = Sha256::new();
    for dy in -3i128..=3 {
        for dx in -3i128..=3 {
            w.charge(32)?;
            let index = all.len();
            let id = (cell[1] as i128 + dy) as usize * width + (cell[0] as i128 + dx) as usize;
            let p = &rgba[id * 4..id * 4 + 4];
            if p[3] != 255 {
                return Err(E::Unknown("49 not opaque"));
            }
            h.update((id as u64).to_le_bytes());
            h.update(p);
            let a = i.normal[0] * (dx as f64 - i.axis[0]);
            let b = i.normal[1] * (dy as f64 - i.axis[1]);
            let distance = (a + b).abs();
            let u = 64.
                * f64::EPSILON
                * (1.
                    + a.abs()
                    + b.abs()
                    + (dx as f64 - i.axis[0]).abs()
                    + (dy as f64 - i.axis[1]).abs());
            if (distance - 1.75).abs() <= u {
                return Err(E::Unknown("far selection boundary/roundoff"));
            }
            if distance - u > 1.75 {
                far.push(index);
            }
            if dx.abs() <= 2 && dy.abs() <= 2 {
                let k = ((dy + 2) * 5 + dx + 2) as usize;
                let gray = ((p[0] as u32 + p[1] as u32 + p[2] as u32) as f64 / 3.) / 255.;
                if i.pixel_ids[k] != id as u64 || i.gray25[k].to_bits() != gray.to_bits() {
                    return Err(E::Unknown("original25 identity"));
                }
                h25.update((id as u64).to_le_bytes());
                h25.update(p);
                h25.update(gray.to_bits().to_le_bytes());
            }
            all.push(S {
                index: index as u8,
                offset: [dx, dy],
                id: id as u64,
                rgb: [p[0], p[1], p[2]],
            });
        }
    }
    if far.len() < 3 {
        return Err(E::Unknown("far count"));
    }
    Ok(Samples {
        all,
        far,
        hash49: format!("{:x}", h.finalize()),
        hash25: format!("{:x}", h25.finalize()),
    })
}
fn value<W: Work>(m: &Model, c: usize, p: [i128; 2], w: &mut W) -> R<i128> {
    add(
        add(m.n[c][0], mul(m.n[c][1], p[0], w)?, w)?,
        mul(m.n[c][2], p[1], w)?,
        w,
    )
}
fn residual<W: Work>(m: &Model, s: &S, w: &mut W) -> R<i128> {
    let mut sum = 0;
    for c in 0..3 {
        let e = sub(mul(s.rgb[c] as i128, m.d, w)?, value(m, c, s.offset, w)?, w)?;
        sum = add(sum, mul(e, e, w)?, w)?;
    }
    Ok(sum)
}
fn score<W: Work>(m: &Model, s: &Samples, w: &mut W) -> R<(i128, i128)> {
    let mut r = Vec::with_capacity(s.far.len());
    for &k in &s.far {
        r.push(residual(m, &s.all[k], w)?);
    }
    w.charge((r.len() * r.len() + 1) as u64)?;
    r.sort_unstable();
    let len = r.len();
    let (num, mult) = if len % 2 == 0 {
        (add(r[len / 2 - 1], r[len / 2], w)?, 2)
    } else {
        (r[len / 2], 1)
    };
    let den = mul(mul(mul(m.d, m.d, w)?, 65_025, w)?, mult, w)?;
    let g = gcd(num, den, w)?;
    Ok((num / g, den / g))
}
fn less<W: Work>(a: (i128, i128), b: (i128, i128), w: &mut W) -> R<std::cmp::Ordering> {
    Ok(mul(a.0, b.1, w)?.cmp(&mul(b.0, a.1, w)?))
}
struct Win {
    model: Model,
    triple: [u8; 3],
    score: (i128, i128),
    triples: u64,
    nonzero: u64,
    unique: u64,
    ledger: String,
    scores: String,
}
fn robust<W: Work>(s: &Samples, w: &mut W) -> R<Win> {
    let n = s.far.len();
    let count = n
        .checked_mul(n - 1)
        .and_then(|x| x.checked_mul(n - 2))
        .map(|x| x / 6)
        .ok_or(E::Unknown("triple count overflow"))?;
    w.charge(
        (count as u64)
            .checked_mul(16)
            .ok_or(E::Unknown("candidate precharge"))?,
    )?;
    let mut models = BTreeMap::<Model, [u8; 3]>::new();
    let mut ledger = Sha256::new();
    ledger.update(b"lmeds-original49-all-triples-ledger-binary-v1");
    let mut triples = 0;
    let mut nonzero = 0;
    for a in 0..n - 2 {
        for b in a + 1..n - 1 {
            for c in b + 1..n {
                t(w)?;
                triples += 1;
                let ss = [&s.all[s.far[a]], &s.all[s.far[b]], &s.all[s.far[c]]];
                let triple = ss.map(|v| v.index);
                ledger.update(triple);
                let rows = ss.map(|v| [1, v.offset[0], v.offset[1]]);
                let rhs = std::array::from_fn(|ch| ss.map(|v| v.rgb[ch] as i128));
                if let Some(model) = solve(rows, rhs, w)? {
                    nonzero += 1;
                    ledger.update([1]);
                    model_hash(&mut ledger, &model, w)?;
                    w.charge(16)?;
                    models.entry(model).or_insert(triple);
                } else {
                    ledger.update([0]);
                }
            }
        }
    }
    let mut best: Option<(Model, [u8; 3], (i128, i128))> = None;
    let mut scores = Sha256::new();
    scores.update(b"lmeds-complete-unique-model-scores-v1");
    for (m, triple) in &models {
        let sc = score(m, s, w)?;
        model_hash(&mut scores, m, w)?;
        t(w)?;
        scores.update(triple);
        scores.update(sc.0.to_le_bytes());
        scores.update(sc.1.to_le_bytes());
        let replace = if let Some((_, bt, bs)) = &best {
            let order = less(sc, *bs, w)?;
            order.is_lt() || (order.is_eq() && triple < bt)
        } else {
            true
        };
        if replace {
            best = Some((m.clone(), *triple, sc));
        }
    }
    let (m, triple, score) = best.ok_or(E::Unknown("all far triples rank deficient"))?;
    t(w)?;
    Ok(Win {
        model: m,
        triple,
        score,
        triples,
        nonzero,
        unique: models.len() as u64,
        ledger: format!("{:x}", ledger.finalize()),
        scores: format!("{:x}", scores.finalize()),
    })
}
fn coefficients<W: Work>(m: &Model, w: &mut W) -> R<[[f64; 3]; 3]> {
    let d = mul(m.d, 255, w)?;
    let mut out = [[0.; 3]; 3];
    for c in 0..3 {
        for k in 0..3 {
            t(w)?;
            out[c][k] = m.n[c][k] as f64 / d as f64;
            if !out[c][k].is_finite() {
                return Err(E::Unknown("coefficient conversion"));
            }
        }
    }
    Ok(out)
}
// RGB以原u8为单位，角点±7/2；先用精确有理数验域，再作f64保守复检。
fn exact_corner_domain<W: Work>(m: &Model, w: &mut W) -> R<String> {
    let mut hash = Sha256::new();
    hash.update(b"winning-rgb-corners-exact-u8-over2d-v1");
    let top = mul(510, m.d, w)?;
    for c in 0..3 {
        for x in [-7i128, 7] {
            for y in [-7i128, 7] {
                let numerator = add(
                    add(mul(2, m.n[c][0], w)?, mul(x, m.n[c][1], w)?, w)?,
                    mul(y, m.n[c][2], w)?,
                    w,
                )?;
                if numerator < 0 || numerator > top {
                    return Err(E::Unknown("winning exact LMedS RGB outside [0,1]"));
                }
                t(w)?;
                hash.update(numerator.to_le_bytes());
                hash.update(m.d.to_le_bytes());
            }
        }
    }
    Ok(format!("{:x}", hash.finalize()))
}
// 新先验集合分类：域越界是false；任何checked数值/资源错误继续传播，绝不当不可行跳过。
fn exact_feasibility<W: Work>(m: &Model, w: &mut W) -> R<(bool, String)> {
    let mut hash = Sha256::new();
    hash.update(b"all-model-exact-rgb-corners-u8-over2d-v1");
    let top = mul(510, m.d, w)?;
    let mut feasible = true;
    for c in 0..3 {
        for x in [-7i128, 7] {
            for y in [-7i128, 7] {
                let v = add(
                    add(mul(2, m.n[c][0], w)?, mul(x, m.n[c][1], w)?, w)?,
                    mul(y, m.n[c][2], w)?,
                    w,
                )?;
                t(w)?;
                hash.update(v.to_le_bytes());
                hash.update(m.d.to_le_bytes());
                if v < 0 || v > top {
                    feasible = false;
                }
            }
        }
    }
    t(w)?;
    hash.update([u8::from(feasible)]);
    Ok((feasible, format!("{:x}", hash.finalize())))
}
fn winner_evidence(win: &Win) -> WinnerEvidence {
    WinnerEvidence {
        all_triples: win.triples,
        noncollinear_triples: win.nonzero,
        unique_models: win.unique,
        complete_triple_ledger_sha256: win.ledger.clone(),
        all_model_scores_sha256: win.scores.clone(),
        winning_source_indices: win.triple,
        numerators: win.model.n.map(|r| r.map(|v| v.to_string())),
        u8_denominator: win.model.d.to_string(),
        score_numerator: win.score.0.to_string(),
        score_denominator: win.score.1.to_string(),
    }
}
struct FeasibleRun {
    chosen: Option<Win>,
    proof: FeasibleSelection,
}
fn robust_feasible<W: Work>(s: &Samples, w: &mut W) -> R<FeasibleRun> {
    let n = s.far.len();
    let count = n
        .checked_mul(n - 1)
        .and_then(|x| x.checked_mul(n - 2))
        .map(|x| x / 6)
        .ok_or(E::Unknown("triple count overflow"))?;
    w.charge(
        (count as u64)
            .checked_mul(16)
            .ok_or(E::Unknown("candidate precharge"))?,
    )?;
    let mut models = BTreeMap::<Model, ([u8; 3], u64)>::new();
    let mut ledger = Sha256::new();
    ledger.update(b"lmeds-original49-all-triples-ledger-binary-v1");
    let mut triples = 0u64;
    let mut nonzero = 0u64;
    for a in 0..n - 2 {
        for b in a + 1..n - 1 {
            for c in b + 1..n {
                t(w)?;
                triples = triples
                    .checked_add(1)
                    .ok_or(E::Unknown("triple count overflow"))?;
                let ss = [&s.all[s.far[a]], &s.all[s.far[b]], &s.all[s.far[c]]];
                let triple = ss.map(|v| v.index);
                ledger.update(triple);
                let rows = ss.map(|v| [1, v.offset[0], v.offset[1]]);
                let rhs = std::array::from_fn(|ch| ss.map(|v| v.rgb[ch] as i128));
                if let Some(model) = solve(rows, rhs, w)? {
                    nonzero = nonzero
                        .checked_add(1)
                        .ok_or(E::Unknown("nonzero count overflow"))?;
                    ledger.update([1]);
                    model_hash(&mut ledger, &model, w)?;
                    w.charge(16)?;
                    let entry = models.entry(model).or_insert((triple, 0));
                    entry.1 = entry
                        .1
                        .checked_add(1)
                        .ok_or(E::Unknown("multiplicity overflow"))?;
                } else {
                    ledger.update([0]);
                }
            }
        }
    }
    let mut unconstrained: Option<(Model, [u8; 3], (i128, i128), bool)> = None;
    let mut chosen: Option<(Model, [u8; 3], (i128, i128))> = None;
    let mut scores = Sha256::new();
    scores.update(b"lmeds-complete-unique-model-scores-v1");
    let mut feasibility = Sha256::new();
    feasibility.update(b"complete-exact-rgb-feasible-set-ledger-v1");
    let (mut feasible_models, mut infeasible_models, mut feasible_triples, mut infeasible_triples) =
        (0u64, 0u64, 0u64, 0u64);
    for (model, (triple, multiplicity)) in &models {
        let (valid, corners) = exact_feasibility(model, w)?;
        let sc = score(model, s, w)?;
        model_hash(&mut scores, model, w)?;
        t(w)?;
        scores.update(triple);
        scores.update(sc.0.to_le_bytes());
        scores.update(sc.1.to_le_bytes());
        model_hash(&mut feasibility, model, w)?;
        w.charge(5)?;
        feasibility.update(triple);
        feasibility.update(multiplicity.to_le_bytes());
        feasibility.update([u8::from(valid)]);
        feasibility.update(corners.as_bytes());
        if valid {
            feasible_models = feasible_models
                .checked_add(1)
                .ok_or(E::Unknown("feasible count overflow"))?;
            feasible_triples = feasible_triples
                .checked_add(*multiplicity)
                .ok_or(E::Unknown("feasible multiplicity overflow"))?;
        } else {
            infeasible_models = infeasible_models
                .checked_add(1)
                .ok_or(E::Unknown("infeasible count overflow"))?;
            infeasible_triples = infeasible_triples
                .checked_add(*multiplicity)
                .ok_or(E::Unknown("infeasible multiplicity overflow"))?;
        }
        let replace_un = if let Some((_, bt, bs, _)) = &unconstrained {
            let order = less(sc, *bs, w)?;
            order.is_lt() || (order.is_eq() && triple < bt)
        } else {
            true
        };
        if replace_un {
            unconstrained = Some((model.clone(), *triple, sc, valid));
        }
        if valid {
            let replace = if let Some((_, bt, bs)) = &chosen {
                let order = less(sc, *bs, w)?;
                order.is_lt() || (order.is_eq() && triple < bt)
            } else {
                true
            };
            if replace {
                chosen = Some((model.clone(), *triple, sc));
            }
        }
    }
    let (um, ut, us, unconstrained_feasible) =
        unconstrained.ok_or(E::Unknown("all far triples rank deficient"))?;
    let ledger = format!("{:x}", ledger.finalize());
    let scores = format!("{:x}", scores.finalize());
    let unique = models.len() as u64;
    t(w)?;
    let un = Win {
        model: um,
        triple: ut,
        score: us,
        triples,
        nonzero,
        unique,
        ledger: ledger.clone(),
        scores: scores.clone(),
    };
    let chosen = chosen.map(|(model, triple, score)| Win {
        model,
        triple,
        score,
        triples,
        nonzero,
        unique,
        ledger: ledger.clone(),
        scores: scores.clone(),
    });
    w.charge(4096)?;
    let proof = FeasibleSelection {
        recipe: FEASIBLE_RECIPE,
        all_triples: triples,
        noncollinear_triples: nonzero,
        unique_models: unique,
        feasible_models,
        infeasible_models,
        feasible_triples,
        infeasible_triples,
        complete_triple_ledger_sha256: ledger,
        all_model_scores_sha256: scores,
        complete_model_feasibility_sha256: format!("{:x}", feasibility.finalize()),
        unconstrained_winner: winner_evidence(&un),
        unconstrained_feasible,
        feasible_winner: chosen.as_ref().map(winner_evidence),
    };
    Ok(FeasibleRun { chosen, proof })
}
fn mean<W: Work>(c: [[f64; 3]; 3], w: &mut W) -> R<[f64; 3]> {
    w.charge(12)?;
    Ok(std::array::from_fn(|k| {
        ((c[0][k] + c[1][k]) + c[2][k]) / 3.
    }))
}
fn ols<W: Work>(s: &Samples, w: &mut W) -> R<Option<Model>> {
    let mut a = [[0; 3]; 3];
    let mut rhs = [[0; 3]; 3];
    for &k in &s.far {
        let p = &s.all[k];
        let row = [1, p.offset[0], p.offset[1]];
        for i in 0..3 {
            for j in 0..3 {
                a[i][j] = add(a[i][j], mul(row[i], row[j], w)?, w)?;
            }
            for c in 0..3 {
                rhs[c][i] = add(rhs[c][i], mul(row[i], p.rgb[c] as i128, w)?, w)?;
            }
        }
    }
    solve(a, rhs, w)
}
fn forward<W: Work>(
    input: &WidthInput,
    c: [[f64; 3]; 3],
    s: &Samples,
    background_override: Option<[f64; 3]>,
    w: &mut W,
) -> R<(ForwardSummary, width::Outcome<width::Observation>)> {
    let bg = if let Some(bg) = background_override {
        bg
    } else {
        mean(c, w)?
    };
    let o = width::observe(
        &width::Input {
            gray: &input.gray25,
            pixel_ids: &input.pixel_ids,
            origin: input.origin,
            axis: input.axis,
            normal: input.normal,
            background: bg,
            point_id: input.raw_id as u64,
        },
        &mut WidthWork(w),
    )
    .map_err(|_| E::Resource(gaussian::Error::Resource("original width fatal/cancel")))?;
    let mut summary = ForwardSummary {
        status: "unknown".into(),
        reasons: vec![],
        width: None,
        target_mass: None,
        all25_rgb_forward_sha256: String::new(),
        all25_gray_forward_sha256: String::new(),
        max_rgb_residual: [0.; 3],
        p95_rgb_residual: [0.; 3],
        max_gray_residual: None,
    };
    if let width::Outcome::Unknown(u) = &o {
        summary.reasons = u.reasons.iter().map(|s| s.to_string()).collect();
        summary.target_mass = u.target_mass;
        return Ok((summary, o));
    }
    let width::Outcome::Conditional(obs) = &o else {
        unreachable!()
    };
    summary.status = "conditional".into();
    summary.width = Some(obs.width);
    summary.target_mass = Some(obs.target_mass);
    summary.max_gray_residual = Some(obs.max_abs_residual);
    let mut hash = Sha256::new();
    let mut gray_hash = Sha256::new();
    let mut values = Vec::new();
    for ch in 0..3 {
        let p = width::predictions(
            input.origin,
            input.normal,
            input.axis,
            c[ch],
            obs.width,
            &mut WidthWork(w),
        )
        .map_err(|_| E::Resource(gaussian::Error::Resource("original RGB prediction fatal")))?;
        let mut residuals = Vec::with_capacity(25);
        for k in 0..25 {
            w.charge(6)?;
            let x = k % 5;
            let y = k / 5;
            let original = &s.all[(y + 1) * 7 + x + 1];
            let e = p.values[k] - original.rgb[ch] as f64 / 255.;
            hash.update(p.values[k].to_bits().to_le_bytes());
            hash.update(e.to_bits().to_le_bytes());
            residuals.push(e.abs());
        }
        w.charge(625)?;
        residuals.sort_by(f64::total_cmp);
        summary.max_rgb_residual[ch] = residuals[24];
        summary.p95_rgb_residual[ch] = residuals[23];
        values.push(p.values);
    }
    for k in 0..25 {
        w.charge(4)?;
        gray_hash.update(obs.prediction.values[k].to_bits().to_le_bytes());
        gray_hash.update(obs.residuals[k].to_bits().to_le_bytes());
    }
    summary.all25_rgb_forward_sha256 = format!("{:x}", hash.finalize());
    summary.all25_gray_forward_sha256 = format!("{:x}", gray_hash.finalize());
    Ok((summary, o))
}
pub struct Measured {
    pub record: Record,
    pub background: Option<[f64; 3]>,
    pub observation: width::Outcome<width::Observation>,
}
fn measure_inner<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    cell: [usize; 2],
    input: &WidthInput,
    constant_rgb: [u8; 3],
    selection: Selection,
    w: &mut W,
) -> Result<Measured, Error> {
    let mut feasible_selection = None;
    let mut completed_winner = None;
    let mut hash49 = String::new();
    let mut hash25 = String::new();
    let result = (|| -> R<Measured> {
        let s = samples(rgba, width, height, cell, input, w)?;
        hash49 = s.hash49.clone();
        hash25 = s.hash25.clone();
        let winner = if selection == Selection::Unconstrained {
            robust(&s, w)?
        } else {
            let result = robust_feasible(&s, w)?;
            completed_winner = Some(result.proof.unconstrained_winner.clone());
            feasible_selection = Some(result.proof);
            result
                .chosen
                .ok_or(E::Unknown("no exact-RGB-feasible LMedS model"))?
        };
        w.charge(1024)?;
        completed_winner = Some(WinnerEvidence {
            all_triples: winner.triples,
            noncollinear_triples: winner.nonzero,
            unique_models: winner.unique,
            complete_triple_ledger_sha256: winner.ledger.clone(),
            all_model_scores_sha256: winner.scores.clone(),
            winning_source_indices: winner.triple,
            numerators: winner.model.n.map(|r| r.map(|n| n.to_string())),
            u8_denominator: winner.model.d.to_string(),
            score_numerator: winner.score.0.to_string(),
            score_denominator: winner.score.1.to_string(),
        });

        let winner_corners_exact_sha256 = exact_corner_domain(&winner.model, w)?;
        let c = coefficients(&winner.model, w)?;
        // 必须先按精确score选唯一赢家，再验域；绝不筛域后挑次优。
        for row in c {
            for x in [-3.5, 3.5] {
                for y in [-3.5, 3.5] {
                    w.charge(4)?;
                    let p = (row[0] + row[1] * x) + row[2] * y;
                    if !p.is_finite() || !(0.0..=1.).contains(&p) {
                        return Err(E::Unknown("winning LMedS RGB outside [0,1]"));
                    }
                }
            }
        }
        let constant = std::array::from_fn(|c| [constant_rgb[c] as f64 / 255., 0., 0.]);
        let (old, _) = forward(input, constant, &s, Some(input.background), w)?;
        let ols_model = ols(&s, w)?;
        let original_ols = if let Some(m) = ols_model {
            let cc = coefficients(&m, w)?;
            forward(input, cc, &s, None, w)?.0
        } else {
            ForwardSummary {
                status: "unknown".into(),
                reasons: vec!["OLS rank deficient".into()],
                width: None,
                target_mass: None,
                all25_rgb_forward_sha256: String::new(),
                all25_gray_forward_sha256: String::new(),
                max_rgb_residual: [0.; 3],
                p95_rgb_residual: [0.; 3],
                max_gray_residual: None,
            }
        };
        let (lmeds, observation) = forward(input, c, &s, None, w)?;
        let bg = mean(c, w)?;
        let mut max = [0f64; 3];
        let mut h = Sha256::new();
        for p in &s.all {
            for ch in 0..3 {
                w.charge(8)?;
                let predicted =
                    (c[ch][0] + c[ch][1] * p.offset[0] as f64) + c[ch][2] * p.offset[1] as f64;
                let e = p.rgb[ch] as f64 / 255. - predicted;
                h.update(e.to_bits().to_le_bytes());
                if s.far.contains(&(p.index as usize)) {
                    max[ch] = max[ch].max(e.abs());
                }
            }
        }
        t(w)?;
        let measurement = Measurement {
            feasible_selection: feasible_selection.clone(),
            model_assumptions: if selection == Selection::Unconstrained {
                [
                    "encoded RGB; local affine far background is conditional",
                    "original width assumes FG RGB=(1,1,1); source White>=250 does not prove exact-white material",
                    "all far triples scored before winner domain check; no replacement winner",
                    "25 infinite-strip forward only; final band/Fit/topology/physical/endpoint gates pending",
                ]
            } else {
                [
                    "encoded RGB; local affine far background is conditional",
                    "original width FG RGB=(1,1,1) remains an assumption; source White>=250 does not prove material",
                    "all candidates retained; exact RGB feasible set is fixed before median optimum; unconstrained winner retained",
                    "25 infinite-strip forward only; final band/Fit/topology/physical/endpoint gates pending",
                ]
            },
            recipe: if selection == Selection::Unconstrained {
                RECIPE
            } else {
                FEASIBLE_RECIPE
            },
            raw_id: input.raw_id,
            cell,
            input49_sha256: s.hash49,
            input25_sha256: s.hash25,
            selected_source_indices: s.far.iter().map(|k| *k as u8).collect(),
            all_triples: winner.triples,
            noncollinear_triples: winner.nonzero,
            unique_models: winner.unique,
            complete_triple_ledger_sha256: winner.ledger,
            all_model_scores_sha256: winner.scores,
            winner_corners_exact_sha256,
            winning_source_indices: winner.triple,
            winning_numerators: winner.model.n.map(|r| r.map(|v| v.to_string())),
            winning_u8_denominator: winner.model.d.to_string(),
            score_numerator: winner.score.0.to_string(),
            score_denominator: winner.score.1.to_string(),
            rgb_coefficients: c,
            mean_background: bg,
            all49_rgb_residuals_sha256: format!("{:x}", h.finalize()),
            max_far_rgb_residual: max,
            original_constant: old,
            original_ols,
            lmeds,
            source_approved: false,
            physical_width_approved: false,
            design_endpoints_approved: false,
            quality_accepted: false,
        };
        Ok(Measured {
            record: Record::Conditional(measurement),
            background: Some(bg),
            observation,
        })
    })();
    match result {
        Ok(v) => Ok(v),
        Err(E::Resource(e)) => Err(Error::Resource(e)),
        Err(E::Unknown(reason)) => {
            w.charge(1)?;
            Ok(Measured {
                record: Record::Unknown(Unknown {
                    feasible_selection,
                    completed_winner,
                    raw_id: input.raw_id,
                    reason: reason.into(),
                    input49_sha256: hash49,
                    input25_sha256: hash25,
                }),
                background: None,
                observation: width::Outcome::Unknown(width::Unknown {
                    reasons: vec!["measured LMedS background UNKNOWN"],
                    target_mass: None,
                }),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_even_median_and_tie_are_not_float_order() {
        let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
        assert_eq!(
            less((1, 3), (2, 6), &mut w).unwrap(),
            std::cmp::Ordering::Equal
        );
        assert!(less((i128::MAX, 1), (1, 2), &mut w).is_err());
    }
    #[test]
    fn exact_corner_oracle_rejects_outside_even_when_f64_rounds_to_one() {
        let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
        let d = 1i128 << 100;
        let n = 255 * d + 1;
        assert_eq!(n as f64 / (255 * d) as f64, 1.);
        let outside = Model {
            d,
            n: [[n, 0, 0]; 3],
        };
        assert!(exact_corner_domain(&outside, &mut w).is_err());
        let inside = Model {
            d,
            n: [[255 * d - 1, 0, 0]; 3],
        };
        assert!(exact_corner_domain(&inside, &mut w).is_ok());
    }
}

/// 每点保持原64M/90s局部门，且同一个whole父账先收；不重置whole。
pub fn measure<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    cell: [usize; 2],
    input: &WidthInput,
    constant_rgb: [u8; 3],
    parent: &mut W,
) -> Result<Measured, Error> {
    let mut w = crate::Shared {
        parent,
        local: gaussian::Budget::new(64_000_000, None)?,
    };
    measure_inner(
        rgba,
        width,
        height,
        cell,
        input,
        constant_rgb,
        Selection::Unconstrained,
        &mut w,
    )
}

pub fn measure_feasible<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    cell: [usize; 2],
    input: &WidthInput,
    constant_rgb: [u8; 3],
    parent: &mut W,
) -> Result<Measured, Error> {
    let mut w = crate::Shared {
        parent,
        local: gaussian::Budget::new(64_000_000, None)?,
    };
    measure_inner(
        rgba,
        width,
        height,
        cell,
        input,
        constant_rgb,
        Selection::ExactRgbFeasible,
        &mut w,
    )
}

#[cfg(test)]
mod feasible_controls {
    use super::*;
    #[test]
    fn numeric_and_resource_errors_are_not_ordinary_infeasible_models() {
        let mut w = gaussian::Budget::new(64_000_000, None).unwrap();
        let huge = Model {
            d: i128::MAX,
            n: [[0; 3]; 3],
        };
        assert!(matches!(
            exact_feasibility(&huge, &mut w),
            Err(E::Unknown("i128 mul overflow"))
        ));
        let outside = Model {
            d: 1,
            n: [[300, 0, 0]; 3],
        };
        assert!(!exact_feasibility(&outside, &mut w).unwrap().0);
        let mut denied = gaussian::Budget::new(0, None).unwrap();
        assert!(matches!(
            exact_feasibility(&outside, &mut denied),
            Err(E::Resource(_))
        ));
    }
}
