// Exact frozen A8 local-cell root port; ImageJ2 BSD-2-Clause adaptation.
// See LICENSE-UPSTREAM.txt. Not a physical ridge or source authority.
use num_bigint::BigInt;
use num_integer::Integer;
use num_rational::BigRational as Q;
use num_traits::{One, Signed, ToPrimitive, Zero};
use std::cmp::Ordering;
use std::time::Instant;
pub const MAX_INPUT_BITS: u64 = 256;
pub const MAX_BITS: u64 = 2048;
pub const MAX_INTEGER_BITS: u64 = 4096;
pub const BISECTIONS: usize = 128;
pub const PROOF_VERSION: u32 = 3;
pub const RECIPE: &str = "native-certified-root-piecewise-unique-v3";
#[derive(Clone, Debug, PartialEq)]
pub struct Input {
    pub gx: [[f64; 3]; 3],
    pub gy: [[f64; 3]; 3],
    pub center: [i32; 2],
    pub normal: [f64; 2],
}
pub struct Work<'p> {
    pub used: u64,
    pub limit: u64,
    started: Instant,
    pub cancel: Box<dyn FnMut() -> bool + 'p>,
    parent: Option<&'p mut dyn FnMut(u64) -> Result<(), String>>,
}
impl<'p> Work<'p> {
    pub fn new(limit: u64, cancel: Box<dyn FnMut() -> bool + 'p>) -> Result<Self, String> {
        if limit > 2_000_000 {
            return Err("Work header".into());
        }
        Ok(Self {
            used: 0,
            limit,
            started: Instant::now(),
            cancel,
            parent: None,
        })
    }
    pub fn with_parent(
        limit: u64,
        cancel: Box<dyn FnMut() -> bool + 'p>,
        parent: &'p mut dyn FnMut(u64) -> Result<(), String>,
    ) -> Result<Self, String> {
        let mut out = Self::new(limit, cancel)?;
        out.parent = Some(parent);
        Ok(out)
    }
    pub fn tick(&mut self, n: u64) -> Result<(), String> {
        if let Some(parent) = self.parent.as_mut() {
            parent(n)?;
        }

        self.used = self.used.checked_add(n).ok_or("Work overflow")?;
        if self.used > self.limit || (self.cancel)() || self.started.elapsed().as_secs_f64() > 90. {
            Err("Work/cancel/deadline".into())
        } else {
            Ok(())
        }
    }
}
// Pure IEEE decomposition: no BigInt/BigRational construction or float arithmetic.
struct FloatParts {
    negative: bool,
    mantissa: u64,
    exponent: i32,
    numerator_bits: u64,
    denominator_bits: u64,
}
fn decompose_float(x: f64, bound: u64) -> Result<FloatParts, String> {
    if !x.is_finite() {
        return Err("nonfinite".into());
    }
    let b = x.to_bits();
    let e = ((b >> 52) & 2047) as i32;
    let mut n = b & ((1_u64 << 52) - 1);
    let mut exponent = if e == 0 { -1074 } else { e - 1023 - 52 };
    if e != 0 {
        n |= 1_u64 << 52;
    }
    if n == 0 {
        return Ok(FloatParts {
            negative: b >> 63 != 0,
            mantissa: 0,
            exponent: 0,
            numerator_bits: 0,
            denominator_bits: 1,
        });
    }
    let tz = n.trailing_zeros();
    n >>= tz;
    exponent += tz as i32;
    let nb = 64 - n.leading_zeros() as u64 + exponent.max(0) as u64;
    let db = 1 + (-exponent).max(0) as u64;
    if nb.max(db) > bound {
        return Err("input/represented bit budget".into());
    }
    Ok(FloatParts {
        negative: b >> 63 != 0,
        mantissa: n,
        exponent,
        numerator_bits: nb,
        denominator_bits: db,
    })
}
fn input_header(i: &Input, w: &mut Work) -> Result<(), String> {
    // Prepay all 20 finite/bit checks before visiting any field; no big integers yet.
    w.tick(20 * (1 + MAX_INPUT_BITS.div_ceil(128)))?;
    for v in
        i.gx.iter()
            .chain(i.gy.iter())
            .flatten()
            .chain(i.normal.iter())
    {
        decompose_float(*v, MAX_INPUT_BITS)?;
    }
    w.tick(1)?;
    Ok(())
}
fn bits(q: &Q) -> u64 {
    q.numer().bits().max(q.denom().bits())
}
fn q(v: i64) -> Q {
    Q::from_integer(BigInt::from(v))
}
struct Ar<'a, 'p> {
    w: &'a mut Work<'p>,
    maxbits: u64,
    operations: u64,
}
impl Ar<'_, '_> {
    fn charge(&mut self, b: u64) -> Result<(), String> {
        if b > MAX_BITS {
            return Err("fraction bit budget".into());
        }
        self.integer_charge(b)?;
        Ok(())
    }
    fn integer_charge(&mut self, b: u64) -> Result<(), String> {
        if b > MAX_INTEGER_BITS {
            return Err("integer bit budget".into());
        }
        self.w.tick(1 + b.div_ceil(128))?;
        self.maxbits = self.maxbits.max(b);
        self.operations += 1;
        Ok(())
    }
    fn check(&mut self, v: Q) -> Result<Q, String> {
        self.charge(bits(&v))?;
        Ok(v)
    }
    fn f(&mut self, x: f64, input: bool) -> Result<Q, String> {
        let p = decompose_float(x, if input { MAX_INPUT_BITS } else { MAX_BITS })?;
        self.charge(if input {
            MAX_INPUT_BITS
        } else {
            p.numerator_bits.max(p.denominator_bits)
        })?;
        if p.mantissa == 0 {
            return Ok(q(0));
        }
        let mut a = BigInt::from(p.mantissa);
        if p.negative {
            a = -a;
        }
        let d = if p.exponent < 0 {
            BigInt::one() << (-p.exponent) as usize
        } else {
            a <<= p.exponent as usize;
            BigInt::one()
        };
        Ok(Q::new(a, d))
    }
    fn add(&mut self, a: &Q, b: &Q) -> Result<Q, String> {
        self.charge(
            (a.numer().bits() + b.denom().bits())
                .max(b.numer().bits() + a.denom().bits())
                .max(a.denom().bits() + b.denom().bits())
                + 1,
        )?;
        self.check(a + b)
    }
    fn mul(&mut self, a: &Q, b: &Q) -> Result<Q, String> {
        self.charge(
            (a.numer().bits() + b.numer().bits()).max(a.denom().bits() + b.denom().bits()),
        )?;
        self.check(a * b)
    }
    fn div(&mut self, a: &Q, b: &Q) -> Result<Q, String> {
        if b.is_zero() {
            return Err("division zero".into());
        }
        self.charge(
            (a.numer().bits() + b.denom().bits()).max(a.denom().bits() + b.numer().bits()),
        )?;
        self.check(a / b)
    }
    fn neg(&mut self, a: &Q) -> Result<Q, String> {
        self.charge(bits(a))?;
        Ok(-a)
    }
    fn cmp(&mut self, a: &Q, b: &Q) -> Result<Ordering, String> {
        self.integer_charge(
            (a.numer().bits() + b.denom().bits()).max(b.numer().bits() + a.denom().bits()),
        )?;
        Ok(a.cmp(b))
    }
    fn floor_owner(&mut self, a: &Q) -> Result<i32, String> {
        let half = Q::new(1.into(), 2.into());
        let v = self.add(a, &half)?;
        self.integer_charge(v.numer().bits() + v.denom().bits())?;
        v.numer()
            .div_floor(v.denom())
            .to_i32()
            .ok_or("owner range".into())
    }
    fn float(&mut self, a: &Q) -> Result<f64, String> {
        self.integer_charge(bits(a) + 128)?;
        let v = a.to_f64().ok_or("representation conversion")?;
        if !v.is_finite() {
            return Err("unrepresentable".into());
        }
        Ok(v)
    }
}
macro_rules! add {
    ($ar:ident,$a:expr,$b:expr) => {{
        let aa = $a;
        let bb = $b;
        $ar.add(&aa, &bb)?
    }};
}
macro_rules! mul {
    ($ar:ident,$a:expr,$b:expr) => {{
        let aa = $a;
        let bb = $b;
        $ar.mul(&aa, &bb)?
    }};
}
fn val(ar: &mut Ar, c: &[Q; 3], z: &Q) -> Result<Q, String> {
    Ok(add!(
        ar,
        c[0].clone(),
        mul!(
            ar,
            z.clone(),
            add!(ar, c[1].clone(), mul!(ar, z.clone(), c[2].clone()))
        )
    ))
}
fn slope(ar: &mut Ar, c: &[Q; 3], z: &Q) -> Result<Q, String> {
    Ok(add!(
        ar,
        c[1].clone(),
        mul!(ar, q(2), mul!(ar, c[2].clone(), z.clone()))
    ))
}
fn coefficients(
    ar: &mut Ar,
    i: &Input,
    n: &[Q; 2],
    s: &[Q; 2],
    side: i64,
) -> Result<[Q; 3], String> {
    let ix = if (n[0].is_negative() && side > 0) || (n[0].is_positive() && side < 0) {
        0
    } else {
        1
    };
    let iy = if (n[1].is_negative() && side > 0) || (n[1].is_positive() && side < 0) {
        0
    } else {
        1
    };
    let u = q((1 - ix) as i64);
    let v = q((1 - iy) as i64);
    let mut out = [q(0), q(0), q(0)];
    for (field, nn) in [(&i.gx, &n[0]), (&i.gy, &n[1])] {
        ar.w.tick(1)?;
        let a = ar.f(field[iy][ix], true)?;
        let minus_a = ar.neg(&a)?;
        let b = add!(ar, ar.f(field[iy][ix + 1], true)?, minus_a.clone());
        let c = add!(ar, ar.f(field[iy + 1][ix], true)?, minus_a);
        let raw_b = ar.f(field[iy][ix + 1], true)?;
        let raw_c = ar.f(field[iy + 1][ix], true)?;
        let e = add!(
            ar,
            add!(
                ar,
                add!(ar, ar.f(field[iy + 1][ix + 1], true)?, ar.neg(&raw_b)?),
                ar.neg(&raw_c)?
            ),
            a.clone()
        );
        let z0 = add!(
            ar,
            add!(
                ar,
                add!(ar, a, mul!(ar, b.clone(), u.clone())),
                mul!(ar, c.clone(), v.clone())
            ),
            mul!(ar, e.clone(), mul!(ar, u.clone(), v.clone()))
        );
        let z1 = add!(
            ar,
            add!(ar, mul!(ar, b, s[0].clone()), mul!(ar, c, s[1].clone())),
            mul!(
                ar,
                e.clone(),
                add!(
                    ar,
                    mul!(ar, u.clone(), s[1].clone()),
                    mul!(ar, v.clone(), s[0].clone())
                )
            )
        );
        let z2 = mul!(ar, e, mul!(ar, s[0].clone(), s[1].clone()));
        for (old, z) in out.iter_mut().zip([z0, z1, z2]) {
            *old = add!(ar, old.clone(), mul!(ar, nn.clone(), z));
        }
    }
    Ok(out)
}
/// 新v3的全域唯一性充分证书；不是物理/解析Gaussian/来源证明。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VertexCertificate {
    pub position: String,
    pub value: String,
    pub kind: &'static str,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StrictSignCertificate {
    pub interval: [i8; 2],
    pub expected_sign: i8,
    pub endpoint_values: [String; 2],
    pub vertex: Option<VertexCertificate>,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UniquePiecewise {
    pub root_bearing_half: i8,
    pub root_free_half: i8,
    pub junction_value: String,
    pub root_free: StrictSignCertificate,
    pub bearing_slope_endpoints: [String; 2],
}
fn witness_text(ar: &mut Ar, v: &Q) -> Result<String, String> {
    ar.charge(bits(v))?;
    ar.w.tick(16 + 2 * bits(v))?;
    Ok(v.to_string())
}
fn strict_sign(
    ar: &mut Ar,
    c: &[Q; 3],
    lo: i64,
    hi: i64,
    expected: i8,
) -> Result<Option<StrictSignCertificate>, String> {
    let a = val(ar, c, &q(lo))?;
    let b = val(ar, c, &q(hi))?;
    if sign(&a) != expected || sign(&b) != expected {
        return Ok(None);
    }
    let mut vertex = None;
    if !c[2].is_zero() {
        let minus_b = ar.neg(&c[1])?;
        let denominator = ar.mul(&q(2), &c[2])?;
        let z = ar.div(&minus_b, &denominator)?;
        if ar.cmp(&z, &q(lo))? == Ordering::Greater && ar.cmp(&z, &q(hi))? == Ordering::Less {
            let value = val(ar, c, &z)?;
            if sign(&value) != expected {
                return Ok(None);
            }
            vertex = Some(VertexCertificate {
                position: witness_text(ar, &z)?,
                value: witness_text(ar, &value)?,
                kind: if c[2].is_positive() {
                    "MINIMUM"
                } else {
                    "MAXIMUM"
                },
            });
        }
    }
    Ok(Some(StrictSignCertificate {
        interval: [lo as i8, hi as i8],
        expected_sign: expected,
        endpoint_values: [witness_text(ar, &a)?, witness_text(ar, &b)?],
        vertex,
    }))
}
fn unique_piecewise(
    ar: &mut Ar,
    neg: &[Q; 3],
    pos: &[Q; 3],
    vl: &Q,
    vr: &Q,
) -> Result<Option<UniquePiecewise>, String> {
    // junction来自同一个原采样点；不能把不连续拼接误当IVT。
    if ar.cmp(&neg[0], &pos[0])? != Ordering::Equal {
        return Err("piecewise junction mismatch".into());
    }
    let v0 = val(ar, neg, &q(0))?;
    let (bearing, free, bearing_half, free_half, free_lo, free_hi, expected, lo, hi) =
        if v0.is_positive() {
            if vr.is_positive() {
                return Ok(None);
            }
            (pos, neg, 1, -1, -1, 0, 1, 0, 1)
        } else if v0.is_negative() {
            if vl.is_negative() {
                return Ok(None);
            }
            (neg, pos, -1, 1, 0, 1, -1, -1, 0)
        } else {
            return Ok(None);
        }; // g(0)==0只保原双半global严格递减路径。
    let sl = slope(ar, bearing, &q(lo))?;
    let sh = slope(ar, bearing, &q(hi))?;
    if !sl.is_negative() || !sh.is_negative() {
        return Ok(None);
    }
    let Some(root_free) = strict_sign(ar, free, free_lo, free_hi, expected)? else {
        return Ok(None);
    };
    Ok(Some(UniquePiecewise {
        root_bearing_half: bearing_half,
        root_free_half: free_half,
        junction_value: witness_text(ar, &v0)?,
        root_free,
        bearing_slope_endpoints: [witness_text(ar, &sl)?, witness_text(ar, &sh)?],
    }))
}

#[derive(Debug, Clone)]
pub struct Proof {
    pub version: u32,
    pub recipe: &'static str,
    pub unique_piecewise: Option<UniquePiecewise>,
    pub supported: bool,
    pub status: &'static str,
    pub coefficients: [[String; 3]; 2],
    pub strict_monotone: bool,
    pub signs: [i8; 2],
    pub interval: Option<[String; 2]>,
    pub world_box: Option<[[String; 2]; 2]>,
    pub owner: Option<[i32; 2]>,
    pub offset: Option<[f64; 2]>,
    pub directed: Option<[bool; 2]>,
    pub error_upper: Option<[f64; 2]>,
    pub iterations: usize,
    pub maxbits: u64,
    pub operations: u64,
}
fn sign(q: &Q) -> i8 {
    if q.is_positive() {
        1
    } else if q.is_negative() {
        -1
    } else {
        0
    }
}
fn next_toward(x: f64, to: f64) -> f64 {
    if x == to {
        return to;
    }
    if x == 0. {
        return f64::from_bits(if to < 0. { (1_u64 << 63) | 1 } else { 1 });
    }
    let b = x.to_bits();
    f64::from_bits(if (to > x) == (x > 0.) { b + 1 } else { b - 1 })
}
pub fn certified_root(i: &Input, w: &mut Work) -> Result<Proof, String> {
    w.tick(1)?;
    input_header(i, w)?;
    if (i.normal[0].hypot(i.normal[1]) - 1.).abs() > 32. * f64::EPSILON {
        return Err("unit normal header".into());
    }
    let mut ar = Ar {
        w,
        maxbits: 0,
        operations: 0,
    };
    let n = [ar.f(i.normal[0], true)?, ar.f(i.normal[1], true)?];
    let absn = [n[0].abs(), n[1].abs()];
    let maxn = if ar.cmp(&absn[0], &absn[1])? == Ordering::Greater {
        absn[0].clone()
    } else {
        absn[1].clone()
    };
    if maxn.is_zero() {
        return Err("zero normal".into());
    }
    let half = ar.div(&Q::new(1.into(), 2.into()), &maxn)?;
    let s = [ar.mul(&half, &n[0])?, ar.mul(&half, &n[1])?];
    let neg = coefficients(&mut ar, i, &n, &s, -1)?;
    let pos = coefficients(&mut ar, i, &n, &s, 1)?;
    let mut monotone = true;
    for (c, zs) in [(&neg, [-1, 0]), (&pos, [0, 1])] {
        for z in zs {
            if !slope(&mut ar, c, &q(z))?.is_negative() {
                monotone = false
            }
        }
    }
    let vl = val(&mut ar, &neg, &q(-1))?;
    let vr = val(&mut ar, &pos, &q(1))?;
    let mut proof = Proof {
        version: PROOF_VERSION,
        recipe: RECIPE,
        unique_piecewise: None,
        supported: false,
        status: "NO_BRIGHT_MONOTONE_ROOT",
        coefficients: [
            neg.clone().map(|x| x.to_string()),
            pos.clone().map(|x| x.to_string()),
        ],
        strict_monotone: monotone,
        signs: [sign(&vl), sign(&vr)],
        interval: None,
        world_box: None,
        owner: None,
        offset: None,
        directed: None,
        error_upper: None,
        iterations: 0,
        maxbits: 0,
        operations: 0,
    };
    let legacy_allowed = monotone && !vl.is_negative() && !vr.is_positive();
    if !legacy_allowed {
        proof.unique_piecewise = unique_piecewise(&mut ar, &neg, &pos, &vl, &vr)?;
    }
    if legacy_allowed || proof.unique_piecewise.is_some() {
        let negative = !val(&mut ar, &neg, &q(0))?.is_positive();
        let c = if negative { &neg } else { &pos };
        let (mut lo, mut hi) = if negative {
            (q(-1), q(0))
        } else {
            (q(0), q(1))
        };
        if val(&mut ar, c, &lo)?.is_zero() {
            hi = lo.clone()
        } else if val(&mut ar, c, &hi)?.is_zero() {
            lo = hi.clone()
        }
        let mut d = BigInt::one();
        for z in c {
            ar.integer_charge(d.bits() + z.denom().bits())?;
            d = d.lcm(z.denom());
        }
        let mut ints = Vec::with_capacity(3);
        for z in c {
            ar.integer_charge(z.numer().bits() + d.bits())?;
            ints.push(z.numer() * (&d / z.denom()));
        }
        if lo != hi {
            for k in 1..=BISECTIONS {
                ar.w.tick(1)?;
                let total = ar.add(&lo, &hi)?;
                let mid = ar.div(&total, &q(2))?;
                let nn = mid.numer();
                let dd = mid.denom();
                ar.integer_charge(
                    (ints[2].bits() + 2 * nn.bits())
                        .max(ints[1].bits() + nn.bits() + dd.bits())
                        .max(ints[0].bits() + 2 * dd.bits())
                        + 2,
                )?;
                let value = &ints[2] * nn * nn + &ints[1] * nn * dd + &ints[0] * dd * dd;
                proof.iterations = k;
                if value.is_positive() {
                    lo = mid
                } else if value.is_negative() {
                    hi = mid
                } else {
                    lo = mid.clone();
                    hi = mid;
                    break;
                }
            }
        }
        let mut boxes: Vec<[Q; 2]> = Vec::with_capacity(2);
        let mut owner = [0; 2];
        for k in 0..2 {
            let a = add!(
                ar,
                q(i.center[k] as i64),
                mul!(ar, s[k].clone(), lo.clone())
            );
            let b = add!(
                ar,
                q(i.center[k] as i64),
                mul!(ar, s[k].clone(), hi.clone())
            );
            let bb = if ar.cmp(&a, &b)? == Ordering::Greater {
                [b, a]
            } else {
                [a, b]
            };
            let ow = [ar.floor_owner(&bb[0])?, ar.floor_owner(&bb[1])?];
            if ow[0] != ow[1] {
                return Err("ownership unresolved".into());
            }
            owner[k] = ow[0];
            boxes.push(bb);
        }
        proof.interval = Some([lo.to_string(), hi.to_string()]);
        proof.world_box = Some([
            boxes[0].clone().map(|x| x.to_string()),
            boxes[1].clone().map(|x| x.to_string()),
        ]);
        proof.owner = Some(owner);
        if owner != i.center {
            proof.status = "OTHER_HALF_OPEN_CELL";
        } else {
            let mut offsets = [0.; 2];
            let mut directed = [false; 2];
            let mut errors = [0.; 2];
            for k in 0..2 {
                let mid0 = ar.add(&lo, &hi)?;
                let mid1 = ar.div(&mid0, &q(2))?;
                let mid = add!(ar, q(i.center[k] as i64), mul!(ar, s[k].clone(), mid1));
                let mut v = ar.float(&mid)?;
                let vf = ar.f(v, false)?;
                if ar.floor_owner(&vf)? != i.center[k] {
                    v = next_toward(i.center[k] as f64 + 0.5, i.center[k] as f64);
                    directed[k] = true;
                }
                let vf = ar.f(v, false)?;
                if ar.floor_owner(&vf)? != i.center[k] {
                    return Err("unrepresentable owner".into());
                }
                let offset = v - i.center[k] as f64;
                if offset.abs() > 0.5 {
                    return Err("represented half bound".into());
                }
                let actual = ar.f(i.center[k] as f64 + offset, false)?;
                let d0 = add!(ar, actual.clone(), ar.neg(&boxes[k][0])?).abs();
                let d1 = add!(ar, actual, ar.neg(&boxes[k][1])?).abs();
                let er = if ar.cmp(&d0, &d1)? == Ordering::Greater {
                    d0
                } else {
                    d1
                };
                errors[k] = next_toward(ar.float(&er)?, f64::INFINITY);
                offsets[k] = offset;
            }
            proof.supported = true;
            proof.status = "CERTIFIED_CURRENT_CELL";
            proof.offset = Some(offsets);
            proof.directed = Some(directed);
            proof.error_upper = Some(errors);
        }
    }
    proof.maxbits = ar.maxbits;
    proof.operations = ar.operations;
    ar.w.tick(1)?;
    Ok(proof)
}

#[cfg(test)]
mod root3_polynomial_tests {
    use super::*;
    fn proof(neg: [i64; 3], pos: [i64; 3]) -> Option<UniquePiecewise> {
        let mut w = Work::new(2_000_000, Box::new(|| false)).unwrap();
        let mut ar = Ar {
            w: &mut w,
            maxbits: 0,
            operations: 0,
        };
        let n = neg.map(q);
        let p = pos.map(q);
        let l = val(&mut ar, &n, &q(-1)).unwrap();
        let r = val(&mut ar, &p, &q(1)).unwrap();
        unique_piecewise(&mut ar, &n, &p, &l, &r).unwrap()
    }
    #[test]
    fn root3_vertex_extrema_and_hidden_roots() {
        let p = proof([2, 2, 2], [2, -4, 0]).unwrap();
        let v = p.root_free.vertex.unwrap();
        assert_eq!(v.position, "-1/2");
        assert_eq!(v.value, "3/2");
        assert_eq!(v.kind, "MINIMUM");
        let p = proof([-2, -4, 0], [-2, 2, -2]).unwrap();
        let v = p.root_free.vertex.unwrap();
        assert_eq!(v.position, "1/2");
        assert_eq!(v.value, "-3/2");
        assert_eq!(v.kind, "MAXIMUM");
        // endpoints同号但另一半隐藏两根、vertex触零、endpoint触零均不可当root-free。
        assert!(proof([1, 5, 5], [1, -2, 0]).is_none());
        assert!(proof([1, 4, 4], [1, -2, 0]).is_none());
        assert!(proof([1, 1, 0], [1, -2, 0]).is_none());
        assert!(proof([-1, -2, 0], [-1, 5, -5]).is_none());
        assert!(proof([1, 0, 0], [1, -4, 4]).is_none());
        assert!(proof([0, -1, 0], [0, -1, 0]).is_none());
    }
}
