import { AI_PRESETS } from '../../aiPresets';
import { buildGridPrompt, gridSizePatch, presetById } from '../../gridPresets';
import type { GridAspect } from '../../types';
import type { DerivedCapability } from './types';

export type AgentCreativePresetPlan = {
  presetId: string; label: string; gridPresetId?: string; expectedCount: number; rows: number; cols: number;
  imageData: Record<string, unknown>;
};
const fields = ['presetId', 'scene', 'modelId', 'aspect'];
const aspects: GridAspect[] = ['16:9', '9:16', '1:1'];
const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max && !/data:[^;]+;base64,/i.test(value);

/** 只接受库中真实模板；提示词与宫格规格沿人工入口的同一函数生成。 */
export function validateAgentCreativePreset(data: Record<string, unknown>): void {
  if (Object.keys(data).some(key => !fields.includes(key))) throw Error('创意模板参数包含不支持的字段');
  if (typeof data.presetId !== 'string' || !AI_PRESETS.some(preset => preset.id === data.presetId)) throw Error('请选择创意模板列表中真实存在的模板');
  if (data.scene !== undefined && !text(data.scene, 12000)) throw Error('模板场景描述须为不超过12000字的文字');
  if (data.modelId !== undefined && (!text(data.modelId, 300) || !String(data.modelId).trim())) throw Error('模板绘画模型无效，请重新选择模型');
  if (data.aspect !== undefined && !aspects.includes(data.aspect as GridAspect)) throw Error('模板画幅请选择16:9、9:16或1:1');
}

export function buildAgentCreativePreset(data: Record<string, unknown>, family = 'generic'): AgentCreativePresetPlan {
  validateAgentCreativePreset(data);
  const preset = AI_PRESETS.find(row => row.id === data.presetId)!;
  const scene = String(data.scene ?? ''), aspect = (data.aspect ?? preset.aspect) as GridAspect;
  const imageData: Record<string, unknown> = { modelId: data.modelId, count: 1, parallel: 1, lang: 'zh', status: 'idle', error: undefined };
  if (preset.kind === 'grid') {
    const grid = presetById(preset.gridPresetId);
    if (!grid) throw Error('创意模板引用的宫格模板已不存在，请重新选择模板');
    return { presetId: preset.id, label: preset.label, gridPresetId: grid.id, expectedCount: grid.n * grid.n, rows: grid.n, cols: grid.n,
      imageData: { ...imageData, prompt: buildGridPrompt(grid, scene, aspect), gridPresetId: grid.id, gridAspect: aspect, ...gridSizePatch(grid, family, aspect) } };
  }
  if (!preset.prompt) throw Error('创意模板缺少提示词，已停止生成');
  return { presetId: preset.id, label: preset.label, expectedCount: 1, rows: 1, cols: 1, imageData: { ...imageData, prompt: preset.prompt(scene), aspect } };
}

export const creativePresetCapability: DerivedCapability = {
  kind: 'creativePreset', nodeKind: 'imageEdit', multiStage: true, fields, requiredFields: ['presetId'],
  fieldSchema(field) {
    return field === 'presetId' ? { type: 'string', enum: AI_PRESETS.map(preset => preset.id) }
      : field === 'aspect' ? { enum: aspects }
      : fields.includes(field) ? { type: 'string', maxLength: field === 'modelId' ? 300 : 12000 } : undefined;
  },
  validate: validateAgentCreativePreset,
  source: { media: 'image', min: 1, max: 1, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit', 'creativePreset', 'storyboard', 'ecomImage', 'charCard', 'parts'] },
  costClass: 'paid', requestCount: () => 1, assertAvailable() {}, execute: context => context.original(context.id),
  outputPaths: data => Array.isArray(data.results) ? data.results.filter((value): value is string => typeof value === 'string' && !!value) : [],
  outputChecks(data, actual) {
    const facts = actual.multiStepFacts as Record<string, unknown> | undefined;
    const plan = buildAgentCreativePreset(Object.fromEntries(fields.filter(key => data[key] !== undefined).map(key => [key, data[key]])));
    const index = Number(actual.outputIndex ?? 0), rows = (facts?.geometryFacts as { outputs?: Array<{ width?: number; height?: number; dimensionsPassed?: boolean; pixelsEqual?: boolean }> } | undefined)?.outputs;
    const row = rows?.[index];
    return [
      { rule: 'derived-output', passed: data.status === 'done' && Array.isArray(data.results) && typeof data.results[index] === 'string' && !!data.results[index], evidence: '读取本次模板结果的真实图片文件' },
      { rule: 'multi-template', passed: facts?.templateMatched === true && facts.presetId === plan.presetId && facts.gridPresetId === plan.gridPresetId, evidence: `模板 ${plan.presetId}${plan.gridPresetId ? ' / 宫格 ' + plan.gridPresetId : ''}；提示词与模板库逐字核对` },
      { rule: 'multi-count', passed: facts?.countPassed === true && facts.expectedCount === plan.expectedCount && facts.actualCount === plan.expectedCount && Array.isArray(data.results) && data.results.length === plan.expectedCount, evidence: `模板要求 ${plan.expectedCount} 张 / 实际 ${facts?.actualCount ?? '?'} 张` },
      { rule: 'derived-dimensions', passed: !!row?.dimensionsPassed && actual.width === row.width && actual.height === row.height, evidence: `实际图片 ${actual.width ?? '?'}×${actual.height ?? '?'}，按原整图与模板宫格重新计算` },
      { rule: 'multi-grid-pixels', passed: row?.pixelsEqual === true, evidence: plan.expectedCount > 1 ? '按模板阅读顺序逐格与原整图对应像素核对' : '单图与本次生成的原图片逐像素核对' },
    ];
  },
  requiredChecks: ['derived-output', 'multi-template', 'multi-count', 'derived-dimensions', 'multi-grid-pixels'],
  evidenceEngine: () => 'creativePreset', engines: ['creativePreset'], maxOutputs: 25, maxEvidenceAssets: 25, maxChecks: 160,
  outputKind: 'image', assetName: 'Agent 创意模板结果', sectionPattern: /模板|宫格|设定图|机位|时间演进/u,
  editActions: { '创意模板': true }, retainRejectedOutputs: true,
  plannerContext: { presets: AI_PRESETS.map(preset => ({ id: preset.id, label: preset.label, kind: preset.kind, ...(preset.gridPresetId ? { gridPresetId: preset.gridPresetId, count: presetById(preset.gridPresetId)!.n ** 2 } : { count: 1 }) })) },
  purpose: '选择现有创意模板presetId，用scene补充场景；在源图下游建立imageGen并填原模板提示词。单图交付一张，宫格按gridPresetId免费切出4/9/25张；绘画沿原模型、预算与逐笔请求记录，不重投未知结果。',
};
