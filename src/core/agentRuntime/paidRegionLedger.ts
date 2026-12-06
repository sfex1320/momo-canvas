import type { AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt } from '../types';
import { AGENT_CALL_LIMIT_ERROR } from './callLimitPolicy';
import { agentCallsWithImageRequests, agentCostWithImageRequests } from './imageRequestLedger';

/** 关键词定位按独立一次对话计入原任务预算；只保存请求摘要，不保存图片、正文或凭据。 */
export type AgentPaidRegionRequest = {
  schemaVersion: 1; id: string; modelId: string; requestSha256: string;
  estimatedCost: number | null; startedAt: number; status: 'submitted' | 'done' | 'unknown'; finishedAt?: number;
};
type RegionAttempt = AgentTaskAttempt & { regionRequest?: AgentPaidRegionRequest };
const keys = new Set(['schemaVersion', 'id', 'modelId', 'requestSha256', 'estimatedCost', 'startedAt', 'status', 'finishedAt']);
const need = (value: unknown, message: string): void => { if (!value) throw Error('编辑区域定位：' + message); };
const identifier = (value: unknown, max = 256) => typeof value === 'string' && !!value.trim() && value.length <= max && !/[\u0000-\u001f]/u.test(value);
const time = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const canonical = (value: unknown): string => JSON.stringify(value, (_key, row) => row && typeof row === 'object' && !Array.isArray(row) ? Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))) : row);
const accepts = (task: AgentRuntimeTask) => task.kind === 'imageEdit' && ['inpaint', 'textEdit'].includes(String(task.data.operation)) && typeof task.data.keyword === 'string' && !!task.data.keyword.trim() && task.data.rect === undefined;
function owner(run: AgentRuntimeRun, taskId: string, attemptId: string) {
  const task = run.tasks.find(t => t.id === taskId), attempt = task?.attempts.find(a => a.id === attemptId) as RegionAttempt | undefined;
  need(task && attempt && accepts(task), '只有按关键词选择区域的局部重绘或改字任务可以请求定位');
  return { task: task!, attempt: attempt! };
}
function replace(run: AgentRuntimeRun, task: AgentRuntimeTask, attempt: RegionAttempt, regionRequest: AgentPaidRegionRequest): AgentRuntimeRun {
  const next = { ...run, tasks: run.tasks.map(t => t.id !== task.id ? t : { ...t, attempts: t.attempts.map(a => a.id !== attempt.id ? a : { ...a, regionRequest }) }) };
  validateAgentPaidRegionRequests([next]); return next;
}

/** 旧任务不补造定位记录；仅校验已保存的独立调用及冻结模型身份。 */
export function validateAgentPaidRegionRequests(runs: readonly AgentRuntimeRun[]): void {
  const used = new Set<string>();
  for (const run of runs) for (const task of run.tasks) for (const raw of task.attempts) {
    const attempt = raw as RegionAttempt, request = attempt.regionRequest; if (request === undefined) continue;
    need(accepts(task), '定位记录只能属于关键词局部重绘或改字任务');
    need(request && typeof request === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(request)) && Object.keys(request).every(key => keys.has(key)), '记录字段无效或包含未授权正文、凭据');
    need(request.schemaVersion === 1 && identifier(request.id) && !used.has(request.id), '请求版本或ID无效、重复'); used.add(request.id);
    need(identifier(request.modelId, 512) && request.modelId === task.data.regionModelId, '定位模型与本次已选模型不一致，未换用其他模型');
    need(typeof request.requestSha256 === 'string' && /^[a-f0-9]{64}$/u.test(request.requestSha256), '请求摘要无效');
    need(request.estimatedCost === null || typeof request.estimatedCost === 'number' && Number.isFinite(request.estimatedCost) && request.estimatedCost >= 0, '定位费用无效');
    need(time(request.startedAt) && request.startedAt >= attempt.startedAt && ['submitted', 'done', 'unknown'].includes(request.status), '定位时间或状态无效');
    need(request.status === 'submitted' ? request.finishedAt === undefined : time(request.finishedAt) && request.finishedAt! >= request.startedAt, '定位结束时间无效');
  }
}

/** 持久化后最多一笔；无论成功或未知，都不能重新提交同一次区域定位。 */
export function appendAgentPaidRegionRequest(run: AgentRuntimeRun, taskId: string, attemptId: string, input: { modelId: string; requestSha256: string; estimatedCost: number | null; subscription?: boolean }, requestId: string, now = Date.now()): AgentRuntimeRun {
  const { task, attempt } = owner(run, taskId, attemptId);
  need(run.status === 'running' && run.authorization?.revision === run.revision && task.status === 'running' && task.attempts[task.attempts.length - 1]?.id === attemptId && attempt.status === 'submitted', '原运行授权或当前提交已变化，未发起新请求');
  need(attempt.regionRequest === undefined, '本次区域定位只允许请求一次，原结果未知时也禁止重复提交');
  need(input.subscription === undefined || typeof input.subscription === 'boolean', '定位费用类别无效');
  need(input.estimatedCost !== null || input.subscription === true || run.limits.allowUnknownCost, '费用未知，请先在任务卡允许未知费用后继续');
  const request: AgentPaidRegionRequest = { schemaVersion: 1, id: requestId, modelId: input.modelId, requestSha256: input.requestSha256, estimatedCost: input.estimatedCost, startedAt: now, status: 'submitted' };
  const next = replace(run, task, attempt, request);
  need(Number.isSafeInteger(run.limits.maxCalls) && run.limits.maxCalls > 0 && agentCallsWithImageRequests(next) <= run.limits.maxCalls, AGENT_CALL_LIMIT_ERROR);
  need(Number.isFinite(run.limits.maxCost) && run.limits.maxCost >= 0 && agentCostWithImageRequests(next) <= run.limits.maxCost + 1e-8, '已达到本次费用预算上限，未发起新请求');
  return next;
}

/** 收到晚到响应或取消后仍记录已发生调用；终态不翻转，也不改变原完成时间。 */
export function finishAgentPaidRegionRequest(run: AgentRuntimeRun, taskId: string, attemptId: string, status: 'done' | 'unknown', now = Date.now()): AgentRuntimeRun {
  const { task, attempt } = owner(run, taskId, attemptId), request = attempt.regionRequest;
  need(request && ['done', 'unknown'].includes(status), '没有本次已提交的定位请求');
  if (request!.status !== 'submitted') { need(request!.status === status, '已结束的定位结果不可改写'); return run; }
  return replace(run, task, attempt, { ...request!, status, finishedAt: now });
}

/** 快照在更新器之前复制，防止原地篡改导致旧历史也随之改变。 */
export function captureAgentPaidRegionHistory(runs: readonly AgentRuntimeRun[]) {
  return runs.flatMap(run => run.tasks.flatMap(task => task.attempts.map(raw => {
    const attempt = raw as RegionAttempt;
    return { runId: run.id, taskId: task.id, nodeId: task.nodeId, attemptId: attempt.id, status: attempt.status, request: attempt.regionRequest === undefined ? undefined : structuredClone(attempt.regionRequest) };
  })));
}
export function assertAgentPaidRegionHistory(before: ReturnType<typeof captureAgentPaidRegionHistory>, next: readonly AgentRuntimeRun[]): void {
  validateAgentPaidRegionRequests(next);
  const fixed = (request: AgentPaidRegionRequest) => canonical({ ...request, status: undefined, finishedAt: undefined });
  for (const old of before) {
    if (!old.request) continue;
    const run = next.find(r => r.id === old.runId); if (!run) continue; // 沿用已有整条运行记录的清理语义。
    const task = run.tasks.find(t => t.id === old.taskId), attempt = task?.attempts.find(a => a.id === old.attemptId) as RegionAttempt | undefined, current = attempt?.regionRequest;
    need(task?.nodeId === old.nodeId && current, '已有定位请求及原任务身份不可删除或改写');
    need(fixed(old.request) === fixed(current!), '原定位请求ID、模型、费用、摘要和提交时间不可改写');
    need(old.request.status === 'submitted' || canonical(old.request) === canonical(current), '定位终态与结束时间不可改写');
  }
  for (const run of next) for (const task of run.tasks) for (const raw of task.attempts) {
    const attempt = raw as RegionAttempt, request = attempt.regionRequest; if (!request) continue;
    const old = before.find(row => row.runId === run.id && row.taskId === task.id && row.attemptId === attempt.id);
    if (old?.request) continue;
    need(request.status === 'submitted' && attempt.status === 'submitted' && (!old || old.status === 'submitted') && run.status === 'running' && run.authorization?.revision === run.revision && task.status === 'running' && task.attempts[task.attempts.length - 1]?.id === attempt.id, '新定位请求必须先保存本次已授权提交，不能直接标记完成');
  }
}
