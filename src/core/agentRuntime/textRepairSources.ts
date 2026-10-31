import type { AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt, AgentTextRepair, AgentTextRequest } from "../types";
import { agentTextRepairSourceFields, materializeAgentTextCandidate, renderAgentTextCandidate } from "../canvasTask/textContract";
import { agentFingerprint } from "./fingerprint";
import { parseJsonLoose } from "../utils";
import { agentFieldLengthRequirements, agentFieldLengthChecks } from "../fieldLength";

const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
const requireSource = (condition: unknown, message: string): void => { if (!condition) throw Error(`正文字段来源链：${message}`); };

/** 只核对真实账本，不补写来源、不改变审核或调度状态。旧失败整稿仍可供修正；patch作基底须已明确审过。 */
export function assertAgentTextPatchAccepted(attempt: AgentTaskAttempt, run: AgentRuntimeRun): void {
  const reviews = attempt.contentReviews ?? [], last = reviews[reviews.length - 1];
  const checks = [...(attempt.contentChecks ?? []), ...(last?.checks ?? [])];
  requireSource(attempt.status === "done" && !reviews.some(r => r.status === "submitted") && last?.status === "done" && !!last.checks?.length && checks.some(c => c.rule === "semantic-content" && c.passed) && !checks.some(c => !c.passed && c.severity !== "warning"), "patch基底尚未明确审核通过或仍在途");
  const response = parseJsonLoose<{ passed?: unknown; violations?: unknown }>(last?.responseText ?? ""), input = parseJsonLoose<Record<string, unknown>>(last?.request?.user ?? "");
  requireSource(response?.passed === true && Array.isArray(response.violations) && response.violations.length === 0 && input?.candidateText === attempt.textOutput, "patch基底审核原回包/候选正文不一致");
  const generation = parseJsonLoose<Record<string, unknown>>(attempt.request?.user ?? ""), originalScope = generation?.scope as Record<string, unknown> | undefined, reviewScope = input?.scope as Record<string, unknown> | undefined;
  const contract = input?.currentContract as Record<string, unknown> | undefined, base = attempt.request?.repairBase;
  requireSource(contract?.kind === attempt.request?.outputKind && reviewScope && originalScope && ["runId", "boardId", "taskId", "nodeId"].every(k => reviewScope[k] === originalScope[k]) && Number.isInteger(reviewScope.revision) && Number(reviewScope.revision) >= Number(originalScope.revision) && Number(reviewScope.revision) <= run.revision, "patch审核交付种类或作用域不一致");
  if (base?.structureVersion === 2) {
    const field = input?.fieldRepair as Record<string, unknown> | undefined, raw = parseJsonLoose<{ replacements?: unknown }>(attempt.modelResponseText ?? ""), sourceFields = generation?.repairSourceFields as Record<string, unknown> | undefined;
    requireSource(input?.reviewScopeVersion === 2 && field?.sourceAttemptId === base.sourceAttemptId && field?.sourceSignature === sourceFields?.sourceSignature && field?.fieldInstruction === base.instruction && same(field?.fields, raw?.replacements), "patch审核字段范围或实际修正值不一致");
  }
}

/** 修正来源与发布接受分开：仅确定的单字段长度硬拒绝可继续修同一字段，不能当作通过稿。 */
export function agentTextPatchRepairDisposition(run: AgentRuntimeRun, task: AgentRuntimeTask, source: AgentTaskAttempt, nextRepair?: AgentTextRepair): "accepted-patch" | "rejected-field-length-patch" {
  try { assertAgentTextPatchAccepted(source, run);return "accepted-patch"; } catch { /* 仅下面可重算的硬拒绝可接续；其它失败不获得豁免。 */ }
  const request = source.request, base = request?.repairBase, input = parseJsonLoose<Record<string, unknown>>(request?.user ?? ""), scope = input?.scope as Record<string, unknown> | undefined;
  requireSource(task.attempts.filter(a => a.id === source.id).length === 1 && source.status === "done" && !!source.signature && Number.isFinite(source.finishedAt) && Number(source.finishedAt) >= source.startedAt
    && !(source.assetIds?.length) && !(source.contentReviews?.length) && base?.structureVersion === 2 && base.editableFields.length === 1, "非唯一完成的单字段硬拒绝，不能作为修正来源");
  requireSource(scope && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision && request?.outputKind === task.textContract?.kind, "硬拒绝来源任务作用域或版本不一致");
  const rules = agentFieldLengthRequirements(base!.instruction ?? "", base!.editableFields), raw = parseJsonLoose<{ replacements: Record<string, string> }>(source.modelResponseText ?? "");
  requireSource(rules.length === 1 && raw?.replacements && same(Object.keys(raw.replacements), base!.editableFields) && renderAgentTextCandidate(request!, raw) === source.textOutput, "硬拒绝来源缺严格单字段字数或原raw不可重建");
  const failures = agentFieldLengthChecks(rules, raw!.replacements).filter(c => !c.passed), savedFailures = (source.contentChecks ?? []).filter(c => !c.passed && c.severity !== "warning");
  requireSource(failures.length === 1 && same(failures, savedFailures), "硬拒绝必须是可重算且唯一的字段长度失败");
  if (nextRepair) requireSource(nextRepair.sourceAttemptId === source.id && nextRepair.structureVersion === 2 && same(nextRepair.editableFields, base!.editableFields)
    && same(agentFieldLengthRequirements(nextRepair.instruction ?? "", nextRepair.editableFields), rules), "硬拒绝续作必须保留原单字段范围及严格字数，不能撤约束或扩域");
  return "rejected-field-length-patch";
}

/** 当前/历史调用都沿实际attempt父链核对；sourceRequest只是冻结凭证，不独自充当事实来源。 */
export function agentTextSourceFromLedger(run: AgentRuntimeRun, task: AgentRuntimeTask, attempt: AgentTaskAttempt): { artifactInstruction: string; body: string; value: Record<string, unknown> } {
  const seen = new Set<string>();let total = 0;
  const visit = (current: AgentTaskAttempt, depth: number): string => {
    requireSource(depth <= 8 && !seen.has(current.id) && task.attempts.filter(a => a.id === current.id).length === 1, "父链循环、过深或attempt ID重复");seen.add(current.id);
    const request = current.request;
    requireSource(!!request && typeof request.user === "string" && request.user.length <= 48000 && typeof request.system === "string" && request.system.length <= 16000 && typeof current.modelResponseText === "string" && current.modelResponseText.length <= 60000 && typeof current.textOutput === "string" && current.status === "done", "来源缺实际完成请求/raw/正文");
    total += request!.user.length + request!.system.length + current.modelResponseText!.length;
    requireSource(total <= 240000, "来源总字符超过240000，未截断");
    const input = parseJsonLoose<Record<string, unknown>>(request!.user), scope = input?.scope as Record<string, unknown> | undefined;
    requireSource(scope && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision && request!.outputKind === task.textContract?.kind, "来源请求作用域/版本/种类错误");
    requireSource(renderAgentTextCandidate(request!, parseJsonLoose(current.modelResponseText!)) === current.textOutput, "原raw无法逐字重建保存正文");
    const repair = request!.repairBase;
    if (!repair) { requireSource(typeof input?.currentContract === "string" && !!input.currentContract.trim(), "原整稿合同缺失");return input!.currentContract as string; }
    const parent = task.attempts.find(a => a.id === repair.sourceAttemptId);
    requireSource(parent && task.attempts.indexOf(parent) < task.attempts.indexOf(current) && parent.modelResponseText === repair.modelResponseText && parent.request?.outputKind === request!.outputKind, "父attempt归属、顺序或原raw不一致");
    const parentInput = parseJsonLoose<Record<string, unknown>>(parent!.request?.user ?? ""), parentScope = parentInput?.scope as Record<string, unknown> | undefined;
    requireSource(parentScope && Number.isInteger(parentScope.revision) && Number(parentScope.revision) < Number(scope!.revision), "父请求版本不是合法更早版本");
    requireSource(same(parent!.request?.requiredAssetIds ?? [], request!.requiredAssetIds ?? []) && same(parent!.request?.environmentSoundAllowed, request!.environmentSoundAllowed) && parent!.request?.expectedItems === request!.expectedItems && same(parentInput?.originalRequirements, input?.originalRequirements) && same(parentInput?.hardConstraints, input?.hardConstraints), "父请求原事实/引用/声音约束已变");
    if (parent!.request?.repairBase) { requireSource(repair.sourceRequest !== undefined && same(repair.sourceRequest, parent!.request), "冻结sourceRequest与真实父请求不符");agentTextPatchRepairDisposition(run, task, parent!, repair); }
    else requireSource(repair.sourceRequest === undefined, "整稿旧来源不应冒充连续patch请求");
    if (repair.structureVersion === 2) requireSource(same(input?.repairSourceFields, { sourceAttemptId: parent!.id, sourceSignature: parent!.signature, fields: agentTextRepairSourceFields(request!) }), "冻结源叶/签名与真实父稿不一致");
    const frozen = request!.contractSnapshot;
    if (frozen) {
      const { modelResponseText: _raw, sourceRequest: _source, ...range } = repair;
      requireSource(frozen.kind === request!.outputKind && same(frozen.repair, range) && same(input?.originalArtifactContract, frozen), "实际请求与冻结字段合同不符");
    }
    return visit(parent!, depth + 1);
  };
  const artifactInstruction = visit(attempt, 0), request = attempt.request!;
  return { artifactInstruction, body: attempt.textOutput!, value: materializeAgentTextCandidate(request, parseJsonLoose(attempt.modelResponseText!)) };
}

/** 只允许越过已知拒绝的同源后继；不将其删掉、改unknown或冒充已接受版本。 */
function assertRejectedCheckpointSuccessors(run: AgentRuntimeRun, task: AgentRuntimeTask, source: AgentTaskAttempt): void {
  const index = task.attempts.indexOf(source), later = task.attempts.slice(index + 1);
  requireSource(index >= 0 && later.length > 0 && !task.contentReviewPending, "checkpoint之后仍有待审核正文或没有可核对后继");
  let latestVerifiedFailure:AgentTaskAttempt|undefined;
  for (const attempt of later) {
    const noOutputChecks=(attempt.contentChecks??[]).every(c=>c.rule==='output'&&c.passed===false&&c.evidence==='本轮未返回有效输出');
    if(attempt.status==='failed'&&attempt.modelResponseText===undefined&&attempt.textOutput===undefined&&!(attempt.assetIds?.length)&&!(attempt.contentReviews?.length)&&noOutputChecks){
      // 无输出失败没有正文可供语义审核；必须先经原公开核对操作，并验证实际冻结父来源。
      requireSource(run.events.some(e=>e.type==='reconcile'&&e.taskId===task.id&&e.at>=attempt.startedAt&&e.message==='用户确认远端未产出，未自动提交新请求'),'无输出失败尚未明确核对，不能自动越过未知结果');
      requireSource(attempt.request?.repairBase?.structureVersion===2&&attempt.request.repairBase.sourceAttemptId===source.id,'无输出失败不是此checkpoint的直接字段修正请求');
      assertAgentTextRepairRequestSource(run,task,attempt);
      latestVerifiedFailure=attempt;
      continue;
    }
    const { artifactInstruction } = agentTextSourceFromLedger(run, task, attempt);
    const reviews = attempt.contentReviews ?? [], last = reviews[reviews.length - 1];
    requireSource(Number.isFinite(attempt.finishedAt) && Number(attempt.finishedAt) >= attempt.startedAt && reviews.length > 0 && reviews.every(r => r.status === "done") && Number.isFinite(last?.finishedAt) && Number(last?.finishedAt) >= last!.startedAt && !!last?.checks?.some(c => !c.passed && c.severity !== "warning") && !!attempt.contentChecks?.some(c => !c.passed && c.severity !== "warning"), "checkpoint后继存在未知/在途/未明确拒绝的审核");
    requireSource(!reviews.some(r => parseJsonLoose<{ passed?: unknown }>(r.responseText ?? "")?.passed === true), "checkpoint后已有接受回执，不能越过新稿");
    const response = parseJsonLoose<{ passed?: unknown; violations?: Array<{ rule?: unknown; quote?: unknown; reason?: unknown }> }>(last!.responseText ?? ""), input = parseJsonLoose<Record<string, unknown>>(last!.request?.user ?? ""), generation = parseJsonLoose<Record<string, unknown>>(attempt.request!.user);
    const scope = input?.scope as Record<string, unknown> | undefined, own = generation?.scope as Record<string, unknown> | undefined, contract = input?.currentContract as Record<string, unknown> | undefined;
    requireSource(response?.passed === false && Array.isArray(response.violations) && response.violations.length > 0 && response.violations.length <= 10 && response.violations.every(v => ["artifact-type", "sound-policy", "explicit-facts", "completeness", "references", "length"].includes(String(v.rule)) && typeof v.quote === "string" && !!v.quote.trim() && v.quote.length <= 500 && attempt.textOutput!.includes(v.quote) && typeof v.reason === "string" && !!v.reason.trim() && v.reason.length <= 700), "checkpoint后继缺明确false及可回查违例原包");
    requireSource(scope && own && ["runId", "boardId", "taskId", "nodeId"].every(k => scope[k] === own[k]) && Number.isInteger(scope.revision) && Number(scope.revision) >= Number(own.revision) && Number(scope.revision) <= run.revision && input?.candidateText === attempt.textOutput && contract?.kind === attempt.request!.outputKind && contract?.instruction === artifactInstruction, "checkpoint后继审核归属、原稿或整稿合同不符");
    const base = attempt.request!.repairBase, field = input?.fieldRepair as Record<string, unknown> | undefined, raw = parseJsonLoose<{ replacements?: unknown }>(attempt.modelResponseText!), sourceFields = generation?.repairSourceFields as Record<string, unknown> | undefined;
    requireSource(base?.structureVersion === 2 && input?.reviewScopeVersion === 2 && field?.sourceAttemptId === base.sourceAttemptId && field?.sourceSignature === sourceFields?.sourceSignature && field?.fieldInstruction === base.instruction && same(field?.fields, raw?.replacements) && same(last!.request?.contractSnapshot, attempt.request!.contractSnapshot), "checkpoint后继原审核字段范围或冻结合同不符");
    let cursor: AgentTaskAttempt | undefined = attempt, ownsCheckpoint = false;
    for (let depth = 0; cursor?.request?.repairBase && depth < 8; depth++) {
      const parentId: string = cursor.request.repairBase.sourceAttemptId;
      if (parentId === source.id) { ownsCheckpoint = true;break; }
      cursor = task.attempts.find(a => a.id === parentId);
    }
    requireSource(ownsCheckpoint, "后继不是所选checkpoint的真实后代");
    latestVerifiedFailure=attempt;
  }
  requireSource(task.quality.filter(c => !c.passed && c.severity !== "warning").every(c => latestVerifiedFailure?.contentChecks?.some(check => same(check, c))), "当前硬失败不属于已核对的拒绝后继");
}

/** 新返工接受当前已接受patch或其后仅有已知拒绝后继的明确checkpoint。 */
export function assertAgentTextRepairSource(run: AgentRuntimeRun, task: AgentRuntimeTask, source: AgentTaskAttempt, nextRepair?: AgentTextRepair): void {
  agentTextSourceFromLedger(run, task, source);
  if (source.request?.repairBase) {
    const disposition = agentTextPatchRepairDisposition(run, task, source, nextRepair);
    if (disposition === "rejected-field-length-patch") {
      requireSource(task.attempts[task.attempts.length - 1] === source && !task.contentReviewPending && task.quality.filter(c => !c.passed && c.severity !== "warning").every(c => source.contentChecks?.some(check => same(check, c))), "硬拒绝源不是当前末稿或还有其它未解决硬失败");
      return;
    }
    if (task.attempts[task.attempts.length - 1] === source) requireSource(!task.contentReviewPending && !task.quality.some(c => !c.passed && c.severity !== "warning"), "patch来源不是当前已接受末稿");
    else assertRejectedCheckpointSuccessors(run, task, source);
  }
}

/** 提交中/未知记录也须验证冻结父来源；不要求当前调用已产出或被审核。 */
export function assertAgentTextRepairRequestSource(run: AgentRuntimeRun, task: AgentRuntimeTask, attempt: AgentTaskAttempt): void {
  const request = attempt.request!, base = request.repairBase!, source = task.attempts.find(a => a.id === base.sourceAttemptId);
  requireSource(source && task.attempts.indexOf(source) < task.attempts.indexOf(attempt) && source.modelResponseText === base.modelResponseText && source.request?.repairBase && same(base.sourceRequest, source.request), "提交快照与真实父patch请求/raw或顺序不符");
  agentTextPatchRepairDisposition(run, task, source!, base);agentTextSourceFromLedger(run, task, source!);
  const input = parseJsonLoose<Record<string, unknown>>(request.user), s = input?.scope as Record<string, unknown> | undefined;
  const parentInput = parseJsonLoose<Record<string, unknown>>(source!.request!.user), p = parentInput?.scope as Record<string, unknown> | undefined;
  requireSource(s && p && s.runId === run.id && s.boardId === run.boardId && s.taskId === task.id && s.nodeId === task.nodeId && Number.isInteger(s.revision) && Number(s.revision) <= run.revision && Number(s.revision) > Number(p.revision) && request.outputKind === task.textContract?.kind, "提交请求作用域或父子版本不合法");
  requireSource(same(input?.repairSourceFields, { sourceAttemptId: source!.id, sourceSignature: source!.signature, fields: agentTextRepairSourceFields(request) }), "提交请求真实源字段/签名不一致");
}

/** 新当前稿路径的程序凭证只冻结既有来源历史；未来本轮attempt追加不改原凭证。 */
const repairRange = (repair: AgentTextRepair) => ({ sourceAttemptId: repair.sourceAttemptId, editableFields: repair.editableFields, instruction: repair.instruction, structureVersion: repair.structureVersion });
const currentSourceSignature = (run: AgentRuntimeRun, task: AgentRuntimeTask, repair: AgentTextRepair, revision: number, historyLength: number) => agentFingerprint({ runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, revision, repair: repairRange(repair), policy: run.contentPolicy, history: task.attempts.slice(0, historyLength) });
export function createAgentTextCurrentSourceProtection(run: AgentRuntimeRun, task: AgentRuntimeTask, repair: AgentTextRepair): NonNullable<AgentTextRepair["currentSource"]> {
  return { schemaVersion: 1, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, revision: run.revision + 1, historyLength: task.attempts.length,
    signature: currentSourceSignature(run, task, repair, run.revision + 1, task.attempts.length) };
}

/** 缺省旧记录不回填。只在提交/恢复校验时读真实历史；不把当前回包当旧base漂移。 */
export function assertAgentTextCurrentSourceProtection(run: AgentRuntimeRun, task: AgentRuntimeTask, repair: AgentTextRepair | undefined,
  output?: { current: unknown; received?: { request: AgentTextRequest; raw: string; body: string } }): void {
  if (!repair || repair.currentSource === undefined) return;
  const guard = repair.currentSource;
  requireSource(guard && typeof guard === "object" && !Array.isArray(guard) && [Object.prototype, null].includes(Object.getPrototypeOf(guard))
    && Reflect.ownKeys(guard).length === 8 && Reflect.ownKeys(guard).every(k => ["schemaVersion", "runId", "boardId", "taskId", "nodeId", "revision", "historyLength", "signature"].includes(String(k))), "当前正文保护凭证字段无效");
  requireSource(guard.schemaVersion === 1 && guard.runId === run.id && guard.boardId === run.boardId && guard.taskId === task.id && guard.nodeId === task.nodeId
    && Number.isSafeInteger(guard.revision) && guard.revision >= 1 && guard.revision <= run.revision && Number.isSafeInteger(guard.historyLength) && guard.historyLength >= 1 && guard.historyLength <= task.attempts.length
    && typeof guard.signature === "string" && guard.signature.length > 0 && guard.signature.length <= 256, "当前正文保护凭证归属/版本无效");
  requireSource(currentSourceSignature(run, task, repair, guard.revision, guard.historyLength) === guard.signature, "当前正文保护的原来源/父链/字段或硬约束已变化");
  const history = task.attempts.slice(0, guard.historyLength), source = history.find(a => a.id === repair.sourceAttemptId);
  requireSource(source, "当前正文保护缺少原来源");
  assertAgentTextRepairSource(run, { ...task, attempts: history, quality: history[history.length - 1].contentChecks ?? [], contentReviewPending: false }, source!, repair);
  if (!output) return;
  if (typeof output.current === "string" && output.current === source!.textOutput) return;
  const matchesRequest = (request: AgentTextRequest, raw: string, body: string) => {
    const base = request.repairBase, input = parseJsonLoose<Record<string, unknown>>(request.user), scope = input?.scope as Record<string, unknown> | undefined;
    const { source: _source, ...hard } = run.contentPolicy!;
    return base && same({ ...repairRange(base), currentSource: base.currentSource }, { ...repairRange(repair), currentSource: guard })
      && base.modelResponseText === source!.modelResponseText && same(base.sourceRequest, source!.request?.repairBase ? source!.request : undefined)
      && scope && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= guard.revision && Number(scope.revision) <= run.revision
      && input?.originalRequirements === run.contentPolicy!.source && same(input?.hardConstraints, hard)
      && typeof raw === "string" && raw.length <= 60000 && typeof body === "string" && body === output.current && renderAgentTextCandidate(request, parseJsonLoose(raw)) === body;
  };
  const received = output.received;
  if (received && matchesRequest(received.request, received.raw, received.body)) return;
  const latest = task.attempts[task.attempts.length - 1];
  if (task.attempts.length > guard.historyLength && latest.status === "done" && latest.request && latest.modelResponseText !== undefined && latest.textOutput !== undefined && matchesRequest(latest.request, latest.modelResponseText, latest.textOutput)) {
    agentTextSourceFromLedger(run, task, latest);return;
  }
  throw Error("当前正文与字段返工准备时来源不同，保留新稿，未提交旧patch");
}
