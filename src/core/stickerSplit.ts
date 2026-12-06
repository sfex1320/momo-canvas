/** 表情包纯像素拆分；不读取模型、设置或画布状态，Worker 与回退路径共用。 */
import type { ImagePixels } from './imagePixels';
import { pixelGrid } from './gridGeometry';
import { IMAGE_OPAQUE_ALPHA, imagePixelEqual } from './imageAlphaRules';

export type StickerBackground = 'transparent' | 'key';
export type StickerKeyColor = '#00FF00' | '#FF00FF';
export type StickerSplitOptions = { n: number; background: StickerBackground; keyColor?: StickerKeyColor };
export type StickerRect = { x: number; y: number; w: number; h: number };
export type StickerCellPixels = ImagePixels & {
  index: number; rect: StickerRect; offset: { x: number; y: number }; transparentRatio: number;
  edgeChangedPixels: number; edgeMaxDifference: number;
};
export type StickerSplitPixelsResult = {
  method: 'object' | 'grid'; reason?: string; background: StickerBackground; keyColor?: StickerKeyColor; cells: StickerCellPixels[];
};
/** 只允许两像素背景邻域内的去溢色软边变化；绝不放宽不透明核心相等检查。 */
export const STICKER_EDGE_MAX_DIFFERENCE = 224;
export const STICKER_EDGE_MAX_RATIO = .35;
const pixelDistance = (data: Uint8ClampedArray, p: number, key: number[]) => Math.hypot(data[p] - key[0], data[p + 1] - key[1], data[p + 2] - key[2]);
function validate(image: ImagePixels) {
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width < 1 || image.height < 1 || image.data.length !== image.width * image.height * 4) throw Error('表情图片的像素或尺寸无效');
  if (Math.max(image.width, image.height) > 8192 || image.width * image.height > 24_000_000) throw Error('表情图片过大，请先缩小到长边8192像素以内');
}
/** 按整张参考图的可见像素比例选色；绿色区域超过5%时避免把服装或头发当作底色。 */
export function chooseStickerKeyColor(image: ImagePixels): StickerKeyColor {
  validate(image); let green = 0;
  for (let p = 0; p < image.data.length; p += 4) {
    const r = image.data[p] / 255, g = image.data[p + 1] / 255, b = image.data[p + 2] / 255, max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
    if (image.data[p + 3] < 16 || max === 0 || delta / max < .35 || max !== g || !delta) continue;
    const hue = 60 * ((b - r) / delta + 2);
    if (hue >= 75 && hue <= 165) green++;
  }
  return green > image.width * image.height * .05 ? '#FF00FF' : '#00FF00';
}
/** 同等键色去底：先清除键色（包括封闭孔），只对邻近背景的色溢作局部去混色。 */
function foregroundPixels(image: ImagePixels, options: StickerSplitOptions): ImagePixels {
  const { width: w, height: h, data: original } = image, data = original.slice();
  if (options.background === 'transparent') {
    for (let p = 3; p < data.length; p += 4) if (data[p] < 16) data[p] = 0;
    return { width: w, height: h, data };
  }
  const key = options.keyColor === '#FF00FF' ? [255, 0, 255] : [0, 255, 0], background = new Uint8Array(w * h);
  const chroma = (p: number) => options.keyColor === '#FF00FF' ? Math.min(original[p], original[p + 2]) - original[p + 1] : original[p + 1] - Math.max(original[p], original[p + 2]);
  for (let p = 0; p < background.length; p++) if (original[p * 4 + 3] < 16 || pixelDistance(original, p * 4, key) <= 24) { background[p] = 1; data[p * 4 + 3] = 0; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const pixel = y * w + x, p = pixel * 4;
    if (background[pixel] || chroma(p) <= 12) continue;
    let nearBackground = false;
    for (let dy = -2; dy <= 2 && !nearBackground; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && background[(y + dy) * w + x + dx]) { nearBackground = true; break; }
    }
    if (!nearBackground) continue;
    let best = -1, bestDistance = Infinity;
    const distance = pixelDistance(original, p, key);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
      const q = ((y + dy) * w + x + dx) * 4, d = dx * dx + dy * dy;
      if (original[q + 3] === 255 && chroma(q) < chroma(p) * .65 && pixelDistance(original, q, key) > distance + 16 && d < bestDistance) { best = q; bestDistance = d; }
    }
    let alpha = 1;
    if (best >= 0) {
      let dot = 0, norm = 0;
      for (let c = 0; c < 3; c++) { const v = original[best + c] - key[c]; dot += (original[p + c] - key[c]) * v; norm += v * v; }
      alpha = norm ? Math.max(0, Math.min(1, dot / norm)) : 1;
    } else if (distance < 64) alpha = Math.max(0, (distance - 24) / 40);
    if (alpha >= .995) continue;
    data[p + 3] = Math.min(254, Math.round(original[p + 3] * alpha));
    if (data[p + 3] < 16) { data[p + 3] = 0; continue; }
    for (let c = 0; c < 3; c++) {
      const unspilled = Math.round((original[p + c] - (1 - alpha) * key[c]) / alpha);
      data[p + c] = Math.max(original[p + c] - STICKER_EDGE_MAX_DIFFERENCE, Math.min(original[p + c] + STICKER_EDGE_MAX_DIFFERENCE, unspilled));
    }
  }
  return { width: w, height: h, data };
}
// 只去除不足16像素的零星连通块；固定面积不会随高清整图一起抬高而吞掉小装饰。
const MIN_COMPONENT_PIXELS = 16;
type Component = { id: number; count: number; cell: number; rect: StickerRect; subject: boolean };
function components(image: ImagePixels, n: number) {
  const { width: w, height: h, data } = image, labels = new Int32Array(w * h), queue = new Int32Array(w * h), blocks: Component[] = [];
  let id = 0;
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] || data[start * 4 + 3] < 16) continue;
    let head = 0, tail = 1, left = w, top = h, right = 0, bottom = 0, sumX = 0, sumY = 0;
    labels[start] = ++id; queue[0] = start;
    while (head < tail) {
      const pixel = queue[head++], x = pixel % w, y = Math.floor(pixel / w);
      sumX += x + .5; sumY += y + .5; left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if ((!dx && !dy) || xx < 0 || xx >= w || yy < 0 || yy >= h) continue;
        const q = yy * w + xx;
        if (!labels[q] && data[q * 4 + 3] >= 16) { labels[q] = id; queue[tail++] = q; }
      }
    }
    if (tail >= MIN_COMPONENT_PIXELS) blocks.push({ id, count: tail, subject: tail >= Math.max(MIN_COMPONENT_PIXELS, w * h * .0005), cell: Math.min(n - 1, Math.floor(sumY / tail * n / h)) * n + Math.min(n - 1, Math.floor(sumX / tail * n / w)), rect: { x: left, y: top, w: right - left + 1, h: bottom - top + 1 } });
  }
  return { labels, blocks };
}
const intersects = (a: StickerRect, b: StickerRect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const mergeRect = (a: StickerRect | undefined, b: StickerRect): StickerRect => a ? {
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
  w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y),
} : { ...b };
const rectDistanceSquared = (a: StickerRect, b: StickerRect) => Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w) ** 2 + Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h) ** 2;
/** 小块默认归质心格；只参考主体外框，不让先处理的装饰牵动后续归属。 */
function decorationCell(block: Component, subjects: Array<StickerRect | undefined>, grid: StickerRect[], n: number) {
  const own = subjects[block.cell], ownDistance = own ? rectDistanceSquared(block.rect, own) : Infinity;
  let overlapCell = block.cell, overlap = own ? intersects(block.rect, own) : 0, nearestCell = block.cell, nearestDistance = ownDistance;
  for (let i = 0; i < subjects.length; i++) {
    const subject = subjects[i];
    if (!subject || Math.abs(i % n - block.cell % n) > 1 || Math.abs(Math.floor(i / n) - Math.floor(block.cell / n)) > 1) continue;
    const area = intersects(block.rect, subject), distance = rectDistanceSquared(block.rect, subject);
    // 重叠最多的主体优先；同等重叠或距离均保留质心格。
    if (area > overlap) { overlap = area; overlapCell = i; }
    if (distance < nearestDistance) { nearestDistance = distance; nearestCell = i; }
  }
  if (overlap) return overlapCell;
  // 格间空白的小块仅在明显更近时转邻格：距离不超过本格的一半，且在一格短边的1/4以内。
  const cell = grid[block.cell], maxGap = Math.min(cell.w, cell.h) / 4;
  return nearestCell !== block.cell && nearestDistance <= maxGap ** 2 && nearestDistance * 4 <= ownDistance ? nearestCell : block.cell;
}
/** 主体决定缺格与越格，小装饰参与外框并保留原像素；异常时整张退回等分。 */
export function splitStickerPixels(image: ImagePixels, options: StickerSplitOptions): StickerSplitPixelsResult {
  validate(image);
  if (![3, 4].includes(options.n)) throw Error('表情宫格只支持3×3或4×4');
  if (image.width < options.n || image.height < options.n) throw Error('表情图片尺寸不足，无法切出完整宫格');
  if (!['transparent', 'key'].includes(options.background)) throw Error('表情背景须为透明或纯色去底');
  if (options.keyColor !== undefined && !['#00FF00', '#FF00FF'].includes(options.keyColor)) throw Error('表情键色须为纯绿或品红');
  const n = options.n, normalized = { ...options, ...(options.background === 'key' ? { keyColor: options.keyColor ?? '#00FF00' } : {}) }, cleaned = foregroundPixels(image, normalized);
  const grid = pixelGrid(image.width, image.height, Array.from({ length: n - 1 }, (_, i) => (i + 1) / n), Array.from({ length: n - 1 }, (_, i) => (i + 1) / n));
  const { labels, blocks } = components(cleaned, n), subjects: Array<StickerRect | undefined> = Array(n * n);
  for (const block of blocks) if (block.subject) subjects[block.cell] = mergeRect(subjects[block.cell], block.rect);
  let reason: string | undefined;
  for (let i = 0; i < subjects.length && !reason; i++) {
    const bound = subjects[i];
    if (!bound) reason = `第 ${i + 1} 格没找到表情`;
    else if (grid.some((cell, j) => j !== i && intersects(bound, cell) > cell.w * cell.h * .25)) reason = `第 ${i + 1} 格的表情明显越过格界`;
  }
  const bounds: Array<StickerRect | undefined> = Array(n * n), owners = new Map<number, number>();
  for (const block of blocks) {
    const cell = block.subject ? block.cell : decorationCell(block, subjects, grid, n);
    owners.set(block.id, cell); bounds[cell] = mergeRect(bounds[cell], block.rect);
  }
  const method = reason ? 'grid' : 'object';
  const cells = grid.map((cell, index): StickerCellPixels => {
    let rect: StickerRect = { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
    if (method === 'object') {
      const b = bounds[index]!, px = Math.max(1, Math.ceil(b.w * .06)), py = Math.max(1, Math.ceil(b.h * .06));
      const x = Math.max(0, b.x - px), y = Math.max(0, b.y - py);
      rect = { x, y, w: Math.min(image.width, b.x + b.w + px) - x, h: Math.min(image.height, b.y + b.h + py) - y };
    }
    const side = Math.max(rect.w, rect.h), offset = { x: Math.floor((side - rect.w) / 2), y: Math.floor((side - rect.h) / 2) }, data = new Uint8ClampedArray(side * side * 4);
    let edgeChangedPixels = 0, edgeMaxDifference = 0, transparentPixels = side * side;
    for (let y = 0; y < rect.h; y++) for (let x = 0; x < rect.w; x++) {
      const sourcePixel = (rect.y + y) * image.width + rect.x + x, q = sourcePixel * 4, p = ((offset.y + y) * side + offset.x + x) * 4;
      if (method === 'object' && owners.get(labels[sourcePixel]) !== index) continue;
      data.set(cleaned.data.subarray(q, q + 4), p);
      if (data[p + 3] >= IMAGE_OPAQUE_ALPHA) transparentPixels--;
      if (data[p + 3] > 0 && data[p + 3] < 255) {
        let difference = 0;
        for (let c = 0; c < 3; c++) difference = Math.max(difference, Math.abs(data[p + c] - image.data[q + c]));
        if (difference || data[p + 3] !== image.data[q + 3]) { edgeChangedPixels++; edgeMaxDifference = Math.max(edgeMaxDifference, difference); }
      }
    }
    return { index, rect, offset, width: side, height: side, data, transparentRatio: transparentPixels / (side * side), edgeChangedPixels, edgeMaxDifference };
  });
  return { method, ...(reason ? { reason } : {}), background: options.background, ...(normalized.keyColor && options.background === 'key' ? { keyColor: normalized.keyColor } : {}), cells };
}

/** 从原图重算裁片，检查真实输出；不相信保存的裁切框、透明比例或通过标记。 */
export function inspectStickerPixels(source: ImagePixels, outputs: ImagePixels[], options: StickerSplitOptions) {
  const expected = splitStickerPixels(source, options);
  const rows = expected.cells.map((cell, i) => {
    const actual = outputs[i], dimensionsPassed = !!actual && actual.width === cell.width && actual.height === cell.height && actual.data.length === cell.data.length;
    let pixelsEqual = dimensionsPassed, corePixelsEqual = dimensionsPassed, corePixelCount = 0, transparentPixels = 0, edgeChangedPixels = 0, edgeMaxDifference = 0, edgePassed = dimensionsPassed;
    if (dimensionsPassed) for (let p = 0; p < cell.data.length; p += 4) {
      const alpha = cell.data[p + 3], actualAlpha = actual.data[p + 3];
      if (actualAlpha < IMAGE_OPAQUE_ALPHA) transparentPixels++;
      if (alpha >= IMAGE_OPAQUE_ALPHA) {
        corePixelCount++;
        if (!imagePixelEqual(cell.data, actual.data, p)) { pixelsEqual = false; corePixelsEqual = false; }
      } else if (!alpha) { if (actualAlpha !== 0) { pixelsEqual = false; edgePassed = false; } }
      else {
        // 软边与近不透明核心沿用同一预乘往返规则；Alpha 始终精确相等。
        if (!imagePixelEqual(cell.data, actual.data, p)) { pixelsEqual = false; edgePassed = false; }
        const local = p / 4, x = local % cell.width - cell.offset.x, y = Math.floor(local / cell.width) - cell.offset.y;
        const q = ((cell.rect.y + y) * source.width + cell.rect.x + x) * 4;
        let difference = 0;
        for (let c = 0; c < 3; c++) {
          difference = Math.max(difference, Math.abs(actual.data[p + c] - source.data[q + c]));
        }
        if (difference || actualAlpha !== source.data[q + 3]) { edgeChangedPixels++; edgeMaxDifference = Math.max(edgeMaxDifference, difference); }
      }
    }
    if (!corePixelCount) { pixelsEqual = false; corePixelsEqual = false; }
    const transparentRatio = dimensionsPassed ? transparentPixels / (actual.width * actual.height) : 0;
    edgePassed = edgePassed && edgeChangedPixels <= cell.width * cell.height * STICKER_EDGE_MAX_RATIO && edgeMaxDifference <= STICKER_EDGE_MAX_DIFFERENCE;
    return { width: cell.width, height: cell.height, dimensionsPassed, pixelsEqual, corePixelsEqual, corePixelCount, transparentRatio, transparentPassed: transparentRatio > 0, edgeChangedPixels, edgeMaxDifference, edgePassed, rect: cell.rect, offset: cell.offset };
  });
  return { countPassed: outputs.length === expected.cells.length, method: expected.method, ...(expected.reason ? { reason: expected.reason } : {}), background: expected.background, ...(expected.keyColor ? { keyColor: expected.keyColor } : {}), outputs: rows };
}
