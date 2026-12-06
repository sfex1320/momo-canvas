//! Detect narrow peaks repeated across independent image regions; attenuate only those frequencies.
use super::frequency::{fft, Complex};
use image::RgbaImage;
use std::f64::consts::PI;
use std::sync::atomic::{AtomicBool, Ordering};

const N: usize = 128;
const HOP: usize = N / 2;
const LEN: usize = N * N;
const COLS: usize = 8;
const ROWS: usize = COLS;

// Evenly spaced phase observations alias frequencies separated by N / spacing.
// Mirror the irregular positions about each axis, including fractional rounding.
fn patch_origin(slot: usize, extent: usize) -> usize {
    const POSITIONS: [usize; 4] = [0, 11, 27, 44];
    let span = extent - N;
    let offset = (POSITIONS[slot.min(COLS - 1 - slot)] * span + 50) / 100;
    if slot < COLS / 2 { offset } else { span - offset }
}

fn check_cancel(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        Err("已取消".into())
    } else {
        Ok(())
    }
}

fn transform(data: &mut [Complex], inverse: bool) {
    if inverse {
        for z in &mut *data {
            z.im = -z.im;
        }
    }
    for row in data.chunks_exact_mut(N) {
        fft(row);
    }
    let mut col = [Complex::default(); N];
    for x in 0..N {
        for y in 0..N {
            col[y] = data[y * N + x];
        }
        fft(&mut col);
        for y in 0..N {
            data[y * N + x] = col[y];
        }
    }
    if inverse {
        for z in data {
            z.re /= LEN as f64;
            z.im /= -(LEN as f64);
        }
    }
}

fn bin(i: usize) -> isize {
    if i < N / 2 {
        i as isize
    } else {
        i as isize - N as isize
    }
}

fn wrapped(i: isize) -> usize {
    i.rem_euclid(N as isize) as usize
}

struct Peak {
    x: isize,
    y: isize,
    allow_notch: bool,
}

fn find_peaks(luma: &[u8], w: usize, h: usize, cancel: &AtomicBool) -> Result<Vec<Peak>, String> {
    let win: Vec<_> = (0..N)
        .map(|x| (PI * x as f64 / (N - 1) as f64).sin().powi(2))
        .collect();
    let mut votes = vec![0usize; LEN];
    let mut tentative = vec![0usize; LEN];
    let mut scores = vec![0.; LEN];
    let mut plane = vec![Complex::default(); LEN];
    let mut log_amp = vec![0.; LEN];
    for row in 0..ROWS {
        check_cancel(cancel)?;
        for col in 0..COLS {
            let (sx, sy) = (patch_origin(col, w), patch_origin(row, h));
            let mut mean = 0.;
            for y in 0..N {
                mean += luma[(sy + y) * w + sx..(sy + y) * w + sx + N]
                    .iter()
                    .map(|&p| p as f64)
                    .sum::<f64>();
            }
            mean /= LEN as f64;
            for y in 0..N {
                for x in 0..N {
                    plane[y * N + x] = Complex {
                        re: (luma[(sy + y) * w + sx + x] as f64 - mean) * win[y] * win[x],
                        im: 0.,
                    };
                }
            }
            transform(&mut plane, false);
            for (a, z) in log_amp.iter_mut().zip(&plane) {
                *a = (z.re * z.re + z.im * z.im).max(1.).ln() * 0.5;
            }
            // Only vote for a local maximum, compared with its surrounding ring.
            for ky in 0..N / 2 {
                for x in 0..N {
                    let kx = bin(x);
                    if ky == 0 && kx <= 0 {
                        continue;
                    }
                    let r2 = kx * kx + (ky * ky) as isize;
                    if !(20..((N * 45 / 100).pow(2) as isize)).contains(&r2) {
                        continue;
                    }
                    let i = ky * N + x;
                    if [-1, 0, 1].iter().any(|&dy| {
                        [-1, 0, 1].iter().any(|&dx| {
                            log_amp[wrapped(ky as isize + dy) * N + wrapped(kx + dx)] > log_amp[i]
                        })
                    }) {
                        continue;
                    }
                    let mut ring = [0.; 24];
                    let mut j = 0;
                    for dy in -3isize..=3 {
                        for dx in -3isize..=3 {
                            if dx.abs().max(dy.abs()) == 3 {
                                ring[j] = log_amp[wrapped(ky as isize + dy) * N + wrapped(kx + dx)];
                                j += 1;
                            }
                        }
                    }
                    ring.select_nth_unstable_by(12, f64::total_cmp);
                    // Repeating high-contrast motifs belong to the subject. A Hann-windowed sinusoid of amplitude A has peak amplitude about A*N²/8.
                    if !(0.8..=12.).contains(&(log_amp[i].exp() * 8. / LEN as f64)) {
                        continue;
                    }
                    let score = log_amp[i] - ring[12];
                    if score > 0.75 {
                        tentative[i] += 1;
                    }
                    if score > 1.15 {
                        votes[i] += 1;
                        scores[i] += score;
                    }
                }
            }
        }
    }
    Ok(select_peaks(&votes, &scores, &tentative))
}

fn select_peaks(votes: &[usize], scores: &[f64], tentative: &[usize]) -> Vec<Peak> {
    let mut peaks: Vec<_> = (0..LEN)
        .filter(|&i| votes[i] * 100 >= 55 * ROWS * COLS && scores[i] / votes[i] as f64 > 1.35)
        .collect();
    peaks.sort_unstable_by(|&a, &b| scores[b].total_cmp(&scores[a]));
    let mut selected: Vec<Peak> = peaks
        .into_iter()
        .take(4)
        .map(|i| Peak {
            x: bin(i % N),
            y: bin(i / N),
            // Fine axial peaks require phase confirmation even on contaminated frames.
            allow_notch: (i % N != 0 && i / N != 0) || bin(i % N).abs().max(bin(i / N).abs()) <= 24,
        })
        .collect();
    let axial_budget = 6 - selected.len();
    let mut secondary: Vec<_> = (0..LEN).filter(|&i| i % N != 0 && i / N != 0
        && votes[i] * 100 >= 40 * ROWS * COLS && scores[i] / votes[i] as f64 > 1.30).collect();
    secondary.sort_unstable_by(|&a, &b| scores[b].total_cmp(&scores[a]));
    let limit = selected.len() + 4;
    for i in secondary {
        let (x, y) = (bin(i % N), bin(i / N));
        if selected.iter().all(|p| (p.x-x).abs().max((p.y-y).abs()) > 2) {
            selected.push(Peak { x, y, allow_notch: false });
            if selected.len() == limit { break; }
        }
    }
    // Peaks on a horizontal or vertical axis can overlap natural scene edges.
    // Lower vote totals only nominate a candidate for the stricter phase test.
    let mut weaker: Vec<_> = (0..LEN)
        .filter(|&i| tentative[i] * 4 >= ROWS * COLS && (i % N == 0 || i / N == 0))
        .collect();
    weaker.sort_unstable_by_key(|&i| std::cmp::Reverse(tentative[i]));
    let weaker_limit = selected.len() + axial_budget;
    for i in weaker {
        let (x, y) = (bin(i % N), bin(i / N));
        if selected
            .iter()
            .all(|p| (p.x - x).abs().max((p.y - y).abs()) > 2)
        {
            selected.push(Peak {
                x,
                y,
                allow_notch: false,
            });
            if selected.len() >= weaker_limit {
                break;
            }
        }
    }
    selected
}

fn mirror(i: isize, n: usize) -> usize {
    let period = 2 * (n as isize - 1);
    let k = i.rem_euclid(period);
    k.min(period - k) as usize
}

// A weak, globally phase-coherent pattern can be estimated across disjoint
// patches. Subtracting this measured wave preserves scene edges at the same
// frequency, which a broader Fourier notch would also attenuate.
struct Wave {
    fx: f64,
    fy: f64,
    re: f64,
    im: f64,
}

struct Observation {
    x: f64,
    y: f64,
    re: f64,
    im: f64,
}

fn median(values: &mut [f64]) -> f64 {
    values.sort_unstable_by(f64::total_cmp);
    (values[(values.len() - 1) / 2] + values[values.len() / 2]) * 0.5
}

fn aligned(p: &Observation, fx: f64, fy: f64, bin_phase: f64) -> Complex {
    let (s, c) = (bin_phase - 2. * PI * (p.x * fx + p.y * fy) / N as f64).sin_cos();
    Complex {
        re: p.re * c - p.im * s,
        im: p.re * s + p.im * c,
    }
}

fn coherent_wave(kx: isize, ky: isize, observed: &[Observation], window: &[f64]) -> Option<Wave> {
    let center = (N - 1) as f64 * 0.5;
    let phase = 2. * PI * center * (kx + ky) as f64 / N as f64;
    let mut best = (kx as f64, ky as f64, 0.);
    // A 128-pixel spectrum locates the peak to about one bin. Recover the
    // sub-bin frequency from observed phases over the full width and height.
    for (radius, step) in [(13, 0.05), (7, 0.005)] {
        let (x0, y0, _) = best;
        for dx in -radius..=radius {
            for dy in -radius..=radius {
                let (fx, fy) = (x0 + dx as f64 * step, y0 + dy as f64 * step);
                let (mut re, mut im) = (0., 0.);
                for p in observed {
                    let norm = p.re.hypot(p.im).max(0.01);
                    let v = aligned(p, fx, fy, phase);
                    re += v.re / norm;
                    im += v.im / norm;
                }
                let agreement = re.hypot(im) / observed.len() as f64;
                if agreement > best.2 {
                    best = (fx, fy, agreement);
                }
            }
        }
    }
    let (fx, fy, agreement) = best;
    if agreement < 0.88 {
        return None;
    }
    let values: Vec<_> = observed.iter().map(|p| aligned(p, fx, fy, phase)).collect();
    let re = median(&mut values.iter().map(|p| p.re).collect::<Vec<_>>());
    let im = median(&mut values.iter().map(|p| p.im).collect::<Vec<_>>());
    let amp = re.hypot(im);
    // Require corroboration in every quarter, including the weakest quarter.
    // A texture confined to one object must not be synthesized in the background.
    for qy in 0..2 {
        for qx in 0..2 {
            let mut dots = Vec::new();
            for y in (qy * ROWS / 2)..((qy + 1) * ROWS / 2) {
                for x in (qx * COLS / 2)..((qx + 1) * COLS / 2) {
                    let z = &values[y * COLS + x];
                    dots.push((z.re * re + z.im * im) / amp.max(0.01).powi(2));
                }
            }
            let local = median(&mut dots);
            if !(0.65..=1.40).contains(&local) {
                return None;
            }
        }
    }
    // Recover the loss from evaluating the Hann-windowed spectrum off-bin.
    let response = |delta: f64| {
        let (mut r, mut i) = (0., 0.);
        for (j, &weight) in window.iter().enumerate() {
            let (s, c) = (2. * PI * delta * j as f64 / N as f64).sin_cos();
            r += c * weight;
            i += s * weight;
        }
        r.hypot(i) / window.iter().sum::<f64>()
    };
    let gain = response(fx - kx as f64) * response(fy - ky as f64);
    if !(1.1..=10.).contains(&(amp / gain)) {
        return None;
    }
    Some(Wave {
        fx,
        fy,
        re: re / gain,
        im: im / gain,
    })
}

// The gain restores weak high-pass components to the FFT voter's amplitude range.
// Apply these weights only to nomination, never to the phase fit.
fn edge_residual(luma: &[u8], w: usize, h: usize) -> Vec<u8> {
    let mut sums = vec![0u16; luma.len()];
    for (src, dst) in luma.chunks_exact(w).zip(sums.chunks_exact_mut(w)) {
        for x in 0..w {
            dst[x] = (0..5).map(|k| src[(x+k).saturating_sub(2).min(w-1)] as u16).sum();
        }
    }
    let mut out = vec![128; luma.len()];
    for y in 1..h-1 {
        for x in 1..w-1 {
            let i = y*w+x;
            let sum: u16 = (0..5).map(|k| sums[(y+k).saturating_sub(2).min(h-1)*w+x]).sum();
            let v = |j: usize| luma[j] as f32;
            let gx = (v(i-w+1)+2.*v(i+1)+v(i+w+1)-v(i-w-1)-2.*v(i-1)-v(i+w-1))*0.125;
            let gy = (v(i+w-1)+2.*v(i+w)+v(i+w+1)-v(i-w-1)-2.*v(i-w)-v(i-w+1))*0.125;
            let residual = (v(i) - sum as f32 / 25.).clamp(-12., 12.);
            out[i] = (128. + 5.*residual / (1.+(gx*gx+gy*gy)/64.)).round() as u8;
        }
    }
    out
}

fn estimate_waves(
    luma: &[u8],
    w: usize,
    h: usize,
    peaks: &[Peak],
    cancel: &AtomicBool,
) -> Result<(Vec<Wave>, Vec<(isize, isize)>), String> {
    if peaks.is_empty() { return Ok((Vec::new(), Vec::new())); }
    let window: Vec<_> = (0..N)
        .map(|x| (PI * x as f64 / (N - 1) as f64).sin().powi(2))
        .collect();
    let normalization = 2. / window.iter().sum::<f64>().powi(2);
    let mut samples: Vec<Vec<_>> = (0..peaks.len())
        .map(|_| Vec::with_capacity(COLS * ROWS))
        .collect();
    let mut plane = vec![Complex::default(); LEN];
    let center = (N - 1) as f64 * 0.5;
    for row in 0..ROWS {
        check_cancel(cancel)?;
        for col in 0..COLS {
            let (sx, sy) = (patch_origin(col, w), patch_origin(row, h));
            let mean = (0..N)
                .map(|y| {
                    luma[(sy + y) * w + sx..(sy + y) * w + sx + N]
                        .iter()
                        .map(|&p| p as usize)
                        .sum::<usize>()
                })
                .sum::<usize>() as f64
                / LEN as f64;
            for y in 0..N {
                for x in 0..N {
                    plane[y * N + x] = Complex {
                        re: (luma[(sy + y) * w + sx + x] as f64 - mean) * window[y] * window[x],
                        im: 0.,
                    };
                }
            }
            transform(&mut plane, false);
            for (group, peak) in samples.iter_mut().zip(peaks) {
                let (kx, ky) = (peak.x, peak.y);
                let z = plane[wrapped(ky) * N + wrapped(kx)];
                group.push(Observation {
                    x: sx as f64 + center,
                    y: sy as f64 + center,
                    re: z.re * normalization,
                    im: z.im * normalization,
                });
            }
        }
    }
    let mut waves = Vec::new();
    let mut remaining = Vec::new();
    for (peak, obs) in peaks.iter().zip(samples) {
        let (kx, ky) = (peak.x, peak.y);
        if let Some(wave) = coherent_wave(kx, ky, &obs, &window) {
            waves.push(wave);
        } else if peak.allow_notch {
            remaining.push((kx, ky));
        }
    }
    if waves.is_empty() {
        remaining.retain(|&(x, y)| x != 0 && y != 0);
    }
    Ok((waves, remaining))
}

fn remove_wave(image: &mut RgbaImage, wave: &Wave, cancel: &AtomicBool) -> Result<(), String> {
    let (s, c) = (2. * PI * wave.fx / N as f64).sin_cos();
    for (y, row) in image.rows_mut().enumerate() {
        if y % 32 == 0 {
            check_cancel(cancel)?;
        }
        let (mut sin, mut cos) = (2. * PI * y as f64 * wave.fy / N as f64).sin_cos();
        for pixel in row {
            let shift = wave.re * cos - wave.im * sin;
            for channel in &mut pixel.0[..3] {
                *channel = (*channel as f64 - shift).round().clamp(0., 255.) as u8;
            }
            (sin, cos) = (sin * c + cos * s, cos * c - sin * s);
        }
    }
    Ok(())
}

// Repeated lettering on a flat poster also produces coherent Fourier peaks.
// If the proposed wave is absent from most neighborhoods, preserve the design.
fn mostly_flat(luma: &[u8], w: usize, h: usize) -> bool {
    let mut total = 0;
    let mut flat = 0;
    for y in (4..h - 4).step_by(13) {
        for x in (4..w - 4).step_by(13) {
            let mut low = u8::MAX;
            let mut high = u8::MIN;
            for sy in (y - 4..=y + 4).step_by(2) {
                for sx in (x - 4..=x + 4).step_by(2) {
                    let value = luma[sy * w + sx];
                    low = low.min(value);
                    high = high.max(value);
                }
            }
            total += 1;
            flat += usize::from(high - low <= 2);
        }
    }
    flat * 100 >= total * 60
}

// A second weak band may be straight across columns but drift in phase down
// the frame. Estimate its frequency on four disjoint strips; only subtract it
// if all strips follow the same row-by-row phase. No clean reference is used.
fn phasor(z: Complex, angle: f64) -> Complex {
    let (s, c) = angle.sin_cos();
    Complex {
        re: z.re * c - z.im * s,
        im: z.re * s + z.im * c,
    }
}
fn magnitude(z: Complex) -> f64 {
    z.re.hypot(z.im)
}
fn median4(a: [Complex; 4]) -> Complex {
    let mut r = a.map(|z| z.re);
    let mut i = a.map(|z| z.im);
    Complex {
        re: median(&mut r),
        im: median(&mut i),
    }
}
fn smooth_phase(rows: &[Complex], freq: f64, sigma: usize) -> Vec<Complex> {
    let n = rows.len();
    let radius = 3 * sigma;
    let win: Vec<_> = (0..=2 * radius)
        .map(|k| (-0.5 * ((k as f64 - radius as f64) / sigma as f64).powi(2)).exp())
        .collect();
    let demod: Vec<_> = rows
        .iter()
        .enumerate()
        .map(|(y, &v)| phasor(v, -2. * PI * freq * y as f64))
        .collect();
    (0..n)
        .map(|y| {
            let mut z = Complex::default();
            let mut sum = 0.;
            for (k, &w) in win.iter().enumerate() {
                let yy = y as isize + k as isize - radius as isize;
                if yy >= 0 && yy < n as isize {
                    let v = demod[yy as usize];
                    z.re += w * v.re;
                    z.im += w * v.im;
                    sum += w;
                }
            }
            phasor(
                Complex {
                    re: z.re / sum,
                    im: z.im / sum,
                },
                2. * PI * freq * y as f64,
            )
        })
        .collect()
}
fn bent_band(
    image: &mut RgbaImage,
    transpose: bool,
    strict: bool,
    cancel: &AtomicBool,
) -> Result<Option<f64>, String> {
    let (iw, ih) = (image.width() as usize, image.height() as usize);
    if iw.max(ih) > 2048 || iw * ih > 2_200_000 {
        return Ok(None);
    }
    let (w, h) = if transpose { (ih, iw) } else { (iw, ih) };
    let idx = |x: usize, y: usize| if transpose { x * iw + y } else { y * iw + x };
    let mut l = vec![0.; w * h];
    for y in 0..h {
        for x in 0..w {
            let i = idx(x, y) * 4;
            let a = &image.as_raw()[i..i + 3];
            l[y * w + x] = (77. * a[0] as f64 + 150. * a[1] as f64 + 29. * a[2] as f64) / 256.;
        }
    }
    // Three 13-pixel box passes approximate sigma 6.5 with bounded work.
    let mut lp = l.clone();
    let mut temp = vec![0.; w * h];
    let radius = 6;
    for _ in 0..3 {
        for y in 0..h {
            let mut s = (0..13)
                .map(|k| lp[y * w + mirror(k - radius, w)])
                .sum::<f64>();
            for x in 0..w {
                temp[y * w + x] = s / 13.;
                s += lp[y * w + mirror(x as isize + radius + 1, w)]
                    - lp[y * w + mirror(x as isize - radius, w)];
            }
        }
        for x in 0..w {
            let mut s = (0..13)
                .map(|k| temp[mirror(k - radius, h) * w + x])
                .sum::<f64>();
            for y in 0..h {
                lp[y * w + x] = s / 13.;
                s += temp[mirror(y as isize + radius + 1, h) * w + x]
                    - temp[mirror(y as isize - radius, h) * w + x];
            }
        }
        check_cancel(cancel)?;
    }
    let mut residual = lp;
    let mut slope = temp;
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            residual[i] = l[i] - residual[i];
            let xm = x.saturating_sub(1);
            let xp = (x + 1).min(w - 1);
            let ym = y.saturating_sub(1);
            let yp = (y + 1).min(h - 1);
            let dx = (l[ym * w + xp] + 2. * l[y * w + xp] + l[yp * w + xp]
                - l[ym * w + xm]
                - 2. * l[y * w + xm]
                - l[yp * w + xm])
                / 8.;
            let dy = (l[yp * w + xm] + 2. * l[yp * w + x] + l[yp * w + xp]
                - l[ym * w + xm]
                - 2. * l[ym * w + x]
                - l[ym * w + xp])
                / 8.;
            slope[i] = dx * dx + dy * dy;
        }
    }
    drop(l);
    let n = (2 * w).next_power_of_two();
    let m = w / 4;
    let lo = (0.009 * n as f64).ceil() as usize;
    let hi = (0.38 * n as f64) as usize;
    let window: Vec<_> = (0..m)
        .map(|x| (PI * x as f64 / (m - 1) as f64).sin().powi(2))
        .collect();
    let mut pool: Vec<Vec<f64>> = (0..=hi).map(|_| Vec::new()).collect();
    let weights: Vec<_> = slope
        .iter()
        .zip(&residual)
        .map(|(s, r)| 1. / (1. + s / 16.) * (7. / r.abs().max(0.01)).min(1.))
        .collect();
    // A regular strip spacing also admits phase aliases spaced 1/m apart.
    // Rank by bounded, measured spectral support as well as phase agreement.
    let mut support = vec![0.; hi + 1];
    let mut plane = vec![Complex::default(); n];
    let mut vector = vec![Complex::default(); hi + 1];
    let mut power = vec![0.; hi + 1];
    for y in (0..h).step_by(1) {
        if y % 32 == 0 {
            check_cancel(cancel)?;
        }
        vector.fill(Complex::default());
        power.fill(0.);
        for part in 0..4 {
            let off = part * m;
            let i = y * w + off;
            let z = &residual[i..i + m];
            let wt = &weights[i..i + m];
            let mean = z.iter().zip(wt).map(|(v, w)| v * w).sum::<f64>()
                / wt.iter().sum::<f64>().max(0.01);
            let normal = window
                .iter()
                .zip(wt)
                .map(|(v, w)| v * w)
                .sum::<f64>()
                .max(0.01);
            plane.fill(Complex::default());
            for x in 0..m {
                plane[off + x].re = (z[x] - mean) * wt[x] * window[x] / normal;
            }
            fft(&mut plane);
            for k in lo..=hi {
                let z = plane[k];
                vector[k].re += z.re;
                vector[k].im += z.im;
                power[k] += z.re * z.re + z.im * z.im;
            }
        }
        for k in lo..=hi {
            support[k] += (power[k] * 0.25).sqrt().min(4.);
            pool[k].push((vector[k].re.powi(2) + vector[k].im.powi(2)) / (4. * power[k]).max(1e-8));
        }
    }
    let mut score = vec![0.; hi + 1];
    for k in lo..=hi {
        score[k] = median(&mut pool[k]);
    }
    drop(pool);
    let raw = score.clone();
    for k in lo + 2..hi - 2 {
        score[k] = (6. * raw[k] + 4. * (raw[k - 1] + raw[k + 1]) + raw[k - 2] + raw[k + 2]) / 16.;
    }
    let mut peaks: Vec<_> = (lo + 2..hi - 2)
        .filter(|&k| score[k] >= score[k - 1] && score[k] > score[k + 1])
        .collect();
    // Equally spaced strips repeat phase agreement one cycle per strip away.
    // Reject a Hann side lobe when its neighboring alias has stronger support.
    let spacing = (n as f64 / m as f64).round() as usize;
    peaks.retain(|&k| {
        score[k] >= 0.22 && support[k] / h as f64 >= 0.25
            && [k.checked_sub(spacing), k.checked_add(spacing)].into_iter().flatten()
                .filter(|&j| (lo..=hi).contains(&j))
                .all(|j| support[j] <= 1.4 * support[k])
    });
    peaks.sort_unstable_by(|&a, &b| (score[b] * (support[b] / (0.5 * h as f64)).min(1.)).total_cmp(&(score[a] * (support[a] / (0.5 * h as f64)).min(1.))));
    let mut tried: Vec<usize> = vec![];
    for k in peaks {
        if tried.iter().any(|q| q.abs_diff(k) < n / m) {
            continue;
        }
        if tried.len() >= 16 {
            break;
        }
        tried.push(k);
        let mut freq = k as f64 / n as f64;
        let unit: Vec<_> = (0..w)
            .map(|x| phasor(Complex { re: 1., im: 0. }, -2. * PI * freq * x as f64))
            .collect();
        let mut grouped = vec![vec![Complex::default(); h]; 4];
        for (part, rows) in grouped.iter_mut().enumerate() {
            let off = part * m;
            for (y, t) in rows.iter_mut().enumerate() {
                let mut norm = 0.;
                for x in 0..m {
                    let i = y * w + off + x;
                    let f = weights[i] * window[x];
                    let v = residual[i] * f;
                    norm += f;
                    t.re += v * unit[x + off].re;
                    t.im += v * unit[x + off].im;
                }
                t.re *= 2. / norm.max(0.01);
                t.im *= 2. / norm.max(0.01);
            }
        }
        let mut spec = vec![Complex::default(); h.next_power_of_two()];
        for y in 0..h {
            let z = median4(std::array::from_fn(|p| grouped[p][y]));
            let v = (PI * y as f64 / (h - 1) as f64).sin().powi(2);
            spec[y] = Complex {
                re: z.re * v,
                im: z.im * v,
            };
        }
        fft(&mut spec);
        let (top, _) = spec
            .iter()
            .enumerate()
            .max_by(|a, b| magnitude(*a.1).total_cmp(&magnitude(*b.1)))
            .unwrap();
        // A standing decoration modulates the carrier amplitude and produces
        // mirrored sidebands. A traveling phase has a dominant signed peak.
        let mirror_bin = (spec.len() - top) % spec.len();
        if top.abs_diff(mirror_bin).min(spec.len() - top.abs_diff(mirror_bin)) > 3
            && magnitude(spec[mirror_bin]) > 0.8 * magnitude(spec[top]) {
            continue;
        }
        let fy = if top > spec.len() / 2 {
            top as f64 / spec.len() as f64 - 1.
        } else {
            top as f64 / spec.len() as f64
        };
        if !(0.004..=0.43).contains(&fy.abs()) {
            continue;
        }
        let gain = 1. - (-2. * PI.powi(2) * 42. * (fy * fy + freq * freq)).exp();
        if gain < 0.28 {
            continue;
        }
        let mut sm: Vec<_> = grouped
            .iter()
            .map(|rows| smooth_phase(rows, fy, 14))
            .collect();
        // Estimate the sub-bin error from the inter-strip phase delay. A small
        // frequency error otherwise accumulates into a full turn across the frame.
        let mut drift = Complex::default();
        for groups in sm.windows(2) {
            for (a, b) in groups[0].iter().zip(&groups[1]) {
                let div = (magnitude(*a) * magnitude(*b)).max(0.2);
                drift.re += (a.re * b.re + a.im * b.im) / div;
                drift.im += (a.re * b.im - a.im * b.re) / div;
            }
        }
        let adjust = (drift.im.atan2(drift.re) / (2. * PI * m as f64))
            .clamp(-1.5 / n as f64, 1.5 / n as f64);
        freq += adjust;
        for (part, rows) in sm.iter_mut().enumerate() {
            let angle = -2. * PI * adjust * (part as f64 + 0.5) * m as f64;
            for v in rows {
                *v = phasor(*v, angle);
            }
        }
        let unit: Vec<_> = (0..w)
            .map(|x| phasor(Complex { re: 1., im: 0. }, -2. * PI * freq * x as f64))
            .collect();
        let mut cohs = Vec::with_capacity(h);
        let mut good = true;
        for q in 0..4 {
            let mut amps = vec![];
            let mut isolated = vec![];
            for y in q * h / 4..(q + 1) * h / 4 {
                let z = std::array::from_fn(|p| sm[p][y]);
                let center = median4(z);
                amps.push(magnitude(center));
                let mut t = Complex::default();
                let mut power = 0.;
                for v in z {
                    power += magnitude(v).powi(2);
                    t.re += v.re;
                    t.im += v.im;
                    isolated.push((v.re - center.re).hypot(v.im - center.im));
                }
                cohs.push(magnitude(t).powi(2) / (4. * power).max(0.001));
            }
            let amp = median(&mut amps);
            if amp < 0.6 || amp > 8. || median(&mut isolated) > 1.15 * amp {
                good = false;
                break;
            }
        }
        if !good || median(&mut cohs) < if strict { 0.62 } else { 0.48 } {
            continue;
        }
        for part in 0..4 {
            let off = part * m;
            for y in 0..h {
                let mut est = sm[part][y];
                for _ in 0..4 {
                    let (mut cc, mut ss, mut cs, mut rc, mut rs) = (0., 0., 0., 0., 0.);
                    for x in 0..m {
                        let i = y * w + off + x;
                        let z = unit[off + x];
                        let v = residual[i];
                        let diff = (v - est.re * z.re - est.im * z.im).abs();
                        let wt = 1. / (1. + slope[i] / 81.) * (10. / diff.max(0.01)).min(1.);
                        cc += wt * z.re * z.re;
                        ss += wt * z.im * z.im;
                        cs += wt * z.re * z.im;
                        rc += wt * z.re * v;
                        rs += wt * z.im * v;
                    }
                    let det = (cc * ss - cs * cs).max(1.);
                    est = Complex {
                        re: (ss * rc - cs * rs) / det,
                        im: (cc * rs - cs * rc) / det,
                    };
                }
                grouped[part][y] = est;
            }
            grouped[part] = smooth_phase(&grouped[part], fy, 5);
            check_cancel(cancel)?;
        }
        // Realign the four regressions after robust fitting, to remove the
        // frequency error left by the coarse FFT. Fit the spatial phase slope
        // on all independent strip pairs, including the wide-baseline pair.
        let mut gradients = vec![];
        for a in 0..3 {
            for b in a + 1..4 {
                let mut cc = Complex::default();
                for y in 0..h {
                    let av = grouped[a][y];
                    let bv = grouped[b][y];
                    let den = (magnitude(av) * magnitude(bv)).max(0.3);
                    cc.re += (av.re * bv.re + av.im * bv.im) / den;
                    cc.im += (av.re * bv.im - av.im * bv.re) / den;
                }
                gradients.push(cc.im.atan2(cc.re) / (2. * PI * (b - a) as f64 * m as f64));
            }
        }
        let df = median(&mut gradients).clamp(-1. / n as f64, 1. / n as f64);
        freq += df;
        for (part, rows) in grouped.iter_mut().enumerate() {
            for v in rows {
                *v = phasor(*v, -2. * PI * df * (part as f64 + 0.5) * m as f64);
            }
        }
        let unit: Vec<_> = (0..w)
            .map(|x| phasor(Complex { re: 1., im: 0. }, -2. * PI * freq * x as f64))
            .collect();
        let centers: Vec<_> = (0..h)
            .map(|y| median4(std::array::from_fn(|p| grouped[p][y])))
            .collect();
        // Robust weighting can generate harmonics of a strong decoration.
        // Confirm the fitted component is also present in the unweighted data.
        let (mut projection, mut energy) = (0., 0.);
        for (y, center) in centers.iter().enumerate() {
            for (x, u) in unit.iter().enumerate() {
                let fitted = center.re * u.re + center.im * u.im;
                projection += fitted * residual[y * w + x];
                energy += fitted * fitted;
            }
        }
        if projection < energy * if strict { 0.72 } else { 0.65 } { continue; }
        for y in 0..h {
            let z = centers[y];
            let prev = centers[y.saturating_sub(2)];
            let next = centers[(y + 2).min(h - 1)];
            let phase = (prev.re * next.im - prev.im * next.re)
                .atan2(prev.re * next.re + prev.im * next.im);
            let local_freq =
                phase / (2. * PI * ((y + 2).min(h - 1) - y.saturating_sub(2)).max(1) as f64);
            let response = |f: f64| {
                if f.abs() < 1e-6 {
                    1.
                } else {
                    (13. * PI * f).sin() / (13. * (PI * f).sin())
                }
            };
            let gain = (1. - (response(freq) * response(local_freq)).powi(3)).clamp(0.38, 1.1);
            for x in 0..w {
                let shift = ((z.re * unit[x].re + z.im * unit[x].im) / gain).clamp(-10., 10.);
                let i = 4 * idx(x, y);
                for c in &mut image.as_mut()[i..i + 3] {
                    *c = (*c as f64 - shift).round().clamp(0., 255.) as u8;
                }
            }
        }
        return Ok(Some(median(&mut cohs)));
    }
    Ok(None)
}

fn best_band(image: &mut RgbaImage, strict: bool, cancel: &AtomicBool) -> Result<bool, String> {
    let (w, h) = image.dimensions();
    if w.max(h) > 2048 || u64::from(w) * u64::from(h) > 2_200_000 {
        return Ok(false);
    }
    let mut other = image.clone();
    let a = bent_band(image, false, strict, cancel)?;
    let b = bent_band(&mut other, true, strict, cancel)?;
    if b > a {
        *image = other;
    }
    Ok(a.is_some() || b.is_some())
}

pub(super) fn suppress(image: &mut RgbaImage, cancel: &AtomicBool) -> Result<usize, String> {
    let (w, h) = (image.width() as usize, image.height() as usize);
    // Repeated samples from effectively the same region aren't independent.
    if w < 2 * N || h < 2 * N || image.pixels().any(|p| p[3] != 255) {
        return Ok(0);
    }
    let luminance = |p: &image::Rgba<u8>| {
        ((77 * p[0] as u32 + 150 * p[1] as u32 + 29 * p[2] as u32 + 128) >> 8) as u8
    };
    let mut luma: Vec<_> = image.pixels().map(luminance).collect();
    if mostly_flat(&luma, w, h) {
        return Ok(0);
    }
    let nominations = find_peaks(&luma, w, h, cancel)?;
    let (mut waves, peaks) = estimate_waves(&luma, w, h, &nominations, cancel)?;
    if waves.is_empty() {
        let residual = edge_residual(&luma, w, h);
        let mut secondary = find_peaks(&residual, w, h, cancel)?;
        secondary.retain(|p| !nominations.iter().any(|q| q.x == p.x && q.y == p.y));
        for p in &mut secondary { p.allow_notch = false; }
        waves = estimate_waves(&luma, w, h, &secondary, cancel)?.0;
    }
    let peaks = if waves.is_empty() && !peaks.is_empty()
        && !super::noise_gate::NoiseMap::measure(image).active()
    {
        Vec::new()
    } else {
        peaks
    };
    let mut count = waves.len() + peaks.len();
    for wave in &waves {
        remove_wave(image, wave, cancel)?;
    }
    if !waves.is_empty() || !peaks.is_empty() {
        for _ in 0..if waves.is_empty() { 2 } else { 1 } {
            if !(best_band(image, false, cancel)?) {
                break;
            }
            count += 1;
        }
    } else if super::noise_gate::NoiseMap::measure(image).active()
        && best_band(image, true, cancel)? {
        count += 1;
    }
    if peaks.is_empty() {
        return Ok(count);
    }
    if !waves.is_empty() || count > peaks.len() {
        for (dst, p) in luma.iter_mut().zip(image.pixels()) {
            *dst = luminance(p);
        }
    }
    let win: Vec<_> = (0..N)
        .map(|x| (PI * (x as f64 + 0.5) / N as f64).sin())
        .collect();
    let filter: Vec<_> = (0..LEN)
        .map(|i| {
            let (x, y) = (bin(i % N), bin(i / N));
            let mut gain = 1.;
            for &(px, py) in &peaks {
                for sign in [-1, 1] {
                    let d2 = (x - sign * px).pow(2) + (y - sign * py).pow(2);
                    gain *= 1. - 0.94 * (-(d2 as f64) / (2. * 1.4f64.powi(2))).exp();
                }
            }
            gain - 1.
        })
        .collect();
    // Half-overlap sine windows have squared weight sum 1 in each dimension.
    // A circular N-row buffer bounds scratch memory, including for whole 4K images.
    let mut delta = vec![0f32; w * N];
    let mut plane = vec![Complex::default(); LEN];
    for sy in (-(HOP as isize)..h as isize).step_by(HOP) {
        check_cancel(cancel)?;
        for sx in (-(HOP as isize)..w as isize).step_by(HOP) {
            let mut mean = 0.;
            for y in 0..N {
                let start = mirror(sy + y as isize, h) * w;
                for x in 0..N {
                    let p = luma[start + mirror(sx + x as isize, w)] as f64;
                    plane[y * N + x] = Complex { re: p, im: 0. };
                    mean += p;
                }
            }
            mean /= LEN as f64;
            for y in 0..N {
                for x in 0..N {
                    let z = &mut plane[y * N + x];
                    z.re = (z.re - mean) * win[x] * win[y];
                }
            }
            transform(&mut plane, false);
            for (z, &gain) in plane.iter_mut().zip(&filter) {
                z.re *= gain;
                z.im *= gain;
            }
            transform(&mut plane, true);
            for y in 0..N {
                let gy = sy + y as isize;
                if !(0..h as isize).contains(&gy) {
                    continue;
                }
                let row = (gy as usize % N) * w;
                for x in 0..N {
                    let gx = sx + x as isize;
                    if (0..w as isize).contains(&gx) {
                        delta[row + gx as usize] += (plane[y * N + x].re * win[y] * win[x]) as f32;
                    }
                }
            }
        }
        for y in sy.max(0) as usize..(sy + HOP as isize).min(h as isize) as usize {
            let row = y % N * w;
            for x in 0..w {
                // Only low-amplitude artifacts are targeted. Strong, intentional stripes stay intact.
                let raw = delta[row + x];
                let taper = ((15. - raw.abs()) / 7.).clamp(0., 1.);
                let shift = raw * taper;
                let p = image.get_pixel_mut(x as u32, y as u32);
                for c in &mut p.0[..3] {
                    *c = (*c as f32 + shift).round().clamp(0., 255.) as u8;
                }
                delta[row + x] = 0.;
            }
        }
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    fn synthetic(width: u32, height: u32, signal: impl Fn(f64, f64) -> f64) -> RgbaImage {
        RgbaImage::from_fn(width, height, |col, row| {
            let level = (128. + signal(col.into(), row.into())).round() as u8;
            Rgba([level, level, level, 255])
        })
    }

    fn orientations(frame: &RgbaImage) -> [RgbaImage; 3] {
        let rotated = image::imageops::rotate90(frame);
        let transposed = image::imageops::flip_horizontal(&rotated);
        [frame.clone(), rotated, transposed]
    }

    #[test]
    fn v4_preserves_broadband_wallpaper_and_clean_weave() {
        let wallpaper = synthetic(512, 768, |col, row| {
            let amplitude = if row < 192. { 1.5 } else { 6. };
            let phase = 2. * PI * (col / 19. + row / 400.)
                + 1.7 * (row / 13.).sin() + 0.9 * (row / 31.).sin();
            amplitude * phase.cos()
        });
        let weave = synthetic(384, 320, |col, row| {
            17. * (2. * PI * col / 7. + (row / 31.).sin()).cos()
                + 20. * (2. * PI * row / 9. + (col / 23.).sin()).cos()
        });
        for pattern in [wallpaper, weave] {
            for original in orientations(&pattern) {
                let mut result = original.clone();
                let cancel = AtomicBool::new(false);
                assert_eq!(suppress(&mut result, &cancel).unwrap(), 0);
                assert_eq!(result, original);
            }
        }
    }

    #[test]
    fn secondary_votes_and_axial_frequency_control_notch_permission() {
        let mut votes = vec![0; LEN];
        let mut scores = vec![0.; LEN];
        for (i, n) in [(5*N+10, 35), (8*N, 51), (48, 51)] {
            votes[i] = n;
            scores[i] = 2.84 * n as f64;
        }
        let peaks = select_peaks(&votes, &scores, &vec![0; LEN]);
        assert_eq!(peaks.len(), 3);
        assert!(peaks.iter().any(|p| (p.x,p.y,p.allow_notch)==(10,5,false)));
        assert!(peaks.iter().any(|p| (p.x,p.y,p.allow_notch)==(0,8,true)));
        assert!(peaks.iter().any(|p| (p.x,p.y,p.allow_notch)==(48,0,false)));
        let (_, remaining) = estimate_waves(&vec![128; 384*320],384,320,&peaks,&AtomicBool::new(false)).unwrap();
        assert!(remaining.is_empty());
    }

    #[test]
    fn nonaxial_vote_precedes_nearby_axial_nomination() {
        let mut votes = vec![0; LEN];
        let mut scores = vec![0.; LEN];
        let mut tentative = vec![0; LEN];
        votes[2*N+11] = 28;
        scores[2*N+11] = 56.;
        tentative[13] = 17;
        let peaks = select_peaks(&votes, &scores, &tentative);
        assert_eq!(peaks.len(), 1);
        assert_eq!((peaks[0].x, peaks[0].y, peaks[0].allow_notch), (11, 2, false));
    }

    #[test]
    fn vertical_decoration_has_no_traveling_phase() {
        let mut frame = RgbaImage::from_fn(480, 352, |x, _| {
            let v = (128. + 4. * (2.*PI*x as f64/15.7).cos()).round() as u8;
            Rgba([v,v,v,255])
        });
        let original = frame.clone();
        assert!(bent_band(&mut frame, false, false, &AtomicBool::new(false)).unwrap().is_none());
        assert_eq!(frame, original);
    }

    #[test]
    fn edge_residual_nominates_weak_wave_over_high_contrast_shapes() {
        let (w,h) = (384,320);
        let luma: Vec<u8> = (0..w*h).map(|i| {
            let (x,y) = (i%w,i/w);
            let edge = if ((x + y/4)/31 + (y+x/8)/47)%2 == 0 { 75. } else { 175. };
            (edge + 4.*(2.*PI*(18.*x as f64+13.*y as f64)/N as f64).cos()).round() as u8
        }).collect();
        let cancel = AtomicBool::new(false);
        let mut peaks = find_peaks(&edge_residual(&luma,w,h), w, h, &cancel).unwrap();
        for p in &mut peaks { p.allow_notch = false; }
        assert!(peaks.iter().any(|p| (p.x,p.y) == (18,13)));
        let (waves, notches) = estimate_waves(&luma,w,h,&peaks,&cancel).unwrap();
        assert!(waves.iter().any(|p| (p.fx-18.).abs()<0.5 && (p.fy-13.).abs()<0.5));
        assert!(notches.is_empty());
    }

    #[test]
    fn recovers_weak_bend_over_repeating_decoration() {
        let motif = |x: u32,y: u32| 18. * (2.*PI*x as f64/8.).cos() * (2.*PI*y as f64/32.).cos();
        let mut frame = RgbaImage::from_fn(480,352,|x,y| {
            let bend = 3. * (2.*PI*(0.061*y as f64 + 0.044*x as f64 + 0.41*(x as f64/47.).sin())).sin();
            let v = (128.+motif(x,y)+bend).round() as u8;
            Rgba([v,v,v,255])
        });
        let error = |im: &RgbaImage| im.enumerate_pixels().map(|(x,y,p)| (p[0] as f64-128.-motif(x,y)).powi(2)).sum::<f64>();
        let before = error(&frame);
        assert!(best_band(&mut frame,false,&AtomicBool::new(false)).unwrap());
        assert!(error(&frame) < before * 0.4, "error ratio {}",error(&frame)/before);
    }

    fn wave(amplitude: f64) -> RgbaImage {
        RgbaImage::from_fn(384, 320, |x, y| {
            let phase = 2. * PI * (x as f64 * 10. + y as f64 * 5.) / N as f64;
            let v = (120. + amplitude * phase.cos()).round() as u8;
            Rgba([v, v, v, 255])
        })
    }

    #[test]
    fn removes_weak_global_stripe_and_preserves_strong_pattern() {
        let cancel = AtomicBool::new(false);
        let mut weak = wave(4.);
        let before = weak.clone();
        assert!(suppress(&mut weak, &cancel).unwrap() > 0);
        let energy = |image: &RgbaImage| {
            image
                .pixels()
                .map(|p| (p[0] as f64 - 120.).powi(2))
                .sum::<f64>()
        };
        assert!(energy(&weak) < 0.30 * energy(&before));
        let mut patterned = wave(32.);
        let before = patterned.clone();
        assert_eq!(suppress(&mut patterned, &cancel).unwrap(), 0);
        assert_eq!(patterned.as_raw(), before.as_raw());
    }

    #[test]
    fn repeated_hard_edges_on_a_flat_poster_are_preserved() {
        let mut poster = RgbaImage::from_fn(640, 480, |x, y| {
            let ink = x % 68 < 19 && y % 38 < 4;
            let v = if ink { 25 } else { 210 - (y / 50) as u8 };
            Rgba([v, v, v, 255])
        });
        let original = poster.clone();
        assert_eq!(suppress(&mut poster, &AtomicBool::new(false)).unwrap(), 0);
        assert_eq!(poster.as_raw(), original.as_raw());
    }

    #[test]
    fn alpha_and_small_canvas_are_unchanged() {
        let cancel = AtomicBool::new(false);
        for mut im in [
            wave(4.),
            RgbaImage::from_pixel(31, 81, Rgba([32, 173, 49, 255])),
        ] {
            im.get_pixel_mut(0, 0)[3] = 64;
            let before = im.clone();
            assert_eq!(suppress(&mut im, &cancel).unwrap(), 0);
            assert_eq!(im.as_raw(), before.as_raw());
        }
    }

    // A curved phase with a straight carrier in either axis, superimposed on
    // a stronger globally coherent wave. The dimensions exercise non-bin frequencies.
    fn mixed_bands() -> RgbaImage {
        RgbaImage::from_fn(480, 352, |x, y| {
            let (x, y) = (x as f64, y as f64);
            let straight = 5. * (2. * PI * (0.1072 * x - 0.04754 * y)).cos();
            let bent = 3. * (2. * PI * (0.061 * y + 0.044 * x + 0.41 * (x / 47.).sin())).sin();
            let v = (128. + straight + bent).round() as u8;
            Rgba([v, v, v, 255])
        })
    }

    #[test]
    fn both_bend_axes_are_detected_in_all_eight_orientations() {
        use image::imageops::{flip_horizontal, rotate90, rotate180, rotate270};
        let orient = |im: &RgbaImage, dir: usize| {
            let a = if dir & 4 != 0 { flip_horizontal(im) } else { im.clone() };
            match dir & 3 {
                1 => rotate90(&a),
                2 => rotate180(&a),
                3 => rotate270(&a),
                _ => a,
            }
        };
        let input = mixed_bands();
        let mut reference = input.clone();
        let cancel = AtomicBool::new(false);
        assert_eq!(suppress(&mut reference, &cancel).unwrap(), 2);
        for dir in 0..8 {
            let mut frame = orient(&input, dir);
            assert_eq!(suppress(&mut frame, &cancel).unwrap(), 2);
            let expected = orient(&reference, dir);
            let sums = frame.pixels().zip(expected.pixels()).fold((0., 0.), |(err, energy), (a,b)| {
                (err + (a[0] as f64 - b[0] as f64).abs(), energy + (a[0] as f64 - 128.).powi(2))
            });
            let pixels = frame.width() as f64 * frame.height() as f64;
            assert!(sums.0 / pixels < 0.1, "orientation {dir} disagreement {}", sums.0 / pixels);
            assert!(sums.1 / pixels < 1., "orientation {dir} residual {}", sums.1 / pixels);
        }
    }

    #[test]
    fn clean_gradient_and_woven_surface_are_preserved() {
        let gradient = RgbaImage::from_fn(384, 320, |x,y| {
            Rgba([(60 + x/5) as u8, (90 + y/4) as u8, (80 + (x+y)/7) as u8, 255])
        });
        let fabric = RgbaImage::from_fn(384, 320, |x,y| {
            let (x,y) = (x as f64,y as f64);
            let warp = 17. * (2.*PI*x/7. + (y/31.).sin()).cos();
            let weft = 20. * (2.*PI*y/9. + (x/23.).sin()).cos();
            let v = (140. + warp + weft).round() as u8;
            Rgba([v,v,v,255])
        });
        for mut image in [gradient, fabric] {
            let original=image.clone();
            assert_eq!(suppress(&mut image,&AtomicBool::new(false)).unwrap(),0);
            assert_eq!(image,original);
        }
    }
}
