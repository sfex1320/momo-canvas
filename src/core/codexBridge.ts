/** 官方 Codex 会员图片通道。路径设置独立持久化，账号凭据完全由 Codex 管理。 */
import {Channel,invoke} from "@tauri-apps/api/core";
import {loadJSON,saveJSON} from "./persist";
import {isTauri,uid,toDataUrl} from "./utils";
import type {ImageGenReq} from "./services/imageGen";
import type {CodexOriginalRecord,CodexOriginalResult,CodexOriginalInventory} from './types';
const sameOriginalScope=(a:CodexOriginalRecord['scope']|undefined,b:CodexOriginalRecord['scope']|undefined)=>a==null||b==null?a==null&&b==null:(['boardId','nodeId','inputSignature','runId','taskId','attemptId'] as const).every(key=>(a[key]??null)===(b[key]??null));

export const CODEX_IMAGE_MODEL="codex-image";
export type CodexTextMessage = { role: "user" | "assistant"; text: string; images?: string[] };
export type CodexTextEvent = { delta?: string; stage?: string };
export async function codexText(request: { mode: "chat" | "task"; conversationId?: string; workspace?: string; system?: string; messages: CodexTextMessage[]; outputSchema?: Record<string, unknown> }, signal: AbortSignal, progress: (event: CodexTextEvent) => void) {
  if (!isTauri) throw Error("Codex 对话与任务需要 MOMO 桌面端");
  signal.throwIfAborted();
  const taskId = uid(18), executable = await codexExecutable(), onEvent = new Channel<CodexTextEvent>();
  onEvent.onmessage = progress;
  const stop = () => void invoke("codex_bridge_cancel", { taskId }).catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    const pending = invoke<{ text: string; limits?: CodexLimits }>("codex_bridge_text", { taskId, executable, request, onEvent });
    if (signal.aborted) stop();
    const result = await pending; signal.throwIfAborted();
    window.dispatchEvent(new CustomEvent("momo-codex-limits", { detail: result.limits }));
    return result;
  } finally { signal.removeEventListener("abort", stop); }
}
export type CodexLimits={rateLimits?:{primary?:{usedPercent:number;windowDurationMins?:number;resetsAt?:number}|null;secondary?:{usedPercent:number;windowDurationMins?:number;resetsAt?:number}|null;spendControlReached?:boolean}|null};
export type CodexStatus={executable:string;account:{type?:string;planType?:string};limits?:CodexLimits|null};
export async function codexExecutable(){return (await loadJSON<{executable:string}>("codex-bridge.json","v1"))?.executable??"";}
export async function saveCodexExecutable(executable:string){await saveJSON("codex-bridge.json","v1",{executable});}
export async function codexStatus(){if(!isTauri)throw Error("Codex 桥接需要 MOMO 桌面端");return invoke<CodexStatus>("codex_bridge_status",{executable:await codexExecutable()});}
export async function codexGenerate(req:ImageGenReq):Promise<string[]> {
 if(!isTauri)throw Error("Codex 会员生图需要 MOMO 桌面端");
 if(req.mask)throw Error("Codex 图片桥暂不支持像素蒙版约束，请用文字描述改图范围或选择支持蒙版的绘画服务商");
 if((req.n??1)!==1)throw Error("Codex 会员通道每次生成一张，请将数量设为 1");
 const controller=new AbortController(), signal=req.signal?AbortSignal.any([req.signal,controller.signal]):controller.signal;
 const taskId=uid(18); let timedOut=false, active=true, precheckRejected=false;
 const stop=()=>void invoke("codex_bridge_cancel",{taskId}).catch(()=>{});
 const timer=setTimeout(()=>{timedOut=true;controller.abort();},660_000);
 const started=Date.now(); let stage="正在准备参考图片";
 const report=()=>{if(active)req.onProgress?.(`${stage}\n已等待 ${Math.floor((Date.now()-started)/1000)} 秒，可随时停止`);};
 const ticker=setInterval(report,10_000);
 signal.addEventListener("abort",stop,{once:true});
 try {
   signal.throwIfAborted();report();
   const executable=await codexExecutable();
   const refs=await Promise.all((req.refImages??[]).map(r=>toDataUrl(r,(src,init)=>fetch(src,{...init,signal:AbortSignal.any([signal,AbortSignal.timeout(60_000)])}),"image")));
   signal.throwIfAborted();
   const onEvent=new Channel<{stage:string}>();onEvent.onmessage=e=>{stage=e.stage;report();};
   const recoveryScope=await req.codexRecoveryScope?.();signal.throwIfAborted();
   const pending=invoke<{images:string[];limits?:CodexLimits}>("codex_bridge_generate",{taskId,executable,request:{operation:req.operation??"generate",prompt:[req.prompt,req.negative?`避免：${req.negative}`:""].filter(Boolean).join("\n"),refs,size:req.size??req.aspect,background:req.background,allowCredits:req.codexAllowCredits===true,newConversation:req.operation==="edit"?true:req.newConversation??true,recoveryScope},onEvent});
   const result=await new Promise<{images:string[];limits?:CodexLimits}>((resolve,reject)=>{
     const abort=()=>reject(timedOut?Error("Codex 生图已超过 11 分钟，保留原任务待核对，不会自动重发"):signal.reason);
     signal.addEventListener("abort",abort,{once:true});
     pending.then(resolve,e=>{precheckRejected=String(e).replace(/^Error:\s*/,'').startsWith('CODEX_IMAGE_NOT_DISPATCHED:');reject(e);}).finally(()=>signal.removeEventListener("abort",abort));
     if(signal.aborted)abort();
   });
   signal.throwIfAborted();
   if(req.onCodexOriginalResult){
     // 读取同一本机journal；正常落库与以后取回共用原task/request/item身份。
     const inventory=await codexOriginalTasks();signal.throwIfAborted();const records=inventory.records.filter(r=>r.id===taskId);
     if(records.length!==1)throw Error('本次Codex结果缺唯一原任务回执，保留原任务核对');const record=records[0];
     if(record.state!=='complete'||!record.turnId||!sameOriginalScope(record.scope,recoveryScope)||!result.images.length||record.outputs.length!==result.images.length)throw Error('本次Codex结果与原任务作用域/输出数量不符');
     const outputs=[];
     for(let i=0;i<result.images.length;i++){
       const src=result.images[i],proof=record.outputs[i];if(!/^data:image\/png;base64,/.test(src))throw Error('本次Codex结果不是原PNG');
       const bytes=Uint8Array.from(atob(src.slice(src.indexOf(',')+1)),c=>c.charCodeAt(0)),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');signal.throwIfAborted();
       if(bytes.byteLength!==proof.bytes||digest!==proof.sha256)throw Error('本次Codex图片实际字节与原journal不符');
       outputs.push({src,provenance:{taskId:record.id,requestSha256:record.requestSha256,itemId:proof.itemId,sha256:proof.sha256}});
     }
     await req.onCodexOriginalResult(outputs);signal.throwIfAborted();
   }
   window.dispatchEvent(new CustomEvent("momo-codex-limits",{detail:result.limits}));return result.images;
 } catch(e) {
   const message=String(e).replace(/^Error:\s*/,'');
   if(!timedOut&&precheckRejected)throw Object.assign(Error(`${message}；已证实未派发，原任务编号 ${taskId}。`),{codexOriginalTaskId:taskId,codexNotDispatched:true});
   throw Object.assign(Error(`${timedOut?'Codex 生图请求超时，已停止等待':String(e).replace(/^Error:\s*/,'')}；原任务编号 ${taskId}，可核对原记录并恢复，禁止自动重发。`),{codexOriginalTaskId:taskId});
 } finally {active=false;clearTimeout(timer);clearInterval(ticker);signal.removeEventListener("abort",stop);}
}

function originalRecord(value:unknown):asserts value is CodexOriginalRecord{
 const r=value as CodexOriginalRecord,key=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(s),sha=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 if(!r||r.schemaVersion!==1||!key(r.id)||!sha(r.requestSha256)||!Number.isSafeInteger(r.revision)||!Array.isArray(r.outputs)||r.outputs.length>16||!['prepared','dispatched','provider-known','complete','failed'].includes(r.state)||r.outputs.some(o=>!key(o.itemId)||!sha(o.sha256)||!sha(o.pixelSha256)||!Number.isSafeInteger(o.bytes)||o.bytes<=0)||r.scope&&(!key(r.scope.boardId)||!key(r.scope.nodeId)||!sha(r.scope.inputSignature)))throw Error('原Codex任务回执结构未确认，不采用结果');
}
/** 本地记录清单；不连接Codex、不读取账号、不创建任务。 */
export async function codexOriginalTasks():Promise<CodexOriginalInventory>{
 if(!isTauri)throw Error('原Codex任务恢复需要MOMO桌面端');const rows=await invoke<CodexOriginalInventory>('codex_original_tasks');if(!Array.isArray(rows?.records)||!Array.isArray(rows.errors)||rows.records.length+rows.errors.length>1000||rows.errors.some(e=>typeof e.id!=='string'||typeof e.message!=='string'))throw Error('原任务清单不可确认');rows.records.forEach(originalRecord);return rows;
}
/** 只查询原thread/turn或读已验证原文件，绝不调用生成入口。 */
const originalRecoveryQueries=new Set<string>();
export async function recoverCodexOriginal(record:CodexOriginalRecord,query=true,signal?:AbortSignal):Promise<CodexOriginalResult>{
 originalRecord(record);if(!isTauri)throw Error('原Codex任务恢复需要MOMO桌面端');
 signal?.throwIfAborted();
 const recoveryTaskId='codex_recovery_'+uid(24);
 if(recoveryTaskId===record.id||originalRecoveryQueries.has(recoveryTaskId))throw Error('恢复查询编号重复，已有查询正在进行');
 originalRecoveryQueries.add(recoveryTaskId);let finished=false,stopRequested=false;
 const stop=()=>{if(finished||stopRequested)return;stopRequested=true;void invoke('codex_bridge_cancel',{taskId:recoveryTaskId}).catch(()=>{});};
 signal?.addEventListener('abort',stop,{once:true});
 try{
 signal?.throwIfAborted();
 const pending=invoke<CodexOriginalResult>('codex_recover_original',{taskId:record.id,requestSha256:record.requestSha256,query,recoveryTaskId});
 if(signal?.aborted)stop();
 const result=await pending;signal?.throwIfAborted();originalRecord(result?.record);
 if(result.newGenerationCalls!==0||result.record.id!==record.id||result.record.requestSha256!==record.requestSha256||!sameOriginalScope(result.record.scope,record.scope)||record.threadId&&record.threadId!==result.record.threadId||record.turnId&&record.turnId!==result.record.turnId||!Array.isArray(result.images)||result.images.length!==result.record.outputs.length&&result.images.length!==0||result.images.some(s=>!/^data:image\/png;base64,/.test(s)))throw Error('原Codex任务身份/输出不符，保留待核对');
 if(result.status==='not-dispatched'&&([record,result.record].some(r=>!['prepared','failed'].includes(r.state)||r.threadId!==null||r.turnId!==null||r.dispatchSha256!==null||r.outputs.length)||result.images.length))throw Error('原Codex有派发或输出证据，不能认定未派发');
 return result;
 }finally{finished=true;signal?.removeEventListener('abort',stop);originalRecoveryQueries.delete(recoveryTaskId);}
}
