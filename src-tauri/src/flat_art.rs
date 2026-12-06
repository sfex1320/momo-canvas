//! 平面拆件预处理：按颜色统计聚类，不生成纹理，不移动透明边界或像素位置。
use image::RgbaImage;
use std::collections::BTreeMap;

/// Few-color artwork: sample locally flat interiors. Antialias tones at stroke edges
/// should resolve to the nearest solid ink rather than becoming extra editable layers.
pub fn simple_colors(source: &RgbaImage) -> RgbaImage {
    let (w, h) = source.dimensions();
    let mut bins = BTreeMap::<u16, ([u64; 3], u64)>::new();
    let distance = |a: &[u8; 3], b: &[u8; 3]| -> i32 {
        (0..3).map(|i| (a[i] as i32 - b[i] as i32).pow(2)).sum()
    };
    for (x, y, p) in source.enumerate_pixels() {
        if p[3] < 230 { continue; }
        let rgb = [p[0], p[1], p[2]];
        let neighbors = [(x.saturating_sub(1), y), ((x+1).min(w-1), y),
                         (x, y.saturating_sub(1)), (x, (y+1).min(h-1))];
        if neighbors.iter().any(|&(nx, ny)| {
            let q = source.get_pixel(nx, ny);
            q[3] < 230 || distance(&rgb, &[q[0], q[1], q[2]]) > 64
        }) { continue; }
        let key = (u16::from(p[0] >> 3) << 10) | (u16::from(p[1] >> 3) << 5) | u16::from(p[2] >> 3);
        let (sum, count) = bins.entry(key).or_default();
        for i in 0..3 { sum[i] += u64::from(p[i]); }
        *count += 1;
    }
    let mut tones: Vec<_> = bins.into_values().collect();
    tones.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
    let threshold = (u64::from(w) * u64::from(h) / 40_000).max(2);
    let mut palette: Vec<[u8; 3]> = Vec::new();
    for (sum, n) in tones {
        if n < threshold { break; }
        let mut color = sum.map(|v| ((v+n/2)/n) as u8);
        if *color.iter().max().unwrap() <= 5 { color = [0;3]; }
        if *color.iter().min().unwrap() >= 250 { color = [255;3]; }
        let separation = if n < (u64::from(w)*u64::from(h)/4000).max(2) { 96 } else { 46 };
        if palette.iter().all(|c| distance(c, &color) >= separation*separation) { palette.push(color); }
        if palette.len() == 12 { break; }
    }
    if palette.len() < 2 {
        // One-color silhouettes can include fine strokes without any solid interiors.
        return clean_colors(source, 2);
    }
    let mut out = source.clone();
    for p in out.pixels_mut() {
        if p[3] < 16 { continue; }
        let rgb = [p[0], p[1], p[2]];
        let best = palette.iter().min_by_key(|c| distance(c, &rgb)).unwrap();
        p.0[..3].copy_from_slice(best);
    }
    out
}

/// VTracer can average the fill of small boundary clusters even after quantization.
pub fn simple_palette(image: &RgbaImage) -> Vec<[u8;3]> {
    let mut colors = std::collections::BTreeSet::new();
    for p in image.pixels().filter(|p| p[3] >= 16) { colors.insert([p[0],p[1],p[2]]); }
    colors.into_iter().collect()
}

/// Explicit transparency key also covers holes between the scanlines sampled by VTracer.
pub fn key_simple_alpha(source: &mut RgbaImage, palette: &mut Vec<[u8;3]>) -> Option<[u8;3]> {
    if !source.pixels().any(|p| p[3] < 128) { return None; }
    let mut candidates = Vec::new();
    for r in [0,85,170,255] {
        for g in [0,85,170,255] {
            for b in [0,85,170,255] { candidates.push([r,g,b]); }
        }
    }
    let key = candidates.into_iter().max_by_key(|c| {
        palette.iter().map(|p| (0..3).map(|i| (p[i] as i32-c[i] as i32).pow(2)).sum::<i32>()).min().unwrap_or(0)
    })?;
    for p in source.pixels_mut() {
        if p[3] < 128 { p.0[..3].copy_from_slice(&key); }
        p[3]=255;
    }
    palette.push(key);
    Some(key)
}

pub fn align_simple_fills(svg: &str, palette: &[[u8;3]], transparent: Option<[u8;3]>) -> String {
    // VTracer emits one self-closing path per line with an explicit six-digit fill.
    let mut output = String::with_capacity(svg.len());
    for line in svg.split_inclusive('\n') {
        let marker = r##"fill="#"##;
        let Some(start) = line.find(marker).map(|i|i+marker.len()) else { output.push_str(line); continue; };
        let Some(rgb) = line.get(start..start+6).and_then(|hex|u32::from_str_radix(hex,16).ok()) else { output.push_str(line); continue; };
        let color = [(rgb >> 16) as u8,(rgb >> 8) as u8,rgb as u8];
        let best = palette.iter().min_by_key(|p| (0..3).map(|i|(p[i] as i32-color[i] as i32).pow(2)).sum::<i32>());
        let Some(best) = best else { output.push_str(line); continue; };
        if Some(*best) == transparent { continue; }
        use std::fmt::Write;
        output.push_str(&line[..start]);
        let _ = write!(output,"{:02X}{:02X}{:02X}",best[0],best[1],best[2]);
        output.push_str(&line[start+6..]);
    }
    output
}

/// 加权色彩聚类。颜色数量由用户决定；完全透明像素不参与，半透明像素保留原 alpha。
pub fn clean_colors(source: &RgbaImage, count: usize) -> RgbaImage {
    let mut bins: BTreeMap<u16, ([u64; 3], u64)> = BTreeMap::new();
    for p in source.pixels() {
        if p[3] < 16 {
            continue;
        }
        let key = ((p[0] as u16 >> 3) << 10) | ((p[1] as u16 >> 3) << 5) | (p[2] as u16 >> 3);
        let e = bins.entry(key).or_default();
        for i in 0..3 {
            e.0[i] += p[i] as u64;
        }
        e.1 += 1;
    }
    let samples: Vec<([f64; 3], u64)> = bins
        .values()
        .map(|(sum, n)| {
            (
                [
                    sum[0] as f64 / *n as f64,
                    sum[1] as f64 / *n as f64,
                    sum[2] as f64 / *n as f64,
                ],
                *n,
            )
        })
        .collect();
    if samples.is_empty() {
        return source.clone();
    }
    let dist = |a: &[f64; 3], b: &[f64; 3]| (0..3).map(|i| (a[i] - b[i]).powi(2)).sum::<f64>();
    let mut centers = vec![samples.iter().max_by_key(|s| s.1).unwrap().0];
    while centers.len() < count.clamp(2, 64).min(samples.len()) {
        let best = samples
            .iter()
            .max_by(|a, b| {
                let score = |s: &([f64; 3], u64)| {
                    centers
                        .iter()
                        .map(|c| dist(&s.0, c))
                        .fold(f64::INFINITY, f64::min)
                        * (s.1 as f64).sqrt()
                };
                score(a).total_cmp(&score(b))
            })
            .unwrap()
            .0;
        if centers.iter().any(|c| dist(c, &best) < 1.) {
            break;
        }
        centers.push(best);
    }
    for _ in 0..8 {
        let mut sums = vec![([0.; 3], 0u64); centers.len()];
        for (c, n) in &samples {
            let i = centers
                .iter()
                .enumerate()
                .min_by(|a, b| dist(c, a.1).total_cmp(&dist(c, b.1)))
                .unwrap()
                .0;
            for k in 0..3 {
                sums[i].0[k] += c[k] * *n as f64;
            }
            sums[i].1 += n;
        }
        for (i, (sum, n)) in sums.iter().enumerate() {
            if *n > 0 {
                for k in 0..3 {
                    centers[i][k] = sum[k] / *n as f64;
                }
            }
        }
    }
    // 32768 桶查表避免大图逐像素搜索色盘；同一桶统一颜色，消除压缩造成的微小色阶。
    let lookup: BTreeMap<u16, [u8; 3]> = bins
        .iter()
        .map(|(key, (sum, n))| {
            let c = [
                sum[0] as f64 / *n as f64,
                sum[1] as f64 / *n as f64,
                sum[2] as f64 / *n as f64,
            ];
            let nearest = centers
                .iter()
                .min_by(|a, b| dist(&c, a).total_cmp(&dist(&c, b)))
                .unwrap();
            (
                *key,
                [
                    nearest[0].round() as u8,
                    nearest[1].round() as u8,
                    nearest[2].round() as u8,
                ],
            )
        })
        .collect();
    let mut out = source.clone();
    for p in out.pixels_mut() {
        if p[3] < 16 {
            continue;
        }
        let key = ((p[0] as u16 >> 3) << 10) | ((p[1] as u16 >> 3) << 5) | (p[2] as u16 >> 3);
        if let Some(c) = lookup.get(&key) {
            for i in 0..3 {
                p[i] = c[i];
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_alpha_and_thin_lines() {
        let mut img = RgbaImage::from_pixel(64, 32, image::Rgba([250, 250, 250, 255]));
        for y in 0..32 {
            for x in 0..32 {
                img.put_pixel(
                    x,
                    y,
                    image::Rgba([220 + (x % 5) as u8, 20, 25, (y * 8) as u8]),
                );
            }
            img.put_pixel(40, y, image::Rgba([0, 0, 0, 255]));
        }
        let out = clean_colors(&img, 3);
        assert!(img.pixels().zip(out.pixels()).all(|(a, b)| a[3] == b[3]));
        assert_eq!(out.get_pixel(40, 12)[0], 0);
        let colors: std::collections::HashSet<_> = out
            .pixels()
            .filter(|p| p[3] >= 16)
            .map(|p| [p[0], p[1], p[2]])
            .collect();
        assert!(colors.len() <= 3);
    }
}
