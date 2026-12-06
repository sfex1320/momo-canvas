/** 外部 MCP 任务：冻结输入、在本机审阅、复用既有执行与停止路径。 */
import { create } from "zustand";
import { defaultData, useBoard, wouldCycle } from "../stores/boardStore";
import { useSettings, resolveModelCard, flattenCard, providersOfRole } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { DERIVED_OUTPUT_FIELDS } from "../derivedOutputFields";
import { useDirector } from "../stores/directorStore";
import { useComfy } from "../stores/comfyStore";
import { toast, useUi } from "../stores/uiStore";
import { runFlow, flowRunNodeIds, orderedInEdges, RUNNABLE_KINDS, collectUpstream, runCanvasTaskNode } from "../runner";
import { hasCanvasNodeFlight } from "../canvasTask/runnerPolicy";
import { useRunTasks } from "../runControl";
import { nodePreviewMedia } from "../nodePreview";
import { localAssetPath } from "../services/assetFiles";
import { compactError } from "../errorText";
import { uid } from "../utils";
import type { AppNode, NodeKind } from "../types";
import { FREE_ENHANCE_ENGINES, assertFreeEnhance, hasImageOutput, hasVideoOutput, validateProcessingData } from "./processing";
import { getAgentDerivedCapability } from "../agentRuntime/derivedCapabilities";
import { AGENT_IMAGE_OUTPUT_FIELDS, validateAgentImageOutputData, validateAgentImageOutputModel } from '../agentRuntime/imageOutputOptions';

export type LocalTaskStatus = "awaiting_review" | "running" | "done" | "error" | "cancelled";
export type LocalMcpTask = {
  taskId: string; capability: string; args: Record<string, unknown>; boardId: string; projectId?: string;
  selectedNodeIds: string[]; title: string; review: string; status: LocalTaskStatus;
  createdAt: number; updatedAt: number; result?: unknown; error?: string; requestId?: string;
};
export const useLocalMcpTasks = create<{ tasks: LocalMcpTask[] }>(() => ({ tasks: [] }));
const privateTasks = new Map<string, { signatures: Record<string, string>; models: string; templates: string; processing?: string; project?: string; runIds?: string[]; request: string; controller?: AbortController }>();
const runKinds = new Set(["imageGen", "videoGen", "comfy", "enhanceLocal", "vectorize", "imageEdit", "videoEnhance"]);
const workflowKinds = ["prompt", "note", "imageGen", "videoGen", "comfy", "enhanceLocal", "vectorize", "imageEdit", "videoEnhance"] as const;
type DraftNode = { key: string; kind: typeof workflowKinds[number]; data: Record<string, unknown>; x: number; y: number };
type DraftEdge = { from: string; to: string };

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("参数必须是对象");
  return value as Record<string, unknown>;
}
export function onlyKeys(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).some(key => !keys.includes(key))) throw Error("参数含未开放字段；外部客户端不能自行确认任务");
}
export function textArg(value: unknown, label: string, max = 128): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /data:[^;]+;base64,/i.test(value)) throw Error(`${label}为空、过长或含媒体编码`);
  return value.trim();
}

/** 仅用于返回值，不把凭据或媒体编码放入模型上下文。 */
export function safeValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return "内容层级过深，请在软件查看";
  if (typeof value === "string") {
    if (/^data:/i.test(value)) return "媒体编码请在画布查看";
    let text = value.slice(0, 12000);
    const settings = useSettings.getState().settings;
    const secrets = [...settings.models.providers.map(p => p.apiKey), settings.search?.apiKey,
      ...(settings.mcp.servers ?? []).flatMap(s => Object.values(s.headers ?? {}).flatMap(v => [v, v.replace(/^Bearer\s+/i, "")]))];
    for (const key of secrets) if (key && key.length >= 8) text = text.split(key).join("***");
    return text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1***").replace(/\bsk-[A-Za-z0-9_-]{10,}/g, "sk-***");
  }
  if (Array.isArray(value)) return value.slice(0, 200).map(v => safeValue(v, depth + 1));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key]) => !/api.?key|token|authorization|password|cookie|headers|baseurl/i.test(key)).map(([key, v]) => [key, safeValue(v, depth + 1)]));
  return value;
}
function hash(value: unknown) {
  const s = JSON.stringify(value) ?? "null"; let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${h >>> 0}:${s.length}`;
}
function modelsSignature() { return hash(useSettings.getState().settings.models); }
function templatesSignature() { return hash(useComfy.getState().templates); }
function processingSignature() { const settings = useSettings.getState().settings; return hash({ enhance: settings.enhance, comfyHost: settings.comfy?.host }); }
// 输出正常变化不能取消本轮；提示词、源图、模型参数和依赖变化则必须停止。
const outputFields = new Set(["status", "error", "progress", "progressPct", "history", "rev", "inputSig", "result", "results", "resultUrl", "resultUrls", "videoResults", "textOut", "svg", "shots", "fallbackModel", "resultDiagnostics", "picked"]);
const processingOutputFields = new Set<string>(DERIVED_OUTPUT_FIELDS);
const transientFields = new Set(["status", "error", "progress", "progressPct", "history", "rev", "inputSig"]);
function executionInputSignature(id: string, writing = false) {
  const board = useBoard.getState();
  const node = board.nodes.find(n => n.id === id);
  if (!node) return hash({ id, deleted: true });
  return hash({ id, type: node.type, parentId: node.parentId, position: node.parentId ? node.position : undefined,
    members: node.type === "group" ? board.nodes.filter(n => n.parentId === id).sort((a,b) => a.position.y-b.position.y || a.position.x-b.position.x).map(n => n.id) : undefined,
    data: Object.fromEntries(Object.entries(node.data).filter(([key]) => !(writing ? outputFields : transientFields).has(key) && !(writing && getAgentDerivedCapability(node.type ?? "") && processingOutputFields.has(key)))),
    edges: orderedInEdges(id, board.nodes, board.edges).map(e => ({ source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })) });
}
function assertNotInFlight(nodeId: string) {
  if (useRunTasks.getState().tasks[nodeId] || hasCanvasNodeFlight(useBoard.getState().activeId, nodeId)) throw Error("节点已有运行或排队任务，请等待完成后再提交；外部任务不能认领或停止已有任务");
}
function assertRunKinds(nodeId: string) {
  const ids = flowRunNodeIds(nodeId);
  ids.forEach(assertNotInFlight);
  if (ids.some(id => !runKinds.has(useBoard.getState().nodes.find(n => n.id === id)?.type ?? "")))
    throw Error("本机 MCP 自动执行链只支持生图、生视频、ComfyUI、本地放大、智能矢量、图片编辑和视频放大；其他上游请先在本机运行完成后再引用");
  for (const id of ids) {
    const node = useBoard.getState().nodes.find(n => n.id === id);
    if (node?.type === "enhanceLocal") assertFreeEnhance(node.data.engine);
    if (node?.type === "imageEdit" || node?.type === "videoEnhance") {
      const cap = getAgentDerivedCapability(node.type)!;
      const input = Object.fromEntries(Object.entries(node.data).filter(([key]) => cap.fields.includes(key)));
      validateProcessingData(node.type, input);
      if (node.type === "imageEdit" && input.operation === "cutout") freezeModel("chat", input.modelId);
    }
  }
  if (ids.filter(id => { const n = useBoard.getState().nodes.find(v => v.id === id); return n?.type === "imageEdit" && n.data.operation === "cutout"; }).length > 1) throw Error("一次审阅最多允许一次抠图识别，请逐次提交");
}
function taskById(id: string) {
  const task = useLocalMcpTasks.getState().tasks.find(t => t.taskId === id);
  if (!task) throw Error("任务不存在；应用重启后不会自动恢复或重新提交外部任务");
  return task;
}
function patchTask(id: string, patch: Partial<LocalMcpTask>) {
  useLocalMcpTasks.setState(s => ({ tasks: s.tasks.map(t => t.taskId === id ? { ...t, ...patch, updatedAt: Date.now() } : t) }));
}
export function publicTask(id: string) {
  const t = taskById(id);
  return safeValue({ taskId: t.taskId, capability: t.capability, boardId: t.boardId, projectId: t.projectId,
    status: t.status, title: t.title, review: t.review, createdAt: t.createdAt, updatedAt: t.updatedAt, result: t.result, error: t.error });
}
function freezeModel(role: "image" | "video" | "chat", key: unknown) {
  if (key !== undefined && typeof key !== "string") throw Error("模型键必须是字符串");
  const card = resolveModelCard(role, key as string | undefined), resolved = modelKey(card.id, card.model);
  if (key && key !== resolved) throw Error("指定模型已失效，请从工作区返回的模型清单选择");
  return resolved;
}
function validateWorkflow(args: Record<string, unknown>) {
  onlyKeys(args, ["nodes", "edges"]);
  if (!Array.isArray(args.nodes) || !args.nodes.length || args.nodes.length > 12 || !Array.isArray(args.edges) || args.edges.length > 30) throw Error("工作流需要 1–12 个新节点和最多 30 条连线");
  const board = useBoard.getState(), newKeys = new Set<string>();
  const nodes: DraftNode[] = args.nodes.map((raw, i) => {
    const n = object(raw); onlyKeys(n, ["key", "kind", "data", "x", "y"]);
    const key = textArg(n.key, "节点临时键", 64);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(key) || newKeys.has(key) || board.nodes.some(b => b.id === key)) throw Error("节点临时键非法、重复或与已有节点冲突");
    newKeys.add(key);
    if (!workflowKinds.includes(n.kind as DraftNode["kind"])) throw Error("只开放提示词、便签、生图、生视频、ComfyUI、本地放大、智能矢量、图片编辑和视频放大节点");
    const kind = n.kind as DraftNode["kind"], data = { ...object(n.data ?? {}) };
    if (kind === "enhanceLocal" || kind === "vectorize" || kind === "imageEdit" || kind === "videoEnhance") validateProcessingData(kind, data);
    else {
    const allow = kind === "prompt" || kind === "note" ? ["text"] : kind === "comfy" ? ["templateId", "variantId", "params"]
      : ["prompt", "modelId", "count", "size", "aspect", "resolution", "quality", "width", "height", "duration", "seed", "negative"];
    onlyKeys(data, kind === 'imageGen' ? [...allow, ...AGENT_IMAGE_OUTPUT_FIELDS] : allow);
    if (kind === 'imageGen') validateAgentImageOutputData(data);
    for (const [field, v] of Object.entries(data)) {
      if (kind === 'imageGen' && AGENT_IMAGE_OUTPUT_FIELDS.includes(field as typeof AGENT_IMAGE_OUTPUT_FIELDS[number])) continue;
      if (["count", "width", "height", "duration", "seed"].includes(field)) {
        const number = field === "duration" && typeof v === "string" ? Number(v) : v;
        if (typeof number !== "number" || !Number.isFinite(number) || number < 0 || number > (field === "seed" ? Number.MAX_SAFE_INTEGER : 16384)) throw Error(`${field} 数值无效`);
        if (field === "count" && (!Number.isInteger(number) || number < 1 || number > 4)) throw Error("每节点最多生成 4 张图片");
        if (field === "duration") { if (number <= 0 || number > 60) throw Error("视频时长应为 0–60 秒内的有效值"); data.duration = String(number); }
      } else if (field === "params") {
        const p = object(v);
        if (Object.keys(p).length > 100 || Object.values(p).some(x => !["string", "number", "boolean"].includes(typeof x) || (typeof x === "number" && !Number.isFinite(x)) || (typeof x === "string" && x.length > 12000))) throw Error("ComfyUI 参数无效");
      } else if (typeof v !== "string" || v.length > 12000 || /^data:/i.test(v)) throw Error(`${field} 必须是有效短文本`);
    }
    }
    if (kind === "imageGen" || kind === "videoGen") data.modelId = freezeModel(kind === "imageGen" ? "image" : "video", data.modelId);
    if (kind === "imageEdit" && data.operation === "cutout") data.modelId = freezeModel("chat", data.modelId);
    if (kind === "comfy") {
      const templateId = textArg(data.templateId, "ComfyUI 模板 ID");
      const template = useComfy.getState().templates.find(t => t.id === templateId);
      if (!template) throw Error("ComfyUI 模板不存在，请先查询模板清单");
      if (data.variantId !== undefined && !template.variants?.some(v => v.id === data.variantId)) throw Error("ComfyUI 分支不存在，请从模板清单选择真实分支 ID");
    }
    const coordinate = (v: unknown, fallback: number) => {
      if (v === undefined) return fallback;
      if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 100000) throw Error("节点位置无效");
      return v;
    };
    const baseX = Math.max(0, ...board.nodes.map(b => b.position?.x ?? 0)) + 360;
    return { key, kind, data, x: coordinate(n.x, baseX + i % 2 * 380), y: coordinate(n.y, Math.floor(i / 2) * 340) };
  });
  const known = new Set([...newKeys, ...board.nodes.map(n => n.id)]), pairs = new Set<string>();
  const provisional = [...board.edges];
  const edges: DraftEdge[] = args.edges.map(raw => {
    const e = object(raw); onlyKeys(e, ["from", "to"]);
    const from = textArg(e.from, "连线起点"), to = textArg(e.to, "连线终点"), pair = `${from}>${to}`;
    if (!known.has(from) || !newKeys.has(to) || from === to || pairs.has(pair) || wouldCycle(provisional, from, to, board.nodes)) throw Error("连线引用非法、重复或成环；仅可连接到本次新节点");
    pairs.add(pair); provisional.push({ id: pair, source: from, target: to });
    return { from, to };
  });
  for (const node of nodes.filter(n => n.kind === 'imageGen')) {
    const hasImageSource = (key: string, seen = new Set<string>()): boolean => {
      if (seen.has(key)) return false;
      seen.add(key);
      const draft = nodes.find(n => n.key === key);
      if (draft) return ['imageGen', 'comfy', 'enhanceLocal', 'imageEdit'].includes(draft.kind);
      const existing = board.nodes.find(n => n.id === key);
      return !!existing && (existing.type === 'group' ? board.nodes.some(n => n.parentId === key && hasImageSource(n.id, seen)) : hasImageOutput(existing));
    };
    validateAgentImageOutputModel({ id: node.key, data: node.data }, resolveModelCard('image', node.data.modelId as string),
      providersOfRole('image').flatMap(provider => provider.models.image!.models.map(name => { const card = flattenCard(provider, 'image', name)!; return { key: modelKey(card.id, card.model), card }; })),
      edges.some(edge => edge.to === node.key && hasImageSource(edge.from)));
  }
  for (const node of nodes.filter(n => ["enhanceLocal", "vectorize", "imageEdit", "videoEnhance"].includes(n.kind))) {
    const video = node.kind === "videoEnhance";
    const sources = edges.filter(e => e.to === node.key).filter(e => {
      const draft = nodes.find(n => n.key === e.from);
      if (draft) return (video ? ["videoGen", "comfy", "videoEnhance"] : ["imageGen", "comfy", "enhanceLocal", "imageEdit"]).includes(draft.kind);
      const existing = board.nodes.find(n => n.id === e.from);
      return existing ? video ? hasVideoOutput(existing) : hasImageOutput(existing) : false;
    });
    if (!sources.length) throw Error(video ? "视频放大必须连接视频来源" : "图片处理必须连接图片来源");
    if ((node.kind === "imageEdit" || video) && sources.length !== 1) throw Error(video ? "视频放大一次只能连接一段视频" : "图片编辑一次只能连接一张图片");
  }
  return { nodes, edges };
}

export function submitLocalTask(value: unknown) {
  const raw = object(value); onlyKeys(raw, ["capability", "args", "boardId", "projectId", "selectedNodeIds", "requestId"]);
  const capability = textArg(raw.capability, "能力名称");
  const args = object(raw.args ?? {}), board = useBoard.getState();
  if (!board.activeId || (raw.boardId !== undefined && raw.boardId !== board.activeId)) throw Error("请先打开目标画布；不能隐式切换到其他画布");
  const boardId = board.activeId, projectId = raw.projectId === undefined ? useUi.getState().directorProjectId ?? undefined : textArg(raw.projectId, "项目 ID");
  if (capability.startsWith("director.") && (!projectId || useUi.getState().directorProjectId !== projectId || !useDirector.getState().getById(projectId))) throw Error("请先打开要操作的导演台项目");
  const selectedNodeIds = raw.selectedNodeIds === undefined ? board.nodes.filter(n => n.selected).map(n => n.id) : raw.selectedNodeIds;
  if (!Array.isArray(selectedNodeIds) || selectedNodeIds.length > 50 || selectedNodeIds.some(id => typeof id !== "string" || !board.nodes.some(n => n.id === id))) throw Error("选区包含无效节点");
  const requestId = raw.requestId === undefined ? undefined : textArg(raw.requestId, "请求 ID");
  const request = JSON.stringify({ capability, args, boardId, projectId, selectedNodeIds });
  if (request.length > 64000) throw Error("任务参数过大，请拆成较小任务");
  if (requestId) {
    const old = useLocalMcpTasks.getState().tasks.find(t => t.requestId === requestId);
    if (old) {
      if (privateTasks.get(old.taskId)?.request !== request) throw Error("同一 requestId 的内容已变化，请使用新 ID");
      return publicTask(old.taskId);
    }
  }
  if (useLocalMcpTasks.getState().tasks.filter(t => ["awaiting_review", "running"].includes(t.status)).length >= 30) throw Error("待审/运行任务已达 30 项，请先处理现有任务");
  if (useLocalMcpTasks.getState().tasks.length >= 200) throw Error("本次会话已达 200 项外部任务，请保存结果后重启软件再开始新会话");
  let frozen: Record<string, unknown>, title: string, review: string;
  if (capability === "canvas.create_workflow") {
    frozen = validateWorkflow(args); title = "建立画布工作流";
    review = `在本画布新增 ${(frozen.nodes as DraftNode[]).length} 个可编辑节点，仅建立连线。生成需另外提交运行任务。`;
  } else if (capability === "canvas.run_node") {
    onlyKeys(args, ["nodeId"]); const nodeId = textArg(args.nodeId, "节点 ID"), node = board.nodes.find(n => n.id === nodeId);
    if (!node || !RUNNABLE_KINDS.includes(node.type as NodeKind) || !runKinds.has(node.type ?? "")) throw Error("本机 MCP 运行只支持生图、生视频、ComfyUI、本地放大、智能矢量、图片编辑和视频放大节点");
    if (node.data.status === "running") throw Error("节点正在运行，请查询原任务");
    assertRunKinds(nodeId);
    frozen = { nodeId }; title = "运行画布节点";
    const label = node.type === "enhanceLocal" ? `放大（${FREE_ENHANCE_ENGINES.find(engine => engine.value === (node.data.engine ?? 'local'))?.label ?? '本地放大'}）` : node.type === "vectorize" ? "智能矢量" : node.type === "imageEdit" ? ({ crop: "裁剪", resize: "改尺寸", gridSplit: "切图", cutout: "抠图" } as Record<string, string>)[String(node.data.operation)] : node.type === "videoEnhance" ? "视频放大" : node.data.name ?? node.type;
    const cutout = flowRunNodeIds(nodeId).map(id => board.nodes.find(v => v.id === id)).find(n => n?.type === "imageEdit" && n.data.operation === "cutout");
    const chatModel = cutout ? resolveModelCard("chat", cutout.data.modelId as string | undefined) : undefined;
    const cutoutNotice = chatModel ? `本次抠图使用识图对话模型 ${chatModel.name} · ${chatModel.model} 定位对象，最多调用一次，费用可能未知；点击审阅并执行即允许本次调用。` : "";
    review = `运行 ${label}（${nodeId}）及需要运行的上游。放大仅开放免费方式，VOSR 超分与视频放大需本机 ComfyUI；远程生成按软件设置计费，预算限制仍生效。${cutoutNotice}`;
  } else throw Error("此能力未开放给外部任务；请通过建立工作流和运行节点操作");
  const taskId = `mcp_${uid(16)}`, now = Date.now();
  const processing = capability === "canvas.run_node" && flowRunNodeIds(String(frozen.nodeId)).some(id => ["enhanceLocal", "vectorize", "imageEdit", "videoEnhance"].includes(board.nodes.find(n => n.id === id)?.type ?? "")) ? processingSignature() : undefined;
  const runIds = capability === "canvas.run_node" ? flowRunNodeIds(String(frozen.nodeId)) : undefined;
  privateTasks.set(taskId, { request, runIds, signatures: Object.fromEntries(board.nodes.map(n => [n.id, executionInputSignature(n.id)])), models: modelsSignature(), templates: templatesSignature(), processing, project: projectId ? hash(useDirector.getState().getById(projectId)) : undefined });
  const task: LocalMcpTask = { taskId, capability, args: structuredClone(frozen), boardId, projectId, selectedNodeIds: [...selectedNodeIds], title, review, status: "awaiting_review", createdAt: now, updatedAt: now, requestId };
  // 会话内记录保留，requestId 在本次会话中始终防重复；重启不自动重跑。
  useLocalMcpTasks.setState(s => ({ tasks: [task, ...s.tasks] }));
  toast("收到 MCP 外部任务，请在设置 → MCP 工具审阅执行", "info");
  return publicTask(taskId);
}

function assertScope(task: LocalMcpTask) {
  const board = useBoard.getState(), privateTask = privateTasks.get(task.taskId)!;
  if (board.activeId !== task.boardId) throw Error("已切换画布，请回原画布后重新提交任务");
  if (privateTask.runIds && JSON.stringify(flowRunNodeIds(String(task.args.nodeId))) !== JSON.stringify(privateTask.runIds)) throw Error("需要运行的节点已变化，请重新提交并审阅任务");
  if (Object.entries(privateTask.signatures).some(([id, signature]) => executionInputSignature(id) !== signature)) throw Error("画布输入、参数、参考顺序或连线已变化，请重新提交并审阅任务");
  if (modelsSignature() !== privateTask.models) throw Error("模型配置已变化，请重新提交任务");
  if (templatesSignature() !== privateTask.templates) throw Error("ComfyUI 模板已变化，请重新提交任务");
  if (privateTask.processing !== undefined && processingSignature() !== privateTask.processing) throw Error("放大设置或 ComfyUI 地址已变化，请重新提交任务");
  if (task.projectId && (useUi.getState().directorProjectId !== task.projectId || hash(useDirector.getState().getById(task.projectId)) !== privateTask.project)) throw Error("导演台项目已变化，请重新提交任务");
}

/** 只供本机审阅按钮调用；MCP 工具目录没有确认/批准入口。 */
export async function approveLocalTask(id: string): Promise<void> {
  const task = taskById(id);
  if (task.status !== "awaiting_review") return;
  if (useLocalMcpTasks.getState().tasks.some(t => t.status === "running")) throw Error("已有外部任务运行中，请等待完成或停止后再执行");
  if (!useSettings.getState().settings.mcp.localServer.enabled) throw Error("本机 MCP 服务已关闭");
  const controller = new AbortController(); privateTasks.get(id)!.controller = controller;
  const subscriptions: (() => void)[] = [];
  try {
    assertScope(task); patchTask(id, { status: "running" });
    const expected = new Map(Object.keys(privateTasks.get(id)!.signatures).map(nodeId => [nodeId, executionInputSignature(nodeId)]));
    let writingNode: string | undefined;
    subscriptions.push(useBoard.subscribe(s => {
      if (s.activeId !== task.boardId || (task.capability === "canvas.run_node" && [...expected].some(([nodeId, signature]) => executionInputSignature(nodeId, nodeId === writingNode) !== signature))) cancelLocalTask(id);
    }));
    subscriptions.push(useSettings.subscribe(() => { const frozen = privateTasks.get(id)!; if (modelsSignature() !== frozen.models || (frozen.processing !== undefined && processingSignature() !== frozen.processing)) cancelLocalTask(id); }));
    subscriptions.push(useComfy.subscribe(() => { if (templatesSignature() !== privateTasks.get(id)!.templates) cancelLocalTask(id); }));
    if (task.projectId) subscriptions.push(useUi.subscribe(s => { if (s.directorProjectId !== task.projectId) cancelLocalTask(id); }));
    let result: unknown;
    if (task.capability === "canvas.create_workflow") {
      const args = task.args as unknown as { nodes: DraftNode[]; edges: DraftEdge[] }, ids = Object.fromEntries(args.nodes.map(n => [n.key, `${id}_${n.key}`]));
      const nodes: AppNode[] = args.nodes.map(n => ({ id: ids[n.key], type: n.kind, position: { x: n.x, y: n.y }, data: { ...defaultData(n.kind), ...n.data }, selected: true }));
      const edges = args.edges.map((e, i) => ({ id: `${id}_edge_${i}`, source: ids[e.from] ?? e.from, target: ids[e.to], sourceHandle: "out", targetHandle: "in" }));
      controller.signal.throwIfAborted(); useBoard.getState().insertFragment(nodes, edges);
      result = { nodeIds: ids, boardId: task.boardId };
    } else if (task.capability === "canvas.run_node") {
      const nodeId = String(task.args.nodeId); assertRunKinds(nodeId);
      for (const currentId of flowRunNodeIds(nodeId)) {
        const current = useBoard.getState().nodes.find(n => n.id === currentId);
        if (current?.type === "videoEnhance" || current?.type === "imageEdit" && current.data.operation === "cutout") {
          const { assertAgentNewDerivedAvailable } = await import("../agentRuntime/derivedNodeHost");
          const upstream = collectUpstream(currentId);
          const source = current.type === "videoEnhance" ? upstream.videos[0] : upstream.images[0];
          await assertAgentNewDerivedAvailable(current.type, current.data, "", controller.signal, source);
          controller.signal.throwIfAborted();
        }
        if (current?.type === "enhanceLocal" && current.data.engine === "vosr") {
          const { checkVosrAvailability } = await import("../enhanceVosr");
          const availability = await checkVosrAvailability({ host: useSettings.getState().settings.comfy.host, signal: controller.signal, refresh: true });
          controller.signal.throwIfAborted();
          if (!availability.ok) throw Error(availability.message);
        }
        if (current?.type !== "enhanceLocal" || current.data.engine !== "seedvr") continue;
        const { checkSeedvrAvailability } = await import("../enhanceSeedvr");
        const availability = await checkSeedvrAvailability({ host: useSettings.getState().settings.comfy.host, signal: controller.signal, refresh: true });
        controller.signal.throwIfAborted();
        if (!availability.ok) throw Error(availability.message);
        if (current.data.seedvrDitModel && !availability.models.dit.includes(String(current.data.seedvrDitModel))) throw Error("所选 SeedVR2 DiT 模型不可用，请在 MOMO 内重新选择");
      }
      controller.signal.throwIfAborted(); assertScope(task); assertRunKinds(nodeId);
      let lastExecutedNode: string | undefined;
      const completed = await runFlow(nodeId, controller.signal, {
        beforeNode: currentId => {
          controller.signal.throwIfAborted();
          assertNotInFlight(currentId);
          if (!privateTasks.get(id)!.runIds?.includes(currentId)) throw Error("需要运行的节点已变化，请重新提交并审阅任务");
          const current = useBoard.getState().nodes.find(n => n.id === currentId);
          if (!runKinds.has(current?.type ?? "")) throw Error("上游需要运行未开放节点，请先在本机完成后重新提交");
          if (current?.type === "enhanceLocal") assertFreeEnhance(current.data.engine);
          lastExecutedNode = currentId;
          writingNode = currentId; expected.set(currentId, executionInputSignature(currentId, true));
        },
        afterNode: currentId => {
          expected.set(currentId, executionInputSignature(currentId)); writingNode = undefined;
          const current = useBoard.getState().nodes.find(n => n.id === currentId);
          if ((current?.type === "imageEdit" || current?.type === "videoEnhance") && current.data.status === "done" && current.data.productionReady !== true) throw Error("处理结果未通过检查，请在画布查看详细记录；已保留结果待检查");
        },
        runNode: async (currentId, runDefault) => {
          assertNotInFlight(currentId);
          const current = useBoard.getState().nodes.find(n => n.id === currentId);
          if (current?.type !== "videoEnhance") return runDefault();
          const startedAt = Date.now();
          const outcome = await runCanvasTaskNode(currentId, { boardId: task.boardId, signal: controller.signal, beforeSubmit: async () => {}, assertCurrent: () => controller.signal.throwIfAborted() });
          controller.signal.throwIfAborted();
          if (outcome.observed) throw Error("节点已有运行或排队任务，请等待完成后再提交");
          if (outcome.status === "done") useBoard.getState().updateData(currentId, { elapsedMs: Math.max(0, Date.now() - startedAt) }, { result: true });
          if (outcome.status !== "done") throw Error(outcome.error ?? "视频放大未完成，已保留本次结果待检查");
        },
      });
      controller.signal.throwIfAborted();
      if (!completed) {
        const last = useBoard.getState().nodes.find(n => n.id === lastExecutedNode);
        const reason = typeof last?.data.blockedReason === "string" ? last.data.blockedReason : typeof last?.data.error === "string" ? last.data.error : undefined;
        throw Error(reason ? `${reason}；本轮工作流未完成，旧结果不能作为本次交付` : "本轮工作流未完成，可能上游失败或仍在运行；旧结果不能作为本次交付");
      }
      const node = useBoard.getState().nodes.find(n => n.id === nodeId);
      if (node?.data.status !== "done") throw Error(String(node?.data.error ?? "节点未成功完成，请在画布查看原因"));
      result = nodeResult(nodeId);
    }
    if (!controller.signal.aborted && taskById(id).status === "running") patchTask(id, { status: "done", result: safeValue(result) });
  } catch (e) {
    if (taskById(id).status !== "cancelled") patchTask(id, { status: controller.signal.aborted ? "cancelled" : "error", error: compactError(String((e as Error).message ?? e)) });
  } finally { subscriptions.forEach(unsubscribe => unsubscribe()); privateTasks.get(id)!.controller = undefined; }
}
export function cancelLocalTask(id: string) {
  const task = taskById(id);
  if (["awaiting_review", "running"].includes(task.status)) { patchTask(id, { status: "cancelled" }); privateTasks.get(id)?.controller?.abort(); }
  return publicTask(id);
}
export function cancelAllLocalTasks() {
  for (const task of useLocalMcpTasks.getState().tasks) if (["awaiting_review", "running"].includes(task.status)) cancelLocalTask(task.taskId);
}
export function nodeResult(nodeId: string) {
  const node = useBoard.getState().nodes.find(n => n.id === nodeId);
  if (!node) throw Error("当前画布找不到节点");
  const d = node.data;
  const media = nodePreviewMedia(node);
  const singleImages = ["sceneComposite", "enhanceLocal", "vectorize", "ecomImage"].includes(node.type ?? "") && typeof d.result === "string" ? [d.result] : [];
  const images = media?.kind === "image" ? media.images ?? (singleImages.length ? singleImages : Array.isArray(d.results) ? d.results : [media.src]) : singleImages;
  const videos = d.videoResults ?? d.resultUrls ?? (media?.kind === "video" ? [media.src] : []);
  const audios = node.type === "audioGen" ? [d.resultUrl].filter(Boolean) : node.type === "audio" ? [d.src].filter(Boolean) : [];
  const files = [...images, ...(Array.isArray(videos) ? videos : []), ...audios].filter((v): v is string => typeof v === "string").map(localAssetPath).filter(Boolean);
  const dimensions = ["enhanceLocal", "vectorize", "imageEdit", "videoEnhance"].includes(node.type ?? "") && typeof d.resultW === "number" && d.resultW > 0 && typeof d.resultH === "number" && d.resultH > 0
    ? { width: d.resultW, height: d.resultH } : undefined;
  const svgAsset = node.type === "vectorize" && typeof d.result === "string" && d.result
    ? { url: d.result, path: localAssetPath(d.result) ?? undefined, mimeType: "image/svg+xml", pathCount: d.pathCount } : undefined;
  return safeValue({ nodeId, type: node.type, status: d.status, error: d.error, progress: d.progress, progressPct: d.progressPct,
    images, videos, audios, files, dimensions, svgAsset, blockedReason: node.type === "enhanceLocal" ? d.blockedReason : undefined,
    report: ["enhanceLocal", "vectorize", "imageEdit", "videoEnhance"].includes(node.type ?? "") ? d.report ?? d.agentSummary : undefined,
    productionReady: ["imageEdit", "videoEnhance"].includes(node.type ?? "") ? d.productionReady : undefined,
    text: d.textOut ?? (["llmText", "combine", "note", "prompt"].includes(node.type ?? "") ? d.result ?? d.text : undefined), picked: d.picked });
}
