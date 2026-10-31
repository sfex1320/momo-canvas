import type {AgentRuntimeRun,AgentAssetReplacementRecord,AgentGroupForeignScope,AgentGroupForeignFile,AgentGroupOutputRebinding,AppNode,AgentInputRebindEdge} from '../types';
import {useAgentRuns} from './store';import {useBoard} from '../stores/boardStore';import {useAssets} from '../stores/assetStore';
import {agentOutputScopeForProof} from './outputConsumers';
import {assetUrl} from '../services/assetFiles';import {agentFingerprint} from './fingerprint';
import {agentPublishedAssetReplacementRun} from './assetReplacement';import {agentOutputConsumerState,agentGroupCascadeProjection,validateAgentGroupCascadeRecord} from './outputConsumerReceipts';
import {agentForeignGroupSourceScope} from './foreignGroupScope';import {agentEffectiveGroupInputs} from './groupOutputBindings';
import {readAgentGroupForeignFiles,readAgentGroupForeignFilesForOutput,assertAgentGroupForeignSources,assertAgentForeignGroupMediaOwner} from './groupInputHost';
import {readAgentReplacementMedia} from './assetReplacementHost';
type Board={activeId:string;nodes:AppNode[];edges:AgentInputRebindEdge[]};
const same=(a:unknown,b:unknown)=>agentFingerprint(a)===agentFingerprint(b),scopes=(r:AgentRuntimeRun)=>r.tasks.flatMap(t=>t.groupInputs?.bindings.flatMap(b=>b.foreignScope?[b.foreignScope]:[])??[]);
function fail(s:string):never{throw Error('组输出采用：'+s)}
/** 预测与真实发布共用原投影；不为计算签名临时改真实节点或真实账本。 */
function project(i:AgentAssetReplacementRecord){
 const shared=i.sharedOutput;if(shared?.scope.groupOutputs?.cascade){const p=agentGroupCascadeProjection(i);return{...p,rows:p.rows.filter(r=>r.changes.length).map(r=>({...r,beforeFiles:agentEffectiveGroupInputs(r.before).foreignFiles}))}}if(!shared?.scope.groupOutputs||!i.afterOutputFingerprint)fail('缺原完整组输出意图或实际指纹预测');
 const beforeOwner={...shared.ownerBefore,...(i.previous?{assetReplacement:i.previous}:{})},beforeRuns=useAgentRuns.getState().runs.map(r=>r.id===i.runId?beforeOwner:shared.beforePeers.find(p=>p.id===r.id)??r),raw=useBoard.getState(),beforeBoard:Board={activeId:raw.activeId!,nodes:raw.nodes.map(n=>n.id===i.targetNodeId?{...n,data:{...n.data,...i.beforeOutputs}}:n),edges:raw.edges},afterBoard:Board={...beforeBoard,nodes:beforeBoard.nodes.map(n=>n.id===i.targetNodeId?{...n,data:{...n.data,...i.afterOutputs}}:n)};
 if(shared.scope.manualOutput&&(!same(agentOutputScopeForProof(beforeRuns,beforeBoard,shared.scope,agentFingerprint),shared.scope)||i.operation!=='complete-manual'))fail('人工组原pending/只读上下文已变化');
 const stripped={...i,sharedOutput:{...shared,groupRebindings:undefined}},terminal={...stripped,phase:'committed' as const,finishedAt:i.preparedAt},afterOwner=agentPublishedAssetReplacementRun(beforeOwner,terminal,i.afterOutputFingerprint,i.preparedAt),afterRuns=beforeRuns.map(r=>r.id===i.runId?afterOwner:shared.beforePeers.some(p=>p.id===r.id)?agentOutputConsumerState(r,terminal):r),rows:Array<{before:AgentRuntimeRun;changes:AgentGroupOutputRebinding['changes'];beforeFiles:AgentGroupForeignFile[]}>=[];
 for(const peer of shared.beforePeers){const changes:AgentGroupOutputRebinding['changes']=[];for(const binding of shared.scope.groupOutputs.bindings.filter(b=>b.runId===peer.id)){
   const task=peer.tasks.find(t=>t.id===binding.taskId),old=task?.groupInputs?.bindings.find(b=>b.groupId===binding.groupId)?.foreignScope;if(!old)fail('组出口没有原消费者明确来源');
   const next=agentForeignGroupSourceScope(afterRuns,afterBoard,{consumerRunId:peer.id,consumerTaskId:binding.taskId,consumerRevision:peer.revision+1,...(old.consumerGroupSignature!==undefined?{consumerGroupSignature:old.consumerGroupSignature}:{}),groupId:binding.groupId,foreign:old.foreignSources.map(s=>({runId:s.runId,taskId:s.taskId,nodeId:s.nodeId,revision:s.runId===i.runId?afterOwner.revision:s.revision}))},agentFingerprint);
   changes.push({taskId:binding.taskId,groupId:binding.groupId,before:structuredClone(old),after:next});
  }if(changes.length)rows.push({before:peer,changes,beforeFiles:agentEffectiveGroupInputs(peer).foreignFiles});
 }
 return{beforeRuns,beforeBoard,afterRuns,afterBoard,rows};
}
/** 全部foreign媒体重读真实原图库；仅目标新媒体按原明确采用的实际新证明授权。 */
async function readProjectedFiles(i:AgentAssetReplacementRecord,nextScopes:AgentGroupForeignScope[],runs:AgentRuntimeRun[]):Promise<AgentGroupForeignFile[]>{
 const result:AgentGroupForeignFile[]=[],seen=new Set<string>();let bytes=0;
 for(const scope of nextScopes)for(const source of scope.foreignSources)for(const src of new Set([...source.images,...source.videos])){
  const assets=useAssets.getState().items.filter(a=>!a.deletedAt&&source.outputAssetIds.includes(a.id)&&(a.path===src||assetUrl(a.path)===src));if(assets.length!==1)fail('新组来源没有唯一实际图库ID');const asset=await readAgentReplacementMedia(assets[0].id),owner=runs.find(r=>r.id===source.runId),task=owner?.tasks.find(t=>t.id===source.taskId);if(!owner||!task)fail('新组来源任务消失');
  if(source.runId===i.runId&&source.taskId===i.taskId&&asset.id===i.newAsset.id){if(!same(asset,i.newAsset))fail('目标新媒体实际SHA/归属不同于原意图');}
  else assertAgentForeignGroupMediaOwner(owner,task,asset);
  if(source.images.includes(src)?asset.kind!=='image':asset.kind!=='video')fail('新组媒体类型错位');const key=JSON.stringify([source.runId,source.taskId,source.nodeId,asset.id]);if(seen.has(key))continue;seen.add(key);if(seen.size>64)fail('组输出文件超过64份');
  const {stat}=await import('@tauri-apps/plugin-fs'),file=await stat(asset.path);if(!file.isFile||file.size<=0||(bytes+=file.size)>256*1024*1024)fail('组输出文件为空或超过有界读取');result.push({runId:source.runId,taskId:source.taskId,nodeId:source.nodeId,revision:source.revision,asset,byteLength:file.size});
 }
 return result.sort((a,b)=>JSON.stringify([a.runId,a.taskId,a.nodeId,a.asset.id]).localeCompare(JSON.stringify([b.runId,b.taskId,b.nodeId,b.asset.id])));
}
export async function captureAgentGroupOutputRebindings(i:AgentAssetReplacementRecord):Promise<AgentGroupOutputRebinding[]>{
 const p=project(i),result:AgentGroupOutputRebinding[]=[];
 for(const row of p.rows){const actual=await (i.sharedOutput?.scope.groupOutputs?.cascade||i.operation==='complete-manual'&&i.sharedOutput?.scope.manualOutput&&i.sharedOutput.scope.groupOutputs?.bindings.length?readAgentGroupForeignFilesForOutput:readAgentGroupForeignFiles)(row.before);if(!same(actual,row.beforeFiles))fail('原外部来源字节/归属不同于最近有效凭证');const nextScopes=scopes(row.before).map(s=>row.changes.find(c=>c.taskId===s.consumerTaskId&&c.groupId===s.groupId)?.after??s),afterFiles=await readProjectedFiles(i,nextScopes,p.beforeRuns);result.push({runId:row.before.id,changes:row.changes,beforeFiles:row.beforeFiles,afterFiles,...('sourceAdvances' in row?{sourceAdvances:row.sourceAdvances as import('../types').AgentGroupSourceAdvance[]}:{})});}
 assertAgentGroupOutputRebindings({...i,sharedOutput:{...i.sharedOutput!,groupRebindings:result}});return result;
}
/** 原每阶段同步守卫中重算完整来源版本与新task/节点语义，不能只检查回执字符串。 */
export function assertAgentGroupOutputRebindings(i:AgentAssetReplacementRecord){
 if(!i.sharedOutput?.scope.groupOutputs)return;if(i.sharedOutput.scope.groupOutputs.cascade&&i.sharedOutput.groupRebindings)validateAgentGroupCascadeRecord(i);const p=project(i),rows=i.sharedOutput.groupRebindings;if(!rows||rows.length!==p.rows.length)fail('缺完整组绑定镜像');
 for(const row of p.rows){const actual=rows.find(r=>r.runId===row.before.id);if(!actual||!same(actual.changes,row.changes)||!same(actual.beforeFiles,row.beforeFiles))fail('组绑定镜像不属于原消费者/预测发布版本');}
}
export async function verifyAgentGroupOutputFiles(i:AgentAssetReplacementRecord,signal:AbortSignal){
 if(!i.sharedOutput?.scope.groupOutputs)return;assertAgentGroupOutputRebindings(i);const proofs=new Map<string,AgentGroupForeignFile>();for(const row of i.sharedOutput.groupRebindings??[])for(const f of [...row.beforeFiles,...row.afterFiles]){const old=proofs.get(f.asset.id);if(old&&!same({asset:old.asset,byteLength:old.byteLength},{asset:f.asset,byteLength:f.byteLength}))fail('同ID组来源字节证据冲突');proofs.set(f.asset.id,f);}
 for(const proof of proofs.values()){signal.throwIfAborted();const actual=await readAgentReplacementMedia(proof.asset.id),{stat}=await import('@tauri-apps/plugin-fs'),file=await stat(actual.path);signal.throwIfAborted();if(!same(actual,proof.asset)||file.size!==proof.byteLength)fail('原/新组来源实际SHA或元数据变化');assertAgentGroupOutputRebindings(i);}
}
export function verifyAgentPublishedGroupOutputBindings(i:AgentAssetReplacementRecord){if(!i.sharedOutput?.scope.groupOutputs)return;if(i.sharedOutput.scope.groupOutputs.cascade){validateAgentGroupCascadeRecord(i);return;}for(const row of i.sharedOutput.groupRebindings??[]){const peer=useAgentRuns.getState().runs.find(r=>r.id===row.runId);if(!peer)fail('原组消费者消失');assertAgentGroupForeignSources(peer);}}
