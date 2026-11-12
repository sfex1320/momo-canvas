import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import { agentPlanningReceiptHasPendingResult } from './planningPolicy';
import {agentGoalContinuationBounds,agentGoalContinuationFailures} from './goalContinuationWindow';
import { agentContentReviewHasPendingResult } from './knownInvalidContentReview';
import { isAgentTaskDisposed } from './taskDisposition';
import type { AgentRuntimeRun } from '../types';
import { agentCallsWithImageRequests, agentCostWithImageRequests } from './imageRequestLedger';
import { agentGoalReceiptHasPendingResult, agentGoalRecoveryReceiptBlocksKnownResume, agentGoalToolReceiptHasPendingResult, isAgentGoalToolReceiptProvenNotDispatched } from './goalPreflight';
import { AGENT_GOAL_READ_OUTPUT_STOP } from './goalReadOutput';

export const AGENT_GOAL_INTERRUPTED_UNKNOWN_STOP_REASON = '应用中断，原总控结果未知；禁止自动重发';

/** 只依据原提交账本判断待决；accepted决定和已证实未提交的旧预检不表示外部动作在途。 */
export function agentGoalHasPendingReceipt(run: AgentRuntimeRun): boolean {
  const g = run.goalSupervisor;
  return !!(g?.receipts.some(r => agentGoalReceiptHasPendingResult(run, r)) || g?.toolReceipts?.some(r => agentGoalToolReceiptHasPendingResult(run, r))
    || run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending) || run.goalLifecycle?.recoveryReceipts.some(r => agentGoalRecoveryReceiptBlocksKnownResume(run, r))
    || run.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(run, r))
    || run.tasks.some(t => !isAgentTaskDisposed(run,t.id) && t.attempts.some(a => ['intent', 'submitted', 'unknown'].includes(a.status) || a.contentReviews?.some(r => agentContentReviewHasPendingResult(run, t.id, a.id, r)) || a.imageRequests?.some(r => !['done', 'failed'].includes(r.status)))));
}

/** 只判断真人显式继续的可用性；启动恢复和模型决定不能借此自行清除暂停。 */
export function agentKnownGoalResumeBlockReason(run: AgentRuntimeRun, scope: { boardId: string | null; conversationId: string }): string {
  const g = run.goalSupervisor;
  if(run.goalContinuationWindow&&(run.goalContinuationWindow.closed||run.goalContinuationWindow.startedAt||(agentGoalContinuationFailures(run)?.length??0)>=2))return '原有限续做窗口已启动或永久封口，不能再次resume刷新窗口';
  const knownDecisionInterrupted = g?.pauseReason === 'unknown' && g.stopReason === AGENT_GOAL_INTERRUPTED_UNKNOWN_STOP_REASON
    && g.receipts[g.receipts.length - 1]?.status === 'accepted' && !agentGoalHasPendingReceipt(run);
  const lastTool = g?.toolReceipts?.[g.toolReceipts.length - 1], lastStop = run.events.filter(e => e.type === 'goal-supervisor').slice(-1)[0];
  const knownReadOutputRejected = g?.pauseReason === 'unknown' && g.stopReason === AGENT_GOAL_READ_OUTPUT_STOP
    && !!lastTool && isAgentGoalToolReceiptProvenNotDispatched(run, lastTool)
    && !!g.toolPreflightReconciliations?.some(p => p.toolReceiptId === lastTool.id && p.stopEventId === lastStop?.id) && !agentGoalHasPendingReceipt(run);
  const knownValidationRejected=g?.pauseReason==='unknown'&&!!lastTool&&isAgentGoalToolReceiptProvenNotDispatched(run,lastTool)
    &&!!g.toolPreflightReconciliations?.some(p=>p.source==='capability-validate-preflight'&&p.toolReceiptId===lastTool.id&&p.stopEventId===lastStop?.id&&p.stopReason===g.stopReason)&&!agentGoalHasPendingReceipt(run);
  if (!g?.enabled || run.mode !== 'autonomous' || g.phase !== 'stopped' || !(['user', 'error', 'budget'].includes(g.pauseReason ?? '') || knownDecisionInterrupted || knownReadOutputRejected || knownValidationRejected) || run.status === 'canceled') return '该原目标不是可显式继续的已知停止状态';
  if (scope.boardId !== run.boardId || !run.conversationId || scope.conversationId !== run.conversationId) return '请在原目标的画布和对话中继续';
  if (!run.applied || run.applying || run.activeSince || ['planning', 'running'].includes(run.status) || run.tasks.some(t => t.status === 'running')) return '原目标未落图或仍有执行在途，不能复制继续工作';
  if (run.questions.some(q => !q.answer) || g.question && !g.question.answer) return '原目标仍有未回答的问题，请先回答';
  if (agentGoalHasPendingReceipt(run) || run.tasks.some(t => !isAgentTaskDisposed(run,t.id)&&t.contentReviewPending)) return '原目标存在未知或在途回执，先核对原结果，不能重新提交';
  if (!Number.isSafeInteger(run.limits.maxCalls) || run.limits.maxCalls < 1 || agentCallsWithImageRequests(run) >= agentGoalContinuationBounds(run).maxCalls) return '原目标调用预算已耗尽，不能通过继续重置';
  if (!Number.isFinite(run.limits.maxCost) || run.limits.maxCost < 0 || agentCostWithImageRequests(run) > run.limits.maxCost + 1e-8) return '原目标费用已超过预算，不能通过继续放宽';
  if (!Number.isFinite(run.limits.timeoutMs) || run.limits.timeoutMs <= 0 || (run.elapsedMs ?? 0) >= run.limits.timeoutMs) return '原目标总时限已耗尽，不能通过继续重置';
  if (!Number.isInteger(g.round) || !Number.isInteger(g.maxRounds) || g.round >= g.maxRounds) return '原目标总控轮数已耗尽，不能通过继续重置';
  return '';
}
