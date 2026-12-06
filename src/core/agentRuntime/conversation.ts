import { semanticSignature } from "../canvasTask/plan";
import { AGENT_GOAL_SUPPLEMENT_MARKER } from './goalSource';
import { cleanAgentWorkflowSupplement } from '../agentWorkflowGoal';
import { agentFingerprint } from "./fingerprint";
import type { AgentAction } from "../agentProtocol";
import { waitAgentTurn } from "../agentTurn";
import { normalizeAgentAction } from "../agentProtocol";
import type { AgentRuntimeRun, AgentFilmPostPlan } from "../types";
import { useAgent } from "../stores/agentStore";
import { useBoard } from "../stores/boardStore";
import { agentTaskConversationDiagnostics, agentConversationContentPolicy } from "./conversationDiagnostics";
import { ensureAgentConversationAttachments } from "./conversationAttachments";
import { normalizeAgentAssistantPreferences } from "./preferences";
import { loadAgentRuns, useAgentRuns } from "./store";
import { answerAgentGoal, proposeAgentGoal, recoverAgentCodexTask, recoverAgentComfyTask, stopAgentRun, startAgentFilmPost, stopAgentFilmPost } from "./runtime";
import { executeAgentCanvasRun, materializeAgentCanvasRun, reworkAgentCanvasTask } from "./canvasBridge";
import { getAgentFilmPostPlan, loadAgentFilmPostPlans } from "./filmWorkflow";
import { emptyReviewResumeCount } from "./scheduler";
import { answerAgentPersistentGoal, continueAgentGoalSupervision, resumeAgentPersistentGoal } from "./goalSupervisorHost";
import { agentCallLimitPending, agentNeedsCostLimitConsent, agentCostLimitQuestion } from './callLimits';
import { isAgentTaskDisposed } from "./taskDisposition";
import { agentTextSourceFromLedger, assertAgentTextRepairSource, agentTextPatchRepairDisposition } from "./textRepairSources";
import { agentTextEditableContentPaths, agentTextMatchesCurrentRepairSource } from "../canvasTask/textContract";

type WorkflowAction = Extract<AgentAction, { action: "workflow" }>;
type ConversationTurn = { messageId: string; goal: string; signal: AbortSignal };

/** 只接受本轮明确执行已有素材后期的要求；询问、示例、否定和单纯预览不授权。 */
function explicitFilmPostRequest(text: string): boolean {
  // 引文只作片名等内容，不用其中的命令/零生成措辞授予权限；原用户全文仍由filmPostTurn逐字冻结。
  const unquoted = text.trim().replace(/"[^"\r\n]*"|'[^'\r\n]*'|“[^”\r\n]*”|‘[^’\r\n]*’|「[^」\r\n]*」|『[^』\r\n]*』|`[^`\r\n]*`/g, "");
  const s = unquoted.replace(/^(?:请)?(?:可以|能否|可否|能不能|可不可以|能)?(?:请)?(?:帮我|替我|为我)/, "帮我");
  const helpRequest = /^(?:请)?(?:可以|能否|可否|能不能|可不可以|能)?(?:请)?(?:帮我|替我|为我)/.test(unquoted);
  if (!s || text.length > 12000 || !helpRequest && /[?？]|可以吗/.test(s) || /["“”‘’「」『』`']|能否|可否|是否|如何|怎么|为什么|能不能|要不要|会不会|如果|假如|假设|例如|比如|示例|提示词|这句话|仅预览|只预览|先看看|只想了解|了解步骤|告诉我|解释|讲解|说明步骤|可行性/.test(s)) return false;
  if (/(?:不要|别|先不|暂不|不想|不愿|不会|不实际|无需|不必|禁止|不允许|停止|取消|暂停|先别)[^，,。；;\n]{0,24}(?:后期|成片|剪辑|执行|启动|合成|导出|交付|做)/.test(s)) return false;
  return /^(?:请|麻烦|帮我|现在|直接|只|仅|继续|接着|将|把|用|使用|基于|我想|我要|我需要)/.test(s)
    && /(?:已有|现有|已选|已核对|已验证|当前|原有)(?:的)?(?:素材|视频|片段|镜头|选片)/.test(s)
    && /完成|继续|执行|开始|进行|合成|导出|交付|接续|跑完|做|剪成|剪辑|拼接/.test(s)
    && /后期|成片|剪辑|导出[^。；;\n]{0,8}(?:MP4|视频)|合成[^。；;\n]{0,8}(?:影片|视频)/i.test(s)
    && /不(?:要|再|用)?(?:重新|额外|新增|新)?生成|不(?:要|再|用)?(?:调用|使用)(?:任何|新的|新|生成)?模型|(?:零|0)(?:新增)?(?:模型调用|生成)|(?:只|仅)(?:用|使用)(?:当前)?(?:已有|现有|原有|已选|已核对|已验证)/.test(s);
}

function filmPostTurn(turn: ConversationTurn) {
  const a = useAgent.getState(), assistant = a.messages[a.messages.length - 1], user = a.messages[a.messages.length - 2];
  if (!a.running || assistant?.role !== "assistant" || assistant.id !== turn.messageId || user?.role !== "user" || !user.id || user.text !== turn.goal || !explicitFilmPostRequest(user.text)) throw Error("后期需要本轮真实用户明确要求使用已有素材、零新增生成；询问、否定或模型补写不能授权");
  // 助手正常流式更新不改变本轮来源；用户原文/身份则逐字冻结。
  return JSON.stringify({ userId: user.id, assistantId: assistant.id, text: user.text });
}


/** 事实只从本轮主对话的真实回答取得，不接受模型代填来源。 */
function confirmFilmAudio(turn: ConversationTurn, check: () => void): NonNullable<import("./filmWorkflow").AgentFilmPostPorts["confirmAudioSources"]> {
  return async (slots, context, signal) => {
    const current = () => { turn.signal.throwIfAborted(); signal.throwIfAborted(); check(); };
    const ask = async (text: string, options: string[]) => {
      current();
      if (useAgent.getState().resolver) throw Error("已有其他问题等待回答，未创建后期计划");
      const answer = useAgent.getState().askQuestion(turn.messageId, text, options);
      const owner = useAgent.getState().resolver;
      const question = useAgent.getState().messages.find(m => m.id === turn.messageId)?.question;
      try {
        const value = await waitAgentTurn(waitAgentTurn(answer, signal), turn.signal);
        current(); return value.trim();
      } finally {
        const live = useAgent.getState(), pending = live.messages.find(m => m.id === turn.messageId)?.question;
        if (owner && live.resolver === owner && pending === question && pending?.answer === undefined) live.answer(turn.messageId, "本轮已取消（cancel），未确认来源");
        else owner?.("本轮已取消（cancel），未确认来源");
      }
    };
    const projectBound = (slot: typeof slots[number]) => slot.asset.director?.projectId === context.projectId && (!slot.segmentId || slot.asset.director.segmentId === slot.segmentId);
    const candidate = (slot: typeof slots[number]) => projectBound(slot) ? "本项目生成" : "图库导入";
    const trackName = (slot: typeof slots[number]) => `音轨${slots.indexOf(slot) + 1}`;
    const kindNames = { dialogue: "对白", narration: "旁白", music: "音乐", ambient: "环境音", sfx: "音效" };
    const label = (slot: typeof slots[number]) => `${trackName(slot)}｜${kindNames[slot.kind]}｜${slot.asset.name.slice(0, 80)}｜来源候选：${candidate(slot)}`;
    const declared = (slot: typeof slots[number], provenance: "project-generated" | "shared-imported", answer: string, environmentSoundSources: string[]) => ({
      trackId: slot.trackId, assetId: slot.asset.id, kind: slot.kind, provenance,
      statement: `用户回答：“${answer}”；核对音轨${slot.trackId}（${slot.kind}），来源${provenance === "project-generated" ? "本项目生成" : "图库导入"}。`, environmentSoundSources,
    });
    if (slots.every(s => s.kind !== "ambient" && s.kind !== "sfx")) {
      const batch = "来源与用途已核对，全部不含环境音";
      const answer = await ask(`请核对以下已有音轨的用途与来源候选：\n${slots.map(label).join("\n")}\n确认与实际音频一致后继续；需要分别补充时选逐轨说明。`, [batch, "逐轨说明", "暂不继续"]);
      if (answer === batch) return slots.map(s => declared(s, projectBound(s) ? "project-generated" : "shared-imported", answer, []));
      if (answer !== "逐轨说明") throw Error("需要明确来源与环境音事实；未创建后期计划");
    }
    const sources: import("../types").AgentFilmAudioSource[] = [];
    for (const slot of slots) {
      const options = [ ...(projectBound(slot) ? [`已核对 ${trackName(slot)}：本项目生成，无环境音`] : []), `已核对 ${trackName(slot)}：图库导入，无环境音`, "暂不继续" ];
      const answer = await ask(`${label(slot)}\n请核对该轨来源；含环境音时在输入框填写“${trackName(slot)} 图库导入：风声、雨声”，列出实际环境音。${context.environmentSound ? `原允许项：${context.environmentSound.allowed.join("、") || "无"}。` : ""}`, options);
      let provenance: "project-generated" | "shared-imported", sounds: string[];
      if (projectBound(slot) && answer === `已核对 ${trackName(slot)}：本项目生成，无环境音`) { provenance = "project-generated"; sounds = []; }
      else if (answer === `已核对 ${trackName(slot)}：图库导入，无环境音`) { provenance = "shared-imported"; sounds = []; }
      else {
        const parsed = answer.startsWith(trackName(slot) + " ") ? answer.slice(trackName(slot).length).trim().match(/^(本项目生成|图库导入)[：:]\s*(.+)$/) : null;
        if (!parsed || /不确定|不知道|不清楚|未知|可能|也许|大概|好像|未核对|没核对|未确认|没确认|[?？]/.test(parsed[2]) || parsed[1] === "本项目生成" && !projectBound(slot)) throw Error("请明确来源及当前音轨标识；未创建后期计划");
        provenance = parsed[1] === "本项目生成" ? "project-generated" : "shared-imported";
        sounds = parsed[2] === "无环境音" ? [] : parsed[2].split(/[、，,；;]/).map(s => s.trim());
      }
      if ((slot.kind === "ambient" || slot.kind === "sfx") && !sounds.length || sounds.some(s => !s || context.environmentSound && !context.environmentSound.allowed.includes(s))) throw Error("环境音缺少实际来源或超出原允许项；未创建后期计划");
      sources.push(declared(slot, provenance, answer, sounds));
    }
    current(); return sources;
  };
}

type FilmPostReceipt = { runId: string; messageId: string; goal: string; signature: string; check: () => void };
const filmPostReceipts = new WeakMap<AbortSignal, FilmPostReceipt>();
/** 只读取本调用核过的原持久回执；不能凭模型给出的相似对象宣称交付。 */
export function verifyAgentConversationFilmPostReceipt(runId: string, turn: ConversationTurn): AgentFilmPostPlan {
  const own = filmPostReceipts.get(turn.signal);
  if (!own || own.runId !== runId || own.messageId !== turn.messageId || own.goal !== turn.goal) throw Error("缺少本轮原后期私有回执");
  own.check(); const plan = getAgentFilmPostPlan(runId);
  if (!plan || JSON.stringify(plan) !== own.signature) throw Error("原后期持久回执已变化，不能报告旧交付");
  return plan;
}

function belongsToConversation(run: AgentRuntimeRun) {
  const agent = useAgent.getState(), board = useBoard.getState();
  return run.boardId === board.activeId && (run.conversationId === agent.conversationId
    || agent.messages.some(m => m.agentRunId === run.id)
    || run.tasks.some(t => board.nodes.some(n => n.id === t.nodeId && n.selected)));
}

/** 只展示原同任务账本可完整重建的候选及真实字符串content叶，不从失败文案猜路径。 */
function taskFieldRepairContext(run: AgentRuntimeRun, task: AgentRuntimeRun["tasks"][number]) {
  if (task.kind !== "llmText" || !task.textContract || !run.contentPolicy || !task.attempts?.length) return undefined;
  const candidates: Array<{ sourceAttemptId: string; editableFields: string[]; sourceKind: "current-complete-candidate" | "accepted-patch" | "accepted-patch-checkpoint" | "rejected-field-length-patch"; retainedFieldInstruction?: string; contentPassed?: false }> = [];
  let unavailableSources = 0;
  for (const source of task.attempts) {
    try {
      assertAgentTextRepairSource(run, task, source);
      const nodes = useBoard.getState().nodes.filter(n => n.id === task.nodeId);
      if (nodes.length !== 1 || nodes[0].type !== task.kind || !agentTextMatchesCurrentRepairSource(source, nodes[0].data.result)) throw Error("当前画布正文与来源候选不一致，未采用历史稿覆盖新编辑");
      const { value } = agentTextSourceFromLedger(run, task, source);
      const fields = agentTextEditableContentPaths(source.request!, value).filter(path => typeof path.split(".").reduce<unknown>((v, key) => v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined, value) === "string")
        .filter(path => !task.textContract!.repair || task.textContract!.repair.editableFields.includes(path));
      if (!fields.length) throw Error("原候选没有可供本轮选择的字段");
      const rejectedLength = !!source.request?.repairBase && agentTextPatchRepairDisposition(run, task, source) === "rejected-field-length-patch";
      candidates.push({ sourceAttemptId: source.id, editableFields: fields, sourceKind: rejectedLength ? "rejected-field-length-patch" : source.request?.repairBase ? source === task.attempts[task.attempts.length - 1] ? "accepted-patch" : "accepted-patch-checkpoint" : "current-complete-candidate", ...(rejectedLength ? { retainedFieldInstruction: source.request!.repairBase!.instruction, contentPassed: false as const } : {}) });
    } catch { unavailableSources++; }
  }
  return { candidates: candidates.slice(-1), unavailableSources, omittedSources: Math.max(0, candidates.length - 1), requiresRuntimeRecheck: true };
}

function fieldRepairTurnFingerprint(turn: ConversationTurn): string | undefined {
  const agent = useAgent.getState(), assistant = agent.messages[agent.messages.length - 1], user = agent.messages[agent.messages.length - 2];
  if (!agent.running || assistant?.role !== "assistant" || assistant.id !== turn.messageId || user?.role !== "user" || !user.id || user.text !== turn.goal) return undefined;
  return agentFingerprint({ userId: user.id, assistantId: assistant.id, text: user.text });
}

/** 只回注本对话或明确选中任务的稳定ID，避免模型从其他场景的正文猜任务。 */
export function agentConversationContext() {
  const eligible = useAgentRuns.getState().runs.filter(belongsToConversation);
  const selectedNodeIds = new Set(useBoard.getState().nodes.filter(n => n.selected).map(n => n.id));
  const selected = eligible.filter(r => r.tasks.some(t => selectedNodeIds.has(t.nodeId)));
  if (selected.length > 5) throw Error("选中的任务超过5个，请缩小到本次要继续的目标");
  // 明确选中的原任务优先，剩余位置才补近期任务；零个空位不能使用slice(-0)。
  const remaining = 5 - selected.length;
  const recent = remaining > 0 ? eligible.filter(r => !selected.includes(r)).slice(-remaining) : [];
  return [...selected, ...recent].map(r => {
    const reviewTask = r.applied && !r.applying && !r.activeSince && !["planning", "running", "canceled"].includes(r.status)
      && !r.tasks.some(t => t.status === "running") && !r.questions.some(q => !q.answer) ? emptyReviewResumeTask(r) : undefined;
    return {
    runId: r.id, revision: r.revision, status: r.status, goal: r.goal.slice(0, 600),
    ...(r.goalSupervisor ? { persistentGoal: { phase: r.goalSupervisor.phase, round: r.goalSupervisor.round, maxRounds: r.goalSupervisor.maxRounds, stopReason: r.goalSupervisor.stopReason, delivered: r.goalSupervisor.phase === "completed" } } : {}),
    contentPolicy: agentConversationContentPolicy(r.contentPolicy),
    ...(r.designRequest || r.designBinding ? { design: { taskId: r.designBinding?.taskId ?? r.tasks.find(t => t.kind === "llmText")?.id, phase: r.designBinding?.phase ?? "awaiting-binding", variants: (r.designBinding?.contract.variants ?? r.designRequest?.variants ?? []).map(v => ({ id: v.id, width: v.width, height: v.height, currentDeliveryId: r.designBinding?.current[v.id] })), contentAcceptance: "unverified" } } : {}),
    ...(reviewTask ? { reviewContinuation: { taskId: reviewTask.id, operation: "continue" as const, scope: "saved-text-review" as const,
      maxReviewsPerContinue: 1, requiresRuntimeRecheck: true, budgetCheckedAtExecution: true } } : {}),
    questions: (r.goalSupervisor?.phase === "waiting_user" && r.goalSupervisor.question && !r.goalSupervisor.question.answer ? [r.goalSupervisor.question] : r.questions.filter(q => !q.answer).slice(0, 1)).map(q => ({ questionId: q.id, text: q.text, options: q.options })),
    tasks: r.tasks.map(t => ({ taskId: t.id, nodeId: t.nodeId, kind: t.kind, selected: selectedNodeIds.has(t.nodeId), dependsOn: t.dependsOn ?? [], goal: t.goal.slice(0, 160), status: t.status, diagnostics: agentTaskConversationDiagnostics(t), fieldRepair: taskFieldRepairContext(r, t) })),
    };
  });
}

export type AgentConversationDecisionScope = Readonly<{ kind: "agent-conversation-decision" }>;
type DecisionMutationKind = "materialized" | "recovered" | "rework-input" | "reworked" | "design-prepared";
const decisionScopes = new WeakMap<AgentConversationDecisionScope, { turn: ConversationTurn; used: boolean; check: (action: WorkflowAction) => void; answered: (runId: string, signature: string) => void; record: (kind: DecisionMutationKind, runId: string, taskId?: string) => void; advance: (kind: "materialized" | "recovered" | "reworked" | "design-prepared", runId: string, taskId?: string) => void }>();
const decisionDefinition = (r: AgentRuntimeRun) => agentFingerprint({ revision: r.revision, goal: r.goal, questions: r.questions, contentPolicy: r.contentPolicy,
  designBinding: r.designBinding,
  tasks: r.tasks.map(t => ({ id: t.id, nodeId: t.nodeId, kind: t.kind, goal: t.goal, data: t.data, dependsOn: t.dependsOn, inputs: t.inputs, groupInputs: t.groupInputs, textContract: t.textContract, skills: t.skills, agent: t.agent })) });

/** 本轮模型请求的私有基线；只留语义指纹，不把节点正文复制进提示词或新增账本。 */
export function captureAgentConversationDecisionScope(context: ReturnType<typeof agentConversationContext>, turn: ConversationTurn): AgentConversationDecisionScope {
  turn.signal.throwIfAborted();
  const board = useBoard.getState(), boardId = board.activeId, conversationId = useAgent.getState().conversationId;
  const selection = (nodes: typeof board.nodes) => nodes.filter(n => n.selected).map(n => n.id).sort();
  let selectedIds = selection(board.nodes), selectedSignature = agentFingerprint(selectedIds);
  const stamps = (ids: Iterable<string>, nodes = useBoard.getState().nodes, edges = useBoard.getState().edges) => new Map([...new Set(ids)].map(id => {
    const n = nodes.find(n => n.id === id); return [id, n ? agentFingerprint({ semantic: semanticSignature(n, edges), inputHandles: edges.filter(e => e.target === id).map(e => [e.source, e.sourceHandle ?? "out", e.targetHandle ?? "in"]) }) : undefined] as const;
  }));
  let selectedStamps = stamps(selectedIds, board.nodes, board.edges);
  const mapping = (run: AgentRuntimeRun) => agentFingerprint(run.tasks.map(t => ({ id: t.id, nodeId: t.nodeId, kind: t.kind })));
  const protectedFields = (run: AgentRuntimeRun) => agentFingerprint({ limits: run.limits, modelsSignature: run.modelsSignature, contentPolicy: run.contentPolicy, contextSignatures: run.contextSignatures, textRouting: run.textRouting,localExecutionScope:run.localExecutionScope, modelAdmission: run.modelAdmission, designRequest: run.designRequest });
  const freezeRun = (run: AgentRuntimeRun) => ({ revision: run.revision, applied: run.applied, definition: decisionDefinition(run), mapping: mapping(run), protected: protectedFields(run), taskIds: new Set(run.tasks.map(t => t.id)),
    fieldRepairs: new Map(run.tasks.map(t => [t.id, { projection: taskFieldRepairContext(run, t), signature: repairFingerprint(run, t), attempts: agentFingerprint(t.attempts) }])),
    latest: new Map(run.tasks.map(t => [t.id, t.attempts[t.attempts.length - 1]?.id])),
    nodes: stamps([...run.tasks.map(t => t.nodeId), ...run.tasks.flatMap(t => t.inputs ?? []), ...Object.keys(run.contextSignatures ?? {})]),
    designSource: run.designRequest && run.designBinding?.phase !== "ready" ? structuredClone(run) : undefined });
  const fieldTurn = fieldRepairTurnFingerprint(turn);
  let repairIntent: string | undefined;
  const repairFingerprint = (run: AgentRuntimeRun, task: AgentRuntimeRun["tasks"][number]) => agentFingerprint({ attempts: task.attempts, quality: task.quality, contentReviewPending: task.contentReviewPending, contract: task.textContract, policy: run.contentPolicy, currentOutput: useBoard.getState().nodes.find(n => n.id === task.nodeId)?.data.result });
  const originals = new Map(context.map(row => {
    const run = useAgentRuns.getState().runs.find(r => r.id === row.runId);
    if (!run || run.boardId !== boardId || run.revision !== row.revision) throw Error("原任务在模型决策基线建立前已变化，请重新发送");
    if (agentFingerprint(row.tasks.map(t => ({ taskId: t.taskId, fieldRepair: t.fieldRepair }))) !== agentFingerprint(run.tasks.map(t => ({ taskId: t.id, fieldRepair: taskFieldRepairContext(run, t) })))) throw Error("字段来源在模型决策基线建立前已变化");
    return [run.id, freezeRun(run)] as const;
  }));
  const ownMutations = new Map<string, { kind: DecisionMutationKind; taskId?: string; nodes: ReturnType<typeof stamps>; selection: string }>();
  const scope: AgentConversationDecisionScope = Object.freeze({ kind: "agent-conversation-decision" });
  const checkNodes = (before: ReturnType<typeof stamps>) => {
    const current = stamps(before.keys());
    for (const [id, signature] of before) if (current.get(id) !== signature) throw Error("模型等待期间原任务节点内容或依赖已变化，请重新发送");
  };
  const identity = () => { turn.signal.throwIfAborted(); if (useBoard.getState().activeId !== boardId || useAgent.getState().conversationId !== conversationId) throw Error("模型等待期间画布或对话已变化，未执行旧决定"); };
  decisionScopes.set(scope, { turn: { ...turn }, used: false, check(action) {
    identity();
    const now = useBoard.getState();
    if (agentFingerprint(selection(now.nodes)) !== selectedSignature) throw Error("模型等待期间选区已变化，未改投新目标，请重新发送");
    checkNodes(selectedStamps);
    if (action.operation === "create") return;
    const original = action.runId ? originals.get(action.runId) : undefined;
    const run = useAgentRuns.getState().runs.find(r => r.id === action.runId);
    if (!original || !run || run.boardId !== boardId || run.revision !== original.revision) throw Error("原任务版本与本轮模型决策基线不同，请重新读取后发送");
    if (decisionDefinition(run) !== original.definition) throw Error("模型等待期间原任务定义或约束已变化，未采用最新版本冒充旧决定");
    if (action.operation === "rework" && !original.taskIds.has(action.taskId!)) throw Error("返工目标不在本轮原任务决策基线中");
    if (action.repair) {
      const task = run.tasks.find(t => t.id === action.taskId), before = task && original.fieldRepairs.get(task.id);
      const candidate = before?.projection?.candidates.find(c => c.sourceAttemptId === action.repair!.sourceAttemptId);
      if (action.operation !== "rework" || !task || !before || !candidate || action.repair.editableFields.some(path => !candidate.editableFields.includes(path))) throw Error("字段来源或范围不在本轮展示的候选中，不能猜测或扩域");
      if (!fieldTurn || fieldRepairTurnFingerprint(turn) !== fieldTurn) throw Error("字段返工的本轮真实用户原文或消息归属已变化");
      if (repairFingerprint(run, task) !== before.signature) throw Error("字段来源的原请求/raw/正文/父链/审核或范围已变化，未采用新快照冒充旧决定");
      const intent = agentFingerprint({ operation: action.operation, runId: action.runId, taskId: action.taskId, repair: action.repair, messageId: turn.messageId, goal: turn.goal });
      if (repairIntent && repairIntent !== intent) throw Error("字段返工原决定已变化，未改投其他候选或字段");
      repairIntent = intent;
    }
    checkNodes(original.nodes);
  }, answered(runId, signature) {
    identity();
    const original = originals.get(runId), run = useAgentRuns.getState().runs.find(r => r.id === runId);
    if (!original || !run || run.boardId !== boardId || run.revision !== original.revision || mapping(run) !== original.mapping || run.applied || agentFingerprint({ ...run, updatedAt: undefined }) !== signature) throw Error("原回答后像或归属已变化，未认领当前任务作为自身答案");
    if (agentFingerprint(selection(useBoard.getState().nodes)) !== selectedSignature) throw Error("回答保存期间选区已变化，未更新决策基线");
    checkNodes(selectedStamps); checkNodes(original.nodes);
    // 签名由原回答updater在保存前产生；只核定questions/policy的自身变化，不重采任意新现场。
    originals.set(runId, freezeRun(run));
  }, record(kind, runId, taskId) {
    identity();
    const original = originals.get(runId), run = useAgentRuns.getState().runs.find(r => r.id === runId), current = useBoard.getState();
    if (!original || !run || run.boardId !== boardId || mapping(run) !== original.mapping || protectedFields(run) !== original.protected) throw Error("原写入归属或硬约束变化，未记录自身后像");
    const task = taskId ? run.tasks.find(t => t.id === taskId) : undefined;
    if (kind !== "materialized" && !task) throw Error("原写入缺少固定任务，未记录自身后像");
    if (kind === "reworked") {
      const input = ownMutations.get(runId);
      if (!input || input.kind !== "rework-input" || input.taskId !== taskId) throw Error("原返工缺少首次同步写入后像");
      checkNodes(input.nodes);
    }
    const changed = new Set(kind === "materialized" ? run.tasks.map(t => t.nodeId) : [task!.nodeId]);
    const expectedSelection = kind === "materialized" ? run.tasks.map(t => t.nodeId).sort() : selectedIds;
    if (agentFingerprint(selection(current.nodes)) !== agentFingerprint(expectedSelection)) throw Error("原写入后的选区已变化，未认领自身后像");
    checkNodes(new Map([...original.nodes].filter(([id]) => !changed.has(id))));
    checkNodes(new Map([...selectedStamps].filter(([id]) => !changed.has(id))));
    ownMutations.set(runId, { kind, taskId, nodes: stamps(changed), selection: agentFingerprint(expectedSelection) });
  }, advance(kind, runId, taskId) {
    identity();
    const original = originals.get(runId), run = useAgentRuns.getState().runs.find(r => r.id === runId), current = useBoard.getState();
    if (!original || !run || run.boardId !== boardId || mapping(run) !== original.mapping || protectedFields(run) !== original.protected) throw Error("原任务的自身成果归属/映射或硬约束不符，未更新决策基线");
    const own = ownMutations.get(runId);
    if (!own || own.kind !== kind || own.taskId !== taskId) throw Error("原操作缺少同步完整后像，未采用当前现场冒充自身成果");
    checkNodes(own.nodes);
    if (agentFingerprint(selection(current.nodes)) !== own.selection) throw Error("原操作同步后像的选区已变化");
    let expectedSelection = selectedIds;
    const changedNodes = new Set<string>();
    if (kind === "materialized") {
      if (original.applied || !run.applied || run.applying || run.revision !== original.revision || decisionDefinition(run) !== original.definition) throw Error("原落图尚未完成或计划已变化，未采用applied标志替代完整成果");
      expectedSelection = run.tasks.map(t => t.nodeId).sort();
      for (const task of run.tasks) {
        const matches = current.nodes.filter(n => n.id === task.nodeId), node = matches[0];
        if (matches.length !== 1 || !node || node.type !== task.kind) throw Error("原落图固定节点缺失、重复或类型不符");
        for (const [key, value] of Object.entries(task.data)) if (agentFingerprint(node.data[key]) !== agentFingerprint(value)) throw Error("原落图节点内容与本次原计划不符");
        const expectedSources = [...task.dependsOn, ...task.inputs].map(id => run.tasks.find(t => t.id === id)?.nodeId ?? id);
        if (agentFingerprint(current.edges.filter(e => e.target === task.nodeId).map(e => e.source)) !== agentFingerprint(expectedSources)) throw Error("原落图连线与本次原计划不符");
        changedNodes.add(task.nodeId);
      }
    } else if (kind === "recovered") {
      const task = run.tasks.find(t => t.id === taskId), latest = task?.attempts[task.attempts.length - 1];
      if (run.revision !== original.revision || decisionDefinition(run) !== original.definition || !task || task.status !== "succeeded" || !latest || latest.id !== original.latest.get(task.id) || latest.status !== "done") throw Error("原恢复未核定同attempt成功，未知结果不能更新决策基线");
      changedNodes.add(task.nodeId);
    } else if (kind === "design-prepared") {
      const before = original.designSource, binding = run.designBinding, task = run.tasks.find(t => t.id === taskId), prior = before?.tasks.find(t => t.id === taskId);
      if (!before || !binding || binding.phase !== "ready" || !task || !prior || task.attempts.length || binding.taskId !== task.id || binding.runId !== run.id || binding.boardId !== boardId || binding.nodeId !== task.nodeId || run.revision !== before.revision + (before.designBinding ? 0 : 1) || binding.originalInstruction !== (before.designBinding?.originalInstruction ?? prior.data.custom) || task.data.custom !== binding.instruction || task.textContract?.instruction !== binding.instruction) throw Error("设计准备缺少原意图或固定节点后像，未刷新决策基线");
      const expected = { ...before, revision: run.revision, designBinding: binding, tasks: before.tasks.map(t => t.id === taskId ? { ...t, data: { ...t.data, custom: binding.instruction }, textContract: { ...t.textContract!, instruction: binding.instruction } } : t) };
      if (decisionDefinition(run) !== decisionDefinition(expected)) throw Error("设计准备改变了其他任务定义，未认领新现场");
      const node = current.nodes.find(n => n.id === task.nodeId);
      if (!node || node.data.custom !== binding.instruction || node.data.modelId !== task.data.modelId) throw Error("设计准备节点与原任务不一致");
      changedNodes.add(task.nodeId);
    } else {
      const task = run.tasks.find(t => t.id === taskId), repair = run.events?.[run.events.length - 1];
      if (run.revision !== original.revision + 1 || !task || repair?.type !== "repair" || repair.taskId !== task.id) throw Error("原返工未核定新版本成果，未更新决策基线");
      if (repairIntent && agentFingerprint(task.attempts) !== original.fieldRepairs.get(task.id)?.attempts) throw Error("返工自身后像不能认领变化的字段来源账本");
      changedNodes.add(task.nodeId);
      // 质量检查只更新任务记录，选区仍须保持；不把便签改动认作自身输出。
    }
    if (agentFingerprint(selection(current.nodes)) !== agentFingerprint(expectedSelection)) throw Error("原操作后的选区不符预期，额外换选未作为自身成果认领");
    checkNodes(new Map([...original.nodes].filter(([id]) => !changedNodes.has(id))));
    checkNodes(new Map([...selectedStamps].filter(([id]) => !changedNodes.has(id))));
    ownMutations.delete(runId);
    // 仅核定上述原命令/同attempt的成功后像后刷新；后续首次写仍用完整新基线，而非放弃内容校验。
    selectedIds = expectedSelection; selectedSignature = agentFingerprint(selectedIds); selectedStamps = stamps(selectedIds);
    originals.set(runId, freezeRun(run));
  } });
  return scope;
}
function claimDecisionScope(scope: AgentConversationDecisionScope | undefined, turn: ConversationTurn) {
  if (scope === undefined) return undefined; // 原内部直接调用保持兼容；模型路由总是传本轮私有scope。
  const entry = decisionScopes.get(scope);
  if (!entry || entry.used || entry.turn.messageId !== turn.messageId || entry.turn.goal !== turn.goal || entry.turn.signal !== turn.signal) throw Error("模型决策基线不属于本轮或已被使用，请重新读取");
  entry.used = true; return entry;
}

/** 路由前等待原任务库；读取失败或turn归属变化不能伪装成没有原任务。 */
export async function prepareAgentConversationContext(signal: AbortSignal, expected = { boardId: useBoard.getState().activeId, conversationId: useAgent.getState().conversationId }) {
  const selectedNodeIds = new Set(useBoard.getState().nodes.filter(n => n.selected).map(n => n.id));
  const check = () => {
    signal.throwIfAborted();
    if (useBoard.getState().activeId !== expected.boardId || useAgent.getState().conversationId !== expected.conversationId) throw Error("读取原任务期间画布或对话已变化");
    const currentSelectedNodeIds = new Set(useBoard.getState().nodes.filter(n => n.selected).map(n => n.id));
    if (currentSelectedNodeIds.size !== selectedNodeIds.size || [...selectedNodeIds].some(id => !currentSelectedNodeIds.has(id))) throw Error("读取原任务期间选中节点已变化，请重新发送");
  };
  check();
  await waitAgentTurn(loadAgentRuns(), signal);
  check();
  const state = useAgentRuns.getState();
  if (!state.loaded || state.error) throw Error(state.error || "原任务尚未加载完成，未请求模型");
  return agentConversationContext();
}

function pendingResult(run: AgentRuntimeRun) {
  return run.tasks.some(t => t.attempts.some(a => ["unknown", "submitted"].includes(a.status)
    || a.contentReviews?.some(v => ["unknown", "submitted"].includes(v.status))));
}

/** 只续同一已知候选的空审核；生成未知、旧候选或其他任务的待核回执仍阻断。 */
function emptyReviewResumeTask(run: AgentRuntimeRun) {
  const eligible = run.tasks.filter(task => {
    if (emptyReviewResumeCount(run, task) === undefined) return false;
    const latest = task.attempts[task.attempts.length - 1];
    return run.tasks.every(t => t.attempts.every(a => !["unknown", "submitted"].includes(a.status)
      && (a.contentReviews ?? []).every((v, index, reviews) => !["unknown", "submitted"].includes(v.status)
        || t === task && a === latest && v.status === "unknown" && v.responseText === ""
          && emptyReviewResumeCount(run, { ...task, attempts: task.attempts.map(entry => entry === latest
            ? { ...entry, contentReviews: reviews.slice(0, index + 1) } : entry) }) !== undefined)));
  });
  return eligible.length === 1 ? eligible[0] : undefined;
}

/** 自由回答只续接唯一原对话任务的首个未答问题；多个目标不猜测归属。 */
export async function answerPendingAgentConversation(text: string, turn?: Pick<ConversationTurn, "messageId" | "signal">): Promise<boolean> {
  turn?.signal.throwIfAborted();
  const boardId = useBoard.getState().activeId, conversationId = useAgent.getState().conversationId;
  await loadAgentRuns();
  turn?.signal.throwIfAborted();
  if (useBoard.getState().activeId !== boardId || useAgent.getState().conversationId !== conversationId) throw Error("回答期间画布或对话已变化");
  const goals = useAgentRuns.getState().runs.filter(r => r.boardId === boardId && r.conversationId === conversationId && r.goalSupervisor?.phase === "waiting_user" && r.goalSupervisor.question && !r.goalSupervisor.question.answer);
  if (goals.length === 1) {
    const run = goals[0]; if (turn) useAgent.getState().updateMsg(turn.messageId, { agentRunId: run.id });
    await answerAgentPersistentGoal(run.id, run.goalSupervisor!.question!.id, text, turn?.signal); return true;
  }
  if (goals.length > 1) return false;
  const runs = useAgentRuns.getState().runs.filter(r => r.boardId === boardId && (r.conversationId ? r.conversationId === conversationId : useAgent.getState().messages.some(m => m.agentRunId === r.id)) && !r.applied && r.status === "waiting_approval" && r.questions.some(q => !q.answer));
  if (runs.length !== 1) return false;
  const run = runs[0], question = run.questions.find(q => !q.answer)!;
  if (turn) useAgent.getState().updateMsg(turn.messageId, { agentRunId: run.id });
  const abort = () => { void stopAgentRun(run.id).catch(() => {}); };
  turn?.signal.addEventListener("abort", abort, { once: true });
  try { await answerAgentGoal(run.id, { [question.id]: text }, { partial: true, expectedBoardId: boardId, signal: turn?.signal }); }
  finally { turn?.signal.removeEventListener("abort", abort); }
  return true;
}

/** 唯一委托口：只复用原规划、账本与Canvas Bridge；不建第二套调度器/重试器。 */
export async function executeAgentConversationWorkflow(action: WorkflowAction, turn: ConversationTurn, scope?: AgentConversationDecisionScope): Promise<string> {
  if (Object.prototype.hasOwnProperty.call(action, "variantId")) {
    const normalized = normalizeAgentAction(action as unknown as Record<string, unknown>);
    if (!normalized || normalized.action !== "workflow" || !normalized.variantId || !scope) throw Error("设计比例返工需要本轮私有决策及原比例ID");
    action = Object.freeze(normalized);
  }
  if (Object.prototype.hasOwnProperty.call(action, "repair")) {
    const normalized = normalizeAgentAction(action as unknown as Record<string, unknown>);
    if (!normalized || normalized.action !== "workflow" || !normalized.repair) throw Error("字段selector仅允许原返工候选与精确叶路径");
    Object.freeze(normalized.repair.editableFields); Object.freeze(normalized.repair); action = Object.freeze(normalized);
    if (!scope) throw Error("字段返工需要本轮模型前的私有来源基线");
  }
  const decision = claimDecisionScope(scope, turn);
  const decisionGuard = decision?.check;
  decisionGuard?.(action);
  turn.signal.throwIfAborted();
  const postSource = action.operation === "post" ? filmPostTurn(turn) : undefined;
  if (postSource && !normalizeAgentAction(action as unknown as Record<string, unknown>)) throw Error("后期不接受模型提供的选项、来源声明或授权参数");
  const boardId = useBoard.getState().activeId, conversationId = useAgent.getState().conversationId;
  const current = () => {
    turn.signal.throwIfAborted();
    if (useBoard.getState().activeId !== boardId || useAgent.getState().conversationId !== conversationId) throw Error("画布或对话已变化，已停止原委托");
    if (postSource && filmPostTurn(turn) !== postSource) throw Error("本轮后期用户原文已变化，已停止原委托");
  };
  await loadAgentRuns(); current(); decisionGuard?.(action);
  let linkedId: string | undefined;
  let cancelPost: (() => void) | undefined;
  const link = (id: string) => { linkedId = id; useAgent.getState().updateMsg(turn.messageId, { agentRunId: id }); };
  const abort = () => { if (action.operation === "post") cancelPost?.(); else if (linkedId) void stopAgentRun(linkedId).catch(() => {}); };
  turn.signal.addEventListener("abort", abort, { once: true });
  try {
    if (action.operation === "create") {
      // 仅多步骤首次委托落静态参考；普通单次编辑仍直接使用附件。
      const message = useAgent.getState().messages.find(m => m.id === turn.messageId);
      const lastUser = [...useAgent.getState().messages].reverse().find(m => m.role === "user");
      const images = message?.images ?? lastUser?.images ?? [];
      const media = message?.media ?? lastUser?.media ?? [];
      const prefs = normalizeAgentAssistantPreferences(useAgent.getState().autonomousPrefs);
      if (useAgent.getState().autonomousPrefsError) throw Error(useAgent.getState().autonomousPrefsError);
      const design = action.design ? (await import("./conversationDesign")).claimAgentConversationDesign(action.design, turn) : undefined;
      const attachmentBoard = useBoard.getState(), selectedIds = attachmentBoard.nodes.filter(n => n.selected).map(n => n.id);
      const attachmentIds = images.length || media.length ? await ensureAgentConversationAttachments({ boardId, conversationId, images: [...images], ...(media.length ? {media: media.map(item => ({ ...item }))} : {}), signal: turn.signal, expectedNodes: attachmentBoard.nodes, expectedEdges: attachmentBoard.edges }) : [];
      current(); decisionGuard?.(action);
      const extra = cleanAgentWorkflowSupplement(turn.goal, action.goal);
      const goal = extra && extra !== turn.goal.trim() ? `${turn.goal.trim()}${AGENT_GOAL_SUPPLEMENT_MARKER}${extra}` : turn.goal.trim();
      current();
      const id = await proposeAgentGoal(goal, prefs.mode, structuredClone(prefs.limits), undefined, {
        textRouting: prefs.textRouting,localExecutionScope:prefs.localExecutionScope,...(prefs.localExecutionScope?{localExecutionOriginalGoal:turn.goal.trim()}:{}), modelAdmissionIntervalMs: prefs.modelAdmissionIntervalMs,
        originalUserGoal: turn.goal.trim(), conversationId, sourceMessageId: turn.messageId, expectedBoardId: boardId, signal: turn.signal, onCreated: link,
        ...((decisionGuard || design) ? { beforeInitialMutation: () => { decisionGuard?.(action); design?.check(); } } : {}),
        ...(design ? { designRequest: design.input } : {}),
        ...(attachmentIds.length ? { contextNodeIds: [...new Set([...selectedIds, ...attachmentIds])] } : {}),
      });
      current();
      if (getAgentRunForDesign(id)) await (await import("./conversationDesign")).finishAgentConversationDesign(id, turn);
      current(); return id;
    }
    const read = () => {
      current();
      const run = useAgentRuns.getState().runs.find(r => r.id === action.runId);
      if (!run || run.boardId !== boardId) throw Error("原任务不属于当前画布");
      if (!belongsToConversation(run)) throw Error("此任务属于其他对话，请先在画布明确选中原任务");
      const local=normalizeAgentAssistantPreferences(useAgent.getState().autonomousPrefs).localExecutionScope;if(local&&(!run.localExecutionScope||agentFingerprint(local)!==agentFingerprint(run.localExecutionScope.policy)))throw Error('本地混合入口不能借当前偏好恢复其它范围或旧任务');
      return run;
    };
    let run = read();
    if (action.operation === "post") {
      const binding = JSON.stringify({ revision: run.revision, directorBinding: run.directorBinding });
      const check = () => {
        const live = read();
        if (!useBoard.getState().loaded || !live.applied || live.applying || ["planning", "running", "canceled"].includes(live.status) || pendingResult(live) || !live.directorBinding || JSON.stringify({ revision: live.revision, directorBinding: live.directorBinding }) !== binding) throw Error("原后期任务、归属或版本尚待核对，不新建素材或重跑DAG");
      };
      check(); await loadAgentFilmPostPlans(); check();
      const old = getAgentFilmPostPlan(run.id);
      if (old && (old.runId !== run.id || old.boardId !== boardId || old.projectId !== run.directorBinding?.projectId || old.nodeId !== run.directorBinding?.nodeId || old.revision !== run.revision)) throw Error("原后期计划不属于当前任务版本，保留原阶段");
      let owned = false, stopped = false, invalid: unknown;
      const stop = () => { if (owned && !stopped) { stopped = true; try { stopAgentFilmPost(run.id); } catch { /* 原任务已移除时保留无效标记，不向Store订阅者抛错。 */ } } };
      const watch = () => { try { check(); } catch (error) { invalid ??= error; stop(); } };
      const off: Array<() => void> = [];
      cancelPost = () => { invalid ??= turn.signal.reason ?? Error("本轮后期已取消"); stop(); };
      try {
        off.push(useBoard.subscribe(watch), useAgent.subscribe(watch), useAgentRuns.subscribe(watch));
        check(); link(run.id); check();
        // 新计划仅沿主对话核对缺失事实；已有计划不改冻结选项或重复提问。
        decisionGuard?.(action);
        const work = startAgentFilmPost(run.id, old ? undefined : {}, old ? undefined : confirmFilmAudio(turn, check));
        let settled = false;
        void work.then(() => { settled = true; }, () => { settled = true; });
        // 原入口同步返回的锁拒绝不持有flight，不能因此暂停别人的原任务。
        await Promise.resolve(); owned = !settled; watch();
        const result = await work; owned = false;
        if (invalid) throw invalid;
        check(); const saved = getAgentFilmPostPlan(run.id);
        if (!saved || JSON.stringify(saved) !== JSON.stringify(result) || saved.scope !== "existing-media-post" || saved.newModelCalls !== 0 || saved.contentAcceptance !== "unverified" || saved.runId !== run.id || saved.boardId !== boardId || saved.projectId !== run.directorBinding?.projectId || saved.nodeId !== run.directorBinding?.nodeId || saved.revision !== run.revision) throw Error("原后期持久回执与实际任务不符，不能宣称成片交付");
        filmPostReceipts.set(turn.signal, { runId: run.id, messageId: turn.messageId, goal: turn.goal, signature: JSON.stringify(saved), check });
        return run.id;
      } finally { owned = false; cancelPost = undefined; for (const unsubscribe of off) unsubscribe(); }
    }
    if (action.operation === 'continue' && (agentCallLimitPending(run) && run.callLimitState?.kind === 'cost' || agentNeedsCostLimitConsent(run))) {
      decisionGuard?.(action); link(run.id);
      const question = run.questions.find(q => !q.answer && agentCostLimitQuestion(q.text));
      if (!agentCallLimitPending(run) && question) await answerAgentGoal(run.id, { [question.id]: turn.goal }, { partial: true, expectedBoardId: boardId, signal: turn.signal, ...(decision ? { beforeMutation: () => decisionGuard!(action) } : {}) });
      current(); return run.id;
    }
    if (action.operation === "answer") {
      const ownConversation = run.conversationId ? run.conversationId === conversationId : useAgent.getState().messages.some(m => m.agentRunId === run.id);
      if (!ownConversation) throw Error("回答不属于当前原对话");
      if (run.goalSupervisor?.phase === "waiting_user") {
        if (!run.goalSupervisor.question || run.goalSupervisor.question.id !== action.questionId || run.goalSupervisor.question.answer || pendingResult(run)) throw Error("原目标问题或提交状态不接受当前回答");
        decisionGuard?.(action); link(run.id); await answerAgentPersistentGoal(run.id, action.questionId!, turn.goal, turn.signal); current(); return run.id;
      }
      if (run.applied || run.applying || run.status !== "waiting_approval") throw Error("原任务当前不接受关键问题回答");
      const questions = run.questions.filter(q => q.id === action.questionId);
      if (questions.length !== 1 || questions[0].answer) throw Error("原问题不存在或已经回答，请读取当前问题");
      if (!turn.goal.trim()) throw Error("请提供本轮关键问题回答");
      if (pendingResult(run)) throw Error("原任务结果尚待核对，不会借回答重新提交");
      link(run.id);
      await answerAgentGoal(run.id, { [questions[0].id]: turn.goal }, { partial: true, expectedBoardId: boardId, signal: turn.signal, ...(decision ? { beforeMutation: () => decisionGuard!(action), onAnswered: (signature: string) => decision.answered(run.id, signature) } : {}) });
      current(); return run.id;
    }
    link(run.id);
    if (["planning", "running"].includes(run.status)) return run.id;
    if (run.status === "canceled") throw Error("原任务已经取消，不能借继续指令重新提交");
    if (action.operation === "continue" && run.goalSupervisor?.phase === "stopped") {
      decisionGuard?.(action); await resumeAgentPersistentGoal(run.id, turn.signal); current(); return run.id;
    }
    // 封存支路保留原状态；只按已验证处置凭证排除，不能因此退回旧全批执行。
    if (action.operation === "continue" && run.goalSupervisor?.phase === "ready" && run.tasks.every(t => isAgentTaskDisposed(run, t.id) || t.status === "succeeded")) {
      decisionGuard?.(action); await continueAgentGoalSupervision(run.id, turn.signal); current(); return run.id;
    }
    // 继续时可沿原服务回执查询Comfy结果；不创建新attempt、不把未知当失败。
    if (action.operation === "continue") for (const task of run.tasks) {
      const latest = task.attempts[task.attempts.length - 1];
      if (task.kind === "comfy" && task.status === "needs_review" && latest?.providerJob && ["unknown", "done"].includes(latest.status)) {
        decisionGuard?.(action);
        const recovered = decision ? await recoverAgentComfyTask(run.id, task.id, { beforeOutputs: () => decisionGuard!(action), afterOutputs: () => decision.record("recovered", run.id, task.id) }) : await recoverAgentComfyTask(run.id, task.id); run = read();
        if (recovered.restored) decision?.advance("recovered", run.id, task.id);
      }
      if (task.kind === "imageGen" && task.status === "needs_review" && latest?.status === "unknown") {
        const { codexOriginalTasks } = await import("../codexBridge"); current(); decisionGuard?.(action);
        const records = await codexOriginalTasks(); run = read();
        const own = records.records.filter(r => r.scope?.runId === run.id && r.scope.taskId === task.id && r.scope.attemptId === latest.id && r.scope.boardId === run.boardId && r.scope.nodeId === task.nodeId);
        // 无turn也可能是派发前拒绝；只交原唯一日志给恢复入口校验，不猜ID或重发。
        if (own.length !== 1) throw Error("原图片任务缺少唯一完整回执，已保留待核对，不会重新生成。");
        decisionGuard?.(action);
        const recovered = decision ? await recoverAgentCodexTask(run.id, task.id, own[0], { beforeOutputs: () => decisionGuard!(action), afterOutputs: () => decision.record("recovered", run.id, task.id) }) : await recoverAgentCodexTask(run.id, task.id, own[0]); run = read();
        if (recovered.restored) decision?.advance("recovered", run.id, task.id);
      }
    }
    if (pendingResult(run)) {
      const reviewTask = action.operation === "continue" ? emptyReviewResumeTask(run) : undefined;
      if (!reviewTask) throw Error("上次提交的结果尚待核对，已保留原任务，不会重复生成。");
      const frozen = agentFingerprint({ ...run, updatedAt: undefined });
      const checkReview = () => {
        decisionGuard?.(action); const live = read(), currentTask = emptyReviewResumeTask(live);
        if (currentTask?.id !== reviewTask.id || agentFingerprint({ ...live, updatedAt: undefined }) !== frozen) throw Error("继续审核期间原候选、回执、版本或任务范围变化，未采用旧决定");
      };
      checkReview();
      await executeAgentCanvasRun(run.id, run.revision, reviewTask.id, checkReview);
      current(); return run.id;
    }
    if (action.operation === "rework") {
      if (!run.tasks.some(t => t.id === action.taskId)) throw Error("返工目标不属于原任务");
      if (decisionGuard) await reworkAgentCanvasTask(run.id, run.revision, action.taskId!, turn.goal, () => decisionGuard(action), run.mode === "autonomous" ? phase => decision!.record(phase, run.id, action.taskId!) : undefined, action.repair, action.variantId);
      else await reworkAgentCanvasTask(run.id, run.revision, action.taskId!, turn.goal, undefined, undefined, undefined, action.variantId);
      run = read();
      if (run.mode === "autonomous") {
        decision?.advance("reworked", run.id, action.taskId!);
        if (decisionGuard) await executeAgentCanvasRun(run.id, run.revision, undefined, () => decisionGuard(action));
        else await executeAgentCanvasRun(run.id, run.revision);
      }
    } else {
      if (run.applying) throw Error("原画布落图尚待核对，已停止重复创建。");
      if (!run.applied) {
        if (decisionGuard) await materializeAgentCanvasRun(run.id, run.revision, () => decisionGuard(action), phase => decision!.record(phase, run.id));
        else await materializeAgentCanvasRun(run.id, run.revision);
        run = read(); decision?.advance("materialized", run.id);
      }
      if (run.designRequest && run.designBinding?.phase !== "ready") {
        decisionGuard?.(action);
        const { prepareAgentDesignRequest } = await import("./designDelivery");
        const taskId = run.tasks.find(t => t.kind === "llmText")?.id;
        await prepareAgentDesignRequest(run.id, { signal: turn.signal, ...(decision ? { beforeMutation: () => decisionGuard!(action), onPrepared: () => decision.record("design-prepared", run.id, taskId) } : {}) });
        decision?.advance("design-prepared", run.id, taskId); run = read();
      }
      if (run.status !== "succeeded") {
        if (decisionGuard) await executeAgentCanvasRun(run.id, run.revision, undefined, () => decisionGuard(action));
        else await executeAgentCanvasRun(run.id, run.revision);
      }
    }
    current();
    if (getAgentRunForDesign(run.id)) await (await import("./conversationDesign")).finishAgentConversationDesign(run.id, turn);
    current(); return run.id;
  } finally { turn.signal.removeEventListener("abort", abort); }
}

function getAgentRunForDesign(runId: string) { return useAgentRuns.getState().runs.find(r => r.id === runId)?.designBinding; }
export async function verifyAgentConversationDesignReceipt(runId: string, turn: ConversationTurn) {
  if (!getAgentRunForDesign(runId)) return;
  return (await import("./conversationDesign")).agentConversationDesignReceipt(runId, turn);
}
