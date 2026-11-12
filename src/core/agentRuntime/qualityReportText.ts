import type { AgentRuntimeRun } from '../types';
import { agentTaskDisplayTitle, type AgentTaskDisplayOutput } from './taskDisplayTitle';
import { agentRunUserStatus } from './agentUserStatus';

const TASK_STATUS: Record<string, string> = { pending: '等待', ready: '等待', running: '进行中', succeeded: '已完成', failed: '失败', blocked: '受阻', waiting_approval: '等待确认', canceled: '已停止', needs_review: '需要核对' };

/** 便签正文面向用户，完整执行要求和诊断集中保留在末尾。 */
export function agentQualityReportText(run: AgentRuntimeRun, outputs: Readonly<Record<string, AgentTaskDisplayOutput>> = {}): string {
  const status = agentRunUserStatus(run, { delivered: run.goalSupervisor?.phase === 'completed', stats: { active: run.tasks.length, activeDone: run.tasks.filter(t => t.status === 'succeeded').length }, results: [] });
  const lines = run.tasks.map(t => {
    const attempt = t.attempts[t.attempts.length - 1], proof = attempt?.derived?.assets[0];
    const output = ['succeeded', 'needs_review'].includes(t.status) && attempt?.status === 'done' ? { width: proof?.width ?? outputs[t.nodeId]?.width, height: proof?.height ?? outputs[t.nodeId]?.height, pathCount: attempt.derived?.objects ?? outputs[t.nodeId]?.pathCount } : undefined;
    return `${agentTaskDisplayTitle(t, output)}：${TASK_STATUS[t.status] ?? '需要核对'}；${t.quality.filter(q => q.passed).length}/${t.quality.length} 项检查通过`;
  });
  return [
    '报告快照。后续状态以创作助手当前任务为准。', `状态：${status.label}`,
    ...(status.label !== '已完成' ? ['任务尚未完成，请查看当前任务卡中的进度与成果。'] : []),
    '工程检查不代表文字、人物一致性或美学质量已通过。', ...lines,
    '', '技术记录', `报告快照：任务 ${run.id}；修订 ${run.revision}。`, `目标：${run.goal}`, `状态：${run.status}`,
    ...(run.status !== 'succeeded' ? ['本修订尚未完成；旧候选与审核保留在历史尝试中，不代表当前修订通过。'] : []),
    ...run.tasks.flatMap(t => [`${t.goal}：${t.status}${t.error ? `；${t.error}` : ''}`, ...t.quality.map(q => `  ${q.passed ? '通过' : '待处理'} ${q.rule}：${q.evidence}`)]),
  ].join('\n');
}
