import type { AgentRuntimeRun, AgentTaskDispositionGrant, AgentTaskDispositionProof, AppNode } from '../types';
import { agentFingerprint as fp } from './fingerprint';
import { agentCallsWithImageRequests } from './imageRequestLedger';
import { agentTextSourceFromLedger } from './textRepairSources';
import { parseAgentTextReview } from './content';
import { agentScriptNarrativeMechanicalChecks } from './scriptNarrativeReview';
import { agentTextReviewContext } from './textReviewContext';
import { agentExplanationReviewScope, parseAgentExplanationReview } from './explanationReviewScope';
import { readReusedAssetReceipt } from './reusedAssetEvidence';

export type AgentTaskDispositionLive = {
  boardId: string; conversationId: string; nodes: readonly AppNode[];
  edges: readonly { source: string; target: string }[]; runs: readonly AgentRuntimeRun[];
};
const same=(a:unknown,b:unknown)=>fp(a)===fp(b);
function need(ok:unknown,reason:string):asserts ok{if(!ok)throw Error('冗余任务封存：'+reason);}
const text=(v:unknown)=>typeof v==='string'&&!!v.trim()&&v.length<=256;
const unique=(xs:unknown):xs is string[]=>Array.isArray(xs)&&xs.length>0&&xs.length<=32&&xs.every(text)&&new Set(xs).size===xs.length;
const parsed=(value:string|undefined)=>{try{return JSON.parse(value??'');}catch{throw Error('冗余任务封存：原始JSON不完整');}};
/** 外部交接文件的applied/说明等元数据不是授权内容；只冻结明确DTO字段。 */
export function agentTaskDispositionGrantValue(g:AgentTaskDispositionGrant):AgentTaskDispositionGrant{
  need(g&&typeof g==='object','缺少真人授权');
  return structuredClone({schemaVersion:g.schemaVersion,id:g.id,source:g.source,approvedAt:g.approvedAt,runId:g.runId,boardId:g.boardId,conversationId:g.conversationId,baseRevision:g.baseRevision,taskIds:g.taskIds,canonicalTaskIds:g.canonicalTaskIds,action:g.action,preserveUnknown:g.preserveUnknown,originalCallsUsed:g.originalCallsUsed,expectedOriginalMaxCalls:g.expectedOriginalMaxCalls,approvedMaxCalls:g.approvedMaxCalls,approvedMaxCost:g.approvedMaxCost,maxRounds:g.maxRounds,modelKey:g.modelKey,repeatedGenerationOrReviewAuthorized:g.repeatedGenerationOrReviewAuthorized,newPaidServicesAuthorized:g.newPaidServicesAuthorized});
}
const task=(run:AgentRuntimeRun,id:string)=>{const rows=run.tasks.filter(t=>t.id===id);need(rows.length===1,'原任务身份不唯一');return rows[0];};
function canonicalSource(run:AgentRuntimeRun,id:string){
  const t=task(run,id),a=t.attempts[t.attempts.length-1],v=a?.contentReviews?.[a.contentReviews.length-1];
  need(t.kind==='llmText'&&t.status==='succeeded'&&!t.contentReviewPending&&a?.status==='done'&&v?.status==='done'&&a.textOutput&&a.request&&v.request&&a.model===v.model&&a.outputFingerprint===t.outputFingerprint&&a.signature===t.inputSignature,'保留作品不是当前真实已通过候选');
  need(same(a.request.contractSnapshot,t.textContract)&&same(v.request.contractSnapshot,t.textContract),'保留作品合同已变');
  const generation=parsed(a.request.user),review=parsed(v.request.user),raw=parsed(v.responseText);
  for(const scope of [generation.scope,review.scope])need(scope?.runId===run.id&&scope.boardId===run.boardId&&scope.taskId===t.id&&scope.nodeId===t.nodeId&&Number.isSafeInteger(scope.revision)&&scope.revision>=1&&scope.revision<=run.revision,'保留作品原请求归属错误');
  need(review.candidateText===a.textOutput&&generation.originalRequirements===run.contentPolicy?.source&&review.originalRequirements===run.contentPolicy?.source&&same(review.currentContract,{kind:t.textContract?.kind,instruction:t.textContract?.instruction})&&raw.passed===true&&Array.isArray(raw.violations)&&raw.violations.length===0,'保留作品原始审核不属于该正文');
  need(agentTextSourceFromLedger(run,t,a).body===a.textOutput,'保留作品原生成raw无法重建');
  const context=agentTextReviewContext(run,t,a.id,a.textOutput,a.signature,a.outputFingerprint!,()=>generation.upstreamSourceTexts);
  const scope=agentExplanationReviewScope(run,t,context,a.textOutput);
  const checks=scope?(need(same(scope,review.taskReviewScope),'保留说明原审核范围已变'),parseAgentExplanationReview(raw,a.textOutput,scope)):parseAgentTextReview(raw,a.textOutput,run.contentPolicy);
  if(t.textContract?.kind==='script'&&review.localMechanicalEvidence)checks.push(...agentScriptNarrativeMechanicalChecks(run,t));
  need(checks.some(c=>c.rule==='semantic-content'&&c.passed)&&![...(a.contentChecks??[]),...(v.checks??[]),...checks].some(c=>!c.passed&&c.severity!=='warning'),'保留作品严格重放未通过');
  return{taskId:t.id,nodeId:t.nodeId,attemptId:a.id,reviewId:v.id,fingerprint:fp(t)};
}
function grantEnvelope(g:AgentTaskDispositionGrant){
  need(g?.schemaVersion===1&&text(g.id)&&text(g.source)&&typeof g.approvedAt==='string'&&Number.isFinite(Date.parse(g.approvedAt))&&g.action==='permanently-stop-future-dispatch-and-late-adoption-retain-original-ledgers'&&g.preserveUnknown===true&&g.repeatedGenerationOrReviewAuthorized===false&&g.newPaidServicesAuthorized===false,'缺少明确真人授权范围');
  need(unique(g.taskIds)&&unique(g.canonicalTaskIds)&&!g.taskIds.some(id=>g.canonicalTaskIds.includes(id)),'封存与保留集合不完整或重叠');
}
function grantSource(run:AgentRuntimeRun,g:AgentTaskDispositionGrant){
  grantEnvelope(g);
  need(g.runId===run.id&&g.boardId===run.boardId&&g.conversationId===run.conversationId&&g.baseRevision===run.revision,'授权不属于原目标版本/画布/对话');
  need(run.mode==='autonomous'&&run.applied&&!run.applying&&!run.activeSince&&!['running','planning','canceled'].includes(run.status)&&run.goalSupervisor?.enabled&&run.goalSupervisor.phase==='stopped'&&run.goalSupervisor.pauseReason==='error','只能显式处置已停止的原目标');
  need(run.limits.maxCalls===g.expectedOriginalMaxCalls&&Number.isSafeInteger(g.approvedMaxCalls)&&g.approvedMaxCalls>g.expectedOriginalMaxCalls&&g.approvedMaxCalls<=120&&g.originalCallsUsed===agentCallsWithImageRequests(run)&&g.approvedMaxCalls>=g.originalCallsUsed,'授权的原调用或新上限不符');
  need(g.approvedMaxCost===0&&run.limits.maxCost===0&&!run.limits.allowUnknownCost&&g.maxRounds===run.goalSupervisor.maxRounds&&g.modelKey===run.goalSupervisor.modelKey,'费用、原模型或轮数边界不能改变');
  need(g.taskIds.every(id=>!g.canonicalTaskIds.includes(id))&&g.taskIds.every(id=>run.tasks.some(t=>t.id===id)),'封存集合包含非原任务');
  need(!run.taskDispositions?.length,'同一原目标不重复封存或重置授权');
}
function references(value:unknown,ids:Set<string>):boolean{
  if(typeof value==='string')return ids.has(value)||[...ids].some(id=>value===`task:${id}`||value===`node:${id}`);
  if(Array.isArray(value))return value.some(v=>references(v,ids));
  return !!value&&typeof value==='object'&&Object.entries(value).some(([k,v])=>references(k,ids)||references(v,ids));
}
/** 跨run的裸taskID属于对方命名空间；只认全局node/group UID或明确绑定原run的任务引用。 */
function foreignReferences(value:unknown,runId:string,taskIds:Set<string>,uids:Set<string>,qualified:Set<string>,boundRun?:string):boolean{
  if(typeof value==='string')return references(value,uids)||references(value,qualified);
  if(Array.isArray(value))return value.some(v=>foreignReferences(v,runId,taskIds,uids,qualified,boundRun));
  if(!value||typeof value!=='object')return false;
  const record=value as Record<string,unknown>,owner=[record.runId,record.sourceRunId,record.producerRunId,record.ownerRunId].find(v=>typeof v==='string') as string|undefined,scope=owner??boundRun;
  if((record.runId===runId||record.ownerRunId===runId)&&(references(record.taskId,taskIds)||references(record.taskIds,taskIds))||record.sourceRunId===runId&&references(record.sourceTaskId,taskIds)||record.producerRunId===runId&&references(record.producerTaskId,taskIds))return true;
  for(const [key,v] of Object.entries(record)){
    if(['dependsOn','baseDependsOn','taskIds','taskId','sourceTaskId','producerTaskId'].includes(key)){if(scope===runId&&references(v,taskIds))return true;continue;}
    if(references(key,uids)||references(key,qualified)||foreignReferences(v,runId,taskIds,uids,qualified,scope))return true;
  }
  return false;
}
/** 任务依赖和真实画布边共同核闭包；组仅成员向组聚合，绝不把兄弟节点互当消费者。 */
export function assertAgentTaskDispositionClosed(run:AgentRuntimeRun,ids:readonly string[],live?:AgentTaskDispositionLive){
  const selected=new Set(ids),nodes=new Set(ids.map(id=>task(run,id).nodeId)),refs=new Set([...selected,...nodes]);
  for(const t of run.tasks)if(!selected.has(t.id))need(!t.dependsOn.some(id=>selected.has(id))&&!references(t.inputs,refs)&&!references(t.groupInputs,refs),'封存支路仍有原目标必需消费者');
  need(!references(run.contextSignatures,refs),'封存支路仍在原目标输入语境中');
  if(!live)return;
  need(live.boardId===run.boardId&&live.conversationId===run.conversationId,'现场不在原画布/对话');
  const allIds=live.nodes.map(n=>n.id);need(new Set(allIds).size===allIds.length&&[...nodes].every(id=>allIds.includes(id)),'封存节点缺失或身份重复');
  const adjacency=new Map<string,string[]>();const edge=(a:string,b:string)=>adjacency.set(a,[...(adjacency.get(a)??[]),b]);
  for(const e of live.edges)edge(e.source,e.target);
  for(const n of live.nodes)if(n.parentId){need(allIds.includes(n.parentId),'父组已缺失');edge(n.id,n.parentId);}
  const pending=[...nodes],reached=new Set(nodes);
  while(pending.length){const id=pending.shift()!;for(const target of adjacency.get(id)??[])if(!reached.has(target)){const n=live.nodes.find(n=>n.id===target);need(n&&(nodes.has(target)||n.type==='group'),'封存支路仍有画布消费者');reached.add(target);pending.push(target);}}
  const expanded=new Set([...refs,...reached]);
  for(const t of run.tasks)if(!selected.has(t.id))need(!references(t.inputs,expanded)&&!references(t.groupInputs,expanded),'封存祖先组仍有原目标输入消费者');
  need(!references(run.contextSignatures,expanded),'封存祖先组仍在原目标输入语境中');
  const qualified=new Set([...selected].flatMap(id=>[`${run.id}:${id}`,`${run.id}::${id}`,`${run.id}/${id}`,`run:${run.id}/task:${id}`,`task:${run.id}:${id}`]));
  for(const peer of live.runs)if(peer.id!==run.id)need(!foreignReferences(peer.contextSignatures,run.id,selected,reached,qualified)&&!peer.tasks.some(t=>foreignReferences(t.inputs,run.id,selected,reached,qualified)||foreignReferences(t.groupInputs,run.id,selected,reached,qualified)),'封存节点/祖先组仍被其它原目标实际引用');
}
const proofBody=(p:Omit<AgentTaskDispositionProof,'sourceFingerprint'>)=>fp(p);
export function createAgentTaskDispositionProof(run:AgentRuntimeRun,grant:AgentTaskDispositionGrant,live:AgentTaskDispositionLive,checkedAt=Date.now()):AgentTaskDispositionProof{
  grant=agentTaskDispositionGrantValue(grant);
  grantSource(run,grant);assertAgentTaskDispositionClosed(run,grant.taskIds,live);
  const canonical=grant.canonicalTaskIds.map(id=>canonicalSource(run,id)),nodeIds=[...grant.taskIds.map(id=>task(run,id).nodeId),...canonical.map(c=>c.nodeId)];
  const body:Omit<AgentTaskDispositionProof,'sourceFingerprint'>={schemaVersion:1,id:`task-disposition-${grant.id}`,source:'explicit-user-task-disposition',outcome:'permanently-excluded-retain-ledgers',checkedAt,grant:structuredClone(grant),originalGoalFingerprint:fp(run.goal),manifestFingerprint:fp(run.goalSupervisor!.deliverables),originalLimits:structuredClone(run.limits),originalCalls:agentCallsWithImageRequests(run),originalPlanningCalls:run.planningCalls??0,tasks:grant.taskIds.map(id=>({taskId:id,nodeId:task(run,id).nodeId,fingerprint:fp(task(run,id))})),canonical,nodeSources:nodeIds.map(id=>{const n=live.nodes.find(n=>n.id===id);need(n,'原节点已缺失');return{nodeId:id,type:n.type,dataFingerprint:fp(n.data)};}),initialTopologyFingerprint:fp({nodes:live.nodes,edges:live.edges}),initialPeersFingerprint:fp(live.runs.filter(r=>r.id!==run.id))};
  return{...body,sourceFingerprint:proofBody(body)};
}
export function validateAgentTaskDispositions(run:AgentRuntimeRun):void{
  if(run.taskDispositions===undefined)return;
  need(Array.isArray(run.taskDispositions)&&run.taskDispositions.length===1,'封存凭证数量无效');
  for(const p of run.taskDispositions){
    const {sourceFingerprint,...body}=p;need(p.schemaVersion===1&&p.source==='explicit-user-task-disposition'&&p.outcome==='permanently-excluded-retain-ledgers'&&p.id===`task-disposition-${p.grant?.id}`&&sourceFingerprint===proofBody(body)&&Number.isFinite(p.checkedAt),'封存凭证来源无效');
    const g=p.grant;grantEnvelope(g);need(g.runId===run.id&&g.boardId===run.boardId&&g.conversationId===run.conversationId&&g.baseRevision<=run.revision&&same(p.originalGoalFingerprint,fp(run.goal))&&p.manifestFingerprint===fp(run.goalSupervisor?.deliverables),'原目标、需求或范围已经变化');
    need(unique(g.taskIds)&&unique(g.canonicalTaskIds)&&p.tasks.length===g.taskIds.length&&p.canonical.length===g.canonicalTaskIds.length&&same(p.tasks.map(t=>t.taskId),g.taskIds)&&same(p.canonical.map(t=>t.taskId),g.canonicalTaskIds),'封存证明没有覆盖精确原集合');
    need(g.approvedMaxCost===0&&p.originalLimits.maxCost===0&&!p.originalLimits.allowUnknownCost&&g.modelKey===run.goalSupervisor?.modelKey&&g.maxRounds===run.goalSupervisor?.maxRounds&&p.checkedAt>=Date.parse(g.approvedAt),'封存的零费用、本机模型或原轮数授权已变');
    need(same(run.limits,{...p.originalLimits,maxCalls:g.approvedMaxCalls})&&p.originalLimits.maxCalls===g.expectedOriginalMaxCalls&&p.originalCalls===g.originalCallsUsed,'封存不能放宽其它预算、退次数或改授权上限');
    need(agentCallsWithImageRequests(run)>=p.originalCalls&&(run.planningCalls??0)>=p.originalPlanningCalls,'封存不退还原调用或规划次数');
    for(const row of [...p.tasks,...p.canonical])need(task(run,row.taskId).nodeId===row.nodeId&&fp(task(run,row.taskId))===row.fingerprint,'封存任务或保留作品已被改写，拒绝迟到采用/重开');
    for(const row of p.canonical)need(same(canonicalSource(run,row.taskId),row),'保留作品原始通过来源已变');
    assertAgentTaskDispositionClosed(run,g.taskIds);
  }
}
/** 只在完整可重放凭证成立时排除精确闭包；其它unknown照旧阻断。 */
export function isAgentTaskDisposed(run:AgentRuntimeRun,id:string):boolean{
  if(!run.taskDispositions?.length)return false;
  validateAgentTaskDispositions(run);return run.taskDispositions.some(p=>p.grant.taskIds.includes(id));
}
export function isAgentTaskDispositionProtected(run:AgentRuntimeRun,id:string):boolean{
  if(!run.taskDispositions?.length)return false;
  validateAgentTaskDispositions(run);return run.taskDispositions.some(p=>p.grant.taskIds.includes(id)||p.grant.canonicalTaskIds.includes(id));
}
export function assertAgentTaskDispositionLive(run:AgentRuntimeRun,live:AgentTaskDispositionLive){
  validateAgentTaskDispositions(run);
  for(const p of run.taskDispositions??[]){assertAgentTaskDispositionClosed(run,p.grant.taskIds,live);for(const row of p.nodeSources){const n=live.nodes.find(n=>n.id===row.nodeId);need(n?.type===row.type&&fp(n.data)===row.dataFingerprint,'原封存节点/保留作品源已被修改');}}
}
export function assertAgentTaskDispositionTransition(before:AgentRuntimeRun,after:AgentRuntimeRun){
  const old=before.taskDispositions??[],next=after.taskDispositions??[];
  need(next.length>=old.length&&next.length<=old.length+1&&old.every((p,i)=>same(p,next[i])),'既有封存凭证不可删除改写');
  if(next.length>old.length){const p=next[next.length-1],g=p.grant;grantSource(before,g);need(p.originalCalls===agentCallsWithImageRequests(before)&&same(p.originalLimits,before.limits),'首次封存必须绑定updater之前的原预算');
    need(p.originalGoalFingerprint===fp(before.goal)&&p.manifestFingerprint===fp(before.goalSupervisor?.deliverables),'首次封存原目标或需求不符');
    for(const row of [...p.tasks,...p.canonical])need(fp(task(before,row.taskId))===row.fingerprint,'首次封存不得先污染旧任务再绑定');
    const{taskDispositions:_new,limits:newLimits,updatedAt:_updated,...rest}=after,{taskDispositions:_old,limits:oldLimits,updatedAt:_oldUpdated,...prior}=before;
    need(same(rest,prior)&&same(newLimits,{...oldLimits,maxCalls:g.approvedMaxCalls}),'首次封存只可追加凭证和已批准调用上限');
  }
  validateAgentTaskDispositions(after);
}
export function agentTaskDispositionObservation(run:AgentRuntimeRun){
  validateAgentTaskDispositions(run);const p=run.taskDispositions?.[0];
  if(!p)return;
  const reuseIds:string[]=[];for(const r of run.goalSupervisor?.toolReceipts??[])if(r.tool==='assets.reuse'&&r.status==='done'&&r.result?.kind==='done'){try{readReusedAssetReceipt(run,r.id);reuseIds.push(r.id);}catch{/* 不能把坏回执观察成成功。 */}}
  const layoutIds=(run.goalSupervisor?.toolReceipts??[]).filter(r=>{const d=r.result?.data as{applied?:boolean;receipt?:{schemaVersion?:number;boardId?:string}}|undefined;return r.tool==='canvas.arrange'&&r.args.operation==='apply'&&r.status==='done'&&r.result?.kind==='done'&&d?.applied===true&&d.receipt?.schemaVersion===1&&d.receipt.boardId===run.boardId;}).map(r=>r.id);
  return{source:'explicit-user-task-disposition',proofId:p.id,observationOnly:true,ledgerTaskCount:run.tasks.length,permanentlyExcludedTaskIds:p.grant.taskIds,retiredTasks:p.tasks.map(row=>({taskId:row.taskId,nodeId:row.nodeId,oldStatus:task(run,row.taskId).status,executionDisposition:'permanently-excluded-not-delivery-evidence'})),canonicalPassedTaskIds:p.grant.canonicalTaskIds,canonicalSources:p.canonical,actualAssetsReuseReceiptIds:reuseIds,actualCanvasApplyReceiptIds:layoutIds,originalUnknownRetained:true,callsNotRefunded:true,scope:'当前tasks视图仅展示未封存任务；旧账本和全部计费原样。封存分支永不继续/返工/采用迟到结果；两份保留作品不重生成或复审。只有真实工具回执才算复用/排版，空回执目录表示仍缺，仅继续真实工具与完整交付'};
}
