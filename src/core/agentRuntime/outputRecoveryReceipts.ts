import type {AgentRuntimeRun,AgentRuntimeTask,AgentTaskAttempt,AgentOutputRecoveryReceipt} from '../types';
const stable=(v:unknown)=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x);
const same=(a:unknown,b:unknown)=>stable(a)===stable(b),id=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/u.test(v),sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const keys=(v:object,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k)),ids=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=128&&v.every(id)&&new Set(v).size===v.length;
const fingerprint=(v:unknown)=>v===undefined||typeof v==='string'&&v.length>0&&v.length<=512;
function fail():never{throw Error('原Comfy输出恢复回执格式、范围或追加历史无效');}
const contentKey=(r:AgentOutputRecoveryReceipt)=>stable([r.providerJob.host,r.providerJob.id,r.providerJob.workflowSHA256,r.after.outputs]);
/** 原job恢复的追加审计，不是新generation/attempt，也不自动采用内容。 */
export function validateAgentOutputRecoveryReceipts(runs:AgentRuntimeRun[]){
 for(const run of runs){if(!run||!Array.isArray(run.tasks))fail();for(const task of run.tasks){if(!Array.isArray(task.attempts))fail();for(const attempt of task.attempts){const rows=attempt.outputRecoveryReceipts;if(rows===undefined)continue;if(!Array.isArray(rows)||rows.length>8||task.kind!=='comfy'||!attempt.providerJob)fail();const seen=new Set<string>(),contents=new Set<string>();
  for(const r of rows){const job=attempt.providerJob;if(!r||r.schemaVersion!==1||!keys(r,['schemaVersion','receiptId','at','reason','runId','boardId','taskId','nodeId','attemptId','providerJob','before','after'])||!id(r.receiptId)||seen.has(r.receiptId)||!Number.isFinite(r.at)||r.at<0||typeof r.reason!=='string'||!r.reason.trim()||r.reason.length>1200||r.runId!==run.id||r.boardId!==run.boardId||r.taskId!==task.id||r.nodeId!==task.nodeId||r.attemptId!==attempt.id)fail();
   if(!r.providerJob||!keys(r.providerJob,['id','host','workflowSHA256'])||r.providerJob.id!==job.id||r.providerJob.host!==job.host||r.providerJob.workflowSHA256!==job.workflowSHA256||r.providerJob.workflowSHA256!==undefined&&!sha(r.providerJob.workflowSHA256))fail();
   const before=r.before,after=r.after;if(!before||!keys(before,['status','finishedAt','assetIds','outputFingerprint'])||!['done','unknown'].includes(before.status)||before.finishedAt!==undefined&&(!Number.isFinite(before.finishedAt)||before.finishedAt<0)||!ids(before.assetIds)||!fingerprint(before.outputFingerprint))fail();
   if(!after||!keys(after,['assetIds','outputFingerprint','outputs'])||!ids(after.assetIds)||!after.assetIds.length||typeof after.outputFingerprint!=='string'||!fingerprint(after.outputFingerprint)||!Array.isArray(after.outputs)||after.outputs.length!==after.assetIds.length||after.outputs.some((o,i)=>!o||!keys(o,['assetId','sha256'])||o.assetId!==after.assetIds[i]||!sha(o.sha256)))fail();
   if(contents.has(contentKey(r)))fail();seen.add(r.receiptId);contents.add(contentKey(r));
  }
  if(rows.length){const latest=rows[rows.length-1];if(attempt.status!=='done'||!same(attempt.assetIds??[],latest.after.assetIds)||attempt.outputFingerprint!==latest.after.outputFingerprint)fail();}
 }}}
}
export function buildAgentOutputRecoveryReceipt(run:AgentRuntimeRun,task:AgentRuntimeTask,attempt:AgentTaskAttempt,after:AgentOutputRecoveryReceipt['after'],reason:string):AgentOutputRecoveryReceipt|undefined{
 if(task.kind!=='comfy'||!attempt.providerJob||!['done','unknown'].includes(attempt.status))fail();
 if(!after.assetIds.length||same(attempt.assetIds??[],after.assetIds)&&attempt.outputFingerprint===after.outputFingerprint)return;
 const receipt:AgentOutputRecoveryReceipt={schemaVersion:1,receiptId:crypto.randomUUID(),at:Date.now(),reason,runId:run.id,boardId:run.boardId,taskId:task.id,nodeId:task.nodeId,attemptId:attempt.id,providerJob:{id:attempt.providerJob.id,host:attempt.providerJob.host,...(attempt.providerJob.workflowSHA256?{workflowSHA256:attempt.providerJob.workflowSHA256}:{})},before:{status:attempt.status as 'done'|'unknown',...(attempt.finishedAt!==undefined?{finishedAt:attempt.finishedAt}:{}),assetIds:[...(attempt.assetIds??[])],...(attempt.outputFingerprint!==undefined?{outputFingerprint:attempt.outputFingerprint}:{})},after:structuredClone(after)};
 if(attempt.outputRecoveryReceipts?.some(r=>contentKey(r)===contentKey(receipt)))return;
 const proposed={...attempt,status:'done' as const,assetIds:[...after.assetIds],outputFingerprint:after.outputFingerprint,outputRecoveryReceipts:[...(attempt.outputRecoveryReceipts??[]),receipt]};validateAgentOutputRecoveryReceipts([{...run,tasks:[{...task,attempts:[proposed]}]}]);return receipt;
}
export function captureAgentOutputRecoveryHistory(runs:AgentRuntimeRun[]){return runs.flatMap(r=>r.tasks.flatMap(t=>t.attempts.map(a=>({runId:r.id,taskId:t.id,attemptId:a.id,rows:structuredClone(a.outputRecoveryReceipts??[])}))));}
export function assertAgentOutputRecoveryHistory(before:ReturnType<typeof captureAgentOutputRecoveryHistory>,runs:AgentRuntimeRun[]){
 for(const old of before){const run=runs.find(r=>r.id===old.runId);if(!run)continue;const a=run.tasks.find(t=>t.id===old.taskId)?.attempts.find(a=>a.id===old.attemptId);if(!a){if(old.rows.length)fail();continue;}const rows=a.outputRecoveryReceipts??[];if(rows.length<old.rows.length||rows.length>old.rows.length+1||old.rows.some((r,i)=>!same(r,rows[i])))throw Error('既有输出恢复回执不可删除、改写或批量补造，只允许逐项追加');}
}
