//! 借用完整JSON的研究语义比较；不是源图或画质证书。
use serde::{
    Deserialize,
    de::{self, DeserializeSeed, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Number, value::RawValue};
use sha2::{Digest, Sha256};
use source7_ridge::gaussian::{self, Work};
use std::{
    collections::BTreeSet,
    fmt,
    time::{Duration, Instant},
};
pub const CAP: u64 = 256 * 1024 * 1024;
pub const HARD_WORK: u64 = 8_192_000_000;
pub const RECEIPT_BYTES: u64 = 512;
const FIXED_SCRATCH: u64 = 16 * 1024 * 1024;
const MAX_BYTES: usize = 64_000_000;
/// 必须适配同一可信父账。reserve/release仅处理当前真实活账，不授权释放其它阶段。
pub trait Budget: Work {
    fn absolute_deadline(&self) -> Instant;
    fn cancelled(&self) -> bool;
    fn used_work(&self) -> u64;
    fn retained_bytes(&self) -> u64;
    fn reserve_bytes(&mut self, n: u64) -> Result<(), gaussian::Error>;
    fn release_bytes(&mut self, n: u64) -> Result<(), gaussian::Error>;
    fn poison(&mut self);
}
#[derive(Debug)]
pub enum Fatal {
    Parent(gaussian::Error),
    Input(String),
    Resource(&'static str),
    Invariant(&'static str),
    NotEquivalent(&'static str),
}
type R<T> = Result<T, Fatal>;
#[derive(Debug)]
pub struct Receipt {
    pub left_sha256: [u8; 32],
    pub right_sha256: [u8; 32],
    pub left_nodes: u64,
    pub right_nodes: u64,
    pub allocator_peak_proven: bool,
    pub source_approved: bool,
    pub quality_accepted: bool,
}
fn tick<B: Budget>(b: &mut B, n: u64) -> R<()> {
    b.charge(n).map_err(Fatal::Parent)?;
    if b.used_work() > HARD_WORK
        || b.cancelled()
        || Instant::now() >= b.absolute_deadline()
        || b.absolute_deadline() > Instant::now() + Duration::from_secs(600)
    {
        return Err(Fatal::Resource("shared work/deadline/cancel"));
    }
    Ok(())
}
fn reserve<B: Budget>(b: &mut B, n: u64) -> R<()> {
    tick(
        b,
        n.checked_add(1)
            .ok_or(Fatal::Resource("reserve work overflow"))?,
    )?;
    let before = b.retained_bytes();
    let after = before
        .checked_add(n)
        .ok_or(Fatal::Resource("retained overflow"))?;
    if after > CAP {
        return Err(Fatal::Resource("shared retained256MiB"));
    }
    b.reserve_bytes(n).map_err(Fatal::Parent)?;
    if b.retained_bytes() != after {
        return Err(Fatal::Invariant(
            "reserve counter did not add exact live bytes",
        ));
    }
    Ok(())
}
fn release<B: Budget>(b: &mut B, n: u64) -> R<()> {
    tick(b, 1)?;
    let after = b
        .retained_bytes()
        .checked_sub(n)
        .ok_or(Fatal::Invariant("scratch release underflow"))?;
    b.release_bytes(n).map_err(Fatal::Parent)?;
    if b.retained_bytes() != after {
        return Err(Fatal::Invariant(
            "release counter did not subtract exact dropped scratch",
        ));
    }
    Ok(())
}
#[derive(Default, Clone, Copy)]
struct Stats {
    nodes: u64,
    key_bytes: u64,
}
struct Context<'a, B: Budget> {
    budget: &'a mut B,
    stats: Stats,
    fatal: Option<Fatal>,
}
impl<B: Budget> Context<'_, B> {
    fn pay<E: de::Error>(&mut self, n: u64) -> Result<(), E> {
        tick(self.budget, n).map_err(|e| self.raise(e))
    }
    fn raise<E: de::Error>(&mut self, e: Fatal) -> E {
        if self.fatal.is_none() {
            self.fatal = Some(e);
        }
        E::custom("shared semantic comparison refused")
    }
    fn node(&mut self) -> R<()> {
        tick(self.budget, 1)?;
        self.stats.nodes += 1;
        if self.stats.nodes > 2_000_000 {
            return Err(Fatal::Input("JSON nodes exceed2M".into()));
        }
        Ok(())
    }
    fn parsed<T>(&mut self, r: serde_json::Result<T>) -> R<T> {
        r.map_err(|e| {
            self.fatal
                .take()
                .unwrap_or_else(|| Fatal::Input(e.to_string()))
        })
    }
}
fn scalar_number(text: &str) -> R<Number> {
    // 成熟RawValue已验证语法；这里只检查该完整数字词元的整数范围，绝不扫描JSON结构。
    if !text.contains(['.', 'e', 'E']) {
        if text.starts_with('-') {
            text.parse::<i64>()
                .map_err(|_| Fatal::Input("integer outside i64/u64".into()))?;
        } else {
            text.parse::<u64>()
                .map_err(|_| Fatal::Input("integer outside i64/u64".into()))?;
        }
    }
    serde_json::from_str(text).map_err(|e| Fatal::Input(e.to_string()))
}
fn check_raw<B: Budget>(raw: &RawValue, c: &mut Context<B>, depth: u32) -> R<()> {
    let t = raw.get();
    tick(c.budget, t.len() as u64 + 1)?;
    c.node()?;
    match t.as_bytes()[0] {
        b'{' | b'[' => {
            if depth >= 64 {
                return Err(Fatal::Input("JSON depth64".into()));
            }
            let mut d = serde_json::Deserializer::from_str(t);
            let r = if t.as_bytes()[0] == b'{' {
                serde::Deserializer::deserialize_map(
                    &mut d,
                    CheckVisitor {
                        c,
                        depth: depth + 1,
                    },
                )
            } else {
                serde::Deserializer::deserialize_seq(
                    &mut d,
                    CheckVisitor {
                        c,
                        depth: depth + 1,
                    },
                )
            };
            c.parsed(r)?;
            c.parsed(d.end())?;
        }
        b'"' => {
            let value: String = serde_json::from_str(t).map_err(|e| Fatal::Input(e.to_string()))?;
            if value.len() > 1024 * 1024 {
                return Err(Fatal::Input("JSON string1MiB".into()));
            }
            tick(c.budget, value.len() as u64 + 1)?;
        }
        b't' | b'f' => {
            let _: bool = serde_json::from_str(t).map_err(|e| Fatal::Input(e.to_string()))?;
        }
        b'n' => {
            let _: () = serde_json::from_str(t).map_err(|e| Fatal::Input(e.to_string()))?;
        }
        _ => {
            scalar_number(t)?;
        }
    }
    tick(c.budget, 1)
}
struct CheckSeed<'a, 'b, B: Budget> {
    c: &'a mut Context<'b, B>,
    depth: u32,
}
impl<'de, B: Budget> DeserializeSeed<'de> for CheckSeed<'_, '_, B> {
    type Value = ();
    fn deserialize<D: de::Deserializer<'de>>(self, d: D) -> Result<(), D::Error> {
        let raw = <&RawValue>::deserialize(d)?;
        check_raw(raw, self.c, self.depth).map_err(|e| self.c.raise(e))
    }
}
struct CheckVisitor<'a, 'b, B: Budget> {
    c: &'a mut Context<'b, B>,
    depth: u32,
}
impl<'de, B: Budget> Visitor<'de> for CheckVisitor<'_, '_, B> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("complete bounded JSON")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<(), A::Error> {
        let mut keys = BTreeSet::new();
        while let Some(key) = a.next_key::<String>()? {
            // 一次树查找至多比较现有键集合；每次memcmp至多当前键长+1。
            self.c
                .pay((key.len() as u64 + 1) * (keys.len() as u64 + 1))?;
            if key.len() > 256 || keys.len() >= 256 || !keys.insert(key.clone()) {
                return Err(self
                    .c
                    .raise(Fatal::Input("decoded keys256/duplicate".into())));
            }
            self.c.stats.key_bytes = self
                .c
                .stats
                .key_bytes
                .checked_add(key.len() as u64)
                .ok_or_else(|| {
                    self.c
                        .raise::<A::Error>(Fatal::Resource("key bytes overflow"))
                })?;
            self.c.node().map_err(|e| self.c.raise::<A::Error>(e))?;
            a.next_value_seed(CheckSeed {
                c: self.c,
                depth: self.depth,
            })?;
        }
        Ok(())
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> Result<(), A::Error> {
        while a
            .next_element_seed(CheckSeed {
                c: self.c,
                depth: self.depth,
            })?
            .is_some()
        {}
        Ok(())
    }
}
fn preflight<B: Budget>(raw: &RawValue, b: &mut B) -> R<Stats> {
    let mut c = Context {
        budget: b,
        stats: Stats::default(),
        fatal: None,
    };
    check_raw(raw, &mut c, 0)?;
    Ok(c.stats)
}
struct ObjectVisitor<'a, 'b, B: Budget> {
    c: &'a mut Context<'b, B>,
}
impl<'de, B: Budget> Visitor<'de> for ObjectVisitor<'_, '_, B> {
    type Value = Vec<(String, &'de RawValue)>;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("borrowed current object")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::with_capacity(1);
        while let Some(key) = a.next_key::<String>()? {
            self.c.pay(key.len() as u64 + 1)?;
            let value = a.next_value::<&RawValue>()?;
            out.push((key, value));
            if out.len() > 256 || out.capacity() > out.len().max(1) * 2 {
                return Err(self.c.raise(Fatal::Resource("object reference capacity")));
            }
        }
        Ok(out)
    }
}
struct ArrayVisitor<'a, 'b, B: Budget> {
    c: &'a mut Context<'b, B>,
}
impl<'de, B: Budget> Visitor<'de> for ArrayVisitor<'_, '_, B> {
    type Value = Vec<&'de RawValue>;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("borrowed current array")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> Result<Self::Value, A::Error> {
        let mut out = Vec::with_capacity(1);
        while let Some(value) = a.next_element::<&RawValue>()? {
            self.c.pay(1)?;
            out.push(value);
            if out.capacity() > out.len().max(1) * 2 {
                return Err(self.c.raise(Fatal::Resource("array reference capacity")));
            }
        }
        Ok(out)
    }
}
fn objects<'de, B: Budget>(s: &'de str, c: &mut Context<B>) -> R<Vec<(String, &'de RawValue)>> {
    let mut d = serde_json::Deserializer::from_str(s);
    let r = serde::Deserializer::deserialize_map(&mut d, ObjectVisitor { c });
    let out = c.parsed(r)?;
    c.parsed(d.end())?;
    Ok(out)
}
fn arrays<'de, B: Budget>(s: &'de str, c: &mut Context<B>) -> R<Vec<&'de RawValue>> {
    let mut d = serde_json::Deserializer::from_str(s);
    let r = serde::Deserializer::deserialize_seq(&mut d, ArrayVisitor { c });
    let out = c.parsed(r)?;
    c.parsed(d.end())?;
    Ok(out)
}
fn number_equal(a: &Number, b: &Number) -> bool {
    if let (Some(x), Some(y)) = (a.as_u64(), b.as_u64()) {
        return x == y;
    }
    if let (Some(x), Some(y)) = (a.as_i64(), b.as_i64()) {
        return x == y;
    }
    let af = a.as_f64().unwrap();
    let bf = b.as_f64().unwrap();
    if af == 0. && bf == 0. && af.to_bits() != bf.to_bits() {
        return false;
    }
    if a.is_f64() && b.is_f64() {
        return af.to_bits() == bf.to_bits();
    }
    let exact = |n: &Number| {
        if let Some(v) = n.as_u64() {
            Some(num_rational::BigRational::from_integer(
                num_bigint::BigInt::from(v),
            ))
        } else if let Some(v) = n.as_i64() {
            Some(num_rational::BigRational::from_integer(
                num_bigint::BigInt::from(v),
            ))
        } else {
            num_rational::BigRational::from_float(n.as_f64().unwrap())
        }
    };
    exact(a) == exact(b)
}
fn kind(s: &str) -> u8 {
    match s.as_bytes()[0] {
        b'{' => b'{',
        b'[' => b'[',
        b'"' => b'"',
        b't' | b'f' => b'b',
        b'n' => b'n',
        _ => b'#',
    }
}
fn equivalent<B: Budget>(a: &RawValue, b: &RawValue, c: &mut Context<B>, depth: u32) -> R<()> {
    let (a, b) = (a.get(), b.get());
    tick(c.budget, (a.len() + b.len()) as u64 + 1)?;
    if depth > 64 {
        return Err(Fatal::Invariant("comparison depth escaped preflight"));
    }
    if kind(a) != kind(b) {
        return Err(Fatal::NotEquivalent("JSON type changed"));
    }
    let yes = match kind(a) {
        b'{' => {
            let left = objects(a, c)?;
            let right = objects(b, c)?;
            if left.len() != right.len() {
                return Err(Fatal::NotEquivalent("complete object keys differ"));
            }
            for (key, value) in &left {
                tick(c.budget, (right.len() as u64 + 1) * 257)?;
                let Some((_, other)) = right.iter().find(|(k, _)| k == key) else {
                    return Err(Fatal::NotEquivalent("missing/unknown field"));
                };
                equivalent(value, other, c, depth + 1)?;
            }
            true
        }
        b'[' => {
            let left = arrays(a, c)?;
            let right = arrays(b, c)?;
            if left.len() != right.len() {
                return Err(Fatal::NotEquivalent("array size differs"));
            }
            for (value, other) in left.iter().zip(&right) {
                equivalent(value, other, c, depth + 1)?;
            }
            true
        }
        b'"' => {
            let left: String = serde_json::from_str(a).map_err(|e| Fatal::Input(e.to_string()))?;
            let right: String = serde_json::from_str(b).map_err(|e| Fatal::Input(e.to_string()))?;
            left == right
        }
        b'b' => {
            serde_json::from_str::<bool>(a).map_err(|e| Fatal::Input(e.to_string()))?
                == serde_json::from_str::<bool>(b).map_err(|e| Fatal::Input(e.to_string()))?
        }
        b'n' => true,
        _ => {
            let left = scalar_number(a)?;
            let right = scalar_number(b)?;
            tick(
                c.budget,
                if left.is_f64() == right.is_f64() {
                    128
                } else {
                    4096
                },
            )?;
            number_equal(&left, &right)
        }
    };
    if !yes {
        return Err(Fatal::NotEquivalent("scalar value changed"));
    }
    tick(c.budget, 1)
}
fn inner<B: Budget>(left: &[u8], right: &[u8], b: &mut B) -> R<Receipt> {
    tick(b, 1)?;
    if left.is_empty() || right.is_empty() || left.len() > MAX_BYTES || right.len() > MAX_BYTES {
        return Err(Fatal::Input("two complete inputs1..64M".into()));
    }
    let raw = (left.len() + right.len()) as u64;
    if b.retained_bytes() < raw || b.retained_bytes() > CAP {
        return Err(Fatal::Invariant(
            "borrowed inputs absent from same retained ledger",
        ));
    }
    // 固定16MiB含64层各256键的树节点/String元数据，以及单个数值有理数暂态。
    // 4x原字节覆盖解码String/serde scratch，包括超限词元在拒绝前的暂态；是logical recipe。
    let fixed = raw
        .checked_mul(4)
        .and_then(|n| n.checked_add(FIXED_SCRATCH))
        .ok_or(Fatal::Resource("preflight recipe overflow"))?;
    reserve(b, fixed)?;
    tick(b, raw + 1)?;
    let a: &RawValue = serde_json::from_slice(left).map_err(|e| Fatal::Input(e.to_string()))?;
    let z: &RawValue = serde_json::from_slice(right).map_err(|e| Fatal::Input(e.to_string()))?;
    let sa = preflight(a, b)?;
    let sz = preflight(z, b)?;
    // 预检所有keys/Strings已实际drop；RawValue仅借输入，不是拥有的全树。
    release(b, fixed)?;
    let nodes = sa
        .nodes
        .checked_add(sz.nodes)
        .ok_or(Fatal::Resource("node sum overflow"))?;
    let keys = sa
        .key_bytes
        .checked_add(sz.key_bytes)
        .ok_or(Fatal::Resource("key sum overflow"))?;
    // 双侧所有节点*64覆盖整条递归活路径的引用Vec/2x capacity与对象元数据。
    // keys*4另覆盖双侧解码键String容量；fixed仍覆盖解析scratch与数值暂态。
    let scratch = nodes
        .checked_mul(64)
        .and_then(|n| keys.checked_mul(4).and_then(|k| n.checked_add(k)))
        .and_then(|n| n.checked_add(fixed))
        .ok_or(Fatal::Resource("comparison recipe overflow"))?;
    reserve(b, scratch)?;
    {
        let mut c = Context {
            budget: b,
            stats: Stats::default(),
            fatal: None,
        };
        equivalent(a, z, &mut c, 0)?;
    }
    // 所有当前层Vec/keys/String/Number/BigRational均已实际drop后才释放。
    release(b, scratch)?;
    reserve(b, RECEIPT_BYTES)?;
    tick(b, raw + 1)?;
    let left_sha256 = Sha256::digest(left).into();
    let right_sha256 = Sha256::digest(right).into();
    tick(b, 1)?;
    Ok(Receipt {
        left_sha256,
        right_sha256,
        left_nodes: sa.nodes,
        right_nodes: sz.nodes,
        allocator_peak_proven: false,
        source_approved: false,
        quality_accepted: false,
    })
}
/// 完整两侧预检后比较；任一失败毒化同一外部Budget，不产生成功前缀。
pub fn compare_complete_json<B: Budget>(left: &[u8], right: &[u8], budget: &mut B) -> R<Receipt> {
    let out = inner(left, right, budget);
    if out.is_err() {
        budget.poison();
    }
    out
}
#[cfg(test)]
#[path = "measured_raw_semantics_tests.rs"]
mod tests;
