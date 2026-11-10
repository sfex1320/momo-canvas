/** 平面稿矢量放大核心：仅本地几何结构化，不识图、不调用绘画模型。 */
import type { RasterBackend, RasterPixels, StructuredOptions, StructuredRedrawResult, StructureOptimization } from './vectorRebuild/structured/types';
import { startStructuredRedraw, releaseStructuredSession } from './vectorRebuild/structured/client';
import { createOffscreenRasterBackend } from './vectorRebuild/structured/backend';
import { pixelMetrics, svgStructure } from './vectorRebuild/structured/metrics';
import { visibleBlockDifference } from './vectorRebuild/structured/optimize';
import { drawingPaints } from './vectorRebuild/structured/render';
import { canvasGradient } from './vectorRebuild/structured/gradientPaint';
import { isTauri } from './utils';
import { measureVectorPrecheck } from './enhanceEstimate';

export type VectorUpscaleImage = string | Uint8Array | RasterPixels;
export type VectorUpscaleTarget = { width: number; height: number };
/** 栅格后端可供离线工具使用；生产默认仍走已有结构化 Worker 和原生 SVG 导出。 */
export interface VectorUpscaleRasterBackend extends RasterBackend {
  renderPng(svg: string, width: number, height: number, signal?: AbortSignal): Promise<Uint8Array>;
}
export type VectorUpscaleOptions = Pick<StructuredOptions, 'tolerance' | 'gradient' | 'layering' | 'structureOptimize' | 'colorCount' | 'computeDevice'> & {
  rasterBackend?: VectorUpscaleRasterBackend;
};
export type VectorUpscaleProgress = {
  stage: '矢量化' | '优化' | '渲染';
  /** 全流程单调进度 0–1；耗时不可预测，不代表预计剩余秒数。 */
  fraction: number;
  detail: string;
};
export type VectorUpscaleFidelity = {
  maeRGB: number; rmseRGB: number; corePixels: number; coreRatio: number; alphaMae: number;
};
export type VectorUpscaleMetrics = {
  objects: number; anchors: number; elapsedMs: number;
  vectorizeMs: number; optimizeMs: number; checkMs: number; renderMs: number;
  fidelity: VectorUpscaleFidelity;
  precheck?: VectorUpscalePrecheck;
  colorShift?: ReturnType<typeof vectorColorShift>;
  optimization?: Omit<StructureOptimization, 'alternate'>;
};
export type VectorUpscaleResult = { width: number; height: number; notices: string[] } & (
  { suitable: true; png: Uint8Array; svg: string; metrics: VectorUpscaleMetrics; reason?: never } |
  { suitable: false; reason: string; png?: never; svg?: string; metrics: Partial<VectorUpscaleMetrics> & { elapsedMs: number } }
);

/** 原生沿用 export.rs 的 64MP/32768 边长预算，浏览器回退不悄悄缩小输出。 */
export const VECTOR_UPSCALE_RENDER_LIMITS = {
  native: { pixels: 64_000_000, side: 32768 }, browser: { pixels: 16_777_216, side: 8192 },
} as const;
/** 八张完整原图离线测量后固定；任一项超预算即拒绝，依据与未通过样本见 docs/qa/p15/u6。 */
export const VECTOR_UPSCALE_SUITABILITY_LIMITS = Object.freeze({
  maeRGB: 12, rmseRGB: 26, coreRatio: .005, alphaMae: 4,
});

/** 八图 384 像素主色测量：只拒绝明显纹理，模棱两可仍做完整回评。 */
export const VECTOR_UPSCALE_PRECHECK_LIMITS = Object.freeze({
  longEdge: 384, minLongEdge: 128, labMse: 12, maeRGB: 12, stableRatio: .5,
});
export const VECTOR_UPSCALE_COLOR_SHIFT_LIMITS = Object.freeze({ blockSide: 32, meanError: 8, areaRatio: .1 });
export type VectorUpscalePrecheck = {
  rejected: boolean; skipped?: boolean; width: number; height: number; elapsedMs: number;
  maeRGB?: number; rmseRGB?: number; labMse?: number; stableRatio?: number;
};

/** 按原尺寸 32×32 像素块比较平均颜色；只提醒，不参与 U6 四项门禁。 */
export function vectorColorShift(source: RasterPixels, rendered: RasterPixels) {
  if (source.width !== rendered.width || source.height !== rendered.height) throw Error('颜色偏移回评尺寸不一致');
  const T = VECTOR_UPSCALE_COLOR_SHIFT_LIMITS, before = whitePixels(source.rgba), after = whitePixels(rendered.rgba);
  let changedArea = 0, maxMeanError = 0, blocks = 0, changedBlocks = 0;
  for (let y = 0; y < source.height; y += T.blockSide) for (let x = 0; x < source.width; x += T.blockSide) {
    const sums = [0, 0, 0], right = Math.min(x + T.blockSide, source.width), bottom = Math.min(y + T.blockSide, source.height);
    const area = (right - x) * (bottom - y);
    for (let py = y; py < bottom; py++) for (let px = x; px < right; px++) {
      const i = (py * source.width + px) * 4;
      for (let c = 0; c < 3; c++) sums[c] += after[i + c] - before[i + c];
    }
    const error = sums.reduce((sum, value) => sum + Math.abs(value / area), 0) / 3;
    maxMeanError = Math.max(maxMeanError, error); blocks++;
    if (error > T.meanError) { changedArea += area; changedBlocks++; }
  }
  const areaRatio = changedArea / (source.width * source.height);
  return { warning: areaRatio > T.areaRatio, areaRatio, changedBlocks, blocks, maxMeanError, blockSide: T.blockSide, meanError: T.meanError };
}

/** 浏览器使用独立的估计 Worker；离线 Node 后端直接测同一函数。 */
export async function precheckVectorUpscale(source: RasterPixels, signal?: AbortSignal): Promise<VectorUpscalePrecheck> {
  check(signal); validatePixels(source);
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return measureVectorPrecheck(source, VECTOR_UPSCALE_PRECHECK_LIMITS, signal);
  const worker = new Worker(new URL('./enhanceEstimate.ts', import.meta.url), { type: 'module', name: 'momo-vector-precheck' });
  return new Promise((resolve, reject) => {
    const stop = () => { worker.terminate(); signal?.removeEventListener('abort', abort); };
    const abort = () => { stop(); reject(new DOMException('矢量放大已取消', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = event => { stop(); event.data.error ? reject(Error(event.data.error)) : resolve(event.data.result); };
    worker.onerror = event => { stop(); reject(Error(event.message || '矢量预检 Worker 启动失败')); };
    try { worker.postMessage({ source, limits: VECTOR_UPSCALE_PRECHECK_LIMITS }); if (signal?.aborted) abort(); }
    catch (error) { stop(); reject(error); }
  });
}

function check(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('矢量放大已取消', 'AbortError');
}
/** 取消立即交付；已开始的原生栅格化等待宿主结束后清理，迟到结果不会返回给调用方。 */
function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('矢量放大已取消', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(value => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) abort(); else resolve(value);
    }, error => { signal.removeEventListener('abort', abort); reject(error); });
    if (signal.aborted) abort();
  });
}
function validateTarget(target: VectorUpscaleTarget, native: boolean): void {
  if (!Number.isSafeInteger(target.width) || !Number.isSafeInteger(target.height) || target.width < 1 || target.height < 1)
    throw Error('目标尺寸必须为正整数像素');
  const limits = native ? VECTOR_UPSCALE_RENDER_LIMITS.native : VECTOR_UPSCALE_RENDER_LIMITS.browser;
  if (Math.max(target.width, target.height) > limits.side || target.width * target.height > limits.pixels)
    throw Error(native ? 'PNG 输出限制为 6400 万像素、单边 32768，请降低目标尺寸' : '浏览器矢量放大限制为 1600 万像素、单边 8192；请用桌面版渲染更大尺寸');
}
function validatePixels(image: RasterPixels): void {
  if (!Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width < 2 || image.height < 2 ||
      image.width * image.height > 16_777_216 || !(image.rgba instanceof Uint8ClampedArray) || image.rgba.length !== image.width * image.height * 4)
    throw Error('原图像素尺寸无效或超过结构化管线 1600 万像素预算');
}
/** 共同白衬色只用于回评，透明像素的隐藏 RGB 不计色差；Alpha 另计，避免漏掉透明孔洞。 */
function whitePixels(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = rgba.slice();
  for (let i = 0; i < out.length; i += 4) {
    const alpha = rgba[i + 3] / 255;
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(rgba[i + c] * alpha + 255 * (1 - alpha));
  }
  return out;
}
function fidelity(source: RasterPixels, rendered: RasterPixels, tolerance: number): VectorUpscaleFidelity {
  if (source.width !== rendered.width || source.height !== rendered.height || source.rgba.length !== rendered.rgba.length)
    throw Error('适用性检查回渲尺寸与原图不一致');
  const before = whitePixels(source.rgba), after = whitePixels(rendered.rgba);
  const color = pixelMetrics(before, after, source.width, source.height).color;
  const block = visibleBlockDifference(before, after, source.width, source.height, tolerance);
  let alphaError = 0;
  for (let i = 3; i < source.rgba.length; i += 4) alphaError += Math.abs(source.rgba[i] - rendered.rgba[i]);
  return { maeRGB: color.maeRGB, rmseRGB: color.rmseRGB, corePixels: block.corePixels,
    coreRatio: block.corePixels / (source.width * source.height), alphaMae: alphaError / (source.width * source.height) };
}

async function nativePng(svg: string, target: VectorUpscaleTarget, signal?: AbortSignal): Promise<Uint8Array> {
  const [{ invoke }, { tempDir, join }, { readFile, remove }] = await Promise.all([
    import('@tauri-apps/api/core'), import('@tauri-apps/api/path'), import('@tauri-apps/plugin-fs'),
  ]);
  check(signal);
  const file = await join(await tempDir(), `momo-vector-upscale-${crypto.randomUUID()}.png`);
  check(signal);
  // 不能在 invoke 尚在写文件时删除；取消后仍由本 Promise 在宿主结束时收尾。
  const pending = (async () => {
    try {
      check(signal);
      await invoke('vector_export', { svg, format: 'png', outPath: file, wMm: target.width, hMm: target.height });
      check(signal);
      const bytes = await readFile(file); check(signal); return bytes;
    } finally { await remove(file).catch(() => {}); }
  })();
  return abortable(pending, signal);
}
/** 按源坐标的路径直接绘制到目标画布；填充规则和渐变复用结构化导出的实现。 */
async function browserPng(result: StructuredRedrawResult, target: VectorUpscaleTarget, signal?: AbortSignal): Promise<Uint8Array> {
  check(signal);
  if (typeof OffscreenCanvas === 'undefined') throw Error('当前浏览器不支持离屏画布，请使用桌面版');
  const canvas = new OffscreenCanvas(target.width, target.height), ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法创建矢量放大离屏画布');
  try {
    const { plan } = result;
    ctx.scale(target.width / plan.width, target.height / plan.height);
    if (!plan.transparent && plan.options.gradient !== 'auto' && plan.options.layering !== 'stacked') {
      ctx.fillStyle = plan.palette[plan.white].hex; ctx.fillRect(0, 0, plan.width, plan.height);
    }
    for (const part of plan.parts) for (const paint of drawingPaints(part, plan.options.layering)) {
      check(signal);
      const path = new Path2D(paint.d);
      if (paint.fill !== 'none') {
        ctx.fillStyle = paint.gradient ? canvasGradient(ctx, paint.gradient) : paint.fill;
        ctx.fill(path, paint.fillRule ?? 'evenodd');
      }
      if (paint.stroke !== 'none' && paint.width > 0) {
        ctx.strokeStyle = paint.stroke; ctx.lineWidth = paint.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path);
      }
    }
    const blob = await canvas.convertToBlob({ type: 'image/png' }); check(signal);
    const bytes = new Uint8Array(await blob.arrayBuffer()); check(signal); return bytes;
  } finally { canvas.width = canvas.height = 1; }
}
function validatePng(bytes: Uint8Array, target: VectorUpscaleTarget): void {
  if (bytes.length < 24 || ![137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) throw Error('矢量渲染未返回有效 PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(16) !== target.width || view.getUint32(20) !== target.height) throw Error('矢量渲染的 PNG 尺寸与目标不一致');
}

/** PNG 为内存字节，SVG 可直接另存。拒绝时不渲染目标大图，仍提供 SVG 和回评依据供审阅。 */
export async function vectorUpscale(image: VectorUpscaleImage, target: VectorUpscaleTarget, options: VectorUpscaleOptions = {},
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (progress: VectorUpscaleProgress) => void } = {}): Promise<VectorUpscaleResult> {
  const started = performance.now(); check(signal);
  const native = isTauri && !options.rasterBackend;
  validateTarget(target, native || !!options.rasterBackend);
  let fraction = 0;
  const progress = (stage: VectorUpscaleProgress['stage'], value: number, detail: string) => {
    check(signal); fraction = Math.max(fraction, Math.min(1, value)); onProgress?.({ stage, fraction, detail }); check(signal);
  };
  progress('矢量化', 0, '读取原图；部件来源为本地几何，不调用视觉模型');
  const backend = options.rasterBackend ?? createOffscreenRasterBackend();
  const guarded: RasterBackend = {
    decode: async (bytes, mime) => { check(signal); const r = await abortable(backend.decode(bytes, mime), signal); check(signal); return r; },
    renderToPixels: async (svg, width, height) => { check(signal); const r = await abortable(backend.renderToPixels(svg, width, height), signal); check(signal); return r; },
  };
  let pixels: RasterPixels;
  if (typeof image === 'string') {
    const { imagePixelBytes } = await import('./imagePixels');
    const { bytes, mime } = await abortable(imagePixelBytes(image, signal), signal); pixels = await guarded.decode(bytes, mime);
  } else if (image instanceof Uint8Array) pixels = await guarded.decode(image);
  else pixels = image;
  check(signal); validatePixels(pixels);
  if (Math.round(pixels.height * target.width / pixels.width) !== target.height)
    throw Error('目标尺寸比例与原图不同；请保持原图比例（高度允许整数像素取整）');
  // 仅复制公开选项；运行时即使收到旧节点的 vision/local 字段，也不读取、不执行。
  const settings: StructuredOptions = { tolerance: options.tolerance ?? 1, gradient: options.gradient ?? 'auto',
    layering: options.layering ?? 'stacked', structureOptimize: options.structureOptimize ?? 'auto',
    computeDevice: options.computeDevice ?? 'cpu', partEngine: 'geometry', ...(options.colorCount === undefined ? {} : { colorCount: options.colorCount }) };
  // 冻结本次源像素，不继承调用方对象可能附带的掩码或视觉检测字段。
  pixels = { width: pixels.width, height: pixels.height, rgba: pixels.rgba.slice() };
  progress('矢量化', .01, '快速预检：缩小副本检查主色误差与稳定色块，不调用模型');
  const precheck = await precheckVectorUpscale(pixels, signal); check(signal);
  if (precheck.rejected) {
    progress('矢量化', 1, '快速预检发现明显照片纹理，未进行完整矢量化');
    return { suitable: false, reason: '快速预检：照片纹理或复杂细节较多，矢量会丢细节，建议改用本地放大',
      width: target.width, height: target.height, notices: [], metrics: { elapsedMs: performance.now() - started, precheck } };
  }
  const input = { ...pixels, options: settings }, vectorStarted = performance.now();
  let optimizationStarted: number | undefined;
  const update = (p: import('./vectorRebuild/structured/types').StructuredProgress) => {
    if (p.stage === '输出' && p.completed >= p.total) {
      if (settings.structureOptimize !== 'off') optimizationStarted ??= performance.now();
      progress('优化', .7, settings.structureOptimize === 'off' ? '已关闭结构优化' : '结构优化：按实际叠放方式检查对象、孔洞和可见色块');
    } else progress('矢量化', .05 + .6 * (p.stage === '几何' ? .65 + .25 * p.completed / Math.max(1, p.total) :
      ({ 主色: 0, 部件: .15, 鞋带: .25, 层序: .35, 笔触: .45, 补全: .92, 输出: .98 }[p.stage] ?? 0)), p.detail ?? `本地结构化：${p.stage}`);
  };
  let result: StructuredRedrawResult;
  try {
    if (options.rasterBackend) {
      const { structuredRedraw } = await import('./vectorRebuild/structured/pipeline'); check(signal);
      result = await abortable(structuredRedraw(input, guarded, update), signal);
    } else {
      const id = crypto.randomUUID(), job = startStructuredRedraw(input, { candidateId: id, signal, onProgress: update });
      try { result = await job.promise; } finally { releaseStructuredSession(id); }
    }
  } catch (error) {
    check(signal);
    // 复杂纹理也可能先撞到已有结构化大小预算；不吞掉 Worker、解码或渲染故障。
    if (!(error instanceof Error) || !/结构化重绘结果超过 20MB|几何分块过多|结构化草稿无效：单候选超过5MB/.test(error.message)) throw error;
    progress('优化', 1, '图片结构超过矢量管线预算，未渲染目标大图');
    return { suitable: false, reason: '内容纹理或复杂细节过多，超过本地矢量结构预算，建议改用本地放大',
      width: target.width, height: target.height, notices: [error.message],
      metrics: { elapsedMs: performance.now() - started, vectorizeMs: performance.now() - vectorStarted, precheck } };
  }
  check(signal);
  const vectorFinished = performance.now(), vectorElapsed = vectorFinished - vectorStarted;
  // 热缓存只回报「输出已就绪」，不经过优化起点；不能沿用结果里的历史耗时。
  const optimizeMs = optimizationStarted === undefined ? 0 : Math.max(0, vectorFinished - optimizationStarted);
  progress('优化', .8, '按原图尺寸回渲 SVG，检查细节损失与透明度');
  const checkStarted = performance.now(), rendered = await guarded.renderToPixels(result.svg, pixels.width, pixels.height);
  const compared = fidelity(pixels, rendered, settings.tolerance!); check(signal);
  const counts = svgStructure(result.svg), optimization = result.optimization, colorShift = vectorColorShift(pixels, rendered);
  const metrics: VectorUpscaleMetrics = { objects: counts.paths, anchors: counts.anchors, elapsedMs: performance.now() - started,
    vectorizeMs: Math.max(0, vectorElapsed - optimizeMs), optimizeMs,
    checkMs: performance.now() - checkStarted, renderMs: 0, fidelity: compared, precheck, colorShift,
    ...(optimization ? { optimization: (({ alternate: _, ...report }) => ({ ...report, elapsedMs: optimizeMs }))(optimization) } : {}) };
  const notices: string[] = [];
  if (metrics.colorShift?.warning) notices.push('部分大面积颜色与原图有偏差，请核对');
  if (optimization?.failure) notices.push(`结构优化失败，已保留未优化结果：${optimization.failure}`);
  const common = { svg: result.svg, width: target.width, height: target.height, metrics, notices };
  const limits = VECTOR_UPSCALE_SUITABILITY_LIMITS;
  if (compared.maeRGB > limits.maeRGB || compared.rmseRGB > limits.rmseRGB || compared.coreRatio > limits.coreRatio || compared.alphaMae > limits.alphaMae) {
    progress('优化', 1, '原尺寸回评超出矢量细节预算，未渲染目标大图'); metrics.elapsedMs = performance.now() - started;
    return { ...common, suitable: false, reason: '内容含较多照片纹理或复杂细节，矢量会丢细节，建议改用本地放大' };
  }
  if (!native && !options.rasterBackend) notices.push('浏览器使用离屏画布，限制为 1600 万像素、单边 8192；更大尺寸请用桌面版');
  progress('渲染', .9, native ? '使用桌面 SVG 渲染器按目标尺寸生成 PNG' : '按目标尺寸重新绘制矢量曲线');
  const renderStarted = performance.now();
  const pending = options.rasterBackend ? options.rasterBackend.renderPng(result.svg, target.width, target.height, signal) :
    native ? nativePng(result.svg, target, signal) : browserPng(result, target, signal);
  const png = await abortable(pending, signal); check(signal); validatePng(png, target);
  metrics.renderMs = performance.now() - renderStarted; metrics.elapsedMs = performance.now() - started;
  progress('渲染', 1, '矢量放大完成，PNG 尺寸已核验；SVG 可另存为矢量资产');
  check(signal); return { ...common, suitable: true, png };
}

/** 分区放大复用现有回评和渲染；vectorUpscale 原入口及其门禁保持不变。 */
export { fidelity as measureVectorUpscaleFidelity };
export async function renderVectorUpscalePng(result: StructuredRedrawResult, target: VectorUpscaleTarget,
  backend?: VectorUpscaleRasterBackend, signal?: AbortSignal): Promise<Uint8Array> {
  check(signal); validateTarget(target, isTauri || !!backend);
  const pending = backend ? backend.renderPng(result.svg, target.width, target.height, signal)
    : isTauri ? nativePng(result.svg, target, signal) : browserPng(result, target, signal);
  const png = await abortable(pending, signal); check(signal); validatePng(png, target); return png;
}
