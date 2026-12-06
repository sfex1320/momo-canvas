import type { EnhanceLocalData } from '../../types';
import { ENHANCE_ENGINES, isEnhanceEngineRetired } from '../../types';
import type { DerivedAvailability as AgentSeedvrAvailability } from './types';
// 分区放大须显式由人工选择，其他方式沿用节点唯一清单。
export const AGENT_ENHANCE_ENGINES = ENHANCE_ENGINES.filter(engine => engine.value !== 'hybrid' && !isEnhanceEngineRetired(engine.value));
const enumField = (values: readonly unknown[]) => ({ enum: values });
const integer = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const fields = (v: Record<string, unknown>, allowed: readonly string[]) => { if (Object.keys(v).some(k => !allowed.includes(k))) throw Error('派生参数包含未知字段'); };
export const num = (v: unknown, min: number, max: number, whole = true) => typeof v === 'number' && Number.isFinite(v) && (!whole || Number.isInteger(v)) && v >= min && v <= max;

export function legacyDerivedFieldSchema(kind: string, field: string): Record<string, unknown> | undefined {

  if (field === 'target') return { anyOf: [enumField(['4k', '8k', '16k']), { type: 'object', additionalProperties: false, required: ['longEdge'], properties: { longEdge: integer(64, 32768) } }, { type: 'object', additionalProperties: false, required: ['mode', 'wMm', 'hMm', 'dpi'], properties: { mode: { const: 'print' }, wMm: { type: 'number', exclusiveMinimum: 0 }, hMm: { type: 'number', exclusiveMinimum: 0 }, dpi: integer(1, 9600) } }] };
  if (field === 'factor') return { type: 'number', minimum: 1, maximum: 16 };
  if (field === 'engine') return enumField(kind === 'enhanceLocal' ? AGENT_ENHANCE_ENGINES.map(engine => engine.value) : ['local', 'vector', 'seedvr']);
  if (kind === 'enhanceLocal' && ['modelId', 'imageModelId'].includes(field)) return { type: 'string', minLength: 1, maxLength: 512 };
  if (kind === 'enhanceLocal' && field === 'modelFocus') return enumField(['detail', 'face', 'flat', 'none']);
  if (field === 'contentMode') return enumField(['auto', 'photo', 'illustration', 'poster', 'portrait']);
  if (field === 'vectorColorCount') return enumField([8, 16, 24, 32]);
  if (field === 'preset') return enumField(kind === 'enhanceLocal' ? ['fast', 'balanced', 'professional', 'portrait'] : ['auto', 'poster', 'comic', 'bw', 'photo', 'line-art', 'flat']);
  if (field === 'quality') return enumField(['fast', 'balanced', 'high-fidelity', 'few-nodes']);
  if (field === 'colorMode') return enumField(['auto', 'color', 'binary']);
  if (field === 'hierarchical') return enumField(['stacked', 'cutout']);
  if (field === 'geometry') return { type: 'boolean' };
  return field === 'flatColors' ? integer(2, 64) : field === 'colorPrecision' ? integer(0, 10) : field === 'filterSpeckle' ? integer(0, 40) : field === 'pathPrecision' ? integer(0, 4) : undefined;
}

export function agentDerivedTargetLong(target: unknown): number {
  if (typeof target === 'string') { const value = ({ '4k': 3840, '8k': 7680, '16k': 15360 } as Record<string, number>)[target]; if (value) return value; }
  if (object(target)) {
    if (target.mode === 'print') {
      fields(target, ['mode', 'wMm', 'hMm', 'dpi']);
      if (num(target.wMm, Number.MIN_VALUE, 1e6, false) && num(target.hMm, Number.MIN_VALUE, 1e6, false) && num(target.dpi, 1, 9600)) {
        const long = Math.round(Math.max(target.wMm as number, target.hMm as number) / 25.4 * (target.dpi as number));
        if (num(long, 64, 32768)) return long;
      }
    } else { fields(target, ['longEdge']); if (num(target.longEdge, 64, 32768)) return target.longEdge as number; }
  }
  throw Error('放大目标尺寸无效或超出节点安全上限（长边64–32768）');
}

export function assertAgentSeedvrAvailable(value?: AgentSeedvrAvailability): void {
  if (!value?.available) throw Error(`SeedVR2 暂不可规划/执行：${value?.reason ?? '尚未核实本机 ComfyUI 在线、队列空闲和可用显存'}`);
}

/** 源图读到后按原节点的像素、内存上限检查；倍率绝不静默钳制。 */
export function resolveAgentEnhanceTarget(data: Record<string, unknown>, source: { w: number; h: number }): { target: EnhanceLocalData['target']; longEdge: number; width: number; height: number } {
  if (!num(source.w, 1, 1e6) || !num(source.h, 1, 1e6)) throw Error('放大缺少实际源图尺寸');
  const target = data.factor === undefined ? data.target as EnhanceLocalData['target'] : { longEdge: Math.round(Math.max(source.w, source.h) * Number(data.factor)) };
  const longEdge = agentDerivedTargetLong(target), ratio = longEdge / Math.max(source.w, source.h);
  const width = Math.max(1, Math.round(source.w * ratio)), height = Math.max(1, Math.round(source.h * ratio));
  if (width * height > 268_000_000) throw Error('放大目标超过节点安全上限（268000000像素）');
  return { target, longEdge, width, height };
}

