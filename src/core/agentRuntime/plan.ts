import type { GoalScopeRun } from './goalMediaScope';
import { agentGoalTaskScope } from './goalTaskScope';
import { projectAgentLocalExecutionTaskSchema } from './localExecutionScope';
import { AGENT_DERIVED_FIELDS, agentDerivedFieldSchema, isAgentDerivedKind, validateAgentDerivedData, validateAgentDerivedSources, type AgentSeedvrAvailability } from "./derivedTask";
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { AGENT_IMAGE_MAX_COUNT } from "../imageCount";
import { pendingAgentImageRequests, recoverAgentImageRequests } from "./imageRequestLedger";
import type { AgentPlanDraft, AgentRole, AgentRuntimeRun, AgentTaskDraft, AgentTaskKind } from "../types";
import type { AgentValidationMode } from './validationMode';
import { recoverAgentGoalRuns } from "./goalPlan";
import { agentEnhanceRequirements, assertAgentEnhanceRequirement } from './enhanceRequirement';
import { assertAgentEnhancePlanCoverage } from './enhanceRequirementEvidence';
import { AGENT_IMAGE_OUTPUT_FIELDS, agentImageOutputFieldSchema, validateAgentImageOutputData } from './imageOutputOptions';
import { agentGoalUserText } from './goalSource';
import { validateMediaPrompt } from '../mediaPromptRules';
import { cleanAgentMediaText } from './mediaText';
import { assertAgentStoryboardPlan } from './storyboardPlanning';

export const AGENT_ROLES: Record<AgentRole, string> = { supervisor: "总协调", planner: "规划", creative: "创意", script: "编剧", storyboard: "分镜", production: "素材生产", quality: "质检", repair: "修复" };
export const AGENT_FIELDS: Record<AgentTaskKind, string[]> = {
  ...AGENT_DERIVED_FIELDS,
  prompt: ["text"], note: ["text"], llmText: ["op", "custom", "modelId", "customMode"],
  imageGen: ["prompt", "modelId", "count", "size", "aspect", "resolution", "quality", "width", "height", "negative", "seed", ...AGENT_IMAGE_OUTPUT_FIELDS],
  videoGen: ["prompt", "modelId", "aspect", "resolution", "duration", "negative", "seed", "audio", "useTail", "refMode"],
  comfy: ["templateId", "variantId", "params"],
};
export { DEFAULT_AGENT_LIMITS } from './defaults';

/** 画布上的要求只呈现用户原话；规划原文保存在任务详细记录。 */
export function composeAgentGoalPrompt(goal: string, _planned?: unknown): string {
  const text = agentGoalUserText(goal);
  if (text.length > 12000) throw Error('完整目标与已答要求超过12000字，未截断明确要求');
  return text;
}

/** 首个静态文本可能已是成品；仅复述要求或描述执行过程的正文不上画布。 */
export function agentGoalCanvasTasks(tasks: AgentTaskDraft[], goal: string, questions: readonly { text: string; answer?: string }[], originalUserGoal?: string): Array<AgentTaskDraft & { planningText?: string }> {
  const source = tasks.find(t => t.kind === 'prompt');
  if (!source) return tasks.map(t => ({ ...t, data: { ...t.data } }));
  const userText = agentGoalUserText(goal, originalUserGoal), answered = questions.filter(q => q.answer);
  const text = `${userText}${answered.length ? `\n\n已确认：\n${answered.map(q => `${q.text}：${q.answer}`).join('\n')}` : ''}`;
  if (text.length > 12000) throw Error('完整目标与已答要求超过12000字，未截断明确要求');
  const planned = String(source.data.text ?? ''), clean = planned.trim(), user = userText.trim();
  const process = /Agent补充执行要点|本节点模型规划内容|预算|请求次数|超时|毫秒|节点\s*ID|runId|assetId|modelId|待读取核验|不得声称|本轮执行/iu.test(clean);
  const structured = /(?:^|\n)\s*(?:#{1,6}\s*[^\n]*(?:剧本|分镜|角色设定|场景定义|故事)|(?:镜头|场景|第[一二三四五六七八九十\d]+[幕场镜])\s*\d*\s*[:：]|subject_definitions:)/u.test(clean)
    && (clean.match(/\n/g)?.length ?? 0) >= 2;
  const mediaBody = tasks.some(t => ['imageGen', 'videoGen'].includes(t.kind) && !String(t.data.prompt ?? '').trim() && t.dependsOn.includes(source.id))
    && !validateMediaPrompt(clean).length && clean.length >= 20;
  const artifact = clean !== user && !process && (structured || mediaBody);
  let artifactId = `${source.id.slice(0, 40)}_text`, suffix = 1;
  while (tasks.some(t => t.id === artifactId)) artifactId = `${source.id.slice(0, 36)}_text${suffix++}`;
  if (artifact && tasks.length >= 32) throw Error('完整正文需单独保留，请将其他任务合并至31项以内后重新规划');
  return tasks.flatMap(t => {
    const own = { ...t, data: { ...t.data }, dependsOn: artifact ? t.dependsOn.map(id => id === source.id ? artifactId : id) : [...t.dependsOn] };
    if (t.id !== source.id) return [own];
    const requirement = { ...own, goal: '创作要求', data: { text }, planningText: planned };
    return artifact ? [requirement, { ...t, id: artifactId, goal: /镜头|分镜/u.test(clean) ? '分镜稿' : /剧本|第[一二三四五六七八九十\d]+幕/u.test(clean) ? '剧本' : '画面描述', data: { text: planned }, dependsOn: [], inputs: [] }] : [requirement];
  });
}

/** 首轮和后续追加共用同一份受限 schema，本地目标继续核对冻结的模型与模板。 */
export function agentGoalFutureTaskSchema(run: GoalScopeRun, skillIds: string[], contextIds: string[], scope = agentGoalTaskScope(run)): Record<string, unknown> {
  return projectAgentLocalExecutionTaskSchema(run, agentPlanJsonSchema(skillIds, contextIds, scope.allowsKind));
}

/** 对支持原生结构化输出的适配器约束解码；返回后仍执行完整本地校验。 */
export function agentPlanJsonSchema(skillIds?: string[], contextIds?: string[], allowsKind?: (kind: string) => boolean): Record<string, unknown> {
  const text = { type: "string", maxLength: 12000 }, ids = { type: "array", items: { type: "string" }, maxItems: 32 };
  const inputs = contextIds === undefined ? ids : contextIds.length ? { ...ids, items: { type: "string", enum: contextIds } } : { ...ids, maxItems: 0 };
  const variants = Object.entries(AGENT_FIELDS).filter(([kind]) => !allowsKind || allowsKind(kind)).map(([kind, fields]) => ({ type: "object", additionalProperties: false,
    required: ["id", "goal", "kind", "data", "dependsOn", "inputs", "agent", "skills"],
    properties: { id: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_-]*$" }, goal: text, kind: { const: kind }, dependsOn: kind === "prompt" || kind === "note" ? { ...ids, maxItems: 0 } : ids, inputs: kind === "prompt" || kind === "note" ? { ...ids, maxItems: 0 } : inputs, agent: { enum: Object.keys(AGENT_ROLES) }, skills: { ...ids, maxItems: 6 }, priority: { type: "integer", minimum: 0, maximum: 100 },
      data: { type: "object", additionalProperties: false, required: getAgentDerivedCapability(kind)?.requiredFields ?? (kind === "prompt" || kind === "note" ? ["text"] : kind === "llmText" ? ["op"] : kind === "videoGen" ? ["duration"] : kind === "comfy" ? ["templateId"] : []),
        properties: Object.fromEntries(fields.map(field => [field, agentDerivedFieldSchema(kind, field) ?? (kind === "imageGen" ? agentImageOutputFieldSchema(field) : undefined) ?? (field === "params" ? { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } } : field === "audio" ? { type: "boolean", description: "本任务显式选择模型是否生成音频；不推断对白、配乐或环境音合同。" } : field === "useTail" ? { type: "boolean", description: "本任务显式选择第二路上游图是否作为尾帧；适配能力仍由原执行器核验。" } : field === "refMode" ? { enum: ["frame"], description: "仅原首尾帧模式，来源顺序与模型适配保护保持。" } : field === "count" ? { type: "integer", minimum: 1, maximum: AGENT_IMAGE_MAX_COUNT, description: "图片总张数，缺省1；必须符合所选通道本地数量边界，费用按总张数，逐实际请求占用原调用上限。" } : ["width", "height", "seed"].includes(field) ? { type: "integer", minimum: field === "seed" ? 0 : 64, maximum: field === "seed" ? Number.MAX_SAFE_INTEGER : 16384 } : field === "customMode" ? { enum: ["edit", "create"] } : field === "op" ? { enum: ["optimize", "en2zh", "zh2en", "expand", "shorten", "custom", "capPrompt", "capDetail", "capTags"] } : text)])),
      },
    },
  }));
  if (skillIds) for (const variant of variants) variant.properties.skills = skillIds.length ? { ...ids, items: { type: "string", enum: skillIds } as { type: string }, maxItems: 6 } : { ...ids, maxItems: 0 };
  const taskVariants = variants.flatMap<Record<string, unknown>>(variant => {
    const custom = getAgentDerivedCapability(variant.properties.kind.const)?.schemaVariants?.();
    if (custom) return custom.map(data => ({ ...variant, properties: { ...variant.properties, data: { ...variant.properties.data, ...data } } }));
    if (variant.properties.kind.const !== "llmText") return [variant];
    const data = variant.properties.data;
    return [
      { ...variant, properties: { ...variant.properties, data: { ...data, required: ["op", "custom"], properties: { ...data.properties, op: { const: "custom" }, custom: { type: "string", minLength: 1, maxLength: 12000 } } } } },
      { ...variant, properties: { ...variant.properties, data: { ...data, properties: { ...data.properties, op: { enum: ["optimize", "en2zh", "zh2en", "expand", "shorten", "capPrompt", "capDetail", "capTags"] } } } } },
    ];
  });
  return { type: "object", additionalProperties: false, required: ["summary", "assumptions", "questions", "tasks"], properties: { summary: text, assumptions: { type: "array", items: text, maxItems: 12 }, questions: { type: "array", maxItems: 3, items: { type: "object", additionalProperties: false, required: ["id", "text", "options"], properties: { id: text, text, options: { type: "array", items: text, maxItems: 4 } } } }, tasks: { type: "array", minItems: 0, maxItems: 32, items: { anyOf: taskVariants } } } };
}

/** 结构合法仍须引用本轮真实资源；错误进入有上限的规划校正，不在落图时才暴露。 */
export function validateAgentPlanResources<T extends Pick<AgentPlanDraft, "tasks">>(draft: T, resources: { skills: string[]; comfyTemplates: Array<{ id: string; params?: Array<{ key: string }>; variants?: Array<{ id: string; params?: Array<{ key: string }> }> }>; videoNodeIds?: string[]; audioNodeIds?: string[]; textNodeIds?: string[]; sam?: AgentSeedvrAvailability; userText?: string; requirementTexts?: readonly string[]; requirementImageNodeIds?: readonly string[]; mode?: AgentValidationMode; historicalTaskIds?: readonly string[]; existingRun?: AgentRuntimeRun; imageNodeIds?: string[]; imageSizes?: Record<string, { w: number; h: number }>; seedvr?: AgentSeedvrAvailability; vosr?: AgentSeedvrAvailability; imageOutputValidator?: (task: AgentTaskDraft, hasImageInput: boolean) => void }): T {
  validateAgentDerivedSources(draft.tasks, resources.imageNodeIds, resources.videoNodeIds, resources.audioNodeIds, resources.textNodeIds, resources.historicalTaskIds);
  assertAgentStoryboardPlan(draft.tasks, resources);
  const enhanceRequirements = agentEnhanceRequirements(resources.userText, resources.requirementTexts, resources.requirementImageNodeIds ?? resources.imageNodeIds);
  const dependsOn = (task: AgentTaskDraft, id: string, visited = new Set<string>()): boolean => task.dependsOn.some(dep => {
    if (dep === id) return true;
    if (visited.has(dep)) return false;
    visited.add(dep); const source = draft.tasks.find(t => t.id === dep);
    return !!source && dependsOn(source, id, visited);
  });
  for (const task of draft.tasks) {
    if (resources.historicalTaskIds?.includes(task.id)) continue;
    if ((task.kind === 'imageGen' || task.kind === 'videoGen') && resources.mode !== 'historical') {
      const localCaption = draft.tasks.some(t => t.kind === 'imageEdit' && t.data.operation === 'caption' && dependsOn(t, task.id));
      const issues = validateMediaPrompt(task.data.prompt, { kind: task.kind === 'imageGen' ? 'image' : 'video', localCaption });
      const sourceTasks = task.dependsOn.map(id => draft.tasks.find(t => t.id === id));
      if (!String(task.data.prompt ?? '').trim()) for (const source of sourceTasks.filter(t => t?.kind === 'prompt')) {
        issues.push(...validateMediaPrompt(cleanAgentMediaText(String(source!.data.text ?? '')).body, { kind: task.kind === 'imageGen' ? 'image' : 'video', localCaption }).map(issue => `上游画面描述：${issue}`));
      }
      if (String(task.data.prompt ?? '').trim() && (sourceTasks.some(t => t && ['prompt', 'llmText'].includes(t.kind)) || task.inputs.some(id => resources.textNodeIds?.includes(id)))) issues.push('已填写完整画面描述，请移除文字上游连线；或将提示词留空以读取上游正文');
      if (issues.length) throw Error(`任务 ${task.id} 的画面描述需要精简：${issues.join('；')}`);
    }
    if (task.kind === 'creativePreset' && resources.mode !== 'historical') {
      const issues = validateMediaPrompt(task.data.scene, { kind: 'template', localCaption: Array.isArray(task.data.captions) && task.data.captions.some(text => typeof text === 'string' && !!text.trim()) });
      if (issues.length) throw Error(`任务 ${task.id} 的模板画面描述需要精简：${issues.join('；')}`);
    }
    if (task.kind === 'imageGen') {
      const hasImageInput = task.inputs.some(id => (resources.imageNodeIds ?? resources.requirementImageNodeIds ?? []).includes(id)) || task.dependsOn.some(id => {
        const source = draft.tasks.find(t => t.id === id), output = source && getAgentDerivedCapability(source.kind)?.outputKind;
        return source?.kind === 'imageGen' || source?.kind === 'comfy' || output === 'image';
      });
      try { validateAgentImageOutputData(task.data, hasImageInput); } catch (error) { throw Error(`任务 ${task.id}（模型 ${task.data.modelId ?? '默认绘画模型'}）：${error instanceof Error ? error.message : String(error)}`); }
      resources.imageOutputValidator?.(task, hasImageInput);
    }
    if (getAgentDerivedCapability(task.kind)?.validateSource && (task.kind !== 'enhanceLocal' || resources.mode !== 'historical' && !resources.historicalTaskIds?.includes(task.id))) {
      const dep = draft.tasks.find(t => t.id === task.dependsOn[0]), d = dep?.data;
      const source = resources.imageSizes?.[task.inputs[0] ?? task.dependsOn[0]] ?? (d && typeof d.width === 'number' && typeof d.height === 'number' ? { w: d.width, h: d.height } : undefined);
      if (source) getAgentDerivedCapability(task.kind)!.validateSource!(task.data, source);
      if (task.kind === 'enhanceLocal') assertAgentEnhanceRequirement(task.data, resources.imageSizes?.[task.inputs[0] ?? task.dependsOn[0]], enhanceRequirements, task.inputs[0] ?? task.dependsOn[0]);
    }
    if (task.skills.some(id => !resources.skills.includes(id))) throw Error("计划引用了不存在或已停用的技能，请仅使用本轮列出的技能ID");
    getAgentDerivedCapability(task.kind)?.assertAvailable(task.data, resources);
    if (task.kind !== "comfy") continue;
    const template = resources.comfyTemplates.find(t => t.id === task.data.templateId);
    if (!template) throw Error("计划引用了不存在的ComfyUI模板");
    const variant = template.variants?.find(v => v.id === task.data.variantId);
    if (task.data.variantId && !variant) throw Error("计划引用了不存在的ComfyUI分支");
    const params = new Set((variant?.params ?? template.params ?? []).map(p => p.key));
    if (Object.keys(task.data.params ?? {}).some(key => !params.has(key))) throw Error("计划引用了模板未暴露的ComfyUI参数");
  }
  if (resources.mode !== 'historical') assertAgentEnhancePlanCoverage(draft.tasks, enhanceRequirements, resources);
  return draft;
}

/** 已答问题保留为用户要求；模型不能覆盖答案或循环询问同一问题。 */
export function validateAgentFollowupQuestions(draft: Pick<AgentPlanDraft, "questions">, answered: AgentPlanDraft["questions"]) {
  const normalize = (text: string) => text.replace(/[\s？?！!：:，,。.（）()]/g, "");
  if (draft.questions.some(q => answered.some(a => a.id === q.id || normalize(a.text) === normalize(q.text)))) throw Error("计划重复询问已回答的问题，请使用本轮已确认答案，不得再次追问");
  if (draft.questions.length + answered.length > 3) throw Error("本目标关键问题累计最多三项，请使用已确认答案和普通创意假设继续");
}
const object = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== "object" || Array.isArray(v)) throw Error("计划字段必须是对象"); return v as Record<string, unknown>; };
function keys(v: Record<string, unknown>, allow: string[]) { const unknown = Object.keys(v).filter(k => !allow.includes(k)); if (unknown.length) throw Error(`计划包含未授权字段或工具权限：${unknown.slice(0, 6).map(k => k.slice(0, 64)).join("、")}；允许字段：${allow.join("、")}`); }
function str(v: unknown, label: string, max = 12000) { if (typeof v !== "string" || !v.trim() || v.length > max || /data:[^;]+;base64,/i.test(v)) throw Error(`${label}为空、过长或含媒体编码`); return v.trim(); }
function list(v: unknown, label: string, max = 32): string[] { if (!Array.isArray(v) || v.length > max) throw Error(`${label}数量无效`); const a = v.map(x => str(x, label, 100)); if (new Set(a).size !== a.length) throw Error(`${label}重复`); return a; }

/** 不修剪坏边、不接受模型命令或结果地址；坏计划整体拒绝。 */
export type AgentPlanValidationOptions = { questionOnly?: boolean; mode?: AgentValidationMode; historicalTaskIds?: readonly string[] };
export function validateAgentPlan(value: unknown, contextIds: string[], options: AgentPlanValidationOptions = {}): AgentPlanDraft {
  const raw = object(value); keys(raw, ["summary", "assumptions", "questions", "tasks"]);
  if (!Array.isArray(raw.tasks) || raw.tasks.length > 32 || !raw.tasks.length && (!options.questionOnly || !Array.isArray(raw.questions) || !raw.questions.length)) throw Error("任务计划需要 1–32 个真实节点");
  const ids = new Set<string>();
  const tasks = raw.tasks.map((item): AgentTaskDraft => {
    const t = object(item); keys(t, ["id", "goal", "kind", "data", "dependsOn", "inputs", "agent", "skills", "priority"]);
    const id = str(t.id, "任务 ID", 48);
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id) || ids.has(id) || contextIds.includes(id)) throw Error("任务 ID 非法或重复"); ids.add(id);
    if (typeof t.kind !== "string" || !Object.prototype.hasOwnProperty.call(AGENT_FIELDS, t.kind)) throw Error("任务类型或工具尚未开放");
    if (typeof t.agent !== "string" || !Object.prototype.hasOwnProperty.call(AGENT_ROLES, t.agent)) throw Error("任务角色未注册");
    const kind = t.kind as AgentTaskKind, data = object(t.data); keys(data, AGENT_FIELDS[kind]);
    validateAgentDerivedData(kind, data, options.mode === 'historical' || options.historicalTaskIds?.includes(id) ? 'historical' : 'current');
    if (kind === 'imageGen') try { validateAgentImageOutputData(data); } catch (error) { throw Error(`任务 ${id}（模型 ${data.modelId ?? '默认绘画模型'}）：${error instanceof Error ? error.message : String(error)}`); }
    for (const [field, v] of Object.entries(isAgentDerivedKind(kind) ? {} : data)) {
      if (kind === 'imageGen' && AGENT_IMAGE_OUTPUT_FIELDS.includes(field as typeof AGENT_IMAGE_OUTPUT_FIELDS[number])) continue;
      if (field === "audio" || field === "useTail") {
        if (typeof v !== "boolean") throw Error(`${field} 须为本任务显式布尔选择`);
      } else if (field === "refMode") {
        if (v !== "frame") throw Error("自主视频目前仅开放原首尾帧模式 frame");
      } else if (field === "params") {
        const p = object(v); if (Object.keys(p).length > 100 || Object.values(p).some(x => !["string", "boolean", "number"].includes(typeof x) || typeof x === "number" && !Number.isFinite(x) || typeof x === "string" && (x.length > 12000 || /^data:/i.test(x)))) throw Error("ComfyUI 参数字段无效");
      } else if (["width", "height", "seed", "count"].includes(field)) {
        if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0 || v > (field === "seed" ? Number.MAX_SAFE_INTEGER : 16384) || field === "count" && (v < 1 || v > AGENT_IMAGE_MAX_COUNT) || ["width", "height"].includes(field) && v < 64) throw Error(`${field} 数值无效；图片数量须为1–10整数且符合所选模型能力`);
      } else if (typeof v !== "string" || v.length > 12000 || /data:[^;]+;base64,/i.test(v)) throw Error(`${field} 字段无效`);
    }
    if ((kind === "prompt" || kind === "note") && !String(data.text ?? "").trim()) throw Error("文本节点不能为空");
    if (kind === "llmText" && !["optimize", "en2zh", "zh2en", "expand", "shorten", "custom", "capPrompt", "capDetail", "capTags"].includes(String(data.op))) throw Error("文本处理操作无效");
    if (kind === "llmText" && data.op === "custom" && !String(data.custom ?? "").trim()) throw Error("自定义文本任务缺少创作要求");
    if (data.customMode !== undefined && !["edit", "create"].includes(String(data.customMode))) throw Error("文本自定义模式无效");
    if (kind === "comfy") str(data.templateId, "ComfyUI 模板 ID", 128);
    if (kind === "videoGen" && (!Number.isFinite(Number(data.duration)) || Number(data.duration) <= 0 || Number(data.duration) > 60)) throw Error("视频须指定当前模型支持的单段时长，不能直接生成整部影片");
    if (!isAgentDerivedKind(kind) && data.aspect && !(kind === 'imageGen' && data.aspect === 'auto') && !/^\d{1,2}:\d{1,2}$/.test(String(data.aspect))) throw Error("画幅比例字段无效");
    const priority = t.priority === undefined ? 50 : Number(t.priority);
    if (!Number.isInteger(priority) || priority < 0 || priority > 100) throw Error("任务优先级无效");
    return { id, goal: str(t.goal, "任务目标", 500), kind, data: { ...(getAgentDerivedCapability(kind)?.defaults ?? {}), ...data, ...(kind === "imageGen" ? { count: data.count ?? 1 } : {}) }, dependsOn: list(t.dependsOn, "任务依赖"), inputs: list(t.inputs, "画布输入"), agent: t.agent as AgentRole, skills: list(t.skills, "所需技能", 6), priority };
  });
  for (const t of tasks) {
    const invalidDependencies = t.dependsOn.filter(d => !ids.has(d) || d === t.id);
    if (invalidDependencies.length) throw Error(`任务 ${t.id} 的 dependsOn 引用不存在或自身：${invalidDependencies.slice(0, 6).join("、")}；可用任务ID：${[...ids].join("、")}`);
    const invalidInputs = t.inputs.filter(d => !contextIds.includes(d));
    if (invalidInputs.length) throw Error(`任务 ${t.id} 的 inputs 引用了不存在的画布节点：${invalidInputs.slice(0, 6).join("、")}；可用节点ID：${contextIds.join("、") || "无，inputs应为[]"}。资产ID与任务ID不能作为inputs`);
    if ([...t.dependsOn.map(id => tasks.find(n => n.id === id)!)].some(n => n.kind === "note")) throw Error("便签没有输出端口，不能作为生成依赖");
    if (t.kind === "llmText" && !t.dependsOn.length && !t.inputs.length) throw Error("文本任务需连接目标/素材文本或参考图片");
    if ((t.kind === "prompt" || t.kind === "note") && (t.dependsOn.length || t.inputs.length)) throw Error(`静态任务 ${t.id}（${t.kind}）没有输入端口，dependsOn和inputs必须都是[]；后续文本生产应使用llmText`);
  }
  // 原节点需要可解析的分析JSON；沿既有通用文字合同保留原文，不让角色定义排版吞掉字段。
  const analysisFormats = new Map<string, string>();
  for (const downstream of tasks) {
    const format = getAgentDerivedCapability(downstream.kind)?.textInputInstruction;
    if (!format) continue;
    const bodies = downstream.dependsOn.map(id => tasks.find(t => t.id === id)!).filter(t => t.kind === 'llmText');
    if (bodies.length > 1) throw Error('多阶段分析须连接唯一一份文字正文，不能猜测采用哪份');
    if (!bodies.length) continue; // 已有正文在免费准备阶段按实际内容校验，不改用户旧稿。
    const body = bodies[0];
    if (analysisFormats.has(body.id) && analysisFormats.get(body.id) !== format) throw Error('不同分析JSON请分别建立文字任务，不能混用同一份正文');
    analysisFormats.set(body.id, format);
    if (body.data.op !== 'custom' || body.data.customMode !== 'create') throw Error('多阶段分析正文须使用自定义创作文字任务，再按JSON逐项出图');
    const prefix = '只输出正文，不要标题或标签。' + format + '\n\n原任务要求：\n', original = String(body.data.custom);
    if (!original.startsWith(prefix)) body.data.custom = prefix + original;
    if (String(body.data.custom).length > 12000) throw Error('多阶段分析格式与完整原要求超过12000字，未截断原文');
  }
  validateAgentDerivedSources(tasks);
  const done = new Set<string>(), visiting = new Set<string>();
  const visit = (id: string) => { if (visiting.has(id)) throw Error("任务 DAG 存在循环依赖"); if (done.has(id)) return; visiting.add(id); tasks.find(t => t.id === id)!.dependsOn.forEach(visit); visiting.delete(id); done.add(id); };
  tasks.forEach(t => visit(t.id));
  if (!Array.isArray(raw.questions) || raw.questions.length > 3) throw Error("关键问题最多三项");
  const questions = raw.questions.map(q => { const v = object(q); keys(v, ["id", "text", "options"]); return { id: str(v.id, "问题 ID", 48), text: str(v.text, "关键问题", 600), options: list(v.options, "回答选项", 4) }; });
  if (new Set(questions.map(q => q.id)).size !== questions.length) throw Error("问题 ID 重复");
  if (!Array.isArray(raw.assumptions) || raw.assumptions.length > 12) throw Error("假设清单无效");
  return { summary: str(raw.summary, "决策摘要", 2400), assumptions: raw.assumptions.map(v => str(v, "假设", 600)), questions, tasks };
}

export function affectedAgentTasks(tasks: Pick<AgentTaskDraft, "id" | "dependsOn">[], id: string): string[] {
  if (!tasks.some(t => t.id === id)) throw Error("返工任务不存在");
  const affected = new Set([id]); let changed = true;
  while (changed) { changed = false; for (const t of tasks) if (!affected.has(t.id) && t.dependsOn.some(d => affected.has(d))) { affected.add(t.id); changed = true; } }
  return [...affected];
}

/** 恢复仅改变本地状态，不自动向远端再次提交。 */
export function recoverAgentRuns(runs: AgentRuntimeRun[]): AgentRuntimeRun[] {
  return recoverAgentGoalRuns(runs.map(run => ({ ...run, authorization: undefined,
    ...(run.planningReceipts?{planningReceipts:run.planningReceipts.map(r=>r.status==='intent'?{...r,status:'unknown' as const,finishedAt:Date.now(),error:'应用中断；原规划结果未知，不自动重投'}:r)}:{}),
    elapsedMs: Math.min(run.limits.timeoutMs, (run.elapsedMs ?? 0) + (run.activeSince ? Math.max(0, Date.now() - run.activeSince) : 0)), activeSince: undefined,
    status: ["running", "ready", "planning"].includes(run.status) ? "paused" : run.status,
    tasks: run.tasks.map(t => ({ ...t,
      status: t.contentReviewPending || t.attempts.some(a => a.status === "submitted" || pendingAgentImageRequests(a)) ? "needs_review" : ["running", "ready"].includes(t.status) ? "pending" : t.status,
      attempts: t.attempts.map(a => ({ ...(a.status === "submitted" ? { ...a, status: "unknown" as const, error: "应用中断，远端结果待核对；禁止自动重新提交" } : a), ...(a.regionRequest?.status === "submitted" ? { regionRequest: { ...a.regionRequest, status: "unknown" as const, finishedAt: Date.now() } } : {}), ...(a.imageRequests ? { imageRequests: recoverAgentImageRequests(a) } : {}), ...(a.contentReviews ? { contentReviews: a.contentReviews.map(v => v.status === "submitted" ? { ...v, status: "unknown" as const, error: "应用中断，正文已保留；仅审核待恢复，不重投生成" } : v) } : {}) })),
    })),
  })));
}
