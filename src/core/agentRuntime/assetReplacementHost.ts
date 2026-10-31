import type {AgentAssetReplacementMedia,AgentRuntimeRun,AgentRuntimeTask,AgentAssetReplacementRecord,AgentOutputConsumerScope} from '../types';
import {useBoard} from '../stores/boardStore';
import {useAssets} from '../stores/assetStore';
import {assetUrl,fetchBytes,localAssetPath} from '../services/assetFiles';
import {imageDims} from '../imageInfo';
import {readVideoMetadata} from '../videoEdit';
import {agentFingerprint} from './models';
import {agentTaskConfiguration,agentTaskOutputFingerprint} from './bridge';
import {collectUpstream} from '../runner';
import {useAgentRuns} from './store';
import {affectedAgentTasks} from './plan';
import {hashDataUrl} from '../utils';
import {agentGroupOutputConsumers} from './groupInputs';
import {agentManualMediaGroupContext} from './groupedOutputConsumers';
import {validateAgentAssetReplacementRecord} from './assetReplacement';
import {isAgentManualSingleImageNode,isAgentManualSingleVideoNode} from './manualVideoCompletion';
/** 生产者原媒体输入的持久字节凭证；不把URI/metadata不变误当文件不变。 */
export async function readAgentReplacementSources(run:AgentRuntimeRun,task:AgentRuntimeTask):Promise<NonNullable<AgentAssetReplacementRecord['sourceFiles']>>{
 const localPathKey=(value:string)=>{if(/^file:/i.test(value)){try{const u=new URL(value);if(u.hostname&&u.hostname.toLowerCase()!=='localhost')return null;}catch{return null;}}const p=localAssetPath(value);if(p===null)return null;return /^[a-zA-Z]:[\\/]/.test(p)||/^\\\\/.test(p)?p.replace(/\\/g,'/').replace(/^[A-Z]:/,drive=>drive.toLowerCase()):p;};
 const before=agentTaskConfiguration(run,task),up=collectUpstream(task.nodeId),sources=[...new Set([...up.images,...up.videos,...up.audios])],proof:NonNullable<AgentAssetReplacementRecord['sourceFiles']>=[];if(sources.length>32)throw Error('媒体输入超过32份有界校验上限');
 const {stat}=await import('@tauri-apps/plugin-fs');let total=0;
 for(const src of sources){
  if(agentTaskConfiguration(run,task)!==before)throw Error('读取生产者输入期间配置变化');const sourcePath=localPathKey(src),matches=useAssets.getState().items.filter(a=>!a.deletedAt&&localAssetPath(a.path)&&(src===a.path||src===assetUrl(a.path)||sourcePath!==null&&sourcePath===localPathKey(a.path)||src.startsWith('data:')&&a.contentHash===hashDataUrl(src)));if(matches.length!==1)throw Error('原媒体输入没有唯一的本地资产归属，保留待核对');
  const a=matches[0],identity=agentFingerprint(a),s=await stat(a.path);if(!s.isFile||s.size<=0||s.size>128*1024*1024||(total+=s.size)>256*1024*1024)throw Error('原媒体输入为空或超过有界读取上限');const {bytes}=await fetchBytes(a.path),after=await stat(a.path);if(bytes.byteLength!==s.size||after.size!==s.size||after.mtime?.getTime()!==s.mtime?.getTime()||agentFingerprint(useAssets.getState().items.find(x=>x.id===a.id))!==identity||agentTaskConfiguration(run,task)!==before)throw Error('原媒体输入文件/归属在读取期间变化');
  const hash=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(b).buffer)),n=>n.toString(16).padStart(2,'0')).join(''),sha256=await hash(bytes);if(src.startsWith('data:')&&await hash((await fetchBytes(src)).bytes)!==sha256)throw Error('节点内联输入与原图库文件实际字节不一致');
  if(!proof.some(p=>p.assetId===a.id))proof.push({assetId:a.id,path:a.path,sha256,byteLength:bytes.byteLength});
 }
 if(agentTaskConfiguration(run,task)!==before)throw Error('原输入配置变化');return proof;
}
/** 重读本地媒体真实字节及解码元数据；不修改原图库归属。 */
export async function readAgentReplacementMedia(id:string):Promise<AgentAssetReplacementMedia>{
 const read=()=>{const a=useAssets.getState().items.find(a=>a.id===id&&!a.deletedAt);if(!a||!['image','video'].includes(a.kind)||!localAssetPath(a.path))throw Error('请选择未删的本地图片或视频资产；当前Agent未开放音频生产任务');return structuredClone(a)};
 const original=read(),signature=agentFingerprint(original),guard=()=>{if(agentFingerprint(read())!==signature)throw Error('读取期间资产或其归属变化')};
 const {stat}=await import('@tauri-apps/plugin-fs');guard();const before=await stat(original.path);guard();
 if(!before.isFile||before.size<=0||before.size>128*1024*1024)throw Error('媒体文件为空或超过128MiB读取上限');
 const {bytes,mime}=await fetchBytes(original.path);guard();const after=await stat(original.path);guard();if(bytes.byteLength!==before.size||after.size!==before.size||before.mtime?.getTime()!==after.mtime?.getTime())throw Error('读取期间媒体文件变化');
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),x=>x.toString(16).padStart(2,'0')).join('');guard();
 // 旧视频采用回执只冻结durationSec；不补写像素字段改变原凭证的逐字段身份。
 const url=URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:mime}));try{const meta=original.kind==='image'?await imageDims(url):await readVideoMetadata(url);guard();if(!meta)throw Error('媒体无法解码');const last=await stat(original.path);guard();if(last.size!==before.size||last.mtime?.getTime()!==before.mtime?.getTime())throw Error('解码期间文件变化');return{id:original.id,kind:original.kind as 'image'|'video',path:original.path,sha256,...('durationSec' in meta?{durationSec:meta.durationSec}:{width:meta.w,height:meta.h}),boardId:original.boardId,nodeId:original.nodeId,agentRun:original.agentRun,director:original.director,lineage:original.lineage}}finally{URL.revokeObjectURL(url)}
}
/** 采用期间冻结全部其他任务的配置与产物。终态复用只核原生产者/媒体，允许下游正常重跑。 */
export function agentReplacementProtectedSignature(run:AgentRuntimeRun,taskId:string,scope?:AgentOutputConsumerScope){
 const board=useBoard.getState(),producer=run.tasks.find(t=>t.id===taskId);if(!producer)throw Error('生产任务不存在');
 const closure=new Set(affectedAgentTasks(run.tasks,taskId)),ownNodes=new Set(run.tasks.map(t=>t.nodeId)),external=board.edges.filter(e=>closure.has(run.tasks.find(t=>t.nodeId===e.source)?.id??'')&&!ownNodes.has(e.target));
 if(scope){
  // scope只由原runtime持锁操作传入；完整版本/上下文证明仍由原replacer每阶段复核。
  const edgeKey=(e:AgentOutputConsumerScope['edges'][number])=>JSON.stringify([e.id,e.source,e.target,e.sourceHandle??'out',e.targetHandle??'in']),expected=scope.edges.filter(e=>ownNodes.has(e.source)&&!ownNodes.has(e.target));
  if(scope.schemaVersion!==1||scope.boardId!==board.activeId||scope.boardId!==run.boardId||scope.producerRunId!==run.id||scope.producerTaskId!==taskId||scope.producerNodeId!==producer.nodeId||new Set(scope.participants.map(p=>p.runId)).size!==scope.participants.length||!scope.participants.some(p=>p.runId===run.id)||external.length!==expected.length||external.some(e=>!expected.some(p=>edgeKey(p)===edgeKey(e))))throw Error('输出消费者范围与原生产者/实际出口不符');
  for(const e of external){const owners=useAgentRuns.getState().runs.filter(r=>r.applied&&r.boardId===run.boardId).flatMap(r=>r.tasks.filter(t=>t.nodeId===e.target).map(t=>({r,t})));if(owners.length!==1||!scope.consumers.some(c=>c.runId===owners[0].r.id&&c.taskId===owners[0].t.id)||!scope.participants.some(p=>p.runId===owners[0].r.id&&p.affectedTaskIds.includes(owners[0].t.id)))throw Error('输出消费者范围缺少唯一原任务归属');}
 }else if(external.length)throw Error('有未纳入原任务的手动消费者，先明确其影响范围');
 for(const t of run.tasks.filter(t=>closure.has(t.id)))agentGroupOutputConsumers(run,board,t.nodeId,scope?.groupOutputs&&scope.producerTaskId===t.id?{scope,runs:useAgentRuns.getState().runs}:undefined);
 const outputIds=new Set(run.tasks.find(t=>t.id===taskId)?.outputAssetIds??[]),paths=useAssets.getState().items.filter(a=>outputIds.has(a.id)).flatMap(a=>[a.path,assetUrl(a.path)]);
 for(const r of useAgentRuns.getState().runs.filter(r=>r.id!==run.id&&r.boardId===run.boardId))for(const t of r.tasks){const up=collectUpstream(t.nodeId);if([...up.images,...up.videos,...up.audios].some(p=>paths.includes(p))&&!scope?.participants.some(p=>p.runId===r.id&&p.affectedTaskIds.includes(t.id)))throw Error('另一个原run也消费当前资产，不能静默扩大采用范围');}
 return agentFingerprint({edges:board.edges,tasks:run.tasks.filter(t=>t.id!==taskId).map(t=>[t.id,t.nodeId,t.dependsOn,t.inputs,agentTaskConfiguration(run,t),agentTaskOutputFingerprint(run,t)])});
}

/** 明确人工完成的事务内保护；未采用物理组目标仅冻结，不清边或写消费者context。 */
export function agentManualReplacementProtectedSignature(run:AgentRuntimeRun,taskId:string,scope?:AgentOutputConsumerScope){
 const board=useBoard.getState(),runs=useAgentRuns.getState().runs,task=run.tasks.find(t=>t.id===taskId);if(!task)throw Error('原人工完成任务缺失');
 const context=agentManualMediaGroupContext(runs,board,run.id,taskId,agentFingerprint,false,scope);if(scope?.manualOutput)return agentReplacementProtectedSignature(run,taskId,scope);const closure=new Set(affectedAgentTasks(run.tasks,taskId)),own=new Set(run.tasks.map(t=>t.nodeId));
 if(board.edges.some(e=>closure.has(run.tasks.find(t=>t.nodeId===e.source)?.id??'')&&!own.has(e.target)))throw Error('人工完成含未支持的直接跨run出口');
 for(const t of run.tasks.filter(t=>closure.has(t.id)&&t.id!==taskId))agentGroupOutputConsumers(run,board,t.nodeId);
 const outputIds=new Set(task.outputAssetIds),paths=useAssets.getState().items.filter(a=>outputIds.has(a.id)).flatMap(a=>[a.path,assetUrl(a.path)]);
 // 独立节点首次采用不改原文件；旧来源节点恰好引用同一文件，不构成本节点的下游。
 const record=run.assetReplacement,node=board.nodes.find(n=>n.id===task.nodeId),isolatedInitial=record?.phase==='committed'&&record.operation==='complete-manual'&&record.manualCompletion?.initialImport===true&&record.taskId===taskId&&record.targetNodeId===task.nodeId&&run.revision===record.baseRevision+1&&task.status==='succeeded'&&!task.attempts.length&&!task.inputs.length&&!task.dependsOn.length&&!task.groupInputs&&!run.directorBinding&&!run.designBinding&&task.outputAssetIds.length===1&&task.outputAssetIds[0]===record.newAsset.id&&!!node&&(record.outputKind==='image'?isAgentManualSingleImageNode(task,node):isAgentManualSingleVideoNode(task,node))&&!node.parentId&&!board.edges.some(e=>e.source===node.id||e.target===node.id)&&!run.tasks.some(t=>t.id!==taskId&&(t.dependsOn.includes(taskId)||t.inputs.includes(node.id)));
 if(isolatedInitial)validateAgentAssetReplacementRecord(record);
 if(!isolatedInitial)for(const r of runs.filter(r=>r.id!==run.id&&r.boardId===run.boardId))for(const t of r.tasks){const up=collectUpstream(t.nodeId);if([...up.images,...up.videos,...up.audios].some(p=>paths.includes(p))&&!context.unadoptedConsumers.some(c=>c.runId===r.id&&c.taskId===t.id&&c.nodeId===t.nodeId))throw Error('人工完成还有未声明的实际外部媒体消费者');}
 return agentFingerprint({edges:board.edges,tasks:run.tasks.filter(t=>t.id!==taskId).map(t=>[t.id,t.nodeId,t.dependsOn,t.inputs,agentTaskConfiguration(run,t),agentTaskOutputFingerprint(run,t)])});
}

/** 明确人工videoGen专用fresh全文件解码；不改变旧readMedia返回字段或旧媒体身份。 */
export async function readAgentManualReplacementVideo(id:string,request:import('../types').AgentManualVideoCompletionProof['request'],assertCurrent:()=>void,signal:AbortSignal,owner?:{runId:string;taskId:string;committedRecordId?:string}):Promise<import('../types').AgentManualVideoCompletionProof>{
 const read=()=>{const a=useAssets.getState().items.find(a=>a.id===id&&!a.deletedAt);if(!a||a.kind!=='video'||!localAssetPath(a.path))throw Error('人工视频须唯一未删除本地图库视频');return a};
 // 内部旧终态复验须由原32层完整链授权，不能仅凭caller布尔跳当前导演门。
 const committedGeneric=()=>{if(owner?.committedRecordId===undefined)return undefined;const run=useAgentRuns.getState().runs.find(r=>r.id===owner.runId),seen=new Set<AgentAssetReplacementRecord>(),ids=new Set<string>();let match:AgentAssetReplacementRecord|undefined;for(let r=run?.assetReplacement;r;r=r.previous){if(seen.has(r)||ids.has(r.id)||seen.size>=32)throw Error('原人工视频终态链循环/重复或超过32层');seen.add(r);ids.add(r.id);if(r.id===owner.committedRecordId)match=r;}const task=run?.tasks.find(t=>t.id===owner.taskId);if(!match||match.phase!=='committed'||match.operation!=='complete-manual'||match.runId!==owner.runId||match.boardId!==run?.boardId||match.taskId!==owner.taskId||match.targetNodeId!==task?.nodeId||match.newAsset.id!==id||match.manualCompletion?.media.id!==id||!match.manualCompletion.video||match.manualCompletion.video.director||match.manualCompletion.video.directorMedia)throw Error('仅同任务/资产的原committed无导演人工视频可复验generic证明');return match;};
 const genericRecord=committedGeneric(),genericSignature=genericRecord?agentFingerprint(genericRecord):undefined;
 const directorHost=!genericRecord&&owner&&useAgentRuns.getState().runs.find(r=>r.id===owner.runId)?.directorBinding?await import('./directorBridge'):undefined,director=directorHost?.agentManualDirectorVideoProof;
 const proof=director&&owner?director(owner.runId,owner.taskId):undefined,directorCurrent=directorHost&&owner?directorHost.agentManualDirectorVideoGuard(owner.runId,owner.taskId):undefined;
 const original=structuredClone(read()),identity=agentFingerprint(original),guard=()=>{signal.throwIfAborted();assertCurrent();if(agentFingerprint(read())!==identity)throw Error('完整解码期间视频资产身份变化');if(genericRecord&&agentFingerprint(committedGeneric())!==genericSignature)throw Error('完整解码期间原generic视频完整终态凭证变化');directorCurrent?.();if(proof&&director&&owner&&agentFingerprint(director(owner.runId,owner.taskId))!==agentFingerprint(proof))throw Error('完整解码期间人工导演原稿/采用/交付证明变化')};guard();
 const {readAgentFullVideoDecode}=await import('./videoDecodeHost');guard();const value=await readAgentFullVideoDecode(original.path,guard,signal);guard();const directorMedia=proof?await (await import('../directorQuality')).probeAsset(id):undefined;guard();if(proof&&!directorMedia)throw Error('人工导演视频缺实际probeAsset工程报告');return{schemaVersion:1,request:structuredClone(request),metadata:structuredClone(value.meta),fullDecode:structuredClone(value.proof),...(proof?{director:proof,directorMedia:structuredClone(directorMedia!)}:{})};
}
