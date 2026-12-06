/**
 * 超分双语义档位与印刷 300DPI 超分需求评估纯函数核。
 * 保持 100% 纯函数、零 Store 耦合，兼容桌面端、Web 端与 Node.js 直接运行。
 */

/** 超分双语义档位：原图超清（严格保真） vs 更多细节（受控纹理增强） */
export type UpscaleSemanticMode = 'fidelity-hd' | 'more-detail';

/** 超分档位配置 */
export interface UpscaleModeConfig {
  mode: UpscaleSemanticMode;
  scale: 2 | 4;
  /** 细节增强权重，标准区间 0..1（兼容 0..100 百分比输入） */
  detailWeight: number;
  /** 低于该有效 DPI 时自动触发超分（默认 300） */
  autoTriggerBelowDpi?: number;
}

/** 当前运行环境可用的超分能力快照 */
export interface UpscaleCapabilities {
  hasVosr: boolean;
  hasLocalSr: boolean;
  hasModelRedraw: boolean;
}

/** 解析后的超分执行计划 */
export interface UpscaleExecutionPlan {
  mode: UpscaleSemanticMode;
  scale: 2 | 4;
  engine: 'local' | 'vosr' | 'model';
  denoiseStrength: number;
  blendOriginalRatio: number;
  skinDetailPreset: 'off' | 'light' | 'medium';
  summaryLabel: string;
}

/** 印刷物理尺寸下的超分需求评估结果 */
export interface PrintSuperResolutionAssessment {
  needed: boolean;
  currentEffectiveDpi: number;
  recommendedScale: 1 | 2 | 4;
  requiredWidthPx: number;
  requiredHeightPx: number;
}

/** 默认「原图超清」档位配置 */
export const DEFAULT_FIDELITY_UPSCALE_CONFIG: Readonly<UpscaleModeConfig> = {
  mode: 'fidelity-hd',
  scale: 4,
  detailWeight: 0,
  autoTriggerBelowDpi: 300,
};

/** 默认「更多细节」档位配置 */
export const DEFAULT_MORE_DETAIL_UPSCALE_CONFIG: Readonly<UpscaleModeConfig> = {
  mode: 'more-detail',
  scale: 4,
  detailWeight: 0.5,
  autoTriggerBelowDpi: 300,
};

/**
 * 归一化细节增强权重至 [0, 1] 区间并保留两位小数。
 * 标准输入为 0..1 小数；若传入 > 1 且 <= 100 的数值，按百分比除以 100 兼容换算。
 */
export function normalizeDetailWeight(weight: number): number {
  if (typeof weight !== 'number' || !Number.isFinite(weight)) {
    throw new Error('细节权重必须是有效数字');
  }
  if (weight <= 0) return 0;
  if (weight > 1 && weight <= 100) {
    return Math.round(weight) / 100;
  }
  if (weight > 100) return 1;
  return Math.round(weight * 100) / 100;
}

/**
 * 将细节权重格式化为百分比标签（例如 0.65 -> "65%"）。
 */
export function formatDetailWeightPercent(weight: number): string {
  const normalized = normalizeDetailWeight(weight);
  return `${Math.round(normalized * 100)}%`;
}

/**
 * 根据用户所选语义档位与当前可用引擎能力，生成确定性的超分执行计划。
 */
export function resolveUpscaleExecutionPlan(
  cfg: UpscaleModeConfig,
  caps: UpscaleCapabilities,
): UpscaleExecutionPlan {
  if (!cfg || typeof cfg !== 'object') {
    throw new Error('超分配置不能为空');
  }
  if (cfg.scale !== 2 && cfg.scale !== 4) {
    throw new Error('超分倍率仅支持 2x 或 4x');
  }
  if (!caps || (!caps.hasLocalSr && !caps.hasVosr && !caps.hasModelRedraw)) {
    throw new Error(
      '当前无可用超分方式，请在设置中开启本地超分引擎（PULSE / VOSR）或配置可用重绘模型',
    );
  }

  if (cfg.mode === 'fidelity-hd') {
    const engine: UpscaleExecutionPlan['engine'] = caps.hasLocalSr
      ? 'local'
      : caps.hasVosr
        ? 'vosr'
        : 'model';
    return {
      mode: 'fidelity-hd',
      scale: cfg.scale,
      engine,
      denoiseStrength: 0.2,
      blendOriginalRatio: 0,
      skinDetailPreset: 'off',
      summaryLabel: `原图超清 · ${cfg.scale}x`,
    };
  }

  if (cfg.mode === 'more-detail') {
    const w = normalizeDetailWeight(cfg.detailWeight);
    const engine: UpscaleExecutionPlan['engine'] = caps.hasVosr
      ? 'vosr'
      : caps.hasModelRedraw
        ? 'model'
        : 'local';
    // 权重越高保留生成纹理细节越多、回融原图比例越低
    const blendOriginalRatio = originalBlendRatio(w);
    const denoiseStrength = Number((0.15 + w * 0.55).toFixed(2));
    const skinDetailPreset: UpscaleExecutionPlan['skinDetailPreset'] =
      w >= 0.6 ? 'medium' : w >= 0.25 ? 'light' : 'off';
    const percentText = `${Math.round(w * 100)}%`;

    return {
      mode: 'more-detail',
      scale: cfg.scale,
      engine,
      denoiseStrength,
      blendOriginalRatio,
      skinDetailPreset,
      summaryLabel: `更多细节 · ${cfg.scale}x · ${percentText}`,
    };
  }

  throw new Error('不支持的超分语义档位');
}

/**
 * 评估位图在目标物理毫米画幅与印刷 DPI（默认 300 DPI）下是否需要超分补足像素。
 */
export function needsPrintSuperResolution(
  naturalW: number,
  naturalH: number,
  targetWidthMm: number,
  targetHeightMm: number,
  targetDpi = 300,
): PrintSuperResolutionAssessment {
  if (
    !Number.isFinite(naturalW) ||
    naturalW <= 0 ||
    !Number.isFinite(naturalH) ||
    naturalH <= 0 ||
    !Number.isFinite(targetWidthMm) ||
    targetWidthMm <= 0 ||
    !Number.isFinite(targetHeightMm) ||
    targetHeightMm <= 0 ||
    !Number.isFinite(targetDpi) ||
    targetDpi <= 0
  ) {
    throw new Error('原图像素尺寸、目标毫米尺寸与目标 DPI 均必须为正数');
  }

  const wIn = targetWidthMm / 25.4;
  const hIn = targetHeightMm / 25.4;
  const rawEffectiveDpi = Math.min(
    (naturalW * 25.4) / targetWidthMm,
    (naturalH * 25.4) / targetHeightMm,
  );
  const currentEffectiveDpi = Math.round(rawEffectiveDpi);
  const requiredWidthPx = Math.max(1, Math.round(wIn * targetDpi));
  const requiredHeightPx = Math.max(1, Math.round(hIn * targetDpi));

  if (
    rawEffectiveDpi >= targetDpi ||
    (naturalW >= requiredWidthPx && naturalH >= requiredHeightPx)
  ) {
    return {
      needed: false,
      currentEffectiveDpi,
      recommendedScale: 1,
      requiredWidthPx,
      requiredHeightPx,
    };
  }

  // 若 2× 放大即可达到目标 DPI 的 95% 以上，推荐 2x；否则推荐 4x（如本地 PULSE v0.4.1 4x）
  const recommendedScale: 2 | 4 = rawEffectiveDpi * 2 >= targetDpi * 0.95 ? 2 : 4;

  return {
    needed: true,
    currentEffectiveDpi,
    recommendedScale,
    requiredWidthPx,
    requiredHeightPx,
  };
}

/** 节点持久化字段使用百分数，和通用计划的 0..1 权重分开解析。 */
export function resolveLocalUpscaleParams(data: {
  upscaleSemanticMode?: unknown;
  detailStrength?: unknown;
}): { mode: 'faithful' | 'detailed'; detailStrength: number; blendOriginalRatio: number } {
  const mode = data.upscaleSemanticMode === 'detailed' ? 'detailed' : 'faithful';
  const strength = data.detailStrength;
  const detailStrength = typeof strength === 'number' && Number.isFinite(strength)
    ? Math.max(0, Math.min(100, strength))
    : 50;
  return {
    mode,
    detailStrength,
    blendOriginalRatio: mode === 'detailed' ? originalBlendRatio(detailStrength / 100) : 0,
  };
}

function originalBlendRatio(detailWeight: number): number {
  return Number(((1 - detailWeight) * 0.65).toFixed(2));
}

type RgbaImage = { width: number; height: number; data: Uint8ClampedArray };

function validateRgba({ width, height, data }: RgbaImage): void {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
      !(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
    throw new Error('回融图片尺寸或 RGBA 缓冲不匹配');
  }
}

/** Catmull–Rom 核。按像素中心对齐，越界采样复制最邻近的边缘像素。 */
function cubicAxis(sourceSize: number, outputSize: number) {
  const indices = new Int32Array(outputSize * 4);
  const weights = new Float64Array(outputSize * 4);
  for (let out = 0; out < outputSize; out++) {
    const pixel = (out + 0.5) * sourceSize / outputSize - 0.5;
    const base = Math.floor(pixel);
    const t = pixel - base;
    const at = out * 4;
    indices.set([base - 1, base, base + 1, base + 2].map(i => Math.max(0, Math.min(sourceSize - 1, i))), at);
    weights[at] = -0.5 * t * (1 - t) ** 2;
    weights[at + 1] = 1 + t * t * (1.5 * t - 2.5);
    weights[at + 2] = 0.5 * t * (1 + t * (4 - 3 * t));
    weights[at + 3] = -0.5 * t * t * (1 - t);
  }
  return { indices, weights };
}

/** 双三次对齐后按指定比例回融 RGB。插值用预乘 Alpha，成品沿用超分 Alpha。 */
export function blendUpscaledWithOriginalRgba(upscaled: RgbaImage, original: RgbaImage, ratio: number): RgbaImage {
  validateRgba(upscaled);
  validateRgba(original);
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) throw new RangeError('原图回融比例必须在 0 到 1 之间');
  if (ratio <= 0.001) return upscaled;

  const { width, height } = upscaled;
  const data = new Uint8ClampedArray(upscaled.data);
  const srWeight = 1 - ratio;
  if (width === original.width && height === original.height) {
    for (let i = 0; i < data.length; i += 4) {
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * srWeight + original.data[i + c] * ratio);
    }
    return { width, height, data };
  }

  const horizontal = cubicAxis(original.width, width);
  const vertical = cubicAxis(original.height, height);
  const rowCache = Array.from({ length: 4 }, () => ({ sourceY: -1, data: new Float64Array(width * 4) }));
  const rowFor = (sourceY: number) => {
    // 四个相邻源行的编号模 4 各不相同，边缘重复行可直接复用。
    const row = rowCache[sourceY % 4];
    if (row.sourceY === sourceY) return row.data;
    row.sourceY = sourceY;
    row.data.fill(0);
    for (let x = 0; x < width * 4; x += 4) {
      for (let tap = 0; tap < 4; tap++) {
        const src = (sourceY * original.width + horizontal.indices[x + tap]) * 4;
        const alphaWeight = original.data[src + 3] * horizontal.weights[x + tap];
        row.data[x + 3] += alphaWeight;
        for (let c = 0; c < 3; c++) row.data[x + c] += original.data[src + c] * alphaWeight;
      }
    }
    return row.data;
  };

  for (let y = 0; y < height; y++) {
    const at = y * 4;
    const a = rowFor(vertical.indices[at]);
    const b = rowFor(vertical.indices[at + 1]);
    const c = rowFor(vertical.indices[at + 2]);
    const d = rowFor(vertical.indices[at + 3]);
    const [wa, wb, wc, wd] = vertical.weights.subarray(at, at + 4);
    for (let x = 0; x < width * 4; x += 4) {
      const alpha = a[x + 3] * wa + b[x + 3] * wb + c[x + 3] * wc + d[x + 3] * wd;
      for (let channel = 0; channel < 3; channel++) {
        const i = x + channel;
        const sample = alpha > 1e-6 ? (a[i] * wa + b[i] * wb + c[i] * wc + d[i] * wd) / alpha : 0;
        const originalChannel = Math.round(Math.max(0, Math.min(255, sample)));
        const out = y * width * 4 + i;
        data[out] = Math.round(data[out] * srWeight + originalChannel * ratio);
      }
    }
  }
  return { width, height, data };
}
