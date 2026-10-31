//! 固定像素面积宽度条件观察与已有链构带；没有物理/来源/质量权威。
use std::{
    cell::RefCell,
    time::{Duration, Instant},
};
pub const MAX_WORK: u64 = 64_000_000;
pub const Q: i64 = 1 << 20;
pub trait Work {
    fn tick(&mut self) -> Result<(), Fatal>;
}
#[derive(Debug, Clone, PartialEq)]
pub struct Fatal(pub &'static str);
pub struct Budget<'a> {
    pub used: u64,
    limit: u64,
    start: Instant,
    cancel: Option<&'a dyn Fn() -> bool>,
}
impl<'a> Budget<'a> {
    pub fn new(limit: u64, cancel: Option<&'a dyn Fn() -> bool>) -> Result<Self, Fatal> {
        if limit > MAX_WORK {
            return Err(Fatal("work header"));
        }
        Ok(Self {
            used: 0,
            limit,
            start: Instant::now(),
            cancel,
        })
    }
}
impl Work for Budget<'_> {
    fn tick(&mut self) -> Result<(), Fatal> {
        self.used = self.used.checked_add(1).ok_or(Fatal("work overflow"))?;
        if self.used > self.limit
            || self.start.elapsed() > Duration::from_secs(90)
            || self.cancel.is_some_and(|f| f())
        {
            Err(Fatal("parent work/cancel/90s"))
        } else {
            Ok(())
        }
    }
}
struct Shared<'a, W: Work> {
    parent: &'a mut W,
    local: Budget<'a>,
}
impl<W: Work> Work for Shared<'_, W> {
    fn tick(&mut self) -> Result<(), Fatal> {
        self.parent.tick()?;
        self.local.tick()
    }
}
#[derive(Debug)]
pub enum Failure {
    Numeric(&'static str),
    Resource(Fatal),
}
impl From<Fatal> for Failure {
    fn from(x: Fatal) -> Self {
        Self::Resource(x)
    }
}
type R<T> = Result<T, Failure>;
struct Math<'a, W: Work>(RefCell<&'a mut W>);
impl<W: Work> Math<'_, W> {
    fn t(&self) -> R<()> {
        self.0.borrow_mut().tick()?;
        Ok(())
    }
    fn add(&self, a: f64, b: f64) -> R<f64> {
        self.t()?;
        Ok(a + b)
    }
    fn sub(&self, a: f64, b: f64) -> R<f64> {
        self.t()?;
        Ok(a - b)
    }
    fn mul(&self, a: f64, b: f64) -> R<f64> {
        self.t()?;
        Ok(a * b)
    }
    fn div(&self, a: f64, b: f64) -> R<f64> {
        self.t()?;
        Ok(a / b)
    }
}
fn dot<W: Work>(a: [f64; 2], b: [f64; 2], m: &Math<W>) -> R<f64> {
    m.add(m.mul(a[0], b[0])?, m.mul(a[1], b[1])?)
}
fn plane<W: Work>(b: [f64; 3], x: f64, y: f64, m: &Math<W>) -> R<f64> {
    m.add(m.add(b[0], m.mul(b[1], x)?)?, m.mul(b[2], y)?)
}
fn clip<W: Work>(poly: &[[f64; 2]], n: [f64; 2], b: f64, m: &Math<W>) -> R<Vec<[f64; 2]>> {
    m.t()?;
    if poly.is_empty() {
        return Ok(vec![]);
    }
    let mut out = Vec::with_capacity(8);
    let mut a = *poly.last().unwrap();
    let mut fa = m.sub(dot(n, a, m)?, b)?;
    for &q in poly {
        m.t()?;
        let fq = m.sub(dot(n, q, m)?, b)?;
        if (fa <= 0.) != (fq <= 0.) {
            let t = m.div(fa, m.sub(fa, fq)?)?;
            out.push([
                m.add(a[0], m.mul(t, m.sub(q[0], a[0])?)?)?,
                m.add(a[1], m.mul(t, m.sub(q[1], a[1])?)?)?,
            ]);
        }
        if fq <= 0. {
            out.push(q)
        }
        a = q;
        fa = fq;
    }
    if out.len() > 8 {
        return Err(Failure::Numeric("clip size"));
    }
    Ok(out)
}
fn moments<W: Work>(p: &[[f64; 2]], m: &Math<W>) -> R<[f64; 3]> {
    m.t()?;
    if p.len() < 3 {
        return Ok([0.; 3]);
    }
    let a = p[0];
    let (mut area, mut mx, mut my) = (0., 0., 0.);
    for i in 1..p.len() - 1 {
        m.t()?;
        let (b, c) = (p[i], p[i + 1]);
        let ab = [m.sub(b[0], a[0])?, m.sub(b[1], a[1])?];
        let ac = [m.sub(c[0], a[0])?, m.sub(c[1], a[1])?];
        let aa = m.div(m.sub(m.mul(ab[0], ac[1])?, m.mul(ab[1], ac[0])?)?, 2.)?;
        if aa < 0. || !aa.is_finite() {
            return Err(Failure::Numeric("negative/nonfinite triangle"));
        }
        area = m.add(area, aa)?;
        mx = m.add(mx, m.div(m.mul(aa, m.add(m.add(a[0], b[0])?, c[0])?)?, 3.)?)?;
        my = m.add(my, m.div(m.mul(aa, m.add(m.add(a[1], b[1])?, c[1])?)?, 3.)?)?;
    }
    if [area, mx, my].iter().any(|v| !v.is_finite()) || area > 1. {
        return Err(Failure::Numeric("pixel area numeric"));
    }
    Ok([area, mx, my])
}
fn cell<W: Work>(
    center: [f64; 2],
    n: [f64; 2],
    axis: [f64; 2],
    width: f64,
    m: &Math<W>,
) -> R<[f64; 3]> {
    let rel = [m.sub(center[0], axis[0])?, m.sub(center[1], axis[1])?];
    let h = dot(n, rel, m)?;
    let half = m.div(width, 2.)?;
    let p = clip(
        &[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
        n,
        m.sub(half, h)?,
        m,
    )?;
    let p = clip(&p, [-n[0], -n[1]], m.add(half, h)?, m)?;
    moments(&p, m)
}
#[derive(Clone, Debug)]
pub struct Prediction {
    pub mass: f64,
    pub values: [f64; 25],
    pub moments: [[f64; 3]; 25],
}
fn predict<W: Work>(
    origin: [f64; 2],
    n: [f64; 2],
    axis: [f64; 2],
    b: [f64; 3],
    width: f64,
    m: &Math<W>,
) -> R<Prediction> {
    let (mut values, mut mm, mut mass) = ([0.; 25], [[0.; 3]; 25], 0.);
    for row in 0..5 {
        for col in 0..5 {
            m.t()?;
            let center = [m.add(origin[0], col as f64)?, m.add(origin[1], row as f64)?];
            let bc = plane(b, center[0], center[1], m)?;
            let [a, mx, my] = cell(center, n, axis, width, m)?;
            let ib = m.add(m.add(m.mul(bc, a)?, m.mul(b[1], mx)?)?, m.mul(b[2], my)?)?;
            let delta = m.sub(a, ib)?;
            let g = m.add(bc, delta)?;
            if !g.is_finite() || !delta.is_finite() {
                return Err(Failure::Numeric("prediction nonfinite"));
            }
            mass = m.add(mass, delta)?;
            let i = row * 5 + col;
            values[i] = g;
            mm[i] = [a, mx, my];
        }
    }
    Ok(Prediction {
        mass,
        values,
        moments: mm,
    })
}
/// 仅给研究控制/已验证调用者；无自动拟合/裁剪输入。
pub fn predictions<W: Work>(
    origin: [f64; 2],
    normal: [f64; 2],
    axis: [f64; 2],
    b: [f64; 3],
    width: f64,
    w: &mut W,
) -> R<Prediction> {
    w.tick()?;
    if !origin
        .iter()
        .chain(normal.iter())
        .chain(axis.iter())
        .chain(b.iter())
        .chain([width].iter())
        .all(|x| x.is_finite())
        || width < 0.
        || width > 2.
        || origin.iter().chain(axis.iter()).any(|x| x.abs() > 1e6)
        || normal[0].hypot(normal[1]) - 1. > 32. * f64::EPSILON
        || (normal[0].hypot(normal[1]) - 1.).abs() > 32. * f64::EPSILON
    {
        return Err(Failure::Numeric("prediction header"));
    }
    predict(origin, normal, axis, b, width, &Math(RefCell::new(w)))
}
pub struct Input<'a> {
    pub gray: &'a [f64],
    pub origin: [f64; 2],
    pub normal: [f64; 2],
    pub axis: [f64; 2],
    pub background: [f64; 3],
    pub point_id: u64,
    pub pixel_ids: &'a [u64],
}
#[derive(Debug, Clone)]
pub struct Unknown {
    pub reasons: Vec<&'static str>,
    pub target_mass: Option<f64>,
}
#[derive(Debug, Clone)]
pub enum Outcome<T> {
    Conditional(T),
    Unknown(Unknown),
}
#[derive(Debug, Clone)]
pub struct Observation {
    pub point_id: u64,
    pub pixel_ids: [u64; 25],
    pub origin: [f64; 2],
    pub normal: [f64; 2],
    pub axis: [f64; 2],
    pub background: [f64; 3],
    pub width_bracket: [f64; 2],
    pub width: f64,
    pub target_mass: f64,
    pub prediction: Prediction,
    pub residuals: [f64; 25],
    pub max_abs_residual: f64,
    pub bisection_steps: u32,
}
fn unknown(reason: &'static str, target: Option<f64>) -> Outcome<Observation> {
    Outcome::Unknown(Unknown {
        reasons: vec![reason],
        target_mass: target,
    })
}
fn observe_inner<W: Work>(i: &Input, w: &mut W) -> R<Outcome<Observation>> {
    let m = Math(RefCell::new(w));
    m.t()?;
    if i.gray.len() != 25 || i.pixel_ids.len() != 25 {
        return Ok(unknown("invalid-input:25 cells/ids", None));
    }
    for v in i
        .origin
        .iter()
        .chain(i.normal.iter())
        .chain(i.axis.iter())
        .chain(i.background.iter())
    {
        m.t()?;
        if !v.is_finite() {
            return Ok(unknown("invalid-input:nonfinite", None));
        }
    }
    for (k, id) in i.pixel_ids.iter().enumerate() {
        m.t()?;
        if i.pixel_ids[..k].contains(id) {
            return Ok(unknown("invalid-input:pixel ids", None));
        }
    }
    m.t()?;
    if (i.normal[0].hypot(i.normal[1]) - 1.).abs() > 32. * f64::EPSILON {
        return Ok(unknown("invalid-input:unit normal", None));
    }
    let mut reasons = vec![];
    for x in i.origin.iter().chain(i.axis.iter()) {
        m.t()?;
        if x.abs() > 1e6 {
            reasons.push("coordinate-domain")
        }
    }
    for k in 0..2 {
        m.t()?;
        let c = m.add(i.origin[k], 2.)?;
        if !(m.sub(c, 0.5)? <= i.axis[k] && i.axis[k] <= m.add(c, 0.5)?) {
            reasons.push("axis-outside-central-pixel")
        }
    }
    let mut target = 0.;
    for row in 0..5 {
        for col in 0..5 {
            m.t()?;
            let value = i.gray[row * 5 + col];
            if !value.is_finite() || !(0.0..=1.).contains(&value) {
                return Ok(unknown("invalid-input:gray range/finite", None));
            }
            let x = m.add(i.origin[0], col as f64)?;
            let y = m.add(i.origin[1], row as f64)?;
            let bc = plane(i.background, x, y, &m)?;
            for (dx, dy) in [(-0.5, -0.5), (-0.5, 0.5), (0.5, -0.5), (0.5, 0.5)] {
                m.t()?;
                let v = plane(i.background, m.add(x, dx)?, m.add(y, dy)?, &m)?;
                if !(0.0..1.).contains(&v) {
                    reasons.push("background-not-in-[0,1)")
                }
            }
            target = m.add(target, m.sub(value, bc)?)?;
        }
    }
    if !reasons.is_empty() {
        reasons.sort();
        reasons.dedup();
        m.t()?;
        return Ok(Outcome::Unknown(Unknown {
            reasons,
            target_mass: if target.is_finite() {
                Some(target)
            } else {
                None
            },
        }));
    }
    let f2 = predict(i.origin, i.normal, i.axis, i.background, 2., &m)?.mass;
    if target <= 0. || target > f2 {
        m.t()?;
        return Ok(unknown("target-outside-(0,F2]", Some(target)));
    }
    let (mut lo, mut hi) = (0., 2.);
    for _ in 0..24 {
        m.t()?;
        let mid = m.div(m.add(lo, hi)?, 2.)?;
        let mass = predict(i.origin, i.normal, i.axis, i.background, mid, &m)?.mass;
        if mass < target { lo = mid } else { hi = mid }
    }
    let width = m.div(m.add(lo, hi)?, 2.)?;
    let prediction = predict(i.origin, i.normal, i.axis, i.background, width, &m)?;
    let (mut residuals, mut maximum) = ([0.; 25], 0f64);
    for k in 0..25 {
        m.t()?;
        residuals[k] = m.sub(prediction.values[k], i.gray[k])?;
        m.t()?;
        maximum = maximum.max(residuals[k].abs());
    }
    m.t()?;
    Ok(Outcome::Conditional(Observation {
        point_id: i.point_id,
        pixel_ids: i.pixel_ids.try_into().unwrap(),
        origin: i.origin,
        normal: i.normal,
        axis: i.axis,
        background: i.background,
        width_bracket: [lo, hi],
        width,
        target_mass: target,
        prediction,
        residuals,
        max_abs_residual: maximum,
        bisection_steps: 24,
    }))
}
pub fn observe<W: Work>(i: &Input, parent: &mut W) -> Result<Outcome<Observation>, Fatal> {
    let mut w = Shared {
        parent,
        local: Budget::new(MAX_WORK, None)?,
    };
    match observe_inner(i, &mut w) {
        Ok(x) => Ok(x),
        Err(Failure::Resource(e)) => Err(e),
        Err(Failure::Numeric(s)) => {
            w.tick()?;
            Ok(unknown(s, None))
        }
    }
}
#[derive(Clone, Debug)]
pub struct WidthPoint {
    pub id: u64,
    pub point: [f64; 2],
    pub normal: [f64; 2],
    pub width: f64,
}
#[derive(Clone, Debug)]
pub struct Band {
    pub point_ids: Vec<u64>,
    pub original_normals: Vec<[f64; 2]>,
    pub oriented_normals: Vec<[f64; 2]>,
    pub flips: Vec<bool>,
    pub float_polygon: Vec<[f64; 2]>,
    pub integer_polygon: Vec<[i64; 2]>,
    pub max_coordinate_quantization_error: f64,
    pub artificial_caps: [bool; 2],
    pub quantized_model_only: bool,
}
/// 已存在有序open链：只沿已提供边，不新增桥。端cap是两侧终点的直连，不推断自由尖端。
fn prepay<W: Work>(w: &mut W, n: usize) -> Result<(), Fatal> {
    for _ in 0..n {
        w.tick()?;
    }
    Ok(())
}

pub fn construct_band<W: Work>(
    points: &[WidthPoint],
    chain: &[u64],
    existing_edges: &[[u64; 2]],
    artificial_caps: [bool; 2],
    parent: &mut W,
) -> Result<Outcome<Band>, Fatal> {
    let mut w = Shared {
        parent,
        local: Budget::new(MAX_WORK, None)?,
    };
    w.tick()?;
    if points.len() > 512 || existing_edges.len() > 2048 || chain.len() < 2 || chain.len() > 512 {
        return Ok(Outcome::Unknown(Unknown {
            reasons: vec!["band header"],
            target_mass: None,
        }));
    }
    for (k, p) in points.iter().enumerate() {
        prepay(&mut w, k + 16)?;
        if points[..k].iter().any(|q| q.id == p.id)
            || p.point
                .iter()
                .chain(p.normal.iter())
                .chain([p.width].iter())
                .any(|v| !v.is_finite())
            || p.point.iter().any(|x| x.abs() > 1e6)
            || !(p.width > 0. && p.width <= 2.)
            || (p.normal[0].hypot(p.normal[1]) - 1.).abs() > 32. * f64::EPSILON
        {
            return Ok(Outcome::Unknown(Unknown {
                reasons: vec!["band point/id/width/normal"],
                target_mass: None,
            }));
        }
    }
    for (k, e) in existing_edges.iter().enumerate() {
        prepay(&mut w, 2 * points.len() + k + 1)?;
        if e[0] == e[1]
            || !points.iter().any(|p| p.id == e[0])
            || !points.iter().any(|p| p.id == e[1])
            || existing_edges[..k]
                .iter()
                .any(|q| q == e || q == &[e[1], e[0]])
        {
            return Ok(Outcome::Unknown(Unknown {
                reasons: vec!["existing edge header"],
                target_mass: None,
            }));
        }
    }
    for (k, id) in chain.iter().enumerate() {
        prepay(&mut w, k + points.len() + existing_edges.len() + 1)?;
        if chain[..k].contains(id) || !points.iter().any(|p| p.id == *id) {
            return Ok(Outcome::Unknown(Unknown {
                reasons: vec!["chain id"],
                target_mass: None,
            }));
        }
        if k > 0
            && !existing_edges
                .iter()
                .any(|e| *e == [chain[k - 1], *id] || *e == [*id, chain[k - 1]])
        {
            return Ok(Outcome::Unknown(Unknown {
                reasons: vec!["not an existing chain edge"],
                target_mass: None,
            }));
        }
    }
    let (mut ids, mut original, mut oriented, mut flips, mut plus, mut minus) =
        (vec![], vec![], vec![], vec![], vec![], vec![]);
    for id in chain {
        prepay(&mut w, points.len() + 5)?;
        let p = points.iter().find(|p| p.id == *id).unwrap();
        let mut n = p.normal;
        let flip = if let Some(prev) = oriented.last() {
            let prev: &[f64; 2] = prev;
            n[0] * prev[0] + n[1] * prev[1] < 0.
        } else {
            false
        };
        if flip {
            n = [-n[0], -n[1]]
        }
        for _ in 0..12 {
            w.tick()?;
        }
        let half = p.width / 2.;
        plus.push([p.point[0] + n[0] * half, p.point[1] + n[1] * half]);
        minus.push([p.point[0] - n[0] * half, p.point[1] - n[1] * half]);
        ids.push(*id);
        original.push(p.normal);
        oriented.push(n);
        flips.push(flip);
    }
    prepay(&mut w, minus.len() + 2 * chain.len())?;
    let mut poly = plus;
    poly.extend(minus.into_iter().rev());
    let mut quantized = Vec::with_capacity(poly.len());
    let mut error = 0f64;
    for p in &poly {
        w.tick()?;
        let mut xy = [0; 2];
        for k in 0..2 {
            w.tick()?;
            let scaled = p[k] * Q as f64;
            if !scaled.is_finite() || scaled.abs() > (1i64 << 40) as f64 {
                return Ok(Outcome::Unknown(Unknown {
                    reasons: vec!["quantized coordinate bound"],
                    target_mass: None,
                }));
            }
            xy[k] = scaled.round_ties_even() as i64;
            error = error.max((xy[k] as f64 / Q as f64 - p[k]).abs());
        }
        quantized.push(xy);
    }
    prepay(&mut w, quantized.len())?;
    if quantized
        .iter()
        .enumerate()
        .any(|(k, p)| *p == quantized[(k + 1) % quantized.len()])
    {
        return Ok(Outcome::Unknown(Unknown {
            reasons: vec!["quantized zero edge"],
            target_mass: None,
        }));
    }
    w.tick()?;
    Ok(Outcome::Conditional(Band {
        point_ids: ids,
        original_normals: original,
        oriented_normals: oriented,
        flips,
        float_polygon: poly,
        integer_polygon: quantized,
        max_coordinate_quantization_error: error,
        artificial_caps,
        quantized_model_only: true,
    }))
}

/// 整批最多512；无部分结果，所有观测及末tick共用caller父账本。
pub fn observe_batch<W: Work>(
    inputs: &[Input<'_>],
    parent: &mut W,
) -> Result<Vec<Outcome<Observation>>, Fatal> {
    let mut w = Shared {
        parent,
        local: Budget::new(MAX_WORK, None)?,
    };
    w.tick()?;
    if inputs.len() > 512 {
        return Err(Fatal("batch header512"));
    }
    for (k, i) in inputs.iter().enumerate() {
        prepay(&mut w, k + 1)?;
        if inputs[..k].iter().any(|q| q.point_id == i.point_id) {
            return Err(Fatal("duplicate batch pointId"));
        }
    }
    prepay(&mut w, inputs.len())?;
    let mut out = Vec::with_capacity(inputs.len());
    for i in inputs {
        out.push(observe(i, &mut w)?);
    }
    w.tick()?;
    Ok(out)
}
