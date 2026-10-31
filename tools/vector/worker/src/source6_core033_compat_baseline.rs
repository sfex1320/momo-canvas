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
pub fn preflight_png<W: Work>(raw: &[u8], s: &mut Scope<W>) -> R<PngHeader> {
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
        verify_png_crc(
            &raw[at + 4..end - 4],
            u32::from_be_bytes(raw[end - 4..end].try_into().unwrap()),
            s,
        )?;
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
