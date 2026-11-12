import type { AgentQualityCheck } from '../../types';
import type { ImageEditOperation } from './types';

export type PaidEditRect = { x: number; y: number; w: number; h: number };
export type PaidEditBox = [number, number, number, number];
const directions = ['left', 'right', 'up', 'down', 'horizontal', 'vertical', 'all'];
const anchors = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max && !/data:[^;]+;base64,/i.test(v);
const commonFields = ['operation', 'modelId', 'prompt'];
const operationFields: Record<string, string[]> = {
  outpaint: [...commonFields, 'direction', 'pixels', 'aspect', 'anchor'],
  inpaint: [...commonFields, 'rect', 'keyword', 'regionModelId'],
  textEdit: [...commonFields, 'rect', 'keyword', 'regionModelId', 'oldText', 'newText'],
};
export function paidEditAspect(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{1,5}:\d{1,5}$/.test(value)) throw Error('扩图比例须写成16:9这样的正整数比例');
  const [w, h] = value.split(':').map(Number);
  if (!w || !h || w / h < 1 / 16 || w / h > 16) throw Error('扩图比例须在1:16到16:1之间');
  return w / h;
}
export function validatePaidEditRect(value: unknown): asserts value is PaidEditRect {
  if (!object(value) || Object.keys(value).length !== 4 || !['x', 'y', 'w', 'h'].every(k => finite(value[k])) || Number(value.x) < 0 || Number(value.y) < 0 || Number(value.w) <= 0 || Number(value.h) <= 0 || Number(value.x) + Number(value.w) > 1 || Number(value.y) + Number(value.h) > 1) throw Error('修改区域须在原图内，用0到1的小数填写x、y、w、h');
  const coverage = Number(value.w) * Number(value.h);
  if (coverage < .005 || coverage > .9) throw Error('修改区域须占原图的0.5%到90%，请调整范围');
}
export function validatePaidImageEdit(data: Record<string, unknown>): void {
  const allowed = operationFields[String(data.operation)];
  if (!allowed || Object.keys(data).some(k => !allowed.includes(k))) throw Error('付费图片编辑参数包含当前操作不支持的字段');
  if (data.modelId !== undefined && !text(data.modelId, 256)) throw Error('绘画模型选择无效，请在助手中重新选择');
  if (data.prompt !== undefined && (typeof data.prompt !== 'string' || data.prompt.length > 4000 || /data:[^;]+;base64,/i.test(data.prompt))) throw Error('修改要求须为4000字以内的文字');
  if (data.operation === 'outpaint') {
    if (data.aspect !== undefined) {
      if (data.direction !== undefined || data.pixels !== undefined) throw Error('扩图只选择方向加像素或目标比例一种');
      paidEditAspect(data.aspect);
      if (data.anchor !== undefined && !anchors.includes(String(data.anchor))) throw Error('扩图原图位置无效，请选择居中或图片边角');
    } else if (!directions.includes(String(data.direction)) || !Number.isSafeInteger(data.pixels) || Number(data.pixels) < 1 || Number(data.pixels) > 8192 || data.anchor !== undefined) throw Error('扩图须填写方向及1到8192像素的扩展量，或填写目标比例');
  } else {
    if ((data.rect !== undefined) === (data.keyword !== undefined)) throw Error('修改区域须选择归一化矩形或对象关键词一种');
    if (data.rect !== undefined) { validatePaidEditRect(data.rect); if (data.regionModelId !== undefined) throw Error('矩形修改无需识图定位模型，请移除多余的定位参数'); }
    else if (!text(data.keyword, 200)) throw Error('修改区域关键词须为1到200字的对象描述');
    if (data.regionModelId !== undefined && !text(data.regionModelId, 256)) throw Error('区域定位模型选择无效，请在助手中重新选择');
    if (data.operation === 'textEdit') {
      if (!text(data.oldText, 500) || !text(data.newText, 500)) throw Error('改字须同时填写1到500字的原文和新文字');
      if (String(data.oldText).trim() === String(data.newText).trim()) throw Error('新文字与原文相同，请填写要替换的内容');
    }
  }
}
/** 请求中的像素量先转换为整数边界，再换算原编辑核心接受的比例。 */
export function resolvePaidOutpaint(data: Record<string, unknown>, source: { w: number; h: number }) {
  validatePaidImageEdit(data);
  if (data.operation !== 'outpaint') throw Error('当前操作不是扩图');
  if (![source.w, source.h].every(v => Number.isSafeInteger(v) && v > 0)) throw Error('无法读取扩图原图的真实尺寸');
  let l = 0, r = 0, t = 0, b = 0;
  if (data.aspect !== undefined) {
    const aspect = paidEditAspect(data.aspect), w = Math.max(source.w, Math.ceil(source.h * aspect)), h = Math.max(source.h, Math.ceil(source.w / aspect));
    const anchor = String(data.anchor ?? 'center'), dx = w - source.w, dy = h - source.h;
    l = anchor.includes('left') ? 0 : anchor.includes('right') ? dx : Math.floor(dx / 2); r = dx - l;
    t = anchor.includes('top') ? 0 : anchor.includes('bottom') ? dy : Math.floor(dy / 2); b = dy - t;
  } else {
    const d = data.direction, n = Number(data.pixels);
    if (d === 'left' || d === 'horizontal' || d === 'all') l = n;
    if (d === 'right' || d === 'horizontal' || d === 'all') r = n;
    if (d === 'up' || d === 'vertical' || d === 'all') t = n;
    if (d === 'down' || d === 'vertical' || d === 'all') b = n;
  }
  const w = source.w + l + r, h = source.h + t + b;
  if (!(l + r + t + b)) throw Error('目标比例与原图一致，无需扩图；请改选比例或扩展像素');
  if (w > 16384 || h > 16384 || w * h > 64_000_000) throw Error('扩图目标超过本地合成安全上限（单边16384像素、6400万像素）');
  return { w, h, l, r, t, b, pads: { left: l / source.w, right: r / source.w, up: t / source.h, down: b / source.h } };
}
const rectSchema = { type: 'object', additionalProperties: false, required: ['x', 'y', 'w', 'h'], properties: { x: { type: 'number', minimum: 0, maximum: 1 }, y: { type: 'number', minimum: 0, maximum: 1 }, w: { type: 'number', exclusiveMinimum: 0, maximum: 1 }, h: { type: 'number', exclusiveMinimum: 0, maximum: 1 } } };
function fieldSchema(field: string): Record<string, unknown> | undefined {
  return field === 'rect' ? rectSchema : field === 'direction' ? { enum: directions } : field === 'pixels' ? { type: 'integer', minimum: 1, maximum: 8192 } : field === 'aspect' ? { type: 'string', pattern: '^\\d{1,5}:\\d{1,5}$' } : field === 'anchor' ? { enum: anchors }
    : ['modelId', 'regionModelId', 'keyword', 'oldText', 'newText'].includes(field) ? { type: 'string', minLength: 1, maxLength: field === 'modelId' || field === 'regionModelId' ? 256 : field === 'keyword' ? 200 : 500 }
      : field === 'prompt' ? { type: 'string', maxLength: 4000 } : undefined;
}
function outputChecks(data: Record<string, unknown>, actual: Record<string, unknown>): AgentQualityCheck[] {
  const f = actual.paidEditFacts as Record<string, unknown> | undefined, outpaint = data.operation === 'outpaint';
  const checks: AgentQualityCheck[] = [
    { rule: 'derived-count', passed: f?.actualCount === 1, evidence: `本次图片编辑应输出1张，实际${f?.actualCount ?? '未核实'}张` },
    { rule: 'derived-dimensions', passed: f?.dimensionsPassed === true && actual.width === f?.width && actual.height === f?.height, evidence: `请求${f?.expectedWidth ?? '?'}×${f?.expectedHeight ?? '?'}，实际${actual.width ?? '?'}×${actual.height ?? '?'}` },
    { rule: 'derived-preserved-pixels', passed: f?.preservedPixelsEqual === true && finite(f?.preservedPixels) && f.preservedPixels > 0, evidence: outpaint ? '实际文件的原图矩形逐像素保留，含透明度' : '实际文件的修改区域外逐像素保持原样，含透明度' },
  ];
  if (!outpaint) {
    checks.push({ rule: 'derived-edit-mask', passed: f?.regionBound === true && finite(f?.maskFraction) && f.maskFraction >= .005 && f.maskFraction <= .9, evidence: `实际修改范围${finite(f?.maskFraction) ? (f.maskFraction * 100).toFixed(3) + '%' : '未核实'}；须对应本次请求且在0.5%到90%之间` });
    checks.push({ rule: 'derived-edit-change', passed: finite(f?.changedInsidePixels) && f.changedInsidePixels > 0, evidence: '修改区域内须有实际变化；未改变的原图不能当成本次编辑结果' });
  }
  return checks;
}
export const paidImageEditOperations: Record<string, ImageEditOperation> = Object.fromEntries(Object.entries(operationFields).map(([operation, fields]) => [operation, {
  operation, label: ({ outpaint: '扩图', inpaint: '局部重绘', textEdit: '改字' } as Record<string, string>)[operation], fields,
  fieldSchema, validate: validatePaidImageEdit, costClass: 'paid', assertAvailable() {}, outputChecks,
  requiredChecks: ['derived-output', 'derived-count', 'derived-dimensions', 'derived-preserved-pixels', ...(operation === 'outpaint' ? [] : ['derived-edit-mask', 'derived-edit-change'])],
  sectionPattern: operation === 'outpaint' ? /扩图|扩展|延伸|补画/u : operation === 'inpaint' ? /局部重绘|局部修改|修补/u : /改字|换字|替换文字/u,
}]));
export function paidImageEditSchemaVariants() {
  return Object.keys(operationFields).flatMap(operation => {
    const branches = operation === 'outpaint' ? [['direction', 'pixels'], ['aspect', 'anchor']] : [['rect'], ['keyword']];
    return branches.map(branch => {
      const required = branch.filter(f => f !== 'anchor').concat(operation === 'textEdit' ? ['oldText', 'newText'] : []);
      const fields = ['modelId', 'prompt', ...branch, ...(branch.includes('keyword') ? ['regionModelId'] : []), ...(operation === 'textEdit' ? ['oldText', 'newText'] : [])];
      return { required: ['operation', ...required], properties: { operation: { const: operation }, ...Object.fromEntries(fields.map(f => [f, fieldSchema(f)!])) } };
    });
  });
}
