import {agentPlanningReceiptHasPendingResult} from './planningPolicy';
import { estimateAgentCallLimit, estimateAgentCostLimit } from './callLimitEstimate';
import { assertAgentEnhancePlanCoverage, agentPendingEnhanceTasks } from './enhanceRequirementEvidence';
import { AGENT_DERIVED_CAPABILITIES, getAgentDerivedCapability } from './derivedCapabilities/index';
import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import {withdrawAgentUnlandedAppend} from './appendLanding';
import {trackRunCommand} from '../runControl';
import {buildAgentGoalDeliveryEvidence,agentGoalDeliveryLedgerFingerprint,type GoalDeliveryEvidencePacket} from './goalDeliveryEvidence';
import {readReusedAssetReceipt,reuseAssetVersion,reuseHashBytes} from './reusedAssetEvidence';
import {fetchBytes,localAssetPath} from '../services/assetFiles';
import {agentGoalContinuationStage,assertAgentGoalContinuationDecision,agentGoalContinuationBounds} from './goalContinuationWindow';
import {agentCallsWithImageRequests,agentCostWithImageRequests} from './imageRequestLedger';
import {createAgentAssetHandleHost} from './assetHandleRecoveryHost';
import {assertAgentAssetNativeCoordinatorSource,createAgentAssetNativeAttestation,verifyAgentAssetNativeSourceHashes,validateAgentAssetHandleTransactions} from './assetHandleRecovery';
import {agentGoalHasPendingReceipt} from './goalResume';
import {agentGoalReceiptHasPendingResult,agentGoalToolReceiptHasPendingResult,agentGoalRecoveryReceiptBlocksKnownResume} from './goalPreflight';
import {isAgentTaskDisposed} from './taskDisposition';
import {agentContentReviewHasPendingResult} from './knownInvalidContentReview';
import {requiresSemanticCanvasSections} from './semanticCanvasSections';
import {assertAgentTaskDispositionLive} from './taskDisposition';
import type { AgentGoalCoverage, AgentGoalPreflightReconciliation, AgentGoalToolPreflightReconciliation, AgentRuntimeRun, AgentTaskKind, ModelCard } from "../types";
import { chatStream } from "../services/llm";
import { estimateCost, unitPriceFor } from "../pricing";
import { agentModelRegistry, agentPlanningModelContext, agentModelsSignature, exactAgentModel, safeAgentText } from "./models";
import { changeAgentRun, getAgentRun, loadAgentRuns, useAgentRuns } from "./store";
import { registerAgentLedgerSettler, waitAgentLedgerIdle } from "./boardLedger";
import { AGENT_GOAL_CORRECTION_SEGMENT_MESSAGE, agentGoalObservation, runAgentGoalSupervisor, type AgentGoalSupervisorPorts } from "./goalSupervisor";
import { agentGoalToolCatalog, executeCapability } from "../capability";
import type { CapabilityMeta } from "../capability/types";
import { useBoard } from "../stores/boardStore";
import { useAgent } from "../stores/agentStore";
import { useAssets } from "../stores/assetStore";
import { agentTaskNode, agentTaskOutputFingerprint, agentTaskSignature } from "./bridge";
import {agentRunModelsSignature,assertAgentLocalExecutionScopeLive,assertAgentLocalExecutionTool,assertAgentLocalExecutionToolArgs,projectAgentLocalExecutionTaskSchema,agentLocalExecutionScopeSummary} from './localExecutionScope';
import { agentPlanJsonSchema } from "./plan";
import { agentGoalDecisionJsonSchema } from "./goalDecisionSchema";
import { compactAgentGoalCatalog, expandAgentGoalEvidenceView, agentGoalContextTextSources } from "./goalContext";
import { agentGoalModelPreferences, scopeAgentGoalModelRegistry } from './goalModelContext';
import { useSkills } from "../stores/skillStore";
import { useComfy } from "../stores/comfyStore";
import { agentContentPolicy, agentEffectiveGoal } from "./content";
import { agentGoalProhibitedKinds, assertAgentGoalTaskScope } from "./goalPlan";
import { agentKnownGoalResumeBlockReason } from "./goalResume";
import { agentFingerprint as preflightFingerprint } from './fingerprint';
import { assertAgentGoalOllamaPreflightSource, clampAgentGoalOllamaHeaderTimeout, createAgentGoalOllamaPreflightProof, isAgentGoalReceiptProvenUnsubmitted, assertAgentGoalReadOutputPreflightSource, createAgentGoalReadOutputPreflightProof, isAgentGoalToolReceiptProvenNotDispatched, assertAgentGoalToolValidationPreflightSource, createAgentGoalToolValidationPreflightProof } from './goalPreflight';
import { agentGoalReadOutputInputSchema, readAgentGoalTaskOutput } from './goalReadOutput';
import { agentGoalReadCapabilityInputSchema, readAgentCapability } from './goalReadCapability';
import { selectAgentCapabilityKinds } from './capabilityDemand';
import { agentEnhanceRequirements, assertAgentEnhanceRequirement } from './enhanceRequirement';
import { agentGoalReworkEligible } from './goalReworkEligibility';

export type AgentGoalLifecycleHooks = {
  beforeDecision?: AgentGoalSupervisorPorts["beforeDecision"];
  verifyDelivery?: (run: AgentRuntimeRun, coverage: AgentGoalCoverage[], signal: AbortSignal) => Promise<{ ok: boolean; reason?: string; reworked?: boolean; assertCurrent?: () => void }>;
  reservedUsage?: (run: AgentRuntimeRun) => { calls: number; cost: number };
};
let lifecycleHooks: AgentGoalLifecycleHooks = {};
/** 应用组装时绑定S3真实文件/质量门；缺门时生产complete保持阻断。 */
export function configureAgentGoalLifecycleHooks(hooks: AgentGoalLifecycleHooks): void { lifecycleHooks = { ...hooks }; }
const flights = new Map<string, { controller: AbortController; promise: Promise<void> }>();
registerAgentLedgerSettler(async boardId => {
  const ids = useAgentRuns.getState().runs.filter(r => r.boardId === boardId).map(r => r.id);
  for (const id of ids) flights.get(id)?.controller.abort(Error("画布已关闭，保留任务记录后收起"));
  await waitAgentLedgerIdle(() => ids.every(id => !flights.has(id)));
});
/** 任务卡只读当前执行锁，轮间 ready 不代表已停止。结束时的原记录更新触发界面刷新。 */
export function isAgentGoalSupervisionRunning(id: string): boolean { return flights.has(id); }
export function stopAgentGoalSupervision(id: string): void { flights.get(id)?.controller.abort(Error("用户暂停或取消原目标")); }

const textReader = { id: "goal.read_output", risk: "read", category: "read" as const, costClass: "none" as const, description: "只分段读取当前原任务最新已完成attempt的文字正文；图片、矢量、视频和音频没有正文，请查看证据中的尺寸、文件和检查结果。offset从0开始；complete仅为结果字段，不能作为输入；结果complete=false时不能宣称完整读取。", inputSchema: agentGoalReadOutputInputSchema };
const capabilityReader = { id: 'goal.read_capability', risk: 'read', category: 'read' as const, costClass: 'none' as const, description: '读取当前允许能力的完整参数说明；kind填任务种类或工具ID。仅读取说明，不运行任务、不改变费用授权。', inputSchema: agentGoalReadCapabilityInputSchema };
// 发现范围由能力元数据声明；后续本地范围、确认与执行闸仍照常核验。
function allowedTools() { return agentGoalToolCatalog(); }

function assetHandleHost(id:string,current:()=>AgentRuntimeRun){
 return createAgentAssetHandleHost({get:()=>getAgentRun(id),change:fn=>changeAgentRun(id,fn),current,
  asset:assetId=>{const s=useAssets.getState(),a=s.items.filter(a=>a.id===assetId&&!a.deletedAt&&!s.trash.some(t=>t.id===a.id));if(!s.loaded||a.length!==1)throw Error('当前真实资产来源未加载或不唯一');return a[0];},
  execute:async(tool,args,signal)=>{signal.throwIfAborted();const run=current();assertAgentLocalExecutionToolArgs(run,tool,args);const result=await executeCapability(tool,args,{channel:'assistant',boardId:run.boardId,projectId:run.directorBinding?.projectId,selectedNodeIds:useBoard.getState().nodes.filter(n=>n.selected).map(n=>n.id),signal});signal.throwIfAborted();current();if(tool==='assets.reuse'&&result.kind==='error')throw Error('资产复用写阶段结果需核对：'+result.error);return result;}
 });
}
/** 显式历史目录不暴露失效定位符；底层真实回执和原模型请求保持原文。 */
export function agentGoalAssetSearchView(r:NonNullable<NonNullable<AgentRuntimeRun['goalSupervisor']>['toolReceipts']>[number],expired:boolean){
 if(!expired)return{...r,assetHandleState:'current_host_search'};
 const result=structuredClone(r.result);if(result?.kind==='done'&&result.data&&typeof result.data==='object'){
  const data=result.data as {assets?:Array<Record<string,unknown>>};if(Array.isArray(data.assets))data.assets=data.assets.map(a=>{const {handle:_handle,...publicAsset}=a;return publicAsset;});result.text=JSON.stringify(data);
 }
 return{...r,result,assetHandleState:'expired_previous_host'};
}

/** 历史unknown保留在账本；规划视图明确它是已核对前写拒绝及对应真实新回执。 */
export function agentGoalAssetRecoveryView(run:AgentRuntimeRun,r:NonNullable<NonNullable<AgentRuntimeRun['goalSupervisor']>['toolReceipts']>[number]){
 const t=run.assetHandleTransactions?.find(t=>t.kind==='legacy-recovery'&&t.phase==='finished'&&t.oldToolReceiptId===r.id);
 if(!t)return r;validateAgentAssetHandleTransactions(run);const {handle:_handle,...args}=r.args;
 return{...r,args,originalArgsRetainedInLedger:true,assetWritePhase:'posthoc-proven-before-asset-reuse-write-stage',recoveredByToolReceiptId:t.reuseReceiptId,sourceAttestationId:t.attestation!.id,historicalUnknownRetained:true};
}
/** 重复的Comfy参数目录只传一次；引用索引与原顺序完整保留，不删模板或参数。 */
export function agentGoalComfyContext(templates: ReturnType<typeof useComfy.getState>['templates']) {
  const parameterSets: Array<Array<{ key: string }>> = [];
  const ref = (params: Array<{ key: string }>) => {
    const keys = params.map(p => ({ key: p.key })), signature = JSON.stringify(keys);
    const old = parameterSets.findIndex(row => JSON.stringify(row) === signature);
    if (old >= 0) return old;
    parameterSets.push(keys); return parameterSets.length - 1;
  };
  return { comfyTemplates: templates.map(t => ({ id: t.id, ...(t.params ? { paramsRef: ref(t.params) } : {}), ...(t.variants ? { variants: t.variants.map(v => ({ id: v.id, ...(v.params ? { paramsRef: ref(v.params) } : {}) })) } : {}) })),
    comfyTemplateContext: { parameterSets, references: '模板及分支的paramsRef索引parameterSets；数组顺序及每个key完整保留，缺省未提供目录不猜测参数。' } };
}

function futureGoalKindAllowed(run:Pick<AgentRuntimeRun,'goal'|'questions'|'localExecutionScope'>,kind:AgentTaskKind):boolean{
  try{assertAgentGoalTaskScope(run,[{kind}]);return true;}catch{return false;}
}
/** 仅投影未来append目录；原计划schema、历史任务、冻结模型及真正执行守卫完整保留。 */
export function agentGoalFutureTaskSchema(run:Pick<AgentRuntimeRun,'goal'|'questions'|'localExecutionScope'>,skillIds:string[],contextIds:string[]):Record<string,unknown>{
  const schema=agentPlanJsonSchema(skillIds,contextIds),properties=schema.properties as Record<string,unknown>,tasks=properties.tasks as Record<string,unknown>,items=tasks.items as {anyOf:Array<{properties:{kind:{const:AgentTaskKind}}}>};
  return projectAgentLocalExecutionTaskSchema(run,{...schema,properties:{...properties,tasks:{...tasks,items:{...items,anyOf:items.anyOf.filter(v=>futureGoalKindAllowed(run,v.properties.kind.const))}}}});
}

function continuationArgsSchema(run:AgentRuntimeRun){
 const stage=agentGoalContinuationStage(run);return stage.action==='apply'?{type:'object',additionalProperties:false,required:['operation','handle'],properties:{operation:{const:'apply'},handle:{const:stage.handle}}}:{type:'object',additionalProperties:false,required:['operation','scope','runId'],properties:{operation:{const:'preview'},scope:{const:'board'},runId:{const:run.id},direction:{enum:['LR','TB']},gap:{type:'number',minimum:32,maximum:400}}};
}
function continuationDecisionSchema(run:AgentRuntimeRun,schema:Record<string,unknown>){
 if(!run.goalContinuationWindow)return schema;const stage=agentGoalContinuationStage(run),variants=(schema.anyOf as Array<any>).filter(v=>v.properties.action.const===(stage.action==='complete'?'complete':'tool')).map(v=>stage.action==='complete'?v:{...v,properties:{...v.properties,tool:{const:'canvas.arrange'},args:continuationArgsSchema(run)}});return{...schema,anyOf:variants};
}
function assertContinuationModel(run:AgentRuntimeRun,card:ModelCard){if(!run.goalContinuationWindow)return;const url=new URL(card.baseUrl??'');if(card.protocol!=='ollama'||run.goalSupervisor?.modelKey!=='w5gKFyrb::qwen3.5:27b'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('有限窗口仅允许原本机27b零费模型');}

/** 实际生产适配器；集成测试仅隔离模型/Store/画布边界，复用本函数和真实总控。 */
export function createAgentGoalSupervisorPorts(id: string, remaining: number, hooks = lifecycleHooks): AgentGoalSupervisorPorts {
  const initial = getAgentRun(id), conversationId = useAgent.getState().conversationId;
  let sourceImageSizes: Record<string, { w: number; h: number }> = {}, assertSourceImagesCurrent = () => {};
  const previousSearchReceipts = new Set((initial.goalSupervisor?.toolReceipts ?? []).filter(r => r.tool === 'assets.search').map(r => r.id));
  const current = () => {
    const run = getAgentRun(id), board = useBoard.getState();assertAgentLocalExecutionScopeLive(run);
    if (!board.loaded || board.activeId !== initial.boardId || run.boardId !== initial.boardId || run.goal !== initial.goal || run.status === "canceled" || run.goalSupervisor?.pauseReason === "user" || initial.conversationId && useAgent.getState().conversationId !== conversationId) throw Error("原目标、画布、对话或用户暂停状态变化");
    if(run.taskDispositions?.length){
      assertAgentTaskDispositionLive(run,{boardId:board.activeId!,conversationId:useAgent.getState().conversationId,nodes:board.nodes,edges:board.edges,runs:useAgentRuns.getState().runs});
      for(const p of run.taskDispositions)for(const source of p.canonical){const t=run.tasks.find(t=>t.id===source.taskId)!,a=t.attempts[t.attempts.length-1];if(agentTaskSignature(run,t)!==a.signature||agentTaskOutputFingerprint(run,t)!==a.outputFingerprint||String(agentTaskNode(run,t).data.result??'')!==a.textOutput)throw Error('已保留合格作品的实际输入或原稿已变化，未继续原处置');}
    }
    for (const task of run.tasks.filter(t => t.status === "succeeded" && t.outputFingerprint)) if (agentTaskOutputFingerprint(run, task) !== task.outputFingerprint) throw Error("原任务产物被手动修改，请先核对，未采用旧产物");
    for (const task of run.tasks.filter(t => agentGoalReworkEligible(run, t.id))) {
      const latest = task.attempts[task.attempts.length - 1];
      if (latest.status === "done" && (agentTaskOutputFingerprint(run, task) !== latest.outputFingerprint || task.inputSignature !== latest.signature || agentTaskSignature(run, task) !== latest.signature)) throw Error("自动返工候选的实际原稿或输入已变化，请先核对，未覆盖用户改稿");
    }
    return run;
  };
  const evidenceGuards=new WeakMap<GoalDeliveryEvidencePacket,(excludeReviewIds?:readonly string[])=>void>();
  const deliveryEvidence=async(run:AgentRuntimeRun,signal=new AbortController().signal)=>{
    signal.throwIfAborted();current();if(!run.goalSupervisor?.manifestFrozen)return;
    // 只复制容器，图片字符串共享原值；JSON 指纹的字面语义保持不变。
    const copy=<T>(v:T):T=>Array.isArray(v)?v.map(x=>copy(x)) as T:v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,copy(x)])) as T:v;
    const same=(a:unknown,b:unknown):boolean=>{
      if(a===b)return true;
      if(typeof a==='string'&&typeof b==='string')return false;
      if(Array.isArray(a)||Array.isArray(b)){if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(!same(a[i],b[i]))return false;return true;}
      if(a&&b&&typeof a==='object'&&typeof b==='object'){
        const entries=(v:object)=>Object.entries(v).filter(([,x])=>x!==undefined&&typeof x!=='function'&&typeof x!=='symbol').sort(([x],[y])=>x.localeCompare(y));
        const x=entries(a),y=entries(b);return x.length===y.length&&x.every(([k,v],i)=>k===y[i][0]&&same(v,y[i][1]));
      }
      return preflightFingerprint(a)===preflightFingerprint(b);
    };
    const peerStamp=()=>preflightFingerprint(useAgentRuns.getState().runs.filter(peer=>peer.id!==run.id&&peer.boardId===run.boardId)),peersBefore=peerStamp();
    const evidenceStartedAt=Date.now(),reviewIdsBefore=new Set(run.goalLifecycle?.reviews.map(r=>r.id)??[]);
    const ledgerBefore=agentGoalDeliveryLedgerFingerprint(run),board=useBoard.getState(),nodes=copy(board.nodes),edges=copy(board.edges),conversation=useAgent.getState().conversationId;
    const ids=new Set(run.tasks.flatMap(t=>t.outputAssetIds)),reuse=[] as ReturnType<typeof readReusedAssetReceipt>[];
    for(const t of run.goalSupervisor.toolReceipts??[])if(t.tool==='assets.reuse'&&t.status==='done')try{const p=readReusedAssetReceipt(run,t.id);ids.add(p.assetId);reuse.push({...p,toolReceiptId:t.id});}catch{/* 不采用无效来源。 */}
    const assets=copy(useAssets.getState().items.filter(a=>ids.has(a.id)&&!a.deletedAt&&!useAssets.getState().trash.some(t=>t.id===a.id))),assetVersions:Record<string,string>={},assetByteHashes:Record<string,string>={},nodeSourceHashes:Record<string,string>={},reuseSourceHashes:Record<string,string>={},taskSources:Record<string,{input:string;output:string;lifecycleSource?:string}>={};
    const nodeView=(ns:typeof nodes)=>ns.map(n=>({id:n.id,type:n.type,data:n.data,position:n.position,parentId:n.parentId,width:n.width,height:n.height})),nodeSnapshot=nodeView(nodes);
    const assertCurrent=(excludeReviewIds:readonly string[]=[])=>{signal.throwIfAborted();const live=current(),b=useBoard.getState(),ledger=agentGoalDeliveryLedgerFingerprint(live,{excludeReviewIds:excludeReviewIds.filter(id=>!reviewIdsBefore.has(id)),reviewsAfter:evidenceStartedAt}),nodesChanged=!same(nodeView(b.nodes),nodeSnapshot);if(ledger!==ledgerBefore||peerStamp()!==peersBefore||b.activeId!==run.boardId||useAgent.getState().conversationId!==conversation||nodesChanged||!same(b.edges,edges)||!same(useAssets.getState().items.filter(a=>ids.has(a.id)&&!a.deletedAt&&!useAssets.getState().trash.some(t=>t.id===a.id)),assets)){
      const changes:string[]=[],different=(a:unknown,b:unknown)=>!same(a,b);
      if(ledger!==ledgerBefore)changes.push('[ledger]');
      if(peerStamp()!==peersBefore)changes.push('[peers]');
      if(b.activeId!==run.boardId)changes.push('[board]');
      if(useAgent.getState().conversationId!==conversation)changes.push('[conversation]');
      if(nodesChanged){
        const fields=new Set<string>(),changedIds:string[]=[];
        for(const id of new Set([...nodes.map(n=>n.id),...b.nodes.map(n=>n.id)])){
          const before=nodes.find(n=>n.id===id),after=b.nodes.find(n=>n.id===id),local:string[]=[];
          if(!before||!after)local.push(!before?'added':'removed');
          else {
            for(const key of ['type','position','parentId','width','height'] as const)if(different(before[key],after[key]))local.push(key);
            for(const key of new Set([...Object.keys(before.data),...Object.keys(after.data)]))if(different(before.data[key],after.data[key]))local.push(`data.${key}`);
          }
          if(local.length){changedIds.push(id);local.forEach(key=>fields.add(key));}
        }
        if(!changedIds.length)fields.add('order');
        changes.push(`[nodes:${changedIds.slice(0,5).join(',')}:${[...fields].join(',')}]`);
      }
      if(different(b.edges,edges))changes.push('[edges]');
      if(different(useAssets.getState().items.filter(a=>ids.has(a.id)&&!a.deletedAt&&!useAssets.getState().trash.some(t=>t.id===a.id)),assets))changes.push('[assets]');
      const detail=changes.join(' ');if(import.meta.env?.DEV)console.debug('完整证据来源变化',detail);
      throw Error('完整证据读取期间原账本/节点/资产来源变化 '+detail);
    }};
    // 静态任务也核对画布落点；能否作为交付候选仍由证据构造器判定。
    for(const t of run.tasks)if(t.status==='succeeded'&&!isAgentTaskDisposed(run,t.id))try{const input=agentTaskSignature(run,t),output=agentTaskOutputFingerprint(run,t);taskSources[t.id]={input,output,lifecycleSource:preflightFingerprint({input,output,goal:run.goal,models:agentRunModelsSignature(run),assets:useAssets.getState().items.filter(a=>t.outputAssetIds.includes(a.id)).map(a=>({id:a.id,path:a.path,boardId:a.boardId,owner:a.agentRun,deletedAt:a.deletedAt}))})};}catch{/* 缺失节点保持未核验。 */}
    for(const a of assets){assetVersions[a.id]=await reuseAssetVersion(a);assertCurrent();try{if(localAssetPath(a.path)){const bytes=await fetchBytes(a.path,{maxBytes:256*1024*1024,assertCurrent});assetByteHashes[a.id]=await reuseHashBytes(bytes.bytes);}assertCurrent();}catch(error){assertCurrent();delete assetByteHashes[a.id];}}
    for(const p of reuse){const a=assets.find(a=>a.id===p.assetId);if(a)reuseSourceHashes[p.toolReceiptId!]=p.kind==='text'?await reuseHashBytes(new TextEncoder().encode(a.prompt??'')):assetByteHashes[p.assetId];const n=nodes.find(n=>n.id===p.nodeId);if(n)nodeSourceHashes[p.nodeId]=await reuseHashBytes(new TextEncoder().encode(String(p.kind==='text'?n.data.text??'':n.data.src??'')));assertCurrent();}
    assertCurrent();const packet=buildAgentGoalDeliveryEvidence(run,{boardId:run.boardId,conversationId:conversation,nodes,edges,assets,assetVersions,assetByteHashes,nodeSourceHashes,reuseSourceHashes,taskSources,runs:useAgentRuns.getState().runs});if(packet)evidenceGuards.set(packet,assertCurrent);return packet;
  };
  const assetHost=assetHandleHost(id,current),layoutPreviews=new Map<string,AbortSignal>();
  // 历史请求按自身回执核验，不与当前目录整体比较；只为新请求追加展示字段。
  const catalog = (run=current()):Array<{id:string;risk:string;description:string;inputSchema:Record<string,unknown>;category?:CapabilityMeta['category'];costClass?:CapabilityMeta['costClass']}> => run.goalContinuationWindow?(agentGoalContinuationStage(run).action==='complete'?[]:allowedTools().filter(c=>c.id==='canvas.arrange').map(c=>({id:c.id,risk:c.risk,description:c.description,inputSchema:continuationArgsSchema(run),category:c.meta?.category,costClass:c.meta?.costClass}))):[...((()=>{return [textReader,capabilityReader].filter(reader=>{try{assertAgentLocalExecutionTool(run,reader.id);return true;}catch{return false;}});})()), ...allowedTools().filter(c=>{try{assertAgentLocalExecutionTool(run,c.id);return c.id!=='comfy.template_list'||futureGoalKindAllowed(run,'comfy');}catch{return false;}}).map(c => ({ id: c.id, risk: c.risk, description: c.description, inputSchema: c.inputSchema, category: c.meta?.category, costClass: c.meta?.costClass }))];
  return {
    get: () => getAgentRun(id), change: fn => changeAgentRun(id, fn), ...hooks, estimateCost: estimateAgentCostLimit, estimateCalls: estimateAgentCallLimit, deliveryEvidence,assertDeliveryEvidenceCurrent:(packet,excludeReviewIds)=>{const guard=evidenceGuards.get(packet);if(!guard)throw Error('完整证据包不是本Host实际核对的当前来源');guard(excludeReviewIds);},
    beforeDecision: async (run, signal) => {
      current();
      // 人工操作沿用总控提问；在质量恢复前停下，不能把口头回答当真实输出。
      if (run.tasks.some(t => !t.manualMedia && (['videoDub', 'sceneComposite'].includes(t.kind) || t.kind === 'imageEdit' && t.data.operation === 'mark'))) {
        const { prepareAgentManualMediaQuestion } = await import('./manualMedia');
        const prepared = await prepareAgentManualMediaQuestion(run, signal); signal.throwIfAborted();
        if (prepared) {
          prepared.assertCurrent();
          await changeAgentRun(id, live => {
            prepared.assertCurrent();
            if (live.revision !== run.revision || live.goalSupervisor?.question?.id !== run.goalSupervisor?.question?.id || live.tasks.find(t => t.id === prepared.task.id)?.manualMedia) throw Error('准备人工操作期间原任务已变化');
            return { ...live, status: 'waiting_approval', authorization: undefined, tasks: live.tasks.map(t => t.id === prepared.task.id ? prepared.task : t), goalSupervisor: { ...live.goalSupervisor!, phase: 'waiting_user', question: prepared.question, stopReason: prepared.question.text, updatedAt: Date.now() } };
          });
          return;
        }
      }
      const prepared = await hooks.beforeDecision?.(current(), signal);
      if (prepared?.reworked || prepared?.blocked) return prepared;
      const live = current(), demand = selectAgentCapabilityKinds(agentGoalObservation(live));
      sourceImageSizes = {}; assertSourceImagesCurrent = () => {};
      if (demand.some(kind => ['enhanceLocal', 'vectorize', 'imageEdit'].includes(kind))) {
        const { readCanvasNodeOutput } = await import('./bridge'); signal.throwIfAborted();
        const ids = [...new Set([...Object.keys(live.contextSignatures ?? {}), ...live.tasks.flatMap(t => t.inputs)])].filter(nid => readCanvasNodeOutput(nid).images.length === 1);
        const stamp = () => preflightFingerprint(ids.map(nid => ({ node: useBoard.getState().nodes.find(n => n.id === nid), images: readCanvasNodeOutput(nid).images })));
        const before = stamp();
        assertSourceImagesCurrent = () => { signal.throwIfAborted(); current(); if (stamp() !== before) throw Error('读取图片尺寸期间来源已变化，未提交旧尺寸'); };
        sourceImageSizes = await (await import('./derivedPlanContext')).agentPlanSourceImageSizes(ids, nid => readCanvasNodeOutput(nid).images, signal);
        assertSourceImagesCurrent();
      }
      return prepared;
    },
    model: () => { const run = current(), card = exactAgentModel("chat", run.goalSupervisor!.modelKey); assertContinuationModel(run,card);return { key: `${card.id}::${card.model}`, signature: agentRunModelsSignature(run), estimatedCost: supervisorEstimate(card) }; },
    observation: run => {
      current(); const ids = new Set(run.tasks.flatMap(t => t.outputAssetIds));
      const skills = useSkills.getState().skills.filter(s => s.enabled && s.source === "builtin" && s.id.startsWith("builtin-agent-"));
      const modelScope = scopeAgentGoalModelRegistry(agentModelRegistry().filter(c=>!run.localExecutionScope||c.role==='chat'&&c.key===run.localExecutionScope.policy.chatModelKey), run, agentGoalModelPreferences(run, useAgent.getState()), agentGoalProhibitedKinds([run.localExecutionScope?.originalGoal??run.goal, ...run.questions.filter(q => q.answer).map(q => q.answer!)].join('\n')));
      const observation = agentGoalObservation(run);
      // 与未来任务 schema 共用范围守卫；摘要也不能广告被禁止的派生种类。
      const derivedKinds = (Object.keys(AGENT_DERIVED_CAPABILITIES) as Array<keyof typeof AGENT_DERIVED_CAPABILITIES>).filter(kind=>futureGoalKindAllowed(run,kind));
      const derivedTaskKinds = Object.fromEntries(Object.entries(observation.derivedTaskKinds).filter(([kind])=>derivedKinds.some(allowed=>allowed===kind)||kind==='dependency'&&derivedKinds.length>0));
      const continuation=run.goalContinuationWindow?{id:run.goalContinuationWindow.id,stage:agentGoalContinuationStage(run),bounds:agentGoalContinuationBounds(run),originalLimits:run.limits,originalRawPrefix:14,maxNewCalls:5,maxAutomaticCorrections:1,allowedActions:[agentGoalContinuationStage(run).action],protocol:"有本轮deliveryEvidence时按assessment子格式判断各项，否则填写旧coverage；均须通过共享交付门；本窗口禁止新任务、审核或生成。"}:undefined;
      return { ...observation,derivedTaskKinds,sourceImageSizes,...(run.localExecutionScope?{localExecutionScope:agentLocalExecutionScopeSummary(run)}:{}),...(continuation?{continuationWindow:continuation}:{}), tools: observation.tools?.map(r => {
        const view=r.tool === 'assets.search' ? agentGoalAssetSearchView(r,previousSearchReceipts.has(r.id)||Date.now()-r.at>=600000) : agentGoalAssetRecoveryView(run,r);
        if(!isAgentGoalToolReceiptProvenNotDispatched(run,r))return view;
        const proof=run.goalSupervisor!.toolPreflightReconciliations!.find(p=>p.toolReceiptId===r.id)!;
        return {...view,dispatch:{state:'not-dispatched',source:proof.source,error:proof.error,proofId:proof.id}};
      }),
        toolDispatchProtocol: 'not-dispatched表示程序已证明该调用在参数校验阶段被拒、从未执行；不要询问用户其状态，按error修正参数后重新调用。例如canvas.arrange先preview，再用返回的handle执行apply。',
        assetHandleProtocol: '原目标与历史搜索回执中的handle仅供历史核对，不是本轮授权。expired_previous_host表示本Host启动前已有的搜索，本Host在采用明确旧复用意图时会先真实刷新同查询、同ID、同源并保存新参数；不要把旧handle重新列作可用目录。current_host_search仅表示本Host内新增搜索，不等于搜索已成功或句柄始终有效；仅使用真实成功结果，仍受同一signal、10分钟缓存期限及资产/对话/画布/项目来源变化检查，失效须重新搜索。原搜索与已完成复用回执均保留，不把重新搜索当作已复用。',
        ...agentPlanningModelContext(modelScope.registry), modelSelectionScope: modelScope.modelSelectionScope,
        taskSchema: run.goalContinuationWindow?{type:"object",properties:{tasks:{type:"array",maxItems:0}}}:agentGoalFutureTaskSchema(run,skills.map(s => s.id), Object.keys(run.contextSignatures ?? {})),
        skills: skills.map(s => ({ id: s.id, name: s.name })), ...agentGoalComfyContext(!run.goalContinuationWindow&&futureGoalKindAllowed(run,'comfy')?useComfy.getState().templates.filter(t=>!run.localExecutionScope||run.localExecutionScope.policy.comfyTemplateIds.includes(t.id)):[]),
        assets: useAssets.getState().items.filter(a => ids.has(a.id) && !a.deletedAt).map(a => ({ id: a.id, kind: a.kind, name: a.name, nodeId: a.nodeId, attemptId: a.agentRun?.attemptId })),
        nodes: run.tasks.map(t => { const n = agentTaskNode(run, t); return { id: n.id, type: n.type, name: n.data.name }; }) };
    },
    toolCatalog: () => compactAgentGoalCatalog(catalog()),
    callModel: async (request, signal) => {
      const run = structuredClone(current()), revision = run.revision, card = structuredClone(exactAgentModel("chat", run.goalSupervisor!.modelKey));
      assertContinuationModel(run,card);
      const skills = useSkills.getState().skills.filter(s => s.enabled && s.source === "builtin" && s.id.startsWith("builtin-agent-"));
      const advertised=expandAgentGoalEvidenceView(JSON.parse(request.user).deliveryEvidence, agentGoalContextTextSources(run));
      const evidence=advertised?await deliveryEvidence(run,signal):undefined;
      if(advertised&&(request.user.length>60000||!evidence||preflightFingerprint(advertised)!==preflightFingerprint(evidence)))throw Error('本轮归档完整证据包过长或与当前来源不符');
      const jsonSchema = (card.protocol === "ollama" || card.protocol === "codex") ? continuationDecisionSchema(run,agentGoalDecisionJsonSchema(run, agentGoalFutureTaskSchema(run,skills.map(s => s.id), Object.keys(run.contextSignatures ?? {})), catalog(run),evidence)) : undefined;
      const latest=current(),freshCard=exactAgentModel('chat',latest.goalSupervisor!.modelKey);signal.throwIfAborted();
      if(latest.goalSupervisor!.modelKey!==run.goalSupervisor!.modelKey||latest.goalSupervisor!.modelsSignature!==run.goalSupervisor!.modelsSignature||agentRunModelsSignature(latest)!==run.goalSupervisor!.modelsSignature||preflightFingerprint(freshCard)!==preflightFingerprint(card)||supervisorEstimate(freshCard)!==supervisorEstimate(card))throw Error('证据读取后原模型配置/身份/估价已变化，未提交');
      assertContinuationModel(latest,freshCard);
      assertSourceImagesCurrent();
      const response = await chatStream(card, [{ role: "user", text: safeAgentText(request.user, 60000) }], { system: request.system, signal, disableThinking: true, ollamaNumPredict: 4096, ollamaHeaderTimeoutMs: clampAgentGoalOllamaHeaderTimeout(remaining), ...(jsonSchema ? { jsonSchema } : {}) });
      signal.throwIfAborted(); if (current().revision !== revision) throw Error("总控响应期间原目标版本变化");
      return safeAgentText(response.text, 30000);
    },
    prepareTool:async(run,tool,args,signal)=>{
      current();assertAgentLocalExecutionToolArgs(run,tool,args);const localGuard=(effective=args)=>{const live=current();assertAgentLocalExecutionToolArgs(live,tool,effective);};if(run.goalContinuationWindow)assertAgentGoalContinuationDecision(run,{action:'tool',tool,args});if(tool!=='assets.reuse')return{args,...(run.localExecutionScope?{assertCurrent:localGuard}:{})};
      const old=(run.goalSupervisor?.toolReceipts??[]).filter(r=>r.tool==='assets.search'&&r.status==='done'&&r.result?.kind==='done'&&Array.isArray((r.result.data as {assets?:unknown})?.assets)&&((r.result.data as {assets:Array<{handle?:unknown}>}).assets).some(a=>a.handle===args.handle));
      if(!old.some(r=>previousSearchReceipts.has(r.id)||Date.now()-r.at>=600000))return{args,...(run.localExecutionScope?{assertCurrent:localGuard}:{})};
      const prepared=await assetHost.prepare(args,signal);return{...prepared,assertCurrent:()=>{localGuard(prepared.args);prepared.assertCurrent?.();}};
    },
    executeTool: async (_run, tool, args, signal) => {
      signal.throwIfAborted(); const run = current();assertAgentLocalExecutionToolArgs(run,tool,args);
      if(run.goalContinuationWindow){assertAgentGoalContinuationDecision(run,{action:'tool',tool,args});if(args.operation==='apply'&&layoutPreviews.get(String(args.handle))!==signal)throw Error('采用必须绑定本Host同signal真实预览');}
      if (tool === "canvas.arrange" && agentGoalProhibitedKinds([run.localExecutionScope?.originalGoal??run.goal, ...run.questions.filter(q => q.answer).map(q => q.answer!)].join("\n")).has("layout")) return { kind: "blocked", reason: "原目标或真实补答明确禁止调整画布布局" };
      if (Object.keys(args).some(k => /confirmed|authorization|apiKey|token/i.test(k))) return { kind: "blocked", reason: "模型参数不能授予确认、费用或任意工具权限" };
      if (tool === "goal.read_output") {
        return readAgentGoalTaskOutput(run, args, task => String(agentTaskNode(run, task).data.result ?? ""), safeAgentText);
      }
      if (tool === 'goal.read_capability') {
        const skills = useSkills.getState().skills.filter(s => s.enabled && s.source === 'builtin' && s.id.startsWith('builtin-agent-'));
        return readAgentCapability(args, agentGoalFutureTaskSchema(run, skills.map(s => s.id), Object.keys(run.contextSignatures ?? {})), catalog(run), agentGoalObservation(run).derivedTaskKinds);
      }
      const def = allowedTools().find(c => c.id === tool);
      if (!def || def.risk === "spend") return { kind: "blocked", reason: "该工具不在总控当前权限目录；生成须经原DAG预算及确认" };
      let contextualArgs=args;
      if(tool==='canvas.arrange'&&args.scope==='board'&&args.operation!=='apply'&&requiresSemanticCanvasSections(run)){
        if(args.runId!==undefined&&args.runId!==run.id)return{kind:'blocked',reason:'整画布语义排版必须绑定当前原目标，不能采用其它runId'};
        if(args.runId===undefined)contextualArgs={...args,runId:run.id};
      }
      const result = await executeCapability(tool, contextualArgs, { channel: "assistant", boardId: run.boardId, selectedNodeIds: useBoard.getState().nodes.filter(n => n.selected).map(n => n.id), projectId: run.directorBinding?.projectId, signal });
      signal.throwIfAborted(); current(); if(run.goalContinuationWindow&&args.operation==='preview'&&result.kind==='done'){const h=(result.data as{handle?:unknown})?.handle;if(typeof h==='string')layoutPreviews.set(h,signal);}
      if (def.risk === "write" && result.kind === "error") {
        if(result.phase==='validate')return{kind:'blocked',reason:`工具参数未通过校验，未执行：${result.error}`};
        if(result.phase==='precondition')return{kind:'blocked',reason:`工具前置条件未满足，未执行：${result.error}`};
        throw Error(`工具写入结果需核对：${result.error}`);
      } return result;
    },
    validateAppendTasks: async (run, tasks, signal) => {
      current(); const enhancements = [...tasks.filter(t => t.kind === 'enhanceLocal'), ...agentPendingEnhanceTasks(run)];
      const { readCanvasNodeOutput } = await import('./bridge');
      const sourceNodeIds = Object.fromEntries(run.tasks.filter(t => t.nodeId).map(t => [t.id, t.nodeId!]));
      const ids = [...new Set(enhancements.flatMap(t => [...t.inputs, ...t.dependsOn.filter(id => Object.prototype.hasOwnProperty.call(sourceNodeIds, id))]))], stamp = () => preflightFingerprint(ids.map(nid => ({ node: useBoard.getState().nodes.find(n => n.id === nid), output: readCanvasNodeOutput(sourceNodeIds[nid] ?? nid).images }))), before = stamp();
      const imageSizes = await (await import('./derivedPlanContext')).agentDerivedPlanImageSizes(enhancements, nid => readCanvasNodeOutput(nid).images, signal, sourceNodeIds);
      signal.throwIfAborted(); if (stamp() !== before) throw Error('追加校验期间图片来源变化');
      const requirements = agentEnhanceRequirements(agentEffectiveGoal(run), run.goalSupervisor?.deliverables.map(d => d.sourceText), Object.keys(run.contextSignatures ?? {}).filter(nid => readCanvasNodeOutput(nid).images.length === 1));
      for (const task of enhancements) {
        const source = imageSizes[task.inputs[0] ?? task.dependsOn[0]];
        if (source) getAgentDerivedCapability('enhanceLocal')!.validateSource!(task.data, source);
        assertAgentEnhanceRequirement(task.data, source, requirements, task.inputs[0] ?? task.dependsOn[0]);
      }
      assertAgentEnhancePlanCoverage([...run.tasks, ...tasks], requirements, { imageSizes, historicalTaskIds: run.tasks.map(t => t.id), existingRun: run });
      signal.throwIfAborted(); if (current().revision !== run.revision) throw Error('追加校验期间原版本变化');
    },
    appendTasks: async (run, tasks, signal) => { current(); const runtime = await import("./runtime");signal.throwIfAborted();if(current().revision!==run.revision)throw Error('追加准备期间原版本变化'); await runtime.appendAgentGoalTasks(run.id, run.revision, tasks, signal); },
    reworkTask: async (run, taskId, instruction, signal, fixScope) => { current(); const runtime = await import("./runtime"); signal.throwIfAborted(); current(); await runtime.reworkAgentGoalTask(run.id, taskId, instruction, signal, fixScope); },
    executeBatch: async (run, signal, rootTaskIds) => { current(); const runtime = await import("./runtime");signal.throwIfAborted();if(current().revision!==run.revision)throw Error('批次准备期间原版本变化'); await runtime.startAgentGoalBatch(run.id, signal,rootTaskIds); },
    verifyDelivery: hooks.verifyDelivery ?? (async () => ({ ok: false, reason: "真实文件与质量交付门尚未绑定，任务产出不能冒认目标完成" })),
  };
}

function supervisorEstimate(card: ModelCard): number | null {
  if (["ollama", "llamacpp", "codex"].includes(card.protocol)) return 0;
  const price = unitPriceFor(card.model);
  if (price.perIn1K === undefined || price.perOut1K === undefined) return null;
  // 有界上下文约16K输入 + 4K输出；实际仍只是本地估价，不冒充账单。
  return estimateCost(card.model, { inTok: 16384, outTok: 4096 });
}

/** 生产总控只复用原chatStream、Run Store、Canvas Bridge和Scheduler。 */
export async function continueAgentGoalSupervision(id: string, externalSignal?: AbortSignal): Promise<void> {
  return trackRunCommand('目标调度',{scope:'global',editView:'assistant'},async()=>{
  await loadAgentRuns();
  const initial = getAgentRun(id);
  if (!initial.goalSupervisor?.enabled) return;
  const existing = flights.get(id); if (existing) return existing.promise;
  const controller = new AbortController();
  const abort = () => controller.abort(externalSignal?.reason ?? Error("原目标已停止"));
  if (externalSignal?.aborted) abort(); else externalSignal?.addEventListener("abort", abort, { once: true });
  const remaining = Math.max(1, initial.limits.timeoutMs - (initial.elapsedMs ?? 0));
  const timer = setTimeout(() => controller.abort(Error("持久目标达到原总时限")), remaining);
  const started = Date.now();
  const promise = (async () => {
    const runtime = await import("./runtime");
    await runtime.withAgentGoalRunOwnership(id, controller.signal, async signal => {
      const legacy = getAgentRun(id).goalSupervisor;
      if (legacy?.question?.answer && !legacy.answerHistory?.some(q => q.id === legacy.question!.id)) {
        await changeAgentRun(id, run => {
          const g = run.goalSupervisor!, answered = structuredClone(g.question!), history = [...(g.answerHistory ?? []), answered];
          if (answered.requirementChange === false) return { ...run, goalSupervisor: { ...g, answerHistory: history } };
          const questions = [...run.questions.filter(q => q.id !== answered.id), answered], source = agentEffectiveGoal({ ...run, questions });
          if (source.length > 12000) throw Error("旧关键回答与原目标超过长度上限，未截断早期约束");
          return { ...run, questions, contentPolicy: agentContentPolicy(source), goalSupervisor: { ...g, answerHistory: history } };
        });
      }
      await runAgentGoalSupervisor(createAgentGoalSupervisorPorts(id, remaining), signal);
    });
  })().finally(async () => {
    clearTimeout(timer); externalSignal?.removeEventListener("abort", abort); flights.delete(id);
    // Scheduler另记批次耗时；这里只补总控/工具实际占用的剩余时间，避免跨回答重置时限。
    await changeAgentRun(id, run => ({ ...run, elapsedMs: Math.min(run.limits.timeoutMs, Math.max(run.elapsedMs ?? 0, (initial.elapsedMs ?? 0) + Date.now() - started)) }));
  });
  flights.set(id, { controller, promise }); return promise;

  });
}

/** 关键回答只续原目标，不重规划、不创建新run或新资产。 */
export async function answerAgentPersistentGoal(id: string, questionId: string, answer: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (!answer.trim() || answer.length > 2400) throw Error("关键回答为空或过长");
  const run = getAgentRun(id), goal = run.goalSupervisor;
  if (useBoard.getState().activeId !== run.boardId || run.conversationId && useAgent.getState().conversationId !== run.conversationId) throw Error("关键回答不属于当前原画布或对话");
  if (!goal || goal.phase !== "waiting_user" || goal.question?.id !== questionId || goal.question.answer) throw Error("原持久目标没有该待答问题");
  const manual = run.tasks.some(t => t.manualMedia?.questionId === questionId)
    ? await (await import('./manualMedia')).acceptAgentManualMediaAnswer(run, questionId, answer.trim(), signal) : undefined;
  signal?.throwIfAborted();
  await (await import('./multiStepHuman')).answerAgentMultiQuestion(run, questionId, answer);
  signal?.throwIfAborted();
  await changeAgentRun(id, current => {
    const g = current.goalSupervisor;
    if (current.revision !== run.revision || g?.question?.id !== questionId || g.phase !== "waiting_user") throw Error("回答问题期间原目标已变化");
    if (useBoard.getState().activeId !== run.boardId || run.conversationId && useAgent.getState().conversationId !== run.conversationId || manual && preflightFingerprint(current.tasks) !== preflightFingerprint(run.tasks)) throw Error('核对人工结果期间原任务、画布或对话已变化');
    const answered = { ...g.question!, answer: answer.trim() }, history = [...(g.answerHistory ?? []), answered];
    if (history.some((q, i) => history.findIndex(other => other.id === q.id) !== i)) throw Error("同一关键问题不能重复回答或覆盖");
    // 操作回答仅入历史；后续需求回答也只汇入真正的需求历史，旧记录缺省沿用原规则。
    let requirements: Pick<AgentRuntimeRun, "questions" | "contentPolicy"> | undefined;
    if (answered.requirementChange !== false) {
      const changes = history.filter(q => q.requirementChange !== false), prior = current.questions.filter(q => !changes.some(a => a.id === q.id));
      if (current.questions.some(q => changes.some(a => a.id === q.id && q.answer && q.answer !== a.answer))) throw Error("不能改写已有真实用户回答");
      const questions = [...prior, ...changes], source = agentEffectiveGoal({ ...current, questions });
      if (source.length > 12000) throw Error("累计原目标与真实回答超过12000字，未截断早期约束");
      requirements = { questions, contentPolicy: agentContentPolicy(source) };
    }
    if (manual && current.tasks.some(t => t.manualMedia?.questionId === questionId && t.manualMedia.status !== 'waiting')) throw Error('人工完成状态已变化，未重复采用');
    const canceledManual = manual?.tasks.some(t => t.manualMedia?.questionId === questionId && t.manualMedia.status === 'canceled');
    return { ...current, ...requirements, ...(manual ? { tasks: current.tasks.map(t => manual.tasks.find(n => n.id === t.id)?.manualMedia?.questionId === questionId ? manual.tasks.find(n => n.id === t.id)! : t) } : {}), status: "paused", ...(current.goalLifecycle ? { goalLifecycle: { ...current.goalLifecycle, pauseReason: "none" as const } } : {}), goalSupervisor: { ...g, answerHistory: history, phase: canceledManual ? 'stopped' : "ready", ...(canceledManual ? { autoResume: false, pauseReason: 'user', stopReason: '本次操作已取消，已保留已有成果' } : { stopReason: undefined }), question: answered, updatedAt: Date.now() },
      events: [...current.events, { id: crypto.randomUUID(), at: Date.now(), type: "goal-supervisor", message: canceledManual ? '本次操作已取消，已保留已有成果' : "已保存关键回答，继续同一原目标；未新建任务或重发未知请求" }].slice(-500) };
  });
  await continueAgentGoalSupervision(id, signal);
}

/** 只追加可证明未提交的本机预检证据；保留原终态和预算，不自动启动。 */
export async function reconcileAgentGoalOllamaPreflight(id: string, receiptId: string, signal?: AbortSignal): Promise<AgentGoalPreflightReconciliation> {
  const ownedSignal = signal ?? new AbortController().signal; ownedSignal.throwIfAborted();
  if (typeof receiptId !== 'string' || !receiptId || receiptId.length > 128 || flights.has(id)) throw Error('原回执身份无效或原总控仍在执行，不能并发核对');
  await loadAgentRuns(); ownedSignal.throwIfAborted();
  const initial = structuredClone(getAgentRun(id)), original = preflightFingerprint(initial);
  const scope = () => {
    const board = useBoard.getState(); if (!board.loaded || !initial.goalSupervisor) throw Error('原画布或持久目标尚未加载');
    return { boardId: board.activeId, conversationId: useAgent.getState().conversationId, modelsSignature: agentRunModelsSignature(initial), card: exactAgentModel('chat', initial.goalSupervisor.modelKey) };
  };
  const check = (run: AgentRuntimeRun, s: AbortSignal) => {
    s.throwIfAborted(); if (preflightFingerprint(run) !== original) throw Error('预检核对期间原run、回执、时限或范围已经变化');
    return assertAgentGoalOllamaPreflightSource(run, receiptId, scope());
  };
  check(initial, ownedSignal); let saved: AgentGoalPreflightReconciliation | undefined;
  const runtime = await import('./runtime');
  await runtime.withAgentGoalRunOwnership(id, ownedSignal, async s => {
    check(getAgentRun(id), s);
    await changeAgentRun(id, run => {
      const { receipt } = check(run, s), goal = run.goalSupervisor!;
      if (isAgentGoalReceiptProvenUnsubmitted(run, receipt)) { saved = goal.preflightReconciliations!.find(p => p.receiptId === receiptId); return run; }
      saved = createAgentGoalOllamaPreflightProof(run, receiptId, scope(), Date.now());
      return { ...run, goalSupervisor: { ...goal, preflightReconciliations: [...(goal.preflightReconciliations ?? []), saved], ...(goal.pauseReason === 'unknown' ? { pauseReason: 'error' as const } : {}) } };
    });
  });
  if (!saved) throw Error('原本机预检证明未保存'); return structuredClone(saved);
}

/** 真人显式核对原reader同步拒绝；只追加证明，不清unknown、不重放决定或自动继续。 */
export async function reconcileAgentGoalReadOutputPreflight(id: string, toolReceiptId: string, signal?: AbortSignal): Promise<AgentGoalToolPreflightReconciliation> {
  const ownedSignal = signal ?? new AbortController().signal; ownedSignal.throwIfAborted();
  if (typeof toolReceiptId !== 'string' || !toolReceiptId || toolReceiptId.length > 128 || flights.has(id)) throw Error('原工具回执无效或总控仍在执行，不能并发核对');
  await loadAgentRuns(); ownedSignal.throwIfAborted();
  const initial = structuredClone(getAgentRun(id)), original = preflightFingerprint(initial);
  const scope = () => {
    const board = useBoard.getState(); if (!board.loaded || !initial.goalSupervisor) throw Error('原画布或目标未加载');
    return { boardId: board.activeId, conversationId: useAgent.getState().conversationId, modelsSignature: agentRunModelsSignature(initial), card: exactAgentModel('chat', initial.goalSupervisor.modelKey) };
  };
  const check = (run: AgentRuntimeRun, s: AbortSignal) => {
    s.throwIfAborted(); if (preflightFingerprint(run) !== original) throw Error('核对期间原run、工具回执、预算或范围已变化');
    return assertAgentGoalReadOutputPreflightSource(run, toolReceiptId, scope());
  };
  check(initial, ownedSignal); let saved: AgentGoalToolPreflightReconciliation | undefined;
  const runtime = await import('./runtime');
  await runtime.withAgentGoalRunOwnership(id, ownedSignal, async s => {
    check(getAgentRun(id), s);
    await changeAgentRun(id, run => {
      const { tool } = check(run, s), goal = run.goalSupervisor!;
      if (isAgentGoalToolReceiptProvenNotDispatched(run, tool)) { saved = goal.toolPreflightReconciliations!.find(p => p.toolReceiptId === toolReceiptId); return run; }
      saved = createAgentGoalReadOutputPreflightProof(run, toolReceiptId, scope(), Date.now());
      return { ...run, goalSupervisor: { ...goal, toolPreflightReconciliations: [...(goal.toolPreflightReconciliations ?? []), saved] } };
    });
  });
  if (!saved) throw Error('reader原未派发证明未保存'); return structuredClone(saved);
}

/** 真人显式复验原写工具校验拒绝；只追加未派发证明，不重放、不清unknown、不自动继续。 */
export async function reconcileAgentGoalToolValidationPreflight(id:string,toolReceiptId:string,signal?:AbortSignal):Promise<AgentGoalToolPreflightReconciliation>{
  const ownedSignal=signal??new AbortController().signal;ownedSignal.throwIfAborted();
  if(typeof toolReceiptId!=='string'||!toolReceiptId||toolReceiptId.length>128||flights.has(id))throw Error('原工具回执无效或总控仍在执行，不能并发核对');
  await loadAgentRuns();ownedSignal.throwIfAborted();
  const initial=structuredClone(getAgentRun(id)),original=preflightFingerprint(initial);
  const scope=()=>{
    const board=useBoard.getState(),tool=initial.goalSupervisor?.toolReceipts?.find(r=>r.id===toolReceiptId),capability=allowedTools().find(c=>c.id===tool?.tool);
    if(!board.loaded||!initial.goalSupervisor||!capability)throw Error('原画布、目标或当前工具目录未就绪');
    return{boardId:board.activeId,conversationId:useAgent.getState().conversationId,modelsSignature:agentRunModelsSignature(initial),card:exactAgentModel('chat',initial.goalSupervisor.modelKey),capability};
  };
  const check=(run:AgentRuntimeRun,s:AbortSignal)=>{
    s.throwIfAborted();if(preflightFingerprint(run)!==original)throw Error('核对期间原run、回执、预算或范围已变化');
    const result=assertAgentGoalToolValidationPreflightSource(run,toolReceiptId,scope());
    s.throwIfAborted();if(preflightFingerprint(run)!==original||preflightFingerprint(getAgentRun(id))!==original)throw Error('复验期间原run已经变化');
    return result;
  };
  check(initial,ownedSignal);let saved:AgentGoalToolPreflightReconciliation|undefined;
  const runtime=await import('./runtime');
  await runtime.withAgentGoalRunOwnership(id,ownedSignal,async s=>{
    check(getAgentRun(id),s);
    await changeAgentRun(id,run=>{
      const {tool}=check(run,s),goal=run.goalSupervisor!;
      if(isAgentGoalToolReceiptProvenNotDispatched(run,tool)){saved=goal.toolPreflightReconciliations!.find(p=>p.toolReceiptId===toolReceiptId);return run;}
      saved=createAgentGoalToolValidationPreflightProof(run,toolReceiptId,scope(),Date.now());check(run,s);
      return{...run,goalSupervisor:{...goal,toolPreflightReconciliations:[...(goal.toolPreflightReconciliations??[]),saved]}};
    });
  });
  if(!saved)throw Error('原工具校验未派发证明未保存');return structuredClone(saved);
}

/** 真人显式继续已知暂停/系统停止；仍在原所有权内，调用、轮数、费用和产物不重置。 */
export async function resumeAgentPersistentGoal(id: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted(); await loadAgentRuns(); signal?.throwIfAborted();
  const run = getAgentRun(id), ownedSignal = signal ?? new AbortController().signal;
  const check = (r: AgentRuntimeRun, currentSignal = ownedSignal) => {
    currentSignal.throwIfAborted(); const board = useBoard.getState();
    if (!board.loaded || r.revision !== run.revision || r.boardId !== run.boardId || r.goal !== run.goal || r.goalSupervisor?.pauseReason !== run.goalSupervisor?.pauseReason) throw Error("继续前原目标已变化");
    const reason = agentKnownGoalResumeBlockReason(r, { boardId: board.activeId, conversationId: useAgent.getState().conversationId });
    if (reason) throw Error(reason);
  };
  check(run);
  const runtime = await import("./runtime");
  await runtime.withAgentGoalRunOwnership(id, ownedSignal, async continuingSignal => {
    check(getAgentRun(id), continuingSignal);
    await changeAgentRun(id, r => {
      check(r, continuingSignal);
      const board=useBoard.getState(),assets=useAssets.getState();
      const recovered=assets.loaded?withdrawAgentUnlandedAppend(r,{boardId:board.activeId,nodes:board.nodes,edges:board.edges,assets:[...assets.items,...(assets.trash??[])],runs:useAgentRuns.getState().runs}):r;
      return recovered;
    });
    await changeAgentRun(id, r => {
      check(r, continuingSignal);
      const g = r.goalSupervisor!, prior = g.decisionAbandonments ?? [];
      // 在清除用户暂停前确认旧无标记决定；不借此改写原unknown或预检未提交证明。
      const abandoned = g.receipts.filter(receipt => receipt.status === 'unknown' && !receipt.abandoned && !prior.some(p => p.receiptId === receipt.id)
        && !agentGoalReceiptHasPendingResult(r, receipt) && !isAgentGoalReceiptProvenUnsubmitted(r, receipt)).map(receipt => ({ receiptId: receipt.id, receiptFingerprint: preflightFingerprint(receipt) }));
      return { ...r,...(r.goalContinuationWindow?{goalContinuationWindow:{...r.goalContinuationWindow,startedAt:Date.now()}}:{}), status: "paused", ...(r.goalLifecycle ? { goalLifecycle: { ...r.goalLifecycle, pauseReason: "none" as const } } : {}), goalSupervisor: { ...g, ...(abandoned.length ? { decisionAbandonments: [...prior, ...abandoned] } : {}), phase: "ready", autoResume: true, pauseReason: undefined, stopReason: undefined }, events: [...r.events, { id: crypto.randomUUID(), at: Date.now(), type: "goal-supervisor", message: AGENT_GOAL_CORRECTION_SEGMENT_MESSAGE }].slice(-500) };
    });
    await continueAgentGoalSupervision(id, continuingSignal);
  });
}

/** S3质量/布局/恢复接线的只读快照；不授予完成或重投权限。 */
export function agentPersistentGoalSnapshot(run: AgentRuntimeRun) {
  const g = run.goalSupervisor;
  return g ? { runId: run.id, revision: run.revision, originalGoal: g.originalGoal, phase: g.phase,
    effectiveGoal: agentEffectiveGoal(run), confirmedAnswers: structuredClone(run.questions.filter(q => q.answer)),
    manifestFrozen: !!g.manifestFrozen, autoResume: g.autoResume, pauseReason: g.pauseReason, deliverables: structuredClone(g.deliverables), coverage: structuredClone(g.coverage), stopReason: g.stopReason } : undefined;
}

/** 仅协调器维护入口：零模型、一次真实新查询及原样复用；不注册为模型工具。 */
export async function recoverAgentAssetReuseIntent(id:string,coordinatorAttestation:Record<string,unknown>,signal?:AbortSignal){
 const outer=signal??new AbortController().signal;outer.throwIfAborted();if(flights.has(id))throw Error('总控仍有执行所有权');
 await loadAgentRuns();outer.throwIfAborted();const initial=structuredClone(getAgentRun(id));
 const prior=initial.assetHandleTransactions?.find(t=>t.kind==='legacy-recovery');
 if(prior){assertAgentAssetNativeCoordinatorSource(coordinatorAttestation);validateAgentAssetHandleTransactions(initial);if(prior.phase==='finished'&&prior.attestation?.coordinatorSource.id===coordinatorAttestation.id&&prior.attestation?.coordinatorSource.source===coordinatorAttestation.source)return structuredClone(prior);throw Error('原恢复已经开始或未知，不重试');}
 const proof=createAgentAssetNativeAttestation(initial,coordinatorAttestation);await verifyAgentAssetNativeSourceHashes(initial,proof);outer.throwIfAborted();const g=initial.goalSupervisor!,card=exactAgentModel('chat',g.modelKey);
 let url:URL;try{url=new URL(card.baseUrl??'');}catch{throw Error('恢复仅限原本机Ollama');}
 if(card.protocol!=='ollama'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||!['http:','https:'].includes(url.protocol)||g.modelKey!=='w5gKFyrb::qwen3.5:27b'||g.modelsSignature!==agentModelsSignature()||initial.limits.maxCalls!==42||initial.limits.maxCost!==0||g.maxRounds!==16||initial.limits.allowUnknownCost||agentCallsWithImageRequests(initial)!==38||agentCostWithImageRequests(initial)!==0||(initial.elapsedMs??0)>=initial.limits.timeoutMs)throw Error('原本机模型或42/0/16/时限边界变化');
 if(g.receipts.some(r=>agentGoalReceiptHasPendingResult(initial,r))||g.toolReceipts?.some(r=>r.id!==proof.toolReceiptId&&agentGoalToolReceiptHasPendingResult(initial,r))||initial.planningReceipts?.some(r => agentPlanningReceiptHasPendingResult(initial, r))||initial.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending)||initial.goalLifecycle?.recoveryReceipts.some(r=>agentGoalRecoveryReceiptBlocksKnownResume(initial,r))||initial.tasks.some(t=>!isAgentTaskDisposed(initial,t.id)&&(t.status==='running'||t.contentReviewPending||t.attempts.some(a=>['intent','submitted','unknown'].includes(a.status)||a.contentReviews?.some(v=>agentContentReviewHasPendingResult(initial,t.id,a.id,v))||a.imageRequests?.some(v=>!['done','failed'].includes(v.status))))))throw Error('仍有其它未知或在途，不能借旧资产前检恢复');
 const original=preflightFingerprint(initial),runtime=await import('./runtime');let saved:import('../types').AgentAssetHandleTransaction|undefined;
 const started=Date.now(),controller=new AbortController(),abort=()=>controller.abort(outer.reason);let entered=false;
 if(outer.aborted)abort();else outer.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(()=>controller.abort(Error('原资产恢复达到原剩余总时限')),Math.max(1,initial.limits.timeoutMs-(initial.elapsedMs??0)));
 try{await runtime.withAgentAssetHandleRecoveryOwnership(id,proof,controller.signal,async owned=>{entered=true;
  if(preflightFingerprint(getAgentRun(id))!==original)throw Error('取得原私有锁前CAS变化');
  const ports=createAgentGoalSupervisorPorts(id,Math.max(1,initial.limits.timeoutMs-(initial.elapsedMs??0))),current=()=>{owned.throwIfAborted();ports.model();return getAgentRun(id);};
  saved=await assetHandleHost(id,current).recover(proof,owned);
 });}finally{clearTimeout(timer);outer.removeEventListener('abort',abort);if(entered)await changeAgentRun(id,r=>({...r,elapsedMs:Math.min(r.limits.timeoutMs,Math.max(r.elapsedMs??0,(initial.elapsedMs??0)+Date.now()-started))}));}
 if(!saved||agentGoalHasPendingReceipt(getAgentRun(id)))throw Error('恢复仍有真实待决，未授权继续');return saved;
}
