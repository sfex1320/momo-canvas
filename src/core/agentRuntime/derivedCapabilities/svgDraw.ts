import type { DerivedCapability } from './types';
import { normalizeSvgDrawBrief, SVG_DRAW_BRIEF_LIMIT } from '../../svgDrawInput';

const schema: Record<string, Record<string, unknown>> = {
  brief: { type: 'string', minLength: 1, maxLength: SVG_DRAW_BRIEF_LIMIT, description: '要绘制或修改的矢量图，建议400字以内，超长按原序自动整理' },
  size: { type: 'string', pattern: '^[1-9]\\d{0,3}x[1-9]\\d{0,3}$', maxLength: 9, description: '可选宽x高，每边1至8192，例如512x512' },
  aspect: { type: 'string', pattern: '^[1-9]\\d?:[1-9]\\d?$', maxLength: 5 },
  style: { type: 'string', maxLength: 80 },
  palette: { type: 'string', maxLength: 160 },
  modelId: { type: 'string', minLength: 1, maxLength: 300 },
};
const fields = Object.keys(schema);

/** 只接受短创作参数；上一版代码必须由实际图片连线读取，模型不能伪造结果或来源。 */
export function validateAgentSvgDraw(data: Record<string, unknown>): void {
  if (Object.keys(data).some(key => !Object.prototype.hasOwnProperty.call(schema, key))) throw Error('矢量绘制包含未开放的参数');
  const brief = normalizeSvgDrawBrief(data.brief);
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || key === 'brief') continue;
    if (typeof value !== 'string' || value.length > Number(schema[key].maxLength) || /[\u0000-\u001f]|data:[^;]+;base64,/iu.test(value) || ['brief', 'modelId'].includes(key) && !value.trim()) throw Error('矢量绘制参数过长、为空或含媒体编码');
    if (key === 'size') {
      const match = /^([1-9]\d{0,3})x([1-9]\d{0,3})$/u.exec(value);
      if (!match || Number(match[1]) > 8192 || Number(match[2]) > 8192) throw Error('矢量尺寸须为宽x高，每边1至8192');
    }
    if (key === 'aspect' && !/^[1-9]\d?:[1-9]\d?$/u.test(value)) throw Error('矢量比例须为正整数比例，例如1:1');
  }
  data.brief = brief;
  if (data.size && data.aspect) {
    const [w, h] = String(data.size).split('x').map(Number), [a, b] = String(data.aspect).split(':').map(Number);
    if (Math.abs(w / h / (a / b) - 1) > 0.01) throw Error('矢量尺寸与画幅比例不一致，请保留同一规格');
  }
}

export const svgDrawCapability: DerivedCapability = {
  kind: 'svgDraw', nodeKind: 'image', fields, requiredFields: ['brief'], costClass: 'chat',
  fieldSchema: field => schema[field], validate: validateAgentSvgDraw,
  source: { media: 'image', min: 0, max: 1, dependencyKinds: ['svgDraw', 'imageGen', 'comfy', 'imageEdit', 'vectorize'] },
  assertAvailable() {},
  execute: context => context.original(context.id),
  outputPaths: data => typeof data.result === 'string' && data.result ? [data.result] : [],
  outputChecks(data, actual) {
    const facts = actual.svgDrawFacts as { validated?: boolean; elementCount?: number; byteLength?: number; groups?: string[]; width?: number; height?: number } | undefined;
    const saved = data.svgDrawFacts as typeof facts;
    const svg = actual.svg ?? '';
    const requested = typeof data.size === 'string' ? data.size.split('x').map(Number) : undefined;
    const aspect = typeof data.aspect === 'string' ? data.aspect.split(':').map(Number) : undefined;
    return [
      { rule: 'derived-output', passed: data.status === 'done' && typeof data.result === 'string' && !!data.result, evidence: '读取本轮保存的SVG矢量文件' },
      { rule: 'derived-svg', passed: !!svg && data.svg === svg && /^<svg\b/u.test(svg) && /<\/svg>\s*$/u.test(svg), evidence: '实际文件正文与画布保存的清洗后SVG一致' },
      { rule: 'derived-dimensions', passed: Number(actual.width) > 0 && Number(actual.height) > 0 && actual.width === data.resultW && actual.height === data.resultH && (!requested || actual.width === requested[0] && actual.height === requested[1]) && (!aspect || Math.abs(Number(actual.width) / Number(actual.height) / (aspect[0] / aspect[1]) - 1) <= 0.01), evidence: `实际SVG ${actual.width ?? '?'}×${actual.height ?? '?'}，与保存尺寸及用户要求核对` },
      { rule: 'derived-svg-structure', passed: facts?.validated === true && Number(facts.elementCount) > 0 && facts.elementCount === data.pathCount && facts.elementCount === saved?.elementCount && facts.byteLength === saved?.byteLength && JSON.stringify(facts.groups) === JSON.stringify(saved?.groups), evidence: `重新解析实际文件：${facts?.elementCount ?? '?'}个元素，${facts?.groups?.length ?? '?'}个分组，${facts?.byteLength ?? '?'}字节；大小、层数与安全规则须通过` },
      { rule: 'derived-svg-visible', passed: facts?.validated === true, evidence: '重新栅格化实际SVG并检查非透明像素，空图或不可解码的文件不能交付' },
    ];
  },
  requiredChecks: ['derived-output', 'derived-svg', 'derived-dimensions', 'derived-svg-structure', 'derived-svg-visible', 'derived-inspection-bytes', 'derived-inspection-source'],
  engines: ['svgDraw'], evidenceEngine: () => 'svgDraw', evidenceFields: data => ({ objects: Number(data.pathCount) }),
  maxOutputs: 1, outputKind: 'vector', assetName: '直接绘制矢量', sectionPattern: /矢量|svg|图标|logo|徽章|信息图|图表/iu,
  purpose: '用当前对话模型直接编写可编辑SVG，适合图标、Logo、扁平插画、信息图和简单图表；brief写短要求，改图接唯一SVG图片来源，照片级或复杂光影应改用生图。',
};
