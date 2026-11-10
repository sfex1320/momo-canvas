import type { AgentTaskDraft, AgentTaskKind, EnhanceLocalData } from '../types';
import { DERIVED_OUTPUT_FIELDS } from '../derivedOutputFields';
import { agentFingerprint } from './fingerprint';

/** 派生参数与确定性边界；不读 Store，不加载能力注册副作用。 */
export const AGENT_DERIVED_FIELDS = {
  enhanceLocal: ['target', 'factor', 'engine', 'contentMode', 'preset', 'vectorColorCount'],
  vectorize: ['preset', 'flatColors', 'colorMode', 'hierarchical', 'colorPrecision', 'filterSpeckle', 'pathPrecision', 'geometry', 'quality'],
};
export const isAgentDerivedKind = (kind: string): kind is 'enhanceLocal' | 'vectorize' => kind === 'enhanceLocal' || kind === 'vectorize';
export function assertAgentDerivedFactorTarget(data: Record<string, unknown>): void {
  if (data.factor !== undefined && data.agentFactorTarget !== undefined && agentFingerprint(data.target) !== agentFingerprint(data.agentFactorTarget)) throw Error('倍率任务的目标尺寸已被手动修改，请重新规划；未覆盖原节点');
}
// 通用 result 已由调用方计入产物指纹；状态与进度不属于稳定产物。
const genericDerivedOutputFields = new Set<string>(['status', 'error', 'progress', 'progressPct', 'result']);
export const AGENT_DERIVED_OUTPUT_KEYS = DERIVED_OUTPUT_FIELDS.filter(key => !genericDerivedOutputFields.has(key));
export type AgentSeedvrAvailability = { available: boolean; reason?: string };
const enumField = (values: readonly unknown[]) => ({ enum: values });
const integer = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const fields = (v: Record<string, unknown>, allowed: readonly string[]) => { if (Object.keys(v).some(k => !allowed.includes(k))) throw Error('派生参数包含未知字段'); };
const num = (v: unknown, min: number, max: number, whole = true) => typeof v === 'number' && Number.isFinite(v) && (!whole || Number.isInteger(v)) && v >= min && v <= max;

export function agentDerivedFieldSchema(kind: string, field: string): Record<string, unknown> | undefined {
  if (!isAgentDerivedKind(kind)) return;
  if (field === 'target') return { anyOf: [enumField(['4k', '8k', '16k']), { type: 'object', additionalProperties: false, required: ['longEdge'], properties: { longEdge: integer(64, 32768) } }, { type: 'object', additionalProperties: false, required: ['mode', 'wMm', 'hMm', 'dpi'], properties: { mode: { const: 'print' }, wMm: { type: 'number', exclusiveMinimum: 0 }, hMm: { type: 'number', exclusiveMinimum: 0 }, dpi: integer(1, 9600) } }] };
  if (field === 'factor') return { type: 'number', minimum: 1, maximum: 16 };
  if (field === 'engine') return enumField(['local', 'vector', 'seedvr']);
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

export function validateAgentDerivedData(kind: AgentTaskKind, data: Record<string, unknown>): void {
  if (!isAgentDerivedKind(kind)) return;
  fields(data, AGENT_DERIVED_FIELDS[kind]);
  for (const [field, value] of Object.entries(data)) {
    if (field === 'target') { agentDerivedTargetLong(value); continue; }
    const schema = agentDerivedFieldSchema(kind, field)!;
    if ('enum' in schema ? !(schema.enum as unknown[]).includes(value) : schema.type === 'boolean' ? typeof value !== 'boolean' : !num(value, Number(schema.minimum), Number(schema.maximum), schema.type === 'integer')) throw Error(`${field} 派生参数无效；只开放节点现有免费方式和参数范围`);
  }
  if (kind === 'enhanceLocal' && (data.factor !== undefined ? data.target !== undefined : data.target === undefined)) throw Error('放大任务须指定目标尺寸 target 或倍率 factor，二者只能选一个');
}

/** 原 runner 消费一张首图，拒绝含糊的多来源与文本伪上游。 */
export function validateAgentDerivedSources(tasks: readonly AgentTaskDraft[], imageNodeIds?: readonly string[]): void {
  for (const t of tasks.filter(t => isAgentDerivedKind(t.kind))) {
    const refs = [...t.dependsOn, ...t.inputs];
    if (refs.length !== 1) throw Error('派生任务必须且只能引用一个上游图片任务或已有图片节点');
    const dep = tasks.find(v => v.id === t.dependsOn[0]);
    if (dep && !['imageGen', 'comfy', 'enhanceLocal'].includes(dep.kind)) throw Error('派生任务的依赖必须产出图片');
    if (t.inputs.length && imageNodeIds && !imageNodeIds.includes(t.inputs[0])) throw Error('派生任务 inputs 必须引用当前有图片输出的节点');
  }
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

export const AGENT_DERIVED_TASK_CONTEXT = {
  enhanceLocal: { costClass: 'free-local', fields: AGENT_DERIVED_FIELDS.enhanceLocal, purpose: '图片放大；target=4k/8k/16k/{longEdge}，或factor倍率；engine=local/vector/seedvr，contentMode沿原节点；线稿可用vector方式。seedvr须先核实本机空闲，model付费方式禁止。' },
  vectorize: { costClass: 'free-local', fields: AGENT_DERIVED_FIELDS.vectorize, purpose: '本地智能矢量，产出SVG；preset/flatColors/精度/碎片过滤/分层/geometry/quality沿节点；fast未回评不能自动交付。' },
  dependency: '派生任务只接一张图片：dependsOn:[成功图片任务id]或inputs:[已有图片节点id]，另一个数组为空；沿原DAG执行/恢复。',
};
