//! 研究共享I/O；逻辑常驻配方不冒充分配器峰值或来源/画质批准。
use crate::document::Document;
use serde::{
    Deserialize, Serialize,
    de::{self, DeserializeSeed, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Number, Value};
use sha2::{Digest, Sha256};
use source7_ridge::gaussian::{self, Work};
use std::{
    collections::BTreeSet,
    fmt,
    fs::{self, File, OpenOptions},
    io::{self, BufRead, BufWriter, Read, Seek, SeekFrom, Write},
    path::Path,
    time::{Duration, Instant},
};
pub const CAP: u64 = 256 * 1024 * 1024;
pub const HARD_WORK: u64 = 8_192_000_000;
const MAX_FILE: u64 = 64_000_000;
#[derive(Debug)]
pub enum Fatal {
    Parent(gaussian::Error),
    Resource(&'static str),
    Input(&'static str),
    Unsupported(&'static str),
    Io(io::Error),
    Json(String),
    Png(String),
}
type R<T> = Result<T, Fatal>;
fn repeat_fatal(e: &Fatal) -> Fatal {
    match e {
        Fatal::Parent(e) => Fatal::Parent(e.clone()),
        Fatal::Resource(e) => Fatal::Resource(e),
        Fatal::Input(e) => Fatal::Input(e),
        Fatal::Unsupported(e) => Fatal::Unsupported(e),
        Fatal::Io(e) => Fatal::Io(if let Some(code) = e.raw_os_error() {
            io::Error::from_raw_os_error(code)
        } else {
            io::Error::new(e.kind(), e.to_string())
        }),
        Fatal::Json(e) => Fatal::Json(e.clone()),
        Fatal::Png(e) => Fatal::Png(e.clone()),
    }
}

pub struct Scope<'a, W: Work> {
    parent: &'a mut W,
    deadline: Instant,
    used: u64,
    retained: u64,
    peak: u64,
    pub cancel: Option<fn() -> bool>,
    phase: &'static str,
    failed: bool,
    owned_scope_id:u64,
}
impl<'a, W: Work> Scope<'a, W> {
    pub fn new(parent: &'a mut W, deadline: Instant) -> Self {
        Self {
            parent,
            deadline,
            used: 0,
            retained: 0,
            peak: 0,
            cancel: None,
            phase: "begin",
            failed: false,
            owned_scope_id:next_owner_scope_id(),
        }
    }
    pub fn tick(&mut self, n: u64) -> R<()> {
        if let Err(e) = self.parent.charge(n) {
            self.failed = true;
            return Err(Fatal::Parent(e));
        }
        self.used = self.used.checked_add(n).ok_or_else(|| {
            self.failed = true;
            Fatal::Resource("work overflow")
        })?;
        if self.failed
            || self.used > HARD_WORK
            || Instant::now() >= self.deadline
            || self.deadline > Instant::now() + Duration::from_secs(600)
            || self.cancel.is_some_and(|f| f())
        {
            self.failed = true;
            return Err(Fatal::Resource("sticky/work/deadline/cancel"));
        }
        Ok(())
    }
    pub fn reserve(&mut self, n: u64) -> R<()> {
        self.tick(n)?;
        let next = self
            .retained
            .checked_add(n)
            .ok_or(Fatal::Resource("retained overflow"))?;
        if next > CAP {
            self.failed = true;
            return Err(Fatal::Resource("shared retained256MiB"));
        }
        self.retained = next;
        self.peak = self.peak.max(next);
        Ok(())
    }
    fn release(&mut self, n: u64) -> R<()> {
        self.tick(1)?;
        self.retained = self
            .retained
            .checked_sub(n)
            .ok_or(Fatal::Resource("release exceeds live"))?;
        Ok(())
    }
    pub fn used(&self) -> u64 {
        self.used
    }
    pub fn retained_bytes(&self) -> u64 {
        self.retained
    }
    pub fn peak_bytes(&self) -> u64 {
        self.peak
    }
    pub fn absolute_deadline(&self) -> Instant {
        self.deadline
    }
    pub fn phase(&self) -> &'static str {
        self.phase
    }
    /// 只交接已经在上游同一256MiB门逐次执行过的账；不是事后验内存。
    /// A8返回的prepared/processing仍活，必须包含在total，不能据名字释放。
    pub fn handoff_live_retained(&mut self, total: u64, peak: u64) -> R<()> {
        self.tick(1)?;
        if total < self.retained || peak < total || peak > CAP {
            self.failed = true;
            return Err(Fatal::Input("monotonic verified live ledger handoff"));
        }
        self.retained = total;
        self.peak = self.peak.max(peak);
        Ok(())
    }
}
impl<W: Work> Work for Scope<'_, W> {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.tick(n)
            .map_err(|_| gaussian::Error::Resource("shared pipeline scope failed"))
    }
}
fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
pub struct TrackedInput {
    pub bytes: Vec<u8>,
    pub sha256: String,
    pub logical_bytes: u64,
}
pub fn read_bounded<W: Work>(path: &Path, s: &mut Scope<W>) -> R<TrackedInput> {
    s.phase = "read";
    s.tick(1)?;
    let mut f = File::open(path).map_err(Fatal::Io)?;
    let m = f.metadata().map_err(Fatal::Io)?;
    if !m.is_file() || m.len() == 0 || m.len() > MAX_FILE {
        return Err(Fatal::Input("regular input 1..64M"));
    }
    let n = m.len() + 1;
    s.reserve(n + 512)?;
    let mut out = vec![0; n as usize];
    let mut at = 0;
    while at < out.len() {
        let end = (at + 8192).min(out.len());
        s.tick((end - at) as u64)?;
        let k = f.read(&mut out[at..end]).map_err(Fatal::Io)?;
        s.tick(1)?;
        if k == 0 {
            break;
        }
        at += k;
    }
    if at as u64 != m.len() {
        return Err(Fatal::Input("input length changed during frozen read"));
    }
    out.truncate(at);
    s.tick(at as u64)?;
    let sha256 = hash(&out);
    s.tick(1)?;
    Ok(TrackedInput {
        bytes: out,
        sha256,
        logical_bytes: n + 512,
    })
}
#[derive(Debug)]
pub struct PngHeader {
    pub width: usize,
    pub height: usize,
    pub channels: usize,
    pub chunks: usize,
    pub scratch_recipe: u64,
}
pub struct Decoded {
    pub rgba: Vec<u8>,
    pub width: usize,
    pub height: usize,
    pub source_sha256: String,
    pub logical_bytes: u64,
    pub header: PngHeader,
}
fn verify_png_crc<W: Work>(data: &[u8], expected: u32, s: &mut Scope<W>) -> R<()> {
    let mut crc = 0xffff_ffffu32;
    for block in data.chunks(8192) {
        s.tick(
            (block.len() as u64)
                .checked_mul(8)
                .and_then(|n| n.checked_add(1))
                .ok_or(Fatal::Resource("PNG CRC work overflow"))?,
        )?;
        for byte in block {
            crc ^= *byte as u32;
            for _ in 0..8 {
                crc = (crc >> 1) ^ if crc & 1 != 0 { 0xedb8_8320 } else { 0 };
            }
        }
    }
    if !crc != expected {
        return Err(Fatal::Input("PNG chunk CRC mismatch"));
    }
    s.tick(1)
}
pub fn preflight_png<W: Work>(raw: &[u8], s: &mut Scope<W>) -> R<PngHeader> {preflight_png_text_inner(raw,s,None)}
pub(crate) fn preflight_png_with_codec_owner<W:Work>(raw:&[u8],s:&mut Scope<W>,lease:&OwnerLease)->R<PngHeader>{
    png_text_metadata::check_lender(s,lease)?;
    preflight_png_text_inner(raw,s,Some(lease))
}
fn preflight_png_text_inner<W: Work>(raw: &[u8], s: &mut Scope<W>,lender:Option<&OwnerLease>) -> R<PngHeader> {
    s.phase = "png_preflight";
    s.tick(raw.len() as u64 + 1)?;
    if raw.len() < 33
        || raw.len() as u64 > MAX_FILE
        || raw[..8] != [137, 80, 78, 71, 13, 10, 26, 10]
    {
        return Err(Fatal::Input("PNG signature/size"));
    }
    let mut at = 8usize;
    let (mut width, mut height, mut channels, mut chunks) = (0, 0, 0, 0);
    let (mut idat, mut ended, mut iend) = (false, false, false);
    let mut text = png_text_metadata::TextState::default();
    while at < raw.len() {
        s.tick(1)?;
        chunks += 1;
        if chunks > 4096 || raw.len() - at < 12 {
            return Err(Fatal::Input("PNG chunk count/header"));
        }
        let n = u32::from_be_bytes(raw[at..at + 4].try_into().unwrap()) as usize;
        let end = at
            .checked_add(12)
            .and_then(|v| v.checked_add(n))
            .ok_or(Fatal::Input("chunk overflow"))?;
        if end > raw.len() {
            return Err(Fatal::Input("truncated chunk"));
        }
        let kind = &raw[at + 4..at + 8];
        let mut crc_checked=false;
        match kind {
            b"IHDR" => {
                if chunks != 1 || n != 13 {
                    return Err(Fatal::Input("first unique IHDR13"));
                }
                let d = &raw[at + 8..at + 21];
                width = u32::from_be_bytes(d[..4].try_into().unwrap()) as usize;
                height = u32::from_be_bytes(d[4..8].try_into().unwrap()) as usize;
                channels = match d[9] {
                    2 => 3,
                    6 => 4,
                    _ => return Err(Fatal::Unsupported("only RGB8/RGBA8")),
                };
                if d[8] != 8 || d[10] != 0 || d[11] != 0 || d[12] != 0 {
                    return Err(Fatal::Unsupported("8-bit compression/filter0 noninterlace"));
                }
                if width == 0
                    || height == 0
                    || width > 16384
                    || height > 16384
                    || width.checked_mul(height).is_none_or(|n| n > 8_000_000)
                {
                    return Err(Fatal::Input("PNG16k8MP"));
                }
            }
            b"IDAT" => {
                if width == 0 || ended {
                    return Err(Fatal::Input("consecutive IDAT after IHDR"));
                }
                idat = true;
            }
            b"IEND" => {
                if !idat || n != 0 || end != raw.len() {
                    return Err(Fatal::Input("final IEND"));
                }
                iend = true;
            }
            b"tEXt"|b"zTXt"|b"iTXt" => {
                if width==0 {return Err(Fatal::Input("PNG text requires preceding IHDR"));}
                verify_png_crc(&raw[at+4..end-4],u32::from_be_bytes(raw[end-4..end].try_into().unwrap()),s)?;
                crc_checked=true;
                text.inspect(kind,&raw[at+8..end-4],s,lender)?;
                if idat {ended=true;}
            }
            b"caBX" => {
                if idat {
                    ended = true;
                }
            }
            _ => {
                return Err(Fatal::Unsupported(
                    "first version only IHDR/IDAT/IEND/opaque caBX; no animated/compressed metadata",
                ));
            }
        }
        if !crc_checked {verify_png_crc(
            &raw[at + 4..end - 4],
            u32::from_be_bytes(raw[end - 4..end].try_into().unwrap()),
            s,
        )?;}
        at = end;
    }
    if !iend {
        return Err(Fatal::Input("missing IEND"));
    }
    let row = (width * channels + 1) as u64;
    let frame = row
        .checked_mul(height as u64)
        .ok_or(Fatal::Input("frame overflow"))?;
    // png0.18.1 UnfilteringBuffer grows by8192 with Vec capacity; full frame upper-bound+2x capacity,
    // row scratch/lookback, opaque chunk accumulation, boxed fdeflate tables/state <=1MiB logical.
    let scratch_recipe = frame
        .max(128 * 1024)
        .checked_add(8192)
        .and_then(|n| n.checked_mul(2))
        .and_then(|n| n.checked_add(row * 8))
        .and_then(|n| n.checked_add(raw.len() as u64 * 2))
        .and_then(|n| n.checked_add(1024 * 1024))
        .ok_or(Fatal::Resource("PNG recipe overflow"))?;
    let scratch_recipe=scratch_recipe.checked_add(text.recipe()?).ok_or(Fatal::Resource("PNG text recipe overflow"))?;
    s.tick(1)?;
    Ok(PngHeader {
        width,
        height,
        channels,
        chunks,
        scratch_recipe,
    })
}
struct ChargedCursor<'a, 'b, 'c, W: Work> {
    raw: &'a [u8],
    pos: usize,
    s: &'b mut Scope<'c, W>,
    fatal: &'b mut Option<Fatal>,
}
impl<W: Work> ChargedCursor<'_, '_, '_, W> {
    fn paid(&mut self, n: u64) -> io::Result<()> {
        if let Err(e) = self.s.tick(n) {
            *self.fatal = Some(e);
            Err(io::Error::other("shared PNG reader refused"))
        } else {
            Ok(())
        }
    }
}
impl<W: Work> Read for ChargedCursor<'_, '_, '_, W> {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        let n = out.len().min(8192).min(self.raw.len() - self.pos);
        self.paid(n as u64 + 1)?;
        out[..n].copy_from_slice(&self.raw[self.pos..self.pos + n]);
        self.pos += n;
        Ok(n)
    }
}
impl<W: Work> BufRead for ChargedCursor<'_, '_, '_, W> {
    fn fill_buf(&mut self) -> io::Result<&[u8]> {
        let end = (self.pos + 8192).min(self.raw.len());
        self.paid((end - self.pos) as u64 + 1)?;
        Ok(&self.raw[self.pos..end])
    }
    fn consume(&mut self, n: usize) {
        self.pos = (self.pos + n).min(self.raw.len())
    }
}
impl<W: Work> Seek for ChargedCursor<'_, '_, '_, W> {
    fn seek(&mut self, p: SeekFrom) -> io::Result<u64> {
        self.paid(1)?;
        let n = match p {
            SeekFrom::Start(n) => n as i128,
            SeekFrom::End(n) => self.raw.len() as i128 + n as i128,
            SeekFrom::Current(n) => self.pos as i128 + n as i128,
        };
        if n < 0 || n > self.raw.len() as i128 {
            return Err(io::Error::other("PNG seek bounds"));
        }
        self.pos = n as usize;
        Ok(n as u64)
    }
}
pub fn decode_png<W: Work>(raw: &[u8], s: &mut Scope<W>) -> R<Decoded> {
    if s.retained < raw.len() as u64 {
        return Err(Fatal::Input(
            "original encoded bytes absent from common ledger",
        ));
    }
    let h = preflight_png(raw, s)?;
    s.phase = "png_decode";
    let pixels = (h.width * h.height) as u64;
    let native = pixels * h.channels as u64;
    let rgba_bytes = pixels * 4;
    s.reserve(h.scratch_recipe + native + rgba_bytes + 512)?;
    let mut decoded = vec![0; native as usize];
    let mut captured = None;
    let result = (|| {
        use image::ImageDecoder;
        let reader = ChargedCursor {
            raw,
            pos: 0,
            s: &mut *s,
            fatal: &mut captured,
        };
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(h.width as u32);
        limits.max_image_height = Some(h.height as u32);
        limits.max_alloc = Some(h.scratch_recipe);
        let decoder = image::codecs::png::PngDecoder::with_limits(reader, limits)
            .map_err(|e| Fatal::Png(e.to_string()))?;
        if decoder.dimensions() != (h.width as u32, h.height as u32)
            || decoder.total_bytes() != native
        {
            return Err(Fatal::Input("decoder header identity"));
        }
        decoder
            .read_image(&mut decoded)
            .map_err(|e| Fatal::Png(e.to_string()))
    })();
    if let Some(e) = captured {
        return Err(e);
    }
    result?;
    s.tick(1)?;
    let mut rgba = Vec::with_capacity(rgba_bytes as usize);
    for row in decoded.chunks(h.width * h.channels) {
        s.tick(row.len() as u64 + 1)?;
        for c in row.chunks(h.channels) {
            rgba.extend_from_slice(&c[..3]);
            rgba.push(if h.channels == 4 { c[3] } else { 255 });
        }
    }
    drop(decoded);
    s.release(h.scratch_recipe + native)?;
    s.tick(raw.len() as u64)?;
    let source_sha256 = hash(raw);
    s.tick(1)?;
    Ok(Decoded {
        rgba,
        width: h.width,
        height: h.height,
        source_sha256,
        logical_bytes: rgba_bytes + 512,
        header: h,
    })
}
struct Ctx<'a, 'b, W: Work> {
    s: &'a mut Scope<'b, W>,
    fatal: Option<Fatal>,
    nodes: u64,
    depth: u32,
}
impl<W: Work> Ctx<'_, '_, W> {
    fn pay<E: de::Error>(&mut self, n: u64) -> Result<(), E> {
        self.s.tick(n).map_err(|e| {
            self.fatal = Some(e);
            E::custom("shared semantic scope")
        })
    }
    fn node<E: de::Error>(&mut self) -> Result<(), E> {
        self.pay(1)?;
        self.nodes += 1;
        if self.nodes > 2_000_000 {
            return Err(E::custom("2M JSON nodes"));
        }
        Ok(())
    }
}
struct Count<'a, 'b, 'c, W: Work> {
    c: &'a mut Ctx<'b, 'c, W>,
}
impl<'de, W: Work> DeserializeSeed<'de> for Count<'_, '_, '_, W> {
    type Value = ();
    fn deserialize<D: de::Deserializer<'de>>(self, d: D) -> Result<(), D::Error> {
        d.deserialize_any(self)
    }
}
impl<'de, W: Work> Visitor<'de> for Count<'_, '_, '_, W> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("bounded JSON")
    }
    fn visit_unit<E: de::Error>(self) -> Result<(), E> {
        self.c.node()
    }
    fn visit_bool<E: de::Error>(self, _: bool) -> Result<(), E> {
        self.c.node()
    }
    fn visit_i64<E: de::Error>(self, _: i64) -> Result<(), E> {
        self.c.node()
    }
    fn visit_u64<E: de::Error>(self, _: u64) -> Result<(), E> {
        self.c.node()
    }
    fn visit_f64<E: de::Error>(self, _: f64) -> Result<(), E> {
        self.c.node()
    }
    fn visit_str<E: de::Error>(self, v: &str) -> Result<(), E> {
        if v.len() > 1024 * 1024 {
            return Err(E::custom("string1MiB"));
        }
        self.c.pay(v.len() as u64)?;
        self.c.node()
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> Result<(), A::Error> {
        self.c.node()?;
        self.c.depth += 1;
        if self.c.depth > 64 {
            return Err(de::Error::custom("JSON depth64"));
        }
        while a.next_element_seed(Count { c: &mut *self.c })?.is_some() {}
        self.c.depth -= 1;
        Ok(())
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<(), A::Error> {
        self.c.node()?;
        self.c.depth += 1;
        if self.c.depth > 64 {
            return Err(de::Error::custom("JSON depth64"));
        }
        let mut keys = BTreeSet::new();
        while let Some(key) = a.next_key::<String>()? {
            self.c.pay(key.len() as u64 + 1)?;
            self.c.node()?;
            if key.len() > 256 || keys.len() >= 256 || !keys.insert(key) {
                return Err(de::Error::custom("object keys256/duplicate"));
            }
            a.next_value_seed(Count { c: &mut *self.c })?;
        }
        self.c.depth -= 1;
        Ok(())
    }
}
fn number_equal(a: &Number, b: &Number) -> bool {
    if let (Some(x), Some(y)) = (a.as_u64(), b.as_u64()) {
        return x == y;
    }
    if let (Some(x), Some(y)) = (a.as_i64(), b.as_i64()) {
        return x == y;
    }
    let exact = |n: &Number| -> Option<num_rational::BigRational> {
        if let Some(v) = n.as_u64() {
            Some(num_rational::BigRational::from_integer(
                num_bigint::BigInt::from(v),
            ))
        } else if let Some(v) = n.as_i64() {
            Some(num_rational::BigRational::from_integer(
                num_bigint::BigInt::from(v),
            ))
        } else {
            num_rational::BigRational::from_float(n.as_f64()?)
        }
    };
    let af = a.as_f64().unwrap();
    let bf = b.as_f64().unwrap();
    if af == 0. && bf == 0. && af.to_bits() != bf.to_bits() {
        return false;
    }
    exact(a) == exact(b)
}
struct Compare<'a, 'b, 'c, 'd, W: Work> {
    v: &'a Value,
    c: &'b mut Ctx<'c, 'd, W>,
}
impl<'de, W: Work> DeserializeSeed<'de> for Compare<'_, '_, '_, '_, W> {
    type Value = ();
    fn deserialize<D: de::Deserializer<'de>>(self, d: D) -> Result<(), D::Error> {
        d.deserialize_any(self)
    }
}
impl<'de, W: Work> Visitor<'de> for Compare<'_, '_, '_, '_, W> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("all original fields and exact values")
    }
    fn visit_unit<E: de::Error>(self) -> Result<(), E> {
        self.c.node()?;
        if self.v.is_null() {
            Ok(())
        } else {
            Err(E::custom("null changed"))
        }
    }
    fn visit_bool<E: de::Error>(self, v: bool) -> Result<(), E> {
        self.c.node()?;
        if self.v.as_bool() == Some(v) {
            Ok(())
        } else {
            Err(E::custom("bool changed"))
        }
    }
    fn visit_str<E: de::Error>(self, v: &str) -> Result<(), E> {
        self.c.pay(v.len() as u64 + 1)?;
        if self.v.as_str() == Some(v) {
            Ok(())
        } else {
            Err(E::custom("string changed"))
        }
    }
    fn visit_u64<E: de::Error>(self, v: u64) -> Result<(), E> {
        self.c.pay(128)?;
        if self
            .v
            .as_number()
            .is_some_and(|n| number_equal(n, &Number::from(v)))
        {
            Ok(())
        } else {
            Err(E::custom("integer changed"))
        }
    }
    fn visit_i64<E: de::Error>(self, v: i64) -> Result<(), E> {
        self.c.pay(128)?;
        if self
            .v
            .as_number()
            .is_some_and(|n| number_equal(n, &Number::from(v)))
        {
            Ok(())
        } else {
            Err(E::custom("integer changed"))
        }
    }
    fn visit_f64<E: de::Error>(self, v: f64) -> Result<(), E> {
        self.c.pay(128)?;
        if Number::from_f64(v)
            .is_some_and(|b| self.v.as_number().is_some_and(|a| number_equal(a, &b)))
        {
            Ok(())
        } else {
            Err(E::custom("binary64 changed"))
        }
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> Result<(), A::Error> {
        self.c.node()?;
        let expected = self
            .v
            .as_array()
            .ok_or_else(|| de::Error::custom("array type changed"))?;
        for v in expected {
            if a.next_element_seed(Compare { v, c: &mut *self.c })?
                .is_none()
            {
                return Err(de::Error::custom("array missing"));
            }
        }
        if a.next_element::<de::IgnoredAny>()?.is_some() {
            return Err(de::Error::custom("array extra"));
        }
        Ok(())
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<(), A::Error> {
        self.c.node()?;
        let expected = self
            .v
            .as_object()
            .ok_or_else(|| de::Error::custom("object changed"))?;
        let mut keys = BTreeSet::new();
        while let Some(key) = a.next_key::<String>()? {
            self.c.pay(key.len() as u64 + 1)?;
            if key.len() > 256 || keys.len() >= 256 || !keys.insert(key.clone()) {
                return Err(de::Error::custom("object keys duplicate"));
            }
            let v = expected
                .get(&key)
                .ok_or_else(|| de::Error::custom("extra field"))?;
            a.next_value_seed(Compare { v, c: &mut *self.c })?;
        }
        if keys.len() != expected.len() {
            return Err(de::Error::custom("dropped field"));
        }
        Ok(())
    }
}
fn lexical_integers<W: Work>(raw: &[u8], s: &mut Scope<W>) -> R<()> {
    s.tick(raw.len() as u64)?;
    let (mut i, mut string, mut escape) = (0, false, false);
    while i < raw.len() {
        let b = raw[i];
        if string {
            if escape {
                escape = false
            } else if b == b'\\' {
                escape = true
            } else if b == b'"' {
                string = false
            }
            i += 1;
            continue;
        }
        if b == b'"' {
            string = true;
            i += 1;
            continue;
        }
        if b == b'-' || b.is_ascii_digit() {
            let start = i;
            i += 1;
            while i < raw.len() && (raw[i].is_ascii_digit() || b".eE+-".contains(&raw[i])) {
                i += 1
            }
            let t = std::str::from_utf8(&raw[start..i])
                .map_err(|_| Fatal::Input("JSON UTF8 number"))?;
            if !t.contains(['.', 'e', 'E']) {
                let n = t
                    .parse::<i128>()
                    .map_err(|_| Fatal::Input("integer outside exact i64/u64"))?;
                if n < i64::MIN as i128 || n > u64::MAX as i128 {
                    return Err(Fatal::Input("integer outside exact i64/u64"));
                }
            }
        } else {
            i += 1
        }
    }
    s.tick(1)
}
pub struct Canonical {
    pub bytes: Vec<u8>,
    pub raw_sha: String,
    pub canonical_sha: String,
    pub logical_bytes: u64,
    pub(crate) document: Document,
}
struct VecSink<'a, 'b, W: Work> {
    v: Vec<u8>,
    limit: usize,
    s: &'a mut Scope<'b, W>,
    fatal: Option<Fatal>,
}
impl<W: Work> Write for VecSink<'_, '_, W> {
    fn write(&mut self, b: &[u8]) -> io::Result<usize> {
        if let Err(e) = self.s.tick(b.len() as u64 + 1) {
            self.fatal = Some(e);
            return Err(io::Error::other("canonical scope failed"));
        }
        if self
            .v
            .len()
            .checked_add(b.len())
            .is_none_or(|n| n > self.limit)
        {
            return Err(io::Error::other("canonical bounded output"));
        }
        self.v.extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
pub fn canonicalize<W: Work>(raw: &[u8], s: &mut Scope<W>) -> R<Canonical> {
    s.phase = "canonical_parent";
    if raw.is_empty() || raw.len() as u64 > MAX_FILE || s.retained < raw.len() as u64 {
        return Err(Fatal::Input("original parent counted 1..64M"));
    }
    lexical_integers(raw, s)?;
    let scratch = 8 * 1024 * 1024 + raw.len() as u64 * 2;
    s.reserve(scratch)?;
    let mut ctx = Ctx {
        s: &mut *s,
        fatal: None,
        nodes: 0,
        depth: 0,
    };
    let mut de = serde_json::Deserializer::from_slice(raw);
    let count = Count { c: &mut ctx }
        .deserialize(&mut de)
        .and_then(|_| de.end());
    if let Some(e) = ctx.fatal.take() {
        return Err(e);
    }
    count.map_err(|e| Fatal::Json(e.to_string()))?;
    let nodes = ctx.nodes;
    drop(ctx);
    drop(de);
    s.release(scratch)?;
    let working = nodes
        .checked_mul(256)
        .and_then(|n| n.checked_add(raw.len() as u64 * 2 + 8 * 1024 * 1024))
        .ok_or(Fatal::Resource("canonical recipe overflow"))?;
    let cap = (raw
        .len()
        .checked_mul(2)
        .and_then(|n| n.checked_add(4096))
        .ok_or(Fatal::Resource("canonical capacity overflow"))?)
    .min(MAX_FILE as usize);
    s.reserve(working + cap as u64)?;
    let value: Value = serde_json::from_slice(raw).map_err(|e| Fatal::Json(e.to_string()))?;
    s.tick(nodes + raw.len() as u64)?;
    let document = Document::deserialize(&value).map_err(|e| Fatal::Json(e.to_string()))?;
    s.tick(cap as u64)?;
    let mut sink = VecSink {
        v: Vec::with_capacity(cap),
        limit: cap,
        s: &mut *s,
        fatal: None,
    };
    let ser = serde_json::to_writer(&mut sink, &document);
    if let Some(e) = sink.fatal.take() {
        return Err(e);
    }
    ser.map_err(|e| Fatal::Json(e.to_string()))?;
    let bytes = sink.v;
    s.tick(1)?;
    let mut ctx = Ctx {
        s: &mut *s,
        fatal: None,
        nodes: 0,
        depth: 0,
    };
    let mut de = serde_json::Deserializer::from_slice(&bytes);
    let compare = Compare {
        v: &value,
        c: &mut ctx,
    }
    .deserialize(&mut de)
    .and_then(|_| de.end());
    if let Some(e) = ctx.fatal.take() {
        return Err(e);
    }
    compare.map_err(|e| Fatal::Json(e.to_string()))?;
    drop(ctx);
    drop(de);
    drop(value);
    // raw Value/semantic scratch dropped; Document+canonical buffer remain conservatively charged.
    let live = nodes * 128 + raw.len() as u64;
    s.release(working - live)?;
    s.tick(raw.len() as u64 + bytes.len() as u64)?;
    let raw_sha = hash(raw);
    let canonical_sha = hash(&bytes);
    s.tick(1)?;
    Ok(Canonical {
        bytes,
        raw_sha,
        canonical_sha,
        logical_bytes: live + cap as u64,
        document,
    })
}
pub struct Evidence<'a, 'b, W: Work> {
    writer: BufWriter<File>,
    s: &'a mut Scope<'b, W>,
    limit: u64,
    bytes: u64,
    sha: Sha256,
    fatal: Option<Fatal>,
}
impl<W: Work> Write for Evidence<'_, '_, W> {
    fn write(&mut self, b: &[u8]) -> io::Result<usize> {
        if self.fatal.is_some() {
            return Err(io::Error::other("sticky evidence failure"));
        }
        let result = (|| {
            self.s.tick(b.len() as u64 + 1)?;
            let n = self
                .bytes
                .checked_add(b.len() as u64)
                .ok_or(Fatal::Resource("artifact overflow"))?;
            if n > self.limit {
                return Err(Fatal::Resource("artifact byte cap"));
            }
            self.writer.write_all(b).map_err(Fatal::Io)?;
            self.sha.update(b);
            self.bytes = n;
            Ok(b.len())
        })();
        match result {
            Ok(n) => Ok(n),
            Err(e) => {
                self.fatal = Some(e);
                Err(io::Error::other("shared evidence writer refused"))
            }
        }
    }
    fn flush(&mut self) -> io::Result<()> {
        if self.fatal.is_some() {
            return Err(io::Error::other("sticky evidence failure"));
        }
        match self.writer.flush() {
            Ok(()) => Ok(()),
            Err(e) => {
                self.fatal = Some(Fatal::Io(e));
                Err(io::Error::other("evidence flush failed"))
            }
        }
    }
}
impl<W: Work> fmt::Write for Evidence<'_, '_, W> {
    fn write_str(&mut self, b: &str) -> fmt::Result {
        self.write_all(b.as_bytes()).map_err(|_| fmt::Error)
    }
}
impl<W: Work> Evidence<'_, '_, W> {
    pub fn json<T: Serialize>(&mut self, v: &T) -> R<()> {
        if let Some(e) = &self.fatal {
            return Err(repeat_fatal(e));
        }
        serde_json::to_writer(&mut *self, v).map_err(|e| {
            let failure = self.fatal.get_or_insert_with(|| Fatal::Json(e.to_string()));
            repeat_fatal(failure)
        })
    }
    pub fn debug<T: fmt::Debug>(&mut self, v: &T) -> R<()> {
        if let Some(e) = &self.fatal {
            return Err(repeat_fatal(e));
        }
        fmt::write(self, format_args!("{v:#?}")).map_err(|_| {
            let failure = self
                .fatal
                .get_or_insert(Fatal::Input("debug serialization failed"));
            repeat_fatal(failure)
        })
    }
}
pub struct Artifact {
    pub bytes: u64,
    pub sha256: String,
    pub partial_cleanup_failed: bool,
    pub source_approved: bool,
    pub quality_accepted: bool,
}
pub fn write_evidence<W: Work>(
    part: &Path,
    end: &Path,
    s: &mut Scope<W>,
    limit: u64,
    f: impl FnOnce(&mut Evidence<W>) -> R<()>,
) -> R<Artifact> {
    s.phase = "evidence";
    s.tick(1)?;
    if part == end || end.exists() || limit == 0 || limit > CAP {
        return Err(Fatal::Input("distinct new artifact paths/finite cap"));
    }
    s.reserve(8192 + 4096)?;
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(part)
        .map_err(Fatal::Io)?;
    let mut e = Evidence {
        writer: BufWriter::with_capacity(8192, file),
        s: &mut *s,
        limit,
        bytes: 0,
        sha: Sha256::new(),
        fatal: None,
    };
    let r = f(&mut e);
    if let Some(err) = e.fatal.take() {
        return Err(err);
    }
    r?;
    e.writer.flush().map_err(Fatal::Io)?;
    e.writer.get_ref().sync_all().map_err(Fatal::Io)?;
    e.s.tick(1)?;
    let bytes = e.bytes;
    let sha256 = format!("{:x}", e.sha.clone().finalize());
    drop(e);
    // BufWriter/File are closed; only the bounded artifact receipt remains live.
    s.release(8192)?;
    // The only published name is created atomically, without overwriting any existing file.
    s.tick(1)?;
    fs::hard_link(part, end).map_err(Fatal::Io)?;
    let partial_cleanup_failed = fs::remove_file(part).is_err();
    Ok(Artifact {
        bytes,
        sha256,
        partial_cleanup_failed,
        source_approved: false,
        quality_accepted: false,
    })
}
pub fn write_json<W: Work, T: Serialize>(
    part: &Path,
    end: &Path,
    v: &T,
    s: &mut Scope<W>,
) -> R<()> {
    write_evidence(part, end, s, CAP, |e| e.json(v)).map(|_| ())
}
#[cfg(test)]
#[path = "measured_pipeline_io_tests.rs"]
mod tests;

// 同原Scope的Codec暂态租约；metadata在关闭默认功能时仍保持有界。
#[path="source6_codec_owner.rs"] mod source6_codec_owner;
pub(crate) use source6_codec_owner::{OwnerKind,OwnerLease};
use source6_codec_owner::next_owner_scope_id;
#[path="png_text_metadata.rs"] mod png_text_metadata;
