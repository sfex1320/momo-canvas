// Estimate a carrier shared by disjoint strips. The phase may drift between rows.
const tau = 2 * Math.PI;
function fft(r: Float64Array, i: Float64Array) {
  const n = r.length;
  for (let a = 1, b = 0; a < n; a++) {
    let bit = n >> 1;
    while (b & bit) {
      b ^= bit;
      bit >>= 1;
    }
    b ^= bit;
    if (a < b) {
      [r[a], r[b]] = [r[b], r[a]];
      [i[a], i[b]] = [i[b], i[a]];
    }
  }
  for (let len = 2; len <= n; len *= 2) {
    const angle = -tau / len,
      cosine = Math.cos(angle),
      sine = Math.sin(angle);
    for (let base = 0; base < n; base += len) {
      let wr = 1,
        wi = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = base + j,
          b = a + len / 2,
          v = wr * r[b] - wi * i[b],
          q = wi * r[b] + wr * i[b];
        r[b] = r[a] - v;
        i[b] = i[a] - q;
        r[a] += v;
        i[a] += q;
        const nr = wr * cosine - wi * sine;
        wi = wi * cosine + wr * sine;
        wr = nr;
      }
    }
  }
}
const median = (samples: number[]) => {
  if (!samples.length) return 0;
  const a = samples.sort((x, y) => x - y);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
};
function boxResidual(gray: Float32Array, w: number, h: number) {
  const out = new Float32Array(w * h),
    col = new Float64Array(w);
  const radius = 11;
  for (let y = -radius; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y + radius < h) col[x] += gray[(y + radius) * w + x];
      if (y > radius) col[x] -= gray[(y - radius - 1) * w + x];
    }
    if (y < 0) continue;
    const rows = Math.min(h - 1, y + radius) - Math.max(0, y - radius) + 1;
    let sum = 0;
    for (let x = -radius; x < w; x++) {
      if (x + radius < w) sum += col[x + radius];
      if (x > radius) sum -= col[x - radius - 1];
      if (x >= 0)
        out[y * w + x] =
          gray[y * w + x] -
          sum /
            (rows *
              (Math.min(w - 1, x + radius) - Math.max(0, x - radius) + 1));
    }
  }
  return out;
}
function removeAlongAxis(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  transpose: boolean,
) {
  const n = transpose ? h : w,
    rows = transpose ? w : h,
    segment = Math.floor(n / 4);
  if (segment < 36 || rows < 112) return false;
  const stride = transpose ? w : 1,
    pitch = transpose ? 1 : w;
  const gray = new Float32Array(w * h),
    sampleWeight = new Float32Array(w * h);
  for (let p = 0; p < gray.length; p++)
    gray[p] =
      (54 * data[p * 4] + 183 * data[p * 4 + 1] + 19 * data[p * 4 + 2]) / 256;
  const residual = boxResidual(gray, w, h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (data[p * 4 + 3] !== 255 || mask[p] < 235) continue;
      const dx = (gray[p + 1] - gray[p - 1]) * 0.5,
        dy = (gray[p + w] - gray[p - w]) * 0.5;
      sampleWeight[p] =
        (1 / (1 + (dx * dx + dy * dy) / 32)) *
        Math.min(1, 10 / Math.max(0.01, Math.abs(residual[p])));
    }
  const len = 2 ** Math.ceil(Math.log2(2 * n));
  const count = 48,
    bins = Math.floor(0.42 * len),
    start = Math.max(2, Math.ceil(len * 0.009));
  const score = new Float64Array(bins),
    energy = new Float64Array(bins);
  const rowsUsed: number[] = [];
  const hann = Float64Array.from(
    { length: segment },
    (_, j) => 0.5 - 0.5 * Math.cos((tau * j) / (segment - 1)),
  );
  const re = new Float64Array(len),
    im = new Float64Array(len);
  for (let j = 0; j < count; j++) {
    const row = Math.floor(((j + 0.5) * rows) / count),
      sumR = new Float64Array(bins),
      sumI = new Float64Array(bins),
      power = new Float64Array(bins);
    let used = 0;
    for (let s = 0; s < 4; s++) {
      const x0 = s * segment;
      let weight = 0,
        mean = 0;
      for (let z = 0; z < segment; z++) {
        const p = row * pitch + (z + x0) * stride,
          ww = sampleWeight[p] * hann[z];
        weight += ww;
        mean += ww * residual[p];
      }
      if (weight < segment * 0.05) continue;
      mean /= weight;
      re.fill(0);
      im.fill(0);
      for (let z = 0; z < segment; z++) {
        const p = row * pitch + (z + x0) * stride;
        re[x0 + z] =
          (2 * (residual[p] - mean) * sampleWeight[p] * hann[z]) / weight;
      }
      fft(re, im);
      used++;
      for (let k = start; k < bins; k++) {
        sumR[k] += re[k];
        sumI[k] += im[k];
        power[k] += re[k] ** 2 + im[k] ** 2;
      }
    }
    if (used !== 4) continue;
    rowsUsed.push(row);
    for (let k = start; k < bins; k++) {
      const a = (sumR[k] ** 2 + sumI[k] ** 2) / 16;
      score[k] += a / (0.3 + power[k] / 4);
      energy[k] += Math.min(25, a);
    }
  }
  if (rowsUsed.length < count * 0.65) return false;
  const candidateBins = [];
  for (let k = start + 1; k < bins - 1; k++)
    if (
      score[k] >= score[k - 1] &&
      score[k] >= score[k + 1] &&
      score[k] / rowsUsed.length > 0.27 &&
      energy[k] / rowsUsed.length > 0.65
    )
      candidateBins.push(k);
  candidateBins.sort((a, b) => score[b] - score[a]);
  const cosine = new Float64Array(n),
    sine = new Float64Array(n);
  function setFrequency(f: number) {
    for (let x = 0; x < n; x++) {
      cosine[x] = Math.cos(tau * f * x);
      sine[x] = Math.sin(tau * f * x);
    }
  }
  function fitRow(row: number) {
    const real: number[] = [],
      imag: number[] = [];
    for (let s = 0; s < 4; s++) {
      let cc = 0,
        ss = 0,
        sc = 0,
        rc = 0,
        rs = 0,
        sum = 0,
        off = 0,
        bc = 0,
        bs = 0;
      for (let x = s * segment; x < (s + 1) * segment; x++) {
        const p = row * pitch + x * stride,
          v = residual[p],
          ww = sampleWeight[p];
        const c = cosine[x],
          t = sine[x];
        sum += ww;
        off += ww * v;
        bc += ww * c;
        bs += ww * t;
        cc += ww * c * c;
        ss += ww * t * t;
        sc += ww * c * t;
        rc += ww * c * v;
        rs += ww * t * v;
      }
      if (sum < segment * 0.08) continue;
      cc -= (bc * bc) / sum;
      ss -= (bs * bs) / sum;
      sc -= (bc * bs) / sum;
      rc -= (bc * off) / sum;
      rs -= (bs * off) / sum;
      const det = cc * ss - sc * sc;
      if (det < 1) continue;
      real.push((rc * ss - rs * sc) / det);
      imag.push((rs * cc - rc * sc) / det);
    }
    return { real, imag };
  }
  for (const k of candidateBins.slice(0, 12)) {
    let bestFreq = k / len,
      bestQuality = 0;
    for (let off = -0.75; off <= 0.75; off += 0.125) {
      const freq = (k + off) / len;
      setFrequency(freq);
      let sum = 0;
      for (const row of rowsUsed) {
        const { real, imag } = fitRow(row);
        if (real.length !== 4) continue;
        let r = 0,
          i = 0,
          e = 0;
        for (let s = 0; s < 4; s++) {
          r += real[s];
          i += imag[s];
          e += real[s] ** 2 + imag[s] ** 2;
        }
        sum += (r * r + i * i) / (4 * e + 0.1);
      }
      if (sum > bestQuality) {
        bestQuality = sum;
        bestFreq = freq;
      }
    }
    setFrequency(bestFreq);
    const r = new Float64Array(rows * 4),
      i = new Float64Array(rows * 4),
      valid = new Uint8Array(rows);
    let nValid = 0;
    for (let y = 0; y < rows; y++) {
      const f = fitRow(y);
      if (f.real.length !== 4) continue;
      valid[y] = 1;
      nValid++;
      r.set(f.real, y * 4);
      i.set(f.imag, y * 4);
    }
    if (nValid < rows * 0.68) continue;
    const nPad = 2 ** Math.ceil(Math.log2(rows * 2)),
      u = new Float64Array(nPad),
      v = new Float64Array(nPad);
    for (let y = 0; y < rows; y++) {
      const win = 0.5 - 0.5 * Math.cos((tau * y) / (rows - 1));
      u[y] = win * median(Array.from(r.subarray(y * 4, y * 4 + 4)));
      v[y] = win * median(Array.from(i.subarray(y * 4, y * 4 + 4)));
    }
    fft(u, v);
    let peak = 0;
    for (let z = 1; z < nPad; z++)
      if (u[z] ** 2 + v[z] ** 2 > u[peak] ** 2 + v[peak] ** 2) peak = z;
    const carrier = (peak <= nPad / 2 ? peak : peak - nPad) / nPad;
    const sinc = (f: number) =>
      Math.abs(f) < 1e-7
        ? 1
        : Math.sin(23 * Math.PI * f) / (23 * Math.sin(Math.PI * f));
    const gain = 1 - sinc(bestFreq) * sinc(carrier);
    if (gain < 0.3 || Math.abs(carrier) > 0.43) continue;
    const rowReal = new Float64Array(rows),
      rowImag = new Float64Array(rows),
      strength: number[][] = [[], [], [], []],
      agreement: number[][] = [[], [], [], []];
    for (let y = 0; y < rows; y++) {
      const real: number[] = [],
        imag: number[] = [];
      for (let s = 0; s < 4; s++) {
        let x1 = 0,
          y1 = 0,
          sw = 0;
        for (let d = -35; d <= 35; d++) {
          const j = y + d;
          if (j < 0 || j >= rows || !valid[j]) continue;
          const ww = Math.exp((-d * d) / 340),
            c = Math.cos(tau * carrier * d),
            t = Math.sin(tau * carrier * d);
          const idx = j * 4 + s;
          x1 += ww * (c * r[idx] + t * i[idx]);
          y1 += ww * (c * i[idx] - t * r[idx]);
          sw += ww;
        }
        if (sw < 2) continue;
        real.push(x1 / sw);
        imag.push(y1 / sw);
      }
      if (real.length < 4) continue;
      const total =
        real.reduce((a, b) => a + b, 0) ** 2 +
        imag.reduce((a, b) => a + b, 0) ** 2;
      const power = real.reduce((a, x, j) => a + x * x + imag[j] ** 2, 0);
      const b = Math.min(3, Math.floor((4 * y) / rows));
      rowReal[y] = median(real);
      rowImag[y] = median(imag);
      strength[b].push(Math.hypot(rowReal[y], rowImag[y]) / gain);
      agreement[b].push(total / (4 * power + 0.001));
    }
    if (
      strength.some(
        (s, j) =>
          s.length < rows * 0.14 ||
          median(s) < 0.65 ||
          median(s) > 9 ||
          median(agreement[j]) < 0.2,
      ) ||
      median(agreement.map(median)) < 0.55 ||
      agreement.filter((q) => median(q) > 0.5).length < 3
    )
      continue;
    // Re-estimate the amplitude on soft gradients once the four strips agree.
    for (let y = 0; y < rows; y++) {
      if (!valid[y]) continue;
      for (let part = 0; part < 4; part++) {
        const j = y * 4 + part;
        for (let it = 0; it < 2; it++) {
          let cc = 0,
            ss = 0,
            csum = 0,
            rc = 0,
            rs = 0,
            base = 0,
            mc = 0,
            ms = 0,
            mv = 0;
          for (let x = part * segment; x < (part + 1) * segment; x++) {
            const p = y * pitch + x * stride;
            if (!sampleWeight[p]) continue;
            const dx = (gray[p + 1] - gray[p - 1]) * 0.5,
              dy = (gray[p + w] - gray[p - w]) * 0.5,
              c = cosine[x],
              t = sine[x],
              v = residual[p];
            const ww =
              (1 / (1 + (dx * dx + dy * dy) / 81)) *
              Math.min(
                1,
                10 / Math.max(0.001, Math.abs(v - r[j] * c - i[j] * t)),
              );
            cc += ww * c * c;
            ss += ww * t * t;
            csum += ww * c * t;
            rc += ww * c * v;
            rs += ww * t * v;
            base += ww;
            mc += ww * c;
            ms += ww * t;
            mv += ww * v;
          }
          if (!base) break;
          cc -= (mc * mc) / base;
          ss -= (ms * ms) / base;
          csum -= (mc * ms) / base;
          rc -= (mc * mv) / base;
          rs -= (ms * mv) / base;
          const det = cc * ss - csum * csum;
          if (det < 1) break;
          r[j] = (rc * ss - rs * csum) / det;
          i[j] = (rs * cc - rc * csum) / det;
        }
      }
    }
    for (let y = 0; y < rows; y++) {
      const rv = [],
        iv = [];
      for (let s = 0; s < 4; s++) {
        let accR = 0,
          accI = 0,
          sum = 0;
        for (let d = -14; d <= 14; d++) {
          const z = y + d;
          if (z < 0 || z >= rows || !valid[z]) continue;
          const ww = Math.exp((-d * d) / 45),
            c = Math.cos(tau * carrier * d),
            t = Math.sin(tau * carrier * d),
            j = z * 4 + s;
          accR += ww * (c * r[j] + t * i[j]);
          accI += ww * (c * i[j] - t * r[j]);
          sum += ww;
        }
        if (sum) {
          rv.push(accR / sum);
          iv.push(accI / sum);
        }
      }
      rowReal[y] = median(rv);
      rowImag[y] = median(iv);
    }
    // Estimate a local carrier so a drifting wave can be averaged across a wider strip.
    const oldR = rowReal.slice(),
      oldI = rowImag.slice();
    for (let y = 0; y < rows; y++) {
      let cr = 0,
        ci = 0;
      for (let o = -15; o <= 15; o++) {
        const j = y + o;
        if (j <= 0 || j >= rows) continue;
        const ww = Math.exp((-o * o) / 110);
        cr += ww * (oldR[j - 1] * oldR[j] + oldI[j - 1] * oldI[j]);
        ci += ww * (oldR[j - 1] * oldI[j] - oldI[j - 1] * oldR[j]);
      }
      const local = Math.max(
        carrier - 0.025,
        Math.min(carrier + 0.025, Math.atan2(ci, cr) / tau),
      );
      let sr = 0,
        si = 0,
        sw = 0;
      for (let o = -32; o <= 32; o++) {
        const j = y + o;
        if (j < 0 || j >= rows) continue;
        const ww = Math.exp((-o * o) / 240),
          c = Math.cos(tau * local * o),
          t = Math.sin(tau * local * o);
        sr += ww * (c * oldR[j] + t * oldI[j]);
        si += ww * (c * oldI[j] - t * oldR[j]);
        sw += ww;
      }
      rowReal[y] = sr / sw;
      rowImag[y] = si / sw;
    }
    const response = new Float64Array(rows);
    for (let y = 0; y < rows; y++) {
      const l = Math.max(0, y - 1),
        h = Math.min(rows - 1, y + 1);
      const a =
        Math.atan2(
          rowReal[l] * rowImag[h] - rowImag[l] * rowReal[h],
          rowReal[l] * rowReal[h] + rowImag[l] * rowImag[h],
        ) /
        (tau * (h - l));
      response[y] = Math.max(0.32, 1 - sinc(bestFreq) * sinc(a));
    }
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < n; x++) {
        const p = y * pitch + x * stride;
        if (!mask[p] || data[p * 4 + 3] !== 255) continue;
        const delta = Math.max(
          -10,
          Math.min(
            10,
            (rowReal[y] * cosine[x] + rowImag[y] * sine[x]) / response[y],
          ),
        );
        for (let ch = 0; ch < 3; ch++) data[p * 4 + ch] -= delta;
      }
    return true;
  }
  return false;
}
export function suppressCurvedStripes(
  data: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
) {
  if (Math.max(w, h) > 2048 || w * h > 2200000) return false;
  const first = removeAlongAxis(data, mask, w, h, false);
  return removeAlongAxis(data, mask, w, h, true) || first;
}
