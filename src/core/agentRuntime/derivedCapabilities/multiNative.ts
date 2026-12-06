import type { DerivedCapability, AgentDerivedOutputFacts } from './types';
import type { AgentQualityCheck } from '../../types';

export type AgentNativeStageKind = 'storyboard' | 'ecomImage' | 'charCard';
const charKinds = ['turnaround', 'closeup', 'expressions', 'poses', 'outfits', 'breakdown', 'portrait', 'sheet'];
const common = ['modelId', 'aspect', 'resolution', 'quality'];
const fields = {
  storyboard: ['count', 'shotSec', 'style', 'tone', ...common],
  ecomImage: ['mode', 'productDesc', 'sliceCount', 'styleTone', 'h5StyleTone', 'seed', ...common],
  charCard: ['deliverables', 'style', 'lang', ...common],
};
const integer = (min: number, max: number) => ({ type: 'integer', minimum: min, maximum: max });
const validInteger = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
function schema(kind: AgentNativeStageKind, field: string): Record<string, unknown> | undefined {
  if (!fields[kind].includes(field)) return;
  if (field === 'count') return integer(2, 16);
  if (field === 'sliceCount') return integer(2, 8);
  if (field === 'shotSec') return integer(1, 60);
  if (field === 'seed') return integer(0, Number.MAX_SAFE_INTEGER);
  if (field === 'mode') return { enum: ['product', 'h5'] };
  if (field === 'lang') return { enum: ['zh', 'en'] };
  if (field === 'resolution') return { enum: ['1K', '2K', '4K'] };
  if (field === 'quality') return { enum: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] };
  if (field === 'aspect') return { type: 'string', pattern: '^(?:auto|[1-9]\\d?:[1-9]\\d?)$' };
  if (field === 'deliverables') return { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true, items: { enum: charKinds } };
  if (field === 'style' && kind === 'charCard') return { enum: ['auto', 'clean', 'magazine', 'letter', 'dossier', 'guofeng', 'illustration', 'other'] };
  return { type: 'string', maxLength: 12000, ...(field === 'modelId' ? { minLength: 1 } : {}) };
}
/** 参数只允许规划输入；正文、分析、已生成文件和人工确认不能由模型伪造。 */
export function validateAgentNativeStageData(kind: AgentNativeStageKind, data: Record<string, unknown>): void {
  if (Object.keys(data).some(k => !fields[kind].includes(k))) throw Error('多阶段任务参数包含未开放的字段');
  for (const [key, value] of Object.entries(data)) {
    if (key === 'deliverables') {
      if (!Array.isArray(value) || !value.length || value.length > 8 || value.some(v => typeof v !== 'string' || !charKinds.includes(v)) || new Set(value).size !== value.length) throw Error('角色卡素材须勾选1到8种已支持的素材，且不能重复');
    } else if (key === 'count') {
      if (!validInteger(value, 2, 16)) throw Error('分镜数量须为2到16的整数，且与上游分镜正文一致');
    } else if (key === 'sliceCount') {
      if (!validInteger(value, 2, 8)) throw Error('电商长图切片数量须为2到8的整数');
    } else if (key === 'shotSec') {
      if (!validInteger(value, 1, 60)) throw Error('每镜时长须为1到60秒的整数');
    } else if (key === 'seed') {
      if (!validInteger(value, 0, Number.MAX_SAFE_INTEGER)) throw Error('长图随机种子须为非负整数');
    } else if (typeof value !== 'string' || value.length > 12000 || /data:[^;]+;base64,/i.test(value) || key === 'modelId' && !value.trim()) throw Error('多阶段任务文字参数为空、过长或含图片编码');
    if (key === 'mode' && !['product', 'h5'].includes(String(value))) throw Error('长图模式请选择产品或H5文案');
    if (key === 'lang' && !['zh', 'en'].includes(String(value))) throw Error('角色卡提示词语言请选择中文或英文');
    if (key === 'style' && kind === 'charCard' && !['auto', 'clean', 'magazine', 'letter', 'dossier', 'guofeng', 'illustration', 'other'].includes(String(value))) throw Error('角色卡排版风格无效');
    if (key === 'aspect' && value !== 'auto' && !/^[1-9]\d?:[1-9]\d?$/.test(String(value))) throw Error('画幅比例请写成3:4这样的正整数比例');
    if (key === 'resolution' && !['1K', '2K', '4K'].includes(String(value))) throw Error('图片分辨率请选择1K、2K或4K');
    if (key === 'quality' && !['auto', 'low', 'medium', 'high', 'xhigh', 'max'].includes(String(value))) throw Error('图片生成质量无效，请使用模型支持的质量档位');
  }
  if (kind === 'storyboard' && !validInteger(data.count, 2, 16)) throw Error('分镜任务必须明确2到16镜，并与上游正文一致');
  if (kind === 'ecomImage' && !validInteger(data.sliceCount, 2, 8)) throw Error('电商长图任务必须明确2到8个切片');
  if (kind === 'charCard' && !Array.isArray(data.deliverables)) throw Error('角色卡任务必须明确待确认的素材勾选');
}
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string' && !!x) : [];
export function agentNativeStageOutputPaths(kind: AgentNativeStageKind, data: Record<string, unknown>): string[] {
  if (kind === 'storyboard') return Array.isArray(data.shots) ? data.shots.flatMap(s => typeof s?.img === 'string' && s.img ? [s.img] : []) : [];
  if (kind === 'ecomImage') return [...(Array.isArray(data.slides) ? data.slides.flatMap(s => typeof s?.img === 'string' && s.img ? [s.img] : []) : []), ...(typeof data.result === 'string' && data.result ? [data.result] : [])];
  const results = data.results as Record<string, unknown> | undefined;
  return strings(data.deliverables).flatMap(k => strings(results?.[k]));
}
function checks(kind: AgentNativeStageKind, data: Record<string, unknown>, actual: AgentDerivedOutputFacts): AgentQualityCheck[] {
  const facts = actual.multiStepFacts as { kind?: string; countPassed?: boolean; sourcePassed?: boolean; selectionPassed?: boolean; continuityPassed?: boolean; stitchedPassed?: boolean; outputs?: Array<{ w?: number; h?: number }> } | undefined;
  const row = facts?.outputs?.[Number(actual.outputIndex ?? 0)];
  const result = [
    { rule: 'derived-output', passed: data.status === 'done' && !!agentNativeStageOutputPaths(kind, data)[Number(actual.outputIndex ?? 0)], evidence: '本轮多阶段节点有可读取的实际图片' },
    { rule: 'derived-dimensions', passed: !!row?.w && !!row.h && actual.width === row.w && actual.height === row.h, evidence: `实际图片${actual.width ?? '?'}×${actual.height ?? '?'}，须与重新读取的文件一致` },
    { rule: 'multi-count', passed: facts?.kind === kind && facts.countPassed === true, evidence: '产物数量须与分镜、切片或确认素材逐项一致' },
    { rule: 'multi-source', passed: facts?.kind === kind && facts.sourcePassed === true, evidence: '逐项核对原上游正文，未补写、删除或换成另一份脚本' },
  ];
  if (kind === 'ecomImage') result.push(
    { rule: 'multi-ecom-continuity', passed: facts?.continuityPassed === true, evidence: '上下边界计划逐字相接；生成沿原接缝参考规则，视觉接缝仍需看图检查' },
    { rule: 'multi-ecom-size', passed: facts?.stitchedPassed === true, evidence: '最终长图尺寸与现有统一片宽、零间距、8192高度规则一致' },
  );
  if (kind === 'charCard') result.push({ rule: 'multi-char-selection', passed: facts?.selectionPassed === true, evidence: '实际素材种类与用户确认后的勾选完全一致，未增加未选素材' });
  return result;
}
function descriptor(kind: AgentNativeStageKind, purpose: string, maxOutputs: number, sectionPattern: RegExp): DerivedCapability {
  const count = (data: Record<string, unknown>) => kind === 'storyboard' ? Number(data.count) : kind === 'ecomImage' ? Number(data.sliceCount) : strings(data.deliverables).length;
  return {
    textInputInstruction: kind === 'charCard' ? '输出原始JSON，包含profile（name、appearance文字列表、outfit文字列表）和prompts（所选素材种类到完整绘画提示词的映射）；不得改排为角色定义表。' : kind === 'ecomImage' ? '输出原始JSON，包含product（name等产品属性）和slides（title、prompt、copy、entryEdge、exitEdge）；相邻entryEdge逐字等于上一片exitEdge。' : undefined,
    kind, multiStage: true, fields: fields[kind], fieldSchema: field => schema(kind, field), validate: data => validateAgentNativeStageData(kind, data),
    requiredFields: kind === 'storyboard' ? ['count'] : kind === 'ecomImage' ? ['sliceCount'] : ['deliverables'],
    source: { media: 'mixed', min: 1, max: 32, dependencyKinds: ['llmText', 'imageGen', 'imageEdit', 'comfy', 'enhanceLocal', 'charCard'] },
    costClass: 'paid', requestCount: count, assertAvailable() {}, execute: context => context.original(context.id),
    outputPaths: data => agentNativeStageOutputPaths(kind, data), retainRejectedOutputs: true, maxChecks: 256,
    outputChecks: (data, actual) => checks(kind, data, actual),
    requiredChecks: ['derived-output', 'derived-dimensions', 'multi-count', 'multi-source', ...(kind === 'ecomImage' ? ['multi-ecom-continuity', 'multi-ecom-size'] : []), ...(kind === 'charCard' ? ['multi-char-selection'] : [])],
    engines: [kind], maxOutputs, maxEvidenceAssets: maxOutputs, outputKind: 'image',
    purpose, assetName: kind === 'storyboard' ? 'Agent 分镜图' : kind === 'ecomImage' ? 'Agent 电商长图' : 'Agent 角色素材', sectionPattern,
  };
}
export const storyboardCapability = descriptor('storyboard', '仅用于用户明确要求的视频分镜，每镜必须带时段；不用于N张插图、海报或普通图片，这些直接用imageGen（同风格可count>1或多个任务，角色一致时后图以前图参考）。先规划llmText输出原生分镜合同或JSON {"shots":[{"time":"0-5秒","prompt":"完整画面描述","line":"可选对白"}]}，再连接storyboard；每镜time必填，count与正文一致，每镜一图，沿节点原绘画模型，不再调用聊天改写。', 16, /分镜|镜头|故事板/u);
export const ecomImageCapability = descriptor('ecomImage', '电商详情页或H5连续长图：先由llmText输出原电商分析JSON {product:{name,...},slides:[{title,prompt,copy,entryEdge,exitEdge}]}，相邻entryEdge必须逐字等于前片exitEdge；再连接ecomImage与产品参考图，按sliceCount逐片生成并沿原拼接规则产出长图。', 9, /电商|长图|详情页|H5/u);
export const charCardCapability = descriptor('charCard', '角色卡套件：先由llmText输出原角色分析JSON {profile:{name,appearance,outfit,...},prompts:{turnaround,closeup,expressions,poses,outfits,breakdown,portrait,sheet}}，连接charCard；先在角色卡节点勾选素材，用现有提问确认后才按deliverables生成，首张作后续外貌参考。', 8, /角色卡|角色素材|立绘|三视图|表情/u);
