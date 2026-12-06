import type { AgentQualityCheck } from '../types';
import type { ImageEditExecutionResult } from './derivedCapabilities/types';
import type { PaidImageEditOptions } from './derivedPaidImageEdit';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { useBoard } from '../stores/boardStore';
import { useAssets } from '../stores/assetStore';
import { assetUrl } from '../services/assetFiles';
import { isTauri, errMsg } from '../utils';

const parameters = (kind: string, data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).filter(([key]) => getAgentDerivedCapability(kind)!.fields.includes(key) && !(data.factor !== undefined && key === 'target')));
/** 本机前置检查须在持久提交之前完成；不启动服务、不更换处理方式。 */
export async function assertAgentNewDerivedAvailable(kind: string, data: Record<string, unknown>, userText: string, signal?: AbortSignal, source?: string): Promise<void> {
  const c = getAgentDerivedCapability(kind); if (!c) throw Error('图片处理能力未登记');
  const input = parameters(kind, data);
  const resources: import('./derivedCapabilities/index').DerivedResources = { userText };
  if (c.requirements?.(input).includes('sam')) resources.sam = await (await import('./derivedCutout')).readAgentSamAvailability(signal);
  if (c.requirements?.(data).includes('seedvr')) {
    const { readAgentVideoEnhanceAvailability } = await import('./derivedVideo');
    const meta = source ? await (await import('../enhanceSeedvrVideo')).readSeedvrVideoMetadata(source, signal) : undefined;
    resources.seedvr = await readAgentVideoEnhanceAvailability(input, signal, meta);
  }
  signal?.throwIfAborted(); c.assertAvailable(input, resources);
}
/** 每次审核重新读取真实文件，不能直接信执行时保存的像素通过值。 */
export async function readAgentNewDerivedFacts(kind: string, source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const input = parameters(kind, data);
  if (kind === 'svgDraw') {
    if (outputs.length !== 1) throw Error('矢量绘制必须交付一个SVG文件');
    const { fetchBytes } = await import('../services/assetFiles');
    const { bytes } = await fetchBytes(outputs[0].src); signal?.throwIfAborted();
    const result = await (await import('../svgDraw')).validateSvgDrawResult(new TextDecoder().decode(bytes), { signal });
    return { svgDrawFacts: { validated: true, elementCount: result.elementCount, byteLength: result.byteLength, groups: result.groups, width: result.width, height: result.height } };
  }
  if (kind === 'audioGen' || kind === 'videoDub') return (await import('./derivedMedia')).readAgentMediaFacts(kind, source, outputs, data, signal);
  if (kind === 'sceneComposite' || kind === 'imageEdit' && input.operation === 'mark') return (await import('./manualMedia')).readAgentManualMediaFacts(kind, source, outputs, data, signal);
  if (kind === 'videoEnhance') return { videoFacts: await (await import('./derivedVideo')).inspectAgentDerivedVideo(source, outputs[0]?.src ?? '', input, signal) };
  if (kind === 'relight' || kind === 'multiAngle') {
    const { exactAgentModel } = await import('./models');
    const f = await (await import('./derivedPaidImageNodes')).inspectAgentPaidImageNode(kind, source, outputs, input, exactAgentModel('image', String(input.modelId)), signal);
    return { sourceWidth: f.sourceWidth, sourceHeight: f.sourceHeight, paidImageNodeFacts: f };
  }
  if (kind !== 'imageEdit') return {};
  if (['outpaint', 'inpaint', 'textEdit'].includes(String(input.operation))) {
    const f = await (await import('./derivedPaidImageEdit')).inspectAgentPaidImageEdit(source, outputs, input, data.imageEditFacts as Record<string, unknown> | undefined, signal);
    return { sourceWidth: f.sourceWidth, sourceHeight: f.sourceHeight, paidEditFacts: f };
  }
  if (input.operation === 'cutout') { const f = await (await import('./derivedCutout')).inspectAgentCutout(source, outputs[0]?.src ?? '', input, data.imageEditFacts as Record<string, unknown> | undefined, signal); return { sourceWidth: f.sourceWidth, sourceHeight: f.sourceHeight, cutoutFacts: f }; }
  if (input.operation === 'hybrid') {
    const f = await (await import('./derivedHybrid')).inspectAgentHybrid(source, outputs[0]?.src ?? '', input, data.imageEditFacts as Record<string, unknown> | undefined, signal);
    return { sourceWidth: f.sourceWidth, sourceHeight: f.sourceHeight, hybridFacts: f };
  }
  if (input.operation === 'caption') return { captionFacts: await (await import('./derivedImageCaption')).inspectAgentImageCaption(source, outputs, input, signal) };
  return { geometryFacts: await (await import('./derivedImageGeometry')).inspectAgentImageGeometry(source, outputs, input, signal) };
}
/** 只写本次新建的派生节点；原图、原视频和源节点数据始终不改。 */
export async function runAgentNewDerivedNode(id: string, sources: string[], options: { signal?: AbortSignal; assertCurrent: () => void; userText?: string; paidEdit?: PaidImageEditOptions; enhanceNative?: () => Promise<import('./derivedHybrid').AgentHybridNativeOutput> }): Promise<void> {
  const state = useBoard.getState(), node = state.nodes.find(n => n.id === id), kind = node?.type ?? '', c = getAgentDerivedCapability(kind);
  if (!node || !c || sources.length !== 1) throw Error('请连接唯一的源图片或视频');
  const data = node.data as Record<string, unknown>, input = parameters(kind, data), { signal, assertCurrent } = options;
  c.validate(input);
  const update = (patch: Record<string, unknown>) => { assertCurrent(); useBoard.getState().updateData(id, patch, { result: true }); };
  update({ status: 'running', error: undefined, progress: '准备处理…', productionReady: false, result: undefined, results: [], resultUrl: undefined, derivedAssetIds: undefined, imageEditFacts: undefined, videoFacts: undefined, agentSummary: undefined });
  const progress = (message: string) => update({ progress: message });
  try {
    let result: ImageEditExecutionResult;
    if (kind === 'videoEnhance') result = await (await import('./derivedVideo')).runAgentVideoEnhance(sources[0], input, signal, progress, assertCurrent);
    else if (['outpaint', 'inpaint', 'textEdit'].includes(String(input.operation))) result = await (await import('./derivedPaidImageEdit')).runAgentPaidImageEdit(sources[0], input, signal, progress, assertCurrent, options.paidEdit);
    else if (input.operation === 'caption') result = await (await import('./derivedImageCaption')).runAgentImageCaption(sources[0], input, signal, progress, assertCurrent);
    else if (input.operation === 'cutout') result = await (await import('./derivedCutout')).runAgentCutout(sources[0], input, signal, progress, assertCurrent);
    else if (input.operation === 'hybrid') {
      if (data.engine !== 'hybrid') throw Object.assign(Error('处理方式已变化，请重新规划分区放大；未调用其他处理方式'), { agentDerivedBlocked: true });
      if (!options.enhanceNative) throw Error('本地分区放大执行入口不可用');
      result = await (await import('./derivedHybrid')).runAgentHybrid(sources[0], input, signal, progress, assertCurrent, { userText: options.userText ?? '', native: options.enhanceNative });
    } else result = await (await import('./derivedImageGeometry')).runAgentImageGeometry(sources[0], input, signal, progress, assertCurrent);
    assertCurrent(); if (!result.outputs.length || result.outputs.length > c.maxOutputs) throw Error('处理结果数量无效，保留已有文件待检查');
    const stable: string[] = [], paths: string[] = [], derivedAssetIds: string[] = [];
    for (const [index, output] of result.outputs.entries()) {
      assertCurrent();
      const asset = await useAssets.getState().collect({ src: output.src, kind: c.outputKind, nodeId: id, boardId: state.activeId, name: c.assetName + (result.outputs.length > 1 ? ' ' + (index + 1) : ''), model: 'Agent · ' + (input.operation ?? kind) }, { assertCurrent });
      assertCurrent(); if (!asset) throw Error('处理完成但保存结果失败，请检查存储空间');
      derivedAssetIds.push(asset.id); paths.push(asset.path); stable.push(isTauri ? assetUrl(asset.path) : output.src);
    }
    const first = result.outputs[0], outputData = { ...data, status: 'done', derivedAssetIds, result: stable[0], results: stable, ...(c.outputKind === 'video' ? { resultUrl: stable[0] } : {}), resultW: first.w, resultH: first.h, imageEditFacts: result.facts, agentSummary: result.report, report: result.report, reportDetail: result.reportDetail ?? result.report, productionReady: true };
    let facts: Record<string, unknown> = {}, checks: AgentQualityCheck[] = [];
    try {
      facts = await readAgentNewDerivedFacts(kind, sources[0], paths.map((src, i) => ({ src: isTauri ? assetUrl(src) : stable[i], w: result.outputs[i].w, h: result.outputs[i].h })), outputData, signal);
      assertCurrent();
      checks = result.outputs.flatMap((out, outputIndex) => c.outputChecks(outputData, { width: out.w, height: out.h, outputIndex, ...facts }));
    } catch (e) { signal?.throwIfAborted(); checks = [{ rule: 'derived-inspection', passed: false, evidence: errMsg(e).slice(0, 1000) }]; }
    const passed = checks.length > 0 && checks.every(q => q.passed || q.severity === 'warning');
    const detail = [outputData.reportDetail, ...checks.filter(q => !q.passed).map(q => '需要检查：' + q.evidence)].join('\n');
    update({ ...outputData, productionReady: passed, qualityGate: passed ? 'passed' : 'warning', progress: undefined, progressPct: 100, resultDimensions: result.outputs.map(o => ({ w: o.w, h: o.h })), videoFacts: facts.videoFacts, reportDetail: detail, agentSummary: result.report + (passed ? '' : ' · 需要检查') });
  } catch (e) { update({ status: 'error', error: errMsg(e), progress: undefined }); throw e; }
}
