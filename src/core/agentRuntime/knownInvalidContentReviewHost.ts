import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import type { AgentKnownInvalidContentReviewProof, AgentRuntimeRun } from '../types';
import { getAgentRun, changeAgentRun, loadAgentRuns } from './store';
import { useBoard } from '../stores/boardStore';
import { useAgent } from '../stores/agentStore';
import { exactAgentModel } from './models';
import { agentRunModelsSignature } from './localExecutionScope';
import { agentTaskSignature, agentTaskOutputFingerprint, agentTaskNode } from './bridge';
import { collectUpstream } from '../runner';
import { agentFingerprint as fp } from './fingerprint';
import { agentGoalReceiptHasPendingResult, agentGoalToolReceiptHasPendingResult, agentGoalRecoveryReceiptBlocksKnownResume } from './goalPreflight';
import { agentTextReviewContext } from './textReviewContext';
import { agentContentReviewHasPendingResult, isSelectedKnownInvalidReview, readKnownInvalidContentReviewSource, validateKnownInvalidContentReviewProofs, type KnownInvalidReviewSelection } from './knownInvalidContentReview';

export type KnownInvalidContentReviewPorts = {
  load: () => Promise<void>; get: (id: string) => AgentRuntimeRun; change: typeof changeAgentRun;
  own: (id: string, selected: KnownInvalidReviewSelection, signal: AbortSignal, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  scope: (run: AgentRuntimeRun, selected: KnownInvalidReviewSelection) => { loaded: boolean; boardId: string | null; conversationId: string; modelsSignature: string; card: { id: string; model: string; protocol: string; baseUrl?: string } };
  inspect: (run: AgentRuntimeRun, selected: KnownInvalidReviewSelection) => { signature: string; output: string; body: string; parentSignature: string; parentOutput: string; parentBody: string; upstreamTexts: readonly string[] };
};
const defaults: KnownInvalidContentReviewPorts = {
  load: loadAgentRuns, get: getAgentRun, change: changeAgentRun,
  own: async (id, selected, signal, work) => { const runtime = await import('./runtime'); await runtime.withAgentKnownInvalidContentReviewOwnership(id, selected, signal, work); },
  scope: (run, selected) => ({ loaded: useBoard.getState().loaded, boardId: useBoard.getState().activeId, conversationId: useAgent.getState().conversationId, modelsSignature: agentRunModelsSignature(run), card: exactAgentModel('chat', readKnownInvalidContentReviewSource(run, selected).modelKey) }),
  inspect: (run, selected) => { const s = readKnownInvalidContentReviewSource(run, selected); return { signature: agentTaskSignature(run, s.task), output: agentTaskOutputFingerprint(run, s.task), body: String(agentTaskNode(run, s.task).data.result ?? ''), parentSignature: agentTaskSignature(run, s.parent), parentOutput: agentTaskOutputFingerprint(run, s.parent), parentBody: String(agentTaskNode(run, s.parent).data.result ?? ''), upstreamTexts: collectUpstream(s.task.nodeId).texts }; },
};
/** 真人显式零模型核对。不会改原unknown、调用/退款、恢复运行或新建审核窗口。 */
export async function reconcileAgentKnownInvalidContentReview(id: string, selected: KnownInvalidReviewSelection, signal = new AbortController().signal, ports = defaults): Promise<AgentKnownInvalidContentReviewProof> {
  signal.throwIfAborted(); await ports.load(); signal.throwIfAborted();
  const initial = structuredClone(ports.get(id)), original = fp(initial), selection = structuredClone(selected);
  const check = (s: AbortSignal, run = ports.get(id)) => {
    s.throwIfAborted(); if (fp(run) !== original) throw Error('核对期间原run/请求/预算/CAS变化');
    const source = readKnownInvalidContentReviewSource(run, selection), g = run.goalSupervisor, scope = ports.scope(run, selection);
    let local = false; try { const url = new URL(scope.card.baseUrl ?? ''); local = ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password; } catch { /* 缺本地来源不猜。 */ }
    if (!g?.enabled || g.phase !== 'stopped' || g.pauseReason === 'user' || g.pauseReason === 'canceled' || run.goalLifecycle?.pauseReason === 'user' || run.mode !== 'autonomous' || !run.applied || run.applying || run.activeSince || ['planning', 'running', 'waiting_approval', 'canceled', 'succeeded'].includes(run.status) || run.questions.some(q => !q.answer) || g.question && !g.question.answer) throw Error('仅原已停止且非用户暂停/取消/审批目标可核对');
    if (!scope.loaded || scope.boardId !== run.boardId || !run.conversationId || scope.conversationId !== run.conversationId || scope.modelsSignature !== g.modelsSignature || scope.card.protocol !== 'ollama' || !local || `${scope.card.id}::${scope.card.model}` !== source.modelKey) throw Error('必须在原画布/对话/冻结配置的本地Ollama模型中核对');
    validateKnownInvalidContentReviewProofs(run);
    const old = run.knownInvalidContentReviews?.find(p => p.reviewId === selection.reviewId);
    if (old) return { source, scope, old };
    if (source.task.attempts[source.task.attempts.length - 1]?.id !== source.attempt.id || source.attempt.contentReviews?.[source.attempt.contentReviews.length - 1]?.id !== source.review.id || source.task.status !== 'needs_review' || !source.task.contentReviewPending || source.task.inputSignature !== source.attempt.signature || source.task.outputFingerprint !== source.attempt.outputFingerprint || fp(source.task.textContract) !== fp(source.attempt.request!.contractSnapshot) || source.task.data.modelId !== source.modelKey || source.task.data.op !== source.scope.execution.op || source.task.data.customMode !== source.scope.execution.customMode || source.parent.attempts[source.parent.attempts.length - 1]?.id !== source.parentAttempt.id || source.parent.status !== 'succeeded' || source.parent.inputSignature !== source.parentAttempt.signature || source.parent.outputFingerprint !== source.parentAttempt.outputFingerprint) throw Error('原当前唯一待审候选或已通过上游发生变化');
    if (g.receipts.some(r => agentGoalReceiptHasPendingResult(run, r)) || g.toolReceipts?.some(r => agentGoalToolReceiptHasPendingResult(run, r)) || run.planningReceipts?.some(r => ['intent', 'received', 'unknown'].includes(r.status)) || run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending) || run.goalLifecycle?.recoveryReceipts.some(r => agentGoalRecoveryReceiptBlocksKnownResume(run, r)) || run.tasks.some(t => t.status === 'running' || t.id !== selection.taskId && t.contentReviewPending || t.attempts.some(a => ['submitted', 'unknown'].includes(a.status) || a.imageRequests?.some(r => !['done', 'failed'].includes(r.status)) || a.contentReviews?.some(r => agentContentReviewHasPendingResult(run, t.id, a.id, r) && !isSelectedKnownInvalidReview(run, t.id, a.id, r.id, selection))))) throw Error('还有其他未知/在途/待审，不能借本项核对放行');
    const live = ports.inspect(run, selection);
    if (live.signature !== source.attempt.signature || live.output !== source.attempt.outputFingerprint || live.body !== source.attempt.textOutput || live.parentSignature !== source.parentAttempt.signature || live.parentOutput !== source.parentAttempt.outputFingerprint || live.parentBody !== source.parentAttempt.textOutput) throw Error('当前真实节点/父源输入或原稿已变化');
    const frozenTask = { ...source.task, textContract: source.attempt.request!.contractSnapshot };
    agentTextReviewContext(run, frozenTask, source.attempt.id, live.body, live.signature, live.output, () => live.upstreamTexts);
    return { source, scope, old };
  };
  const before = check(signal); if (before.old) return structuredClone(before.old);
  let saved: AgentKnownInvalidContentReviewProof | undefined;
  await ports.own(id, selection, signal, async s => {
    check(s);
    await ports.change(id, run => {
      const { source, scope, old } = check(s, run); if (old) { saved = old; return run; }
      saved = { schemaVersion: 1, id: `known-invalid-${source.review.id}`, source: 'explicit-local-review-reconciliation', outcome: 'received-invalid-rejected', runId: run.id, boardId: run.boardId, conversationId: run.conversationId!, baseRevision: run.revision, checkedAt: Date.now(), taskId: source.task.id, nodeId: source.task.nodeId, attemptId: source.attempt.id, reviewId: source.review.id, originalGoalFingerprint: fp(run.goal), generationFingerprint: source.generationFingerprint, reviewFingerprint: source.reviewFingerprint, scopeFingerprint: source.scopeFingerprint, sourceFingerprint: source.sourceFingerprint, modelKey: source.modelKey, modelsSignature: scope.modelsSignature, protocol: 'ollama', local: true, estimatedCost: 0, rejectionCode: 'v1-duplicate-checks-missing-constraints' };
      return { ...run, knownInvalidContentReviews: [...(run.knownInvalidContentReviews ?? []), saved], tasks: run.tasks.map(t => t.id === selection.taskId ? { ...t, contentReviewPending: false, quality: [...t.quality, { rule: `known-invalid-content-review/${source.review.id}`, passed: false, evidence: '已收到的冻结v1负面JSON有重复检查ID且漏项；零模型核对为未通过，不证明provider结束、不退款、不重审或放行正文' }] } : t) };
    });
  });
  if (!saved) throw Error('原无效审核核对凭证未保存'); return structuredClone(saved);
}
