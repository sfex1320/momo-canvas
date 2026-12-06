/** FaceUpDAT 只向成品皮肤区回贴亮度细纹；图片、蒙版和权重均留在本机。 */
export type SkinTextureTier = "light" | "medium";
export type SkinTextureReason = "applied" | "no-face" | "empty-mask" | "misaligned" | "zero-strength";

export type SkinTextureTimings = {
  detectionMs: number;
  loadMs: number;
  inferenceMs: number;
  compositeMs: number;
  writeMs: number;
};

export type SkinTextureNativeResult = {
  outPath: string;
  width: number;
  height: number;
  applied: boolean;
  reason: SkinTextureReason;
  faceCount: number;
  skinPixels: number;
  lumaHfRmsBefore: number;
  lumaHfRmsAfter: number;
  elapsedMs: number;
  model: string;
  backend: string;
  timings: SkinTextureTimings;
  /** 首张可信人脸的归一化框；旧原生版本可以不返回。 */
  previewRect?: { x: number; y: number; w: number; h: number };
};

export type SkinTextureLocalResult = SkinTextureNativeResult & { url: string; status: string };
export type SkinTextureProgress = { stage: string; percent: number };
export type SkinTextureEvent =
  | { kind: "stage"; data: { stage: string; pct: number } }
  | { kind: "progress"; data: { pct: number } };

export type SkinTextureLocalOptions = {
  /** 归一化强度 0–1；不传时沿用参考评测的 0.8。 */
  strength?: number;
  /** 白色为允许、黑色为保护的 PNG；必须与底图同尺寸、同坐标，仍受五官保护区约束。 */
  maskSrc?: string;
  signal?: AbortSignal;
  onProgress?: (progress: SkinTextureProgress) => void;
};

const REASONS: readonly SkinTextureReason[] = ["applied", "no-face", "empty-mask", "misaligned", "zero-strength"];
const MAX_SIDE = 16_384;
const MAX_PIXELS = 268_435_456;
const DEFAULT_STRENGTH = 0.8;

/** 不进行截断：错误强度不得变成另一种处理设置。 */
export function validateSkinTextureParameters(tier: unknown, strength?: unknown): { tier: SkinTextureTier; strength: number | null } {
  if (tier !== "light" && tier !== "medium") throw new Error("皮肤纹理档位须为轻或中");
  if (strength !== undefined && (typeof strength !== "number" || !Number.isFinite(strength) || strength < 0 || strength > 1)) {
    throw new Error("皮肤纹理强度须为 0–1 的有限数值");
  }
  return { tier, strength: strength === undefined ? null : strength as number };
}

/** 路径转换后的第二道校验；最终链接、文件类型和真实落点由原生命令校验。 */
export function validateSkinTexturePath(path: string | null, label = "图片"): string {
  const local = path?.replace(/^\\\\\?\\([A-Za-z]:\\)/, "$1");
  if (!local || !/^[A-Za-z]:[\\/]/.test(local) || /[\x00-\x1f]/.test(local) || local.slice(2).includes(":")) {
    throw new Error(`${label}须为本机绝对路径（不支持网络盘、网址或内存图片）`);
  }
  if (/[\\/](?:\.{1,2})(?:[\\/]|$)/.test(local) || /^[A-Za-z]:[\\/]{2}/.test(local)) {
    throw new Error(`${label}路径含有无效的目录跳转`);
  }
  return local;
}

/** 原生跳过处理仍是正常结果，保留原因让后续界面明确展示。 */
export function skinTextureStatus(reason: SkinTextureReason, tier: SkinTextureTier): string {
  switch (reason) {
    case "applied": return `已补充${tier === "light" ? "轻档" : "中档"}皮肤细纹`;
    case "no-face": return "未检测到人脸，已保留底图";
    case "empty-mask": return "没有可处理的皮肤区域，已保留底图";
    case "misaligned": return "原图与底图人脸未对齐，已保留底图";
    case "zero-strength": return "皮肤纹理强度为零，已保留底图";
  }
}

export function skinTextureProgress(event: SkinTextureEvent, previousStage: string): SkinTextureProgress {
  const stage = event.kind === "stage" && event.data.stage ? event.data.stage : previousStage;
  const pct = event.data.pct;
  return { stage, percent: Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct * 100))) : 0 };
}

const nonnegative = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const dimension = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= MAX_SIDE;

/** 不再次向 WebView 解码超大成品；尺寸及像素不变量由原生写盘前验证。 */
export function validateSkinTextureResult(value: unknown): SkinTextureNativeResult {
  if (!value || typeof value !== "object") throw new Error("皮肤纹理返回结果无效");
  const r = value as SkinTextureNativeResult;
  const valid = dimension(r.width) && dimension(r.height) && r.width * r.height <= MAX_PIXELS
    && typeof r.applied === "boolean" && REASONS.includes(r.reason) && r.applied === (r.reason === "applied")
    && Number.isSafeInteger(r.faceCount) && r.faceCount >= 0 && r.faceCount <= 64
    && Number.isSafeInteger(r.skinPixels) && r.skinPixels >= 0 && r.skinPixels <= r.width * r.height
    && (!r.applied || (r.faceCount > 0 && r.skinPixels > 0))
    && (r.reason !== "no-face" || r.faceCount === 0)
    && nonnegative(r.lumaHfRmsBefore) && nonnegative(r.lumaHfRmsAfter) && nonnegative(r.elapsedMs)
    && typeof r.model === "string" && typeof r.backend === "string"
    && r.timings && [r.timings.detectionMs, r.timings.loadMs, r.timings.inferenceMs, r.timings.compositeMs, r.timings.writeMs].every(nonnegative);
  if (!valid || typeof r.outPath !== "string") throw new Error("皮肤纹理返回结果或尺寸校验失败");
  return { ...r, outPath: validateSkinTexturePath(r.outPath, "处理结果") };
}

export type SkinTextureNativeRequest = {
  taskId: string;
  basePath: string;
  originalPath: string;
  tier: SkinTextureTier;
  strength: number | null;
  maskPath: string | null;
};

type NativeChannel = { onmessage: (event: SkinTextureEvent) => void };
type NativeRuntime = {
  invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>;
  channel: () => NativeChannel;
  assetUrl: (path: string) => string;
  /** 原生已返回但取消先到时，只清理本任务新建的中间成品。 */
  discardResult?: (result: SkinTextureNativeResult) => Promise<void>;
};

/** 命令段与桌面模块加载分开，取消竞态和状态映射可用轻量替身验证。 */
export async function runSkinTextureRequest(
  request: SkinTextureNativeRequest,
  runtime: NativeRuntime,
  options?: Pick<SkinTextureLocalOptions, "signal" | "onProgress">,
): Promise<SkinTextureLocalResult> {
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(request.taskId)) throw new Error("皮肤纹理任务 ID 无效");
  validateSkinTextureParameters(request.tier, request.strength ?? undefined);
  validateSkinTexturePath(request.basePath, "底图");
  validateSkinTexturePath(request.originalPath, "原图");
  if (request.maskPath !== null) validateSkinTexturePath(request.maskPath, "皮肤蒙版");
  const signal = options?.signal;
  signal?.throwIfAborted();
  const onEvent = runtime.channel();
  let active = true;
  let stage = "准备皮肤纹理";
  onEvent.onmessage = (event) => {
    if (!active || signal?.aborted) return;
    const progress = skinTextureProgress(event, stage);
    stage = progress.stage;
    options?.onProgress?.(progress);
  };
  const onCancel = () => { void runtime.invoke("skin_texture_cancel", { taskId: request.taskId }).catch(() => undefined); };
  signal?.addEventListener("abort", onCancel, { once: true });
  let completed: SkinTextureNativeResult | undefined;
  let adopted = false;
  try {
    signal?.throwIfAborted();
    const result = validateSkinTextureResult(await runtime.invoke("skin_texture_run", { ...request, onEvent }));
    completed = result;
    signal?.throwIfAborted();
    const url = runtime.assetUrl(result.outPath);
    adopted = true;
    return { ...result, url, status: skinTextureStatus(result.reason, request.tier) };
  } catch (error) {
    signal?.throwIfAborted();
    throw error instanceof Error ? error : new Error(typeof error === "string" ? error : "皮肤纹理处理失败");
  } finally {
    active = false;
    signal?.removeEventListener("abort", onCancel);
    if (!adopted && completed?.applied) await runtime.discardResult?.(completed);
  }
}

/** 仅接收本地文件/资产地址；绝不连接 ComfyUI，也不加载未请求的纹理模型。 */
export async function skinTextureLocal(
  baseSrc: string,
  originalSrc: string,
  tier: SkinTextureTier,
  options?: SkinTextureLocalOptions,
): Promise<SkinTextureLocalResult> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    throw new Error("皮肤纹理仅桌面版支持（浏览器预览无本地推理）");
  }
  const parameters = validateSkinTextureParameters(tier, options?.strength);
  options?.signal?.throwIfAborted();
  const [{ Channel, invoke }, { assetUrl, localAssetPath }, { uid }] = await Promise.all([
    import("@tauri-apps/api/core"), import("./services/assetFiles"), import("./utils"),
  ]);
  options?.signal?.throwIfAborted();
  const resolvePath = (src: string, label: string): string => {
    if (typeof src !== "string" || !src) throw new Error(`${label}地址为空`);
    src = src.replace(/^\\\\\?\\([A-Za-z]:\\)/, "$1");
    if (!/^[A-Za-z]:[\\/]/.test(src)) {
      let parsed: URL;
      try { parsed = new URL(src); } catch { throw new Error(`${label}须为本机图片文件`); }
      const asset = (parsed.protocol === "asset:" && (!parsed.hostname || parsed.hostname === "localhost"))
        || (["http:", "https:"].includes(parsed.protocol) && parsed.hostname === "asset.localhost");
      const file = parsed.protocol === "file:" && (!parsed.hostname || parsed.hostname === "localhost");
      if ((!asset && !file) || parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error(`${label}须为本机图片文件（不支持网址、网络盘或内存图片）`);
      }
    }
    return validateSkinTexturePath(localAssetPath(src), label);
  };
  const basePath = resolvePath(baseSrc, "底图");
  const originalPath = resolvePath(originalSrc, "原图");
  const maskPath = options?.maskSrc === undefined ? null : resolvePath(options.maskSrc, "皮肤蒙版");
  // 蒙版内容、PNG 格式及底图坐标尺寸由原生命令强校验，不根据文件后缀猜测。
  return runSkinTextureRequest({ taskId: `skin_texture_${Date.now()}_${uid(12)}`, basePath, originalPath, ...parameters, maskPath }, {
    invoke,
    channel: () => new Channel<SkinTextureEvent>(),
    assetUrl,
    discardResult: async result => {
      if (result.outPath !== basePath && result.outPath !== originalPath && /(?:^|[\\/])skin-faceupdat-[^\\/]+\.png$/i.test(result.outPath)) {
        const { remove } = await import('@tauri-apps/plugin-fs');
        try { await remove(result.outPath); } catch { /* 取消后的清理不替换停止原因。 */ }
      }
    },
  }, options);
}

export const skinTextureDefaultStrength = DEFAULT_STRENGTH;
