import type { ImageEditOperation } from './types';

/** 画迹只来自现有编辑器；模型没有坐标、画笔或蒙版字段。 */
export const markOperation: ImageEditOperation = {
  operation: 'mark', label: '标记（含人工步骤）', fields: ['operation'], costClass: 'free-local', sectionPattern: /标记|批注|画线|圈出/u,
  fieldSchema: field => field === 'operation' ? { const: 'mark' } : undefined,
  validate(data) { if (data.operation !== 'mark' || Object.keys(data).some(key => key !== 'operation')) throw Error('标记只接受人工绘制，不接受自动画迹参数'); },
  assertAvailable() {},
  outputChecks(_data, actual) {
    const f = actual.manualFacts as Record<string, unknown> | undefined;
    return [
      { rule: 'derived-manual-completed', passed: f?.completed === true && f?.kind === 'mark' && f?.sourceUnchanged === true && f?.outputUnchanged === true, evidence: '用户已在标记编辑器合并画迹；原图及实际输出文件已重新核对' },
      { rule: 'derived-dimensions', passed: f?.dimensionsMatch === true && actual.width === f?.width && actual.height === f?.height && actual.width === f?.sourceWidth && actual.height === f?.sourceHeight, evidence: `标记结果保持原图尺寸 ${f?.sourceWidth ?? '?'}×${f?.sourceHeight ?? '?'}` },
    ];
  },
  requiredChecks: ['derived-output', 'derived-manual-completed', 'derived-dimensions'],
};
