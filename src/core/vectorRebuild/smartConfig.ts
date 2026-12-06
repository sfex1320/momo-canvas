import type { SmartVectorConfig } from "../types";
import type { StructuredOptions } from './structured/types';

/** 旧主色键缺省不注入；结构优化缺省自动，显式损坏的设置拒绝保存。 */
export function structuredColorOptions(value:unknown):Pick<StructuredOptions,'colorCount'|'gradient'|'layering'|'partEngine'|'partVisionModelId'|'structureOptimize'|'textMode'> {
  const c=(value??{}) as Record<string,unknown>,result:Pick<StructuredOptions,'colorCount'|'gradient'|'layering'|'partEngine'|'partVisionModelId'|'structureOptimize'|'textMode'>={};
  if(c.textMode!==undefined){if(c.textMode!=='trace'&&c.textMode!=='font')throw Error('文字方式无效');if(c.textMode==='font')result.textMode='font';}
  if(c.structureOptimize!==undefined){if(c.structureOptimize!=='auto'&&c.structureOptimize!=='off')throw Error('结构优化选项无效');result.structureOptimize=c.structureOptimize;}
  if(c.colorCount!==undefined){if(typeof c.colorCount!=='number'||!Number.isInteger(c.colorCount)||c.colorCount<2||c.colorCount>32)throw Error('颜色数必须为2–32的整数');result.colorCount=c.colorCount;}
  if(c.gradient!==undefined){if(c.gradient!=='off'&&c.gradient!=='auto')throw Error('渐变选项无效');result.gradient=c.gradient;}
  if(c.layering!==undefined){if(c.layering!=='cutout'&&c.layering!=='stacked')throw Error('文字孔洞选项无效');result.layering=c.layering;}
  if(c.partEngine!==undefined){if(!['local','vision','geometry'].includes(c.partEngine as string))throw Error('部件来源无效');result.partEngine=c.partEngine as 'local'|'vision'|'geometry';}
  if(c.partVisionModelId!==undefined){if(typeof c.partVisionModelId!=='string'||!c.partVisionModelId.trim()||c.partVisionModelId.length>500)throw Error('部件识图模型无效');result.partVisionModelId=c.partVisionModelId;}
  return result;
}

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
    ...(typeof c.simpleColors === 'boolean' ? {simpleColors:c.simpleColors} : {}),
    ...(typeof c.removeBackground === 'boolean' ? {removeBackground:c.removeBackground} : {}),
    ...(typeof c.groupColors === 'boolean' ? {groupColors:c.groupColors} : {}),
    ...(c.exportWidthMm !== undefined ? { exportWidthMm: number("exportWidthMm", 1, 1, 20000) } : {}),
  };
}
