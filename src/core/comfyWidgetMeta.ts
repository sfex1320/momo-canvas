import type { ComfyWidgetMeta } from "./types";
export type { ComfyWidgetMeta } from "./types";

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() ? value.trim() : undefined;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/**
 * 解析新旧 object_info 控件定义：旧枚举 [[选项], 配置] 与 V3 ["COMBO", {options}] 共用。
 * 数字、布尔枚举保留原值；中文名称、约束和控件样式只从该输入的声明读取。
 */
export function comfyWidgetMeta(
  objectInfo: Record<string, unknown> | null | undefined,
  classType: string,
  input: string,
): ComfyWidgetMeta | undefined {
  const nodeInput = record(record(objectInfo?.[classType])?.input);
  const def = record(nodeInput?.required)?.[input] ?? record(nodeInput?.optional)?.[input];
  const objectDef = record(def);
  if ((!Array.isArray(def) || !def.length) && !objectDef) return undefined;
  const type = Array.isArray(def) ? def[0] : objectDef?.type;
  const config = record(Array.isArray(def) ? def[1] : objectDef?.options) ?? objectDef ?? {};
  const meta: ComfyWidgetMeta = {};
  const displayName = text(config.display_name ?? config.displayName);
  const tooltip = text(config.tooltip);
  if (displayName) meta.displayName = displayName;
  if (tooltip) meta.tooltip = tooltip;

  const isCombo = Array.isArray(type) || type === "COMBO" || (typeof type === "string" && /^COMFY_DYNAMICCOMBO/.test(type));
  if (isCombo) {
    const choices = Array.isArray(type) ? type : Array.isArray(config.options) ? config.options : objectDef?.options;
    const options = Array.isArray(choices) ? choices.filter((value): value is string | number | boolean =>
      typeof value === "string" || typeof value === "boolean" || finite(value)) : [];
    if (options.length) meta.options = options;
    meta.widget = "combo";
  } else if (type === "INT" || type === "FLOAT") {
    if (finite(config.min)) meta.min = config.min;
    if (finite(config.max)) meta.max = config.max;
    if (finite(config.step) && config.step > 0) meta.step = config.step;
    else if (type === "INT") meta.step = 1;
    meta.widget = config.display === "slider" ? "slider" : "number";
  } else if (type === "STRING") {
    meta.widget = "text";
    if (typeof config.multiline === "boolean") meta.multiline = config.multiline;
  } else if (type === "BOOLEAN") meta.widget = "toggle";
  return meta;
}
