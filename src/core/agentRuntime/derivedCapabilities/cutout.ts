import type { AgentQualityCheck } from '../../types';
import type { ImageEditOperation } from './types';

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** 语义定位计一次对话调用，边缘只用同一本机 SAM 环境。 */
export const cutoutOperation: ImageEditOperation = {
  operation: 'cutout', label: '抠图', fields: ['operation', 'keyword', 'modelId'], costClass: 'chat', sectionPattern: /抠图|透明|前景/u,
  fieldSchema(field) {
    return field === 'operation' ? { const: 'cutout' } : field === 'keyword' ? { type: 'string', minLength: 1, maxLength: 200 }
      : field === 'modelId' ? { type: 'string', minLength: 1, maxLength: 256 } : undefined;
  },
  validate(data) {
    if (Object.keys(data).some(k => !this.fields.includes(k))) throw Error('抠图参数包含未开放的字段');
    if (data.operation !== 'cutout' || typeof data.keyword !== 'string' || !data.keyword.trim() || data.keyword.length > 200 || /data:[^;]+;base64,/i.test(data.keyword)) throw Error('抠图须填写1–200字的对象关键词');
    if (data.modelId !== undefined && (typeof data.modelId !== 'string' || !data.modelId.trim() || data.modelId.length > 256)) throw Error('抠图的识图模型选择无效');
  },
  assertAvailable(_data, resources) {
    if (!resources.sam?.available) throw Error(`本机 SAM/Python 暂不可用：${resources.sam?.reason ?? '尚未检查同一套本地抠图环境'}；未改用其他方法`);
  },
  outputChecks(_data, actual) {
    const f = actual.cutoutFacts as Record<string, unknown> | undefined, checks: AgentQualityCheck[] = [];
    const add = (rule: string, passed: boolean, evidence: string) => checks.push({ rule, passed, evidence });
    const count = f?.foregroundPixels, total = f?.totalPixels, fraction = finite(count) && finite(total) && total > 0 ? count / total : NaN;
    add('derived-dimensions', finite(actual.width) && actual.width > 0 && finite(actual.height) && actual.height > 0 && actual.width === actual.sourceWidth && actual.height === actual.sourceHeight && actual.width === f?.width && actual.height === f?.height, `抠图保持原图尺寸；实际 ${actual.width ?? '?'}×${actual.height ?? '?'}`);
    add('derived-alpha', finite(count) && count > 0 && finite(total) && total === Number(actual.width) * Number(actual.height) && f?.hasTransparency === true, '重新解码实际透明图，核对前景非空与真实透明像素');
    add('derived-foreground', Number.isFinite(fraction) && fraction >= .005 && fraction <= .995, `实际前景占比 ${Number.isFinite(fraction) ? (fraction * 100).toFixed(3) + '%' : '未核实'}；允许0.5%–99.5%`);
    add('derived-sam-targets', Number.isSafeInteger(f?.expectedTargetCount) && Number(f?.expectedTargetCount) > 0 && f?.expectedTargetCount === f?.segmentedTargetCount, '本轮定位的各个目标均有SAM蒙版；部分分割失败仍须检查');
    add('derived-target-overlap', finite(f?.overlap) && f.overlap >= .5 && f.overlap <= 1 && Array.isArray(f?.targetBoxes) && f.targetBoxes.length > 0, `实际前景包围框与本轮识图目标框交并比 ${finite(f?.overlap) ? (f.overlap * 100).toFixed(1) + '%' : '未核实'}；至少50%`);
    return checks;
  },
  requiredChecks: ['derived-output', 'derived-dimensions', 'derived-alpha', 'derived-foreground', 'derived-target-overlap', 'derived-sam-targets'],
};
