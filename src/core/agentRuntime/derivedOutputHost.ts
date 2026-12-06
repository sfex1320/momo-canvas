import type { AgentDerivedEvidence, AgentRuntimeRun, AgentRuntimeTask, AppNode, AssetItem } from '../types';
import type { AgentStepResult } from './scheduler';
import { getAgentDerivedCapability, agentDerivedCostClass, agentDerivedPaths, isAgentPaidImageTask } from './derivedCapabilities/index';
import { agentDerivedOutputChecks } from './derivedQuality';
import { imageDims } from '../imageInfo';
import { fetchBytes, assetToDataUrl } from '../services/assetFiles';

export async function reviewAgentDerivedOutput(input: { run: AgentRuntimeRun; task: AgentRuntimeTask; result: AgentStepResult; node: AppNode; assets: Array<AssetItem | undefined>; source: string; sources?: string[]; signature: string; outputFingerprint: string; verify: () => void; signal: AbortSignal; paidProtocol?: string; paidOriginalAssets?: AssetItem[]; readFacts?: (kind: string, source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal) => Promise<Record<string, unknown>> }): Promise<AgentStepResult> {
  const { run, task, result, node, assets, verify, signal } = input;
  const capability = getAgentDerivedCapability(task.kind)!;
  const a = task.attempts[task.attempts.length - 1], versions: AgentDerivedEvidence['assets'] = [];
  const checks = [
    { rule: 'derived-registration', passed: assets.length === agentDerivedPaths(task.kind, node.data).length && assets.length > 0 && assets.length <= capability.maxOutputs && assets.every(a => !!a && a.kind === capability.outputKind), evidence: `本轮登记 ${assets.filter(Boolean).length} 项主派生产物；数量须与本轮输出一致且类型匹配` },
    { rule: 'derived-production', passed: node.data.productionReady === true, evidence: node.data.productionReady === true ? '原节点生产门禁通过' : `原节点${node.data.qualityGate === 'warning' ? '质量警告' : node.data.productionReady === false ? '生产门禁未通过' : '未回评'}：${String(node.data.qualityMessage ?? node.data.blockedReason ?? node.data.report ?? '保留结果待核对').slice(0, 500)}` },
  ];
  if (!a || !['submitted', 'unknown'].includes(a.status) || a.signature !== input.signature) throw Error('派生核验缺少同源本轮提交回执');
  const hash = async (src: string) => { verify(); const { bytes } = await fetchBytes(src); signal.throwIfAborted(); verify(); return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join(''); };
  // 新能力按实际文件检查前后核对字节，避免旧像素结论绑定到检查途中换过的同尺寸文件。
  const sources = input.sources ?? (input.source ? [input.source] : []);
  const before = input.readFacts ? await Promise.all([...sources.map(hash), ...assets.map(asset => asset ? hash(asset.path) : Promise.resolve(undefined))]) : undefined;
  let facts: Record<string, unknown> = {};
  if (isAgentPaidImageTask(task.kind, task.data)) {
    const raw = input.paidOriginalAssets ?? [], requests = a.imageRequests ?? [], originalIds = Array.isArray(node.data.paidOriginalAssetIds) ? node.data.paidOriginalAssetIds as string[] : [];
    const rawCurrent = raw.length === 1 && originalIds.length === 1 && raw[0].id === originalIds[0] && raw.every(v => v.kind === 'image' && v.boardId === run.boardId && v.nodeId === task.nodeId && v.agentRun?.runId === run.id && v.agentRun.taskId === task.id && v.agentRun.attemptId === a.id);
    const paidRequest = { protocol: input.paidProtocol, originalAssetIds: originalIds, requestIds: requests.map(r => r.id), regionRequestId: a.regionRequest?.id };
    const known = input.paidProtocol === 'codex' ? !requests.length && raw.every(v => !!v.codexOriginal?.requestSha256 && !!v.codexOriginal.sha256) : requests.length === 1 && requests[0].status === 'done' && requests[0].requestedImages === 1 && requests[0].outputCount === 1 && requests[0].assetIds?.length === 1 && requests[0].assetIds[0] === originalIds[0];
    const located = !task.data.keyword || a.regionRequest?.status === 'done' && a.regionRequest.modelId === task.data.regionModelId;
    checks.push({ rule: 'derived-paid-request', passed: rawCurrent && known && !!located, evidence: '本次所选绘画模型只提交一次；原始图片已保存、关键词定位调用已单独记录，最终编辑图另作交付' });
    facts.paidRequest = paidRequest;
  }
  if (input.readFacts) {
    try { facts = { ...facts, ...await input.readFacts(task.kind, input.source, assets.filter((a): a is AssetItem => !!a).map(a => ({ src: a.path, w: 0, h: 0 })), node.data, signal) }; verify(); }
    catch (e) { signal.throwIfAborted(); verify(); checks.push({ rule: 'derived-inspection', passed: false, evidence: String(e instanceof Error ? e.message : e).slice(0, 1000) }); }
  }
  for (const [outputIndex, asset] of assets.entries()) {
    if (!asset) continue;
    verify(); const { bytes } = await fetchBytes(asset.path); signal.throwIfAborted(); verify();
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('');
    if (before) checks.push({ rule: 'derived-inspection-bytes', passed: before[outputIndex + sources.length] === sha256, evidence: '实际输出文件在内容检查前后SHA-256一致；同尺寸换图仍须重新检查' });
    const videoFacts = facts.videoFacts as { width?: number; height?: number } | undefined;
    const actual = capability.outputKind === 'audio' ? null : capability.outputKind === 'video' ? videoFacts?.width && videoFacts.height ? { w: videoFacts.width, h: videoFacts.height } : null : await imageDims(await assetToDataUrl(asset.path, asset.mime)); verify();
    const source = task.kind === 'enhanceLocal' ? await imageDims(input.source) : null; verify();
    if (source) Object.assign(facts, { sourceWidth: source.w, sourceHeight: source.h });
    const svg = capability.outputKind === 'vector' ? new TextDecoder().decode(bytes) : undefined;
    checks.push(...agentDerivedOutputChecks(task.kind, node.data, { width: actual?.w, height: actual?.h, sourceWidth: source?.w, sourceHeight: source?.h, svg, outputIndex, ...facts }));
    versions.push({ assetId: asset.id, kind: asset.kind, path: asset.path, sha256, width: actual?.w, height: actual?.h });
  }
  if (before) {
    const current = await Promise.all(sources.map(hash));
    checks.push({ rule: 'derived-inspection-source', passed: sources.every((_, i) => before[i] === current[i]), evidence: sources.length ? '全部原素材在内容检查前后SHA-256一致，未将其他图片、视频或音频解释为本次来源' : '正文来源由当前任务完整输入签名在检查前后核对一致' });
  }
  verify();
  const derived: AgentDerivedEvidence = { schemaVersion: 1, kind: task.kind as import('./derivedCapabilities/index').AgentDerivedKind, costClass: agentDerivedCostClass(task.kind, task.data)!, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: a.id, inputSignature: input.signature, outputFingerprint: input.outputFingerprint, sourceTaskIds: [...task.dependsOn], inputNodeIds: [...task.inputs], assets: versions, checks, engine: capability.evidenceEngine?.(node.data) ?? task.kind, ...(Object.keys(facts).length ? { facts } : {}), ...(capability.evidenceFields?.(node.data) ?? {}) };
  return { ...result, outputFingerprint: input.outputFingerprint, quality: [...(result.quality ?? []), ...checks], derived };
}
