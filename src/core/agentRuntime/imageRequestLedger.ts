import { isAgentImageSentParameters } from "../services/imageRequestOptions";
import { isAgentImageRequestTask } from "./derivedCapabilities/index";
import { isAgentMultiStage } from './multiStepPolicy';
import { AGENT_CALL_LIMIT_ERROR } from './callLimitPolicy';
import { isDefiniteImageRequestRejection } from '../imageRequestOutcome';
import type { AgentImageRequestReceipt, AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt } from "../types";

const fields = new Set(["schemaVersion", "id", "runId", "boardId", "taskId", "nodeId", "attemptId", "revision", "sequence", "protocol", "requestSha256", "requestedImages", "startedAt", "estimatedCost", "status", "respondedAt", "finishedAt", "outputCount", "assetIds", "errorCode", "providerTaskIds", "providerAcceptedAt", "responseComplete", "sentParameters"]);
const errorCodes = new Set(["request-error", "canceled", "persistence-error", "interrupted", "provider-rejected"]);
const need = (value: unknown, message: string): void => { if (!value) throw Error("图片请求账本：" + message); };
const id = (value: unknown) => typeof value === "string" && !!value.trim() && value.length <= 256 && !/[\u0000-\u001f]/u.test(value);
const integer = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const time = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b))) : v);

/** 总控模型次数已计入planningCalls；质检仅实际模型意图计数，本地证据不占模型调用。 */
type AgentBudgetRun = Pick<AgentRuntimeRun, "tasks"> & { planningCalls?: number; goalSupervisor?: { receipts: Array<{ estimatedCost: number | null }> }; goalLifecycle?: { reviews: Array<{ model: string; estimatedCost: number | null }> } };
const lifecycleModelReviews = (run: AgentBudgetRun) => (run.goalLifecycle?.reviews ?? []).filter(r => r.model !== "local-evidence");
/** 第一笔子请求替代父占位；未知意图继续占用预算，不因重开退还。 */
export const agentCallsWithImageRequests = (run: AgentBudgetRun) => (run.planningCalls ?? 0) + lifecycleModelReviews(run).length + run.tasks.reduce((sum, task) => sum + task.attempts.reduce((n, attempt) => n + Math.max(1, attempt.imageRequests?.length ?? 0, attempt.svgDrawCalls ?? 0) + (attempt.regionRequest ? 1 : 0) + (attempt.contentReviews?.length ?? 0), 0), 0);
/** 统一执行、总控与媒体质检成本；每种实际请求只计一次，不把父预留与子项叠加。 */
export const agentCostWithImageRequests = (run: AgentBudgetRun) => (run.goalSupervisor?.receipts ?? []).reduce((n, r) => n + (r.estimatedCost ?? 0), 0) + lifecycleModelReviews(run).reduce((n, r) => n + (r.estimatedCost ?? 0), 0) + run.tasks.reduce((sum, task) => sum + task.attempts.reduce((n, attempt) => n + Math.max(attempt.estimatedCost ?? 0, (attempt.imageRequests ?? []).reduce((c, request) => c + (request.estimatedCost ?? 0), 0)) + (attempt.regionRequest?.estimatedCost ?? 0) + (attempt.contentReviews ?? []).reduce((c, review) => c + (review.estimatedCost ?? 0), 0), 0), 0);

export function validateAgentImageRequests(runs: AgentRuntimeRun[]): void {
  const used = new Set<string>();
  for (const run of runs) for (const task of run.tasks) for (const attempt of task.attempts) {
    if (attempt.svgDrawCalls !== undefined) need(task.kind === "svgDraw" && integer(attempt.svgDrawCalls, 1, 2), "矢量绘制请求次数无效");
    if (attempt.imageRequests === undefined) continue;
    if (attempt.imageRequestCount !== undefined) need(isAgentMultiStage(task.kind) && integer(attempt.imageRequestCount, 0, 16), "多阶段图片请求上限无效");
    const requests = attempt.imageRequests, assets = new Set<string>(), providerIds = new Set<string>();
    need((isAgentImageRequestTask(task.kind, task.data) || isAgentMultiStage(task.kind)) && Array.isArray(requests) && requests.length > 0 && requests.length <= 16, "仅图片attempt可持有1–16笔请求，旧记录不补造空数组");
    for (const [index, request] of requests.entries()) {
      need(request && typeof request === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(request)) && Object.keys(request).every(key => fields.has(key)), "回执字段无效或包含未授权正文/凭据");
      need(request.schemaVersion === 1 && id(request.id) && !used.has(request.id), "版本或请求ID无效/重复"); used.add(request.id);
      need(request.runId === run.id && request.boardId === run.boardId && request.taskId === task.id && request.nodeId === task.nodeId && request.attemptId === attempt.id, "请求不属于原run/task/node/attempt");
      need(integer(request.revision, 1, run.revision) && request.sequence === index + 1, "原修订或连续请求序号不符");
      need(typeof request.protocol === "string" && /^(?:openai|gemini|codex|mock|custom:[A-Za-z0-9_-]{1,80})$/u.test(request.protocol) && typeof request.requestSha256 === "string" && /^[a-f0-9]{64}$/u.test(request.requestSha256) && integer(request.requestedImages, 1, 16), "实际协议/请求SHA或图片数量无效");
      need(request.sentParameters === undefined || isAgentImageSentParameters(request.sentParameters), "实际提交参数含未授权字段或值无效");
      need(request.estimatedCost === null || typeof request.estimatedCost === "number" && Number.isFinite(request.estimatedCost) && request.estimatedCost >= 0, "请求成本预留无效");
      need(time(request.startedAt) && ["submitted", "receiving", "received", "done", "unknown", "failed"].includes(request.status), "请求时间/状态无效");
      need(request.respondedAt === undefined || time(request.respondedAt), "响应时间无效");
      need(request.finishedAt === undefined || time(request.finishedAt), "结束时间无效");
      need(request.outputCount === undefined || integer(request.outputCount, 0, 256), "响应图片数量无效");
      need(request.errorCode === undefined || errorCodes.has(request.errorCode), "只记录有界错误分类，不保存provider正文");
      need(request.responseComplete === undefined || typeof request.responseComplete === 'boolean', '响应完成标记无效');
      need(request.responseComplete === undefined || request.outputCount !== undefined && request.respondedAt !== undefined, '部分/最终响应标记缺实际数量和时间');
      if (request.providerTaskIds !== undefined || request.providerAcceptedAt !== undefined) {
        need(Array.isArray(request.providerTaskIds) && request.providerTaskIds.length > 0 && request.providerTaskIds.length <= 16 && request.providerTaskIds.every(id) && new Set(request.providerTaskIds).size === request.providerTaskIds.length && time(request.providerAcceptedAt), '原任务ID集合/接收时间无效');
        for (const taskId of request.providerTaskIds!) { need(!providerIds.has(taskId), '本批不同POST不能认领同一远端任务ID');providerIds.add(taskId); }
      }
      if (request.status === "submitted") need(request.outputCount === undefined && request.respondedAt === undefined && request.finishedAt === undefined && request.assetIds === undefined && request.errorCode === undefined && request.responseComplete === undefined, "提交意图不能伪装已知结果");
      if (["receiving", "received", "done"].includes(request.status)) need(request.respondedAt !== undefined && request.outputCount !== undefined && request.errorCode === undefined, "已知响应缺原数量/响应时间");
      if (request.status === "received" || request.status === "receiving") need(request.finishedAt === undefined, "未完成图库归属不能标结束");
      if (request.status === 'receiving') need(request.responseComplete === false, '部分响应不能伪装最终数量');
      if (request.status === 'received' || request.status === 'done') need(request.responseComplete !== false, '尚未收齐全部任务响应不能标最终响应');
      if (["done", "unknown", "failed"].includes(request.status)) need(request.finishedAt !== undefined, "终态缺结束时间");
      if (["unknown", "failed"].includes(request.status)) need(request.errorCode !== undefined, "未知/失败缺分类");
      if (request.status === 'failed' && request.errorCode === 'provider-rejected') need(request.providerTaskIds === undefined && request.providerAcceptedAt === undefined && request.respondedAt === undefined && request.outputCount === undefined && request.responseComplete === undefined && request.assetIds === undefined, '同步未受理的拒绝不能包含已接收任务或结果');
      if (request.assetIds !== undefined) {
        need(Array.isArray(request.assetIds) && request.assetIds.length <= 256 && request.assetIds.every(id) && new Set(request.assetIds).size === request.assetIds.length && request.outputCount !== undefined && request.assetIds.length <= request.outputCount, "产物资产归属/数量无效");
        for (const assetId of request.assetIds) { need(!assets.has(assetId), "不同实际请求不能认领同一资产项"); assets.add(assetId); }
      }
      if (request.status === "done") need(Array.isArray(request.assetIds) && request.assetIds.length === request.outputCount, "未齐资产不能标完成");
    }
  }
}

/** updater前单独深拷贝；拒绝原地篡改时live与磁盘原历史均不变。 */
export function captureAgentImageRequestHistory(runs: AgentRuntimeRun[]) {
  return runs.flatMap(run => run.tasks.flatMap(task => task.attempts.map(attempt => ({ runId: run.id, taskId: task.id, attemptId: attempt.id, status: attempt.status, imageRequestCount: attempt.imageRequestCount, requests: attempt.imageRequests === undefined ? undefined : structuredClone(attempt.imageRequests) }))));
}
export function assertAgentImageRequestHistory(before: ReturnType<typeof captureAgentImageRequestHistory>, next: AgentRuntimeRun[]): void {
  const transitions: Record<AgentImageRequestReceipt["status"], AgentImageRequestReceipt["status"][]> = { submitted: ["submitted", "receiving", "received", "unknown", "failed"], receiving: ["receiving", "received", "unknown"], received: ["received", "done", "unknown"], unknown: ["unknown", "receiving", "received"], done: ["done"], failed: ["failed"] };
  const mutable = new Set(["status", "respondedAt", "finishedAt", "outputCount", "assetIds", "errorCode", "providerTaskIds", "providerAcceptedAt", "responseComplete"]), fixed = (r: AgentImageRequestReceipt) => canonical(Object.fromEntries(Object.entries(r).filter(([key]) => !mutable.has(key))));
  for (const run of next) for (const task of run.tasks) for (const attempt of task.attempts) {
    const old = before.find(row => row.runId === run.id && row.taskId === task.id && row.attemptId === attempt.id), prior = old?.requests ?? [], current = attempt.imageRequests ?? [];
    if (old) need(old.imageRequestCount === attempt.imageRequestCount, "原多阶段图片请求上限不可改写");
    need(current.length >= prior.length, "旧请求不可删除或缩短");
    for (const [index, a] of prior.entries()) {
      const b = current[index]; need(b && fixed(a) === fixed(b) && transitions[a.status].includes(b.status), "请求固定身份/成本/SHA/顺序或状态被回退");
      if (["done", "failed"].includes(a.status)) need(canonical(a) === canonical(b), "已知终态不可原位改写");
      if (a.providerTaskIds !== undefined) need(canonical(a.providerTaskIds) === canonical(b.providerTaskIds) && a.providerAcceptedAt === b.providerAcceptedAt, '已保存原任务ID集合/顺序/时间不可改写');
      if (a.outputCount !== undefined) {
        need(b.respondedAt === a.respondedAt && (a.responseComplete === false ? typeof b.outputCount === 'number' && b.outputCount >= a.outputCount : b.outputCount === a.outputCount && b.responseComplete !== false), "已知最终响应数量/时间不可改写，部分数量只可递增");
      }
      if (a.status === "unknown" && b.status === "unknown") need(canonical({ ...a, providerTaskIds: undefined, providerAcceptedAt: undefined }) === canonical({ ...b, providerTaskIds: undefined, providerAcceptedAt: undefined }), "未知请求只能补原接收ID，不能重复建立或改写占位");
      const ids = a.assetIds ?? []; need(ids.every((value, i) => b.assetIds?.[i] === value), "已登记资产只能依原顺序追加，不得改写或删除");
    }
    if (current.length > prior.length) {
      need(current.length === prior.length + 1 && (!prior.length || prior[prior.length - 1].status === "done"), "每次只允许追加一笔新请求，前笔必须先齐全落库");
      need(!old || old.status === "submitted", "不能为已完成旧attempt补造图片请求");
      need(current.slice(prior.length).every(r => r.status === "submitted"), "新请求必须先持久提交意图，不能直接写通过");
    }
  }
  for (const row of before) if (row.requests?.length && next.some(run => run.id === row.runId)) need(next.find(run => run.id === row.runId)?.tasks.find(task => task.id === row.taskId)?.attempts.some(attempt => attempt.id === row.attemptId), "存续任务不可删除持有原请求的attempt");
}
export function pendingAgentImageRequests(attempt: AgentTaskAttempt): boolean { return attempt.regionRequest?.status === "submitted" || attempt.regionRequest?.status === "unknown" || !!attempt.imageRequests?.some(r => ["submitted", "receiving", "received", "unknown"].includes(r.status)); }
export function recoverAgentImageRequests(attempt: AgentTaskAttempt): AgentImageRequestReceipt[] | undefined {
  return attempt.imageRequests?.map(request => ["submitted", "receiving"].includes(request.status) ? { ...request, status: "unknown", finishedAt: Date.now(), errorCode: "interrupted" } : request);
}

function owner(run: AgentRuntimeRun, taskId: string, attemptId: string) {
  const task = run.tasks.find(t => t.id === taskId), attempt = task?.attempts.find(a => a.id === attemptId);
  need(task && (isAgentImageRequestTask(task.kind, task.data) || isAgentMultiStage(task.kind)) && attempt, "原图片task/attempt不存在"); return { task: task!, attempt: attempt! };
}
function replace(run: AgentRuntimeRun, task: AgentRuntimeTask, attempt: AgentTaskAttempt, requests: AgentImageRequestReceipt[]): AgentRuntimeRun {
  const next = { ...run, tasks: run.tasks.map(t => t.id !== task.id ? t : { ...t, attempts: t.attempts.map(a => a.id !== attempt.id ? a : { ...a, imageRequests: requests }) }) };
  validateAgentImageRequests([next]); return next;
}
export function appendAgentImageRequest(run: AgentRuntimeRun, taskId: string, attemptId: string, request: Pick<AgentImageRequestReceipt, "protocol" | "requestSha256" | "requestedImages" | "estimatedCost" | "sentParameters">, requestId: string, now = Date.now()): AgentRuntimeRun {
  const { task, attempt } = owner(run, taskId, attemptId), old = attempt.imageRequests ?? [], multi = isAgentMultiStage(task.kind), count = Number(multi ? attempt.imageRequestCount : task.kind === "imageGen" ? task.data.count ?? 1 : 1);
  need(run.status === "running" && run.authorization?.revision === run.revision && task.status === "running" && task.attempts[task.attempts.length - 1]?.id === attemptId && attempt.status === "submitted", "原提交授权/当前attempt已变化，未发新请求");
  need(!old.length || old[old.length - 1].status === "done", "前一请求未知或图库尚未完成，保留待核对，禁止下一提交");
  need(integer(count, 1, 16) && request.requestedImages === (multi || request.protocol === "gemini" ? 1 : count) && old.length < (multi || request.protocol === "gemini" ? count : 1) && old.every(r => r.protocol === request.protocol), "实际提交数量/协议超出冻结计划");
  need(request.estimatedCost !== null || request.protocol === "codex" && multi || run.limits.allowUnknownCost, "费用未知，未创建请求意图");
  const receipt: AgentImageRequestReceipt = { schemaVersion: 1, id: requestId, runId: run.id, boardId: run.boardId, taskId, nodeId: task.nodeId, attemptId, revision: run.revision, sequence: old.length + 1, protocol: request.protocol, requestSha256: request.requestSha256, requestedImages: request.requestedImages, ...(request.sentParameters !== undefined ? { sentParameters: structuredClone(request.sentParameters) } : {}), estimatedCost: request.estimatedCost, startedAt: now, status: "submitted" };
  const next = replace(run, task, attempt, [...old, receipt]);
  need(Number.isSafeInteger(run.limits.maxCalls) && run.limits.maxCalls > 0 && agentCallsWithImageRequests(next) <= run.limits.maxCalls, AGENT_CALL_LIMIT_ERROR);
  need(Number.isFinite(run.limits.maxCost) && run.limits.maxCost >= 0 && agentCostWithImageRequests(next) <= run.limits.maxCost + 1e-8, "达到原费用预算上限，未创建新请求");
  return next;
}
function update(run: AgentRuntimeRun, taskId: string, attemptId: string, requestId: string, fn: (request: AgentImageRequestReceipt) => AgentImageRequestReceipt): AgentRuntimeRun {
  const { task, attempt } = owner(run, taskId, attemptId); need(attempt.imageRequests?.some(r => r.id === requestId), "当前attempt没有原请求ID");
  return replace(run, task, attempt, attempt.imageRequests!.map(r => r.id === requestId ? fn(r) : r));
}
export function recordAgentImageResponse(run: AgentRuntimeRun, taskId: string, attemptId: string, requestId: string, outputCount: number, now = Date.now()): AgentRuntimeRun {
  return update(run, taskId, attemptId, requestId, r => { need(["submitted", "received", "unknown"].includes(r.status) && r.responseComplete !== false, "原请求已结束或仅部分响应，不覆盖已知成果"); if (r.outputCount !== undefined) need(r.outputCount === outputCount, "同一原响应不能改变图片数量"); if (r.status === "received") return r; const { finishedAt: _finished, errorCode: _error, ...known } = r; return { ...known, status: "received", respondedAt: r.respondedAt ?? now, outputCount }; });
}
export function registerAgentImageRequestAssets(run: AgentRuntimeRun, taskId: string, attemptId: string, requestId: string, assetIds: string[], now = Date.now()): AgentRuntimeRun {
  return update(run, taskId, attemptId, requestId, r => { need(r.status === "receiving" || r.status === "received" || r.status === "done", "原请求尚无已知响应，不能认领图库结果"); const prior = r.assetIds ?? []; need(prior.every((value, i) => assetIds[i] === value), "已知资产不可删除或换序"); if (r.status === "done") { need(canonical(prior) === canonical(assetIds), "原完成资产不可替换"); return r; } return { ...r, assetIds: [...assetIds], status: r.status === "received" && assetIds.length === r.outputCount ? "done" : r.status, ...(r.status === "received" && assetIds.length === r.outputCount ? { finishedAt: now } : {}) }; });
}
export function failAgentImageRequest(run: AgentRuntimeRun, taskId: string, attemptId: string, requestId: string, errorCode: NonNullable<AgentImageRequestReceipt["errorCode"]>, now = Date.now(), error?: unknown): AgentRuntimeRun {
  return update(run, taskId, attemptId, requestId, r => {
    if (["done", "failed", "unknown"].includes(r.status)) return r;
    const rejected = errorCode === 'provider-rejected' && isDefiniteImageRequestRejection(error) && r.status === 'submitted' && r.providerTaskIds === undefined && r.respondedAt === undefined && r.outputCount === undefined && r.responseComplete === undefined && r.assetIds === undefined;
    return { ...r, status: rejected ? 'failed' : 'unknown', errorCode: errorCode === 'provider-rejected' && !rejected ? 'request-error' : errorCode, finishedAt: now };
  });
}

/** 接收完整远端任务集合仅关联原POST，不创建或补发任何任务。 */
export function recordAgentImageProviderTasks(run: AgentRuntimeRun, taskId: string, attemptId: string, requestId: string, ids: string[], now = Date.now()): AgentRuntimeRun {
  return update(run, taskId, attemptId, requestId, r => {
    need(r.status === 'submitted' || r.status === 'unknown', '原任务集合只能关联尚未开始接收的原请求');
    if (r.providerTaskIds) { need(canonical(r.providerTaskIds) === canonical(ids), '原任务集合不能换ID或换序');return r; }
    return { ...r, providerTaskIds: [...ids], providerAcceptedAt: now };
  });
}
export function recordAgentImageProgress(run: AgentRuntimeRun, taskId: string, attemptId: string, requestId: string, outputCount: number, complete: boolean, now = Date.now()): AgentRuntimeRun {
  return update(run, taskId, attemptId, requestId, r => {
    need(['submitted', 'receiving', 'received', 'unknown'].includes(r.status) && typeof complete === 'boolean', '原图片部分响应状态无效');
    if (r.outputCount !== undefined) need(r.responseComplete === false ? outputCount >= r.outputCount : complete && outputCount === r.outputCount, '部分数量不得回退，最终数量不得改写');
    const { finishedAt: _finished, errorCode: _error, ...known } = r;
    return { ...known, status: complete ? 'received' : 'receiving', responseComplete: complete, outputCount, respondedAt: r.respondedAt ?? now };
  });
}
