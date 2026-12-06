import type { AgentImageSentParameters, AgentRuntimeRun, AgentRuntimeTask } from '../../core/types';
import { agentCallsWithImageRequests, agentCostWithImageRequests } from '../../core/agentRuntime/imageRequestLedger';
import { goalMediaParameters, reviewGoalMediaParameters } from '../../core/agentRuntime/goalMediaParameters';
import type { GoalQualityArtifact } from '../../core/agentRuntime/goalQuality';
import { agentPlainText, agentStopMessage } from '../../core/agentRuntime/agentUserStatus';
import { agentTaskDisplayTitle } from '../../core/agentRuntime/taskDisplayTitle';
import type { AgentRunPresentation, AgentRunResultView } from './agentRunPresentation';

export const DETAIL_TASK_STATUS: Record<string, string> = { planning: '正在规划', pending: '等待', ready: '等待', running: '进行中', succeeded: '已完成', failed: '未完成', blocked: '未完成', waiting_approval: '等待确认', paused: '已暂停', canceled: '已停止', needs_review: '需要核对' };
export const detailStatusIcon = (status: string) => status === 'succeeded' ? '✓' : ['failed', 'blocked'].includes(status) ? '✗' : status === 'needs_review' ? '⚠' : status === 'running' ? '◌' : '○';
const internalWords = /持久化|意图|候选|回执|账本|封存|指纹|revision|\brun\b|总控|programFacts|UNVERIFIED|attempt|调度|派生|宿主|签名|原内容审核|定位现有/iu;

/** 只用于系统说明，作品正文和用户的执行要求不经过此清洗。 */
export function agentDetailMessage(text: string): string {
  const value = agentPlainText(text);
  const readable = value.split(/(?<=[。；;\n])/u).filter(part => !internalWords.test(part)).join('').trim()
    // 多段说明按「；」拼接时，前一段自带句号会出现「。；」；只整理标点，不改文字。
    .replace(/[。.]\s*[；;]/gu, '；').replace(/[；;]\s*。/gu, '。').replace(/。{2,}/gu, '。');
  return readable || '这项检查还需要确认，请查看已有成果，或说明需要调整的地方。';
}

const qualityNames: Record<string, string> = { auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高', standard: '标准', hd: '高清' };
/** 只翻译适配器保存的发送值；不能用节点的预选值冒充已发送参数。 */
export function agentImageParameterLabels(sent: AgentImageSentParameters): string[] {
  const labels: string[] = [];
  if (sent.quality && qualityNames[sent.quality]) labels.push('画质 ' + qualityNames[sent.quality]);
  if (sent.size && /^(?:\d+x\d+|auto)$/iu.test(sent.size)) labels.push(sent.size === 'auto' ? '自动尺寸' : sent.size.replace(/x/iu, '×'));
  if (sent.n !== undefined && Number.isSafeInteger(Number(sent.n)) && Number(sent.n) > 0) labels.push(`${Number(sent.n)} 张`);
  if (sent.background === 'transparent') labels.push('透明背景');
  if (sent.output_format && ['png', 'jpeg', 'webp', 'gif', 'svg'].includes(sent.output_format)) labels.push(sent.output_format.toUpperCase());
  if (sent.frame_count !== undefined) labels.push(`${sent.frame_count} 帧`);
  if (sent.frame_duration_ms !== undefined) labels.push(`每帧 ${sent.frame_duration_ms} 毫秒`);
  if (sent.complexity && qualityNames[sent.complexity]) labels.push('复杂度 ' + qualityNames[sent.complexity]);
  return labels;
}

export function agentRunDetailSteps(run: AgentRuntimeRun) {
  const context = { tasks: run.tasks, originalGoal: run.goalSupervisor?.originalUserGoal ?? run.goal };
  const firstActivity = (task: AgentRuntimeTask) => task.attempts[0]?.startedAt ?? task.acceptedStaticText?.acceptedAt ?? run.events.find(event => event.taskId === task.id && event.type === 'scheduler')?.at ?? Infinity;
  const ordered = run.tasks.map((task, index) => ({ task, index, at: firstActivity(task) })).sort((a, b) => a.at - b.at || a.index - b.index);
  return ordered.map(({ task }) => {
    const attempt = task.attempts[task.attempts.length - 1];
    const elapsed = task.attempts.reduce((sum, a) => sum + (a.finishedAt !== undefined ? Math.max(0, Math.max(a.finishedAt, ...(a.contentReviews ?? []).map(r => r.finishedAt ?? a.finishedAt!), a.regionRequest?.finishedAt ?? 0) - a.startedAt) : 0), 0);
    const cost = agentCostWithImageRequests({ tasks: [task] });
    const requests = task.attempts.flatMap(a => a.imageRequests ?? []).filter(r => r.sentParameters);
    const parameters = [...new Set(requests.map(r => agentImageParameterLabels(r.sentParameters!).join(' · ')).filter(Boolean))];
    const ownPrompt = task.kind === 'llmText' ? task.data?.custom : task.kind === 'imageGen' ? task.data?.prompt : undefined;
    const upstream = task.kind === 'imageGen' ? task.dependsOn.map(id => run.tasks.find(t => t.id === id)).filter((t): t is AgentRuntimeTask => !!t && t.kind === 'llmText' && t.status === 'succeeded').map(t => t.attempts[t.attempts.length - 1]?.textOutput).filter(Boolean).join('\n\n') : '';
    const prompt = typeof ownPrompt === 'string' && ownPrompt.trim() ? ownPrompt : upstream || undefined;
    return { id: task.id, nodeId: task.nodeId, status: task.status, title: agentDetailMessage(agentTaskDisplayTitle(task, {}, context)),
      elapsed: task.attempts.some(a => a.finishedAt !== undefined) ? `${(elapsed / 1000).toFixed(1)} 秒` : attempt ? '处理中' : '未调用模型',
      model: attempt?.model ? agentDetailMessage(attempt.model.replace(' · 本机桥接', '')) : undefined,
      cost: cost > 0 ? `约 ¥${cost.toFixed(2)}` : undefined, parameters, prompt, imagePrompt: task.kind === 'imageGen', promptFromUpstream: !ownPrompt && !!upstream,
      error: task.error ? agentDetailMessage(agentStopMessage(task.error)) : ['needs_review', 'failed', 'blocked'].includes(task.status) ? [...new Set([...(attempt?.derived?.checks ?? []), ...task.quality].filter(check => !check.passed && check.severity !== 'warning').map(check => agentDetailMessage(check.evidence)))].join('；') || undefined : undefined };
  });
}

/** 完成总结用实际展示的完整成果清单，新增格式自然追加，不按数量截断。 */
export function agentRunCompletionText(view: AgentRunPresentation): string {
  const outputs = view.results.filter(r => r.kind !== 'section' && r.overview !== false).map(r => agentDetailMessage(r.title).replace(/ · (.+)$/u, '（$1）'));
  const sections = view.results.filter(r => r.kind === 'section' && r.overview !== false).map(r => agentDetailMessage(r.title));
  return `已完成：${outputs.join('、') || '任务已完成'}${sections.length ? `，并整理成「${sections.join(' / ')}」${sections.length} 个分区` : ''}。可点击成果查看，或继续提出修改要求。`;
}

/** 审核只认当前任务、版本、输入和原产物，不能把其他图片的通过结论拿来用。 */
function reviewMatches(run: AgentRuntimeRun, task: AgentRuntimeTask, review: NonNullable<AgentRuntimeRun['goalLifecycle']>['reviews'][number]): boolean {
  const attempt = task.attempts[task.attempts.length - 1], binding = review.report?.binding;
  if (!attempt || !binding || attempt.status !== 'done' || !attempt.outputFingerprint || attempt.outputFingerprint !== task.outputFingerprint
    || review.taskId !== task.id || review.attemptId !== attempt.id || review.report?.originalGoal !== run.goal
    || binding.runId !== run.id || binding.boardId !== run.boardId || binding.revision !== run.revision || binding.taskId !== task.id || binding.nodeId !== task.nodeId
    || binding.attemptId !== attempt.id || binding.attemptSignature !== attempt.signature || !review.sourceSnapshot || binding.sourceSnapshot !== review.sourceSnapshot
    || !binding.artifacts.length || !binding.artifacts.every(artifact => artifact.sourceSignature === attempt.outputFingerprint && (task.kind === 'llmText' ? artifact.id === attempt.id + ':text' : !!artifact.assetId && artifact.id === artifact.assetId && task.outputAssetIds.includes(artifact.assetId) && attempt.assetIds?.includes(artifact.assetId)))) return false;
  return review.status === 'done' || review.status === 'unknown' && !!review.finishedAt && !review.error;
}

export function agentResultReviewLabel(run: AgentRuntimeRun, result: AgentRunResultView): string {
  if (result.outputCurrent !== true) return '⚠ 待你确认';
  const task = run.tasks.find(t => t.id === result.taskId), attempt = task?.attempts[task.attempts.length - 1];
  const reviews = task ? run.goalLifecycle?.reviews.filter(r => reviewMatches(run, task, r)) ?? [] : [];
  const lifecycle = reviews[reviews.length - 1];
  const checked = lifecycle ? lifecycle.status === 'done' && lifecycle.report?.verdict === 'PASS'
    : result.kind === 'text' ? !!attempt?.contentReviews?.length && /记录通过/u.test(result.review) : result.kind === 'derived' ? /校验记录通过/u.test(result.review) : false;
  return checked ? '✓ 已检查' : '⚠ 待你确认';
}

function requirementTitle(kind: string, title: string, source?: string): string {
  if (kind === 'goal') return '完整目标';
  if (kind === 'delivery') return '成果保存';
  const original = (source || title).replace(/^(?:然后|并且|并|请|写一段|写一个|生成|绘制|根据故事|根据剧本)+[，,\s]*/u, '').replace(/[。；;]$/u, '');
  return agentDetailMessage(original || title);
}

/** 根据已保存、绑定当前版本的检查结论展示；旧快照的数量不提升为通过。 */
export function agentRunCheckRows(run: AgentRuntimeRun, view: AgentRunPresentation) {
  const active = run.tasks.filter(t => view.plan.some(row => row.id === t.id));
  const artifacts: GoalQualityArtifact[] = active.flatMap(t => {
    const a = t.attempts[t.attempts.length - 1];
    const output = view.results.find(result => result.taskId === t.id), size = output?.outputCurrent ? /^(\d+)×(\d+)$/u.exec(output.dimensions ?? '') : null;
    return t.kind === 'imageGen' && t.status === 'succeeded' && a?.status === 'done' && a.outputFingerprint === t.outputFingerprint && output?.outputCurrent === true ? (a.assetIds ?? []).filter(id => t.outputAssetIds.includes(id)).map(id => ({ id, assetId: id, kind: 'image' as const, runId: run.id, boardId: run.boardId, taskId: t.id, attemptId: a.id, revision: run.revision, attemptSignature: a.signature, sourceSignature: a.outputFingerprint ?? '', ...(size ? { width: Number(size[1]), height: Number(size[2]) } : {}) })) : [];
  });
  const facts = { currentAttempt: { taskId: '', attemptId: '', imageCount: artifacts.length, videoCount: 0 }, runAdoptedOutputs: active.filter(t => t.kind === 'imageGen').map(t => {
    const ids = artifacts.filter(a => a.taskId === t.id).map(a => a.id);
    return { taskId: t.id, kind: 'image' as const, count: ids.length, parameters: goalMediaParameters(run, t, ids, artifacts) };
  }) };
  const reports = (run.goalLifecycle?.reviews ?? []).filter(r => {
    const task = active.find(t => t.id === r.taskId);
    return !!task && reviewMatches(run, task, r) && view.results.some(result => result.taskId === task.id && result.outputCurrent === true);
  }).flatMap(r => r.report!.findings);
  return view.requirements.map(row => {
    const source = run.goalSupervisor?.deliverables.find(d => d.id === row.id), saved = run.goalLifecycle?.deliveryReport;
    const item = saved?.runId === run.id && saved.boardId === run.boardId && saved.revision === run.revision && saved.originalGoal === run.goal ? saved.items.find(i => i.requirement.id === row.id) : undefined;
    const taskIds = run.goalSupervisor?.coverage.find(c => c.deliverableId === row.id)?.taskIds ?? run.goalLifecycle?.manifest?.requirements.find(r => r.id === row.id)?.taskIds;
    const checkedParameters = source && row.kind === 'image' ? reviewGoalMediaParameters([{ id: row.id, instruction: source.sourceText, source: source.sourceText, taskIds }], artifacts, facts) : undefined;
    const parameterOnly = checkedParameters?.findings.length && !checkedParameters.criteria.length;
    const findings = reports.filter(f => f.criterion === row.id && !f.advisory);
    const related = view.results.filter(result => result.kind !== 'section' && (!taskIds?.length || result.taskId && taskIds.includes(result.taskId)));
    const current = related.length > 0 && related.every(result => result.outputCurrent === true) && (!taskIds?.length || taskIds.every(id => related.some(result => result.taskId === id)));
    const problem = findings.find(f => f.status === 'FAIL') ?? findings.find(f => f.status !== 'PASS');
    const description = problem ? agentDetailMessage([problem.evidence, problem.suggestion].filter(Boolean).join('；')).slice(0, 500) : item?.issues.length ? agentDetailMessage(item.issues.map(issue => issue.message).join('；')).slice(0, 500) : undefined;
    let status: 'pass' | 'fail' | 'unverified' = 'unverified', reason = '这项要求还没有完成检查，请查看现有成果，或说明需要调整的地方。';
    if (!current) reason = '当前成果无法完整核对，请回到原画布查看；上次的检查结果保留在技术记录中。';
    else if (item?.status === 'FAIL' || findings.some(f => f.status === 'FAIL')) { status = 'fail'; reason = description || '这项要求没有通过检查，请说明需要调整的地方。'; }
    else if (parameterOnly) {
      const checks = checkedParameters!.findings;
      status = checks.some(f => f.status === 'FAIL') ? 'fail' : checks.some(f => f.status !== 'PASS') ? 'unverified' : 'pass';
      if (artifacts.filter(a => !taskIds?.length || taskIds.includes(a.taskId)).length < (row.minCount ?? 1)) status = 'unverified';
      reason = status === 'pass' ? '按实际发送参数核对' : status === 'fail' ? '实际发送参数与要求不符，请说明需要修改的设置。' : '缺少对应成果的实际发送参数，请核对生成设置。';
    } else if (item?.status === 'UNVERIFIED' || findings.some(f => f.status !== 'PASS')) reason = description || '已有成果，但这项内容无法自动确认，请查看后说明是否需要调整。';
    else if (row.delivered || item?.status === 'PASS' || findings.length && findings.every(f => f.status === 'PASS')) { status = 'pass'; reason = '已按保存的检查结果核对'; }
    return { id: row.id, title: requirementTitle(row.kind, row.title, source?.sourceText), status, reason, taskIds: taskIds ?? [] };
  });
}

export function agentRunUsage(run: AgentRuntimeRun) {
  const unknown = (run.planningCalls ?? 0) > (run.goalSupervisor?.receipts.length ?? 0) || (run.goalSupervisor?.receipts ?? []).some(r => r.estimatedCost === null)
    || (run.goalLifecycle?.reviews ?? []).some(r => r.model !== 'local-evidence' && r.estimatedCost === null)
    || run.tasks.some(t => t.attempts.some(a => a.estimatedCost === null && a.actualCost === undefined || a.imageRequests?.some(r => r.estimatedCost === null) || a.contentReviews?.some(r => r.estimatedCost === null)));
  return { calls: agentCallsWithImageRequests(run), cost: agentCostWithImageRequests(run), unknown };
}
