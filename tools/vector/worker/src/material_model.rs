//! 无依赖局部两材质连续凸线带。只给条件几何，不提供source或意图权威。
//! 优化器为固定有界阻尼GaussNewton，非SciPy TRF数值等价实现。
use std::f64::consts::FRAC_PI_4;

pub const MAX_ITERATIONS: usize = 64;
pub const MAX_RESIDUAL_CALLS: usize = 320;
pub const ALGORITHM: &str = "bounded-forward-difference-damped-GaussNewton-v1";
const EPS: f64 = 64.0 * f64::EPSILON;

#[derive(Clone, Debug, PartialEq)]
pub struct RgbBox {
    pub lo: [f64; 3],
    pub hi: [f64; 3],
}
#[derive(Clone, Debug)]
pub struct Patch {
    pub rgb: [[f64; 3]; 25],
    pub train: [bool; 25],
    /// 原像素中心，行优先，raw_corner与它们同一原像素坐标系。
    pub coords: [[f64; 2]; 25],
    pub raw_corner: [f64; 2],
}
#[derive(Clone, Debug)]
pub struct Appearance {
    pub predicted: [f64; 3],
    pub residual: [f64; 3],
    pub l2: f64,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Initial {
    pub params: [f64; 4],
    pub lower: [f64; 4],
    pub upper: [f64; 4],
    pub centroid: [f64; 2],
    pub covariance: [[f64; 2]; 2],
    pub eigenvalues: [f64; 2],
    pub axis: [f64; 2],
    pub weights: Vec<f64>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Solver {
    pub params: [f64; 4],
    pub calls: usize,
    pub iterations: usize,
    pub cost: f64,
    pub converged: bool,
    pub budget_exhausted: bool,
    pub reason: &'static str,
}
#[derive(Clone, Debug)]
pub struct Evaluation {
    pub alpha: [f64; 25],
    pub predicted_rgb: [[f64; 3]; 25],
    pub residual_l2: [f64; 25],
    pub projections_local: [[f64; 2]; 2],
    pub projections_global: [[f64; 2]; 2],
    pub movement: [f64; 2],
    pub other_slack: [f64; 2],
    pub all_rgb_pass: bool,
    pub training_rgb_pass: bool,
    pub heldout_rgb_pass: bool,
    pub physical_pass: bool,
    pub movement_pass: bool,
    pub actual_arm_pass: bool,
    pub distinct: bool,
}
#[derive(Clone, Debug)]
pub struct Fit {
    pub initial: Option<Initial>,
    pub solver: Option<Solver>,
    pub evaluation: Option<Evaluation>,
    pub supported: bool,
    pub reasons: Vec<&'static str>,
}

fn dot(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}
fn distance(a: [f64; 2], b: [f64; 2]) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn valid_box(b: &RgbBox) -> bool {
    (0..3).all(|i| {
        b.lo[i].is_finite()
            && b.hi[i].is_finite()
            && 0.0 <= b.lo[i]
            && b.lo[i] <= b.hi[i]
            && b.hi[i] <= 1.0
    })
}
fn separation(a: &RgbBox, b: &RgbBox) -> f64 {
    (0..3)
        .map(|i| (a.lo[i] - b.hi[i]).max(b.lo[i] - a.hi[i]).max(0.0).powi(2))
        .sum::<f64>()
        .sqrt()
}
fn local_centers(p: &Patch) -> [[f64; 2]; 25] {
    let origin = [p.raw_corner[0] + 0.5, p.raw_corner[1] + 0.5];
    std::array::from_fn(|i| [p.coords[i][0] - origin[0], p.coords[i][1] - origin[1]])
}
fn halfplane(poly: &[[f64; 2]], normal: [f64; 2], bound: f64) -> Vec<[f64; 2]> {
    let mut out = Vec::with_capacity(poly.len() + 1);
    let Some(&last) = poly.last() else {
        return out;
    };
    let mut a = last;
    let mut fa = dot(normal, a) - bound;
    for &q in poly {
        let fq = dot(normal, q) - bound;
        if (fa <= 0.0) != (fq <= 0.0) {
            let t = fa / (fa - fq);
            out.push([a[0] + t * (q[0] - a[0]), a[1] + t * (q[1] - a[1])]);
        }
        if fq <= 0.0 {
            out.push(q);
        }
        a = q;
        fa = fq;
    }
    out
}
fn polygon_area(poly: &[[f64; 2]]) -> f64 {
    if poly.len() < 3 {
        return 0.0;
    }
    let origin = poly[0];
    let mut area = 0.0;
    for i in 1..poly.len() - 1 {
        let a = [poly[i][0] - origin[0], poly[i][1] - origin[1]];
        let b = [poly[i + 1][0] - origin[0], poly[i + 1][1] - origin[1]];
        area += a[0] * b[1] - a[1] * b[0];
    }
    area.abs() / 2.0
}

pub fn coverage(center: [f64; 2], p: [f64; 4]) -> Result<f64, &'static str> {
    if !center.iter().chain(p.iter()).all(|x| x.is_finite()) || p[2] < 0.0 {
        return Err("INVALID_COVERAGE_INPUT");
    }
    let n = [p[0].cos(), p[0].sin()];
    let t = [-n[1], n[0]];
    let [x, y] = center;
    let polygon = vec![
        [x - 0.5, y - 0.5],
        [x + 0.5, y - 0.5],
        [x + 0.5, y + 0.5],
        [x - 0.5, y + 0.5],
    ];
    let q1 = [n[0] - 0.5 * p[3] * t[0], n[1] - 0.5 * p[3] * t[1]];
    let q2 = [-n[0] - 0.5 * p[3] * t[0], -n[1] - 0.5 * p[3] * t[1]];
    Ok(polygon_area(&halfplane(
        &halfplane(&polygon, q1, p[1] + p[2] / 2.0),
        q2,
        -p[1] + p[2] / 2.0,
    )))
}
/// 独立平行线实现，仅供原90控例对照。
pub fn parallel_coverage(
    center: [f64; 2],
    theta: f64,
    offset: f64,
    width: f64,
) -> Result<f64, &'static str> {
    if !center
        .iter()
        .chain([theta, offset, width].iter())
        .all(|x| x.is_finite())
        || width < 0.0
    {
        return Err("INVALID_PARALLEL_INPUT");
    }
    let [x, y] = center;
    let n = [theta.cos(), theta.sin()];
    let polygon = vec![
        [x - 0.5, y - 0.5],
        [x + 0.5, y - 0.5],
        [x + 0.5, y + 0.5],
        [x - 0.5, y + 0.5],
    ];
    Ok(polygon_area(&halfplane(
        &halfplane(&polygon, n, offset + width / 2.0),
        [-n[0], -n[1]],
        -offset + width / 2.0,
    )))
}
pub fn appearance(
    alpha: f64,
    fg: &RgbBox,
    bg: &RgbBox,
    pixel: [f64; 3],
) -> Result<Appearance, &'static str> {
    if !alpha.is_finite()
        || !pixel.iter().all(|x| x.is_finite())
        || !valid_box(fg)
        || !valid_box(bg)
    {
        return Err("INVALID_APPEARANCE_INPUT");
    }
    let predicted = std::array::from_fn(|i| {
        let lower = (1.0 - alpha) * bg.lo[i] + alpha * fg.lo[i];
        let upper = (1.0 - alpha) * bg.hi[i] + alpha * fg.hi[i];
        pixel[i].max(lower).min(upper)
    });
    let residual: [f64; 3] = std::array::from_fn(|i| predicted[i] - pixel[i]);
    Ok(Appearance {
        predicted,
        residual,
        l2: residual.iter().map(|x| x * x).sum::<f64>().sqrt(),
    })
}
pub fn alpha_outer_interval(
    pixel: [f64; 3],
    fg: &RgbBox,
    bg: &RgbBox,
    tau: f64,
) -> Option<[f64; 2]> {
    if !tau.is_finite()
        || tau < 0.0
        || !valid_box(fg)
        || !valid_box(bg)
        || !pixel.iter().all(|x| x.is_finite())
    {
        return None;
    }
    let (mut lo, mut hi) = (0.0_f64, 1.0_f64);
    for i in 0..3 {
        for (slope, constant) in [
            (fg.lo[i] - bg.lo[i], pixel[i] + tau - bg.lo[i]),
            (bg.hi[i] - fg.hi[i], bg.hi[i] - pixel[i] + tau),
        ] {
            if slope > 0.0 {
                hi = hi.min(constant / slope);
            } else if slope < 0.0 {
                lo = lo.max(constant / slope);
            } else if constant < 0.0 {
                return None;
            }
        }
    }
    if lo <= hi {
        Some([lo.max(0.0), hi.min(1.0)])
    } else {
        None
    }
}
pub fn projections(corner: [f64; 2], p: [f64; 4]) -> Result<[[f64; 2]; 2], &'static str> {
    if !corner.iter().chain(p.iter()).all(|x| x.is_finite()) || p[2] < 0.0 {
        return Err("INVALID_PROJECTION_INPUT");
    }
    let n = [p[0].cos(), p[0].sin()];
    let t = [-n[1], n[0]];
    Ok(std::array::from_fn(|i| {
        let sign = if i == 0 { 1.0 } else { -1.0 };
        let q = [
            sign * n[0] - 0.5 * p[3] * t[0],
            sign * n[1] - 0.5 * p[3] * t[1],
        ];
        let b = sign * p[1] + p[2] / 2.0;
        let delta = (b - dot(q, corner)) / dot(q, q);
        [corner[0] + delta * q[0], corner[1] + delta * q[1]]
    }))
}
pub fn evaluate(
    patch: &Patch,
    fg: &RgbBox,
    bg: &RgbBox,
    params: [f64; 4],
    tau: f64,
) -> Result<Evaluation, &'static str> {
    let local = local_centers(patch);
    let mut alpha = [0.0; 25];
    let mut rgb = [[0.0; 3]; 25];
    let mut residual = [0.0; 25];
    for i in 0..25 {
        alpha[i] = coverage(local[i], params)?;
        let a = appearance(alpha[i], fg, bg, patch.rgb[i])?;
        rgb[i] = a.predicted;
        residual[i] = a.l2;
    }
    let raw = [-0.5; 2];
    let points = projections(raw, params)?;
    let movement = [distance(points[0], raw), distance(points[1], raw)];
    let n = [params[0].cos(), params[0].sin()];
    let t = [-n[1], n[0]];
    let other_slack = std::array::from_fn(|i| {
        let sign = if i == 0 { -1.0 } else { 1.0 };
        let q = [
            sign * n[0] - 0.5 * params[3] * t[0],
            sign * n[1] - 0.5 * params[3] * t[1],
        ];
        sign * params[1] + params[2] / 2.0 - dot(q, points[i])
    });
    let origin = [patch.raw_corner[0] + 0.5, patch.raw_corner[1] + 0.5];
    Ok(Evaluation {
        alpha,
        predicted_rgb: rgb,
        residual_l2: residual,
        projections_local: points,
        projections_global: std::array::from_fn(|i| {
            [points[i][0] + origin[0], points[i][1] + origin[1]]
        }),
        movement,
        other_slack,
        all_rgb_pass: residual.iter().all(|x| x.is_finite() && *x <= tau),
        training_rgb_pass: (0..25)
            .filter(|&i| patch.train[i])
            .all(|i| residual[i] <= tau),
        heldout_rgb_pass: (0..25)
            .filter(|&i| !patch.train[i])
            .all(|i| residual[i] <= tau),
        physical_pass: alpha
            .iter()
            .all(|x| x.is_finite() && *x >= -EPS && *x <= 1.0 + EPS),
        movement_pass: movement.iter().all(|x| *x <= 1.0),
        actual_arm_pass: other_slack
            .iter()
            .all(|x| *x >= -EPS * 1.0_f64.max(params[1].abs()).max(params[2])),
        distinct: distance(points[0], points[1]) > 0.0,
    })
}

pub fn initialize(p: &Patch, fg: &RgbBox, bg: &RgbBox, tau: f64) -> Result<Initial, &'static str> {
    let local = local_centers(p);
    let mut weights = Vec::new();
    let mut points = Vec::new();
    for i in 0..25 {
        if p.train[i] {
            let interval = alpha_outer_interval(p.rgb[i], fg, bg, tau)
                .ok_or("TRAINING_PIXEL_OUTSIDE_ALL_MATERIAL_MIXTURES")?;
            weights.push((interval[0] + interval[1]) / 2.0);
            points.push(local[i]);
        }
    }
    let total = weights.iter().sum::<f64>();
    if !total.is_finite() || total <= 0.0 || points.is_empty() {
        return Err("TRAINING_FOREGROUND_MASS_ZERO_OR_NONFINITE");
    }
    let centroid = std::array::from_fn(|j| {
        points
            .iter()
            .zip(&weights)
            .map(|(v, w)| v[j] * w)
            .sum::<f64>()
            / total
    });
    let covariance: [[f64; 2]; 2] = std::array::from_fn(|i| {
        std::array::from_fn(|j| {
            points
                .iter()
                .zip(&weights)
                .map(|(p, w)| (p[i] - centroid[i]) * (p[j] - centroid[j]) * w)
                .sum::<f64>()
                / total
        })
    });
    let a = covariance[0][0];
    let b = covariance[0][1];
    let d = covariance[1][1];
    let gap = (a - d).hypot(2.0 * b);
    let trace = a + d;
    let eigenvalues = [(trace - gap) / 2.0, (trace + gap) / 2.0];
    if eigenvalues[1] <= 0.0 || gap <= f64::EPSILON.sqrt() * 1.0_f64.max(eigenvalues[1]) {
        return Err("TRAINING_PCA_AXIS_DEGENERATE");
    }
    let angle = (2.0 * b).atan2(a - d) / 2.0;
    let axis = [angle.cos(), angle.sin()];
    let mut n = [-axis[1], axis[0]];
    if n[0] < 0.0 || (n[0] == 0.0 && n[1] < 0.0) {
        n = [-n[0], -n[1]];
    }
    let theta = n[1].atan2(n[0]);
    let offset = dot(centroid, n);
    let projected_length = 5.0 * (axis[0].abs() + axis[1].abs());
    let width = total * (25.0 / points.len() as f64) / projected_length;
    let params = [theta, offset, width, 0.0];
    let lower = [theta - FRAC_PI_4, offset - 1.0, 1e-6, -1.0];
    let upper = [theta + FRAC_PI_4, offset + 1.0, 2.0, 1.0];
    Ok(Initial {
        params,
        lower,
        upper,
        centroid,
        covariance,
        eigenvalues,
        axis,
        weights,
    })
}
fn interior(p: [f64; 4], initial: &Initial) -> bool {
    (0..4).all(|i| {
        p[i].is_finite()
            && p[i] - initial.lower[i]
                > EPS
                    * 1.0_f64
                        .max(initial.lower[i].abs())
                        .max(initial.upper[i].abs())
            && initial.upper[i] - p[i]
                > EPS
                    * 1.0_f64
                        .max(initial.lower[i].abs())
                        .max(initial.upper[i].abs())
    })
}
fn training_residual(
    p: &Patch,
    fg: &RgbBox,
    bg: &RgbBox,
    params: [f64; 4],
    calls: &mut usize,
    limit: usize,
) -> Result<Vec<f64>, &'static str> {
    if *calls >= limit {
        return Err("RESIDUAL_CALL_BUDGET_EXCEEDED");
    }
    *calls += 1;
    let local = local_centers(p);
    let mut residual = Vec::new();
    for i in 0..25 {
        if p.train[i] {
            residual.extend(appearance(coverage(local[i], params)?, fg, bg, p.rgb[i])?.residual);
        }
    }
    Ok(residual)
}
fn cost(r: &[f64]) -> f64 {
    r.iter().map(|x| x * x).sum::<f64>() / 2.0
}
fn solve4(mut a: [[f64; 4]; 4], mut b: [f64; 4]) -> Option<[f64; 4]> {
    for col in 0..4 {
        let pivot = (col..4).max_by(|&i, &j| a[i][col].abs().total_cmp(&a[j][col].abs()))?;
        if !a[pivot][col].is_finite() || a[pivot][col] == 0.0 {
            return None;
        }
        a.swap(col, pivot);
        b.swap(col, pivot);
        for row in col + 1..4 {
            let ratio = a[row][col] / a[col][col];
            for k in col..4 {
                a[row][k] -= ratio * a[col][k];
            }
            b[row] -= ratio * b[col];
        }
    }
    let mut x = [0.0; 4];
    for row in (0..4).rev() {
        x[row] = (b[row] - (row + 1..4).map(|j| a[row][j] * x[j]).sum::<f64>()) / a[row][row];
    }
    if x.iter().all(|v| v.is_finite()) {
        Some(x)
    } else {
        None
    }
}
fn optimize(
    p: &Patch,
    fg: &RgbBox,
    bg: &RgbBox,
    init: &Initial,
    iterations: usize,
    call_limit: usize,
) -> Solver {
    let mut out = Solver {
        params: init.params,
        calls: 0,
        iterations: 0,
        cost: 0.0,
        converged: false,
        budget_exhausted: false,
        reason: "ITERATION_LIMIT",
    };
    let mut r = match training_residual(p, fg, bg, out.params, &mut out.calls, call_limit) {
        Ok(r) => r,
        Err(e) => {
            out.reason = e;
            out.budget_exhausted = true;
            return out;
        }
    };
    out.cost = cost(&r);
    let mut damping = 1e-3;
    for iteration in 0..iterations {
        out.iterations = iteration + 1;
        let mut j = vec![[0.0; 4]; r.len()];
        for column in 0..4 {
            let mut p2 = out.params;
            let step = f64::EPSILON.sqrt() * 1.0_f64.max(p2[column].abs());
            p2[column] = (p2[column] + step).min(init.upper[column]);
            if p2[column] == out.params[column] {
                p2[column] = (out.params[column] - step).max(init.lower[column]);
            }
            let h = p2[column] - out.params[column];
            if h == 0.0 {
                out.reason = "FINITE_DIFFERENCE_ZERO_STEP";
                return out;
            }
            let probe = match training_residual(p, fg, bg, p2, &mut out.calls, call_limit) {
                Ok(v) => v,
                Err(e) => {
                    out.reason = e;
                    out.budget_exhausted = true;
                    return out;
                }
            };
            for k in 0..r.len() {
                j[k][column] = (probe[k] - r[k]) / h;
            }
        }
        let gradient: [f64; 4] =
            std::array::from_fn(|i| j.iter().zip(&r).map(|(row, v)| row[i] * v).sum());
        if gradient.iter().all(|x| x.is_finite() && x.abs() <= 1e-8) {
            out.converged = true;
            out.reason = "GRADIENT_TOLERANCE";
            return out;
        }
        let mut normal: [[f64; 4]; 4] = std::array::from_fn(|i| {
            std::array::from_fn(|k| j.iter().map(|row| row[i] * row[k]).sum())
        });
        for (i, row) in normal.iter_mut().enumerate() {
            row[i] += damping * row[i].max(1e-12);
        }
        let Some(delta) = solve4(normal, gradient.map(|x| -x)) else {
            out.reason = "NORMAL_EQUATION_FAILURE";
            return out;
        };
        let candidate = std::array::from_fn(|i| {
            (out.params[i] + delta[i])
                .max(init.lower[i])
                .min(init.upper[i])
        });
        let trial = match training_residual(p, fg, bg, candidate, &mut out.calls, call_limit) {
            Ok(v) => v,
            Err(e) => {
                out.reason = e;
                out.budget_exhausted = true;
                return out;
            }
        };
        let trial_cost = cost(&trial);
        if !trial_cost.is_finite() {
            out.reason = "NONFINITE_COST";
            return out;
        }
        if trial_cost < out.cost {
            let old_cost = out.cost;
            let small_step = (0..4).all(|i| {
                (candidate[i] - out.params[i]).abs() <= 1e-8 * (1e-8 + out.params[i].abs())
            });
            out.params = candidate;
            out.cost = trial_cost;
            r = trial;
            damping = (damping / 10.0).max(1e-15);
            if old_cost - out.cost <= 1e-8 * old_cost || small_step {
                out.converged = true;
                out.reason = if small_step {
                    "STEP_TOLERANCE"
                } else {
                    "COST_TOLERANCE"
                };
                return out;
            }
        } else {
            damping = (damping * 10.0).min(1e20);
        }
    }
    out
}
pub fn fit(p: &Patch, fg: &RgbBox, bg: &RgbBox, sigma: f64, tau: f64) -> Fit {
    fit_limited(p, fg, bg, sigma, tau, MAX_ITERATIONS, MAX_RESIDUAL_CALLS)
}
/// 仅允许收紧全局上限，用于取消/预算控制。不得放大原预算。
pub fn fit_limited(
    p: &Patch,
    fg: &RgbBox,
    bg: &RgbBox,
    sigma: f64,
    tau: f64,
    iterations: usize,
    calls: usize,
) -> Fit {
    let mut out = Fit {
        initial: None,
        solver: None,
        evaluation: None,
        supported: false,
        reasons: Vec::new(),
    };
    if !valid_box(fg)
        || !valid_box(bg)
        || !sigma.is_finite()
        || sigma <= 0.0
        || !tau.is_finite()
        || tau != (3.0 * sigma).max(0.025)
        || !p
            .rgb
            .iter()
            .flatten()
            .all(|x| x.is_finite() && *x >= 0.0 && *x <= 1.0)
        || !p
            .coords
            .iter()
            .flatten()
            .chain(p.raw_corner.iter())
            .all(|x| x.is_finite())
        || !p.train.iter().any(|x| *x)
        || !p.train.iter().any(|x| !*x)
        || iterations > MAX_ITERATIONS
        || calls > MAX_RESIDUAL_CALLS
    {
        out.reasons.push("INVALID_INPUT_OR_RELAXED_ORIGINAL_LIMITS");
        return out;
    }
    if separation(fg, bg) <= 2.0 * tau {
        out.reasons.push("MATERIAL_TAU_NEIGHBORHOODS_OVERLAP");
        return out;
    }
    let initial = match initialize(p, fg, bg, tau) {
        Ok(v) => v,
        Err(e) => {
            out.reasons.push(e);
            return out;
        }
    };
    let valid_initial = (0..4).all(|i| {
        initial.params[i].is_finite()
            && initial.params[i] > initial.lower[i]
            && initial.params[i] < initial.upper[i]
    });
    if !valid_initial {
        out.initial = Some(initial);
        out.reasons
            .push("UNIQUE_INITIAL_OUTSIDE_FIXED_OPEN_PARAMETER_BOX");
        return out;
    }
    let solver = optimize(p, fg, bg, &initial, iterations, calls);
    if !solver.converged {
        out.reasons.push("SOLVER_NOT_CONVERGED");
    }
    if solver.budget_exhausted {
        out.reasons.push("RESIDUAL_BUDGET_EXHAUSTED");
    }
    if !interior(solver.params, &initial) {
        out.reasons.push("FIXED_PARAMETER_BOX_BOUNDARY");
    }
    match evaluate(p, fg, bg, solver.params, tau) {
        Err(e) => out.reasons.push(e),
        Ok(e) => {
            if !e.all_rgb_pass {
                out.reasons.push("ALL25_FULL_RGB_L2");
            }
            if !e.physical_pass {
                out.reasons.push("PHYSICAL_BOX_COVERAGE");
            }
            if !e.movement_pass {
                out.reasons.push("ORIGINAL_ONE_PIXEL_ARM_MOVEMENT");
            }
            if !e.actual_arm_pass {
                out.reasons.push("PROJECTION_NOT_ON_ACTUAL_ARM");
            }
            if !e.distinct {
                out.reasons.push("TWO_BOUNDARIES_NOT_DISTINCT");
            }
            out.evaluation = Some(e);
        }
    }
    out.supported = out.reasons.is_empty();
    out.initial = Some(initial);
    out.solver = Some(solver);
    out
}
