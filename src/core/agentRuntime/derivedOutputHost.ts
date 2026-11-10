import type { AgentDerivedEvidence, AgentRuntimeRun, AgentRuntimeTask, AppNode, AssetItem } from '../types';
import type { AgentStepResult } from './scheduler';
import { agentDerivedOutputChecks } from './derivedQuality';
import { imageDims } from '../imageInfo';
import { fetchBytes, assetToDataUrl } from '../services/assetFiles';

export async function reviewAgentDerivedOutput(input: { run: AgentRuntimeRun; task: AgentRuntimeTask; result: AgentStepResult; node: AppNode; assets: Array<AssetItem | undefined>; source: string; signature: string; outputFingerprint: string; verify: () => void; signal: AbortSignal }): Promise<AgentStepResult> {
  const { run, task, result, node, assets, verify, signal } = input;
  const a = task.attempts[task.attempts.length - 1], versions: AgentDerivedEvidence['assets'] = [];
  const checks = [
    { rule: 'derived-registration', passed: assets.length === 1 && !!assets[0] && assets[0].kind === (task.kind === 'vectorize' ? 'vector' : 'image'), evidence: `本轮登记 ${assets.filter(Boolean).length} 项主派生产物；须为一项且类型匹配` },
    { rule: 'derived-production', passed: node.data.productionReady === true, evidence: node.data.productionReady === true ? '原节点生产门禁通过' : `原节点${node.data.qualityGate === 'warning' ? '质量警告' : node.data.productionReady === false ? '生产门禁未通过' : '未回评'}：${String(node.data.qualityMessage ?? node.data.blockedReason ?? node.data.report ?? '保留结果待核对').slice(0, 500)}` },
  ];
  if (!a || !['submitted', 'unknown'].includes(a.status) || a.signature !== input.signature) throw Error('派生核验缺少同源本轮提交回执');
  for (const asset of assets) {
    if (!asset) continue;
    verify(); const { bytes } = await fetchBytes(asset.path); signal.throwIfAborted(); verify();
    const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer)), b => b.toString(16).padStart(2, '0')).join('');
    const actual = await imageDims(await assetToDataUrl(asset.path, asset.mime)); verify();
    const source = task.kind === 'enhanceLocal' ? await imageDims(input.source) : null; verify();
    const svg = task.kind === 'vectorize' ? new TextDecoder().decode(bytes) : undefined;
    checks.push(...agentDerivedOutputChecks(task.kind, node.data, { width: actual?.w, height: actual?.h, sourceWidth: source?.w, sourceHeight: source?.h, svg }));
    versions.push({ assetId: asset.id, kind: asset.kind, path: asset.path, sha256, width: actual?.w, height: actual?.h });
  }
  verify();
  const derived: AgentDerivedEvidence = { schemaVersion: 1, kind: task.kind as 'enhanceLocal' | 'vectorize', costClass: 'free-local', runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: a.id, inputSignature: input.signature, outputFingerprint: input.outputFingerprint, sourceTaskIds: [...task.dependsOn], inputNodeIds: [...task.inputs], assets: versions, checks, engine: task.kind === 'enhanceLocal' ? String(node.data.engine ?? 'local') : 'vectorize', ...(task.kind === 'vectorize' ? { objects: Number(node.data.pathCount), qualityScore: Number(node.data.qualityScore) } : {}) };
  return { ...result, outputFingerprint: input.outputFingerprint, quality: [...(result.quality ?? []), ...checks], derived };
}
