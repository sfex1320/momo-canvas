import {agentManualVideoChecks,agentManualVideoRequest,assertAgentManualVideoCurrent,isAgentInitialManualVideoCandidate,isAgentInitialManualMediaCandidate,isAgentManualSingleImageNode,isAgentManualSingleVideoNode} from './manualVideoCompletion';
import type {AgentRuntimeRun,AgentRuntimeTask,AppNode,AgentAssetReplacementMedia,AgentAssetReplacementRecord,AgentAssetReplacementSlot,AgentQualityCheck,AgentManualMediaContext} from '../types';
import type {AgentOutputIsolationTarget} from './outputIsolation';
import {compactAgentOutputShape,compactAgentOutputShapeSync,materializeAgentOutputShape,agentOutputSourceProof,validateAgentOutputSourceIdentity,type AgentFreshOutputSource} from './outputSourceIdentity';
import {isAutoImageSize} from '../imageAutoSize';
import {validateAgentCurrentOutputRecord,validateAgentManualMediaRecord} from './outputConsumers';
import {affectedAgentTasks} from './plan';
import {hasPendingAgentStaticText} from './staticTextAdoption';
import {hasPendingAgentGroupInput} from './groupInputs';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';
import {validateAgentSharedOutputRecord,hasPendingAgentOutputConsumer} from './outputConsumerReceipts';

type Run=AgentRuntimeRun&{assetReplacement?:AgentAssetReplacementRecord};
type Board={activeId:string;nodes:AppNode[];edges:Array<{id:string;source:string;target:string;sourceHandle?:string|null;targetHandle?:string|null}>};
/** 宿主端口：真实文件SHA/尺寸/时长由宿主重读；本模块只协调持久记录与原事务，不读store/文件、不执行生成。 */
export type AgentAssetReplacementPorts={
  getRun:(id:string)=>Run;getBoard:()=>Board;manualContext?:(run:Run,task:AgentRuntimeTask,committed?:boolean,scope?:import('../types').AgentOutputConsumerScope)=>AgentManualMediaContext;groupScope?:(run:Run,task:AgentRuntimeTask)=>string;
  /** 根必须共用runtime私有run/board锁，且检查手动/排队/其他run在途。 */
  acquire:(runId:string,boardId:string,isolation?:AgentOutputIsolationTarget)=>()=>void;assertIdle:(runId:string,boardId:string,isolation?:AgentOutputIsolationTarget)=>void;
  /** 按资产ID重读真实bytes得SHA与媒体元数据；资产删除/非本地/变化必须拒绝。 */
  readMediaAsset:(assetId:string)=>Promise<AgentAssetReplacementMedia>;
  readManualVideo?:(assetId:string,request:import('../types').AgentManualVideoCompletionProof['request'],assertCurrent:()=>void,signal:AbortSignal,owner?:{runId:string;taskId:string;committedRecordId?:string})=>Promise<import('../types').AgentManualVideoCompletionProof>;
  readProducerFiles?:(run:Run,task:AgentRuntimeTask)=>Promise<NonNullable<AgentAssetReplacementRecord['sourceFiles']>>;
  verifyContext?:(id:string,signal:AbortSignal)=>Promise<void>;
  readOutputSource?:(run:Run,task:AgentRuntimeTask,node:AppNode,asset:AgentAssetReplacementMedia,expected:{identity:import('../types').AgentOutputSourceIdentity;oldSrc:string}|undefined,assertCurrent:()=>void,signal:AbortSignal)=>Promise<AgentFreshOutputSource>;
  /** 原资产库 path→节点实际消费的URL形式（与collectUpstream/缩略图同源）。 */
  sourceUrl:(path:string)=>string;
  /** 生产者任务真实执行签名（输入/参数/模型/模板冻结）；以及除生产者外全部任务签名+产物指纹。 */
  producerSignature:(run:Run,task:AgentRuntimeTask)=>string;
  protectedSignature:(run:Run,targetTaskId:string,operation?:'adopt-current'|'complete-manual')=>string;
  /** 提交时按节点实际输出字段重算的产物指纹。 */
  outputFingerprint:(run:Run,task:AgentRuntimeTask)=>string;
  projectOutputFingerprint?:(run:Run,task:AgentRuntimeTask,outputs:Record<string,unknown>)=>string;
  changeRun:(id:string,update:(run:Run)=>Run)=>Promise<void>;
  /** 原输出阶段可选接入显式同板消费者；旧单run合同缺省保持原样。 */
  captureConsumers?:(scope:import('../types').AgentOutputConsumerScope|undefined,run:Run,task:AgentRuntimeTask,afterOutputs:Record<string,unknown>,record:AgentAssetReplacementRecord)=>import('../types').AgentSharedOutputParticipants|undefined|Promise<import('../types').AgentSharedOutputParticipants|undefined>;
  verifyConsumers?:(record:AgentAssetReplacementRecord,position:'before'|'after',requireIntent:boolean,published?:boolean)=>void;
  verifyConsumerBinding?:(record:AgentAssetReplacementRecord)=>void;
  verifyConsumerFiles?:(record:AgentAssetReplacementRecord,signal:AbortSignal)=>Promise<void>;
  /** 同步compare-and-swap：强制一个原undo快照，一次性替换目标节点输出字段白名单子集，不改其他节点/边。 */
  replaceNodeOutputs:(boardId:string,targetNodeId:string,before:Record<string,unknown>,after:Record<string,unknown>,operation?:'adopt-current'|'complete-manual')=>void;
  flushBoards:()=>Promise<void>;
  /** 可选的原导演pending标记：只标受影响镜头待更新，不改旧Take/采用/手稿。 */
  prepareAffected?:(runId:string,taskIds:string[])=>Promise<void>;
};
const phases=new Set(['prepared','output_applied','board_saved','committed','abandoned','conflict']);
const pendingPhases=new Set(['prepared','output_applied','board_saved','conflict']);
// 只记录已观察到的失败，不冒充磁盘已保存conflict；每个意图UUID独立隔离。
const quarantined=new Map<string,string>();
// 只标记终态只读校验发现的漂移；发布/CAS冲突不能走此复核路径。
const verificationQuarantined=new Map<string,{taskId:string;identity:string}>();
// 仅控制器fresh复核后、原持久CAS await期间有效；不能从磁盘审计或caller布尔补造许可。
const publishedReconciliationLeases=new Map<string,{before:string;after:string}>();
export function isAgentVerifiedPublishedReconciliationTransition(before:Run,after:Run):boolean{const lease=publishedReconciliationLeases.get(before.id);return !!lease&&before.id===after.id&&before.assetReplacement?.phase==='conflict'&&after.assetReplacement?.phase==='committed'&&canonical({...before,updatedAt:undefined})===lease.before&&canonical({...after,updatedAt:undefined})===lease.after;}

const sha=/^[a-f0-9]{64}$/;
function fail(s:string):never{throw Error(s);}
function canonical(value:unknown):string{const order=(v:unknown):unknown=>Array.isArray(v)?v.map(order):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,order(x)])):v;return JSON.stringify(order(value));}
const intentIdentity=(r:AgentAssetReplacementRecord)=>canonical({...r,phase:undefined,finishedAt:undefined});
function boundedHistory(r:AgentAssetReplacementRecord){let s:string;try{s=JSON.stringify(r);}catch{fail('资产替换历史不是可持久化对象');}if(s.length>2*1024*1024||new TextEncoder().encode(s).byteLength>2*1024*1024)fail('资产替换历史超过2MiB，保留历史并停止新事务');}
async function digest(v:unknown){const bytes=new TextEncoder().encode(canonical(v));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
function text(s:unknown,max=128):asserts s is string{if(typeof s!=='string'||!s.trim()||s.length>max||/data:[^;]+;base64,/i.test(s))fail('替换标识或说明无效');}
function srcText(s:unknown):asserts s is string{if(typeof s!=='string'||!s.trim()||s.length>8192||/^(data:|blob:)/i.test(s))fail('替换输出URL必须是原图库资产地址，不是内联数据');}
function protectedRun(r:Run){const {assetReplacement:_r,projectCheckpoint:_checkpoint,status:_s,authorization:_a,events:_e,updatedAt:_u,activeSince:_as,...rest}=r;return {...rest,elapsedMs:r.elapsedMs??0};}
const OUTPUT_FIELDS=new Set(['results','picked','resultUrl','videoResults']);
// 普通单run事务只写所选媒体族，但须逐值冻结同生产者其余输出；空对象也证明原来没有未选槽。
const RETAINED_OUTPUT_FIELDS=new Set(['text','result','results','picked','resultUrl','resultUrls','videoResults','textOut','textOutEdited']);
function retainedOutputs(data:Record<string,unknown>,changed:Record<string,unknown>){return structuredClone(Object.fromEntries(Object.entries(data).filter(([k,v])=>RETAINED_OUTPUT_FIELDS.has(k)&&!Object.prototype.hasOwnProperty.call(changed,k)&&v!==undefined)));}
function assertRetainedOutputs(i:AgentAssetReplacementRecord,n:AppNode){
  const manualFrozen=i.operation==='complete-manual'&&(i.outputKind==='video'&&i.slot.field==='videoResults'||i.manualCompletion?.initialImport===true&&i.outputKind==='image');
  if(i.operation!==undefined&&!manualFrozen||i.sharedOutput)return;
  if(i.retainedOutputs===undefined){
    // 旧Comfy记录可能曾有另一媒体族/文字而现场已删，不能用当前看似单槽的值补造原证明。
    if(n.type==='comfy'||Object.keys(retainedOutputs(n.data,i.beforeOutputs)).length)fail('旧资产替换缺少原未选输出冻结证明，保留现场等待人工核对');
    return;
  }
  if(canonical(i.sourceEncoding?compactAgentOutputShapeSync(retainedOutputs(n.data,i.beforeOutputs)):retainedOutputs(n.data,i.beforeOutputs))!==canonical(i.retainedOutputs))fail('原未选输出槽已有变化，拒绝采用或续接');
}

/** 旧资产须是生产节点当前有效输出：imageGen/comfy图片=picked槽；videoGen=resultUrl；comfy视频=videoResults唯一槽。 */
export function agentOutputSlotFor(kind:string,data:Record<string,unknown>,src:string):AgentAssetReplacementSlot|null{
  if(kind==='imageGen'||kind==='comfy'){
    const results=Array.isArray(data.results)?data.results:[],picked=Number.isSafeInteger(data.picked)?Number(data.picked):0;
    if(results[picked]===src)return {field:'results',action:'append-pick'};
  }
  if(kind==='videoGen'){if(data.resultUrl===src)return {field:'resultUrl',action:'replace'};return null;}
  if(kind==='comfy'){
    const videos=Array.isArray(data.videoResults)?data.videoResults:[];
    const hits=videos.map((v,i)=>v===src?i:-1).filter(i=>i>=0);
    if(hits.length===1)return {field:'videoResults',action:'replace',index:hits[0]};
  }
  return null;
}
/** before/after输出子集：仅白名单字段；after由before+slot+新URL确定性推出，旧候选保留在before与results历史中。 */
export function agentOutputTransition(_kind:string,data:Record<string,unknown>,slot:AgentAssetReplacementSlot,oldSrc:string,newSrc:string,operation?:'adopt-current'|'complete-manual'):{before:Record<string,unknown>;after:Record<string,unknown>}{
  if(slot.field==='results'){
    const results=(Array.isArray(data.results)?data.results:[]).map(String),picked=Number.isSafeInteger(data.picked)?Number(data.picked):0;
    if(results[picked]!==oldSrc)fail('原资产不是当前选用输出');
    return {before:{results,picked},after:operation==='adopt-current'||operation==='complete-manual'&&oldSrc===newSrc?{results:[...results],picked}:{results:[...results,newSrc],picked:results.length}};
  }
  if(slot.field==='resultUrl'){
    if(data.resultUrl!==oldSrc)fail('原资产不是当前视频输出');
    return {before:{resultUrl:oldSrc},after:{resultUrl:newSrc}};
  }
  const videos=(Array.isArray(data.videoResults)?data.videoResults:[]).map(String);
  if(videos[slot.index]!==oldSrc)fail('原资产不在指定视频输出槽');
  const after=[...videos];after[slot.index]=newSrc;
  return {before:{videoResults:videos},after:{videoResults:after}};
}
function mediaProof(a:AgentAssetReplacementMedia):AgentAssetReplacementMedia{
  text(a.id);text(a.path,4096);
  if(!['image','video','audio'].includes(a.kind)||!sha.test(a.sha256))fail('资产类型或真实SHA缺失');
  if(a.kind==='image'&&(!Number.isSafeInteger(a.width)||!a.width||!Number.isSafeInteger(a.height)||!a.height))fail('图片资产缺真实解码尺寸');
  if(a.kind==='video'&&(!Number.isFinite(a.durationSec)||!a.durationSec||a.durationSec<=0))fail('视频资产缺真实可读时长');
  return structuredClone({id:a.id,kind:a.kind,path:a.path,sha256:a.sha256,width:a.width,height:a.height,durationSec:a.durationSec,boardId:a.boardId,nodeId:a.nodeId,director:a.director,agentRun:a.agentRun,lineage:a.lineage});
}
/** 仅本地图像工程检查；明确不执行模型审阅，不把人工采用当视觉通过。 */
export function agentManualMediaChecks(run:Run,task:AgentRuntimeTask,node:AppNode,media:AgentAssetReplacementMedia,video?:import('../types').AgentManualVideoCompletionProof):AgentQualityCheck[]{
 if(media.kind==='video')return agentManualVideoChecks(run,task,node,media,video);
 if(!['imageGen','comfy'].includes(task.kind)||task.textContract||run.designBinding||run.directorBinding||task.contentReviewPending||task.outputAssetIds.length!==1&&!(isAgentManualSingleImageNode(task,node)&&isAgentInitialManualMediaCandidate(run,task,node))||task.quality.some(q=>!q.passed&&q.severity!=='warning'))fail('人工完成仅无专属合同/硬失败且唯一旧图片，或独立已有单图的首次采用');
 const d=node.data as Record<string,unknown>;if(d.status!=='done'||Number(d.count??1)>1||media.kind!=='image'||!media.width||!media.height||task.kind==='comfy'&&(d.videoResults!==undefined&&(!Array.isArray(d.videoResults)||d.videoResults.length>0)||d.textOut||d.resultUrl))fail('人工完成首版仅原done单图片，视频/混合Comfy/文字输出不支持');
 mediaProof(media);const aspect=String(d.aspect??''),ratio=/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect);if(ratio&&Math.abs(media.width/media.height/(Number(ratio[1])/Number(ratio[2]))-1)>=0.025)fail('人工图片未满足原比例硬约束');
 // 与原resolveImageSize同序：auto忽略残留宽高；非auto有效显式宽高优先于size字符串。
 const auto=isAutoImageSize(d),w=Number(d.width),h=Number(d.height),explicit=!auto&&!!d.width&&!!d.height,size=String(d.size??''),pixels=!auto&&!explicit?/^(\d+)[x×](\d+)$/.exec(size):null;
 if(explicit&&(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||w!==media.width||h!==media.height))fail('人工图片未满足原有效显式宽高硬约束');
 if(pixels&&(media.width!==Number(pixels[1])||media.height!==Number(pixels[2])))fail('人工图片未满足原像素硬约束');
 if(d.resolution&&!explicit&&!pixels)fail('人工完成首版未覆盖模型/首图推导的像素档位，请保留原生成入口');
 return[{rule:'manual-media-local',passed:true,evidence:`真实本地图像SHA ${media.sha256}；解码 ${media.width}×${media.height}；原比例/尺寸本地检查通过`},{rule:'manual-visual-unverified',passed:false,severity:'warning',evidence:'用户明确采用当前输入版本的人工图片；未调用模型，视觉与内容质量未验收'}];
}
function validateOutputs(record:AgentAssetReplacementRecord):void{
  const {before,after,slot}={before:record.beforeOutputs,after:record.afterOutputs,slot:record.slot};
  for(const v of [before,after]){
    if(!v||typeof v!=='object'||Array.isArray(v))fail('输出快照无效');
    for(const [k,x] of Object.entries(v)){
      if(!OUTPUT_FIELDS.has(k))fail('输出快照超出白名单字段');
      if(k==='picked'){if(!Number.isSafeInteger(x)||(x as number)<0)fail('picked快照无效');}
      else if(k==='resultUrl'){srcText(x);}
      else{if(!Array.isArray(x)||!x.length||x.length>64)fail('输出数组快照无效');for(const item of x)srcText(item);}
    }
  }
  if(canonical(Object.keys(before).sort())!==canonical(Object.keys(after).sort()))fail('前后输出快照字段集不一致');
  const derived=agentOutputTransition('check',{...before} as Record<string,unknown>,slot,record.oldSrc,record.newSrc,record.operation);
  if(canonical(derived.before)!==canonical(before)||canonical(derived.after)!==canonical(after))fail('替换输出快照与槽位语义不一致');
  if(slot.field==='results'&&record.outputKind!=='image'||slot.field!=='results'&&record.outputKind!=='video')fail('输出槽位与媒体类型不一致');
}
function validateRecord(r:AgentAssetReplacementRecord):void{
  if(r.sourceEncoding!==undefined&&r.sourceEncoding!=='sha256-token-v1')fail('未知输出快照编码');
  if(typeof r.oldSrc==='string'&&r.oldSrc.startsWith('momo-output-source:v1:')&&!r.sourceIdentity)fail('内联原输出缺完整媒体身份凭证');
  if(r.sourceIdentity){validateAgentOutputSourceIdentity(r.sourceIdentity);if(r.sourceEncoding!=='sha256-token-v1'||r.sourceIdentity.runId!==r.runId||r.sourceIdentity.taskId!==r.taskId||r.sourceIdentity.assetId!==r.oldAsset.id||r.sourceIdentity.mediaSHA256!==r.oldAsset.sha256||canonical(r.sourceIdentity.slot)!==canonical(r.slot))fail('输出身份与事务原归属不符');}
  if(r.groupScope!==undefined&&(typeof r.groupScope!=='string'||!r.groupScope||r.groupScope.length>16384))fail('资产替换分组作用域无效');
  if(!r||r.schemaVersion!==1||!phases.has(r.phase)||!Number.isSafeInteger(r.baseRevision)||r.baseRevision<1||!sha.test(r.runHash)||!Number.isFinite(r.preparedAt)||r.preparedAt<0||r.finishedAt!==undefined&&(!Number.isFinite(r.finishedAt)||r.finishedAt<0))fail('资产替换持久记录格式无效');
  for(const s of [r.id,r.runId,r.boardId,r.taskId,r.targetNodeId])text(s);
  if(r.reversesId!==undefined)text(r.reversesId);
  if(r.sourceAttemptId!==undefined)text(r.sourceAttemptId);
  if(r.afterOutputFingerprint!==undefined)text(r.afterOutputFingerprint,512);
  if(r.retainedOutputs!==undefined){const v=r.retainedOutputs;if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!RETAINED_OUTPUT_FIELDS.has(k)||Object.prototype.hasOwnProperty.call(r.beforeOutputs,k)))fail('原未选输出冻结字段无效');for(const[k,x]of Object.entries(v)){if(k==='picked'){if(!Number.isSafeInteger(x)||Number(x)<0)fail('未选picked冻结值无效');}else if(k==='textOutEdited'){if(typeof x!=='boolean')fail('未选文字编辑标记无效');}else if(['results','resultUrls','videoResults'].includes(k)){if(!Array.isArray(x)||x.length>64||x.some(v=>typeof v!=='string'))fail('未选媒体数组冻结值无效');}else if(typeof x!=='string')fail('未选文字或媒体冻结值无效');}}
  if(r.sourceFiles!==undefined){if(!Array.isArray(r.sourceFiles)||r.sourceFiles.length>32)fail('生产者媒体输入证据超出边界');const ids=new Set<string>();for(const f of r.sourceFiles){text(f.assetId);text(f.path,4096);if(ids.has(f.assetId)||!sha.test(f.sha256)||!Number.isSafeInteger(f.byteLength)||f.byteLength<=0)fail('生产者媒体输入字节证据无效');ids.add(f.assetId);}}
  text(r.reason,1200);for(const s of [r.protectedSignature,r.producerSignature])text(s,512);
  srcText(r.oldSrc);srcText(r.newSrc);
  if(r.outputKind!=='image'&&r.outputKind!=='video')fail('原runner无此输出语义（audio/pdf/vector/other不支持替换）');
  const oldA=mediaProof(r.oldAsset),newA=mediaProof(r.newAsset);
  if(oldA.kind!==r.outputKind||newA.kind!==r.outputKind)fail('原/新资产类型与输出语义不一致');
  const initialImport=r.manualCompletion?.initialImport===true;
  if(r.operation!=='adopt-current'&&!initialImport&&(oldA.id===newA.id||oldA.path===newA.path))fail('同ID/同路径原位改写不作为新版本接纳');
  validateOutputs(r);
  const beforeIds=r.beforeOutputAssetIds,afterIds=r.afterOutputAssetIds;
  if(!Array.isArray(beforeIds)||!Array.isArray(afterIds)||(!initialImport&&beforeIds.length!==afterIds.length)||beforeIds.length>64)fail('输出资产ID历史无效');
  for(const a of [beforeIds,afterIds]){if(new Set(a).size!==a.length)fail('输出资产ID重复');a.forEach(s=>text(s));}
  if(initialImport?beforeIds.length!==0||canonical(afterIds)!==canonical([newA.id]):!beforeIds.includes(oldA.id)||r.operation!=='adopt-current'&&afterIds.includes(oldA.id)||!afterIds.includes(newA.id)||canonical(afterIds)!==canonical(beforeIds.map(id=>id===oldA.id?newA.id:id)))fail('输出资产ID替换不是原单资产映射');
  if(!Array.isArray(r.affected)||r.affected.length>31||new Set(r.affected).size!==r.affected.length||r.affected.includes(r.taskId))fail('受影响下游闭包无效或包含生产者');
  r.affected.forEach(s=>text(s));
  validateAgentManualMediaRecord(r);validateAgentSharedOutputRecord(r);validateAgentCurrentOutputRecord(r);
}
/** 父记录逐字保留；只接受有界terminal链；恢复事务必须镜像同task最近有效committed。 */
export function validateAgentAssetReplacementRecord(record:AgentAssetReplacementRecord):void{
  const seen=new Set<AgentAssetReplacementRecord>(),ids=new Set<string>(),rows:AgentAssetReplacementRecord[]=[];
  for(let r:AgentAssetReplacementRecord|undefined=record;r;r=r.previous){
    if(seen.has(r)||seen.size>=32||ids.has(r.id))fail('资产替换历史循环、重复ID或超过32层');seen.add(r);ids.add(r.id);validateRecord(r);rows.push(r);
    if(r.runId!==record.runId||r.boardId!==record.boardId)fail('资产替换历史归属不同run/画布');
    const p=r.previous;if(p&&(!['committed','abandoned'].includes(p.phase)||r.baseRevision<p.baseRevision+(p.phase==='committed'?1:0)))fail('资产替换父记录不是terminal或revision倒置');
  }
  if(record.previous||record.reversesId!==undefined||record.retainedOutputs!==undefined)boundedHistory(record);
  for(let index=0;index<rows.length;index++){
    const r=rows[index],p=rows.slice(index+1).find(p=>p.taskId===r.taskId);
    // 已明确人工采用的图库资产仍保持其原归属；后续换版凭同一任务的原committed链核对，不篡改图库agentRun。
    const accepted=rows.slice(index+1).find(p=>p.taskId===r.taskId&&p.phase==='committed');
    if(r.manualCompletion?.initialImport){if(accepted)fail('已有原采用凭证，不可伪装首次导入');}
    else if(r.oldAsset.agentRun?.runId!==r.runId||r.oldAsset.agentRun.taskId!==r.taskId){if(!accepted||canonical(r.oldAsset)!==canonical(accepted.newAsset))fail('原输出既非本任务生成，也无原采用凭证');}
    if(!p)continue;
    if(r.targetNodeId!==p.targetNodeId||!r.sourceAttemptId&&canonical(r.beforeOutputAssetIds)!==canonical(p.phase==='committed'?p.afterOutputAssetIds:p.beforeOutputAssetIds))fail('同任务替换父历史的输出资产未衔接');
  }
  for(const r of rows)if(r.reversesId!==undefined){const p=rows.slice(rows.indexOf(r)+1).find(p=>p.taskId===r.taskId&&p.phase==='committed');
    if(!p||p.id!==r.reversesId||p.targetNodeId!==r.targetNodeId||canonical(r.oldAsset)!==canonical(p.newAsset)||canonical(r.newAsset)!==canonical(p.oldAsset)||canonical(r.beforeOutputAssetIds)!==canonical(p.afterOutputAssetIds)||canonical(r.afterOutputAssetIds)!==canonical(p.beforeOutputAssetIds)||canonical(r.beforeOutputs)!==canonical(p.afterOutputs))fail('反向替换事务未镜像同任务最近有效committed原输出');}
}
/** 每task仅最近committed仍有效；abandoned不删除其前一有效采用。 */
export function agentCommittedAssetReplacements(record:AgentAssetReplacementRecord|undefined):AgentAssetReplacementRecord[]{
  if(!record)return [];validateAgentAssetReplacementRecord(record);const latest=new Map<string,AgentAssetReplacementRecord>(),blocked=new Set<string>();
  for(let r:AgentAssetReplacementRecord|undefined=record;r;r=r.previous){if(r.phase==='conflict')blocked.add(r.taskId);if(r.phase==='committed'&&!blocked.has(r.taskId)&&!latest.has(r.taskId))latest.set(r.taskId,r);}
  return [...latest.values()];
}
/** 采用预测和真实发布共用的原确定性投影；不写节点、不伪造生成attempt。 */
export function agentPublishedAssetReplacementRun(before:Run,i:AgentAssetReplacementRecord,fingerprint:string,finishedAt:number):Run{
 return {...before,status:'ready' as const,revision:before.revision+1,authorization:undefined,
      tasks:before.tasks.map(t=>{
        if(t.id===i.taskId&&i.operation==='adopt-current')return structuredClone(t);
        if(t.id===i.taskId&&i.operation==='complete-manual')return {...t,status:'succeeded' as const,inputSignature:i.producerSignature,outputAssetIds:[...i.afterOutputAssetIds],outputFingerprint:fingerprint,error:undefined,quality:[...t.quality,...i.manualCompletion!.checks]};
        if(t.id===i.taskId)return {...t,outputAssetIds:[...i.afterOutputAssetIds],outputFingerprint:fingerprint,error:undefined,quality:[{rule:'manual-asset-adoption',passed:true,evidence:`用户明确采用图库资产 ${i.newAsset.id} 替换原输出 ${i.oldAsset.id}；本次未调用模型，旧生成检查保留在历史attempt`}]};
        return i.affected.includes(t.id)?{...t,status:'pending' as const,contentReviewPending:false,error:undefined,quality:[],inputSignature:undefined,outputFingerprint:undefined}:t;
      }),
      assetReplacement:{...i,phase:'committed' as const,finishedAt},
      events:[...before.events,{id:i.id,at:finishedAt,taskId:i.taskId,type:'asset-replacement',message:i.operation==='adopt-current'?`明确同步当前已完成产物 ${i.oldAsset.id}；原媒体、attempt与检查保留；${i.affected.length}项本run下游待更新；${i.reason}`:`人工采用 ${i.oldAsset.id} → ${i.newAsset.id}（${i.outputKind}）；原attempt/raw/旧资产保留；${i.affected.length}项下游待更新；${i.reason}`}].slice(-500)};
}
/** 后续真正完成的新attempt可接替人工采用；不能靠改当前outputAssetIds解除历史凭证。 */
export function agentAssetReplacementSuperseded(run:Run,record:AgentAssetReplacementRecord):boolean{
 const task=run.tasks.find(t=>t.id===record.taskId),attempt=task?.attempts[task.attempts.length-1];
 return !!task&&task.status==='succeeded'&&!!attempt&&attempt.status==='done'&&attempt.startedAt>=record.preparedAt&&!!attempt.assetIds?.length&&canonical(attempt.assetIds)===canonical(task.outputAssetIds)&&!!attempt.signature&&task.inputSignature===attempt.signature&&!!attempt.outputFingerprint&&task.outputFingerprint===attempt.outputFingerprint;
}
function pendingAssetReplacement(r:Run,revalidation?:{id:string;identity:string}):boolean{
 if(hasPendingAgentOutputConsumer(r)||hasPendingAgentStaticText(r)||hasPendingAgentGroupInput(r))return true;
 const seen=new Set<AgentAssetReplacementRecord>();for(let i=r.assetReplacement;i;i=i.previous){
  const ownVerification=i===r.assetReplacement&&i.phase==='committed'&&revalidation?.id===i.id&&verificationQuarantined.get(i.id)?.identity===revalidation.identity&&canonical(i)===revalidation.identity;
  if(seen.has(i)||seen.size>=32||pendingPhases.has(i.phase)||quarantined.has(i.id)&&!ownVerification)return true;seen.add(i);
 }return false;
}
export function hasPendingAgentAssetReplacement(r:Run):boolean{return pendingAssetReplacement(r);}
export function assertAgentAssetReplacementReady(r:Run):void{if(hasPendingAgentAssetReplacement(r))fail(`资产替换尚待核对或已隔离：${r.assetReplacement?quarantined.get(r.assetReplacement.id)??r.assetReplacement.phase:''}`);}
export function agentAssetReplacementRestoreSource(run:Run,taskId:string):AgentAssetReplacementRecord{
  if(agentCommittedAssetReplacements(run.assetReplacement).find(i=>i.taskId===taskId)?.operation==='complete-manual')fail('人工完成前的旧媒体仍保留；此恢复入口不能恢复原pending语义，如需选旧图请明确新事务');
  if(agentCommittedAssetReplacements(run.assetReplacement).find(i=>i.taskId===taskId)?.operation==='adopt-current')fail('当前产物同步没有可恢复的旧媒体或旧context；恢复真实旧媒体请明确选择原资产另建事务');
  assertAgentAssetReplacementReady(run);const record=agentCommittedAssetReplacements(run.assetReplacement).find(r=>r.taskId===taskId);if(!record)fail('没有该任务可明确恢复的已采用输出；旧父历史不可用，不补造记录');return structuredClone(record);
}

/** 只协调持久化与原事务，不读取store/文件、不执行生成、不自动恢复改图。根须只创建一个实例。 */
export function createAgentOutputReplacer(ports:AgentAssetReplacementPorts){
  const runs=new Set<string>(),boards=new Set<string>();
  const isolationTarget=(i:AgentAssetReplacementRecord):AgentOutputIsolationTarget|undefined=>!i.operation&&!i.sharedOutput?{runId:i.runId,taskId:i.taskId,oldAssetId:i.oldAsset.id,newAssetId:i.newAsset.id}:undefined;
  const groupScope=(r:Run,t:AgentRuntimeTask,operation?:'adopt-current'|'complete-manual',committed=false,scope?:import('../types').AgentOutputConsumerScope)=>operation==='complete-manual'?manualContext(r,t,committed,scope).groupScope:ports.groupScope?.(r,t)??agentOutputGroupScope(ports.getBoard(),t.nodeId);
  function manualContext(r:Run,t:AgentRuntimeTask,committed=false,scope?:import('../types').AgentOutputConsumerScope){if(!ports.manualContext)fail('人工完成缺原输入与物理出口证明端口');return ports.manualContext(r,t,committed,scope);}
  async function locked<T>(id:string,fn:()=>Promise<T>,isolation?:AgentOutputIsolationTarget){const r=ports.getRun(id),bid=r.boardId;if(runs.has(id)||boards.has(bid))fail('资产替换正在处理，请勿并发');runs.add(id);boards.add(bid);let release:(()=>void)|undefined;try{release=ports.acquire(id,bid,isolation);return await fn();}finally{release?.();runs.delete(id);boards.delete(bid);}}
  function taskAndBoard(id:string,taskId:string,operation?:'adopt-current'|'complete-manual',scope?:import('../types').AgentOutputConsumerScope,isolation?:AgentOutputIsolationTarget){
    const r=ports.getRun(id),b=ports.getBoard();
    if(b.activeId!==r.boardId)fail('画布已切换');
    if(!r.applied||r.applying||['running','planning','canceled'].includes(r.status)||r.activeSince)fail('任务仍在途、取消或未落图');
    ports.assertIdle(id,r.boardId,!operation&&!scope?isolation:undefined);
    if(r.videoDurationUpdate&&!['committed','abandoned'].includes(r.videoDurationUpdate.phase))fail("原视频时长更新尚待核对");
    if(r.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))))fail('有在途或未知结果待核对，禁止替换输出');
    const t=r.tasks.find(t=>t.id===taskId),n=t&&b.nodes.find(n=>n.id===t.nodeId);
    if(!t||!n||n.type!==t.kind||!['imageGen','videoGen','comfy'].includes(t.kind)||n.data.ignored||n.data.status==='running')fail('仅支持已有且空闲的原媒体生产任务输出替换');
    groupScope(r,t,operation,t.status==='succeeded',scope);
    if(t.status!=='succeeded'&&!(operation==='complete-manual'&&t.status==='pending'))fail('生产任务尚无已完成的当前输出');
    return {r,b,t,n};
  }
  function liveOutputs(n:AppNode,record:AgentAssetReplacementRecord){const subset:Record<string,unknown>={};for(const k of Object.keys(record.beforeOutputs))subset[k]=(n.data as Record<string,unknown>)[k];return record.sourceEncoding?compactAgentOutputShapeSync(subset):subset;}
  async function primeOutputSources(i:AgentAssetReplacementRecord,signal:AbortSignal){
    if(!i.sourceEncoding)return;signal.throwIfAborted();const b=ports.getBoard(),n=b.nodes.find(n=>n.id===i.targetNodeId);if(b.activeId!==i.boardId||!n)fail('原输出画布或节点变化');
    const raw=canonical(n.data);await compactAgentOutputShape(Object.fromEntries(Object.entries(n.data).filter(([k])=>RETAINED_OUTPUT_FIELDS.has(k))));signal.throwIfAborted();
    const after=ports.getBoard();if(after.activeId!==i.boardId||canonical(after.nodes.find(n=>n.id===i.targetNodeId)?.data)!==raw)fail('读取输出exact literal期间节点变化');
  }
  async function verifyOutputIdentity(i:AgentAssetReplacementRecord,signal:AbortSignal,current:()=>void){
    if(!i.sourceIdentity)return;if(!ports.readOutputSource)fail('原输出身份缺fresh媒体读取端口');current();const r=ports.getRun(i.runId),t=r.tasks.find(t=>t.id===i.taskId)!,n=ports.getBoard().nodes.find(n=>n.id===i.targetNodeId)!;
    const fresh=await ports.readOutputSource(r,t,n,i.oldAsset,{identity:i.sourceIdentity,oldSrc:i.oldSrc},current,signal);current();if(canonical(agentOutputSourceProof(fresh))!==canonical(i.sourceIdentity))fail('原输出真实bytes或exact source身份变化');
  }
  function replaceOutputs(i:AgentAssetReplacementRecord){const n=ports.getBoard().nodes.find(n=>n.id===i.targetNodeId);if(!n)fail('原输出节点缺失');ports.replaceNodeOutputs(i.boardId,i.targetNodeId,i.sourceEncoding?materializeAgentOutputShape(i.beforeOutputs,n.data):structuredClone(i.beforeOutputs),i.sourceEncoding?materializeAgentOutputShape(i.afterOutputs,n.data):structuredClone(i.afterOutputs),i.operation);}
  function syncGuard(i:AgentAssetReplacementRecord,signal:AbortSignal,position:'before'|'after',requireIntent=true){
    signal.throwIfAborted();const {r,t,n,b}=taskAndBoard(i.runId,i.taskId,i.operation,i.sharedOutput?.scope,isolationTarget(i));
    if(i.manualCompletion?.initialImport&&!isAgentInitialManualMediaCandidate(r,t,n,b.edges))fail('首次媒体采用的空任务、独立节点或原归属已变化');
    if(i.groupScope!==undefined&&groupScope(r,t,i.operation,false,i.sharedOutput?.scope)!==i.groupScope)fail('采用期间分组归属、成员顺序或连接变化');
    if(canonical(requireIntent?r.assetReplacement?.previous:r.assetReplacement)!==canonical(i.previous)||requireIntent&&r.assetReplacement?.reversesId!==i.reversesId)fail('前一替换事务完整历史或反向归属已变化');
    if(requireIntent&&intentIdentity(r.assetReplacement!)!==intentIdentity(i))fail('本次冻结的完整替换事务来源或历史已变化');
    if(r.revision!==i.baseRevision||r.boardId!==i.boardId||t.nodeId!==i.targetNodeId)fail('任务版本、节点归属已变化');
    // board输出先采用，task账本资产ID只在finish同次revision发布；中间阶段始终校原ID。
    if(i.operation==='complete-manual'&&(t.status!=='pending'||canonical(manualContext(r,t,false,i.sharedOutput?.scope))!==canonical(i.manualCompletion!.context)))fail('人工完成的原pending状态/未采用出口证明已变化');
    if(canonical(t.outputAssetIds)!==canonical(i.beforeOutputAssetIds))fail('任务输出资产ID已变化');
    if(requireIntent&&(r.assetReplacement?.id!==i.id||!hasPendingAgentAssetReplacement(r)||r.status!=='paused'))fail('替换意图或待办控制状态已变化或结束');
    if(canonical(liveOutputs(n,i))!==canonical(position==='before'?i.beforeOutputs:i.afterOutputs))fail('目标节点当前输出已变化或出现冲突');
    assertRetainedOutputs(i,n);
    if(ports.producerSignature(r,t)!==i.producerSignature)fail('生产任务输入/参数/模型/模板已变化');
    if(ports.protectedSignature(r,t.id,i.operation)!==i.protectedSignature)fail('其他任务或其产物已变化');
    const expectedAffected=affectedAgentTasks(r.tasks,t.id).filter(id=>id!==t.id);
    if(canonical([...expectedAffected].sort())!==canonical([...i.affected].sort()))fail('受影响下游闭包已变化');
    ports.verifyConsumers?.(i,position,requireIntent);
    return r;
  }
  async function verifyVideo(i:AgentAssetReplacementRecord,signal:AbortSignal,assertCurrent:()=>void){
    if(!i.manualCompletion?.video)return;if(!ports.readManualVideo)fail('人工视频缺原fresh完整解码端口');assertCurrent();const r=ports.getRun(i.runId),t=r.tasks.find(t=>t.id===i.taskId)!,n=ports.getBoard().nodes.find(n=>n.id===i.targetNodeId)!;
    // 仅旧committed generic证明复验原scope；新预览/提交及有导演证明仍走当前导演门。
    const frozenNoDirector=i.phase==='committed'&&!i.manualCompletion.video.director;
    const fresh=await ports.readManualVideo(i.newAsset.id,agentManualVideoRequest(n.data as Record<string,unknown>),assertCurrent,signal,{runId:i.runId,taskId:i.taskId,...(frozenNoDirector?{committedRecordId:i.id}:{})});assertCurrent();assertAgentManualVideoCurrent(i.manualCompletion.video,fresh,i.newAsset);agentManualMediaChecks(frozenNoDirector?{...r,directorBinding:undefined}:r,t,n,i.newAsset,fresh);
  }
  async function guard(i:AgentAssetReplacementRecord,signal:AbortSignal,p:'before'|'after',requireIntent=true){
    await primeOutputSources(i,signal);
    const r=syncGuard(i,signal,p,requireIntent),frozen=canonical(protectedRun(r)),[hash,oldAsset,newAsset,sources]=await Promise.all([digest(protectedRun(r)),ports.readMediaAsset(i.oldAsset.id),ports.readMediaAsset(i.newAsset.id),ports.readProducerFiles?.(r,r.tasks.find(t=>t.id===i.taskId)!)??Promise.resolve([]),ports.verifyContext?.(i.runId,signal),ports.verifyConsumerFiles?.(i,signal)]);
    syncGuard(i,signal,p,requireIntent);
    if(frozen!==canonical(protectedRun(ports.getRun(i.runId)))||hash!==i.runHash)fail('账本版本或旧任务内容已变化');
    if(canonical(mediaProof(oldAsset))!==canonical(mediaProof(i.oldAsset))||canonical(mediaProof(newAsset))!==canonical(mediaProof(i.newAsset)))fail('原/新资产实际SHA、元数据或归属已变化');
    if(canonical(sources)!==canonical(i.sourceFiles??[]))fail('原生产者的媒体输入实际字节已变化');
    await verifyOutputIdentity(i,signal,()=>{syncGuard(i,signal,p,requireIntent);});
    await verifyVideo(i,signal,()=>{syncGuard(i,signal,p,requireIntent);});
  }
  async function stage(i:AgentAssetReplacementRecord,phase:'output_applied'|'board_saved',signal:AbortSignal){
    await guard(i,signal,'after');await ports.changeRun(i.runId,r=>{syncGuard(i,signal,'after');return {...r,assetReplacement:{...r.assetReplacement!,phase}};});await guard(i,signal,'after');
  }
  async function finish(i:AgentAssetReplacementRecord,signal:AbortSignal){
    await guard(i,signal,'after');await ports.flushBoards();await guard(i,signal,'after');await stage(i,'board_saved',signal);
    await ports.prepareAffected?.(i.runId,[...i.affected]);await guard(i,signal,'after');
    const before=ports.getRun(i.runId),producer=before.tasks.find(t=>t.id===i.taskId)!;
    const fingerprint=ports.outputFingerprint(before,producer);
    if(i.afterOutputFingerprint!==undefined&&fingerprint!==i.afterOutputFingerprint)fail('组输出实际指纹与原冻结预测不同');
    const next=agentPublishedAssetReplacementRun(before,i,fingerprint,Date.now());
    const expected=canonical(protectedRun(next));
    await ports.changeRun(i.runId,r=>{syncGuard(i,signal,'after');if(canonical(protectedRun(r))!==canonical(protectedRun(before)))fail('发布期间账本已变化');return next;});
    const finalGuard=()=>{
      signal.throwIfAborted();const {r,t,n,b}=taskAndBoard(i.runId,i.taskId,i.operation,i.sharedOutput?.scope,isolationTarget(i));
      if(r.status!=='ready'||canonical(protectedRun(r))!==expected||r.assetReplacement?.id!==i.id||r.assetReplacement.phase!=='committed'||canonical(r.assetReplacement.previous)!==canonical(i.previous)||r.assetReplacement.reversesId!==i.reversesId||b.activeId!==i.boardId)fail('新版发布保存期间目标或账本已变化，必须人工核对');
      if(canonical(liveOutputs(n,i))!==canonical(i.afterOutputs))fail('发布期间目标输出已变化');
      assertRetainedOutputs(i,n);
      if(i.groupScope!==undefined&&groupScope(r,t,i.operation,false,i.sharedOutput?.scope)!==i.groupScope)fail('发布期间分组归属、成员或连接变化');
      if(i.operation==='complete-manual'&&canonical(manualContext(r,t,false,i.sharedOutput?.scope))!==canonical(i.manualCompletion!.context))fail('人工完成发布期间未采用出口的完整身份已变化');
      if(canonical(t.outputAssetIds)!==canonical(i.afterOutputAssetIds))fail('发布期间任务输出资产已变化');
      if(ports.producerSignature(r,t)!==i.producerSignature||ports.protectedSignature(r,t.id,i.operation)!==i.protectedSignature)fail('发布期间任务签名已变化');
      ports.verifyConsumers?.(i,'after',true,true);
      return r;
    };
    try{
      finalGuard();const [oldAsset,newAsset,sources]=await Promise.all([ports.readMediaAsset(i.oldAsset.id),ports.readMediaAsset(i.newAsset.id),ports.readProducerFiles?.(ports.getRun(i.runId),ports.getRun(i.runId).tasks.find(t=>t.id===i.taskId)!)??Promise.resolve([]),ports.verifyConsumerFiles?.(i,signal)]);finalGuard();
      if(canonical(mediaProof(oldAsset))!==canonical(mediaProof(i.oldAsset))||canonical(mediaProof(newAsset))!==canonical(mediaProof(i.newAsset)))fail('发布期间资产实际SHA已变化');
      if(canonical(sources)!==canonical(i.sourceFiles??[]))fail('发布期间原生产者媒体输入字节已变化');
      await verifyOutputIdentity(i,signal,()=>{finalGuard();});
      await verifyVideo(i,signal,()=>{finalGuard();});
      return ports.getRun(i.runId).assetReplacement!;
    }catch(error){
      verificationQuarantined.delete(i.id);
      quarantined.set(i.id,String(error));
      await ports.changeRun(i.runId,r=>r.assetReplacement?.id!==i.id?r:{...r,status:r.status==='canceled'?'canceled':'needs_review',authorization:undefined,assetReplacement:{...r.assetReplacement,phase:'conflict'}}).catch(saveError=>{throw Error(`${String(error)}；冲突标记保存失败：${String(saveError)}`);});
      throw error;
    }
  }
  /** 每次执行/提交前重读真实bytes与当前节点输出；重启后的committed也不早返回。 */
  async function verifyCommitted(id:string,signal:AbortSignal):Promise<void>{
    signal.throwIfAborted();const r=ports.getRun(id),raw=r.assetReplacement,mark=raw?.phase==='committed'?verificationQuarantined.get(raw.id):undefined;
    const revalidation=raw&&mark&&canonical(raw)===mark.identity?{id:raw.id,identity:mark.identity}:undefined;
    const ready=(live:Run)=>{
      if(pendingAssetReplacement(live,revalidation))fail(`资产替换尚待核对或已隔离：${live.assetReplacement?quarantined.get(live.assetReplacement.id)??live.assetReplacement.phase:''}`);
      if(revalidation){const failed=agentCommittedAssetReplacements(live.assetReplacement).find(i=>i.taskId===mark!.taskId),task=live.tasks.find(t=>t.id===mark!.taskId);if(!failed||!task||task.status!=='succeeded'||agentAssetReplacementSuperseded(live,failed))fail('仅能复核原失败任务仍已完成且未被新输出接替的终态证明');}
    };ready(r);
    await ports.verifyContext?.(id,signal);
    if(!r.assetReplacement)return;validateAgentAssetReplacementRecord(r.assetReplacement);
    const root=structuredClone(r.assetReplacement),frozen=canonical(root),adopted=agentCommittedAssetReplacements(root),checks:Array<()=>void>=[];let failedTaskVerified=false;
    for(const i of adopted){
      const current=ports.getRun(id).tasks.find(t=>t.id===i.taskId);
      if(current?.status!=='succeeded'||agentAssetReplacementSuperseded(ports.getRun(id),i))continue;
      const check=()=>{
        signal.throwIfAborted();const live=ports.getRun(id),b=ports.getBoard(),t=live.tasks.find(t=>t.id===i.taskId),n=b.nodes.find(n=>n.id===i.targetNodeId);
        ready(live);
        if(canonical(live.assetReplacement)!==frozen||live.boardId!==i.boardId||b.activeId!==i.boardId||!t||!n||t.nodeId!==i.targetNodeId||n.type!==t.kind||n.data.ignored||n.data.status==='running')fail('已采用替换的任务/节点或完整历史已变化');
        groupScope(live,t,i.operation,true,i.sharedOutput?.scope);
        if(i.operation==='complete-manual'&&(t.inputSignature!==i.producerSignature||t.outputFingerprint!==i.afterOutputFingerprint))fail('人工完成后的当前输入/输出指纹已变化');
        if(live.revision<i.baseRevision+1||canonical(t.outputAssetIds)!==canonical(i.afterOutputAssetIds))fail('已采用替换的任务输出资产ID已变化');
        if(canonical(liveOutputs(n,i))!==canonical(i.afterOutputs))fail('已采用替换的节点当前输出已变化，不能冒充新资产继续执行');
        if(i.sourceEncoding)assertRetainedOutputs(i,n);
        if(revalidation&&ports.outputFingerprint(live,t)!==i.afterOutputFingerprint)fail('终态复核的当前完整输出指纹已变化，不能只凭选中媒体解除隔离');
        if(ports.producerSignature(live,t)!==i.producerSignature)fail('已采用替换的生产任务输入/模型/模板已变化');
        ports.verifyConsumerBinding?.(i);
        // 终态之后允许下游重跑或独立任务更新；事务内的全量保护已在发布前完成。
      };
      try{
        await primeOutputSources(i,signal);
        check();for(const proof of [i.oldAsset,i.newAsset]){const actual=await ports.readMediaAsset(proof.id);check();if(canonical(mediaProof(actual))!==canonical(mediaProof(proof)))fail('已采用替换的原/新资产实际SHA或归属已变化');}
        const live=ports.getRun(id),sources=await ports.readProducerFiles?.(live,live.tasks.find(t=>t.id===i.taskId)!)??[];await ports.verifyConsumerFiles?.(i,signal);check();if(canonical(sources)!==canonical(i.sourceFiles??[]))fail('已采用替换的生产者原媒体输入字节已变化');
        await verifyOutputIdentity(i,signal,check);
        await verifyVideo(i,signal,check);
        checks.push(check);if(i.taskId===mark?.taskId)failedTaskVerified=true;
      }catch(error){
        if(!signal.aborted&&ports.getBoard().activeId===i.boardId&&(!quarantined.has(root.id)||verificationQuarantined.has(root.id))){verificationQuarantined.set(root.id,{taskId:i.taskId,identity:frozen});quarantined.set(root.id,String(error));}
        throw error;
      }
    }
    // 整个复核期间其它入口仍看见隔离；全部scope/输出/实际SHA核对后才解除本条。
    if(revalidation){signal.throwIfAborted();ready(ports.getRun(id));if(!failedTaskVerified||verificationQuarantined.get(root.id)!==mark||canonical(ports.getRun(id).assetReplacement)!==frozen)fail('终态复核期间原隔离凭证或完整历史变化');for(const check of checks)check();verificationQuarantined.delete(root.id);quarantined.delete(root.id);}
  }
  /** 内部维护入口：仅用真实发布前检查点核定已发布的独立首次视频；不重走采用或生成。 */
  async function reconcilePublished(id:string,beforeCheckpoint:Run,signal:AbortSignal){
    const before=structuredClone(beforeCheckpoint);
    return locked(id,async()=>{
      signal.throwIfAborted();const original=structuredClone(ports.getRun(id)),i=original.assetReplacement;
      if(!i||i.phase!=='conflict'||original.status!=='needs_review')fail('仅已发布且仍隔离的原冲突可核定；已核定不可重投');
      validateAgentAssetReplacementRecord(i);
      if(i.operation!=='complete-manual'||!i.manualCompletion?.initialImport||i.sharedOutput||i.affected.length||i.finishedAt===undefined||!i.afterOutputFingerprint||original.directorBinding||original.designBinding||original.revision!==i.baseRevision+1)fail('发布冲突核定仅支持原独立首次人工视频的完整发布证明');
      if(before.id!==id||before.boardId!==i.boardId||before.revision!==i.baseRevision||before.status!=='paused'||!before.assetReplacement||!['prepared','output_applied','board_saved'].includes(before.assetReplacement.phase)||before.assetReplacement.finishedAt!==undefined||intentIdentity(before.assetReplacement)!==intentIdentity(i))fail('真实发布前检查点的任务、版本或原意图身份不匹配');
      validateAgentAssetReplacementRecord(before.assetReplacement);
      const beforeHash=await digest(protectedRun(before)),checkpointHash=await digest(before);
      if(beforeHash!==i.runHash)fail('真实发布前检查点摘要不匹配');
      const bt=before.tasks.find(t=>t.id===i.taskId),node=ports.getBoard().nodes.find(n=>n.id===i.targetNodeId);
      if(!bt||!node||!isAgentInitialManualVideoCandidate(before,bt,node,ports.getBoard().edges))fail('发布前检查点不是独立空任务首次采用');
      const expected=agentPublishedAssetReplacementRun(before,i,i.afterOutputFingerprint,i.finishedAt);
      const publishedShape=(r:Run)=>canonical({...r,status:'ready',updatedAt:undefined,assetReplacement:r.assetReplacement?{...r.assetReplacement,phase:'committed'}:undefined});
      const publishedHash=await digest({...expected,updatedAt:undefined}),audits=original.events.slice(expected.events.length);
      if(publishedShape({...original,events:original.events.slice(0,expected.events.length)})!==publishedShape(expected))fail('当前完整任务、事件、预算或事务历史与确定性发布后像不同');
      const auditMessage=(state:'checking'|'failed'|'passed',detail:string)=>canonical({schemaVersion:1,recordId:i.id,checkpointHash,publishedHash,runHash:beforeHash,state,detail});
      // 仅精确识别本入口追加且绑定同一before/after摘要的失败/未知审计；任意其他新事件仍拒绝。
      for(const e of audits){let v:Record<string,unknown>;try{v=JSON.parse(e.message)}catch{fail('发布后新增事件不是原核定审计');}
        if(e.type!=='asset-replacement-reconciliation'||!e.id.startsWith(i.id+':reconcile:')||e.taskId!==i.taskId||!Number.isFinite(e.at)||e.at<i.finishedAt||!['checking','failed'].includes(String(v.state))||typeof v.detail!=='string'||v.detail.length>512||e.message!==auditMessage(v.state as 'checking'|'failed',v.detail))fail('发布后新增审计来源、状态或完整证明不匹配');
      }
      if(audits.length>=3||original.events.length>=500)fail('原发布核定已有三次失败/未知或审计已满，保留现场停止自动续核');
      const frozen=canonical(original);let published:Run|undefined;
      const assertCurrent=()=>{
        signal.throwIfAborted();const {r,t,n,b}=taskAndBoard(id,i.taskId,i.operation);
        if(published?canonical({...r,updatedAt:undefined})!==canonical({...published,updatedAt:undefined}):canonical(r)!==frozen)fail('核定期间原完整任务或事务已有变化');
        if(b.activeId!==i.boardId||n.id!==i.targetNodeId||n.parentId||b.edges.some(e=>e.source===n.id||e.target===n.id)||t.kind!=='videoGen'||t.status!=='succeeded'||t.attempts.length||t.inputs.length||t.dependsOn.length||t.groupInputs||r.tasks.some(x=>x.id!==t.id&&(x.dependsOn.includes(t.id)||x.inputs.includes(n.id))))fail('发布核定的独立节点或原归属已变化');
        if(canonical(liveOutputs(n,i))!==canonical(i.afterOutputs)||canonical(t.outputAssetIds)!==canonical(i.afterOutputAssetIds))fail('发布核定的节点输出或资产引用已变化');
        if(i.groupScope!==undefined&&groupScope(expected,t,i.operation,false)!==i.groupScope||canonical(manualContext(expected,t,false))!==canonical(i.manualCompletion!.context))fail('发布核定的实际作用域已变化');
        if(ports.producerSignature(expected,t)!==i.producerSignature||ports.protectedSignature(expected,t.id,i.operation)!==i.protectedSignature||ports.outputFingerprint(expected,t)!==i.afterOutputFingerprint)fail('发布核定的输入、其他任务或实际输出签名已变化');
        return {r,t,n};
      };
      const verifyFiles=async()=>{
        const {t,n}=assertCurrent();await ports.verifyContext?.(id,signal);assertCurrent();
        const [oldAsset,newAsset,sources]=await Promise.all([ports.readMediaAsset(i.oldAsset.id),ports.readMediaAsset(i.newAsset.id),ports.readProducerFiles?.(expected,t)??Promise.resolve([])]);assertCurrent();
        if(canonical(mediaProof(oldAsset))!==canonical(mediaProof(i.oldAsset))||canonical(mediaProof(newAsset))!==canonical(mediaProof(i.newAsset))||canonical(sources)!==canonical(i.sourceFiles??[]))fail('发布核定的媒体实际SHA、归属或输入字节已变化');
        if(!ports.readManualVideo||!i.manualCompletion?.video)fail('发布核定缺fresh视频全文件解码端口或原证明');
        // 当前仍隔离，不冒充全局committed凭证；无导演首次视频沿原generic fresh路径。
        const fresh=await ports.readManualVideo(i.newAsset.id,agentManualVideoRequest(n.data as Record<string,unknown>),assertCurrent,signal,{runId:id,taskId:i.taskId});assertCurrent();
        assertAgentManualVideoCurrent(i.manualCompletion.video,fresh,i.newAsset);agentManualMediaChecks(expected,t,n,i.newAsset,fresh);
      };
      await verifyFiles();assertCurrent();
      const at=Date.now(),auditId=i.id+':reconcile:'+crypto.randomUUID(),next:Run={...original,status:'ready',authorization:undefined,assetReplacement:{...i,phase:'committed'},events:[...original.events,{id:auditId,at,taskId:i.taskId,type:'asset-replacement-reconciliation',message:auditMessage('checking','完整后像与发布前fresh验证通过，提交后仍待复核；不重投、不增revision/attempt/调用')}]};
      let saving=false;
      try{
        saving=true;const lease={before:canonical({...original,updatedAt:undefined}),after:canonical({...next,updatedAt:undefined})};publishedReconciliationLeases.set(id,lease);try{await ports.changeRun(id,r=>{assertCurrent();if(canonical(r)!==frozen)fail('发布核定CAS原任务已变化');return next;});}finally{if(publishedReconciliationLeases.get(id)===lease)publishedReconciliationLeases.delete(id);}published=next;
        await verifyFiles();assertCurrent();
        const done={...ports.getRun(id),events:ports.getRun(id).events.map(e=>e.id===auditId?{...e,message:auditMessage('passed','完整后像、scope及提交前后媒体SHA/EOF复核通过；未重投、未新增revision/attempt/调用')}:e)};
        await ports.changeRun(id,()=>{assertCurrent();return done});published=done;assertCurrent();quarantined.delete(i.id);return ports.getRun(id).assetReplacement!;
      }catch(error){
        if(saving){verificationQuarantined.delete(i.id);quarantined.set(i.id,String(error));await ports.changeRun(id,r=>r.assetReplacement?.id!==i.id?r:{...r,status:r.status==='canceled'?'canceled':'needs_review',authorization:undefined,assetReplacement:{...r.assetReplacement,phase:'conflict'},events:r.events.map(e=>e.id===auditId?{...e,message:auditMessage('failed',String(error).slice(0,512))}:e)}).catch(saveError=>{throw Error(`${String(error)}；核定冲突保存失败：${String(saveError)}`)});}
        throw error;
      }
    });
  }
  const controller = {
    reconcilePublished,
    /** 建立并落盘prepared→一次board CAS采用当前输出→board_saved→全闭包失效+一次revision发布。不生成、不加预算。 */
    async replace(request:{runId:string;taskId:string;oldAssetId:string;newAssetId:string;reason:string;signal:AbortSignal;operation?:'adopt-current'|'complete-manual';reversesId?:string;consumers?:import('../types').AgentOutputConsumerScope;beforePrepare?:(record:AgentAssetReplacementRecord,signal:AbortSignal)=>Promise<void|((phase?:'prepared')=>void)>}){
      const x={...request};text(x.reason,1200);for(const s of [x.runId,x.taskId,x.oldAssetId,x.newAssetId])text(s);
      return locked(x.runId,async()=>{
        x.signal.throwIfAborted();
        const prior=ports.getRun(x.runId).assetReplacement;if(prior){validateAgentAssetReplacementRecord(prior);boundedHistory(prior);}
        const priorFrozen=canonical(prior),previous=prior?structuredClone(prior):undefined;
        await verifyCommitted(x.runId,x.signal);
        if(canonical(ports.getRun(x.runId).assetReplacement)!==priorFrozen)fail('验证旧采用期间完整父事务变化');
        const {r,t,n,b}=taskAndBoard(x.runId,x.taskId,x.operation,x.consumers,x);
        if(hasPendingAgentAssetReplacement(r))fail('已有资产替换待核对');
        if(x.operation==='complete-manual'&&(t.status!=='pending'||x.consumers&&!x.consumers.manualOutput||x.reversesId))fail('人工完成须明确pending与自身共享证明，不含反向事务');
        const initialImport=x.operation==='complete-manual'&&!x.consumers&&x.oldAssetId===x.newAssetId&&isAgentInitialManualMediaCandidate(r,t,n,b.edges);
        if(x.operation!=='adopt-current'&&!initialImport&&x.oldAssetId===x.newAssetId)fail('原/新资产相同');
        const assets=await Promise.all([ports.readMediaAsset(x.oldAssetId),ports.readMediaAsset(x.newAssetId)]);
        const oldAsset=mediaProof(assets[0]),newAsset=mediaProof(assets[1]);
        if(oldAsset.kind!==newAsset.kind)fail('新资产必须与原输出同kind');
        if(oldAsset.kind==='audio')fail('原runner无音频生产输出语义，不支持音频输出替换');
        const owned=oldAsset.agentRun?.runId===r.id&&oldAsset.agentRun.taskId===t.id,adopted=agentCommittedAssetReplacements(previous).find(p=>p.taskId===t.id);
        if(!initialImport&&((!owned&&(!adopted||canonical(adopted.newAsset)!==canonical(oldAsset)))||!t.outputAssetIds.includes(oldAsset.id)))fail('原输出资产不属于本run/本生产任务或原明确采用版本');
        if(r.tasks.filter(other=>other.outputAssetIds.includes(oldAsset.id)).length!==(initialImport?0:1))fail('原输出资产生成归属不唯一');
        const d=n.data as Record<string,unknown>;
        // 节点可能存 path 或 assetUrl(path) 两种形式；与collectUpstream/缩略图读取同源。
        const candidates=[...new Set([oldAsset.path,ports.sourceUrl(oldAsset.path)])];
        let liveSrc=candidates.map(src=>({src,slot:agentOutputSlotFor(t.kind,d,src)})).find(x=>x.slot);
        let sourceIdentity:import('../types').AgentOutputSourceIdentity|undefined;
        if(!liveSrc&&ports.readOutputSource){
          if(x.operation||x.consumers)fail('内联原生输出首版仅原普通单run替换，不扩大人工完成/共享范围');
          const frozenNode=canonical(n.data),frozenRun=canonical(r),assertCurrent=()=>{x.signal.throwIfAborted();if(canonical(ports.getRun(r.id))!==frozenRun||ports.getBoard().activeId!==r.boardId||canonical(ports.getBoard().nodes.find(v=>v.id===n.id)?.data)!==frozenNode)fail('读取原输出身份期间现场变化');};
          const source=await ports.readOutputSource(r,t,n,oldAsset,undefined,assertCurrent,x.signal);assertCurrent();sourceIdentity=agentOutputSourceProof(source);liveSrc={src:source.sourceExact,slot:source.slot};
        }
        if(!liveSrc)fail('原资产不是节点当前有效输出');
        const slot=liveSrc.slot!;
        const rawOutputs=agentOutputTransition(t.kind,d,slot,liveSrc.src,ports.sourceUrl(newAsset.path),x.operation),beforeOutputs=await compactAgentOutputShape(rawOutputs.before),afterOutputs=await compactAgentOutputShape(rawOutputs.after),compactOldSrc=await compactAgentOutputShape(liveSrc.src);
        let sourceEncoding=sourceIdentity||canonical(beforeOutputs)!==canonical(rawOutputs.before)||canonical(afterOutputs)!==canonical(rawOutputs.after)?'sha256-token-v1' as const:undefined;
        const manualComfyVideo=x.operation==='complete-manual'&&t.kind==='comfy'&&newAsset.kind==='video';
        const frozenRetainedOutputs=(x.operation===undefined||manualComfyVideo||initialImport)&&!x.consumers?await compactAgentOutputShape(retainedOutputs(d,beforeOutputs)):undefined;
        if(frozenRetainedOutputs!==undefined&&canonical(frozenRetainedOutputs)!==canonical(retainedOutputs(d,beforeOutputs)))sourceEncoding='sha256-token-v1';
        const affected=affectedAgentTasks(r.tasks,t.id).filter(id=>id!==t.id);
        const protectedSignature=ports.protectedSignature(r,t.id,x.operation),producerSignature=ports.producerSignature(r,t),base=canonical(protectedRun(r)),runHash=await digest(protectedRun(r));
        await verifyCommitted(x.runId,x.signal);if(canonical(ports.getRun(x.runId).assetReplacement)!==priorFrozen)fail('冻结新资产期间完整父事务变化');
        const accepted=agentCommittedAssetReplacements(previous).find(p=>p.taskId===t.id);
        if(accepted&&!agentAssetReplacementSuperseded(r,accepted)&&(canonical(accepted.newAsset)!==canonical(oldAsset)||canonical(accepted.afterOutputAssetIds)!==canonical(t.outputAssetIds)))fail('正消费输出与最近committed采用不一致，不能洗过旧凭证');
        const i:AgentAssetReplacementRecord={...(x.operation?{operation:x.operation}:{}),schemaVersion:1,id:crypto.randomUUID(),runId:r.id,boardId:r.boardId,taskId:t.id,targetNodeId:t.nodeId,phase:'prepared',baseRevision:r.revision,runHash,protectedSignature,producerSignature,outputKind:oldAsset.kind as 'image'|'video',slot,beforeOutputs,afterOutputs,beforeOutputAssetIds:[...t.outputAssetIds],afterOutputAssetIds:initialImport?[newAsset.id]:t.outputAssetIds.map(id=>id===oldAsset.id?newAsset.id:id),affected,...(sourceIdentity?{sourceIdentity}:{}),...(sourceEncoding?{sourceEncoding}:{}),oldSrc:compactOldSrc,newSrc:ports.sourceUrl(newAsset.path),oldAsset,newAsset,reason:x.reason,preparedAt:Date.now(),...(previous?{previous}:{}),...(x.reversesId!==undefined?{reversesId:x.reversesId}:{})};
        if(frozenRetainedOutputs!==undefined)i.retainedOutputs=frozenRetainedOutputs;
        i.groupScope=groupScope(r,t,x.operation,false,x.consumers);
        if(x.operation==='adopt-current'&&(!x.consumers?.currentOutput||x.oldAssetId!==x.newAssetId||ports.producerSignature(r,t)!==t.inputSignature||ports.outputFingerprint(r,t)!==t.outputFingerprint))fail('同步当前产物缺完整显式范围或原完成输入/输出指纹');
        if(x.consumers?.groupOutputs||x.operation==='adopt-current'||x.operation==='complete-manual'){if(!ports.projectOutputFingerprint)fail('组输出缺少原只读发布投影');i.afterOutputFingerprint=ports.projectOutputFingerprint(r,t,rawOutputs.after);}
        // 原组宿主先预测发布；人工图片的原输入/工程检查必须在同一次预测前就绪。
        const earlyManualImage=x.operation==='complete-manual'&&newAsset.kind==='image'&&!!x.consumers?.groupOutputs;
        if(earlyManualImage){i.sourceFiles=await ports.readProducerFiles?.(r,t)??[];i.manualCompletion={schemaVersion:1,beforeStatus:'pending',inputSignature:producerSignature,outputFingerprint:i.afterOutputFingerprint!,inputFiles:structuredClone(i.sourceFiles??[]),media:structuredClone(newAsset),context:manualContext(r,t,false,x.consumers),checks:agentManualMediaChecks(r,t,n,newAsset),reason:i.reason,preparedAt:i.preparedAt};}
        i.sharedOutput=await ports.captureConsumers?.(x.consumers,r,t,rawOutputs.after,i);
        if(x.consumers&&!i.sharedOutput)fail('缺少原同板消费者持久入口，不能单run冒认集合');
        if(!earlyManualImage)i.sourceFiles=await ports.readProducerFiles?.(r,t)??[];
        let manualVideo:import('../types').AgentManualVideoCompletionProof|undefined;
        if(x.operation==='complete-manual'&&newAsset.kind==='video'){
          if(!isAgentManualSingleVideoNode(t,n)||t.kind==='videoGen'&&slot.field!=='resultUrl'||t.kind==='comfy'&&(slot.field!=='videoResults'||x.consumers||r.directorBinding)||!ports.readManualVideo||x.consumers&&(!x.consumers.manualOutput||x.consumers.currentOutput||x.consumers.transitive||x.consumers.groupOutputs||r.directorBinding))fail('人工视频仅唯一videoGen或顶层Comfy单视频槽；Comfy暂不含共享/导演/混合输出');
          const current=()=>{x.signal.throwIfAborted();const live=taskAndBoard(r.id,t.id,x.operation,x.consumers);if(canonical(protectedRun(live.r))!==base||ports.producerSignature(live.r,live.t)!==producerSignature||canonical(liveOutputs(live.n,i))!==canonical(beforeOutputs))fail('完整视频检查期间原任务/输入/版本/输出变化');};current();manualVideo=await ports.readManualVideo(newAsset.id,agentManualVideoRequest(d),current,x.signal,{runId:r.id,taskId:t.id});current();
        }
        if(x.operation==='complete-manual'&&!earlyManualImage)i.manualCompletion={...(initialImport?{initialImport:true}:{}),schemaVersion:1,beforeStatus:'pending',inputSignature:producerSignature,outputFingerprint:i.afterOutputFingerprint!,inputFiles:structuredClone(i.sourceFiles??[]),media:structuredClone(newAsset),context:manualContext(r,t,false,x.consumers),...(manualVideo?{video:manualVideo}:{}),checks:agentManualMediaChecks(r,t,n,newAsset,manualVideo),reason:i.reason,preparedAt:i.preparedAt};
        if(accepted&&agentAssetReplacementSuperseded(r,accepted))i.sourceAttemptId=t.attempts[t.attempts.length-1].id;
        validateAgentAssetReplacementRecord(i);
        if(canonical(protectedRun(ports.getRun(r.id)))!==base)fail('冻结资产期间账本已变化');
        await guard(i,x.signal,'before',false);
        let confirmPreview:void|((phase?:'prepared')=>void)=undefined;
        if(x.beforePrepare){confirmPreview=await x.beforePrepare(structuredClone(i),x.signal);await guard(i,x.signal,'before',false);}
        await ports.changeRun(r.id,current=>{syncGuard(i,x.signal,'before',false);confirmPreview?.();if(hasPendingAgentAssetReplacement(current))fail('已有资产替换待核对');return {...current,status:'paused',authorization:undefined,assetReplacement:structuredClone(i)};});
        await guard(i,x.signal,'before');
        confirmPreview?.('prepared');
        syncGuard(i,x.signal,'before');
        replaceOutputs(i);
        await stage(i,'output_applied',x.signal);
        return finish(i,x.signal);
      },!x.operation&&!x.consumers?x:undefined);
    },
    async inspect(id:string):Promise<{position:'before'|'after'|'conflict'|'committed'|'abandoned';record:AgentAssetReplacementRecord;reason?:string}>{
      const raw=ports.getRun(id).assetReplacement;if(!raw)fail('没有待核对资产替换');validateAgentAssetReplacementRecord(raw);const i=structuredClone(raw);
      if(i.phase==='conflict'||quarantined.has(i.id)&&!verificationQuarantined.has(i.id))return {position:'conflict',record:i,reason:quarantined.get(i.id)??'已发布版本的保存边界失效，须人工核对'};
      if(i.phase==='committed'||i.phase==='abandoned'){try{await verifyCommitted(id,new AbortController().signal);return {position:i.phase,record:i};}catch(e){return {position:'conflict',record:i,reason:String(e)};}}
      await primeOutputSources(i,new AbortController().signal);
      const b=ports.getBoard(),n=b.nodes.find(n=>n.id===i.targetNodeId),actual=n?canonical(liveOutputs(n,i)):undefined;
      const position=(i.operation==='adopt-current'||i.manualCompletion?.initialImport)&&actual===canonical(i.afterOutputs)&&['output_applied','board_saved'].includes(i.phase)?'after':actual===canonical(i.beforeOutputs)?'before':actual===canonical(i.afterOutputs)?'after':'conflict';
      if(position==='conflict')return {position,record:i,reason:'目标节点输出冲突'};
      try{await guard(i,new AbortController().signal,position);return {position,record:i};}catch(e){return {position:'conflict',record:i,reason:String(e)};}
    },
    verifyCommitted,
    /** 沿原事务继续：before可补一次CAS后续接；after继续落盘发布；abandon仅限尚未应用输出。重复恢复不新增记录。 */
    async recover(id:string,action:'finish'|'abandon',signal:AbortSignal){
      const original=ports.getRun(id).assetReplacement;
      return locked(id,async()=>{
        signal.throwIfAborted();const state=await controller.inspect(id),i=state.record;
        if(state.position==='conflict')fail(`资产替换现场冲突或变化：${state.reason}`);
        if(state.position==='committed'||state.position==='abandoned')return i;
        if(action==='finish'){
          if(state.position==='before'){await guard(i,signal,'before');syncGuard(i,signal,'before');replaceOutputs(i);}
          if(i.phase==='prepared')await stage(i,'output_applied',signal);
          return finish(i,signal);
        }
        if(action!=='abandon'||state.position!=='before')fail('应用输出后不能自动回滚用户画布，请人工核对');
        await guard(i,signal,'before');
        await ports.changeRun(id,r=>{syncGuard(i,signal,'before');return {...r,status:'paused',authorization:undefined,assetReplacement:{...i,phase:'abandoned',finishedAt:Date.now()}};});
        return ports.getRun(id).assetReplacement!;
      },original?isolationTarget(original):undefined);
    },
  };
  return controller;
}
