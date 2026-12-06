/** Bilinear sampling with a replicated boundary. Inputs use a single channel. */
function sample(src: Float32Array, w: number, h: number, x: number, y: number): number {
  x = Math.min(w - 1, Math.max(0, x));
  y = Math.min(h - 1, Math.max(0, y));
  const left = Math.floor(x), top = Math.floor(y), right = Math.min(left + 1, w - 1);
  const row = top * w, next = Math.min(top + 1, h - 1) * w;
  const fx = x - left, fy = y - top;
  const a = src[row + left] * (1 - fx) + src[row + right] * fx;
  const b = src[next + left] * (1 - fx) + src[next + right] * fx;
  return a + (b - a) * fy;
}

type LocalMean = (src: Float32Array, w: number, h: number, radius: number) => Float32Array;

function alongStroke(src: Float32Array, w: number, h: number, scale: number, mean: LocalMean) {
  const xx = new Float32Array(src.length), xy = new Float32Array(src.length);
  const soft = mean(src, w, h, 1);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, dx = soft[i + 1] - soft[i - 1], dy = soft[i + w] - soft[i - w];
    xx[i] = dx * dx - dy * dy;
    xy[i] = 2 * dx * dy;
  }
  const radius = Math.max(1, Math.round(2.5 * scale));
  const a = mean(xx, w, h, radius), b = mean(xy, w, h, radius);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, normal = .5 * Math.atan2(b[i], a[i]);
    const tx = -Math.sin(normal) * scale, ty = Math.cos(normal) * scale;
    out[i] = .30 * src[i]
      + .23 * (sample(src, w, h, x + tx, y + ty) + sample(src, w, h, x - tx, y - ty))
      + .12 * (sample(src, w, h, x + 2.6 * tx, y + 2.6 * ty) + sample(src, w, h, x - 2.6 * tx, y - 2.6 * ty));
  }
  return out;
}

/** A sliding square support window tolerates the sub-pixel displacement of a lower-resolution edge. */
function localMax(src: Float32Array, w: number, h: number, radius: number) {
  const across = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    for (let dx = Math.max(0, x - radius); dx <= Math.min(w - 1, x + radius); dx++) across[i] = Math.max(across[i], src[y * w + dx]);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    for (let dy = Math.max(0, y - radius); dy <= Math.min(h - 1, y + radius); dy++) out[i] = Math.max(out[i], across[dy * w + x]);
  }
  return out;
}

function acceptedStrokes(ink: Float32Array, w: number, h: number, scale: number, backboneOnly: boolean) {
  const visited = new Uint8Array(ink.length), mask = new Float32Array(ink.length), queue = new Int32Array(ink.length);
  const threshold = backboneOnly ? 45 : 35;
  for (let seed = 0; seed < ink.length; seed++) {
    if (visited[seed] || ink[seed] < threshold) continue;
    queue[0] = seed; visited[seed] = 1;
    let count = 1, left = w, right = 0, top = h, bottom = 0, peak = 0;
    for (let head = 0; head < count; head++) {
      const i = queue[head], x = i % w, y = Math.floor(i / w);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); peak = Math.max(peak, ink[i]);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        const q = yy * w + xx;
        if (!visited[q] && ink[q] >= threshold) { visited[q] = 1; queue[count++] = q; }
      }
    }
    const span = Math.max(right - left + 1, bottom - top + 1), area = count / (scale * scale);
    const long = span >= 14 * scale && area >= 13 && peak >= threshold + 18;
    const compact = span >= 5 * scale && area >= 18 && peak >= threshold + 49;
    const darkDot = area >= 12 && peak >= threshold + 100;
    const keep = backboneOnly ? span > 27 * scale && area > 47 : long || compact || darkDot;
    if (keep) for (let i = 0; i < count; i++) mask[queue[i]] = 1;
  }
  return backboneOnly ? mask : localMax(mask, w, h, 1);
}

export function reducedLuma(src: Float32Array, w: number, h: number) {
  const width = Math.max(1, Math.ceil(w / 2)), height = Math.max(1, Math.ceil(h / 2)), data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 2 * y * w + 2 * x, next = Math.min(2 * y + 1, h - 1) * w + 2 * x, step = 2 * x + 1 < w ? 1 : 0;
    data[y * width + x] = (src[i] + src[i + step] + src[next] + src[next + step]) * .25;
  }
  return { data, width, height };
}

export function cleanTextureStrokes(detail: Float32Array, low: Float32Array, w: number, h: number, lw: number, lh: number, mean: LocalMean) {
  const scale = Math.max(.35, Math.max(w, h) / 1536);
  const enlarged = new Float32Array(detail.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) enlarged[y * w + x] = sample(low, lw, lh, (x + .5) * lw / w - .5, (y + .5) * lh / h - .5);
  const fine = alongStroke(detail, w, h, scale, mean), broad = alongStroke(enlarged, w, h, scale, mean);
  const near = mean(localMax(broad, w, h, Math.max(1, Math.round(3 * scale))), w, h, 1), ceiling = localMax(fine, w, h, 1);
  for (let i = 0; i < detail.length; i++) {
    const support = Math.max(0, Math.min(1, (near[i] - 15) / 66));
    detail[i] = Math.max(fine[i] * (.18 + .82 * support), Math.min(.54 * broad[i], .80 * ceiling[i]));
  }
  const mask = acceptedStrokes(detail, w, h, scale, false), backbone = acceptedStrokes(fine, w, h, scale, true);
  const rgba = new Uint8ClampedArray(detail.length * 4);
  for (let i = 0; i < detail.length; i++) {
    const cleaned = Math.max(0, Math.min(221, (detail[i] * mask[i] - 26) * 221 / 148));
    const preserved = backbone[i] * .87 * Math.max(0, Math.min(210, (fine[i] - 29) * 1.57));
    const ink = Math.max(cleaned, preserved);
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = 255 - ink;
    rgba[4 * i + 3] = 255;
  }
  return rgba;
}
