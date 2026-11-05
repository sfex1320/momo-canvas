import type { SmartVectorConfig } from "../types";

/** 旧智能矢量的缺省值；改名不改变质量档或分层方式。 */
export const SMART_VECTOR_DEFAULTS: SmartVectorConfig = {
  preset: "auto", colorMode: "auto", hierarchical: "stacked", colorPrecision: 0,
  filterSpeckle: 0, pathPrecision: 2, geometry: false, quality: "balanced", flatColors: 12, exportScale: 4,
};
/** 沿用旧基础描摹固定值，不继承其它模式的色盘。 */
export const BASELINE_SMART_CONFIG: SmartVectorConfig = { ...SMART_VECTOR_DEFAULTS, preset: "poster", colorMode: "color" };

export function normalizeSmartVectorConfig(value: unknown): SmartVectorConfig {
  const c = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const choice = <T extends string>(key: string, values: readonly T[], fallback: T): T => values.includes(c[key] as T) ? c[key] as T : fallback;
  const number = (key: string, fallback: number, min: number, max: number) => typeof c[key] === "number" && Number.isFinite(c[key]) ? Math.min(max, Math.max(min, c[key] as number)) : fallback;
  return {
    preset: choice("preset", ["auto", "poster", "comic", "bw", "photo", "line-art", "flat"], "auto"),
    colorMode: choice("colorMode", ["auto", "color", "binary"], "auto"),
    hierarchical: choice("hierarchical", ["stacked", "cutout"], "stacked"),
    colorPrecision: Math.round(number("colorPrecision", 0, 0, 10)), filterSpeckle: Math.round(number("filterSpeckle", 0, 0, 40)),
    pathPrecision: Math.round(number("pathPrecision", 2, 0, 4)), geometry: c.geometry === true,
    quality: choice("quality", ["fast", "balanced", "high-fidelity", "few-nodes"] as const, "balanced"),
    flatColors: Math.round(number("flatColors", 12, 2, 64)), exportScale: number("exportScale", 4, 1, 8),
    ...(c.exportWidthMm !== undefined ? { exportWidthMm: number("exportWidthMm", 1, 1, 20000) } : {}),
  };
}
