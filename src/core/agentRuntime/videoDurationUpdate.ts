import {createAgentParameterCommit} from './parameterCommit';
import type {AgentRuntimeRun as Run,AgentRuntimeTask,AgentVideoDurationValue as Duration,AgentVideoAspectValue as Aspect,AgentVideoAudioValue as Audio,AgentVideoDurationUpdateRecord as DurationIntent,AgentVideoAspectUpdateRecord as AspectIntent,AgentVideoAudioUpdateRecord as AudioIntent,AgentVideoParameterUpdateRecord as Intent,AppNode,AgentInputRebindEdge} from '../types';
import {validateAgentVideoDuration as duration,readAgentVideoDuration as readDuration,applyAgentVideoDuration as putDuration,validateAgentVideoAspect as aspect,readAgentVideoAspect as readAspect,applyAgentVideoAspect as putAspect,validateAgentVideoAudio as audio,readAgentVideoAudio as readAudio,applyAgentVideoAudio as putAudio} from './videoDurationPolicy';
import {validateAgentGroupInputRun} from './groupInputAdoption';
import {agentTaskPhysicalSources,agentGroupOutputConsumers,hasPendingAgentGroupInput} from './groupInputs';
type Board={activeId:string|null;loaded?:boolean;nodes:AppNode[];edges:AgentInputRebindEdge[]};
type Parameter='duration'|'aspect'|'audio';
type Action='apply-and-finish'|'finish'|'abandon';
export type AgentVideoDurationUpdatePorts={getRun:(id:string)=>Run;getBoard:()=>Board;acquire:(id:string,boardId:string)=>()=>void;assertIdle:(id:string,boardId:string)=>void;assertTarget:(task:AgentRuntimeTask,node:AppNode)=>void;assertValue:(task:AgentRuntimeTask,node:AppNode,value:Duration)=>void;fingerprint:(value:unknown)=>string;modelSignature:()=>string;targetModelSignature:(task:AgentRuntimeTask,node:AppNode)=>string;changeRun:(id:string,update:(r:Run)=>Run)=>Promise<void>;replaceDuration:(boardId:string,nodeId:string,before:Duration,after:Duration)=>void;flushBoards:()=>Promise<void>;
 assertAspectTarget?:(task:AgentRuntimeTask,node:AppNode)=>void;assertAspectValue?:(task:AgentRuntimeTask,node:AppNode,value:Aspect)=>void;aspectPolicySignature?:(task:AgentRuntimeTask,node:AppNode)=>string;replaceAspect?:(boardId:string,nodeId:string,before:Aspect,after:Aspect)=>void;
 assertAudioTarget?:(task:AgentRuntimeTask,node:AppNode)=>void;assertAudioValue?:(task:AgentRuntimeTask,node:AppNode,value:Audio)=>void;audioPolicySignature?:(task:AgentRuntimeTask,node:AppNode)=>string;replaceAudio?:(boardId:string,nodeId:string,before:Audio,after:Audio)=>void;
};
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const stable=(v:unknown)=>JSON.stringify(ordered(v)),same=(a:unknown,b:unknown)=>stable(a)===stable(b),terminal=(i:Intent)=>['committed','abandoned'].includes(i.phase),quarantined=new Set<string>();
function fail(message:string):never{throw Error(message)}
export const isAgentVideoAspectUpdate=(i:Intent):i is AspectIntent=>i.parameter==='aspect';
export const isAgentVideoAudioUpdate=(i:Intent):i is AudioIntent=>i.parameter==='audio';
export const isAgentVideoDurationUpdate=(i:Intent):i is DurationIntent=>i.parameter===undefined||i.parameter==='duration';
const parameter=(i:Intent):Parameter=>isAgentVideoAspectUpdate(i)?'aspect':isAgentVideoAudioUpdate(i)?'audio':'duration';
const key=(i:Intent)=>i.taskId+'\u0000'+parameter(i);
const label=(kind:Parameter)=>kind==='aspect'?'画幅':kind==='audio'?'生成音频':'时长';
const appliedPhase=(i:Intent)=>isAgentVideoAspectUpdate(i)?'aspect_applied':isAgentVideoAudioUpdate(i)?'audio_applied':'duration_applied';
const value=(i:Intent,position:'before'|'after')=>isAgentVideoAspectUpdate(i)?(position==='before'?i.beforeAspect:i.afterAspect):isAgentVideoAudioUpdate(i)?(position==='before'?i.beforeAudio:i.afterAudio):i[position];
const readValue=(data:Record<string,unknown>,i:Intent)=>isAgentVideoAspectUpdate(i)?readAspect(data):isAgentVideoAudioUpdate(i)?readAudio(data):readDuration(data);
const putValue=(data:Record<string,unknown>,i:Intent,position:'before'|'after')=>isAgentVideoAspectUpdate(i)?putAspect(data,position==='before'?i.beforeAspect:i.afterAspect):isAgentVideoAudioUpdate(i)?putAudio(data,position==='before'?i.beforeAudio:i.afterAudio):putDuration(data,i[position]);
const identity=(i:Intent)=>stable({...i,phase:undefined,finishedAt:undefined});
function history(i:Intent){
 const rows:Intent[]=[],ids=new Set<string>();
 for(let p:Intent|undefined=i;p;p=p.previous){
  if(ids.has(p.id)||rows.length>=32)fail('视频参数历史重复或超过32层');ids.add(p.id);rows.push(p);
  if(typeof p.targetModelSignature!=='string'||!p.targetModelSignature||p.targetModelSignature.length>512)fail('视频参数精确模型证明格式无效');
  if(isAgentVideoAspectUpdate(p)){
   if('before' in p||'after' in p||'beforeAudio' in p||'afterAudio' in p||'audioPolicySignature' in p||typeof p.aspectPolicySignature!=='string'||!p.aspectPolicySignature||p.aspectPolicySignature.length>512)fail('视频画幅凭证不得混入其他参数字段，且须有原枚举/协议证明');aspect(p.beforeAspect);aspect(p.afterAspect);
  }else if(isAgentVideoAudioUpdate(p)){
   if('before' in p||'after' in p||'beforeAspect' in p||'afterAspect' in p||'aspectPolicySignature' in p||typeof p.audioPolicySignature!=='string'||!p.audioPolicySignature||p.audioPolicySignature.length>512)fail('视频音频凭证不得混入时长/画幅字段，且须有原协议证明');audio(p.beforeAudio);audio(p.afterAudio);if(!p.afterAudio.present&&!p.reversesId)fail('未设置音频只允许镜像恢复原记录');
  }else{
   if(p.parameter!==undefined&&p.parameter!=='duration'||'beforeAspect' in p||'afterAspect' in p||'aspectPolicySignature' in p||'beforeAudio' in p||'afterAudio' in p||'audioPolicySignature' in p)fail('旧视频时长凭证不得改解释为其他参数');duration(p.before);duration(p.after);
  }
  for(const s of [p.id,p.runId,p.boardId,p.taskId,p.nodeId,p.runSignature,p.boardBeforeSignature,p.boardAfterSignature,p.modelSignature,p.reason])if(typeof s!=='string'||!s.trim()||s.length>16384)fail('视频参数意图缺少原归属或签名');
  if(p.schemaVersion!==1||!['prepared',appliedPhase(p),'board_saved','committed','abandoned','conflict'].includes(p.phase)||same(value(p,'before'),value(p,'after'))||!Number.isSafeInteger(p.baseRevision)||p.baseRevision<1||!Number.isFinite(p.preparedAt)||p.preparedAt<0||p.finishedAt!==undefined&&(!Number.isFinite(p.finishedAt)||p.finishedAt<p.preparedAt)||p.reason.length>1200||!Array.isArray(p.affected)||!p.affected.includes(p.taskId)||p.affected.length>32||new Set(p.affected).size!==p.affected.length||p.affected.some(id=>typeof id!=='string'||!id||id.length>128))fail('视频参数意图阶段、范围或数值无效');
  if(rows.length>1){const child=rows[rows.length-2];if(p.runId!==i.runId||p.boardId!==i.boardId||!terminal(p)||child.baseRevision<p.baseRevision+(p.phase==='committed'?1:0))fail('视频参数父历史归属或版本失效');}
 }
 if(new TextEncoder().encode(stable(i)).byteLength>2*1024*1024)fail('视频参数历史超过2MiB，保留旧记录');
 for(let n=0;n<rows.length;n++){const x=rows[n];if(x.reversesId){const previous=rows.slice(n+1).find(p=>key(p)===key(x)&&p.phase==='committed');if(!previous||previous.id!==x.reversesId||previous.nodeId!==x.nodeId||!same(value(x,'before'),value(previous,'after'))||!same(value(x,'after'),value(previous,'before')))fail('恢复旧视频参数必须镜像同任务同参数最近有效更新');}}
 return rows;
}
/** 兼容原名称；同一槽中的aspect在途/隔离也必须阻断全部原事务。 */
export function hasPendingAgentVideoDurationUpdate(r:Run){return !!r.videoDurationUpdate&&(!terminal(r.videoDurationUpdate)||quarantined.has(r.videoDurationUpdate.id));}
export function assertAgentVideoDurationTransition(before:Intent|undefined,after:Intent|undefined){
 if(!before){if(after&&after.phase!=='prepared')fail('视频参数更新必须先保存prepared');return;}
 if(!after)fail('视频参数原历史不可删除');
 if(before.id!==after.id){if(!terminal(before)||after.phase!=='prepared'||!same(after.previous,before))fail('新视频参数意图必须保留原terminal父记录');return;}
 const phases:Record<string,string[]>={prepared:['prepared',appliedPhase(before),'abandoned'],duration_applied:['duration_applied','board_saved'],aspect_applied:['aspect_applied','board_saved'],audio_applied:['audio_applied','board_saved'],board_saved:['board_saved','committed'],committed:['committed','conflict'],abandoned:['abandoned'],conflict:['conflict']};
 if(identity(before)!==identity(after)||!phases[before.phase]?.includes(after.phase)||['committed','abandoned','conflict'].includes(before.phase)&&before.finishedAt!==after.finishedAt)fail('视频参数来源不可改写，阶段不得跳过或倒退');
}
export function validateAgentVideoDurationRun(r:Run){
 if(!r.videoDurationUpdate)return;const rows=history(r.videoDurationUpdate);
 for(const i of rows){const t=r.tasks.find(t=>t.id===i.taskId);if(i.runId!==r.id||i.boardId!==r.boardId||!r.applied||!t||t.kind!=='videoGen'||t.nodeId!==i.nodeId||i.affected.some(id=>!r.tasks.some(t=>t.id===id))||r.revision<i.baseRevision+(['committed','conflict'].includes(i.phase)?1:0))fail('视频参数意图不属于原任务或版本');}
 if(!terminal(r.videoDurationUpdate)&&r.videoDurationUpdate.phase!=='conflict'&&r.revision!==r.videoDurationUpdate.baseRevision)fail('在途视频参数意图版本已变化');
 const seen=new Set<string>();for(const i of rows){if(i.phase!=='committed'||seen.has(key(i)))continue;seen.add(key(i));if(!same(readValue(r.tasks.find(t=>t.id===i.taskId)!.data,i),value(i,'after')))fail('原任务视频参数与已采用历史不一致');}
}
const closed=(r:Run,root:string)=>{const found=new Set([root]);for(let step=0;step<r.tasks.length;step++){let added=false;for(const t of r.tasks)if(!found.has(t.id)&&t.dependsOn.some(id=>found.has(id))){found.add(t.id);added=true;}if(!added)break;}return r.tasks.filter(t=>found.has(t.id)).map(t=>t.id);};
/** 同一原run参数事务；旧时长API/记录缺省继续duration，不创建第二执行器或账本。 */
export function createAgentVideoDurationUpdater(p:AgentVideoDurationUpdatePorts){
 const runSignature=(r:Run)=>{const {videoDurationUpdate:_i,status:_s,authorization:_a,events:_e,updatedAt:_u,projectCheckpoint:_p,activeSince:_ac,...rest}=r;return p.fingerprint(ordered({...rest,elapsedMs:r.elapsedMs??0}));};
 const boardSignature=(b:Board,projection?:{nodeId:string;intent:Intent;position:'before'|'after'})=>p.fingerprint(ordered({activeId:b.activeId,nodes:b.nodes.map(n=>({id:n.id,type:n.type,parentId:n.parentId,position:n.position,style:n.style,data:projection&&n.id===projection.nodeId?putValue(n.data,projection.intent,projection.position):n.data})),edges:b.edges.map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??null,targetHandle:e.targetHandle??null}))}));
 function assertTarget(kind:Parameter,t:AgentRuntimeTask,n:AppNode){if(kind==='aspect'){if(!p.assertAspectTarget||!p.assertAspectValue||!p.aspectPolicySignature||!p.replaceAspect)fail('原画幅事务端口未接入');p.assertAspectTarget(t,n);}else if(kind==='audio'){if(!p.assertAudioTarget||!p.assertAudioValue||!p.audioPolicySignature||!p.replaceAudio)fail('原音频事务端口未接入');p.assertAudioTarget(t,n);}else p.assertTarget(t,n);}
 function assertValue(i:Intent,t:AgentRuntimeTask,n:AppNode){if(isAgentVideoAspectUpdate(i)){assertTarget('aspect',t,n);p.assertAspectValue!(t,n,i.afterAspect);if(p.aspectPolicySignature!(t,n)!==i.aspectPolicySignature)fail('原视频画幅模型/协议/枚举证明已变化');}else if(isAgentVideoAudioUpdate(i)){assertTarget('audio',t,n);p.assertAudioValue!(t,n,i.afterAudio);if(p.audioPolicySignature!(t,n)!==i.audioPolicySignature)fail('原视频生成音频模型/协议证明已变化');}else p.assertValue(t,n,i.after);}
 // 只复用已采用的平层静态文字上下文；完整组记录/状态仍冻结在原runSignature中。
 function durationTextGroup(r:Run,b:Board,t:AgentRuntimeTask,kind:Parameter){
  const state=t.groupInputs;if(!state)return;
  if(kind!=='duration'||t.kind!=='videoGen'||!r.groupInputAdoption||hasPendingAgentGroupInput(r))fail('原视频参数闭包含尚不支持的组输入');
  validateAgentGroupInputRun(r);let adoption:Run['groupInputAdoption']=r.groupInputAdoption;while(adoption&&!(adoption.phase==='committed'&&adoption.changes.some(c=>c.taskId===t.id)))adoption=adoption.previous;
  if(!adoption||adoption.contextFiles.length||adoption.foreignScopes?.length||adoption.foreignFiles?.length)fail('时长更新须保留此消费者已采用的纯静态文字组凭证');
  for(const binding of state.bindings){
   const groups=b.nodes.filter(n=>n.id===binding.groupId),members=b.nodes.filter(n=>n.parentId===binding.groupId);
   if(binding.taskIds.length||binding.groupTree||binding.foreignScope||!binding.contextNodeIds.length||groups.length!==1||groups[0].type!=='group'||groups[0].parentId||groups[0].data.ignored||groups[0].data.layerGroup||groups[0].data.artboard||groups[0].data.posterJob||!['idle','done',undefined].some(status=>status===groups[0].data.status)||members.length!==binding.contextNodeIds.length||members.some(n=>!binding.contextNodeIds.includes(n.id)||n.type!=='prompt'||n.data.ignored||!['idle','done',undefined].some(status=>status===n.data.status)||typeof n.data.text!=='string'||!n.data.text.trim()||r.tasks.some(task=>task.nodeId===n.id)||b.nodes.filter(v=>v.id===n.id).length!==1||['src','result','results','resultUrl','resultUrls','videoResults','textOut','picked','referenceImages'].some(k=>n.data[k]!==undefined))||b.edges.some(e=>e.target===binding.groupId||members.some(n=>n.id===e.target)))fail('时长更新仅支持原平层普通组的独立静态文字，不扩展任务/媒体/嵌套或外部组');
   agentGroupOutputConsumers(r,b,members[0].id);
  }
  const expected=agentTaskPhysicalSources(r,t,b),actual=b.edges.filter(e=>e.target===t.nodeId).map(e=>e.source);if(actual.length!==expected.length||expected.some(id=>!actual.includes(id)))fail('原已采用文字组的物理输入已变化');
 }
 function context(id:string,taskId:string,kind:Parameter){
  const r=p.getRun(id),b=p.getBoard(),t=r.tasks.find(t=>t.id===taskId),n=b.nodes.find(n=>n.id===t?.nodeId);p.assertIdle(id,r.boardId);
  if(!r.applied||r.applying||r.activeSince||b.loaded===false||b.activeId!==r.boardId||['planning','running','canceled'].includes(r.status)||r.directorBinding||r.designBinding||!t||!n||t.kind!=='videoGen'||n.type!==t.kind||n.parentId||n.data.ignored||n.data.status==='running')fail('仅支持原空闲顶层视频任务的参数更新，绑定导演/设计项目尚待扩展');
  assertTarget(kind,t,n);
  if([r.inputRebind,r.inputRebindBatch,r.assetReplacement,r.staticTextAdoption,r.groupInputAdoption,r.seedUpdate,r.imageSizeUpdate].some(i=>i&&!['committed','abandoned'].includes(i.phase))||r.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))))fail('其他原事务或未知提交尚待核对');
  const affected=closed(r,taskId),ids=new Set(affected.map(id=>r.tasks.find(t=>t.id===id)!.nodeId));
  for(const a of r.tasks.filter(t=>affected.includes(t.id))){const node=b.nodes.find(n=>n.id===a.nodeId);if(!node||node.type!==a.kind||node.parentId||node.data.ignored||node.data.status==='running')fail('原视频参数闭包含组输入或不可更新节点');durationTextGroup(r,b,a,kind);}
  for(const e of b.edges.filter(e=>ids.has(e.source)))if(!ids.has(e.target)||!r.tasks.find(t=>t.nodeId===e.target)?.dependsOn.includes(r.tasks.find(t=>t.nodeId===e.source)!.id))fail('原视频参数闭包含外部或未声明出口');
  return{r,b,t,n,affected};
 }
 function check(i:Intent,s:AbortSignal,position:'before'|'after',intent=true){
  s.throwIfAborted();const {r,b,t,n,affected}=context(i.runId,i.taskId,parameter(i));assertValue(i,t,n);
  if(r.revision!==i.baseRevision||r.boardId!==i.boardId||t.nodeId!==i.nodeId||runSignature(r)!==i.runSignature||p.modelSignature()!==i.modelSignature||!i.targetModelSignature||p.targetModelSignature(t,n)!==i.targetModelSignature||!same(affected,i.affected)||!same(readValue(t.data,i),value(i,'before'))||boardSignature(b,{nodeId:n.id,intent:i,position:'before'})!==i.boardBeforeSignature||boardSignature(b,{nodeId:n.id,intent:i,position:'after'})!==i.boardAfterSignature||boardSignature(b)!==(position==='before'?i.boardBeforeSignature:i.boardAfterSignature)||!same(readValue(n.data,i),value(i,position))||!same(intent?r.videoDurationUpdate?.previous:r.videoDurationUpdate,i.previous)||intent&&(r.videoDurationUpdate?.id!==i.id||identity(r.videoDurationUpdate)!==identity(i)||r.status!=='paused'))fail('原视频参数任务、模型、画布或父凭证已有新编辑');
 }
 async function locked<T>(id:string,fn:()=>Promise<T>){const release=p.acquire(id,p.getRun(id).boardId);try{return await fn()}finally{release()}}
 async function stage(i:Intent,phase:Intent['phase'],s:AbortSignal){await p.changeRun(i.runId,r=>{check(i,s,'after');return{...r,videoDurationUpdate:{...r.videoDurationUpdate!,phase} as Intent}});check(i,s,'after');}
 function replace(i:Intent){if(isAgentVideoAspectUpdate(i))p.replaceAspect!(i.boardId,i.nodeId,i.beforeAspect,i.afterAspect);else if(isAgentVideoAudioUpdate(i))p.replaceAudio!(i.boardId,i.nodeId,i.beforeAudio,i.afterAudio);else p.replaceDuration(i.boardId,i.nodeId,i.before,i.after);}
 const commitFor=(phase:string)=>createAgentParameterCommit<Intent>({appliedPhase:phase,phase:i=>p.getRun(i.runId).videoDurationUpdate!.phase,guard:(i,s)=>check(i,s,'after'),flush:p.flushBoards,saveBoard:(i,s)=>stage(i,'board_saved',s),publish:async(i,s)=>{await p.changeRun(i.runId,r=>{check(i,s,'after');return{...r,status:'paused',revision:r.revision+1,authorization:undefined,tasks:r.tasks.map(t=>i.affected.includes(t.id)?{...t,...(t.id===i.taskId?{data:putValue(t.data,i,'after')}:{}),status:'pending',contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t),videoDurationUpdate:{...r.videoDurationUpdate!,phase:'committed',finishedAt:Date.now()},events:[...r.events,{id:i.id,at:Date.now(),taskId:i.taskId,type:isAgentVideoAspectUpdate(i)?'video-aspect-update':isAgentVideoAudioUpdate(i)?'video-audio-update':'video-duration-update',message:`明确更新视频${label(parameter(i))}；${i.affected.length}项待更新，旧资产/尝试/预算保留，新增模型调用0；${i.reason}`}].slice(-500)};});},verify:(i,s)=>verifyCommitted(i.runId,s),current:i=>p.getRun(i.runId).videoDurationUpdate!,conflict:async i=>{quarantined.add(i.id);await p.changeRun(i.runId,r=>r.videoDurationUpdate?.id!==i.id||r.videoDurationUpdate.phase!=='committed'?r:({...r,status:r.status==='canceled'?'canceled':'needs_review',authorization:undefined,videoDurationUpdate:{...r.videoDurationUpdate!,phase:'conflict'}}));}});
 const commits={duration:commitFor('duration_applied'),aspect:commitFor('aspect_applied'),audio:commitFor('audio_applied')},finish=(i:Intent,s:AbortSignal)=>commits[parameter(i)](i,s);
 async function verifyCommitted(id:string,s:AbortSignal){
  s.throwIfAborted();const r=p.getRun(id);validateAgentVideoDurationRun(r);if(hasPendingAgentVideoDurationUpdate(r))fail('原视频参数更新尚待核对或已隔离');
  const seen=new Set<string>();for(let i=r.videoDurationUpdate;i;i=i.previous){if(i.phase!=='committed'||seen.has(key(i)))continue;seen.add(key(i));const t=r.tasks.find(t=>t.id===i!.taskId),n=p.getBoard().nodes.find(n=>n.id===i!.nodeId);
   if(p.getBoard().activeId!==r.boardId||!t||!n||n.type!=='videoGen'||n.parentId||!same(readValue(n.data,i),value(i,'after'))||!same(readValue(t.data,i),value(i,'after')))fail('原视频参数采用与当前节点/任务不一致，未沿用旧成功');
   assertTarget(parameter(i),t,n);assertValue(i,t,n);if(!i.targetModelSignature)fail('原视频参数回执缺少精确模型证明，保留旧记录等待核对');if(p.targetModelSignature(t,n)!==i.targetModelSignature)fail('原视频参数回执的精确模型已变化，不能继承');if(p.modelSignature()!==i.modelSignature)fail('原视频参数执行模型配置已变化，须核对原模型');
   for(const task of r.tasks.filter(t=>i!.affected.includes(t.id)))durationTextGroup(r,p.getBoard(),task,parameter(i));
  }
 }
 async function preview(kind:Parameter,id:string,taskId:string,after:Duration|Aspect|Audio,reason:string,s:AbortSignal,reversesId?:string):Promise<Intent>{
  s.throwIfAborted();await verifyCommitted(id,s);if(kind==='aspect')aspect(after);else if(kind==='audio')audio(after);else duration(after);if(typeof reason!=='string'||!reason.trim()||reason.length>1200)fail('请填写1–1200字视频参数更新原因');
  const {r,b,t,n,affected}=context(id,taskId,kind);validateAgentVideoDurationRun(r);if(hasPendingAgentVideoDurationUpdate(r))fail('原视频参数更新尚待核对');
  const common={schemaVersion:1 as const,id:crypto.randomUUID(),runId:id,boardId:r.boardId,taskId,nodeId:t.nodeId,phase:'prepared' as const,baseRevision:r.revision,affected,runSignature:runSignature(r),boardBeforeSignature:boardSignature(b),boardAfterSignature:'',modelSignature:p.modelSignature(),targetModelSignature:p.targetModelSignature(t,n),reason,preparedAt:Date.now(),...(r.videoDurationUpdate?{previous:structuredClone(r.videoDurationUpdate)}:{}),...(reversesId?{reversesId}:{})};
  const i:Intent=kind==='aspect'?{...common,parameter:'aspect',beforeAspect:readAspect(t.data),afterAspect:structuredClone(after) as Aspect,aspectPolicySignature:p.aspectPolicySignature!(t,n)}:kind==='audio'?{...common,parameter:'audio',beforeAudio:readAudio(t.data),afterAudio:structuredClone(after) as Audio,audioPolicySignature:p.audioPolicySignature!(t,n)}:{...common,before:readDuration(t.data),after:structuredClone(after) as Duration};
  if(isAgentVideoAudioUpdate(i)&&!i.afterAudio.present&&!reversesId)fail('未设置音频只允许明确恢复原缺省');if(isAgentVideoAspectUpdate(i)&&!i.afterAspect.present&&!reversesId)fail('未设置画幅只允许明确恢复原缺省');assertValue(i,t,n);
  if(!same(value(i,'before'),readValue(n.data,i))||same(value(i,'before'),value(i,'after')))fail('节点视频参数与原任务不一致或没有变化');
  i.boardAfterSignature=boardSignature(b,{nodeId:n.id,intent:i,position:'after'});history(i);check(i,s,'before',false);return i;
 }
 async function apply(record:Intent,s:AbortSignal){const i=structuredClone(record);history(i);if(i.phase!=='prepared')fail('只能采用原prepared视频参数预览');return locked(i.runId,async()=>{await verifyCommitted(i.runId,s);check(i,s,'before',false);if(hasPendingAgentVideoDurationUpdate(p.getRun(i.runId)))fail('原视频参数更新尚未结束');await p.changeRun(i.runId,r=>{check(i,s,'before',false);return{...r,status:'paused',authorization:undefined,videoDurationUpdate:i}});check(i,s,'before');replace(i);await stage(i,appliedPhase(i),s);return finish(i,s);});}
 async function inspect(id:string,kind:Parameter):Promise<{position:'before'|'after'|'committed'|'abandoned'|'conflict';record:Intent;reason?:string}>{
  const raw=p.getRun(id).videoDurationUpdate;if(!raw)fail('没有原视频参数意图');history(raw);if(parameter(raw)!==kind)fail('原视频参数意图属于'+label(parameter(raw))+'，请使用对应核对入口');const i=structuredClone(raw);
  if(terminal(i)){await verifyCommitted(id,new AbortController().signal);return{position:i.phase as 'committed'|'abandoned',record:i};}if(i.phase==='conflict')return{position:'conflict',record:i,reason:'原视频参数意图已隔离'};
  const sig=boardSignature(p.getBoard()),position=sig===i.boardBeforeSignature?'before':sig===i.boardAfterSignature?'after':'conflict';if(position==='conflict')return{position,record:i,reason:'原画布已有新编辑，保留现场'};
  try{check(i,new AbortController().signal,position);return{position,record:i};}catch(e){return{position:'conflict',record:i,reason:String(e)};}
 }
 async function recover(id:string,kind:Parameter,action:Action,s:AbortSignal){return locked(id,async()=>{s.throwIfAborted();const state=await inspect(id,kind),i=state.record;if(state.position==='conflict')fail(state.reason??'原视频参数现场冲突');if(state.position==='committed'||state.position==='abandoned')return i;
  if(action==='abandon'){if(i.phase!=='prepared'||state.position!=='before')fail('视频参数已经应用，不能自动回滚现场');check(i,s,'before');await p.changeRun(id,r=>{check(i,s,'before');return{...r,videoDurationUpdate:{...r.videoDurationUpdate!,phase:'abandoned',finishedAt:Date.now()}}});return p.getRun(id).videoDurationUpdate!;}
  if(state.position==='before'){if(action!=='apply-and-finish'||!['prepared',appliedPhase(i)].includes(i.phase))fail('尚未应用视频参数，须明确采用原意图');check(i,s,'before');replace(i);}if(p.getRun(id).videoDurationUpdate!.phase==='prepared')await stage(i,appliedPhase(i),s);return finish(i,s);
 });}
 const requireDuration=(i:Intent):DurationIntent=>{if(!isAgentVideoDurationUpdate(i))fail('其他参数回执不能使用旧时长参数入口');return i;},requireAspect=(i:Intent):AspectIntent=>{if(!isAgentVideoAspectUpdate(i))fail('时长回执不能使用画幅参数入口');return i;};
 const requireAudio=(i:Intent):AudioIntent=>{if(!isAgentVideoAudioUpdate(i))fail('其他参数回执不能使用音频参数入口');return i;};
 return{
  preview:async(id:string,taskId:string,after:Duration,reason:string,s:AbortSignal,reversesId?:string)=>requireDuration(await preview('duration',id,taskId,after,reason,s,reversesId)),
  apply:async(i:DurationIntent,s:AbortSignal)=>requireDuration(await apply(requireDuration(i),s)),
  inspect:async(id:string)=>{const state=await inspect(id,'duration');return{...state,record:requireDuration(state.record)};},recover:async(id:string,action:Action,s:AbortSignal)=>requireDuration(await recover(id,'duration',action,s)),verifyCommitted,
  previewAspect:async(id:string,taskId:string,after:Aspect,reason:string,s:AbortSignal,reversesId?:string)=>requireAspect(await preview('aspect',id,taskId,after,reason,s,reversesId)),
  applyAspect:async(i:AspectIntent,s:AbortSignal)=>requireAspect(await apply(requireAspect(i),s)),
  inspectAspect:async(id:string)=>{const state=await inspect(id,'aspect');return{...state,record:requireAspect(state.record)};},recoverAspect:async(id:string,action:Action,s:AbortSignal)=>requireAspect(await recover(id,'aspect',action,s)),
  previewAudio:async(id:string,taskId:string,after:Audio,reason:string,s:AbortSignal,reversesId?:string)=>requireAudio(await preview('audio',id,taskId,after,reason,s,reversesId)),
  applyAudio:async(i:AudioIntent,s:AbortSignal)=>requireAudio(await apply(requireAudio(i),s)),
  inspectAudio:async(id:string)=>{const state=await inspect(id,'audio');return{...state,record:requireAudio(state.record)};},recoverAudio:async(id:string,action:Action,s:AbortSignal)=>requireAudio(await recover(id,'audio',action,s)),
 };
}
