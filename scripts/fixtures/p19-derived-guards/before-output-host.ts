import type { AgentDerivedEvidence, AgentRuntimeRun, AgentRuntimeTask, AppNode, AssetItem } from '../types';
import type { AgentStepResult } from './scheduler';
import { getAgentDerivedCapability, agentDerivedCostClass, agentDerivedPaths } from './derivedCapabilities/index';
import { agentDerivedOutputChecks } from './derivedQuality';
import { imageDims } from '../imageInfo';
import { fetchBytes, assetToDataUrl } from '../services/assetFiles';

export async function reviewAgentDerivedOutput(input: { run: AgentRuntimeRun; task: AgentRuntimeTask; result: AgentStepResult; node: AppNode; assets: Array<AssetItem | undefined>; source: string; signature: string; outputFingerprint: string; verify: () => void; signal: AbortSignal; readFacts?: (kind: string, source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal) => Promise<Record<string, unknown>> }): Promise<AgentStepResult> {
  const { run, task, result, node, assets, verify, signal } = input;
  const capability = getAgentDerivedCapability(task.kind)!;
  const a = task.attempts[task.attempts.length - 1], versions: AgentDerivedEvidence['assets'] = [];
  const checks = [
    { rule: 'derived-registration', passed: assets.length === agentDerivedPaths(task.kind, node.data).length && assets.length > 0 && assets.length <= capability.maxOutputs && assets.every(a => !!a && a.kind === capability.outputKind), evidence: `本轮登记 ${assets.filter(Boolean).length} 项主派生产物；数量须与本轮输出一致且类型匹配` },
    { rule: 'derived-production', passed: node.data.productionReady === true, evidence: node.data.productionReady === true ? '原节点生产门禁通过' : `原节点${node.data.qualityGate === 'warning' ? '质量警告' : node.data.productionReady === false ? '生产门禁未通过' : '未回评'}：${String(node.data.qualityMessage ?? node.data.blockedReason ?? node.data.report ?? '保留结果待核对').slice(0, 500)}` },
  ];
  if (!a || !['submitted', 'unknown'].includes(a.status) || a.signature !== input.signature) throw Error('派生核验缺少同源本轮提交回执');
  let facts: Record<string, unknown> = {};
  if (input.readFacts) {
    try { facts = await input.readFacts(task.kind, input.source, assets.filter((a): a is AssetItem => !!a).map(a => ({ src: a.path, w: 0, h: 0 })), node.data, signal); verify(); }
    catch (e) { signal.throwIfAborted(); verify(); checks.push({ rule: 'derived-inspection', passed: false, evidence: String(e instanceof Error ? e.message : e).slice(0, 1000) }); }
  }
  for (const [outputIndex, asset] of assets.entries()) {
    if (!asset) continue;
    verify(); const { bytes } = await fetchBytes(asset.path); signal.throwIfAborted(); verify();
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('');
    const videoFacts = facts.videoFacts as { width?: number; height?: number } | undefined;
    const actual = capability.outputKind === 'video' ? videoFacts?.width && videoFacts.height ? { w: videoFacts.width, h: videoFacts.height } : null : await imageDims(await assetToDataUrl(asset.path, asset.mime)); verify();
    const source = task.kind === 'enhanceLocal' ? await imageDims(input.source) : null; verify();
    const svg = task.kind === 'vectorize' ? new TextDecoder().decode(bytes) : undefined;
    checks.push(...agentDerivedOutputChecks(task.kind, node.data, { width: actual?.w, height: actual?.h, sourceWidth: source?.w, sourceHeight: source?.h, svg, outputIndex, ...facts }));
    versions.push({ assetId: asset.id, kind: asset.kind, path: asset.path, sha256, width: actual?.w, height: actual?.h });
  }
  verify();
  const derived: AgentDerivedEvidence = { schemaVersion: 1, kind: task.kind as import('./derivedCapabilities/index').AgentDerivedKind, costClass: agentDerivedCostClass(task.kind, task.data)!, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: a.id, inputSignature: input.signature, outputFingerprint: input.outputFingerprint, sourceTaskIds: [...task.dependsOn], inputNodeIds: [...task.inputs], assets: versions, checks, engine: capability.evidenceEngine?.(node.data) ?? task.kind, ...(Object.keys(facts).length ? { facts } : {}), ...(capability.evidenceFields?.(node.data) ?? {}) };
  return { ...result, outputFingerprint: input.outputFingerprint, quality: [...(result.quality ?? []), ...checks], derived };
}
