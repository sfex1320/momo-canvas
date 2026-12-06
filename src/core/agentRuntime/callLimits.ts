import type { AgentCallLimitEstimate, AgentCostLimitEstimate, AgentRuntimeRun, AgentRuntimeTask } from '../types';
import { agentCostWithImageRequests, agentCallsWithImageRequests } from './imageRequestLedger';
import { isAgentTaskDisposed } from './taskDisposition';
import { AGENT_MAX_CALLS, AGENT_MAX_COST, AGENT_CALL_LIMIT_ERROR } from './callLimitPolicy';
export { AGENT_MAX_CALLS, AGENT_MAX_COST, AGENT_MAX_RETRIES, AGENT_CALL_LIMIT_ERROR, AGENT_COST_LIMIT_ERROR } from './callLimitPolicy';

/** 调度与预估共用；requestCount 来自实际图片通道，正文审核另占一次。 */
export function agentStepCallCount(task: AgentRuntimeTask, inspection: { requestCount?: number; imageRequestCount?: number; region?: unknown } = {}): number {
  if (task.kind === 'prompt' || task.kind === 'note') return 0;
  if (task.contentReviewPending) return 1;
  return Math.max(1, inspection.requestCount ?? inspection.imageRequestCount ?? 1) + (inspection.region ? 1 : 0) + (task.kind === 'llmText' && task.textContract ? 1 : 0);
}
export const agentCallLimitPending = (run: AgentRuntimeRun) => run.callLimitState?.decision === 'pending' && !['canceled', 'succeeded'].includes(run.status);
export const agentCallLimitMessage = (message: string) => message.includes(AGENT_CALL_LIMIT_ERROR) || message === '达到原maxCalls上限，未调用总控模型';
export const agentCostLimitMessage = (message: string) => /已达到本任务费用上限|达到费用预算上限|准入后费用预算已耗尽|达到原maxCost预算上限/.test(message);
const canPause = (run: AgentRuntimeRun) => run.status !== 'canceled' && run.goalSupervisor?.phase !== 'completed' && !run.goalContinuationWindow && !run.taskDispositions?.length;

export function agentRemainingCallEstimate(run: AgentRuntimeRun, count: (task: AgentRuntimeTask) => number = task => agentStepCallCount(task), reviewCalls = 0): AgentCallLimitEstimate {
  const remaining = run.tasks.filter(t => !isAgentTaskDisposed(run, t.id) && !['succeeded', 'canceled'].includes(t.status));
  const remainingCalls = remaining.reduce((n, t) => n + count(t), 0) + reviewCalls;
  return { estimatedCalls: agentCallsWithImageRequests(run) + remainingCalls, remainingCalls, remainingSteps: remaining.length };
}
/** 费用口径只消费原模型检查的估价，未知费用不获得隐式授权。 */
export function agentRemainingCostEstimate(run: AgentRuntimeRun, inspect: (task: AgentRuntimeTask) => { estimatedCost: number | null; region?: { estimatedCost: number | null } }): AgentCostLimitEstimate {
  const remaining = run.tasks.filter(t => !isAgentTaskDisposed(run, t.id) && !['succeeded', 'canceled'].includes(t.status));
  const remainingCost = remaining.reduce((sum, task) => {
    const value = inspect(task), reviews = task.kind === 'llmText' && task.textContract && !task.contentReviewPending ? 2 : 1;
    return sum + (value.estimatedCost ?? 0) * reviews + (value.region?.estimatedCost ?? 0);
  }, 0);
  return { kind: 'cost', estimatedCost: agentCostWithImageRequests(run) + remainingCost, remainingCost, remainingSteps: remaining.length };
}
export function pauseAgentCallLimit(run: AgentRuntimeRun, reason: 'plan-estimate' | 'budget-exhausted', estimate = agentRemainingCallEstimate(run)): AgentRuntimeRun {
  if (!canPause(run) || agentCallLimitPending(run)) return run;
  if (reason === 'plan-estimate' && (run.callLimitState && run.callLimitState.kind !== 'cost' || estimate.estimatedCalls <= run.limits.maxCalls)) return run;
  return { ...run, status: 'paused', authorization: undefined, callLimitState: { ...estimate, maxCalls: run.limits.maxCalls, reason, decision: 'pending' } };
}
/** 兼容先前因零预算只留下问题的计划；不把普通问题或未知费用当作提额。 */
export const agentCostLimitQuestion = (text: string) => /(?:费用|预算|金额).*(?:上限|不足|不够|0\s*元|调高|提高|放宽)|(?:上限|预算)\s*(?:为|是|[:：])?\s*0/.test(text);
export function agentNeedsCostLimitConsent(run: AgentRuntimeRun): boolean {
  return !['canceled', 'succeeded', 'planning', 'running'].includes(run.status) && !run.applied && !run.tasks.length && run.questions.some(q => !q.answer && agentCostLimitQuestion(q.text));
}
export function pauseAgentCostLimit(run: AgentRuntimeRun, reason: 'plan-estimate' | 'budget-exhausted', estimate: AgentCostLimitEstimate): AgentRuntimeRun {
  if (!canPause(run) || agentCallLimitPending(run)) return run;
  if (reason === 'plan-estimate' && (run.callLimitState?.kind === 'cost' || estimate.estimatedCost !== null && estimate.estimatedCost <= run.limits.maxCost + 1e-8 || estimate.estimatedCost === null && !agentNeedsCostLimitConsent(run))) return run;
  return { ...run, status: !run.applied && run.questions.some(q => !q.answer) ? 'waiting_approval' : 'paused', authorization: undefined,
    callLimitState: { ...estimate, kind: 'cost', maxCost: run.limits.maxCost, reason, decision: 'pending' } };
}
export function agentCallLimitTarget(run: AgentRuntimeRun): number {
  const state = run.callLimitState;
  if (state?.kind === 'cost') return state.estimatedCost === null ? run.limits.maxCost : Math.min(AGENT_MAX_COST, Math.max(Math.round((run.limits.maxCost + 0.01) * 100) / 100, Math.ceil((state.estimatedCost - 1e-8) * 100) / 100));
  return Math.min(AGENT_MAX_CALLS, Math.max(run.limits.maxCalls + 1, state?.estimatedCalls ?? run.limits.maxCalls + 1));
}
/** 只改变当前卡片对应的上限；不动其他限制、版本、成果或输入。 */
export function decideAgentCallLimit(run: AgentRuntimeRun, raise: boolean, now = Date.now(), requestedCost?: number): AgentRuntimeRun {
  if (!agentCallLimitPending(run) || run.activeSince || run.applying || run.tasks.some(t => t.status === 'running') || run.goalContinuationWindow || run.taskDispositions?.length) throw Error('当前任务没有可处理的上限授权');
  const state = run.callLimitState!;
  if (!raise) {
    if (state.reason !== 'plan-estimate') throw Error('上限已用尽，请追加额度或结束任务');
    return { ...run, status: !run.applied && run.questions.some(q => !q.answer) ? 'waiting_approval' : 'ready', callLimitState: { ...state, decision: 'keep' } };
  }
  const cost = state.kind === 'cost', to = requestedCost ?? agentCallLimitTarget(run), from = cost ? run.limits.maxCost : run.limits.maxCalls;
  if (requestedCost !== undefined && !cost) throw Error('请求次数授权不能改费用');
  if (!Number.isFinite(to) || to <= from || to > (cost ? AGENT_MAX_COST : AGENT_MAX_CALLS)) throw Error(cost ? '费用上限只能提高，最高10000元' : '本任务已达到100次请求上限，请保留成果并结束任务');
  return { ...run, limits: { ...run.limits, [cost ? 'maxCost' : 'maxCalls']: to }, callLimitState: { ...state, decision: 'raised' },
    limitGrants: [...(run.limitGrants ?? []), { kind: cost ? 'cost' : 'calls', approvedAt: now, from, to, reason: state.reason }] };
}
export function agentCallLimitSourceLabel(run: AgentRuntimeRun, kind: 'calls' | 'cost' = 'calls'): string {
  const last = run.limitGrants?.filter(g => (g.kind ?? 'calls') === kind).slice(-1)[0];
  return last && last.reason !== 'user-words' ? '你在任务中放宽' : kind === 'calls' && (run.callLimitSource === 'user-words' || last?.reason === 'user-words') ? '按你的原话' : '按设置';
}
export function validateAgentCallLimitRecords(run: Pick<AgentRuntimeRun, 'limits' | 'limitGrants' | 'callLimitState' | 'callLimitSource'>): void {
  if (run.callLimitSource !== undefined && run.callLimitSource !== 'user-words') throw Error('请求次数来源无效');
  const grants = run.limitGrants ?? [];
  if (!Array.isArray(grants) || grants.length > AGENT_MAX_CALLS + AGENT_MAX_COST) throw Error('上限授权记录无效');
  const lastByKind = new Map<string, number>();
  for (const [index, g] of grants.entries()) {
    const kind = g.kind ?? 'calls', cost = kind === 'cost';
    if (!['calls', 'cost'].includes(kind) || !Number.isFinite(g.approvedAt) || g.approvedAt < 0 || !Number.isFinite(g.from) || !Number.isFinite(g.to)
      || !cost && (!Number.isSafeInteger(g.from) || !Number.isSafeInteger(g.to)) || g.from < (cost ? 0 : 1) || g.to <= g.from || g.to > (cost ? AGENT_MAX_COST : AGENT_MAX_CALLS)
      || !['user-words', 'plan-estimate', 'budget-exhausted'].includes(g.reason) || cost && g.reason === 'user-words'
      || index > 0 && (g.approvedAt < grants[index - 1].approvedAt || g.reason === 'user-words') || g.from < (lastByKind.get(kind) ?? 0)
      || g.to > run.limits[cost ? 'maxCost' : 'maxCalls']) throw Error('授权必须按类型逐次提高，且不超过本任务上限');
    lastByKind.set(kind, g.to);
  }
  const s = run.callLimitState;
  if (!s) return;
  const common = ['plan-estimate', 'budget-exhausted'].includes(s.reason) && ['pending', 'keep', 'raised'].includes(s.decision) && Number.isSafeInteger(s.remainingSteps) && s.remainingSteps >= 0;
  const costValid = s.kind === 'cost' && Number.isFinite(s.maxCost) && s.maxCost >= 0 && s.maxCost <= AGENT_MAX_COST && [s.estimatedCost, s.remainingCost].every(n => n === null || Number.isFinite(n) && n >= 0)
    && (s.estimatedCost === null && s.remainingCost === null || s.estimatedCost !== null && s.remainingCost !== null && s.estimatedCost >= s.remainingCost)
    && (s.decision !== 'pending' || s.maxCost === run.limits.maxCost);
  const callsValid = s.kind !== 'cost' && (s.kind === undefined || s.kind === 'calls') && [s.maxCalls, s.estimatedCalls, s.remainingCalls].every(n => Number.isSafeInteger(n) && n >= 0)
    && s.maxCalls >= 1 && s.maxCalls <= AGENT_MAX_CALLS && s.estimatedCalls >= s.remainingCalls && (s.decision !== 'pending' || s.maxCalls === run.limits.maxCalls);
  if (!common || !(costValid || callsValid)) throw Error('上限确认状态无效');
}
export function assertAgentCallLimitTransition(before: Pick<AgentRuntimeRun, 'limits' | 'limitGrants'>, after: AgentRuntimeRun): void {
  const old = before.limitGrants ?? [], next = after.limitGrants ?? [];
  if (next.length < old.length || old.some((g, i) => JSON.stringify(g) !== JSON.stringify(next[i]))) throw Error('既有上限授权不可删除或改写');
  if (next.length === old.length) {
    if (after.limits.maxCalls > before.limits.maxCalls && !after.taskDispositions?.length || after.limits.maxCost > before.limits.maxCost) throw Error('提高上限必须追加真人授权记录');
    return;
  }
  const g = next[old.length], key = g.kind === 'cost' ? 'maxCost' : 'maxCalls';
  const { [key]: _a, ...prior } = before.limits, { [key]: _b, ...current } = after.limits;
  if (next.length !== old.length + 1 || g.reason === 'user-words' || g.from !== before.limits[key] || g.to !== after.limits[key] || g.to <= g.from || JSON.stringify(prior) !== JSON.stringify(current)) throw Error('新增授权只能提高本任务对应上限，其他限制保持不变');
}
