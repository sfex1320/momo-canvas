import type { AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt } from '../types';
import { agentFingerprint } from './fingerprint';
import { agentTextSourceFromLedger } from './textRepairSources';

type FeedbackEntry = {
  source: 'task.quality' | 'attempt.contentChecks'; index: number; rule: string; findingFingerprint: string;
  disposition: 'included' | 'excluded'; reason: string; sourceCheckIndex?: number;
  reviewId?: string; reviewCheckIndex?: number; reviewRequestFingerprint?: string; reviewResponseFingerprint?: string;
  constraintId?: string;
};
type FeedbackAudit = {
  version: 1; candidateDisposition: 'not-determined'; taskId: string; nodeId: string;
  currentContractFingerprint: string; originalRequirementsFingerprint: string; currentUpstreamFingerprint: string;
  sourceAttemptId?: string; sourceStatus?: string; sourceRequestFingerprint?: string; sourceContractFingerprint?: string;
  sourceRawFingerprint?: string; sourceCandidateFingerprint?: string; entries: FeedbackEntry[];
};
const same = (a: unknown, b: unknown) => agentFingerprint(a) === agentFingerprint(b);
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
function read(text: string | undefined): Record<string, any> | undefined { try { const v = JSON.parse(text ?? '');return object(v) ? v : undefined; } catch { return; } }
const hard = (q: AgentQualityCheck) => q.passed === false && q.severity !== 'warning';
const checkScope = (scope: any, run: AgentRuntimeRun, task: AgentRuntimeTask, revision: number) => object(scope)
  && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId
  && Number.isInteger(scope.revision) && scope.revision >= revision && scope.revision <= run.revision;

/** 只验证已保存的结构化审核凭据；不调用当前请求工厂，不给旧泛semantic补造constraint ID。 */
function scopedFailure(run: AgentRuntimeRun, task: AgentRuntimeTask, source: AgentTaskAttempt, q: AgentQualityCheck) {
  const reviews = source.contentReviews ?? [], review = reviews[reviews.length - 1], input = read(review?.request?.user);
  const generation = read(source.request?.user), response = read(review?.responseText), scope = input?.taskReviewScope;
  if (review?.status !== 'done' || typeof review.model !== 'string' || !review.model || review.model !== source.model
    || !Number.isFinite(review.finishedAt) || Number(review.finishedAt) < review.startedAt || !review.request || !response || response.passed !== false
    || !generation || !input || !checkScope(input.scope, run, task, generation.scope.revision) || input.candidateText !== source.textOutput
    || !same(review.request.contractSnapshot, task.textContract) || !same(input.currentContract, (({ skillScope: _s, ...lean }) => lean)(task.textContract!))
    || input.originalRequirements !== run.contentPolicy?.source || !object(scope) || ![1, 2].includes(scope.version)
    || scope.taskId !== task.id || scope.nodeId !== task.nodeId || scope.attemptId !== source.id || scope.signature !== source.signature
    || !Array.isArray(scope.constraints) || scope.constraints.length < 3 || scope.constraints.length > 10) return;
  const constraints = scope.constraints as Array<Record<string, any>>, ids = constraints.map(c => c.id);
  if (ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) return;
  const instruction = task.textContract!.instruction, marker = ['\n修改：', '\n本轮局部修改（优先于原要求中的冲突部分）：'].reduce((current, next) => instruction.lastIndexOf(next) > instruction.lastIndexOf(current) ? next : current), start = instruction.lastIndexOf(marker) + marker.length;
  const current = scope.currentInstruction, provenance = input.upstreamSourceProvenance, local = input.currentLocalInstruction;
  if (!object(current) || current.source !== 'currentContract.instruction' || instruction.lastIndexOf(marker) < 0 || current.start !== start
    || current.end !== instruction.length || current.text !== instruction.slice(start) || local?.source !== current.source || local.start !== current.start
    || local.end !== current.end || local.marker !== marker || local.instruction !== current.text || provenance?.source !== 'saved-generation-request'
    || provenance.attemptId !== source.id || provenance.signature !== source.signature || provenance.generationRequestFingerprint !== agentFingerprint(source.request)
    || !same(provenance.generationScope, generation.scope) || !same(input.upstreamSourceTexts, generation.upstreamSourceTexts)) return;
  const semanticKinds = ['intent', 'visual-style', 'upstream-consistency'];
  if (semanticKinds.some(kind => constraints.filter(c => c.criterion === kind).length !== 1)) return;
  for (const c of constraints) {
    const span = c.source, text = span?.source === 'originalRequirements' ? run.contentPolicy?.source
      : span?.source === 'currentContract.instruction' ? task.textContract?.instruction : undefined;
    if (c.ownerTaskId !== task.id || c.subject !== 'current-text' || !['explicit-facts', 'completeness'].includes(c.rule)
      || ![...semanticKinds, 'global-prohibition', 'global-execution'].includes(c.criterion)
      || typeof text !== 'string' || !Number.isInteger(span?.start) || !Number.isInteger(span?.end) || span.start < 0 || span.end <= span.start
      || text.slice(span.start, span.end) !== span.text || c.id !== `${task.id}/${c.criterion}/${agentFingerprint(span).replace(':', '_')}`
      || semanticKinds.includes(c.criterion) && (span.source !== current.source || span.start < current.start || span.end > current.end)
      || !semanticKinds.includes(c.criterion) && span.source !== 'originalRequirements') return;
  }
  const values = scope.version === 1 ? response.checks : object(response.checks) && same(Object.keys(response.checks).sort(), [...ids].sort())
    ? ids.map(id => response.checks[id]) : undefined;
  if (!Array.isArray(values) || values.length !== ids.length || !Array.isArray(response.violations) || Object.keys(response).length !== 3) return;
  const seen = new Set<string>(), failures: Record<string, any>[] = [];
  for (let i = 0; i < values.length; i++) {
    const value = values[i], c = constraints.find(c => c.id === value?.constraintId);
    if (!object(value) || Object.keys(value).length !== 8 || !c || seen.has(c.id) || scope.version === 2 && value.constraintId !== ids[i]
      || typeof value.passed !== 'boolean' || value.ownerTaskId !== c.ownerTaskId || value.subject !== c.subject || value.sourceQuote !== c.source.text
      || value.rule !== c.rule || typeof value.quote !== 'string' || !value.quote.trim() || value.quote.length > 500 || !source.textOutput!.includes(value.quote)
      || !Array.isArray(input.allowedEvidenceQuotes) || !input.allowedEvidenceQuotes.includes(value.quote)
      || typeof value.reason !== 'string' || !value.reason.trim() || value.reason.length > 500) return;
    seen.add(c.id);if (!value.passed) { const { passed: _p, ...violation } = value;failures.push(violation); }
  }
  if (!failures.length || response.violations.length !== failures.length || new Set(response.violations.map((v: any) => v?.constraintId)).size !== failures.length
    || response.violations.some((v: any) => !object(v) || Object.keys(v).length !== 7 || !failures.some(f => same(f, v)))) return;
  const failure = failures.find(f => q.rule === 'semantic-scoped-' + f.constraintId), reviewCheckIndex = review.checks?.findIndex(c => same(c, q)) ?? -1;
  if (!failure || reviewCheckIndex < 0 || q.evidence !== `约束${failure.constraintId}；源“${failure.sourceQuote}”；正文“${failure.quote}”；${failure.reason}`.slice(0, 1200)) return;
  return { reviewId: review.id, reviewCheckIndex, reviewRequestFingerprint: agentFingerprint(review.request), reviewResponseFingerprint: agentFingerprint(review.responseText), constraintId: failure.constraintId };
}

/** 旧普通工位保留同合同合法false；明确说明的新scope不回退为泛规则。 */
function genericFailure(run: AgentRuntimeRun, task: AgentRuntimeTask, source: AgentTaskAttempt, q: AgentQualityCheck,
  parse: (value: unknown, text: string) => AgentQualityCheck[]) {
  if (task.textContract?.kind === 'text' && /交付说明|创作说明/.test(task.textContract.instruction)) return;
  const reviews = source.contentReviews ?? [], review = reviews[reviews.length - 1], input = read(review?.request?.user), generation = read(source.request?.user), response = read(review?.responseText);
  if (!review || review.status !== 'done' || typeof review.model !== 'string' || !review.model || review.model !== source.model || !review.request
    || !Number.isFinite(review.finishedAt) || Number(review.finishedAt) < review.startedAt || !input || !generation || !response || response.passed !== false
    || input.taskReviewScope !== undefined || !checkScope(input.scope, run, task, generation.scope.revision) || input.candidateText !== source.textOutput
    || input.originalRequirements !== run.contentPolicy?.source || !same(review.request.contractSnapshot, task.textContract)
    || !same(input.currentContract, (({ skillScope: _s, ...lean }) => lean)(task.textContract!))
    || !same(input.professionalSkillReferences, generation.professionalSkillReferences)) return;
  const { source: policySource, ...hard } = run.contentPolicy!, { source: reviewSource, ...reviewHard } = input.structuredHardConstraints ?? {};
  if (reviewSource !== undefined && reviewSource !== policySource || !same(hard, reviewHard)) return;
  const reviewCheckIndex = review.checks?.findIndex(c => same(c, q)) ?? -1;
  try { if (reviewCheckIndex < 0 || !parse(response, source.textOutput!).some(c => same(c, q))) return; } catch { return; }
  return { reviewId: review.id, reviewCheckIndex, reviewRequestFingerprint: agentFingerprint(review.request), reviewResponseFingerprint: agentFingerprint(review.responseText) };
}

/** 排除只是未证明能指挥当前生成，绝不是认定候选合格；原检查/raw/请求留在原账本。 */
export function agentTextFeedbackScope(run: AgentRuntimeRun, task: AgentRuntimeTask, source: AgentTaskAttempt | undefined,
  upstream: readonly string[], recomputeLocal: (source: AgentTaskAttempt) => AgentQualityCheck[], parseGeneric: (value: unknown, text: string) => AgentQualityCheck[]): { findings: string[]; audit?: FeedbackAudit } {
  const selectedFrom = task.quality.length ? 'task.quality' as const : 'attempt.contentChecks' as const;
  const checks = task.quality.length ? task.quality : source?.contentChecks ?? [], selected = checks.map((q, index) => ({ q, index })).filter(({ q }) => hard(q));
  if (!selected.length) return { findings: [] };
  const audit: FeedbackAudit = {
    version: 1, candidateDisposition: 'not-determined', taskId: task.id, nodeId: task.nodeId,
    currentContractFingerprint: agentFingerprint(task.textContract), originalRequirementsFingerprint: agentFingerprint(run.contentPolicy?.source),
    currentUpstreamFingerprint: agentFingerprint(upstream), sourceAttemptId: source?.id, sourceStatus: source?.status,
    ...(source?.request ? { sourceRequestFingerprint: agentFingerprint(source.request), sourceContractFingerprint: agentFingerprint(source.request.contractSnapshot) } : {}),
    ...(source?.modelResponseText !== undefined ? { sourceRawFingerprint: agentFingerprint(source.modelResponseText) } : {}),
    ...(source?.textOutput !== undefined ? { sourceCandidateFingerprint: agentFingerprint(source.textOutput) } : {}), entries: [],
  };
  const request = source?.request, original = read(request?.user), contract = task.textContract;
  let reason: string | undefined, local: AgentQualityCheck[] = [];
  if (!source || !request || !contract || !request.contractSnapshot) reason = 'source-contract-unproven';
  else if (run.tasks.filter(t => t.id === task.id).length !== 1 || task.nodeId !== `${run.id}_${task.id}` || task.attempts.filter(a => a.id === source.id).length !== 1
    || source.status !== 'done' || !Number.isFinite(source.finishedAt) || Number(source.finishedAt) < source.startedAt
    || !original || !checkScope(original.scope, run, task, 1) || request.outputKind !== contract.kind
    || original.outputType !== contract.kind || original.currentContract !== (request.repairBase?.instruction ?? request.contractSnapshot.instruction)) reason = 'source-attempt-or-scope-unproven';
  else if (original.originalRequirements !== run.contentPolicy?.source || !same(original.upstreamSourceTexts, upstream)
    || !same(request.contractSnapshot.skillScope, contract.skillScope) || task.data.custom !== contract.instruction
    || !contract.repair && (task.inputSignature !== undefined && task.inputSignature !== source.signature || task.outputFingerprint !== undefined && task.outputFingerprint !== source.outputFingerprint)) reason = 'current-contract-input-or-source-changed';
  else {
    try { if (agentTextSourceFromLedger(run, task, source).body !== source.textOutput) throw Error('raw');local = recomputeLocal(source).filter(hard); }
    catch { reason = 'source-raw-or-local-check-unverifiable'; }
  }
  const sameContract = same(request?.contractSnapshot, contract), findings: string[] = [];
  for (const { q, index } of selected) {
    const sourceCheckIndex = source?.contentChecks?.findIndex(c => same(c, q));
    const entry: FeedbackEntry = { source: selectedFrom, index, rule: q.rule, findingFingerprint: agentFingerprint(q),
      ...(sourceCheckIndex !== undefined && sourceCheckIndex >= 0 ? { sourceCheckIndex } : {}), disposition: 'excluded', reason: reason ?? 'not-a-proven-current-failure' };
    if (!reason && local.some(c => same(c, q))) { entry.disposition = 'included';entry.reason = 'recomputed-current-local-hard-failure'; }
    else if (!reason && q.rule.startsWith('semantic-')) {
      const reviews = source!.contentReviews ?? [], review = reviews[reviews.length - 1], reviewCheckIndex = review?.checks?.findIndex(c => same(c, q));
      if (reviewCheckIndex !== undefined && reviewCheckIndex >= 0) Object.assign(entry, { reviewId: review!.id, reviewCheckIndex,
        reviewRequestFingerprint: agentFingerprint(review!.request), reviewResponseFingerprint: agentFingerprint(review!.responseText) });
      if (!sameContract || contract?.repair) entry.reason = 'semantic-contract-or-protected-field-scope-changed';
      else { const bound = q.rule.startsWith('semantic-scoped-') ? scopedFailure(run, task, source!, q) : genericFailure(run, task, source!, q, parseGeneric);if (bound) { Object.assign(entry, bound);entry.disposition = 'included';entry.reason = q.rule.startsWith('semantic-scoped-') ? 'verified-owned-scoped-semantic-failure' : 'verified-same-contract-generic-semantic-failure'; }
        else entry.reason = 'semantic-feedback-has-no-valid-owned-constraint-id'; }
    }
    if (entry.disposition === 'included') findings.push(`${q.rule}：${q.evidence}`);
    audit.entries.push(entry);
  }
  return { findings, audit };
}
