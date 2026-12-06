/** Clean the selected background in straight-channel RGBA. Fully transparent,
 * translucent and unselected pixels never contribute colour to the estimate.
 * All estimates are derived before writing back to the input. */
export function repairMaskedBackgroundTone(
  data: Uint8ClampedArray, weights: Uint8Array, width: number, height: number,
): boolean {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height !== weights.length ||
      data.length !== weights.length * 4) throw new Error('背景选区与图像尺寸不一致');

  let left = width, top = height, right = -1, bottom = -1;
  for (let p = 0; p < weights.length; p++) {
    if (!weights[p] || data[4 * p + 3] !== 255) continue;
    const x = p % width, y = Math.floor(p / width);
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (right <= left || bottom <= top) return false;

  const step = Math.max(2, Math.min(6, Math.round(Math.max(width, height) / 960)));
  const w = Math.ceil((right - left + 1) / step), h = Math.ceil((bottom - top + 1) / step);
  const raw = new Float32Array(w * h * 4);
  const edges = new Uint8Array(w * h);
  const transitions = new Uint32Array((w + 1) * (h + 1));
  for (let y = top; y <= bottom; y++) {
    const row = Math.floor((y - top) / step) * w;
    for (let x = left, p = y * width + x; x <= right; x++, p++) {
      const a = weights[p] / 255, i = p * 4;
      if (!a || data[i + 3] !== 255) continue;
      const j = 4 * (row + Math.floor((x - left) / step));
      for (let c = 0; c < 3; c++) raw[j + c] += data[i + c] * a;
      raw[j + 3] += a;
      let jump = 0;
      if (x < right && weights[p + 1] && data[i + 7] === 255) {
        for (let c = 0; c < 3; c++) jump = Math.max(jump, Math.abs(data[i + c] - data[i + 4 + c]));
      }
      if (y < bottom && weights[p + width] && data[i + width * 4 + 3] === 255) {
        for (let c = 0; c < 3; c++) jump = Math.max(jump, Math.abs(data[i + c] - data[i + width * 4 + c]));
      }
      if (jump >= 16) edges[j / 4] = 1;
      else if (jump >= 3) transitions[j / 4 + Math.floor((y - top) / step) + w + 2]++;
    }
  }
  for (let j = 0; j < raw.length; j += 4) {
    if (raw[j + 3]) for (let c = 0; c < 3; c++) raw[j + c] /= raw[j + 3];
  }
  // The common one-code transitions of a clean 8-bit gradient require no
  // repair. Wider surroundings let us detect boundaries of coarse bands as
  // well as weak colour/noise transitions within apparently flat paint.
  const stride = w + 1;
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      const i = y * stride + x;
      rowSum += transitions[i];
      transitions[i] = transitions[i - stride] + rowSum;
    }
  }
  const active = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - 12), x1 = Math.min(w, x + 13);
    const y0 = Math.max(0, y - 12), y1 = Math.min(h, y + 13);
    const count = transitions[y1 * stride + x1] - transitions[y1 * stride + x0] -
      transitions[y0 * stride + x1] + transitions[y0 * stride + x0];
    if (count < 3) continue;
    let strongEdge = false;
    for (let yy = Math.max(0, y - 1); !strongEdge && yy <= Math.min(h - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        if (edges[yy * w + xx]) { strongEdge = true; break; }
      }
    }
    if (strongEdge) continue;
    // Low-contrast silhouettes can span many pixels in mist. Measure the
    // broad slope independently of the one-pixel jumps used above.
    let broadSlope = 0;
    for (const [dx, dy] of [[2, 0], [0, 2]]) {
      if (x < dx || y < dy || x + dx >= w || y + dy >= h) continue;
      const a = 4 * ((y - dy) * w + x - dx);
      const b = 4 * ((y + dy) * w + x + dx);
      if (!raw[a + 3] || !raw[b + 3]) continue;
      const slope = .299 * (raw[a] - raw[b]) + .587 * (raw[a+1] - raw[b+1]) + .114 * (raw[a+2] - raw[b+2]);
      broadSlope = Math.max(broadSlope, Math.abs(slope));
    }
    const density = count / ((x1 - x0) * (y1 - y0) * step * step);
    const evidence = Math.min(1, density / .025);
    const contour = Math.max(0, Math.min(1, (5 - broadSlope) / 3));
    active[y * w + x] = Math.round(255 * evidence * contour);
  }

  // Opposite samples predict the centre of a linear ramp exactly. At a
  // silhouette or a bend in a cloud, their midpoint disagrees with the local
  // colour, so discard that pair. Multiple spans reach across quantized steps.
  const fitted = raw.slice();
  const spans = [1, 3, 7, 13, 23], dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (!raw[i + 3] || !active[i / 4]) continue;
    let r = raw[i], g = raw[i + 1], b = raw[i + 2], sum = 1;
    for (const span of spans) for (const [dx, dy] of dirs) {
      const sx = dx * span, sy = dy * span;
      if (x < sx || x + sx >= w || y < Math.abs(sy) || y + Math.abs(sy) >= h) continue;
      const offset = 4 * (sy * w + sx), a = i - offset, z = i + offset;
      if (!raw[a + 3] || !raw[z + 3]) continue;
      const red = (raw[a] + raw[z]) * .5;
      const green = (raw[a + 1] + raw[z + 1]) * .5;
      const blue = (raw[a + 2] + raw[z + 2]) * .5;
      const bend = Math.max(Math.abs(red - raw[i]), Math.abs(green - raw[i + 1]), Math.abs(blue - raw[i + 2]));
      if (bend >= 11) continue;
      const contrast = Math.max(Math.abs(raw[a] - raw[z]), Math.abs(raw[a + 1] - raw[z + 1]), Math.abs(raw[a + 2] - raw[z + 2]));
      const confidence = Math.max(0, 1 - contrast / (20 + span)) * (1 - (bend / 11) ** 2) ** 2;
      r += confidence * red; g += confidence * green; b += confidence * blue;
      sum += confidence;
    }
    fitted[i] = r / sum; fitted[i + 1] = g / sum; fitted[i + 2] = b / sum;
  }

  const centerX = (Math.min(step, right - left + 1) - 1) / 2;
  const centerY = (Math.min(step, bottom - top + 1) - 1) / 2;
  let changed = false;
  for (let y = top; y <= bottom; y++) {
    const gy = Math.max(0, Math.min(h - 1, (y - top - centerY) / step)), y0 = Math.floor(gy);
    const row0 = 4 * y0 * w, row1 = 4 * Math.min(h - 1, y0 + 1) * w, fy = gy - y0;
    for (let x = left, p = y * width + x; x <= right; x++, p++) {
      const i = p * 4;
      if (!weights[p] || data[i + 3] !== 255) continue;
      const strength = active[Math.floor((y - top) / step) * w + Math.floor((x - left) / step)] / 255;
      if (!strength) continue;
      const gx = Math.max(0, Math.min(w - 1, (x - left - centerX) / step)), x0 = Math.floor(gx);
      const x1 = 4 * Math.min(w - 1, x0 + 1), fx = gx - x0;
      const a = row0 + 4 * x0, b = row0 + x1, c = row1 + 4 * x0, d = row1 + x1;
      const wa = raw[a + 3] ? (1 - fx) * (1 - fy) : 0, wb = raw[b + 3] ? fx * (1 - fy) : 0;
      const wc = raw[c + 3] ? (1 - fx) * fy : 0, wd = raw[d + 3] ? fx * fy : 0;
      const sum = wa + wb + wc + wd;
      if (!sum) continue;
      const red = (wa * fitted[a] + wb * fitted[b] + wc * fitted[c] + wd * fitted[d]) / sum - data[i];
      const green = (wa * fitted[a + 1] + wb * fitted[b + 1] + wc * fitted[c + 1] + wd * fitted[d + 1]) / sum - data[i + 1];
      const blue = (wa * fitted[a + 2] + wb * fitted[b + 2] + wc * fitted[c + 2] + wd * fitted[d + 2]) / sum - data[i + 2];
      const distance = Math.max(Math.abs(red), Math.abs(green), Math.abs(blue));
      const mix = Math.min(1, (16 - distance) / 9) * weights[p] / 255 * strength;
      if (mix <= 0) continue;
      const beforeR = data[i], beforeG = data[i + 1], beforeB = data[i + 2];
      data[i] += mix * red; data[i + 1] += mix * green; data[i + 2] += mix * blue;
      if (data[i] !== beforeR || data[i + 1] !== beforeG || data[i + 2] !== beforeB) changed = true;
    }
  }
  return changed;
}
