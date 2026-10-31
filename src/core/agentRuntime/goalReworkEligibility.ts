import type { AgentRuntimeRun } from '../types';
import { isAgentTaskDisposed } from './taskDisposition';

/** 仅限自动总控修正本项已知失败；依赖阻塞不能借另一工位绕过原返工次数。 */
export function agentGoalReworkEligible(run: AgentRuntimeRun, taskId: string): boolean {
  if(isAgentTaskDisposed(run,taskId))return false;
  const goal = run.goalSupervisor, task = run.tasks.find(t => t.id === taskId);
  if (!goal?.enabled || run.mode !== 'autonomous' || run.status === 'canceled' || !task || !['failed', 'needs_review'].includes(task.status)
    || !Number.isInteger(goal.reworkCount) || goal.reworkCount < 0 || goal.reworkCount >= 2 || goal.reworkedTaskIds.includes(task.id) || task.contentReviewPending) return false;
  if (task.attempts.some(a => ['intent', 'submitted', 'unknown'].includes(a.status)
    || a.contentReviews?.some(r => ['intent', 'submitted', 'unknown'].includes(r.status)) || a.imageRequests?.some(r => !['done', 'failed'].includes(r.status)))) return false;
  const latest = task.attempts[task.attempts.length - 1];
  if (!latest) return false;
  // 确定的本项失败允许没有产物；submitted/unknown/blocked不作为该证据。
  if (latest.status === 'failed') return true;
  return latest.status === 'done' && !!latest.outputFingerprint && latest.outputFingerprint === task.outputFingerprint
    && (typeof latest.textOutput === 'string' && !!latest.textOutput.trim() || !!latest.assetIds?.length);
}
