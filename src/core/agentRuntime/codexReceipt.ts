import type {AgentRuntimeRun,AgentRuntimeTask,AgentTaskAttempt,AgentCodexOriginalReceipt,CodexOriginalRecord} from '../types';
const same=(a:unknown,b:unknown)=>JSON.stringify(a,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x)===JSON.stringify(b,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x);
const id=(x:unknown)=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/u.test(x),sha=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/u.test(x);
function fail():never{throw Error('原Codex凭证格式、scope或原attempt归属不一致')}
/** scope.inputSignature是原文件冻结签名，与Agent attempt.signature算法不同，不能互相代替。 */
export function validateAgentCodexReceipt(run:Pick<AgentRuntimeRun,'id'|'boardId'>,task:Pick<AgentRuntimeTask,'id'|'kind'|'nodeId'>,attempt:Pick<AgentTaskAttempt,'id'|'status'|'assetIds'|'providerJob'>,receipt:AgentCodexOriginalReceipt){
 if(!receipt||receipt.schemaVersion!==1||Object.keys(receipt).some(k=>!['schemaVersion','recordId','requestSha256','journalRevision','scope','threadId','turnId','outputs'].includes(k))||!id(receipt.recordId)||!sha(receipt.requestSha256)||!Number.isSafeInteger(receipt.journalRevision)||receipt.journalRevision<0||task.kind!=='imageGen'||attempt.status!=='done'||attempt.providerJob)fail();
 const s=receipt.scope;if(!s||Object.keys(s).some(k=>!['runId','taskId','attemptId','boardId','nodeId','inputSignature'].includes(k))||s.runId!==run.id||s.boardId!==run.boardId||s.taskId!==task.id||s.nodeId!==task.nodeId||s.attemptId!==attempt.id||!sha(s.inputSignature))fail();
 if(receipt.threadId!==null&&!id(receipt.threadId)||receipt.turnId!==null&&(!id(receipt.turnId)||!receipt.threadId))fail();
 if(!Array.isArray(receipt.outputs)||!receipt.outputs.length||receipt.outputs.length>16||receipt.outputs.some(o=>!o||Object.keys(o).some(k=>!['itemId','sha256','assetId'].includes(k))||!id(o.itemId)||!sha(o.sha256)||!id(o.assetId))||new Set(receipt.outputs.map(o=>o.itemId)).size!==receipt.outputs.length||new Set(receipt.outputs.map(o=>o.assetId)).size!==receipt.outputs.length||!same(receipt.outputs.map(o=>o.assetId),attempt.assetIds))fail();
}
/** 只从本次已核对的原查询返回值构建，不复制prompt/executable/图片正文。 */
export function agentCodexReceipt(run:AgentRuntimeRun,task:AgentRuntimeTask,record:CodexOriginalRecord,assetIds:string[]):AgentCodexOriginalReceipt{
 const attempt=task.attempts[task.attempts.length-1];if(!attempt||record.state!=='complete'||!record.scope||record.outputs.length!==assetIds.length)fail();
 const receipt:AgentCodexOriginalReceipt={schemaVersion:1,recordId:record.id,requestSha256:record.requestSha256,journalRevision:record.revision,scope:structuredClone(record.scope),threadId:record.threadId,turnId:record.turnId,outputs:record.outputs.map((o,i)=>({itemId:o.itemId,sha256:o.sha256,assetId:assetIds[i]}))};
 validateAgentCodexReceipt(run,task,{...attempt,status:'done',assetIds},receipt);return receipt;
}
export function validateAgentCodexReceipts(runs:AgentRuntimeRun[]){
 const records=new Set<string>(),turns=new Set<string>();for(const r of runs){if(!r||!Array.isArray(r.tasks)||r.tasks.length>32)fail();for(const t of r.tasks){if(!t||!Array.isArray(t.attempts))fail();if(t.attempts.length>512)throw Error('原Codex凭证有界校验超限');for(const a of t.attempts){const receipt=a.codexOriginalReceipt;if(!receipt)continue;validateAgentCodexReceipt(r,t,a,receipt);const key=receipt.threadId&&receipt.turnId?JSON.stringify([receipt.threadId,receipt.turnId]):undefined;if(records.has(receipt.recordId)||key&&turns.has(key))throw Error('同一原Codex记录/turn被多个attempt重复认领');records.add(receipt.recordId);if(key)turns.add(key);}}}
}
export function assertAgentCodexReceiptTransition(before:AgentCodexOriginalReceipt,after:AgentCodexOriginalReceipt|undefined){
 if(!after||after.journalRevision<before.journalRevision||!same({...before,journalRevision:undefined,threadId:undefined,turnId:undefined},{...after,journalRevision:undefined,threadId:undefined,turnId:undefined})||before.threadId!==null&&before.threadId!==after.threadId||before.turnId!==null&&before.turnId!==after.turnId)throw Error('既有原Codex凭证不可删除/改写；只允许同原记录补齐未知thread/turn');
}
