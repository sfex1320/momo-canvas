import type {
  ParametricShapeKind,
  PatchPixelStats,
  RawDetectedElement,
  ReplicaElement,
} from './types.ts';

/** 合法的参数化基础版式几何形状集合 */
const VALID_PARAMETRIC_SHAPES: ReadonlySet<ParametricShapeKind> = new Set<ParametricShapeKind>([
  'rect',
  'round-rect',
  'ellipse',
  'line',
  'pill',
]);

/**
 * 四路版式元素确定性分类路由：
 * 1. 文字角色或包含非空文本内容 -> `'editable-text'`
 * 2. 基础版式几何形状或纯色/平滑渐变背景 -> `'parametric-vector'`（严禁走位图描摹产生毛刺）
 * 3. 高频连续色调摄影纹理或非矢量主体 -> `'smart-bitmap'`（严禁硬描摹产生海量碎锚点）
 * 4. 其余扁平图形 / Logo / 图标 / 装饰插画 -> `'svg-vector'`
 */
export function classifyElementRoute(
  candidate: RawDetectedElement,
  stats?: PatchPixelStats,
): ReplicaElement['kind'] {
  // 1. 活字优先：显式文字角色或携带非空文本
  if (
    candidate.role === 'text' ||
    (typeof candidate.text === 'string' && candidate.text.trim().length > 0)
  ) {
    return 'editable-text';
  }

  const hasValidShapeHint =
    candidate.shapeHint !== undefined && VALID_PARAMETRIC_SHAPES.has(candidate.shapeHint);
  const isLowColorSmoothPatch =
    stats !== undefined &&
    stats.uniqueColorRatio <= 0.05 &&
    stats.gradientSmoothness >= 0.85;

  // 2. 参数化原生几何：携带基础形状提示且色彩/平滑度符合纯色或标准渐变，或背景纯色层
  if (hasValidShapeHint) {
    if (!stats) {
      if (
        candidate.suggestedKind !== 'smart-bitmap'
      ) {
        return 'parametric-vector';
      }
    } else if (isLowColorSmoothPatch) {
      return 'parametric-vector';
    }
  } else if (candidate.role === 'background') {
    if (!stats) {
      if (
        candidate.suggestedKind === undefined ||
        candidate.suggestedKind === 'parametric-vector'
      ) {
        return 'parametric-vector';
      }
    } else if (isLowColorSmoothPatch) {
      return 'parametric-vector';
    }
  }

  // 3. 高清智能对象位图：高频连续色调（摄影人像/美食/产品/复杂光影纹理）或默认主体
  if (stats) {
    if (
      stats.uniqueColorRatio >= 0.35 ||
      (stats.edgeDensity >= 0.30 && stats.gradientSmoothness <= 0.45)
    ) {
      return 'smart-bitmap';
    }
  } else {
    if (
      (candidate.role === 'subject' && candidate.suggestedKind !== 'svg-vector') ||
      candidate.suggestedKind === 'smart-bitmap'
    ) {
      return 'smart-bitmap';
    }
    if (candidate.suggestedKind === 'parametric-vector') {
      return 'parametric-vector';
    }
  }

  // 4. 扁平图形、Logo、图标与装饰插画统一走闭合 SVG 矢量生成
  return 'svg-vector';
}

/**
 * 从 RGBA 像素缓冲区计算裁剪块色彩复杂度、渐变平滑度与边缘密度（纯内存计算，无 DOM 依赖）
 */
export function computePatchPixelStats(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): PatchPixelStats {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new RangeError(`裁剪块宽高必须为正整数，当前: ${width}×${height}`);
  }
  const expectedLen = width * height * 4;
  if (rgba.length !== expectedLen) {
    throw new RangeError(
      `RGBA 缓冲区长度不匹配：期望 ${expectedLen} 字节，实际 ${rgba.length} 字节`,
    );
  }

  // 按 5-bit/通道（32 级）量化颜色桶，抗微弱压缩噪点同时区分纯色/扁平色块与摄影连续色调
  const colorBuckets = new Set<number>();
  let hasAlpha = false;
  let visiblePixels = 0;

  for (let i = 0; i < expectedLen; i += 4) {
    const a = rgba[i + 3];
    if (a < 250) {
      hasAlpha = true;
    }
    if (a < 16) {
      continue;
    }
    visiblePixels++;
    const qr = rgba[i] >> 3;
    const qg = rgba[i + 1] >> 3;
    const qb = rgba[i + 2] >> 3;
    colorBuckets.add((qr << 10) | (qg << 5) | qb);
  }

  const denom = Math.max(1, visiblePixels);
  const uniqueColorRatio = Math.min(1, colorBuckets.size / Math.min(denom, 512));

  if (width < 2 && height < 2) {
    return {
      uniqueColorRatio,
      gradientSmoothness: 1,
      edgeDensity: 0,
      hasAlpha,
    };
  }

  let pairCount = 0;
  let strongEdgeCount = 0;
  let stepDiffSum = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (x + 1 < width) {
        const rIdx = idx + 4;
        const diff =
          (Math.abs(rgba[idx] - rgba[rIdx]) +
            Math.abs(rgba[idx + 1] - rgba[rIdx + 1]) +
            Math.abs(rgba[idx + 2] - rgba[rIdx + 2])) /
          3;
        stepDiffSum += diff;
        if (diff >= 28) {
          strongEdgeCount++;
        }
        pairCount++;
      }
      if (y + 1 < height) {
        const bIdx = idx + width * 4;
        const diff =
          (Math.abs(rgba[idx] - rgba[bIdx]) +
            Math.abs(rgba[idx + 1] - rgba[bIdx + 1]) +
            Math.abs(rgba[idx + 2] - rgba[bIdx + 2])) /
          3;
        stepDiffSum += diff;
        if (diff >= 28) {
          strongEdgeCount++;
        }
        pairCount++;
      }
    }
  }

  const safePairs = Math.max(1, pairCount);
  const meanStepDiff = stepDiffSum / safePairs;
  const edgeDensity = Math.min(1, strongEdgeCount / safePairs);
  const gradientSmoothness = Math.max(0, Math.min(1, 1 - meanStepDiff / 32));

  return {
    uniqueColorRatio,
    gradientSmoothness,
    edgeDensity,
    hasAlpha,
  };
}
