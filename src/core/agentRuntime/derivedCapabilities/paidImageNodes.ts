import type { AgentQualityCheck } from '../../types';
import type { AgentDerivedOutputFacts, DerivedCapability } from './types';

export type AgentPaidImageNodeKind = 'relight' | 'multiAngle';
export type AgentPaidImageNodeFacts = {
  sourceWidth: number; sourceHeight: number; expectedCount: 1; actualCount: number; countPassed: boolean;
  outputs: Array<{ width?: number; height?: number; expectedWidth?: number; expectedHeight?: number; expectedAspect?: string; expectedMinLongEdge?: number; dimensionMode: 'exact' | 'aspect' | 'unverified'; dimensionsPassed: boolean }>;
  productionReady: boolean;
};
const numeric = (minimum: number, maximum: number, integer = false) => ({ type: integer ? 'integer' : 'number', minimum, maximum });
const shortText = (maxLength: number, minLength = 0) => ({ type: 'string', minLength, maxLength });
const enumField = (values: string[]) => ({ enum: values });
const lightProperties: Record<string, Record<string, unknown>> = {
  enabled: { type: 'boolean' }, name: shortText(60), preset: enumField(['daylight', 'window', 'candle', 'lamp', 'neon', 'reflector', 'rim', 'fill', 'custom']),
  description: shortText(160), occlusion: enumField(['none', 'partial', 'strong']), occluder: shortText(120),
};
const lightValues: Record<string, Record<string, unknown>> = {
  azimuth: numeric(-180, 180), elevation: numeric(-85, 85), brightness: numeric(0, 100), color: { type: 'string', pattern: '^(?:#[a-fA-F0-9]{6})?$' },
};
const auxiliaryProperties = { id: shortText(80, 1), ...lightProperties, ...lightValues };
const common: Record<string, Record<string, unknown>> = { outMode: enumField(['image']), modelId: shortText(256, 1) };
const relightFields: Record<string, Record<string, unknown>> = {
  ...lightValues, rim: { type: 'boolean' }, smart: { type: 'boolean' },
  mainLight: { type: 'object', additionalProperties: false, properties: lightProperties },
  auxiliaryLights: { type: 'array', maxItems: 4, items: { type: 'object', additionalProperties: false, required: ['id', 'azimuth', 'elevation', 'brightness', 'color'], properties: auxiliaryProperties } },
  ...common,
};
const angleFields: Record<string, Record<string, unknown>> = {
  preset: enumField(['custom', 'fisheye', 'dutch', 'topdown', 'lowangle', 'aerial', 'back']), yaw: numeric(-180, 180), pitch: numeric(-60, 60), shot: numeric(0, 4, true),
  foregroundOcclusion: enumField(['none', 'slight', 'strong']), foregroundObject: shortText(120), ...common,
};
const labels: Record<string, string> = { azimuth: '光源水平方位角', elevation: '光源俯仰角', brightness: '光照亮度', color: '光源颜色', rim: '轮廓光', smart: '智能打光', name: '光源名称', enabled: '光源开关', preset: '预设', description: '光源属性说明', occlusion: '光路遮挡', occluder: '光路遮挡物', yaw: '机位环绕角', pitch: '机位俯仰角', shot: '景别', foregroundOcclusion: '前景遮挡', foregroundObject: '前景遮挡物', modelId: '绘画模型', outMode: '输出方式', id: '辅助光编号' };
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function validateField(field: string, value: unknown, schema: Record<string, unknown>): void {
  const label = labels[field] ?? field;
  if ('const' in schema) { if (value !== schema.const) throw Error('创作助手的打光与多角度任务须选择生成图片'); return; }
  if (schema.enum) { if (!(schema.enum as unknown[]).includes(value)) throw Error(`${label}选项无效，请使用节点现有选项`); return; }
  if (schema.type === 'boolean') { if (typeof value !== 'boolean') throw Error(`${label}须为开启或关闭`); return; }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value) || schema.type === 'integer' && !Number.isInteger(value) || value < Number(schema.minimum) || value > Number(schema.maximum)) throw Error(`${label}须为${schema.minimum}到${schema.maximum}${schema.type === 'integer' ? '的整数' : '之间的数值'}`);
    return;
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string' || value.length < Number(schema.minLength ?? 0) || value.length > Number(schema.maxLength ?? Infinity) || Number(schema.minLength ?? 0) > 0 && !value.trim() || /data:[^;]+;base64,|[\u0000-\u001f]/u.test(value) || schema.pattern && !new RegExp(String(schema.pattern), 'u').test(value)) throw Error(`${label}无效${field === 'color' ? '，请留空或填写#RRGGBB颜色' : ''}`);
    return;
  }
  if (schema.type === 'object') {
    const properties = schema.properties as Record<string, Record<string, unknown>>;
    if (!plain(value) || Object.keys(value).some(key => !Object.prototype.hasOwnProperty.call(properties, key)) || (schema.required as string[] | undefined)?.some(key => value[key] === undefined)) throw Error(`${field === 'mainLight' ? '主光属性' : '辅助光'}参数不完整或包含未开放字段`);
    for (const [key, current] of Object.entries(value)) validateField(key, current, properties[key]);
    return;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > Number(schema.maxItems)) throw Error('辅助光最多4个');
    const ids = new Set<string>();
    for (const light of value) {
      validateField('auxiliaryLight', light, schema.items as Record<string, unknown>);
      const key = String((light as Record<string, unknown>).id);
      if (key === 'main' || ids.has(key)) throw Error('辅助光编号不能重复，也不能使用主光编号');
      ids.add(key);
    }
  }
}
/** 这里只消费重新读取的实际文件事实，节点保存的尺寸与通过标记不作为证明。 */
export function agentPaidImageNodeChecks(data: Record<string, unknown>, actual: AgentDerivedOutputFacts): AgentQualityCheck[] {
  const facts = actual.paidImageNodeFacts as AgentPaidImageNodeFacts | undefined, row = facts?.outputs[Number(actual.outputIndex ?? 0)];
  const results = Array.isArray(data.results) ? data.results : [];
  return [
    { rule: 'derived-output', passed: data.status === 'done' && results.length === 1 && typeof results[0] === 'string' && !!results[0], evidence: '读取本轮新建图片节点的实际结果，原图保留' },
    { rule: 'derived-count', passed: facts?.expectedCount === 1 && facts.actualCount === 1 && facts.countPassed === true && facts.outputs.length === 1, evidence: `本次请求1张 / 实际${facts?.actualCount ?? '?'}张` },
    { rule: 'derived-dimensions', passed: !!row && row.dimensionsPassed === true && actual.width === row.width && actual.height === row.height && data.resultW === row.width && data.resultH === row.height,
      evidence: row?.dimensionMode === 'exact' ? `原模型请求${row.expectedWidth ?? '?'}×${row.expectedHeight ?? '?'} / 实际${row.width ?? '?'}×${row.height ?? '?'}` : row?.dimensionMode === 'aspect' ? `原生通道指定${row.expectedAspect ?? '?'}比例及1K档，实际${row.width ?? '?'}×${row.height ?? '?'}；重新核对比例档及长边至少${row.expectedMinLongEdge ?? '?'}像素，未承诺精确宽高` : '未能核实当前通道实际采用的尺寸参数，保留结果待检查' },
  ];
}
function capability(kind: AgentPaidImageNodeKind, schemas: Record<string, Record<string, unknown>>, defaults: Record<string, unknown>): DerivedCapability {
  const label = kind === 'relight' ? '打光' : '多角度';
  return {
    kind, fields: Object.keys(schemas), defaults, fieldSchema: field => schemas[field],
    validate(data) {
      if (!plain(data) || Object.keys(data).some(key => !Object.prototype.hasOwnProperty.call(schemas, key))) throw Error(`${label}包含未开放的参数`);
      for (const [field, value] of Object.entries(data)) validateField(field, value, schemas[field]);
    },
    source: { media: 'image', min: 1, max: 1, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit', 'relight', 'multiAngle'], needsDimensions: true },
    costClass: 'paid', assertAvailable() {},
    plannerContext: { outputCount: 1, dimensionPolicy: '沿原节点自动跟随第一张图片的请求规格；实际输出重新解码核对，无法证明的规格保留待检查。', billing: '付费图片；使用已选绘画模型、统一预算和现有费用授权，不自动改模型或重复提交。' },
    outputPaths: data => (Array.isArray(data.results) ? data.results : []).filter((value): value is string => typeof value === 'string' && !!value),
    retainRejectedOutputs: true, maxOutputs: 1, maxEvidenceAssets: 1, outputKind: 'image', engines: ['model'], evidenceEngine: () => 'model',
    execute: context => context.original(context.id), outputChecks: agentPaidImageNodeChecks,
    requiredChecks: ['derived-output', 'derived-count', 'derived-dimensions', 'derived-inspection-bytes', 'derived-inspection-source'],
    assetName: `Agent ${label}结果`, sectionPattern: kind === 'relight' ? /打光|布光|光照|灯光/u : /多角度|视角|机位|俯拍|仰拍|背面/u,
    purpose: kind === 'relight' ? '付费重新打光：唯一原图，沿打光节点的方向、亮度、颜色、轮廓光、智能模式和最多4个辅助光参数生成1张新图；保留主体和来源，不自动换模型。' : '付费多角度：唯一原图，沿多角度节点的preset或yaw/pitch/shot、前景遮挡参数生成1张新图；多个角度须逐项建任务，保留主体和来源，不自动换模型。',
  };
}
export const relightCapability = capability('relight', relightFields, { outMode: 'image', azimuth: 0, elevation: 0, brightness: 50, color: '', rim: false, smart: false });
export const multiAngleCapability = capability('multiAngle', angleFields, { outMode: 'image', preset: 'custom', yaw: 0, pitch: 0, shot: 2 });
