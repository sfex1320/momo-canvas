import {agentPlanningReceiptHasPendingResult} from './planningPolicy';
import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import type { AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt } from '../types';
import { agentGoalReceiptHasPendingResult, agentGoalToolReceiptHasPendingResult } from './goalPreflight';
import { agentContentReviewHasPendingResult } from './knownInvalidContentReview';
import { isAgentTaskDisposed } from './taskDisposition';

/** 只在新总控主动创建的目标上保存；不能给历史run推断或补造授权。 */
export type GoalRecoveryAuthorization = {
  schemaVersion: 1; source: 'goal-supervisor'; runId: string; boardId: string; revision: number; goal: string;
  autoResume: boolean; pauseReason: 'app-restart' | 'none' | 'user'; canceled?: boolean; expiresAt?: number;
};
export type GoalRecoveryState = {
  run: AgentRuntimeRun; authorization?: GoalRecoveryAuthorization;
  budget: { remainingCalls: number; remainingCost: number };
};
export type GoalRecoveryAssessment = { allowed: boolean; reason: string; unresolved: Array<{ taskId: string; attemptId: string }> };
export type GoalOriginalQuery = { runId: string; boardId: string; revision: number; taskId: string; attemptId: string; attemptSignature: string; originalReference: string };
export type GoalOriginalResult = GoalOriginalQuery & { state: 'pending' | 'succeeded' | 'failed' | 'unverified'; evidence: string };
export type GoalRecoveryResult = { status: 'blocked' | 'waiting' | 'resumed' | 'complete' | 'supervise'; reason: string; runId: string; resumedTaskIds: string[]; reconciledAttemptIds: string[] };
export type GoalRecoveryReceipt = {
  schemaVersion: 1; key: string; runId: string; boardId: string; revision: number; sourceSignature: string;
  phase: 'checking' | 'reconciled' | 'resuming' | 'finished'; at: number; result?: GoalRecoveryResult;
};
export type GoalRecoveryPorts = {
  readState: (runId: string) => Promise<GoalRecoveryState>;
  /** 输入/模型/画布版本来源；恢复原结果不应改变此输入来源指纹。 */
  readCurrentSource: (runId: string) => Promise<string>;
  readReceipt: (key: string) => Promise<GoalRecoveryReceipt | undefined>;
  /** 写入原总控检查点，完成后才能进入下一外部副作用。 */
  writeReceipt: (receipt: GoalRecoveryReceipt) => Promise<void>;
  /** 只能查询原providerJob/原请求回执，不能提交新生成。 */
  queryOriginal: (query: GoalOriginalQuery, signal: AbortSignal) => Promise<GoalOriginalResult>;
  /** 接原 recoverAgentComfyTask/recoverAgentCodexTask 等已验证入口；只恢复同一次提交。 */
  reconcileOriginal: (query: GoalOriginalQuery, result: GoalOriginalResult, signal: AbortSignal) => Promise<void>;
  /** 只恢复这里列出的从未提交步骤，保留原Runtime预算和提交前账本。 */
  resumeUnsubmitted: (runId: string, taskIds: string[], signal: AbortSignal) => Promise<void>;
};

const unresolvedAttempt = (run:AgentRuntimeRun,t:AgentRuntimeTask,a: AgentTaskAttempt) => ['intent', 'submitted', 'unknown'].includes(a.status)
  || !!a.imageRequests?.some(r => ['submitted', 'receiving', 'received', 'unknown'].includes(r.status))
  || !!a.contentReviews?.some(r => agentContentReviewHasPendingResult(run,t.id,a.id,r));
const activeTasks=(run:AgentRuntimeRun)=>run.tasks.filter(t=>!isAgentTaskDisposed(run,t.id));

export function assessGoalRecovery(state: GoalRecoveryState): GoalRecoveryAssessment {
  const { run, authorization: a, budget } = state;
  const unresolved = activeTasks(run).flatMap(t => t.attempts.filter(a=>unresolvedAttempt(run,t,a)).map(v => ({ taskId: t.id, attemptId: v.id })));
  const no = (reason: string): GoalRecoveryAssessment => ({ allowed: false, reason, unresolved });
  if (!a || a.schemaVersion !== 1 || a.source !== 'goal-supervisor' || a.runId !== run.id || a.boardId !== run.boardId || a.revision !== run.revision || a.goal !== run.goal) return no('缺少新总控对原目标/原run版本的显式恢复授权，历史run不自动续做');
  if (!a.autoResume || a.pauseReason === 'user' || a.canceled || run.status === 'canceled') return no('用户暂停、取消或关闭自动恢复');
  if (a.expiresAt !== undefined && (!Number.isFinite(a.expiresAt) || a.expiresAt <= Date.now())) return no('本轮恢复授权已失效');
  if (run.mode !== 'autonomous' || !run.applied || ['planning', 'waiting_approval'].includes(run.status)) return no('原任务尚未批准或尚未落图');
  if (run.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(run, r))
    || run.goalSupervisor?.receipts.some(r => agentGoalReceiptHasPendingResult(run, r))
    || run.goalSupervisor?.toolReceipts?.some(r => agentGoalToolReceiptHasPendingResult(run, r))
    || run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending)) return no('原规划、总控、工具或质检回执尚未核对完成，禁止自动交接或重投');
  if (!Number.isFinite(budget.remainingCalls) || budget.remainingCalls <= 0 || !Number.isFinite(budget.remainingCost) || budget.remainingCost < 0
    || (run.elapsedMs ?? 0) >= run.limits.timeoutMs) return no('剩余调用、费用或时间预算不足');
  return { allowed: true, reason: '允许先核对原回执，再恢复从未提交步骤', unresolved };
}

function originalReference(a: AgentTaskAttempt): string | undefined {
  if (a.providerJob?.id && a.providerJob.host) return JSON.stringify({ providerJob: a.providerJob });
  if (a.codexOriginalReceipt) return JSON.stringify({ codexOriginalReceipt: a.codexOriginalReceipt });
  if (a.imageRequests?.length && a.imageRequests.every(r => r.id && r.requestSha256)) return JSON.stringify({ imageRequests: a.imageRequests });
  // 正文审核未知也只能按原审核回执核对；不能把正文当作未提交重新生成。
  if (a.contentReviews?.some(r => r.status === 'submitted' || r.status === 'unknown')) return JSON.stringify({ contentReviews: a.contentReviews });
  return undefined;
}
const running = new Map<string, { promise: Promise<GoalRecoveryResult>; controller: AbortController }>();
export function cancelGoalRecovery(runId: string): void { running.get(runId)?.controller.abort(Error('目标恢复已取消')); }

/** 单实例协调层，持久回执的 resuming 意图保护应用二次中断；从不重投未知请求。 */
export function recoverGoalRun(input: { runId: string; signal?: AbortSignal }, ports: GoalRecoveryPorts): Promise<GoalRecoveryResult> {
  input.signal?.throwIfAborted();
  const active = running.get(input.runId);
  if (active) return active.promise;
  const controller = new AbortController(), abort = () => controller.abort(input.signal?.reason);
  input.signal?.addEventListener('abort', abort, { once: true });
  const promise = executeRecovery(input.runId, controller.signal, ports).finally(() => { input.signal?.removeEventListener('abort', abort); if (running.get(input.runId)?.controller === controller) running.delete(input.runId); });
  running.set(input.runId, { promise, controller });
  return promise;
}

async function executeRecovery(runId: string, signal: AbortSignal, ports: GoalRecoveryPorts): Promise<GoalRecoveryResult> {
  signal.throwIfAborted();
  let state = await ports.readState(runId), assessment = assessGoalRecovery(state);
  const result = (status: GoalRecoveryResult['status'], reason: string, resumedTaskIds: string[] = [], reconciledAttemptIds: string[] = []): GoalRecoveryResult => ({ status, reason, runId, resumedTaskIds, reconciledAttemptIds });
  if (state.run.id !== runId || !assessment.allowed) return result('blocked', assessment.reason);
  const source = await ports.readCurrentSource(runId), { revision, boardId } = state.run;
  signal.throwIfAborted();
  if (!source) return result('blocked', '恢复缺少当前来源指纹');
  const key = JSON.stringify(['goal-recovery', runId, boardId, revision, source]);
  const current = async (): Promise<boolean> => {
    signal.throwIfAborted(); state = await ports.readState(runId); assessment = assessGoalRecovery(state);
    if (state.run.id !== runId || state.run.boardId !== boardId || state.run.revision !== revision || !assessment.allowed) return false;
    const same = await ports.readCurrentSource(runId) === source; signal.throwIfAborted(); return same;
  };
  const previous = await ports.readReceipt(key);
  if (previous) {
    if (previous.schemaVersion !== 1 || previous.key !== key || previous.runId !== runId || previous.boardId !== boardId || previous.revision !== revision || previous.sourceSignature !== source) return result('blocked', '恢复回执归属不一致');
    if (previous.phase === 'finished' && previous.result) return await current() ? previous.result : result('blocked', '读取完成回执期间来源或恢复授权已变化');
    if (previous.phase === 'resuming') return result('waiting', '原恢复已保存执行意图，结果未核对；禁止再次恢复或提交');
  }
  const save = async (phase: GoalRecoveryReceipt['phase'], value?: GoalRecoveryResult) => {
    signal.throwIfAborted();
    await ports.writeReceipt({ schemaVersion: 1, key, runId, boardId, revision, sourceSignature: source, phase, at: Date.now(), ...(value ? { result: value } : {}) });
    signal.throwIfAborted();
  };
  if (!await current()) return result('blocked', '来源或恢复授权已变化');
  await save('checking');
  const reconciled: string[] = [];
  for (const owned of assessment.unresolved) {
    if (!await current()) return result('blocked', '核对前来源或恢复授权已变化', [], reconciled);
    const task = state.run.tasks.find(t => t.id === owned.taskId), attempt = task?.attempts.find(a => a.id === owned.attemptId);
    if (!task || !attempt || isAgentTaskDisposed(state.run,task.id) || !unresolvedAttempt(state.run,task,attempt)) continue;
    const reference = originalReference(attempt);
    if (!reference) return result('waiting', '原提交缺少可查询job或回执，保持未知且禁止重投', [], reconciled);
    const query: GoalOriginalQuery = { runId, boardId, revision, taskId: task.id, attemptId: attempt.id, attemptSignature: attempt.signature, originalReference: reference };
    let response: GoalOriginalResult;
    try { response = await ports.queryOriginal(query, signal); }
    catch (e) { signal.throwIfAborted(); return result('waiting', `原任务核对失败，未提交新请求：${String(e).slice(0, 500)}`, [], reconciled); }
    signal.throwIfAborted();
    if (!await current()) return result('blocked', '核对后来源或恢复授权已变化', [], reconciled);
    if (response.runId !== query.runId || response.boardId !== query.boardId || response.revision !== query.revision || response.taskId !== query.taskId || response.attemptId !== query.attemptId || response.attemptSignature !== query.attemptSignature || response.originalReference !== query.originalReference || !response.evidence?.trim()) return result('waiting', '核对回执不属于原提交，禁止采用或重投', [], reconciled);
    if (response.state === 'pending' || response.state === 'unverified' || !['succeeded', 'failed'].includes(response.state)) return result('waiting', '原任务仍在途或结果未核实，不重投生成', [], reconciled);
    const latest = state.run.tasks.find(t => t.id === task.id)?.attempts.find(a => a.id === attempt.id);
    if (!latest || latest.signature !== query.attemptSignature || originalReference(latest) !== reference) return result('blocked', '核对期间原尝试或回执来源已变化', [], reconciled);
    await ports.reconcileOriginal(query, response, signal); signal.throwIfAborted(); reconciled.push(attempt.id);
    if (!await current()) return result('blocked', '恢复原结果后来源或授权已变化', [], reconciled);
    if (response.state === 'failed' && assessment.unresolved.length) return result('waiting', '原任务已确认失败，但原尝试仍待核对，不改成新一次生成', [], reconciled);
  }
  await save('reconciled');
  if (!await current()) return result('blocked', '继续执行前来源或恢复授权已变化', [], reconciled);
  if (assessment.unresolved.length) return result('waiting', '仍有原提交或审核回执待核对，不恢复后续步骤', [], reconciled);
  // 已知失败/待审仅交回原总控有限判断，不在恢复层重跑DAG或改写质量结论。
  if (activeTasks(state.run).some(t => ['failed', 'needs_review'].includes(t.status))
    && activeTasks(state.run).every(t => ['succeeded', 'failed', 'needs_review', 'pending', 'ready', 'blocked'].includes(t.status) && t.attempts.every(a => ['done', 'failed', 'canceled'].includes(a.status)))) {
    const value = result('supervise', '原提交与审核均已核对，已知失败或待审交回同一目标总控有限判断', [], reconciled);
    await save('finished', value);
    return await current() ? value : result('blocked', '核对终态保存期间来源或恢复授权已变化', [], reconciled);
  }
  const pending = activeTasks(state.run).filter(t => ['pending', 'ready'].includes(t.status) && t.attempts.length === 0).map(t => t.id);
  if (!pending.length) {
    const value = activeTasks(state.run).length && activeTasks(state.run).every(t => t.status === 'succeeded')
      ? result('complete', '执行步骤已核对完成；内容质量与交付仍须独立核对', [], reconciled)
      : result('waiting', '没有可安全恢复的未提交步骤；保留原任务状态', [], reconciled);
    if (value.status === 'complete') { await save('finished', value); if (!await current()) return result('blocked', '完成回执保存期间来源或恢复授权已变化', [], reconciled); }
    return value;
  }
  // 意图先持久化：若调用后应用中断，下一次仅等待核对，不重复调用原Runtime。
  await save('resuming');
  if (!await current()) return result('blocked', '恢复意图落盘后来源或授权变化，未调用执行器', [], reconciled);
  try { await ports.resumeUnsubmitted(runId, pending, signal); }
  catch (e) { signal.throwIfAborted(); return result('waiting', `恢复执行结果待核对，保留原意图且不重投：${String(e).slice(0, 500)}`, [], reconciled); }
  signal.throwIfAborted();
  const value = result('resumed', '仅恢复已授权且从未提交的原步骤', pending, reconciled);
  await save('finished', value);
  return value;
}
