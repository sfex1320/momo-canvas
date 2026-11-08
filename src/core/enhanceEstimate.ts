import type { EnhanceLocalData } from "./types";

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
  if (data.preset === "fast") return 512;
  if (data.preset === "professional" && data.contentMode === "illustration" && data.detailStrength > 0) return 256;
  return data.preset === "professional" ? 320 : 384;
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
  const tile = recommendedEnhanceTile(data);
  const overlap = data.preset === "professional" ? 48 : globalOverlap;
  const targetRatio = long / Math.max(1, inputW, inputH);
  const runSr = targetRatio > 1;
  const tiles = runSr ? tileCount(inputW, tile, overlap) * tileCount(inputH, tile, overlap) : 0;
  const manualDetail = data.detailStrength > 0 && data.detailStrength !== 45;
  // 第二神经模型只在用户手动把细节强度调到 >0 且目标不超过 8× 时启用。
  // 印刷精修默认是单主模型 + 确定性保真链，不能再按双模型高估资源。
  const fusion = runSr && manualDetail && targetRatio <= 8;
  // Tile 推理的显存主要由中间特征图决定，近似与 tile² 成正比；双模型不会同时执行，
  // 但 Session 权重会同时驻留。数值是保守排期估算，不冒充驱动层实时读数。
  const archFactor = fusion ? 13.5 : data.preset === "fast" ? 5.2 : 10.5;
  const residentModelsMb = fusion ? 420 : data.preset === "fast" ? 120 : 260;
  const vramMb = runSr ? Math.ceil(residentModelsMb + (tile * tile * archFactor) / 1024) : 0;
  // 模型读取完整原图，4× 中间图与最终图分开计入。横条含最大 8px halo，不按目标像素掩盖开销。
  // 与 Rust 安全门一致：整幅累加/主细节缓冲 + 最终浮点/Alpha/编码 + 源尺度分析 + 横条临时数组。
  const intermediatePixels = runSr ? inputW * inputH * 16 : 0;
  const stripPixels = runSr ? inputW * 4 * Math.min(inputH * 4, 256 + 16) : 0;
  const ramMb = Math.ceil((intermediatePixels * (fusion ? 36 : 16)
    + pixels * (data.bitDepth === 16 ? 32 : 24) + inputW * inputH * 80 + stripPixels * 192) / 1048576);
  const bytesPerPixelDisk = data.outputFormat === "tiff" ? (data.bitDepth === 16 ? 5.4 : 3.1) : data.outputFormat === "jpeg" ? 0.55 : data.bitDepth === 16 ? 4.0 : 2.1;
  const diskMb = Math.ceil((pixels * bytesPerPixelDisk) / 1048576);
  // 模型 Tile 远重于最终重采样/编码；原图完整输入的 Tile 数决定推理排期。
  const perTile = data.preset === "fast" ? [1.2, 6] : fusion ? [18, 58] : data.preset === "portrait" ? [9, 34] : [7, 28];
  const finalMp = pixels / 1_000_000;
  let secondsLow = Math.ceil(Math.max(2, tiles * perTile[0] + finalMp * 0.12));
  let secondsHigh = Math.ceil(Math.max(secondsLow + 2, tiles * perTile[1] + finalMp * 0.7));
  // 同一节点完成过任务后，以真实耗时校准下次预估；保留模型/尺寸公式作为下界，避免偶然快跑造成再次低估。
  if (data.elapsedMs && data.elapsedMs > 0) {
    const observed = data.elapsedMs / 1000;
    secondsLow = Math.max(secondsLow, Math.floor(observed * 0.65));
    secondsHigh = Math.max(secondsHigh, Math.ceil(observed * 1.45));
  }
  const risk = ramMb > 12_000 || pixels > 180_000_000 ? "critical" : ramMb > 5_000 || pixels > 70_000_000 ? "warn" : "ok";
  const note = targetRatio > 8
    ? "目标超过源图 8×：无法恢复真实细节，已自动关闭细节模型并用邻域钳制插值完成尺寸"
    : targetRatio > 4 ? "原图完整输入模型，4× 结果以防振铃钳制插值放大到目标"
      : runSr ? "原图完整输入模型，4× 去纹理后以面积平均缩到目标" : "目标不大于原图，仅面积平均缩放";
  return { width, height, pixels, tiles, tileSize: tile, vramMb, ramMb, diskMb, secondsLow, secondsHigh, risk, note };
}
