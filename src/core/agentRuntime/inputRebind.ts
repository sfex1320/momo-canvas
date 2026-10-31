import {validateAgentInputReferenceScope,assertAgentInputReferenceOrder,buildAgentInputReferenceScope,buildAgentNestedKeepReferenceScope,buildAgentVideoFrameReferenceScope,buildAgentComfyPairReferenceScope,agentInputReferenceSources,AGENT_ORDERED_IMAGE_GROUP_POLICY,AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY,AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY,AGENT_VIDEO_CONTEXT_GROUP_POLICY,validateAgentInputBatchPromptTaskScope} from './inputReferenceScope';
import type {AppNode,AgentRuntimeRun,AgentRuntimeTask,AgentInputRebindAsset,AgentInputRebindSource,AgentInputRebindRecord,AgentInputRebindEdge,AgentInputRebindBatchRecord,AgentInputRebindBatchMember,AgentInputDownstreamScope,AgentInputRebindPolicy} from '../types';
import {affectedAgentTasks} from './plan';
import {semanticSignature} from '../canvasTask/plan';
import {agentTaskPhysicalSources,hasPendingAgentGroupInput} from './groupInputs';
import {validateAgentGroupInputRun} from './groupInputAdoption';
import {agentInputGroupReceipt,assertAgentInputBindingEdges,assertAgentInputBindingCurrent,agentInputBatchOriginalTask,agentInputBatchGroupPolicyProjection} from './inputBindingTopology';
import {agentInputDownstreamScope,validateAgentInputDownstreamScope,assertAgentInputDownstreamCurrent,agentInputGroupScopeProof} from './inputDownstreamScope';
import {agentInputPolicySignature,isAgentComfyOrderedInputPolicy,agentInputBatchPromptTaskScope,agentStaticImageGroupMembers} from './inputRebindPolicy';
import {agentLegacyNativeInputProjection} from './inputPolicyProjection';
import {agentComfyMapData,buildAgentComfyMappedReferenceScope,agentComfyMappedReverse,agentComfyMappedPrior} from './inputReferenceScope';
import {isAgentComfyMappedInputPolicy} from './inputRebindPolicy';
import {agentInputConfigurationBinding as configurationBinding,agentApprovedInputPolicy,validateAgentInputConfigurations,agentComfyConfiguration,agentComfyConfigurationData,validateAgentComfyReferenceTransition,agentComfyReferenceTransitionBinding} from './inputConfiguration';

type Run=AgentRuntimeRun&{inputRebind?:AgentInputRebindRecord};
type RetainedGroupRecord=Pick<AgentInputRebindRecord,'policySignature'|'oldSource'|'newSource'|'runId'|'boardId'|'taskId'|'groupInputs'|'groupAdoptionId'|'referenceScope'>;
type Board={activeId:string;nodes:AppNode[];edges:AgentInputRebindEdge[]};
export type AgentInputRebindPorts={
  getRun:(id:string)=>Run;getBoard:()=>Board;
  /** 根必须共用runtime私有run/board锁，且检查手动/排队/其他run在途。 */
  acquire:(runId:string,boardId:string)=>()=>void;assertIdle:(runId:string,boardId:string)=>void;
  /** 实际本地bytes SHA/资产未删除/节点src对应关系均须在宿主await后复验。 */
  readImageAsset:(nodeId:string)=>Promise<AgentInputRebindAsset>;
  /** 当前模型/模板实际执行配置签名，以及本分支所有暴露图片参数key。 */
  targetPolicy:(task:AgentRuntimeTask,node:AppNode,projection?:{board:Board;run?:AgentRuntimeRun;comfyLegacy?:'default-pair'})=>AgentInputRebindPolicy;
  /** 原runner orderedInEdges；可对本次目标入边做只读投影。 */
  imageSourceOrder?:(task:AgentRuntimeTask,node:AppNode,edges:AgentInputRebindEdge[])=>string[];
  /** 根复用bridge真实签名/产物指纹，冻结全部非目标任务及其真实上游。 */
  protectedSignature:(run:Run,targetTaskId:string)=>string;
  changeRun:(id:string,update:(run:Run)=>Run)=>Promise<void>;
  /** 同步compare-and-swap：强制一个原undo快照，一次性替换目标入边，不改其他边/节点。 */
  replaceTargetEdges:(boardId:string,targetNodeId:string,before:AgentInputRebindEdge[],after:AgentInputRebindEdge[],groupScope?:import('../types').AgentInputGroupScopeProof,mappedScope?:import('../types').AgentComfyMappedInputScope,referenceTransition?:AgentInputRebindRecord)=>void;
  flushBoards:()=>Promise<void>;
  verifyGroups?:(runId:string,signal:AbortSignal,preparedInputs?:Record<string,string[]>)=>Promise<void>;
  /** 可选的原导演pending标记：须幂等，不改旧Take/采用/旧run任务内容。 */
  prepareAffected?:(runId:string,taskIds:string[])=>Promise<void>;
};
const phases=new Set(['prepared','edges_applied','board_saved','committed','abandoned','conflict']);
const pending=new Set(['prepared','edges_applied','board_saved','conflict']);
// 只记录已观察到的失败，不冒充磁盘已保存conflict；每个意图UUID独立隔离。
const quarantined=new Map<string,string>();
const quarantineVersions=new Map<string,number>();let quarantineVersion=0;
const quarantine=(id:string,error:unknown)=>{quarantined.set(id,String(error));quarantineVersions.set(id,++quarantineVersion);};
/** 仅原恢复句柄持有；不是模型参数、持久授权或新的输入采用意图。 */
export type AgentInputReadRevalidation={transactionId:string;revision:number;quarantineVersion:number};
type InputInspection={position:'before'|'after'|'conflict'|'committed'|'abandoned';record:AgentInputRebindRecord;reason?:string;revalidation?:AgentInputReadRevalidation};
export type AgentComfyReferenceTransitionPreview={id:string;runId:string;taskId:string;revision:number};
export type AgentComfyInputConfigurationPreview={id:string;runId:string;taskId:string;recordId:string;revision:number;previousPolicySignature:string;policySignature:string;reason:string};
const sha=/^[a-f0-9]{64}$/;
function fail(s:string):never{throw Error(s);}
function canonical(value:unknown):string{const order=(v:unknown):unknown=>Array.isArray(v)?v.map(order):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,order(x)])):v;return JSON.stringify(order(value));}
const intentIdentity=(r:AgentInputRebindRecord)=>canonical({...r,phase:undefined,finishedAt:undefined});
function boundedHistory(r:AgentInputRebindRecord){let s:string;try{s=JSON.stringify(r);}catch{fail('重绑历史不是可持久化对象');}if(s.length>2*1024*1024||new TextEncoder().encode(s).byteLength>2*1024*1024)fail('重绑历史超过2MiB，保留历史并停止新事务');}
async function digest(v:unknown){const bytes=new TextEncoder().encode(canonical(v));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
function text(s:unknown,max=128):asserts s is string{if(typeof s!=='string'||!s.trim()||s.length>max||/data:[^;]+;base64,/i.test(s))fail('重绑标识或说明无效');}
function protectedRun(r:Run){const {inputRebind:_i,projectCheckpoint:_checkpoint,status:_s,authorization:_a,events:_e,updatedAt:_u,activeSince:_as,...rest}=r;return {...rest,elapsedMs:r.elapsedMs??0};}
// 只比较真实执行语义；selected/style/animated等现场显示字段不能使来源永久隔离。
function edgeSignature(edges:AgentInputRebindEdge[]){return canonical(edges.map(e=>({id:e.id,source:e.source,target:e.target,sourceHandle:e.sourceHandle??'out',targetHandle:e.targetHandle??'in'})));}
function uniqueEdges(edges:AgentInputRebindEdge[]){if(new Set(edges.map(e=>e.id)).size!==edges.length)fail('重绑边ID重复，无法安全比较或替换');}
function incoming(b:Board,id:string){uniqueEdges(b.edges);return b.edges.filter(e=>e.target===id);}
function staticImage(b:Board,id:string,retainedParent?:string){const n=b.nodes.find(n=>n.id===id);if(!n||n.type!=='image'||n.parentId&&n.parentId!==retainedParent||n.data.ignored||n.data.status==='running'||b.edges.some(e=>e.target===id)||typeof n.data.src!=='string'||!n.data.src||/^(data:|blob:)/i.test(n.data.src))fail('来源必须是稳定的独立静态图片节点，不能有上游或循环');return n;}
function safeAsset(a:AgentInputRebindAsset):AgentInputRebindAsset{
  text(a.id);text(a.path,4096);if(a.kind!=='image'||!sha.test(a.sha256)||!Number.isSafeInteger(a.width)||a.width<=0||!Number.isSafeInteger(a.height)||a.height<=0)fail('来源资产缺少真实SHA/尺寸或类型无效');
  return structuredClone({id:a.id,kind:a.kind,path:a.path,sha256:a.sha256,width:a.width,height:a.height,boardId:a.boardId,nodeId:a.nodeId,director:a.director,agentRun:a.agentRun,lineage:a.lineage});
}
function hasPendingInput(r:Run,allowedQuarantine?:string){if(r.inputRebindBatch&&!['committed','abandoned'].includes(r.inputRebindBatch.phase))return true;const seen=new Set<AgentInputRebindRecord>();for(let i=r.inputRebind;i;i=i.previous){if(seen.has(i)||seen.size>=32||pending.has(i.phase)||quarantined.has(i.id)&&i.id!==allowedQuarantine)return true;seen.add(i);}return false;}
export function hasPendingAgentInputRebind(r:Run){return hasPendingInput(r);}
function assertReady(r:Run,allowedQuarantine?:string){if(r.videoDurationUpdate&&!['committed','abandoned'].includes(r.videoDurationUpdate.phase))fail("原视频时长更新尚待核对");if(r.imageSizeUpdate&&!['committed','abandoned'].includes(r.imageSizeUpdate.phase))fail('原尺寸参数包更新尚待核对');if(r.seedUpdate&&!['committed','abandoned'].includes(r.seedUpdate.phase))fail('原种子更新尚待核对');if(hasPendingInput(r,allowedQuarantine))fail(`输入重绑尚待核对或已隔离：${r.inputRebind?quarantined.get(r.inputRebind.id)??r.inputRebind.phase:''}`);}
export function assertAgentInputRebindReady(r:Run){assertReady(r);}
function validateRecord(r:AgentInputRebindRecord):void{
  if(!r||r.schemaVersion!==1||!phases.has(r.phase)||!Number.isSafeInteger(r.baseRevision)||r.baseRevision<1||!sha.test(r.runHash)||!Number.isFinite(r.preparedAt)||r.preparedAt<0||r.finishedAt!==undefined&&(!Number.isFinite(r.finishedAt)||r.finishedAt<0))fail('重绑持久记录格式无效');
  for(const s of [r.id,r.runId,r.boardId,r.taskId,r.targetNodeId])text(s);
  if(r.afterBatchId!==undefined)text(r.afterBatchId);
  if(r.consumerKind!==undefined&&!['imageGen','videoGen'].includes(r.consumerKind))fail('未知输入消费者类别');
  if(r.groupAdoptionId!==undefined)text(r.groupAdoptionId);if(r.groupInputs&&(!r.groupAdoptionId||typeof r.groupInputs!=='object'||Array.isArray(r.groupInputs)))fail('输入组声明缺少原采用身份');
  text(r.reason,1200);for(const s of [r.targetSemantic,r.policySignature,r.protectedSignature])text(s,512);
  for(const a of [r.beforeInputs,r.afterInputs,r.dependsOn,r.affected]){if(!Array.isArray(a)||a.length>32||new Set(a).size!==a.length)fail('重绑输入/闭包记录无效');a.forEach(s=>text(s));}
  for(const a of [r.beforeEdges,r.afterEdges]){if(!Array.isArray(a)||a.length>64)fail('重绑边记录无效');uniqueEdges(a);for(const e of a){text(e.id);text(e.source);if(e.target!==r.targetNodeId)fail('重绑记录越出目标节点');}}
  for(const s of [r.oldSource,r.newSource]){if(!s)fail('缺失重绑来源');text(s.nodeId);text(s.semantic,256);text(s.src,8192);safeAsset(s.asset);}
  const referenceTransition=validateAgentComfyReferenceTransition(r);
  if(!referenceTransition)validateAgentInputReferenceScope(r,s=>{text(s.nodeId);text(s.semantic,256);text(s.src,8192);safeAsset(s.asset);});
  if(r.referenceScope?.kind==='comfy-mapped'&&r.reversesId===undefined&&canonical(r.referenceScope.afterTaskMap)!==canonical(r.referenceScope.afterMap))fail('Comfy正向发布须同步node/task完整map');
  if(!referenceTransition&&(r.oldSource.nodeId===r.newSource.nodeId||!r.beforeInputs.includes(r.oldSource.nodeId)||r.beforeInputs.includes(r.newSource.nodeId)||canonical(r.afterInputs)!==canonical(r.beforeInputs.map(id=>id===r.oldSource.nodeId?r.newSource.nodeId:id))))fail('重绑来源替换记录无效');
  validateAgentInputDownstreamScope(r.downstreamScope,r.taskId,r.affected);
  const oldEdges=r.beforeEdges.filter(e=>e.source===r.oldSource.nodeId);if(oldEdges.length!==1)fail('旧输入边不唯一');
  if(!r.groupInputs&&r.beforeEdges.length!==r.beforeInputs.length+r.dependsOn.length||r.beforeInputs.some(id=>!r.groupInputs?.bindings?.some(b=>b.contextNodeIds.includes(id))&&r.beforeEdges.filter(e=>e.source===id).length!==1))fail('重绑历史输入未各自对应唯一边或依赖数量不一致');
  if(!referenceTransition&&canonical(r.afterEdges)!==canonical(r.beforeEdges.map(e=>e.id===oldEdges[0].id?{...e,source:r.newSource.nodeId}:e)))fail('重绑边超出单输入替换');
}

/** 父记录逐字保留；只接受有界terminal链，不把历史输入套成当前输入。 */
export function validateAgentInputRebindRecord(record:AgentInputRebindRecord):void{
  const seen=new Set<AgentInputRebindRecord>(),ids=new Set<string>(),rows:AgentInputRebindRecord[]=[];
  for(let r:AgentInputRebindRecord|undefined=record;r;r=r.previous){
    if(seen.has(r)||seen.size>=32||ids.has(r.id))fail('重绑历史循环、重复ID或超过32层');seen.add(r);ids.add(r.id);validateRecord(r);rows.push(r);
    if(r.runId!==record.runId||r.boardId!==record.boardId)fail('重绑历史归属不同run/画布');
    const p=r.previous;if(p&&(!['committed','abandoned'].includes(p.phase)||r.baseRevision<p.baseRevision+(p.phase==='committed'?1:0)))fail('重绑父记录不是terminal或revision倒置');
  }
  if(record.previous||record.reversesId!==undefined)boundedHistory(record);
  for(let index=0;index<rows.length;index++){
    const r=rows[index],p=rows.slice(index+1).find(p=>p.taskId===r.taskId);if(!p){if(r.referenceScope?.kind==='comfy-mapped'&&r.referenceScope.priorPolicySignature!==undefined)fail('Comfy映射转换没有原父凭证');continue;}
    if(r.referenceScope?.kind==='comfy-mapped'){
      const s=r.referenceScope;if(p.referenceScope?.kind==='comfy-default-pair'?(p.phase!=='committed'||s.priorPolicySignature!==p.policySignature):s.priorPolicySignature!==undefined)fail('Comfy显式映射转换缺原旧双图policy关联');
      if(p.referenceScope?.kind==='comfy-mapped'&&(canonical(s.beforeMap)!==canonical(p.phase==='committed'?p.referenceScope.afterMap:p.referenceScope.beforeMap)||canonical(s.beforeTaskMap)!==canonical(p.phase==='committed'?p.referenceScope.afterTaskMap:p.referenceScope.beforeTaskMap)))fail('Comfy映射父链的node/task原map形态未衔接');
    }
    if(!r.afterBatchId&&r.referenceScope&&p.referenceScope&&canonical(r.referenceScope.before)!==canonical(p.phase==='committed'?p.referenceScope.after:p.referenceScope.before))fail('连续多参考事务必须完整衔接父来源证明，不能重新冻结已变SHA');
    if(r.referenceScope&&p.comfyReferenceTransition&&canonical(r.referenceScope.before)!==canonical([p.oldSource,p.newSource]))fail('双图后续换图未衔接转换完整来源');
    if((!!r.referenceScope!==!!p.referenceScope&&!p.comfyReferenceTransition)||r.consumerKind!==p.consumerKind||r.targetNodeId!==p.targetNodeId||(!r.groupAdoptionId||r.groupAdoptionId===p.groupAdoptionId)&&canonical(r.dependsOn)!==canonical(p.dependsOn)||!r.afterBatchId&&(canonical(r.beforeInputs)!==canonical(p.phase==='committed'?p.afterInputs:p.beforeInputs)||(!r.groupAdoptionId||r.groupAdoptionId===p.groupAdoptionId)&&edgeSignature(r.beforeEdges)!==edgeSignature(p.phase==='committed'?p.afterEdges:p.beforeEdges)))fail('同任务重绑父历史的类别、输入、依赖或语义入边未衔接');
  }
  for(const r of rows)if(r.reversesId!==undefined){text(r.reversesId);const p=rows.slice(rows.indexOf(r)+1).find(p=>p.taskId===r.taskId&&p.phase==='committed');if(!p||p.id!==r.reversesId||p.targetNodeId!==r.targetNodeId||canonical(r.downstreamScope)!==canonical(p.downstreamScope)||canonical(r.oldSource)!==canonical(p.newSource)||canonical(r.newSource)!==canonical(p.oldSource)||r.referenceScope&&(!p.referenceScope||canonical(r.referenceScope.before)!==canonical(p.referenceScope.after)||canonical(r.referenceScope.after)!==canonical(p.referenceScope.before))||canonical(r.beforeInputs)!==canonical(p.afterInputs)||canonical(r.afterInputs)!==canonical(p.beforeInputs)||(!r.groupAdoptionId||r.groupAdoptionId===p.groupAdoptionId)&&canonical(r.dependsOn)!==canonical(p.dependsOn))fail('反向事务未指向同任务最近有效committed原来源');if(r.referenceScope?.kind==='comfy-mapped'&&p.referenceScope?.kind==='comfy-mapped'&&(canonical(r.referenceScope.afterMap)!==canonical(p.referenceScope.beforeMap)||canonical(r.referenceScope.afterTaskMap)!==canonical(p.referenceScope.beforeTaskMap)))fail('Comfy反向事务没有精确恢复node/task原map形态');}
}
/** 每task仅最近committed仍有效；abandoned不删除其前一有效绑定。 */
export function agentCommittedInputBindings(record:AgentInputRebindRecord|undefined):AgentInputRebindRecord[]{
  if(!record)return [];validateAgentInputRebindRecord(record);const latest=new Map<string,AgentInputRebindRecord>(),blocked=new Set<string>();for(let r:AgentInputRebindRecord|undefined=record;r;r=r.previous){if(r.phase==='conflict')blocked.add(r.taskId);if(r.phase==='committed'&&!blocked.has(r.taskId)&&!latest.has(r.taskId))latest.set(r.taskId,r);}return [...latest.values()];
}
/** 新入边必须也保留其他有效中间凭证；尚不证明嵌套重绑组合，写入前明确拒绝。 */
export function assertAgentInputDownstreamProjection(run:Run,board:Pick<Board,'nodes'|'edges'>,taskId:string,afterInputs:string[],afterEdges:AgentInputRebindEdge[]){
  const target=run.tasks.find(t=>t.id===taskId);if(!target)fail('输入投影目标缺失');
  const projectedRun={...run,tasks:run.tasks.map(t=>t.id===taskId?{...t,inputs:[...afterInputs]}:t)},projectedBoard={...board,edges:[...board.edges.filter(e=>e.target!==target.nodeId),...afterEdges]},bindings=agentCommittedInputBindings(run.inputRebind),seen=new Set(bindings.map(i=>i.taskId));
  for(let i=run.inputRebind;i;i=i.previous)if(i.phase==='abandoned'&&!seen.has(i.taskId)){bindings.push(i);seen.add(i.taskId);}
  for(const i of bindings)if(i.taskId!==taskId&&i.downstreamScope){
    if(agentCommittedBatchMembers(run).some(({member})=>member.taskId===i.taskId&&member.baseRevision+1>i.baseRevision+(i.phase==='committed'?1:0)))continue;
    try{assertAgentInputDownstreamCurrent(projectedRun,projectedBoard,i.taskId,i.downstreamScope,i.consumerKind??'comfy');}catch{fail('此次换图会改变其他有效中间scope；保留原事务，请勿覆盖旧凭证');}
  }
}
export function agentInputRebindRestoreSource(run:Run,taskId:string):AgentInputRebindRecord{
  assertAgentInputRebindReady(run);const record=agentCommittedInputBindings(run.inputRebind).find(r=>r.taskId===taskId);if(!record)fail('没有该任务可明确恢复的已提交输入；旧父历史不可用，不补造记录');return structuredClone(record);
}
function currentSourceProofs(root:AgentInputRebindRecord,current:AgentInputRebindRecord):AgentInputRebindSource[]{
  const ids=current.phase==='abandoned'?current.beforeInputs:current.afterInputs,proofs=new Map<string,AgentInputRebindSource>();
  for(const s of current.phase==='abandoned'?[current.oldSource]:[current.oldSource,current.newSource])proofs.set(s.nodeId,s);
  // 换另一个输入不能丢掉同task仍在消费的历史已证图；不校验已不消费的superseded旧图。
  for(let p:AgentInputRebindRecord|undefined=root;p;p=p.previous)if(p.taskId===current.taskId&&['committed','abandoned'].includes(p.phase))for(const s of p.phase==='abandoned'?[p.oldSource]:[p.newSource,p.oldSource])if(ids.includes(s.nodeId)&&!proofs.has(s.nodeId))proofs.set(s.nodeId,s);
  for(const proof of current.referenceScope?.[current.phase==='abandoned'?'before':'after']??[])proofs.set(proof.nodeId,proof);
  return [...proofs.values()];
}

/** 单项与集合共用：组内图片只能作为原committed采用的KEEP，不作old/new。 */
function retainedGroupReference(r:AgentRuntimeRun,b:Board,id:string,record?:RetainedGroupRecord){if(!b.nodes.find(n=>n.id===id)?.parentId)return;
      if(!record||!(record.policySignature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY)||record.policySignature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY))||id===record.oldSource.nodeId||id===record.newSource.nodeId)fail('组成员不能作为本次old/new替换源');
      const t=r.tasks.find(t=>t.id===record.taskId);if(r.id!==record.runId||b.activeId!==record.boardId||r.boardId!==record.boardId||!t||canonical(t.groupInputs)!==canonical(record.groupInputs)||hasPendingAgentGroupInput(r))fail('保留参考的原run/组身份已变化');validateAgentGroupInputRun(r);agentTaskPhysicalSources(r,t,b);
      const bindings=t.groupInputs!.bindings,nested=record.policySignature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY),retained=nested?agentStaticImageGroupMembers(t,b):undefined;
      if(nested){if(!retained?.nested||!retained.members.some(n=>n.id===id)||record.referenceScope&&(record.referenceScope.kind!=='native-image-nested-static-keep'||record.referenceScope.groupId!==retained.binding.groupId||record.referenceScope.adoptionId!==record.groupAdoptionId||canonical(record.referenceScope.nodes)!==canonical(retained.nodes)))fail('二层静态KEEP原完整树、位置或采用身份已变化');}
      else if(bindings.length!==1||bindings[0].taskIds.length||bindings[0].groupTree||bindings[0].foreignScope||!bindings[0].contextNodeIds.includes(id)||b.nodes.find(n=>n.id===id)?.parentId!==bindings[0].groupId)fail('保留参考不属于原平坦静态context组');
      let adoption=r.groupInputAdoption;while(adoption&&adoption.id!==record.groupAdoptionId)adoption=adoption.previous;if(!adoption||adoption.phase!=='committed')fail('保留参考缺少原完整committed组采用');const proofs=adoption.contextFiles.filter(p=>p.nodeId===id);if(proofs.length!==1||proofs[0].asset.kind!=='image')fail('保留参考缺少原唯一组图片文件凭证');return {parent:b.nodes.find(n=>n.id===id)!.parentId!,asset:safeAsset(proofs[0].asset as AgentInputRebindAsset)};
  }

/** 只协调持久化与原事务，不读取store/文件、不执行生成、不自动恢复改图。根须只创建一个实例。 */
export function createAgentInputRebinder(ports:AgentInputRebindPorts){
  const runs=new Set<string>(),boards=new Set<string>();
  const referencePreviews=new WeakMap<AgentComfyReferenceTransitionPreview,{record:AgentInputRebindRecord;guard:()=>void}>();
  const configurationPreviews=new WeakMap<AgentComfyInputConfigurationPreview,{frozenRun:string;frozenBoard:string;expires:number;guard:()=>void;record:AgentInputRebindRecord}>();
  async function locked<T>(id:string,fn:()=>Promise<T>){const r=ports.getRun(id),bid=r.boardId;if(runs.has(id)||boards.has(bid))fail('重绑正在处理，请勿并发');runs.add(id);boards.add(bid);let release:(()=>void)|undefined;try{release=ports.acquire(id,bid);return await fn();}finally{release?.();runs.delete(id);boards.delete(bid);}}
  function taskAndBoard(id:string,taskId:string,scope?:AgentInputDownstreamScope|'new',consumerKind:'comfy'|'imageGen'|'videoGen'='comfy'){const r=ports.getRun(id),b=ports.getBoard();if(b.activeId!==r.boardId)fail('画布已切换');if(!r.applied||r.applying||['running','planning','canceled'].includes(r.status)||r.activeSince)fail('任务仍在途、取消或未落图');ports.assertIdle(id,r.boardId);
    if(r.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))))fail('有在途或未知结果待核对，禁止重绑');
    const t=r.tasks.find(t=>t.id===taskId),n=t&&b.nodes.find(n=>n.id===t.nodeId);if(!t||!n||n.type!==t.kind||!['comfy','imageGen','videoGen'].includes(t.kind)||scope!=='new'&&t.kind!==consumerKind||n.data.ignored||n.data.status==='running')fail('仅支持原空闲Comfy、单参考生图或单首帧视频任务');
    const kind=t.kind as 'comfy'|'imageGen'|'videoGen',downstreamScope=agentInputDownstreamScope(r,b,taskId,kind);if(scope!=='new')assertAgentInputDownstreamCurrent(r,b,taskId,scope,consumerKind);return {r,b,t,n,downstreamScope};}
  function policy(t:AgentRuntimeTask,n:AppNode){return agentInputPolicySignature(t,n,ports.targetPolicy(t,n));}
  function mappedSemantic(i:AgentInputRebindRecord,n:AppNode,position:'before'|'after'){
    if(i.comfyReferenceTransition){const scope=i.comfyReferenceTransition;if(canonical(agentComfyConfiguration(n.data))!==canonical(position==='before'?scope.beforeConfig:scope.afterConfig))fail('首尾图配置与边不在同一before/after状态');return semanticSignature({...n,data:agentComfyConfigurationData(n.data,scope.beforeConfig)} as AppNode,i.beforeEdges);}
    if(i.referenceScope?.kind!=='comfy-mapped')return semanticSignature(n,i.beforeEdges);
    if(canonical(n.data.imageSlotMap)!==canonical(position==='before'?i.referenceScope.beforeMap:i.referenceScope.afterMap))fail('Comfy边与node map不是同一before/after状态');
    return semanticSignature({...n,data:agentComfyMapData(n.data as Record<string,unknown>,i.referenceScope.beforeMap)} as AppNode,i.beforeEdges);
  }
  function referenceOrder(i:AgentInputRebindRecord,t:AgentRuntimeTask,n:AppNode,position?:'before'|'after',legacy=false){
    if(i.comfyReferenceTransition){const s=i.comfyReferenceTransition,side=position??(edgeSignature(incoming(ports.getBoard(),n.id))===edgeSignature(i.beforeEdges)?'before':'after'),task=side==='after'?{...t,inputs:i.afterInputs,data:agentComfyConfigurationData(t.data,s.afterConfig)}:t,p=ports.targetPolicy(task,n);if(!ports.imageSourceOrder||canonical(ports.imageSourceOrder(task,n,side==='before'?i.beforeEdges:i.afterEdges))!==canonical(side==='before'?i.beforeInputs:s.referenceOrder)||side==='after'&&(!isAgentComfyOrderedInputPolicy(p)||p.signature!==i.policySignature||(p.variantId||'default')!==s.variantId||canonical(p.imageParamKeys)!==canonical(s.imageParamKeys)))fail('首尾图实际槽/模板分支或runner次序变化');const board=ports.getBoard(),afterNode={...n,data:agentComfyConfigurationData(n.data,s.afterConfig)} as AppNode,afterTask={...t,inputs:i.afterInputs,data:agentComfyConfigurationData(t.data,s.afterConfig)},afterBoard={...board,nodes:board.nodes.map(node=>node.id===n.id?afterNode:node),edges:[...board.edges.filter(e=>e.target!==n.id),...i.afterEdges]},afterPolicy=ports.targetPolicy(afterTask,afterNode,{board:afterBoard});if(!isAgentComfyOrderedInputPolicy(afterPolicy)||afterPolicy.signature!==i.policySignature||canonical(afterPolicy.imageParamKeys)!==canonical(s.imageParamKeys)||(afterPolicy.variantId||'default')!==s.variantId)fail('预览后首尾图模板/分支或实际入口变化');for(const frozen of s.positions){if(canonical(board.nodes.find(n=>n.id===frozen.nodeId)?.position)!==canonical(frozen.position))fail('首尾图原位置或职责变化');}return;}
    if(!i.referenceScope)return;if(!ports.imageSourceOrder)fail('缺少原runner的有序参考入口');
    if(i.referenceScope.kind==='comfy-mapped'){
      const s=i.referenceScope,side=position??(edgeSignature(incoming(ports.getBoard(),n.id))===edgeSignature(i.beforeEdges)?'before':'after'),p=ports.targetPolicy(t,n),committed=ports.getRun(i.runId).inputRebind?.id===i.id&&ports.getRun(i.runId).inputRebind?.phase==='committed';
      if(!committed&&canonical(ports.getBoard().nodes.filter(n=>n.selected).map(n=>n.id).sort())!==canonical(s.selectedNodeIds))fail('Comfy映射等待期间完整选区已变化');
      if(!isAgentComfyMappedInputPolicy(p)||p.signature!==i.policySignature||p.variantId!==s.variantId||canonical(p.imageParamKeys)!==canonical(s.imageParamKeys)||canonical(p.mapped.assignments)!==canonical(side==='before'?s.beforeAssignments:s.afterAssignments)||canonical(n.data.imageSlotMap)!==canonical(side==='before'?s.beforeMap:s.afterMap)||canonical(t.data.imageSlotMap)!==canonical(committed?s.afterTaskMap:s.beforeTaskMap))fail('Comfy真实入口消费或node/task完整map形态已变化');
      for(const frozen of s.positions){const current=ports.getBoard().nodes.find(n=>n.id===frozen.nodeId);if(!current||canonical(current.position)!==canonical(frozen.position))fail('Comfy映射原/新/KEEP完整位置已变化');}
      assertAgentInputReferenceOrder(i,side,ports.imageSourceOrder(t,n,side==='before'?i.beforeEdges:i.afterEdges));return;
    }
    if(i.referenceScope.kind==='native-image-nested-static-keep'){const retained=agentStaticImageGroupMembers(t,ports.getBoard());if(!i.policySignature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY)||!retained?.nested||i.referenceScope.groupId!==retained.binding.groupId||i.referenceScope.adoptionId!==i.groupAdoptionId||canonical(i.referenceScope.nodes)!==canonical(retained.nodes))fail('二层静态KEEP完整树、位置或采用身份已变化');}
    if(i.referenceScope.kind==='comfy-default-pair'){const p=ports.targetPolicy(t,n,legacy?{board:ports.getBoard(),comfyLegacy:'default-pair'}:undefined);if(t.kind!=='comfy'||i.consumerKind!==undefined||!isAgentComfyOrderedInputPolicy(p)||(p.variantId||'default')!==i.referenceScope.variantId||canonical(p.imageParamKeys)!==canonical(i.referenceScope.imageParamKeys))fail('Comfy默认双图入口、模板分支或职责已变化');for(const frozen of i.referenceScope.positions){const live=ports.getBoard().nodes.find(n=>n.id===frozen.nodeId);if(!live||canonical(live.position)!==canonical(frozen.position))fail('Comfy默认双图原/新/KEEP位置已变化，不交换入口职责或移动来源来采用');}}
    if(i.referenceScope.kind==='native-video-first-last')for(const p of i.referenceScope.positions){const current=ports.getBoard().nodes.find(n=>n.id===p.nodeId);if(!current||canonical(current.position)!==canonical(p.position))fail('首尾帧原/新/KEEP来源位置已变化，不交换职责或移动来源来采用');}
    for(const p of position?[position]:['before','after'] as const){const actual=ports.imageSourceOrder(t,n,p==='before'?i.beforeEdges:i.afterEdges);if(i.referenceScope.kind==='native-video-first-last'&&canonical(actual)!==canonical(i.referenceScope[p].map(s=>s.nodeId)))fail('首尾帧来源物理位置会倒置原职责或真实顺序已变化，请先核对画布位置');assertAgentInputReferenceOrder(i,p,actual);}
  }
  async function verifyReferenceFiles(i:AgentInputRebindRecord,signal:AbortSignal,check:()=>unknown){
    const expected=new Map<string,AgentInputRebindSource>();for(const proof of [i.oldSource,i.newSource,...(i.referenceScope?.before??[]),...(i.referenceScope?.after??[])]){const prior=expected.get(proof.nodeId);if(prior&&canonical(prior)!==canonical(proof))fail('同参考节点的冻结来源不一致');expected.set(proof.nodeId,proof);}
    // 顺序有界读取，避免16张大图同时占用内存。
    for(const proof of expected.values()){signal.throwIfAborted();check();const actual=await source(proof.nodeId,i);check();if(canonical(actual)!==canonical(proof))fail('参考资产归属、实际SHA或路径已变化');}
  }

  const retainedReference=(id:string,record?:RetainedGroupRecord)=>record?retainedGroupReference(ports.getRun(record.runId),ports.getBoard(),id,record):undefined;
  async function source(id:string,record?:RetainedGroupRecord):Promise<AgentInputRebindSource>{
    const b=ports.getBoard(),keep=retainedReference(id,record),n=staticImage(b,id,keep?.parent),semantic=semanticSignature(n,b.edges),src=String(n.data.src),asset=safeAsset(await ports.readImageAsset(id)),after=retainedReference(id,record),live=staticImage(ports.getBoard(),id,after?.parent);if(semanticSignature(live,ports.getBoard().edges)!==semantic||live.data.src!==src||canonical(keep)!==canonical(after)||keep&&canonical(asset)!==canonical(keep.asset))fail('读取期间来源节点或原组文件SHA已变化');return {nodeId:id,semantic,src,asset};
  }
  function syncGuard(i:AgentInputRebindRecord,signal:AbortSignal,position:'before'|'after',requireIntent=true){signal.throwIfAborted();const {r,b,t,n}=taskAndBoard(i.runId,i.taskId,i.downstreamScope,i.consumerKind??'comfy');
    assertAgentInputDownstreamProjection(r,b,i.taskId,i.afterInputs,i.afterEdges);
    if(canonical(requireIntent?r.inputRebind?.previous:r.inputRebind)!==canonical(i.previous)||requireIntent&&r.inputRebind?.reversesId!==i.reversesId)fail('前一事务完整历史或反向归属已变化');
    if(requireIntent&&intentIdentity(r.inputRebind!)!==intentIdentity(i))fail('本次冻结的完整事务来源或历史已变化');
    if(r.revision!==i.baseRevision||r.boardId!==i.boardId||t.nodeId!==i.targetNodeId||canonical(t.inputs)!==canonical(i.beforeInputs)||canonical(t.dependsOn)!==canonical(i.dependsOn))fail('任务版本、输入或依赖已变化');
    if(requireIntent&&(r.inputRebind?.id!==i.id||!hasPendingAgentInputRebind(r)||r.status!=='paused'))fail('重绑意图或待办控制状态已变化或结束');
    if(edgeSignature(incoming(b,t.nodeId))!==edgeSignature(position==='before'?i.beforeEdges:i.afterEdges))fail('目标连线出现冲突或变化');
    if(mappedSemantic(i,n,position)!==i.targetSemantic)fail('目标配置或产物已变化');
    if(policy(t,n)!==(i.comfyReferenceTransition&&position==='before'?i.comfyReferenceTransition.beforePolicySignature:i.policySignature))fail('模板或执行配置已变化');referenceOrder(i,t,n,position);
    if(ports.protectedSignature(r,t.id)!==i.protectedSignature)fail('其他任务或其上游已变化');
    for(const s of [i.oldSource,i.newSource])if(semanticSignature(staticImage(b,s.nodeId),b.edges)!==s.semantic)fail('原/新来源节点已变化');return r;}
  async function guard(i:AgentInputRebindRecord,signal:AbortSignal,p:'before'|'after',requireIntent=true){const r=syncGuard(i,signal,p,requireIntent),frozen=canonical(protectedRun(r)),[hash,oldSource,newSource]=await Promise.all([digest(protectedRun(r)),source(i.oldSource.nodeId),source(i.newSource.nodeId)]);syncGuard(i,signal,p,requireIntent);if(frozen!==canonical(protectedRun(ports.getRun(i.runId)))||hash!==i.runHash)fail('账本版本或旧任务内容已变化');if(canonical(oldSource)!==canonical(i.oldSource)||canonical(newSource)!==canonical(i.newSource))fail('来源资产归属、实际SHA或路径已变化');if(i.referenceScope)await verifyReferenceFiles(i,signal,()=>syncGuard(i,signal,p,requireIntent));await ports.verifyGroups?.(i.runId,signal,p==='after'?{[i.taskId]:i.afterInputs}:undefined);syncGuard(i,signal,p,requireIntent);}
  async function stage(i:AgentInputRebindRecord,phase:'edges_applied'|'board_saved',signal:AbortSignal){await guard(i,signal,'after');await ports.changeRun(i.runId,r=>{syncGuard(i,signal,'after');return {...r,inputRebind:{...r.inputRebind!,phase}};});await guard(i,signal,'after');}
  async function finish(i:AgentInputRebindRecord,signal:AbortSignal){await guard(i,signal,'after');await ports.flushBoards();await guard(i,signal,'after');await stage(i,'board_saved',signal);
    await ports.prepareAffected?.(i.runId,[...i.affected]);await guard(i,signal,'after');
    const before=ports.getRun(i.runId),next={...before,status:'ready' as const,revision:before.revision+1,authorization:undefined,contextSignatures:{...before.contextSignatures,[i.newSource.nodeId]:i.newSource.semantic},tasks:before.tasks.map(t=>i.affected.includes(t.id)?{...t,...(t.id===i.taskId&&i.comfyReferenceTransition?{data:agentComfyConfigurationData(t.data,i.comfyReferenceTransition.afterConfig)}:t.id===i.taskId&&i.referenceScope?.kind==='comfy-mapped'?{data:agentComfyMapData(t.data,i.referenceScope.afterTaskMap)}:{}),inputs:t.id===i.taskId?[...i.afterInputs]:t.inputs,status:'pending' as const,contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t),inputRebind:{...before.inputRebind!,phase:'committed' as const,finishedAt:Date.now()},events:[...before.events,{id:i.id,at:Date.now(),taskId:i.taskId,type:'input-rebind',message:`显式重绑 ${i.oldSource.nodeId}→${i.newSource.nodeId}；原资产/尝试/依赖保留；${i.reason}`}].slice(-500)};
    const expected=canonical(protectedRun(next));await ports.changeRun(i.runId,r=>{syncGuard(i,signal,'after');if(canonical(protectedRun(r))!==canonical(protectedRun(before)))fail('发布期间账本已变化');return next;});
    const finalGuard=()=>{signal.throwIfAborted();const {r,b,t,n}=taskAndBoard(i.runId,i.taskId,i.downstreamScope,i.consumerKind??'comfy');assertAgentInputDownstreamProjection(r,b,i.taskId,i.afterInputs,i.afterEdges);if(r.status!=='ready'||canonical(protectedRun(r))!==expected||r.inputRebind?.id!==i.id||r.inputRebind.phase!=='committed'||canonical(r.inputRebind.previous)!==canonical(i.previous)||r.inputRebind.reversesId!==i.reversesId||b.activeId!==i.boardId||edgeSignature(incoming(b,i.targetNodeId))!==edgeSignature(i.afterEdges)||mappedSemantic(i,n,'after')!==i.targetSemantic)fail('新版发布保存期间目标或账本已变化，必须人工核对');if(ports.protectedSignature(r,t.id)!==i.protectedSignature)fail('发布期间其他任务或上游已变化');if(policy(t,n)!==i.policySignature)fail('发布期间模板执行配置已变化');referenceOrder(i,t,n,'after');return r;};
    try{finalGuard();const [oldSource,newSource]=await Promise.all([source(i.oldSource.nodeId),source(i.newSource.nodeId)]);await ports.verifyGroups?.(i.runId,signal);finalGuard();if(canonical(oldSource)!==canonical(i.oldSource)||canonical(newSource)!==canonical(i.newSource))fail('发布期间来源资产/实际SHA已变化');if(i.referenceScope)await verifyReferenceFiles(i,signal,finalGuard);return ports.getRun(i.runId).inputRebind!;}
    catch(error){quarantine(i.id,error);await ports.changeRun(i.runId,r=>r.inputRebind?.id!==i.id?r:{...r,status:r.status==='canceled'?'canceled':'needs_review',authorization:undefined,inputRebind:{...r.inputRebind,phase:'conflict'}}).catch(saveError=>{throw Error(`${String(error)}；冲突标记保存失败：${String(saveError)}`);});throw error;}
  }
  /** 每次执行前重读真实bytes。允许生成后的目标产物变化；冻结的是输入来源/连线/模型模板，而非旧输出。 */
  async function verifyCommitted(id:string,signal:AbortSignal,taskId?:string,migrationTaskId?:string,mappedTaskIds?:readonly string[],revalidation?:{proof:AgentInputReadRevalidation;guard:()=>void},configuration?:{recordId:string;policySignature:string;guard:()=>void}):Promise<void>{
    revalidation?.guard();const r=ports.getRun(id),candidate=migrationTaskId?agentCommittedInputBindings(r.inputRebind).find(i=>i.taskId===migrationTaskId):undefined;
    let allowedQuarantine:string|undefined;if(candidate&&r.inputRebind&&quarantined.get(r.inputRebind.id)==='Error: 已提交重绑的模型/模板执行配置已变化'){if(!mappedTaskIds?.includes(candidate.taskId)||candidate.referenceScope?.kind!=='comfy-default-pair')agentLegacyNativeInputProjection(r,candidate,ports.getBoard());allowedQuarantine=r.inputRebind.id;}
    if(revalidation)allowedQuarantine=revalidation.proof.transactionId;
    if(configuration){configuration.guard();allowedQuarantine=configuration.recordId;}
    validateAgentInputConfigurations(r);
    if(r.inputRebind&&agentApprovedInputPolicy(r,r.inputRebind)!==r.inputRebind.policySignature&&quarantined.get(r.inputRebind.id)==='Error: 已提交重绑的模型/模板执行配置已变化')allowedQuarantine=r.inputRebind.id;
    assertReady(r,allowedQuarantine);await ports.verifyGroups?.(id,signal);revalidation?.guard();configuration?.guard();
    for(const {member,record}of agentCommittedBatchMembers(r)){
      const check=()=>{revalidation?.guard();signal.throwIfAborted();const live=ports.getRun(id),b=ports.getBoard(),t=live.tasks.find(t=>t.id===member.taskId),n=b.nodes.find(n=>n.id===member.targetNodeId);if(!t||!n||t.kind!==(member.consumerKind??'comfy')||n.type!==t.kind||b.activeId!==record.boardId||canonical(t.inputs)!==canonical(member.afterInputs))fail('原批量输入/模板/消费者归属已变化');const policyNode=mappedTaskIds?.includes(member.taskId)&&member.referenceScope?.kind==='comfy-default-pair'&&isAgentComfyMappedInputPolicy(ports.targetPolicy(t,n))?batchMappedLegacyProjection(member,record.beforeRuns.find(r=>r.id===live.id)!,t,n,b,ports.targetPolicy):n,currentPolicy=policyNode===n?policy(t,n):agentInputPolicySignature(t,policyNode,ports.targetPolicy(t,policyNode,{board:b,comfyLegacy:'default-pair'})),projection=assertOrderedBatchGroupCurrent(member,record.beforeRuns.find(r=>r.id===live.id)!,live,b,'after',[live],true);if(currentPolicy!==member.policySignature&&(!projection||agentInputPolicySignature(t,n,ports.targetPolicy(t,n,{board:b,run:projection}))!==member.policySignature))fail('原批量输入/模板/消费者归属已变化');if(member.consumerKind)assertAgentInputDownstreamCurrent(live,b,member.taskId,undefined,member.consumerKind);assertAgentInputBindingCurrent(live,member,member.afterInputs,member.afterEdges,b,agentInputBatchOriginalTask(live,member,record));batchMappedCurrent(member,t,n,b,'after',true,ports.targetPolicy(t,n));if(member.referenceScope){if(!ports.imageSourceOrder)fail('缺原有序参考入口');assertAgentInputReferenceOrder(member,'after',ports.imageSourceOrder(t,n,member.afterEdges));}};
      check();for(const proof of agentInputReferenceSources(member)){const actual=await source(proof.nodeId,member);check();if(canonical(actual)!==canonical(proof))fail('原批量输入实际SHA/来源归属已变化');}
    }
    if(!r.inputRebind)return;validateAgentInputRebindRecord(r.inputRebind);const root=structuredClone(r.inputRebind),frozen=canonical(root),bindings=agentCommittedInputBindings(root);
    // 无父证明的旧abandoned不是committed历史；只核其自身已冻结、仍消费的before输入。
    const seen=new Set(bindings.map(i=>i.taskId));for(let i:AgentInputRebindRecord|undefined=root;i;i=i.previous)if(i.phase==='abandoned'&&!seen.has(i.taskId)){bindings.push(i);seen.add(i.taskId);}
    for(const i of bindings){
    if(agentCommittedBatchMembers(r).some(({member})=>member.taskId===i.taskId&&member.baseRevision+1>i.baseRevision+(i.phase==='committed'?1:0)))continue;
    const proofs=currentSourceProofs(root,i);
    const check=()=>{revalidation?.guard();signal.throwIfAborted();const live=ports.getRun(id),b=ports.getBoard(),t=live.tasks.find(t=>t.id===i.taskId),n=b.nodes.find(n=>n.id===i.targetNodeId);assertReady(live,allowedQuarantine);
      if(canonical(live.inputRebind)!==frozen||live.boardId!==i.boardId||b.activeId!==i.boardId||!t||!n||t.nodeId!==i.targetNodeId||t.kind!==(i.consumerKind??'comfy')||n.type!==t.kind||canonical(t.inputs)!==canonical(i.phase==='abandoned'?i.beforeInputs:i.afterInputs))fail('已提交/放弃重绑的任务/输入连线或完整历史已变化');assertAgentInputBindingCurrent(live,i,i.phase==='abandoned'?i.beforeInputs:i.afterInputs,i.phase==='abandoned'?i.beforeEdges:i.afterEdges,b);
      assertAgentInputDownstreamCurrent(live,b,i.taskId,i.downstreamScope,i.consumerKind??'comfy');
      const mappedTransition=!!mappedTaskIds?.includes(i.taskId)&&i.phase==='committed'&&i.referenceScope?.kind==='comfy-default-pair'&&isAgentComfyMappedInputPolicy(ports.targetPolicy(t,n));
      if(mappedTransition){
        const projected={...n,data:agentComfyMapData(n.data as Record<string,unknown>,t.data.imageSlotMap as Record<string,string>|undefined)} as AppNode;
        if(semanticSignature(projected,i.beforeEdges)!==i.targetSemantic||Object.entries(t.data).some(([key,value])=>key!=='imageSlotMap'&&canonical(value)!==canonical(n.data[key]))||agentInputPolicySignature(t,projected,ports.targetPolicy(t,projected,{board:b,comfyLegacy:'default-pair'}))!==i.policySignature)fail('新Comfy映射只能显式衔接完整旧双图配置；除原map外的语义或旧策略已变化');
        referenceOrder(i,t,projected,'after',true);
      }else{
        configuration?.guard();const expectedPolicy=configuration?.recordId===i.id?configuration.policySignature:agentApprovedInputPolicy(live,i);
        if(policy(t,n)!==expectedPolicy){if(i.taskId!==migrationTaskId||t.kind==='comfy')fail('已提交重绑的模型/模板执行配置已变化');const projection=agentLegacyNativeInputProjection(live,i,b);if(agentInputPolicySignature(projection.task,n,ports.targetPolicy(projection.task,n,projection))!==i.policySignature)fail('旧回执基础模型/执行配置已变化，不能迁移');}
        referenceOrder(i,t,n,i.phase==='abandoned'?'before':'after');
      }
      for(const s of proofs)if(semanticSignature(staticImage(b,s.nodeId,retainedReference(s.nodeId,i)?.parent),b.edges)!==s.semantic)fail('已提交/放弃重绑的来源节点已变化');
      // taskId仅标明调用归属；任何同run提交都核对绑定，避免先投首镜再发现第二镜来源失效。
      if(taskId&&!live.tasks.some(t=>t.id===taskId))fail('提交任务不属于原run');
    };
    try{check();for(const proof of proofs){const actual=await source(proof.nodeId,i);check();if(canonical(actual)!==canonical(proof))fail('已提交/放弃重绑的仍消费来源资产/实际SHA或归属已变化');}}
    // 此处只读且未发布事务：用户暂停/离开原画布只停止本次核对，不伪造输入冲突。下次执行仍须重新读真实SHA。
    catch(error){if(!signal.aborted&&ports.getBoard().activeId===i.boardId)quarantine(root.id,error);throw error;}
    }
  }
  async function verifyForRebind(id:string,taskId:string,signal:AbortSignal,proposalTaskIds?:readonly string[]){const targets=proposalTaskIds?[...proposalTaskIds]:[taskId];if(!targets.includes(taskId)||targets.length>8||new Set(targets).size!==targets.length||targets.some(key=>!ports.getRun(id).tasks.some(t=>t.id===key)))fail('明确集合目标重复、越界或不属原run');const before=ports.getRun(id),rootId=before.inputRebind?.id,frozen=canonical(before.inputRebind),boardId=before.boardId;await verifyCommitted(id,signal,undefined,taskId,targets);signal.throwIfAborted();const r=ports.getRun(id);if(r.boardId!==boardId||ports.getBoard().activeId!==boardId||canonical(r.inputRebind)!==frozen)fail('衔接核对后原回执或画布变化，未解除隔离');if(rootId&&quarantined.get(rootId)==='Error: 已提交重绑的模型/模板执行配置已变化'){quarantined.delete(rootId);quarantineVersions.delete(rootId);}}
  async function inspect(id:string,quarantineOnly=false):Promise<InputInspection>{const raw=ports.getRun(id).inputRebind;if(!raw)fail('没有待核对重绑');validateAgentInputRebindRecord(raw);const i=structuredClone(raw);if(i.phase==='conflict'||quarantined.has(i.id))return {position:'conflict',record:i,reason:quarantined.get(i.id)??'已发布版本的保存边界失效，须人工核对',...(i.phase==='committed'&&quarantined.has(i.id)?{revalidation:{transactionId:i.id,revision:ports.getRun(id).revision,quarantineVersion:quarantineVersions.get(i.id)!}}:{})};if(quarantineOnly)return {position:'conflict',record:i,reason:'仅查询隔离资格，尚未执行文件核验'};if(i.phase==='committed'||i.phase==='abandoned'){try{await verifyCommitted(id,new AbortController().signal);return {position:i.phase,record:i};}catch(e){return {position:'conflict',record:i,reason:String(e)};}}const b=ports.getBoard(),actual=edgeSignature(incoming(b,i.targetNodeId)),position=actual===edgeSignature(i.beforeEdges)?'before':actual===edgeSignature(i.afterEdges)?'after':'conflict';if(position==='conflict')return {position,record:i,reason:'目标连线冲突'};try{await guard(i,new AbortController().signal,position);return {position,record:i};}catch(e){return {position:'conflict',record:i,reason:String(e)};}}
  async function revalidateCommitted(id:string,signal:AbortSignal,beforeRecover?:()=>void,expected?:AgentInputReadRevalidation){
    const run=ports.getRun(id),record=run.inputRebind;if(!record||record.phase!=='committed'||!quarantined.has(record.id))fail('只有原已提交且内存隔离的输入可重新核验');validateAgentInputRebindRecord(record);
    const proof=expected??{transactionId:record.id,revision:run.revision,quarantineVersion:quarantineVersions.get(record.id)!},boardId=run.boardId,frozen=canonical(run),board=()=>{const b=ports.getBoard();return canonical({activeId:b.activeId,nodes:b.nodes,edges:b.edges});},beforeBoard=board();
    if(Object.keys(proof).sort().join()!==['transactionId','revision','quarantineVersion'].sort().join()||proof.transactionId!==record.id||proof.revision!==run.revision||!Number.isSafeInteger(proof.quarantineVersion)||proof.quarantineVersion!==quarantineVersions.get(record.id))fail('原重新核验凭证或隔离代次已变化');
    const guard=()=>{signal.throwIfAborted();beforeRecover?.();signal.throwIfAborted();ports.assertIdle(id,boardId);if(ports.getBoard().activeId!==boardId||canonical(ports.getRun(id))!==frozen||board()!==beforeBoard||!quarantined.has(record.id)||quarantineVersions.get(record.id)!==proof.quarantineVersion)fail('重新核验期间记录、版本、完整画布/选区或隔离代次变化');};
    guard();await verifyCommitted(id,signal,undefined,undefined,undefined,{proof,guard});guard();quarantined.delete(record.id);quarantineVersions.delete(record.id);return ports.getRun(id).inputRebind!;
  }

  return {

    async previewComfyReferenceTransition(id:string,taskId:string,afterConfig:import('../types').AgentComfyReferenceConfiguration,tailNodeId:string,reason:string,signal:AbortSignal):Promise<AgentComfyReferenceTransitionPreview>{
      afterConfig=structuredClone(afterConfig);text(reason,1200);text(tailNodeId);signal.throwIfAborted();const {r,b,t,n,downstreamScope}=taskAndBoard(id,taskId),previous=r.inputRebind;
      if(!previous||previous.phase!=='committed'||previous.taskId!==taskId||previous.consumerKind||previous.groupInputs||previous.referenceScope||previous.comfyReferenceTransition||previous.downstreamScope||previous.affected.length!==1||previous.afterInputs.length!==1||t.kind!=='comfy'||t.groupInputs||downstreamScope||n.parentId||t.inputs.length!==1||t.inputs.includes(tailNodeId)||n.data.imageSlotMap!==undefined||t.data.imageSlotMap!==undefined)fail('首尾图转换仅接原committed独立单图片Comfy叶任务');
      for(let parameter=r.comfyParameterUpdate,count=0;parameter;parameter=parameter.previous){if(count++>=32||parameter.taskId===taskId)fail('此任务存在原Comfy参数历史，须先有独立模板迁移凭证；本版不覆盖或绕过旧记录');}
      const frozenRun=canonical(r),boardValue=()=>canonical({activeId:ports.getBoard().activeId,nodes:ports.getBoard().nodes,edges:ports.getBoard().edges}),frozenBoard=boardValue(),expires=Date.now()+300000;
      const previewGuard=()=>{signal.throwIfAborted();ports.assertIdle(id,r.boardId);if(Date.now()>expires||canonical(ports.getRun(id))!==frozenRun||boardValue()!==frozenBoard)fail('首尾图预览后完整任务、画布或选区变化');};
      previewGuard();await verifyCommitted(id,signal);previewGuard();const beforePolicy=ports.targetPolicy(t,n);if(beforePolicy.kind&&beforePolicy.kind!=='comfy'||!('imageParamKeys'in beforePolicy)||beforePolicy.imageParamKeys.length!==1||beforePolicy.mapped)fail('原配置未证明单图片入口');
      const beforeEdges=structuredClone(incoming(b,n.id)),firstNodeId=t.inputs[0],oldSource=await source(firstNodeId);previewGuard();if(canonical(oldSource)!==canonical(previous.newSource))fail('原首帧SHA/归属已偏离committed凭证');
      const newSource=await source(tailNodeId);previewGuard();const afterEdges=[...beforeEdges,{id:crypto.randomUUID(),source:tailNodeId,target:n.id,sourceHandle:'out',targetHandle:'in'}],afterInputs=[firstNodeId,tailNodeId],projectedNode={...n,data:agentComfyConfigurationData(n.data,afterConfig)} as AppNode,projectedTask={...t,data:agentComfyConfigurationData(t.data,afterConfig),inputs:afterInputs},projectedBoard={...b,nodes:b.nodes.map(node=>node.id===n.id?projectedNode:node),edges:[...b.edges.filter(e=>e.target!==n.id),...afterEdges]};
      if(!ports.imageSourceOrder||canonical(ports.imageSourceOrder(projectedTask,projectedNode,afterEdges))!==canonical(afterInputs))fail('尾图实际位置必须保持原首帧第一、尾图第二');
      const afterPolicy=ports.targetPolicy(projectedTask,projectedNode,{board:projectedBoard});if(!isAgentComfyOrderedInputPolicy(afterPolicy))fail('新配置须由原runner证明两个独立空LoadImage入口');
      const transition:import('../types').AgentComfyReferenceTransition={bindingFingerprint:'',schemaVersion:1,kind:'single-to-first-last',beforeConfig:agentComfyConfiguration(n.data),beforeTaskConfig:agentComfyConfiguration(t.data),afterConfig:structuredClone(afterConfig),beforePolicySignature:policy(t,n),variantId:afterPolicy.variantId||'default',imageParamKeys:[...afterPolicy.imageParamKeys],referenceOrder:afterInputs,positions:afterInputs.map(nodeId=>({nodeId,position:structuredClone(staticImage(b,nodeId).position)}))};
      transition.bindingFingerprint=agentComfyReferenceTransitionBinding(transition);
      const record:AgentInputRebindRecord={schemaVersion:1,id:crypto.randomUUID(),runId:id,boardId:r.boardId,taskId,targetNodeId:n.id,phase:'prepared',baseRevision:r.revision,runHash:await digest(protectedRun(r)),protectedSignature:ports.protectedSignature(r,t.id),policySignature:agentInputPolicySignature(projectedTask,projectedNode,afterPolicy),targetSemantic:semanticSignature(n,beforeEdges),beforeInputs:[...t.inputs],afterInputs,dependsOn:[...t.dependsOn],affected:[t.id],beforeEdges,afterEdges,oldSource,newSource,reason,preparedAt:Date.now(),previous:structuredClone(previous),comfyReferenceTransition:transition};
      previewGuard();validateAgentInputRebindRecord(record);await guard(record,signal,'before',false);previewGuard();const preview=Object.freeze({id:record.id,runId:id,taskId,revision:r.revision});referencePreviews.set(preview,{record,guard:previewGuard});return preview;
    },
    async confirmComfyReferenceTransition(preview:AgentComfyReferenceTransitionPreview,signal:AbortSignal){
      const frozen=referencePreviews.get(preview);if(!frozen)fail('首尾图转换必须使用原私有预览句柄');return locked(preview.runId,async()=>{signal.throwIfAborted();frozen.guard();const i=structuredClone(frozen.record);await guard(i,signal,'before',false);frozen.guard();await ports.changeRun(i.runId,r=>{frozen.guard();return{...r,status:'paused',authorization:undefined,inputRebind:i};});referencePreviews.delete(preview);await guard(i,signal,'before');syncGuard(i,signal,'before');ports.replaceTargetEdges(i.boardId,i.targetNodeId,i.beforeEdges,i.afterEdges,undefined,undefined,i);await stage(i,'edges_applied',signal);return finish(i,signal);});
    },
    async previewComfyConfiguration(id:string,taskId:string,reason:string,signal:AbortSignal){
      text(reason,1200);signal.throwIfAborted();const {r,b,t,n}=taskAndBoard(id,taskId),record=r.inputRebind;
      if(!record||record.phase!=='committed'||record.taskId!==taskId||record.consumerKind||record.groupInputs||record.referenceScope||record.downstreamScope||record.affected.length!==1||record.afterInputs.length!==1||t.kind!=='comfy')fail('配置重新确认仅接原单图片Comfy已提交绑定，其他范围保持原校验');
      validateAgentInputRebindRecord(record);const described=ports.targetPolicy(t,n);
      if(described.kind!==undefined&&described.kind!=='comfy'||!('imageParamKeys' in described)||described.imageParamKeys.length!==1||described.mapped||Object.keys(n.data.imageSlotMap as object??{}).length)fail('配置重新确认不能扩大图片槽或改为显式映射');
      validateAgentInputConfigurations(r);const previousPolicy=agentApprovedInputPolicy(r,record),currentPolicy=policy(t,n);if(currentPolicy===previousPolicy)fail('原配置未变化，无须另建批准');
      // 真实端口返回Zustand完整store；只冻结合同内当前画布，不展开所有旧画布/撤销缓存。
      const boardValue=(board:Board)=>canonical({activeId:board.activeId,nodes:board.nodes,edges:board.edges});
      const frozenRun=canonical(r),frozenBoard=boardValue(b),expires=Date.now()+300000;
      const guard=()=>{signal.throwIfAborted();ports.assertIdle(id,r.boardId);const live=ports.getRun(id),board=ports.getBoard(),task=live.tasks.find(x=>x.id===taskId),node=board.nodes.find(x=>x.id===t.nodeId);if(Date.now()>expires||canonical(live)!==frozenRun||boardValue(board)!==frozenBoard||!task||!node||policy(task,node)!==currentPolicy)fail('配置预览后任务、画布、配置或凭证已变化');};
      guard();await verifyCommitted(id,signal,undefined,undefined,undefined,undefined,{recordId:record.id,policySignature:currentPolicy,guard});guard();
      const preview:AgentComfyInputConfigurationPreview=Object.freeze({id:crypto.randomUUID(),runId:id,taskId,recordId:record.id,revision:r.revision,previousPolicySignature:previousPolicy,policySignature:currentPolicy,reason});configurationPreviews.set(preview,{frozenRun,frozenBoard,expires,guard,record:structuredClone(record)});return preview;
    },
    async confirmComfyConfiguration(preview:AgentComfyInputConfigurationPreview,signal:AbortSignal){
      const frozen=configurationPreviews.get(preview);if(!frozen)fail('配置确认必须使用原预览句柄，不能由JSON或模型拼装');
      return locked(preview.runId,async()=>{signal.throwIfAborted();frozen.guard();await verifyCommitted(preview.runId,signal,undefined,undefined,undefined,undefined,{recordId:preview.recordId,policySignature:preview.policySignature,guard:frozen.guard});frozen.guard();
        const approval:import('../types').AgentInputConfigurationApproval={schemaVersion:1,id:preview.id,recordId:preview.recordId,runId:preview.runId,boardId:frozen.record.boardId,taskId:preview.taskId,baseRevision:preview.revision,oldPolicySignature:preview.previousPolicySignature,policySignature:preview.policySignature,bindingFingerprint:configurationBinding(frozen.record),reason:preview.reason,at:Date.now()};
        await ports.changeRun(preview.runId,r=>{signal.throwIfAborted();frozen.guard();return {...r,revision:r.revision+1,authorization:undefined,inputConfigurationApprovals:[...(r.inputConfigurationApprovals??[]),approval],events:[...r.events,{id:preview.id,type:'input-rebind',taskId:preview.taskId,at:approval.at,message:`重新核对当前Comfy配置；原输入SHA、归属、旧凭证及预算保留；未提交生成；${preview.reason}`}].slice(-500)};});
        configurationPreviews.delete(preview);quarantined.delete(preview.recordId);quarantineVersions.delete(preview.recordId);await verifyCommitted(preview.runId,signal);return ports.getRun(preview.runId).inputRebind!;
      });
    },
    async rebind(request:{runId:string;taskId:string;oldNodeId:string;newNodeId:string;reason:string;signal:AbortSignal;reversesId?:string;beforePrepare?:(record:AgentInputRebindRecord,signal:AbortSignal)=>Promise<void|((phase?:"prepared")=>void)>}){const x={...request};text(x.reason,1200);for(const s of [x.runId,x.taskId,x.oldNodeId,x.newNodeId])text(s);return locked(x.runId,async()=>{x.signal.throwIfAborted();const prior=ports.getRun(x.runId).inputRebind;if(prior){validateAgentInputRebindRecord(prior);boundedHistory(prior);}const priorFrozen=canonical(prior),previous=prior?structuredClone(prior):undefined;await verifyForRebind(x.runId,x.taskId,x.signal);if(canonical(ports.getRun(x.runId).inputRebind)!==priorFrozen)fail('验证旧绑定期间完整父事务变化');const {r,b,t,n,downstreamScope}=taskAndBoard(x.runId,x.taskId,'new');if(hasPendingAgentInputRebind(r))fail('已有重绑待核对');if(x.oldNodeId===x.newNodeId||!t.inputs.includes(x.oldNodeId)||t.inputs.includes(x.newNodeId))fail('旧输入不是既有引用或新输入重复');
      const beforeEdges=structuredClone(incoming(b,t.nodeId)),expected=agentTaskPhysicalSources(r,t,b);if(expected.length!==beforeEdges.length||expected.some(id=>beforeEdges.filter(e=>e.source===id).length!==1))fail('任务依赖/输入与实际连线不匹配');
      const oldEdge=beforeEdges.filter(e=>e.source===x.oldNodeId);if(oldEdge.length!==1)fail('旧输入边不唯一');
      const protectedSignature=ports.protectedSignature(r,t.id),policyValue=ports.targetPolicy(t,n),policySignature=agentInputPolicySignature(t,n,policyValue),targetSemantic=semanticSignature(n,beforeEdges),base=canonical(protectedRun(r)),framePositions=policyValue.kind==='videoGen'&&policyValue.referenceSource==='first-last-frame'?[...new Set([...policyValue.referenceOrder,x.newNodeId])].map(nodeId=>({nodeId,position:structuredClone(staticImage(b,nodeId).position)})):undefined,comfyOrder=isAgentComfyOrderedInputPolicy(policyValue)?ports.imageSourceOrder?.(t,n,beforeEdges):undefined,comfyPositions=comfyOrder?[...new Set([...comfyOrder,x.newNodeId])].map(nodeId=>({nodeId,position:structuredClone(staticImage(b,nodeId).position)})):undefined,[oldSource,newSource,runHash]=await Promise.all([source(x.oldNodeId),source(x.newNodeId),digest(protectedRun(r))]);
      await verifyForRebind(x.runId,x.taskId,x.signal);if(canonical(ports.getRun(x.runId).inputRebind)!==priorFrozen)fail('冻结新来源期间完整父事务变化');
      const accepted=agentCommittedInputBindings(previous).find(p=>p.taskId===t.id),batch=agentCommittedBatchMembers(r).find(row=>row.member.taskId===t.id),proof=batch?agentInputReferenceSources(batch.member).find(s=>s.nodeId===x.oldNodeId):accepted&&previous?currentSourceProofs(previous,accepted).find(s=>s.nodeId===x.oldNodeId):undefined;if(proof&&canonical(oldSource)!==canonical(proof))fail('原正消费来源已偏离committed真实SHA，不能重冻为新凭证');
      const i:AgentInputRebindRecord={schemaVersion:1,id:crypto.randomUUID(),runId:r.id,boardId:r.boardId,taskId:t.id,targetNodeId:t.nodeId,...(t.kind==='imageGen'||t.kind==='videoGen'?{consumerKind:t.kind}:{}),phase:'prepared',baseRevision:r.revision,runHash,protectedSignature,policySignature,targetSemantic,beforeInputs:[...t.inputs],afterInputs:t.inputs.map(id=>id===x.oldNodeId?x.newNodeId:id),dependsOn:[...t.dependsOn],...agentInputGroupReceipt(r,t),affected:affectedAgentTasks(r.tasks,t.id),...(downstreamScope?{downstreamScope}:{}),beforeEdges,afterEdges:beforeEdges.map(e=>e.id===oldEdge[0].id?{...e,source:x.newNodeId}:e),oldSource,newSource,reason:x.reason,preparedAt:Date.now(),...(previous?{previous}:{}),...(batch?{afterBatchId:batch.record.id}:{}),...(x.reversesId!==undefined?{reversesId:x.reversesId}:{})};
      if(isAgentComfyMappedInputPolicy(policyValue)){
        if(!ports.imageSourceOrder)fail('缺原Comfy映射来源顺序端口');const ids=ports.imageSourceOrder(t,n,beforeEdges),afterIds=ports.imageSourceOrder(t,n,i.afterEdges),proofs:AgentInputRebindSource[]=[];
        if(canonical(ids)!==canonical(policyValue.mapped.sourceOrder))fail('Comfy映射冻结期间原物理来源顺序变化');
        for(const id of ids){x.signal.throwIfAborted();proofs.push(id===oldSource.nodeId?oldSource:await source(id));}
        const restore=agentComfyMappedReverse(previous,t.id,x.oldNodeId,x.newNodeId),positions=[...new Set([...ids,x.newNodeId])].map(nodeId=>({nodeId,position:structuredClone(staticImage(b,nodeId).position)}));
        i.referenceScope=buildAgentComfyMappedReferenceScope(proofs,afterIds,oldSource,newSource,positions,policyValue.variantId,policyValue.imageParamKeys,policyValue.mapped.map,t.data.imageSlotMap as Record<string,string>|undefined,b.nodes.filter(n=>n.selected).map(n=>n.id).sort(),restore);
        if(accepted?.referenceScope?.kind==='comfy-default-pair')i.referenceScope.priorPolicySignature=accepted.policySignature;
        if(restore&&i.reversesId===undefined)i.reversesId=accepted!.id;
        referenceOrder(i,t,n,'before');boundedHistory(i);
      }
      if(policyValue.kind==='imageGen'&&policyValue.referenceSource==='upstream-ordered'||policyValue.kind==='videoGen'&&policyValue.referenceSource==='first-last-frame'||isAgentComfyOrderedInputPolicy(policyValue)){
        if(!ports.imageSourceOrder)fail('缺少原runner的有序参考入口');const ids=ports.imageSourceOrder(t,n,beforeEdges),proofs:AgentInputRebindSource[]=[];
        if(policyValue.kind==='videoGen'&&canonical(ids)!==canonical(policyValue.referenceOrder))fail('原首尾帧策略与实际runner顺序不符');
        for(const id of ids){x.signal.throwIfAborted();proofs.push(id===oldSource.nodeId?oldSource:id===newSource.nodeId?newSource:await source(id,i));}
        if(isAgentComfyOrderedInputPolicy(policyValue)&&(!comfyPositions||canonical(ids)!==canonical(comfyOrder)))fail('Comfy默认双图缺原runner顺序或冻结期间来源顺序变化');
        const nested=policySignature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY)?agentStaticImageGroupMembers(t,b):undefined;if(nested&&!nested.nested)fail('二层静态KEEP不能重解释为旧flat凭证');
        i.referenceScope=nested?buildAgentNestedKeepReferenceScope(proofs,oldSource,newSource,nested.binding.groupId,i.groupAdoptionId!,nested.nodes):isAgentComfyOrderedInputPolicy(policyValue)?buildAgentComfyPairReferenceScope(proofs,oldSource,newSource,comfyPositions!,policyValue.variantId||'default',policyValue.imageParamKeys):framePositions?buildAgentVideoFrameReferenceScope(proofs,oldSource,newSource,framePositions):buildAgentInputReferenceScope(proofs,oldSource,newSource);referenceOrder(i,t,n);
      }
      assertAgentInputReferenceContinuation(i.referenceScope,r,t.id);
      validateAgentInputRebindRecord(i);
      if(batch)i.afterBatchId=batch.record.id;
      if(canonical(protectedRun(ports.getRun(r.id)))!==base)fail('冻结来源期间账本已变化');await guard(i,x.signal,'before',false);let confirmPreview:void|((phase?:"prepared")=>void)=undefined;if(x.beforePrepare){confirmPreview=await x.beforePrepare(structuredClone(i),x.signal);await guard(i,x.signal,'before',false);}await ports.changeRun(r.id,current=>{syncGuard(i,x.signal,'before',false);confirmPreview?.();if(hasPendingAgentInputRebind(current))fail('已有重绑待核对');return {...current,status:'paused',authorization:undefined,inputRebind:structuredClone(i)};});await guard(i,x.signal,'before');
      confirmPreview?.("prepared");x.signal.throwIfAborted();ports.replaceTargetEdges(i.boardId,i.targetNodeId,structuredClone(i.beforeEdges),structuredClone(i.afterEdges),agentInputGroupScopeProof(i.downstreamScope),i.referenceScope?.kind==='comfy-mapped'?structuredClone(i.referenceScope):undefined,i.comfyReferenceTransition?i:undefined);await stage(i,'edges_applied',x.signal);return finish(i,x.signal);
    });},
    inspect,verifyCommitted,verifyForRebind,
    async recover(id:string,action:'finish'|'abandon'|'apply-and-finish',signal:AbortSignal,beforeRecover?:()=>void,revalidation?:AgentInputReadRevalidation){return locked(id,async()=>{
      signal.throwIfAborted();beforeRecover?.();signal.throwIfAborted();const original=ports.getRun(id).inputRebind;if(original?.phase==='committed'&&quarantined.has(original.id)){if(action!=='finish')fail('已提交输入重新核验仅可finish，不能放弃或重新采用');return revalidateCommitted(id,signal,beforeRecover,revalidation);}if(revalidation)fail('原内存隔离已变化，旧重新核验凭证失效');const state=await inspect(id),i=state.record;if(state.position==='conflict')fail(`重绑现场冲突或变化：${state.reason}`);if(state.position==='committed'||state.position==='abandoned')return i;
      // 仅原UI明确选择的新操作可采用未应用的原意图；旧finish/启动恢复不获得改边权限。
      if(action==='apply-and-finish'&&state.position==='before'){
        await guard(i,signal,'before');syncGuard(i,signal,'before');
        ports.replaceTargetEdges(i.boardId,i.targetNodeId,structuredClone(i.beforeEdges),structuredClone(i.afterEdges),agentInputGroupScopeProof(i.downstreamScope),i.referenceScope?.kind==='comfy-mapped'?structuredClone(i.referenceScope):undefined,i.comfyReferenceTransition?i:undefined);
        await stage(i,'edges_applied',signal);return finish(i,signal);
      }
      if(action==='finish'||action==='apply-and-finish'){if(state.position!=='after')fail('尚未应用输入边，请明确采用原更新或放弃；旧finish不会自动改图');return finish(i,signal);}
      if(action!=='abandon'||state.position!=='before')fail('应用后不能自动回滚用户画布，请人工核对');await guard(i,signal,'before');await ports.changeRun(id,r=>{syncGuard(i,signal,'before');return {...r,status:'paused',authorization:undefined,inputRebind:{...i,phase:'abandoned',finishedAt:Date.now()}};});return ports.getRun(id).inputRebind!;
    });},
  };
}

/** v2集合独立于旧单目标父链；完整旧attempt/预算/原inputRebind均只读保留。 */
export function agentInputBatchCore(record:AgentInputRebindBatchRecord){const {ownerRunId:_owner,previous:_previous,...core}=record;return core;}
/** 新集合只借原已提交的此任务文字组声明，不借其他任务的采用或跳过较新未发布变更。 */
function orderedBatchGroupAdoption(run:AgentRuntimeRun,taskId:string){
  if(hasPendingAgentGroupInput(run))fail('集合文字组原采用尚待核对');validateAgentGroupInputRun(run);
  let matched:AgentRuntimeRun['groupInputAdoption'];const seen=new Set<string>();
  for(let r=run.groupInputAdoption;r;r=r.previous){if(seen.size>=32||seen.has(r.id)||r.runId!==run.id||r.boardId!==run.boardId)fail('集合文字组采用历史循环、越界或错归属');seen.add(r.id);if(!matched&&r.changes.some(c=>c.taskId===taskId))matched=r;}
  const task=run.tasks.find(t=>t.id===taskId),change=matched?.changes.find(c=>c.taskId===taskId);
  if(!task||!matched||matched.phase!=='committed'||!change||matched.baseRevision+1>run.revision||canonical(change.after)!==canonical({dependsOn:task.dependsOn,groupInputs:task.groupInputs}))fail('集合文字组缺少此任务最近committed的完整采用');
  return matched;
}
function orderedBatchGroupMetadata(before:AgentRuntimeRun,member:AgentInputRebindBatchMember){
  const task=before.tasks.find(t=>t.id===member.taskId),state=member.groupInputs;
  const promptTasks=!!state?.bindings.some(b=>b.taskIds.length);
  const video=member.consumerKind==='videoGen',policy=video?member.policySignature.startsWith(AGENT_VIDEO_CONTEXT_GROUP_POLICY)&&!member.referenceScope&&!member.promptTaskGroupScope&&!promptTasks:member.consumerKind==='imageGen'&&(member.policySignature.startsWith(AGENT_ORDERED_IMAGE_GROUP_POLICY)||member.policySignature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY))&&!!member.referenceScope&&member.referenceScope.before.length>=2;
  if(!policy||!state||!task||task.kind!==member.consumerKind||task.nodeId!==member.targetNodeId||member.baseRevision!==before.revision||canonical(state)!==canonical(task.groupInputs)||canonical(member.dependsOn)!==canonical(task.dependsOn)||affectedAgentTasks(before.tasks,task.id).length!==1||state.bindings.some(b=>(promptTasks?!b.taskIds.length&&!b.contextNodeIds.length:b.taskIds.length||!b.contextNodeIds.length)||b.groupTree||b.foreignScope))fail('集合原生组仅开放GPT有序图片叶或单首帧视频静态context文字普通组');
  const adoption=orderedBatchGroupAdoption(before,task.id),receipt=agentInputGroupReceipt(before,task);
  if(promptTasks){const scope=member.promptTaskGroupScope;if(!scope)fail('旧含任务集合缺少新prompt任务组scope，不自动升级');validateAgentInputBatchPromptTaskScope(scope);if(canonical(agentInputBatchPromptTaskScope(before,task,{nodes:scope.nodes as AppNode[],edges:scope.edges},member.policySignature,adoption.id))!==canonical(scope))fail('集合prompt任务scope未完整冻结原任务/正文/输出/采用');}else if(member.promptTaskGroupScope)fail('旧context-only集合不能夹带prompt任务scope');
  // groupAdoptionId沿用原全run发布版本合同；此任务自己的授权另由上方匹配完整历史证明。
  if(canonical(receipt)!==canonical({groupAdoptionId:member.groupAdoptionId,groupInputs:state}))fail('集合文字组回执未接原beforeRuns采用身份');
  return adoption;
}
function orderedBatchGroupCurrentStructure(run:AgentRuntimeRun,taskId:string,board:Board,policySignature?:string){
  const adoption=orderedBatchGroupAdoption(run,taskId),task=run.tasks.find(t=>t.id===taskId),state=task?.groupInputs,nodes=board.nodes.filter(n=>n.id===task?.nodeId),node=nodes[0];
  const promptTasks=!!state?.bindings.some(b=>b.taskIds.length);
  if(!task||!['imageGen','videoGen'].includes(task.kind)||task.kind==='videoGen'&&promptTasks||!state||state.bindings.some(b=>(promptTasks?!b.taskIds.length&&!b.contextNodeIds.length:b.taskIds.length||!b.contextNodeIds.length)||b.groupTree||b.foreignScope)||nodes.length!==1||node.type!==task.kind||node.parentId||node.data.ignored||node.data.status==='running'||board.edges.some(e=>e.source===node.id)||affectedAgentTasks(run.tasks,task.id).length!==1)fail('集合文字组当前采用、完整声明或叶归属已变化');
  if(promptTasks){if(!policySignature)fail('新prompt任务scope缺少原实际策略');return {adoption,task,promptTaskGroupScope:agentInputBatchPromptTaskScope(run,task,board,policySignature,adoption.id)};}
  if(policySignature?.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY)){if(!agentStaticImageGroupMembers(task,board))fail('集合静态图片KEEP缺少原平坦完整组');return {adoption,task,promptTaskGroupScope:undefined};}
  for(const binding of state.bindings){
    const roots=board.nodes.filter(n=>n.id===binding.groupId),group=roots[0],members=board.nodes.filter(n=>n.parentId===binding.groupId);
    if(roots.length!==1||group.type!=='group'||group.parentId||group.data.ignored||group.data.status==='running'||group.data.layerGroup||group.data.artboard||group.data.posterJob||members.length!==binding.contextNodeIds.length||members.some(n=>n.type!=='prompt'||n.data.ignored||n.data.status==='running'||typeof n.data.text!=='string'||!binding.contextNodeIds.includes(n.id)||run.tasks.some(t=>t.nodeId===n.id)||board.nodes.filter(x=>x.id===n.id).length!==1)||board.edges.some(e=>e.target===group.id||members.some(n=>n.id===e.target)))fail('集合文字组只接顶层普通组的独立静态prompt，不接任务/媒体/嵌套或特殊组');
  }
  return {adoption,task,promptTaskGroupScope:undefined};
}
/** UI只读候选复用集合原严格组门；真实策略由原模型请求入口提供，不构造member/SHA授权。 */
export function assertAgentInputBatchGroupEligible(run:AgentRuntimeRun,task:AgentRuntimeTask,board:Board,policy:AgentInputRebindPolicy,runs:AgentRuntimeRun[]=[run]){
  if(policy.signature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY))fail('二层静态KEEP仅支持原单项事务，不授权集合');
  const node=board.nodes.find(n=>n.id===task.nodeId);
  const eligible=policy.kind==='imageGen'&&policy.referenceSource==='upstream-ordered'&&(policy.signature.startsWith(AGENT_ORDERED_IMAGE_GROUP_POLICY)||policy.signature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY))||policy.kind==='videoGen'&&policy.referenceSource==='first-frame'&&policy.referenceCount===1&&policy.evidence==='request-builder'&&policy.signature.startsWith(AGENT_VIDEO_CONTEXT_GROUP_POLICY);
  if(run.boardId!==board.activeId||!node||canonical(task)!==canonical(run.tasks.find(t=>t.id===task.id))||!eligible)fail('集合文字组仅支持原GPT有序多参考或已核单首帧视频静态context策略');
  agentInputPolicySignature(task,node,policy);orderedBatchGroupCurrentStructure(run,task.id,board,policy.signature);
  if(task.kind==='videoGen'||policy.signature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY))for(const id of task.groupInputs!.bindings.flatMap(b=>b.contextNodeIds))if(runs.some(r=>r.applied&&r.boardId===run.boardId&&r.tasks.some(t=>t.nodeId===id)))fail(task.kind==='videoGen'?'视频context文字不能认领其他run的任务输出':'静态图片KEEP context不能认领本run或其他run的任务输出');
  const expected=agentTaskPhysicalSources(run,task,board),actual=board.edges.filter(e=>e.target===node.id);
  if(actual.length!==expected.length||expected.some(id=>actual.filter(e=>e.source===id).length!==1))fail('集合文字组当前物理输入未获完整采用声明解释');
}
function assertOrderedBatchGroupCurrent(member:AgentInputRebindBatchMember,before:AgentRuntimeRun,run:AgentRuntimeRun,board:Board,position:'before'|'after',runs:AgentRuntimeRun[]=[run],continuation=false){
  if(member.consumerKind===undefined||!member.groupInputs)return;
  const original=orderedBatchGroupMetadata(before,member),{adoption,task,promptTaskGroupScope}=orderedBatchGroupCurrentStructure(run,member.taskId,board,member.policySignature);
  const projection=canonical(adoption)!==canonical(original)&&continuation?agentInputBatchGroupPolicyProjection(run,before,member,board):undefined;
  if((!projection&&canonical(adoption)!==canonical(original))||canonical(task.groupInputs)!==canonical(member.groupInputs)||canonical(task.dependsOn)!==canonical(member.dependsOn))fail('集合文字组当前采用、完整声明或叶归属已变化');
  if(canonical(promptTaskGroupScope)!==canonical(member.promptTaskGroupScope))fail('集合prompt任务/节点正文/输出/参数或组顺序已变化');
  for(const n of promptTaskGroupScope?.nodes.filter(n=>n.type==='prompt')??[]){const owners=runs.filter(r=>r.applied&&r.boardId===run.boardId).flatMap(r=>r.tasks.filter(t=>t.nodeId===n.id).map(t=>({runId:r.id,task:t}))),expected=promptTaskGroupScope!.tasks.find(t=>t.nodeId===n.id);if(expected?owners.length!==1||owners[0].runId!==run.id||canonical(owners[0].task)!==canonical(expected):owners.length!==0)fail('集合prompt来源外属run或重复认领');}
  if(member.consumerKind==='videoGen'||member.policySignature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY))for(const id of member.groupInputs.bindings.flatMap(b=>b.contextNodeIds))if(runs.some(r=>r.applied&&r.boardId===run.boardId&&r.tasks.some(t=>t.nodeId===id)))fail(member.consumerKind==='videoGen'?'视频context文字不能认领其他run的任务输出':'静态图片KEEP context不能认领本run或其他run的任务输出');
  // prepared后的唯一投影只是本成员afterInputs；不改变任何组声明、数据或其他任务。
  const inputs=position==='after'?member.afterInputs:member.beforeInputs,projected={...run,tasks:run.tasks.map(t=>t.id===member.taskId?{...t,inputs:[...inputs]}:t)};
  assertAgentInputBindingCurrent(projected,member,inputs,position==='after'?member.afterEdges:member.beforeEdges,board,before.tasks.find(t=>t.id===member.taskId));
  return projection;
}
export function validateAgentInputBatchRecord(root:AgentInputRebindBatchRecord):void {
  const seen=new Set<string>();
  for(let record:AgentInputRebindBatchRecord|undefined=root;record;record=record.previous){
    if(record.schemaVersion!==2||seen.has(record.id)||seen.size>=8||!phases.has(record.phase)||record.ownerRunId!==root.ownerRunId||record.boardId!==root.boardId)fail('批量输入事务版本/历史/归属无效');
    seen.add(record.id);text(record.id);text(record.ownerRunId);text(record.boardId);text(record.reason,1200);
    if(!Array.isArray(record.members)||record.members.length<2||record.members.length>8||!Array.isArray(record.runIds)||new Set(record.runIds).size!==record.runIds.length||!record.runIds.includes(record.ownerRunId)||!Array.isArray(record.beforeRuns)||record.beforeRuns.length!==record.runIds.length||!Number.isFinite(record.preparedAt)||typeof record.boardBefore!=='string'||typeof record.boardAfter!=='string')fail('批量消费者集合或原快照无效');
    const mapped=record.members.some(m=>m.referenceScope?.kind==='comfy-mapped');if(mapped?record.mappedInputVersion!==1:record.mappedInputVersion!==undefined)fail('旧集合不能重解释新mapped格式，版本标记与成员不符');
    for(const member of record.members.filter(m=>m.policySignature.startsWith(AGENT_ORDERED_IMAGE_STATIC_GROUP_POLICY)))for(const id of member.groupInputs?.bindings.flatMap(b=>b.contextNodeIds)??[])if(record.beforeRuns.some(r=>r.tasks.some(t=>t.nodeId===id)))fail('静态图片KEEP原快照不能把任务输出伪装context');
    const identities=new Set<string>(),targets=new Set<string>();
    if(record.members.some(m=>m.promptTaskGroupScope)&&new TextEncoder().encode(canonical(record)).byteLength>2097152)fail('新prompt任务scope集合超过2MiB，未截断字段');
    for(const member of record.members){
      if(member.promptTaskGroupScope&&!member.groupInputs)fail('prompt任务scope缺少原组声明');
      if(member.consumerKind!==undefined&&!['imageGen','videoGen'].includes(member.consumerKind))fail('原生集合消费者类别或组范围无效');
      if(!record.runIds.includes(member.runId)||member.boardId!==record.boardId||identities.has(member.runId+':'+member.taskId)||targets.has(member.targetNodeId))fail('批量消费者重复或错归属');
      identities.add(member.runId+':'+member.taskId);targets.add(member.targetNodeId);
      const before=record.beforeRuns.find(r=>r.id===member.runId),task=before?.tasks.find(t=>t.id===member.taskId);
      if(!before||before.boardId!==record.boardId||!task||!['comfy','imageGen','videoGen'].includes(member.consumerKind??'comfy')||task.kind!==(member.consumerKind??'comfy')||task.nodeId!==member.targetNodeId||member.baseRevision!==before.revision||canonical(task.inputs)!==canonical(member.beforeInputs)||canonical(task.dependsOn)!==canonical(member.dependsOn)||member.affected.length!==1||member.affected[0]!==task.id)fail('批量消费者原run/task/input/闭包不符');
      if(member.consumerKind!==undefined&&(member.groupInputs||task.groupInputs))orderedBatchGroupMetadata(before,member);
      for(const s of [member.oldSource,member.newSource]){text(s.nodeId);text(s.semantic,512);text(s.src,8192);safeAsset(s.asset);}
      if(member.oldSource.nodeId===member.newSource.nodeId||!member.beforeInputs.includes(member.oldSource.nodeId)||member.beforeInputs.includes(member.newSource.nodeId)||canonical(member.afterInputs)!==canonical(member.beforeInputs.map(id=>id===member.oldSource.nodeId?member.newSource.nodeId:id)))fail('批量图片替换不是原单输入映射');
      uniqueEdges(member.beforeEdges);uniqueEdges(member.afterEdges);assertAgentInputBindingEdges(before,member,member.beforeInputs,member.beforeEdges,task);
      if(!member.beforeEdges.length||member.beforeEdges.some(e=>e.target!==member.targetNodeId)||member.beforeEdges.filter(e=>e.source===member.oldSource.nodeId).length!==1||canonical(member.afterEdges)!==canonical(member.beforeEdges.map(e=>e.source===member.oldSource.nodeId?{...e,source:member.newSource.nodeId}:e)))fail('批量输入边越出明确消费者');
      text(member.policySignature,512);text(member.targetSemantic,512);if(member.policySignature.startsWith(AGENT_ORDERED_IMAGE_NESTED_KEEP_POLICY)||member.referenceScope?.kind==='native-image-nested-static-keep')fail('二层静态KEEP仅支持原单项事务，不能导入或恢复为集合');validateAgentInputReferenceScope(member,s=>{text(s.nodeId);text(s.semantic,512);text(s.src,8192);safeAsset(s.asset);});
      if(member.referenceScope?.kind==='comfy-mapped'){
        const s=member.referenceScope,p=member.mappedPrevious;if(canonical(s.beforeTaskMap)!==canonical(task.data.imageSlotMap))fail('集合mapped原task map未冻结完整beforeRuns');
        if(p){
          if(Object.keys(p).sort().join()!==['id','baseRevision','policySignature','oldNodeId','newNodeId','scope'].sort().join()||!Number.isSafeInteger(p.baseRevision)||p.baseRevision<1||p.baseRevision+1>before.revision||!['comfy-default-pair','comfy-mapped'].includes(p.scope?.kind))fail('集合mapped前驱格式或版本无效');for(const id of [p.id,p.oldNodeId,p.newNodeId])text(id);text(p.policySignature,512);
          const old=p.scope.before.find(x=>x.nodeId===p.oldNodeId),next=p.scope.after.find(x=>x.nodeId===p.newNodeId);if(!old||!next)fail('集合mapped前驱缺原/新完整来源');validateAgentInputReferenceScope({referenceScope:p.scope,policySignature:p.policySignature,beforeInputs:p.scope.before.map(x=>x.nodeId),afterInputs:p.scope.after.map(x=>x.nodeId),oldSource:old,newSource:next},x=>{text(x.nodeId);text(x.semantic,512);text(x.src,8192);safeAsset(x.asset);});
          if(canonical(s.before)!==canonical(p.scope.after))fail('集合mapped前驱物理来源/SHA未完整衔接');
          if(p.scope.kind==='comfy-default-pair'?s.priorPolicySignature!==p.policySignature:s.priorPolicySignature!==undefined)fail('集合mapped旧policy关联无效');
          if(p.scope.kind==='comfy-mapped'){
            if(canonical(s.beforeMap)!==canonical(p.scope.afterMap)||canonical(s.beforeTaskMap)!==canonical(p.scope.afterTaskMap))fail('集合mapped前驱node/task原map未衔接');
            if(p.oldNodeId===member.newSource.nodeId&&p.newNodeId===member.oldSource.nodeId){if(canonical(s.afterMap)!==canonical(p.scope.beforeMap)||canonical(s.afterTaskMap)!==canonical(p.scope.beforeTaskMap))fail('集合mapped inverse没有精确恢复各原map形态');}
            else if(canonical(s.afterMap)!==canonical(s.afterTaskMap))fail('集合mapped正向发布须同步node/task map');
          }else if(canonical(s.afterMap)!==canonical(s.afterTaskMap))fail('集合mapped正向发布须同步node/task map');
        }else if(s.priorPolicySignature!==undefined||canonical(s.afterMap)!==canonical(s.afterTaskMap))fail('集合mapped缺原前驱或正向同步证明');
      }else if(member.mappedPrevious!==undefined)fail('旧集合成员不能夹带mapped前驱');
    }
    if(record.runIds.some(id=>record.beforeRuns.filter(r=>r.id===id).length!==1||!record.members.some(m=>m.runId===id))||record.beforeRuns.some(r=>'inputRebindBatch' in r&&r.inputRebindBatch!==undefined))fail('批量原run快照重复/递归/缺消费者');
    if(record.previous&&!['committed','abandoned'].includes(record.previous.phase))fail('批量父记录不是terminal');
  }
  if(new TextEncoder().encode(JSON.stringify(root)).byteLength>2*1024*1024)fail('批量事务/历史超过2MiB，保留旧状态');
}
export function agentCommittedBatchMembers(run:AgentRuntimeRun):Array<{member:AgentInputRebindBatchMember;record:AgentInputRebindBatchRecord}>{
  if(run.inputRebindBatch)validateAgentInputBatchRecord(run.inputRebindBatch);
  const rows:Array<{member:AgentInputRebindBatchMember;record:AgentInputRebindBatchRecord}>=[],seen=new Set<string>();
  for(let record=run.inputRebindBatch;record;record=record.previous){
    if(record.phase!=='committed'&&!(record.phase==='conflict'&&record.publishedAt!==undefined))continue;
    for(const member of record.members.filter(m=>m.runId===run.id))if(!seen.has(member.taskId)){
      seen.add(member.taskId);const single=agentCommittedInputBindings(run.inputRebind).find(i=>i.taskId===member.taskId);
      if(!single||single.baseRevision+1<member.baseRevision+1)rows.push({member,record});
    }
  }
  return rows;
}
/** 新参考范围继承此任务最近有效单项或集合；旧无scope不会被推测升级。 */
export function assertAgentInputReferenceContinuation(scope:AgentInputRebindRecord['referenceScope'],before:AgentRuntimeRun,taskId:string):void{
 if(!scope)return;const single=agentCommittedInputBindings(before.inputRebind).find(i=>i.taskId===taskId),batch=agentCommittedBatchMembers(before).find(row=>row.member.taskId===taskId);
 let previous:AgentInputRebindRecord['referenceScope'],transitionSources:AgentInputRebindSource[]|undefined,hasPrevious=false,version=0;
 if(batch){previous=batch.member.referenceScope;hasPrevious=true;version=batch.member.baseRevision+1;}
 else if(single){previous=single.referenceScope;if(single.comfyReferenceTransition)transitionSources=[single.oldSource,single.newSource];hasPrevious=true;version=single.baseRevision+1;}
 else{
  for(let i=before.inputRebind;i;i=i.previous)if(i.taskId===taskId&&i.phase==='abandoned'){previous=i.referenceScope?{...i.referenceScope,after:i.referenceScope.before}:undefined;hasPrevious=true;version=i.baseRevision;break;}
  if(!hasPrevious)for(let b=before.inputRebindBatch;b;b=b.previous){const m=b.members.find(m=>m.runId===before.id&&m.taskId===taskId);if(m&&b.phase==='abandoned'){previous=m.referenceScope?{...m.referenceScope,after:m.referenceScope.before}:undefined;hasPrevious=true;version=m.baseRevision;break;}}
 }
 if(version>before.revision)fail('参考前驱版本晚于原快照');if(hasPrevious&&(!previous&&!transitionSources||canonical(scope.before)!==canonical(previous?.after??transitionSources)))fail('多参考新意图必须衔接原有效来源SHA及图号，不重冻或自动升级旧合同');
}
/** 完整runs加载时按每个参与者自己的previous恢复历史视图，不递归复制旧账本。 */
export function validateAgentInputReferenceHistory(runs:AgentRuntimeRun[]):void{
 const byId=new Map(runs.map(r=>[r.id,r])),checked=new Set<string>();
 for(const owner of runs)for(let record=owner.inputRebindBatch;record;record=record.previous){
  if(checked.has(record.id)||!record.members.some(m=>m.referenceScope))continue;checked.add(record.id);
  for(const member of record.members.filter(m=>m.referenceScope)){
   const peer=byId.get(member.runId);let local=peer?.inputRebindBatch;while(local&&local.id!==record.id)local=local.previous;
   const before=record.beforeRuns.find(r=>r.id===member.runId);
   if(!peer||!local||!before||canonical(agentInputBatchCore(local))!==canonical(agentInputBatchCore(record)))fail('有序集合缺参与者原历史副本或core不一致');
   // 必须保留当时实际的单项head；仅检查“可找到此ID”会允许删掉或截断旧来源证明。
   let original=peer.inputRebind;while(original&&(original.preparedAt>record.preparedAt||original.baseRevision+(['committed','conflict'].includes(original.phase)?1:0)>before.revision))original=original.previous;
   if(!!original!==!!before.inputRebind||original&&before.inputRebind&&(canonical({...original,phase:undefined})!==canonical({...before.inputRebind,phase:undefined})||original.phase!==before.inputRebind.phase&&!(before.inputRebind.phase==='committed'&&original.phase==='conflict')))fail('集合原单项前驱历史快照未完整保留参与者原链');
   for(let p=local.previous;p;p=p.previous)for(const m of p.members.filter(m=>m.runId===member.runId)){const end=m.baseRevision+(p.phase==='committed'||p.phase==='conflict'&&p.publishedAt!==undefined?1:0);if(end>before.revision)fail('参与者原集合前驱版本超前');}
   assertAgentInputReferenceContinuation(member.referenceScope,{...before,inputRebindBatch:local.previous},member.taskId);
   if(member.referenceScope?.kind==='comfy-mapped'&&canonical(member.mappedPrevious)!==canonical(agentComfyMappedPrior({...before,inputRebindBatch:local.previous},member.taskId)))fail('集合mapped前驱不是该task当时最新有效single/batch原凭证');
  }
 }
}
function batchProtectedRun(run:AgentRuntimeRun){const {inputRebindBatch:_batch,status:_status,authorization:_authorization,updatedAt:_updatedAt,activeSince:_activeSince,...rest}=run;return {...rest,elapsedMs:run.elapsedMs??0,tasks:run.tasks.map(t=>({...t,status:t.status==='ready'?'pending':t.status}))};}
function batchBoardSignature(board:Board){return canonical({nodes:board.nodes.map(n=>[n.id,semanticSignature(n,board.edges)]),edges:edgeSignature(board.edges)});}
function batchMappedCurrent(member:AgentInputRebindBatchMember,task:AgentRuntimeTask,node:AppNode,board:Board,position:'before'|'after',published:boolean,policy:AgentInputRebindPolicy){
 const s=member.referenceScope;if(s?.kind!=='comfy-mapped')return;
 if(!isAgentComfyMappedInputPolicy(policy)||policy.signature!==member.policySignature||policy.variantId!==s.variantId||canonical(policy.imageParamKeys)!==canonical(s.imageParamKeys)||canonical(policy.mapped.sourceOrder)!==canonical(s[position].map(p=>p.nodeId))||canonical(policy.mapped.assignments)!==canonical(position==='before'?s.beforeAssignments:s.afterAssignments)||canonical(node.data.imageSlotMap)!==canonical(position==='before'?s.beforeMap:s.afterMap)||canonical(task.data.imageSlotMap)!==canonical(published?s.afterTaskMap:s.beforeTaskMap))fail('集合Comfy入口实际消费或完整node/task map已变化');
 if(!published&&canonical(board.nodes.filter(n=>n.selected).map(n=>n.id).sort())!==canonical(s.selectedNodeIds))fail('集合Comfy完整选区已变化');
 for(const p of s.positions){const n=board.nodes.find(n=>n.id===p.nodeId);if(!n||canonical(n.position)!==canonical(p.position))fail('集合Comfy原/新/KEEP完整位置已变化');}
}
function batchMappedLegacyProjection(member:AgentInputRebindBatchMember,before:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode,board:Board,targetPolicy:AgentInputRebindPorts['targetPolicy']):AppNode{
 const old=before.tasks.find(t=>t.id===task.id);if(member.referenceScope?.kind!=='comfy-default-pair'||!old||canonical(task.data)!==canonical(old.data)||!isAgentComfyMappedInputPolicy(targetPolicy(task,node)))fail('集合mapped转换缺原旧双图task或新resolver证明');
 const projected={...node,data:agentComfyMapData(node.data as Record<string,unknown>,old.data.imageSlotMap as Record<string,string>|undefined)} as AppNode;
 if(semanticSignature(projected,member.beforeEdges)!==member.targetSemantic||Object.entries(task.data).some(([k,v])=>k!=='imageSlotMap'&&canonical(v)!==canonical(node.data[k]))||agentInputPolicySignature(task,projected,targetPolicy(task,projected,{board,comfyLegacy:'default-pair'}))!==member.policySignature)fail('集合mapped转换改变了原旧配置/语义/策略，不只node map');
 return projected;
}
function batchPublishedRun(before:Omit<AgentRuntimeRun,'inputRebindBatch'>,record:AgentInputRebindBatchRecord):AgentRuntimeRun{
  const members=record.members.filter(m=>m.runId===before.id),sources=Object.fromEntries(members.map(m=>[m.newSource.nodeId,m.newSource.semantic]));
  return {...before,status:'ready',revision:before.revision+1,authorization:undefined,contextSignatures:{...before.contextSignatures,...sources},tasks:before.tasks.map(t=>{const member=members.find(m=>m.taskId===t.id);return member?{...t,...(member.referenceScope?.kind==='comfy-mapped'?{data:agentComfyMapData(t.data,member.referenceScope.afterTaskMap)}:{}),inputs:[...member.afterInputs],status:'pending',contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t;})};
}
export type AgentInputBatchPorts={
  getRun:(id:string)=>AgentRuntimeRun;getRuns:()=>AgentRuntimeRun[];getBoard:()=>Board;
  acquire:(runIds:string[],boardId:string)=>()=>void;assertIdle:(runIds:string[],boardId:string)=>void;
  readImageAsset:AgentInputRebindPorts['readImageAsset'];targetPolicy:AgentInputRebindPorts['targetPolicy'];imageSourceOrder?:AgentInputRebindPorts['imageSourceOrder'];
  verifyCommitted:(id:string,signal:AbortSignal,proposalTaskIds?:readonly string[])=>Promise<void>;
  changeRuns:(update:(runs:AgentRuntimeRun[])=>AgentRuntimeRun[])=>Promise<void>;
  replaceEdges:(boardId:string,changes:Array<{targetId:string;consumerKind?:'imageGen'|'videoGen';expected:AgentInputRebindEdge[];replacement:AgentInputRebindEdge[];mappedScope?:import('../types').AgentComfyMappedInputScope}>)=>void;
  flushBoards:()=>Promise<void>;verifyGroups?:(runId:string,signal:AbortSignal,preparedInputs?:Record<string,string[]>)=>Promise<void>;prepareAffected?:(runId:string,taskIds:string[])=>Promise<void>;
};
/** 多文件仅可恢复事务：prepared全run先落盘→一个同步board CAS→board落盘→全run一次发布，不声称文件物理原子。 */
export function createAgentInputBatchRebinder(ports:AgentInputBatchPorts){
  const active=new Set<string>();
  const find=(id:string)=>{const r=ports.getRun(id),record=r.inputRebindBatch;if(!record)fail('没有原批量输入事务');validateAgentInputBatchRecord(record);return structuredClone(record);};
  const source=async(nodeId:string,member?:AgentInputRebindBatchMember)=>{const b=ports.getBoard(),keep=member?retainedGroupReference(ports.getRun(member.runId),b,nodeId,member):undefined,node=staticImage(b,nodeId,keep?.parent),semantic=semanticSignature(node,b.edges),src=String(node.data.src),asset=safeAsset(await ports.readImageAsset(nodeId)),board=ports.getBoard(),after=member?retainedGroupReference(ports.getRun(member.runId),board,nodeId,member):undefined,live=staticImage(board,nodeId,after?.parent);if(live.data.src!==src||semanticSignature(live,board.edges)!==semantic||canonical(keep)!==canonical(after)||keep&&canonical(asset)!==canonical(keep.asset))fail('批量来源或原组文件SHA读取期间已变化');return{nodeId,semantic,src,asset};};
  function current(record:AgentInputRebindBatchRecord,position:'before'|'after',signal:AbortSignal,published=false){
    signal.throwIfAborted();ports.assertIdle(record.runIds,record.boardId);
    if(batchBoardSignature(ports.getBoard())!==(position==='before'?record.boardBefore:record.boardAfter))fail('批量画布/连线/节点已变化，拒绝部分写入');
    for(const id of record.runIds){const run=ports.getRun(id),live=run.inputRebindBatch,before=record.beforeRuns.find(r=>r.id===id)!;
      if(!live||canonical(agentInputBatchCore(live))!==canonical(agentInputBatchCore(record))||live.ownerRunId!==id)fail('批量持久事务集合/阶段不一致');
      const expected=published?batchPublishedRun(before,record):before;
      if(canonical(batchProtectedRun(run))!==canonical(batchProtectedRun(expected)))fail('批量原run/任务/旧attempt/raw/预算已变化');
      for(const member of record.members.filter(m=>m.runId===id)){
        assertAgentInputDownstreamProjection(run,ports.getBoard(),member.taskId,member.afterInputs,member.afterEdges);
        const task=run.tasks.find(t=>t.id===member.taskId)!,node=ports.getBoard().nodes.find(n=>n.id===member.targetNodeId)!;
        const semanticNode=member.referenceScope?.kind==='comfy-mapped'?{...node,data:agentComfyMapData(node.data as Record<string,unknown>,member.referenceScope.beforeMap)} as AppNode:node;
        if(!task||!node||task.kind!==(member.consumerKind??'comfy')||node.type!==task.kind||node.parentId||node.data.ignored||node.data.status==='running'||semanticSignature(semanticNode,member.beforeEdges)!==member.targetSemantic||agentInputPolicySignature(task,node,ports.targetPolicy(task,node))!==member.policySignature)fail('批量消费者配置/模板已变化');assertOrderedBatchGroupCurrent(member,before,run,ports.getBoard(),position,ports.getRuns());referenceOrder(member,task,node,position,published);
      }
    }
  }
  function referenceOrder(member:AgentInputRebindBatchMember,task:AgentRuntimeTask,node:AppNode,position?:'before'|'after',published=false,legacy=false){
    if(!member.referenceScope)return;if(!ports.imageSourceOrder)fail('缺原runner有序参考入口');
    if(member.referenceScope.kind==='comfy-mapped'){const side=position??(edgeSignature(incoming(ports.getBoard(),node.id))===edgeSignature(member.beforeEdges)?'before':'after');batchMappedCurrent(member,task,node,ports.getBoard(),side,published,ports.targetPolicy(task,node));assertAgentInputReferenceOrder(member,side,ports.imageSourceOrder(task,node,side==='before'?member.beforeEdges:member.afterEdges));return;}
    if(member.referenceScope.kind==='comfy-default-pair'){const p=ports.targetPolicy(task,node,legacy?{board:ports.getBoard(),comfyLegacy:'default-pair'}:undefined);if(task.kind!=='comfy'||member.consumerKind!==undefined||!isAgentComfyOrderedInputPolicy(p)||(p.variantId||'default')!==member.referenceScope.variantId||canonical(p.imageParamKeys)!==canonical(member.referenceScope.imageParamKeys))fail('集合Comfy双图入口、模板分支或职责已变化');for(const frozen of member.referenceScope.positions){const live=ports.getBoard().nodes.find(n=>n.id===frozen.nodeId);if(!live||canonical(live.position)!==canonical(frozen.position))fail('集合Comfy原/新/KEEP位置已变化，不交换入口职责');}}
    if(member.referenceScope.kind==='native-video-first-last')for(const p of member.referenceScope.positions){const current=ports.getBoard().nodes.find(n=>n.id===p.nodeId);if(!current||canonical(current.position)!==canonical(p.position))fail('集合首尾帧原/新/KEEP来源位置已变化，不移动来源或交换职责');}
    for(const p of position?[position]:['before','after'] as const){const actual=ports.imageSourceOrder(task,node,p==='before'?member.beforeEdges:member.afterEdges);if(member.referenceScope.kind==='native-video-first-last'&&canonical(actual)!==canonical(member.referenceScope[p].map(s=>s.nodeId)))fail('集合首尾帧来源物理位置会倒置原职责或真实顺序已变化');assertAgentInputReferenceOrder(member,p,actual);}
  }
  async function proof(record:AgentInputRebindBatchRecord,position:'before'|'after',signal:AbortSignal,published=false){
    current(record,position,signal,published);for(const id of record.runIds){await ports.verifyGroups?.(id,signal,position==='after'?Object.fromEntries(record.members.filter(m=>m.runId===id).map(m=>[m.taskId,m.afterInputs])):undefined);current(record,position,signal,published);}const sources=new Map<string,AgentInputRebindSource>();for(const m of record.members)for(const expected of agentInputReferenceSources(m)){const prior=sources.get(expected.nodeId);if(prior&&canonical(prior)!==canonical(expected))fail('同节点批量来源证明不一致');sources.set(expected.nodeId,expected);}
    for(const m of record.members)for(const expected of agentInputReferenceSources(m)){const actual=await source(expected.nodeId,m);current(record,position,signal,published);if(canonical(actual)!==canonical(expected))fail('批量来源实际SHA/归属已变化');}
  }
  async function phase(record:AgentInputRebindBatchRecord,next:AgentInputRebindBatchRecord['phase'],position:'before'|'after',signal:AbortSignal){
    current(record,position,signal);const nextRecord={...record,phase:next};
    await ports.changeRuns(runs=>{current(record,position,signal);return runs.map(run=>record.runIds.includes(run.id)?{...run,status:'paused',authorization:undefined,inputRebindBatch:{...nextRecord,ownerRunId:run.id,previous:run.inputRebindBatch?.previous}}:run);});
    record.phase=next;current(record,position,signal);
  }
  async function finish(record:AgentInputRebindBatchRecord,signal:AbortSignal){
    await proof(record,'after',signal);await ports.flushBoards();current(record,'after',signal);await phase(record,'board_saved','after',signal);
    for(const id of record.runIds){await ports.prepareAffected?.(id,record.members.filter(m=>m.runId===id).flatMap(m=>m.affected));current(record,'after',signal);}
    await proof(record,'after',signal);
    const published={...record,phase:'committed' as const,publishedAt:Date.now(),finishedAt:Date.now()};
    await ports.changeRuns(runs=>{current(record,'after',signal);return runs.map(run=>{if(!record.runIds.includes(run.id))return run;const before=record.beforeRuns.find(r=>r.id===run.id)!;return{...batchPublishedRun(before,published),inputRebindBatch:{...published,ownerRunId:run.id,previous:run.inputRebindBatch?.previous}};});});
    try{await proof(published,'after',signal,true);return find(record.ownerRunId);}
    catch(error){if(!signal.aborted)await ports.changeRuns(runs=>runs.map(run=>run.inputRebindBatch?.id===record.id?{...run,status:'needs_review',authorization:undefined,inputRebindBatch:{...run.inputRebindBatch,phase:'conflict'}}:run));throw error;}
  }
  async function locked<T>(runIds:string[],boardId:string,work:()=>Promise<T>){if(active.has(boardId))fail('批量输入事务正在执行');active.add(boardId);let release:(()=>void)|undefined;try{release=ports.acquire(runIds,boardId);return await work();}finally{release?.();active.delete(boardId);}}
  async function verifyCommitted(id:string,signal:AbortSignal,proposalTaskIds?:readonly string[]){const run=ports.getRun(id);assertAgentInputRebindReady(run);await ports.verifyGroups?.(id,signal);for(const {member,record}of agentCommittedBatchMembers(run)){
    const check=()=>{signal.throwIfAborted();const live=ports.getRun(id),task=live.tasks.find(t=>t.id===member.taskId),board=ports.getBoard(),node=board.nodes.find(n=>n.id===member.targetNodeId);if(live.boardId!==record.boardId||board.activeId!==record.boardId||!task||!node||task.kind!==(member.consumerKind??'comfy')||node.type!==task.kind||canonical(task.inputs)!==canonical(member.afterInputs))fail('批量已提交输入/模板/归属已变');const policyNode=proposalTaskIds?.includes(member.taskId)&&member.referenceScope?.kind==='comfy-default-pair'&&isAgentComfyMappedInputPolicy(ports.targetPolicy(task,node))?batchMappedLegacyProjection(member,record.beforeRuns.find(r=>r.id===live.id)!,task,node,board,ports.targetPolicy):node,currentPolicy=agentInputPolicySignature(task,policyNode,ports.targetPolicy(task,policyNode,policyNode!==node?{board,comfyLegacy:'default-pair'}:undefined)),projection=assertOrderedBatchGroupCurrent(member,record.beforeRuns.find(r=>r.id===live.id)!,live,board,'after',ports.getRuns(),true);if(currentPolicy!==member.policySignature&&(!projection||agentInputPolicySignature(task,node,ports.targetPolicy(task,node,{board,run:projection}))!==member.policySignature))fail('批量已提交输入/模板/归属已变');if(member.consumerKind)assertAgentInputDownstreamCurrent(live,board,member.taskId,undefined,member.consumerKind);assertAgentInputBindingCurrent(live,member,member.afterInputs,member.afterEdges,board,agentInputBatchOriginalTask(live,member,record));referenceOrder(member,task,policyNode,'after',true,policyNode!==node);};
    check();for(const expected of agentInputReferenceSources(member)){const actual=await source(expected.nodeId,member);check();if(canonical(actual)!==canonical(expected))fail('批量已采用来源实际SHA/归属已变');}
  }}
  async function verifyCommittedCollection(record:AgentInputRebindBatchRecord,signal:AbortSignal){
    const versions=record.runIds.map(id=>{const local=find(id);let original:AgentInputRebindBatchRecord|undefined=local;while(original&&original.id!==record.id)original=original.previous;
      if(local.ownerRunId!==id||local.boardId!==record.boardId||!original||canonical(agentInputBatchCore(original))!==canonical(agentInputBatchCore(record)))fail('原集合成员记录/归属已变化');
      return{id,frozen:canonical(local)};});
    for(const {id}of versions)await verifyCommitted(id,signal);
    signal.throwIfAborted();for(const {id,frozen}of versions)if(canonical(find(id))!==frozen)fail('核对期间原集合成员记录版本已变化');
  }
  return{
    async rebind(plans:import('./incrementalPlan').AgentConsumerReplacementPlan,signal:AbortSignal,beforePrepare:(members:AgentInputRebindBatchMember[])=>Promise<void>){
      if(plans.schemaVersion!==2||plans.status!=='ready'||plans.children.length<2||plans.children.length>8)fail('只有明确ready的消费者集合可提交');
      if(plans.children.some(p=>p.route?.kind==='runtime-input-rebind'&&p.route.referenceMode==='comfy-mapped')?plans.mappedInputVersion!==1:plans.mappedInputVersion!==undefined)fail('集合mapped预览版本与真实子范围不符');
      const runIds=[...new Set(plans.children.map(p=>p.frozen.runId))].sort(),boardId=plans.boardId;
      return locked(runIds,boardId,async()=>{
        signal.throwIfAborted();ports.assertIdle(runIds,boardId);for(const id of runIds){assertAgentInputRebindReady(ports.getRun(id));await ports.verifyCommitted(id,signal,plans.children.filter(p=>p.frozen.runId===id).map(p=>p.route!.taskId));}
        const beforeBatches=new Map(runIds.map(id=>[id,structuredClone(ports.getRun(id).inputRebindBatch)]));
        const beforeRuns=runIds.map(id=>{const {inputRebindBatch:_batch,...before}=structuredClone(ports.getRun(id));return before;}),beforeBoard=ports.getBoard(),boardBefore=batchBoardSignature(beforeBoard),beforeState=canonical(beforeRuns.map(batchProtectedRun));
        const guard=()=>{signal.throwIfAborted();ports.assertIdle(runIds,boardId);if(batchBoardSignature(ports.getBoard())!==boardBefore||canonical(runIds.map(id=>batchProtectedRun(ports.getRun(id))))!==beforeState||runIds.some(id=>canonical(ports.getRun(id).inputRebindBatch)!==canonical(beforeBatches.get(id))))fail('批量准备期间原状态或各参与者历史变化');for(const m of members){assertAgentInputDownstreamProjection(ports.getRun(m.runId),ports.getBoard(),m.taskId,m.afterInputs,m.afterEdges);const task=ports.getRun(m.runId).tasks.find(t=>t.id===m.taskId)!,node=ports.getBoard().nodes.find(n=>n.id===m.targetNodeId)!;if(m.consumerKind!==undefined&&m.groupInputs){assertOrderedBatchGroupCurrent(m,beforeRuns.find(r=>r.id===m.runId)!,ports.getRun(m.runId),ports.getBoard(),'before',ports.getRuns());if(agentInputPolicySignature(task,node,ports.targetPolicy(task,node))!==m.policySignature)fail('集合文字组预览后策略/成员位置已变化');}referenceOrder(m,task,node);}};
        const members:AgentInputRebindBatchMember[]=[],sourceCache=new Map<string,AgentInputRebindSource>();
        for(const child of plans.children){guard();if(child.status!=='ready'||child.route?.kind!=='runtime-input-rebind'||child.frozen.boardId!==boardId)fail('批量子计划归属或路线不符');const route=child.route,run=ports.getRun(child.frozen.runId),task=run.tasks.find(t=>t.id===route.taskId),node=task&&beforeBoard.nodes.find(n=>n.id===task.nodeId);
          if(!task||!node||task.kind!==(route.consumerKind??'comfy')||node.type!==task.kind||route.downstreamScope||route.consumerKind!==undefined&&task.groupInputs&&!(route.consumerKind==='imageGen'&&route.referenceMode==='ordered'||route.consumerKind==='videoGen'&&route.referenceMode===undefined&&route.policySignature.startsWith(AGENT_VIDEO_CONTEXT_GROUP_POLICY))||task.contentReviewPending||task.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))||node.parentId||beforeBoard.edges.some(e=>e.source===node.id)||affectedAgentTasks(run.tasks,task.id).length!==1)fail('批量只接受原空闲独立叶消费者');
          const policy=ports.targetPolicy(task,node);if(agentInputPolicySignature(task,node,policy)!==route.policySignature)fail('批量模板策略或手填图片覆盖来源');
          const comfyPair=isAgentComfyOrderedInputPolicy(policy),comfyOrder=comfyPair?ports.imageSourceOrder?.(task,node,incoming(beforeBoard,node.id)):undefined;
          if((route.referenceMode==='comfy-default-pair')!==comfyPair||comfyPair&&(!comfyOrder||comfyOrder.length!==2||new Set(comfyOrder).size!==2||route.consumerKind!==undefined||canonical(route.referenceOrder)!==canonical(comfyOrder)||canonical(route.comfyBinding)!==canonical({variantId:policy.variantId||'default',imageParamKeys:policy.imageParamKeys})))fail('集合Comfy双图须核定原两入口、原runner顺序及完整预览职责');
          const comfyPositions=comfyOrder?[...new Set([...comfyOrder,route.newNodeId])].map(nodeId=>({nodeId,position:structuredClone(staticImage(beforeBoard,nodeId).position)})):undefined;
          const framePositions=policy.kind==='videoGen'&&policy.referenceSource==='first-last-frame'?[...new Set([...policy.referenceOrder,route.newNodeId])].map(nodeId=>({nodeId,position:structuredClone(staticImage(beforeBoard,nodeId).position)})):undefined;
          if(framePositions&&(route.consumerKind!=='videoGen'||route.referenceMode!=='first-last-frame'||task.groupInputs||policy.kind!=='videoGen'||policy.referenceSource!=='first-last-frame'||canonical(route.referenceOrder)!==canonical(policy.referenceOrder)))fail('集合首尾帧须匹配原flat双帧策略、消费者及完整预览顺序');
          for(const id of [route.oldNodeId,route.newNodeId])if(!sourceCache.has(id)){sourceCache.set(id,await source(id));guard();}
          const beforeEdges=structuredClone(incoming(beforeBoard,node.id)),member:AgentInputRebindBatchMember={runId:run.id,boardId,taskId:task.id,targetNodeId:node.id,...(route.consumerKind?{consumerKind:route.consumerKind}:{}),baseRevision:run.revision,policySignature:agentInputPolicySignature(task,node,policy),targetSemantic:semanticSignature(node,beforeEdges),beforeInputs:[...task.inputs],afterInputs:task.inputs.map(id=>id===route.oldNodeId?route.newNodeId:id),dependsOn:[...task.dependsOn],...agentInputGroupReceipt(run,task),affected:affectedAgentTasks(run.tasks,task.id),beforeEdges,afterEdges:beforeEdges.map(e=>e.source===route.oldNodeId?{...e,source:route.newNodeId}:e),oldSource:sourceCache.get(route.oldNodeId)!,newSource:sourceCache.get(route.newNodeId)!,reason:plans.reason};
          if(policy.kind==='imageGen'&&policy.referenceSource==='upstream-ordered'){if(!ports.imageSourceOrder)fail('缺原runner有序参考入口');for(const id of policy.referenceOrder){const actual=await source(id,member);guard();const prior=sourceCache.get(id);if(prior&&canonical(prior)!==canonical(actual))fail('同节点批量KEEP来源证明不一致');sourceCache.set(id,actual);}}
          if(policy.kind==='imageGen'&&policy.referenceSource==='upstream-ordered'){member.referenceScope=buildAgentInputReferenceScope(policy.referenceOrder.map(id=>sourceCache.get(id)!),member.oldSource,member.newSource);referenceOrder(member,task,node);if(route.referenceMode!=='ordered'||canonical(route.referenceOrder)!==canonical(policy.referenceOrder))fail('集合有序参考与原预览图号不一致');}
          if(comfyPair&&comfyOrder&&comfyPositions){
            for(const id of comfyOrder){const actual=await source(id,member);guard();const prior=sourceCache.get(id);if(prior&&canonical(prior)!==canonical(actual))fail('同节点集合Comfy KEEP来源证明不一致');sourceCache.set(id,actual);}
            member.referenceScope=buildAgentComfyPairReferenceScope(comfyOrder.map(id=>sourceCache.get(id)!),member.oldSource,member.newSource,comfyPositions,policy.variantId||'default',policy.imageParamKeys);referenceOrder(member,task,node);
          }
          if(isAgentComfyMappedInputPolicy(policy)){
            if(route.referenceMode!=='comfy-mapped'||!ports.imageSourceOrder||route.consumerKind!==undefined||task.groupInputs)fail('集合mapped须有明确新route及原独立消费者');
            const ids=ports.imageSourceOrder(task,node,beforeEdges),afterIds=ports.imageSourceOrder(task,node,member.afterEdges);
            if(canonical(ids)!==canonical(policy.mapped.sourceOrder))fail('集合mapped物理来源顺序变化');
            for(const id of ids){const actual=await source(id,member);guard();const prior=sourceCache.get(id);if(prior&&canonical(prior)!==canonical(actual))fail('集合mapped KEEP完整来源不一致');sourceCache.set(id,actual);}
            const previous=agentComfyMappedPrior(run,task.id),restore=previous?.scope.kind==='comfy-mapped'&&previous.newNodeId===route.oldNodeId&&previous.oldNodeId===route.newNodeId?previous.scope:undefined,positions=[...new Set([...ids,route.newNodeId])].map(nodeId=>({nodeId,position:structuredClone(staticImage(beforeBoard,nodeId).position)}));
            member.referenceScope=buildAgentComfyMappedReferenceScope(ids.map(id=>sourceCache.get(id)!),afterIds,member.oldSource,member.newSource,positions,policy.variantId,policy.imageParamKeys,policy.mapped.map,task.data.imageSlotMap as Record<string,string>|undefined,beforeBoard.nodes.filter(n=>n.selected).map(n=>n.id).sort(),restore);
            if(previous){member.mappedPrevious=structuredClone(previous);if(previous.scope.kind==='comfy-default-pair')member.referenceScope.priorPolicySignature=previous.policySignature;}
            referenceOrder(member,task,node,'before');
          }
          if(framePositions&&policy.kind==='videoGen'&&policy.referenceSource==='first-last-frame'){
            if(!ports.imageSourceOrder||canonical(ports.imageSourceOrder(task,node,beforeEdges))!==canonical(policy.referenceOrder))fail('集合首尾帧策略与原runner真实顺序不符');
            for(const id of policy.referenceOrder){const actual=await source(id,member);guard();const prior=sourceCache.get(id);if(prior&&canonical(prior)!==canonical(actual))fail('同节点集合首尾帧KEEP来源证明不一致');sourceCache.set(id,actual);}
            member.referenceScope=buildAgentVideoFrameReferenceScope(policy.referenceOrder.map(id=>sourceCache.get(id)!),member.oldSource,member.newSource,framePositions);referenceOrder(member,task,node);
          }
          if(member.consumerKind==='imageGen'&&member.groupInputs){const scope=agentInputBatchPromptTaskScope(run,task,beforeBoard,member.policySignature,orderedBatchGroupAdoption(run,task.id).id);if(scope)member.promptTaskGroupScope=scope;}
          if(member.consumerKind!==undefined&&member.groupInputs)assertOrderedBatchGroupCurrent(member,beforeRuns.find(r=>r.id===run.id)!,run,beforeBoard,'before',ports.getRuns());assertAgentInputReferenceContinuation(member.referenceScope,{...beforeRuns.find(r=>r.id===run.id)!,inputRebindBatch:beforeBatches.get(run.id)},task.id);members.push(member);
        }
        await beforePrepare(structuredClone(members));guard();for(const m of members)for(const expected of agentInputReferenceSources(m)){const actual=await source(expected.nodeId,m);guard();if(canonical(actual)!==canonical(expected))fail('批量准备参考实际SHA/来源已变化');}
        const replacements=new Map(members.flatMap(m=>m.afterEdges.map(e=>[e.id,e.source] as const))),afterEdges=beforeBoard.edges.map(e=>replacements.has(e.id)?{...e,source:replacements.get(e.id)!}:e);
        const record:AgentInputRebindBatchRecord={schemaVersion:2,...(members.some(m=>m.referenceScope?.kind==='comfy-mapped')?{mappedInputVersion:1 as const}:{}),id:crypto.randomUUID(),ownerRunId:runIds[0],boardId,runIds,phase:'prepared',reason:plans.reason,preparedAt:Date.now(),members,beforeRuns,boardBefore,boardAfter:batchBoardSignature({...beforeBoard,edges:afterEdges,nodes:beforeBoard.nodes.map(n=>{const m=members.find(m=>m.targetNodeId===n.id);return m?.referenceScope?.kind==='comfy-mapped'?{...n,data:agentComfyMapData(n.data as Record<string,unknown>,m.referenceScope.afterMap)} as AppNode:n})})};
        for(const id of runIds){const local={...record,ownerRunId:id,previous:ports.getRun(id).inputRebindBatch};validateAgentInputBatchRecord(local);}
        await ports.changeRuns(runs=>{guard();return runs.map(run=>runIds.includes(run.id)?{...run,status:'paused',authorization:undefined,inputRebindBatch:{...record,ownerRunId:run.id,previous:run.inputRebindBatch}}:run);});
        await proof(record,'before',signal);signal.throwIfAborted();ports.replaceEdges(boardId,members.map(m=>({targetId:m.targetNodeId,...(m.consumerKind?{consumerKind:m.consumerKind}:{}),expected:m.beforeEdges,replacement:m.afterEdges,...(m.referenceScope?.kind==='comfy-mapped'?{mappedScope:structuredClone(m.referenceScope)}:{})})));
        await phase(record,'edges_applied','after',signal);return finish(record,signal);
      });
    },
    async inspect(id:string):Promise<{record:AgentInputRebindBatchRecord;position:'before'|'after'|'conflict'|'committed'|'abandoned';reason?:string}>{
      const record=find(id);if(record.phase==='committed'){try{await verifyCommittedCollection(record,new AbortController().signal);return{record,position:'committed'};}catch(error){return{record,position:'conflict',reason:String(error).replace(/^Error:\s*/,'').slice(0,240)};}}
      const signature=batchBoardSignature(ports.getBoard()),position=signature===record.boardBefore?'before':signature===record.boardAfter?'after':'conflict';return{record,position:record.phase==='abandoned'?'abandoned':position};
    },
    async recover(id:string,action:'finish'|'abandon',signal:AbortSignal){const record=find(id);return locked(record.runIds,record.boardId,async()=>{
      if(record.phase==='committed'){await verifyCommittedCollection(record,signal);return record;}if(record.phase==='abandoned')return record;if(record.phase==='conflict')fail('批量事务已隔离，须核对原完整集合');
      const signature=batchBoardSignature(ports.getBoard()),position=signature===record.boardBefore?'before':signature===record.boardAfter?'after':null;if(!position)fail('批量连线出现混合/外部变更，不自动修复或提交部分结果');
      await proof(record,position,signal);
      if(action==='abandon'){if(position!=='before')fail('批量应用后不能自动回滚用户画布');await phase(record,'abandoned','before',signal);return find(id);}
      if(action!=='finish')fail('未知批量恢复动作');signal.throwIfAborted();if(position==='before')ports.replaceEdges(record.boardId,record.members.map(m=>({targetId:m.targetNodeId,...(m.consumerKind?{consumerKind:m.consumerKind}:{}),expected:m.beforeEdges,replacement:m.afterEdges,...(m.referenceScope?.kind==='comfy-mapped'?{mappedScope:structuredClone(m.referenceScope)}:{})})));if(record.phase==='prepared')await phase(record,'edges_applied','after',signal);return finish(record,signal);
    });},
    verifyCommitted,
    verifyForRebind:(id:string,signal:AbortSignal,proposalTaskIds:readonly string[])=>{if(!proposalTaskIds.length||proposalTaskIds.length>8||new Set(proposalTaskIds).size!==proposalTaskIds.length||proposalTaskIds.some(key=>!ports.getRun(id).tasks.some(t=>t.id===key)))fail('集合原目标重复/越界');return verifyCommitted(id,signal,[...proposalTaskIds]);}
  };
}




