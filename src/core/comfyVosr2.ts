import { localComfyHost } from "./comfyOutput";
import type { ComfyTemplate } from "./types";

export const VOSR2_TEMPLATE_ID = "momo-vosr2-local-4x";
export const VOSR2_UPSCALE_PARAM = "3.upscale";
export const VOSR2_IMAGE_PARAM = "1.image";
export const VOSR2_DEFAULT_UPSCALE = 4;
export const VOSR2_MAX_OUTPUT_SIDE = 32_768;
export const VOSR2_MAX_OUTPUT_PIXELS = 268_000_000;

/** 按目标选最小可达的整数倍率；超过模型能力的目标由后续尺寸对齐完成。 */
export function selectVosrScale(source: { width: number; height: number }, target: number | { width: number; height: number }): number {
  const scale = typeof target === 'number' ? target / Math.max(source.width, source.height)
    : Math.max(target.width / source.width, target.height / source.height);
  if (!Number.isFinite(scale) || scale <= 0 || source.width < 1 || source.height < 1) throw Error('VOSR 2.0 原图或目标尺寸无效');
  return Math.max(2, Math.min(4, Math.ceil(scale)));
}

const VOSR2_TEMPLATE: ComfyTemplate = {
  id: VOSR2_TEMPLATE_ID,
  name: "VOSR 超分",
  workflow: {
    "1": {
      class_type: "LoadImage",
      inputs: { image: "" },
      _meta: { title: "原图与透明通道" },
    },
    "2": {
      class_type: "VOSR2ModelLoader",
      inputs: { model: "VOSR2", dtype: "bf16" },
      _meta: { title: "VOSR 2.0 · BF16" },
    },
    "3": {
      class_type: "VOSR2Upscale",
      inputs: {
        image: ["8", 0],
        model: ["2", 0],
        upscale: 4,
        seed: 42,
        color_alignment: "wavelet",
        tile_size: 512,
        tile_overlap: 64,
        vae_tile_size: 1024,
        vae_tile_overlap: 128,
      },
      _meta: { title: "VOSR 超分" },
    },
    "4": {
      class_type: "JoinImageWithAlpha",
      inputs: { image: ["3", 0], alpha: ["1", 1] },
      _meta: { title: "按原图透明度重建边缘" },
    },
    "5": {
      class_type: "PreviewImage",
      inputs: { images: ["4", 0] },
      _meta: { title: "输出图片" },
    },
    "6": {
      class_type: "ThresholdMask",
      inputs: { mask: ["1", 1], value: 0.999 },
      _meta: { title: "只处理全透明像素" },
    },
    "7": {
      class_type: "EmptyImage",
      inputs: { width: 64, height: 64, batch_size: 1, color: 0 },
      _meta: { title: "透明区的 RGB 底色" },
    },
    "8": {
      class_type: "ImageCompositeMasked",
      inputs: {
        destination: ["1", 0],
        source: ["7", 0],
        x: 0,
        y: 0,
        resize_source: true,
        mask: ["6", 0],
      },
      _meta: { title: "清除透明区的隐藏 RGB" },
    },
  },
  params: [
    {
      key: VOSR2_IMAGE_PARAM,
      nodeId: "1",
      input: "image",
      label: "原图",
      classType: "LoadImage",
      kind: "image",
      value: "",
    },
    {
      key: VOSR2_UPSCALE_PARAM,
      nodeId: "3",
      input: "upscale",
      label: "放大倍率",
      classType: "VOSR2Upscale",
      kind: "number",
      value: VOSR2_DEFAULT_UPSCALE,
      min: 2,
      max: 4,
      step: 1,
    },
  ],
  outputNodeId: "5",
  createdAt: 0,
};

/** 显式入口每次取得独立副本，运行期写参数不会污染内置模板。 */
export function createVosr2Template(): ComfyTemplate {
  return structuredClone(VOSR2_TEMPLATE);
}

/** VOSR 专用服务地址：仅 HTTP(S) 环回，不允许凭据、路径、查询或片段。 */
export function assertVosr2LocalHost(host: string): void {
  let url: URL;
  try {
    const value = host.trim();
    if (!value) throw new Error();
    url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
  } catch {
    throw new Error("VOSR 2.0 需要有效的本机 ComfyUI 地址");
  }
  if (
    !localComfyHost(url.toString()) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("VOSR 2.0 仅允许无凭据、无路径和查询参数的 HTTP(S) 环回 ComfyUI 地址（localhost/127.0.0.1/[::1]）");
  }
}

/** 在线 object_info 不得放大此内置模板的倍率或输出工作集边界。 */
export function assertVosr2OutputSize(width: number, height: number, upscale: number): void {
  if (!Number.isInteger(upscale) || upscale < 2 || upscale > 4) {
    throw new Error("VOSR 2.0 放大倍率须为 2–4 的整数");
  }
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error("VOSR 2.0 无法读取有效的原图尺寸");
  }
  const outputWidth = width * upscale;
  const outputHeight = height * upscale;
  if (
    outputWidth > VOSR2_MAX_OUTPUT_SIDE ||
    outputHeight > VOSR2_MAX_OUTPUT_SIDE ||
    outputWidth * outputHeight > VOSR2_MAX_OUTPUT_PIXELS
  ) {
    throw new Error(`VOSR 2.0 ${upscale}× 输出 ${outputWidth}×${outputHeight} 超出安全上限（2.68 亿像素 / 32768 边长），请降低倍率`);
  }
}
