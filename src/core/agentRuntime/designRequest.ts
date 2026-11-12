import type { AgentConversationDesignRequest, AgentDesignPrepareInput } from "../types";

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const keys = (v: Record<string, unknown>, allowed: string[]) => Reflect.ownKeys(v).every(k => typeof k === "string" && allowed.includes(k));
const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v) && !["__proto__", "prototype", "constructor"].includes(v);
const unique = (list: unknown[]) => new Set(list).size === list.length;
const idIssue = (path: string) => `${path} 必须是 1 至 100 个英文字母、数字、下划线或连字符，且不能是 __proto__、prototype、constructor`;

export type AgentDesignValidation<T> = { value: T } | { issue: string };

/** 只读地返回第一条不满足的规则；归一化与纠错共用此处，避免两套规则漂移。 */
export function validateAgentDesignInput(value: unknown): AgentDesignValidation<AgentDesignPrepareInput> {
  if (!plain(value)) return { issue: "design.input 必须是普通对象" };
  if (!keys(value, ["requiredCopy", "sourceAssetIds", "variants", "fontPostScriptNames", "fixture", "fixtureLabel"])) return { issue: "design.input 只允许 requiredCopy、sourceAssetIds、variants、fontPostScriptNames、fixture、fixtureLabel 字段" };
  const { requiredCopy: copy, sourceAssetIds: sources, variants, fontPostScriptNames: fonts } = value;
  if (!Array.isArray(copy)) return { issue: "design.input.requiredCopy 必须是数组" };
  if (!copy.length || copy.length > 12) return { issue: "design.input.requiredCopy 必须包含 1 至 12 条文案" };
  for (let i = 0; i < copy.length; i++) {
    // 与旧版 Array.every 一样跳过空槽；此处仅增加原因，不改变历史接受范围。
    if (!(i in copy)) continue;
    const c = copy[i], path = `design.input.requiredCopy[${i}]`;
    if (!plain(c)) return { issue: `${path} 必须是普通对象` };
    if (!keys(c, ["id", "text", "minFontSizePx"])) return { issue: `${path} 只允许 id、text、minFontSizePx 字段` };
    if (!id(c.id)) return { issue: idIssue(`${path}.id`) };
    if (typeof c.text !== "string") return { issue: `${path}.text 必须是字符串` };
    if (!c.text.trim()) return { issue: `${path}.text 不能为空或全为空白` };
    if (c.text.length > 2000) return { issue: `${path}.text 不能超过 2000 个字符` };
    if (/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(c.text)) return { issue: `${path}.text 不能含控制字符、零宽字符或双向文本控制字符` };
    if (typeof c.minFontSizePx !== "number" || !Number.isFinite(c.minFontSizePx)) return { issue: `${path}.minFontSizePx 必须是有限数字` };
    if (c.minFontSizePx < 4 || c.minFontSizePx > 512) return { issue: `${path}.minFontSizePx 必须在 4 至 512 之间` };
  }
  if (!unique(copy.map(c => c.id))) return { issue: "design.input.requiredCopy 中的 id 不能重复" };
  if (!Array.isArray(sources)) return { issue: "design.input.sourceAssetIds 必须是数组" };
  if (sources.length < 2 || sources.length > 8) return { issue: "design.input.sourceAssetIds 必须包含 2 至 8 项素材" };
  for (let i = 0; i < sources.length; i++) {
    if (!(i in sources)) continue;
    const s = sources[i], path = `design.input.sourceAssetIds[${i}]`;
    if (!plain(s)) return { issue: `${path} 必须是普通对象` };
    if (!keys(s, ["id", "role"])) return { issue: `${path} 只允许 id、role 字段` };
    if (!id(s.id)) return { issue: idIssue(`${path}.id`) };
    if (!["logo", "image"].includes(String(s.role))) return { issue: `${path}.role 必须是 logo 或 image` };
  }
  if (!unique(sources.map(s => s.id))) return { issue: "design.input.sourceAssetIds 中的 id 不能重复" };
  if (!sources.some(s => s.role === "logo")) return { issue: "design.input.sourceAssetIds 必须至少包含一项 role 为 logo 的素材" };
  if (!sources.some(s => s.role === "image")) return { issue: "design.input.sourceAssetIds 必须至少包含一项 role 为 image 的素材" };
  const ratios = [[3, 1], [16, 9], [2, 3], [2, 5]];
  if (!Array.isArray(variants)) return { issue: "design.input.variants 必须是数组" };
  if (variants.length !== 4) return { issue: "design.input.variants 必须依次包含 3:1、16:9、2:3、2:5 四项" };
  for (let i = 0; i < variants.length; i++) {
    if (!(i in variants)) continue;
    const v = variants[i], path = `design.input.variants[${i}]`;
    if (!plain(v)) return { issue: `${path} 必须是普通对象` };
    if (!keys(v, ["id", "width", "height", "safePx", "bleedPx"])) return { issue: `${path} 只允许 id、width、height、safePx、bleedPx 字段` };
    if (!id(v.id)) return { issue: idIssue(`${path}.id`) };
    if (typeof v.width !== "number") return { issue: `${path}.width 必须是整数` };
    if (typeof v.height !== "number") return { issue: `${path}.height 必须是整数` };
    if (!Number.isInteger(v.width)) return { issue: `${path}.width 必须是整数` };
    if (!Number.isInteger(v.height)) return { issue: `${path}.height 必须是整数` };
    if (v.width < 16) return { issue: `${path}.width 必须在 16 至 8192 之间` };
    if (v.height < 16) return { issue: `${path}.height 必须在 16 至 8192 之间` };
    if (v.width > 8192) return { issue: `${path}.width 必须在 16 至 8192 之间` };
    if (v.height > 8192) return { issue: `${path}.height 必须在 16 至 8192 之间` };
    if (v.width * v.height > 24000000) return { issue: `${path} 的 width × height 不能超过 24000000` };
    if (v.width * ratios[i][1] !== v.height * ratios[i][0]) return { issue: `${path} 的 width:height 必须是 ${ratios[i].join(":")}` };
    if (typeof v.safePx !== "number" || !Number.isInteger(v.safePx) || v.safePx < 0) return { issue: `${path}.safePx 必须是非负整数` };
    if (v.safePx >= Math.min(v.width, v.height) / 2) return { issue: `${path}.safePx 必须小于宽高较小值的一半` };
    if (v.bleedPx !== 0) return { issue: `${path}.bleedPx 必须为数字 0` };
  }
  if (!unique(variants.map(v => v.id))) return { issue: "design.input.variants 中的 id 不能重复" };
  if (!Array.isArray(fonts)) return { issue: "design.input.fontPostScriptNames 必须是数组" };
  if (!fonts.length || fonts.length > 12) return { issue: "design.input.fontPostScriptNames 必须包含 1 至 12 个字体名称" };
  for (let i = 0; i < fonts.length; i++) {
    if (!(i in fonts)) continue;
    const f = fonts[i], path = `design.input.fontPostScriptNames[${i}]`;
    if (typeof f !== "string") return { issue: `${path} 必须是字符串` };
    if (!f.length || f.length > 160) return { issue: `${path} 必须包含 1 至 160 个字符` };
    if (/[\u0000-\u001f]/.test(f)) return { issue: `${path} 不能含控制字符` };
  }
  if (!unique(fonts)) return { issue: "design.input.fontPostScriptNames 中的字体名称不能重复" };
  if (typeof value.fixture !== "boolean") return { issue: "design.input.fixture 必须是布尔值 true 或 false" };
  if (value.fixture) {
    const labelIssue = "design.input.fixture 为 true 时必须同时提供 fixtureLabel 字段，值与 requiredCopy 中样稿标识那条的 text 逐字相同";
    if (typeof value.fixtureLabel !== "string") return { issue: labelIssue };
    if (!value.fixtureLabel || value.fixtureLabel.length > 160) return { issue: "design.input.fixtureLabel 必须包含 1 至 160 个字符" };
    if (!copy.some(c => c.text === value.fixtureLabel)) return { issue: labelIssue };
  } else if (value.fixtureLabel !== undefined) return { issue: "design.input.fixture 为 false 时不能提供 fixtureLabel" };
  return { value: structuredClone(value) as AgentDesignPrepareInput };
}

/** 模型只能传已展示的ID和排版合同；路径、费用、授权不属于设计协议。 */
export function normalizeAgentDesignInput(value: unknown): AgentDesignPrepareInput | null {
  const result = validateAgentDesignInput(value);
  return "value" in result ? result.value : null;
}

export function validateAgentConversationDesignRequest(value: unknown): AgentDesignValidation<AgentConversationDesignRequest> {
  if (!plain(value)) return { issue: "design 必须是普通对象" };
  if (!keys(value, ["contextHandle", "input"])) return { issue: "design 只允许 contextHandle、input 字段" };
  if (!id(value.contextHandle)) return { issue: idIssue("design.contextHandle") };
  const input = validateAgentDesignInput(value.input);
  return "value" in input ? { value: { contextHandle: value.contextHandle, input: input.value } } : input;
}

export function normalizeAgentConversationDesignRequest(value: unknown): AgentConversationDesignRequest | null {
  const result = validateAgentConversationDesignRequest(value);
  return "value" in result ? result.value : null;
}
