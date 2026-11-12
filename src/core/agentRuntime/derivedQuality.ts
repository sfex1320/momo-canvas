import type { AgentDerivedEvidence, AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask } from '../types';
import type { AgentValidationMode } from './validationMode';
import { getAgentDerivedCapability, agentDerivedCostClass, isAgentPaidImageTask, type AgentDerivedOutputFacts } from './derivedCapabilities/index';
import { agentFingerprint as fp } from './fingerprint';
import { AGENT_DERIVED_OUTPUT_KEYS, isAgentDerivedKind } from './derivedTask';

export const agentDerivedNodeOutputFingerprint = (data: Record<string, unknown>) => fp(Object.fromEntries(Object.entries(data).filter(([key]) => ['text', 'result', 'results', 'resultUrl', 'resultUrls', 'videoResults', 'textOut', 'picked', ...AGENT_DERIVED_OUTPUT_KEYS].includes(key))));

export type { AgentDerivedOutputFacts } from './derivedCapabilities/index';
export function agentDerivedOutputChecks(kind: string, data: Record<string, unknown>, actual: AgentDerivedOutputFacts): AgentQualityCheck[] {
  return getAgentDerivedCapability(kind)?.outputChecks(data, actual) ?? [{ rule: 'derived-kind', passed: false, evidence: '派生能力尚未登记' }];
}

/** attempt 是原调度器的执行回执，免费派生步骤不伪造总控 tool 调用。 */
export function agentDerivedEvidenceCurrent(run: AgentRuntimeRun, task: AgentRuntimeTask, mode: AgentValidationMode = 'current'): AgentDerivedEvidence | undefined {
  const a = task.attempts[task.attempts.length - 1], d = a?.derived, c = getAgentDerivedCapability(task.kind);
  if (!c || !isAgentDerivedKind(task.kind) || !a || a.status !== 'done' || !d || d.schemaVersion !== 1 || d.runId !== run.id || d.boardId !== run.boardId || d.taskId !== task.id || d.nodeId !== task.nodeId || d.attemptId !== a.id || d.kind !== task.kind || d.costClass !== agentDerivedCostClass(task.kind, task.data ?? {})
    || mode === 'current' && !c.engines.includes(d.engine)
    || !a.signature || d.inputSignature !== a.signature || d.inputSignature !== task.inputSignature || !a.outputFingerprint || d.outputFingerprint !== a.outputFingerprint || d.outputFingerprint !== task.outputFingerprint
    || fp(d.sourceTaskIds) !== fp(task.dependsOn) || fp(d.inputNodeIds) !== fp(task.inputs) || !d.checks.length || d.checks.some(q => !q.passed && q.severity !== 'warning')
    || task.dependsOn.some(id => run.tasks.find(t => t.id === id)?.status !== 'succeeded')
    || !(c.requiredChecksFor?.(task.data ?? {}, mode) ?? c.requiredChecks).every(rule => d.checks.some(q => q.rule === rule && q.passed))
    || !d.assets.length || d.assets.some(s => !/^[a-f0-9]{64}$/.test(s.sha256) || (c.outputKind === 'audio' ? s.width !== undefined || s.height !== undefined : !(Number(s.width) > 0 && Number(s.height) > 0)) || s.kind !== c.outputKind || !task.outputAssetIds.includes(s.assetId) || !a.assetIds?.includes(s.assetId)) || new Set(d.assets.map(s => s.assetId)).size !== d.assets.length) return;
  if (isAgentPaidImageTask(task.kind, task.data)) {
    const paid = d.facts?.paidRequest as { protocol?: string; requestIds?: string[]; originalAssetIds?: string[]; regionRequestId?: string } | undefined;
    if (!d.checks.some(q => q.rule === 'derived-paid-request' && q.passed) || !paid?.originalAssetIds?.length || paid.originalAssetIds.length !== 1) return;
    if (paid.protocol !== 'codex' && (!a.imageRequests || a.imageRequests.length !== 1 || a.imageRequests[0].status !== 'done' || fp(paid.requestIds) !== fp(a.imageRequests.map(r => r.id)) || fp(paid.originalAssetIds) !== fp(a.imageRequests.flatMap(r => r.assetIds ?? [])))) return;
    if (task.data.keyword && (!a.regionRequest || a.regionRequest.status !== 'done' || paid.regionRequestId !== a.regionRequest.id || a.regionRequest.modelId !== task.data.regionModelId)) return;
  }
  return d;
}

/** 只验证持久回执格式与原attempt身份；历史失败检查保留，不把格式合法当作质量通过。 */
export function validateAgentDerivedRecords(runs: readonly AgentRuntimeRun[], mode: AgentValidationMode = 'current'): void {
  const ids = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 32 && v.every(x => typeof x === 'string' && !!x && x.length <= 256) && new Set(v).size === v.length;
  for (const run of runs) for (const task of run.tasks) for (const a of task.attempts) {
    const d = a.derived; if (d === undefined) continue; const c = getAgentDerivedCapability(task.kind);
    if (!c || !d || !isAgentDerivedKind(task.kind) || d.schemaVersion !== 1 || d.kind !== task.kind || d.costClass !== agentDerivedCostClass(task.kind, task.data ?? {}) || d.runId !== run.id || d.boardId !== run.boardId || d.taskId !== task.id || d.nodeId !== task.nodeId || d.attemptId !== a.id || d.inputSignature !== a.signature || !d.outputFingerprint || d.outputFingerprint !== a.outputFingerprint
      || !ids(d.sourceTaskIds) || !ids(d.inputNodeIds) || !(mode === 'historical' && ['enhanceLocal', 'vectorize'].includes(task.kind) ? ['local', 'vector', 'seedvr', 'vectorize', ...c.engines] : c.engines).includes(d.engine)
      || !Array.isArray(d.checks) || !d.checks.length || d.checks.length > (c.maxChecks ?? 16) || d.checks.some(q => !q || typeof q.rule !== 'string' || !q.rule || q.rule.length > 128 || typeof q.passed !== 'boolean' || typeof q.evidence !== 'string' || q.evidence.length > 1200 || /data:[^;]+;base64,/i.test(q.evidence) || q.severity !== undefined && !['error', 'warning'].includes(q.severity))
      // 解码失败时尺寸缺失是负面证据；当前交付仍要求实际正尺寸和全部必需检查通过。
      || !Array.isArray(d.assets) || d.assets.length > (c.maxEvidenceAssets ?? c.maxOutputs) || new Set(d.assets.map(s => s.assetId)).size !== d.assets.length || d.assets.some(s => typeof s.assetId !== 'string' || !s.assetId || typeof s.path !== 'string' || !s.path || s.path.length > 4096 || /^data:/i.test(s.path) || s.kind !== c.outputKind || !/^[a-f0-9]{64}$/.test(s.sha256) || s.width !== undefined && (!Number.isSafeInteger(s.width) || s.width <= 0) || s.height !== undefined && (!Number.isSafeInteger(s.height) || s.height <= 0))) throw Error('派生执行回执格式或原任务/attempt来源无效，保留记录并停止写入');
  }
}
export const captureAgentDerivedHistory = (runs: readonly AgentRuntimeRun[]) => runs.flatMap(r => r.tasks.flatMap(t => t.attempts.flatMap(a => a.derived ? [{ runId: r.id, taskId: t.id, attemptId: a.id, evidence: structuredClone(a.derived) }] : [])));
export function assertAgentDerivedHistory(history: ReturnType<typeof captureAgentDerivedHistory>, runs: readonly AgentRuntimeRun[]): void {
  for (const old of history) { const run = runs.find(r => r.id === old.runId); if (!run) continue;
    const d = run.tasks.find(t => t.id === old.taskId)?.attempts.find(a => a.id === old.attemptId)?.derived;
    if (fp(d) !== fp(old.evidence)) throw Error('既有派生执行回执不得删除或改写');
  }
}
