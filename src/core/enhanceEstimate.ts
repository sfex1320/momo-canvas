import type { RasterPixels } from './vectorRebuild/structured/types';
import type { VectorUpscalePrecheck } from './enhanceVector';
import { prepareColorPalette } from './vectorRebuild/structured/colorMerge';
import { gradientRgb } from './vectorRebuild/structured/gradientPaint';
import type { EnhanceLocalData } from "./types";
import { createVosr2Template, selectVosrScale } from './comfyVosr2';

export type EnhanceEstimate = {
  width: number;
  height: number;
  pixels: number;
  tiles: number;
  tileSize: number;
  vramMb: number;
  ramMb: number;
  diskMb: number;
  secondsLow: number;
  secondsHigh: number;
  risk: "ok" | "warn" | "critical";
  note?: string;
};

/** 目标尺寸的共同语义：尺寸档 / 印刷 / 精确自定义长边。 */
export function enhanceTargetLong(target: EnhanceLocalData['target']): number {
  if (typeof target === 'string') return ({ '4k': 3840, '8k': 7680, '16k': 15360 })[target];
  return 'mode' in target && target.mode === 'print'
    ? Math.round(Math.max(target.wMm ?? 0, target.hMm ?? 0) / 25.4 * (target.dpi ?? 300))
    : 'longEdge' in target ? target.longEdge ?? 0 : 0;
}

/** 编辑菜单倍率精确换算；只在像素相等时使用尺寸档，不向上跳档。 */
export function enhanceTargetForFactor(width: number, height: number, factor: number): EnhanceLocalData['target'] {
  const longEdge = Math.round(Math.max(width, height) * factor);
  if (!Number.isFinite(longEdge) || longEdge < 64) throw Error('无法按原图倍率计算放大尺寸');
  return longEdge === 3840 ? '4k' : longEdge === 7680 ? '8k' : longEdge === 15360 ? '16k' : { longEdge };
}

function tileCount(length: number, tile: number, overlap: number) {
  if (length <= tile) return 1;
  return 1 + Math.ceil((length - tile) / Math.max(1, tile - overlap));
}

/**
 * 自动 Tile：把默认工作集控制在主流 4–8GB 独显也能稳定运行的区间。
 * DirectML 遇到更紧张的显存仍会在 Rust 侧逐级减半重试，因此这里偏向吞吐与稳定的平衡值。
 */
export function recommendedEnhanceTile(data: EnhanceLocalData): number {
  if (data.tileSize > 0) return Math.max(128, Math.round(data.tileSize / 32) * 32);
  return 256;
}

/** 运行前保守估算。用于风险提示与生产排期，不替代操作系统实际资源监控。 */
export function estimateEnhanceResources(inputW: number, inputH: number, data: EnhanceLocalData, globalOverlap = 32): EnhanceEstimate {
  const target = data.target;
  const long = typeof target === "string"
    ? ({ "4k": 3840, "8k": 7680, "16k": 15360 } as Record<string, number>)[target] ?? 3840
    : "mode" in target && target.mode === "print"
      ? Math.round((Math.max(target.wMm ?? 0, target.hMm ?? 0) / 25.4) * (target.dpi ?? 300))
      : "longEdge" in target ? target.longEdge ?? 3840 : 3840;
  const ratio = inputW / Math.max(1, inputH);
  const width = inputW >= inputH ? long : Math.max(1, Math.round(long * ratio));
  const height = inputH > inputW ? long : Math.max(1, Math.round(long / ratio));
  const pixels = width * height;
  if (data.engine === 'vosr') {
    // 固定模板的分块参数不受本地放大档位/细节强度影响；这里只作保守排期。
    const inputs = createVosr2Template().workflow['3'].inputs;
    const tileSize = Number(inputs.tile_size), overlap = Number(inputs.tile_overlap);
    const scale = selectVosrScale({ width: inputW, height: inputH }, { width, height });
    const modelPixels = inputW * inputH * scale * scale;
    const tiles = tileCount(inputW, tileSize, overlap) * tileCount(inputH, tileSize, overlap);
    const ramMb = Math.ceil((modelPixels * 32 + pixels * 24 + inputW * inputH * 16) / 1048576);
    // 此方式的存储沿现有 8 位结果规则，隐藏的旧位深值不参与估算。
    const bytesPerPixelDisk = data.outputFormat === 'tiff' ? 3.1 : data.outputFormat === 'jpeg' ? 0.55 : 2.1;
    let secondsLow = Math.ceil(10 + tiles * 4 + pixels / 1_000_000 * 0.2);
    let secondsHigh = Math.ceil(180 + tiles * 30 + pixels / 1_000_000);
    if (data.elapsedMs && data.resultEngine === 'vosr') {
      secondsLow = Math.max(secondsLow, Math.floor(data.elapsedMs / 1000 * 0.65));
      secondsHigh = Math.max(secondsHigh, Math.ceil(data.elapsedMs / 1000 * 1.45));
    }
    return { width, height, pixels, tiles, tileSize, vramMb: 8192 + Math.ceil(tileSize * tileSize * 8 / 1024), ramMb,
      diskMb: Math.ceil(pixels * bytesPerPixelDisk / 1048576), secondsLow, secondsHigh,
      risk: ramMb > 12_000 || pixels > 180_000_000 ? 'critical' : ramMb > 5_000 || pixels > 70_000_000 ? 'warn' : 'ok',
      note: `VOSR 2.0 先按模型 ${scale}×运行${long > Math.max(inputW, inputH) * scale ? '，再重采样到目标' : '，再对齐目标尺寸'}；显存与耗时仅保守估算，受显卡、插件和首次加载影响` };
  }
  const tile = recommendedEnhanceTile(data);
  const overlap = globalOverlap;
  const targetRatio = long / Math.max(1, inputW, inputH);
  const runSr = targetRatio > 1;
  const tiles = runSr ? tileCount(inputW, tile, overlap) * tileCount(inputH, tile, overlap) : 0;
  // 保守估算单模型的运行库和分块特征图；实际分配受驱动影响。
  const archFactor = 10.5;
  const residentModelsMb = 120;
  const vramMb = runSr ? Math.ceil(residentModelsMb + (tile * tile * archFactor) / 1024) : 0;
  // 模型读取完整原图，4× 中间图与最终图分开计入。横条含最大 8px halo，不按目标像素掩盖开销。
  // 与 Rust 安全门一致：整幅累加/主细节缓冲 + 最终浮点/Alpha/编码 + 源尺度分析 + 横条临时数组。
  const intermediatePixels = runSr ? inputW * inputH * 16 : 0;
  const stripPixels = runSr ? inputW * 4 * Math.min(inputH * 4, 256 + 16) : 0;
  const hybridBytes = data.engine === "hybrid" ? pixels * 28 + inputW * inputH * 64 : 0;
  const ramMb = Math.ceil((intermediatePixels * 16
    + hybridBytes + pixels * (data.bitDepth === 16 ? 32 : 24) + inputW * inputH * 80 + stripPixels * 192) / 1048576);
  const bytesPerPixelDisk = data.outputFormat === "tiff" ? (data.bitDepth === 16 ? 5.4 : 3.1) : data.outputFormat === "jpeg" ? 0.55 : data.bitDepth === 16 ? 4.0 : 2.1;
  const diskMb = Math.ceil((pixels * bytesPerPixelDisk) / 1048576);
  // 模型 Tile 远重于最终重采样/编码；原图完整输入的 Tile 数决定推理排期。
  const perTile = [0.25, 6];
  const finalMp = pixels / 1_000_000;
  let secondsLow = Math.ceil(Math.max(2, tiles * perTile[0] + finalMp * 0.12));
  let secondsHigh = Math.ceil(Math.max(secondsLow + 2, tiles * perTile[1] + finalMp * 0.7));
  if (data.engine === 'hybrid') { secondsLow += 3; secondsHigh += Math.ceil(15 + inputW * inputH / 1_000_000 * 8 + finalMp); }
  // 同一节点完成过任务后，以真实耗时校准下次预估；保留模型/尺寸公式作为下界，避免偶然快跑造成再次低估。
  if (data.elapsedMs && data.elapsedMs > 0) {
    const observed = data.elapsedMs / 1000;
    secondsLow = Math.max(secondsLow, Math.floor(observed * 0.65));
    secondsHigh = Math.max(secondsHigh, Math.ceil(observed * 1.45));
  }
  const risk = ramMb > 12_000 || pixels > 180_000_000 ? "critical" : ramMb > 5_000 || pixels > 70_000_000 ? "warn" : "ok";
  const localNote = targetRatio > 8
    ? "目标超过源图 8×：由 4× 模型结果插值扩展至目标尺寸"
    : targetRatio > 4 ? "原图完整输入模型，4× 结果以防振铃钳制插值放大到目标"
      : runSr ? "原图完整输入模型，4× 去纹理后以面积平均缩到目标" : "目标不大于原图，仅面积平均缩放";
  const note = data.engine === 'hybrid' ? `分区放大另计矢量回渲、合成与回评内存；${localNote}` : localNote;
  return { width, height, pixels, tiles, tileSize: tile, vramMb, ramMb, diskMb, secondsLow, secondsHigh, risk, note };
}

/** 矢量入口的廉价主色估计；独立 Worker 入口保证构建后不加载应用主入口。 */
export async function measureVectorPrecheck(source: RasterPixels, T: Readonly<{longEdge:number;minLongEdge:number;labMse:number;maeRGB:number;stableRatio:number}>, signal?: AbortSignal): Promise<VectorUpscalePrecheck> {
  const started = performance.now();
  const check = (signal?: AbortSignal) => signal?.throwIfAborted();
  check(signal);
  if (!(source.rgba instanceof Uint8ClampedArray) || source.rgba.length !== source.width * source.height * 4) throw Error('预检原图像素无效');
  if (Math.max(source.width, source.height) < T.minLongEdge)
    return { rejected: false, skipped: true, width: source.width, height: source.height, elapsedMs: performance.now() - started };
  const scale = Math.min(1, T.longEdge / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale)), height = Math.max(1, Math.round(source.height * scale));
  const rgba = new Uint8ClampedArray(width * height * 4);
  // 筛查副本用面积平均，透明 RGB 按覆盖率加权；完整原像素仍原封不动进入后续管线。
  for (let y = 0; y < height; y++) {
    check(signal);
    for (let x = 0; x < width; x++) {
      const sums = [0, 0, 0]; let alpha = 0, area = 0;
      const left = x * source.width / width, right = (x + 1) * source.width / width;
      const top = y * source.height / height, bottom = (y + 1) * source.height / height;
      for (let sy = Math.floor(top); sy < Math.ceil(bottom); sy++) for (let sx = Math.floor(left); sx < Math.ceil(right); sx++) {
        const weight = (Math.min(sx + 1, right) - Math.max(sx, left)) * (Math.min(sy + 1, bottom) - Math.max(sy, top));
        const i = (sy * source.width + sx) * 4, a = source.rgba[i + 3] / 255 * weight;
        for (let c = 0; c < 3; c++) sums[c] += source.rgba[i + c] * a;
        alpha += a; area += weight;
      }
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) rgba[i + c] = alpha ? Math.round(sums[c] / alpha) : 255;
      rgba[i + 3] = Math.round(alpha / area * 255);
    }
    if (y % 32 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  // 固定自动主色只用于内容筛查，与用户选择输出 8–32 色的参数独立。
  check(signal);
  const p = prepareColorPalette(rgba, width, height, { gradient: 'auto', layering: 'stacked' });
  let absolute = 0, squared = 0, count = 0;
  for (let i = 0; i < width * height; i++) {
    const color = p.palette[p.labels[i]]; if (!color || rgba[i * 4 + 3] < 128) continue;
    const rgb = color.gradient ? gradientRgb(color.gradient, i % width, Math.floor(i / width)) : color.rgb;
    for (let c = 0; c < 3; c++) { const d = rgba[i * 4 + c] - rgb[c]; absolute += Math.abs(d); squared += d * d; }
    count++;
  }
  check(signal);
  const maeRGB = absolute / (count * 3 || 1), rmseRGB = Math.sqrt(squared / (count * 3 || 1));
  const labMse = Math.min(...p.diagnostics.candidates.map(c => c.labMse));
  const stableRatio = p.diagnostics.stablePixels / (width * height);
  return { rejected: Number.isFinite(labMse) && labMse > T.labMse && (maeRGB > T.maeRGB || stableRatio < T.stableRatio),
    width, height, elapsedMs: performance.now() - started, maeRGB, rmseRGB, labMse, stableRatio };
}

if (typeof document === 'undefined' && typeof self !== 'undefined' && self.name === 'momo-vector-precheck' && typeof self.postMessage === 'function') {
  self.onmessage = async (event: MessageEvent<{ source: RasterPixels; limits: Parameters<typeof measureVectorPrecheck>[1] }>) => {
    try { self.postMessage({ result: await measureVectorPrecheck(event.data.source, event.data.limits) }); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
  };
}
