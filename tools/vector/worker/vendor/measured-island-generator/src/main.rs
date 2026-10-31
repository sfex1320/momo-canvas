//! 研究文件宿主；正式worker直接调用generate，不运行此CLI。
use native_bright_island_band_generator::{Options, generate};
use ridge::gaussian::{Budget, Work};
use std::{
    fmt::{self, Write as FmtWrite},
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::Path,
};
struct Bounded<'a> {
    s: String,
    w: &'a mut Budget,
}
impl fmt::Write for Bounded<'_> {
    fn write_str(&mut self, s: &str) -> fmt::Result {
        self.w.charge(s.len() as u64 + 1).map_err(|_| fmt::Error)?;
        if self
            .s
            .len()
            .checked_add(s.len())
            .is_none_or(|n| n > 64_000_000)
        {
            return Err(fmt::Error);
        }
        self.s.push_str(s);
        Ok(())
    }
}
fn read(
    path: &Path,
    limit: usize,
    exact: Option<usize>,
    w: &mut Budget,
) -> Result<Vec<u8>, String> {
    let m = fs::metadata(path).map_err(|e| e.to_string())?;
    if !m.is_file() || m.len() > limit as u64 || exact.is_some_and(|n| m.len() != n as u64) {
        return Err("input byte header".into());
    }
    w.charge(m.len() + 1).map_err(|e| format!("{e:?}"))?;
    let mut v = Vec::new();
    fs::File::open(path)
        .map_err(|e| e.to_string())?
        .take(limit as u64 + 1)
        .read_to_end(&mut v)
        .map_err(|e| e.to_string())?;
    if v.len() > limit || exact.is_some_and(|n| v.len() != n) {
        return Err("input changed/size".into());
    }
    Ok(v)
}
fn run() -> Result<(), String> {
    let a: Vec<_> = std::env::args_os().collect();
    if a.len() != 6 {
        return Err(
            "usage: GENERATOR WIDTH HEIGHT RAW_RGBA.bin ORIGINAL_PARENT.json OUT.txt".into(),
        );
    }
    let width: usize = a[1].to_str().ok_or("width")?.parse().map_err(|_| "width")?;
    let height: usize = a[2]
        .to_str()
        .ok_or("height")?
        .parse()
        .map_err(|_| "height")?;
    let n = width.checked_mul(height).ok_or("dimensions")?;
    if width == 0 || height == 0 || width > 16384 || height > 16384 || n > 8_000_000 {
        return Err("16k/8MP".into());
    }
    let mut w = Budget::new(64_000_000, None).map_err(|e| format!("{e:?}"))?;
    let rgba = read(Path::new(&a[3]), 32_000_000, Some(n * 4), &mut w)?;
    let parent = read(Path::new(&a[4]), 64_000_000, None, &mut w)?;
    let out = generate(
        &rgba,
        width,
        height,
        &parent,
        &Options {
            protected: &[],
            protect_details: true,
        },
        &mut w,
    )
    .map_err(|e| format!("{e:?}"))?;
    let mut f = Bounded {
        s: String::new(),
        w: &mut w,
    };
    write!(
        &mut f,
        "RESEARCH_CONDITIONAL_UNTRUSTED_RUST_DEBUG_V1\n{out:#?}\n"
    )
    .map_err(|_| "output64MB/work refused")?;
    let text = f.s;
    w.charge(1).map_err(|e| format!("{e:?}"))?;
    let path = Path::new(&a[5]);
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    if let Err(e) = file
        .write_all(text.as_bytes())
        .and_then(|_| file.sync_all())
    {
        drop(file);
        let _ = fs::remove_file(path);
        return Err(e.to_string());
    }
    println!(
        "conditionalProposals={} unknownComponents={} sourceApproved=false qualityAccepted=false work={}",
        out.proposals.len(),
        out.unknown.len(),
        w.used()
    );
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        eprintln!("REFUSED {e}");
        std::process::exit(2)
    }
}
