import type { AgentQualityCheck } from '../../types';
import { CAPTION_FIELDS, CAPTION_FIELD_SCHEMAS, normalizeCaptionSpec, type CaptionSpec } from '../../imageCaption';
import type { ImageEditOperation } from './types';

/** 描述、执行与手动入口共用配字参数，不另维护字体或排版规则。 */
export function agentCaptionSpec(data: Record<string, unknown>): CaptionSpec {
  return normalizeCaptionSpec(Object.fromEntries(CAPTION_FIELDS.filter(key => data[key] !== undefined).map(key => [key, data[key]])) as CaptionSpec);
}
export function validateAgentCaption(data: Record<string, unknown>): void {
  if (data.operation !== 'caption' || Object.keys(data).some(key => key !== 'operation' && !CAPTION_FIELDS.includes(key as typeof CAPTION_FIELDS[number]))) throw Error('配字参数包含不支持的字段');
  agentCaptionSpec(data);
}
export const captionOperation: ImageEditOperation = {
  operation: 'caption', label: '配字', fields: [...CAPTION_FIELDS],
  fieldSchema: field => Object.prototype.hasOwnProperty.call(CAPTION_FIELD_SCHEMAS, field) ? CAPTION_FIELD_SCHEMAS[field as keyof typeof CAPTION_FIELD_SCHEMAS] : undefined, validate: validateAgentCaption,
  costClass: 'free-local', assertAvailable() {}, sectionPattern: /配字|加字|文字/u,
  outputChecks(_data, actual): AgentQualityCheck[] {
    const f = actual.captionFacts as Record<string, unknown> | undefined;
    return [
      { rule: 'derived-count', passed: f?.actualCount === 1, evidence: `本次配字应输出1张，实际${f?.actualCount ?? '未核实'}张` },
      { rule: 'derived-dimensions', passed: f?.dimensionsPassed === true && actual.width === f.width && actual.height === f.height, evidence: `配字保持原图尺寸 ${f?.sourceWidth ?? '?'}×${f?.sourceHeight ?? '?'}，实际${actual.width ?? '?'}×${actual.height ?? '?'}` },
      { rule: 'derived-preserved-pixels', passed: f?.preservedPixelsEqual === true && typeof f.preservedPixels === 'number' && f.preservedPixels > 0, evidence: '配字外框以外的原图像素逐像素一致，含透明度' },
      { rule: 'derived-caption-change', passed: typeof f?.changedInsidePixels === 'number' && f.changedInsidePixels > 0, evidence: '配字外框内须有实际文字变化，不能用未修改的原图冒认结果' },
      { rule: 'derived-caption-font', passed: f?.renderedPixelsEqual === true && typeof f.fontUsed === 'string' && !!f.fontUsed && typeof f.fontSize === 'number' && f.fontSize > 0, evidence: `重新排字并核对实际像素；字体 ${f?.fontUsed ?? '未核实'}，字号${typeof f?.fontSize === 'number' ? f.fontSize.toFixed(1) : '?'}像素` },
    ];
  },
  requiredChecks: ['derived-output', 'derived-count', 'derived-dimensions', 'derived-preserved-pixels', 'derived-caption-change', 'derived-caption-font'],
};
