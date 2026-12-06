import type { ReplicaAlignmentReport, ReplicaHotCell } from './types.ts';

/** 判定局部网格为高误差热力块的平均绝对差阈值（0..255） */
export const HOT_CELL_DIFF_THRESHOLD = 18;

/** 默认叠图分析网格行列数 */
const DEFAULT_GRID_ROWS = 4;
const DEFAULT_GRID_COLS = 4;

/** 计算两像素在指定偏移处的平均绝对差（Alpha 一致时严格按 RGB 三通道均值，Alpha 异值时计入四通道） */
function pixelAbsDiffAt(
  refRgba: Uint8ClampedArray | Uint8Array,
  refIdx: number,
  renderedRgba: Uint8ClampedArray | Uint8Array,
  renIdx: number,
): number {
  const dr = Math.abs(refRgba[refIdx] - renderedRgba[renIdx]);
  const dg = Math.abs(refRgba[refIdx + 1] - renderedRgba[renIdx + 1]);
  const db = Math.abs(refRgba[refIdx + 2] - renderedRgba[renIdx + 2]);
  const da = Math.abs(refRgba[refIdx + 3] - renderedRgba[renIdx + 3]);
  return da === 0 ? (dr + dg + db) / 3 : (dr + dg + db + da) / 4;
}

/**
 * 对高误差局部网格通过窗口平移相关性搜索估算收敛修正偏移 `suggestedShiftPx`：
 * 若渲染结果相对参考图向右偏移了 `+3px`，则返回 `dx = -3`（提示将元素向左回调 3px 以对齐参考图）。
 */
function estimateCellSuggestedShift(
  refRgba: Uint8ClampedArray | Uint8Array,
  renderedRgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  zeroShiftDiff: number,
): { dx: number; dy: number } | undefined {
  const cellW = x1 - x0;
  const cellH = y1 - y0;
  if (cellW < 2 || cellH < 2) {
    return undefined;
  }

  // 搜索半径自适应：16×16 小图 ±4px，常规预览图最高 ±16px（涵盖 12px 级排版偏移）
  const maxShift = Math.min(16, Math.max(4, Math.floor(Math.min(width, height) / 4)));
  const stepX = Math.max(1, Math.floor(cellW / 16));
  const stepY = Math.max(1, Math.floor(cellH / 16));

  const evalCandidate = (dx: number, dy: number): number => {
    let sum = 0;
    let count = 0;
    for (let y = y0; y < y1; y += stepY) {
      const srcY = y - dy;
      if (srcY < 0 || srcY >= height) {
        continue;
      }
      for (let x = x0; x < x1; x += stepX) {
        const srcX = x - dx;
        if (srcX < 0 || srcX >= width) {
          continue;
        }
        const refIdx = (y * width + x) * 4;
        const renIdx = (srcY * width + srcX) * 4;
        sum += pixelAbsDiffAt(refRgba, refIdx, renderedRgba, renIdx);
        count++;
      }
    }
    // 至少保留该格半数有效重叠采样点，防止向画布外推移产生退化零分假象
    const expectedSamples =
      Math.ceil((y1 - y0) / stepY) * Math.ceil((x1 - x0) / stepX);
    if (count < Math.max(4, Math.floor(expectedSamples * 0.5))) {
      return Number.POSITIVE_INFINITY;
    }
    return sum / count;
  };

  const baselineDiff = evalCandidate(0, 0);
  const refBaseline = Number.isFinite(baselineDiff) ? baselineDiff : zeroShiftDiff;

  let bestDx = 0;
  let bestDy = 0;
  let bestDiff = refBaseline;
  let bestDistSq = 0;

  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const diff = evalCandidate(dx, dy);
      const distSq = dx * dx + dy * dy;
      if (
        diff + 1e-6 < bestDiff ||
        (Math.abs(diff - bestDiff) <= 1e-6 && distSq < bestDistSq)
      ) {
        bestDiff = diff;
        bestDx = dx;
        bestDy = dy;
        bestDistSq = distSq;
      }
    }
  }

  // 仅当平移后误差较原位显著下降（至少降低 15% 且绝对降幅 >= 4）时才给出位移建议
  if (
    (bestDx !== 0 || bestDy !== 0) &&
    bestDiff <= refBaseline * 0.85 &&
    refBaseline - bestDiff >= 4
  ) {
    return { dx: bestDx, dy: bestDy };
  }
  return undefined;
}

/**
 * 评估参考图（Trim Box）与宿主导回预览图（裁去出血边对齐 Trim Box）的 1:1 像素对齐度：
 * - 按 `4×4` 网格计算分块误差 `cellDiffs`、最大块误差 `worstCellDiff` 与整体相似度 `similarityScore`；
 * - 对块误差 `> 18` 的网格输出 `hotCells` 及局部平移收敛建议 `suggestedShiftPx`。
 */
export function evaluateReplicaAlignment(
  refRgba: Uint8ClampedArray | Uint8Array,
  renderedRgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): ReplicaAlignmentReport {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(
      `叠图评估图像宽高必须为正整数，当前传入: width=${width}, height=${height}`,
    );
  }
  const expectedLength = width * height * 4;
  if (refRgba.length !== expectedLength) {
    throw new RangeError(
      `参考图 RGBA 长度不匹配：期望 ${expectedLength} 字节，实际 ${refRgba.length} 字节`,
    );
  }
  if (renderedRgba.length !== expectedLength) {
    throw new RangeError(
      `渲染预览图 RGBA 长度不匹配：期望 ${expectedLength} 字节，实际 ${renderedRgba.length} 字节`,
    );
  }

  const gridRows = DEFAULT_GRID_ROWS;
  const gridCols = DEFAULT_GRID_COLS;
  const cellDiffs: number[] = new Array<number>(gridRows * gridCols).fill(0);
  const hotCells: ReplicaHotCell[] = [];

  let totalDiffSum = 0;
  let worstCellDiff = 0;

  for (let row = 0; row < gridRows; row++) {
    const y0 = Math.floor((row * height) / gridRows);
    const y1 = Math.floor(((row + 1) * height) / gridRows);
    for (let col = 0; col < gridCols; col++) {
      const x0 = Math.floor((col * width) / gridCols);
      const x1 = Math.floor(((col + 1) * width) / gridCols);

      let cellSum = 0;
      let cellPixels = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * width + x) * 4;
          const diff = pixelAbsDiffAt(refRgba, idx, renderedRgba, idx);
          cellSum += diff;
          cellPixels++;
        }
      }

      totalDiffSum += cellSum;
      const meanCellDiff = cellPixels > 0 ? cellSum / cellPixels : 0;
      const cellIdx = row * gridCols + col;
      cellDiffs[cellIdx] = meanCellDiff;

      if (meanCellDiff > worstCellDiff) {
        worstCellDiff = meanCellDiff;
      }

      if (meanCellDiff > HOT_CELL_DIFF_THRESHOLD) {
        const suggestedShiftPx = estimateCellSuggestedShift(
          refRgba,
          renderedRgba,
          width,
          height,
          x0,
          y0,
          x1,
          y1,
          meanCellDiff,
        );
        const hotCell: ReplicaHotCell = {
          row,
          col,
          meanDiff: meanCellDiff,
        };
        if (suggestedShiftPx) {
          hotCell.suggestedShiftPx = suggestedShiftPx;
        }
        hotCells.push(hotCell);
      }
    }
  }

  const meanAbsDiff = totalDiffSum / (width * height);
  const similarityScore = Math.max(0, Math.min(1, 1 - meanAbsDiff / 255));

  return {
    width,
    height,
    meanAbsDiff,
    worstCellDiff,
    similarityScore,
    gridRows,
    gridCols,
    cellDiffs,
    hotCells,
  };
}
