import { validateAgentDerivedRecords, captureAgentDerivedHistory, assertAgentDerivedHistory } from "./derivedQuality";
import {validateAgentLocalExecutionScope,assertAgentLocalExecutionTransition} from './localExecutionScope';
import {validateAgentGoalContinuationWindow,assertAgentGoalContinuationTransition} from './goalContinuationWindow';
import {validateAgentAssetHandleTransactions,assertAgentAssetHandleTransition} from './assetHandleRecovery';
import { validateKnownInvalidContentReviewProofs, assertKnownInvalidContentReviewTransition } from './knownInvalidContentReview';
import { validateAgentTaskDispositions, assertAgentTaskDispositionTransition } from './taskDisposition';
import {validateAgentAudioReviewReceipts,captureAgentAudioReviewHistory,assertAgentAudioReviewHistory} from './audioReviewEvidence';
import {validateAgentOutputRecoveryReceipts,captureAgentOutputRecoveryHistory,assertAgentOutputRecoveryHistory} from './outputRecoveryReceipts';
import {validateAgentInputConfigurations,assertAgentInputConfigurationTransition,agentComfyConfiguration} from './inputConfiguration';
import { validateAgentPaidRegionRequests, captureAgentPaidRegionHistory, assertAgentPaidRegionHistory } from "./paidRegionLedger";
import { validateAgentImageRequests, captureAgentImageRequestHistory, assertAgentImageRequestHistory } from "./imageRequestLedger";
import {validateAgentCodexReceipts,assertAgentCodexReceiptTransition} from './codexReceipt';
import {validateAgentOutputConsumerRecords,assertAgentOutputConsumerTransition} from './outputConsumerReceipts';
import { validateAgentModelAdmissionPolicy } from "./modelAdmission";
import { AGENT_MAX_COST, validateAgentCallLimitRecords, assertAgentCallLimitTransition } from './callLimits';
import { validateAgentTextRoutingRecords } from "./modelRouting";
import {assertAgentInputBindingHistory,assertAgentInputBindingEdges,assertAgentInputBindingMetadata,agentInputBatchOriginalTask,assertAgentInputBatchSingleEdges} from "./inputBindingTopology";
import { validateAgentInputRebindRecord, agentCommittedInputBindings, validateAgentInputBatchRecord, agentInputBatchCore, agentCommittedBatchMembers, validateAgentInputReferenceHistory } from "./inputRebind";
import { isAgentVerifiedPublishedReconciliationTransition, validateAgentAssetReplacementRecord, agentCommittedAssetReplacements, agentAssetReplacementSuperseded } from "./assetReplacement";
import {validateAgentPlanningReceipts,assertAgentPlanningReceiptTransition} from './planningReceipts';
import {validateAgentStaticTextRun,assertAgentStaticTextTransition} from './staticTextAdoption';
import {validateAgentSeedRun,assertAgentSeedTransition} from './seedUpdate';
import {validateAgentVideoDurationRun,assertAgentVideoDurationTransition} from './videoDurationUpdate';
import {validateAgentImageSizeRun,assertAgentImageSizeTransition} from './imageSizeUpdate';
import {validateAgentComfyParameterRun,assertAgentComfyParameterTransition} from './comfyParameter';
import {validateAgentGroupInputRun,assertAgentGroupInputTransition} from './groupInputAdoption';
import {validateAgentProjectCheckpointReceipt} from './projectCheckpoint';
import { create } from "zustand";
import { publishAgentRunUpdates } from "./agentRunUpdates";
import type { AgentRuntimeRun, AgentRuntimeTask, AgentTaskDraft } from "../types";
import { loadJSONChecked, saveJSON } from "../persist";
import { recoverAgentRuns, validateAgentPlan, affectedAgentTasks, type AgentPlanValidationOptions } from "./plan";
import { assertAgentBibleTextAccepted, assertAgentBibleReviewSource, agentContentPolicy, agentEffectiveGoal, agentProfessionalReferences, agentRequiredTextReferences, agentTextLengthRequirement } from "./content";
import { agentTextGenerationSchema, agentTextRepairSchema, renderAgentTextCandidate } from "../canvasTask/textContract";
import { parseJsonLoose } from "../utils";
import { validateAgentSkillContract } from "./skillContracts";
import { validateAgentDesignBindingRecords } from "./designRecords";
import { validateOriginalPosterContract, validateOriginalPosterSpec } from "../poster/originalPosterSchema";
import { agentFingerprint } from "./models";
import { agentTextSourceFromLedger, agentTextPatchRepairDisposition, assertAgentTextRepairRequestSource } from "./textRepairSources";
import { validateAgentGoalRun, assertAgentGoalTransition } from "./goalPlan";
import { validateAgentGoalLifecycle, assertAgentGoalLifecycleTransition, recoverAgentGoalLifecycleRecords } from "./goalLifecycleRecords";
import { createAgentColdStorage } from "./coldStorage";
import { configureAgentLedgerHost, readAgentLedgerBoards, settleAgentLedgerBoard, useAgentRunArchives } from "./boardLedger";

const isolateKnownReviewRun = (run: AgentRuntimeRun) => run.localExecutionScope!==undefined || run.goalSupervisor?.enabled || run.taskDispositions !== undefined || run.knownInvalidContentReviews !== undefined || run.tasks.some(t => t.attempts.some(a => a.contentReviews?.some(v => v.status === 'unknown')));
const FILE = "agent-runtime.json";
export const useAgentRuns = create<{ runs: AgentRuntimeRun[]; loaded: boolean; error?: string }>(() => ({ runs: [], loaded: false }));
useAgentRuns.subscribe(state => publishAgentRunUpdates(state.runs));
let init: Promise<void> | undefined;
let chain: Promise<unknown> = Promise.resolve();
// 单目标入口只向回调交付该目标的隔离副本，其他目标继续沿用原对象。
const singleRunUpdates = new WeakMap<(runs: AgentRuntimeRun[]) => AgentRuntimeRun[], string>();
const coldStorage = createAgentColdStorage({
  load: file => loadJSONChecked(file, "v1", { fresh: true, release: true }),
  save: (file, value) => saveJSON(file, "v1", value, { throwOnError: true, release: true }),
  log: message => console.info(message),
  validate: runs => validateAgentRunRecords(runs),
});
const publishArchiveCounts = () => useAgentRunArchives.setState({ counts: coldStorage.counts(), runBoards: coldStorage.runBoards() });
/** 开发诊断可查看已删除画布的记录总数，不额外加载任务正文。 */
export const getAgentArchiveDiagnostics = () => coldStorage.diagnostics();
const statuses = new Set(["planning", "waiting_approval", "ready", "running", "paused", "succeeded", "failed", "canceled", "needs_review"]);
const taskStatuses = new Set(["pending", "waiting_approval", "ready", "running", "succeeded", "failed", "canceled", "blocked", "needs_review"]);
// 原生serde_json落盘会重排对象键；比较结构值，不能把键顺序当成约束版本。
const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, value]) => [k, ordered(value)])) : v;
/** 补答不改写历史请求；只从已持久真实问答的逐条前缀重建旧Bible的原合同。 */
function goalRequestPolicyRun(run: AgentRuntimeRun, source: unknown): AgentRuntimeRun {
  if (source === run.contentPolicy?.source || !run.goalSupervisor?.answerHistory?.length) return run;
  const answered = run.questions.filter(q => q.answer), firstGoalAnswer = Math.max(0, answered.length - run.goalSupervisor.answerHistory.filter(q => q.requirementChange !== false).length);
  for (let count = firstGoalAnswer; count < answered.length; count++) {
    const questions = answered.slice(0, count), original = agentEffectiveGoal({ ...run, questions });
    if (source === original) return { ...run, questions, contentPolicy: agentContentPolicy(original) };
  }
  throw Error("历史正文请求的原约束不是已确认问答的真实前缀，不能借补答替换来源");
}
/** 运行账本的显式Comfy映射只投影给规划校验；原task/JSON及模型规划白名单均不变。 */
function agentRuntimePlanData(run: AgentRuntimeRun, task: AgentRuntimeTask): AgentRuntimeTask['data'] {
  if (task.kind !== 'comfy') return task.data;
  let single = run.inputRebind;
  while (single && single.taskId !== task.id) single = single.previous;
  let batch = run.inputRebindBatch, member = batch?.members.find(m => m.runId === run.id && m.taskId === task.id);
  while (batch && !member) { batch = batch.previous; member = batch?.members.find(m => m.runId === run.id && m.taskId === task.id); }
  const singleEnd = single ? single.baseRevision + (['committed', 'conflict'].includes(single.phase) ? 1 : 0) : -1;
  const batchEnd = batch && member ? member.baseRevision + (batch.phase === 'committed' || batch.phase === 'conflict' && batch.publishedAt !== undefined ? 1 : 0) : -1;
  const useBatch = !!batch && !!member && (!single || batchEnd > singleEnd || batchEnd === singleEnd && member.baseRevision > single.baseRevision);
  const record = useBatch ? batch : single, binding = useBatch ? member : single;
  if (!record || !binding || binding.referenceScope?.kind !== 'comfy-mapped') return task.data;
  const scope = binding.referenceScope, after = useBatch ? record.phase === 'committed' || record.phase === 'conflict' && 'publishedAt' in record && record.publishedAt !== undefined : ['committed', 'conflict'].includes(record.phase);
  // 入口已先验证全体原batch及来源父链；仅明确新版集合可投影运行字段。
  if (useBatch && batch!.mappedInputVersion !== 1) throw Error('Comfy集合运行映射缺原显式版本校验');
  if (!run.applied || binding.taskId !== task.id || binding.targetNodeId !== task.nodeId || binding.consumerKind !== undefined
    || (useBatch ? member!.runId !== run.id || member!.boardId !== run.boardId || batch!.boardId !== run.boardId : single!.runId !== run.id || single!.boardId !== run.boardId)
    || binding.baseRevision > run.revision || after && run.revision < binding.baseRevision + 1
    || ['prepared', 'edges_applied', 'board_saved'].includes(record.phase) && run.revision !== binding.baseRevision
    || JSON.stringify(ordered(task.data.imageSlotMap)) !== JSON.stringify(ordered(after ? scope.afterTaskMap : scope.beforeTaskMap))) throw Error('Comfy运行映射与原最新事务的任务/节点/版本或阶段快照不一致');
  const { imageSlotMap: _runtimeMap, ...data } = task.data;
  return data;
}
function agentRuntimePlanTask(run: AgentRuntimeRun, task: AgentRuntimeTask): AgentTaskDraft {
  const { id, goal, kind, dependsOn, inputs, agent, skills, priority } = task;
  return { id, goal, kind, data: agentRuntimePlanData(run, task), dependsOn, inputs, agent, skills, priority };
}
function validateAgentRuntimePlan(run: AgentRuntimeRun, options: AgentPlanValidationOptions): void {
  if (!run.tasks.length) return;
  validateAgentPlan({ summary: run.summary, assumptions: run.assumptions, questions: (run.goalSupervisor ? run.questions.filter(q => !q.answer) : run.questions).map(({ id, text, options }) => ({ id, text, options })), tasks: run.tasks.map(t => agentRuntimePlanTask(run, t)) }, Object.keys(run.contextSignatures ?? {}), options);
}
const agentRuntimeCompletionSignature = (run: AgentRuntimeRun) => run.goalSupervisor?.phase === 'completed' ? agentFingerprint({ status: run.status, revision: run.revision, tasks: run.tasks, coverage: run.goalSupervisor.coverage, receipts: run.goalSupervisor.receipts.filter(r => r.status === 'accepted') }) : undefined;
export function validateAgentRunRecords(value: unknown): asserts value is AgentRuntimeRun[] {
  validateAgentRunRecordsInternal(value);
}
/** 仅内部单目标写入可复用未变对象的逐目标校验；集合来源、请求与节点归属仍完整检查。 */
function validateAgentRunRecordsInternal(value: unknown, unchanged?: ReadonlySet<AgentRuntimeRun>): asserts value is AgentRuntimeRun[] {
  if (!Array.isArray(value) || value.length > 200) throw Error("自主任务记录格式或数量异常，已停止写入");
  // 先界定全部参与者父链；后续单目标衔接及peer查找都不能先遍历未验证历史。
  for (const r of value as AgentRuntimeRun[]) {validateAgentInputConfigurations(r);if (r?.inputRebindBatch) validateAgentInputBatchRecord(r.inputRebindBatch);if(r?.inputRebind)validateAgentInputRebindRecord(r.inputRebind);if(r?.assetReplacement)validateAgentAssetReplacementRecord(r.assetReplacement);}
  validateAgentOutputConsumerRecords(value as AgentRuntimeRun[]);
  validateAgentInputReferenceHistory(value as AgentRuntimeRun[]);
  validateAgentCodexReceipts(value as AgentRuntimeRun[]);
  validateAgentOutputRecoveryReceipts(value as AgentRuntimeRun[]);
  validateAgentAudioReviewReceipts(value as AgentRuntimeRun[]);
  const ids = new Set<string>(), nodeOwners = new Set<string>();
  for (const r of value as AgentRuntimeRun[]) {
    if (!r || r.schemaVersion !== 1 || !r.id || ids.has(r.id) || !r.boardId || !statuses.has(r.status) || !["autonomous", "confirm", "manual"].includes(r.mode) || !Number.isInteger(r.revision) || r.revision < 1 || !Array.isArray(r.events) || r.events.length > 500 || !Array.isArray(r.tasks)) throw Error("自主任务版本或状态异常，保留原文件并停止写入");
    ids.add(r.id);
    // 批量输入和正文选模含跨目标来源；这些目标不能只按自身引用复用结论。
    if (unchanged?.has(r) && !r.inputRebindBatch && !r.tasks.some(t => t.modelSelection)) {
      for (const task of r.tasks) {
        const owner = `${r.boardId}:${task.nodeId}`;
        if (nodeOwners.has(owner)) throw Error("多个自主任务不能认领同一画布节点");
        nodeOwners.add(owner);
      }
      continue;
    }
    validateAgentCallLimitRecords(r);
    validateKnownInvalidContentReviewProofs(r);
    validateAgentTaskDispositions(r);
    validateAgentGoalContinuationWindow(r);
    validateAgentAssetHandleTransactions(r);
    validateAgentGoalRun(r, 'historical');validateAgentLocalExecutionScope(r);
    validateAgentGoalLifecycle(r);
    for (const value of [r.conversationId, r.sourceMessageId]) if (value !== undefined && (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value))) throw Error("自主任务的原对话关联无效，保留记录并停止写入");
    validateAgentStaticTextRun(r);
    validateAgentSeedRun(r);validateAgentImageSizeRun(r);validateAgentVideoDurationRun(r);validateAgentComfyParameterRun(r);
    validateAgentGroupInputRun(r);
    if(r.projectCheckpoint){validateAgentProjectCheckpointReceipt(r.projectCheckpoint);if(r.projectCheckpoint.runId!==r.id||r.projectCheckpoint.boardId!==r.boardId||r.projectCheckpoint.revision>r.revision)throw Error('项目检查点不属于原run/画布/有效旧版本');}
    validateAgentPlanningReceipts(r,agentFingerprint);
    if (r.modelAdmission !== undefined) validateAgentModelAdmissionPolicy(r.modelAdmission);
    if (r.contentPolicy && JSON.stringify(ordered(r.contentPolicy)) !== JSON.stringify(ordered((()=>{const expected=agentContentPolicy(agentEffectiveGoal(r));if(r.contentPolicy!.audioTrack===undefined){const{audioTrack:_new,...legacy}=expected;return legacy;}return expected;})()))) throw Error("内容硬约束与原始目标/已答要求不一致，拒绝解除约束或采用旧快照");
    const l = r.limits;
    if (!l || !Number.isInteger(l.maxCalls) || l.maxCalls < 1 || l.maxCalls > 100 || !Number.isFinite(l.maxCost) || l.maxCost < 0 || l.maxCost > AGENT_MAX_COST || !Number.isInteger(l.maxRetries) || l.maxRetries < 0 || l.maxRetries > 3 || !Number.isInteger(l.maxParallel) || l.maxParallel < 1 || l.maxParallel > 4 || !Number.isInteger(l.perModelParallel) || l.perModelParallel < 1 || l.perModelParallel > 2 || !Number.isFinite(l.timeoutMs) || l.timeoutMs < 1 || l.timeoutMs > 7_200_000 || typeof l.allowUnknownCost !== "boolean") throw Error("任务预算或运行限制无效");
    validateAgentRuntimePlan(r, { mode: 'historical' });
    if (r.inputRebind) {
      const i = r.inputRebind; validateAgentInputRebindRecord(i);assertAgentInputBindingHistory(r);
      if(i.comfyReferenceTransition){const task=r.tasks.find(t=>t.id===i.taskId),expected=['committed','conflict'].includes(i.phase)?i.comfyReferenceTransition.afterConfig:i.comfyReferenceTransition.beforeTaskConfig;if(!task||agentFingerprint(agentComfyConfiguration(task.data))!==agentFingerprint(expected))throw Error('首尾图转换当前task配置与原阶段凭证不符');}
      const history=[];for(let p:typeof i|undefined=i;p;p=p.previous)history.push(p);
      const adoptedContext=new Map<string,string>();
      // 按全run历史顺序核账本来源；后续明确采用同节点的新语义可覆盖旧值，不读superseded现场文件。
      for(const p of history.reverse()){
        if(p.afterBatchId){
          let batch=r.inputRebindBatch;while(batch&&batch.id!==p.afterBatchId)batch=batch.previous;
          const member=batch?.members.find(m=>m.runId===r.id&&m.taskId===p.taskId),edges=(list:typeof p.beforeEdges)=>list.map(e=>[e.id,e.source,e.target,e.sourceHandle??'out',e.targetHandle??'in']);
          if(!batch||batch.phase!=='committed'||!member||member.baseRevision+1>p.baseRevision||JSON.stringify(ordered(p.beforeInputs))!==JSON.stringify(ordered(member.afterInputs))||JSON.stringify(ordered({dependsOn:p.dependsOn,groupInputs:p.groupInputs}))===JSON.stringify(ordered({dependsOn:member.dependsOn,groupInputs:member.groupInputs}))&&JSON.stringify(edges(p.beforeEdges))!==JSON.stringify(edges(member.afterEdges)))throw Error('单目标输入不能伪造或跳过原集合衔接');
          assertAgentInputBatchSingleEdges(r,member,p);
        }
        const target=r.tasks.find(t=>t.id===p.taskId);
        if(p.baseRevision>r.revision||!target||target.kind!==(p.consumerKind??'comfy')||target.nodeId!==p.targetNodeId||p.dependsOn.some(id=>!r.tasks.some(t=>t.id===id))||p.affected.some(id=>!r.tasks.some(t=>t.id===id))||p.beforeInputs.some(id=>typeof r.contextSignatures?.[id]!=='string'||!r.contextSignatures[id]))throw Error('输入历史任务/节点/依赖边或context来源不属于本run');
        const old=adoptedContext.get(p.oldSource.nodeId);if(old!==undefined&&old!==p.oldSource.semantic)throw Error('输入历史原来源与之前采用的context语义未衔接');
        adoptedContext.set(p.oldSource.nodeId,p.oldSource.semantic);
        if(p.phase==='committed'||p.phase==='conflict')adoptedContext.set(p.newSource.nodeId,p.newSource.semantic);
      }
      for(const [id,semantic]of adoptedContext)if(r.contextSignatures?.[id]!==semantic)throw Error('输入历史来源与账本保留的context签名不一致');
      const activeInputs=agentCommittedInputBindings(i),boundTasks=new Set(activeInputs.map(p=>p.taskId));
      for(let p:typeof i|undefined=i;p;p=p.previous)if(p.phase==='abandoned'&&!boundTasks.has(p.taskId)){activeInputs.push(p);boundTasks.add(p.taskId);}
      for(const active of activeInputs){
        if(agentCommittedBatchMembers(r).some(({member})=>member.taskId===active.taskId&&member.baseRevision+1>active.baseRevision+(active.phase==='committed'?1:0)))continue;
        const target=r.tasks.find(t=>t.id===active.taskId),same=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
        if(active.downstreamScope&&!same(affectedAgentTasks(r.tasks,active.taskId),active.affected))throw Error('中间输入原闭包与当前DAG不一致，不重解释旧scope');
        if(!target||!same(target.inputs,active.phase==='abandoned'?active.beforeInputs:active.afterInputs)||r.contextSignatures?.[active.oldSource.nodeId]!==active.oldSource.semantic||active.phase==='committed'&&r.contextSignatures?.[active.newSource.nodeId]!==active.newSource.semantic||r.revision<active.baseRevision+(active.phase==='committed'?1:0))throw Error('仍有效的历史输入绑定与当前task/来源不一致');
      }
      const task = r.tasks.find(t => t.id === i.taskId), stable = (v: unknown) => JSON.stringify(ordered(v));
      if (!agentCommittedBatchMembers(r).some(({member})=>member.taskId===i.taskId&&member.baseRevision+1>i.baseRevision+(['committed','conflict'].includes(i.phase)?1:0)) && (i.runId !== r.id || i.boardId !== r.boardId || !r.applied || !task || task.kind !== (i.consumerKind??'comfy') || task.nodeId !== i.targetNodeId 
        || stable(task.inputs) !== stable(i.phase === "committed" || i.phase === "conflict" ? i.afterInputs : i.beforeInputs)
        || r.contextSignatures?.[i.oldSource.nodeId] !== i.oldSource.semantic
        || (i.phase === "committed" || i.phase === "conflict") && r.contextSignatures?.[i.newSource.nodeId] !== i.newSource.semantic
        || r.revision < i.baseRevision + (i.phase === "committed" || i.phase === "conflict" ? 1 : 0)
        || ["prepared", "edges_applied", "board_saved"].includes(i.phase) && r.revision !== i.baseRevision)) throw Error("输入重绑记录与原run/任务/版本不一致");
    }
    if(r.inputRebindBatch){
      const batch=r.inputRebindBatch;
      if(batch.ownerRunId!==r.id||batch.boardId!==r.boardId||!r.applied)throw Error('批量输入事务不属于原run/画布');
      for(const id of batch.runIds){
        const peer=(value as AgentRuntimeRun[]).find(p=>p.id===id);let found=peer?.inputRebindBatch;while(found&&found.id!==batch.id)found=found.previous;
        if(!found||JSON.stringify(ordered(agentInputBatchCore(found)))!==JSON.stringify(ordered(agentInputBatchCore(batch)))||!['committed','abandoned','conflict'].includes(batch.phase)&&peer?.inputRebindBatch?.id!==batch.id)throw Error('批量输入事务参与者/阶段未作为同一集合保存');
      }
      const before=batch.beforeRuns.find(b=>b.id===r.id)!;
      if(!['committed','abandoned'].includes(batch.phase)&&!batch.publishedAt){
        const protectedRun=(run:AgentRuntimeRun)=>{const {inputRebindBatch:_batch,status:_status,authorization:_a,updatedAt:_u,activeSince:_active,...rest}=run;return{...rest,elapsedMs:run.elapsedMs??0,tasks:run.tasks.map(t=>({...t,status:t.status==='ready'?'pending':t.status}))};};
        if(r.status!=='paused'||JSON.stringify(ordered(protectedRun(r)))!==JSON.stringify(ordered(protectedRun(before))))throw Error('批量prepared不得发布部分task/input或改旧账本');
      }
      for(const {member,record}of agentCommittedBatchMembers(r)){
        const task=r.tasks.find(t=>t.id===member.taskId),original=agentInputBatchOriginalTask(r,member,record);assertAgentInputBindingMetadata(r,member,original);assertAgentInputBindingEdges(r,member,member.beforeInputs,member.beforeEdges,original);
        if(!task||task.nodeId!==member.targetNodeId||JSON.stringify(ordered(task.inputs))!==JSON.stringify(ordered(member.afterInputs))||r.contextSignatures?.[member.newSource.nodeId]!==member.newSource.semantic||r.revision<member.baseRevision+1)throw Error('批量已提交输入与当前原task不一致');
        if(original&&JSON.stringify(ordered(task.attempts.slice(0,original.attempts.length)))!==JSON.stringify(ordered(original.attempts)))throw Error('批量输入更新不能覆盖旧attempt/raw/审核历史');
      }
    }
    if (r.assetReplacement) {
      const i = r.assetReplacement; validateAgentAssetReplacementRecord(i);
      const stable = (v: unknown) => JSON.stringify(ordered(v));
      const task = r.tasks.find(t => t.id === i.taskId);
      if (i.runId !== r.id || i.boardId !== r.boardId || !r.applied || !task || !["imageGen", "videoGen", "comfy"].includes(task.kind) || task.nodeId !== i.targetNodeId) throw Error("资产替换记录与原run/生产任务不一致");
      if (i.affected.some(id => !r.tasks.some(t => t.id === id))) throw Error("资产替换影响闭包超出原run任务");
      if (["committed", "conflict"].includes(i.phase) ? r.revision < i.baseRevision + 1 : r.revision !== i.baseRevision) throw Error("资产替换记录与原run版本不一致");
      if (stable(task.outputAssetIds) !== stable(["committed", "conflict"].includes(i.phase) ? i.afterOutputAssetIds : i.beforeOutputAssetIds) && !(i.phase==='committed'&&agentAssetReplacementSuperseded(r,i))) throw Error("资产替换记录与当前任务输出资产不一致");
      for(let source:typeof i|undefined=i;source;source=source.previous)if(source.sourceAttemptId){const t=r.tasks.find(t=>t.id===source!.taskId),a=t?.attempts.find(a=>a.id===source!.sourceAttemptId);if(!a||a.status!=='done'||!a.assetIds?.includes(source.oldAsset.id)||source.oldAsset.agentRun?.attemptId!==a.id)throw Error('人工采用后的新生成衔接缺原真实attempt/资产归属');}
      for (let p = i.previous; p; p = p.previous) {
        const prior = r.tasks.find(t => t.id === p.taskId);
        if (!prior || prior.nodeId !== p.targetNodeId) throw Error("资产替换父历史任务/节点不属于本run");
      }
      for (const adopted of agentCommittedAssetReplacements(i)) {
        const t = r.tasks.find(t => t.id === adopted.taskId);
        if (!t || stable(t.outputAssetIds) !== stable(adopted.afterOutputAssetIds) && !agentAssetReplacementSuperseded(r,adopted) || r.revision < adopted.baseRevision + 1) throw Error("仍有效的历史资产采用与当前task不一致");
      }
    }
    validateAgentDesignBindingRecords(r, {
      fingerprint: agentFingerprint, validateContract: validateOriginalPosterContract, validateSpec: validateOriginalPosterSpec,
      renderCandidate: renderAgentTextCandidate, parseJsonLoose,
      expectedReferences: (run, task) => [...new Set([...agentRequiredTextReferences(run.contentPolicy!, task.textContract!), ...run.designBinding!.sources.map(s => s.id)])],
      generationSchema: (refs, sounds) => agentTextGenerationSchema("text", refs, sounds),
    });
    validateAgentTextRoutingRecords(r, value as AgentRuntimeRun[], { fingerprint: agentFingerprint, renderCandidate: renderAgentTextCandidate, parse: parseJsonLoose });
    for (const t of r.tasks) {
      const owner = `${r.boardId}:${t.nodeId}`;
      if (nodeOwners.has(owner)) throw Error("多个自主任务不能认领同一画布节点");
      nodeOwners.add(owner);
      if (t.textContract && (!r.contentPolicy || !["script", "character", "scene", "storyboard", "style", "prop", "text"].includes(t.textContract.kind) || typeof t.textContract.instruction !== "string" || !t.textContract.instruction.trim() || t.textContract.instruction.length > 12000 || t.nodeId !== `${r.id}_${t.id}`)) throw Error("正文合同或固定归属无效");
      if ((t.textContract?.kind === "style" || t.textContract?.kind === "prop") && !t.textContract.skillScope) throw Error("新Bible合同缺少冻结选择来源，不能迁移旧通用文字");
      if (t.textContract?.skillScope) validateAgentSkillContract(t.textContract.skillScope, t.textContract, t.skills);
      if (t.textContract?.repair) {
        const repair = t.textContract.repair, source = t.attempts.find(a => a.id === repair.sourceAttemptId);
        if (!source || source.status !== "done" || !source.request || !source.modelResponseText || source.request.outputKind !== t.textContract.kind) throw Error("字段返工来源不属于本任务已完成候选");
        const scope = JSON.parse(source.request.user).scope;
        if (scope?.runId !== r.id || scope?.boardId !== r.boardId || scope?.taskId !== t.id || scope?.nodeId !== t.nodeId) throw Error("字段返工来源请求归属不一致");
        if (source.request.repairBase) { agentTextPatchRepairDisposition(r, t, source, repair);agentTextSourceFromLedger(r, t, source); }
        agentTextRepairSchema({ ...source.request, user: JSON.stringify({ ...JSON.parse(source.request.user), scope: { ...scope, revision: r.revision } }), repairBase: { ...repair, modelResponseText: source.modelResponseText, ...(source.request.repairBase ? { sourceRequest: source.request } : {}) } });
        if (renderAgentTextCandidate(source.request, parseJsonLoose(source.modelResponseText)) !== source.textOutput) throw Error("字段返工原JSON和候选正文不一致");
      }
      const savedCandidate = t.attempts[t.attempts.length - 1];
      if (t.status === "succeeded" && (t.textContract?.kind === "style" || t.textContract?.kind === "prop")) {
        if (!savedCandidate || t.contentReviewPending) throw Error("新Bible任务缺少已接受末候选或仍待审核");
        const source = parseJsonLoose<Record<string, unknown>>(savedCandidate.request?.user ?? "")?.originalRequirements;
        assertAgentBibleTextAccepted(goalRequestPolicyRun(r, source), t, savedCandidate);
      }
      if (t.contentReviewPending && (!t.textContract || !r.contentPolicy || savedCandidate?.status !== "done" || typeof savedCandidate.textOutput !== "string" || !savedCandidate.textOutput.trim())) throw Error("待审核状态缺少已知完成的本轮正文候选；拒绝恢复为新生成");
      if (!taskStatuses.has(t.status) || !t.nodeId || !Array.isArray(t.attempts) || !Array.isArray(t.outputAssetIds) || !Array.isArray(t.quality) || t.attempts.length > 100) throw Error("任务步骤或执行账本无效");
      for (const a of t.attempts) if (!a.id || !a.signature || !["submitted", "done", "failed", "unknown", "blocked"].includes(a.status) || a.estimatedCost !== null && (!Number.isFinite(a.estimatedCost) || a.estimatedCost < 0)) throw Error("执行尝试账本无效");
      for (const a of t.attempts) {
        if (a.textOutput !== undefined && (typeof a.textOutput !== "string" || a.textOutput.length > 60000)) throw Error("候选正文过长或格式无效");
        if (a.request && (typeof a.request.system !== "string" || a.request.system.length > 16000 || typeof a.request.user !== "string" || a.request.user.length > 48000)) throw Error("正文请求快照无效");
        if ((t.textContract?.kind === "style" || t.textContract?.kind === "prop") && a.status !== "blocked") {
          const request = a.request, frozen = request?.contractSnapshot;
          if (!request || !frozen || frozen.kind !== t.textContract.kind || !frozen.skillScope) throw Error("新Bible调用缺少原请求/同种冻结合同");
          const input = parseJsonLoose<Record<string, unknown>>(request.user), scope = input?.scope as Record<string, unknown> | undefined;
          const originalRun = goalRequestPolicyRun(r, input?.originalRequirements), originalPolicy = originalRun.contentPolicy!;
          if (!scope || scope.runId !== r.id || scope.boardId !== r.boardId || scope.taskId !== t.id || scope.nodeId !== t.nodeId || !Number.isInteger(scope.revision) || Number(scope.revision) < 1 || Number(scope.revision) > r.revision || input?.originalRequirements !== originalPolicy.source) throw Error("新Bible请求作用域/原始目标不一致");
          const hard = input.hardConstraints as Record<string, unknown> | undefined, { source: _source, ...expectedHard } = originalPolicy;
          if (!hard || hard.source !== undefined && hard.source !== originalPolicy.source) throw Error("新Bible请求硬约束source不一致");
          const { source: _redundant, ...leanHard } = hard;
          if (JSON.stringify(ordered(leanHard)) !== JSON.stringify(ordered(expectedHard)) || JSON.stringify(request.requiredAssetIds ?? []) !== JSON.stringify(agentRequiredTextReferences(originalPolicy, frozen)) || JSON.stringify(request.environmentSoundAllowed) !== JSON.stringify(originalPolicy.environmentSound?.allowed)) throw Error("新Bible请求约束/引用/声音已变化");
          const length = agentTextLengthRequirement(originalPolicy, frozen), target = length ? Math.floor((length.min + 3 * length.max) / 4) : undefined;
          const expectedSchema = request.repairBase ? agentTextRepairSchema(request) : agentTextGenerationSchema(frozen.kind, request.requiredAssetIds ?? [], request.environmentSoundAllowed, undefined, target);
          if (request.outputKind !== frozen.kind || input.outputType !== frozen.kind || request.expectedItems !== undefined || JSON.stringify(ordered(request.jsonSchema)) !== JSON.stringify(ordered(expectedSchema)) || JSON.stringify(ordered(input.outputSchema)) !== JSON.stringify(ordered(expectedSchema))) throw Error("新Bible请求schema或种类与冻结合同不符");
          if (a.status === "done" && (typeof a.modelResponseText !== "string" || renderAgentTextCandidate(request, parseJsonLoose(a.modelResponseText)) !== a.textOutput)) throw Error("新Bible原raw无法重建候选正文");
        }
        const skillRequests = [{ request: a.request, review: false }, ...(a.contentReviews ?? []).map(v => ({ request: v.request, review: true }))];
        for (const { request, review } of skillRequests) {
          if (!request) {
            if (t.textContract?.skillScope && (review || a.status !== "blocked")) throw Error("新专业技能正文调用缺少实际请求快照");
            continue;
          }
          const frozen = request.contractSnapshot;
          if (t.textContract?.skillScope || frozen?.skillScope) {
            if (typeof request.system !== "string" || request.system.length > 16000 || typeof request.user !== "string" || request.user.length > 48000) throw Error("专业技能调用请求快照超限或格式无效");
            if (!frozen?.skillScope || !t.textContract?.skillScope || JSON.stringify(ordered(frozen.skillScope)) !== JSON.stringify(ordered(t.textContract.skillScope))) throw Error("正文调用的专业技能冻结来源已变化或缺失");
            validateAgentSkillContract(frozen.skillScope, frozen, t.skills);
            const input = JSON.parse(request.user), scope = input.scope;
            if (!scope || scope.runId !== r.id || scope.boardId !== r.boardId || scope.taskId !== t.id || scope.nodeId !== t.nodeId || !Number.isInteger(scope.revision) || scope.revision < 1 || scope.revision > r.revision) throw Error("正文调用请求的任务作用域或版本错误");
            if (JSON.stringify(ordered(input.professionalSkillReferences)) !== JSON.stringify(ordered(agentProfessionalReferences(frozen)))) throw Error("正文请求实际专业片段与审计快照不一致");
            if (!review) {
              if (request.outputKind !== frozen.kind || input.outputType !== frozen.kind) throw Error("正文生成请求的交付种类与冻结合同不一致");
              if (request.repairBase) {
                const { modelResponseText: _raw, sourceRequest: _source, ...repair } = request.repairBase;
                if (JSON.stringify(ordered(repair)) !== JSON.stringify(ordered(frozen.repair))) throw Error("字段生成请求的修正范围与本次冻结合同不一致");
              } else if (frozen.repair) throw Error("字段生成请求缺少本次冻结的原稿基底");
              if (input.currentContract !== (request.repairBase?.instruction ?? frozen.instruction)) throw Error("正文生成实际指令与本次冻结合同不一致");
            } else {
              if (typeof a.textOutput !== "string" || input.candidateText !== a.textOutput) throw Error("正文审核请求不属于本次保存候选");
              if (input.bibleReviewSource !== undefined) assertAgentBibleReviewSource(goalRequestPolicyRun(r, input.originalRequirements), t.id, a.id, a.textOutput, input.bibleReviewSource);
              let expectedContract: unknown;
              const base = a.request?.repairBase;
              if (base?.structureVersion === 2) {
                const source = t.attempts.find(s => s.id === base.sourceAttemptId);
                const artifactInstruction = base.sourceRequest ? agentTextSourceFromLedger(r, t, a).artifactInstruction : source?.request ? JSON.parse(source.request.user).currentContract : undefined;
                const patch = parseJsonLoose<{ replacements: Record<string, string> }>(a.modelResponseText ?? "");
                if (!source || typeof artifactInstruction !== "string" || !base.instruction || !patch || !a.request || renderAgentTextCandidate(a.request, patch) !== a.textOutput) throw Error("字段审核缺少本任务真实可重建的原稿和修正原包");
                expectedContract = { kind: frozen.kind, instruction: artifactInstruction };
                const expectedRepair = { sourceAttemptId: source.id, sourceSignature: source.signature, artifactInstruction, fieldInstruction: base.instruction, fields: patch.replacements };
                if (input.reviewScopeVersion !== 2 || JSON.stringify(ordered(input.fieldRepair)) !== JSON.stringify(ordered(expectedRepair))) throw Error("字段审核范围或字段值与原始修正回包不一致");
              } else {
                const { skillScope: _scope, ...lean } = frozen;
                expectedContract = lean;
                if (input.fieldRepair !== undefined || input.reviewScopeVersion !== undefined) throw Error("普通审核不能冒充字段修正协议");
              }
              if (JSON.stringify(ordered(input.currentContract)) !== JSON.stringify(ordered(expectedContract))) throw Error("正文审核实际合同与本次冻结来源不一致");
            }
          }
        }
        if (a.request?.repairBase) {
          const base = a.request.repairBase, source = t.attempts.find(s => s.id === base.sourceAttemptId);
          if (!source || source.id === a.id || source.status !== "done" || source.modelResponseText !== base.modelResponseText) throw Error("字段返工提交快照来源已变化或错误归属");
          if (base.sourceRequest !== undefined || source.request?.repairBase) assertAgentTextRepairRequestSource(r, t, a);
          agentTextRepairSchema(a.request);
          if (a.status === "done" && (typeof a.modelResponseText !== "string" || renderAgentTextCandidate(a.request, parseJsonLoose(a.modelResponseText)) !== a.textOutput)) throw Error("已完成字段返工的原响应无法重建保存正文");
        }
        if (a.contentReviews && (!Array.isArray(a.contentReviews) || a.contentReviews.length > 4 || a.contentReviews.some(v => !v.id || !["submitted", "done", "unknown"].includes(v.status) || v.estimatedCost !== null && (!Number.isFinite(v.estimatedCost) || v.estimatedCost < 0)))) throw Error("正文审核调用账本无效");
      }
    }
  }
  validateAgentImageRequests(value);
  validateAgentPaidRegionRequests(value);
  validateAgentDerivedRecords(value, 'historical');
}
export function loadAgentRuns(): Promise<void> {
  return init ??= (async () => {
    // 画布列表先就绪；保护模式不得把临时空列表当成用户关闭了全部画布。
    const boards = await readAgentLedgerBoards();
    const loaded = await loadJSONChecked<unknown>(FILE, "v1", { fresh: true, release: true });
    let saved: unknown = loaded.ok ? loaded.value : null;
    if (saved === null && boards && !boards.protected) saved = await coldStorage.recoverHotBackup() ?? null;
    if (saved === null && !loaded.ok) throw Error(`自主任务读取失败：${loaded.reason}，不会覆盖原文件`);
    saved ??= []; validateAgentRunRecords(saved);
    const hot = await coldStorage.initialize(saved, boards);
    publishArchiveCounts();
    // 历史缺省授权按空数组读取，不补写键，避免改变正在恢复的旧输入快照。
    useAgentRuns.setState({ runs: recoverAgentGoalLifecycleRecords(recoverAgentRuns(hot)), loaded: true, error: undefined });
  })().catch(e => { init = undefined; useAgentRuns.setState({ error: String(e instanceof Error ? e.message : e) }); throw e; });
}
export async function changeAgentRuns(update: (runs: AgentRuntimeRun[]) => AgentRuntimeRun[]): Promise<void> {
  await loadAgentRuns();
  const pending = chain.catch(() => {}).then(async () => {
    if (useAgentRuns.getState().error) throw Error(useAgentRuns.getState().error);
    const singleRunId = singleRunUpdates.get(update);
    const frozenCallLimits = useAgentRuns.getState().runs.map(r => ({ id: r.id, limits: structuredClone(r.limits), limitGrants: structuredClone(r.limitGrants ?? []) }));
    const frozenLocalScopes=useAgentRuns.getState().runs.map(r=>({id:r.id,scope:r.localExecutionScope?structuredClone(r.localExecutionScope):undefined}));
    const frozenKnownInvalidReviews=useAgentRuns.getState().runs.map(r=>({id:r.id,proofs:r.knownInvalidContentReviews?structuredClone(r.knownInvalidContentReviews):undefined,before:isolateKnownReviewRun(r)?r:undefined}));
    const frozenDispositions=useAgentRuns.getState().runs.map((r,i)=>frozenKnownInvalidReviews[i].before??({...r}));
    const frozenAudioPolicies=useAgentRuns.getState().runs.map(r=>({id:r.id,source:r.contentPolicy?.source,audio:r.contentPolicy?.audioTrack?structuredClone(r.contentPolicy.audioTrack):undefined}));
    const frozenAudioReviews=captureAgentAudioReviewHistory(useAgentRuns.getState().runs);
    const frozenRecoveryOutputs=captureAgentOutputRecoveryHistory(useAgentRuns.getState().runs);
    const frozenImages = captureAgentImageRequestHistory(useAgentRuns.getState().runs);
    const frozenDerived = captureAgentDerivedHistory(useAgentRuns.getState().runs);
    // 写入前冻结原规划；只有原样保留的任务可沿用历史规则，新增或改参数仍须过当前门禁。
    const frozenPlans = useAgentRuns.getState().runs.map(r => ({ id: r.id, completion: agentRuntimeCompletionSignature(r), tasks: r.tasks.map(t => ({ id: t.id, fingerprint: agentFingerprint(agentRuntimePlanTask(r, t)) })) }));
    const frozenCodex=useAgentRuns.getState().runs.flatMap(r=>r.tasks.flatMap(t=>t.attempts.filter(a=>a.codexOriginalReceipt).map(a=>({runId:r.id,taskId:t.id,attemptId:a.id,receipt:structuredClone(a.codexOriginalReceipt!)}))));
    const frozenCheckpoints=useAgentRuns.getState().runs.map(r=>({id:r.id,receipt:r.projectCheckpoint?structuredClone(r.projectCheckpoint):undefined}));
    // 队列updater先隔离输入凭证；拒绝原地改写时不能把脏父链留在live账本。
    const frozenInputConfigurations=useAgentRuns.getState().runs.map(r=>({id:r.id,rows:r.inputConfigurationApprovals?structuredClone(r.inputConfigurationApprovals):undefined}));
    const frozenComfy=useAgentRuns.getState().runs.map(r=>({id:r.id,record:r.comfyParameterUpdate?structuredClone(r.comfyParameterUpdate):undefined}));
    const frozenRegions = captureAgentPaidRegionHistory(useAgentRuns.getState().runs);
    const previous = useAgentRuns.getState().runs, frozenDurations=previous.map(r=>({id:r.id,record:r.videoDurationUpdate?structuredClone(r.videoDurationUpdate):undefined})), frozenSizes=previous.map(r=>({id:r.id,record:r.imageSizeUpdate?structuredClone(r.imageSizeUpdate):undefined})), frozenSeeds=previous.map(r=>({id:r.id,record:r.seedUpdate?structuredClone(r.seedUpdate):undefined})), frozenGroups=previous.map(r=>({id:r.id,record:r.groupInputAdoption?structuredClone(r.groupInputAdoption):undefined})), frozenStatic=previous.map(r=>({id:r.id,record:r.staticTextAdoption?structuredClone(r.staticTextAdoption):undefined})), frozenPolicies=previous.map(r=>({id:r.id,policy:r.modelAdmission?structuredClone(r.modelAdmission):undefined})), frozenInputs=previous.map(r=>({id:r.id,inputRebind:r.inputRebind?structuredClone(r.inputRebind):undefined})), frozenBatches=previous.map(r=>({id:r.id,batch:r.inputRebindBatch?structuredClone(r.inputRebindBatch):undefined})), frozenReplacements=previous.map(r=>({id:r.id,replacement:r.assetReplacement?structuredClone(r.assetReplacement):undefined})), frozenPlanning=previous.map(r=>({id:r.id,receipts:r.planningReceipts?structuredClone(r.planningReceipts):undefined})), next = update(previous.map(r=>singleRunId && r.id!==singleRunId?r:(isolateKnownReviewRun(r)||r.inputRebindBatch||r.comfyParameterUpdate)?structuredClone(r):({...r,limits:{...r.limits},...(r.limitGrants?{limitGrants:structuredClone(r.limitGrants)}:{}),...(r.callLimitState?{callLimitState:structuredClone(r.callLimitState)}:{}),...(r.contentPolicy?{contentPolicy:structuredClone(r.contentPolicy)}:{}),...(r.inputConfigurationApprovals?{inputConfigurationApprovals:structuredClone(r.inputConfigurationApprovals)}:{}),...(r.outputConsumerReceipts?{outputConsumerReceipts:structuredClone(r.outputConsumerReceipts)}:{}),...(r.inputRebind?{inputRebind:structuredClone(r.inputRebind)}:{}),...(r.modelAdmission?{modelAdmission:structuredClone(r.modelAdmission)}:{}),...(r.localExecutionScope?{localExecutionScope:structuredClone(r.localExecutionScope)}:{}),...(r.assetReplacement?{assetReplacement:structuredClone(r.assetReplacement)}:{}),...(r.planningReceipts?{planningReceipts:structuredClone(r.planningReceipts)}:{}),...(r.goalSupervisor?{goalSupervisor:structuredClone(r.goalSupervisor)}:{}),...(r.goalLifecycle?{goalLifecycle:structuredClone(r.goalLifecycle)}:{}),...(r.staticTextAdoption?{staticTextAdoption:structuredClone(r.staticTextAdoption)}:{}),...(r.seedUpdate?{seedUpdate:structuredClone(r.seedUpdate)}:{}),...(r.imageSizeUpdate?{imageSizeUpdate:structuredClone(r.imageSizeUpdate)}:{}),...(r.videoDurationUpdate?{videoDurationUpdate:structuredClone(r.videoDurationUpdate)}:{}),...(r.projectCheckpoint?{projectCheckpoint:structuredClone(r.projectCheckpoint)}:{}),...(r.groupInputAdoption?{groupInputAdoption:structuredClone(r.groupInputAdoption)}:{}),tasks:r.tasks.map(t=>({...t,attempts:t.attempts.map(a=>({...a,...(a.derived?{derived:structuredClone(a.derived)}:{}),...(a.regionRequest?{regionRequest:structuredClone(a.regionRequest)}:{}),...(a.imageRequests?{imageRequests:structuredClone(a.imageRequests)}:{}),...(a.codexOriginalReceipt?{codexOriginalReceipt:structuredClone(a.codexOriginalReceipt)}:{}),...(a.outputRecoveryReceipts?{outputRecoveryReceipts:structuredClone(a.outputRecoveryReceipts)}:{}),...(a.audioReviews?{audioReviews:structuredClone(a.audioReviews)}:{})})),...(t.groupInputs?{groupInputs:structuredClone(t.groupInputs)}:{}),...(t.acceptedStaticText?{acceptedStaticText:structuredClone(t.acceptedStaticText)}:{})}))})));
    const unchanged = new Set(singleRunId ? next.filter(r => r.id !== singleRunId && previous.includes(r)) : []);
    for(const old of frozenLocalScopes)if(old.scope&&!next.some(r=>r.id===old.id))throw Error('已冻结本地范围的目标和调用账本不得删除');
    for(const r of next){const old=previous.find(o=>o.id===r.id);assertAgentLocalExecutionTransition(old,r,frozenLocalScopes.find(o=>o.id===r.id)?.scope);}
    for(const old of frozenDispositions){const current=next.find(r=>r.id===old.id);if(!current&&(old.taskDispositions?.length||old.assetHandleTransactions?.length))throw Error('已封存的原目标及全部旧账本不得删除');if(current){assertAgentTaskDispositionTransition(old,current);assertAgentGoalContinuationTransition(old,current);assertAgentAssetHandleTransition(old,current);}}
    for(const old of frozenKnownInvalidReviews){const current=next.find(r=>r.id===old.id);if(current)assertKnownInvalidContentReviewTransition(old.proofs,current.knownInvalidContentReviews,old.before,current);}
    assertAgentOutputConsumerTransition(previous,next);
    assertAgentOutputRecoveryHistory(frozenRecoveryOutputs,next);
    assertAgentAudioReviewHistory(frozenAudioReviews,next);
    for(const old of previous){const current=next.find(r=>r.id===old.id);if(current&&(!singleRunId||current!==old)){assertAgentGoalTransition(old.goalSupervisor,current.goalSupervisor);assertAgentGoalLifecycleTransition(old,current);}}
    validateAgentRunRecordsInternal(next, unchanged);
    for (const run of next) {
      if (unchanged.has(run)) continue;
      const old = frozenPlans.find(r => r.id === run.id);
      const historicalTaskIds = run.tasks.filter(t => old?.tasks.some(saved => saved.id === t.id && saved.fingerprint === agentFingerprint(agentRuntimePlanTask(run, t)))).map(t => t.id);
      validateAgentRuntimePlan(run, { historicalTaskIds });
      if (run.goalSupervisor?.phase === 'completed' && (historicalTaskIds.length !== run.tasks.length || old?.completion !== agentRuntimeCompletionSignature(run))) validateAgentGoalRun(run);
    }
    // 原回执继续由不可改写守卫保护；本次新回执不能借历史读取模式绕过收紧后的枚举。
    validateAgentDerivedRecords(next.map(run => ({ ...run, tasks: run.tasks.map(task => ({ ...task, attempts: task.attempts.filter(a => a.derived && !frozenDerived.some(old => old.runId === run.id && old.taskId === task.id && old.attemptId === a.id)) })) })));
    assertAgentArchivedRunClaims(next);
    for(const old of frozenAudioPolicies){const r=next.find(r=>r.id===old.id);if(r&&old.audio&&(!r.contentPolicy||r.contentPolicy.source===old.source&&JSON.stringify(ordered(r.contentPolicy.audioTrack))!==JSON.stringify(ordered(old.audio))))throw Error('同一原需求的既有音轨合同不得删除或改写');}
    for(const old of frozenInputConfigurations){const r=next.find(r=>r.id===old.id);if(r)assertAgentInputConfigurationTransition(old.rows,r.inputConfigurationApprovals);}
    assertAgentImageRequestHistory(frozenImages, next);
    assertAgentPaidRegionHistory(frozenRegions, next);
    assertAgentDerivedHistory(frozenDerived, next);
    for(const old of frozenCodex){const r=next.find(r=>r.id===old.runId);if(r)assertAgentCodexReceiptTransition(old.receipt,r.tasks.find(t=>t.id===old.taskId)?.attempts.find(a=>a.id===old.attemptId)?.codexOriginalReceipt);}
    for(const old of frozenCheckpoints){const value=next.find(r=>r.id===old.id)?.projectCheckpoint;if(old.receipt&&value){if(old.receipt.id===value.id&&JSON.stringify(ordered(old.receipt))!==JSON.stringify(ordered(value)))throw Error('既有项目检查点凭证不可原位改写');if(old.receipt.id!==value.id&&(value.createdAt<old.receipt.createdAt||value.revision<old.receipt.revision||value.callsUsed<old.receipt.callsUsed||value.elapsedMs<old.receipt.elapsedMs))throw Error('新检查点不得回退原版本、调用或累计时限');}}
    for(const old of frozenGroups){const current=next.find(r=>r.id===old.id);if(current)assertAgentGroupInputTransition(old.record,current.groupInputAdoption);}
    for(const old of frozenDurations){const current=next.find(r=>r.id===old.id);if(current)assertAgentVideoDurationTransition(old.record,current.videoDurationUpdate);}
    for(const old of frozenSizes){const current=next.find(r=>r.id===old.id);if(current)assertAgentImageSizeTransition(old.record,current.imageSizeUpdate);}
    for(const old of frozenSeeds){const current=next.find(r=>r.id===old.id);if(current)assertAgentSeedTransition(old.record,current.seedUpdate);}
    for(const old of frozenComfy){const current=next.find(r=>r.id===old.id);if(current)assertAgentComfyParameterTransition(old.record,current.comfyParameterUpdate);}
    for(const old of frozenStatic){const current=next.find(r=>r.id===old.id);if(current)assertAgentStaticTextTransition(old.record,current.staticTextAdoption);}
    for(const old of frozenPlanning){const current=next.find(r=>r.id===old.id);if(current)assertAgentPlanningReceiptTransition(old.receipts,current.planningReceipts);}
    for(const old of frozenPolicies){const current=next.find(r=>r.id===old.id);if(current&&JSON.stringify(ordered(current.modelAdmission))!==JSON.stringify(ordered(old.policy)))throw Error("已有目标本轮准入快照不可补写、删除或改写");}
    for(const old of frozenInputs){const current=next.find(r=>r.id===old.id),before=old.inputRebind,after=current?.inputRebind;if(!before||!current)continue;
      if(after?.comfyReferenceTransition&&before.id!==after.id&&after.phase!=='prepared')throw Error('新首尾图转换须先持久prepared');
      if(before.id===after?.id){if(before.comfyReferenceTransition){const stable=(x:typeof before)=>({...x,phase:undefined,finishedAt:undefined});if(JSON.stringify(ordered(stable(before)))!==JSON.stringify(ordered(stable(after))))throw Error('首尾图转换原凭证不得改写');const phases:Record<string,string[]>={prepared:['prepared','edges_applied','abandoned'],edges_applied:['edges_applied','board_saved'],board_saved:['board_saved','committed'],committed:['committed','conflict'],abandoned:['abandoned'],conflict:['conflict']};if(!phases[before.phase].includes(after.phase))throw Error('首尾图转换不得跳过持久阶段');}
      if(JSON.stringify(ordered(before.previous))!==JSON.stringify(ordered(after.previous))||before.reversesId!==after.reversesId||before.afterBatchId!==after.afterBatchId)throw Error('不得改写既有重绑父历史或反向归属');if(['committed','abandoned'].includes(before.phase)&&(![before.phase,...(before.phase==='committed'?['conflict']:[])].includes(after.phase)||JSON.stringify(ordered({...before,phase:undefined}))!==JSON.stringify(ordered({...after,phase:undefined}))))throw Error('既有terminal输入凭证不可改写；只允许原committed降为conflict');}
      else if(!after||!['committed','abandoned'].includes(before.phase)||JSON.stringify(ordered(after.previous))!==JSON.stringify(ordered(before)))throw Error('新输入事务必须逐字保留前一terminal记录');
    }
    for(const old of frozenBatches){const current=next.find(r=>r.id===old.id),before=old.batch,after=current?.inputRebindBatch;if(!current)continue;if(!before){if(after&&after.phase!=='prepared')throw Error('新批量事务必须先持久prepared集合');continue;}
      if(before.id===after?.id){
        const stable=(v:typeof before)=>({...v,phase:undefined,finishedAt:undefined,publishedAt:undefined});
        if(JSON.stringify(ordered(stable(before)))!==JSON.stringify(ordered(stable(after))))throw Error('不得改写批量事务原集合/来源/旧历史');
        const transitions:Record<string,string[]>={prepared:['prepared','edges_applied','abandoned','conflict'],edges_applied:['edges_applied','board_saved','abandoned','conflict'],board_saved:['board_saved','committed','abandoned','conflict'],committed:['committed','conflict'],abandoned:['abandoned'],conflict:['conflict']};
        if(!transitions[before.phase].includes(after.phase))throw Error('批量输入事务阶段不能倒退或跳过持久边界');
        if(['committed','abandoned'].includes(before.phase)&&(after.phase!==before.phase&&!(before.phase==='committed'&&after.phase==='conflict')||before.finishedAt!==after.finishedAt||before.publishedAt!==after.publishedAt))throw Error('批量terminal凭证不可改写');
      }else if(!after||!['committed','abandoned'].includes(before.phase)||JSON.stringify(ordered(after.previous))!==JSON.stringify(ordered(before)))throw Error('新批量事务须逐字保留前一terminal历史');
    }
    for(const old of frozenReplacements){const current=next.find(r=>r.id===old.id),before=old.replacement,after=current?.assetReplacement;if(!current)continue;
      if(!before){if(after&&after.phase!=='prepared')throw Error('新资产替换事务必须先持久prepared');continue;}
      if(before.id===after?.id){
        if(JSON.stringify(ordered(before.previous))!==JSON.stringify(ordered(after.previous))||before.reversesId!==after.reversesId)throw Error('不得改写既有资产替换父历史或反向归属');
        const transitions:Record<string,string[]>={prepared:['prepared','output_applied','abandoned','conflict'],output_applied:['output_applied','board_saved','abandoned','conflict'],board_saved:['board_saved','committed','abandoned','conflict'],committed:['committed','conflict'],abandoned:['abandoned'],conflict:['conflict']};
        if(!transitions[before.phase].includes(after.phase)&&!isAgentVerifiedPublishedReconciliationTransition(previous.find(r=>r.id===old.id)!,current))throw Error('资产替换事务阶段不能倒退或跳过持久边界');
        if(['committed','abandoned'].includes(before.phase)&&((after.phase!==before.phase&&!(before.phase==='committed'&&after.phase==='conflict'))||JSON.stringify(ordered({...before,phase:undefined}))!==JSON.stringify(ordered({...after,phase:undefined}))))throw Error('既有terminal资产采用凭证不可改写；只允许原committed降为conflict');
      }else if(!after||!['committed','abandoned'].includes(before.phase)||JSON.stringify(ordered(after.previous))!==JSON.stringify(ordered(before)))throw Error('新资产替换事务必须逐字保留前一terminal记录');
    }
    for (const old of frozenCallLimits) { const current = next.find(r => r.id === old.id); if (current) assertAgentCallLimitTransition(old, current); }
    // 备份前一份有效记录；先落盘再公开状态，失败不触发后续提交。
    await saveJSON("agent-runtime.backup.json", "v1", previous, { throwOnError: true });
    await saveJSON(FILE, "v1", next, { throwOnError: true });
    useAgentRuns.setState({ runs: next });
  });
  chain = pending; await pending;
}
export function getAgentRun(id: string): AgentRuntimeRun {
  const run = useAgentRuns.getState().runs.find(r => r.id === id);
  if (!run) throw Error(coldStorage.findClosedRun(id) ? "该任务所在画布已关闭，恢复画布后可查看" : "自主任务不存在"); return run;
}
export const changeAgentRun = (id: string, change: (run: AgentRuntimeRun) => AgentRuntimeRun) => {
  const update = (rs: AgentRuntimeRun[]) => {
    // 冷任务的迟到回调不能以一次空 map 冒充已保存。
    getAgentRun(id);
    return rs.map(r => r.id === id ? { ...change(r), updatedAt: Date.now() } : r);
  };
  singleRunUpdates.set(update, id);
  return changeAgentRuns(update);
};

export function inspectAgentBoardRuns(boardId: string): { count: number; unfinished: boolean } {
  const runs = useAgentRuns.getState().runs.filter(r => r.boardId === boardId);
  const unfinished = runs.some(r => !["succeeded", "failed", "canceled"].includes(r.status) || r.tasks.some(t => ["running", "waiting_approval", "needs_review"].includes(t.status) || t.attempts.some(a => a.status === "submitted" || a.status === "unknown")));
  return { count: runs.length || coldStorage.counts()[boardId] || 0, unfinished };
}
/** 独立于普通 updater 的串行迁移通道，原删除/冻结守卫一行不改。 */
async function migrateAgentBoard(boardId: string, restore: boolean, deleted: boolean): Promise<void> {
  await loadAgentRuns();
  // 先结算被关闭画布的在途工作，才能冻结最后一份调用和花费记录。
  if (!restore) await settleAgentLedgerBoard(boardId);
  const pending = chain.catch(() => {}).then(async () => {
    try {
      if (useAgentRuns.getState().error) throw Error(useAgentRuns.getState().error);
      const previous = useAgentRuns.getState().runs;
      const next = restore ? await coldStorage.restore(previous, boardId) : await coldStorage.archive(previous, boardId, deleted);
      useAgentRuns.setState({ runs: next });
      publishArchiveCounts();
    } catch (error) {
      // 可能已经完成某个持久化阶段；阻止旧内存状态再覆盖磁盘，重试先读回对账。
      init = undefined;
      useAgentRuns.setState({ error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  });
  chain = pending; await pending;
}
export const archiveAgentBoardRuns = (boardId: string, deleted = false) => migrateAgentBoard(boardId, false, deleted);
export const restoreAgentBoardRuns = (boardId: string) => migrateAgentBoard(boardId, true, false);
export function assertAgentArchivedRunClaims(runs: AgentRuntimeRun[]): void { coldStorage.assertHotClaims(runs); }
configureAgentLedgerHost({ load: loadAgentRuns, inspect: inspectAgentBoardRuns, archive: archiveAgentBoardRuns, restore: restoreAgentBoardRuns });
