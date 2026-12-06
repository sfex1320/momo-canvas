/** 本地模糊锐化的纯像素内核；不依赖画布、store、DOM 或模型。 */
export type BlurSharpenMode = 'blur' | 'sharpen';
export const DEFAULT_BLUR_RADIUS = 8;
export const DEFAULT_SHARPEN_AMOUNT = 60;
export const BLUR_SHARPEN_MAX_EDGE = 8192;
export const BLUR_SHARPEN_MAX_PIXELS = 24_000_000;
export type BlurSharpenOptions = {
  mode: BlurSharpenMode;
  /** 高斯标准差，单位为原图像素。 */
  radius?: number;
  /** 反锐化强度，百分比。 */
  amount?: number;
  /** 一字节 Alpha 或 RGBA；全空等同未涂选。 */
  mask?: Uint8ClampedArray;
  brush?: number;
  /** 参考图和滤纹用途关闭抖动，避免引入新的周期图案。 */
  dither?: boolean;
  /** 本次像素尺寸 / 原图尺寸；只在缩小预览时小于 1。 */
  scale?: number;
};
export type BlurSharpenResult = {
  pixels: Uint8ClampedArray;
  local: boolean;
  radiusPx: number;
  featherPx: number;
  effectiveRadiusPx: number;
  effectiveFeatherPx: number;
  /** 算法自身持有的输入、输出与工作缓冲估算，不含编码器/浏览器解码器。 */
  workingBytes: number;
};
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
export function validateBlurSharpenSize(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || Math.max(width, height) > BLUR_SHARPEN_MAX_EDGE || width * height > BLUR_SHARPEN_MAX_PIXELS) {
    throw Error('模糊锐化支持单边 8192、总像素 2400 万以内的图片，请先缩小图片后处理');
  }
}
/** 只保留一个强度控件；原图长边每 1600 像素对应 1px 半径，上下限 0.6–2.4px。 */
export const sharpenRadiusPx = (width: number, height: number, scale = 1) => clamp(Math.max(width, height) / 1600, .6, 2.4) * scale;
/** 只向选区内羽化：笔刷的 12% 与长边的 0.2% 取较大者，限 2–32px。 */
export const selectionFeatherPx = (width: number, height: number, brush = 64, scale = 1) => clamp(Math.max(brush * .12, Math.max(width, height) * .002), 2, 32) * scale;

const toLinear = new Float32Array(256);
const toSrgb = new Float32Array(65537);
for (let i = 0; i < toLinear.length; i++) { const v = i / 255; toLinear[i] = v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }
for (let i = 0; i < toSrgb.length; i++) { const v = i / 65536; toSrgb[i] = 255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055); }
// 固定的亚 LSB 有序抖动避免 8 位渐变色带；零值与选区外直接复制，不经过量化。
const dither = [-.46875, .03125, -.34375, .15625, .28125, -.21875, .40625, -.09375, -.28125, .21875, -.40625, .09375, .46875, -.03125, .34375, -.15625];
const encoded = (value: number, offset: number) => clamp(Math.floor(toSrgb[Math.round(clamp(value, 0, 1) * 65536)] + .5 + offset), 0, 255);

/** 滑窗横向盒式卷积，边缘延伸；时间复杂度与半径无关。 */
function boxHorizontal(source: Float32Array, target: Float32Array, width: number, height: number, radius: number) {
  const factor = 1 / (2 * radius + 1), last = width - 1;
  for (let y = 0; y < height; y++) {
    const base = y * width; let sum = source[base] * (radius + 1);
    for (let x = 1; x <= radius; x++) sum += source[base + Math.min(x, last)];
    for (let x = 0; x < width; x++) { target[base + x] = sum * factor; sum += source[base + Math.min(x + radius + 1, last)] - source[base + Math.max(x - radius, 0)]; }
  }
}
/** 纵向滑窗逐行扫描，避免逐列扫描大图导致缓存抖动。 */
function boxVertical(source: Float32Array, target: Float32Array, width: number, height: number, radius: number, sums: Float64Array) {
  const factor = 1 / (2 * radius + 1), last = height - 1;
  for (let x = 0; x < width; x++) sums[x] = source[x] * (radius + 1);
  for (let y = 1; y <= radius; y++) { const base = Math.min(y, last) * width; for (let x = 0; x < width; x++) sums[x] += source[base + x]; }
  for (let y = 0; y < height; y++) { const base = y * width, bottom = Math.min(y + radius + 1, last) * width, top = Math.max(y - radius, 0) * width;
    for (let x = 0; x < width; x++) { target[base + x] = sums[x] * factor; sums[x] += source[bottom + x] - source[top + x]; }
  }
}
function exactGaussian(source: Float32Array, target: Float32Array, width: number, height: number, sigma: number) {
  const radius = Math.ceil(sigma * 3), kernel = new Float64Array(2 * radius + 1); let sum = 0;
  for (let i = -radius; i <= radius; i++) { const v = Math.exp(-i * i / (2 * sigma * sigma)); kernel[i + radius] = v; sum += v; }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { let v = 0; for (let d = -radius; d <= radius; d++) v += source[y * width + Math.max(0, Math.min(width - 1, x + d))] * kernel[d + radius]; target[y * width + x] = v; }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { let v = 0; for (let d = -radius; d <= radius; d++) v += target[Math.max(0, Math.min(height - 1, y + d)) * width + x] * kernel[d + radius]; source[y * width + x] = v; }
}
function gaussian(source: Float32Array, target: Float32Array, width: number, height: number, sigma: number, sums: Float64Array) {
  if (sigma < 2) { exactGaussian(source, target, width, height, sigma); return; }
  // 三次盒式近似的方差匹配：n=3，选相邻的两个奇数核宽。
  const ideal = Math.sqrt(4 * sigma * sigma + 1); let low = Math.floor(ideal); if (low % 2 === 0) low--;
  const high = low + 2, countLow = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  for (let pass = 0; pass < 3; pass++) { const radius = ((pass < countLow ? low : high) - 1) / 2; if (!radius) continue; boxHorizontal(source, target, width, height, radius); boxVertical(target, source, width, height, radius, sums); }
}
function gaussianPadding(sigma: number) {
  if (sigma < 2) return 0;
  const ideal = Math.sqrt(4 * sigma * sigma + 1); let low = Math.floor(ideal); if (low % 2 === 0) low--;
  const countLow = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  return (countLow * (low - 1) + (3 - countLow) * (low + 1)) / 2;
}

function selectedDistances(mask: Uint8ClampedArray | undefined, width: number, height: number) {
  if (!mask) return;
  const count = width * height, rgba = mask.length === count * 4;
  if (!rgba && mask.length !== count) throw Error('选区像素尺寸与原图不一致');
  let any = false; for (let p = 0; p < count; p++) if (mask[rgba ? p * 4 + 3 : p]) { any = true; break; }
  if (!any) return;
  // 3/4 chamfer 距离，单位约为 1/3px。Uint8 足以覆盖最大 32px 羽化。
  const distances = new Uint8Array(count);
  for (let p = 0; p < count; p++) distances[p] = mask[rgba ? p * 4 + 3 : p] ? 255 : 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const p = y * width + x; if (!distances[p]) continue; let d = distances[p]; if (x) d = Math.min(d, distances[p - 1] + 3); if (y) { d = Math.min(d, distances[p - width] + 3); if (x) d = Math.min(d, distances[p - width - 1] + 4); if (x + 1 < width) d = Math.min(d, distances[p - width + 1] + 4); } distances[p] = d; }
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) { const p = y * width + x; if (!distances[p]) continue; let d = distances[p]; if (x + 1 < width) d = Math.min(d, distances[p + 1] + 3); if (y + 1 < height) { d = Math.min(d, distances[p + width] + 3); if (x) d = Math.min(d, distances[p + width - 1] + 4); if (x + 1 < width) d = Math.min(d, distances[p + width + 1] + 4); } distances[p] = d; }
  return { distances, rgba };
}

export function processBlurSharpen(rgba: Uint8ClampedArray, width: number, height: number, options: BlurSharpenOptions): BlurSharpenResult {
  validateBlurSharpenSize(width, height);
  const count = width * height;
  if (rgba.length !== count * 4) throw Error('图片像素数量与尺寸不一致');
  if (options.mode !== 'blur' && options.mode !== 'sharpen') throw Error('请选择模糊或锐化');
  const radius = options.radius ?? DEFAULT_BLUR_RADIUS, amount = options.amount ?? DEFAULT_SHARPEN_AMOUNT, scale = options.scale ?? 1;
  if (!Number.isFinite(radius) || radius < 0 || radius > 100) throw Error('模糊半径须在 0–100 像素之间');
  if (!Number.isFinite(amount) || amount < 0 || amount > 200) throw Error('锐化强度须在 0–200% 之间');
  if (!Number.isFinite(scale) || scale <= 0 || scale > 1) throw Error('图片预览尺寸比例无效');
  if (options.brush !== undefined && (!Number.isFinite(options.brush) || options.brush < 0)) throw Error('选区笔刷尺寸无效');
  const selection = selectedDistances(options.mask, width, height), output = rgba.slice();
  const originalWidth = width / scale, originalHeight = height / scale;
  const radiusPx = options.mode === 'blur' ? radius : sharpenRadiusPx(originalWidth, originalHeight);
  const featherPx = selection ? selectionFeatherPx(originalWidth, originalHeight, options.brush) : 0;
  const sigma = radiusPx * scale, feather = featherPx * scale;
  let workingBytes = rgba.byteLength + output.byteLength + (selection?.distances.byteLength ?? 0) + (options.mask?.byteLength ?? 0) + toLinear.byteLength + toSrgb.byteLength;
  const result = () => ({ pixels: output, local: !!selection, radiusPx, featherPx, effectiveRadiusPx: sigma, effectiveFeatherPx: feather, workingBytes });
  if (options.mode === 'blur' ? radius === 0 : amount === 0) return result();
  // 一次性延伸原始边缘，避免每遍盒式卷积重新延伸中间结果造成边界偏色。
  const padding = gaussianPadding(sigma), paddedWidth = width + 2 * padding, paddedHeight = height + 2 * padding;
  const source = new Float32Array(paddedWidth * paddedHeight), target = new Float32Array(source.length), sums = new Float64Array(paddedWidth);
  workingBytes += source.byteLength + target.byteLength + sums.byteLength;
  let opaque = true; for (let p = 0; p < count; p++) if (rgba[p * 4 + 3] !== 255) { opaque = false; break; }
  let blurredAlpha: Float32Array | undefined;
  const populate = (channel: number) => {
    for (let y = 0; y < paddedHeight; y++) { const base = Math.max(0, Math.min(height - 1, y - padding)) * width;
      for (let x = 0; x < paddedWidth; x++) { const q = (base + Math.max(0, Math.min(width - 1, x - padding))) * 4;
        source[y * paddedWidth + x] = channel === 3 ? rgba[q + 3] / 255 : toLinear[rgba[q + channel]] * (opaque ? 1 : rgba[q + 3] / 255);
      }
    }
    gaussian(source, target, paddedWidth, paddedHeight, sigma, sums);
  };
  if (!opaque) { populate(3); blurredAlpha = new Float32Array(count); for (let y = 0; y < height; y++) blurredAlpha.set(source.subarray((y + padding) * paddedWidth + padding, (y + padding) * paddedWidth + padding + width), y * width); workingBytes += blurredAlpha.byteLength; }
  const mixAt = (p: number) => { if (!selection) return 1; const d = selection.distances[p]; if (!d) return 0; const t = Math.min(1, d / (3 * feather)); return t * t * (3 - 2 * t) * options.mask![selection.rgba ? p * 4 + 3 : p] / 255; };
  if (options.mode === 'blur') {
    for (let p = 0; p < count; p++) { const mix = mixAt(p); if (mix) output[p * 4 + 3] = opaque ? 255 : (rgba[p * 4 + 3] / 255 * (1 - mix) + blurredAlpha![p] * mix) * 255; }
  }
  for (let channel = 0; channel < 3; channel++) {
    populate(channel);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const p = y * width + x, q = p * 4 + channel, mix = mixAt(p); if (!mix) continue;
      const originalByte = rgba[q], original = toLinear[originalByte], alpha = opaque ? 1 : rgba[p * 4 + 3] / 255, filteredAlpha = opaque ? 1 : blurredAlpha![p];
      let value: number;
      if (options.mode === 'blur') {
        const finalAlpha = alpha * (1 - mix) + filteredAlpha * mix;
        value = finalAlpha > 1e-8 ? (original * alpha * (1 - mix) + source[(y + padding) * paddedWidth + x + padding] * mix) / finalAlpha : 0;
      } else {
        if (alpha <= 1e-8 || filteredAlpha <= 1e-8) continue;
        const detail = original - source[(y + padding) * paddedWidth + x + padding] / filteredAlpha;
        // 3 个 sRGB 灰阶以内软阈值；每通道最多偏离原像素 8 阶，并压低亮暗端反差。
        const threshold = Math.max(toLinear[Math.min(255, originalByte + 3)] - original, original - toLinear[Math.max(0, originalByte - 3)]);
        if (Math.abs(detail) <= threshold) continue;
        const rolloff = Math.min(1, original * 16, (1 - original) * 16);
        const delta = Math.sign(detail) * (Math.abs(detail) - threshold) * amount / 100 * rolloff;
        value = clamp(original + delta, toLinear[Math.max(0, originalByte - 8)], toLinear[Math.min(255, originalByte + 8)]);
        value = original * (1 - mix) + value * mix;
      }
      output[q] = encoded(value, options.dither === false ? 0 : dither[(y % 4) * 4 + x % 4]);
    }
  }
  return result();
}
