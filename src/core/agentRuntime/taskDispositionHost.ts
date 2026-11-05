import { agentGoalLifecycleReviewPending } from './goalLifecycleRecords';
import type { AgentRuntimeRun, AgentTaskDispositionGrant, AgentTaskDispositionProof } from '../types';
import { getAgentRun, loadAgentRuns, changeAgentRun, useAgentRuns } from './store';
import { useBoard } from '../stores/boardStore';
import { useAgent } from '../stores/agentStore';
import { agentTaskNode, agentTaskOutputFingerprint, agentTaskSignature } from './bridge';
import { exactAgentModel } from './models';
import { agentRunModelsSignature } from './localExecutionScope';
import { agentFingerprint as fp } from './fingerprint';
import { agentContentReviewHasPendingResult } from './knownInvalidContentReview';
import { agentGoalReceiptHasPendingResult, agentGoalToolReceiptHasPendingResult, agentGoalRecoveryReceiptBlocksKnownResume } from './goalPreflight';
import { createAgentTaskDispositionProof, assertAgentTaskDispositionLive, agentTaskDispositionGrantValue, type AgentTaskDispositionLive } from './taskDisposition';

export type AgentTaskDispositionPorts={
  load:()=>Promise<void>;get:(id:string)=>AgentRuntimeRun;change:typeof changeAgentRun;
  own:(id:string,grant:AgentTaskDispositionGrant,signal:AbortSignal,work:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;
  live:(run:AgentRuntimeRun)=>AgentTaskDispositionLive;
  model:(run:AgentRuntimeRun)=>{key:string;signature:string;protocol:string;baseUrl?:string};
  inspect:(run:AgentRuntimeRun,taskId:string)=>{signature:string;output:string;body:string};
};
export function readAgentTaskDispositionLive():AgentTaskDispositionLive{
  const b=useBoard.getState();if(!b.loaded||!b.activeId)throw Error('原画布尚未加载，未封存');
  return{boardId:b.activeId,conversationId:useAgent.getState().conversationId,nodes:b.nodes,edges:b.edges,runs:useAgentRuns.getState().runs};
}
const defaults:AgentTaskDispositionPorts={
  load:loadAgentRuns,get:getAgentRun,change:changeAgentRun,
  own:async(id,grant,signal,work)=>{const runtime=await import('./runtime');await runtime.withAgentTaskDispositionOwnership(id,grant,signal,work);},
  live:readAgentTaskDispositionLive,
  model:run=>{const card=exactAgentModel('chat',run.goalSupervisor!.modelKey);return{key:`${card.id}::${card.model}`,signature:agentRunModelsSignature(run),protocol:card.protocol,baseUrl:card.baseUrl};},
  inspect:(run,id)=>{const task=run.tasks.find(t=>t.id===id);if(!task)throw Error('原保留任务缺失');return{signature:agentTaskSignature(run,task),output:agentTaskOutputFingerprint(run,task),body:String(agentTaskNode(run,task).data.result??'')};},
};
const pending=(run:AgentRuntimeRun,grant:AgentTaskDispositionGrant)=>{
  const g=run.goalSupervisor;
  return g?.receipts.some(r=>agentGoalReceiptHasPendingResult(run,r))||g?.toolReceipts?.some(r=>agentGoalToolReceiptHasPendingResult(run,r))
    ||run.planningReceipts?.some(r=>['intent','received','unknown'].includes(r.status))||run.goalLifecycle?.reviews.some(agentGoalLifecycleReviewPending)||run.goalLifecycle?.recoveryReceipts.some(r=>agentGoalRecoveryReceiptBlocksKnownResume(run,r))
    ||run.tasks.some(t=>t.status==='running'||!grant.taskIds.includes(t.id)&&(t.contentReviewPending||t.attempts.some(a=>['intent','submitted','unknown'].includes(a.status)||a.imageRequests?.some(r=>!['done','failed'].includes(r.status))||a.contentReviews?.some(r=>agentContentReviewHasPendingResult(run,t.id,a.id,r))))
      ||grant.taskIds.includes(t.id)&&t.attempts.some(a=>['intent','submitted'].includes(a.status)||a.contentReviews?.some(r=>r.status==='submitted')||a.imageRequests?.some(r=>!['done','failed'].includes(r.status))));
};
/** 唯一真人显式处置入口：旧unknown仍占预算；不启动、不重审、也不认领供应商结果。 */
export async function disposeAgentGoalTasks(id:string,grant:AgentTaskDispositionGrant,signal=new AbortController().signal,ports=defaults):Promise<AgentTaskDispositionProof>{
  grant=agentTaskDispositionGrantValue(grant);
  signal.throwIfAborted();await ports.load();signal.throwIfAborted();
  const initial=structuredClone(ports.get(id)),live=structuredClone(ports.live(initial)),original=fp(initial),liveSource=fp(live),at=Date.now();
  const old=initial.taskDispositions?.[0];
  const scope=(run:AgentRuntimeRun)=>{
    const model=ports.model(run);let url:URL;try{url=new URL(model.baseUrl??'');}catch{throw Error('封存只允许已核对的本机Ollama');}
    if(model.key!==grant.modelKey||model.signature!==run.goalSupervisor?.modelsSignature||model.protocol!=='ollama'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('原本机模型或账户来源已变化');
    for(const id of grant.canonicalTaskIds){const t=run.tasks.find(t=>t.id===id),a=t?.attempts[t.attempts.length-1],v=ports.inspect(run,id);if(!a||v.signature!==a.signature||v.output!==a.outputFingerprint||v.body!==a.textOutput)throw Error('保留作品实际输入或当前原稿已变化');}
  };
  if(old){if(fp(old.grant)!==fp(grant))throw Error('原目标已有不同封存凭证，不能扩大旧授权');scope(initial);assertAgentTaskDispositionLive(initial,live);return structuredClone(old);}
  const proof=createAgentTaskDispositionProof(initial,grant,live,at);
  const check=(s:AbortSignal,run=ports.get(id))=>{s.throwIfAborted();if(fp(run)!==original||fp(ports.live(run))!==liveSource)throw Error('封存准备期间原目标、画布或其它消费者已变化');scope(run);if(pending(run,grant))throw Error('仍有封存范围外未知/待审或实际提交在途');if(fp(createAgentTaskDispositionProof(run,grant,ports.live(run),at))!==fp(proof))throw Error('原封存来源已变化');};
  check(signal);let saved:AgentTaskDispositionProof|undefined;
  await ports.own(id,grant,signal,async s=>{check(s);await ports.change(id,r=>{check(s,r);saved=structuredClone(proof);return{...r,limits:{...r.limits,maxCalls:grant.approvedMaxCalls},taskDispositions:[saved]};});});
  if(!saved)throw Error('封存凭证未持久化');return structuredClone(saved);
}
