/**
 * 绘画模型家族元数据 — 按所选模型动态决定节点/面板出哪些参数
 *  - banana   Nano Banana 系列（Gemini 生图）：宽高比 + 1K/2K/4K，最多 14 张参考图
 *  - gpt      GPT Image 系列：任意宽x高（16 的倍数，1:3~3:1，最大 3840x2160）+ 质量四档
 *  - seedream 即梦 Seedream 系列（中转常见）：2K 级预设尺寸，组图参考最多 10 张
 *  - flux     FLUX 系列（schnell/dev/pro/kontext）：1K 级预设，尺寸 16 的倍数
 *  - qwen     千问/万相图像（qwen-image / wanx）：官方推荐分辨率预设
 *  - kolors   可图/可灵图像：1K 级预设
 *  - generic  其他 OpenAI 兼容生图：预设尺寸 + 自定义宽高
 */
import type { CustomProtocol, ModelCard, RoleSlot } from "./types";
import { isGrsaiHost } from './grsaiHosts';
import { submitTemplateUses } from './protocolTemplate';

export function imageQualityNotice(card: ModelCard, protocols: CustomProtocol[]): string | undefined {
  if (card.protocol === "codex") return "Codex 会员通道不接收质量参数";
  if (!card.protocol.startsWith("custom:")) return;
  if (generationTemplateUses(card, protocols, ["quality"]) === false) return "此通道未接收质量参数，按所选型号生成";
}

/** Grsai 现有 Banana 卡可共存 GPT；后者使用站点已公开的 OpenAI 图片接口。 */
export function grsaiGptRoute(card: ModelCard): ModelCard {
  if (!/^gpt-image-2(?:\.[56])?(?:$|-)/i.test(card.model)) return card;
  try {
    const url = new URL(card.baseUrl);
    if (!isGrsaiHost(card.baseUrl)) return card;
    if (!/^\/(?:v1\/?)?$/.test(url.pathname)) return card;
    return { ...card, protocol: "openai", baseUrl: `${url.origin}/v1` };
  } catch { return card; }
}

export type ImageFamily = "banana" | "gpt" | "seedream" | "flux" | "qwen" | "kolors" | "generic";

/** 与家族识别共用，兼容中转站的模型别名。 */
export function isGptImageModel(model: string): boolean {
  return /(?:chat)?gpt[-_]?image/i.test(model);
}

/** OpenAI GPT Image 与 Codex 没有独立反向提示词参数；中转站其他模型保持原协议。 */
export function imageNegativeSupport(card: Pick<ModelCard, "protocol" | "model">): { supported: boolean; reason?: string } {
  if (card.protocol === "codex" || card.protocol === "openai" && isGptImageModel(card.model)) {
    return { supported: false, reason: "该模型不支持反向提示词，已有内容会并入提示词" };
  }
  return { supported: true };
}

/** 与反向提示词共用能力边界，不能把随机种子发送给严格图片接口。 */
export function imageSeedSupport(card: Pick<ModelCard, "protocol" | "model">): { supported: boolean; reason?: string } {
  if (card.protocol === "codex" || card.protocol === "openai" && isGptImageModel(card.model)) {
    return { supported: false, reason: "该模型不支持种子，已有值保留但不会发送" };
  }
  return { supported: true };
}

/** 参数面板复用发送能力；原生 Gemini 未暴露独立字段，已解析模板只展示实际消费的参数。未知模板保留入口。 */
export function imageGenerationSupport(card: Pick<ModelCard, "protocol" | "model">, protocols?: CustomProtocol[]) {
  const negativeInPrompt = !imageNegativeSupport(card).supported;
  const consumes = (name: string) => !card.protocol.startsWith("custom:") || generationTemplateUses(card, protocols, [name]) !== false;
  const proto = protocols?.find(p => `custom:${p.id}` === card.protocol);
  const spec = (...names: string[]) => !proto || submitTemplateUses(proto, names) !== false;
  return {
    seed: card.protocol !== "gemini" && imageSeedSupport(card).supported && consumes("seed"),
    negative: card.protocol !== "gemini" && imageNegativeSupport(card).supported && consumes("negative"),
    negativeInPrompt,
    aspect: spec('aspect', 'size'),
    resolution: spec('resolution', 'size'),
    size: spec('size'),
  };
}

export function transparentBackgroundSupport(card: Pick<ModelCard, "protocol" | "model">): { supported: boolean; reason?: string } {
  if (import.meta.env?.DEV && card.protocol === "mock") return { supported: true };
  if (card.protocol === "codex") return { supported: false, reason: "Codex 通道无法确认实际模型和透明参数" };
  if (card.protocol !== "openai") return { supported: false, reason: "该协议没有透明背景参数" };
  if (!/^gpt-image-2\.[56](?:$|-)/i.test(card.model)) return { supported: false, reason: "仅 GPT Image 2.5 / 2.6 系列支持透明背景" };
  return { supported: true };
}

/** GPT Image 2.6 系列（官方型号 gpt-image-2.6-flare / gpt-image-2.6-sunburst，兼容中转站同前缀别名）。 */
export function isGptImage26(model = ""): boolean {
  return /^gpt[-_]?image[-_]?2\.6(?:$|[-_])/i.test(model);
}

/** GPT Image 2.6 新增参数（输出 GIF/SVG、复杂度）只在 OpenAI 协议按官方字段发送；Codex 与自定义协议不发送。 */
export function gptImage26Features(card: Pick<ModelCard, "protocol" | "model">): { gif: boolean; svg: boolean; complexity: boolean; reason?: string } {
  if (import.meta.env?.DEV && card.protocol === "mock") return { gif: true, svg: true, complexity: true };
  if (!isGptImage26(card.model)) return { gif: false, svg: false, complexity: false, reason: "仅 GPT Image 2.6 系列支持" };
  if (card.protocol !== "openai") return { gif: false, svg: false, complexity: false, reason: card.protocol === "codex" ? "Codex 通道无法传递这些参数" : "该协议没有这些参数" };
  return { gif: true, svg: true, complexity: true };
}

/** 标注引导编辑（images/edits 的 markup）：官方说明 2.5 与 2.6 系列支持，且只走 OpenAI 协议。 */
export function gptMarkupSupport(card: Pick<ModelCard, "protocol" | "model">): { supported: boolean; reason?: string } {
  if (import.meta.env?.DEV && card.protocol === "mock") return { supported: true };
  if (card.protocol !== "openai") return { supported: false, reason: card.protocol === "codex" ? "Codex 通道无法传递标注层" : "该协议没有标注参数" };
  if (!/^gpt[-_]?image[-_]?2\.[56](?:$|[-_])/i.test(card.model)) return { supported: false, reason: "仅 GPT Image 2.5 / 2.6 系列支持标注引导" };
  return { supported: true };
}

export function imageFamily(card: Pick<ModelCard, "protocol" | "model">): ImageFamily {
  if (import.meta.env?.DEV && card.protocol === "mock") return "gpt";
  const m = card.model.toLowerCase();
  if (card.protocol === "gemini" || m.includes("banana") || (m.includes("gemini") && m.includes("image"))) return "banana";
  if (isGptImageModel(m)) return "gpt";
  if (m.includes("seedream") || m.includes("seededit")) return "seedream";
  if (m.includes("flux")) return "flux";
  if (m.includes("qwen-image") || m.includes("qwen_image") || m.includes("wanx") || /(^|\W)wan2/.test(m)) return "qwen";
  if (m.includes("kolors") || m.includes("kling-image") || m.includes("kling_image")) return "kolors";
  return "generic";
}

export const FAMILY_LABEL: Record<ImageFamily, string> = {
  banana: "Nano Banana / Gemini",
  gpt: "GPT Image",
  seedream: "即梦 Seedream",
  flux: "FLUX",
  qwen: "千问/万相",
  kolors: "可图/可灵",
  generic: "通用生图",
};

/** Nano Banana 宽高比档位（imageConfig.aspectRatio） */
export const BANANA_ASPECTS = ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "16:9", "9:16", "21:9"];
/** Nano Banana 分辨率档位（imageConfig.imageSize） */
export const BANANA_SIZES = ["1K", "2K", "4K"];

export const GPT_QUALITIES: { value: string; label: string }[] = [
  { value: "auto", label: "自动" },
  { value: "high", label: "高" },
  { value: "medium", label: "中" },
  { value: "low", label: "低" },
];

/** 2.5 / 2.6 的 Flare、Sunburst 均支持六档质量；型号与质量是独立参数。 */
export function gptQualities(model = "") {
  return /gpt[-_]?image[-_]?2\.[56]/i.test(model)
    ? [GPT_QUALITIES[0], { value: "max", label: "最高" }, { value: "xhigh", label: "精细" }, ...GPT_QUALITIES.slice(1)]
    : GPT_QUALITIES;
}

export function gptImageVariant(model = "") {
  if (/gpt[-_]?image[-_]?2\.[56].*sunburst/i.test(model)) return "Sunburst · 复杂创作";
  if (/gpt[-_]?image[-_]?2\.[56].*flare/i.test(model)) return "Flare · 快速创作";
  return "";
}

/** GPT Image 常用宽高比（比例限制 1:3 ~ 3:1），配合分辨率档位换算实际宽高 */
export const GPT_RATIOS = ["1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "16:9", "9:16", "21:9", "2:1", "1:2"];
/** GPT Image 分辨率档位（按像素总量：1K ≈ 1MP · 2K ≈ 4MP · 4K ≈ 8MP） */
export const GPT_TIERS = ["1K", "2K", "4K"];
const TIER_AREA: Record<string, number> = {
  "1K": 1024 * 1024,
  "2K": 2048 * 2048,
  "4K": 3840 * 2160,
};

/** 解析 "16:9" / "16x9" / "1.85:1" 之类的比例串，返回 w/h 数值比（非法返回 null） */
export function parseRatio(ratio: string): number | null {
  const m = ratio.trim().match(/^(\d+(?:\.\d+)?)\s*[:：xX×/]\s*(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const rw = parseFloat(m[1]);
  const rh = parseFloat(m[2]);
  if (!rw || !rh) return null;
  return rw / rh;
}

/** 自定义 GPT 宽高在提交前统一合法化；保留比例，不裁切或补画板。 */
export function normalizeGptImageSize(width: number, height: number): { w: number; h: number; adjusted: boolean } {
  if (![width, height].every(v => Number.isFinite(v) && v > 0)) throw Error("生成尺寸的宽高必须为正数");
  const ratio = width / height;
  if (ratio < 1 / 3 || ratio > 3) throw Error("GPT 图片比例须在 1:3–3:1 之间，请调整宽高");
  const scale = Math.max(256 / Math.min(width, height), Math.min(1, 3840 / Math.max(width, height), Math.sqrt(TIER_AREA["4K"] / width / height)));
  let w = Math.max(256, Math.round(width * scale / 16) * 16);
  let h = Math.max(256, Math.round(height * scale / 16) * 16);
  // 与 gptSize 一致：就近取整超过像素上限时，逐步缩短长边。
  while (w * h > TIER_AREA["4K"]) { if (w >= h) w -= 16; else h -= 16; }
  // 极限比例附近的独立取整也不能让请求越过 3:1。
  while (w > h * 3) w -= 16;
  while (h > w * 3) h -= 16;
  return { w, h, adjusted: w !== width || h !== height };
}

/** 按家族上限与所选倍数合法化；GPT 默认路径逐字节保留 P7 的取整结果。 */
export function normalizeImageSize(width: number, height: number, options: {multiple?: number; family: ImageFamily}): {w: number; h: number; adjusted: boolean} {
  const {family} = options, minimum = family === 'gpt' || family === 'flux' ? 16 : 8;
  const multiple = Math.max(minimum, options.multiple ?? minimum);
  if (![8, 16, 32, 64].includes(multiple)) throw Error('尺寸倍数只支持 8、16、32 或 64');
  if (family === 'gpt' && multiple === 16) return normalizeGptImageSize(width, height);
  if (![width, height].every(v => Number.isFinite(v) && v > 0)) throw Error('生成尺寸的宽高必须为正数');
  if (family === 'gpt' && (width / height < 1 / 3 || width / height > 3)) throw Error('GPT 图片比例须在 1:3–3:1 之间，请调整宽高');
  const cap = FAMILY_EDGE_CAP[family], area = family === 'gpt' ? TIER_AREA['4K'] : family === 'banana' ? 4096 * 4096 : 16_000_000;
  const scale = Math.max(256 / Math.min(width, height), Math.min(1, cap / Math.max(width, height), Math.sqrt(area / width / height)));
  const align = (v: number) => Math.min(Math.floor(cap / multiple) * multiple, Math.max(256, Math.round(v * scale / multiple) * multiple));
  let w = align(width), h = align(height);
  while (w * h > area) {if (w >= h) w -= multiple; else h -= multiple;}
  if (family === 'gpt') {while (w > h * 3) w -= multiple; while (h > w * 3) h -= multiple;}
  return {w, h, adjusted: w !== width || h !== height};
}

/** 比例 + 分辨率档 → 实际宽高（16 的倍数，长边不超过 3840；比例超出 1:3~3:1 返回 null） */
export function gptSize(ratio: string, tier: string): { w: number; h: number } | null {
  const r = parseRatio(ratio);
  if (!r || r < 1 / 3 - 1e-6 || r > 3 + 1e-6) return null;
  const area = TIER_AREA[tier] ?? TIER_AREA["1K"];
  let h = Math.sqrt(area / r);
  let w = h * r;
  const cap = 3840;
  if (w > cap) {
    w = cap;
    h = w / r;
  }
  if (h > cap) {
    h = cap;
    w = h * r;
  }
  const to16 = (v: number) => Math.max(256, Math.round(v / 16) * 16);
  w = to16(w);
  h = to16(h);
  // 两边独立四舍五入可能超过 829 万像素（如 4:3 超清）；缩短长边至合法步长。
  while (w * h > TIER_AREA["4K"]) {
    if (w >= h) w -= 16;
    else h -= 16;
  }
  return { w, h };
}

/** 给定 w/h 数值比，返回列表中最接近的比例档（默认 Banana 档位，跳过 auto） */
export function nearestAspect(r: number, list: string[] = BANANA_ASPECTS): string {
  let best = "1:1";
  let bestDiff = Infinity;
  for (const a of list) {
    const v = parseRatio(a);
    if (!v) continue;
    // 用对数距离，避免 16:9 与 9:16 之间不对称
    const diff = Math.abs(Math.log(v) - Math.log(r));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = a;
    }
  }
  return best;
}

export type SizePreset = { ratio: string; w: number; h: number };

/** 通用生图预设尺寸 */
export const GENERIC_PRESETS: SizePreset[] = [
  { ratio: "1:1", w: 1024, h: 1024 },
  { ratio: "3:4", w: 768, h: 1024 },
  { ratio: "4:3", w: 1024, h: 768 },
  { ratio: "2:3", w: 1024, h: 1536 },
  { ratio: "3:2", w: 1536, h: 1024 },
  { ratio: "9:16", w: 1080, h: 1920 },
  { ratio: "16:9", w: 1920, h: 1080 },
];

/** 即梦 Seedream：2K 级（4.0 支持直出 2K~4K，中转按 WxH 传） */
const SEEDREAM_PRESETS: SizePreset[] = [
  { ratio: "1:1", w: 2048, h: 2048 },
  { ratio: "3:4", w: 1728, h: 2304 },
  { ratio: "4:3", w: 2304, h: 1728 },
  { ratio: "2:3", w: 1664, h: 2496 },
  { ratio: "3:2", w: 2496, h: 1664 },
  { ratio: "9:16", w: 1440, h: 2560 },
  { ratio: "16:9", w: 2560, h: 1440 },
];

/** FLUX：1K 级、16 的倍数 */
const FLUX_PRESETS: SizePreset[] = [
  { ratio: "1:1", w: 1024, h: 1024 },
  { ratio: "3:4", w: 864, h: 1152 },
  { ratio: "4:3", w: 1152, h: 864 },
  { ratio: "2:3", w: 832, h: 1216 },
  { ratio: "3:2", w: 1216, h: 832 },
  { ratio: "9:16", w: 768, h: 1344 },
  { ratio: "16:9", w: 1344, h: 768 },
];

/** 千问/万相：官方推荐档 */
const QWEN_PRESETS: SizePreset[] = [
  { ratio: "1:1", w: 1328, h: 1328 },
  { ratio: "3:4", w: 1140, h: 1472 },
  { ratio: "4:3", w: 1472, h: 1140 },
  { ratio: "2:3", w: 1056, h: 1584 },
  { ratio: "3:2", w: 1584, h: 1056 },
  { ratio: "9:16", w: 928, h: 1664 },
  { ratio: "16:9", w: 1664, h: 928 },
];

/** 各家族允许的最长边（放大清晰度档时的硬上限，超了服务端会 400 或静默缩回） */
const FAMILY_EDGE_CAP: Record<ImageFamily, number> = {
  banana: 4096,
  gpt: 3840,
  seedream: 4096, // Seedream 4.0 直出 4K
  flux: 2048,
  qwen: 1664, // 万相官方推荐档上限
  kolors: 2048,
  generic: 4096,
};

/**
 * 家族预设尺寸 × 清晰度档 → 实际宽高。
 * 以前非 banana/gpt 家族拿到 resolution 直接丢掉（创作助手明说 4K 也只出 1K），
 * 这里按像素面积把预设放大到目标档，同时守住各家族的最长边上限。
 */
export function scalePresetToTier(p: SizePreset, tier: string | undefined, f: ImageFamily): { w: number; h: number } {
  const target = TIER_AREA[tier ?? "1K"];
  const area = p.w * p.h;
  // 只放大不缩小：seedream 预设本来就是 2K 级，选 1K/2K 时保持官方推荐值
  if (!target || target <= area) return { w: p.w, h: p.h };
  let k = Math.sqrt(target / area);
  const cap = FAMILY_EDGE_CAP[f];
  const long = Math.max(p.w, p.h) * k;
  if (long > cap) k = cap / Math.max(p.w, p.h);
  const to16 = (v: number) => Math.max(256, Math.round(v / 16) * 16);
  return { w: to16(p.w * k), h: to16(p.h * k) };
}

/** 该家族在面板上展示的预设尺寸组（banana/gpt 走各自专用面板，不用这个） */
export function familyPresets(f: ImageFamily): SizePreset[] {
  switch (f) {
    case "seedream":
      return SEEDREAM_PRESETS;
    case "flux":
      return FLUX_PRESETS;
    case "qwen":
      return QWEN_PRESETS;
    default:
      return GENERIC_PRESETS;
  }
}

/** 单次最多生成张数 */
export function familyMaxCount(f: ImageFamily): number {
  if (f === "gpt") return 10;
  if (f === "seedream") return 6;
  return 4;
}

/** 最多接收的上游参考图张数 */
export function familyMaxRef(f: ImageFamily): number {
  if (f === "banana") return 14;
  if (f === "gpt") return 16;
  if (f === "seedream") return 10;
  return 8;
}

/* ================= 对话模型能力（视觉输入 / 自带联网搜索） ================= */
export type ChatCaps = {
  /** 支持图片输入（多模态） */
  vision: boolean;
  /** 模型自带联网搜索（请求里带 tools 即可，无需外部搜索接口） */
  builtinSearch: boolean;
  /** 能力依据说明（UI 提示用） */
  note?: string;
};

/** 识图先读草稿槽位或运行卡片的覆盖，再按名单判断；不访问任何 store。 */
export function chatCaps(card: Pick<ModelCard, "id" | "protocol" | "model" | "visionOverride">, slot?: RoleSlot): ChatCaps {
  const saved = slot
    ? slot.protocol === card.protocol && slot.models.includes(card.model) ? slot.visionOverrides?.[card.model] : undefined
    : card.visionOverride;
  const override = typeof saved === "boolean" ? saved : undefined;
  if (card.protocol === "codex") return { vision: override ?? true, builtinSearch: false, note: override === false ? "Codex 会员" : "Codex 会员 · 视觉与创作" };
  // 本地 GGUF 的注册表能力由生成卡片的一端携带，不靠名字猜。
  if (card.protocol === "llamacpp" || (card.id && card.id.startsWith("local-gguf"))) {
    return { vision: override ?? false, builtinSearch: false,
      note: override === undefined ? "本地模型" : override ? "本地视觉模型" : "本地文本模型" };
  }
  const m = card.model.toLowerCase();
  // 协议本身不等于视觉能力（Anthropic 兼容端点也可能承载纯文本模型）。
  // MiniMax Anthropic 官方：M3 支持图/视频，M2.x 仅文本与工具块，因此只能精确放行 M3。
  const vision = override ?? (!isGptImageModel(m) && (
    // GPT 5 及以后沿用视觉输入；生图专用 GPT Image 不属于对话模型。
    /gpt-(?:[5-9]|[1-9]\d+)(?:[.-]|$)/.test(m) ||
    // 本机中转站的 Kimi k3 别名已通过真实图像请求验证；不泛化放行 k 系列。
    m === "k3" ||
    card.protocol === "gemini" ||
    /(claude|gemini)/.test(m) ||
    // 明确带视觉的系列 / 视觉后缀（vl、-v、vision、omni）；纯推理模型（o1/o3）不算。
    /(gpt-4o|gpt-4\.1|gpt-4v|kimi|moonshot|minimax[-_ ]?m3|glm-4\.\dv|glm-4v|glm-5|qwen.*(vl|omni)|doubao.*(vision|seed-1|1\.5-vision)|step-1o|step-1v|hunyuan-vision|internvl|minicpm-v|llava|deepseek-vl|pixtral|llama.*vision|grok.*vision)/.test(
      m,
    )));
  // 「自带联网」以能否真的构造出该协议下的 tools 请求体为准，判定与发送不再各说各话：
  // anthropic 协议走服务端 web_search 工具形态；gemini/ollama 没有对应形态，不注入
  const builtinSearch =
    card.protocol === "anthropic"
      ? !!anthropicWebSearchTools(card.model)
      : card.protocol !== "gemini" && card.protocol !== "ollama" && !!builtinSearchTools(card.model);
  const notes: string[] = [];
  if (vision) notes.push("视觉");
  if (builtinSearch) {
    if (/glm/.test(m)) notes.push("GLM 自带联网");
    else if (/hunyuan/.test(m)) notes.push("混元自带联网");
    else notes.push("自带联网");
  }
  return { vision, builtinSearch, note: notes.join(" · ") || undefined };
}

/**
 * OpenAI 兼容协议下，各家族「自带联网」的 tools 请求体（中转站不支持时由调用方降级）。
 * 只收录「一次请求内就能出结果」的形态；Kimi/Moonshot 的 $web_search 属于 builtin_function，
 * 需要客户端把 tool_calls 原样回传再续一轮，本项目的流式实现不做工具回传，
 * 因此不在这里登记（Kimi 走内置搜索接口，效果一致且不会中途失败）。
 */
export function builtinSearchTools(model: string): unknown[] | undefined {
  const m = model.toLowerCase();
  if (m.includes("glm")) return [{ type: "web_search", web_search: { enable: true, search_result: true } }];
  if (m.includes("hunyuan")) return [{ type: "web_search", web_search: { enable: true } }];
  return undefined;
}

/**
 * Anthropic 协议（/v1/messages）下「自带联网」的工具形态：服务端 web_search 工具。
 * MiniMax Anthropic 端点支持普通工具调用，但官方当前把 Web Search 作为外部 MCP 能力，
 * mcp_servers 参数也明确为 ignored；不能冒充 Anthropic 服务端 web_search，否则会泄漏原始 tool_call 文本。
 * GLM 的 Anthropic 兼容端点支持服务端 web_search，沿用 Anthropic 官方版本化类型。
 */
export function anthropicWebSearchTools(model: string): unknown[] | undefined {
  const m = model.toLowerCase();
  if (m.includes("glm")) {
    return [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }];
  }
  return undefined;
}

/** 仅判断当前适配器是否消费参数；未知模板保持可见，不声称后端已验收。 */
function generationTemplateUses(card: Pick<ModelCard, "protocol" | "model">, protocols: CustomProtocol[] | undefined, names: string[]): boolean | undefined {
  const proto = protocols?.find(p => `custom:${p.id}` === card.protocol);
  if (!proto) return undefined;
  const text = [proto.submit.url, proto.submit.body, ...Object.values(proto.submit.headers ?? {}), proto.poll?.url, proto.poll?.body, ...Object.values(proto.poll?.headers ?? {})].filter(Boolean).join("\n");
  return names.some(name => text.includes(`{{${name}}}`));
}

/** 与各协议原请求体消费范围一致；家族限制仍由 videoMeta 与实际输入构造能力共同决定。 */
export function videoGenerationSupport(card: Pick<ModelCard, "protocol" | "model">, protocols?: CustomProtocol[]) {
  // APIMart 原模板会在提交前按首尾帧动态替换字段，原始模板字面量不能证明不支持。
  if (card.protocol === "custom:preset-apimart-video") return { duration: true, resolution: true, aspect: true, audio: true, lastFrame: true, referenceImages: false };
  if (card.protocol.startsWith("custom:")) {
    const used = (...names: string[]) => generationTemplateUses(card, protocols, names) !== false;
    return { duration: used("duration"), resolution: used("resolution", "size"), aspect: used("aspect", "size"), audio: used("audio"), lastFrame: used("image2"), referenceImages: used("images") };
  }
  // 原 Google/智谱/硅基适配器只保留参考图首张；Google/硅基不发送音频开关。
  const firstOnly = ["google", "zhipu", "siliconflow"].includes(card.protocol);
  return {
    duration: card.protocol !== "siliconflow", resolution: true, aspect: true,
    audio: !["google", "siliconflow"].includes(card.protocol),
    lastFrame: !firstOnly, referenceImages: !firstOnly && card.protocol !== "dashscope",
  };
}

/** 非自定义音频始终走 /audio/speech；已知自定义模板仅在引用音色变量时显示。 */
export function audioVoiceSupport(card: Pick<ModelCard, "protocol" | "model">, protocols?: CustomProtocol[]): boolean {
  return !card.protocol.startsWith("custom:") || generationTemplateUses(card, protocols, ["voice"]) !== false;
}
