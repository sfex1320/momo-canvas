import type { AgentRuntimeRun } from '../types';
import type { GoalQualityReport } from './goalQuality';
import type { GoalDeliveryRequirement, GoalDeliveryReport } from './goalDelivery';
import type { GoalRecoveryReceipt } from './goalRecovery';

export type AgentGoalLifecycleReview = {
  id: string; key: string; taskId: string; attemptId: string; status: 'intent' | 'done' | 'unknown';
  startedAt: number; finishedAt?: number; estimatedCost: number | null; model: string;
  sourceSnapshot: string; report?: GoalQualityReport; error?: string;
};
/** 完整UNVERIFIED是已收到的结论；只有运输结果未结算才禁止继续。 */
export const agentGoalLifecycleReviewPending = (r: AgentGoalLifecycleReview): boolean => r.status === 'intent'
  || r.status === 'unknown' && (!r.report?.verdict || !Number.isFinite(r.finishedAt) || !!r.error);
export type AgentGoalLifecycleManifest = {
  originalGoal: string; complete: boolean; requirements: GoalDeliveryRequirement[]; uncoveredRequirements: string[];
  layout?: { source: string; taskIds: string[]; nodeIds: string[]; scope: 'board' | 'task' };
};
export type AgentGoalLifecycleState = {
  schemaVersion: 1; autoResume: boolean; pauseReason: 'none' | 'user' | 'app-restart';
  manifest?: AgentGoalLifecycleManifest; reviews: AgentGoalLifecycleReview[];
  reworkCount: number; reworkedTaskIds: string[]; recoveryReceipts: GoalRecoveryReceipt[]; deliveryReport?: GoalDeliveryReport;
};
type RecordRun = AgentRuntimeRun & { goalLifecycle?: AgentGoalLifecycleState; goalSupervisor?: { enabled: true } };
export const createAgentGoalLifecycleState = (autoResume = false): AgentGoalLifecycleState => ({ schemaVersion: 1, autoResume, pauseReason: 'none', reviews: [], reworkCount: 0, reworkedTaskIds: [], recoveryReceipts: [] });
export const agentGoalLifecycleCalls = (run: Pick<RecordRun, 'goalLifecycle'>) => (run.goalLifecycle?.reviews ?? []).filter(r => r.model !== 'local-evidence').length;
export const agentGoalLifecycleCost = (run: Pick<RecordRun, 'goalLifecycle'>) => (run.goalLifecycle?.reviews ?? []).reduce((n, r) => n + (r.estimatedCost ?? 0), 0);
export function recoverAgentGoalLifecycleRecords<T extends AgentRuntimeRun>(runs: T[]): T[] {
  return runs.map(value => {
    const run = value as T & RecordRun, l = run.goalLifecycle;
    if (!l) return value;
    return { ...value, goalLifecycle: { ...l, reviews: l.reviews.map(r => r.status === 'intent' ? { ...r, status: 'unknown' as const, finishedAt: Date.now(), error: '应用中断，原质量调用结果未知；禁止自动重复审核' } : r) } };
  });
}

/** 原Store加载/写入均调用；纯记录层不读取Store、模型或Runtime。 */
export function validateAgentGoalLifecycle(run: RecordRun): void {
  const l = run.goalLifecycle; if (!l) return;
  if (!run.goalSupervisor?.enabled || l.schemaVersion !== 1 || typeof l.autoResume !== 'boolean' || !['none', 'user', 'app-restart'].includes(l.pauseReason)
    || !Array.isArray(l.reviews) || l.reviews.length > 100 || !Array.isArray(l.recoveryReceipts) || l.recoveryReceipts.length > 32
    || !Number.isSafeInteger(l.reworkCount) || l.reworkCount < 0 || l.reworkCount > run.limits.maxRetries || l.reworkedTaskIds.length > 32) throw Error('目标生命周期记录或授权无效');
  const keys = new Set<string>();
  for (const r of l.reviews) {
    if (!r.id || !r.key || keys.has(r.key) || !['intent', 'done', 'unknown'].includes(r.status) || !run.tasks.some(t => t.id === r.taskId && t.attempts.some(a => a.id === r.attemptId))
      || !r.sourceSnapshot || !Number.isFinite(r.startedAt) || r.estimatedCost !== null && (!Number.isFinite(r.estimatedCost) || r.estimatedCost < 0)
      || r.status === 'done' && !r.report || r.report && (r.report.binding.runId !== run.id || r.report.binding.taskId !== r.taskId || r.report.binding.attemptId !== r.attemptId)) throw Error('目标审核回执归属或状态无效');
    keys.add(r.key);
  }
  if (l.manifest && (l.manifest.originalGoal !== run.goal || !Array.isArray(l.manifest.requirements) || !Array.isArray(l.manifest.uncoveredRequirements))) throw Error('目标交付合同不属于原需求');
}
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);
export function assertAgentGoalLifecycleTransition(before: RecordRun, after: RecordRun): void {
  const a = before.goalLifecycle, b = after.goalLifecycle;
  if (!a) return;
  if (!b || b.reviews.length < a.reviews.length || b.reworkCount < a.reworkCount) throw Error('目标生命周期历史与次数不可删除');
  for (const old of a.reviews) {
    const next = b.reviews.find(r => r.id === old.id);
    if (!next || old.key !== next.key || old.taskId !== next.taskId || old.attemptId !== next.attemptId || old.startedAt !== next.startedAt || old.estimatedCost !== next.estimatedCost || old.sourceSnapshot !== next.sourceSnapshot
      || old.status !== 'intent' && canonical(old) !== canonical(next)) throw Error('既有审核回执不可改写或重发');
  }
}
