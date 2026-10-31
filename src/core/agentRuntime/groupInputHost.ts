import type {AgentRuntimeRun,AgentRuntimeTask,AgentGroupInputAdoptionRecord,AgentGroupForeignSelection,AgentGroupForeignScope,AgentGroupForeignFile,AgentAssetReplacementMedia,AgentOutputConsumerScope} from '../types';
import {useBoard} from '../stores/boardStore';
import {useAssets} from '../stores/assetStore';
import {useComfy} from '../stores/comfyStore';
import {assetUrl} from '../services/assetFiles';
import {semanticSignature} from '../canvasTask/plan';
import {agentFingerprint,agentModelsSignature} from './models';
import {agentGroupOutputConsumers} from './groupInputs';
import {agentOutputGroupScope} from '../canvasTask/outputGroupScope';
import {readAgentReplacementMedia,readAgentReplacementSources} from './assetReplacementHost';
import {useAgentRuns} from './store';
import {agentForeignGroupSourceScope,assertAgentForeignGroupSourceScopeCurrent,agentForeignConsumerGroupSignature,assertAgentForeignGroupInvalidationCurrent} from './foreignGroupScope';
import {agentCommittedAssetReplacements,agentAssetReplacementSuperseded,assertAgentAssetReplacementReady} from './assetReplacement';

/** 物理组/边与原模型/模板冻结；只存指纹，不把媒体或凭据塞进新意图。 */
export function agentGroupBoardSignature(run:AgentRuntimeRun,board?:Pick<ReturnType<typeof useBoard.getState>,'activeId'|'nodes'|'edges'>){const b=board??useBoard.getState();return agentFingerprint({activeId:b.activeId,models:agentModelsSignature(),edges:b.edges,nodes:b.nodes.map(n=>[n.id,semanticSignature(n,b.edges),n.parentId,n.parentId?n.position:undefined]),templates:run.tasks.filter(t=>t.kind==='comfy').map(t=>useComfy.getState().templates.find(x=>x.id===b.nodes.find(n=>n.id===t.nodeId)?.data.templateId))})}
export function agentGroupAwareOutputScope(run:AgentRuntimeRun,task:AgentRuntimeTask,scope?:AgentOutputConsumerScope){const b=useBoard.getState(),value=agentOutputGroupScope(b,task.nodeId,agentGroupOutputConsumers(run,b,task.nodeId,scope?.groupOutputs?{scope,runs:useAgentRuns.getState().runs}:undefined));if(scope?.groupOutputs&&scope.groupOutputs.producerGroupScope!==value)throw Error('原组输出完整归属树/端口变化');return value}
/** 永久绑定的仅为显式静态上下文；组内任务可按原attempt产生新的有效输出。 */
export async function readAgentGroupContexts(run:AgentRuntimeRun):Promise<AgentGroupInputAdoptionRecord['contextFiles']>{
 const b=useBoard.getState(),ids=[...new Set(run.tasks.flatMap(t=>t.groupInputs?.bindings.flatMap(g=>g.contextNodeIds)??[]))].sort(),result:AgentGroupInputAdoptionRecord['contextFiles']=[];
 for(const id of ids){const n=b.nodes.find(n=>n.id===id);if(!n||!['image','video','prompt'].includes(n.type??''))throw Error('组静态上下文已删除或类型变化');if(n.type==='prompt')continue;const src=String(n.data.src??''),assets=useAssets.getState().items.filter(a=>!a.deletedAt&&a.kind===n.type&&(a.path===src||assetUrl(a.path)===src));if(assets.length!==1)throw Error('组静态媒体须有唯一的原本地图库归属');const before=semanticSignature(n,b.edges),asset=await readAgentReplacementMedia(assets[0].id),{stat}=await import('@tauri-apps/plugin-fs'),file=await stat(asset.path),live=useBoard.getState(),current=live.nodes.find(n=>n.id===id);if(!file.isFile||file.size<=0||live.activeId!==run.boardId||!current||semanticSignature(current,live.edges)!==before)throw Error('读取组静态文件期间原图/归属变化');result.push({nodeId:id,asset,byteLength:file.size});}
 return result;
}
/** 事务期间核对组消费者实际collectUpstream媒体，继续复用原文件SHA宿主。 */
export async function readAgentGroupSources(run:AgentRuntimeRun):Promise<AgentGroupInputAdoptionRecord['sourceFiles']>{
 const files=new Map<string,AgentGroupInputAdoptionRecord['sourceFiles'][number]>();for(const t of run.tasks.filter(t=>t.groupInputs)){for(const source of await readAgentReplacementSources(run,t)){const old=files.get(source.assetId);if(old&&agentFingerprint(old)!==agentFingerprint(source))throw Error('同一组文件在读取期间被改写');files.set(source.assetId,source);if(files.size>64)throw Error('组来源文件超过64份有界读取限制');}}
 return [...files.values()].sort((a,b)=>a.assetId.localeCompare(b.assetId));
}

const foreignScopes=(run:AgentRuntimeRun)=>run.tasks.flatMap(t=>t.groupInputs?.bindings.flatMap(b=>b.foreignScope?[b.foreignScope]:[])??[]);
const currentRuns=(run:AgentRuntimeRun)=>useAgentRuns.getState().runs.map(r=>r.id===run.id?run:r);
/** 只接受UI逐项指定的真实run/task/node/版本；原采用无新选择时沿用旧版本，不能自动升级。 */
export function agentGroupForeignScopes(run:AgentRuntimeRun,selection?:AgentGroupForeignSelection[]):AgentGroupForeignScope[]{
 const board=useBoard.getState(),seen=new Set<string>(),result:AgentGroupForeignScope[]=[];
 if(selection&&(!Array.isArray(selection)||selection.length>32||new Set(selection.map(s=>JSON.stringify([s.consumerTaskId,s.groupId]))).size!==selection.length))throw Error('外部组选择重复或超过边界');
 for(const task of run.tasks){const groups=[...new Set(board.edges.filter(e=>e.target===task.nodeId&&board.nodes.some(n=>n.id===e.source&&n.type==='group')).map(e=>e.source))].sort();
  for(const groupId of groups){const chosen=selection?.find(s=>s.consumerTaskId===task.id&&s.groupId===groupId),old=task.groupInputs?.bindings.find(b=>b.groupId===groupId)?.foreignScope,sources=selection===undefined?old?.foreignSources:chosen?.sources;
   if(!sources?.length)continue;seen.add(JSON.stringify([task.id,groupId]));result.push(agentForeignGroupSourceScope(currentRuns(run),board,{consumerRunId:run.id,consumerTaskId:task.id,consumerRevision:run.revision,...(selection!==undefined?(board.nodes.find(n=>n.id===task.nodeId)?.parentId?{consumerGroupSignature:agentForeignConsumerGroupSignature(board,task.nodeId,agentFingerprint)}:{}):(old?.consumerGroupSignature!==undefined?{consumerGroupSignature:old.consumerGroupSignature}:{})),groupId,foreign:sources.map(s=>({runId:s.runId,taskId:s.taskId,nodeId:s.nodeId,revision:s.revision}))},agentFingerprint));
  }
 }
 if(selection?.some(s=>!seen.has(JSON.stringify([s.consumerTaskId,s.groupId]))))throw Error('外部组选择不属于原真实消费者/物理入边或为空');return result;
}
/** 每个异步边界重算真实来源；消费者自身正常执行不更新外部授权。 */
export function assertAgentGroupForeignSources(run:AgentRuntimeRun){const board=useBoard.getState(),runs=currentRuns(run);for(const scope of foreignScopes(run))assertAgentForeignGroupSourceScopeCurrent(scope,runs,board,agentFingerprint);}
/** 采用过的外部图库素材仍保留原归属，须有原生产任务的精确committed证明。 */
export function assertAgentForeignGroupMediaOwner(run:AgentRuntimeRun,task:AgentRuntimeTask,media:AgentAssetReplacementMedia){
 assertAgentAssetReplacementReady(run);const adopted=agentCommittedAssetReplacements(run.assetReplacement).find(r=>r.taskId===task.id),same=(a:unknown,b:unknown)=>agentFingerprint(a)===agentFingerprint(b);
 if(adopted&&!agentAssetReplacementSuperseded(run,adopted)){
  if(!same(adopted.afterOutputAssetIds,task.outputAssetIds)||!adopted.afterOutputAssetIds.includes(media.id))throw Error('外部组产物与最近原采用回执/SHA不符');
  if(media.id===adopted.newAsset.id){if(!same(adopted.newAsset,media))throw Error('外部组产物与最近原采用回执/SHA不符');return;}
 }
 if(media.agentRun?.runId!==run.id||media.agentRun.taskId!==task.id||media.boardId!==run.boardId||media.nodeId!==task.nodeId||!Number.isSafeInteger(media.agentRun.version)||media.agentRun.version<1||media.agentRun.version>run.revision||!task.outputAssetIds.includes(media.id))throw Error('外部组媒体没有唯一原任务/节点/版本归属');
}
/** 复用原真实字节/解码宿主，不把URI或旧contentHash当文件证明。 */
export async function readAgentGroupForeignFiles(run:AgentRuntimeRun):Promise<AgentGroupForeignFile[]>{return readForeignFiles(run,false)}
/** 仅原输出失效/反向事务读旧媒体；不能作为运行器执行授权。 */
export async function readAgentGroupForeignFilesForOutput(run:AgentRuntimeRun):Promise<AgentGroupForeignFile[]>{return readForeignFiles(run,true)}
async function readForeignFiles(run:AgentRuntimeRun,invalidation:boolean):Promise<AgentGroupForeignFile[]>{
 const assertSources=(r:AgentRuntimeRun)=>{if(!invalidation){assertAgentGroupForeignSources(r);return;}for(const scope of foreignScopes(r))assertAgentForeignGroupInvalidationCurrent(scope,currentRuns(r),useBoard.getState(),agentFingerprint)};
 assertSources(run);const result:AgentGroupForeignFile[]=[],seen=new Set<string>();let bytes=0;
 for(const scope of foreignScopes(run))for(const source of scope.foreignSources)for(const src of [...new Set([...source.images,...source.videos])]){
  assertSources(run);const matches=useAssets.getState().items.filter(a=>!a.deletedAt&&['image','video'].includes(a.kind)&&source.outputAssetIds.includes(a.id)&&(a.path===src||assetUrl(a.path)===src));if(matches.length!==1)throw Error('外部组当前媒体没有唯一原图库ID/输出归属');
  const key=JSON.stringify([source.runId,source.taskId,source.nodeId,matches[0].id]);if(seen.has(key))continue;seen.add(key);if(seen.size>64)throw Error('外部组文件超过64份');
  const media=await readAgentReplacementMedia(matches[0].id);assertSources(run);const owner=useAgentRuns.getState().runs.find(r=>r.id===source.runId),task=owner?.tasks.find(t=>t.id===source.taskId);if(!owner||!task)throw Error('外部组原任务消失');assertAgentForeignGroupMediaOwner(owner,task,media);
  if(source.images.includes(src)?media.kind!=='image':media.kind!=='video')throw Error('外部组当前媒体类型错位');const {stat}=await import('@tauri-apps/plugin-fs'),file=await stat(media.path);assertSources(run);if(!file.isFile||file.size<=0||(bytes+=file.size)>256*1024*1024)throw Error('外部组文件为空或超过256MiB');
  result.push({runId:source.runId,taskId:source.taskId,nodeId:source.nodeId,revision:source.revision,asset:media,byteLength:file.size});
 }
 assertSources(run);return result.sort((a,b)=>JSON.stringify([a.runId,a.taskId,a.nodeId,a.asset.id]).localeCompare(JSON.stringify([b.runId,b.taskId,b.nodeId,b.asset.id])));
}
