import {agentPlanningReceiptHasPendingResult} from './planningPolicy';
import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import {agentAssetHandleTransactionPending,agentAssetLegacyRecoveryFinished} from './assetHandleRecovery';
import type { AgentGoalPreflightReconciliation, AgentGoalToolPreflightReconciliation, AgentGoalSupervisorReceipt, AgentGoalSupervisorState, AgentRuntimeRun, ModelCard } from '../types';
import { agentFingerprint } from './fingerprint';
import type { GoalRecoveryReceipt } from './goalRecovery';
import { agentGoalReadOutputHasExtraArgs, AGENT_GOAL_READ_OUTPUT_ARGS_ERROR, AGENT_GOAL_READ_OUTPUT_STOP } from './goalReadOutput';
import type {CapabilityDef} from '../capability/types';
import {getCapability} from '../capability/index';

export const AGENT_OLLAMA_HEADER_PREFLIGHT_ERROR = '本轮Ollama响应头等待时限无效';
export const AGENT_OLLAMA_HEADER_MAX = 600000;
export function clampAgentGoalOllamaHeaderTimeout(remaining: number): number {
  if (!Number.isFinite(remaining)) throw Error('原目标剩余时限无效，未提交请求');
  return Math.max(1, Math.min(AGENT_OLLAMA_HEADER_MAX, Math.floor(remaining)));
}
const same = (a: unknown, b: unknown) => agentFingerprint(a) === agentFingerprint(b);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const recordKeys = ['schemaVersion','id','source','outcome','runId','boardId','conversationId','baseRevision','receiptId','model','modelsSignature','receiptFingerprint','requestFingerprint','planningReceiptId','planningRequestFingerprint','limitsFingerprint','protocol','loopback','error','checkedAt','checkedElapsedMs','originalTimeoutMs','minimumRejectedHeaderTimeoutMs','maxHeaderTimeoutMs'];

/** 既有accepted原规划请求是预算锚点；不采用当前可任意扩大后的预算，也不从错误串猜原参数。 */
function acceptedBudget(run: AgentRuntimeRun, receipt: AgentGoalSupervisorReceipt, planningReceiptId?: string) {
  const plans = (run.planningReceipts ?? []).filter(p => p.status === 'accepted' && (!planningReceiptId || p.id === planningReceiptId));
  for (const plan of plans) {
    if (plan.runId !== run.id || plan.boardId !== run.boardId || plan.revision > run.revision || plan.protocol !== 'ollama' || plan.model !== receipt.model
      || !integer(plan.startedAt) || !integer(plan.finishedAt) || plan.finishedAt < plan.startedAt || plan.finishedAt > receipt.startedAt || plan.requestFingerprint !== agentFingerprint(plan.request)) continue;
    const messages = plan.request.messages.flatMap(m => {
      if (m.role !== 'user') return [];
      try { const value = JSON.parse(m.text); return value && typeof value === 'object' && value.goal === run.goal && value.mode === 'autonomous' && value.limits && typeof value.limits === 'object' ? [value] : []; } catch { return []; }
    });
    if (messages.length !== 1 || !same(messages[0].limits, run.limits)) continue;
    return plan;
  }
  throw Error('缺少与当前原预算完全一致且先于该回执的accepted规划原请求，不能证明未提交');
}
function receiptFor(run: AgentRuntimeRun, id: string) {
  const rows = run.goalSupervisor?.receipts.filter(r => r.id === id) ?? [], receipt = rows[0];
  if (rows.length !== 1 || receipt.status !== 'unknown' || receipt.error !== AGENT_OLLAMA_HEADER_PREFLIGHT_ERROR || receipt.responseText !== undefined
    || receipt.model !== run.goalSupervisor?.modelKey || !integer(receipt.startedAt) || !integer(receipt.finishedAt) || receipt.finishedAt < receipt.startedAt) throw Error('该原回执不是精确可核对的本机响应头参数预检拒绝');
  return receipt;
}
function validateProof(run: AgentRuntimeRun, proof: AgentGoalPreflightReconciliation): void {
  const g = run.goalSupervisor, receipt = receiptFor(run, proof.receiptId), plan = acceptedBudget(run, receipt, proof.planningReceiptId);
  if (!g || proof.schemaVersion !== 1 || !proof.id || proof.id.length > 128 || Object.keys(proof).some(k => !recordKeys.includes(k)) || proof.source !== 'local-ollama-header-preflight' || proof.outcome !== 'verified-not-submitted'
    || proof.runId !== run.id || proof.boardId !== run.boardId || !run.conversationId || proof.conversationId !== run.conversationId || !integer(proof.baseRevision) || proof.baseRevision < 1 || proof.baseRevision > run.revision || proof.baseRevision !== plan.revision || proof.model !== g.modelKey || proof.modelsSignature !== g.modelsSignature
    || proof.protocol !== 'ollama' || proof.loopback !== true || proof.error !== AGENT_OLLAMA_HEADER_PREFLIGHT_ERROR || proof.receiptFingerprint !== agentFingerprint(receipt) || proof.requestFingerprint !== agentFingerprint(receipt.request)
    || proof.planningReceiptId !== plan.id || proof.planningRequestFingerprint !== plan.requestFingerprint || proof.limitsFingerprint !== agentFingerprint(run.limits)
    || !integer(proof.checkedAt) || proof.checkedAt < receipt.finishedAt! || !integer(proof.checkedElapsedMs) || !integer(run.elapsedMs ?? 0) || proof.checkedElapsedMs > (run.elapsedMs ?? 0)
    || !integer(proof.originalTimeoutMs) || proof.originalTimeoutMs !== run.limits.timeoutMs || proof.originalTimeoutMs > 7200000 || proof.maxHeaderTimeoutMs !== AGENT_OLLAMA_HEADER_MAX
    || !integer(proof.minimumRejectedHeaderTimeoutMs) || proof.minimumRejectedHeaderTimeoutMs !== proof.originalTimeoutMs - proof.checkedElapsedMs || proof.minimumRejectedHeaderTimeoutMs <= AGENT_OLLAMA_HEADER_MAX) throw Error('本机预检追加证明的身份、原请求、预算锚点或超限数学条件无效');
}
export function validateAgentGoalPreflightReconciliations(run: AgentRuntimeRun): void {
  const rows = run.goalSupervisor?.preflightReconciliations;
  if (rows === undefined) return;
  if (!Array.isArray(rows) || rows.length > 16 || new Set(rows.map(r => r.id)).size !== rows.length || new Set(rows.map(r => r.receiptId)).size !== rows.length) throw Error('本机预检追加证明数量或身份无效');
  for (const proof of rows) validateProof(run, proof);
}
export function isAgentGoalReceiptProvenUnsubmitted(run: AgentRuntimeRun, receipt: AgentGoalSupervisorReceipt): boolean {
  const rows = run.goalSupervisor?.preflightReconciliations?.filter(p => p.receiptId === receipt.id) ?? [];
  if (rows.length !== 1 || receipt.status !== 'unknown') return false;
  try { validateProof(run, rows[0]); return true; } catch { return false; }
}
export function agentGoalReceiptHasPendingResult(run: AgentRuntimeRun, receipt: AgentGoalSupervisorReceipt): boolean {
  // 无回复的决定尚未采用；用户放弃不代表未提交，也不退还原调用预算。
  const abandoned = receipt.status === 'unknown' && !receipt.responseText && (receipt.abandoned === 'user-stop'
    || receipt.error === '已取消 Codex 请求；已提交的远程计算可能仍计入额度' && (
      run.goalSupervisor?.pauseReason === 'user' && run.events.some(e => e.type === 'goal-supervisor' && e.at > receipt.startedAt && e.message === '总控已取消；调用结果未知，不会重发')
      // 继续会清除pauseReason；只认真人继续时已核对、且原回执完全未变的追加确认。
      || run.goalSupervisor?.decisionAbandonments?.some(p => p.receiptId === receipt.id && p.receiptFingerprint === agentFingerprint(receipt))));
  if (abandoned) return false;
  return receipt.status === 'intent' || receipt.status === 'received' || receipt.status === 'unknown' && !isAgentGoalReceiptProvenUnsubmitted(run, receipt);
}
/** reconciled只完成原提交核对、尚无恢复提交意图；原记录不改写，checking/resuming仍视在途。 */
export function agentGoalRecoveryReceiptBlocksKnownResume(run: AgentRuntimeRun, receipt: GoalRecoveryReceipt): boolean {
  if (receipt.phase === 'finished') return false;
  return !(receipt.phase === 'reconciled' && receipt.schemaVersion === 1 && receipt.runId === run.id && receipt.boardId === run.boardId && receipt.revision === run.revision
    && typeof receipt.sourceSignature === 'string' && receipt.sourceSignature.length > 0 && receipt.sourceSignature.length <= 4000 && receipt.key === JSON.stringify(['goal-recovery', run.id, run.boardId, run.revision, receipt.sourceSignature])
    && integer(receipt.at) && receipt.at >= run.createdAt && receipt.result === undefined);
}
export function assertAgentGoalPreflightTransition(before: AgentGoalSupervisorState | undefined, after: AgentGoalSupervisorState | undefined): void {
  const a = before?.preflightReconciliations ?? [], b = after?.preflightReconciliations ?? [];
  if (!before && b.length || b.length < a.length || b.length > a.length + 1 || a.some((p, i) => !same(p, b[i]))) throw Error('本机预检证明只能有界追加，既有证明不能删除或改写');
}
/** 此入口只核对来源；不发模型请求、不减调用、不删除未知，也不自动继续。 */
export function assertAgentGoalOllamaPreflightSource(run: AgentRuntimeRun, receiptId: string, scope: { boardId: string | null; conversationId: string; modelsSignature: string; card: ModelCard }) {
  const g = run.goalSupervisor, receipt = receiptFor(run, receiptId);
  if (!g?.enabled || run.mode !== 'autonomous' || g.phase !== 'stopped' || !['unknown','error'].includes(g.pauseReason ?? '') || run.status === 'canceled' || !run.applied || run.applying || run.activeSince || ['planning','running'].includes(run.status)) throw Error('原目标不在可显式核对的已停止状态');
  if (scope.boardId !== run.boardId || !run.conversationId || scope.conversationId !== run.conversationId || scope.modelsSignature !== g.modelsSignature || `${scope.card.id}::${scope.card.model}` !== receipt.model || scope.card.protocol !== 'ollama') throw Error('原画布、对话、模型或协议已经变化');
  let url: URL; try { url = new URL(scope.card.baseUrl); } catch { throw Error('原Ollama服务地址无效'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !['localhost','127.0.0.1','[::1]'].includes(url.hostname.toLowerCase())) throw Error('仅原本机回环Ollama服务允许核对该本地预检');
  if (!integer(run.limits.timeoutMs) || !integer(run.elapsedMs ?? 0) || run.limits.timeoutMs - (run.elapsedMs ?? 0) <= AGENT_OLLAMA_HEADER_MAX) throw Error('当前剩余总时限不能证明当时响应头参数超限，不能盲解未知');
  const plan = acceptedBudget(run, receipt);
  if (plan.revision !== run.revision) throw Error('原accepted规划与当前scope已不同版，不能借旧预算盲解未知');
  if (g.receipts.some(r => r.id !== receiptId && agentGoalReceiptHasPendingResult(run, r)) || g.toolReceipts?.some(r => agentGoalToolReceiptHasPendingResult(run, r))
    || run.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(run, r)) || run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending)
    || run.goalLifecycle?.recoveryReceipts.some(r => agentGoalRecoveryReceiptBlocksKnownResume(run, r)) || run.tasks.some(t => t.status === 'running' || t.contentReviewPending || t.attempts.some(a => ['intent','submitted','unknown'].includes(a.status) || a.contentReviews?.some(r => ['intent','submitted','unknown'].includes(r.status)) || a.imageRequests?.some(r => !['done','failed'].includes(r.status))))) throw Error('还有其他未知或在途回执，不能借本机预检核对重新提交');
  return { receipt, plan };
}
export function createAgentGoalOllamaPreflightProof(run: AgentRuntimeRun, receiptId: string, scope: Parameters<typeof assertAgentGoalOllamaPreflightSource>[2], checkedAt: number): AgentGoalPreflightReconciliation {
  const { receipt, plan } = assertAgentGoalOllamaPreflightSource(run, receiptId, scope);
  const proof: AgentGoalPreflightReconciliation = { schemaVersion: 1, id: crypto.randomUUID(), source: 'local-ollama-header-preflight', outcome: 'verified-not-submitted', runId: run.id, boardId: run.boardId, conversationId: run.conversationId!, baseRevision: run.revision, receiptId, model: receipt.model, modelsSignature: run.goalSupervisor!.modelsSignature,
    receiptFingerprint: agentFingerprint(receipt), requestFingerprint: agentFingerprint(receipt.request), planningReceiptId: plan.id, planningRequestFingerprint: plan.requestFingerprint, limitsFingerprint: agentFingerprint(run.limits), protocol: 'ollama', loopback: true, error: AGENT_OLLAMA_HEADER_PREFLIGHT_ERROR,
    checkedAt, checkedElapsedMs: run.elapsedMs ?? 0, originalTimeoutMs: run.limits.timeoutMs, minimumRejectedHeaderTimeoutMs: run.limits.timeoutMs - (run.elapsedMs ?? 0), maxHeaderTimeoutMs: AGENT_OLLAMA_HEADER_MAX };
  validateProof(run, proof); return proof;
}

type ToolReceipt = NonNullable<AgentGoalSupervisorState['toolReceipts']>[number];
const toolProofKeys = ['schemaVersion','id','source','outcome','runId','boardId','conversationId','baseRevision','toolReceiptId','supervisorReceiptId','model','modelsSignature','goalFingerprint','toolReceiptFingerprint','acceptedReceiptFingerprint','responseFingerprint','requestFingerprint','argsFingerprint','decisionFingerprint','limitsFingerprint','round','maxRounds','stopEventId','stopEventFingerprint','error','stopReason','checkedAt','checkedElapsedMs','checkedPlanningCalls'];
const toolValidationStopPrefix='批次执行或增量落图停止：工具写入结果需核对：参数不合法：';
/** 历史锚点不依赖当前活动状态或当前轮数，后续合法继续不能抹掉原未派发事实。 */
function toolValidationAnchor(run:AgentRuntimeRun,toolReceiptId:string,supervisorReceiptId?:string,stopEventId?:string){
  const g=run.goalSupervisor,tools=g?.toolReceipts?.filter(r=>r.id===toolReceiptId)??[],tool=tools[0];
  if(!g||g.originalGoal!==run.goal||tools.length!==1||tool.status!=='unknown'||tool.result!==undefined||!integer(tool.at)||!integer(tool.round)||tool.round<1)throw Error('该工具不是无结果的原unknown回执');
  const receipts=g.receipts.filter(r=>r.round===tool.round&&(!supervisorReceiptId||r.id===supervisorReceiptId)),receipt=receipts[0];
  if(receipts.length!==1||receipt.status!=='accepted'||receipt.model!==g.modelKey||!integer(receipt.startedAt)||!integer(receipt.finishedAt)||receipt.finishedAt<receipt.startedAt||receipt.finishedAt>tool.at||typeof receipt.responseText!=='string')throw Error('缺少该轮唯一accepted原决定');
  let decision:Record<string,unknown>,context:Record<string,unknown>;
  try{decision=JSON.parse(receipt.responseText);context=JSON.parse(receipt.request.user);}catch{throw Error('原决定或目标上下文不可精确核对');}
  if(!decision||typeof decision!=='object'||Array.isArray(decision)||Object.keys(decision).some(k=>!['action','summary','tool','args'].includes(k))||decision.action!=='tool'||decision.tool!==tool.tool||typeof decision.summary!=='string'||!decision.summary.trim()||!same(decision.args,tool.args)||context?.originalGoal!==run.goal)throw Error('accepted原决定与工具参数或目标不符');
  const stop=stopEventId?run.events.find(e=>e.id===stopEventId):run.events.filter(e=>e.type==='goal-supervisor').slice(-1)[0];
  if(!stop||run.events.filter(e=>e.id===stop.id).length!==1||stop.type!=='goal-supervisor'||!integer(stop.at)||stop.at<tool.at||!stop.message.startsWith(toolValidationStopPrefix)||stop.message.length===toolValidationStopPrefix.length||g.receipts.some(r=>r.startedAt>receipt.startedAt&&r.startedAt<stop.at))throw Error('缺少原参数校验拒绝的精确停止锚点');
  const message=stop.message.slice(toolValidationStopPrefix.length),error=`参数不合法：${message}` as const;
  return{g,tool,receipt,stop,message,error,decisionFingerprint:JSON.stringify({action:'tool',tool:tool.tool,args:decision.args})};
}
function readOutputAnchor(run: AgentRuntimeRun, toolReceiptId: string, supervisorReceiptId?: string, stopEventId?: string) {
  const g = run.goalSupervisor, tools = g?.toolReceipts?.filter(r => r.id === toolReceiptId) ?? [], tool = tools[0];
  if (!g || g.originalGoal !== run.goal || tools.length !== 1 || tool.status !== 'unknown' || tool.tool !== 'goal.read_output' || tool.result !== undefined
    || !integer(tool.at) || !integer(tool.round) || tool.round < 1 || !agentGoalReadOutputHasExtraArgs(tool.args)) throw Error('该工具不是原reader额外参数同步拒绝的未知占位');
  const receipts = g.receipts.filter(r => r.round === tool.round && (!supervisorReceiptId || r.id === supervisorReceiptId)), receipt = receipts[0];
  if (receipts.length !== 1 || receipt.status !== 'accepted' || receipt.model !== g.modelKey || !integer(receipt.startedAt) || !integer(receipt.finishedAt) || receipt.finishedAt < receipt.startedAt || receipt.finishedAt > tool.at || typeof receipt.responseText !== 'string') throw Error('缺少该轮唯一已收到并采用的原模型决定');
  let decision: Record<string, unknown>, context: Record<string, unknown>;
  try { decision = JSON.parse(receipt.responseText); context = JSON.parse(receipt.request.user); } catch { throw Error('原accepted JSON或原目标上下文不可精确核对'); }
  if (!decision || typeof decision !== 'object' || Array.isArray(decision) || Object.keys(decision).some(k => !['action','summary','tool','args'].includes(k)) || decision.action !== 'tool' || decision.tool !== 'goal.read_output'
    || typeof decision.summary !== 'string' || !decision.summary.trim() || !same(decision.args, tool.args) || context?.originalGoal !== run.goal) throw Error('原accepted回包与工具原参数或目标不一致');
  const decisionFingerprint = JSON.stringify({ action: 'tool', tool: 'goal.read_output', args: decision.args });
  const stops = run.events.filter(e => (!stopEventId || e.id === stopEventId) && e.type === 'goal-supervisor' && e.message === AGENT_GOAL_READ_OUTPUT_STOP && integer(e.at) && e.at >= tool.at);
  if (stops.length !== 1 || g.receipts.some(r => r.startedAt > receipt.startedAt && r.startedAt < stops[0].at)) throw Error('缺少精确且属于原决定之后的同步参数错误停止事件');
  return { g, tool, receipt, stop: stops[0], decisionFingerprint };
}
function validateToolProof(run: AgentRuntimeRun, proof: AgentGoalToolPreflightReconciliation) {
  if(!['local-goal-read-output-arguments','capability-validate-preflight'].includes(proof.source))throw Error('工具未派发证明来源无效');
  const validation=proof.source==='capability-validate-preflight';
  const anchor=validation?toolValidationAnchor(run,proof.toolReceiptId,proof.supervisorReceiptId,proof.stopEventId):readOutputAnchor(run, proof.toolReceiptId, proof.supervisorReceiptId, proof.stopEventId);
  const {g,tool,receipt,stop,decisionFingerprint}=anchor;
  // 旧accepted规划原请求继续作为原预算锚点，不能借追加证明扩大当前预算。
  if(!validation)acceptedBudget(run, receipt);
  if(validation&&Object.keys(proof).length!==toolProofKeys.length)throw Error('工具未派发证明字段不完整');
  const expectedError=validation?(anchor as ReturnType<typeof toolValidationAnchor>).error:AGENT_GOAL_READ_OUTPUT_ARGS_ERROR;
  if (proof.schemaVersion !== 1 || typeof proof.id !== 'string' || !proof.id || proof.id.length > 128 || Object.keys(proof).some(k => !toolProofKeys.includes(k))
    || proof.outcome !== 'verified-not-dispatched' || proof.runId !== run.id || proof.boardId !== run.boardId || !run.conversationId || proof.conversationId !== run.conversationId
    || !integer(proof.baseRevision) || proof.baseRevision < 1 || proof.baseRevision > run.revision || proof.model !== g.modelKey || proof.modelsSignature !== g.modelsSignature || proof.goalFingerprint !== agentFingerprint(run.goal)
    || proof.supervisorReceiptId !== receipt.id || proof.stopEventId !== stop.id || proof.toolReceiptFingerprint !== agentFingerprint(tool) || proof.acceptedReceiptFingerprint !== agentFingerprint(receipt) || proof.responseFingerprint !== agentFingerprint(receipt.responseText) || proof.requestFingerprint !== agentFingerprint(receipt.request)
    || proof.argsFingerprint !== agentFingerprint(tool.args) || proof.decisionFingerprint !== decisionFingerprint || proof.limitsFingerprint !== agentFingerprint(run.limits) || proof.round !== tool.round || proof.round > g.round || proof.maxRounds !== g.maxRounds
    || proof.stopEventFingerprint !== agentFingerprint(stop) || proof.error !== expectedError || proof.stopReason !== stop.message || !integer(proof.checkedAt) || proof.checkedAt < stop.at
    || !integer(run.elapsedMs ?? 0) || !integer(run.planningCalls ?? 0) || !integer(proof.checkedElapsedMs) || proof.checkedElapsedMs > (run.elapsedMs ?? 0) || !integer(proof.checkedPlanningCalls) || proof.checkedPlanningCalls > (run.planningCalls ?? 0)) throw Error('原reader未派发证明的身份、原回包、参数、预算或停止锚点无效');
}
/** 只接受当前目录中明确声明纯校验的写能力；重验副本，不修改原args。 */
export function assertAgentGoalToolValidationPreflightSource(run:AgentRuntimeRun,toolReceiptId:string,scope:{boardId:string|null;conversationId:string;modelsSignature:string;card:ModelCard;capability:CapabilityDef}){
  validateAgentGoalToolPreflightReconciliations(run);
  const anchor=toolValidationAnchor(run,toolReceiptId),{g,tool,receipt,stop,decisionFingerprint}=anchor,def=scope.capability;
  if(!g.enabled||run.mode!=='autonomous'||g.phase!=='stopped'||!['error','unknown'].includes(g.pauseReason??'')||g.stopReason!==stop.message||run.status==='canceled'||!run.applied||run.applying||run.activeSince||['running','planning'].includes(run.status))throw Error('原目标不在可显式核对的参数拒绝停止态');
  if(scope.boardId!==run.boardId||!run.conversationId||scope.conversationId!==run.conversationId||scope.modelsSignature!==g.modelsSignature||`${scope.card.id}::${scope.card.model}`!==g.modelKey||g.round!==tool.round||g.toolReceipts?.[g.toolReceipts.length-1]?.id!==tool.id||g.receipts[g.receipts.length-1]?.id!==receipt.id||g.lastDecisionFingerprint!==decisionFingerprint||run.events.filter(e=>e.type==='goal-supervisor').slice(-1)[0]?.id!==stop.id)throw Error('原画布、对话、冻结模型、最后决定或停止事件变化');
  if(!def||def.id!==tool.tool||def.risk!=='write'||def.agentCallable===false||def.validationIsPure!==true)throw Error('当前写能力未声明纯参数校验，不能证明原未派发');
  if(g.receipts.some(r=>agentGoalReceiptHasPendingResult(run,r))||g.toolReceipts?.some(r=>r.id!==toolReceiptId&&agentGoalToolReceiptHasPendingResult(run,r))||run.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(run, r))||run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending)||run.goalLifecycle?.recoveryReceipts.some(r=>agentGoalRecoveryReceiptBlocksKnownResume(run,r))||run.tasks.some(t=>t.status==='running'||t.contentReviewPending||t.attempts.some(a=>['intent','submitted','unknown'].includes(a.status)||a.contentReviews?.some(r=>['intent','submitted','unknown'].includes(r.status))||a.imageRequests?.some(r=>!['done','failed'].includes(r.status)))))throw Error('还有其他未知或在途，不能借参数校验拒绝继续');
  let rejected=false;try{def.validate(structuredClone(tool.args));}catch(e){rejected=e instanceof Error&&e.message===anchor.message;}
  if(!rejected)throw Error('当前validate未精确复现原参数拒绝，不能证明未派发');
  return anchor;
}
export function createAgentGoalToolValidationPreflightProof(run:AgentRuntimeRun,toolReceiptId:string,scope:Parameters<typeof assertAgentGoalToolValidationPreflightSource>[2],checkedAt:number):AgentGoalToolPreflightReconciliation{
  const {g,tool,receipt,stop,error,decisionFingerprint}=assertAgentGoalToolValidationPreflightSource(run,toolReceiptId,scope);
  const proof:AgentGoalToolPreflightReconciliation={schemaVersion:1,id:crypto.randomUUID(),source:'capability-validate-preflight',outcome:'verified-not-dispatched',runId:run.id,boardId:run.boardId,conversationId:run.conversationId!,baseRevision:run.revision,toolReceiptId,supervisorReceiptId:receipt.id,model:g.modelKey,modelsSignature:g.modelsSignature,goalFingerprint:agentFingerprint(run.goal),toolReceiptFingerprint:agentFingerprint(tool),acceptedReceiptFingerprint:agentFingerprint(receipt),responseFingerprint:agentFingerprint(receipt.responseText),requestFingerprint:agentFingerprint(receipt.request),argsFingerprint:agentFingerprint(tool.args),decisionFingerprint,limitsFingerprint:agentFingerprint(run.limits),round:tool.round,maxRounds:g.maxRounds,stopEventId:stop.id,stopEventFingerprint:agentFingerprint(stop),error,stopReason:`批次执行或增量落图停止：工具写入结果需核对：${error}`,checkedAt,checkedElapsedMs:run.elapsedMs??0,checkedPlanningCalls:run.planningCalls??0};
  validateToolProof(run,proof);return proof;
}
export function validateAgentGoalToolPreflightReconciliations(run: AgentRuntimeRun): void {
  const rows = run.goalSupervisor?.toolPreflightReconciliations; if (rows === undefined) return;
  if (!Array.isArray(rows) || rows.length > 16 || new Set(rows.map(p => p.id)).size !== rows.length || new Set(rows.map(p => p.toolReceiptId)).size !== rows.length) throw Error('reader未派发证明数量或身份无效');
  for (const proof of rows) validateToolProof(run, proof);
}
export function isAgentGoalToolReceiptProvenNotDispatched(run: AgentRuntimeRun, receipt: ToolReceipt): boolean {
  const proofs = run.goalSupervisor?.toolPreflightReconciliations;
  if (!Array.isArray(proofs) || receipt.status !== 'unknown') return false;
  try {
    validateAgentGoalToolPreflightReconciliations(run);
    const rows = proofs.filter(p => p.toolReceiptId === receipt.id);
    return rows.length === 1 && rows[0].toolReceiptFingerprint === agentFingerprint(receipt);
  } catch { return false; }
}
export function agentGoalToolReceiptHasPendingResult(run: AgentRuntimeRun, receipt: ToolReceipt): boolean {
  if (agentAssetHandleTransactionPending(run,receipt) || receipt.status === 'intent') return true;
  if (receipt.status !== 'unknown' || isAgentGoalToolReceiptProvenNotDispatched(run, receipt) || agentAssetLegacyRecoveryFinished(run,receipt)) return false;
  // 无结果的只读中断不代表提交待决；保留原回执，reader专用预检仍须显式核对。
  return receipt.result !== undefined || receipt.tool === 'goal.read_output' || receipt.tool !== 'goal.read_capability' && getCapability(receipt.tool)?.risk !== 'read';
}
export function assertAgentGoalToolPreflightTransition(before: AgentGoalSupervisorState | undefined, after: AgentGoalSupervisorState | undefined): void {
  const a = before?.toolPreflightReconciliations ?? [], b = after?.toolPreflightReconciliations ?? [];
  if (!before && b.length || b.length < a.length || b.length > a.length + 1 || a.some((p, i) => !same(p, b[i]))) throw Error('reader未派发证明只允许有界追加，原证明不可删除改写');
}
/** 只核对既有明确的同步参数错误；不把只读工具的任意未知视为安全。 */
export function assertAgentGoalReadOutputPreflightSource(run: AgentRuntimeRun, toolReceiptId: string, scope: { boardId: string | null; conversationId: string; modelsSignature: string; card: ModelCard }) {
  const anchor = readOutputAnchor(run, toolReceiptId), { g, tool, receipt, stop, decisionFingerprint } = anchor;
  if (!g.enabled || run.mode !== 'autonomous' || g.phase !== 'stopped' || !['unknown','error'].includes(g.pauseReason ?? '') || g.stopReason !== AGENT_GOAL_READ_OUTPUT_STOP || run.status === 'canceled' || !run.applied || run.applying || run.activeSince || ['running','planning'].includes(run.status)) throw Error('原目标不是可显式核对的本地参数错误停止');
  if (scope.boardId !== run.boardId || !run.conversationId || scope.conversationId !== run.conversationId || scope.modelsSignature !== g.modelsSignature || `${scope.card.id}::${scope.card.model}` !== g.modelKey || scope.card.protocol !== 'ollama'
    || g.round !== tool.round || g.receipts[g.receipts.length - 1]?.id !== receipt.id || g.toolReceipts?.[g.toolReceipts.length - 1]?.id !== tool.id || g.lastDecisionFingerprint !== decisionFingerprint
    || run.events.filter(e => e.type === 'goal-supervisor').slice(-1)[0]?.id !== stop.id) throw Error('原scope、最后采用决定或本地拒绝停止锚点已经变化');
  if (g.receipts.some(r => agentGoalReceiptHasPendingResult(run, r)) || g.toolReceipts?.some(r => r.id !== toolReceiptId && agentGoalToolReceiptHasPendingResult(run, r))
    || run.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(run, r)) || run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending) || run.goalLifecycle?.recoveryReceipts.some(r => agentGoalRecoveryReceiptBlocksKnownResume(run, r))
    || run.tasks.some(t => t.status === 'running' || t.contentReviewPending || t.attempts.some(a => ['intent','submitted','unknown'].includes(a.status) || a.contentReviews?.some(r => ['intent','submitted','unknown'].includes(r.status)) || a.imageRequests?.some(r => !['done','failed'].includes(r.status))))) throw Error('仍有其他未知或在途，不能借reader本地拒绝核对继续');
  return anchor;
}
export function createAgentGoalReadOutputPreflightProof(run: AgentRuntimeRun, toolReceiptId: string, scope: Parameters<typeof assertAgentGoalReadOutputPreflightSource>[2], checkedAt: number): AgentGoalToolPreflightReconciliation {
  const { g, tool, receipt, stop, decisionFingerprint } = assertAgentGoalReadOutputPreflightSource(run, toolReceiptId, scope);
  const proof: AgentGoalToolPreflightReconciliation = { schemaVersion: 1, id: crypto.randomUUID(), source: 'local-goal-read-output-arguments', outcome: 'verified-not-dispatched', runId: run.id, boardId: run.boardId, conversationId: run.conversationId!, baseRevision: run.revision,
    toolReceiptId, supervisorReceiptId: receipt.id, model: g.modelKey, modelsSignature: g.modelsSignature, goalFingerprint: agentFingerprint(run.goal), toolReceiptFingerprint: agentFingerprint(tool), acceptedReceiptFingerprint: agentFingerprint(receipt), responseFingerprint: agentFingerprint(receipt.responseText), requestFingerprint: agentFingerprint(receipt.request), argsFingerprint: agentFingerprint(tool.args), decisionFingerprint, limitsFingerprint: agentFingerprint(run.limits),
    round: tool.round, maxRounds: g.maxRounds, stopEventId: stop.id, stopEventFingerprint: agentFingerprint(stop), error: AGENT_GOAL_READ_OUTPUT_ARGS_ERROR, stopReason: AGENT_GOAL_READ_OUTPUT_STOP, checkedAt, checkedElapsedMs: run.elapsedMs ?? 0, checkedPlanningCalls: run.planningCalls ?? 0 };
  validateToolProof(run, proof); return proof;
}
