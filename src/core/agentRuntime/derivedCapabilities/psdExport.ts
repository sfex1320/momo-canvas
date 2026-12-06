import type { DerivedCapability } from './types';

/** 只描述免费本地文件交付；编码、字体和写盘模块均按需加载。 */
export const psdExportCapability: DerivedCapability = {
  kind: 'psdExport', nodeKind: 'imageEdit', multiStage: true, fields: ['title'],
  fieldSchema: field => field === 'title' ? { type: 'string', maxLength: 200 } : undefined,
  validate(data) {
    if (Object.keys(data).some(key => key !== 'title') || data.title !== undefined && (typeof data.title !== 'string' || !data.title.trim() || data.title.length > 200 || /[\u0000-\u001f]/u.test(data.title))) throw Error('PSD 导出只接受不超过200字的作品标题，不接受模型、文件路径或费用参数');
  },
  source: { media: 'mixed', min: 1, max: 128, dependencyKinds: ['prompt', 'note', 'llmText', 'imageGen', 'comfy', 'imageEdit', 'enhanceLocal', 'vectorize', 'relight', 'multiAngle', 'parts', 'sceneComposite'] },
  costClass: 'free-local', requestCount: () => 0, assertAvailable() {}, execute: context => context.original(context.id),
  outputPaths: data => Array.isArray(data.psdExports) ? data.psdExports.flatMap(file => file && typeof file.path === 'string' ? [file.path] : []) : [],
  outputChecks(data, actual) {
    const checks = actual.psdChecks as import('../../types').AgentQualityCheck[] | undefined;
    return [{ rule: 'derived-output', passed: data.status === 'done' && Array.isArray(data.psdExports) && data.psdExports.length > 0, evidence: '本轮 PSD 文件已保存或交给浏览器下载；文件路径单独记录' }, ...(checks ?? [])];
  },
  requiredChecks: ['derived-output', 'psd-readback', 'psd-layer-order', 'psd-layer-geometry', 'psd-editable-text', 'psd-layer-composite', 'psd-composite', 'psd-saved'],
  engines: ['psdExport'], maxOutputs: 32, maxEvidenceAssets: 32, maxChecks: 512, outputKind: 'other',
  purpose: '本地免费导出画布已完成成果为分层 PSD，无模型、无拆件确认。依赖设计布局时先完成图层交付，再按当前位置导出；背景、主体、装饰、Logo、标题和正文保留独立层，文字仅用真实本机字体写原生文字，缺字体现位图并说明。单张平面图片只会成为一层，不能冒称已拆层；创作分层海报时先分别生成背景、透明主体和装饰、用文字节点排字，再交付PSD。用户明确要PSD、分层文件或PS改字时必须最后安排本步骤；没要求只提供导出按钮。',
  plannerContext: { delivery: '依赖最终设计布局正文或当前普通组/图层组/图片/文字；自动换算位置尺寸，表情包配字另成文字层，来源缺失时保留现图并说明，不需用户补位置。不能依赖仍在生成的节点。title只填作品名；不得把执行说明当正文。', confirmation: '免费本地导出，不询问技术参数、不请求拆件框选确认、不使用付费模型。' },
  assetName: '分层 PSD', sectionPattern: /PSD|分层文件|PS.*改字/iu,
};
