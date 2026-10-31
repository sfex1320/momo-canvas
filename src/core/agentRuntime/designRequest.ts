import type { AgentConversationDesignRequest, AgentDesignPrepareInput } from "../types";

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const keys = (v: Record<string, unknown>, allowed: string[]) => Reflect.ownKeys(v).every(k => typeof k === "string" && allowed.includes(k));
const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v) && !["__proto__", "prototype", "constructor"].includes(v);
const unique = (list: unknown[]) => new Set(list).size === list.length;

/** 模型只能传已展示的ID和排版合同；路径、费用、授权不属于设计协议。 */
export function normalizeAgentDesignInput(value: unknown): AgentDesignPrepareInput | null {
  if (!plain(value) || !keys(value, ["requiredCopy", "sourceAssetIds", "variants", "fontPostScriptNames", "fixture", "fixtureLabel"])) return null;
  const { requiredCopy: copy, sourceAssetIds: sources, variants, fontPostScriptNames: fonts } = value;
  if (!Array.isArray(copy) || !copy.length || copy.length > 12 || !copy.every(c => plain(c) && keys(c, ["id", "text", "minFontSizePx"]) && id(c.id) && typeof c.text === "string" && !!c.text.trim() && c.text.length <= 2000 && !/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(c.text) && typeof c.minFontSizePx === "number" && Number.isFinite(c.minFontSizePx) && c.minFontSizePx >= 4 && c.minFontSizePx <= 512) || !unique(copy.map(c => c.id))) return null;
  if (!Array.isArray(sources) || sources.length < 2 || sources.length > 8 || !sources.every(s => plain(s) && keys(s, ["id", "role"]) && id(s.id) && ["logo", "image"].includes(String(s.role))) || !unique(sources.map(s => s.id)) || !sources.some(s => s.role === "logo") || !sources.some(s => s.role === "image")) return null;
  const ratios = [[3, 1], [16, 9], [2, 3], [2, 5]];
  if (!Array.isArray(variants) || variants.length !== 4 || !variants.every((v, i) => plain(v) && keys(v, ["id", "width", "height", "safePx", "bleedPx"]) && id(v.id) && typeof v.width === "number" && typeof v.height === "number" && Number.isInteger(v.width) && Number.isInteger(v.height) && v.width >= 16 && v.height >= 16 && v.width <= 8192 && v.height <= 8192 && v.width * v.height <= 24000000 && v.width * ratios[i][1] === v.height * ratios[i][0] && typeof v.safePx === "number" && Number.isInteger(v.safePx) && v.safePx >= 0 && v.safePx < Math.min(v.width, v.height) / 2 && v.bleedPx === 0) || !unique(variants.map(v => v.id))) return null;
  if (!Array.isArray(fonts) || !fonts.length || fonts.length > 12 || !fonts.every(f => typeof f === "string" && f.length > 0 && f.length <= 160 && !/[\u0000-\u001f]/.test(f)) || !unique(fonts)) return null;
  if (typeof value.fixture !== "boolean" || (value.fixture ? typeof value.fixtureLabel !== "string" || !value.fixtureLabel || value.fixtureLabel.length > 160 || !copy.some(c => c.text === value.fixtureLabel) : value.fixtureLabel !== undefined)) return null;
  return structuredClone(value) as AgentDesignPrepareInput;
}

export function normalizeAgentConversationDesignRequest(value: unknown): AgentConversationDesignRequest | null {
  if (!plain(value) || !keys(value, ["contextHandle", "input"]) || !id(value.contextHandle)) return null;
  const input = normalizeAgentDesignInput(value.input);
  return input ? { contextHandle: value.contextHandle, input } : null;
}
