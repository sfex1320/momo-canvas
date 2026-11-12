import type { DerivedCapability } from './types';
export const videoDubCapability: DerivedCapability = {
  kind: 'videoDub', fields: ['mode'], costClass: 'free-local',
  fieldSchema: field => field === 'mode' ? { enum: ['replace', 'mix'], description: '仅用户回答替换原音轨或与原音轨混音后写入，规划不能代替用户选择。' } : undefined,
  validate(data) { if (Object.keys(data).some(key => key !== 'mode') || data.mode !== undefined && !['replace', 'mix'].includes(String(data.mode))) throw Error('视频配音方式仅支持替换原音轨或与原音轨混音'); },
  source: { media: 'mixed', min: 2, max: 2, dependencyKinds: ['videoGen', 'videoEnhance', 'videoDub', 'audioGen', 'comfy'] },
  assertAvailable() {}, execute: context => context.original(context.id), editActions: { '视频配音': true },
  outputPaths: data => typeof data.resultUrl === 'string' && data.resultUrl ? [data.resultUrl] : [],
  outputChecks(data, actual) {
    const f = (actual.dubFacts ?? {}) as Record<string, unknown>;
    return [
      { rule: 'derived-output', passed: data.status === 'done' && typeof data.resultUrl === 'string' && !!data.resultUrl, evidence: '读取本轮配音后的视频' },
      { rule: 'derived-dub-mode', passed: ['replace', 'mix'].includes(String(data.mode)) && f.modeRecorded === true && f.mode === data.mode, evidence: `实际执行方式：${f.mode === 'mix' ? '与原音轨混音' : f.mode === 'replace' ? '替换原音轨' : '尚未选择'}` },
      { rule: 'derived-dub-source', passed: f.sourceUnchanged === true, evidence: '按执行前后SHA-256核对原视频与配音文件，原视频不改写' },
      { rule: 'derived-dimensions', passed: f.dimensionsVerified === true && Number(actual.width) > 0 && Number(actual.height) > 0, evidence: `结果 ${actual.width ?? '?'}×${actual.height ?? '?'}；尺寸须与原视频一致` },
      { rule: 'derived-dub-duration', passed: f.durationVerified === true, evidence: '结果时长须与原视频一致，音频覆盖结果时长' },
      { rule: 'derived-dub-audio', passed: f.audioDecoded === true && f.complete === true && f.outputCurrent === true, evidence: String(f.reason ?? '结果视频完整解码，音轨实际可解码且文件身份一致').slice(0, 1000) },
      { rule: 'derived-production', passed: f.productionReady === true, evidence: String(f.reason ?? '配音执行方式、来源与文件检查通过').slice(0, 1000) },
    ];
  },
  retainRejectedOutputs: true, requiredChecks: ['derived-output', 'derived-dub-mode', 'derived-dub-source', 'derived-dimensions', 'derived-dub-duration', 'derived-dub-audio', 'derived-production', 'derived-inspection-bytes', 'derived-inspection-source'],
  engines: ['videoDub'], evidenceEngine: () => 'videoDub', maxOutputs: 1, outputKind: 'video', assetName: 'Agent 视频配音', sectionPattern: /音频|配音|视频|影片|声音/u,
  plannerContext: { manualStep: '含人工步骤：须总控提问「替换原音轨 / 与原音轨混音 / 取消」，只接受用户真实选择。' },
  purpose: '本地将唯一音频配入唯一视频，保留原视频，输出新视频。含人工步骤：先提问让用户选择替换原音轨、与原音轨混音或取消；不得自行默认。交付检查尺寸、时长、原文件保留与输出音轨可解码。',
};
