/** 复杂海报分区放大：连续区沿用本地结果，平面区本地几何回渲；不调用云端模型。 */
import type { RasterPixels, StructuredOptions } from './vectorRebuild/structured/types';
import { startStructuredRedraw, releaseStructuredSession } from './vectorRebuild/structured/client';
import { createOffscreenRasterBackend } from './vectorRebuild/structured/backend';
import { renderVectorUpscalePng, measureVectorUpscaleFidelity, VECTOR_UPSCALE_SUITABILITY_LIMITS,
  type VectorUpscaleOptions, type VectorUpscaleFidelity } from './enhanceVector';
import { resizeSeedvrPixels } from './enhanceSeedvrPixels';

export type HybridSegmentation = {
  width: number; height: number; mask: Float32Array; flatRatio: number; continuousRatio: number; elapsedMs: number;
};
export type HybridSeam = { samples: number; localMean: number; compositeMean: number; meanExcess: number; maxExcess: number };
export type HybridArtifacts = {
  lowFrequency: { samples: number; mean: number; peak: number; changedRatio: number };
  blockEdges: { samples: number; persistentPairs: number; addedRatio: number; peak: number };
  passed: boolean; reasons: string[];
};
export type HybridResult = {
  pixels: RasterPixels; maskPreview: RasterPixels; segmentation: HybridSegmentation; usedLocal: boolean; report: string; reportDetail: string;
  metrics: { flatRatio: number; continuousRatio: number; segmentationMs: number; vectorMs: number; composeMs: number;
    checkMs: number; elapsedMs: number; flatFidelity?: VectorUpscaleFidelity; fidelity?: VectorUpscaleFidelity; seam?: HybridSeam; artifacts?: HybridArtifacts };
};
const MIN_FLAT_RATIO = .05;
const SEAM_LIMITS = { mean: 8, peak: 48 } as const;
function valid(image: RasterPixels) {
  if (!Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width < 2 || image.height < 2 ||
      !(image.rgba instanceof Uint8ClampedArray) || image.rgba.length !== image.width * image.height * 4)
    throw Error('分区放大像素尺寸无效');
}
function validMask(mask: Float32Array, width: number, height: number) {
  if (!(mask instanceof Float32Array) || mask.length !== width * height || mask.some(v => !Number.isFinite(v) || v < 0 || v > 1))
    throw Error('分区蒙版无效或尺寸不一致');
}
/** 可分离盒滤波，按实际邻域归一化，边缘不补黑。 */
function boxMean(input: Float32Array, width: number, height: number, radius: number) {
  const row = new Float32Array(input.length), out = new Float32Array(input.length);
  for (let y = 0; y < height; y++) {
    let sum = 0, right = -1, left = 0;
    for (let x = 0; x < width; x++) {
      const end = Math.min(width - 1, x + radius), start = Math.max(0, x - radius);
      while (right < end) sum += input[y * width + ++right];
      while (left < start) sum -= input[y * width + left++];
      row[y * width + x] = sum / (end - start + 1);
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0, bottom = -1, top = 0;
    for (let y = 0; y < height; y++) {
      const end = Math.min(height - 1, y + radius), start = Math.max(0, y - radius);
      while (bottom < end) sum += row[++bottom * width + x];
      while (top < start) sum -= row[top++ * width + x];
      out[y * width + x] = sum / (end - start + 1);
    }
  }
  return out;
}

/** 原尺寸滑动窗拟合少色；不再把整张图切成 16px 方格。
 *  浅渐变在整数像素里会出现大量零梯度，JPEG 噪声也会打散方向，不能按弱梯度票数判平面。 */
export function segmentHybrid(source: RasterPixels): HybridSegmentation {
  valid(source);
  if (source.width * source.height > 16_777_216) throw Error('分区原图超过结构化管线 1600 万像素预算');
  const started = performance.now(), { width, height, rgba } = source, hard = new Float32Array(width * height);
  const channels = [0, 1, 2].map(c => boxMean(Float32Array.from(hard, (_, i) => rgba[i * 4 + c]), width, height, 2));
  const coverage = boxMean(Float32Array.from(hard, (_, i) => rgba[i * 4 + 3] >= 128 ? 1 : 0), width, height, 2);
  const sharp = boxMean(Float32Array.from(hard, (_, i) => {
    if (rgba[i * 4 + 3] < 128) return 0;
    for (const j of [i % width + 1 < width ? i + 1 : i, i + width < hard.length ? i + width : i]) {
      if (rgba[j * 4 + 3] >= 128 && [0, 1, 2].some(c => Math.abs(rgba[i * 4 + c] - rgba[j * 4 + c]) >= 18)) return 1;
    }
    return 0;
  }), width, height, 4);
  // 5 点一阶拟合 + 二阶残差，跨度 32/64/128px；先作 5px 均值，消除量化/JPEG 的反向小波动。
  // 通道跨度至少 1.5 级、最大残差 ≤ max(0.65, 跨度×13%)：浅坡也算连续，锐利阶跃不算渐变。
  const gradientAt = (x: number, y: number) => {
    for (const horizontal of [true, false]) for (const requested of [8, 16, 32]) {
      const length = horizontal ? width : height, d = Math.min(requested, Math.floor((length - 1) / 4));
      if (!d) continue;
      const mid = Math.max(2 * d, Math.min(length - 1 - 2 * d, horizontal ? x : y));
      const indices = [-2, -1, 0, 1, 2].map(k => horizontal ? y * width + mid + k * d : (mid + k * d) * width + x);
      if (indices.some(i => coverage[i] < .999)) continue;
      let span = 0, residual = 0;
      for (const channel of channels) {
        const mean = indices.reduce((v, i) => v + channel[i], 0) / 5;
        const slope = indices.reduce((v, i, k) => v + (k - 2) * channel[i], 0) / 10;
        span = Math.max(span, Math.abs(slope) * 4);
        for (let k = 0; k < 5; k++) residual = Math.max(residual, Math.abs(channel[indices[k]] - mean - (k - 2) * slope));
      }
      if (span >= 1.5 && residual <= Math.max(.65, span * .13)) return true;
    }
    return false;
  };
  const counts = new Uint16Array(32768), sums = Array.from({ length: 3 }, () => new Float64Array(32768));
  const squares = Array.from({ length: 3 }, () => new Float64Array(32768)), active = new Set<number>();
  const total = [0, 0, 0], totalSquares = [0, 0, 0]; let count = 0;
  const add = (x: number, y: number, sign: number) => {
    const p = (y * width + x) * 4; if (rgba[p + 3] < 128) return;
    const key = (rgba[p] >> 3) * 1024 + (rgba[p + 1] >> 3) * 32 + (rgba[p + 2] >> 3);
    counts[key] += sign; count += sign; if (counts[key]) active.add(key); else active.delete(key);
    for (let c = 0; c < 3; c++) { const v = rgba[p + c]; sums[c][key] += sign * v; squares[c][key] += sign * v * v; total[c] += sign * v; totalSquares[c] += sign * v * v; }
  };
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 4), bottom = Math.min(height - 1, y + 4);
    for (let yy = top; yy <= bottom; yy++) for (let x = 0; x <= Math.min(4, width - 1); x++) add(x, yy, 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (count && rgba[i * 4 + 3] >= 128) {
        const variance = total.reduce((n, v, c) => n + Math.max(0, totalSquares[c] / count - (v / count) ** 2), 0) / 3;
        if ((variance <= 1 || sharp[i] >= .01) && active.size <= 24 && !gradientAt(x, y)) {
          const keys = [...active].sort((a, b) => counts[b] - counts[a]).slice(0, 4);
          if (keys.reduce((n, k) => n + counts[k], 0) >= count * .9) {
            let error = 0;
            for (const k of active) {
              let best = Infinity;
              for (const color of keys) {
                let e = 0;
                for (let c = 0; c < 3; c++) { const v = sums[c][color] / counts[color]; e += squares[c][k] - 2 * v * sums[c][k] + counts[k] * v * v; }
                best = Math.min(best, e);
              }
              error += Math.max(0, best);
            }
            // 少色是必要条件；低方差不再绕过主色拟合。RMS 2 级容许压缩噪声，不容许连续色阶。
            if (error <= count * 3 * 4) hard[i] = 1;
          }
        }
      }
      for (let yy = top; yy <= bottom; yy++) { if (x >= 4) add(x - 4, yy, -1); if (x + 5 < width) add(x + 5, yy, 1); }
    }
    // 清空本行尾窗，下一行仍从图像左缘起；无跨行/方格状态。
    for (let yy = top; yy <= bottom; yy++) for (let x = Math.max(0, width - 4); x < width; x++) add(x, yy, -1);
  }
  // 只清理原尺寸孤点、小孔；羽化仅位于内容边界内，不模糊整个分类场。
  const cleaned = boxMean(hard, width, height, 1).map(v => v >= .5 ? 1 : 0);
  // 羽化留在平面区内，避免跨真实锐边混合两路不同的边缘采样。
  // 4px 羽化之外另留 2px 原像素支撑，避免矢量在分类边界的抗锯齿被当成新接缝。
  const inner = boxMean(cleaned, width, height, 6).map(v => v >= 1 - 1e-6 ? 1 : 0);
  const mask = boxMean(boxMean(inner, width, height, 2), width, height, 2);
  let flatTotal = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    // 画幅外无几何支撑，保留本地的最外 2px，防止 SVG 画幅抗锯齿引入透明细边。
    if (!rgba[i * 4 + 3] || x < 2 || y < 2 || x >= width - 2 || y >= height - 2) mask[i] = 0;
    flatTotal += mask[i];
  }
  const flatRatio = flatTotal / mask.length;
  return { width, height, mask, flatRatio, continuousRatio: 1 - flatRatio, elapsedMs: performance.now() - started };
}

/** 双线性中心采样的软蒙版，输出端不生成额外整张浮点蒙版。 */
function maskAt(mask: Float32Array, width: number, height: number, x: number, y: number) {
  const px = Math.max(0, Math.min(width - 1, x)), py = Math.max(0, Math.min(height - 1, y));
  const left = Math.floor(px), top = Math.floor(py), fx = px - left, fy = py - top;
  const right = Math.min(width - 1, left + 1), bottom = Math.min(height - 1, top + 1);
  return (mask[top * width + left] * (1 - fx) + mask[top * width + right] * fx) * (1 - fy)
    + (mask[bottom * width + left] * (1 - fx) + mask[bottom * width + right] * fx) * fy;
}
/** 纯合成；两端点逐字节保留，半透明采用预乘 Alpha，避免隐藏 RGB 污染边缘。 */
export function composeHybrid(source: RasterPixels, pixel: RasterPixels, vector: RasterPixels, mask: Float32Array): RasterPixels {
  valid(source); valid(pixel); valid(vector); validMask(mask, source.width, source.height);
  if (pixel.width !== vector.width || pixel.height !== vector.height) throw Error('分区合成两路尺寸不一致');
  const rgba = new Uint8ClampedArray(pixel.rgba.length), sx = source.width / pixel.width, sy = source.height / pixel.height;
  for (let y = 0; y < pixel.height; y++) for (let x = 0; x < pixel.width; x++) {
    const p = (y * pixel.width + x) * 4, m = maskAt(mask, source.width, source.height, (x + .5) * sx - .5, (y + .5) * sy - .5);
    if (m === 0 || m === 1) { rgba.set((m ? vector : pixel).rgba.subarray(p, p + 4), p); continue; }
    const a = pixel.rgba[p + 3] * (1 - m), b = vector.rgba[p + 3] * m, alpha = a + b;
    for (let c = 0; c < 3; c++) rgba[p + c] = alpha ? Math.round((pixel.rgba[p + c] * a + vector.rgba[p + c] * b) / alpha) : 0;
    rgba[p + 3] = Math.round(alpha);
  }
  return { width: pixel.width, height: pixel.height, rgba };
}

/** 沿用矢量四项门槛及 >48 通道差腐蚀核心；蒙版外置回源像素，不计入分母。 */
export function measureHybridFidelity(source: RasterPixels, rendered: RasterPixels, mask?: Float32Array): VectorUpscaleFidelity {
  valid(source); valid(rendered);
  if (!mask) return measureVectorUpscaleFidelity(source, rendered, 1);
  validMask(mask, source.width, source.height);
  if (source.width !== rendered.width || source.height !== rendered.height) throw Error('分区回评尺寸不一致');
  const rgba = rendered.rgba.slice(); let samples = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] > 0) samples++; else rgba.set(source.rgba.subarray(i * 4, i * 4 + 4), i * 4);
  const f = measureVectorUpscaleFidelity(source, { ...rendered, rgba }, 1), ratio = mask.length / (samples || 1);
  return { maeRGB: f.maeRGB * ratio, rmseRGB: f.rmseRGB * Math.sqrt(ratio), corePixels: f.corePixels,
    coreRatio: f.corePixels / (samples || 1), alphaMae: f.alphaMae * ratio };
}
function passed(f: VectorUpscaleFidelity) {
  const t = VECTOR_UPSCALE_SUITABILITY_LIMITS;
  return Object.values(f).every(Number.isFinite) && f.maeRGB <= t.maeRGB && f.rmseRGB <= t.rmseRGB && f.coreRatio <= t.coreRatio && f.alphaMae <= t.alphaMae;
}
/** 在羽化带两侧的邻接像素统计色差；减掉本地已有梯度，避免把真实物件边缘当接缝。 */
export function measureHybridSeam(output: RasterPixels, local: RasterPixels, segmentation: HybridSegmentation): HybridSeam {
  valid(output); valid(local); validMask(segmentation.mask, segmentation.width, segmentation.height);
  if (output.width !== local.width || output.height !== local.height) throw Error('接缝回评尺寸不一致');
  const { mask, width, height } = segmentation, sx = width / output.width, sy = height / output.height;
  let samples = 0, localMean = 0, compositeMean = 0, excess = 0, peak = 0;
  for (let y = 0; y < output.height; y++) for (let x = 0; x < output.width; x++) {
    const m = maskAt(mask, width, height, (x + .5) * sx - .5, (y + .5) * sy - .5);
    for (const horizontal of [true, false]) {
      const nx = x + Number(horizontal), ny = y + Number(!horizontal);
      if (nx >= output.width || ny >= output.height) continue;
      const n = maskAt(mask, width, height, (nx + .5) * sx - .5, (ny + .5) * sy - .5);
      if (Math.abs(n - m) < .0001 || Math.max(m, n) < .001 || Math.min(m, n) > .999) continue;
      const a = (y * output.width + x) * 4, b = (ny * output.width + nx) * 4;
      let before = 0, after = 0, added = 0;
      for (let c = 0; c < 3; c++) {
        const white = (p: RasterPixels, i: number) => p.rgba[i + c] * p.rgba[i + 3] / 255 + 255 - p.rgba[i + 3];
        const l = white(local, b) - white(local, a), o = white(output, b) - white(output, a);
        before += Math.abs(l) / 3; after += Math.abs(o) / 3; added += Math.abs(o - l) / 3;
      }
      samples++; localMean += before; compositeMean += after; excess += added; peak = Math.max(peak, added);
    }
  }
  return { samples, localMean: localMean / (samples || 1), compositeMean: compositeMean / (samples || 1), meanExcess: excess / (samples || 1), maxExcess: peak };
}
/** 8-bit RGB 门槛，按输出实际像素评估，不随颜色数、样本名或旧 MAE 门槛改变。
 *  实测校准见 docs/qa/p18/w11/fix：浅坡量化误差 ≤1 级；3 级单通道矩形台阶旧 MAE <1 仍可见。
 *  因此 8/16px 均值偏差 >3 级的面积最多 1%，均值 ≤1.5、峰值 ≤12；
 *  在本地梯度 ≤2 级处，新增 ≥2.5 级且沿边持续 ≥8px 的台阶占比最多 0.2%、峰值 ≤8。
 *  持续边按任意坐标扫描，不假设 8/16px 网格；本地已有锐边与透明隐藏 RGB 不作伪影证据。 */
export const HYBRID_ARTIFACT_LIMITS = {
  lowFrequencyMean: 1.5, lowFrequencyDelta: 3, lowFrequencyRatio: .01, lowFrequencyPeak: 12,
  localGradient: 2, stepDelta: 2.5, stepLength: 8, stepRatio: .002, stepPeak: 8,
} as const;
/** 本地已有锐边向内外各扩 2px；矢量重采样在这里的亚像素抗锯齿不等于新增色块。 */
function localEdgeSupport(local: RasterPixels) {
  const { width, height, rgba } = local, edges = new Uint8Array(width * height), row = new Uint8Array(edges.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    for (const j of [x + 1 < width ? i + 1 : i, y + 1 < height ? i + width : i]) {
      if (Math.abs(rgba[i * 4 + 3] - rgba[j * 4 + 3]) >= 18 || [0, 1, 2].some(c =>
        Math.abs((rgba[i * 4 + c] - 255) * rgba[i * 4 + 3] / 255 - (rgba[j * 4 + c] - 255) * rgba[j * 4 + 3] / 255) >= 18)) edges[i] = edges[j] = 1;
    }
  }
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width + 2; x++) {
      if (x < width) sum += edges[y * width + x]; if (x >= 5) sum -= edges[y * width + x - 5];
      if (x >= 2) row[y * width + x - 2] = sum > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = 0; y < height + 2; y++) {
      if (y < height) sum += row[y * width + x]; if (y >= 5) sum -= row[(y - 5) * width + x];
      if (y >= 2) edges[(y - 2) * width + x] = sum > 0 ? 1 : 0;
    }
  }
  return edges;
}
/** 纯守门：在平面区比较实际合成与同一次本地放大，补足缩小回评对低幅大面积误差的盲区。 */
export function measureHybridArtifacts(output: RasterPixels, local: RasterPixels, segmentation: HybridSegmentation): HybridArtifacts {
  valid(output); valid(local); validMask(segmentation.mask, segmentation.width, segmentation.height);
  if (output.width !== local.width || output.height !== local.height) throw Error('色带/块边回评尺寸不一致');
  const { width, height } = output, { mask, width: mw, height: mh } = segmentation, t = HYBRID_ARTIFACT_LIMITS;
  const sx = mw / width, sy = mh / height, cols = Math.ceil(width / 8), rows = Math.ceil(height / 8);
  // 先累计 8px 基块，再以两个相位汇总 16px 块；相位偏移防止正负色带恰好在均值里抵消。
  const blocks = new Float64Array(cols * rows * 4), verticalRuns = new Uint32Array(width), verticalPeaks = new Float32Array(width);
  const existingEdges = localEdgeSupport(local);
  const maskValue = (x: number, y: number) => maskAt(mask, mw, mh, (x + .5) * sx - .5, (y + .5) * sy - .5);
  const white = (p: RasterPixels, i: number, c: number) => p.rgba[i + c] * p.rgba[i + 3] / 255 + 255 - p.rgba[i + 3];
  let edgeSamples = 0, persistentPairs = 0, stepPeak = 0;
  for (let y = 0; y < height; y++) {
    let horizontalRun = 0, horizontalPeak = 0;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4, weight = maskValue(x, y), selected = weight >= .5 && !existingEdges[y * width + x];
      if (selected) {
        const b = (Math.floor(y / 8) * cols + Math.floor(x / 8)) * 4;
        blocks[b + 3] += weight;
        for (let c = 0; c < 3; c++) blocks[b + c] += (white(output, p, c) - white(local, p, c)) * weight;
      }
      for (const dx of [1, 0]) {
        const nx = x + dx, ny = y + 1 - dx; let candidate = false, added = 0;
        if (selected && nx < width && ny < height && !existingEdges[ny * width + nx] && maskValue(nx, ny) >= .5) {
          const n = (ny * width + nx) * 4; let before = 0;
          for (let c = 0; c < 3; c++) {
            const l = white(local, n, c) - white(local, p, c), o = white(output, n, c) - white(output, p, c);
            before = Math.max(before, Math.abs(l)); added = Math.max(added, Math.abs(o - l));
          }
          if (before <= t.localGradient) { edgeSamples++; candidate = added >= t.stepDelta; }
        }
        if (dx) {
          verticalRuns[x] = candidate ? verticalRuns[x] + 1 : 0;
          verticalPeaks[x] = candidate ? Math.max(verticalPeaks[x], added) : 0;
          if (verticalRuns[x] >= t.stepLength) { persistentPairs += verticalRuns[x] === t.stepLength ? t.stepLength : 1; stepPeak = Math.max(stepPeak, verticalPeaks[x]); }
        } else {
          horizontalRun = candidate ? horizontalRun + 1 : 0; horizontalPeak = candidate ? Math.max(horizontalPeak, added) : 0;
          if (horizontalRun >= t.stepLength) { persistentPairs += horizontalRun === t.stepLength ? t.stepLength : 1; stepPeak = Math.max(stepPeak, horizontalPeak); }
        }
      }
    }
  }
  let samples = 0, mean = 0, peak = 0, changed = 0;
  for (const size of [1, 2]) for (let phase = 0; phase < size; phase++) {
    for (let by = phase; by < rows; by += size) for (let bx = phase; bx < cols; bx += size) {
      const sums = [0, 0, 0]; let weight = 0, area = 0;
      for (let yy = by; yy < Math.min(rows, by + size); yy++) for (let xx = bx; xx < Math.min(cols, bx + size); xx++) {
        const i = (yy * cols + xx) * 4; weight += blocks[i + 3];
        area += Math.min(8, width - xx * 8) * Math.min(8, height - yy * 8);
        for (let c = 0; c < 3; c++) sums[c] += blocks[i + c];
      }
      if (!weight || weight < area * .25) continue;
      const delta = Math.max(...sums.map(v => Math.abs(v / weight)));
      samples += weight; mean += delta * weight; peak = Math.max(peak, delta); if (delta > t.lowFrequencyDelta) changed += weight;
    }
  }
  const lowFrequency = { samples, mean: mean / (samples || 1), peak, changedRatio: changed / (samples || 1) };
  const blockEdges = { samples: edgeSamples, persistentPairs, addedRatio: persistentPairs / (edgeSamples || 1), peak: stepPeak }, reasons: string[] = [];
  if (lowFrequency.mean > t.lowFrequencyMean || lowFrequency.changedRatio > t.lowFrequencyRatio || lowFrequency.peak > t.lowFrequencyPeak)
    reasons.push('平面区低频色差超限（色带/色块）');
  if (blockEdges.addedRatio > t.stepRatio || blockEdges.peak > t.stepPeak) reasons.push('平面区新增块边/台阶');
  return { lowFrequency, blockEdges, passed: reasons.length === 0, reasons };
}
/** 遮掉连续区深处，保留羽化带及 4px 支撑，防止照片纹理挤占主色和几何预算。 */
function vectorSource(source: RasterPixels, mask: Float32Array): RasterPixels {
  const support = boxMean(mask, source.width, source.height, 4), rgba = source.rgba.slice();
  for (let i = 0; i < support.length; i++) if (support[i] === 0) rgba.fill(0, i * 4, i * 4 + 4);
  return { ...source, rgba };
}
function preview(s: HybridSegmentation): RasterPixels {
  const scale = Math.min(1, 192 / Math.max(s.width, s.height)), width = Math.max(2, Math.round(s.width * scale)), height = Math.max(2, Math.round(s.height * scale));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, v = Math.round(maskAt(s.mask, s.width, s.height, (x + .5) * s.width / width - .5, (y + .5) * s.height / height - .5) * 255);
    rgba.set([v, v, v, 255], i);
  }
  return { width, height, rgba };
}
const metricText = (name: string, f?: VectorUpscaleFidelity) => f ? `${name}：MAE ${f.maeRGB.toFixed(3)} / 12；RMSE ${f.rmseRGB.toFixed(3)} / 26；大色差核心 ${(f.coreRatio * 100).toFixed(3)}% / 0.5%；Alpha MAE ${f.alphaMae.toFixed(3)} / 4` : `${name}：未执行`;

/** 接收已经真实完成的本地结果；任何回退都复用该结果，不重跑、不换模型。 */
export async function hybridUpscale(source: RasterPixels, local: RasterPixels, options: VectorUpscaleOptions = {},
  { signal, onProgress, createPixelWorker }: { signal?: AbortSignal; onProgress?: (message: string) => void; createPixelWorker?: () => Worker } = {}): Promise<HybridResult> {
  signal?.throwIfAborted(); valid(source); valid(local);
  const scale = Math.max(local.width, local.height) / Math.max(source.width, source.height);
  if (Math.round(source.width * scale) !== local.width || Math.round(source.height * scale) !== local.height)
    throw Error('分区放大目标比例与原图不一致');
  const started = performance.now(); onProgress?.('分区 · 检查少色拟合、梯度与纹理');
  const segmentation = await pixelTask({ kind: 'segment', source }, options.rasterBackend ? undefined : createPixelWorker, signal) as HybridSegmentation;
  signal?.throwIfAborted();
  const metrics: HybridResult['metrics'] = { flatRatio: segmentation.flatRatio, continuousRatio: segmentation.continuousRatio,
    segmentationMs: segmentation.elapsedMs, vectorMs: 0, composeMs: 0, checkMs: 0, elapsedMs: 0 };
  const regions = `分区：平面 ${Math.round(segmentation.flatRatio * 100)}% 矢量 · 连续 ${100 - Math.round(segmentation.flatRatio * 100)}% 像素`;
  const finish = (usedLocal: boolean, pixels: RasterPixels, reason?: string): HybridResult => {
    signal?.throwIfAborted(); metrics.elapsedMs = performance.now() - started;
    const seam = metrics.seam, artifacts = metrics.artifacts, t = HYBRID_ARTIFACT_LIMITS;
    // 节点保留简短状态和原因，避免多项失败说明挤住窄窗口中的详情入口；完整原因与占比在详情内。
    const failures = reason ? [reason.includes('全图指标') ? '全图' : '', reason.includes('接缝色差') ? '接缝' : '',
      reason.includes('低频色差') ? '色带' : '', reason.includes('块边/台阶') ? '块边' : ''].filter(Boolean) : [];
    return { pixels, maskPreview: preview(segmentation), segmentation, usedLocal, metrics,
      report: failures.length ? `分区放大未通过回评，已改用本地放大 · ${failures.join('/')} · 平面 ${Math.round(segmentation.flatRatio * 100)}%`
        : reason ? `${reason} · ${regions}` : regions,
      reportDetail: ['方式：分区放大（本地像素＋本地矢量，不外发）', regions, reason ?? '已采用分区合成结果',
        '蒙版白色为平面区，黑色为连续区；灰色为羽化带。平面区低于 5% 时直接采用本地结果。',
        '矢量输入屏蔽连续区深处，保留羽化边界支撑；不使用整图照片预检拦截。',
        '平面须同时通过少色拟合与锐边/纯色检查；平滑渐变留给连续区，蒙版按原尺寸内容边缘细化。',
        metricText('平面区矢量回评', metrics.flatFidelity), metricText('合成缩回原尺寸全图回评', metrics.fidelity),
        seam ? `接缝两侧：${seam.samples} 对；本地色差 ${seam.localMean.toFixed(3)}；合成色差 ${seam.compositeMean.toFixed(3)}；新增色差均值 ${seam.meanExcess.toFixed(3)} / ${SEAM_LIMITS.mean}，峰值 ${seam.maxExcess.toFixed(3)} / ${SEAM_LIMITS.peak}` : '接缝检查：未合成',
        artifacts ? `平面区低频色差（8/16px）：均值 ${artifacts.lowFrequency.mean.toFixed(3)} / ${t.lowFrequencyMean}；峰值 ${artifacts.lowFrequency.peak.toFixed(3)} / ${t.lowFrequencyPeak}；超过 ${t.lowFrequencyDelta} 级的面积 ${(artifacts.lowFrequency.changedRatio * 100).toFixed(3)}% / ${t.lowFrequencyRatio * 100}%` : '低频色差检查：未合成',
        artifacts ? `平面区新增块边/台阶：持续边 ${artifacts.blockEdges.persistentPairs} 对；占比 ${(artifacts.blockEdges.addedRatio * 100).toFixed(3)}% / ${t.stepRatio * 100}%；峰值 ${artifacts.blockEdges.peak.toFixed(3)} / ${t.stepPeak}` : '块边/台阶检查：未合成',
        `分区耗时 ${(metrics.segmentationMs / 1000).toFixed(2)} 秒；矢量与回渲 ${(metrics.vectorMs / 1000).toFixed(2)} 秒；合成耗时 ${(metrics.composeMs / 1000).toFixed(2)} 秒；回评耗时 ${(metrics.checkMs / 1000).toFixed(2)} 秒`,
        `分区阶段总耗时 ${(metrics.elapsedMs / 1000).toFixed(2)} 秒；输出 ${pixels.width}×${pixels.height}`].join('\n') };
  };
  if (segmentation.flatRatio < MIN_FLAT_RATIO) return finish(true, local, '平面区不足 5%，已改用本地放大');
  const vectorStarted = performance.now();
  try {
    signal?.throwIfAborted(); onProgress?.('平面区 · 本地主色拟合与矢量化');
    const input = vectorSource(source, segmentation.mask);
    const settings: StructuredOptions = { tolerance: 1, gradient: 'auto', layering: 'stacked', structureOptimize: 'auto', computeDevice: 'cpu', partEngine: 'geometry',
      ...(options.colorCount === undefined ? {} : { colorCount: options.colorCount }) };
    const backend = options.rasterBackend ?? createOffscreenRasterBackend();
    let drawing;
    if (options.rasterBackend) {
      const { structuredRedraw } = await import('./vectorRebuild/structured/pipeline');
      drawing = await structuredRedraw({ ...input, options: settings }, backend, () => signal?.throwIfAborted());
    } else {
      const id = crypto.randomUUID(), job = startStructuredRedraw({ ...input, options: settings }, { candidateId: id, signal,
        onProgress: p => { signal?.throwIfAborted(); onProgress?.(`平面区矢量 · ${p.stage}`); } });
      try { drawing = await job.promise; } finally { releaseStructuredSession(id); }
    }
    signal?.throwIfAborted(); onProgress?.('平面区 · 原尺寸回评');
    const rendered = await backend.renderToPixels(drawing.svg, source.width, source.height);
    signal?.throwIfAborted(); metrics.flatFidelity = measureHybridFidelity(source, rendered, segmentation.mask);
    metrics.vectorMs = performance.now() - vectorStarted;
    if (!passed(metrics.flatFidelity)) return finish(true, local, '分区放大未通过回评，已改用本地放大（平面区矢量不达标）');
    onProgress?.('平面区 · 目标尺寸矢量回渲');
    // 离线后端直接回渲像素；桌面沿用原生 SVG→PNG，再用像素安全入口解码。
    const vector = options.rasterBackend ? await backend.renderToPixels(drawing.svg, local.width, local.height)
      : await backend.decode(await renderVectorUpscalePng(drawing, local, undefined, signal), 'image/png');
    signal?.throwIfAborted(); metrics.vectorMs = performance.now() - vectorStarted;
    onProgress?.('合成 · 羽化边界与全图回评');
    const checked = await pixelTask({ kind: 'compose', source, local, vector, segmentation }, options.rasterBackend ? undefined : createPixelWorker, signal) as Composed;
    Object.assign(metrics, checked.metrics);
    const reasons = [!passed(metrics.fidelity!) ? '全图指标不达标' : '',
      metrics.seam!.meanExcess > SEAM_LIMITS.mean || metrics.seam!.maxExcess > SEAM_LIMITS.peak ? '接缝色差超限' : '', ...metrics.artifacts!.reasons].filter(Boolean);
    return reasons.length
      ? finish(true, local, `分区放大未通过回评，已改用本地放大（${reasons.join('；')}）`)
      : finish(false, checked.pixels);
  } catch (error) {
    signal?.throwIfAborted(); if (error instanceof Error && error.name === 'AbortError') throw error;
    metrics.vectorMs = performance.now() - vectorStarted;
    // 几何预算、原生渲染或设备失败均可采用已完成的本地结果，真实原因保留供审阅。
    return finish(true, local, `分区矢量处理未完成，已改用本地放大：${error instanceof Error ? error.message.slice(0, 200) : '未知错误'}`);
  }
}

type PixelTask = { kind: 'segment'; source: RasterPixels } | { kind: 'compose'; source: RasterPixels; local: RasterPixels; vector: RasterPixels; segmentation: HybridSegmentation };
type Composed = { pixels: RasterPixels; metrics: Pick<HybridResult['metrics'], 'composeMs' | 'checkMs' | 'fidelity' | 'seam' | 'artifacts'> };
async function computeTask(task: PixelTask, signal?: AbortSignal): Promise<HybridSegmentation | Composed> {
  signal?.throwIfAborted(); if (task.kind === 'segment') return segmentHybrid(task.source);
  const started = performance.now(), pixels = composeHybrid(task.source, task.local, task.vector, task.segmentation.mask), composeMs = performance.now() - started;
  const checkStarted = performance.now(), reduced = await resizeSeedvrPixels({ width: pixels.width, height: pixels.height, data: pixels.rgba }, task.source, signal);
  const fidelity = measureHybridFidelity(task.source, { width: reduced.width, height: reduced.height, rgba: reduced.data });
  const seam = measureHybridSeam(pixels, task.local, task.segmentation);
  const artifacts = measureHybridArtifacts(pixels, task.local, task.segmentation);
  return { pixels, metrics: { composeMs, checkMs: performance.now() - checkStarted, fidelity, seam, artifacts } };
}
/** 生产像素计算放到独立 Worker；纯函数与离线工具共用同一路径。取消后终止 Worker 丢弃迟到结果。 */
async function pixelTask(task: PixelTask, createWorker?: () => Worker, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!createWorker) return computeTask(task, signal);
  // 主线程调用方提供独立入口，避免主应用依赖被带进 Worker，也不递归打包自身。
  const worker = createWorker();
  return new Promise<HybridSegmentation | Composed>((resolve, reject) => {
    const stop = () => { worker.terminate(); signal?.removeEventListener('abort', abort); };
    const abort = () => { stop(); reject(new DOMException('分区放大已取消', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = event => { stop(); event.data.error ? reject(Error(event.data.error)) : resolve(event.data.result); };
    worker.onerror = event => { stop(); reject(Error(event.message || '分区 Worker 运行失败')); };
    try { worker.postMessage(task); if (signal?.aborted) abort(); } catch (error) { stop(); reject(error); }
  });
}
if (typeof document === 'undefined' && typeof self !== 'undefined' && self.name === 'momo-enhance-hybrid') {
  self.onmessage = async (event: MessageEvent<PixelTask>) => {
    try { const result = await computeTask(event.data); self.postMessage({ result }); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
  };
}
