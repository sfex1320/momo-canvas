//! 研究原生recipe：固定SciPy 1.17 Gaussian权重；非LAPACK或SciPy逐位等价。
use std::time::{Duration, Instant};
#[path = "kernels.rs"]
mod kernels;
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    Invalid(&'static str),
    Resource(&'static str),
}
/// 调用方的同一64M/90s协作账本；charge必须原子拒绝超预算/取消/超时。
pub trait Work {
    fn charge(&mut self, units: u64) -> Result<(), Error>;
}
pub struct Budget {
    used: u64,
    limit: u64,
    deadline: Instant,
    cancel: Option<fn() -> bool>,
}
impl Budget {
    pub fn new(limit: u64, cancel: Option<fn() -> bool>) -> Result<Self, Error> {
        if limit > 64_000_000 {
            return Err(Error::Invalid("limit >64M"));
        }
        Ok(Self {
            used: 0,
            limit,
            deadline: Instant::now() + Duration::from_secs(90),
            cancel,
        })
    }
    pub fn used(&self) -> u64 {
        self.used
    }
}
impl Work for Budget {
    fn charge(&mut self, n: u64) -> Result<(), Error> {
        self.used = self
            .used
            .checked_add(n)
            .ok_or(Error::Resource("work overflow"))?;
        if self.used > self.limit
            || Instant::now() >= self.deadline
            || self.cancel.is_some_and(|f| f())
        {
            Err(Error::Resource("budget/deadline/cancel"))
        } else {
            Ok(())
        }
    }
}
pub struct ValidatedGray<'a> {
    data: &'a [f64],
    width: usize,
    height: usize,
}
#[derive(Debug, Clone)]
pub struct Bright {
    pub lambda: f64,
    pub normal: [f64; 2],
    pub taylor: [f64; 2],
    pub taylor_inside_cell: bool,
}
#[derive(Debug, Clone)]
pub struct Local {
    pub gx: [[f64; 3]; 3],
    pub gy: [[f64; 3]; 3],
    pub xx: f64,
    pub xy: f64,
    pub yy: f64,
    pub bright: Option<Bright>,
}
fn add<W: Work>(a: f64, b: f64, w: &mut W) -> Result<f64, Error> {
    w.charge(1)?;
    Ok(a + b)
}
fn sub<W: Work>(a: f64, b: f64, w: &mut W) -> Result<f64, Error> {
    w.charge(1)?;
    Ok(a - b)
}
fn mul<W: Work>(a: f64, b: f64, w: &mut W) -> Result<f64, Error> {
    w.charge(1)?;
    Ok(a * b)
}
fn div<W: Work>(a: f64, b: f64, w: &mut W) -> Result<f64, Error> {
    w.charge(1)?;
    Ok(a / b)
}
fn reflect<W: Work>(i: isize, n: usize, w: &mut W) -> Result<usize, Error> {
    w.charge(4)?;
    let p = 2 * n as isize;
    let k = i.rem_euclid(p);
    Ok(if k < n as isize {
        k as usize
    } else {
        (p - 1 - k) as usize
    })
}
impl<'a> ValidatedGray<'a> {
    pub fn new<W: Work>(
        data: &'a [f64],
        width: usize,
        height: usize,
        w: &mut W,
    ) -> Result<Self, Error> {
        w.charge(1)?;
        let count = width
            .checked_mul(height)
            .ok_or(Error::Invalid("dimensions overflow"))?;
        if width == 0
            || height == 0
            || width > 16384
            || height > 16384
            || count > 8_000_000
            || data.len() != count
        {
            return Err(Error::Invalid("16k/8MP/length header"));
        }
        // 在一次有限扫描前预付全部像素；不克隆或转换整图。
        w.charge(3 * count as u64)?;
        if data
            .iter()
            .any(|p| !p.is_finite() || !(0.0..=1.0).contains(p))
        {
            return Err(Error::Invalid("finite normalized gray"));
        }
        w.charge(1)?;
        Ok(Self {
            data,
            width,
            height,
        })
    }
    fn derivative<W: Work>(
        &self,
        x: usize,
        y: usize,
        oy: usize,
        ox: usize,
        w: &mut W,
    ) -> Result<f64, Error> {
        // 明确轴0后轴1；每一乘/加分开，不使用mul_add或fast-math。
        let mut out = 0.;
        for j in 0..9 {
            w.charge(1)?;
            let sx = reflect(x as isize + j as isize - 4, self.width, w)?;
            let mut vertical = 0.;
            for i in 0..9 {
                w.charge(1)?;
                let sy = reflect(y as isize + i as isize - 4, self.height, w)?;
                w.charge(2)?;
                let v = self.data[sy * self.width + sx];
                let term = mul(v, kernels::WEIGHTS[oy][i], w)?;
                vertical = add(vertical, term, w)?;
            }
            let term = mul(vertical, kernels::WEIGHTS[ox][j], w)?;
            out = add(out, term, w)?;
        }
        w.charge(1)?;
        if !out.is_finite() {
            return Err(Error::Invalid("nonfinite derivative"));
        }
        Ok(out)
    }
    pub fn local<W: Work>(&self, cell: (usize, usize), w: &mut W) -> Result<Local, Error> {
        w.charge(1)?;
        if cell.0 >= self.width || cell.1 >= self.height {
            return Err(Error::Invalid("cell outside full image"));
        }
        let (mut gx, mut gy) = ([[0.; 3]; 3], [[0.; 3]; 3]);
        for j in 0..3 {
            for i in 0..3 {
                w.charge(1)?;
                // 导数字段的越界邻居按全图reflect取样；每个实际卷积tap也只用全图边界。
                let x = reflect(cell.0 as isize + i as isize - 1, self.width, w)?;
                let y = reflect(cell.1 as isize + j as isize - 1, self.height, w)?;
                gx[j][i] = self.derivative(x, y, 0, 1, w)?;
                gy[j][i] = self.derivative(x, y, 1, 0, w)?;
            }
        }
        let xx = self.derivative(cell.0, cell.1, 0, 2, w)?;
        let xy = self.derivative(cell.0, cell.1, 1, 1, w)?;
        let yy = self.derivative(cell.0, cell.1, 2, 0, w)?;
        let bright = bright_normal(xx, xy, yy, gx[1][1], gy[1][1], w)?;
        w.charge(1)?;
        Ok(Local {
            gx,
            gy,
            xx,
            xy,
            yy,
            bright,
        })
    }
}
pub(crate) fn bright_normal<W: Work>(
    xx: f64,
    xy: f64,
    yy: f64,
    gx: f64,
    gy: f64,
    w: &mut W,
) -> Result<Option<Bright>, Error> {
    w.charge(1)?;
    let mid = mul(add(xx, yy, w)?, 0.5, w)?;
    let half = mul(sub(xx, yy, w)?, 0.5, w)?;
    w.charge(1)?;
    let radius = half.hypot(xy);
    // 对对称2x2矩阵，mid<0时负端本征值的绝对值严格更大；mid==0是精确tie。
    w.charge(2)?;
    if radius == 0. || mid >= 0. {
        return Ok(None);
    }
    let lambda = sub(mid, radius, w)?;
    w.charge(2)?;
    if !lambda.is_finite() || lambda >= -0.005 {
        return Ok(None);
    }
    // 不用lambda减对角元：近各向同性时该差可能先被舍入为零。
    // 解(half+radius)nx + xy*ny=0，按half符号取不会相消的分支。
    w.charge(1)?;
    let mut n = if half >= 0. {
        w.charge(1)?;
        [-xy, add(half, radius, w)?]
    } else {
        w.charge(1)?;
        [sub(radius, half, w)?, -xy]
    };
    w.charge(1)?;
    let len = n[0].hypot(n[1]);
    if !len.is_finite() || len == 0. {
        return Ok(None);
    }
    n[0] = div(n[0], len, w)?;
    n[1] = div(n[1], len, w)?;
    w.charge(3)?;
    if n[0] < 0. || (n[0] == 0. && n[1] < 0.) {
        w.charge(2)?;
        n = [-n[0], -n[1]]
    }
    for v in &mut n {
        w.charge(1)?;
        if *v == 0. {
            *v = 0.
        }
    }
    w.charge(7)?;
    if !n.iter().all(|v| v.is_finite()) || (n[0].hypot(n[1]) - 1.).abs() > 32. * f64::EPSILON {
        return Ok(None);
    }
    let d0 = mul(mul(xx, n[0], w)?, n[0], w)?;
    let d1 = mul(mul(mul(2., xy, w)?, n[0], w)?, n[1], w)?;
    let d2 = mul(mul(yy, n[1], w)?, n[1], w)?;
    let den = add(add(d0, d1, w)?, d2, w)?;
    w.charge(2)?;
    if !den.is_finite() || den >= 0. {
        return Ok(None);
    }
    let ng = add(mul(gx, n[0], w)?, mul(gy, n[1], w)?, w)?;
    w.charge(1)?;
    let t = div(-ng, den, w)?;
    let offset = [mul(t, n[0], w)?, mul(t, n[1], w)?];
    w.charge(6)?;
    if !offset.iter().all(|x| x.is_finite()) {
        return Ok(None);
    }
    Ok(Some(Bright {
        lambda,
        normal: n,
        taylor: offset,
        taylor_inside_cell: offset.iter().all(|x| x.abs() <= 0.5),
    }))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn near_isotropic_vector_does_not_subtract_rounded_lambda() {
        let mut w = Budget::new(64_000_000, None).unwrap();
        let b = bright_normal(-0.1, 1e-20, -0.1, 0., 0., &mut w)
            .unwrap()
            .unwrap();
        assert!((b.normal[0] * b.normal[0] - 0.5).abs() < 1e-14);
        assert!((b.normal[0] * b.normal[1] + 0.5).abs() < 1e-14);
    }
    #[test]
    fn headers_before_read() {
        let mut w = Budget::new(64_000_000, None).unwrap();
        assert!(ValidatedGray::new(&[f64::NAN], 16385, 1, &mut w).is_err());
        assert_eq!(w.used(), 1);
        assert!(ValidatedGray::new(&[f64::NAN], 1, 1, &mut w).is_err());
    }
    #[test]
    fn last_tick_and_cancel_are_atomic() {
        let a = [0.5];
        let mut w = Budget::new(64_000_000, None).unwrap();
        let g = ValidatedGray::new(&a, 1, 1, &mut w).unwrap();
        let before = w.used();
        let _ = g.local((0, 0), &mut w).unwrap();
        let cost = w.used() - before;
        let mut small = Budget::new(cost - 1, None).unwrap();
        assert!(g.local((0, 0), &mut small).is_err());
        let mut canceled = Budget::new(64_000_000, Some(|| true)).unwrap();
        assert!(g.local((0, 0), &mut canceled).is_err());
        assert_eq!(a, [0.5]);
    }
    #[test]
    fn eigen_tie_and_positive_are_unknown() {
        let mut w = Budget::new(64000000, None).unwrap();
        assert!(bright_normal(-0.1, 0., 0.1, 0., 0., &mut w)
            .unwrap()
            .is_none());
        assert!(bright_normal(0.2, 0., -0.1, 0., 0., &mut w)
            .unwrap()
            .is_none());
        let b = bright_normal(-0.1, 0., 0., 0., 0., &mut w)
            .unwrap()
            .unwrap();
        assert_eq!(b.normal, [1., 0.]);
        assert!(b.taylor_inside_cell);
    }
}

// 本次适配：不改原卷积算术，缓存同一全图axis0中间量与各阶导数。
use std::collections::BTreeMap;
pub struct Cached<'a> {
    gray: ValidatedGray<'a>,
    vertical: BTreeMap<(usize, usize, usize), f64>,
    derivatives: BTreeMap<(usize, usize, usize, usize), f64>,
}
impl<'a> Cached<'a> {
    pub fn new<W: Work>(
        data: &'a [f64],
        width: usize,
        height: usize,
        w: &mut W,
    ) -> Result<Self, Error> {
        Ok(Self {
            gray: ValidatedGray::new(data, width, height, w)?,
            vertical: BTreeMap::new(),
            derivatives: BTreeMap::new(),
        })
    }
    fn cost(n: usize) -> u64 {
        (usize::BITS - (n + 1).leading_zeros()) as u64 + 1
    }
    fn derivative<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        oy: usize,
        ox: usize,
        w: &mut W,
    ) -> Result<f64, Error> {
        w.charge(Self::cost(self.derivatives.len()))?;
        if let Some(&v) = self.derivatives.get(&(x, y, oy, ox)) {
            return Ok(v);
        }
        if self.derivatives.len() >= 1_250_000 {
            return Err(Error::Resource("derivative cache"));
        }
        let mut out = 0.;
        for j in 0..9 {
            w.charge(1)?;
            let sx = reflect(x as isize + j as isize - 4, self.gray.width, w)?;
            let key = (sx, y, oy);
            w.charge(Self::cost(self.vertical.len()))?;
            let vertical = if let Some(&v) = self.vertical.get(&key) {
                v
            } else {
                if self.vertical.len() >= 1_250_000 {
                    return Err(Error::Resource("axis0 cache"));
                }
                let mut v = 0.;
                for i in 0..9 {
                    w.charge(1)?;
                    let sy = reflect(y as isize + i as isize - 4, self.gray.height, w)?;
                    w.charge(2)?;
                    let z = self.gray.data[sy * self.gray.width + sx];
                    let t = mul(z, kernels::WEIGHTS[oy][i], w)?;
                    v = add(v, t, w)?;
                }
                w.charge(Self::cost(self.vertical.len()))?;
                self.vertical.insert(key, v);
                v
            };
            let t = mul(vertical, kernels::WEIGHTS[ox][j], w)?;
            out = add(out, t, w)?;
        }
        w.charge(1)?;
        if !out.is_finite() {
            return Err(Error::Invalid("nonfinite cached derivative"));
        }
        w.charge(Self::cost(self.derivatives.len()))?;
        self.derivatives.insert((x, y, oy, ox), out);
        Ok(out)
    }
    pub fn center<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        w: &mut W,
    ) -> Result<Option<Bright>, Error> {
        if x >= self.gray.width || y >= self.gray.height {
            return Err(Error::Invalid("center"));
        }
        let gx = self.derivative(x, y, 0, 1, w)?;
        let gy = self.derivative(x, y, 1, 0, w)?;
        let xx = self.derivative(x, y, 0, 2, w)?;
        let xy = self.derivative(x, y, 1, 1, w)?;
        let yy = self.derivative(x, y, 2, 0, w)?;
        bright_normal(xx, xy, yy, gx, gy, w)
    }
    pub fn gradients<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        w: &mut W,
    ) -> Result<([[f64; 3]; 3], [[f64; 3]; 3]), Error> {
        let (mut gx, mut gy) = ([[0.; 3]; 3], [[0.; 3]; 3]);
        for j in 0..3 {
            for i in 0..3 {
                w.charge(1)?;
                let sx = reflect(x as isize + i as isize - 1, self.gray.width, w)?;
                let sy = reflect(y as isize + j as isize - 1, self.gray.height, w)?;
                gx[j][i] = self.derivative(sx, sy, 0, 1, w)?;
                gy[j][i] = self.derivative(sx, sy, 1, 0, w)?;
            }
        }
        Ok((gx, gy))
    }
}

// 稀疏16×16缓存：目录直接索引，slot有效位不以数值0作哨兵。
const TILE_SIDE: usize = 16;
const TILE_SLOTS: usize = 256;
const CACHE_CAP: usize = 1_250_000;
const TILE_INIT_WORK: u64 = 8 * 256 + 8 * 4;
struct Tile {
    values: [[f64; TILE_SLOTS]; 8],
    valid: [[u64; 4]; 8],
}
#[derive(Clone, Copy)]
struct Slot {
    tile: usize,
    lane: usize,
    slot: usize,
    word: usize,
    bit: u64,
}
struct Prepared {
    center: Slot,
    vertical: [Slot; 9],
    xs: [usize; 9],
}
pub struct SparseCached<'a> {
    gray: ValidatedGray<'a>,
    columns: usize,
    tiles: Vec<Option<Box<Tile>>>,
    vertical_count: usize,
    derivative_count: usize,
}
impl<'a> SparseCached<'a> {
    pub fn new<W: Work>(
        data: &'a [f64],
        width: usize,
        height: usize,
        w: &mut W,
    ) -> Result<Self, Error> {
        let gray = ValidatedGray::new(data, width, height, w)?;
        w.charge(8)?;
        let columns = width
            .checked_add(TILE_SIDE - 1)
            .ok_or(Error::Invalid("tile width"))?
            / TILE_SIDE;
        let rows = height
            .checked_add(TILE_SIDE - 1)
            .ok_or(Error::Invalid("tile height"))?
            / TILE_SIDE;
        let count = columns
            .checked_mul(rows)
            .ok_or(Error::Invalid("tile directory"))?;
        w.charge(count as u64 + 1)?;
        let tiles = (0..count).map(|_| None).collect();
        Ok(Self {
            gray,
            columns,
            tiles,
            vertical_count: 0,
            derivative_count: 0,
        })
    }
    fn slot<W: Work>(&self, x: usize, y: usize, lane: usize, w: &mut W) -> Result<Slot, Error> {
        // 坐标检查2、两次tile移位2、乘加2、slot掩码/移位/或4、word/bit3。
        w.charge(14)?;
        if x >= self.gray.width || y >= self.gray.height || lane >= 8 {
            return Err(Error::Invalid("cache slot"));
        }
        let tile = (y >> 4) * self.columns + (x >> 4);
        let slot = ((y & 15) << 4) | (x & 15);
        Ok(Slot {
            tile,
            lane,
            slot,
            word: slot >> 6,
            bit: 1u64 << (slot & 63),
        })
    }
    fn get<W: Work>(&self, k: Slot, w: &mut W) -> Result<Option<f64>, Error> {
        w.charge(4)?;
        Ok(self.tiles[k.tile].as_ref().and_then(|t| {
            if t.valid[k.lane][k.word] & k.bit != 0 {
                Some(t.values[k.lane][k.slot])
            } else {
                None
            }
        }))
    }
    fn put<W: Work>(&mut self, k: Slot, value: f64, w: &mut W) -> Result<(), Error> {
        w.charge(6)?;
        if self.tiles[k.tile].is_none() {
            // 每个f64零初始化和valid字初始化在Box分配前预付。
            w.charge(TILE_INIT_WORK)?;
            self.tiles[k.tile] = Some(Box::new(Tile {
                values: [[0.; 256]; 8],
                valid: [[0; 4]; 8],
            }));
        }
        let t = self.tiles[k.tile]
            .as_mut()
            .ok_or(Error::Invalid("allocated tile"))?;
        t.values[k.lane][k.slot] = value;
        t.valid[k.lane][k.word] |= k.bit;
        Ok(())
    }
    fn prepare<W: Work>(&self, x: usize, y: usize, w: &mut W) -> Result<Prepared, Error> {
        w.charge(16)?;
        let center = self.slot(x, y, 0, w)?;
        let mut vertical = [center; 9];
        let mut xs = [0; 9];
        for j in 0..9 {
            w.charge(3)?;
            let sx = reflect(x as isize + j as isize - 4, self.gray.width, w)?;
            vertical[j] = self.slot(sx, y, 0, w)?;
            xs[j] = sx;
        }
        Ok(Prepared {
            center,
            vertical,
            xs,
        })
    }
    #[cfg(test)]
    fn derivative<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        oy: usize,
        ox: usize,
        w: &mut W,
    ) -> Result<f64, Error> {
        let prepared = self.prepare(x, y, w)?;
        self.derivative_prepared(&prepared, y, oy, ox, w)
    }
    fn derivative_prepared<W: Work>(
        &mut self,
        p: &Prepared,
        y: usize,
        oy: usize,
        ox: usize,
        w: &mut W,
    ) -> Result<f64, Error> {
        w.charge(3)?;
        let lane = match (oy, ox) {
            (0, 1) => 3,
            (1, 0) => 4,
            (0, 2) => 5,
            (1, 1) => 6,
            (2, 0) => 7,
            _ => return Err(Error::Invalid("derivative order")),
        };
        let mut dkey = p.center;
        dkey.lane = lane;
        if let Some(v) = self.get(dkey, w)? {
            return Ok(v);
        }
        if self.derivative_count >= CACHE_CAP {
            return Err(Error::Resource("derivative cache"));
        }
        let mut out = 0.;
        for j in 0..9 {
            w.charge(2)?;
            let sx = p.xs[j];
            let mut key = p.vertical[j];
            key.lane = oy;
            let vertical = if let Some(v) = self.get(key, w)? {
                v
            } else {
                if self.vertical_count >= CACHE_CAP {
                    return Err(Error::Resource("axis0 cache"));
                }
                let mut v = 0.;
                for i in 0..9 {
                    w.charge(1)?;
                    let sy = reflect(y as isize + i as isize - 4, self.gray.height, w)?;
                    w.charge(2)?;
                    let z = self.gray.data[sy * self.gray.width + sx];
                    let t = mul(z, kernels::WEIGHTS[oy][i], w)?;
                    v = add(v, t, w)?;
                }
                self.put(key, v, w)?;
                self.vertical_count += 1;
                v
            };
            let t = mul(vertical, kernels::WEIGHTS[ox][j], w)?;
            out = add(out, t, w)?;
        }
        w.charge(1)?;
        if !out.is_finite() {
            return Err(Error::Invalid("nonfinite cached derivative"));
        }
        self.put(dkey, out, w)?;
        self.derivative_count += 1;
        Ok(out)
    }
    pub fn center<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        w: &mut W,
    ) -> Result<Option<Bright>, Error> {
        if x >= self.gray.width || y >= self.gray.height {
            return Err(Error::Invalid("center"));
        }
        let prepared = self.prepare(x, y, w)?;
        let gx = self.derivative_prepared(&prepared, y, 0, 1, w)?;
        let gy = self.derivative_prepared(&prepared, y, 1, 0, w)?;
        let xx = self.derivative_prepared(&prepared, y, 0, 2, w)?;
        let xy = self.derivative_prepared(&prepared, y, 1, 1, w)?;
        let yy = self.derivative_prepared(&prepared, y, 2, 0, w)?;
        bright_normal(xx, xy, yy, gx, gy, w)
    }
    pub fn gradients<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        w: &mut W,
    ) -> Result<([[f64; 3]; 3], [[f64; 3]; 3]), Error> {
        w.charge(1)?;
        if x >= self.gray.width || y >= self.gray.height {
            return Err(Error::Invalid("gradients center"));
        }
        let (mut gx, mut gy) = ([[0.; 3]; 3], [[0.; 3]; 3]);
        for j in 0..3 {
            for i in 0..3 {
                w.charge(1)?;
                let sx = reflect(x as isize + i as isize - 1, self.gray.width, w)?;
                let sy = reflect(y as isize + j as isize - 1, self.gray.height, w)?;
                let prepared = self.prepare(sx, sy, w)?;
                gx[j][i] = self.derivative_prepared(&prepared, sy, 0, 1, w)?;
                gy[j][i] = self.derivative_prepared(&prepared, sy, 1, 0, w)?;
            }
        }
        Ok((gx, gy))
    }
}

pub(crate) trait LocalCache<'a>: Sized {
    fn make<W: Work>(d: &'a [f64], x: usize, y: usize, w: &mut W) -> Result<Self, Error>;
    fn at<W: Work>(&mut self, x: usize, y: usize, w: &mut W) -> Result<Option<Bright>, Error>;
    fn grad<W: Work>(
        &mut self,
        x: usize,
        y: usize,
        w: &mut W,
    ) -> Result<([[f64; 3]; 3], [[f64; 3]; 3]), Error>;
}
macro_rules! cache_trait {
    ($name:ident) => {
        impl<'a> LocalCache<'a> for $name<'a> {
            fn make<W: Work>(d: &'a [f64], x: usize, y: usize, w: &mut W) -> Result<Self, Error> {
                Self::new(d, x, y, w)
            }
            fn at<W: Work>(
                &mut self,
                x: usize,
                y: usize,
                w: &mut W,
            ) -> Result<Option<Bright>, Error> {
                self.center(x, y, w)
            }
            fn grad<W: Work>(
                &mut self,
                x: usize,
                y: usize,
                w: &mut W,
            ) -> Result<([[f64; 3]; 3], [[f64; 3]; 3]), Error> {
                self.gradients(x, y, w)
            }
        }
    };
}
cache_trait!(SparseCached);
#[cfg(test)]
cache_trait!(Cached);
#[cfg(test)]
mod sparse_tests;
