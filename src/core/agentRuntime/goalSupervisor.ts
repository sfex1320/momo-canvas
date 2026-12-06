import { agentGoalDerivedTaskCatalog, agentGoalTaskScope } from './goalTaskScope';
import { AGENT_DERIVED_TASK_CONTEXT } from "./derivedTask";
import { agentCallLimitMessage, agentCostLimitMessage, agentCallLimitPending, pauseAgentCallLimit, pauseAgentCostLimit } from './callLimits';
import { fitAgentGoalContext, agentGoalContextTextSources, expandAgentGoalEvidenceView, sameAgentGoalEvidence } from "./goalContext";
import {resolveAgentGoalDeliveryEvidence,type GoalDeliveryEvidencePacket,type GoalDeliveryEvidenceDecision} from './goalDeliveryEvidence';
import {hasUnfinishedAgentGoalDelivery,preserveUnfinishedAgentGoalDelivery} from './goalDeliveryProtocol';
import {agentGoalContinuationBounds,agentGoalContinuationFailures,assertAgentGoalContinuationDecision,closeAgentGoalContinuationWindow} from './goalContinuationWindow';
import {agentAssetResolution,bindAgentAssetPreparedIntent,finishAgentAssetPreparedIntent} from './assetHandleRecovery';
import {isAgentTaskDisposed,agentTaskDispositionObservation} from './taskDisposition';
import { agentContentReviewHasPendingResult } from './knownInvalidContentReview';
import { agentCallsWithImageRequests, agentCostWithImageRequests } from "./imageRequestLedger";
import type { AgentGoalCoverage, AgentGoalDeliverable, AgentGoalSupervisorReceipt, AgentRuntimeRun, AgentTaskDraft } from "../types";
import { appendAgentGoalPlan, freezeAgentGoalManifest, verifyAgentGoalCompletion } from "./goalPlan";
import { bindReusedAssetReceipt } from './reusedAssetEvidence';
import { agentGoalReceiptHasPendingResult, agentGoalToolReceiptHasPendingResult } from './goalPreflight';
import { assertAgentGoalReadOutputArgs } from './goalReadOutput';
import { agentCapabilityValidationHint } from './capabilityDemand';
import { agentUnmetEnhanceFeedback } from './enhanceRequirementEvidence';
import { agentGoalReworkEligible } from './goalReworkEligibility';
import {agentAutomaticBatchScope} from './executionScope';
import { getCapability, type ExecOutcome } from "../capability";
import type { AgentReworkFixScope } from './rework';
import { agentTextDeliverableRequirements, agentTextDeliverableTaskIds } from './textDeliverables';

export type AgentGoalDecision =
  | { action: "continue"; summary: string }
  | { action: "decompose"; summary: string; requirements: AgentGoalDeliverable[] }
  | { action: "tool"; summary: string; tool: string; args: Record<string, unknown> }
  | { action: "append"; summary: string; tasks: AgentTaskDraft[] }
  | { action: "rework"; summary: string; taskId: string; instruction: string; fixScope?: AgentReworkFixScope }
  | { action: "wait"; summary: string; question: { id: string; text: string; options: string[]; requirementChange?: boolean } }
  | { action: "complete"; summary: string; coverage: AgentGoalCoverage[] };

export type AgentGoalSupervisorPorts = {
  estimateCost?: (run: AgentRuntimeRun) => import('../types').AgentCostLimitEstimate;
  estimateCalls?: (run: AgentRuntimeRun) => import('../types').AgentCallLimitEstimate;
  get: () => AgentRuntimeRun;
  change: (update: (run: AgentRuntimeRun) => AgentRuntimeRun) => Promise<void>;
  model: () => { key: string; signature: string; estimatedCost: number | null };
  callModel: (request: { system: string; user: string }, signal: AbortSignal) => Promise<string>;
  appendTasks: (run: AgentRuntimeRun, tasks: AgentTaskDraft[], signal: AbortSignal) => Promise<void>;
  validateAppendTasks?: (run: AgentRuntimeRun, tasks: AgentTaskDraft[], signal: AbortSignal) => Promise<void>;
  reworkTask: (run: AgentRuntimeRun, taskId: string, instruction: string, signal: AbortSignal, fixScope?: AgentReworkFixScope) => Promise<void>;
  executeBatch: (run: AgentRuntimeRun, signal: AbortSignal, rootTaskIds?:readonly string[]) => Promise<void>;
  toolCatalog?: () => unknown[];
  prepareTool?: (run:AgentRuntimeRun,tool:string,args:Record<string,unknown>,signal:AbortSignal)=>Promise<{args:Record<string,unknown>;assetHandleTransactionId?:string;assertCurrent?:()=>void}>;
  executeTool?: (run: AgentRuntimeRun, tool: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<ExecOutcome>;
  deliveryEvidence?: (run:AgentRuntimeRun,signal:AbortSignal)=>Promise<GoalDeliveryEvidencePacket|undefined>|GoalDeliveryEvidencePacket|undefined;
  assertDeliveryEvidenceCurrent?: (packet:GoalDeliveryEvidencePacket,excludeReviewIds?:readonly string[])=>void;
  observation?: (run: AgentRuntimeRun) => Record<string, unknown>;
  beforeDecision?: (run: AgentRuntimeRun, signal: AbortSignal) => Promise<void | { reworked?: boolean; blocked?: boolean; reason?: string }>;
  verifyDelivery?: (run: AgentRuntimeRun, coverage: AgentGoalCoverage[], signal: AbortSignal) => Promise<{ ok: boolean; reason?: string; reworked?: boolean; assertCurrent?: () => void; appendedReviewIds?: string[] }>;
  reservedUsage?: (run: AgentRuntimeRun) => { calls: number; cost: number };
};

const calls = agentCallsWithImageRequests;
const taskCost = agentCostWithImageRequests;
const fingerprint = (value: unknown) => JSON.stringify(value);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 1200);
// 权限只认执行注册表的risk；用途分类和模型提供的参数不能授予只读资格。
const readOnlyTool = (tool: string) => tool === 'goal.read_output' || tool === 'goal.read_capability' || getCapability(tool)?.risk === 'read';
const goalOf = (run: AgentRuntimeRun) => { if (!run.goalSupervisor?.enabled) throw Error("旧run未启用持久目标总控"); return run.goalSupervisor; };
const decisionProtocol = (system: string) => system.match(/^MOMO_GOAL_DECISION_PROTOCOL:([1-9]\d{0,3})\r?\n/)?.[1] ?? "legacy";
export const AGENT_GOAL_CORRECTION_SEGMENT_MESSAGE = '真人显式继续：开启新的总控纠错段，调用、轮数、费用、时间不重置';
export const AGENT_GOAL_PENDING_RECEIPT_STOP_REASON = '存在未知提交结果，已停止且不会重发；请先核对原回执';
const correctionSegmentAt = (run: AgentRuntimeRun) => run.goalContinuationWindow ? undefined : [...run.events].reverse().find(e => e.type === 'goal-supervisor' && e.message === AGENT_GOAL_CORRECTION_SEGMENT_MESSAGE)?.at;
const hasContinuableTasks = (run: AgentRuntimeRun) => !!agentAutomaticBatchScope(run.tasks.filter(t=>!isAgentTaskDisposed(run,t.id))).execution.length;
const trailingInvalid = (run: AgentRuntimeRun) => {
  if(run.goalContinuationWindow)return agentGoalContinuationFailures(run)!;
  // 仅真人显式继续事件开启新段；同协议窗口仍跨进程保留，其他协议不耗用或清空。
  const protocol = decisionProtocol(SYSTEM), segmentAt = correctionSegmentAt(run), receipts = goalOf(run).receipts.filter(r => decisionProtocol(r.request.system) === protocol && (segmentAt === undefined || r.startedAt > segmentAt)), invalid: AgentGoalSupervisorReceipt[] = [];
  // 仅末尾连续invalid耗用纠错；unknown（含用户放弃的无回复决定）不计入。
  for (let i = receipts.length - 1; i >= 0 && receipts[i].status === "invalid"; i--) invalid.push(receipts[i]);
  return invalid;
};
function decisionFeedback(run: AgentRuntimeRun) {
  const g = goalOf(run), invalid = trailingInvalid(run), latest = g.receipts[g.receipts.length - 1], tool = g.toolReceipts?.[g.toolReceipts.length - 1];
  // 已采用决定是不可改写的终态；只读失败由同轮真实工具记录反馈，不伪造invalid迁移。
  if (latest?.status === 'accepted' && tool && tool.round === latest.round && tool.status === 'blocked' && readOnlyTool(tool.tool)
    && !agentGoalToolReceiptHasPendingResult(run, tool) && (tool.result?.kind === 'error' || tool.result?.kind === 'blocked')) {
    const error = tool.result.error ?? tool.result.reason ?? '读取未成功，请核对对象和参数后选择下一步', response = latest.responseText ?? '';
    return { source: 'persisted-tool-failure', protocolVersion: decisionProtocol(SYSTEM), manifestFrozen: !!g.manifestFrozen, phase: g.phase,
      failedReadTool: { toolReceiptId: tool.id, tool: tool.tool, round: tool.round, error },
      lastRejected: { receiptId: latest.id, round: latest.round, protocolVersion: decisionProtocol(latest.request.system), error: error.slice(0, 1200), ...(error.length > 1200 ? { errorSuffix: error.slice(1200) } : {}), responsePrefix: response.slice(0, 1600), responseTruncated: response.length > 1600, ...(response.length > 1600 ? { responseSuffix: response.slice(1600) } : {}) },
      protocol: '该轮决定已采用，但其中的只读工具执行失败，没有取得有效读取结果。请根据失败原因改正参数，查看已有证据或返工真实任务；不要重复相同失败读取。原预算、未知防重、写入及交付门不变。' };
  }
  const previous = latest?.status === "invalid" ? latest : invalid[0]; if (!previous) return undefined;
  const response = previous.responseText ?? "", error = previous.error ?? "原决策未通过本地校验", enhanceRequirementCorrection = agentUnmetEnhanceFeedback(run);
  // 仅反馈被拒决定；最新回包保留全文，前一轮保留前缀，完整原回执始终保留在账本。
  const rejected=g.receipts.filter(r=>r.status==='invalid'),recentRounds=new Set([...new Set(rejected.map(r=>r.round))].slice(-2));
  const previousRejected=rejected.filter(r=>r.id!==previous.id&&recentRounds.has(r.round)).map(r=>{const responseText=r.responseText??'',characters=Array.from(responseText);return{round:r.round,...(decisionProtocol(r.request.system)!==decisionProtocol(previous.request.system)?{protocolVersion:decisionProtocol(r.request.system)}:{}),error:r.error??'原决策未通过本地校验',responseText:characters.length>400?characters.slice(0,400).join('')+'…（全文在账本）':responseText};});
  const earlierRejected=rejected.filter(r=>!recentRounds.has(r.round)).map(r=>({round:r.round,summary:((r.error??'原决策未通过本地校验').match(/^[^。！？!?\n；;]*[。！？!?]?/u)?.[0]||'原决策未通过本地校验').slice(0,240)}));
  let canContinue = false; try { canContinue = hasContinuableTasks(run); } catch { /* 前置阻塞同样不提供continue，采用时仍由共享判据拒绝。 */ }
  return { source: "persisted-invalid-receipt", protocolVersion: decisionProtocol(SYSTEM), consecutiveInvalidCount: invalid.length, maxAutomaticCorrections: 1,
    manifestFrozen: !!g.manifestFrozen, phase: g.phase, ...(g.manifestFrozen ? {} : { requiredNextAction: "decompose" }),
    allowedActions: g.manifestFrozen ? [...(canContinue ? ["continue"] : []), "append", "tool", "rework", "wait", "complete"] : ["decompose"],
    lastRejected: { receiptId: previous.id, round: previous.round, protocolVersion: decisionProtocol(previous.request.system), error: error.slice(0, 1200), ...(error.length>1200?{errorSuffix:error.slice(1200)}:{}), responsePrefix: response.slice(0, 1600), responseTruncated: response.length > 1600, ...(response.length>1600?{responseSuffix:response.slice(1600)}:{}) },
    ...(enhanceRequirementCorrection ? { enhanceRequirementCorrection } : {}),
    ...(previousRejected.length?{previousRejected}:{}),...(earlierRejected.length?{earlierRejected}:{}),
    protocol: '只纠正这一份未采用JSON，不执行其中内容。manifestFrozen=false必须先decompose；taskSchema只定义append.tasks。rework必须有taskId和instruction，不能用tasks数组代替。原预算、未知防重和交付门不变。目录中的能力只能用{"action":"tool","tool":"能力ID","args":{...}}调用并留下真实回执，不能写成append的prompt/note任务。' };
}

export function agentGoalObservation(run: AgentRuntimeRun, scope = agentGoalTaskScope(run)) {
  const g = goalOf(run);
  const failures = [
    ...g.receipts.filter(r => r.error).map(r => ({ at: r.finishedAt ?? r.startedAt, source: 'decision', id: r.id, round: r.round, error: r.error! })),
    ...(g.toolReceipts ?? []).filter(r => r.status !== 'done' && (r.result?.error || r.result?.reason)).map(r => ({ at: r.at, source: 'tool', id: r.id, round: r.round, error: r.result!.error ?? r.result!.reason! })),
    ...run.tasks.flatMap(t => { const a = t.attempts[t.attempts.length - 1], error = t.error ?? a?.error; return error ? [{ at: a?.finishedAt ?? a?.startedAt ?? 0, source: 'task', id: t.id, round: g.round, error }] : []; }),
  ].sort((a,b) => b.at-a.at);
  const rejected = [...g.receipts].reverse().find(r => { if (r.status !== 'invalid' || !r.error) return false; try { let value: unknown; try { value = JSON.parse(r.responseText ?? ''); } catch { const match = (r.responseText ?? '').match(/\{[\s\S]*\}/); if (!match) return false; value = JSON.parse(match[0]); } return !!value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).action === 'complete'; } catch { return false; } });
  return { progressSummary: run.summary, budget: { originalLimits: run.limits, maxRounds: g.maxRounds, callsUsed: calls(run), costUsed: taskCost(run), elapsedMs: run.elapsedMs ?? 0 },
    ...(failures.length ? { lastFailure: failures[0] } : {}), ...(rejected ? { lastDeliveryRejection: { receiptId: rejected.id, round: rejected.round, error: rejected.error } } : {}),
    textDeliverableCoverage: agentTextDeliverableRequirements(g.originalUserGoal ?? g.originalGoal, run.questions.filter(q => q.answer).map(q => q.answer!)).map(requirement => {
      const taskIds = agentTextDeliverableTaskIds(requirement, run.tasks.filter(t => !isAgentTaskDisposed(run, t.id)), run.goal);
      return { ...requirement, taskIds, producedTaskIds: taskIds.filter(id => { const task = run.tasks.find(t => t.id === id)!; return task.status === 'succeeded' && !!task.attempts[task.attempts.length - 1]?.textOutput?.trim(); }), missing: !taskIds.length };
    }),
    pendingQuestions: run.questions.filter(q => !q.answer), runId:run.id,boardId:run.boardId,conversationId:run.conversationId,taskDisposition:agentTaskDispositionObservation(run), originalGoal: run.goal, deliverables: goalOf(run).deliverables, manifestFrozen: !!goalOf(run).manifestFrozen, question: goalOf(run).question, round: goalOf(run).round,
    decisionFeedback: decisionFeedback(run), derivedTaskKinds: agentGoalDerivedTaskCatalog(scope, AGENT_DERIVED_TASK_CONTEXT),
    answeredQuestions: (run.questions ?? []).filter(q => q.answer),
    answerHistory: (goalOf(run).answerHistory ?? []).map(q => ({ ...q, requirementChange: q.requirementChange !== false })),
    tools: goalOf(run).toolReceipts?.slice(-4), reusedAssets: goalOf(run).toolReceipts?.filter(r => r.tool === 'assets.reuse' && r.status === 'done' && r.result?.kind === 'done').map(r => ({ toolReceiptId: r.id, receipt: (r.result?.data as { receipt?: unknown } | undefined)?.receipt })).filter(r => r.receipt), textReadProtocol: "仅文字正文不足时调用goal.read_output，输入仅taskId/attemptId/offset/可选length；图片、矢量、视频和音频没有正文，应查看证据中的尺寸、文件和检查结果，或返工任务。complete仅属于结果，不能传入参数。结果complete=false表示未读全，不能当完整正文",
    tasks: run.tasks.filter(t=>!isAgentTaskDisposed(run,t.id)).map(t => ({ id: t.id, kind: t.kind, goal: t.goal, status: t.status, dependsOn: t.dependsOn,
      nodeId: t.nodeId, outputAssetIds: t.outputAssetIds, outputFingerprint: t.outputFingerprint, error: t.error,
      attempts: t.attempts.slice(-2).map(a => ({ id: a.id, status: a.status, error: a.error, assetIds: a.assetIds,
        ...(a.status === "done" && a === t.attempts[t.attempts.length - 1] && a.textOutput ? { text: { sourceAttemptId: a.id, outputFingerprint: a.outputFingerprint, content: a.textOutput.slice(0, 1000), ...(a.textOutput.length > 1000 ? { suffix: a.textOutput.slice(-160) } : {}), length: a.textOutput.length, complete: a.textOutput.length <= 1000, nextOffset: Math.min(a.textOutput.length, 1000) } } : {}) })) })) };
}

const SYSTEM = `MOMO_GOAL_DECISION_PROTOCOL:2
你是Momo同一持久创作目标的总控。每批真实DAG执行后，依据原始目标、交付清单、真实任务产物与错误决定下一步。
生图和视频prompt只写主体、动作、场景、构图、光线与风格，单张或视频最多600字、模板scene最多1200字；预算、次数、重试、超时、内部编号与模型参数放任务字段。字由本地配。imageGen/videoGen二选一：prompt留空读取干净的文字上游；或填写完整prompt且不连文字上游，填了就不读上游。单一创意模板可完成时直接追加creativePreset，表情包选ai-sticker9等真实模板，expressions与captions分别填表情和本地文案，不先建brief或逐张生成；只为独立文字产物创建文字任务。
wait.question必须填写布尔requirementChange：仅重试、授权、时机、额度或是否继续等操作确认填false，回答补充或改变创作要求填true。
wait.question.options经全半角、空白与大小写规范化后必须各不相同，重复会被本地拒绝并要求重发。
若本轮request.deliveryEvidence.schemaVersion=1，complete须输出evidenceSchemaVersion:1、原evidenceFingerprint和以全部requiredIds作键的assessments；每项仅candidateIds、verdict(supported|unverified|ambiguous)、reason，不能手写taskIds/toolReceiptIds。候选与旧PASS不等于本项内容支持，不确定就明确unverified或ambiguous；程序会映射真实来源并继续原最终验收。没有本轮证据包时仍按旧coverage格式。
progressSummary只是上一操作的说明，可承接分段阅读中的已知事实，不能作为交付通过证据；它为prefix/suffix对象时仅保留首尾，中间已省略，length是原长度，原说明仍在对应决定记录中。
若证据包带_momoCandidateView，candidates中省略的字段取candidateDefaults，facts中省略的字段取factDefaults；各候选自身字段优先，ID与正文定位仍逐项保留。
若证据包带_momoEvidenceView，rows中省略的字段取该对象的rowDefaults，同名行字段优先；sharedAssessments为true时assessments.$all是每个requiredId的初始判断。仍须逐项判断，candidateIds使用实际完整ID。
decisionFeedback中error与errorSuffix依次连接为最新完整错误。若lastRejected.responseCharacters存在，responsePrefix与responseSuffix仅为被拒JSON首尾，中间已省略，不能拼作完整回包；否则依次连接为最新完整被拒决定。previousRejected保留最近另一轮完整错误和回包前400字，截断时全文在账本，省略protocolVersion时与lastRejected相同；earlierRejected只保留更早轮次和摘要。
decisionFeedback.source=persisted-tool-failure表示决定已经采用，但failedReadTool中的只读操作未成功；不要把它当作已读取正文，须改正参数、查看已有证据或返工。图片、矢量、视频和音频没有文字正文，不要对这些任务调用goal.read_output。
_momoCapabilityView说明能力按目标展开；detail=index仅含种类、用途、字段名和费用类别。需要完整参数说明时用普通只读工具goal.read_capability，args仅{"kind":"任务种类或工具ID"}；成功结果在工具回执和下一轮视图中展示。索引不能替代完整schema，未知字段仍拒绝。sourceImageSizes是程序从实际图片像素读取的w/h，不能用节点显示宽高或猜测倍率；用户要求4K时使用target:"4k"（长边3840），factor须按实际源尺寸达到要求。
过程类要求（调度子代理、实时呈现、执行先后）以deliveryEvidence.process中真实任务角色agentRole、完成时间finishedAt与landedOnCanvas为证据；评估时引用相关产物候选（goal/delivery行可用creative/media/reuse/derived），不要因“过程无法独立证明”判unverified；若process显示未落画布或角色缺失才判unverified。
enhanceLocal（免费本地/矢量放大，SeedVR2须本机在线且队列空闲）与vectorize（免费智能矢量）可作为append的新kind；只接唯一图片任务dependsOn或已有图片节点inputs。放大data.target="4k"或data.factor=2，engine=local/vector/seedvr，禁止model付费重绘；vectorize沿taskSchema参数。derived候选以本地确定性checks、尺寸与SVG对象/回评作为派生交付证据，不追加视觉审核。
textDeliverableCoverage列出原话明确要求的文字成品；missing=true或producedTaskIds为空时先追加或继续实际文字创作，不能用插图描述替代故事。media候选的advisory标记仅是无法客观确认的审美喜好，保留说明即可，不因该项暂停或追加用户确认。
media候选附带的生命周期视觉审核是对实际产物的独立检查，可据其findings逐项判定supported；layout行以当前范围真实canvas.arrange apply回执为证据。S3在总控输出complete之后由程序自动执行字节/文件/位置核验，总控无需等待或追加核验工具；不要追加文字任务去检查图片或视频。
原样复用已有资产须真实调用assets.search→assets.reuse；complete覆盖该要求时taskIds可为空，并填写toolReceiptIds:[reusedAssets目录中真实toolReceiptId]，不能把正文当素材。复用来源与生成任务分开，不能伪造task/attempt。布局coverage可填写taskIds:[]并引用当前范围真实canvas.arrange apply的toolReceiptId，也兼容引用真实复用toolReceiptIds后由已有apply证明布局；搜索和preview不算采用。媒体资产数量只认真实复用来源或实际生成任务，apply不能充当素材。实际排版须包含复用节点；原始full-goal、正文和delivery仍须真实创作任务，不能只引用工具或静态清单完成。
只输出一个JSON。首轮尚未冻结manifest必须先{"action":"decompose","summary":"逐条分解完整原始需求","requirements":[{"id":"唯一新ID","title":"具体交付物","sourceText":"原文的逐字子串","kind":"text|image|video|audio|assets|layout|delivery|goal","minCount":1,"required":true,"source":"original-goal"}]}，保留既有本地要求，只追加缺少的语义要求，含种类、数量、完整性、布局、角色场景道具和明确约束，不从首批任务反推需求。
冻结后可{"action":"continue","summary":"继续已有待办"}；{"action":"append","summary":"依据实际正文追加必要下一批","tasks":[原计划任务对象]}；{"action":"tool","summary":"读取或整理真实产物","tool":"目录中的能力ID","args":{}}；{"action":"rework","summary":"明确失败局部返工","taskId":"真实失败任务ID","instruction":"仅修改该项"}；{"action":"wait","summary":"缺关键事实","question":{"id":"question","text":"关键问题","options":["选项"],"requirementChange":true}}；{"action":"complete","summary":"逐条对原目标复核后的完整交付","coverage":[{"deliverableId":"清单真实ID","taskIds":["真实成功任务ID"],"evidence":"实际产物证据"}]}。
complete前核对各实际产物的一致性，包括同一人物的姓名、性别、身份、关键设定及插画与剧本场景；发现不一致不得complete，须用rework指定与先确立设定不一致的项，instruction引用先确立产物中的事实作为统一依据；文字内容无法判断时先用goal.read_output读取全文，媒体则查看证据中的尺寸、文件和检查结果。
图片rework可选fixScope：local保留构图、人物与画幅只改局部，recompose或缺省沿用重画；其它任务忽略。
排版优先一次调用canvas.arrange，args为{"operation":"apply","scope":"board","runId":"当前真实runId"}，不带handle即在同次调用内预览并安全应用，返回完整preview摘要；需要先查看方案时仍可preview后凭handle apply。分区以冻结交付要求原文和任务goal/deliverable引用为准，回执有unmet时先解决歧义或缺失成果。
不得把首批小样或全部task成功当作原目标完成。complete必须逐项覆盖full-goal及全部清单，不能用静态prompt/note自证。保留已成功结果，不新建另一个用户目标，不重复已完成任务。未知结果不能重发；重复或无进展决定会被本地停止。追加任务仍受原节点/Skill/模板/模型白名单、DAG、预算、确认和落图事务约束。`;

/** 拒绝而不删选项，避免改变原决定的选择含义与回执形状。 */
export function assertDistinctAgentGoalOptions(options: readonly string[]): void {
  const keys = options.map(option => option.normalize('NFKC').replace(/[\s\u200b\uFEFF]/gu, '').toLowerCase());
  if (keys.some(key => !key) || new Set(keys).size !== keys.length) throw Error('关键问题选项规范化后重复或为空；请重发包含不同选项的 wait 决定');
}

function parseDecision(raw: string, evidence?:{run:AgentRuntimeRun;frozen:GoalDeliveryEvidencePacket;current:GoalDeliveryEvidencePacket|undefined;requestUser:string}): AgentGoalDecision {
  let value: unknown;
  try { value = JSON.parse(raw); } catch {
    const match = raw.match(/\{[\s\S]*\}/); if (!match) throw Error("总控没有返回JSON决定");
    value = JSON.parse(match[0]);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("总控决定必须是对象");
  const v = value as Record<string, unknown>, action = v.action;
  if (typeof v.summary !== "string" || !v.summary.trim() || v.summary.length > 2400) throw Error("总控摘要无效");
  if (action === "continue") return { action, summary: v.summary };
  if (action === "decompose") {
    if (!Array.isArray(v.requirements)) throw Error("需求拆解缺清单");
    return { action, summary: v.summary, requirements: v.requirements as AgentGoalDeliverable[] };
  }
  if (action === "tool") {
    if (typeof v.tool !== "string" || !v.tool || v.tool.length > 128 || !v.args || typeof v.args !== "object" || Array.isArray(v.args) || JSON.stringify(v.args).length > 12000 || Object.keys(v).some(k => !["action", "summary", "tool", "args"].includes(k))) throw Error("工具动作只接受目录能力和有界参数，不能自授confirmed权限");
    return { action, summary: v.summary, tool: v.tool, args: v.args as Record<string, unknown> };
  }
  if (action === "append") {
    if (!Array.isArray(v.tasks)) throw Error("追加决定缺任务");
    return { action, summary: v.summary, tasks: v.tasks as AgentTaskDraft[] };
  }
  if (action === "rework") {
    if (typeof v.taskId !== "string" || typeof v.instruction !== "string" || !v.instruction.trim() || v.instruction.length > 2400) throw Error("局部返工目标或指令无效");
    return { action, summary: v.summary, taskId: v.taskId, instruction: v.instruction, ...(v.fixScope === undefined ? {} : { fixScope: v.fixScope === 'local' ? 'local' : 'recompose' }) };
  }
  if (action === "wait") {
    const q = v.question as Record<string, unknown> | undefined;
    if (!q || typeof q.id !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(q.id) || typeof q.text !== "string" || !q.text.trim() || q.text.length > 600 || !Array.isArray(q.options) || !q.options.length || q.options.length > 4 || q.options.some(x => typeof x !== "string" || !x.trim())) throw Error("关键问题无效");
    if (q.requirementChange !== undefined && typeof q.requirementChange !== "boolean") throw Error("关键问题的requirementChange必须是布尔值");
    assertDistinctAgentGoalOptions(q.options as string[]);
    // 旧决定缺字段保留原形状；采用时按true解释，不改写历史回执或决定比对形状。
    return { action, summary: v.summary, question: { id: q.id, text: q.text, options: q.options, ...(q.requirementChange === undefined ? {} : { requirementChange: q.requirementChange }) } };
  }
  if (action === "complete") {
    if('evidenceSchemaVersion' in v||'evidenceFingerprint' in v||'assessments' in v){
      if(!evidence)throw Error('本次自己的请求未广告完整证据v1，不能解释新格式');
      const advertised=expandAgentGoalEvidenceView(JSON.parse(evidence.requestUser).deliveryEvidence, agentGoalContextTextSources(evidence.run));
      if(!sameAgentGoalEvidence(advertised,evidence.frozen))throw Error('本次归档请求的完整证据包不匹配');
      const resolved=resolveAgentGoalDeliveryEvidence(evidence.run,evidence.frozen,evidence.current,v as GoalDeliveryEvidenceDecision);
      if(!resolved.ready)throw Error('完整交付仍未核验：'+resolved.todo.join('；'));
      return{action:'complete',summary:v.summary,coverage:resolved.coverage};
    }
    if(evidence)throw Error('本轮已广告证据v1，complete不能降级为旧coverage');
    if (!Array.isArray(v.coverage)) throw Error("完成决定缺交付覆盖");
    return { action, summary: v.summary, coverage: v.coverage as AgentGoalCoverage[] };
  }
  throw Error("总控动作未开放");
}

const blockedReason = (reason: string): "unknown" | "budget" | "error" => /未知/.test(reason) ? "unknown" : /预算|maxCalls|maxCost|时限|上限/.test(reason) ? "budget" : "error";
async function stop(ports: AgentGoalSupervisorPorts, reason: string, canceled: boolean, kind: "user" | "unknown" | "budget" | "error") {
  const eventMessage = reason === AGENT_GOAL_PENDING_RECEIPT_STOP_REASON ? '有一次操作的结果尚未确认，任务已暂停，请先查看已有结果。'
    : /^(?:交付前准备未通过：)?(?:UNVERIFIED|programFacts)/iu.test(reason) ? '部分要求无法自动确认，请查看检查结果。' : reason;
  await ports.change(run => {
    const g = goalOf(run);
    const stopped: AgentRuntimeRun = { ...run, status: canceled ? "canceled" : run.status === "canceled" ? "canceled" : "needs_review", authorization: undefined,
      goalSupervisor: { ...g, phase: "stopped", autoResume: false, pauseReason: canceled ? "canceled" : kind, stopReason: reason, updatedAt: Date.now() },
      events: [...run.events, { id: crypto.randomUUID(), at: Date.now(), type: "goal-supervisor", message: eventMessage, ...(eventMessage !== reason ? { technicalMessage: reason } : {}) }].slice(-500) };
    if (!canceled && agentCostLimitMessage(reason) && !agentCallLimitPending(stopped)) {
      const estimate = ports.estimateCost?.(stopped) ?? { kind: 'cost' as const, estimatedCost: taskCost(stopped), remainingCost: 0, remainingSteps: 0 };
      const modelCost = ports.model().estimatedCost ?? 0;
      const remainingCost = Math.max(estimate.remainingCost ?? 0, modelCost);
      return closeAgentGoalContinuationWindow(pauseAgentCostLimit(stopped, 'budget-exhausted', { ...estimate, remainingCost, estimatedCost: taskCost(stopped) + remainingCost }), reason);
    }
    return closeAgentGoalContinuationWindow(!canceled && agentCallLimitMessage(reason) ? pauseAgentCallLimit(stopped, 'budget-exhausted', ports.estimateCalls?.(stopped)) : stopped, reason);
  });
}

/** 在原Run/Store上运行的有限总控；ports是唯一模型、执行和落盘边界。 */
export async function runAgentGoalSupervisor(ports: AgentGoalSupervisorPorts, outerSignal: AbortSignal): Promise<void> {
  if (!ports.get().goalSupervisor?.enabled) return;
  for (;;) {
    if (agentCallLimitPending(ports.get())) return;
    if(hasUnfinishedAgentGoalDelivery(ports.get())){outerSignal.throwIfAborted();await ports.change(preserveUnfinishedAgentGoalDelivery);return;}
    if (["completed", "stopped", "waiting_user"].includes(goalOf(ports.get()).phase)) return;
    // 先停在次数边界，不能让交付前质检把「尚未提交」写成一次失败的终态检查。
    const boundary = ports.get();
    if (!outerSignal.aborted && calls(boundary) >= agentGoalContinuationBounds(boundary).maxCalls
      && !boundary.tasks.some(t => t.attempts.some(a => ['submitted', 'unknown'].includes(a.status)))
      && !goalOf(boundary).receipts.some(r => agentGoalReceiptHasPendingResult(boundary, r))
      && !goalOf(boundary).toolReceipts?.some(r => agentGoalToolReceiptHasPendingResult(boundary, r))) {
      await stop(ports, '达到原maxCalls上限，未调用总控模型', false, 'budget'); return;
    }
    if (ports.get().goalContinuationWindow?.closed||trailingInvalid(ports.get()).length >= 2) { await stop(ports, "连续两个总控决定未采用，已达到本段一次自动纠错上限，保留原回执", false, "error"); return; }
    if (ports.beforeDecision && !["completed", "stopped", "waiting_user"].includes(goalOf(ports.get()).phase)) {
      try {
        const prepared = await ports.beforeDecision(ports.get(), outerSignal); outerSignal.throwIfAborted();
        if (prepared?.reworked) {
          if(ports.get().goalContinuationWindow)throw Error('有限窗口不允许新的返工或DAG执行');
          await ports.change(run => ({ ...run, goalSupervisor: { ...goalOf(run), phase: "executing" } }));
          await ports.executeBatch(ports.get(), outerSignal); outerSignal.throwIfAborted();
          if (goalOf(ports.get()).phase === "waiting_user") return;
          await ports.change(run => ({ ...run, status: "paused", authorization: undefined, goalSupervisor: { ...goalOf(run), phase: "ready" } })); continue;
        }
        if (prepared?.blocked) { await stop(ports, prepared.reason ?? "真实产物质量/恢复状态阻断，保留产物待核", false, blockedReason(prepared.reason ?? "")); return; }
      } catch (error) { await stop(ports, `交付前准备未通过：${message(error)}`, false, "error"); return; }
    }
    const initial = ports.get(), g = goalOf(initial);
    if (["completed", "stopped", "waiting_user"].includes(g.phase)) return;
    if (outerSignal.aborted) { await stop(ports, "用户停止持久目标；已保留产物和未知回执", initial.status === "canceled", "user"); return; }
    if (g.receipts.some(r => agentGoalReceiptHasPendingResult(initial, r)) || g.toolReceipts?.some(r => agentGoalToolReceiptHasPendingResult(initial, r)) || initial.tasks.some(t => !isAgentTaskDisposed(initial,t.id)&&t.attempts.some(a => ["submitted", "unknown"].includes(a.status) || a.contentReviews?.some(r => agentContentReviewHasPendingResult(initial, t.id, a.id, r))))) {
      await stop(ports, AGENT_GOAL_PENDING_RECEIPT_STOP_REASON, false, "unknown"); return;
    }
    if (g.round >= g.maxRounds || g.receipts.length >= agentGoalContinuationBounds(initial).maxRawReceipts) { await stop(ports, `持久目标已达本地${g.maxRounds}轮上限，保留中间产物`, false, "budget"); return; }
    if (initial.elapsedMs !== undefined && initial.elapsedMs >= initial.limits.timeoutMs) { await stop(ports, "持久目标已达到原总时限", false, "budget"); return; }
    const reserved = ports.reservedUsage?.(initial) ?? { calls: 0, cost: 0 };
    if (calls(initial) + reserved.calls >= agentGoalContinuationBounds(initial).maxCalls) { await stop(ports, "达到原maxCalls上限，未调用总控模型", false, "budget"); return; }
    let model: ReturnType<AgentGoalSupervisorPorts["model"]>;
    try { model = ports.model(); } catch (error) { await stop(ports, `总控模型不可用：${message(error)}`, false, "error"); return; }
    if (model.key !== g.modelKey || model.signature !== g.modelsSignature) { await stop(ports, "模型配置已变化，未静默切换或续用旧总控决定", false, "error"); return; }
    if (model.estimatedCost === null && !initial.limits.allowUnknownCost) { await stop(ports, "总控调用费用未知且原目标未授权未知费用", false, "budget"); return; }
    if (model.estimatedCost !== null && taskCost(initial) + reserved.cost + model.estimatedCost > initial.limits.maxCost + 1e-8) { await stop(ports, "达到原maxCost预算上限，未调用总控模型", false, "budget"); return; }

    const round = g.round + 1, receiptId = crypto.randomUUID();
    let requestEvidence:GoalDeliveryEvidencePacket|undefined;
    try{requestEvidence=await ports.deliveryEvidence?.(initial,outerSignal);outerSignal.throwIfAborted();const latestModel=ports.model();if(fingerprint(latestModel)!==fingerprint(model)||latestModel.key!==g.modelKey||latestModel.signature!==g.modelsSignature)throw Error('完整证据读取后模型身份/配置/估价变化');}
    catch(error){await stop(ports,`完整证据预检未提交：${message(error)}`,outerSignal.aborted&&ports.get().status==='canceled',outerSignal.aborted?'user':'error');return;}
    const frozenEvidence=requestEvidence?structuredClone(requestEvidence):undefined;
    const fitted = fitAgentGoalContext({...(ports.observation?.(initial) ?? agentGoalObservation(initial)),...(frozenEvidence?{deliveryEvidence:frozenEvidence}:{}), decisionFeedback: decisionFeedback(initial), capabilityCatalog: ports.toolCatalog?.() ?? [] });
    const request = { system: SYSTEM, user: JSON.stringify(fitted.context) };
    if (request.user.length > 60000) {
      await ports.change(run => ({ ...run, goalSupervisor: { ...goalOf(run), contextLimitDetails: { characters: fitted.characters, limit: 60000, level: fitted.level, largest: fitted.largest } } }));
      await stop(ports, '任务内容太多，整理后仍无法一次处理；已保留全部成果，请精简较长的补充要求，或引用现有成果分步继续。', false, "error"); return;
    }
    // 同毫秒提交也必须严格晚于本段事件，避免新段首错被排除在计数之外。
    const receipt: AgentGoalSupervisorReceipt = { id: receiptId, round, status: "intent", startedAt: Math.max(Date.now(), (correctionSegmentAt(initial) ?? -1) + 1), model: model.key, estimatedCost: model.estimatedCost, request,...(initial.goalContinuationWindow?{continuationWindowId:initial.goalContinuationWindow.id}:{}) };
    const expectedRevision = initial.revision;
    await ports.change(run => {
      const current = goalOf(run);
      if (run.revision !== expectedRevision || run.id !== initial.id || current.round !== g.round || current.receipts.length !== g.receipts.length) throw Error("总控提交前原目标版本已变化");
      outerSignal.throwIfAborted();
      return { ...run, planningCalls: (run.planningCalls ?? 0) + 1, goalSupervisor: { ...current, phase: "supervising", receipts: [...current.receipts, receipt], updatedAt: Date.now() } };
    });
    let raw = "", started = false, modelOutputError: unknown;
    try {
      started = true;
      try {
        raw = await ports.callModel(request, outerSignal);
      } catch (error) {
        const output = error as { code?: unknown; modelResponseText?: unknown } | undefined;
        if (outerSignal.aborted || output?.code !== 'CODEX_STRUCTURED_OUTPUT_WHITESPACE_LOOP' || typeof output.modelResponseText !== 'string') throw error;
        raw = output.modelResponseText; modelOutputError = error;
      }
      outerSignal.throwIfAborted();
      await ports.change(run => {
        const current = goalOf(run), own = current.receipts.find(r => r.id === receiptId);
        if (run.revision !== expectedRevision || !own || own.status !== "intent") throw Error("总控响应所属版本或回执已变化，旧结果不生效");
        return { ...run, goalSupervisor: { ...current, receipts: current.receipts.map(r => r.id === receiptId ? { ...r, status: "received" as const, responseText: raw, finishedAt: Date.now() } : r), updatedAt: Date.now() } };
      });
    } catch (error) {
      await ports.change(run => { const current = goalOf(run); return { ...run, goalSupervisor: { ...current, receipts: current.receipts.map(r => r.id === receiptId && r.status === "intent" ? { ...r, status: started ? "unknown" as const : "unsubmitted" as const,
        ...(outerSignal.aborted && !raw && !r.responseText ? { abandoned: 'user-stop' as const } : {}), ...(raw ? { responseText: raw } : {}), error: message(error), finishedAt: Date.now() } : r) } }; });
      await stop(ports, outerSignal.aborted ? "总控已取消；调用结果未知，不会重发" : `总控调用结果未知：${message(error)}`, outerSignal.aborted && ports.get().status === "canceled", outerSignal.aborted ? "user" : "unknown");
      return;
    }

    let evidenceSourceGuard:(()=>void)|undefined,deliveryReviewIds:string[]=[];
    let decision: AgentGoalDecision, deliverySourceGuard: (() => void) | undefined, correctionEligible = true;
    try {
      if (modelOutputError) throw modelOutputError;
      const own=ports.get().goalSupervisor!.receipts.find(r=>r.id===receiptId)!;
      const currentEvidence=frozenEvidence?await ports.deliveryEvidence?.(ports.get(),outerSignal):undefined;outerSignal.throwIfAborted();
      if(currentEvidence){evidenceSourceGuard=()=>ports.assertDeliveryEvidenceCurrent?.(currentEvidence,deliveryReviewIds);evidenceSourceGuard();}
      decision = parseDecision(raw,frozenEvidence?{run:ports.get(),frozen:frozenEvidence,current:currentEvidence,requestUser:own.request.user}:undefined);
      assertAgentGoalContinuationDecision(ports.get(),decision);
      const live = ports.get(), current = goalOf(live);
      const { summary: _summary, ...operation } = decision;
      const decisionFingerprint = fingerprint(operation);
      const progressFingerprint = fingerprint(live.tasks.map(t => [t.id, t.status, t.outputFingerprint, t.outputAssetIds, t.attempts.map(a => [a.id, a.status]), t.error]));
      if (current.lastDecisionFingerprint === decisionFingerprint && current.lastProgressFingerprint === progressFingerprint) { correctionEligible = false; throw Error("总控重复同一决定且没有新进展，已停止防空转"); }
      if (!current.manifestFrozen && !["decompose", "wait"].includes(decision.action)) throw Error("首轮必须对原目标拆解并冻结需求清单");
      if (decision.action === "decompose") freezeAgentGoalManifest(live, decision.requirements);
      else if (decision.action === "tool") { if (!ports.executeTool || !ports.toolCatalog) throw Error("生产能力目录尚未接入"); if (decision.tool === 'goal.read_output') assertAgentGoalReadOutputArgs(decision.args); }
      else if (decision.action === "append") {
        appendAgentGoalPlan(live, decision.tasks);
        await ports.validateAppendTasks?.(live, decision.tasks, outerSignal); outerSignal.throwIfAborted();
      } else if (decision.action === "rework") {
        if (!agentGoalReworkEligible(live, decision.taskId)) throw Error("局部返工仅限本项已知失败或待审当前产物；依赖阻塞、待办、审批及未知结果不能返工，每项最多一次、总计两次");
      } else if (decision.action === "continue") {
        if (!hasContinuableTasks(live)) throw Error("没有可自动继续的已有待办；历史blocked/审批不自动唤醒");
      } else if (decision.action === "complete") {
        const checked = verifyAgentGoalCompletion(live, decision.coverage);
        if (!checked.ok) throw Error(checked.reason);
        if (ports.verifyDelivery) {
          correctionEligible = false;
          const verified = await ports.verifyDelivery(live, decision.coverage, outerSignal); outerSignal.throwIfAborted();
          verified.assertCurrent?.();
          if (verified.reworked) {
            if(ports.get().goalContinuationWindow)throw Error('有限窗口禁止新的质量返工');
            await ports.change(run => ({ ...run, summary: verified.reason ?? "交付门发现明确问题，已限定原任务返工", goalSupervisor: { ...goalOf(run), round, phase: "executing", receipts: goalOf(run).receipts.map(r => r.id === receiptId ? { ...r, status: "invalid", error: verified.reason ?? "已知完成决定未通过交付门，已定点返工" } : r) } }));
            await ports.executeBatch(ports.get(), outerSignal); outerSignal.throwIfAborted();
          if (goalOf(ports.get()).phase === "waiting_user") return;
            await ports.change(run => ({ ...run, status: "paused", authorization: undefined, goalSupervisor: { ...goalOf(run), phase: "ready" } })); continue;
          }
          if (!verified.ok) throw Error(verified.reason ?? "真实交付门未通过");
          deliveryReviewIds=[...(verified.appendedReviewIds??[])];
          evidenceSourceGuard?.();
          deliverySourceGuard = ()=>{verified.assertCurrent?.();evidenceSourceGuard?.();};
        }
      }
      if (decision.action === "wait") {
        const question = decision.question;
        if ([...live.questions, ...(goalOf(live).answerHistory ?? [])].some(q => q.answer && (q.id === question.id || q.text === question.text))) throw Error("该关键问题已有真实回答，请沿用累计约束，不能重复询问或覆盖");
      }
      correctionEligible = false;
      const atomicComplete=decision.action==='complete'&&!!frozenEvidence;
      await ports.change(run => {
        const currentGoal = goalOf(run);
        if (decision.action === 'complete'){evidenceSourceGuard?.();deliverySourceGuard?.();}
        if (run.revision !== expectedRevision) throw Error("采用总控决定前原任务已变化");
        const accepted={ ...run, summary: decision.summary, goalSupervisor: { ...currentGoal, lastDecisionFingerprint: decisionFingerprint, lastProgressFingerprint: progressFingerprint,
          round, ...(decision.action === "decompose" ? { deliverables: freezeAgentGoalManifest(run, decision.requirements), manifestFrozen: true as const } : {}),
          receipts: currentGoal.receipts.map(r => r.id === receiptId ? { ...r, status: "accepted" as const, finishedAt: r.finishedAt ?? Date.now(),...(decision.action==='complete'&&deliveryReviewIds.length?{deliveryReviewIds}: {}) } : r), updatedAt: Date.now() } };
        if(atomicComplete&&decision.action==='complete')return closeAgentGoalContinuationWindow({...accepted,status:'succeeded' as const,authorization:undefined,
          goalSupervisor:{...accepted.goalSupervisor,phase:'completed' as const,coverage:decision.coverage,stopReason:undefined,question:undefined},
          events:[...run.events,{id:crypto.randomUUID(),at:Date.now(),type:'goal-supervisor' as const,message:'原目标交付清单已逐项关联真实成功产物；语义与视觉质量仍按审阅结论展示'}].slice(-500)},'完整交付已提交，窗口永久封口');
        return accepted;
      });
      if(atomicComplete)return;
    } catch (error) {
      let correctOnce = false;
      let rejected: unknown; try { rejected = JSON.parse(raw); } catch { /* 原错误保留。 */ }
      const validationError = agentCapabilityValidationHint(message(error), rejected, fitted.context);
      await ports.change(run => {
        const current = goalOf(run), own = current.receipts.find(r => r.id === receiptId);
        const receipts = current.receipts.map(r => r.id === receiptId && r.status === "received" ? { ...r, status: "invalid" as const, error: validationError } : r);
        const next = { ...run, goalSupervisor: { ...current, receipts } };
        correctOnce = correctionEligible && own?.status === "received" && !outerSignal.aborted && run.status !== "canceled"
          && run.id === initial.id && run.boardId === initial.boardId && run.conversationId === initial.conversationId && run.goal === initial.goal && run.revision === expectedRevision
          && current.modelKey === g.modelKey && current.modelsSignature === g.modelsSignature && !["stopped", "completed", "waiting_user"].includes(current.phase) && trailingInvalid(next).length === 1;
        // 资格与原拒绝回执原子保存；中断后不会把执行副作用失败误当可自动纠错。
        return { ...next, goalSupervisor: { ...next.goalSupervisor, phase: correctOnce ? "ready" : "stopped", ...(correctOnce ? {} : { autoResume: false, stopReason: `总控决定未采用：${message(error)}` }), updatedAt: Date.now() } };
      });
      if (correctOnce) continue;
      await stop(ports, outerSignal.aborted ? `总控校验已取消：${message(error)}` : `总控决定未采用：${message(error)}`, outerSignal.aborted && ports.get().status === "canceled", outerSignal.aborted ? "user" : "error"); return;
    }

    try {
      if (decision.action === "decompose") { await ports.change(run => ({ ...run, goalSupervisor: { ...goalOf(run), phase: "ready" } })); continue; }
      if (decision.action === "tool") {
        const prepared=await ports.prepareTool?.(ports.get(),decision.tool,decision.args,outerSignal)??{args:decision.args};
        prepared.assertCurrent?.();outerSignal.throwIfAborted();
        const id=crypto.randomUUID(),transactionId=prepared.assetHandleTransactionId,readOnly=readOnlyTool(decision.tool)&&!transactionId;
        await ports.change(run=>{prepared.assertCurrent?.();const t=run.assetHandleTransactions?.find(t=>t.id===transactionId);
          const next={...run,goalSupervisor:{...goalOf(run),phase:'executing' as const,toolReceipts:[...(goalOf(run).toolReceipts??[]),{id,tool:decision.tool,args:structuredClone(prepared.args),...(t?{argumentResolution:agentAssetResolution(t)}:{}),round,status:'intent' as const,at:Date.now(),...(run.goalContinuationWindow?{continuationWindowId:run.goalContinuationWindow.id}:{})}]}};
          return transactionId?bindAgentAssetPreparedIntent(next,transactionId,id):next;
        });
        let result:ExecOutcome,observed:ExecOutcome|undefined;
        try{
          prepared.assertCurrent?.();result=await ports.executeTool!(ports.get(),decision.tool,prepared.args,outerSignal);observed=result;outerSignal.throwIfAborted();prepared.assertCurrent?.();
          if(JSON.stringify(result).length>18000)result={kind:'blocked',reason:'工具结果超出18000字，请收窄查询或分段读取'};
          if(decision.tool==='assets.reuse'&&result.kind==='done')bindReusedAssetReceipt(ports.get(),id,result);
          await ports.change(run=>{prepared.assertCurrent?.();const next={...run,status:'paused' as const,...(readOnly&&(result.kind==='error'||result.kind==='blocked')?{summary:`读取未成功，正在根据原因调整下一步：${result.kind==='error'?result.error:result.reason}`} : {}),goalSupervisor:{...goalOf(run),phase:'ready' as const,toolReceipts:goalOf(run).toolReceipts?.map(r=>r.id===id?{...r,status:result.kind==='done'?'done' as const:'blocked' as const,result}:r)}};return transactionId?finishAgentAssetPreparedIntent(next,transactionId,result.kind==='done'?'finished':'unknown',result.kind==='done'?undefined:'真实复用未完成，保留待核对'):next;});
        }catch(error){await ports.change(run=>{const next={...run,goalSupervisor:{...goalOf(run),toolReceipts:goalOf(run).toolReceipts?.map(r=>r.id===id&&r.status==='intent'?{...r,status:readOnly?'blocked' as const:'unknown' as const,...(observed?{result:observed}:readOnly?{result:{kind:'error',error:message(error)}}:{})}:r)}};return transactionId?finishAgentAssetPreparedIntent(next,transactionId,'unknown',message(error)):next;});throw error;}
        if(readOnly&&readOnlyTool(decision.tool)&&(result.kind==='error'||result.kind==='blocked'))continue;
        if (result.kind === "confirm" || result.kind === "blocked") { await stop(ports, result.kind === "confirm" ? `工具要求用户确认：${result.prompt}` : result.reason, false, result.kind === "confirm" ? "user" : blockedReason(result.reason)); return; }
        continue;
      }
      if (decision.action === "wait") {
        await ports.change(run => { const current = goalOf(run); return { ...run, status: "waiting_approval", authorization: undefined,
          goalSupervisor: { ...current, phase: "waiting_user", question: { ...decision.question, requirementChange: decision.question.requirementChange !== false }, stopReason: "等待关键用户答案", updatedAt: Date.now() } }; });
        return;
      }
      if (decision.action === "complete") {
        await ports.change(run => { deliverySourceGuard?.(); const current = goalOf(run); return closeAgentGoalContinuationWindow({ ...run, status: "succeeded", authorization: undefined,
          goalSupervisor: { ...current, phase: "completed", coverage: decision.coverage, stopReason: undefined, question: undefined, updatedAt: Date.now() },
          events: [...run.events, { id: crypto.randomUUID(), at: Date.now(), type: "goal-supervisor", message: "原目标交付清单已逐项关联真实成功产物；语义与视觉质量仍按审阅结论展示" }].slice(-500) },"完整交付已提交，窗口永久封口"); });
        return;
      }
      const before = ports.get();
      await ports.change(run => ({ ...run, goalSupervisor: { ...goalOf(run), phase: "executing", updatedAt: Date.now() } }));
      if (decision.action === "append") await ports.appendTasks(before, decision.tasks, outerSignal);
      else if (decision.action === "rework") {
        await ports.reworkTask(before, decision.taskId, decision.instruction, outerSignal, decision.fixScope);
        const taskId = decision.taskId;
        await ports.change(run => { const current = goalOf(run); return { ...run, goalSupervisor: { ...current, reworkCount: current.reworkCount + 1, reworkedTaskIds: [...current.reworkedTaskIds, taskId] } }; });
      }
      await ports.executeBatch(ports.get(), outerSignal,decision.action==='append'?decision.tasks.map(t=>t.id):undefined);
      if (goalOf(ports.get()).phase === "waiting_user") return;
      outerSignal.throwIfAborted();
      await ports.change(run => { const current = goalOf(run); return { ...run, status: run.status === "canceled" ? "canceled" : "paused", authorization: undefined,
        goalSupervisor: { ...current, phase: "ready", updatedAt: Date.now() } }; });
    } catch (error) {
      await stop(ports, outerSignal.aborted ? "批次执行已停止；保留已提交回执，不自动重发" : `批次执行或增量落图停止：${message(error)}`, outerSignal.aborted && ports.get().status === "canceled", outerSignal.aborted ? "user" : "error"); return;
    }
  }
}
