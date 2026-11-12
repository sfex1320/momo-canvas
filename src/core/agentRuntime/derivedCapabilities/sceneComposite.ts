import type { DerivedCapability } from './types';

/** 合成只准备素材连接，选面与摆放由用户在原编辑器完成。 */
export const sceneCompositeCapability: DerivedCapability = {
  kind: 'sceneComposite', fields: ['backgroundInput'], requiredFields: ['backgroundInput'],
  plannerContext: { manualStep: '含人工步骤：背景和素材接好后，请用户在智能合成编辑器选面、摆放并输出，再点已放好。backgroundInput必须为本任务dependsOn或inputs中实际图片的ID。' },
  fieldSchema: field => field === 'backgroundInput' ? { type: 'string', minLength: 1, maxLength: 256, description: '明确作为背景的dependsOn任务ID或inputs图片节点ID；其余图片作为素材' } : undefined,
  validate(data) {
    if (Object.keys(data).some(key => key !== 'backgroundInput')) throw Error('智能合成参数含未开放字段，选面与放置请在编辑器中完成');
    if (typeof data.backgroundInput !== 'string' || !data.backgroundInput.trim() || data.backgroundInput.length > 256 || /[\r\n]/u.test(data.backgroundInput)) throw Error('智能合成须明确填写已连接的背景图片ID');
  },
  source: { media: 'image', min: 2, max: 16, dependencyKinds: ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit', 'sceneComposite'], needsDimensions: true },
  costClass: 'free-local', assertAvailable() {},
  execute: context => context.original(context.id),
  outputChecks(data, actual) {
    const f = actual.manualFacts as Record<string, unknown> | undefined;
    return [
      { rule: 'derived-output', passed: data.status === 'done' && typeof data.result === 'string' && !!data.result, evidence: '读取本轮智能合成节点的实际输出' },
      { rule: 'derived-manual-completed', passed: f?.completed === true && f?.kind === 'sceneComposite' && f?.sourceUnchanged === true && f?.outputUnchanged === true && f?.sceneFresh === true, evidence: '用户已完成选面与摆放，实际输出仍对应当前素材和布局' },
      { rule: 'derived-dimensions', passed: f?.dimensionsMatch === true && actual.width === f?.width && actual.height === f?.height && actual.width === f?.sourceWidth && actual.height === f?.sourceHeight, evidence: `合成结果保持背景尺寸 ${f?.sourceWidth ?? '?'}×${f?.sourceHeight ?? '?'}` },
    ];
  },
  requiredChecks: ['derived-output', 'derived-manual-completed', 'derived-dimensions', 'derived-inspection-bytes', 'derived-inspection-source'],
  retainRejectedOutputs: true, engines: ['sceneComposite'], maxOutputs: 1, outputKind: 'image', assetName: 'Agent 智能合成', sectionPattern: /智能合成|合成|摆放|贴图/u,
  purpose: '智能合成（含人工步骤）：准备明确背景和素材连接，关闭自动模型分析；由用户在智能合成编辑器选面、放置并点击输出，回答已放好后核对真实文件、当前布局及背景尺寸，再沿原任务继续。',
};
