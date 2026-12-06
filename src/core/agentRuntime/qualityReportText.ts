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

/** 排障全文单一来源：界面和复制取同一文本，不包含模型请求中的系统指令或认证信息。 */
export function agentTechnicalRecordText(run: AgentRuntimeRun, extra: readonly string[] = []): string {
  return [
    agentQualityReportText(run), '', '执行状态：' + run.status, run.summary,
    ...(run.goalSupervisor ? [`总控轮数：${run.goalSupervisor.round}/${run.goalSupervisor.maxRounds}`, ...(run.goalSupervisor.stopReason ? [`原始停止原因：${run.goalSupervisor.stopReason}`] : [])] : []),
    ...(run.error ? ['错误：' + run.error] : []),
    ...(run.taskDispositions?.length ? ['封存与处置说明', ...run.taskDispositions.map(proof => JSON.stringify(proof))] : []),
    ...extra.filter(Boolean),
    '', '任务目标与执行要求',
    ...run.tasks.flatMap(task => [
      `${task.id} · ${task.goal} · ${task.status}`,
      ...(typeof task.data?.custom === 'string' ? [task.data.custom] : []),
      ...(typeof task.data?.prompt === 'string' ? [task.data.prompt] : []),
      ...(task.error ? [task.error] : []),
      ...task.attempts.flatMap(attempt => [
        ...(attempt.error ? [attempt.error] : []),
        ...(attempt.textOutput !== undefined ? ['原始文本：' + attempt.textOutput] : []),
        ...(attempt.imageRequests ?? []).filter(request => request.sentParameters).map(request => `实际提交参数：${JSON.stringify(request.sentParameters)}`),
      ]),
    ]),
    ...(run.planningReceipts ?? []).filter(receipt => receipt.error).map(receipt => receipt.error!),
    ...(run.goalLifecycle?.reviews ?? []).filter(review => review.report).map(review => JSON.stringify(review.report)),
    '', '事件日志原文',
    ...run.events.map(event => `${new Date(event.at).toLocaleString()} · ${event.type}${event.taskId ? ' · ' + event.taskId : ''} · ${event.technicalMessage ?? event.message}${event.technicalMessage ? '\n界面说明：' + event.message : ''}`),
  ].join('\n');
}
