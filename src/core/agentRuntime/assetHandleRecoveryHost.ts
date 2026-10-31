import type {AgentRuntimeRun,AssetItem,AgentAssetHandleTransaction,AgentAssetNativeAttestation} from '../types';
import type {ExecOutcome} from '../capability';
import {agentFingerprint as fp} from './fingerprint';
import {reuseAssetVersion,bindReusedAssetReceipt} from './reusedAssetEvidence';
import {createAgentAssetHandleTransaction,readAgentAssetHandleSource,agentFreshAssetHandle,agentAssetResolution,bindAgentAssetPreparedIntent,finishAgentAssetPreparedIntent,validateAgentAssetHandleTransactions} from './assetHandleRecovery';

export type AgentAssetHandleHostPorts={
 get:()=>AgentRuntimeRun;
 change:(fn:(run:AgentRuntimeRun)=>AgentRuntimeRun)=>Promise<void>;
 current:()=>AgentRuntimeRun;
 asset:(id:string)=>AssetItem;
 execute:(tool:string,args:Record<string,unknown>,signal:AbortSignal)=>Promise<ExecOutcome>;
};
const message=(e:unknown)=>(e instanceof Error?e.message:String(e)).slice(0,1200);
/** 真正能力调用前先提交意图；中断、来源变化或写阶段异常均保守保存未知，绝不重投。 */
export function createAgentAssetHandleHost(p:AgentAssetHandleHostPorts){
 const tx=(id:string)=>{const t=p.get().assetHandleTransactions?.find(t=>t.id===id);if(!t)throw Error('资产句柄事务缺失');return t;};
 const check=(t:AgentAssetHandleTransaction,signal:AbortSignal)=>{
  signal.throwIfAborted();const r=p.current();
  if(r.id!==t.runId||r.boardId!==t.boardId||r.conversationId!==t.conversationId||r.revision!==t.revision||fp(r.limits)!==t.limitsFingerprint||fp(p.asset(t.assetId))!==t.assetFingerprint||r.status==='canceled'||r.goalSupervisor?.pauseReason==='user')throw Error('资产恢复期间原范围、来源或暂停状态变化');
  validateAgentAssetHandleTransactions(r);return r;
 };
 const fail=async(id:string,receiptId:string|undefined,e:unknown,observed?:ExecOutcome)=>{
  await p.change(r=>{const t=r.assetHandleTransactions?.find(t=>t.id===id);if(!t||['finished','unknown','blocked'].includes(t.phase))return r;
   const next={...r,goalSupervisor:{...r.goalSupervisor!,toolReceipts:r.goalSupervisor!.toolReceipts?.map(a=>a.id===receiptId&&a.status==='intent'?{...a,status:'unknown' as const,...(observed?{result:observed}:{})}:a)}};
   return finishAgentAssetPreparedIntent(next,id,receiptId?'unknown':'blocked',message(e));});
 };
 const prepare=async(args:Record<string,unknown>,signal:AbortSignal,attestation?:AgentAssetNativeAttestation)=>{
  signal.throwIfAborted();const before=structuredClone(p.current()),source=readAgentAssetHandleSource(before,args,attestation?.modelReceiptId),asset=structuredClone(p.asset(String(source.selected.id))),assetVersion=await reuseAssetVersion(asset);
  signal.throwIfAborted();if(fp(p.current())!==fp(before)||fp(p.asset(asset.id))!==fp(asset))throw Error('资产预备期间来源或原run已变化');
  const record=createAgentAssetHandleTransaction(before,attestation?'legacy-recovery':'future-refresh',args,fp(asset),assetVersion,attestation);
  await p.change(r=>{signal.throwIfAborted();if(fp(r)!==fp(before))throw Error('资产准备CAS冲突');return{...r,assetHandleTransactions:[...(r.assetHandleTransactions??[]),record]};});
  let receiptId:string|undefined,observed:ExecOutcome|undefined;
  try{
   check(record,signal);receiptId=record.searchReceiptId;
   await p.change(r=>{check(record,signal);return{...r,assetHandleTransactions:r.assetHandleTransactions!.map(t=>t.id===record.id?{...t,phase:'search-intent' as const,updatedAt:Date.now()}:t),goalSupervisor:{...r.goalSupervisor!,toolReceipts:[...(r.goalSupervisor!.toolReceipts??[]),{id:record.searchReceiptId,tool:'assets.search',args:structuredClone(record.query),round:source.model.round,status:'intent' as const,at:Date.now()}]}};});
   check(tx(record.id),signal);const result=await p.execute('assets.search',record.query,signal);observed=result;check(tx(record.id),signal);
   await p.change(r=>({...r,goalSupervisor:{...r.goalSupervisor!,toolReceipts:r.goalSupervisor!.toolReceipts?.map(a=>a.id===record.searchReceiptId?{...a,status:result.kind==='done'?'done' as const:'blocked' as const,result}:a)}}));
   const fresh=agentFreshAssetHandle(p.get(),tx(record.id)),effectiveArgs={...args,handle:fresh};
   await p.change(r=>{check(tx(record.id),signal);return{...r,assetHandleTransactions:r.assetHandleTransactions!.map(t=>t.id===record.id?{...t,effectiveArgs,phase:'search-done' as const,updatedAt:Date.now()}:t)};});
   check(tx(record.id),signal);return{args:effectiveArgs,assetHandleTransactionId:record.id,assertCurrent:()=>check(tx(record.id),signal)};
  }catch(e){await fail(record.id,receiptId,e,observed);throw e;}
 };
 return{
  prepare:(args:Record<string,unknown>,signal:AbortSignal)=>prepare(args,signal),
  recover:async(attestation:AgentAssetNativeAttestation,signal:AbortSignal)=>{
   signal.throwIfAborted();const run=p.current(),prior=run.assetHandleTransactions?.find(t=>t.kind==='legacy-recovery');
   if(prior){validateAgentAssetHandleTransactions(run);if(prior.phase==='finished'&&fp(prior.attestation)===fp(attestation))return structuredClone(prior);throw Error('本例恢复已经持久化，结果未完成须核对，禁止复制重投');}
   const old=run.goalSupervisor!.toolReceipts!.find(t=>t.id===attestation.toolReceiptId)!;
   const ready=await prepare(old.args,signal,attestation),id=crypto.randomUUID(),t=tx(ready.assetHandleTransactionId);let observed:ExecOutcome|undefined;
   try{
    ready.assertCurrent();await p.change(r=>{ready.assertCurrent();const next={...r,goalSupervisor:{...r.goalSupervisor!,toolReceipts:[...(r.goalSupervisor!.toolReceipts??[]),{id,tool:'assets.reuse',args:structuredClone(ready.args),argumentResolution:agentAssetResolution(t),round:run.goalSupervisor!.receipts.find(a=>a.id===t.modelReceiptId)!.round,status:'intent' as const,at:Date.now()}]}};return bindAgentAssetPreparedIntent(next,t.id,id);});
    ready.assertCurrent();const result=await p.execute('assets.reuse',ready.args,signal);observed=result;ready.assertCurrent();
    if(result.kind!=='done')throw Error('真实资产复用未完成：'+JSON.stringify(result));
    bindReusedAssetReceipt(p.get(),id,result);
    await p.change(r=>{ready.assertCurrent();const next={...r,goalSupervisor:{...r.goalSupervisor!,toolReceipts:r.goalSupervisor!.toolReceipts?.map(a=>a.id===id?{...a,status:'done' as const,result}:a)}};return finishAgentAssetPreparedIntent(next,t.id,'finished');});
    // 只使显式继续入口可用；旧unknown与旧停止事件逐字保留，不自动继续或退还调用。
    await p.change(r=>({...r,goalSupervisor:{...r.goalSupervisor!,phase:'stopped',autoResume:false,pauseReason:'error',stopReason:'原资产复用意图已以一次真实新查询及复用完成；原unknown和调用保留，可显式继续原目标'}}));
    return structuredClone(tx(t.id));
   }catch(e){await fail(t.id,id,e,observed);throw e;}
  }
 };
}

