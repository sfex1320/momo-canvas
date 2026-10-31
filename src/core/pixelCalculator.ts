import type { ComfyExposedParam } from "./types";

export type PixelMode = "mp" | "k" | "size";
export function calculatePixels(mode: PixelMode, amount: number, ratioW: number, ratioH: number, width: number, height: number, align: number) {
  const values = mode === "size" ? [width, height, align] : [amount, ratioW, ratioH, align];
  if (values.some(v => !Number.isFinite(v) || v <= 0) || !Number.isInteger(align)) return null;
  let w = width, h = height;
  if (mode === "mp") { w = Math.sqrt(amount * 1e6 * ratioW / ratioH); h = w * ratioH / ratioW; }
  if (mode === "k") { w = amount * 1024 * ratioW / Math.max(ratioW, ratioH); h = amount * 1024 * ratioH / Math.max(ratioW, ratioH); }
  w = Math.max(align, Math.round(w / align) * align);
  h = Math.max(align, Math.round(h / align) * align);
  if (!Number.isFinite(w * h) || Math.max(w, h) > 65536) return null;
  let a = w, b = h;
  while (b) [a, b] = [b, a % b];
  return { width: w, height: h, pixels: w * h, mp: w * h / 1e6, k: Math.max(w, h) / 1024, ratio: `${w / a}:${h / a}` };
}

/** 只自动配对同一节点的宽、高，避免误改工作流中别的尺寸。 */
export function pixelParamPairs(params: ComfyExposedParam[]) {
  return params.filter(p => p.kind === "number" && /^(width|image_width|w)$/i.test(p.input)).flatMap(w => {
    const h = params.find(p => p.nodeId === w.nodeId && p.kind === "number" && /^(height|image_height|h)$/i.test(p.input));
    return h ? [{ id: w.key, width: w, height: h }] : [];
  });
}

/* ---------------- 倍率换算（原三种模式之外的第四种；倍率不受像素对齐截断） ---------------- */

export type ScaleBasis = "width" | "height";

export type ScaleResult = {
  /** 精确倍率（基准维目标 / 当前；乘另一维得实际尺寸）；回填/复制用这个原始值，不做位数截断 */
  ratio: number;
  /** 倍率的可读小数：有限小数给全精确位（去尾零）；循环小数给 6 位近似并标 approx */
  ratioText: string;
  /** true = 倍率是循环/超长小数，ratioText 只是近似（如 1/3），精确语义以 ratio/乘后尺寸为准 */
  approx: boolean;
  /** 乘后实际宽高（未对齐、未取整——倍率换算不做像素对齐截断） */
  width: number;
  height: number;
  /** 两维比例不一致：单一等比倍率无法同时命中目标宽高，另一维必有偏差 */
  aspectMismatch: boolean;
  /** 基准维说明（「宽」/「高」），与另一维的实际值/目标值（aspectMismatch 时二者不同） */
  basisLabel: string;
  otherLabel: string;
  otherActual: number;
  otherTarget: number;
};

/** 数值找最短有限小数表示（1.5625、2、0.25）；超过 12 位仍不闭合视为循环小数 → 近似 */
function exactDecimal(v: number): { text: string; approx: boolean } {
  if (!Number.isFinite(v)) return { text: "", approx: false };
  if (Number.isInteger(v)) return { text: String(v), approx: false };
  for (let d = 1; d <= 12; d++) {
    const s = v.toFixed(d);
    if (Number(s) === v) return { text: s, approx: false };
  }
  return { text: v.toFixed(6), approx: true };
}

/** 倍率换算：按宽或按高取倍率，显示乘后实际宽高；比例不一致时如实标注，不虚报同时命中两维。 */
export function calculateScale(baseW: number, baseH: number, targetW: number, targetH: number, basis: ScaleBasis): ScaleResult | null {
  const vals = [baseW, baseH, targetW, targetH];
  if (vals.some(v => !Number.isFinite(v) || v <= 0)) return null;
  const ratio = basis === "width" ? targetW / baseW : targetH / baseH;
  const width = baseW * ratio;
  const height = baseH * ratio;
  const aspectMismatch = Math.abs(targetW / baseW - targetH / baseH) > 1e-9;
  const { text, approx } = exactDecimal(ratio);
  return {
    ratio,
    ratioText: text,
    approx,
    width,
    height,
    aspectMismatch,
    basisLabel: basis === "width" ? "宽" : "高",
    otherLabel: basis === "width" ? "高" : "宽",
    otherActual: basis === "width" ? height : width,
    otherTarget: basis === "width" ? targetH : targetW,
  };
}

/** 可填入倍率的放大类数值参数：只认可靠命名（scale_by / upscale_by / scale_factor / upscale_factor）。 */
export function scaleParamCandidates(params: ComfyExposedParam[]): ComfyExposedParam[] {
  return params.filter(p => p.kind === "number" && /^(scale_by|upscale_by|scale_factor|upscale_factor)$/i.test(p.input));
}

/** 回填倍率保留完整精度（不截位）——显示用 ratioText，存储与提交用这个原始值。 */
export function scaleValueForParam(ratio: number): number {
  return ratio;
}
