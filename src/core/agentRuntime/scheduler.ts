import { appendSvgDrawRequest } from "./svgDrawBudget";
import { isAgentPaidImageTask, isAgentImageRequestTask } from "./derivedCapabilities/index";
import { appendAgentPaidRegionRequest, finishAgentPaidRegionRequest } from "./paidRegionLedger";
import { isAgentMultiStage } from './multiStepPolicy';
import { isAgentDerivedKind } from "./derivedTask";
import { appendAgentImageRequest, recordAgentImageResponse, registerAgentImageRequestAssets, failAgentImageRequest, pendingAgentImageRequests, recordAgentImageProviderTasks, recordAgentImageProgress } from "./imageRequestLedger";
import { isAgentTaskDisposed } from './taskDisposition';
import { AGENT_CALL_LIMIT_ERROR, AGENT_COST_LIMIT_ERROR, agentCostLimitMessage, agentCallLimitMessage, agentCallLimitPending, agentStepCallCount, pauseAgentCallLimit, pauseAgentCostLimit, agentRemainingCostEstimate } from './callLimits';
import type { createAgentModelAdmissionCoordinator } from "./modelAdmission";
import type { AgentAdmissionIdentity, AgentAdmissionLease, AgentProviderJob, AgentQualityCheck, AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt, AgentTextRequest } from "../types";
import { agentCallCount, agentReservedCost, renderAgentTextCandidate, agentBibleWrapperReviewResumeCount, assertAgentBibleReviewSource, assertAgentBibleWrapperReviewIntent } from "./content";
import { parseJsonLoose } from "../utils";
import { agentScriptDefaultReviewPlan, assertAgentScriptDefaultReviewIntent, assertAgentScriptDefaultReviewSubmit, type AgentScriptDefaultReviewSelection } from './scriptReviewResume';
import { agentScriptNarrativeReviewPlan, assertAgentScriptNarrativeReviewIntent, assertAgentScriptNarrativeReviewSubmit, type AgentScriptNarrativeSelection } from './scriptNarrativeReviewResume';
import { getImageRequestRejection } from '../imageRequestOutcome';
import { agentTaskDisplayTitle } from './taskDisplayTitle';

export type AgentStepInspection = { signature: string; resource: string; estimatedCost: number | null; subscription: boolean; model?: string; previousOutputFingerprint?: string; admissionIdentity?: AgentAdmissionIdentity; requestCount?: number; imageRequestCount?: number; region?: { modelId: string; estimatedCost: number | null; subscription: boolean; admissionIdentity: AgentAdmissionIdentity } };
export type AgentStepResult = { status: "done" | "failed" | "unknown" | "blocked"; outputs: string[]; assetIds?: string[]; error?: string; imageRequestError?: unknown; quality?: AgentQualityCheck[]; outputFingerprint?: string; contentRejected?: boolean; contentReviewResponse?: string; modelResponseText?: string; derived?: import("../types").AgentDerivedEvidence };
export type AgentSchedulerPorts = {
  estimateCost?: (run: AgentRuntimeRun) => import('../types').AgentCostLimitEstimate;
  estimateCalls?: (run: AgentRuntimeRun) => import('../types').AgentCallLimitEstimate;
  admission?: Pick<ReturnType<typeof createAgentModelAdmissionCoordinator>, "tryAcquire" | "intent" | "finish" | "wait">;
  scope?: string[];
  /** 仅原单任务明确继续入口传入；不持久化、不增加自动重试次数。 */
  explicitReviewTaskId?: string;
  /** 仅公开显式入口允许一次严格同源wrapper范围纠正；旧false与预算不改。 */
  explicitBibleWrapperReview?: { taskId: string; attemptId: string; reviewId: string; intentId: string };
  explicitScriptDefaultReview?: AgentScriptDefaultReviewSelection & { intentId: string };
  explicitScriptNarrativeReview?: AgentScriptNarrativeSelection & {intentId:string};
  get: () => AgentRuntimeRun;
  change: (update: (run: AgentRuntimeRun) => AgentRuntimeRun) => Promise<void>;
  prepare?: (task: AgentRuntimeTask, signal: AbortSignal) => Promise<boolean>;
  inspect: (task: AgentRuntimeTask) => Promise<AgentStepInspection>;
  execute: (task: AgentRuntimeTask, beforeSubmit: (request?: AgentTextRequest) => Promise<void | import("../types").AgentImageRequestHooks>, signal: AbortSignal, onProviderJob?: (job: AgentProviderJob) => Promise<void>) => Promise<AgentStepResult>;
  review?: (task: AgentRuntimeTask, result: AgentStepResult, beforeReview: (request?: AgentTextRequest) => Promise<void>, signal: AbortSignal) => Promise<AgentStepResult>;
};
const unknownCost = (inspection: AgentStepInspection) => inspection.estimatedCost === null && !inspection.subscription || inspection.region?.estimatedCost === null && !inspection.region.subscription;
const event = (message: string, taskId?: string, taskName?: string) => {
  // 仅转换普通进度事件；异常原文还可能是恢复检查的精确锚点。
  const userMessage = message === '已持久化提交意图' ? `已开始处理${taskName ?? '任务'}`
    : message === '已持久化本轮原始正文候选，尚未通过内容审核' ? '正文已完成，等待检查'
    : message === '已持久化正文审核提交意图；占用同一总调用预算' ? '正在检查正文'
    : message === '本轮调度结束，保留全部有效中间产物' ? '这一步已结束，已有成果已保留' : message;
  return { id: crypto.randomUUID(), at: Date.now(), taskId, type: 'scheduler', message: userMessage, ...(userMessage !== message ? { technicalMessage: message } : {}) };
};
const terminal = new Set(["succeeded", "failed", "canceled", "needs_review", "blocked", "waiting_approval"]);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 1200);

function ownedTextRequest(run: AgentRuntimeRun, task: AgentRuntimeTask, request?: AgentTextRequest) {
  if (!request) return undefined;
  const input = parseJsonLoose<Record<string, unknown>>(request.user), scope = input?.scope as Record<string, unknown> | undefined;
  return scope?.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && scope.revision === run.revision ? input : undefined;
}
function reviewSourceKey(task: AgentRuntimeTask, reviewCount: number) {
  const a = task.attempts[task.attempts.length - 1];
  return JSON.stringify([task.kind, task.nodeId, task.textContract, a?.id, a?.signature, a?.model, a?.request, a?.modelResponseText, a?.textOutput, a?.outputFingerprint, a?.assetIds, a?.contentReviews?.slice(0, reviewCount)]);
}
/** 只认同范围已知正文的真实空审核；缺响应证据、语义拒绝或未知生成不获许可。 */
export function emptyReviewResumeCount(run: AgentRuntimeRun, task: AgentRuntimeTask): number | undefined {
  const a = task.attempts[task.attempts.length - 1], reviews = a?.contentReviews ?? [], last = reviews[reviews.length - 1];
  if (task.kind !== "llmText" || !task.textContract || !task.contentReviewPending || task.nodeId !== `${run.id}_${task.id}`
    || a?.status !== "done" || !a.textOutput?.trim() || typeof a.modelResponseText !== "string" || !a.request || !Number.isFinite(a.finishedAt)
    || task.attempts.some(a => a.status === "submitted" || a.status === "unknown") || reviews.length >= 4
    || reviews.some(v => v.status === "submitted") || last?.status !== "unknown" || last.responseText !== "" || !a.model || last.model !== a.model
    || [...task.quality, ...(a.contentChecks ?? []), ...reviews.flatMap(v => v.checks ?? [])].some(c => !c.passed && c.severity !== "warning")) return undefined;
  try {
    const input = ownedTextRequest(run, task, a.request), previous = ownedTextRequest(run, task, last.request);
    if (input?.outputType !== task.textContract.kind || a.request.outputKind !== task.textContract.kind || previous?.candidateText !== a.textOutput
      || JSON.stringify(a.request.contractSnapshot) !== JSON.stringify(task.textContract) || JSON.stringify(last.request?.contractSnapshot) !== JSON.stringify(task.textContract)
      || renderAgentTextCandidate(a.request, parseJsonLoose(a.modelResponseText)) !== a.textOutput) return undefined;
    return reviews.length;
  } catch { return undefined; }
}

/** DAG 是唯一调度来源；执行端口只跑当前节点，绝不递归补跑上游。 */
export async function scheduleAgentRun(ports: AgentSchedulerPorts, outerSignal: AbortSignal): Promise<void> {
  const initial = ports.get();
  if (agentCallLimitPending(initial)) return;
  const revision = initial.revision, boardId = initial.boardId, runId = initial.id;
  if (!initial.applied || initial.questions.some(q => !q.answer) || initial.authorization?.revision !== initial.revision) throw Error("计划尚未落图、问题待答或授权已过期");
  if (initial.modelAdmission && !ports.admission) throw Error("本轮共享模型准入端口缺失，未提交");
  const controller = new AbortController();
  const stop = () => controller.abort(outerSignal.reason);
  if (outerSignal.aborted) stop(); else outerSignal.addEventListener("abort", stop, { once: true });
  const started = Date.now(), remaining = Math.max(1, initial.limits.timeoutMs - (initial.elapsedMs ?? 0));
  const timer = setTimeout(() => controller.abort(Error("达到运行时间上限")), remaining);
  let waitingForPreparation = false, callLimitBlocked = false, costLimitBlocked = false;
  const costInspections = new Map<string, AgentStepInspection>();
  const signal = controller.signal, active = new Map<string, { promise: Promise<void>; resource: string; calls: number; baseCalls: number; cost: number; baseCost: number }>();
  let fatal: unknown;
  const policy = initial.modelAdmission ? structuredClone(initial.modelAdmission) : undefined;
  const admission = policy ? ports.admission! : undefined, deadlineAt = started + remaining;
  const assertAdmissionDeadline = () => {
    if (admission && Date.now() >= deadlineAt) controller.abort(Error("达到运行时间上限"));
    signal.throwIfAborted();
  };
  const waitingSources = new Map<string, string>(), originalTasks = new Map(initial.tasks.map(t => [t.id, { nodeId: t.nodeId, kind: t.kind }]));
  const assertAdmissionScope = (r: AgentRuntimeRun, taskId?: string) => {
    if (!admission) return;
    const task = taskId ? r.tasks.find(t => t.id === taskId) : undefined, old = taskId ? originalTasks.get(taskId) : undefined;
    if (r.id !== runId || r.boardId !== boardId || r.revision !== revision || JSON.stringify(r.modelAdmission) !== JSON.stringify(policy) || taskId && (!task || task.nodeId !== old?.nodeId || task.kind !== old.kind)) throw Error("本轮准入归属已变化；禁止旧调度写入新范围");
  };
  const patch = (id: string, fn: (task: AgentRuntimeTask) => AgentRuntimeTask, note?: string) => ports.change(r => { assertAdmissionScope(r, id);if(isAgentTaskDisposed(r,id))throw Error('永久封存任务拒绝任何迟到调度写回');return { ...r, updatedAt: Date.now(), tasks: r.tasks.map(t => t.id === id ? fn(t) : t), events: note ? [...r.events, event(note, id)].slice(-500) : r.events }; });
  try {
    await ports.change(r => { assertAdmissionScope(r);return r.status === "canceled" ? r : signal.aborted ? { ...r, status: "paused" } : { ...r, status: "running", activeSince: started, error: undefined, events: [...r.events, event("按依赖开始执行；进度以实际任务状态为准")].slice(-500) }; });
    const identityKey = (value: AgentStepInspection) => JSON.stringify(value.admissionIdentity);
    const admissionCurrent = async (task: AgentRuntimeTask, inspection: AgentStepInspection) => {
      assertAdmissionDeadline();const r = ports.get(), current = r.tasks.find(t => t.id === task.id);
      if (r.id !== runId || r.boardId !== boardId || r.revision !== revision || r.authorization?.revision !== revision || r.status !== "running" || !current || current.nodeId !== originalTasks.get(task.id)?.nodeId || current.kind !== originalTasks.get(task.id)?.kind || JSON.stringify(r.modelAdmission) !== JSON.stringify(policy)) throw Error("准入等待期间归属、授权或本轮政策变化");
      const now = await ports.inspect(current);assertAdmissionDeadline();
      const latest = ports.get();assertAdmissionScope(latest, task.id);
      if (latest.id !== runId || latest.boardId !== boardId || latest.revision !== revision || latest.authorization?.revision !== revision || latest.status !== "running" || now.signature !== inspection.signature || now.resource !== inspection.resource || now.estimatedCost !== inspection.estimatedCost || now.subscription !== inspection.subscription || identityKey(now) !== identityKey(inspection)) throw Error("准入等待期间来源或模型配置变化，未创建意图");
      if (agentCallCount(latest) >= latest.limits.maxCalls) throw Error(AGENT_CALL_LIMIT_ERROR);
      if (now.estimatedCost !== null && agentReservedCost(latest) + now.estimatedCost > latest.limits.maxCost + 1e-8) throw Error(AGENT_COST_LIMIT_ERROR);
      if (unknownCost(now) && !latest.limits.allowUnknownCost) throw Error("费用未知，需明确允许后执行");
      return current;
    };
    const acquire = (task: AgentRuntimeTask, inspection: AgentStepInspection, stage: "generate" | "review") => {
      if (!inspection.admissionIdentity) throw Error("实际模型身份缺失，未进入执行器");
      return admission!.tryAcquire({ identity: inspection.admissionIdentity, owner: { runId, boardId, revision, taskId: task.id, stage }, intervalMs: policy!.intervalMs, deadlineAt }, signal);
    };
    const launch = async (task: AgentRuntimeTask, inspection: AgentStepInspection, acquired?: AgentAdmissionLease) => {
      let lease = acquired, intentWriteStarted = false;
      const finishLease = async (outcome: "terminal" | "unknown" | "unsubmitted") => { if (lease) { const owned = lease; await admission!.finish(owned, outcome); lease = undefined; intentWriteStarted = false; } };
      const markIntent = async (id: string) => { if (lease) { await admissionCurrent(task, inspection); await admission!.intent(lease, id); await admissionCurrent(task, inspection); } };

      try {
      const nodeId = task.nodeId, kind = task.kind;
      const explicitRequested = ports.explicitReviewTaskId === task.id && ports.scope?.length === 1 && ports.scope[0] === task.id && !!task.contentReviewPending;
      const wrapperIntent = ports.explicitBibleWrapperReview, savedReview = task.attempts[task.attempts.length - 1];
      const originalReviews = savedReview?.contentReviews ?? [];
      const wrapperRequested = !!wrapperIntent && wrapperIntent.taskId === task.id;
      const scriptIntent=ports.explicitScriptDefaultReview,scriptRequested=!!scriptIntent&&scriptIntent.taskId===task.id;
      const narrativeIntent=ports.explicitScriptNarrativeReview,narrativeRequested=!!narrativeIntent&&narrativeIntent.taskId===task.id;
      if(narrativeRequested&&(!explicitRequested||wrapperRequested||scriptRequested||narrativeIntent.attemptId!==savedReview?.id||narrativeIntent.reviewId!==originalReviews[1]?.id))throw Error('本次剧情复审授权不属于原唯一候选/第2条false');
      if(originalReviews.length===2&&initial.events.some(e=>e.type==='script-narrative-review'&&e.taskId===task.id)&&!narrativeRequested)throw Error('剧情复审只能沿本次真实用户显式入口继续');
      if(scriptRequested&&(!explicitRequested||wrapperRequested||scriptIntent.attemptId!==savedReview?.id||scriptIntent.reviewId!==originalReviews[0]?.id))throw Error('显式剧本职责复审不属于当前唯一候选/原回执');
      if(task.attempts[task.attempts.length-1]?.contentReviews?.length===1&&initial.events.some(e=>e.type==='script-default-review'&&e.taskId===task.id)&&!scriptRequested)throw Error('已声明剧本职责复审只能沿原公开显式入口继续');
      if (wrapperRequested && (!explicitRequested || wrapperIntent.attemptId !== savedReview?.id || wrapperIntent.reviewId !== originalReviews[originalReviews.length - 1]?.id)) throw Error("显式Bible续审不属于当前唯一候选/回执");
      const explicitCount = explicitRequested ? narrativeRequested ? agentScriptNarrativeReviewPlan(initial,task.id,narrativeIntent.attemptId,narrativeIntent.reviewId,narrativeIntent.explicitAuthorization,narrativeIntent.intentId).reviewCount : scriptRequested ? agentScriptDefaultReviewPlan(initial,task.id,scriptIntent.attemptId,scriptIntent.reviewId,scriptIntent.intentId).reviewCount : wrapperRequested ? agentBibleWrapperReviewResumeCount(initial, task, wrapperIntent.intentId) : emptyReviewResumeCount(initial, task) : undefined;
      if (wrapperRequested && explicitCount === undefined) throw Error("当前候选不符合一次wrapper-only显式续审条件");
      const explicitResume = explicitCount !== undefined;
      const explicitSource = explicitCount === undefined ? undefined : reviewSourceKey(task, explicitCount);
      let explicitUsed = false, explicitRequest: string | undefined;
      let attemptId: string | undefined, reviewId: string | undefined, reviewPending = false;
      let attemptedReceipt: AgentTaskAttempt | undefined, attemptedReview: NonNullable<AgentTaskAttempt["contentReviews"]>[number] | undefined;
      let modelResponseText: string | undefined;
      const assertOwnership = (r: AgentRuntimeRun) => {
        assertAdmissionDeadline();assertAdmissionScope(r, task.id);
        const current = r.tasks.find(t => t.id === task.id);
        if (r.id !== runId || r.revision !== revision || r.boardId !== boardId || current?.nodeId !== nodeId || current.kind !== kind || r.authorization?.revision !== r.revision || r.status !== "running" || attemptId && current.attempts[current.attempts.length - 1]?.id !== attemptId) throw Error("任务归属、版本或当前尝试变化；旧结果不能写回");
        return current;
      };
      const assertBudget = (r: AgentRuntimeRun) => {
        if (agentCallCount(r) >= r.limits.maxCalls) throw Error(AGENT_CALL_LIMIT_ERROR);
        if (inspection.estimatedCost !== null && agentReservedCost(r) + inspection.estimatedCost > r.limits.maxCost + 1e-8) throw Error(AGENT_COST_LIMIT_ERROR);
        if (unknownCost(inspection) && !r.limits.allowUnknownCost) throw Error("费用未知，需明确允许后执行");
      };
      const assertCurrent = async () => {
        const current = assertOwnership(ports.get()), now = await ports.inspect(current);
        assertOwnership(ports.get());
        if (now.signature !== inspection.signature || now.resource !== inspection.resource || admission && identityKey(now) !== identityKey(inspection)) throw Error("输入或模型已变化，不能采用旧结果");
        if (explicitCount !== undefined) {
          const owned = assertOwnership(ports.get()), a = owned.attempts[owned.attempts.length - 1], reviews = a.contentReviews ?? [];
          if (wrapperRequested) assertAgentBibleWrapperReviewIntent(ports.get(), owned, wrapperIntent.intentId);
          if (scriptRequested) assertAgentScriptDefaultReviewIntent(ports.get(),owned,scriptIntent.intentId);
          if (narrativeRequested) assertAgentScriptNarrativeReviewIntent(ports.get(),owned,narrativeIntent.intentId);
          if (reviewSourceKey(owned, explicitCount) !== explicitSource || a.model !== inspection.model || reviews.length !== explicitCount + (reviewId ? 1 : 0)
            || reviewId && (reviews[explicitCount]?.id !== reviewId || JSON.stringify(reviews[explicitCount]?.request) !== explicitRequest)) throw Error("显式续审原稿、请求或审核归属已变化，旧审核不得采用");
        }
        return now;
      };
      try {
        await patch(task.id, t => ({ ...t, status: "running", error: undefined, inputSignature: inspection.signature }));
        const saved = task.attempts[task.attempts.length - 1];
        const resumeReview = task.contentReviewPending && saved?.status === "done" && saved.textOutput !== undefined;
        if (task.contentReviewPending && !resumeReview) throw Error("待审核正文缺少本轮已保存候选，禁止回退到新生成");
        let result: AgentStepResult;
        if (resumeReview) {
          if (saved.signature !== inspection.signature) throw Error("待审正文输入已变化，请局部返工；不得采用旧候选");
          attemptId = saved.id;reviewPending = true;
          const now = await assertCurrent();
          if (saved.outputFingerprint && now.previousOutputFingerprint && saved.outputFingerprint !== now.previousOutputFingerprint) throw Error("待审候选已被替换，不能恢复旧审核");
          result = { status: "done", outputs: [saved.textOutput!], assetIds: saved.assetIds, outputFingerprint: saved.outputFingerprint };
        } else result = await ports.execute(task, async request => {
          signal.throwIfAborted();
          const current = await ports.inspect(ports.get().tasks.find(t => t.id === task.id)!);
          if (current.signature !== inspection.signature || current.resource !== inspection.resource || current.estimatedCost !== inspection.estimatedCost || current.subscription !== inspection.subscription) throw Error("输入、模型或费用变化，请重新审阅");
          const id = crypto.randomUUID();
          if (admission) await markIntent(id);
          // 即使主文件写入后Promise失败，也按曾尝试提交意图保留未知占位。
          if (lease) intentWriteStarted = true;
          await ports.change(r => {
            signal.throwIfAborted();
            if (admission) assertOwnership(r);
            if (r.authorization?.revision !== r.revision || r.status !== "running") throw Error("运行授权失效或任务已暂停");
            assertBudget(r);
            if (r.tasks.find(t => t.id === task.id)!.attempts.some(a => a.status === "submitted" || a.status === "unknown" || pendingAgentImageRequests(a))) throw Error("已有结果待核对的提交，禁止重复调用");
            const attempt: AgentTaskAttempt = { id, status: "submitted", startedAt: Date.now(), signature: inspection.signature, estimatedCost: inspection.estimatedCost, model: inspection.model, previousOutputFingerprint: inspection.previousOutputFingerprint, ...(isAgentMultiStage(kind) ? { imageRequestCount: inspection.imageRequestCount } : {}), ...(request ? { request } : {}) };
            if (admission) attemptedReceipt = structuredClone(attempt);
            return { ...r, tasks: r.tasks.map(t => t.id === task.id ? { ...t, attempts: [...t.attempts, attempt] } : t), events: [...r.events, event("已持久化提交意图", task.id, agentTaskDisplayTitle(task, {}, { tasks: r.tasks, originalGoal: r.goal }))].slice(-500) };
          });
          attemptId = id;
          signal.throwIfAborted();
          if (admission) await assertCurrent();
          if (task.kind === 'svgDraw') {
            const deny = () => { throw Error('矢量绘制不能提交图片请求'); };
            return { owner: { runId, boardId, taskId: task.id, nodeId, attemptId: id, revision }, assertCurrent: () => { assertOwnership(ports.get()); signal.throwIfAborted(); },
              svgDrawBeforeRequest: async sequence => {
                await assertCurrent();
                await ports.change(r => { assertOwnership(r); return appendSvgDrawRequest(r, task.id, id, sequence + 1); });
                await assertCurrent();
              },
              beforeRequest: deny, assertReceiptOwner: deny, received: deny, accepted: deny, progress: deny, assets: deny, failed: deny };
          }
          if (isAgentImageRequestTask(task.kind, task.data) || isAgentMultiStage(task.kind)) {
            const owner = { runId, boardId, taskId: task.id, nodeId, attemptId: id, revision };
            // 已知回包即使晚于取消也保存到原attempt；绝不借旧回包创建新请求。
            const record = (change: (r: AgentRuntimeRun) => AgentRuntimeRun) => ports.change(r => {
              const t = r.tasks.find(t => t.id === task.id);
              if (r.id !== runId || r.boardId !== boardId || t?.nodeId !== nodeId || t.kind !== kind || !t.attempts.some(a => a.id === id)) throw Error("图片回执原归属不存在，不写入其他任务");
              return change(r);
            });
            return { owner,
              ...(inspection.region ? { region: {
                beforeRequest: async (requestSha256: string) => {
                  const now = await assertCurrent();
                  if (JSON.stringify(now.region) !== JSON.stringify(inspection.region)) throw Error("目标定位模型或费用已变化，未提交");
                  await record(r => appendAgentPaidRegionRequest(r, task.id, id, { ...inspection.region!, requestSha256 }, crypto.randomUUID()));
                },
                received: () => record(r => finishAgentPaidRegionRequest(r, task.id, id, "done")),
                failed: () => record(r => finishAgentPaidRegionRequest(r, task.id, id, "unknown")),
              } } : {}),
              assertCurrent: () => { if (assertOwnership(ports.get()).status !== "running") throw Error("原图片步骤已停止，未派发请求"); },
              beforeRequest: async descriptor => {
                await assertCurrent();const requestId = crypto.randomUUID();
                await record(r => { assertOwnership(r);return appendAgentImageRequest(r, task.id, id, { ...descriptor, estimatedCost: inspection.estimatedCost === null ? null : inspection.estimatedCost * descriptor.requestedImages / Number(isAgentMultiStage(kind) ? inspection.imageRequestCount : task.data.count ?? 1) }, requestId); });
                return requestId;
              },
              assertReceiptOwner: requestId => {
                const r = ports.get(), t = r.tasks.find(t => t.id === task.id), a = t?.attempts.find(a => a.id === id);
                if (r.id !== runId || r.boardId !== boardId || t?.nodeId !== nodeId || t.kind !== kind || !a?.imageRequests?.some(q => q.id === requestId)) throw Error("原图片请求归属已变化，不能登记其他任务资产");
              },
              accepted: (requestId, ids) => record(r => recordAgentImageProviderTasks(r, task.id, id, requestId, ids)),
              progress: (requestId, count, complete) => record(r => recordAgentImageProgress(r, task.id, id, requestId, count, complete)),
              received: (requestId, count) => record(r => recordAgentImageResponse(r, task.id, id, requestId, count)),
              assets: (requestId, assetIds) => record(r => {
                const next = registerAgentImageRequestAssets(r, task.id, id, requestId, assetIds);
                return isAgentPaidImageTask(task.kind, task.data) ? next : { ...next, tasks: next.tasks.map(t => t.id !== task.id ? t : { ...t, attempts: t.attempts.map(a => a.id !== id ? a : { ...a, assetIds: a.imageRequests!.flatMap(q => q.assetIds ?? []) }) }) };
              }),
              failed: (requestId, code, error) => record(r => failAgentImageRequest(r, task.id, id, requestId, code, Date.now(), error)),
            };
          }
        }, signal, async job => {
          if (!attemptId) throw Error("服务回执没有本轮提交意图，禁止认领");
          await patch(task.id, t => {
            const attempt = t.attempts.find(a => a.id === attemptId);
            if (!attempt || attempt.providerJob && (attempt.providerJob.host !== job.host || attempt.providerJob.id !== job.id)) throw Error("远端回执与本轮任务不一致");
            return { ...t, attempts: t.attempts.map(a => a.id === attemptId ? { ...a, providerJob: job } : a) };
          }, job.cancellation ? job.cancellation.message : "已持久化 ComfyUI 任务 ID；恢复仅查询原任务");
        });
        if (result.status !== 'done' && result.status !== 'blocked' && (isAgentImageRequestTask(task.kind, task.data) || isAgentMultiStage(task.kind))) {
          const rejection = getImageRequestRejection(result.imageRequestError), requests = ports.get().tasks.find(t => t.id === task.id)?.attempts.find(a => a.id === attemptId)?.imageRequests;
          // 已有成功图片时不能重做整批；只有全部请求均明确未受理才沿原有限重试。
          const rejected = !!rejection && !!requests?.length && requests.every(r => r.status === 'failed' && r.errorCode === 'provider-rejected' && r.providerTaskIds === undefined && r.providerAcceptedAt === undefined && r.respondedAt === undefined && r.outputCount === undefined && r.responseComplete === undefined && r.assetIds === undefined);
          // 原图片已收齐后的确定性输出门禁不是传输未知；付费派生原本禁止自动重试。
          const rejectedOutput = result.contentRejected === true && isAgentPaidImageTask(task.kind, task.data) && !!requests?.length && requests.every(r => r.status === 'done');
          result = { ...result, status: rejected || rejectedOutput ? 'failed' : 'unknown', ...(rejected ? { error: rejection!.reason } : {}) };
        }
        modelResponseText = result.modelResponseText;
        const currentInspection = await assertCurrent();
        if (result.status === "done" && result.outputFingerprint && currentInspection.previousOutputFingerprint && result.outputFingerprint !== currentInspection.previousOutputFingerprint) throw Error("输出在检查后变化；旧结果不能绑定新指纹");
        if (task.kind === "llmText" && task.textContract && result.status === "done") {
          if (!attemptId || result.outputs.length !== 1 || result.outputs[0].length > 60000) throw Error("正文候选与本轮唯一提交不匹配或过长");
          reviewPending = true;
          await patch(task.id, t => {
            assertOwnership(ports.get());
            return { ...t, contentReviewPending: true, outputFingerprint: result.outputFingerprint,
              attempts: t.attempts.map(a => a.id === attemptId ? { ...a, status: "done", finishedAt: a.finishedAt ?? Date.now(), textOutput: result.outputs[0], outputFingerprint: result.outputFingerprint, assetIds: result.assetIds, ...(result.modelResponseText !== undefined ? { modelResponseText: result.modelResponseText } : {}) } : a) };
          }, resumeReview ? "恢复已保存正文的审核；不提交新生成" : "已持久化本轮原始正文候选，尚未通过内容审核");
          if (admission && !resumeReview) {
            await assertCurrent();await finishLease("terminal");
            await admissionCurrent(task, inspection);
            const next = await acquire(task, inspection, "review");
            if (next.kind === "waiting") {
              await patch(task.id, t => ({ ...t, status: "pending", error: next.reason }), "审核准入等候；保留原正文候选，不重新生成");
              return;
            }
            lease = next.lease;intentWriteStarted = false;
            await admissionCurrent(task, inspection);
          }
          if (!ports.review) throw Error("正文合同缺少内容审核端口，不能标为成功");
          result = await ports.review(task, result, async request => {
            await assertCurrent();
            const id = crypto.randomUUID();
            if (admission) await markIntent(id);
            if (lease) intentWriteStarted = true;
            await patch(task.id, t => {
              assertOwnership(ports.get());assertBudget(ports.get());
              const a = t.attempts.find(a => a.id === attemptId)!;
              if (explicitResume) {
                const input = ownedTextRequest(ports.get(), t, request);
                if (explicitUsed || explicitCount === undefined || (a.contentReviews?.length ?? 0) !== explicitCount || reviewSourceKey(t, explicitCount) !== explicitSource || input?.candidateText !== a.textOutput
                  || JSON.stringify(request?.contractSnapshot) !== JSON.stringify(t.textContract)) throw Error("本次显式继续仅允许原候选一次同范围审核");
                if (wrapperRequested) assertAgentBibleReviewSource(ports.get(), t.id, a.id, a.textOutput!, input?.bibleReviewSource);
                if (scriptRequested) assertAgentScriptDefaultReviewSubmit(ports.get(),t,scriptIntent.intentId,request);
                if (narrativeRequested) assertAgentScriptNarrativeReviewSubmit(ports.get(),t,narrativeIntent.intentId,request);
                explicitUsed = true; explicitRequest = JSON.stringify(request);
              } else if ((a.contentReviews?.length ?? 0) >= initial.limits.maxRetries + 1) throw Error("本候选审核达到重试上限，保留待审；不重新生成正文");
              const review: NonNullable<AgentTaskAttempt["contentReviews"]>[number] = { id, startedAt: Date.now(), status: "submitted", model: inspection.model, estimatedCost: inspection.estimatedCost, ...(request ? { request } : {}) };
              if (admission) attemptedReview = structuredClone(review);
              return { ...t, attempts: t.attempts.map(a => a.id === attemptId ? { ...a, contentReviews: [...(a.contentReviews ?? []), review] } : a) };
            }, explicitResume ? narrativeRequested ? '本次真实用户允许调整审核再复审一次；程序先验机械格式，仅同候选一次实际剧情审核，原两次false保留并占原总预算' : scriptRequested ? '用户显式纠正剧本默认审核职责；仅同一候选一次真实复审，原false与声明保留并占原总预算' : wrapperRequested ? "用户显式纠正新Bible程序外壳审核范围；仅原候选一次真实审核，原false保留并占原总预算" : "用户显式继续已保存正文的空审核；本次仅一次，沿原总调用预算，不增加自动重试" : "已持久化正文审核提交意图；占用同一总调用预算");
            reviewId = id;await assertCurrent();
          }, signal);
          await assertCurrent();
          reviewPending = false;
        }
        const quality = result.quality ?? [{ rule: "output", passed: result.outputs.length > 0, evidence: result.outputs.length ? "执行端口返回输出" : "本轮未返回有效输出" }];
        const unresolvedImages = (isAgentImageRequestTask(task.kind, task.data) || isAgentMultiStage(task.kind)) && ports.get().tasks.find(t => t.id === task.id)!.attempts.some(pendingAgentImageRequests);
        const status = unresolvedImages ? "needs_review" : result.status === "done" ? quality.some(q => !q.passed && q.severity !== "warning") ? "needs_review" : "succeeded" : result.status === "unknown" ? "needs_review" : result.status === "blocked" ? "blocked" : "failed";
        if (task.kind !== "prompt" && task.kind !== "note" && result.status === "done" && !attemptId) throw Error("执行器没有记录本轮提交，不能采用旧结果");
        await patch(task.id, t => {
          assertOwnership(ports.get());
          return { ...t, status, quality, contentReviewPending: false, error: result.error, outputAssetIds: status === "succeeded" ? result.assetIds ?? [] : t.outputAssetIds, outputFingerprint: result.outputFingerprint,
            ...(['prompt','note'].includes(t.kind)&&status==='succeeded'&&result.outputFingerprint&&t.inputSignature?{acceptedStaticText:{text:result.outputs[0],inputSignature:t.inputSignature,outputFingerprint:result.outputFingerprint,acceptedAt:Date.now(),source:'canvas-static' as const}}:{}),
            attempts: t.attempts.map(a => a.id === attemptId ? { ...a, status: unresolvedImages ? "unknown" as const : result.status, finishedAt: Date.now(), assetIds: a.imageRequests ? isAgentMultiStage(t.kind) ? [...new Set([...a.imageRequests.flatMap(q => q.assetIds ?? []), ...(result.assetIds ?? [])])] : isAgentPaidImageTask(task.kind, task.data) ? result.assetIds : a.imageRequests.flatMap(q => q.assetIds ?? []) : result.assetIds, outputFingerprint: result.outputFingerprint, error: result.error, ...(result.modelResponseText !== undefined ? { modelResponseText: result.modelResponseText } : {}), ...(result.derived ? { derived: result.derived } : {}), ...(task.textContract ? { contentChecks: quality } : {}), ...(a.contentReviews ? { contentReviews: a.contentReviews.map(v => v.id === reviewId ? { ...v, status: "done", finishedAt: Date.now(), checks: quality, responseText: result.contentReviewResponse } : v) } : {}) } : a) };
        }, status === "succeeded" ? "本轮输出检查通过" : result.error ?? "输出需要审阅");
        // 最终账本保存是异步边界；保存期间发生的用户换图/改稿也必须使本次成功失效。
        const committed = await assertCurrent();
        if (result.outputFingerprint && committed.previousOutputFingerprint && result.outputFingerprint !== committed.previousOutputFingerprint) throw Error("保存检查结论期间候选已变化，不能保留旧成功状态");
        if (lease) await finishLease(unresolvedImages || result.status === "unknown" || result.status === "blocked" && intentWriteStarted ? "unknown" : intentWriteStarted ? "terminal" : "unsubmitted");
        // 只重试供应商明确失败；未知、取消、文件失败、人工变更都不会自动补跑。
        const updated = ports.get().tasks.find(t => t.id === task.id)!;
        if (task.kind !== "svgDraw" && !isAgentMultiStage(task.kind) && !explicitResume && !isAgentPaidImageTask(task.kind, task.data) && !unresolvedImages && result.contentRejected && status === "needs_review" && updated.attempts.length <= ports.get().limits.maxRetries && !signal.aborted) {
          await patch(task.id, t => ({ ...t, status: "pending", error: "内容硬约束未过，按已授权重试上限定点修正" }), "违规候选保留；仅重做当前正文，不运行下游");
        }
        if (task.kind !== "svgDraw" && !isAgentMultiStage(task.kind) && !explicitResume && !isAgentPaidImageTask(task.kind, task.data) && status === "failed" && result.status === "failed" && updated.attempts.length <= ports.get().limits.maxRetries && !signal.aborted) {
          await new Promise<void>(resolve => { const done = () => { clearTimeout(backoff); signal.removeEventListener("abort", done); resolve(); }; const backoff = setTimeout(done, Math.min(1000 * 2 ** (updated.attempts.length - 1), 8000)); signal.addEventListener("abort", done, { once: true }); });
          if (!signal.aborted) await patch(task.id, t => ({ ...t, status: "pending" }), "明确失败后的受限重试");
        }
      } catch (e) {
        if (agentCallLimitMessage(message(e))) callLimitBlocked = true;
        if (agentCostLimitMessage(message(e))) costLimitBlocked = true;
        if (lease) { try { await finishLease(intentWriteStarted || lease.phase !== "reserved" ? "unknown" : "unsubmitted"); } catch { /* 保存失败继续保守持有，不从另一账本推断可退款。 */ } }
        const error = message(e);
        if (admission) {
          const live = ports.get(), owned = live.tasks.find(t => t.id === task.id);
          if (live.id !== runId || live.boardId !== boardId || live.revision !== revision || owned?.nodeId !== nodeId || owned.kind !== kind) return;
          // 原primary可能已有意图；后续错误保存不能用尚未公开的旧live把同id回执/计数抹掉。
          attemptId ??= attemptedReceipt?.id;reviewId ??= attemptedReview?.id;
          if (attemptedReceipt || attemptedReview) await patch(task.id, t => {
            const attempts = attemptedReceipt && !t.attempts.some(a => a.id === attemptedReceipt!.id) ? [...t.attempts, { ...attemptedReceipt, status: "unknown" as const, error, finishedAt: Date.now() }] : t.attempts;
            return { ...t, attempts: attempts.map(a => a.id === attemptId && attemptedReview && !(a.contentReviews ?? []).some(v => v.id === attemptedReview!.id) ? { ...a, contentReviews: [...(a.contentReviews ?? []), { ...attemptedReview, status: "unknown" as const, error, finishedAt: Date.now() }] } : a) };
          });
        }
        const reviewResponse = (e as { contentReviewResponse?: string })?.contentReviewResponse;
        const responseText = modelResponseText ?? (e as { modelResponseText?: string })?.modelResponseText;
        await patch(task.id, t => ({ ...t, status: attemptId ? "needs_review" : signal.aborted ? "pending" : "blocked", contentReviewPending: reviewPending || t.contentReviewPending, error,
          attempts: t.attempts.map(a => a.id === attemptId ? { ...(a.status === "submitted" ? { ...a, status: "unknown" as const, error, finishedAt: Date.now() } : a), ...(typeof responseText === "string" && ports.get().id === runId && ports.get().boardId === boardId && t.nodeId === nodeId && t.kind === kind && a.signature === inspection.signature && a.modelResponseText === undefined ? { modelResponseText: responseText } : {}), ...(a.contentReviews ? { contentReviews: a.contentReviews.map(v => v.id === reviewId && v.status === "submitted" ? { ...v, status: "unknown" as const, error, finishedAt: Date.now(), ...(typeof reviewResponse === "string" ? { responseText: reviewResponse } : {}) } : v) } : {}) } : a) }), error);
      }
      } finally {
        // 包括显式续审同步预检；任何已取得但尚未写旧意图的lease都走同一退出边界。
        if (lease) try { await finishLease(intentWriteStarted || lease.phase !== "reserved" ? "unknown" : "unsubmitted"); } catch { /* 不确定保存仍持有，不自动退款。 */ }
      }
    };
    while (!signal.aborted) {
      let run = ports.get();
      if (run.status !== "running") break;
      let startedOne = false, waiting = false, earliest: number | undefined;
      for (const task of [...run.tasks].sort((a, b) => (b.priority ?? 50) - (a.priority ?? 50))) {
        if (isAgentTaskDisposed(run,task.id)) continue;
        if (ports.scope && !ports.scope.includes(task.id)) continue;
        if (signal.aborted || active.size >= run.limits.maxParallel) break;
        if (active.has(task.id) || terminal.has(task.status) || !task.dependsOn.every(id => ports.get().tasks.find(t => t.id === id)?.status === "succeeded")) continue;
        let inspection: AgentStepInspection;
        try { if (ports.prepare && !await ports.prepare(task, signal)) { waitingForPreparation = true; break; } inspection = await ports.inspect(ports.get().tasks.find(t => t.id === task.id)!); } catch (e) { await patch(task.id, t => ({ ...t, status: "blocked", error: message(e) }), message(e)); continue; }
        costInspections.set(task.id, inspection);
        run = ports.get();
        if ([...active.values()].filter(a => a.resource === inspection.resource).length >= run.limits.perModelParallel) continue;
        if (unknownCost(inspection) && !run.limits.allowUnknownCost) { await patch(task.id, t => ({ ...t, status: "waiting_approval", error: "费用未知，需明确允许并限制调用数" })); continue; }
        // 在整步开始前为本步图片子请求/正文审核留足次数，避免生成后因没次数无法审核。
        // 活动任务只预留尚未入账的部分；并发任务不能共同消费同一份剩余额度。
        const stepCalls = agentStepCallCount(task, inspection), reservedCalls = [...active.entries()].reduce((n, [id, row]) => {
          const live = run.tasks.find(t => t.id === id)!;
          return n + Math.max(0, row.calls - (agentCallCount({ tasks: [live] } as AgentRuntimeRun) - row.baseCalls));
        }, 0);
        if (agentCallCount(run) + reservedCalls + stepCalls > run.limits.maxCalls) {
          if (!active.size) { callLimitBlocked = true; break; }
          continue;
        }
        const stepCost = (inspection.estimatedCost ?? 0) * (task.kind === 'llmText' && task.textContract && !task.contentReviewPending ? 2 : 1) + (inspection.region?.estimatedCost ?? 0);
        const reservedCost = [...active.entries()].reduce((sum, [id, row]) => sum + Math.max(0, row.cost - (agentReservedCost({ tasks: [run.tasks.find(t => t.id === id)!] } as AgentRuntimeRun) - row.baseCost)), 0);
        if (agentReservedCost(run) + reservedCost + stepCost > run.limits.maxCost + 1e-8) {
          if (!active.size) { await patch(task.id, t => ({ ...t, status: "blocked", error: AGENT_COST_LIMIT_ERROR })); costLimitBlocked = true; break; }
          continue;
        }
        let acquired: AgentAdmissionLease | undefined;
        if (admission && task.kind !== "prompt" && task.kind !== "note" && (!isAgentDerivedKind(task.kind) || inspection.admissionIdentity)) {
          try {
            const source = JSON.stringify([inspection.signature, inspection.resource, inspection.estimatedCost, inspection.admissionIdentity]);
            if (waitingSources.has(task.id) && waitingSources.get(task.id) !== source) throw Error("等待期间输入或模型已变化，请重新审阅");
            waitingSources.set(task.id, source);
            await admissionCurrent(task, inspection);
            const decision = await acquire(task, inspection, task.contentReviewPending ? "review" : "generate");
            if (decision.kind === "waiting") {
              waiting = true;if (decision.notBefore !== undefined) earliest = Math.min(earliest ?? Infinity, decision.notBefore);
              if (ports.get().tasks.find(t => t.id === task.id)?.error !== decision.reason) await patch(task.id, t => ({ ...t, error: decision.reason }));
              continue;
            }
            acquired = decision.lease;
            await admissionCurrent(task, inspection);
          } catch (e) {
            // deadline可能先于timer回调到达；等候到期仍按原暂停边界结束，不伪造失败任务。
            if (Date.now() >= deadlineAt) controller.abort(Error("达到运行时间上限"));
            if (acquired) try { await admission.finish(acquired, "unsubmitted"); } catch { /* 凭证不确定时不释放。 */ }
            if (agentCostLimitMessage(message(e))) costLimitBlocked = true;
            if (!signal.aborted) await patch(task.id, t => ({ ...t, status: "blocked", error: message(e) }), message(e));
            continue;
          }
        }
        // launch 在第一个 await 前还未落盘，占位先进入 active 避免重复启动。
        const promise = launch(task, inspection, acquired).catch(e => { fatal = e; controller.abort(e); }).finally(() => active.delete(task.id));
        active.set(task.id, { promise, resource: inspection.resource, calls: stepCalls, baseCalls: agentCallCount({ tasks: [task] } as AgentRuntimeRun), cost: stepCost, baseCost: agentReservedCost({ tasks: [task] } as AgentRuntimeRun) }); startedOne = true;
      }
      if ((callLimitBlocked || costLimitBlocked) && !active.size || !active.size && !waiting) break;
      if (waiting || !startedOne || active.size >= ports.get().limits.maxParallel) {
        const wakes = [...active.values()].map(a => a.promise);
        if (waiting) wakes.push(admission!.wait(signal, deadlineAt, earliest).catch(e => { controller.abort(e); }));
        await Promise.race(wakes);
      }
    }
    await Promise.allSettled([...active.values()].map(a => a.promise));
    if (fatal) throw fatal;
    if (costLimitBlocked && !ports.estimateCost) for (const task of ports.get().tasks.filter(t => !isAgentTaskDisposed(ports.get(), t.id) && !['succeeded', 'canceled'].includes(t.status))) {
      try { costInspections.set(task.id, await ports.inspect(task)); } catch { /* 未知部分仍沿原预检，不猜费用。 */ }
    }
    await ports.change(r => { assertAdmissionScope(r);const settled: AgentRuntimeRun = { ...r, elapsedMs: (r.elapsedMs ?? 0) + Date.now() - started, activeSince: undefined,
      status: r.status === "canceled" ? "canceled" : signal.aborted || r.status === "paused" ? "paused" : r.tasks.every(t => t.status === "succeeded") ? "succeeded" : r.tasks.some(t => t.status === "waiting_approval") ? "waiting_approval" : r.tasks.some(t => t.status === "needs_review") ? "needs_review" : ports.scope ? "paused" : "failed",
      tasks: ports.scope || waitingForPreparation ? r.tasks : r.tasks.map(t => !isAgentTaskDisposed(r,t.id) && !terminal.has(t.status) && t.dependsOn.some(id => r.tasks.find(d => d.id === id)?.status !== "succeeded") ? { ...t, status: "blocked", error: "等待失败、待审或已取消的前置任务" } : t),
      events: [...r.events, event(signal.aborted ? "执行已停止；已提交结果须核对，未提交任务可恢复" : "本轮调度结束，保留全部有效中间产物")].slice(-500),
    }; if (costLimitBlocked && settled.status !== 'canceled') return pauseAgentCostLimit(settled, 'budget-exhausted', ports.estimateCost?.(settled) ?? agentRemainingCostEstimate(settled, task => costInspections.get(task.id) ?? { estimatedCost: null }));
    return callLimitBlocked && settled.status !== 'canceled' ? pauseAgentCallLimit(settled, 'budget-exhausted', ports.estimateCalls?.(settled)) : settled; });
  } finally {
    clearTimeout(timer); outerSignal.removeEventListener("abort", stop);
  }
}
