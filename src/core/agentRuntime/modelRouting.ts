import type { AgentRuntimeRun, AgentRuntimeTask, AgentTextModelSelection, AgentTextRequest, AgentTextRoutingCompletion, AgentTextRoutingPolicy, AgentTextRoutingSnapshot } from "../types";

type Fingerprint = (value: unknown) => string;
type Registry = Array<{ key: string; role: string; protocol: string; local?: boolean }>;
const same = (a: unknown, b: unknown, fingerprint: Fingerprint) => fingerprint(a) === fingerprint(b);
const key = (v: unknown): v is string => typeof v === "string" && v.length > 2 && v.length <= 512 && v.includes("::") && !/[\u0000-\u001f]/.test(v) && !["__proto__", "prototype", "constructor"].includes(v);
const list = (v: unknown, modelKeys = true): v is string[] => Array.isArray(v) && v.length <= 16 && new Set(v).size === v.length && v.every(x => modelKeys ? key(x) : typeof x === "string" && x.length > 0 && x.length <= 200 && !/[\u0000-\u001f]/.test(x) && !["__proto__", "prototype", "constructor"].includes(x));
const allowed = (s: AgentTextRoutingSnapshot) => s.candidates.filter(c => !s.policy.excludeKeys.includes(c.key) && !s.policy.excludeProviders.includes(c.key.split("::")[0]));
const count = (v: unknown): v is number => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 10000;

/** 本地协议也可能指向远程端点；自动0元名单只纳入明确回环地址。 */
export function isAgentLocalTextModel(card: { protocol: string; baseUrl: string }): boolean {
  if (!["ollama", "llamacpp"].includes(card.protocol)) return false;
  try { const u = new URL(card.baseUrl); return ["http:", "https:"].includes(u.protocol) && !u.username && !u.password && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname.toLowerCase()); } catch { return false; }
}

/** 只保存有限本地chat候选和本轮明确策略，不保存服务凭据或端点。 */
export function createAgentTextRouting(policy: AgentTextRoutingPolicy, registry: Registry, modelsSignature: string, fingerprint: Fingerprint): AgentTextRoutingSnapshot {
  if (!policy || policy.schemaVersion !== 1 || !list(policy.allowlist) || !policy.allowlist.length || !list(policy.excludeKeys) || !list(policy.excludeProviders, false) || !key(policy.planningModelKey) || policy.lockKey !== undefined && !key(policy.lockKey) || Object.keys(policy).some(k => !["schemaVersion", "planningModelKey", "allowlist", "lockKey", "excludeKeys", "excludeProviders"].includes(k))) throw Error("本轮自动选模名单、锁定或排除格式无效");
  const candidates = policy.allowlist.map(k => {
    const rows = registry.filter(c => c.role === "chat" && c.key === k);
    if (rows.length !== 1 || rows[0].local !== true || !["ollama", "llamacpp"].includes(rows[0].protocol)) throw Error("自动选择仅支持明确配置的回环本地0元chat模型，不能按未知费用选择远程/会员模型");
    return { key: k, protocol: rows[0].protocol as "ollama" | "llamacpp" };
  }).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const core = { schemaVersion: 1 as const, policy: structuredClone(policy), modelsSignature, candidates };
  const snapshot = { ...core, fingerprint: fingerprint(core) }, usable = allowed(snapshot);
  if (!usable.some(c => c.key === policy.planningModelKey) || policy.lockKey !== undefined && !usable.some(c => c.key === policy.lockKey)) throw Error("本轮规划或锁定模型不在可用名单，排除优先；未静默换模");
  return snapshot;
}
export function validateAgentTextRouting(snapshot: AgentTextRoutingSnapshot, fingerprint: Fingerprint) {
  const rebuilt = createAgentTextRouting(snapshot?.policy, snapshot?.candidates?.map(c => ({ ...c, role: "chat", local: true })) ?? [], snapshot?.modelsSignature, fingerprint);
  if (!same(rebuilt, snapshot, fingerprint) || typeof snapshot.modelsSignature !== "string" || !snapshot.modelsSignature) throw Error("本轮选模冻结名单或指纹已变化");
}
export function assertAgentTextRoutingTask(run: Pick<AgentRuntimeRun, "textRouting" | "designBinding">, task: Pick<AgentRuntimeTask, "kind" | "data" | "textContract">, media?: { images?: unknown[]; videos?: unknown[]; audios?: unknown[] }) {
  if (!run.textRouting) return;
  if (task.kind === "prompt" || task.kind === "note") return;
  if (task.kind !== "llmText" || task.data.op !== "custom" || !task.textContract || task.textContract.repair || run.designBinding || media && [media.images, media.videos, media.audios].some(v => v?.length)) throw Error("本轮自动选择首版仅支持纯文字custom正文；媒体、设计合同和字段修正不受支持");
}
function completion(run: AgentRuntimeRun, task: AgentRuntimeTask, attemptId: string, reviewId: string, fingerprint: Fingerprint): AgentTextRoutingCompletion | undefined {
  const a = task.attempts.find(a => a.id === attemptId), review = a?.contentReviews?.find(v => v.id === reviewId), selected = a?.request?.modelSelection;
  if (!selected || a?.status !== "done" || !a.modelResponseText || !a.textOutput?.trim() || review?.status !== "done" || !review.responseText?.trim() || !review.checks?.length || review.checks.some(q => !q.passed && q.severity !== "warning") || review.request?.modelSelection?.fingerprint !== selected.fingerprint) return;
  return { runId: run.id, taskId: task.id, attemptId, reviewId, key: selected.key, artifact: selected.artifact, fingerprint: fingerprint({ request: a.request, raw: a.modelResponseText, text: a.textOutput, review }) };
}
/** 只计同种正文且有新选择凭证及真实审核回执的完成记录；不代表同指令质量学习。 */
export function agentTextRoutingCompletions(runs: AgentRuntimeRun[], fingerprint: Fingerprint): AgentTextRoutingCompletion[] {
  const rows: AgentTextRoutingCompletion[] = [];
  for (const run of runs) for (const task of run.tasks) for (const a of task.attempts) {
    const r = a.contentReviews?.[a.contentReviews.length - 1];
    const item = r && completion(run, task, a.id, r.id, fingerprint); if (item) rows.push(item);
  }
  return [...new Map(rows.map(r => [`${r.runId}/${r.taskId}/${r.attemptId}/${r.reviewId}`, r])).values()].slice(-64);
}
const rank = (s: AgentTextRoutingSnapshot, statistics: AgentTextModelSelection["statistics"]) => {
  const rows = statistics.filter(row => allowed(s).some(c => c.key === row.key));
  if (s.policy.lockKey) return rows.find(r => r.key === s.policy.lockKey)?.key;
  return [...rows].sort((a, b) => a.knownBusy + a.assignedInRun - b.knownBusy - b.assignedInRun || (b.completedCount ?? 0) - (a.completedCount ?? 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))[0]?.key;
};
export function selectAgentTextModel(run: AgentRuntimeRun, task: AgentRuntimeTask, busySources: AgentTextModelSelection["busySources"], completions: AgentTextRoutingCompletion[], assigned: AgentRuntimeTask[], fingerprint: Fingerprint): AgentTextModelSelection {
  const routing = run.textRouting; if (!routing) throw Error("缺少本轮自动选模策略");
  validateAgentTextRouting(routing, fingerprint); assertAgentTextRoutingTask(run, task);
  const busy = [...new Map(busySources.filter(b => routing.candidates.some(c => c.key === b.key)).map(b => [b.nodeId, { ...b }])).values()].slice(0, 1000);
  const history = completions.filter(c => c.artifact === task.textContract!.kind && routing.candidates.some(v => v.key === c.key));
  const statistics = routing.candidates.map(c => ({ key: c.key, knownBusy: busy.filter(b => b.key === c.key).length, assignedInRun: assigned.filter(t => t.modelSelection?.key === c.key).length, completedCount: history.some(h => h.key === c.key) ? history.filter(h => h.key === c.key).length : null }));
  const selected = routing.candidates.find(c => c.key === rank(routing, statistics)); if (!selected) throw Error("本轮没有符合名单/锁/排除的文字模型，未调用备用服务");
  const core = { schemaVersion: 1 as const, selectorVersion: 1 as const, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, revision: run.revision, artifact: task.textContract!.kind, key: selected.key, protocol: selected.protocol, estimatedCost: 0 as const, costBasis: "local-protocol" as const, routingFingerprint: routing.fingerprint, busySources: busy, otherOccupancy: "unknown" as const, completions: structuredClone(history), statistics };
  return { ...core, fingerprint: fingerprint(core) };
}
export function assertAgentTextModelSelection(run: AgentRuntimeRun, task: AgentRuntimeTask, fingerprint: Fingerprint, media?: { images?: unknown[]; videos?: unknown[]; audios?: unknown[] }) {
  if (run.textRouting === undefined) { if (task.modelSelection !== undefined) throw Error("旧任务不能单边冒充自动选模凭证"); return; }
  validateAgentTextRouting(run.textRouting, fingerprint); assertAgentTextRoutingTask(run, task, media);
  if (task.kind === "prompt" || task.kind === "note") { if (task.modelSelection) throw Error("静态文字不应有模型选择凭证"); return; }
  const s = task.modelSelection, routing = run.textRouting;
  if (!s) throw Error("自动正文缺少冻结模型选择凭证");
  const { fingerprint: _fp, ...core } = s;
  if (s.schemaVersion !== 1 || s.selectorVersion !== 1 || s.runId !== run.id || s.boardId !== run.boardId || s.taskId !== task.id || s.nodeId !== task.nodeId || !Number.isInteger(s.revision) || s.revision < 1 || s.revision > run.revision || s.artifact !== task.textContract?.kind || s.key !== task.data.modelId || s.estimatedCost !== 0 || s.costBasis !== "local-protocol" || s.otherOccupancy !== "unknown" || s.routingFingerprint !== routing.fingerprint || s.fingerprint !== fingerprint(core) || !routing.candidates.some(c => c.key === s.key && c.protocol === s.protocol)) throw Error("自动正文模型、归属或冻结凭证已变化");
  if (!Array.isArray(s.busySources) || s.busySources.length > 1000 || new Set(s.busySources.map(b => b.nodeId)).size !== s.busySources.length || s.busySources.some(b => typeof b.nodeId !== "string" || !b.nodeId || !routing.candidates.some(c => c.key === b.key)) || !Array.isArray(s.completions) || s.completions.length > 64 || new Set(s.completions.map(c => `${c.runId}/${c.taskId}/${c.attemptId}/${c.reviewId}`)).size !== s.completions.length || !Array.isArray(s.statistics) || s.statistics.length !== routing.candidates.length) throw Error("本轮选择证据或有限候选统计无效");
  for (const c of routing.candidates) {
    const row = s.statistics.filter(v => v.key === c.key);
    if (row.length !== 1 || !count(row[0].knownBusy) || !count(row[0].assignedInRun) || row[0].completedCount !== null && !count(row[0].completedCount) || row[0].knownBusy !== s.busySources.filter(b => b.key === c.key).length || row[0].completedCount !== (s.completions.some(h => h.key === c.key) ? s.completions.filter(h => h.key === c.key).length : null)) throw Error("已知占用、本轮分配或可证明完成次数不一致");
  }
  if (rank(routing, s.statistics) !== s.key) throw Error("冻结选择不符合本轮锁/排除/排序规则");
}
export function withAgentTextModelSelection(request: AgentTextRequest, run: AgentRuntimeRun, task: AgentRuntimeTask): AgentTextRequest {
  if (!run.textRouting) return request;
  assertAgentTextRoutingTask(run, task);
  const s = task.modelSelection;
  if (!s || s.runId !== run.id || s.boardId !== run.boardId || s.taskId !== task.id || s.nodeId !== task.nodeId || s.key !== task.data.modelId || s.artifact !== task.textContract?.kind || s.routingFingerprint !== run.textRouting.fingerprint) throw Error("正文请求缺少同任务冻结选模来源");
  // 完整指纹/历史证据在Bridge提交守卫及Store保存意图时验证；纯请求层不依赖Store/模型配置。
  return { ...request, contractSnapshot: structuredClone(task.textContract), modelSelection: structuredClone(task.modelSelection), user: JSON.stringify({ ...JSON.parse(request.user), modelSelection: task.modelSelection }) };
}
export function validateAgentTextRoutingRecords(run: AgentRuntimeRun, runs: AgentRuntimeRun[], ports: { fingerprint: Fingerprint; renderCandidate: (request: AgentTextRequest, value: unknown) => string; parse: (raw: string) => unknown }) {
  const fp = ports.fingerprint;
  if (run.textRouting !== undefined) { validateAgentTextRouting(run.textRouting, fp); if (run.modelsSignature !== run.textRouting.modelsSignature) throw Error("自动选模与规划模型配置快照不一致"); }
  for (const task of run.tasks) {
    assertAgentTextModelSelection(run, task, fp);
    if (run.textRouting && (new Set(task.attempts.map(a => a.id)).size !== task.attempts.length || task.attempts.some(a => new Set(a.contentReviews?.map(r => r.id) ?? []).size !== (a.contentReviews?.length ?? 0)))) throw Error("自动正文attempt或审核ID重复，无法证明原回执归属");
    if (task.modelSelection) {
      const s = task.modelSelection;
      for (const c of s.completions) {
        const sourceRun = runs.find(r => r.id === c.runId), sourceTask = sourceRun?.tasks.find(t => t.id === c.taskId);
        const actual = sourceRun && sourceTask && completion(sourceRun, sourceTask, c.attemptId, c.reviewId, fp);
        if (!actual || !same(actual, c, fp) || c.artifact !== s.artifact) throw Error("选模完成次数缺少同种正文原始回执来源");
      }
      for (const c of run.textRouting!.candidates) if (s.statistics.find(v => v.key === c.key)!.assignedInRun !== run.tasks.slice(0, run.tasks.indexOf(task)).filter(t => t.modelSelection?.key === c.key).length) throw Error("本轮已分配数不是落图前任务顺序的冻结计数");
    }
    for (const a of task.attempts) for (const [request, review] of [[a.request, false], ...(a.contentReviews ?? []).map(r => [r.request, true])] as Array<[AgentTextRequest | undefined, boolean]>) {
      if (!run.textRouting) { if (request?.modelSelection !== undefined) throw Error("旧请求不能单边冒充新选模协议"); continue; }
      if (task.kind !== "llmText") continue;
      if (!request && a.status === "blocked" && !review) continue;
      if (!request || !same(request.modelSelection, task.modelSelection, fp)) throw Error("自动正文调用缺少同一冻结选择凭证");
      const input = JSON.parse(request.user), scope = input.scope, frozen = request.contractSnapshot;
      if (!same(input.modelSelection, task.modelSelection, fp) || !scope || scope.runId !== run.id || scope.boardId !== run.boardId || scope.taskId !== task.id || scope.nodeId !== task.nodeId || !Number.isInteger(scope.revision) || scope.revision < task.modelSelection!.revision || scope.revision > run.revision || !frozen || frozen.kind !== task.textContract?.kind || frozen.repair || request.repairBase || request.designLayoutProtocol !== undefined) throw Error("选模请求的作用域、合同或协议不一致");
      if (review) {
        const { skillScope: _skill, ...lean } = frozen;
        if (!same(input.currentContract, lean, fp) || input.candidateText !== a.textOutput || !same(a.request?.modelSelection, request.modelSelection, fp)) throw Error("自动审核未沿同一原稿/模型/冻结合同");
      } else if (request.outputKind !== frozen.kind || input.outputType !== frozen.kind || input.currentContract !== frozen.instruction) throw Error("自动生成请求与原文字合同不一致");
      if (a.status === "done" && !review && (typeof a.modelResponseText !== "string" || ports.renderCandidate(request, ports.parse(a.modelResponseText)) !== a.textOutput)) throw Error("自动正文原回包无法重建保存候选");
    }
  }
}
