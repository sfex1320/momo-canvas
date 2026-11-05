import { registerCapability } from "../capability/index";
import {isAgentMemberGroup,agentGroupMemberMode} from "../canvasTask/groupTraversal";
import type { CallerCtx, CapabilityDef, CapabilityResult } from "../capability/types";
import type { AgentRuntimeRun, AgentGroupInputPreview, AgentGroupInputAdoptionRecord, AgentGroupForeignSelection, AppNode, AgentInputRebindEdge } from "../types";

type Identity = { boardId: string; conversationId: string };
type State = { conversationId: string; linkedRunIds: readonly string[]; board: { loaded?: boolean; activeId: string; nodes: readonly AppNode[]; edges: readonly AgentInputRebindEdge[] }; runs: readonly AgentRuntimeRun[] };
type Inspection = { position: "before" | "after" | "committed" | "abandoned" | "conflict"; record: AgentGroupInputAdoptionRecord; reason?: string };
type Request = { runId: string; baseRevision: number; operation: "adopt" | "finish" | "abandon"; selection?: AgentGroupForeignSelection[]; transactionId?: string };
/** 只适配原组输入API；不提供写store、组CRUD、生成或自行批准端口。 */
export type AgentConversationGroupPorts = {
  identity: () => Identity | undefined; read: (ctx: CallerCtx) => Promise<State>; peek: () => State;
  watchIdentity?: (changed: () => void) => () => void;
  boardSignature: (run: AgentRuntimeRun) => string;
  preview: (runId: string, signal: AbortSignal, selection?: AgentGroupForeignSelection[]) => Promise<AgentGroupInputPreview>;
  apply: (preview: AgentGroupInputPreview, signal: AbortSignal, beforeApply: () => void) => Promise<AgentGroupInputAdoptionRecord>;
  inspect: (runId: string) => Promise<Inspection>;
  recover: (runId: string, action: "finish" | "abandon", signal: AbortSignal, beforeApply: () => void) => Promise<AgentGroupInputAdoptionRecord>;
  now?: () => number; nonce?: () => string;
};
const TTL = 600_000, MAX_HANDLES = 32;
const stable = (v: unknown) => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);
function fail(message: string): never { throw Error(message); }
function object(v: unknown, fields: string[]) { if (!v || typeof v !== "object" || Array.isArray(v) || ![Object.prototype, null].includes(Object.getPrototypeOf(v)) || Object.keys(v).some(k => !fields.includes(k))) fail("组工具参数含未知字段，不能传prepared、confirmed或原记录。"); return v as Record<string, unknown>; }
function id(v: unknown) { if (typeof v !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(v) || ["__proto__", "prototype", "constructor"].includes(v)) fail("请使用查询返回的真实稳定ID。"); return v; }
function revision(v: unknown) { if (!Number.isSafeInteger(v) || Number(v) < 1) fail("原版本无效，请重新查询。"); return Number(v); }
const text = (v: unknown) => String(v ?? "").replace(/data:[^\s]+|(?:https?|asset|file|blob):\/\/[^\s]+|[A-Za-z]:[\\/][^\r\n]+/giu, "[来源]").slice(0, 400);
const recordIdentity = (r: AgentGroupInputAdoptionRecord) => stable({ ...r, phase: undefined, finishedAt: undefined });
const preserved = (r: AgentRuntimeRun) => stable({ limits: r.limits, planningCalls: r.planningCalls, planningReceipts: r.planningReceipts, modelAdmission: r.modelAdmission, elapsedMs: r.elapsedMs, tasks: r.tasks.map(t => ({ id: t.id, attempts: t.attempts, outputAssetIds: t.outputAssetIds })) });
const belongs = (r: AgentRuntimeRun, s: State) => r.boardId === s.board.activeId && (r.conversationId === s.conversationId || s.linkedRunIds.includes(r.id) || r.tasks.some(t => s.board.nodes.some(n => n.id === t.nodeId && n.selected)));
function idle(r: AgentRuntimeRun) { if (!r.applied || r.applying || r.activeSince || ["running", "planning", "canceled"].includes(r.status) || r.tasks.some(t => t.status === "running" || t.attempts.some(a => ["submitted", "unknown"].includes(a.status) || a.contentReviews?.some(v => ["submitted", "unknown"].includes(v.status))))) fail("原任务未落图、仍在途、结果未知或已取消，未改变组输入。"); }
function validate(value: unknown): Request {
  const q = object(value, ["runId", "baseRevision", "operation", "selection", "transactionId"]), runId = id(q.runId), baseRevision = revision(q.baseRevision);
  if (!["adopt", "finish", "abandon"].includes(String(q.operation))) fail("组操作仅支持adopt/finish/abandon。");
  const operation = q.operation as Request["operation"];
  if (operation !== "adopt") { if (q.selection !== undefined) fail("恢复只续原同ID意图，不能重选组来源。"); return { runId, baseRevision, operation, transactionId: id(q.transactionId) }; }
  if (q.transactionId !== undefined) fail("新采用不能冒用旧事务ID。");
  let selection: AgentGroupForeignSelection[] | undefined;
  if (q.selection !== undefined) {
    if (!Array.isArray(q.selection) || q.selection.length > 32) fail("外部组选择超过原边界。");
    selection = q.selection.map(v => { const row = object(v, ["consumerTaskId", "groupId", "sources"]); if (!Array.isArray(row.sources) || !row.sources.length || row.sources.length > 64) fail("外部组必须逐项声明原来源。"); const sources = row.sources.map(v => { const s = object(v, ["runId", "taskId", "nodeId", "revision"]); return { runId: id(s.runId), taskId: id(s.taskId), nodeId: id(s.nodeId), revision: revision(s.revision) }; }); if (new Set(sources.map(s => s.nodeId)).size !== sources.length) fail("外部组来源重复。"); return { consumerTaskId: id(row.consumerTaskId), groupId: id(row.groupId), sources }; });
    if (new Set(selection.map(s => stable([s.consumerTaskId, s.groupId]))).size !== selection.length) fail("外部组消费者/组选择重复。");
  }
  return { runId, baseRevision, operation, ...(selection !== undefined ? { selection } : {}) };
}
/** 只列原物理组入边的元数据；原preview仍负责全部归属、成员组边界及真实文件核验。 */
function groups(s: State, run: AgentRuntimeRun) {
  return run.tasks.flatMap(task => {
    const incoming = s.board.edges.filter(e => e.target === task.nodeId && s.board.nodes.some(n => n.id === e.source && n.type === "group")).map(e => e.source);
    return [...new Set([...incoming, ...(task.groupInputs?.bindings.map(b => b.groupId) ?? [])])].map(groupId => {
      const root = s.board.nodes.find(n => n.id === groupId), foreignCandidates: AgentGroupForeignSelection["sources"] = [], seen = new Set<string>(), memberOutputModes: Array<{groupId:string;outputMode:"layer-members-v1"}> = []; let scopeError: string | undefined, count = 0;
      const visit = (group: AppNode, depth: number, disabled = false) => {
        if (depth > 4 || ++count > 16 || seen.has(group.id) || !isAgentMemberGroup(group)) { scopeError = "原普通组树不在有限范围，须原preview核对"; return; }
        seen.add(group.id);const mode=agentGroupMemberMode(group).outputMode;if(mode)memberOutputModes.push({groupId:group.id,outputMode:mode});
        for (const node of s.board.nodes.filter(n => n.parentId === group.id)) {
          if (seen.size > 64 || seen.has(node.id)) { scopeError = "原组成员重复或超界"; return; }
          if (node.type === "group") { visit(node, depth + 1, disabled || !!group.data.ignored); continue; } seen.add(node.id);
          if (disabled || group.data.ignored || node.data.ignored || node.type === "note" || run.tasks.some(t => t.nodeId === node.id)) continue;
          if (!["imageGen", "videoGen", "comfy"].includes(node.type ?? "")) continue;
          const owners = s.runs.flatMap(r => r.tasks.filter(t => t.nodeId === node.id).map(t => ({ r, t })));
          if (owners.length !== 1 || !owners[0].r.applied || owners[0].r.boardId !== run.boardId) { scopeError = "外部媒体缺唯一同板原归属"; continue; }
          const { r, t } = owners[0]; foreignCandidates.push({ runId: r.id, taskId: t.id, nodeId: node.id, revision: r.revision });
        }
      };
      if (incoming.includes(groupId) && root) { if (root.parentId || root.data.ignored) scopeError = "组输入根不是有效顶层普通组"; visit(root, 1); }
      return { consumerTaskId: task.id, groupId, name: text(root?.data.name ?? "普通组"), connected: incoming.includes(groupId), foreignCandidates, ...(memberOutputModes.length?{memberOutputModes}:{}), ...(scopeError ? { scopeError } : {}) };
    });
  });
}

export function createAgentConversationGroupTools(p: AgentConversationGroupPorts): CapabilityDef[] {
  const now = p.now ?? Date.now, nonce = p.nonce ?? (() => crypto.randomUUID());
  type Entry = { identity: Identity; signal: AbortSignal; request: Request; before: string; preserved: string; record: AgentGroupInputAdoptionRecord; preview?: AgentGroupInputPreview; expiresAt: number; prompt: string; phase: "preview" | "checking" | "applying" | "succeeded" | "failed" | "unknown"; result?: CapabilityResult };
  const handles = new Map<string, Entry>(), active = new Set<string>();
  const channel = (ctx: CallerCtx) => { if (ctx.channel !== "assistant" || !ctx.boardId || !ctx.signal) fail("组工具只接受原聊天、画布和本轮取消信号。"); ctx.signal.throwIfAborted(); };
  const read = async (ctx: CallerCtx, expected?: Identity) => { channel(ctx); const before = p.identity(), s = await p.read(ctx); channel(ctx); const current = p.identity(); if (!current || s.board.loaded === false || s.board.activeId !== ctx.boardId || s.board.activeId !== current.boardId || s.conversationId !== current.conversationId || before && stable(before) !== stable(current) || expected && stable(expected) !== stable(current)) fail("对话/画布或原记录已变化，未使用旧快照。"); return s; };
  const target = (s: State, runId: string, baseRevision?: number) => { const owners = s.runs.filter(r => r.id === runId), r = owners[0]; if (owners.length !== 1 || !r || !belongs(r, s) || baseRevision !== undefined && r.revision !== baseRevision) fail("原任务不属于本对话/明确选区，或原版本变化。"); return r; };
  const selected = (s: State) => s.board.nodes.filter(n => n.selected).map(n => n.id).sort();
  const snapshot = (s: State, r: AgentRuntimeRun) => { const ids = new Set(groups(s, r).flatMap(g => g.foreignCandidates.map(c => c.runId))); return stable({ run: r, boardSignature: p.boardSignature(r), selection: selected(s), foreignRuns: s.runs.filter(other => ids.has(other.id)) }); };
  const selection = (s: State, r: AgentRuntimeRun, q: Request) => { const metadata = groups(s, r); if (metadata.some(g => g.scopeError)) fail("组来源范围不完整，不能省略或猜测外部归属。"); const expected = metadata.flatMap(g => g.foreignCandidates.map(source => stable([g.consumerTaskId, g.groupId, source]))).sort(), actual = (q.selection ?? []).flatMap(g => g.sources.map(source => stable([g.consumerTaskId, g.groupId, source]))).sort(); if (stable(expected) !== stable(actual)) fail("外部组须逐consumer/group/source/version明确完整选择，不能省略、漏选或自动升级。"); };
  const entry = (handle: string, ctx: CallerCtx) => { channel(ctx); const e = handles.get(handle); if (!e || e.expiresAt <= now() || e.signal !== ctx.signal || stable(p.identity()) !== stable(e.identity) || ctx.boardId !== e.identity.boardId) fail("组预览句柄过期或不属于本对话/画布/本轮，未执行。"); return e; };
  const terminal = (s: State, e: Entry, reused = false) => {
    const run = target(s, e.request.runId); let found: AgentGroupInputAdoptionRecord | undefined; const ids = new Set<string>();
    for (let r = run.groupInputAdoption; r; r = r.previous) { if (ids.size >= 32 || ids.has(r.id)) fail("原组意图历史重复或超界"); ids.add(r.id); if (r.id === e.record.id) found = r; }
    const status = e.request.operation === "abandon" ? "abandoned" : "committed";
    if (!found || found.phase !== status || recordIdentity(found) !== recordIdentity(e.record) || found.runId !== run.id || found.boardId !== run.boardId || !Number.isFinite(found.finishedAt) || found.finishedAt! < found.preparedAt || run.revision < found.baseRevision + (status === "committed" ? 1 : 0)) fail("未读到原同ID完整terminal持久回执；结果待核对，禁止重投。");
    return { kind: "agent-group-adoption", operation: e.request.operation, status, runId: run.id, boardId: run.boardId, transactionId: found.id, baseRevision: found.baseRevision, revision: found.baseRevision + (status === "committed" ? 1 : 0), affectedTaskIds: [...found.affected], modelsAdded: 0, ...(reused ? { reused: true } : {}) };
  };
  const idSchema = { type: "string", minLength: 1, maxLength: 128 }, context: CapabilityDef<{ runId?: string }> = {
    id: "canvas.group_context", meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "核对原组输入", description: "只读当前对话/明确选中的原run、已连接普通组、逐consumer/group/source/version外部候选及原组事务inspect；metadata不代表采用批准。不创建组或任务。", risk: "read", inputSchema: { type: "object", properties: { runId: idSchema } },
    validate(v) { const q = object(v, ["runId"]); return q.runId === undefined ? {} : { runId: id(q.runId) }; }, confirm: () => ({ type: "none" }),
    async run(q, ctx) {
      const s = await read(ctx), values = q.runId ? [target(s, q.runId)] : s.runs.filter(r => belongs(r, s)); if (values.length > 32) fail("请使用明确runId读取原组上下文，未截断范围。"); const runs = [];
      for (const r of values) {
        const before = snapshot(s, r); let intent;
        if (r.groupInputAdoption) {
          const actual = await p.inspect(r.id), current = await read(ctx, { boardId: s.board.activeId, conversationId: s.conversationId });
          if (snapshot(current, target(current, r.id)) !== before || stable(actual.record) !== stable(r.groupInputAdoption)) fail("核对期间原组意图变化。");
          if (actual.position === "committed" && actual.record.phase === "committed") for (const old of handles.values()) if (old.phase === "unknown" && old.request.operation !== "abandon" && old.request.runId === r.id && old.record.id === actual.record.id && recordIdentity(old.record) === recordIdentity(actual.record) && stable(old.identity) === stable({ boardId: s.board.activeId, conversationId: s.conversationId })) { terminal(current, old); old.phase = "failed"; }
          intent = { transactionId: actual.record.id, phase: actual.record.phase, baseRevision: actual.record.baseRevision, position: actual.position, affectedTaskIds: [...actual.record.affected], ...(actual.reason ? { reason: text(actual.reason) } : {}) };
        }
        runs.push({ runId: r.id, baseRevision: r.revision, status: r.status, groups: groups(s, r), ...(intent ? { intent } : {}) });
      }
      const data = { boardId: s.board.activeId, verification: "metadata-only-preview-required", runs }; return { text: JSON.stringify(data), data };
    },
  };
  const preview: CapabilityDef<Request> = {
    id: "canvas.preview_group_inputs", meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "预览原组输入影响", description: "adopt仅采用已经手动编辑的原物理组；foreign须完整明确selection。finish/abandon仅预览原transactionId恢复，不重选来源。只返回本轮私有handle，不接prepared/confirmed，不生成。", risk: "read",
    inputSchema: { type: "object", required: ["runId", "baseRevision", "operation"], properties: { runId: idSchema, baseRevision: { type: "integer", minimum: 1 }, operation: { enum: ["adopt", "finish", "abandon"] }, transactionId: idSchema, selection: { type: "array", maxItems: 32, items: { type: "object", required: ["consumerTaskId", "groupId", "sources"], properties: { consumerTaskId: idSchema, groupId: idSchema, sources: { type: "array", minItems: 1, maxItems: 64, items: { type: "object", required: ["runId", "taskId", "nodeId", "revision"], properties: { runId: idSchema, taskId: idSchema, nodeId: idSchema, revision: { type: "integer", minimum: 1 } } } } } } } } }, validate, confirm: () => ({ type: "none" }),
    async run(q, ctx) {
      const s = await read(ctx), r = target(s, q.runId, q.baseRevision); idle(r); if (active.has(r.id) || q.operation === "adopt" && [...handles.values()].some(e => e.request.runId === r.id && e.phase === "unknown")) fail("原组操作在途或结果未知；先核对原意图，不盲重新采用。");
      const identity = { boardId: s.board.activeId, conversationId: s.conversationId }, before = snapshot(s, r); let plan: AgentGroupInputPreview | undefined, record: AgentGroupInputAdoptionRecord;
      if (q.operation === "adopt") { if (r.groupInputAdoption && !["committed", "abandoned"].includes(r.groupInputAdoption.phase)) fail("先核对原pending组意图。"); selection(s, r, q); plan = structuredClone(await p.preview(r.id, ctx.signal!, q.selection)); record = plan.prepared; if (plan.runId !== r.id || plan.baseRevision !== r.revision || plan.boardSignature !== p.boardSignature(r) || record.runId !== r.id || record.boardId !== s.board.activeId || record.baseRevision !== r.revision || record.phase !== "prepared" || stable(plan.changes) !== stable(record.changes) || stable(plan.affected) !== stable(record.affected)) fail("原组预览身份/版本/范围不符。"); }
      else { if (!r.groupInputAdoption || r.groupInputAdoption.id !== q.transactionId || !["prepared", "board_saved", "conflict"].includes(r.groupInputAdoption.phase) || q.operation === "abandon" && r.groupInputAdoption.phase === "conflict") fail("恢复须为原pending同ID；已发布历史不能放弃。"); const inspection = await p.inspect(r.id); record = structuredClone(inspection.record); if (stable(record) !== stable(r.groupInputAdoption)) fail("原恢复意图变化。"); }
      const current = await read(ctx, identity); if (snapshot(current, target(current, r.id, q.baseRevision)) !== before) fail("预览期间原版本、语义、外部归属或意图变化。");
      for (const [key, old] of handles) if (old.expiresAt <= now() && !["checking", "applying", "unknown"].includes(old.phase)) handles.delete(key);
      if (handles.size >= MAX_HANDLES || new TextEncoder().encode(before + stable(plan ?? record)).byteLength > 2 * 1024 * 1024) fail("组预览超出有限句柄边界，未截断或执行。");
      const handle = nonce(), expiresAt = now() + TTL; if (handles.has(handle)) fail("组句柄冲突，未执行。"); const title=text(r.goal||r.summary||'这项创作').replace(/[A-Za-z0-9_-]{28,}/gu,'[编号]').slice(0,80),affected=record.affected.map((taskId,index)=>{const task=r.tasks.find(t=>t.id===taskId),goal=task?.goal;return goal&&goal!==taskId&&goal!==task?.nodeId?text(goal).replace(/[A-Za-z0-9_-]{28,}/gu,'[编号]').slice(0,80):'步骤'+(index+1);}),sources=(record.foreignScopes??[]).reduce((count,row)=>count+row.foreignSources.length,0); const prompt = `确认${q.operation === "adopt" ? "采用已编辑的组输入" : q.operation === "finish" ? "继续原组输入调整" : "放弃尚未采用的组输入调整"}「${title}」？\n影响 ${record.affected.length} 个步骤：${affected.join("、") || "无"}。${sources?'沿用已核定的 '+sources+' 份外部来源。':''}\n保留原参考图、组正文、旧结果、历史与预算；本次不生成，也不自动运行后续步骤。`;
      handles.set(handle, { identity, signal: ctx.signal!, request: structuredClone(q), before, preserved: preserved(r), record: structuredClone(record), ...(plan ? { preview: plan } : {}), expiresAt, prompt, phase: "preview" });
      const data = { kind: "agent-group-adoption-preview", status: "ready", operation: q.operation, runId: r.id, baseRevision: r.revision, transactionId: record.id, handle, expiresAt, affectedTaskIds: [...record.affected], preservedTaskIds: plan?.preserved ?? [], modelsAdded: 0, autoExecute: false }; return { text: JSON.stringify(data), data };
    },
  };
  const apply: CapabilityDef<{ handle: string }> = {
    id: "canvas.apply_group_inputs", meta: { category: "edit", costClass: "none", output: "canvas", landsOnCanvas: true }, title: "确认原组输入采用或恢复", description: "仅本轮preview_group_inputs的handle，经原聊天关键确认后调用原组API；不能传confirmed/记录。未知或并行拒绝重投，成功重复仅核原同ID回执；不生成、不提高预算。", risk: "write", inputSchema: { type: "object", required: ["handle"], properties: { handle: idSchema } }, validate(v) { const q = object(v, ["handle"]); return { handle: id(q.handle) }; },
    confirm(channelName, q) { const e = handles.get(q.handle); return channelName === "assistant" && e?.phase === "preview" && e.expiresAt > now() && stable(p.identity()) === stable(e.identity) ? { type: "inline", prompt: e.prompt } : { type: "none" }; },
    async run(q, ctx) {
      const e = entry(q.handle, ctx); if (e.phase === "succeeded") return { text: "沿用原组同ID持久回执；未重复写入或生成。", data: terminal(await read(ctx, e.identity), e, true) };
      if (e.phase !== "preview" || active.has(e.request.runId)) fail("原组句柄已处理、在途或结果未知，禁止重投。");
      e.phase = "checking"; active.add(e.request.runId); let cleanup = () => {};
      try {
        const s = await read(ctx, e.identity), r = target(s, e.request.runId, e.request.baseRevision); idle(r); if (snapshot(s, r) !== e.before) fail("确认前后原组语义/版本/范围/意图变化，请重新预览。");
        entry(q.handle, ctx); ctx.signal!.throwIfAborted(); e.phase = "applying";
        const controller = new AbortController(), abort = () => controller.abort(ctx.signal!.reason), expectedSelection = stable(selected(s));
        const changed = () => { try { const current = p.peek(); if (stable(p.identity()) !== stable(e.identity) || current.board.loaded === false || current.board.activeId !== e.identity.boardId || current.conversationId !== e.identity.conversationId || stable(selected(current)) !== expectedSelection) controller.abort(Error("组操作期间对话、画布或完整选区变化")); } catch { controller.abort(Error("组操作期间原状态不可核对")); } };
        ctx.signal!.addEventListener("abort", abort, { once: true }); const off = p.watchIdentity?.(changed) ?? (() => {}); cleanup = () => { ctx.signal!.removeEventListener("abort", abort); off(); }; changed();
        const beforeApply = () => { entry(q.handle, ctx); controller.signal.throwIfAborted(); const current = p.peek(), run = target(current, e.request.runId, e.request.baseRevision); idle(run); if (current.board.loaded === false || current.board.activeId !== e.identity.boardId || current.conversationId !== e.identity.conversationId || snapshot(current, run) !== e.before) fail("首次写入前原任务、完整选区、外部来源或预览现场变化，未采用旧决定。"); controller.signal.throwIfAborted(); };
        beforeApply();
        if (e.request.operation === "adopt") await p.apply(structuredClone(e.preview!), controller.signal, beforeApply); else await p.recover(r.id, e.request.operation, controller.signal, beforeApply);
        const final = await read(ctx, e.identity), current = target(final, r.id); if (preserved(current) !== e.preserved) fail("原attempt/产物/调用预算或时限发生未授权变化。"); const finalSnapshot = snapshot(final, current), inspection = await p.inspect(r.id), checked = await read(ctx, e.identity);
        if (snapshot(checked, target(checked, r.id)) !== finalSnapshot || inspection.record.id !== e.record.id || inspection.position !== (e.request.operation === "abandon" ? "abandoned" : "committed") || stable(inspection.record) !== stable(current.groupInputAdoption)) fail("原同IDterminal恢复/采用尚未通过实际核对。");
        const data = terminal(checked, e);
        if (e.request.operation !== "adopt") for (const old of handles.values()) if (old.phase === "unknown" && old.request.runId === r.id && old.record.id === e.record.id && recordIdentity(old.record) === recordIdentity(e.record) && stable(old.identity) === stable(e.identity)) old.phase = "failed";
        e.phase = "succeeded"; return e.result = { text: "原组采用/恢复已核对，旧产物、attempt和预算保留；本次未生成。", data };
      } catch (error) { const submitted = e.phase === "applying"; e.phase = submitted ? "unknown" : "failed"; throw Error(`${text(error instanceof Error ? error.message : error)}；${submitted ? "原结果待核对，禁止盲重投" : "本句柄已失效"}。`); }
      finally { cleanup(); active.delete(e.request.runId); }
    },
  };
  return [context, preview, apply] as CapabilityDef[];
}

// 只注册定义；原Store/Runtime延迟加载，防止builtin注册形成执行器循环。
let original: { board: typeof import("../stores/boardStore"); agent: typeof import("../stores/agentStore"); runs: typeof import("./store"); host: typeof import("./groupInputHost") } | undefined;
async function mutateOriginal(signal: AbortSignal, beforeApply: () => void, work: (runtime: typeof import("./runtime")) => Promise<AgentGroupInputAdoptionRecord>) {
  const runtime = await import("./runtime"); signal.throwIfAborted(); beforeApply(); signal.throwIfAborted(); return work(runtime);
}
const originalPorts: AgentConversationGroupPorts = {
  identity: () => original ? { boardId: original.board.useBoard.getState().activeId, conversationId: original.agent.useAgent.getState().conversationId } : undefined,
  peek() { if (!original) fail("原组宿主未读取"); const b = original.board.useBoard.getState(), a = original.agent.useAgent.getState(), r = original.runs.useAgentRuns.getState(); if (!r.loaded || r.error) fail("原组记录尚待核对"); return { conversationId: a.conversationId, linkedRunIds: a.messages.flatMap(m => m.agentRunId ? [m.agentRunId] : []), board: { loaded: b.loaded, activeId: b.activeId, nodes: b.nodes, edges: b.edges }, runs: r.runs }; },
  watchIdentity(changed) { if (!original) fail("原组宿主未读取"); const board = original.board.useBoard.subscribe(changed), agent = original.agent.useAgent.subscribe(changed); return () => { board(); agent(); }; },
  async read(ctx) { ctx.signal?.throwIfAborted(); const [board, agent, runs, host] = await Promise.all([import("../stores/boardStore"), import("../stores/agentStore"), import("./store"), import("./groupInputHost")]); original = { board, agent, runs, host }; const before = { boardId: board.useBoard.getState().activeId, conversationId: agent.useAgent.getState().conversationId }; await runs.loadAgentRuns(); ctx.signal?.throwIfAborted(); const b = board.useBoard.getState(), a = agent.useAgent.getState(), r = runs.useAgentRuns.getState(); if (!r.loaded || r.error || b.activeId !== before.boardId || a.conversationId !== before.conversationId) fail("原任务未加载或对话/画布已变化。"); return { conversationId: a.conversationId, linkedRunIds: a.messages.flatMap(m => m.agentRunId ? [m.agentRunId] : []), board: { loaded: b.loaded, activeId: b.activeId, nodes: b.nodes, edges: b.edges }, runs: r.runs }; },
  boardSignature: run => original ? original.host.agentGroupBoardSignature(run) : fail("原组宿主未加载"),
  preview: async (...args) => (await import("./runtime")).previewAgentGroupInputs(...args),
  apply: (preview, signal, beforeApply) => mutateOriginal(signal, beforeApply, runtime => runtime.applyAgentGroupInputs(preview, signal, beforeApply)),
  inspect: async id => (await import("./runtime")).inspectAgentGroupInputs(id),
  recover: (id, action, signal, beforeApply) => mutateOriginal(signal, beforeApply, runtime => runtime.recoverAgentGroupInputs(id, action, signal, beforeApply)),
};
for (const definition of createAgentConversationGroupTools(originalPorts)) registerCapability(definition);
