import {alphaBounds, sheetReferenceBounds} from './partsAssemble';
import type {PixelBounds, SheetBackground} from './partsAssemble';

type Pixels = {data: Uint8ClampedArray; width: number; height: number};
type Reference = Pixels & {background: SheetBackground};
const fallbackNotice = '未能取得总稿轮廓，抠底可能不准';
const distance = (data: Uint8ClampedArray, p: number, key: number[]) =>
  (data[p] - key[0]) ** 2 + (data[p + 1] - key[1]) ** 2 + (data[p + 2] - key[2]) ** 2;
function validate({data, width, height}: Pixels) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || data.length !== width * height * 4)
    throw Error('抠底像素或尺寸无效');
}
/** 只从有像素的四边取众数色；透明像素的 RGB 不是底色证据。 */
export function samplePartEdgeColor(image: Pixels): [number, number, number] | null {
  validate(image);
  const {data, width: w, height: h} = image, buckets = new Map<number, {n: number; r: number; g: number; b: number}>();
  const add = (pixel: number) => {
    const p = pixel * 4;
    if (!data[p + 3]) return;
    const key = (data[p] >> 4) * 256 + (data[p + 1] >> 4) * 16 + (data[p + 2] >> 4);
    const b = buckets.get(key) ?? {n: 0, r: 0, g: 0, b: 0};
    b.n++; b.r += data[p]; b.g += data[p + 1]; b.b += data[p + 2]; buckets.set(key, b);
  };
  for (let x = 0; x < w; x += 4) {add(x); add((h - 1) * w + x);}
  for (let y = 0; y < h; y += 4) {add(y * w); add(y * w + w - 1);}
  let best: {n: number; r: number; g: number; b: number} | undefined;
  for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
  return best ? [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)] : null;
}
/** 四连通背景泛洪；软边不参与通路，封闭底色孔自然留在补集中。 */
function flood(w: number, h: number, accepts: (p: number) => boolean) {
  const mask = new Uint8Array(w * h), queue = new Int32Array(mask.length);
  let head = 0, tail = 0;
  const add = (p: number) => {if (!mask[p] && accepts(p)) {mask[p] = 1; queue[tail++] = p;}};
  for (let x = 0; x < w; x++) {add(x); add((h - 1) * w + x);}
  for (let y = 0; y < h; y++) {add(y * w); add(y * w + w - 1);}
  while (head < tail) {
    const p = queue[head++], x = p % w;
    if (x) add(p - 1); if (x + 1 < w) add(p + 1);
    if (p >= w) add(p - w); if (p + w < mask.length) add(p + w);
  }
  return mask;
}
export function partSheetContour(reference: Reference) {
  validate(reference);
  const {data, width: w, height: h, background} = reference;
  const bounds = sheetReferenceBounds(data, w, h, [0, 0, 1, 1], background);
  if (!bounds) return null;
  const outside = flood(w, h, p => {
    const i = p * 4;
    return data[i + 3] < 16 || (background !== 'transparent' && background !== null &&
      Math.max(Math.abs(data[i] - background[0]), Math.abs(data[i + 1] - background[1]), Math.abs(data[i + 2] - background[2])) <= 10);
  });
  return {mask: outside.map(v => v ? 0 : 1), bounds, width: w, height: h};
}
/** 逐轴贴合紧框后作可分离膨胀，给模型重绘的轮廓偏差留出余量。 */
function mappedContour(contour: NonNullable<ReturnType<typeof partSheetContour>>, target: PixelBounds, w: number, h: number, foreground?: Uint8Array) {
  const mask = new Uint8Array(w * h), {bounds: ref} = contour;
  for (let y = target.y; y < target.y + target.h; y++) for (let x = target.x; x < target.x + target.w; x++) {
    const sx = Math.min(ref.x + ref.w - 1, Math.floor(ref.x + (x + .5 - target.x) * ref.w / target.w));
    const sy = Math.min(ref.y + ref.h - 1, Math.floor(ref.y + (y + .5 - target.y) * ref.h / target.h));
    mask[y * w + x] = contour.mask[sy * contour.width + sx];
  }
  // 裁片可能连着邻件；按高清逐行前景跨度收紧对位，不用背景泛洪裁剪核心。
  // 两侧之间的近底色面板全部保留；整行没有颜色证据时仍沿用总稿。
  if (foreground) for (let y = target.y; y < target.y + target.h; y++) {
    let left = w, right = -1;
    for (let x = target.x; x < target.x + target.w; x++) if (foreground[y * w + x]) {left = Math.min(left, x); right = x;}
    if (right < 0) continue;
    for (let x = target.x; x < left; x++) mask[y * w + x] = 0;
    for (let x = right + 1; x < target.x + target.w; x++) mask[y * w + x] = 0;
  }
  const radius = Math.max(6, Math.round(Math.max(w, h) * .015)), horizontal = new Uint8Array(mask.length), expanded = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < Math.min(w, radius); x++) sum += mask[y * w + x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) sum += mask[y * w + x + radius];
      if (x - radius - 1 >= 0) sum -= mask[y * w + x - radius - 1];
      horizontal[y * w + x] = sum ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y < Math.min(h, radius); y++) sum += horizontal[y * w + x];
    for (let y = 0; y < h; y++) {
      if (y + radius < h) sum += horizontal[(y + radius) * w + x];
      if (y - radius - 1 >= 0) sum -= horizontal[(y - radius - 1) * w + x];
      expanded[y * w + x] = sum ? 1 : 0;
    }
  }
  return {mask, expanded};
}
/** 方形可分离腐蚀；画外按零处理，不让贴边轮廓保留虚假的核心。 */
function erodeContour(mask: Uint8Array, w: number, h: number, radius: number) {
  const horizontal = new Uint8Array(mask.length), core = new Uint8Array(mask.length), size = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < Math.min(w, radius); x++) sum += mask[y * w + x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) sum += mask[y * w + x + radius];
      if (x - radius - 1 >= 0) sum -= mask[y * w + x - radius - 1];
      horizontal[y * w + x] = x >= radius && x + radius < w && sum === size ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y < Math.min(h, radius); y++) sum += horizontal[y * w + x];
    for (let y = 0; y < h; y++) {
      if (y + radius < h) sum += horizontal[(y + radius) * w + x];
      if (y - radius - 1 >= 0) sum -= horizontal[(y - radius - 1) * w + x];
      core[y * w + x] = y >= radius && y + radius < h && sum === size ? 1 : 0;
    }
  }
  return core;
}
function partCleanProtection(image: Pixels, reference?: Reference, coreEnabled = true, keyColor?: [number, number, number]) {
  const {width: w, height: h, data: original} = image;
  // 显式键色只替代高清底色证据，轮廓对位与核心保护仍走同一算法。
  const key = keyColor?.length === 3 && keyColor.every(v => Number.isFinite(v) && v >= 0 && v <= 255) ? keyColor : samplePartEdgeColor(image);
  const contour = reference ? partSheetContour(reference) : null;
  let foreground: PixelBounds | null = null;
  if (contour) {
    if (original.some((value, i) => i % 4 === 3 && value < 16)) foreground = alphaBounds(original, w, h);
    else if (key) {
      const visible = original.slice();
      for (let p = 0; p < visible.length; p += 4) if (distance(original, p, key) <= 24 ** 2) visible[p + 3] = 0;
      foreground = alphaBounds(visible, w, h);
    }
  }
  const barrier = key && contour && foreground ? new Uint8Array(w * h) : undefined;
  if (barrier && key) for (let p = 0; p < barrier.length; p++) barrier[p] = original[p * 4 + 3] >= 16 && distance(original, p * 4, key) > 24 ** 2 ? 1 : 0;
  const mapped = contour && foreground ? mappedContour(contour, foreground, w, h, barrier) : undefined;
  let protectedPixels = mapped?.expanded, core: Uint8Array | undefined, coreRadius = 0;
  if (mapped && coreEnabled) {
    // 核心只取膨胀前同一掩码；宽断口即使被硬泛洪穿透，也不能挖空内部。
    coreRadius = Math.max(8, Math.round(Math.max(w, h) * .03));
    core = erodeContour(mapped.mask, w, h, coreRadius);
    if (!core.some(Boolean)) {
      coreRadius = Math.max(1, Math.round(Math.max(w, h) * .01));
      core = erodeContour(mapped.mask, w, h, coreRadius);
      if (!core.some(Boolean)) {core = undefined; coreRadius = 0;}
    }
  }
  if (protectedPixels && barrier) {
    // 边带沿高清硬背景校准；先闭合一像素缝隙，再填孔，核心始终取并集。
    const sealed = barrier.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (!barrier[p] && ((barrier[p - 1] && barrier[p + 1]) || (barrier[p - w] && barrier[p + w]))) sealed[p] = 1;
    }
    const outside = flood(w, h, p => !sealed[p]);
    protectedPixels = protectedPixels.map((v, p) => core?.[p] || (v && !outside[p]) ? 1 : 0);
  }
  return {key, protectedPixels, core, coreRadius};
}
function cleanPartPixelsInternal(image: Pixels, reference?: Reference, coreEnabled = true, keyColor?: [number, number, number]) {
  validate(image);
  const {key, protectedPixels} = partCleanProtection(image, reference, coreEnabled, keyColor);
  const {width: w, height: h, data: original} = image, data = original.slice();
  const usedReference = !!protectedPixels, notice = usedReference ? undefined : fallbackNotice;
  if (!key) return {data, width: w, height: h, usedReference, notice};
  const hard = 24 ** 2, soft = 40 ** 2;
  const cleared = flood(w, h, p => !protectedPixels?.[p] && (!original[p * 4 + 3] || distance(original, p * 4, key) <= hard));
  for (let p = 0; p < cleared.length; p++) {
    if (protectedPixels?.[p] || !original[p * 4 + 3]) continue;
    if (cleared[p]) {data[p * 4 + 3] = 0; continue;}
    const x = p % w;
    if (!(x > 0 && cleared[p - 1]) && !(x + 1 < w && cleared[p + 1]) && !(p >= w && cleared[p - w]) && !(p + w < cleared.length && cleared[p + w])) continue;
    const d = distance(original, p * 4, key);
    if (d > hard && d < soft) data[p * 4 + 3] = Math.round(original[p * 4 + 3] * (d - hard) / (soft - hard));
  }
  return {data, width: w, height: h, usedReference, notice};
}
/** 纯像素抠底：核心及校准后的轮廓内 RGBA 原样保留，外缘硬清除与柔边不变。 */
export function cleanPartPixels(image: Pixels, reference?: Reference, keyColor?: [number, number, number]) {
  return cleanPartPixelsInternal(image, reference, true, keyColor);
}
