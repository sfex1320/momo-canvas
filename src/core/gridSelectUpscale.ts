/**
 * 宫格结果图（四宫格 / 九宫格 / 十六宫格及自定义行列）选格无损裁切与批量超分几何规划核。
 * 纯内存计算，零 Store 耦合，支持前端 Canvas / Web Worker 与 Node.js 直接复用。
 */

/** 单个宫格裁切整数像素矩形描述 */
export interface GridCellCropRect {
  cellIndex: number;
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 常用宫格预设识别（支持 '2x2' | '3x3' | '4x4' 字符串或总格数） */
export function detectCommonGridPreset(
  presetOrCount: string | number,
): { rows: number; cols: number } {
  if (typeof presetOrCount === 'string') {
    const match = /^([1-8])\s*[xX×]\s*([1-8])$/u.exec(presetOrCount.trim());
    if (match) {
      return { rows: Number(match[1]), cols: Number(match[2]) };
    }
    throw new Error(`不支持的宫格预设「${presetOrCount}」，请使用 2x2、3x3 或 4x4`);
  }

  if (typeof presetOrCount === 'number' && Number.isInteger(presetOrCount)) {
    switch (presetOrCount) {
      case 1:
        return { rows: 1, cols: 1 };
      case 2:
        return { rows: 1, cols: 2 };
      case 4:
        return { rows: 2, cols: 2 };
      case 6:
        return { rows: 2, cols: 3 };
      case 8:
        return { rows: 2, cols: 4 };
      case 9:
        return { rows: 3, cols: 3 };
      case 12:
        return { rows: 3, cols: 4 };
      case 16:
        return { rows: 4, cols: 4 };
      default: {
        const root = Math.round(Math.sqrt(presetOrCount));
        if (presetOrCount > 0 && root >= 1 && root <= 8 && root * root === presetOrCount) {
          return { rows: root, cols: root };
        }
      }
    }
  }

  throw new Error(`无法识别宫格数量「${String(presetOrCount)}」，请选择 4（2x2）、9（3x3）或 16（4x4）`);
}

/** 在保证最小剩余边长 >= 1px 的前提下应用两侧内缩容差 */
function applyAxisGutter(
  rawStart: number,
  rawEnd: number,
  insetStart: number,
  insetEnd: number,
  maxBound: number,
): { pos: number; size: number } {
  const clampedStart = Math.max(0, Math.min(maxBound - 1, rawStart));
  const clampedEnd = Math.max(clampedStart + 1, Math.min(maxBound, rawEnd));
  const rawSpan = clampedEnd - clampedStart;

  if (rawSpan <= 1 || insetStart + insetEnd <= 0) {
    return { pos: clampedStart, size: rawSpan };
  }

  if (rawSpan > insetStart + insetEnd) {
    return {
      pos: clampedStart + insetStart,
      size: rawSpan - insetStart - insetEnd,
    };
  }

  // 极端微缩图下按比例缩减容差，确保至少保留 1px 有效尺寸
  const availableTrim = rawSpan - 1;
  const totalInset = insetStart + insetEnd;
  const actualStartInset = Math.floor((availableTrim * insetStart) / totalInset);
  const actualEndInset = availableTrim - actualStartInset;
  return {
    pos: clampedStart + actualStartInset,
    size: Math.max(1, rawSpan - actualStartInset - actualEndInset),
  };
}

/**
 * 计算选中宫格的无损裁切像素框，并自动在内部相邻格线处扣除分割白线容差（trimGutterPx）。
 * 对重复索引自动去重并保留用户的选择先后顺序。
 */
export function computeGridCellCropRects(
  imageW: number,
  imageH: number,
  rows: number,
  cols: number,
  selectedIndices: readonly number[],
  trimGutterPx = 2,
): GridCellCropRect[] {
  if (!Number.isFinite(imageW) || imageW <= 0 || !Number.isFinite(imageH) || imageH <= 0) {
    throw new Error('宫格原图宽高必须为正数');
  }
  const W = Math.floor(imageW);
  const H = Math.floor(imageH);

  if (!Number.isInteger(rows) || rows < 1 || rows > 8 || !Number.isInteger(cols) || cols < 1 || cols > 8) {
    throw new Error('宫格行列数必须为 1 到 8 之间的整数');
  }
  if (W < cols || H < rows) {
    throw new Error(`原图尺寸（${W}×${H}）过小，无法切分 ${rows}×${cols} 宫格`);
  }
  if (!Array.isArray(selectedIndices) || selectedIndices.length === 0) {
    throw new Error('请至少选择一个需要裁切超分的宫格');
  }
  if (!Number.isFinite(trimGutterPx) || trimGutterPx < 0) {
    throw new Error('宫格分割线容差像素不能为负数');
  }

  const gutter = Math.round(trimGutterPx);
  const totalCells = rows * cols;
  const seen = new Set<number>();
  const uniqueIndices: number[] = [];

  for (const idx of selectedIndices) {
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= totalCells) {
      throw new Error(`宫格索引 ${String(idx)} 越界，有效范围为 0..${totalCells - 1}`);
    }
    if (!seen.has(idx)) {
      seen.add(idx);
      uniqueIndices.push(idx);
    }
  }

  return uniqueIndices.map((cellIndex) => {
    const row = Math.floor(cellIndex / cols);
    const col = cellIndex % cols;

    const rawX0 = Math.round((col * W) / cols);
    const rawX1 = Math.round(((col + 1) * W) / cols);
    const rawY0 = Math.round((row * H) / rows);
    const rawY1 = Math.round(((row + 1) * H) / rows);

    // 仅在内部相邻格线处扣除分割线容差，外边缘贴齐原图边界不误伤构图
    const insetLeft = col > 0 ? gutter : 0;
    const insetRight = col < cols - 1 ? gutter : 0;
    const insetTop = row > 0 ? gutter : 0;
    const insetBottom = row < rows - 1 ? gutter : 0;

    const xSpan = applyAxisGutter(rawX0, rawX1, insetLeft, insetRight, W);
    const ySpan = applyAxisGutter(rawY0, rawY1, insetTop, insetBottom, H);

    return {
      cellIndex,
      row,
      col,
      x: xSpan.pos,
      y: ySpan.pos,
      width: xSpan.size,
      height: ySpan.size,
    };
  });
}

/**
 * 在内存 RGBA 像素缓冲区上对多个宫格矩形执行逐像素无损裁切。
 */
export async function cropImageDataToCells(
  sourceRgba: Uint8ClampedArray,
  imageW: number,
  imageH: number,
  rects: readonly GridCellCropRect[],
): Promise<Array<{ rect: GridCellCropRect; data: Uint8ClampedArray }>> {
  if (!(sourceRgba instanceof Uint8ClampedArray)) {
    throw new Error('源图像数据必须是 Uint8ClampedArray RGBA 缓冲区');
  }
  if (!Number.isInteger(imageW) || imageW <= 0 || !Number.isInteger(imageH) || imageH <= 0) {
    throw new Error('源图像宽高必须为正整数');
  }
  if (sourceRgba.length !== imageW * imageH * 4) {
    throw new Error(
      `源像素缓冲区长度（${sourceRgba.length}）与图像尺寸（${imageW}×${imageH}×4）不匹配`,
    );
  }
  if (!Array.isArray(rects)) {
    throw new Error('裁切矩形列表无效');
  }

  return rects.map((rect) => {
    const { x, y, width, height } = rect;
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      x < 0 ||
      y < 0 ||
      width < 1 ||
      height < 1 ||
      x + width > imageW ||
      y + height > imageH
    ) {
      throw new Error(`宫格 #${rect.cellIndex} 裁切框超出原图有效像素边界`);
    }

    const cellBytes = new Uint8ClampedArray(width * height * 4);
    const rowByteLength = width * 4;
    for (let rowOffset = 0; rowOffset < height; rowOffset++) {
      const srcStart = ((y + rowOffset) * imageW + x) * 4;
      const dstStart = rowOffset * rowByteLength;
      cellBytes.set(sourceRgba.subarray(srcStart, srcStart + rowByteLength), dstStart);
    }

    return {
      rect: { ...rect },
      data: cellBytes,
    };
  });
}
