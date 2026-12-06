/** 本机 MCP 只接受节点的用户参数，不接受运行态与未知字段。 */
import type { AppNode } from "../types";
import { ENHANCE_ENGINES, assertEnhanceEngineActive, isEnhanceEngineRetired } from "../types";
import { nodePreviewMedia } from "../nodePreview";
import { getAgentDerivedCapability } from "../agentRuntime/derivedCapabilities";

const enhanceFields = ["engine", "target", "preset", "modelId", "tileSize", "detailStrength", "contentMode", "dejpeg", "faceRestore", "bitDepth", "outputFormat", "seedvrDitModel", "vectorColorCount", "skinTexture", "skinTextureStrength"];
const vectorFields = ["preset", "flatColors", "exportWidthMm", "exportScale", "colorMode", "hierarchical", "colorPrecision", "filterSpeckle", "pathPrecision", "geometry", "quality"];
export const FREE_ENHANCE_ENGINES = ENHANCE_ENGINES.filter(engine => engine.value !== 'model' && !isEnhanceEngineRetired(engine.value));

function only(value: Record<string, unknown>, fields: string[]) {
  if (Object.keys(value).some(key => !fields.includes(key))) throw Error("参数含未开放字段");
}
function choice(value: unknown, field: string, options: readonly unknown[]) {
  if (!options.includes(value)) throw Error(`${field} 选项无效`);
}
function number(value: unknown, field: string, min: number, max: number, integer = true) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw Error(`${field} 数值无效`);
}
function shortText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 256 || /^data:/i.test(value)) throw Error(`${field} 必须是有效短文本`);
}

export function assertFreeEnhance(engine: unknown) {
  assertEnhanceEngineActive(engine);
  if (engine === "model") throw Error("付费方式需在 MOMO 内手动运行");
  if (engine !== undefined) choice(engine, "engine", FREE_ENHANCE_ENGINES.map(option => option.value));
}

export function validateProcessingData(kind: "enhanceLocal" | "vectorize" | "imageEdit" | "videoEnhance", data: Record<string, unknown>) {
  if (kind === "imageEdit" || kind === "videoEnhance") {
    if (kind === "imageEdit" && data.operation === "hybrid") throw Error("分区放大已下架，请选择本地放大");
    getAgentDerivedCapability(kind)!.validate(data);
    return;
  }
  only(data, kind === "enhanceLocal" ? enhanceFields : vectorFields);
  if (kind === 'enhanceLocal') assertEnhanceEngineActive(data.engine);
  if (kind === "enhanceLocal" && data.engine !== 'vosr' && (data.skinTexture !== undefined || data.skinTextureStrength !== undefined)) throw Error('皮肤质感参数仅适用于 VOSR 方式');
  for (const [field, value] of Object.entries(data)) {
    if (kind === "enhanceLocal") {
      switch (field) {
        case "engine": assertFreeEnhance(value); break;
        case "target": {
          if (typeof value === "string") { choice(value, field, ["4k", "8k", "16k"]); break; }
          if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("target 目标尺寸无效");
          const target = value as Record<string, unknown>;
          if (target.mode === "print") {
            only(target, ["mode", "wMm", "hMm", "dpi"]);
            number(target.wMm, "wMm", 1, 20000, false); number(target.hMm, "hMm", 1, 20000, false); number(target.dpi, "dpi", 72, 2400, false);
          } else { only(target, ["longEdge"]); number(target.longEdge, "longEdge", 64, 32768); }
          break;
        }
        case "preset": choice(value, field, ["fast", "balanced", "professional", "portrait"]); break;
        case "modelId": case "seedvrDitModel": shortText(value, field); break;
        case "tileSize": number(value, field, 0, 4096); break;
        case "detailStrength": number(value, field, 0, 100); break;
        case "contentMode": choice(value, field, ["auto", "photo", "illustration", "poster", "portrait"]); break;
        case "dejpeg": choice(value, field, ["auto", "on", "off"]); break;
        case "faceRestore": choice(value, field, ["identity"]); break;
        case "bitDepth": choice(value, field, [8, 16]); break;
        case "outputFormat": choice(value, field, ["png", "jpeg", "tiff"]); break;
        case "vectorColorCount": choice(value, field, [8, 16, 24, 32]); break;
        case "skinTexture": if (value !== undefined) choice(value, field, ['off', 'light', 'medium']); break;
        case "skinTextureStrength": if (value !== undefined) number(value, field, 0, 1, false); break;
      }
    } else {
      switch (field) {
        case "preset": choice(value, field, ["auto", "poster", "comic", "bw", "photo", "line-art", "flat"]); break;
        case "flatColors": number(value, field, 2, 64); break;
        case "exportWidthMm": number(value, field, 1, 20000, false); break;
        case "exportScale": choice(value, field, [1, 2, 4, 8]); break;
        case "colorMode": choice(value, field, ["auto", "color", "binary"]); break;
        case "hierarchical": choice(value, field, ["stacked", "cutout"]); break;
        case "colorPrecision": number(value, field, 0, 10); break;
        case "filterSpeckle": number(value, field, 0, 40); break;
        case "pathPrecision": number(value, field, 0, 4); break;
        case "geometry": if (typeof value !== "boolean") throw Error("geometry 必须是布尔值"); break;
        case "quality": choice(value, field, ["fast", "balanced", "high-fidelity", "few-nodes"]); break;
      }
    }
  }
}

/** 必须能向画布处理链提供位图；SVG 结果与视频/文字不是图片输入。 */
export function hasImageOutput(node: AppNode) {
  if (node.data.ignored || node.type === "vectorize" || node.data.outMode === "prompt") return false;
  // 电商节点的切片缩略图只供预览，画布下游实际读取的是 result。
  if (node.type === "ecomImage") return typeof node.data.result === "string" && !!node.data.result.trim();
  if (["imageGen", "comfy", "relight", "multiAngle"].includes(node.type ?? "")) {
    const results = Array.isArray(node.data.results) ? node.data.results : [];
    if (results.length) {
      const picked = Number.isInteger(node.data.picked) ? Number(node.data.picked) : 0;
      return typeof results[picked] === "string" && !!results[picked].trim();
    }
    // 已完成的纯文字 ComfyUI 在调度器中视为新鲜输出，不能作为图片来源。
    if (node.type === "comfy" && node.data.status === "done" && typeof node.data.textOut === "string" && node.data.textOut.trim()) return false;
  }
  const media = nodePreviewMedia(node);
  if (media) return media.kind === "image";
  return ["imageGen", "comfy", "enhanceLocal", "imageEdit"].includes(node.type ?? "");
}

/** 只接受实际提供视频输出的节点；已完成的纯文字 ComfyUI 不能当视频。 */
export function hasVideoOutput(node: AppNode) {
  if (node.data.ignored) return false;
  if (node.type === "comfy") return Array.isArray(node.data.videoResults) && node.data.videoResults.some(v => typeof v === "string" && !!v.trim());
  const media = nodePreviewMedia(node);
  return media ? media.kind === "video" : ["videoGen", "videoEnhance"].includes(node.type ?? "");
}
