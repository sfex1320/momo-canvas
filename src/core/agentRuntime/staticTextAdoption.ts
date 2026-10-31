import type {AgentRuntimeRun as Run,AgentRuntimeTask as Task,AgentStaticTextAdoptionRecord as Record,AppNode,AgentQualityCheck} from '../types';
import {affectedAgentTasks} from './plan';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';

type Board={activeId:string|null;nodes:AppNode[];edges:Array<{id:string;source:string;target:string;sourceHandle?:string|null;targetHandle?:string|null}>};
export type AgentStaticTextPorts={
 getRun:(id:string)=>Run;getBoard:()=>Board;groupScope?:(r:Run,t:Task)=>string;acquire:(id:string,boardId:string)=>()=>void;assertIdle:(id:string,boardId:string)=>void;
 signature:(r:Run,t:Task,text?:string)=>string;fingerprint:(r:Run,t:Task,text?:string)=>string;protectedSignature:(r:Run,taskId:string)=>string;
 checks:(r:Run,text:string)=>AgentQualityCheck[];changeRun:(id:string,update:(r:Run)=>Run)=>Promise<void>;verifyContext?:(id:string,signal:AbortSignal)=>Promise<void>;
 replaceText:(boardId:string,nodeId:string,before:string,after:string)=>void;flushBoards:()=>Promise<void>;prepareAffected?:(id:string,taskIds:string[])=>Promise<void>;
};
const canonical=(v:unknown):string=>JSON.stringify(order(v));
function order(v:unknown):unknown{return Array.isArray(v)?v.map(order):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,order(x)])):v;}
function fail(s:string):never{throw Error(s)}
const pending=new Set(['prepared','text_applied','board_saved','conflict']);
const quarantined=new Set<string>();
const identity=(r:Record)=>canonical({...r,phase:undefined,finishedAt:undefined});
function checkedText(v:unknown,empty=false):asserts v is string{if(typeof v!=='string'||(!empty&&!v.trim())||v.length>12000||/data:[^;]+;base64,/i.test(v))fail('静态文字必须为1–12000字的原文，不接受内联媒体');}
function protectedRun(r:Run){const {staticTextAdoption:_i,projectCheckpoint:_checkpoint,status:_s,authorization:_a,events:_e,updatedAt:_u,activeSince:_as,...rest}=r;return {...rest,elapsedMs:r.elapsedMs??0};}
async function sha(v:unknown){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(v)))),b=>b.toString(16).padStart(2,'0')).join('');}
export function hasPendingAgentStaticText(r:Run){return !!r.staticTextAdoption&&(pending.has(r.staticTextAdoption.phase)||quarantined.has(r.staticTextAdoption.id));}
export function validateAgentStaticTextRecord(record:Record){
 const ids=new Set<string>(),rows:Record[]=[];let child:Record|undefined;for(let i:Record|undefined=record;i;i=i.previous){
  if(ids.size>=32||ids.has(i.id))fail('静态文字采用历史重复或超过32层');ids.add(i.id);
  for(const s of [i.id,i.runId,i.boardId,i.taskId,i.targetNodeId,i.reason,i.protectedSignature,i.groupScope,i.beforeSignature,i.observedSignature,i.afterSignature,i.beforeFingerprint,i.afterFingerprint])if(typeof s!=='string'||!s.trim()||s.length>16384)fail('静态采用标识/签名无效');
  for(const s of [i.runHash,i.beforeSHA256,i.afterSHA256])if(!/^[a-f0-9]{64}$/.test(s))fail('静态采用缺少真实SHA凭证');
  for(const s of [i.beforeText,i.afterText])checkedText(s);checkedText(i.observedText,true);
  if(i.schemaVersion!==1||!['prepared','text_applied','board_saved','committed','abandoned','conflict'].includes(i.phase)||!Number.isSafeInteger(i.baseRevision)||i.baseRevision<1||!Number.isFinite(i.preparedAt)||i.preparedAt<0||i.finishedAt!==undefined&&(!Number.isFinite(i.finishedAt)||i.finishedAt<i.preparedAt)||i.beforeText===i.afterText||!Array.isArray(i.affected)||i.affected.length>31||new Set(i.affected).size!==i.affected.length||i.affected.includes(i.taskId)||i.affected.some(x=>typeof x!=='string'||!x||x.length>128))fail('静态文字采用记录无效');
  if(child&&(i.runId!==record.runId||i.boardId!==record.boardId||!['committed','abandoned'].includes(i.phase)||child.baseRevision<i.baseRevision+(i.phase==='committed'?1:0)))fail('静态采用父记录归属或版本失效');
  rows.push(i);child=i;
 }
 for(let index=0;index<rows.length;index++){const i=rows[index];if(i.reversesId){const p=rows.slice(index+1).find(p=>p.taskId===i.taskId&&p.phase==='committed');if(!p||i.reversesId!==p.id||i.beforeText!==p.afterText||i.afterText!==p.beforeText||i.targetNodeId!==p.targetNodeId)fail('恢复旧文字未镜像同任务最近有效采用');}}
 if(new TextEncoder().encode(canonical(record)).byteLength>2*1024*1024)fail('静态采用历史超过2MiB，保留旧稿并停止新增事务');
}
export function agentCommittedStaticTexts(record:Record|undefined){if(!record)return [];validateAgentStaticTextRecord(record);const rows=new Map<string,Record>();for(let i:Record|undefined=record;i;i=i.previous)if(i.phase==='committed'&&!rows.has(i.taskId))rows.set(i.taskId,i);return [...rows.values()];}
export function assertAgentStaticTextTransition(before:Record|undefined,after:Record|undefined){
 if(!before){if(after&&after.phase!=='prepared')fail('静态采用必须先持久prepared');return;}
 if(!after)fail('不得删除静态采用历史');
 if(before.id!==after.id){if(!['committed','abandoned'].includes(before.phase)||after.phase!=='prepared'||canonical(after.previous)!==canonical(before))fail('新静态采用必须逐字保留原terminal历史');return;}
 const allowed:{[key:string]:string[]}={prepared:['prepared','text_applied','abandoned'],text_applied:['text_applied','board_saved'],board_saved:['board_saved','committed'],committed:['committed','conflict'],abandoned:['abandoned'],conflict:['conflict']};
 if(identity(before)!==identity(after)||!allowed[before.phase].includes(after.phase)||['committed','abandoned','conflict'].includes(before.phase)&&before.finishedAt!==after.finishedAt)fail('静态采用来源/历史不可改写，阶段不得跳过或倒退');
}
export function validateAgentStaticTextRun(run:Run){
 for(const t of run.tasks){const a=t.acceptedStaticText;if(!a)continue;checkedText(a.text);if(!['prompt','note'].includes(t.kind)||!a.inputSignature||!a.outputFingerprint||!Number.isFinite(a.acceptedAt)||a.acceptedAt<0||!['canvas-static','manual-adoption'].includes(a.source)||a.source==='manual-adoption'&&(!a.transactionId||!run.staticTextAdoption)||a.source==='canvas-static'&&a.transactionId!==undefined||t.status==='succeeded'&&(a.inputSignature!==t.inputSignature||a.outputFingerprint!==t.outputFingerprint))fail('静态已确认文字快照无效');}
 const root=run.staticTextAdoption;if(!root)return;validateAgentStaticTextRecord(root);
 for(let i:Record|undefined=root;i;i=i.previous){const t=run.tasks.find(t=>t.id===i!.taskId);if(i.runId!==run.id||i.boardId!==run.boardId||!run.applied||!t||!['prompt','note'].includes(t.kind)||t.textContract||t.nodeId!==i.targetNodeId||i.affected.some(id=>!run.tasks.some(t=>t.id===id))||run.revision<i.baseRevision+(['committed','conflict'].includes(i.phase)?1:0))fail('静态采用与原任务/版本不一致');}
 for(const t of run.tasks){const a=t.acceptedStaticText;if(a?.source==='manual-adoption'){let i:Record|undefined=root;while(i&&i.id!==a.transactionId)i=i.previous;if(!i||!['committed','conflict'].includes(i.phase)||i.taskId!==t.id||i.targetNodeId!==t.nodeId||i.afterText!==a.text||i.afterSignature!==a.inputSignature||i.afterFingerprint!==a.outputFingerprint)fail('人工静态快照缺少原采用来源');}}
 if(pending.has(root.phase)&&root.phase!=='conflict'&&run.revision!==root.baseRevision)fail('静态采用在途版本变化');
 for(const i of agentCommittedStaticTexts(root)){const t=run.tasks.find(t=>t.id===i.taskId)!,a=t.acceptedStaticText;if(a?.transactionId===i.id&&(a.text!==i.afterText||a.inputSignature!==i.afterSignature||a.outputFingerprint!==i.afterFingerprint||a.source!=='manual-adoption'))fail('静态采用发布快照不一致');}
}

/** 原静态文字的可恢复采用事务；不调用执行器，不创建attempt或模型审核。 */
export function createAgentStaticTextAdopter(ports:AgentStaticTextPorts){
 const owners=new Set<string>();const groupScope=(r:Run,t:Task)=>ports.groupScope?.(r,t)??agentOutputGroupScope(ports.getBoard(),t.nodeId);
 function context(id:string,taskId:string){const r=ports.getRun(id),b=ports.getBoard(),t=r.tasks.find(t=>t.id===taskId),n=b.nodes.find(n=>n.id===t?.nodeId);ports.assertIdle(id,r.boardId);if(r.videoDurationUpdate&&!['committed','abandoned'].includes(r.videoDurationUpdate.phase))fail("原视频时长更新尚待核对");
  if(b.activeId!==r.boardId||!r.applied||r.applying||r.activeSince||['running','planning','canceled'].includes(r.status)||!t||!n||!['prompt','note'].includes(t.kind)||t.textContract||n.type!==t.kind||t.status!=='succeeded'||n.data.ignored||n.data.status==='running'||t.dependsOn.length||t.inputs.length||b.edges.some(e=>e.target===n.id)||r.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))))fail('只允许原空闲静态prompt/note已确认文字；正文合同及在途任务不可代领');
  groupScope(r,t);return {r,b,t,n};
 }
 async function locked<T>(id:string,fn:()=>Promise<T>){const boardId=ports.getRun(id).boardId;if(owners.has(boardId))fail('原画布静态采用正在处理');owners.add(boardId);let release:(()=>void)|undefined;try{release=ports.acquire(id,boardId);return await fn();}finally{release?.();owners.delete(boardId);}}
 function sync(i:Record,signal:AbortSignal,position:'before'|'after',intent=true){
  signal.throwIfAborted();const {r,t,n}=context(i.runId,i.taskId);const original=intent?r.staticTextAdoption?.previous:r.staticTextAdoption;
  if(r.revision!==i.baseRevision||t.nodeId!==i.targetNodeId||canonical(original)!==canonical(i.previous)||intent&&(r.staticTextAdoption?.id!==i.id||identity(r.staticTextAdoption)!==identity(i)||!hasPendingAgentStaticText(r)||r.status!=='paused'))fail('静态采用原版本/归属/历史发生变化');
  if(String(n.data.text??'')!==(position==='before'?i.observedText:i.afterText)||ports.signature(r,t)!==(position==='before'?i.observedSignature:i.afterSignature)||ports.protectedSignature(r,t.id)!==i.protectedSignature||groupScope(r,t)!==i.groupScope||canonical(affectedAgentTasks(r.tasks,t.id).filter(id=>id!==t.id).sort())!==canonical([...i.affected].sort()))fail('静态采用文字、配置、分组或受影响范围变化');
  if(t.inputSignature!==i.beforeSignature||t.outputFingerprint!==i.beforeFingerprint)fail('已确认源签名或原指纹变化');
  if(ports.signature(r,t,i.beforeText)!==i.beforeSignature||ports.fingerprint(r,t,i.beforeText)!==i.beforeFingerprint||ports.signature(r,t,i.afterText)!==i.afterSignature||ports.fingerprint(r,t,i.afterText)!==i.afterFingerprint||t.acceptedStaticText&&(t.acceptedStaticText.text!==i.beforeText||t.acceptedStaticText.inputSignature!==i.beforeSignature||t.acceptedStaticText.outputFingerprint!==i.beforeFingerprint))fail('原已确认文字或新稿与冻结签名不一致');
  const errors=ports.checks(r,i.afterText).filter(q=>!q.passed&&q.severity!=='warning');if(errors.length)fail('静态新稿违反原硬约束：'+errors.map(q=>q.evidence).join('；'));
  return r;
 }
 async function guard(i:Record,signal:AbortSignal,p:'before'|'after',intent=true){const r=sync(i,signal,p,intent),hash=await sha(protectedRun(r));await ports.verifyContext?.(i.runId,signal);sync(i,signal,p,intent);if(hash!==i.runHash||await sha(i.beforeText)!==i.beforeSHA256||await sha(i.afterText)!==i.afterSHA256)fail('静态采用账本或原/新文字SHA变化');sync(i,signal,p,intent);}
 async function stage(i:Record,phase:'text_applied'|'board_saved',signal:AbortSignal){await guard(i,signal,'after');await ports.changeRun(i.runId,r=>{sync(i,signal,'after');return {...r,staticTextAdoption:{...r.staticTextAdoption!,phase}}});await guard(i,signal,'after');}
 async function finish(i:Record,signal:AbortSignal){
  await guard(i,signal,'after');await ports.flushBoards();await stage(i,'board_saved',signal);await ports.prepareAffected?.(i.runId,i.affected);await guard(i,signal,'after');
  await ports.changeRun(i.runId,r=>{sync(i,signal,'after');return {...r,status:'ready',revision:r.revision+1,authorization:undefined,
   tasks:r.tasks.map(t=>t.id===i.taskId?{...t,inputSignature:i.afterSignature,outputFingerprint:i.afterFingerprint,error:undefined,acceptedStaticText:{text:i.afterText,inputSignature:i.afterSignature,outputFingerprint:i.afterFingerprint,acceptedAt:Date.now(),source:'manual-adoption',transactionId:i.id},quality:[...ports.checks(r,i.afterText),{rule:'manual-static-adoption',passed:true,evidence:'人工定稿；本地规则未发现违例，不表示模型生成或语义审核通过'}]}:i.affected.includes(t.id)?{...t,status:'pending',contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t),
   staticTextAdoption:{...r.staticTextAdoption!,phase:'committed',finishedAt:Date.now()},events:[...r.events,{id:i.id,at:Date.now(),taskId:i.taskId,type:'static-text-adoption',message:`人工采用静态文字；保留原文及attempt，${i.affected.length}项下游待更新，新增模型调用0；${i.reason}`}].slice(-500)};});
  try{await controller.verifyCommitted(i.runId,signal);return ports.getRun(i.runId).staticTextAdoption!;}catch(error){quarantined.add(i.id);await ports.changeRun(i.runId,r=>r.staticTextAdoption?.id===i.id?{...r,status:r.status==='canceled'?'canceled':'needs_review',authorization:undefined,staticTextAdoption:{...r.staticTextAdoption,phase:'conflict'}}:r);throw error;}
 }
 const controller={
  async preview(id:string,taskId:string,text:string,reason:string,signal:AbortSignal,reversesId?:string):Promise<Record>{
   checkedText(text);if(!reason.trim()||reason.length>1200)fail('请填写1–1200字的采用原因');signal.throwIfAborted();const {r,t,n}=context(id,taskId);if(hasPendingAgentStaticText(r))fail('请先核对原静态采用事务');
   const before=structuredClone(r),observedText=String(n.data.text??'');checkedText(observedText,true);
   // 旧任务无精确快照时只认当前仍与已确认指纹、签名一致的原文，不从计划文字推断旧稿。
   const accepted=t.acceptedStaticText,prior=accepted?.text??observedText;
   if(ports.fingerprint(r,t,prior)!==t.outputFingerprint||ports.signature(r,t,prior)!==t.inputSignature||accepted&&(accepted.inputSignature!==t.inputSignature||accepted.outputFingerprint!==t.outputFingerprint))fail('没有可核对的原已确认文字快照；保留当前草稿，不能猜测旧正文');
   if(prior===text)fail('新稿与已确认原文相同');
   if(reversesId){const old=agentCommittedStaticTexts(r.staticTextAdoption).find(i=>i.taskId===taskId);if(!old||old.id!==reversesId||old.beforeText!==text||old.afterText!==prior)fail('旧稿恢复来源已变化');}
   const i:Record={schemaVersion:1,id:crypto.randomUUID(),runId:id,boardId:r.boardId,taskId,targetNodeId:t.nodeId,phase:'prepared',baseRevision:r.revision,runHash:await sha(protectedRun(r)),protectedSignature:ports.protectedSignature(r,t.id),groupScope:groupScope(r,t),beforeText:prior,observedText,afterText:text,beforeSHA256:await sha(prior),afterSHA256:await sha(text),beforeSignature:t.inputSignature!,observedSignature:ports.signature(r,t),afterSignature:ports.signature(r,t,text),beforeFingerprint:t.outputFingerprint!,afterFingerprint:ports.fingerprint(r,t,text),affected:affectedAgentTasks(r.tasks,t.id).filter(id=>id!==t.id),reason,preparedAt:Date.now(),...(r.staticTextAdoption?{previous:structuredClone(r.staticTextAdoption)}:{}),...(reversesId?{reversesId}:{})};
   validateAgentStaticTextRecord(i);if(canonical(protectedRun(ports.getRun(id)))!==canonical(protectedRun(before)))fail('预览期间原账本变化');await guard(i,signal,'before',false);return structuredClone(i);
  },
  async apply(record:Record,signal:AbortSignal){const i=structuredClone(record);validateAgentStaticTextRecord(i);if(i.phase!=='prepared')fail('只能采用原prepared预览');return locked(i.runId,async()=>{
   await guard(i,signal,'before',false);await ports.changeRun(i.runId,r=>{sync(i,signal,'before',false);if(hasPendingAgentStaticText(r))fail('原静态采用尚未结束');return {...r,status:'paused',authorization:undefined,staticTextAdoption:i};});
   await guard(i,signal,'before');ports.replaceText(i.boardId,i.targetNodeId,i.observedText,i.afterText);await stage(i,'text_applied',signal);return finish(i,signal);
  });},
  async verifyCommitted(id:string,signal:AbortSignal){
   const run=ports.getRun(id);if(hasPendingAgentStaticText(run))fail('静态文字采用待核对或冲突，未执行下游');
   for(const i of agentCommittedStaticTexts(run.staticTextAdoption)){
    const t=run.tasks.find(t=>t.id===i.taskId);if(t?.status!=='succeeded')continue;
    signal.throwIfAborted();const a=t.acceptedStaticText;
    if(a?.source==='canvas-static'&&a.acceptedAt>=i.preparedAt&&a.inputSignature===t.inputSignature&&a.outputFingerprint===t.outputFingerprint&&ports.signature(run,t)===a.inputSignature&&ports.fingerprint(run,t)===a.outputFingerprint)continue;
    const b=ports.getBoard(),n=b.nodes.find(n=>n.id===i.targetNodeId);
    if(b.activeId!==i.boardId||!n||n.type!==t.kind||n.data.ignored||String(n.data.text??'')!==i.afterText||a?.transactionId!==i.id||a.text!==i.afterText||t.inputSignature!==i.afterSignature||t.outputFingerprint!==i.afterFingerprint||ports.signature(run,t)!==i.afterSignature||ports.fingerprint(run,t)!==i.afterFingerprint||await sha(i.afterText)!==i.afterSHA256)fail('原静态采用文字/来源已变化，不能沿用成功状态');
    signal.throwIfAborted();if(ports.getRun(id)!==run||ports.signature(run,t)!==i.afterSignature||ports.fingerprint(run,t)!==i.afterFingerprint)fail('核对静态采用期间任务或文字变化');groupScope(run,t);
   }
  },
  async inspect(id:string):Promise<{position:'before'|'after'|'conflict'|'committed'|'abandoned';record:Record;reason?:string}>{const raw=ports.getRun(id).staticTextAdoption;if(!raw)fail('没有原静态文字采用');validateAgentStaticTextRecord(raw);const i=structuredClone(raw);
   if(i.phase==='committed'||i.phase==='abandoned'){await controller.verifyCommitted(id,new AbortController().signal);return {position:i.phase,record:i};}
   if(i.phase==='conflict')return {position:'conflict' as const,record:i,reason:'原采用已隔离'};
   const n=ports.getBoard().nodes.find(n=>n.id===i.targetNodeId),current=String(n?.data.text??''),position=current===i.afterText?'after':current===i.observedText?'before':'conflict';
   if(position==='conflict')return {position,record:i,reason:'目标已有新的文字草稿，未覆盖'};
   try{await guard(i,new AbortController().signal,position);return {position,record:i};}catch(e){return {position:'conflict' as const,record:i,reason:String(e)};}
  },
  async recover(id:string,action:'finish'|'abandon',signal:AbortSignal){return locked(id,async()=>{
   const state=await controller.inspect(id),i=state.record;if(state.position==='conflict')fail(state.reason??'静态采用现场冲突');if(state.position==='committed'||state.position==='abandoned')return i;const position=state.position;
   if(action==='abandon'){if(i.phase!=='prepared'||String(ports.getBoard().nodes.find(n=>n.id===i.targetNodeId)?.data.text??'')!==i.observedText)fail('已经应用文字，不能自动回滚用户草稿');await guard(i,signal,position);await ports.changeRun(id,r=>{sync(i,signal,position);return {...r,staticTextAdoption:{...i,phase:'abandoned',finishedAt:Date.now()},authorization:undefined};});return ports.getRun(id).staticTextAdoption!;}
   if(state.position==='before'){await guard(i,signal,'before');ports.replaceText(i.boardId,i.targetNodeId,i.observedText,i.afterText);}if(i.phase==='prepared')await stage(i,'text_applied',signal);return finish(i,signal);
  });},
 };
 return controller;
}
