import { agentQualityReportText } from './qualityReportText';
import { agentGenerationRequestCount } from './callLimitEstimate';
import { isAgentMultiStage, agentTaskNodeKind } from './multiStepPolicy';
import { assertAgentDerivedFactorTarget, AGENT_DERIVED_OUTPUT_KEYS, agentDerivedSourcePaths, assertAgentDerivedUpstream, isAgentDerivedKind, validateAgentDerivedData, resolveAgentEnhanceTarget, assertAgentSeedvrAvailable } from "./derivedTask";
import { getAgentDerivedCapability, agentDerivedRequirements, isAgentPaidImageTask, isAgentImageRequestTask } from './derivedCapabilities/index';
import { getImageRequestRejection } from '../imageRequestOutcome';
import { assertAgentTextModelSelection } from "./modelRouting";
import {agentRunModelsSignature,assertAgentLocalExecutionScopeLive,assertAgentLocalExecutionTasks,assertAgentLocalComfyBudget,assertAgentLocalComfyUpstream,assertAgentLocalComfyPlanInputs} from './localExecutionScope';
import {assertAgentComfyReachable} from './comfyAvailability';
import { assertAgentInputRebindReady } from "./inputRebind";
import {assertAgentAssetReplacementReady} from './assetReplacement';
import { agentDesignContractForTask } from "./designContract";
import type { AgentProviderJob, AgentRuntimeRun, AgentRuntimeTask, AgentTextRequest, AppNode, NodeKind, AssetItem } from "../types";
import { useBoard, defaultData, NODE_INPUTS, outPortType } from "../stores/boardStore";
import { useAssets } from "../stores/assetStore";
import { useComfy } from "../stores/comfyStore";
import { useSettings } from "../stores/settingsStore";
import { useRunTasks } from "../runControl";
import { hasCanvasNodeFlight } from "../canvasTask/runnerPolicy";
import { assertPlanContext, semanticSignature } from "../canvasTask/plan";
import { applyWirePlan, validateWirePlan, type WirePlan } from "../aiWire";
import { collectUpstream, runCanvasTaskNode,readCanvasNodeOutput } from "../runner";
// 规划与总控复用同一来源读取，避免另建媒体解析规则。
export { readCanvasNodeOutput };
import { imageDims } from "../imageInfo";
import {readAgentFullVideoDecode} from './videoDecodeHost';
import {agentVideoTechnicalChecks} from './mediaQuality';
import { assetToDataUrl, assetUrl, fetchBytes } from "../services/assetFiles";
import { imageAlpha } from "../imageAlpha";
import { agentImageOutputChecks, requiredAgentImageOutputChecks } from "./imageOutputChecks";
import { videoEngineCapability } from "../services/videoGen";
import { recoverComfyJobResult, pingComfy } from "../services/comfy";
import { loadComfyRuntime, useComfyRuntime } from "../comfyRuntime";
import { comfyOutputRoots } from "../comfyOutput";
import { hashDataUrl, isTauri } from "../utils";
import { exactAgentModel, agentFingerprint, agentModelsSignature, inspectAgentModel, safeAgentText, validateAgentImageTask } from "./models";
import type { AgentStepInspection, AgentStepResult } from "./scheduler";
import { assertAgentTextCurrentSourceProtection } from "./textRepairSources";
import { agentTextRequest, assertAgentContentTaskScope } from "./content";
import { getAgentRun, useAgentRuns } from "./store";
import {assertAgentStepSourceReadiness} from './stepSourceReadiness';
import { useSkills } from "../stores/skillStore";
import { assertAgentSkillSourcesForSubmit } from "./skillContracts";
import {agentTaskPhysicalSources,agentTaskGroupConfiguration} from './groupInputs';

const derivedOutputKeys = AGENT_DERIVED_OUTPUT_KEYS;
const outputKeys = new Set(["agentFactorTarget", ...derivedOutputKeys, "result", "results", "resultUrl", "resultUrls", "videoResults", "textOut", "textOutEdited", "shots", "fallbackModel", "resultDiagnostics", "picked", "status", "error", "progress", "progressPct", "history", "rev", "inputSig", "name"]);
export function agentTaskNode(run: AgentRuntimeRun, task: AgentRuntimeTask) {
  assertAgentLocalExecutionTasks(run,[task],true);
  const b = useBoard.getState();
  if (b.activeId !== run.boardId || !b.boards[run.boardId]) throw Error("已切换画布，请回到原画布恢复任务");
  const n = b.nodes.find(n => n.id === task.nodeId);
  if (!n || n.type !== agentTaskNodeKind(task.kind) || (isAgentMultiStage(task.kind) || task.kind === 'svgDraw') && n.data.agentCapability !== task.kind) throw Error("任务节点已删除、撤销或类型变化，请恢复原节点或重新规划");
  assertAgentLocalExecutionTasks(run,[{...task,data:n.data as Record<string,unknown>}],true);
  if (isAgentDerivedKind(task.kind)) assertAgentDerivedFactorTarget(n.data);
  if (run.textRouting || task.modelSelection) {
    assertAgentTextModelSelection(run, { ...task, data: n.data as Record<string, unknown> }, agentFingerprint);
    if (run.textRouting?.modelsSignature !== agentModelsSignature()) throw Error("本轮模型配置已变化，禁止恢复时重新选模或调用备用服务");
  }
  return n;
}
export function agentTaskSignature(run: AgentRuntimeRun, task: AgentRuntimeTask, staticTextOverride?: string) {
  const b = useBoard.getState(), n = agentTaskNode(run, task);
  if(staticTextOverride!==undefined&&!['prompt','note'].includes(task.kind))throw Error('只有原静态文本任务允许计算文字版本签名');
  const data = Object.fromEntries(Object.entries(staticTextOverride===undefined?n.data:{...n.data,text:staticTextOverride}).filter(([k]) => !outputKeys.has(k) && !(isAgentDerivedKind(task.kind) && n.data.factor !== undefined && k === "target")));
  return agentFingerprint({ kind: n.type, data, input: collectUpstream(n.id), edges: b.edges.filter(e => e.target === n.id).map(e => [e.source, e.sourceHandle, e.targetHandle]), models: agentRunModelsSignature(run), contentPolicy: run.contentPolicy, ...(task.groupInputs?{groupInputs:agentTaskGroupConfiguration(run,task,b)}:{}), textContractKind: task.textContract?.kind, ...(task.modelSelection ? { modelSelection: task.modelSelection } : {}), ...(agentDesignContractForTask(run, task) ? { designContract: agentDesignContractForTask(run, task), designVariantRework: run.designBinding?.variantRework } : {}), ...(task.textContract?.skillScope ? { skillScope: task.textContract.skillScope } : {}), textRepair: task.textContract?.repair ? { ...task.textContract.repair, sourceResponse: task.attempts.find(a => a.id === task.textContract!.repair!.sourceAttemptId)?.modelResponseText } : undefined,
    template: n.type === "comfy" ? useComfy.getState().templates.find(t => t.id === n.data.templateId) : undefined });
}
export function agentTaskConfiguration(run: AgentRuntimeRun, task: AgentRuntimeTask) {
  const b = useBoard.getState(), n = agentTaskNode(run, task);
  return agentFingerprint({ kind: n.type, data: Object.fromEntries(Object.entries(n.data).filter(([k]) => !outputKeys.has(k) && !(isAgentDerivedKind(task.kind) && n.data.factor !== undefined && k === "target"))), edges: b.edges.filter(e => e.target === n.id).map(e => [e.source, e.sourceHandle, e.targetHandle]), models: agentRunModelsSignature(run), contentPolicy: run.contentPolicy, ...(task.groupInputs?{groupInputs:agentTaskGroupConfiguration(run,task,b)}:{}), textContractKind: task.textContract?.kind, ...(task.modelSelection ? { modelSelection: task.modelSelection } : {}), ...(agentDesignContractForTask(run, task) ? { designContract: agentDesignContractForTask(run, task), designVariantRework: run.designBinding?.variantRework } : {}), ...(task.textContract?.skillScope ? { skillScope: task.textContract.skillScope } : {}), textRepair: task.textContract?.repair ? { ...task.textContract.repair, sourceResponse: task.attempts.find(a => a.id === task.textContract!.repair!.sourceAttemptId)?.modelResponseText } : undefined, template: n.type === "comfy" ? useComfy.getState().templates.find(t => t.id === n.data.templateId) : undefined,
    context: task.inputs.map(id => { const n = b.nodes.find(n => n.id === id); return n ? semanticSignature(n, b.edges) : "missing"; }) });
}
export function agentTaskOutputFingerprint(run: AgentRuntimeRun, task: AgentRuntimeTask, staticTextOverride?: string) {
  if(staticTextOverride!==undefined&&!['prompt','note'].includes(task.kind))throw Error('只有原静态文本任务允许计算文字版本指纹');
  const node = agentTaskNode(run, task), d = (staticTextOverride===undefined?node.data:{...node.data,text:staticTextOverride}) as Record<string, unknown>;
  return agentOutputDataFingerprint(d, isAgentDerivedKind(task.kind));
}
/** 新输出只读预测沿用原完整字段指纹，不能临时改真实board来算。 */
function agentOutputDataFingerprint(data:Record<string,unknown>,derived=false){return agentFingerprint(Object.fromEntries(Object.entries(data).filter(([k]) => ["text", "result", "results", "resultUrl", "resultUrls", "videoResults", "textOut", "picked", ...(derived ? derivedOutputKeys : [])].includes(k))))}
export function agentTaskProjectedOutputFingerprint(run:AgentRuntimeRun,task:AgentRuntimeTask,outputs:Record<string,unknown>){return agentOutputDataFingerprint({...agentTaskNode(run,task).data,...outputs},isAgentDerivedKind(task.kind))}
/** 引用图库文件的新图片/角色节点也保留真实资产ID；不把同节点的旧版本全当本轮输入。 */
export function collectAgentInputAssetIds(run: AgentRuntimeRun, task: AgentRuntimeTask) {
  const input = collectUpstream(task.nodeId), sources = [...input.images, ...input.videos, ...input.audios];
  const library = useAssets.getState().items.filter(a => !a.deletedAt);
  // 来源按原runner实际消费顺序登记；图库按入库倒排，不能用于首尾/多图语义。
  const consumed = sources.flatMap(src => { const hash = src.startsWith("data:") ? hashDataUrl(src) : undefined; return library.filter(a => src === a.path || src === assetUrl(a.path) || !!hash && a.contentHash === hash).map(a => a.id); });
  return [...new Set([...consumed, ...task.dependsOn.flatMap(d => run.tasks.find(t => t.id === d)?.outputAssetIds ?? []), ...(agentDesignContractForTask(run, task)?.sources.map(s => s.id) ?? [])])];
}
export async function inspectAgentTask(run: AgentRuntimeRun, task: AgentRuntimeTask): Promise<AgentStepInspection> {
  assertAgentLocalExecutionScopeLive(run);
  assertAgentContentTaskScope(run, [task]);
  const node = agentTaskNode(run, task), d = node.data as Record<string, unknown>;if(run.localExecutionScope&&task.kind==='comfy')assertAgentLocalComfyUpstream(run,task,collectUpstream(node.id));
  if (d.ignored || task.status !== "running" && (d.status === "running" || useRunTasks.getState().tasks[node.id] || hasCanvasNodeFlight(run.boardId, node.id))) throw Error("节点被忽略或已有手动/排队任务，自主任务不能认领");
  const expected = task.groupInputs?agentTaskPhysicalSources(run,task,useBoard.getState()):[...task.dependsOn.map(id => run.tasks.find(t => t.id === id)!.nodeId), ...task.inputs];
  const actual = useBoard.getState().edges.filter(e => e.target === node.id).map(e => e.source);
  if (actual.length !== expected.length || expected.some(id => !actual.includes(id))) throw Error("节点依赖连线已改变，请重新规划或恢复原连线");
  if (["imageGen", "videoGen"].includes(task.kind) && (Number(d.parallel ?? 1) !== 1 || task.kind === "videoGen" && Number(d.count ?? 1) !== 1)) throw Error("自主任务保持单路执行，视频仍每节点单份，请恢复数量和并行参数");
  assertAgentStepSourceReadiness(run,task,useAgentRuns.getState().runs,useBoard.getState());
  if (isAgentDerivedKind(task.kind)) {
    validateAgentDerivedData(task.kind, Object.fromEntries(Object.entries(d).filter(([key]) => getAgentDerivedCapability(task.kind)!.fields.includes(key) && !(d.factor !== undefined && key === 'target'))));
    const upstream = collectUpstream(node.id), images = agentDerivedSourcePaths(task.kind, upstream);
    assertAgentDerivedUpstream(task.kind, d, upstream);
    if (task.kind === "psdExport") await (await import("./psdExportHost")).inspectAgentPsdExport(run, task);
    if (task.kind === 'videoDub' || task.kind === 'sceneComposite' || task.kind === 'imageEdit' && d.operation === 'mark') (await import('./manualMedia')).assertAgentManualMediaReady(run, task, node);
    if (task.kind === 'imageEdit' || task.kind === 'videoEnhance') { const { assertAgentNewDerivedAvailable } = await import('./derivedNodeHost'); await assertAgentNewDerivedAvailable(task.kind, d, [run.contentPolicy?.source ?? run.goal, ...(run.questions ?? []).filter(q => q.answer).map(q => q.answer)].join('\n'), undefined); }
    if (task.kind === 'enhanceLocal') { const size = await imageDims(images[0]); if (!size) throw Error('无法读取派生源图'); resolveAgentEnhanceTarget(d, size); }
  }
  if (isAgentMultiStage(task.kind) && d.imageModelId !== undefined && d.imageModelId !== d.modelId) throw Error("节点绘画模型已变化，请在原创作助手任务中重新审阅模型；没有自动换模");
  const currentTask = { ...task, data: task.kind === "audioGen" ? { ...d, text: String(d.text ?? "").trim() || collectUpstream(node.id).texts.join("\n") } : d };
  if (task.kind === "imageGen") validateAgentImageTask(currentTask, collectUpstream(node.id).images.length > 0);
  const model = inspectAgentModel(currentTask);
  if (task.kind === "comfy" && !useComfy.getState().templates.some(t => t.id === d.templateId)) throw Error("ComfyUI 模板已不存在");
  if (task.kind === "videoGen") {
    const c = exactAgentModel("video", d.modelId as string), duration = Number(d.duration), cap = videoEngineCapability(c).duration;
    if (!Number.isFinite(duration) || duration <= 0 || cap && (duration < cap.min || duration > cap.max || cap.step && Math.abs((duration - cap.min) / cap.step % 1) > 0.001)) throw Error("节点时长超出当前视频适配器范围，请在节点修改后重新审阅");
  }
  const upstream = collectUpstream(node.id);
  if (run.textRouting) { assertAgentTextModelSelection(run, currentTask, agentFingerprint, upstream); if (run.textRouting.modelsSignature !== agentModelsSignature()) throw Error("本轮自动选模配置变化，禁止重新排名/备用调用"); }
  if (task.kind === "llmText" && !upstream.texts.join("").trim() && !upstream.images.length) throw Error("文本任务缺少真实上游内容");
  if (task.kind === "imageGen" && !String(d.prompt || upstream.texts.join("")).trim() && !upstream.images.length) throw Error("图片任务缺少提示词和参考图");
  return { ...model, requestCount: agentGenerationRequestCount(currentTask, model), signature: agentTaskSignature(run, task), previousOutputFingerprint: agentTaskOutputFingerprint(run, task) };
}

/** 落图使用固定节点 ID 和现有撤销事务；已有用户节点从不搬动。 */
function prepareAgentNodes(run: AgentRuntimeRun) {
  assertAgentLocalExecutionScopeLive(run);assertAgentLocalComfyPlanInputs(run,run.tasks,readCanvasNodeOutput);
  assertAgentContentTaskScope(run, run.tasks);
  const b = useBoard.getState();
  assertPlanContext({ boardId: run.boardId, signatures: run.contextSignatures ?? {} }, b.activeId, b.nodes, b.edges);
  if (run.modelsSignature !== agentRunModelsSignature(run)) throw Error("规划后模型配置发生变化，请重新规划");
  const nodes: WirePlan["nodes"] = run.tasks.map(t => ({ ref: t.id, kind: agentTaskNodeKind(t.kind), note: t.goal, data: { ...(isAgentMultiStage(t.kind) ? { agentCapability: t.kind, ...(t.kind === "parts" || t.kind === "creativePreset" ? { operation: t.kind } : {}), ...(t.data.modelId ? { imageModelId: t.data.modelId } : {}) } : t.kind === 'svgDraw' ? { agentCapability: t.kind } : {}), ...(t.kind === "imageEdit" && t.data.operation === "hybrid" ? { ...defaultData("enhanceLocal"), engine: "hybrid", ...(t.data.factor !== undefined ? { agentFactorTarget: defaultData("enhanceLocal").target } : {}) } : {}), ...t.data, ...(t.kind === "enhanceLocal" && t.data.factor !== undefined ? { agentFactorTarget: defaultData("enhanceLocal").target } : {}), ...(t.kind === "imageGen" ? { count: t.data.count ?? 1, parallel: 1 } : {}), ...(t.kind === "sceneComposite" ? { autoAnalyze: false, autoPlace: false } : {}), status: "idle" } }));
  const existingRefs = Object.fromEntries(Object.keys(run.contextSignatures ?? {}).map(id => [id, id]));
  const edges: WirePlan["edges"] = run.tasks.flatMap(t => [...t.dependsOn, ...t.inputs].map(from => {
    const source = run.tasks.find(n => n.id === from), old = b.nodes.find(n => n.id === from);
    const kind = source ? agentTaskNodeKind(source.kind) : old?.type, data = source ? { ...defaultData(agentTaskNodeKind(source.kind)), ...source.data } : old?.data;
    const port = kind && data ? outPortType(kind as NodeKind, data as AppNode["data"]) : null;
    const allowed = NODE_INPUTS[agentTaskNodeKind(t.kind)];
    if (!port || !allowed[port] && !(t.kind === 'svgDraw' && port === 'image')) throw Error(`任务「${t.goal}」不支持该上游输出，请重新规划`);
    return { from, to: t.id, port };
  }));
  // 新图放到原节点右侧；不重排用户固定的位置，也不覆盖已有节点。
  const x = b.nodes.length ? Math.max(...b.nodes.filter(n => !n.parentId).map(n => n.position.x + (n.measured?.width ?? 340)), 0) + 120 : 100;
  return [{ summary: run.summary, nodes, edges }, { x, y: 100 }, { boardId: run.boardId, existingRefs, nodeIds: Object.fromEntries(run.tasks.map(t => [t.id, t.nodeId])) }] as const;
}

/** 写意图前只读预检；实际落图时复用同一判定并再次核对现场。 */
export function validateAgentNodes(run: AgentRuntimeRun) { validateWirePlan(...prepareAgentNodes(run)); }
export function applyAgentNodes(run: AgentRuntimeRun) { applyWirePlan(...prepareAgentNodes(run)); }

export async function executeAgentTask(run: AgentRuntimeRun, task: AgentRuntimeTask, beforeSubmit: (request?: AgentTextRequest) => Promise<void | import("../types").AgentImageRequestHooks>, signal: AbortSignal, onProviderJob?: (job: AgentProviderJob) => Promise<void>): Promise<AgentStepResult> {
  assertAgentContentTaskScope(run, [task]);
  const boardId = run.boardId, revision = run.revision, taskId = task.id, nodeId = task.nodeId, kind = task.kind;
  const userScope = (value: AgentRuntimeRun) => agentFingerprint({ goal: value.goal, source: value.contentPolicy?.source, answers: value.questions?.filter(q => q.answer).map(q => ({ id: q.id, answer: q.answer })) });
  const originalScope = userScope(run);
  const assertScope = () => {
    signal.throwIfAborted();
    const live = getAgentRun(run.id), current = live.tasks.find(t => t.id === taskId);
    assertAgentLocalExecutionScopeLive(live);
    if (live.boardId !== boardId || live.revision !== revision || live.status === "canceled" || !current || current.nodeId !== nodeId || current.kind !== kind || userScope(live) !== originalScope) throw Error("原用户要求、任务版本或归属已变化/取消，旧执行不得继续提交");
    assertAgentContentTaskScope(live, [current]);if(live.localExecutionScope&&current.kind==='comfy')assertAgentLocalComfyUpstream(live,current,collectUpstream(current.nodeId));
    return { live, current };
  };
  assertScope();
  const node = agentTaskNode(run, task);
  if (task.kind === "prompt" || task.kind === "note") return { status: "done", outputs: [String(node.data.text)], assetIds: [], outputFingerprint: agentTaskOutputFingerprint(run, task), quality: [{ rule: "text-not-empty", passed: !!String(node.data.text ?? "").trim(), evidence: "读取原画布静态文本，未调用模型" }] };
  const signature = agentTaskSignature(run, task);
  const rawRequest = agentTextRequest(run, task, collectUpstream(task.nodeId));
  if (rawRequest && rawRequest.user.length > 48000) throw Error("正文上下文超过48000字，未截断原始约束；请精简上游后重新审阅");
  const textRequest = rawRequest ? { ...rawRequest, system: safeAgentText(rawRequest.system, 16000), user: safeAgentText(rawRequest.user, 48000) } : undefined;
  let received: { request: AgentTextRequest; raw: string; body: string } | undefined;
  const assertCurrent = () => {
    const { live, current } = assertScope();
    assertAgentTextCurrentSourceProtection(live, current, current.textContract?.repair, { current: agentTaskNode(live, current).data.result, ...(received ? { received } : {}) });
    assertAgentInputRebindReady(live);
    assertAgentAssetReplacementReady(live);
    if (agentTaskSignature(live, current) !== signature) throw Error("输入已变化，旧结果不得覆盖当前节点");
  };
  if (task.kind === "psdExport") return (await import("./psdExportHost")).executeAgentPsdExport(run, task, beforeSubmit, signal, assertCurrent);
  const result = await runCanvasTaskNode(task.nodeId, { boardId: run.boardId, agentCapability: isAgentMultiStage(task.kind) ? task.kind : undefined, derivedUserText: [run.contentPolicy?.source ?? run.goal, ...(run.questions ?? []).filter(q => q.answer).map(q => q.answer)].join('\n'),...(run.localExecutionScope?{beforeRun:assertCurrent}:{}), beforeSubmit: async () => {
    assertCurrent();
    if (run.designRequest && task.kind === "llmText" && run.designBinding?.phase !== "ready") throw Error("原设计合同尚未冻结，请在当前对话继续原任务；未提交生成");
    if (task.textContract?.skillScope) assertAgentSkillSourcesForSubmit(task.textContract.skillScope, useSkills.getState().skills);
    if (run.designBinding?.taskId === task.id) { const { verifyAgentDesignSourcesForSubmit } = await import("./designDelivery"); await verifyAgentDesignSourcesForSubmit(run.id, task.id); assertCurrent(); }
    const { verifyAgentTaskInputBinding } = await import("./runtime");
    await verifyAgentTaskInputBinding(run.id, signal, task.id); assertCurrent();
    if(task.kind==='comfy'){
      const host=run.localExecutionScope?.comfy.host??useSettings.getState().settings.comfy.host;
      await assertAgentComfyReachable(host,pingComfy,assertCurrent);
      assertAgentLocalComfyBudget(getAgentRun(run.id),'before-intent',task.id);
    }
    if (agentDerivedRequirements(task.kind, node.data).includes('seedvr')) {
      const { readAgentSeedvrAvailability } = await import('./derivedAvailability');
      assertAgentSeedvrAvailable(await readAgentSeedvrAvailability(useSettings.getState().settings.comfy.host, signal)); assertCurrent();
    }
    if (agentDerivedRequirements(task.kind, node.data).includes('vosr')) {
      const { readAgentVosrAvailability } = await import('./derivedAvailability');
      getAgentDerivedCapability(task.kind)!.assertAvailable(node.data, { vosr: await readAgentVosrAvailability(useSettings.getState().settings.comfy.host, signal) }); assertCurrent();
    }
    if (task.kind === 'imageEdit' || task.kind === 'videoEnhance') { const { assertAgentNewDerivedAvailable } = await import('./derivedNodeHost'); await assertAgentNewDerivedAvailable(task.kind, node.data, [run.contentPolicy?.source ?? run.goal, ...(run.questions ?? []).filter(q => q.answer).map(q => q.answer)].join('\n'), signal, getAgentDerivedCapability(task.kind)?.source.media === 'video' ? collectUpstream(task.nodeId).videos[0] : collectUpstream(task.nodeId).images[0]); assertCurrent(); }
    const imageRequests = await beforeSubmit(textRequest);
    if(task.kind==='comfy')assertAgentLocalComfyBudget(getAgentRun(run.id),'after-intent',task.id);
    await verifyAgentTaskInputBinding(run.id, signal, task.id); assertCurrent();
    if (run.designBinding?.taskId === task.id) { const { verifyAgentDesignSourcesForSubmit } = await import("./designDelivery"); await verifyAgentDesignSourcesForSubmit(run.id, task.id); assertCurrent(); }
    // 保存意图期间也可能发生编辑；仅提交边界检查live，已提交回包/原候选审核沿冻结快照。
    if (task.textContract?.skillScope) assertAgentSkillSourcesForSubmit(task.textContract.skillScope, useSkills.getState().skills);
    assertCurrent();
    return imageRequests ? { ...imageRequests, assertCurrent: () => { imageRequests.assertCurrent(); assertCurrent(); }, inputAssetIds: collectAgentInputAssetIds(run, task) } : undefined;
  }, textRequest, signal, onProviderJob, assertCurrent });
  if (textRequest && result.status === "done" && result.modelResponseText !== undefined && result.outputs.length === 1) received = { request: textRequest, raw: result.modelResponseText, body: result.outputs[0] };
  if (result.observed) return { ...result, status: "unknown", error: "节点已有手动任务，不能把它作为本轮成果" };
  if (result.status !== "done") {
    if (result.status !== 'blocked' && (isAgentImageRequestTask(task.kind, task.data) || isAgentMultiStage(task.kind))) {
      const rejection = getImageRequestRejection(result.imageRequestError);
      // 付费派生的已知输出门禁继续保留原分类；调度器还须核实全部原图回执已完成。
      const rejectedOutput = result.contentRejected === true && isAgentPaidImageTask(task.kind, task.data);
      return { ...result, status: rejection || rejectedOutput ? 'failed' : 'unknown', error: rejection ? safeAgentText(rejection.reason, 1000) : result.error ? safeAgentText(result.error, 1000) : undefined };
    }
    return { ...result, error: result.error ? safeAgentText(result.error, 1000) : undefined };
  }
  try {
    assertCurrent();
    return await reviewAgentOutputs(run, task, result, assertCurrent, signal);
  } catch (e) {
    // 过期结果不能采用，但已收到的原回包仍须沿原attempt留审计证据。
    if (result.modelResponseText !== undefined) throw Object.assign(new Error(e instanceof Error ? e.message : String(e)), { modelResponseText: result.modelResponseText, cause: e });
    throw e;
  }
}

export async function reviewAgentOutputs(run: AgentRuntimeRun, task: AgentRuntimeTask, result: AgentStepResult, assertCurrent?: () => void, signal:AbortSignal=new AbortController().signal): Promise<AgentStepResult> {
  if (task.kind === "psdExport") return (await import("./psdExportHost")).reviewAgentPsdExport(run, task, result, assertCurrent, signal);
  const revision = run.revision;
  const currentTask = getAgentRun(run.id).tasks.find(t => t.id === task.id);
  const attemptId = currentTask?.attempts[currentTask.attempts.length - 1]?.id;
  const signature = agentTaskSignature(run, task), outputFingerprint = agentTaskOutputFingerprint(run, task);
  const assetIds=result.assetIds??[];
  if(new Set(assetIds).size!==assetIds.length)throw Error('本轮输出资产ID重复，保留待核对');
  const assets=assetIds.map(id=>useAssets.getState().items.find(a=>a.id===id&&!a.deletedAt));
  // 冻结媒体身份，不冻结标签/收藏等非语义元数据；旧缺失agentRun不补造归属。
  const assetVersion=(a:AssetItem)=>agentFingerprint({id:a.id,kind:a.kind,path:a.path,mime:a.mime,contentHash:a.contentHash,createdAt:a.createdAt,boardId:a.boardId,nodeId:a.nodeId,agentRun:a.agentRun,director:a.director,lineage:a.lineage,deletedAt:a.deletedAt});
  const assetVersions=assets.map(a=>a?assetVersion(a):null);
  const verify = () => {
    signal.throwIfAborted();
    assertCurrent?.();
    const live = getAgentRun(run.id), current = live.tasks.find(t => t.id === task.id);
    if (live.boardId !== run.boardId || live.revision !== revision || !current || current.nodeId !== task.nodeId || current.kind !== task.kind
      || current.attempts[current.attempts.length - 1]?.id !== attemptId) throw Error("检查期间任务、尝试版本或节点归属已变化，保留结果待核对");
    if (agentTaskSignature(live, current) !== signature || agentTaskOutputFingerprint(live, current) !== outputFingerprint) throw Error("检查期间输入或节点产物已变化，旧检查不能认领新结果");
    for(const [index,id]of assetIds.entries()){
      const matches=useAssets.getState().items.filter(a=>a.id===id&&!a.deletedAt),a=matches[0];
      if(matches.length!==1||assetVersion(a)!==assetVersions[index])throw Error('检查期间原资产路径、版本或归属已变化，结果保留待核对');
      if(a.boardId!==undefined&&a.boardId!==run.boardId||a.nodeId!==undefined&&a.nodeId!==task.nodeId||a.agentRun&&(a.agentRun.runId!==run.id||a.agentRun.taskId!==task.id||a.agentRun.attemptId!==attemptId))throw Error('输出资产明确属于其他画布、任务或尝试，禁止串用质量结果');
    }
  };
  verify();
  const quality: AgentStepResult["quality"] = [{ rule: "fresh-output", passed: result.outputs.length > 0, evidence: "由本轮严格单步执行器返回，未采用节点旧 done" }];
  if (isAgentDerivedKind(task.kind)) {
    if (task.kind === 'videoDub' && (agentTaskNode(run, task).data.mediaExecution as {sourceAudio?:string} | undefined)?.sourceAudio !== collectUpstream(task.nodeId).audios[0]) throw Error('配音音频来源已变化，不能采用原检查');
    const { reviewAgentDerivedOutput } = await import('./derivedOutputHost');
    return reviewAgentDerivedOutput({ run: getAgentRun(run.id), task: getAgentRun(run.id).tasks.find(t => t.id === task.id)!, node: agentTaskNode(run, task), result: { ...result, quality }, assets, source: agentDerivedSourcePaths(task.kind, collectUpstream(task.nodeId))[0] ?? '', sources: agentDerivedSourcePaths(task.kind, collectUpstream(task.nodeId)), ...(isAgentMultiStage(task.kind) ? { readFacts: (kind, _source, outputs, data, signal) => import('./multiStepRunner').then(m => m.inspectAgentMultiOutput(kind, task.nodeId, outputs, data, signal)) } : task.kind === 'imageEdit' || task.kind === 'videoEnhance' || task.kind === 'audioGen' || task.kind === 'videoDub' || task.kind === 'sceneComposite' || task.kind === 'svgDraw' || isAgentPaidImageTask(task.kind, task.data) || task.kind === 'relight' || task.kind === 'multiAngle' ? { readFacts: (await import('./derivedNodeHost')).readAgentNewDerivedFacts } : {}), signature, outputFingerprint, verify, signal, ...(isAgentPaidImageTask(task.kind, task.data) ? { paidProtocol: exactAgentModel('image', task.data.modelId as string).protocol, paidOriginalAssets: (Array.isArray(agentTaskNode(run, task).data.paidOriginalAssetIds) ? agentTaskNode(run, task).data.paidOriginalAssetIds as string[] : []).flatMap(id => { const item = useAssets.getState().items.find(a => a.id === id && !a.deletedAt); return item ? [item] : []; }) } : {}) });
  }
  const media = task.kind === "imageGen" || task.kind === "videoGen";
  quality.push({ rule: "asset-registration", passed: !media || assets.length > 0 && assets.every(Boolean), evidence: media ? `本轮原图库登记 ${assets.filter(Boolean).length} 项` : "文本保存在原节点；ComfyUI 媒体逐项核验" });
  if (task.kind === "imageGen") {
    const expected = Number(task.data.count ?? 1), registeredImages = assets.filter(a => a?.kind === "image").length;
    quality.push({ rule: "image-count", passed: Number.isSafeInteger(expected) && expected > 0 && result.outputs.length === expected && assets.length === expected && registeredImages === expected, evidence: `请求 ${expected} 张 / 实际输出 ${result.outputs.length} 张 / 原图库图片 ${registeredImages} 项；数量不符保留原成果待核对，不自动补跑` });
  }
  try {
    for (const a of assets) {
      if (!a) throw Error("输出资产记录已丢失");
      if (a.kind === "image") {
        const src = await assetToDataUrl(a.path, a.mime); verify();
        const current = agentTaskNode(run, task).data as Record<string, unknown>, ratio = String(current.aspect ?? "").split(":").map(Number);
        if (task.kind === "imageGen" && requiredAgentImageOutputChecks(task.data).length) {
          const bytes = task.data.outputFormat === "gif" || task.data.outputFormat === "svg" ? (await fetchBytes(a.path)).bytes : undefined; verify();
          const alpha = task.data.background === "transparent" ? await imageAlpha(src, 250) : undefined; verify();
          quality.push(...agentImageOutputChecks(task.data, { bytes, alpha }));
        }
        const dims = await imageDims(src); verify();
        quality.push({ rule: "image-decode", passed: !!dims?.w && !!dims.h, evidence: dims ? `${dims.w} × ${dims.h} 像素，可解码` : "图片不可解码" });
        if (dims && ratio.length === 2 && ratio.every(n => n > 0)) quality.push({ rule: "aspect", passed: Math.abs(dims.w / dims.h / (ratio[0] / ratio[1]) - 1) < 0.025, evidence: `请求 ${current.aspect}，实际 ${dims.w}:${dims.h}` });
        const diagnostics = current.resultDiagnostics as { requestedSize?: string }[] | undefined;
        const requested = diagnostics?.[0]?.requestedSize?.match(/^(\d+)x(\d+)$/);
        const expected = requested ? [Number(requested[1]), Number(requested[2])] : current.size === "custom" ? [Number(current.width), Number(current.height)] : null;
        if (dims && expected?.every(n => n > 0)) quality.push({ rule: "dimensions", passed: dims.w === expected[0] && dims.h === expected[1], evidence: `适配器请求 ${expected[0]}×${expected[1]}，实际 ${dims.w}×${dims.h}` });
      } else if (a.kind === "video") {
        const full = await readAgentFullVideoDecode(a.path,verify,signal);
        const current = agentTaskNode(run, task).data as Record<string, unknown>;
        quality.push(full.quality,...agentVideoTechnicalChecks(full.meta,current));
      }
    }
  } catch (e) { quality.push({ rule: "file-readable", passed: false, evidence: safeAgentText(String(e), 1000) }); }
  if (task.kind === "comfy") {
    const d = agentTaskNode(run, task).data as Record<string, unknown>, count = (Array.isArray(d.results) ? d.results.length : 0) + (Array.isArray(d.videoResults) ? d.videoResults.length : 0);
    quality.push({ rule: "comfy-assets", passed: assets.filter(Boolean).length === count, evidence: `${count} 个媒体输出 / ${assets.filter(Boolean).length} 个图库资产` });
  }
  verify();
  return { ...result, quality, outputFingerprint };
}

/** 明确恢复同一个已受理任务，只下载历史产物；既不运行节点，也不创建新提交。 */
export async function restoreAgentComfyOutputs(run: AgentRuntimeRun, task: AgentRuntimeTask, job: AgentProviderJob, startedAt: number, assertCurrent: () => void, signal: AbortSignal,hooks?:{beforeOutputs?:()=>void;afterOutputs?:()=>void}): Promise<AgentStepResult> {
  if (task.kind !== "comfy") throw Error("此恢复入口仅支持已有 ComfyUI 任务");
  assertCurrent();
  if (isTauri) await loadComfyRuntime();
  const result = await recoverComfyJobResult(job, { signal, localOutputRoots: isTauri ? comfyOutputRoots(useComfyRuntime.getState()) : undefined });
  assertCurrent();
  const assetIds: string[] = [], images: string[] = [], videos: string[] = [];
  for (const [kind, sources] of [["image", result.images], ["video", result.videos]] as const) {
    for (const src of sources) {
      assertCurrent();
      const hash = src.startsWith("data:") ? hashDataUrl(src) : undefined;
      const existing = hash ? useAssets.getState().items.find(a => a.nodeId === task.nodeId && a.boardId === run.boardId && a.createdAt >= startedAt && a.contentHash === hash && !a.deletedAt && !assetIds.includes(a.id)) : undefined;
      const asset = existing ?? await useAssets.getState().collect({ src, kind, nodeId: task.nodeId, boardId: run.boardId, name: task.goal, model: `ComfyUI 原任务 ${job.id}` });
      assertCurrent();
      if (!asset) throw Error("原任务结果已找到，但图库保存失败；保留未知状态，不会重提生成");
      assetIds.push(asset.id);
      (kind === "image" ? images : videos).push(isTauri ? assetUrl(asset.path) : src);
    }
  }
  assertCurrent();
  hooks?.beforeOutputs?.();
  useBoard.getState().updateData(task.nodeId, { status: "done", error: undefined, results: images, picked: 0, videoResults: videos.length ? videos : undefined, textOut: result.texts.join("\n\n") || undefined, textOutEdited: false, progress: result.localRecovered ? "从本机文件恢复" : undefined, progressPct: undefined }, { result: true });
  hooks?.afterOutputs?.();
  const review = await reviewAgentOutputs(run, task, { status: "done", outputs: [...images, ...videos, ...result.texts], assetIds }, assertCurrent, signal);
  assertCurrent();
  return { ...review, quality: review.quality?.map(q => q.rule === "fresh-output" ? { ...q, evidence: "读取原任务ID的历史输出，未提交新生成请求" } : q) };
}

export function publishAgentQuality(run: AgentRuntimeRun) {
  // 检查信息来自任务账本，由详细记录呈现；已有画布便签保持原样。
  return agentQualityReportText(run);
}
