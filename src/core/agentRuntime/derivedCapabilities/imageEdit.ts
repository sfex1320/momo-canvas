import type { AgentQualityCheck } from '../../types';
import type { AgentDerivedOutputFacts, DerivedCapability, ImageEditOperation } from './types';
import { targetSize } from '../../resizeMath';
import { pixelGrid } from '../../gridGeometry';
import { resolveAgentEnhanceTarget } from './legacy';
import { cutoutOperation } from './cutout';
import { hybridOperation } from './hybrid';
import { markOperation } from './mark';
import { captionOperation } from './caption';
import { paidImageEditOperations, paidImageEditSchemaVariants, resolvePaidOutpaint } from './paidImageEdit';

type Rect = { x: number; y: number; w: number; h: number };
export type AgentImageGeometry = { operation: string; cells: Rect[]; rect?: Rect; xs?: number[]; ys?: number[] };
export type AgentGeometryFacts = { expectedCount: number; actualCount: number; expected: Rect[]; countPassed: boolean; outputs: Array<{ width?: number; height?: number; dimensionsPassed: boolean; pixelsEqual?: boolean }> };
const integer = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
const positive = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const anchors = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
function only(data: Record<string, unknown>, allowed: readonly string[]) { if (Object.keys(data).some(key => !['operation', ...allowed].includes(key))) throw Error('图片编辑参数包含当前操作不支持的字段'); }
function ratio(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{1,5}:\d{1,5}$/.test(value)) throw Error('裁剪比例须写成16:9这样的正整数比例');
  const [w, h] = value.split(':').map(Number); if (!w || !h) throw Error('裁剪比例不能为零'); return w / h;
}
function checkCuts(v: unknown, axis: string): asserts v is number[] {
  if (!Array.isArray(v) || v.length > 5 || v.some((n, i) => typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n >= 1 || i > 0 && n <= v[i - 1])) throw Error(`${axis}切线须为0到1之间严格递增的坐标，最多5条`);
}
const rectSchema = { type: 'object', additionalProperties: false, required: ['x', 'y', 'w', 'h'], properties: { x: { type: 'number', minimum: 0, maximum: 1 }, y: { type: 'number', minimum: 0, maximum: 1 }, w: { type: 'number', exclusiveMinimum: 0, maximum: 1 }, h: { type: 'number', exclusiveMinimum: 0, maximum: 1 } } };
function validateGeometry(data: Record<string, unknown>) {
  if (data.operation === 'crop') {
    only(data, ['rect', 'aspect', 'anchor']);
    if (data.rect !== undefined) {
      if (data.aspect !== undefined || data.anchor !== undefined) throw Error('裁剪矩形和比例加锚点只能选一种');
      const r = data.rect; if (!object(r) || Object.keys(r).length !== 4 || !['x', 'y', 'w', 'h'].every(k => typeof r[k] === 'number' && Number.isFinite(r[k])) || Number(r.x) < 0 || Number(r.y) < 0 || Number(r.w) <= 0 || Number(r.h) <= 0 || Number(r.x) + Number(r.w) > 1 || Number(r.y) + Number(r.h) > 1) throw Error('裁剪矩形须在原图内，用0到1的小数填写x、y、w、h');
    } else { ratio(data.aspect); if (data.anchor !== undefined && !anchors.includes(String(data.anchor))) throw Error('裁剪锚点无效，请选择居中或图片边角'); }
  } else if (data.operation === 'resize') {
    only(data, ['width', 'height', 'longEdge']);
    if (data.longEdge !== undefined) {
      if (data.width !== undefined || data.height !== undefined || !positive(data.longEdge, 16, 8192)) throw Error('改尺寸只选宽高或长边一种，长边须为16到8192像素');
    } else if (!positive(data.width, 16, 8192) || !positive(data.height, 16, 8192)) throw Error('目标宽高须同时填写，为16到8192像素的整数');
  } else if (data.operation === 'gridSplit') {
    only(data, ['rows', 'cols', 'xs', 'ys']);
    if (data.rows !== undefined || data.cols !== undefined) {
      if (data.xs !== undefined || data.ys !== undefined || !positive(data.rows, 1, 6) || !positive(data.cols, 1, 6)) throw Error('切图行列均须为1到6的整数，不能同时填写切线');
    } else { checkCuts(data.xs, '竖向'); checkCuts(data.ys, '横向'); }
  } else throw Error('图片编辑操作未登记');
}
/** 与编辑菜单使用同一整数切格和尺寸计算；所有安全钳制在运行前明确拒绝。 */
export function resolveAgentImageGeometry(data: Record<string, unknown>, source: { w: number; h: number }): AgentImageGeometry {
  validateGeometry(data);
  if (!positive(source.w, 1, 1_000_000) || !positive(source.h, 1, 1_000_000)) throw Error('无法读取原图的真实像素尺寸');
  if (data.operation === 'crop') {
    let rect = data.rect as Rect | undefined;
    if (!rect) {
      const desired = ratio(data.aspect), w = Math.min(source.w, source.h * desired), h = Math.min(source.h, source.w / desired), anchor = String(data.anchor ?? 'center');
      const fx = anchor.includes('left') ? 0 : anchor.includes('right') ? 1 : .5, fy = anchor.includes('top') ? 0 : anchor.includes('bottom') ? 1 : .5;
      rect = { x: (source.w - w) * fx / source.w, y: (source.h - h) * fy / source.h, w: w / source.w, h: h / source.h };
    }
    const x = Math.round(rect.x * source.w), y = Math.round(rect.y * source.h), w = Math.min(source.w - x, Math.round(rect.w * source.w)), h = Math.min(source.h - y, Math.round(rect.h * source.h));
    // 原cropByRect的最小8px不允许偷偷扩大用户所选区域。
    if (w < 8 || h < 8) throw Error('裁剪区域至少为8×8像素，请扩大选区');
    return { operation: 'crop', rect, cells: [{ x, y, w, h }] };
  }
  if (data.operation === 'resize') {
    let w = Number(data.width), h = Number(data.height);
    if (data.longEdge !== undefined) {
      const s = Number(data.longEdge) / Math.max(source.w, source.h), rw = Math.round(source.w * s), rh = Math.round(source.h * s);
      if (rw < 16 || rh < 16 || rw > 8192 || rh > 8192) throw Error('等比目标超过尺寸安全范围（每边16到8192像素），未静默改变比例');
      const target = targetSize({ mode: 'side', sideLen: Number(data.longEdge), sideRef: 'long', mp: 1, scalePct: 100 }, source.w, source.h); w = target.w; h = target.h;
    }
    if (w > 8192 || h > 8192 || w * h > 67_108_864) throw Error('目标超过节点安全上限（每边8192像素）');
    return { operation: 'resize', cells: [{ x: 0, y: 0, w, h }] };
  }
  const cols = Number(data.cols), rows = Number(data.rows), xs = data.rows === undefined ? data.xs as number[] : Array.from({ length: cols - 1 }, (_, i) => (i + 1) / cols), ys = data.rows === undefined ? data.ys as number[] : Array.from({ length: rows - 1 }, (_, i) => (i + 1) / rows);
  const cells = pixelGrid(source.w, source.h, xs, ys).map(({ x, y, w, h }) => ({ x, y, w, h }));
  if (cells.length !== (xs.length + 1) * (ys.length + 1) || cells.some(v => v.w < 1 || v.h < 1)) throw Error('切线在原图像素上重合，无法得到全部切片，请增大间距');
  return { operation: 'gridSplit', cells, xs, ys };
}
function geometryOutputChecks(data: Record<string, unknown>, actual: AgentDerivedOutputFacts): AgentQualityCheck[] {
  const facts = actual.geometryFacts as AgentGeometryFacts | undefined, index = Number(actual.outputIndex ?? 0), row = facts?.outputs[index];
  const checks: AgentQualityCheck[] = [
    { rule: 'derived-dimensions', passed: !!row?.dimensionsPassed && actual.width === row.width && actual.height === row.height, evidence: `实际 ${actual.width ?? '?'}×${actual.height ?? '?'}；与原图和请求重新推导的尺寸${row?.dimensionsPassed ? '一致' : '未核实'}` },
    { rule: 'derived-count', passed: facts?.countPassed === true, evidence: `请求 ${facts?.expectedCount ?? '?'} 份 / 实际 ${facts?.actualCount ?? '?'} 份` },
  ];
  if (data.operation !== 'resize') checks.push({ rule: 'derived-pixels', passed: row?.pixelsEqual === true, evidence: `${data.operation === 'crop' ? '裁剪区域' : '切片区域'}与原图对应像素逐像素${row?.pixelsEqual ? '一致' : '未通过或未核实'}` });
  return checks;
}
const geometryFields: Record<string, string[]> = { crop: ['rect', 'aspect', 'anchor'], resize: ['width', 'height', 'longEdge'], gridSplit: ['rows', 'cols', 'xs', 'ys'] };
export const geometryOperations: Record<string, ImageEditOperation> = Object.fromEntries(Object.entries(geometryFields).map(([operation, fields]) => [operation, {
  operation, label: ({ crop: '裁剪', resize: '改尺寸', gridSplit: '切图' } as Record<string, string>)[operation], fields,
  fieldSchema(field: string) { return field === 'rect' ? rectSchema : field === 'aspect' ? { type: 'string', pattern: '^\\d{1,5}:\\d{1,5}$' } : field === 'anchor' ? { enum: anchors } : ['width', 'height', 'longEdge'].includes(field) ? integer(16, 8192) : ['rows', 'cols'].includes(field) ? integer(1, 6) : ['xs', 'ys'].includes(field) ? { type: 'array', minItems: 0, maxItems: 5, items: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 } } : undefined; },
  validate: validateGeometry, costClass: 'free-local' as const, assertAvailable() {}, outputChecks: geometryOutputChecks,
  requiredChecks: ['derived-output', 'derived-dimensions', 'derived-count', ...(operation === 'resize' ? [] : ['derived-pixels'])],
  sectionPattern: operation === 'crop' ? /裁剪|裁图/u : operation === 'resize' ? /尺寸|缩放/u : /切图|切片|分格/u,
}]));
export const imageEditOperations: Record<string, ImageEditOperation> = { ...geometryOperations, caption: captionOperation, cutout: cutoutOperation, hybrid: hybridOperation, mark: markOperation, ...paidImageEditOperations };
export function getImageEditOperation(data: Record<string, unknown>): ImageEditOperation { const op = Object.prototype.hasOwnProperty.call(imageEditOperations, String(data.operation)) ? imageEditOperations[String(data.operation)] : undefined; if (!op) throw Error('图片编辑须指定裁剪、改尺寸、切图、配字、抠图、分区放大、标记、扩图、局部重绘或改字'); return op; }
const operationFields = [...new Set(Object.values(imageEditOperations).flatMap(c => c.fields).filter(f => f !== 'operation'))];
export const imageEditCapability: DerivedCapability = {
  evidenceEngine: data => String(data.operation),
  plannerContext: { operations: Object.fromEntries(Object.values(imageEditOperations).map(op => [op.operation, { purpose: op.label, costClass: op.costClass, fields: op.fields }])) },
  kind: 'imageEdit', fields: ['operation', ...operationFields],
  fieldSchema(field) {
    if (field === 'operation') return { enum: Object.keys(imageEditOperations) };
    return Object.values(imageEditOperations).filter(c => c.fields.includes(field)).map(c => c.fieldSchema(field)).find(Boolean);
  },
  validate(data) { const op = getImageEditOperation(data); only(data, op.fields); op.validate(data); },
  editActions: { '裁剪': 'crop', '尺寸': 'resize', '切图': 'gridSplit', '配字': 'caption', '抠图': 'cutout', '标记': 'mark', '扩图': 'outpaint', '局部重绘': 'inpaint', '改字': 'textEdit' },
  validateSource(data, source) { if (Object.prototype.hasOwnProperty.call(geometryOperations, String(data.operation))) resolveAgentImageGeometry(data, source); else if (data.operation === 'hybrid') resolveAgentEnhanceTarget(data, source); else if (data.operation === 'outpaint') resolvePaidOutpaint(data, source); },
  schemaVariants() {
    const variants: Array<{ required: string[]; properties: Record<string, unknown> }> = [];
    for (const op of Object.values(imageEditOperations)) {
      if (paidImageEditOperations[op.operation]) continue;
      const options = op.operation === 'crop' ? [['rect'], ['aspect', 'anchor']] : op.operation === 'resize' ? [['width', 'height'], ['longEdge']] : op.operation === 'gridSplit' ? [['rows', 'cols'], ['xs', 'ys']] : op.operation === 'hybrid' ? [['target', 'userQuote', 'vectorColorCount'], ['factor', 'userQuote', 'vectorColorCount']] : op.operation === 'mark' ? [[]] : op.operation === 'caption' ? [op.fields] : [['keyword', 'modelId']];
      for (const fields of options) {
        const required = op.operation === 'caption' ? ['text'] : op.operation === 'crop' ? fields.filter(f => f !== 'anchor') : op.operation === 'cutout' ? ['keyword'] : op.operation === 'hybrid' ? fields.filter(f => f !== 'vectorColorCount') : fields;
        variants.push({ required: ['operation', ...required], properties: { operation: { const: op.operation }, ...Object.fromEntries(fields.map(field => [field, op.fieldSchema(field)])) } });
      }
    }
    return [...variants, ...paidImageEditSchemaVariants()];
  },
  source: { media: 'image', min: 1, max: 1, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit', 'relight', 'multiAngle'], needsDimensions: true },
  costClass: 'free-local', costClassFor: data => getImageEditOperation(data).costClass,
  assertAvailable(data, resources) { getImageEditOperation(data).assertAvailable(data, resources); },
  requirements: data => data.operation === 'cutout' ? ['sam'] : [],
  outputPaths: data => (Array.isArray(data.results) ? data.results : [data.result]).filter((v): v is string => typeof v === 'string' && !!v),
  retainRejectedOutputs: true, maxChecks: 256,
  execute: context => context.original(context.id),
  outputChecks(data, actual) {
    const outputs = Array.isArray(data.results) ? data.results : [data.result], index = Number(actual.outputIndex ?? 0);
    return [{ rule: 'derived-output', passed: data.status === 'done' && typeof outputs[index] === 'string' && !!outputs[index], evidence: '读取本轮新建编辑节点的实际文件，源节点保留' }, ...getImageEditOperation(data).outputChecks(data, actual)];
  },
  requiredChecks: ['derived-output', 'derived-dimensions'], requiredChecksFor: data => [...getImageEditOperation(data).requiredChecks, 'derived-inspection-bytes', 'derived-inspection-source'],
  engines: Object.keys(imageEditOperations), maxOutputs: 36, maxEvidenceAssets: 36, outputKind: 'image', assetName: 'Agent 图片编辑结果', sectionPattern: /裁剪|裁图|尺寸|缩放|切图|切片|抠图|透明|分区放大|配字|加字|文字/u,
  sectionPatternFor: data => getImageEditOperation(data).sectionPattern,
  purpose: '新建图片编辑结果：crop裁剪(rect或aspect+anchor)、resize改尺寸(width+height或longEdge)、gridSplit切图(rows×cols≤6×6或xs/ys)。前三项免费本地；caption：在图上本地排字，不调用模型，适合表情包/贴纸配字；文字须是用户给出或计划里确定的原文。cutout关键词抠图按chat调用识图模型并需本机SAM/Python；hybrid分区放大仅用户原话明确要求且userQuote可核对时开放；mark标记含人工步骤，准备编辑入口，由用户绘制并合并后核对，不推断画迹。outpaint扩图(direction+pixels或aspect+anchor)、inpaint局部重绘(rect或keyword)、textEdit改字(oldText→newText及rect或keyword)均为付费图片编辑，沿用已选模型、预算授权与一次提交；关键词定位另需一次识图授权。',
};
