import { createAgentParameterCommit } from './parameterCommit';
import { effectiveParams, extractAndPruneVariant, resolveComfyVariantId } from '../services/comfy';
import type { AgentComfyParameterUpdateRecord as Intent, AgentComfyParameterValue as Value, AgentRuntimeRun as Run, AppNode, AgentInputRebindEdge, ComfyData, ComfyExposedParam, ComfyTemplate } from '../types';

type Board={activeId:string|null;loaded?:boolean;nodes:AppNode[];edges:AgentInputRebindEdge[]};
export type AgentComfyParameterPorts={
 getRun:(id:string)=>Run;getBoard:()=>Board;getTemplates:()=>ComfyTemplate[];acquire:(id:string,boardId:string)=>()=>void;assertIdle:(id:string,boardId:string)=>void;
 fingerprint:(value:unknown)=>string;changeRun:(id:string,update:(r:Run)=>Run)=>Promise<void>;replace:(boardId:string,nodeId:string,before:Value,after:Value)=>void;flushBoards:()=>Promise<void>;
};
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const stable=(v:unknown)=>JSON.stringify(ordered(v)),same=(a:unknown,b:unknown)=>stable(a)===stable(b),terminal=(i:Intent)=>['committed','abandoned'].includes(i.phase),quarantined=new Set<string>();
const forbidden=new Set(['__proto__','prototype','constructor']);
function fail(message:string):never{throw Error(message)}
function scalar(value:unknown):asserts value is string|number|boolean{if(!['string','number','boolean'].includes(typeof value)||typeof value==='number'&&!Number.isFinite(value)||typeof value==='string'&&value.length>65536)fail('Comfy参数须为有限数字或有界字符串/布尔标量')}
export function validateAgentComfyParameterValue(v:unknown):asserts v is Value{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))fail('Comfy参数值须为普通结构对象');
 const x=v as Record<string,unknown>;
 if(typeof x.key!=='string'||!x.key||x.key.length>512||forbidden.has(x.key)||x.key.split('.').some(part=>!part||forbidden.has(part)))fail('Comfy参数键或present/value结构无效');
 if(x.present===false?Object.keys(x).some(k=>!['key','present'].includes(k)):x.present!==true||Object.keys(x).some(k=>!['key','present','value'].includes(k)))fail('Comfy参数键或present/value结构无效');
 if(x.present)scalar(x.value);
}
function assertParamValue(p:ComfyExposedParam,v:Value){
 validateAgentComfyParameterValue(v);if(v.key!==p.key||!['seed','number','text','toggle'].includes(p.kind))fail('只允许所选模板当前分支实际暴露的原类型标量参数');
 if(!v.present)return;
 if(p.kind==='toggle'&&typeof v.value!=='boolean')fail('Comfy布尔开关只接受boolean，不做字符串暗转');
 if(p.kind==='toggle'){if(p.options!==undefined&&(!Array.isArray(p.options)||!p.options.some(x=>same(x,v.value))))fail('Comfy布尔值不在原choices/options枚举中');return;}
 if(p.kind==='text'&&typeof v.value!=='string'||['number','seed'].includes(p.kind)&&typeof v.value!=='number')fail('Comfy参数类型与原kind不符');
 if(typeof v.value==='number'){
  if(p.kind==='seed'&&!Number.isSafeInteger(v.value)||v.value<0&&p.kind==='seed')fail('Comfy种子须为非负安全整数');
  if(p.min!==undefined&&(!Number.isFinite(p.min)||v.value<p.min)||p.max!==undefined&&(!Number.isFinite(p.max)||v.value>p.max))fail('Comfy数值越界或原范围无效');
  if(p.step!==undefined&&(!Number.isFinite(p.step)||p.step<=0))fail('Comfy数值step无效');
  if(p.step){const origin=p.min??0,units=(v.value-origin)/p.step;if(Math.abs(units-Math.round(units))>1e-8)fail('Comfy数值不符合原step');}
 }
 if(p.options!==undefined&&(!Array.isArray(p.options)||!p.options.some(x=>same(x,v.value))))fail('Comfy值不在原choices/options枚举中');
}
export function agentComfyParameterDefinitions(data:Record<string,unknown>,template:ComfyTemplate){
 const variantId=resolveComfyVariantId(template,data.variantId as string|undefined),params=effectiveParams(template,variantId),wf=extractAndPruneVariant(template,variantId).wf;
 const values=currentValues(data,variantId);
 return {variantId,definitions:params.map(p=>{const present=Object.prototype.hasOwnProperty.call(values,p.key);return{key:p.key,nodeId:p.nodeId,input:p.input,label:p.label,kind:p.kind,supported:['seed','number','text','toggle'].includes(p.kind),classType:p.classType,min:p.min,max:p.max,step:p.step,choices:p.options,defaultValue:p.value,current:present?{present:true,value:values[p.key]}:{present:false,value:p.value},executable:!!wf[p.nodeId]};})};
}
function currentValues(data:Record<string,unknown>,variantId:string|undefined):Record<string,string|number|boolean>{
 const branches=data.paramsByVariant as ComfyData['paramsByVariant'];
 return ((variantId&&branches?.[variantId])||data.params||{}) as Record<string,string|number|boolean>;
}
export function agentComfyParameterCurrent(data:Record<string,unknown>,template:ComfyTemplate,key:string):Value{return readValue(data,template,key);}
function readValue(data:Record<string,unknown>,template:ComfyTemplate,key:string):Value{
 const {variantId,definitions}=agentComfyParameterDefinitions(data,template),p=definitions.find(p=>p.key===key);
 if(!p||!p.supported||!p.executable)fail('参数未知、未公开、非标量或已不在实际执行分支');
 const present=Object.prototype.hasOwnProperty.call(currentValues(data,variantId),key),value={key,present,...present?{value:currentValues(data,variantId)[key]}:{}} as Value;validateAgentComfyParameterValue(value);return value;
}
export function agentComfyParameterData(data:Record<string,unknown>,template:ComfyTemplate,v:Value):Record<string,unknown>{return putValue(data,template,v);}
function putValue(data:Record<string,unknown>,template:ComfyTemplate,v:Value):Record<string,unknown>{
 const {variantId}=agentComfyParameterDefinitions(data,template),old=currentValues(data,variantId),params={...old};if(v.present)params[v.key]=v.value;else delete params[v.key];
 const branches=data.paramsByVariant as ComfyData['paramsByVariant'],branchStored=!!variantId&&!!branches&&Object.prototype.hasOwnProperty.call(branches,variantId);
 // 只改实际读取的那一份覆盖表；另一存储及不存在的分支容器逐字保留。
 return branchStored?{...data,paramsByVariant:{...branches,[variantId]:params}}:{...data,params};
}
const identity=(i:Intent)=>stable({...i,phase:undefined,finishedAt:undefined});
export function agentComfyParameterHistory(i:Intent){
 const rows:Intent[]=[],ids=new Set<string>();
 for(let p:Intent|undefined=i;p;p=p.previous){
  if(ids.has(p.id)||rows.length>=32)fail('Comfy参数历史重复或超过32层');ids.add(p.id);rows.push(p);validateAgentComfyParameterValue(p.before);validateAgentComfyParameterValue(p.after);
  for(const s of [p.id,p.runId,p.boardId,p.taskId,p.nodeId,p.templateId,p.runSignature,p.boardBeforeSignature,p.boardAfterSignature,p.templateSignature,p.parameterSignature,p.reason])if(typeof s!=='string'||!s.trim()||s.length>65536)fail('Comfy参数意图缺少原归属或签名');
  if(p.schemaVersion!==1||!['prepared','parameter_applied','board_saved','committed','abandoned','conflict'].includes(p.phase)||same(p.before,p.after)||p.before.key!==p.after.key||!Number.isSafeInteger(p.baseRevision)||p.baseRevision<1||!Number.isFinite(p.preparedAt)||p.preparedAt<0||p.finishedAt!==undefined&&(!Number.isFinite(p.finishedAt)||p.finishedAt<p.preparedAt)||p.reason.length>1200||!Array.isArray(p.affected)||!p.affected.includes(p.taskId)||p.affected.length>32||new Set(p.affected).size!==p.affected.length||p.affected.some(id=>typeof id!=='string'||!id||id.length>128))fail('Comfy参数意图阶段、范围或值无效');
  if(rows.length>1){const child=rows[rows.length-2];if(p.runId!==i.runId||p.boardId!==i.boardId||!terminal(p)||child.baseRevision<p.baseRevision+(p.phase==='committed'?1:0))fail('Comfy参数父历史归属或版本失效');}
 }
 if(new TextEncoder().encode(stable(i)).byteLength>2*1024*1024)fail('Comfy参数历史超过2MiB，保留旧记录');
 for(let n=0;n<rows.length;n++){const x=rows[n];if(x.reversesId){const previous=rows.slice(n+1).find(p=>p.taskId===x.taskId&&p.before.key===x.before.key&&p.phase==='committed');if(!previous||previous.id!==x.reversesId||previous.nodeId!==x.nodeId||previous.templateId!==x.templateId||previous.variantId!==x.variantId||!same(x.before,previous.after)||!same(x.after,previous.before))fail('恢复Comfy参数必须镜像同键最近有效更新');}}
 return rows;
}
export function hasPendingAgentComfyParameterUpdate(r:Run){return !!r.comfyParameterUpdate&&(!terminal(r.comfyParameterUpdate)||quarantined.has(r.comfyParameterUpdate.id));}
export function assertAgentComfyParameterTransition(before:Intent|undefined,after:Intent|undefined){
 if(!before){if(after&&after.phase!=='prepared')fail('Comfy参数更新必须先保存prepared');return;}if(!after)fail('Comfy参数原历史不可删除');
 if(before.id!==after.id){if(!terminal(before)||after.phase!=='prepared'||!same(after.previous,before))fail('新Comfy参数意图必须保留原terminal父记录');return;}
 const phases:Record<string,string[]>={prepared:['prepared','parameter_applied','abandoned'],parameter_applied:['parameter_applied','board_saved'],board_saved:['board_saved','committed'],committed:['committed','conflict'],abandoned:['abandoned'],conflict:['conflict']};
 if(identity(before)!==identity(after)||!phases[before.phase]?.includes(after.phase)||['committed','abandoned','conflict'].includes(before.phase)&&before.finishedAt!==after.finishedAt)fail('Comfy参数来源不可改写，阶段不得跳过或倒退');
}
export function validateAgentComfyParameterRun(r:Run){
 if(!r.comfyParameterUpdate)return;const rows=agentComfyParameterHistory(r.comfyParameterUpdate);
 for(const i of rows){const t=r.tasks.find(t=>t.id===i.taskId);if(i.runId!==r.id||i.boardId!==r.boardId||!r.applied||!t||t.kind!=='comfy'||t.nodeId!==i.nodeId||i.affected.some(id=>!r.tasks.some(t=>t.id===id))||r.revision<i.baseRevision+(['committed','conflict'].includes(i.phase)?1:0))fail('Comfy参数意图不属于原任务或版本');}
 if(!terminal(r.comfyParameterUpdate)&&r.comfyParameterUpdate.phase!=='conflict'&&r.revision!==r.comfyParameterUpdate.baseRevision)fail('在途Comfy参数意图版本已变化');
 // 只约束每task/template/branch/key最近一条committed；旧key历史及abandoned不回填现值。
 const latest=new Set<string>();for(const i of rows){const key=`${i.taskId}\n${i.templateId}\n${i.variantId??''}\n${i.before.key}`;if(i.phase!=='committed'||latest.has(key))continue;latest.add(key);const t=r.tasks.find(t=>t.id===i.taskId)!,actualVariant=t.data.variantId as string|undefined;
  if(t.data.templateId!==i.templateId||actualVariant!==undefined&&actualVariant!==i.variantId)fail('Comfy任务已切换模板或分支，旧committed不能覆盖新归属');
  const values=currentValues(t.data,i.variantId),present=Object.prototype.hasOwnProperty.call(values,i.before.key),current:Value={key:i.before.key,present,...present?{value:values[i.before.key]}:{}} as Value;if(!same(current,i.after))fail('Comfy当前task值与最近committed回执不一致');
 }
}
function closed(r:Run,root:string){const found=new Set([root]);for(let step=0;step<r.tasks.length;step++){let added=false;for(const t of r.tasks)if(!found.has(t.id)&&t.dependsOn.some(id=>found.has(id))){found.add(t.id);added=true;}if(!added)break;}return r.tasks.filter(t=>found.has(t.id)).map(t=>t.id);}
export function createAgentComfyParameterUpdater(p:AgentComfyParameterPorts){
 const runSignature=(r:Run)=>{const {comfyParameterUpdate:_i,status:_s,authorization:_a,events:_e,updatedAt:_u,projectCheckpoint:_p,activeSince:_ac,...rest}=r;return p.fingerprint(ordered({...rest,elapsedMs:r.elapsedMs??0}));};
 const boardSignature=(b:Board,nodeId?:string,value?:Value,template?:ComfyTemplate)=>p.fingerprint(ordered({activeId:b.activeId,nodes:b.nodes.map(n=>({id:n.id,type:n.type,parentId:n.parentId,position:n.position,style:n.style,data:n.id===nodeId&&value&&template?putValue(n.data,template,value):n.data})),edges:b.edges.map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??null,targetHandle:e.targetHandle??null}))}));
 function context(id:string,taskId:string,parameterKey?:string){
  const r=p.getRun(id),b=p.getBoard(),t=r.tasks.find(t=>t.id===taskId),n=b.nodes.find(n=>n.id===t?.nodeId);p.assertIdle(id,r.boardId);
  if(!r.applied||r.applying||r.activeSince||b.loaded===false||b.activeId!==r.boardId||['planning','running','canceled'].includes(r.status)||r.directorBinding||r.designBinding||!t||!n||t.kind!=='comfy'||n.type!==t.kind||n.parentId||n.data.ignored||n.data.status==='running'||typeof n.data.templateId!=='string')fail('仅支持原空闲顶层Comfy任务，绑定导演/设计项目尚待扩展');
  if([r.inputRebind,r.inputRebindBatch,r.assetReplacement,r.staticTextAdoption,r.groupInputAdoption,r.imageSizeUpdate,r.videoDurationUpdate,r.seedUpdate].some(i=>i&&!['committed','abandoned'].includes(i.phase))||r.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))))fail('其他原事务或未知提交尚待核对');
  const templates=p.getTemplates().filter(x=>x.id===n.data.templateId);if(templates.length!==1)fail('原Comfy模板不存在或不唯一');const template=templates[0];
  const projected=parameterKey?putValue(t.data,template,readValue(n.data,template,parameterKey)):t.data;
  if(t.data.templateId!==n.data.templateId||!same(t.data.variantId,n.data.variantId)||!same(projected.params,n.data.params)||!same(projected.paramsByVariant,n.data.paramsByVariant)||!parameterKey&&(!same(t.data.params,n.data.params)||!same(t.data.paramsByVariant,n.data.paramsByVariant)))fail('Comfy任务与原节点模板、分支或参数不一致');
  const affected=closed(r,taskId),ids=new Set(affected.map(id=>r.tasks.find(t=>t.id===id)!.nodeId));for(const a of r.tasks.filter(t=>affected.includes(t.id))){const node=b.nodes.find(n=>n.id===a.nodeId);if(!node||node.type!==a.kind||node.parentId||node.data.ignored||node.data.status==='running'||a.groupInputs)fail('原Comfy闭包含组输入或不可更新节点');}
  for(const e of b.edges.filter(e=>ids.has(e.source)))if(!ids.has(e.target)||!r.tasks.find(t=>t.nodeId===e.target)?.dependsOn.includes(r.tasks.find(t=>t.nodeId===e.source)!.id))fail('原Comfy闭包含外部或未声明出口');
  return {r,b,t,n,affected,template};
 }
 function target(i:Pick<Intent,'templateId'|'variantId'|'before'>,template:ComfyTemplate){if(template.id!==i.templateId)fail('原Comfy模板已切换');const definitions=agentComfyParameterDefinitions({templateId:template.id,variantId:i.variantId,params:{}},template),definition=definitions.definitions.find(x=>x.key===i.before.key);if(!definition||!definition.supported||!definition.executable)fail('原Comfy公开参数或执行分支已变化');return definition;}
 function check(i:Intent,s:AbortSignal,position:'before'|'after',intent=true){
  s.throwIfAborted();const {r,b,t,n,affected,template}=context(i.runId,i.taskId,i.before.key),definition=target(i,template),parameterSignature=p.fingerprint(ordered({templateId:template.id,variantId:i.variantId,definition}));
  if(r.revision!==i.baseRevision||r.boardId!==i.boardId||t.nodeId!==i.nodeId||runSignature(r)!==i.runSignature||p.fingerprint(template)!==i.templateSignature||parameterSignature!==i.parameterSignature||!same(affected,i.affected)||!same(readValue(t.data,template,i.before.key),i.before)||boardSignature(b,n.id,i.before,template)!==i.boardBeforeSignature||boardSignature(b,n.id,i.after,template)!==i.boardAfterSignature||boardSignature(b)!==(position==='before'?i.boardBeforeSignature:i.boardAfterSignature)||!same(readValue(n.data,template,i.before.key),position==='before'?i.before:i.after)||!same(intent?r.comfyParameterUpdate?.previous:r.comfyParameterUpdate,i.previous)||intent&&(r.comfyParameterUpdate?.id!==i.id||identity(r.comfyParameterUpdate)!==identity(i)||r.status!=='paused'))fail('原Comfy任务、模板、参数、画布或父凭证已有新编辑');
 }
 async function locked<T>(id:string,fn:()=>Promise<T>){const release=p.acquire(id,p.getRun(id).boardId);try{return await fn()}finally{release()}}
 async function stage(i:Intent,phase:Intent['phase'],s:AbortSignal){await p.changeRun(i.runId,r=>{check(i,s,'after');return {...r,comfyParameterUpdate:{...r.comfyParameterUpdate!,phase}}});check(i,s,'after');}
 const commit=createAgentParameterCommit<Intent>({appliedPhase:'parameter_applied',phase:i=>p.getRun(i.runId).comfyParameterUpdate!.phase,guard:(i,s)=>check(i,s,'after'),flush:p.flushBoards,saveBoard:(i,s)=>stage(i,'board_saved',s),publish:async(i,s)=>{await p.changeRun(i.runId,r=>{check(i,s,'after');const template=p.getTemplates().find(t=>t.id===i.templateId)!;return {...r,status:'paused',revision:r.revision+1,authorization:undefined,tasks:r.tasks.map(t=>i.affected.includes(t.id)?{...t,...(t.id===i.taskId?{data:putValue(t.data,template,i.after)}:{}),status:'pending',contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t),comfyParameterUpdate:{...r.comfyParameterUpdate!,phase:'committed',finishedAt:Date.now()},events:[...r.events,{id:i.id,at:Date.now(),taskId:i.taskId,type:'comfy-parameter-update',message:`明确更新Comfy公开参数 ${i.before.key}；${i.affected.length}项待更新，旧资产/尝试/预算保留，新增模型调用0；${i.reason}`}].slice(-500)};});},verify:(i,s)=>api.verifyCommitted(i.runId,s),current:i=>p.getRun(i.runId).comfyParameterUpdate!,conflict:async(i)=>{quarantined.add(i.id);await p.changeRun(i.runId,r=>r.comfyParameterUpdate?.id!==i.id||r.comfyParameterUpdate.phase!=='committed'?r:({...r,status:r.status==='canceled'?'canceled':'needs_review',authorization:undefined,comfyParameterUpdate:{...r.comfyParameterUpdate!,phase:'conflict'}}));}});
 async function finish(i:Intent,s:AbortSignal){return commit(i,s);}
 const api={
  async preview(id:string,taskId:string,after:Value,reason:string,s:AbortSignal,reversesId?:string):Promise<Intent>{
   s.throwIfAborted();await api.verifyCommitted(id,s);validateAgentComfyParameterValue(after);if(typeof reason!=='string'||!reason.trim()||reason.length>1200)fail('请填写1–1200字Comfy参数更新原因');const {r,b,t,n,affected,template}=context(id,taskId);validateAgentComfyParameterRun(r);if(hasPendingAgentComfyParameterUpdate(r))fail('原Comfy参数更新尚待核对');const definition=target({templateId:template.id,variantId:resolveComfyVariantId(template,n.data.variantId as string|undefined),before:after},template);assertParamValue(effectiveParams(template,resolveComfyVariantId(template,n.data.variantId as string|undefined)).find(x=>x.key===after.key)!,after);if(!definition)fail('原公开参数不存在');const before=readValue(t.data,template,after.key);if(!same(before,readValue(n.data,template,after.key))||same(before,after))fail('节点Comfy参数与原任务不一致或没有变化');const variantId=resolveComfyVariantId(template,n.data.variantId as string|undefined),i:Intent={schemaVersion:1,id:crypto.randomUUID(),runId:id,boardId:r.boardId,taskId,nodeId:t.nodeId,templateId:template.id,...(variantId?{variantId}:{}),phase:'prepared',baseRevision:r.revision,before,after:structuredClone(after),affected,runSignature:runSignature(r),boardBeforeSignature:boardSignature(b),boardAfterSignature:boardSignature(b,n.id,after,template),templateSignature:p.fingerprint(template),parameterSignature:p.fingerprint(ordered({templateId:template.id,variantId,definition})),reason,preparedAt:Date.now(),...(r.comfyParameterUpdate?{previous:structuredClone(r.comfyParameterUpdate)}:{}),...(reversesId?{reversesId}:{})};agentComfyParameterHistory(i);check(i,s,'before',false);return i;
  },
  async apply(record:Intent,s:AbortSignal){const i=structuredClone(record);agentComfyParameterHistory(i);if(i.phase!=='prepared')fail('只能采用原prepared Comfy参数预览');return locked(i.runId,async()=>{await api.verifyCommitted(i.runId,s);check(i,s,'before',false);if(hasPendingAgentComfyParameterUpdate(p.getRun(i.runId)))fail('原Comfy参数更新尚未结束');await p.changeRun(i.runId,r=>{check(i,s,'before',false);return {...r,status:'paused',authorization:undefined,comfyParameterUpdate:i}});check(i,s,'before');p.replace(i.boardId,i.nodeId,i.before,i.after);await stage(i,'parameter_applied',s);return finish(i,s);});},
  async verifyCommitted(id:string,s:AbortSignal){s.throwIfAborted();const r=p.getRun(id);validateAgentComfyParameterRun(r);if(hasPendingAgentComfyParameterUpdate(r))fail('原Comfy参数更新尚待核对或已隔离');const seen=new Set<string>();for(let i=r.comfyParameterUpdate;i;i=i.previous){const key=`${i.taskId}\n${i.templateId}\n${i.variantId??''}\n${i.before.key}`;if(i.phase!=='committed'||seen.has(key))continue;seen.add(key);const t=r.tasks.find(t=>t.id===i!.taskId),n=p.getBoard().nodes.find(n=>n.id===i!.nodeId),templates=p.getTemplates().filter(x=>x.id===i!.templateId);if(p.getBoard().activeId!==r.boardId||!t||!n||n.type!=='comfy'||n.parentId||templates.length!==1||t.data.templateId!==i.templateId||n.data.templateId!==i.templateId||resolveComfyVariantId(templates[0],t.data.variantId as string|undefined)!==i.variantId||resolveComfyVariantId(templates[0],n.data.variantId as string|undefined)!==i.variantId||p.fingerprint(templates[0])!==i.templateSignature||!same(readValue(n.data,templates[0],i.before.key),i.after)||!same(readValue(t.data,templates[0],i.before.key),i.after))fail('原Comfy参数采用与当前节点/任务/模板不一致，未沿用旧成功');target(i,templates[0]);}},
  async inspect(id:string):Promise<{position:'before'|'after'|'committed'|'abandoned'|'conflict';record:Intent;reason?:string}>{const raw=p.getRun(id).comfyParameterUpdate;if(!raw)fail('没有原Comfy参数意图');agentComfyParameterHistory(raw);const i=structuredClone(raw);if(terminal(i)){await api.verifyCommitted(id,new AbortController().signal);return {position:i.phase as 'committed'|'abandoned',record:i};}if(i.phase==='conflict')return {position:'conflict',record:i,reason:'原Comfy参数意图已隔离'};const sig=boardSignature(p.getBoard()),position=sig===i.boardBeforeSignature?'before':sig===i.boardAfterSignature?'after':'conflict';if(position==='conflict')return {position,record:i,reason:'原画布已有新编辑，保留现场'};try{check(i,new AbortController().signal,position);return {position,record:i};}catch(e){return {position:'conflict',record:i,reason:String(e)};}},
  async recover(id:string,action:'apply-and-finish'|'finish'|'abandon',s:AbortSignal){return locked(id,async()=>{s.throwIfAborted();const state=await api.inspect(id),i=state.record;if(state.position==='conflict')fail(state.reason??'原Comfy参数现场冲突');if(state.position==='committed'||state.position==='abandoned')return i;if(action==='abandon'){if(i.phase!=='prepared'||state.position!=='before')fail('Comfy参数已经应用，不能自动回滚现场');check(i,s,'before');await p.changeRun(id,r=>{check(i,s,'before');return {...r,comfyParameterUpdate:{...r.comfyParameterUpdate!,phase:'abandoned',finishedAt:Date.now()}}});return p.getRun(id).comfyParameterUpdate!;}if(state.position==='before'){if(action!=='apply-and-finish'||!['prepared','parameter_applied'].includes(i.phase))fail('尚未应用Comfy参数，须明确采用原意图');check(i,s,'before');p.replace(i.boardId,i.nodeId,i.before,i.after);}if(p.getRun(id).comfyParameterUpdate!.phase==='prepared')await stage(i,'parameter_applied',s);return finish(i,s);});},
 };
 return api;
}
