//! 材质域只由标签支持/窗口位置选择；RGB只在域确定后完整读取。
use super::*;
use std::collections::BTreeMap;
const MAX_VISITS: usize = 256_000_000;
struct Work(usize);
impl Work {
    fn charge(&mut self, n: usize) -> Result<(), String> {
        self.0 = self.0.checked_add(n).ok_or("局部材质扫描计数溢出")?;
        if self.0 > MAX_VISITS {
            return Err("局部材质累计256M扫描预算耗尽，拒绝完整可选路线".into());
        }
        if self.0 % 4096 < n {
            crate::optional_budget::check()?;
        }
        Ok(())
    }
}
#[derive(Clone, Copy)]
struct Center {
    x: u16,
    y: u16,
}
pub(super) struct Context {
    pub calibrations: Vec<Calibration>,
    pub patch_calibrations: Vec<Option<[usize; 2]>>,
}
fn range(index: &[Center], d: [usize; 4]) -> std::ops::Range<usize> {
    index.partition_point(|p| usize::from(p.y) <= d[1])
        ..index.partition_point(|p| usize::from(p.y) < d[1] + d[3] - 1)
}
fn inside(p: Center, d: [usize; 4]) -> bool {
    usize::from(p.x) > d[0] && usize::from(p.x) + 1 < d[0] + d[2]
}
fn count_domain(
    index: &[Vec<Center>],
    d: [usize; 4],
    work: &mut Work,
) -> Result<[usize; 16], String> {
    let mut counts = [0; 16];
    for (ink, centers) in index.iter().enumerate() {
        for p in &centers[range(centers, d)] {
            work.charge(1)?;
            if inside(*p, d) {
                counts[ink] += 1;
            }
        }
    }
    Ok(counts)
}
fn selected_domain(
    corner: [usize; 2],
    pair: [u16; 2],
    w: usize,
    h: usize,
    index: &[Vec<Center>],
    cache: &mut BTreeMap<[usize; 4], [usize; 16]>,
    work: &mut Work,
) -> Result<Option<[usize; 4]>, String> {
    for size in [8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384] {
        let x = corner[0] / size * size;
        let y = corner[1] / size * size;
        let d = [x, y, size.min(w - x), size.min(h - y)];
        if corner[0] - 2 < x
            || corner[1] - 2 < y
            || corner[0] + 2 >= x + d[2]
            || corner[1] + 2 >= y + d[3]
        {
            continue;
        }
        let counts = if let Some(v) = cache.get(&d) {
            *v
        } else {
            let counts = count_domain(index, d, work)?;
            cache.insert(d, counts);
            counts
        };
        if pair.iter().all(|i| counts[usize::from(*i)] > 0) {
            return Ok(Some(d));
        }
    }
    Ok(None)
}
fn scan_domain(
    image: &Rgba,
    ink: u16,
    d: [usize; 4],
    index: &[Center],
    work: &mut Work,
) -> Result<Calibration, String> {
    let mut cal = Calibration {
        ink,
        domain: Some(d),
        witnesses: vec![],
        sample_count: 0,
        scan_sha256: String::new(),
        lo: [1.; 3],
        hi: [0.; 3],
    };
    let mut hash = Sha256::new();
    hash.update(b"dyadic-local-pure3x3-v2");
    for n in d {
        number(&mut hash, n);
    }
    hash.update(ink.to_le_bytes());
    for p in &index[range(index, d)] {
        work.charge(1)?;
        if !inside(*p, d) {
            continue;
        }
        let (x, y) = (usize::from(p.x), usize::from(p.y));
        work.charge(9)?;
        let pixels: [[u8; 4]; 9] =
            std::array::from_fn(|i| rgba(image, x + i % 3 - 1, y + i / 3 - 1));
        let witness = CalibrationWitness {
            center: [x, y],
            rgba: pixels,
        };
        if cal.witnesses.is_empty() {
            cal.witnesses = vec![witness.clone(); 6];
        }
        cal.sample_count += 1;
        number(&mut hash, x);
        number(&mut hash, y);
        for p in pixels {
            hash.update(p);
        }
        for j in 0..3 {
            let value = f64::from(pixels[4][j]) / 255.;
            if value < cal.lo[j] {
                cal.lo[j] = value;
                cal.witnesses[2 * j] = witness.clone();
            }
            if value > cal.hi[j] {
                cal.hi[j] = value;
                cal.witnesses[2 * j + 1] = witness.clone();
            }
        }
    }
    if cal.sample_count == 0 {
        return Err("局部域标签支持与完整扫描不一致".into());
    }
    cal.scan_sha256 = format!("{:x}", hash.finalize());
    Ok(cal)
}
pub(super) fn contexts(
    image: &Rgba,
    c: &[u16],
    corners: &[([usize; 2], [u16; 2])],
    inks: usize,
    version: u8,
) -> Result<Context, String> {
    if version == 1 {
        let calibrations = calibrate(
            image,
            c,
            &corners.iter().map(|p| p.0).collect::<Vec<_>>(),
            inks,
        );
        let patch_calibrations = corners
            .iter()
            .map(|(_, pair)| {
                Some([
                    calibrations.iter().position(|c| c.ink == pair[0])?,
                    calibrations.iter().position(|c| c.ink == pair[1])?,
                ])
            })
            .collect();
        return Ok(Context {
            calibrations,
            patch_calibrations,
        });
    }
    let (w, h) = (image.width, image.height);
    crate::optional_budget::check()?;
    if version != 2
        || w < 5
        || h < 5
        || w > 16384
        || h > 16384
        || w.checked_mul(h).is_none_or(|n| n > 8_000_000)
        || c.len() != w * h
        || image.data.len() != w * h * 4
        || !(2..=16).contains(&inks)
        || corners.len() > 512
        || c.iter().any(|i| usize::from(*i) >= inks)
        || corners.iter().any(|(p, pair)| {
            p[0] < 2
                || p[1] < 2
                || p[0].checked_add(2).is_none_or(|x| x >= w)
                || p[1].checked_add(2).is_none_or(|y| y >= h)
                || pair[0] == pair[1]
                || pair.iter().any(|i| usize::from(*i) >= inks)
        })
    {
        return Err("局部材质输入预算/索引不合法".into());
    }
    let mut work = Work(0);
    work.charge(2 * w * h)?;
    let mut forbidden = vec![false; w * h];
    for (p, _) in corners {
        for y in p[1].saturating_sub(3)..=(p[1] + 3).min(h - 1) {
            for x in p[0].saturating_sub(3)..=(p[0] + 3).min(w - 1) {
                work.charge(1)?;
                forbidden[y * w + x] = true;
            }
        }
    }
    let mut index = vec![vec![]; inks];
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            work.charge(1)?;
            if forbidden[y * w + x] {
                continue;
            }
            let ink = c[y * w + x];
            let mut pure = true;
            for i in 0..9 {
                work.charge(1)?;
                if c[(y + i / 3 - 1) * w + x + i % 3 - 1] != ink {
                    pure = false;
                    break;
                }
            }
            if pure {
                index[usize::from(ink)].push(Center {
                    x: x as u16,
                    y: y as u16,
                });
            }
        }
    }
    let mut counts = BTreeMap::new();
    let mut selected = Vec::with_capacity(corners.len());
    for (p, pair) in corners {
        selected.push(selected_domain(
            *p,
            *pair,
            w,
            h,
            &index,
            &mut counts,
            &mut work,
        )?);
    }
    // 所有域先由标签唯一选定，然后才读取RGB。RGB从未决定大小或重试。
    let mut calibrations = vec![];
    let mut cache = BTreeMap::<([usize; 4], u16), usize>::new();
    let mut patch_calibrations = vec![];
    for ((_, pair), domain) in corners.iter().zip(selected) {
        let Some(domain) = domain else {
            patch_calibrations.push(None);
            continue;
        };
        let mut refs = [0; 2];
        for j in 0..2 {
            let key = (domain, pair[j]);
            refs[j] = if let Some(id) = cache.get(&key) {
                *id
            } else {
                if calibrations.len() >= 1024 {
                    return Err("局部材质校准超过1024预算".into());
                }
                let cal = scan_domain(
                    image,
                    pair[j],
                    domain,
                    &index[usize::from(pair[j])],
                    &mut work,
                )?;
                let id = calibrations.len();
                calibrations.push(cal);
                cache.insert(key, id);
                id
            };
        }
        patch_calibrations.push(Some(refs));
    }
    crate::optional_budget::check()?;
    Ok(Context {
        calibrations,
        patch_calibrations,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cumulative_visits_exhaustion_and_overflow_are_errors() {
        let mut work = Work(MAX_VISITS);
        assert!(work.charge(1).is_err());
        let mut work = Work(usize::MAX);
        assert!(work.charge(1).is_err());
    }
}
