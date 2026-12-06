import type {AgentPlanningReceipt,AgentRuntimeRun} from '../types';
import {agentPlanningReceiptRetryable} from './planningPolicy';
type Fingerprint=(value:unknown)=>string;
const stable=(v:unknown):string=>JSON.stringify(v),terminal=new Set(['invalid','accepted','unknown','unsubmitted','rejected']);
export function validateAgentPlanningReceipts(run:AgentRuntimeRun,fingerprint:Fingerprint):void{
 const rows=run.planningReceipts;if(rows===undefined)return;if(!Array.isArray(rows)||rows.length>8||new TextEncoder().encode(JSON.stringify(rows)).length>2*1024*1024)throw Error('规划原始记录超过有界历史上限，保留原记录');
 const ids=new Set<string>();for(const r of rows){
  if(!r||r.schemaVersion!==1||!r.id||ids.has(r.id)||r.runId!==run.id||r.boardId!==run.boardId||!Number.isSafeInteger(r.revision)||r.revision<1||r.revision>run.revision||!r.model||!r.protocol||!Number.isFinite(r.startedAt)||!['intent','received','invalid','accepted','unknown','unsubmitted','rejected'].includes(r.status))throw Error('规划原始记录的目标/画布/版本/状态无效');ids.add(r.id);
  if(!r.request||typeof r.request.system!=='string'||!Array.isArray(r.request.messages)||r.request.messages.some(m=>!m||typeof m.role!=='string'||typeof m.text!=='string')||r.requestFingerprint!==fingerprint(r.request))throw Error('规划原请求指纹或消息无效');
  if(r.responseText!==undefined&&(typeof r.responseText!=='string'||r.responseText.length>300000||r.responseFingerprint!==fingerprint(r.responseText)))throw Error('规划原响应指纹或长度无效');
  if(['received','invalid','accepted'].includes(r.status)&&r.responseText===undefined)throw Error('规划返回状态缺少原响应');
  if(r.status==='rejected'&&(!r.error||r.responseText!==undefined))throw Error('规划明确拒绝必须保留原因且没有模型输出');
  if(r.status!=='intent'&&(!Number.isFinite(r.finishedAt)||r.finishedAt!<r.startedAt))throw Error('规划返回/未知状态缺少有效时间');
  if(r.interruption!==undefined&&(!['timeout','network'].includes(r.interruption)||!(r.status==='unknown'&&r.responseText===undefined&&!!r.interruption)))throw Error('规划中断必须为无响应的未知结果');
  if(r.retryOf!==undefined){const prior=rows.find(p=>p.id===r.retryOf);if(!prior||!agentPlanningReceiptRetryable(prior)||prior.revision>=r.revision||prior.model!==r.model||prior.protocol!==r.protocol||prior.finishedAt!>r.startedAt||rows.filter(p=>p.retryOf===r.retryOf).length!==1)throw Error('重新规划缺少唯一原中断请求');}
 }
}
export function assertAgentPlanningReceiptTransition(before:AgentPlanningReceipt[]|undefined,after:AgentPlanningReceipt[]|undefined){
 const oldCount=before?.length??0;if((after?.length??0)<oldCount)throw Error('不得删除既有规划原始记录');
 if((after?.length??0)>oldCount+1||after?.slice(oldCount).some(r=>r.status!=='intent'))throw Error('新规划必须先保存单个原请求意图，不能直接伪造返回或通过');
 if(!before?.length)return;if(!after)throw Error('不得删除既有规划原始记录');
 for(let n=0;n<before.length;n++){const a=before[n],b=after[n];if(!b||a.id!==b.id||stable({...a,status:undefined,finishedAt:undefined,responseText:undefined,responseFingerprint:undefined,error:undefined,interruption:undefined})!==stable({...b,status:undefined,finishedAt:undefined,responseText:undefined,responseFingerprint:undefined,error:undefined,interruption:undefined}))throw Error('不得改写原规划请求、身份或模型');
  if(terminal.has(a.status)){if(stable(a)!==stable(b))throw Error('既有终态规划原文不可改写');}
  else if(a.status==='received'){if(!['received','accepted','invalid'].includes(b.status)||a.responseText!==b.responseText||a.responseFingerprint!==b.responseFingerprint||a.finishedAt!==b.finishedAt)throw Error('已返回规划原文不可改写或退为未知');}
  else if(!['intent','received','unknown','unsubmitted','rejected'].includes(b.status))throw Error('规划意图不能跳过原响应保存');
 }
}
export function appendAgentPlanningReceipt(run:AgentRuntimeRun,record:AgentPlanningReceipt,fingerprint:Fingerprint):AgentRuntimeRun{
 const next={...run,planningReceipts:[...(run.planningReceipts??[]),structuredClone(record)]};validateAgentPlanningReceipts(next,fingerprint);assertAgentPlanningReceiptTransition(run.planningReceipts,next.planningReceipts);return next;
}
export function finishAgentPlanningReceipt(run:AgentRuntimeRun,id:string,patch:Pick<AgentPlanningReceipt,'status'> & Partial<Pick<AgentPlanningReceipt,'responseText'|'error'|'interruption'>>,fingerprint:Fingerprint):AgentRuntimeRun{
 const old=run.planningReceipts?.find(r=>r.id===id);if(!old)throw Error('缺本次原规划回执，不借用其他规划');
 const next={...run,planningReceipts:run.planningReceipts!.map(r=>r.id===id?{...r,...patch,finishedAt:r.finishedAt??Date.now(),...(patch.responseText!==undefined?{responseFingerprint:fingerprint(patch.responseText)}:{})}:r)};
 validateAgentPlanningReceipts(next,fingerprint);assertAgentPlanningReceiptTransition(run.planningReceipts,next.planningReceipts);return next;
}
