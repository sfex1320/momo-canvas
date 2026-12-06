import { Channel, invoke } from "@tauri-apps/api/core";
import { imageDims } from "./imageInfo";
import { assetUrl, fetchBytes } from "./services/assetFiles";
import { isTauri, uid } from "./utils";

export type DenoiseLocalResult = {
  url: string;
  outPath: string;
  width: number;
  height: number;
  elapsedMs: number;
  tiles: number;
  strength: number;
  model: string;
};

type DenoiseEvent =
  | { kind: "stage"; data: { stage: string; pct: number } }
  | { kind: "progress"; data: { pct: number } };

type NativeResult = {
  outPath: string;
  width: number;
  height: number;
  elapsedMs: number;
  tiles: number;
  strength: number;
  model: string;
  backend: string;
};

const MAX_INPUT_BYTES = 128 * 1024 * 1024;
const validDimension = (value: number) => Number.isSafeInteger(value) && value > 0 && value <= 32_768;

/** 本地 CPU 自适应去噪，正式命令只接收输入图与强度。 */
export async function denoiseLocal(
  src: string,
  strength: number,
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: { stage: string; percent: number }) => void;
  },
): Promise<DenoiseLocalResult> {
  if (!isTauri) throw new Error("本地去噪仅桌面版支持（浏览器预览无本地处理命令）");
  if (!Number.isInteger(strength) || strength < 1 || strength > 100) throw new Error("去噪强度须为 1–100 的整数");
  const signal = options?.signal;
  signal?.throwIfAborted();
  const sourceDims = await imageDims(src);
  signal?.throwIfAborted();
  if (!sourceDims || !validDimension(sourceDims.w) || !validDimension(sourceDims.h)) throw new Error("无法读取原图尺寸或原图尺寸无效");
  // 不经 Canvas：保留原始编码字节与 ICC；原样保留 Alpha，Rust 按解码尺寸限制工作集。
  const { bytes } = await fetchBytes(src, {
    maxBytes: MAX_INPUT_BYTES,
    assertCurrent: () => signal?.throwIfAborted(),
  });
  signal?.throwIfAborted();
  if (!bytes.length || bytes.length > MAX_INPUT_BYTES) throw new Error("输入图片为空或超过 128MiB 上限");

  const taskId = `denoise_${Date.now()}_${uid(12)}`;
  const onEvent = new Channel<DenoiseEvent>();
  let stage = "准备本地去噪";
  onEvent.onmessage = (event) => {
    if (signal?.aborted) return;
    if (event.kind === "stage") stage = event.data.stage;
    const fraction = event.data.pct;
    options?.onProgress?.({
      stage,
      percent: Number.isFinite(fraction) ? Math.max(0, Math.min(100, Math.round(fraction * 100))) : 0,
    });
  };
  const onCancel = () => {
    void invoke("denoise_cancel", { taskId }).catch(() => undefined);
  };
  signal?.addEventListener("abort", onCancel, { once: true });
  try {
    // 监听器先安装，覆盖 invoke 前取消；Rust 同样保留提前到达的取消标记。
    signal?.throwIfAborted();
    const result = await invoke<NativeResult>("denoise_run", { taskId, inputBytes: bytes, strength, onEvent });
    signal?.throwIfAborted();
    if (
      !result ||
      typeof result.outPath !== "string" ||
      !result.outPath ||
      !validDimension(result.width) ||
      !validDimension(result.height) ||
      result.width !== sourceDims.w ||
      result.height !== sourceDims.h ||
      result.strength !== strength ||
      !Number.isSafeInteger(result.tiles) ||
      result.tiles < 1 ||
      !Number.isFinite(result.elapsedMs) ||
      result.elapsedMs < 0
    ) {
      throw new Error("本地去噪返回结果或 PNG 尺寸校验失败");
    }
    const url = assetUrl(result.outPath);
    const outputDims = await imageDims(url);
    signal?.throwIfAborted();
    if (!outputDims || outputDims.w !== sourceDims.w || outputDims.h !== sourceDims.h) {
      throw new Error("本地去噪 PNG 无法读取或输出尺寸与原图不一致");
    }
    return {
      url,
      outPath: result.outPath,
      width: result.width,
      height: result.height,
      elapsedMs: result.elapsedMs,
      tiles: result.tiles,
      strength: result.strength,
      model: result.model,
    };
  } finally {
    signal?.removeEventListener("abort", onCancel);
  }
}
