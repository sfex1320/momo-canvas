import {agentPlanningReceiptHasPendingResult} from './planningPolicy';
import type { CapabilityDef, CallerCtx, CapabilityResult } from "../capability/types";
import type { AgentRuntimeRun, AppNode, AgentInputRebindEdge, AgentSeedUpdateRecord, AgentImageSizeUpdateRecord, AgentVideoDurationUpdateRecord, AgentVideoAspectUpdateRecord, AgentVideoAudioUpdateRecord, AgentComfyParameterUpdateRecord, ComfyTemplate } from "../types";
import { validateAgentCanvasComfyParameterUpdate } from "./canvasComfyParameterCommands";
import { agentComfyParameterCurrent, agentComfyParameterDefinitions } from "./comfyParameter";
import { semanticSignature } from "../canvasTask/plan";
import { boundedStableJsonBytes } from "./boundedStableJson";
import { validateAgentCanvasSeedUpdate } from "./canvasSeedCommands";
import { validateAgentCanvasImageSizeUpdate, validateAgentCanvasImageCountUpdate } from "./canvasImageSizeCommands";
import { validateAgentCanvasVideoDurationUpdate } from "./canvasVideoDurationCommands";
import { validateAgentCanvasVideoAspectUpdate } from "./canvasVideoAspectCommands";
import { validateAgentCanvasVideoAudioUpdate } from "./canvasVideoAudioCommands";
import { readAgentImageSize, readAgentImageCount } from "./imageSizePolicy";
import { readAgentVideoDuration, readAgentVideoAspect, readAgentVideoAudio } from "./videoDurationPolicy";

type Kind = "imageSeed" | "imageSize" | "imageCount" | "videoDuration" | "videoAspect" | "videoAudio" | "comfyParameter";
type Intent = AgentSeedUpdateRecord | AgentImageSizeUpdateRecord | AgentVideoDurationUpdateRecord | AgentVideoAspectUpdateRecord | AgentVideoAudioUpdateRecord | AgentComfyParameterUpdateRecord;
type Identity = { boardId: string; conversationId: string };
type State = { conversationId: string; assistantMode?: AgentRuntimeRun["mode"]; linkedRunIds: readonly string[]; runs: readonly AgentRuntimeRun[]; comfy?: { loaded: boolean; templates: readonly ComfyTemplate[] }; board: { loaded?: boolean; activeId: string; nodes: readonly AppNode[]; edges: readonly AgentInputRebindEdge[] } };
type Inspect = { operation: "inspect"; runId?: string };
type Preview = { operation: "preview"; kind: Kind; runId: string; taskId: string; baseRevision: number; value: unknown; reason: string; reversesId?: string };
export type AgentConversationParameterPorts = {
  identity: () => Identity | undefined; read: (ctx: CallerCtx) => Promise<State>; peek: () => State;
  preview: (kind: Kind, request: unknown, signal: AbortSignal) => Promise<Intent>;
  apply: (kind: Kind, record: Intent, signal: AbortSignal, beforeApply: () => void) => Promise<unknown>;
  now?: () => number; nonce?: () => string;
};
const KINDS: Kind[] = ["imageSeed", "imageSize", "imageCount", "videoDuration", "videoAspect", "videoAudio", "comfyParameter"];
const titles: Record<Kind, string> = { imageSeed: "图片种子", imageSize: "图片尺寸", imageCount: "图片数量", videoDuration: "视频时长", videoAspect: "视频画幅", videoAudio: "生成音频", comfyParameter: "Comfy公开参数" };
const idSchema = { type: "string", minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9_-]+$" };
const stable = (v: unknown) => JSON.stringify(v, (_key, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);
function fail(message: string): never { throw Error(message); }
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some(k => !keys.includes(k))) fail("参数含未开放字段；不能传入批准、记录或批量修改。");
  return value as Record<string, unknown>;
}
function id(value: unknown, max = 128): string { if (typeof value !== "string" || !new RegExp(`^[A-Za-z0-9_-]{1,${max}}$`, "u").test(value) || ["__proto__", "constructor", "prototype"].includes(value)) fail("请使用原任务返回的真实ID。"); return value; }
function validate(value: unknown): Inspect | Preview {
  const q = object(value, ["operation", "kind", "runId", "taskId", "baseRevision", "value", "reason", "reversesId"]);
  if (q.operation === "inspect") { object(value, ["operation", "runId"]); return { operation: "inspect", ...(q.runId === undefined ? {} : { runId: id(q.runId) }) }; }
  if (q.operation !== "preview" || !KINDS.includes(q.kind as Kind) || !Number.isSafeInteger(q.baseRevision) || Number(q.baseRevision) < 1 || typeof q.reason !== "string" || !q.reason.trim() || q.reason.length > 1200) fail("请明确一种参数、原版本及1–1200字原因。");
  const qv = object(q.value, q.kind === "comfyParameter" ? ["key", "present", "value"] : q.kind === "imageSeed" || q.kind === "imageCount" || q.kind === "videoAspect" || q.kind === "videoAudio" ? ["present", "value"] : q.kind === "imageSize" ? ["size", "width", "height", "aspect", "resolution"] : ["duration"]);
  return { operation: "preview", kind: q.kind as Kind, runId: id(q.runId), taskId: id(q.taskId), baseRevision: Number(q.baseRevision), value: structuredClone(qv), reason: q.reason.trim(), ...(q.reversesId === undefined ? {} : { reversesId: id(q.reversesId) }) };
}
function validateHandle(value: unknown) { const q = object(value, ["handle"]); return { handle: id(q.handle) }; }
function nativeRequest(q: Preview, boardId: string) {
  const base = { runId: q.runId, boardId, taskId: q.taskId, baseRevision: q.baseRevision, reason: q.reason, ...(q.reversesId ? { reversesId: q.reversesId } : {}) };
  if (q.kind === "imageSeed") return validateAgentCanvasSeedUpdate({ ...base, seed: q.value });
  if (q.kind === "imageCount") return validateAgentCanvasImageCountUpdate({ ...base, count: q.value });
  if (q.kind === "imageSize") return validateAgentCanvasImageSizeUpdate({ ...base, dimensions: q.value });
  if (q.kind === "videoDuration") return validateAgentCanvasVideoDurationUpdate({ ...base, timing: q.value });
  if (q.kind === "videoAudio") return validateAgentCanvasVideoAudioUpdate({ ...base, audio: q.value });
  if (q.kind === "comfyParameter") return validateAgentCanvasComfyParameterUpdate({ ...base, parameter: q.value });
  return validateAgentCanvasVideoAspectUpdate({ ...base, aspect: q.value });
}
const isCount = (i: Intent) => 'parameter' in i && i.parameter === 'count';
const isAspect = (i: Intent): i is AgentVideoAspectUpdateRecord => "parameter" in i && i.parameter === "aspect";
const isAudio = (i: Intent): i is AgentVideoAudioUpdateRecord => "parameter" in i && i.parameter === "audio";
const after = (i: Intent) => isAspect(i) ? i.afterAspect : isAudio(i) ? i.afterAudio : i.after;
const before = (i: Intent) => isAspect(i) ? i.beforeAspect : isAudio(i) ? i.beforeAudio : i.before;
function currentValue(kind: Kind, data: Record<string, unknown>, template?: ComfyTemplate, key?: string) {
  if (kind === "imageSeed") { if (data.seed !== undefined && (!Number.isSafeInteger(data.seed) || Number(data.seed) < 0)) fail("原种子不是非负安全整数。"); return data.seed === undefined ? { present: false } : { present: true, value: data.seed }; }
  if (kind === "comfyParameter") { if (!template || !key) fail("原Comfy模板或参数键缺失。"); return agentComfyParameterCurrent(data, template, key); }
  return kind === "imageCount" ? readAgentImageCount(data) : kind === "imageSize" ? readAgentImageSize(data) : kind === "videoDuration" ? readAgentVideoDuration(data) : kind === "videoAudio" ? readAgentVideoAudio(data) : readAgentVideoAspect(data);
}
const parameterRecord = (run: AgentRuntimeRun | undefined, kind: Kind): Intent | undefined => kind === "imageSeed" ? run?.seedUpdate : kind === "comfyParameter" ? run?.comfyParameterUpdate : (kind === "imageSize" || kind === "imageCount") ? run?.imageSizeUpdate : run?.videoDurationUpdate;
const belongs = (r: AgentRuntimeRun, s: State) => r.conversationId === s.conversationId || s.linkedRunIds.includes(r.id) || r.tasks.some(t => s.board.nodes.some(n => n.id === t.nodeId && n.selected));
const pending = (r: AgentRuntimeRun) => !!r.applying || !!r.activeSince || ["planning", "running"].includes(r.status) || r.planningReceipts?.some(p => agentPlanningReceiptHasPendingResult(r, p)) || r.tasks.some(t => t.status === "running" || t.contentReviewPending || t.attempts.some(a => ["submitted", "unknown"].includes(a.status) || a.contentReviews?.some(v => ["submitted", "unknown"].includes(v.status))));

/** 只新增两个原能力入口；定义由上层统一注册，不自动注册或生成。 */
export function createAgentConversationParameterTools(p: AgentConversationParameterPorts): CapabilityDef[] {
  const now = p.now ?? Date.now, nonce = p.nonce ?? (() => crypto.randomUUID());
  type Authority = { assistantMode: State["assistantMode"]; runMode: AgentRuntimeRun["mode"] | undefined; runId: string };
  type Entry = { identity: Identity; signal: AbortSignal; request: Preview; record: Intent; authority: Authority; autonomous: boolean; frozen: string; prompt: string; expiresAt: number; phase: "preview" | "checking" | "applying" | "succeeded" | "failed" | "unknown"; result?: CapabilityResult };
  const handles = new Map<string, Entry>();
  const resolvedUnknown = (s: State, e: Entry) => {
    const run = s.runs.find(r => r.id === e.record.runId && r.boardId === e.record.boardId);
    let record: Intent | undefined = parameterRecord(run, e.request.kind);
    const seen = new Set<string>();
    while (record && record.id !== e.record.id) { if (seen.has(record.id) || seen.size >= 32) return false; seen.add(record.id); record = record.previous; }
    const core = (r: Intent) => { const { phase: _phase, finishedAt: _finished, ...value } = r; return value; };
    return !!record && ["committed", "abandoned"].includes(record.phase) && Number.isFinite(record.finishedAt) && record.finishedAt! >= record.preparedAt && stable(core(record)) === stable(core(e.record));
  };
  const unresolved = (s: State, runId?: string) => [...handles.values()].filter(e => e.phase === "unknown" && e.identity.boardId === s.board.activeId && (runId === undefined || e.record.runId === runId) && !resolvedUnknown(s, e));
  const channel = (ctx: CallerCtx) => { if (ctx.channel !== "assistant" || !ctx.boardId || !ctx.signal) fail("只允许当前对话及本轮画布更新参数。"); ctx.signal.throwIfAborted(); };
  const modes = (s: State, runId?: string) => stable({ assistantMode: s.assistantMode, ...(runId ? { runModes: s.runs.filter(r => r.id === runId).map(r => r.mode) } : {}) });
  const read = async (ctx: CallerCtx, expected?: Identity, authority?: Authority, runId = authority?.runId) => {
    channel(ctx); const before = p.identity(); let beforeModes: string | undefined; if (before) { try { beforeModes = modes(p.peek(), runId); } catch { /* 原首次读取仍由loadAgentRuns核对。 */ } }
    const s = await p.read(ctx), actual = p.identity(); channel(ctx);
    if (!s.board.loaded || s.board.activeId !== ctx.boardId || !s.conversationId || !actual || actual.boardId !== ctx.boardId || actual.conversationId !== s.conversationId || before && stable(before) !== stable(actual) || expected && stable(expected) !== stable(actual)) fail("读取期间画布或对话变化，请重新预览。");
    const currentModes = modes(s, runId); if (beforeModes !== undefined && beforeModes !== currentModes || modes(p.peek(), runId) !== currentModes || authority && currentModes !== stable({ assistantMode: authority.assistantMode, runModes: [authority.runMode] })) fail("读取期间助手或原任务模式变化，请重新预览。");
    return s;
  };
  const target = (s: State, q: Pick<Preview, "runId" | "taskId" | "baseRevision" | "kind">) => {
    const runs = s.runs.filter(r => r.id === q.runId), run = runs[0], tasks = run?.tasks.filter(t => t.id === q.taskId), task = tasks?.[0];
    if (runs.length !== 1 || !run || run.boardId !== s.board.activeId || !belongs(run, s) || !run.applied || run.applying || run.revision !== q.baseRevision || ["canceled", "running", "planning"].includes(run.status) || tasks?.length !== 1 || !task || task.kind !== (q.kind === "comfyParameter" ? "comfy" : q.kind.startsWith("image") ? "imageGen" : "videoGen")) fail("原任务不在当前对话/明确选区，或参数类型及版本不符。");
    const nodes = s.board.nodes.filter(n => n.id === task.nodeId), node = nodes[0];
    if (nodes.length !== 1 || !node || node.type !== task.kind || node.data.ignored || s.board.nodes.some(n => ["running", "queued"].includes(String(n.data.status))) || s.runs.some(r => r.boardId === run.boardId && pending(r))) fail("原节点归属或空闲状态变化，请先核对在途任务。");
    return { run, task, node };
  };
  const freeze = (s: State, q: Preview) => { const { run, node } = target(s, q); const template = q.kind === "comfyParameter" ? s.comfy?.templates.find(t => t.id === node.data.templateId) : undefined; if (q.kind === "comfyParameter" && (!s.comfy?.loaded || !template)) fail("原Comfy模板尚未加载或已不存在。"); return stable({ assistantMode: s.assistantMode, run, node: semanticSignature(node, [...s.board.edges]), template, selection: s.board.nodes.filter(n => n.selected).map(n => n.id), edges: s.board.edges }); };
  const entry = (handle: string, ctx: CallerCtx) => {
    channel(ctx); const e = handles.get(handle), identity = p.identity();
    if (!e || e.expiresAt <= now()) fail("参数预览不存在或已过期，请重新预览。");
    if (e.signal !== ctx.signal || !identity || identity.boardId !== ctx.boardId || stable(identity) !== stable(e.identity)) fail("预览不属于本轮对话/画布，不能沿用其他轮次授权。");
    return e;
  };
  const check = (e: Entry, ctx: CallerCtx) => { entry([...handles.entries()].find(([, value]) => value === e)?.[0] ?? "", ctx); const s = p.peek(); if (!s.board.loaded || s.conversationId !== e.identity.conversationId || freeze(s, e.request) !== e.frozen) fail("确认期间原任务、节点或连线变化，请重新预览。"); };
  const receipt = (s: State, e: Entry) => {
    const runs = s.runs.filter(r => r.id === e.request.runId), run = runs[0];
    if (runs.length !== 1 || !run || run.boardId !== e.identity.boardId || run.revision < e.record.baseRevision + 1) fail("原参数结果尚待核对，不会重复采用。");
    let i: Intent | undefined = parameterRecord(run, e.request.kind);
    const ids = new Set<string>(); while (i && i.id !== e.record.id) { if (ids.has(i.id) || ids.size >= 32) fail("原参数历史重复或越界。"); ids.add(i.id); i = i.previous; }
    const core = (r: Intent) => { const { phase: _phase, finishedAt: _finished, ...value } = r; return value; };
    const tasks = run.tasks.filter(t => t.id === e.request.taskId), task = tasks[0], nodes = s.board.nodes.filter(n => n.id === e.record.nodeId), node = nodes[0];
    const original = e.record;
    const template = "templateId" in original ? s.comfy?.templates.find(t => t.id === original.templateId) : undefined, key = "before" in original && "key" in original.before ? original.before.key : undefined;
    if (!i || i.phase !== "committed" || !Number.isFinite(i.finishedAt) || i.finishedAt! < i.preparedAt || stable(core(i)) !== stable(core(e.record)) || (e.request.kind === "imageCount") !== isCount(i) || (e.request.kind === "videoAspect") !== isAspect(i) || (e.request.kind === "videoAudio") !== isAudio(i) || tasks.length !== 1 || !task || nodes.length !== 1 || !node || task.nodeId !== i.nodeId || node.type !== task.kind || stable(currentValue(e.request.kind, task.data, template, key)) !== stable(after(e.record)) || stable(currentValue(e.request.kind, node.data as Record<string, unknown>, template, key)) !== stable(after(e.record))) fail("缺本次完整已提交记录或当前参数不符；结果待核对，不会重投。");
    return { kind: "agent-parameter-adoption", status: "committed", parameter: e.request.kind, runId: run.id, boardId: run.boardId, taskId: task.id, transactionId: i.id, revision: i.baseRevision + 1, affectedTaskIds: [...i.affected], modelsAdded: 0 };
  };
  const schema = { type: "object" as const, additionalProperties: false, required: ["operation"], properties: { operation: { enum: ["inspect", "preview"] }, kind: { enum: KINDS }, runId: idSchema, taskId: idSchema, baseRevision: { type: "integer", minimum: 1 }, value: { type: "object" }, reason: { type: "string", minLength: 1, maxLength: 1200 }, reversesId: idSchema } };
  const preview: CapabilityDef = {
    id: "canvas.preview_task_parameters", meta: { category: "read", costClass: "none", output: "text", landsOnCanvas: false }, title: "读取或预览原任务参数", risk: "read", inputSchema: schema, validate: value => ({ ...validate(value) }),
    description: "operation=inspect只读当前对话/选区的真实任务和参数；metadata须原预览验证。operation=preview需kind=imageSeed/imageSize/imageCount/videoDuration/videoAspect/videoAudio/comfyParameter、runId/taskId/baseRevision/value/reason；Comfy使用inspect返回当前分支公开参数的{key,present,value?}，只改该项且严格按kind/min/max/step/options，布尔不暗转，每次仅一种原事务，不生成。value依次为原seed结构{present,value?}、完整dimensions包、{present:true,value:正安全整数}图片数量（{present:false}恢复原缺省），仍需原模型/协议预览验证上限、{duration:整数字符串}、{present,value?}画幅枚举、{present:true,value:boolean}显式生成音频开关（禁止音效不等于禁止对白/配乐，不自动推导false）；不接record/confirmed/model/批量。可显式reversesId沿原记录镜像恢复，不猜模型能力。",
    confirm: () => ({ type: "none" }),
    async run(value, ctx) {
      const q = validate(value);
      const s = await read(ctx, undefined, undefined, q.operation === "preview" ? q.runId : undefined), identity = { boardId: s.board.activeId, conversationId: s.conversationId };
      if (q.operation === "inspect") {
        const targets = s.runs.filter(r => r.boardId === s.board.activeId && belongs(r, s) && (q.runId === undefined || r.id === q.runId)).flatMap(r => r.tasks.flatMap(t => {
          const kinds: Kind[] = t.kind === "imageGen" ? ["imageSeed", "imageSize", "imageCount"] : t.kind === "videoGen" ? ["videoDuration", "videoAspect", "videoAudio"] : t.kind === "comfy" ? ["comfyParameter"] : [];
          if (!kinds.length) return [];
          const nodes = s.board.nodes.filter(n => n.id === t.nodeId && n.type === t.kind); if (nodes.length !== 1) return [];
          if (t.kind === "comfy") {
            const template = s.comfy?.templates.find(x => x.id === nodes[0].data.templateId); let comfy: unknown;
            try { if (!s.comfy?.loaded || !template) throw Error("模板不可用"); const inspected = agentComfyParameterDefinitions(nodes[0].data, template); comfy = { templateId: template.id, variantId: inspected.variantId, parameters: inspected.definitions }; } catch { comfy = { error: "原模板/分支或公开参数定义无效，请先核对原任务" }; }
            return [{ runId: r.id, taskId: t.id, nodeId: t.nodeId, baseRevision: r.revision, status: t.status, kinds, current: { comfyParameter: comfy } }];
          }
          const current: Record<string, unknown> = {}; for (const kind of kinds) { try { current[kind] = currentValue(kind, nodes[0].data as Record<string, unknown>); } catch { current[kind] = { error: "原值无效，请先核对原任务" }; } }
          return [{ runId: r.id, taskId: t.id, nodeId: t.nodeId, baseRevision: r.revision, status: t.status, kinds, current }];
        }));
        const data = { verification: "metadata-only-preview-required", boardId: identity.boardId, targets: targets.slice(0, 50), totalTargets: targets.length, truncated: targets.length > 50, unresolved: unresolved(s, q.runId).map(e => ({ runId: e.record.runId, taskId: e.record.taskId, transactionId: e.record.id, parameter: e.request.kind, status: "原结果待核对" })) };
        return { text: JSON.stringify(data), data };
      }
      if (unresolved(s, q.runId).length) fail("原参数结果尚未明确恢复终态，请先核对同ID原事务；不会借新预览重投。");
      const { run } = target(s, q), authority = { assistantMode: s.assistantMode, runMode: run.mode, runId: run.id }, autonomous = authority.assistantMode === "autonomous" && authority.runMode === "autonomous" && run.conversationId === identity.conversationId;
      const frozen = freeze(s, q), request = nativeRequest(q, identity.boardId), recordValue = await p.preview(q.kind, request, ctx.signal!);
      boundedStableJsonBytes(recordValue, 2 * 1024 * 1024, "原完整参数预览", "原完整参数预览超过安全范围，未截断或执行。");
      const record = structuredClone(recordValue);
      const latest = await read(ctx, identity, authority);
      if (freeze(latest, q) !== frozen || record.schemaVersion !== 1 || record.phase !== "prepared" || !record.id || record.runId !== q.runId || record.boardId !== identity.boardId || record.taskId !== q.taskId || record.nodeId !== target(latest, q).node.id || record.baseRevision !== q.baseRevision || record.reason !== q.reason || (q.kind === "imageCount") !== isCount(record) || (q.kind === "videoAspect") !== isAspect(record) || (q.kind === "videoAudio") !== isAudio(record) || stable(after(record)) !== stable(q.value)) fail("原参数预览与完整目标/值/版本不符，未发放句柄。");
      for (const [key, e] of handles) if (e.expiresAt <= now() && !["applying", "checking"].includes(e.phase) && (e.phase !== "unknown" || resolvedUnknown(latest, e))) handles.delete(key);
      if (handles.size >= 32) fail("本轮待确认预览过多，请稍后重新读取。");
      const handle = nonce(); id(handle); if (handles.has(handle)) fail("预览句柄冲突，未执行。");
      const prompt = `将原任务 ${q.taskId} 的${titles[q.kind]}更新为 ${stable(after(record))}？\n原值：${stable(before(record))}。\n原因：${q.reason}\n待更新任务：${record.affected.join("、")}。旧素材、人工稿、历史与预算保留，本次不生成。`;
      const expiresAt = now() + 10 * 60 * 1000; handles.set(handle, { identity, signal: ctx.signal!, request: structuredClone(q), record, authority, autonomous, frozen, prompt, expiresAt, phase: "preview" });
      const data = { kind: "agent-parameter-adoption-preview", status: "ready", handle, expiresAt, runId: q.runId, boardId: identity.boardId, taskId: q.taskId, parameter: q.kind, baseRevision: q.baseRevision, affectedTaskIds: [...record.affected], modelsAdded: 0, autoExecute: false };
      return { text: JSON.stringify(data), data };
    },
  };
  const applySchema = { type: "object" as const, additionalProperties: false, required: ["handle"], properties: { handle: idSchema } };
  const apply: CapabilityDef = {
    id: "canvas.apply_task_parameters", meta: { category: "edit", costClass: "none", output: "canvas", landsOnCanvas: true }, title: "确认采用原任务参数", risk: "write", inputSchema: applySchema,
    description: "只接本轮preview_task_parameters的私有handle；预览及写前均为自主助手且同对话原任务也是自主模式时，可沿原策略采用零生成参数事务，其余须原对话明确确认。模式/参数/归属/版本变化拒绝；过期、失败或未知不盲重投；不生成、不自动执行下游。",
    validate: validateHandle,
    confirm(channelName, value) {
      const q = validateHandle(value);
      const e = handles.get(q.handle), identity = p.identity();
      if (e?.phase === "preview") { try { const s = p.peek(); if (!s.board.loaded || s.conversationId !== e.identity.conversationId || freeze(s, e.request) !== e.frozen) e.phase = "failed"; } catch { e.phase = "failed"; } }
      return channelName === "assistant" && e?.phase === "preview" && e.expiresAt > now() && stable(identity) === stable(e.identity) && !e.autonomous ? { type: "inline", prompt: e.prompt } : { type: "none" };
    },
    async run(value, ctx) {
      const q = validateHandle(value);
      const e = entry(q.handle, ctx);
      if (e.phase === "succeeded") { const data = { ...receipt(await read(ctx, e.identity, e.authority), e), reused: true }; return { text: "本次参数已采用，沿用原结果，没有重复修改或生成。", data }; }
      if (e.phase !== "preview") fail("此预览已处理、失败或结果待核对，不会重复提交。");
      e.phase = "checking";
      let submitted = false;
      try {
        const s = await read(ctx, e.identity, e.authority); if (freeze(s, e.request) !== e.frozen) fail("原参数或任务版本变化，请重新预览。");
        check(e, ctx);
        await p.apply(e.request.kind, structuredClone(e.record), ctx.signal!, () => { check(e, ctx); submitted = true; e.phase = "applying"; });
        const data = receipt(await read(ctx, e.identity, e.authority), e); e.phase = "succeeded";
        return e.result = { text: "已更新原任务参数，旧素材与历史记录已保留，受影响任务待更新，本次未生成。", data };
      } catch (error) { e.phase = submitted ? "unknown" : "failed"; throw Error(`${String(error instanceof Error ? error.message : error).slice(0, 500)}；${submitted ? "原结果待核对，请勿重复采用" : "预览已失效，请重新读取"}。`); }
    },
  };
  return [preview, apply];
}

let modules: { board: typeof import("../stores/boardStore"); agent: typeof import("../stores/agentStore"); runs: typeof import("./store"); comfy: typeof import("../stores/comfyStore") } | undefined;
const snapshot = (): State => {
  if (!modules) fail("原记录尚未读取。"); const b = modules.board.useBoard.getState(), a = modules.agent.useAgent.getState(), r = modules.runs.useAgentRuns.getState();
  if (!r.loaded || r.error) fail("原任务记录尚待核对。");
  return { conversationId: a.conversationId, assistantMode: a.autonomousPrefs?.mode, linkedRunIds: a.messages.flatMap(m => m.agentRunId ? [m.agentRunId] : []), runs: r.runs, comfy: { loaded: modules.comfy.useComfy.getState().loaded, templates: modules.comfy.useComfy.getState().templates }, board: { loaded: b.loaded, activeId: b.activeId, nodes: b.nodes, edges: b.edges } };
};
const originalPorts: AgentConversationParameterPorts = {
  identity: () => modules ? { boardId: modules.board.useBoard.getState().activeId, conversationId: modules.agent.useAgent.getState().conversationId } : undefined,
  peek: snapshot,
  async read(ctx) {
    ctx.signal?.throwIfAborted(); const [board, agent, runs, comfy] = await Promise.all([import("../stores/boardStore"), import("../stores/agentStore"), import("./store"), import("../stores/comfyStore")]);
    modules = { board, agent, runs, comfy }; const before = { boardId: board.useBoard.getState().activeId, conversationId: agent.useAgent.getState().conversationId, assistantMode: agent.useAgent.getState().autonomousPrefs?.mode };
    await Promise.all([runs.loadAgentRuns(), comfy.useComfy.getState().init()]); ctx.signal?.throwIfAborted(); const s = snapshot();
    if (s.board.activeId !== before.boardId || s.conversationId !== before.conversationId || s.assistantMode !== before.assistantMode) fail("读取期间画布、对话或助手模式变化。"); return s;
  },
  async preview(kind, request, signal) {
    const b = await import("./canvasBridge"); signal.throwIfAborted();
    return kind === "imageSeed" ? b.previewAgentCanvasSeedUpdate(request, signal) : kind === "imageCount" ? b.previewAgentCanvasImageCountUpdate(request, signal) : kind === "imageSize" ? b.previewAgentCanvasImageSizeUpdate(request, signal) : kind === "videoDuration" ? b.previewAgentCanvasVideoDurationUpdate(request, signal) : kind === "videoAudio" ? b.previewAgentCanvasVideoAudioUpdate(request, signal) : kind === "comfyParameter" ? b.previewAgentCanvasComfyParameterUpdate(request, signal) : b.previewAgentCanvasVideoAspectUpdate(request, signal);
  },
  async apply(kind, record, signal, beforeApply) {
    signal.throwIfAborted(); const owner = typeof modules === "undefined" ? undefined : modules, a = owner?.agent.useAgent.getState(), run = owner?.runs.useAgentRuns.getState().runs.find(r => r.id === record.runId);
    let usedSignal = signal, cleanup = () => {};
    if (owner && a?.autonomousPrefs?.mode === "autonomous" && run?.mode === "autonomous" && run.conversationId === a.conversationId) {
      const controller = new AbortController(), conversationId = a.conversationId, abort = () => controller.abort(signal.reason);
      const observe = () => { const current = owner.agent.useAgent.getState(), target = owner.runs.useAgentRuns.getState().runs.filter(r => r.id === record.runId); if (current.autonomousPrefs?.mode !== "autonomous" || current.conversationId !== conversationId || target.length !== 1 || target[0].mode !== "autonomous" || target[0].conversationId !== conversationId) controller.abort(Error("自主参数采用期间助手或原任务模式/对话变化")); };
      signal.addEventListener("abort", abort, { once: true }); const offAgent = owner.agent.useAgent.subscribe(observe), offRun = owner.runs.useAgentRuns.subscribe(observe);
      usedSignal = controller.signal; cleanup = () => { signal.removeEventListener("abort", abort); offAgent(); offRun(); }; observe();
    }
    try {
      const b = await import("./canvasBridge"); usedSignal.throwIfAborted(); beforeApply(); usedSignal.throwIfAborted();
      return await (kind === "imageSeed" ? b.applyAgentCanvasSeedUpdate(record as AgentSeedUpdateRecord, usedSignal) : kind === "imageCount" ? b.applyAgentCanvasImageCountUpdate(record as AgentImageSizeUpdateRecord, usedSignal) : kind === "imageSize" ? b.applyAgentCanvasImageSizeUpdate(record as AgentImageSizeUpdateRecord, usedSignal) : kind === "videoDuration" ? b.applyAgentCanvasVideoDurationUpdate(record as AgentVideoDurationUpdateRecord, usedSignal) : kind === "videoAudio" ? b.applyAgentCanvasVideoAudioUpdate(record as AgentVideoAudioUpdateRecord, usedSignal) : kind === "comfyParameter" ? b.applyAgentCanvasComfyParameterUpdate(record as AgentComfyParameterUpdateRecord, usedSignal) : b.applyAgentCanvasVideoAspectUpdate(record as AgentVideoAspectUpdateRecord, usedSignal));
    } finally { cleanup(); }
  },
};
export const agentConversationParameterTools = createAgentConversationParameterTools(originalPorts);
