/** 本机服务只开放显式目录，不转发用户配置的其他 MCP 服务器。 */
import { useBoard } from "../stores/boardStore";
import { useSettings } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { useUi } from "../stores/uiStore";
import { useDirector } from "../stores/directorStore";
import { useComfy } from "../stores/comfyStore";
import { compactError } from "../errorText";
import type { ComfyExposedParam } from "../types";
import { executeCapability, getCapability } from "../capability";
import "../capability/builtin";
import { cancelLocalTask, nodeResult, object, onlyKeys, publicTask, safeValue, submitLocalTask, textArg } from "./tasks";
import { getAgentDerivedCapability } from "../agentRuntime/derivedCapabilities";
import {readAgentBridgeState} from '../agentRuntime/canvasBridge';
export { approveLocalTask } from "./tasks";

const readCapabilities = ["director.project_summary", "director.segment_status", "comfy.template_list"];
const taskCapabilities = ["canvas.create_workflow", "canvas.run_node"];
const editCapability = getAgentDerivedCapability("imageEdit")!, videoCapability = getAgentDerivedCapability("videoEnhance")!;
// 从派生能力登记表直接生成公开参数说明，避免 MCP 与执行校验各维护一套规则。
const processingSchemas = JSON.stringify({
  imageEdit: editCapability.schemaVariants!().filter(v => (v.properties.operation as { const?: string }).const !== "hybrid"),
  videoEnhance: { type: "object", additionalProperties: false, properties: Object.fromEntries(videoCapability.fields.map(f => [f, videoCapability.fieldSchema(f)])) },
});
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
// 仅返回可覆写参数的结构；工作流参数值可能保存私有凭据，不公开。
const publicParams = (params: ComfyExposedParam[]) => params.filter(p => !/api.?key|token|authorization|password|cookie/i.test(`${p.key} ${p.input} ${p.label}`)).map(p => ({ key: p.key, label: p.label, kind: p.kind, min: p.min, max: p.max, step: p.step }));
export const LOCAL_MCP_TOOLS = [
  { name: "momo_workspace", description: "读取当前画布、选区、节点与连线、导演项目 ID 和已配置模型名称/复合键。先查询再提交任务，不会返回 API 密钥。", inputSchema: schema({}), annotations: { readOnlyHint: true } },
  { name: 'momo_agent_state', description:'只读当前画布自主任务。无runId列任务和原节点能力；指定runId返回检查点状态与分页长任务凭证（每页100）。缺失的远端ID/实际费用/幂等键明确为null，不重投、不生成，不返回目标正文或原始错误。', inputSchema:schema({runId:{type:'string',maxLength:128},offset:{type:'integer',minimum:0,maximum:512}}), annotations:{readOnlyHint:true} },
  { name: "momo_node_result", description: "读取当前画布节点的真实结果引用、状态、错误和进度；放大返回实际 dimensions 或不适用原因 blockedReason，智能矢量返回 svgAsset。引用可为本机路径/asset URL，媒体编码和 SVG 正文不直接返回。", inputSchema: schema({ nodeId: { type: "string" } }, ["nodeId"]), annotations: { readOnlyHint: true } },
  { name: "momo_read_capability", description: "查询当前导演台项目/片段状态或 ComfyUI 模板清单。", inputSchema: schema({ capability: { enum: readCapabilities }, args: { type: "object" } }, ["capability"]), annotations: { readOnlyHint: true } },
  { name: "momo_submit_task", description: "提交本机待审任务，立即返回 taskId；用户在 MOMO 设置→MCP工具审阅后执行。canvas.run_node args={nodeId}，支持 imageGen/videoGen/comfy/enhanceLocal/vectorize/imageEdit/videoEnhance。canvas.create_workflow args={nodes:[{key,kind,data,x?,y?}],edges:[{from,to}]}，kind=prompt/note/imageGen/videoGen/comfy/enhanceLocal/vectorize/imageEdit/videoEnhance；from 可引用已有节点 ID，to 仅可引用本次节点 key。放大和矢量必须连接图片来源或本次生图节点。enhanceLocal 参数：engine=local/vector/hybrid/seedvr、target=4k/8k/16k 或 {longEdge} 或 {mode:print,wMm,hMm,dpi}、preset、modelId、tileSize、detailStrength、contentMode、dejpeg、faceRestore、bitDepth、outputFormat、seedvrDitModel、vectorColorCount；SeedVR2 运行前检查 ComfyUI，付费方式需在 MOMO 内手动运行。vectorize 参数：preset、flatColors、exportWidthMm、exportScale、colorMode、hierarchical、colorPrecision、filterSpeckle、pathPrecision、geometry、quality。未知字段拒绝。其他节点参数沿用 text/prompt/modelId/count/size/aspect/resolution/quality/width/height/duration/seed/negative 或 templateId/variantId/params。imageGen 另外支持 background=transparent（须支持透明背景的模型）、outputFormat=png/gif/svg、gifFrameCount=2–16、gifFrameMs=20–2000、gifSize=auto/inherit、complexity=low/medium/high、svgModel（最多100字符）、svgReasoning=none/minimal/low/medium/high/xhigh/max。GIF/SVG和复杂度只支持OpenAI协议的GPT Image 2.6（Grsai按GPT路由）；GIF/SVG不能透明，SVG只能单张且不能连接图片来源。不支持的参数组合直接拒绝。图片编辑支持 crop/resize/gridSplit/cutout；抠图使用识图对话模型并按对话计费，需本机 SAM；每次审阅最多一次识图调用。视频放大需一段视频和已就绪的本机 ComfyUI/SeedVR2，保留原音轨。分区放大仅明确指定 enhanceLocal.engine=hybrid 才会使用。模型缺省冻结当前默认。requestId 会话内防重；新运行使用新键。登记表参数结构：" + processingSchemas, inputSchema: schema({ capability: { enum: taskCapabilities }, args: { type: "object" }, boardId: { type: "string" }, projectId: { type: "string" }, selectedNodeIds: { type: "array", items: { type: "string" } }, requestId: { type: "string" } }, ["capability", "args"]), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: "momo_task_get", description: "查询外部任务：awaiting_review/running/done/error/cancelled。处理结果含实际尺寸、文件引用和检查状态，智能矢量含 SVG 资产引用；awaiting_review 请等用户本机审阅，取消和失败不得自动重新提交。", inputSchema: schema({ taskId: { type: "string" } }, ["taskId"]), annotations: { readOnlyHint: true } },
  { name: "momo_task_cancel", description: "取消本任务的待审或执行；仅停止该任务，不清空其他生成队列。", inputSchema: schema({ taskId: { type: "string" } }, ["taskId"]), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
];
export async function handleLocalMcpTool(name: string, value: unknown) {
  try {
    const args = object(value), tool = LOCAL_MCP_TOOLS.find(t => t.name === name);
    if (!tool) throw Error("未知或未开放的 MCP 工具");
    onlyKeys(args, Object.keys(tool.inputSchema.properties));
    let data: unknown;
    if (name === "momo_workspace") {
      const board = useBoard.getState(), settings = useSettings.getState().settings;
      const models = settings.models.providers.flatMap(p => (["image", "video", "chat"] as const).flatMap(role => (p.models[role]?.models ?? []).map(model => ({ key: modelKey(p.id, model), name: `${p.name} · ${model}`, role }))));
      data = { boardId: board.activeId, boardName: board.boards[board.activeId]?.meta.name, projectId: useUi.getState().directorProjectId,
        selectedNodeIds: board.nodes.filter(n => n.selected).map(n => n.id),
        nodes: board.nodes.slice(0, 200).map(n => ({ id: n.id, type: n.type, name: n.data.name, prompt: n.data.prompt ?? n.data.text, modelId: n.data.modelId, status: n.data.status, parentId: n.parentId })),
        edges: board.edges.slice(0, 500).map(e => ({ source: e.source, target: e.target })), models, taskCapabilities, totalNodes: board.nodes.length };
    } else if (name === 'momo_agent_state') data = await readAgentBridgeState(args.runId===undefined?undefined:textArg(args.runId,'自主任务ID'),args.offset===undefined?0:args.offset as number);
    else if (name === "momo_node_result") data = nodeResult(textArg(args.nodeId, "节点 ID"));
    else if (name === "momo_submit_task") data = submitLocalTask(args);
    else if (name === "momo_task_get") data = publicTask(textArg(args.taskId, "任务 ID"));
    else if (name === "momo_task_cancel") data = cancelLocalTask(textArg(args.taskId, "任务 ID"));
    else {
      const capability = textArg(args.capability, "能力名称"), def = readCapabilities.includes(capability) ? getCapability(capability) : undefined;
      if (!def || def.risk !== "read" || def.source === "mcp") throw Error("此只读能力未开放");
      const projectId = useUi.getState().directorProjectId;
      if (capability.startsWith("director.") && (!projectId || !useDirector.getState().getById(projectId))) throw Error("请先打开目标导演台项目");
      const outcome = await executeCapability(capability, object(args.args ?? {}), { channel: "external", boardId: useBoard.getState().activeId, projectId: projectId ?? undefined });
      if (outcome.kind !== "done") throw Error(outcome.kind === "error" ? outcome.error : "查询被拦截");
      data = capability === "comfy.template_list" ? { templates: useComfy.getState().templates.map(t => ({ id: t.id, name: t.name, variants: t.variants?.map(v => ({ id: v.id, name: v.name, params: publicParams(v.params) })), params: publicParams(t.params) })) } : outcome.data ?? { text: outcome.text };
    }
    const safe = safeValue(data);
    const structuredContent = safe && typeof safe === "object" && !Array.isArray(safe) ? safe : { result: safe };
    return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
  } catch (e) {
    const message = safeValue(compactError(String((e as Error).message ?? e))) as string;
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}
