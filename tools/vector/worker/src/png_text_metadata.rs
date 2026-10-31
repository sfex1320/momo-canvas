//! 原encoded保持不变的PNG文本预检；只接受三种标准文本，先有界验证再允许image读取。
use super::*;
use flate2::{Decompress, FlushDecompress, Status};
pub(super) const TEXT_LIMIT: u64 = 2 * 1024 * 1024;
const TEXT_CHUNKS: usize = 128;
pub(super) const INFLATE_SCRATCH: u64 = 256 * 1024;
pub(super) fn check_lender<W: Work>(s: &mut Scope<W>, lease: &OwnerLease) -> R<()> {
    s.check_owner(lease)?;
    if lease.kind != OwnerKind::Codec || lease.bytes < INFLATE_SCRATCH {
        s.failed = true;
        return Err(Fatal::Input(
            "PNG text requires same-scope live Codec scratch owner >=256KiB",
        ));
    }
    Ok(())
}

#[derive(Default)]
pub(super) struct TextState {
    count: usize,
    decoded: u64,
    encoded: u64,
}
#[derive(Default)]
struct Utf8 {
    left: u8,
    lo: u8,
    hi: u8,
}
impl Utf8 {
    fn bytes(&mut self, b: &[u8]) -> R<()> {
        for &b in b {
            if b == 0 {
                return Err(Fatal::Input("PNG text NUL"));
            }
            if self.left != 0 {
                if b < self.lo || b > self.hi {
                    return Err(Fatal::Input("PNG iTXt UTF8"));
                }
                self.left -= 1;
                self.lo = 0x80;
                self.hi = 0xbf;
            } else {
                let (l, lo, hi) = match b {
                    0..=0x7f => continue,
                    0xc2..=0xdf => (1, 0x80, 0xbf),
                    0xe0 => (2, 0xa0, 0xbf),
                    0xe1..=0xec | 0xee..=0xef => (2, 0x80, 0xbf),
                    0xed => (2, 0x80, 0x9f),
                    0xf0 => (3, 0x90, 0xbf),
                    0xf1..=0xf3 => (3, 0x80, 0xbf),
                    0xf4 => (3, 0x80, 0x8f),
                    _ => return Err(Fatal::Input("PNG iTXt UTF8")),
                };
                self.left = l;
                self.lo = lo;
                self.hi = hi;
            }
        }
        Ok(())
    }
    fn finish(&self) -> R<()> {
        if self.left != 0 {
            Err(Fatal::Input("PNG iTXt truncated UTF8"))
        } else {
            Ok(())
        }
    }
}
fn split(b: &[u8]) -> R<(&[u8], &[u8])> {
    let n = b
        .iter()
        .position(|&x| x == 0)
        .ok_or(Fatal::Input("PNG text separator"))?;
    Ok((&b[..n], &b[n + 1..]))
}
fn keyword(k: &[u8]) -> R<()> {
    if k.is_empty()
        || k.len() > 79
        || k[0] == 32
        || k[k.len() - 1] == 32
        || k.windows(2).any(|p| p == [32, 32])
        || k.iter()
            .any(|&b| !((32..=126).contains(&b) || (161..=255).contains(&b)))
    {
        Err(Fatal::Input("PNG text keyword"))
    } else {
        Ok(())
    }
}
fn plain<W: Work>(data: &[u8], utf8: bool, left: u64, s: &mut Scope<W>) -> R<u64> {
    s.tick(data.len() as u64 + 1)?;
    if data.len() as u64 > left {
        return Err(Fatal::Input("PNG aggregate text exceeds2MiB"));
    }
    if utf8 {
        let mut u = Utf8::default();
        u.bytes(data)?;
        u.finish()?;
    } else if data.contains(&0) {
        return Err(Fatal::Input("PNG text NUL"));
    }
    Ok(data.len() as u64)
}
fn inflate<W: Work>(
    data: &[u8],
    utf8: bool,
    left: u64,
    s: &mut Scope<W>,
    lender: Option<&OwnerLease>,
) -> R<u64> {
    let owned = if let Some(lease) = lender {
        check_lender(s, lease)?;
        s.tick(1)?;
        None
    } else {
        Some(s.reserve_owner(OwnerKind::Codec, INFLATE_SCRATCH)?)
    };
    let result = (|| {
        let mut z = Decompress::new(true);
        let mut out = [0u8; 8192];
        let mut u = Utf8::default();
        let mut pos = 0usize;
        let mut total = 0u64;
        loop {
            let end = pos.saturating_add(8192).min(data.len());
            s.tick((end - pos) as u64 + out.len() as u64 + 1)?;
            let (i, o) = (z.total_in(), z.total_out());
            let st = z
                .decompress(
                    &data[pos..end],
                    &mut out,
                    if pos == data.len() {
                        FlushDecompress::Finish
                    } else {
                        FlushDecompress::None
                    },
                )
                .map_err(|_| Fatal::Input("PNG invalid zlib text"))?;
            let consumed = (z.total_in() - i) as usize;
            let made = (z.total_out() - o) as usize;
            pos = pos
                .checked_add(consumed)
                .ok_or(Fatal::Resource("PNG text input overflow"))?;
            total = total
                .checked_add(made as u64)
                .ok_or(Fatal::Resource("PNG text output overflow"))?;
            if total > left {
                return Err(Fatal::Input("PNG aggregate text exceeds2MiB"));
            }
            if utf8 {
                u.bytes(&out[..made])?;
            } else if out[..made].contains(&0) {
                return Err(Fatal::Input("PNG text NUL"));
            }
            if st == Status::StreamEnd {
                if pos != data.len() {
                    return Err(Fatal::Input("PNG zlib trailing or concatenated text"));
                }
                if utf8 {
                    u.finish()?;
                }
                break;
            }
            if consumed == 0 && made == 0 {
                return Err(Fatal::Input("PNG truncated/stalled zlib text"));
            }
        }
        drop(z);
        Ok(total)
    })(); // inflate state与8192栈缓冲先真实离开作用域，再归还同owner账。
    let freed = if let Some(lease) = owned {
        s.release_owner(lease)
    } else {
        Ok(())
    };
    match result {
        Err(first) => {
            let _ = freed;
            Err(first)
        }
        Ok(n) => {
            freed?;
            s.tick(1)?;
            Ok(n)
        }
    }
}
impl TextState {
    pub(super) fn inspect<W: Work>(
        &mut self,
        kind: &[u8],
        data: &[u8],
        s: &mut Scope<W>,
        lender: Option<&OwnerLease>,
    ) -> R<()> {
        s.tick(data.len() as u64 + 1)?;
        if self.count >= TEXT_CHUNKS {
            return Err(Fatal::Input("PNG text chunk count exceeds128"));
        }
        let (k, rest) = split(data)?;
        keyword(k)?;
        let mut fields = k.len() as u64;
        let (body, compressed, utf8) = match kind {
            b"tEXt" => (rest, false, false),
            b"zTXt" => {
                if rest.first() != Some(&0) {
                    return Err(Fatal::Input("PNG zTXt method0"));
                }
                (&rest[1..], true, false)
            }
            b"iTXt" => {
                if rest.len() < 2 || rest[0] > 1 || rest[1] != 0 {
                    return Err(Fatal::Input("PNG iTXt compression flag/method"));
                }
                let (lang, rest2) = split(&rest[2..])?;
                if lang
                    .iter()
                    .any(|b| !b.is_ascii_alphanumeric() && *b != b'-')
                {
                    return Err(Fatal::Input("PNG iTXt language tag"));
                }
                let (trans, body) = split(rest2)?;
                std::str::from_utf8(trans).map_err(|_| Fatal::Input("PNG iTXt translated UTF8"))?;
                fields = fields
                    .checked_add((lang.len() + trans.len()) as u64)
                    .ok_or(Fatal::Resource("PNG text fields overflow"))?;
                (body, rest[0] == 1, true)
            }
            _ => return Err(Fatal::Unsupported("only PNG text metadata")),
        };
        let left = TEXT_LIMIT
            .checked_sub(self.decoded)
            .and_then(|n| n.checked_sub(fields))
            .ok_or(Fatal::Input("PNG aggregate text exceeds2MiB"))?;
        let size = if compressed {
            inflate(body, utf8, left, s, lender)?
        } else {
            plain(body, utf8, left, s)?
        };
        self.decoded += fields + size;
        self.encoded = self
            .encoded
            .checked_add(data.len() as u64)
            .ok_or(Fatal::Resource("PNG encoded text overflow"))?;
        self.count += 1;
        s.tick(1)
    }
    pub(super) fn recipe(&self) -> R<u64> {
        if self.count == 0 {
            return Ok(0);
        } // 无文本PNG的旧费用/配方字节不变。
        self.decoded
            .checked_mul(12)
            .and_then(|n| n.checked_add(self.encoded * 4))
            .and_then(|n| n.checked_add(self.count as u64 * 2048 + INFLATE_SCRATCH))
            .ok_or(Fatal::Resource("PNG text decoder recipe overflow"))
    }
}
