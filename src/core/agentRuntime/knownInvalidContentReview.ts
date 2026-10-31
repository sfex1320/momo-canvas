import type { AgentContentReviewAttempt, AgentKnownInvalidContentReviewProof, AgentRuntimeRun, AgentTaskAttempt } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import { agentTextSourceFromLedger } from './textRepairSources';
import { agentTextReviewContext } from './textReviewContext';

export type KnownInvalidReviewSelection = { taskId: string; attemptId: string; reviewId: string };
function need(ok: unknown, message: string): asserts ok { if (!ok) throw Error('已收到无效审核核对：' + message); }
const same = (a: unknown, b: unknown) => fp(a) === fp(b);
const generation = (a: AgentTaskAttempt) => ({ id: a.id, startedAt: a.startedAt, finishedAt: a.finishedAt, status: a.status, signature: a.signature, model: a.model, estimatedCost: a.estimatedCost, request: a.request, modelResponseText: a.modelResponseText, textOutput: a.textOutput, outputFingerprint: a.outputFingerprint, assetIds: a.assetIds });
type Span = { source: 'originalRequirements' | 'currentContract.instruction'; start: number; end: number; text: string };
type Constraint = { id: string; ownerTaskId: string; subject: string; criterion: string; rule: string; source: Span };

/** 仅重放冻结v1的重复ID/漏项负面回包；不调用将来的v2 parser，也不把旧版本拒绝当证据。 */
export function readKnownInvalidContentReviewSource(run: AgentRuntimeRun, selected: KnownInvalidReviewSelection) {
  const tasks = run.tasks.filter(t => t.id === selected.taskId), task = tasks[0], attempts = task?.attempts.filter(a => a.id === selected.attemptId), a = attempts?.[0], reviews = a?.contentReviews?.filter(v => v.id === selected.reviewId), review = reviews?.[0];
  need(tasks.length === 1 && task.kind === 'llmText' && task.nodeId === `${run.id}_${task.id}` && attempts?.length === 1 && reviews?.length === 1 && a && review, '任务或历史回执身份不唯一');
  need(a.status === 'done' && !!a.signature && !!a.outputFingerprint && !!a.textOutput?.trim() && a.estimatedCost === 0 && review.estimatedCost === 0 && review.status === 'unknown' && a.model === review.model && !!a.model, '只允许零费用、已完成生成的原唯一unknown审核');
  need(Number.isSafeInteger(a.finishedAt) && Number(a.finishedAt) >= a.startedAt && Number.isSafeInteger(review.finishedAt) && Number(review.finishedAt) >= review.startedAt && review.startedAt >= a.startedAt && review.request && a.request && !a.request.repairBase && !review.request.repairBase, '时间或冻结请求不完整');
  need(typeof review.responseText === 'string' && review.responseText.length > 0 && review.responseText.length <= 16000, '缺实际非空完整JSON');
  need(review.error?.startsWith('Error: 说明审核约束范围无效：检查ID/归属/subject/来源/候选引用错误、重复或缺证据'), '不是原v1本地重复/漏项拒绝，不能核对网络未知');
  const input = JSON.parse(review.request.user), gen = JSON.parse(a.request.user), contract = a.request.contractSnapshot, scope = input.taskReviewScope;
  need(contract?.kind === 'text' && same(contract, review.request.contractSnapshot) && input.candidateText === a.textOutput && input.originalRequirements === run.contentPolicy?.source && gen.originalRequirements === input.originalRequirements && same(input.currentContract, { kind: contract.kind, instruction: contract.instruction }), '候选/说明合同或原始约束不符');
  for (const value of [input.scope, gen.scope]) need(value && value.runId === run.id && value.boardId === run.boardId && value.taskId === task.id && value.nodeId === task.nodeId && Number.isSafeInteger(value.revision) && value.revision >= 1 && value.revision <= run.revision, '请求归属或版本无效');
  need(input.scope.revision >= gen.scope.revision && scope?.version === 1 && scope.taskId === task.id && scope.nodeId === task.nodeId && scope.attemptId === a.id && scope.signature === a.signature && Array.isArray(scope.constraints) && scope.constraints.length >= 3 && scope.constraints.length <= 10 && Array.isArray(scope.relatedArtifacts) && scope.relatedArtifacts.length === 1, '冻结v1范围不完整');
  const parentRef = scope.relatedArtifacts[0], parents = run.tasks.filter(t => t.id === parentRef.ownerTaskId), parent = parents[0], pa = parent?.attempts.find(v => v.id === parentRef.attemptId), pr = pa?.contentReviews?.find(v => v.id === parentRef.reviewId);
  need(parents.length === 1 && pa?.status === 'done' && pr?.status === 'done' && pa.model === pr.model && pa.outputFingerprint === parentRef.outputFingerprint && pa.request?.contractSnapshot?.kind === 'script' && pr.request, '冻结上游来源缺失');
  const parentVerdict = JSON.parse(pr.responseText ?? ''), parentInput = JSON.parse(pr.request.user);
  need(parentVerdict.passed === true && Array.isArray(parentVerdict.violations) && !parentVerdict.violations.length && parentInput.candidateText === pa.textOutput && parentInput.scope?.runId === run.id && parentInput.scope?.boardId === run.boardId && parentInput.scope?.taskId === parent.id && parentInput.scope?.nodeId === parent.nodeId, '原上游PASS不属于该原稿');
  const frozenTask = { ...task, textContract: contract, inputSignature: a.signature, outputFingerprint: a.outputFingerprint, attempts: task.attempts.slice(0, task.attempts.indexOf(a) + 1) };
  const frozenParent = { ...parent, textContract: pa.request!.contractSnapshot, inputSignature: pa.signature, outputFingerprint: pa.outputFingerprint, attempts: parent.attempts.slice(0, parent.attempts.indexOf(pa) + 1) };
  need(agentTextSourceFromLedger(run, frozenTask, a).body === a.textOutput && agentTextSourceFromLedger(run, frozenParent, pa).body === pa.textOutput && same(gen.upstreamSourceTexts, [pa.textOutput]), '原生成raw或冻结上游无法重建');
  const context = agentTextReviewContext(run, frozenTask, a.id, a.textOutput!, a.signature, a.outputFingerprint!, () => gen.upstreamSourceTexts);
  need(context && same(context.upstreamSourceProvenance, input.upstreamSourceProvenance) && same(context.currentLocalInstruction, input.currentLocalInstruction) && same(context.upstreamSourceTexts, input.upstreamSourceTexts), '冻结审核语境不符');
  const span = (s: Span) => { const source = s?.source === 'originalRequirements' ? run.contentPolicy!.source : s?.source === 'currentContract.instruction' ? contract.instruction : ''; need(Number.isSafeInteger(s?.start) && Number.isSafeInteger(s?.end) && s.start >= 0 && s.end > s.start && source.slice(s.start, s.end) === s.text, '约束原文span无效'); };
  span(scope.currentInstruction); span(scope.originalDelivery); span(scope.approximateLength?.source);
  need(scope.currentInstruction.text === context.currentLocalInstruction?.instruction && scope.currentInstruction.start === context.currentLocalInstruction?.start && scope.currentInstruction.end === context.currentLocalInstruction?.end, '最新指令span不符');
  const constraints = scope.constraints as Constraint[], ids = new Set<string>();
  for (const c of constraints) { span(c.source); need(c.ownerTaskId === task.id && c.subject === 'current-text' && ['intent', 'visual-style', 'upstream-consistency', 'global-prohibition', 'global-execution'].includes(c.criterion) && c.rule === (c.criterion === 'visual-style' ? 'completeness' : 'explicit-facts') && c.id === `${task.id}/${c.criterion}/${fp(c.source).replace(':', '_')}` && !ids.has(c.id), '冻结约束ID/归属/规则重复或不符'); ids.add(c.id); }
  for (const criterion of ['intent', 'visual-style', 'upstream-consistency']) need(constraints.filter(c => c.criterion === criterion).length === 1, '冻结说明语义项缺失');
  for (const [criterion, pattern] of [['global-prohibition', /禁止(?:生成|联网|静态)[^。；;\n]+(?:[。；;]|$)/g], ['global-execution', /(?:所有|全部)文字任务[^。；;\n]*必须[^。；;\n]*(?:[。；;]|$)/g]] as const) {
    const expected = [...run.contentPolicy!.source.matchAll(pattern)].map(m => ({ source: 'originalRequirements', start: m.index!, end: m.index! + m[0].length, text: m[0] }));
    need(same(constraints.filter(c => c.criterion === criterion).map(c => c.source), expected), '冻结全局约束覆盖不完整');
  }
  need(Array.isArray(parentRef.requirements) && parentRef.requirements.length > 0, '冻结上游原要求缺失'); parentRef.requirements.forEach(span);
  const { sourceFingerprint: _source, ...baseScope } = scope;
  need(scope.sourceFingerprint === fp({ scope: baseScope, context: context.sourceFingerprint, request: a.request, raw: a.modelResponseText, parentSource: { request: pa.request, raw: pa.modelResponseText, signature: pa.signature, outputFingerprint: pa.outputFingerprint, model: pa.model, review: pr } }), '冻结v1完整来源指纹不符');
  need(scope.execution?.op === 'custom' && scope.execution.customMode === 'create' && scope.execution.outputKind === 'text' && typeof scope.execution.frozenModelKey === 'string' && scope.execution.frozenModelKey.includes('::'), '冻结本地模型键缺失');
  const raw = JSON.parse(review.responseText);
  need(raw && !Array.isArray(raw) && Object.keys(raw).sort().join(',') === 'checks,passed,violations' && raw.passed === false && Array.isArray(raw.checks) && raw.checks.length === constraints.length && Array.isArray(raw.violations) && raw.violations.length > 0 && raw.violations.length <= 10, '只允许整包JSON明确false及非空真实违例');
  const quotes = input.allowedEvidenceQuotes;
  need(Array.isArray(quotes) && quotes.length > 0 && quotes.length <= 500 && quotes.every(q => typeof q === 'string' && !!q.trim() && q.length <= 500 && a.textOutput!.includes(q)), '冻结候选原句菜单无效');
  const item = (v: Record<string, unknown>, check: boolean) => { const c = constraints.find(c => c.id === v?.constraintId); need(c && Object.keys(v).length === (check ? 8 : 7) && v.ownerTaskId === task.id && v.subject === 'current-text' && v.sourceQuote === c.source.text && v.rule === c.rule && typeof v.quote === 'string' && quotes.includes(v.quote) && typeof v.reason === 'string' && !!v.reason.trim() && v.reason.length <= 500 && (!check || typeof v.passed === 'boolean'), '回包违例的原句/owner/范围不符'); };
  raw.checks.forEach((v: Record<string, unknown>) => item(v, true));
  for (const v of raw.violations) { item(v, false); need(raw.checks.some((c: Record<string, unknown>) => { const { passed, ...own } = c; return passed === false && same(own, v); }), '违例没有对应真实失败检查'); }
  const seen = new Set(raw.checks.map((v: { constraintId: string }) => v.constraintId));
  need(seen.size < raw.checks.length && constraints.some(c => !seen.has(c.id)), '未重放到原v1重复ID且漏项的确切拒绝');
  return { task, attempt: a, review, scope, parent, parentAttempt: pa, generationFingerprint: fp(generation(a)), reviewFingerprint: fp(review), scopeFingerprint: fp(scope), sourceFingerprint: scope.sourceFingerprint as string, modelKey: scope.execution.frozenModelKey as string };
}

export function validateKnownInvalidContentReviewProofs(run: AgentRuntimeRun): void {
  const rows = run.knownInvalidContentReviews; if (rows === undefined) return;
  need(Array.isArray(rows) && rows.length <= 16 && new Set(rows.map(p => p.reviewId)).size === rows.length, '追加凭证身份/数量无效');
  for (const p of rows) { const source = readKnownInvalidContentReviewSource(run, p); need(p.schemaVersion === 1 && p.id === `known-invalid-${p.reviewId}` && p.source === 'explicit-local-review-reconciliation' && p.outcome === 'received-invalid-rejected' && p.runId === run.id && p.boardId === run.boardId && p.conversationId === run.conversationId && !!p.conversationId && p.nodeId === source.task.nodeId && Number.isSafeInteger(p.baseRevision) && p.baseRevision >= JSON.parse(source.review.request!.user).scope.revision && p.baseRevision <= run.revision && Number.isSafeInteger(p.checkedAt) && p.checkedAt >= Number(source.review.finishedAt) && p.originalGoalFingerprint === fp(run.goal) && p.generationFingerprint === source.generationFingerprint && p.reviewFingerprint === source.reviewFingerprint && p.scopeFingerprint === source.scopeFingerprint && p.sourceFingerprint === source.sourceFingerprint && p.modelKey === source.modelKey && p.modelsSignature === run.goalSupervisor?.modelsSignature && p.protocol === 'ollama' && p.local === true && p.estimatedCost === 0 && p.rejectionCode === 'v1-duplicate-checks-missing-constraints', '追加凭证来源/范围/历史版本不符'); }
}
export function assertKnownInvalidContentReviewTransition(before: readonly AgentKnownInvalidContentReviewProof[] | undefined, after: readonly AgentKnownInvalidContentReviewProof[] | undefined, beforeRun?: AgentRuntimeRun, afterRun?: AgentRuntimeRun): void {
  const old = before ?? [], next = after ?? [];
  need(Array.isArray(next) && next.length >= old.length && next.length <= old.length + 1 && old.every((p, i) => same(p, next[i])), '旧凭证不能删除、改写或批量追加');
  if (next.length > old.length) {
    need(beforeRun && afterRun, '首次追加缺原ledger只读快照');
    const prior = readKnownInvalidContentReviewSource(beforeRun, next[next.length - 1]), current = readKnownInvalidContentReviewSource(afterRun, next[next.length - 1]);
    need(prior.generationFingerprint === current.generationFingerprint && prior.reviewFingerprint === current.reviewFingerprint && prior.sourceFingerprint === current.sourceFingerprint, '首次追加不能同时改写原unknown、请求、raw或上游来源');
  }
}
export function agentContentReviewHasPendingResult(run: AgentRuntimeRun, taskId: string, attemptId: string, review: AgentContentReviewAttempt): boolean {
  if (review.status === 'done') return false;
  if (review.status !== 'unknown') return true;
  try { const p = run.knownInvalidContentReviews?.filter(p => p.taskId === taskId && p.attemptId === attemptId && p.reviewId === review.id); if (p?.length !== 1) return true; validateKnownInvalidContentReviewProofs(run); return false; } catch { return true; }
}
export function isSelectedKnownInvalidReview(run: AgentRuntimeRun, taskId: string, attemptId: string, reviewId: string, selected?: KnownInvalidReviewSelection): boolean {
  if (!selected || selected.taskId !== taskId || selected.attemptId !== attemptId || selected.reviewId !== reviewId) return false;
  try { readKnownInvalidContentReviewSource(run, selected); return true; } catch { return false; }
}
