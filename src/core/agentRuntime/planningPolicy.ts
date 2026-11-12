import type { AgentPlanningReceipt, AgentRuntimeRun } from '../types';

export type AgentPlanningInterruption = { kind: 'timeout' | 'network'; message: string };

/** 会员/云端实测可超过三分钟；本地仍保留原来的三分钟总闸。 */
export function agentPlanningTimeoutMs(protocol: string, remainingMs: number): number {
  return Math.min(['ollama', 'llamacpp'].includes(protocol) ? 180000 : 360000, remainingMs);
}
export function agentPlanningTimeoutError(timeoutMs: number, protocol: string): Error {
  const duration = timeoutMs % 60000 === 0 ? `${timeoutMs / 60000} 分钟` : `${Math.ceil(timeoutMs / 1000)} 秒`;
  const message = `规划超时：超过 ${duration}没有返回，已停止。${['ollama', 'llamacpp'].includes(protocol) ? '本地模型加载或处理较慢时可能发生' : '会员或云端通道较忙时可能发生'}，可以点「重新规划」再试。`;
  return Object.assign(Error(message), { agentPlanningInterruption: { kind: 'timeout', message } });
}
export function agentPlanningInterruption(error: unknown): AgentPlanningInterruption | undefined {
  const value = (error as { agentPlanningInterruption?: AgentPlanningInterruption } | undefined)?.agentPlanningInterruption;
  return value && ['timeout', 'network'].includes(value.kind) && typeof value.message === 'string' ? value : undefined;
}
/** 仅在规划传输边界使用；主动停止和普通校验错误不变成网络重试。 */
export function agentPlanningRequestError(error: unknown, signal: AbortSignal): unknown {
  if (signal.aborted) return agentPlanningInterruption(signal.reason) ? signal.reason : error;
  if (!/Failed to fetch|fetch failed|NetworkError|network (?:error|request failed)|ERR_(?:NETWORK|CONNECTION|INTERNET)|ECONN(?:RESET|REFUSED)|ENOTFOUND|ETIMEDOUT|socket (?:hang up|closed)|stream disconnected before completion|connection (?:closed|reset)|网络.*(?:中断|断开|失败)|连接.*(?:中断|断开|重置)|请求超时|timed?\s*out/i.test(String(error))) return error;
  const message = '规划时网络连接中断，已停止。请检查连接后点「重新规划」再试。';
  return Object.assign(Error(message), { cause: error, agentPlanningInterruption: { kind: 'network', message } });
}
export function agentPlanningConversationMessage(error: unknown, fallback: string): string {
  return agentPlanningInterruption(error)?.message ?? fallback;
}
export function agentPlanningReceiptInterrupted(receipt: AgentPlanningReceipt): boolean {
  return receipt.status === 'unknown' && receipt.responseText === undefined && !!receipt.interruption;
}
/** 只有真人发起的新规划意图可放弃旧规划文本，旧调用和原始记录仍保留。 */
export function agentPlanningReceiptHasPendingResult(run: AgentRuntimeRun, receipt: AgentPlanningReceipt): boolean {
  return ['intent', 'received', 'unknown'].includes(receipt.status) && !(agentPlanningReceiptInterrupted(receipt)
    && run.planningReceipts?.some(next => next.retryOf === receipt.id && next.revision > receipt.revision && next.model === receipt.model && next.protocol === receipt.protocol));
}
/** 仅初次计划还未产出任务/落图时开放；任何执行、审核、写入待核对均沿原流程。 */
export function agentPlanningRetrySource(run: AgentRuntimeRun): AgentPlanningReceipt | undefined {
  const receipt = run.planningReceipts?.slice(-1)[0], g = run.goalSupervisor;
  if (!receipt || !agentPlanningReceiptInterrupted(receipt) || receipt.revision !== run.revision || !['paused', 'failed'].includes(run.status)
    || run.applied || run.applying || run.activeSince || run.tasks.length || run.questions.some(q => !q.answer)
    || g && (g.round > 0 || g.receipts.length || g.toolReceipts?.length || g.pauseReason === 'user' || g.pauseReason === 'canceled')
    || run.goalLifecycle && (run.goalLifecycle.reviews.length || run.goalLifecycle.recoveryReceipts.length)
    || run.planningReceipts?.some(r => r.id !== receipt.id && agentPlanningReceiptHasPendingResult(run, r))) return undefined;
  return receipt;
}
export function agentPlanningRetryBudgetReason(run: AgentRuntimeRun): string {
  if ((run.planningCalls ?? 0) >= Math.min(3, run.limits.maxCalls)) return '本任务的规划调用次数已用完，请新建任务。';
  if ((run.elapsedMs ?? 0) >= run.limits.timeoutMs) return '本任务已达到时间上限，请新建任务。';
  return '';
}
