/** 原节点的Codex恢复编排；模型服务不读取store，原任务ID与输入/attempt均来自实际提交快照。 */
import type {CodexOriginalRecord,CodexOriginalScope,AgentRuntimeRun,AgentRuntimeTask} from './types';
import {useBoard,flushBoards} from './stores/boardStore';
import {useSettings,resolveModelCard} from './stores/settingsStore';
import {useAssets,flushAssets,type CollectInput} from './stores/assetStore';
import {useRunTasks} from './runControl';
import {hasCanvasNodeFlight} from './canvasTask/runnerPolicy';
import {collectUpstream} from './runner';
import {fetchBytes,assetUrl} from './services/assetFiles';
import {remoteCanonical,remoteSHA} from './services/remoteSubmitGuard';
import {getAgentRun,useAgentRuns} from './agentRuntime/store';
import {agentTaskOutputFingerprint,reviewAgentOutputs,collectAgentInputAssetIds} from './agentRuntime/bridge';
import {recoverCodexOriginal} from './codexBridge';
import {agentCodexReceipt} from './agentRuntime/codexReceipt';
const transient=new Set(['status','error','progress','progressPct','rev','inputSig','history','name','result','results','picked','resultDiagnostics','fallbackModel']);
const recoveryOwners=new Set<string>();
const collectionTails=new Map<string,Promise<unknown>>();
/** 正常出图与原结果取回共用的原item收录锁；同图的其他原任务仍是独立版本。 */
export async function collectCodexOriginalImage(input:CollectInput&{codexOriginal:NonNullable<CollectInput['codexOriginal']>}){
 const request=structuredClone(input),proof=request.codexOriginal,key=JSON.stringify([proof.taskId,proof.requestSha256,proof.itemId]),sha=/^[a-f0-9]{64}$/;
 if(request.kind!=='image'||request.group||!proof.taskId||!proof.itemId||!sha.test(proof.requestSha256)||!sha.test(proof.sha256))throw Error('原Codex收录身份/类型无效，不认领资产');
 const previous=collectionTails.get(key),pending=(async()=>{await previous?.catch(()=>{});
  const raw=await fetchBytes(request.src);if(await remoteSHA(raw.bytes)!==proof.sha256)throw Error('原Codex收录图片字节与原身份不符');
  const same=(a:import('./types').AssetItem)=>a.codexOriginal?.taskId===proof.taskId&&a.codexOriginal.requestSha256===proof.requestSha256&&a.codexOriginal.itemId===proof.itemId;
  if(useAssets.getState().trash.some(same))throw Error('原结果已在回收站，不重复创建；请先在图库核对');
  const matches=useAssets.getState().items.filter(a=>!a.deletedAt&&same(a));if(matches.length>1)throw Error('原结果归属重复，保留待核对');
  if(matches.length){const asset=matches[0],frozen=remoteCanonical(asset),bytes=await fetchBytes(asset.path);if(asset.kind!=='image'||asset.codexOriginal?.sha256!==proof.sha256||request.boardId!==undefined&&asset.boardId!==request.boardId||request.nodeId!==undefined&&asset.nodeId!==request.nodeId||await remoteSHA(bytes.bytes)!==proof.sha256||remoteCanonical(useAssets.getState().items.find(a=>a.id===asset.id&&!a.deletedAt))!==frozen)throw Error('原图库图片字节或归属已变化');return asset;}
  const asset=await useAssets.getState().collect(request);if(!asset)throw Error('原结果图库保存失败，原回执保留');await flushAssets();return asset;
 })();collectionTails.set(key,pending);try{return await pending}finally{if(collectionTails.get(key)===pending)collectionTails.delete(key)}
}
export async function captureCodexRecoveryScope(nodeId:string):Promise<CodexOriginalScope>{
 const board=useBoard.getState(),node=board.nodes.find(n=>n.id===nodeId),settings=useSettings.getState().settings;
 if(!board.loaded||!node||node.type!=='imageGen'||node.data.ignored)throw Error('原Codex图片节点缺失或不可用');
 const before=remoteCanonical({boardId:board.activeId,data:Object.fromEntries(Object.entries(node.data).filter(([key])=>!transient.has(key))),edges:board.edges.filter(e=>e.target===nodeId),models:settings.models,imageRequest:settings.imageRequest,input:collectUpstream(nodeId)});
 const files=[];for(const src of collectUpstream(nodeId).images){const b=await fetchBytes(src);files.push(await remoteSHA(b.bytes));}
 const current=useBoard.getState(),n=current.nodes.find(n=>n.id===nodeId),s=useSettings.getState().settings;
 const after=remoteCanonical({boardId:current.activeId,data:n&&Object.fromEntries(Object.entries(n.data).filter(([key])=>!transient.has(key))),edges:current.edges.filter(e=>e.target===nodeId),models:s.models,imageRequest:s.imageRequest,input:collectUpstream(nodeId)});
 if(before!==after)throw Error('冻结原Codex输入期间画布/模型/引用变化');
 const card=resolveModelCard('image',node.data.modelId as string|undefined);if(card.protocol!=='codex')throw Error('当前原节点已不是Codex模型');
 return{boardId:board.activeId,nodeId,inputSignature:await remoteSHA(remoteCanonical({before,files}))};
}
/** 原提交已经入账后才绑定真实attempt；缺失或多归属时不猜测。 */
export function bindCodexAgentScope(scope:CodexOriginalScope):CodexOriginalScope{
 const runs=useAgentRuns.getState().loaded?useAgentRuns.getState().runs.filter(r=>r.applied&&r.boardId===scope.boardId&&r.tasks.some(t=>t.nodeId===scope.nodeId)):[];
 if(runs.length>1)throw Error('原Codex节点有多个Agent归属');if(!runs.length)return scope;
 const run=runs[0],task=run.tasks.find(t=>t.nodeId===scope.nodeId)!,attempt=task.attempts[task.attempts.length-1];
 if(!attempt||!['submitted','unknown'].includes(attempt.status)||task.status!=='running')throw Error('原Codex提交缺本轮已保存attempt，不把旧尝试当本次请求');
 return{...scope,runId:run.id,taskId:task.id,attemptId:attempt.id};
}
/** 仅原未知attempt恢复；调用方持有runtime原run锁。采集/回写之前反复校原run及实际来源。 */
export async function restoreAgentCodexOutputs(run:AgentRuntimeRun,task:AgentRuntimeTask,record:CodexOriginalRecord,signal:AbortSignal,assertRun:()=>void,expectedOutputs?:{results:unknown;picked:unknown},hooks?:{beforeOutputs?:()=>void;afterOutputs?:()=>void}){
 const attempt=task.attempts[task.attempts.length-1],scope=record.scope;
 if(!attempt||!scope||scope.runId!==run.id||scope.taskId!==task.id||scope.attemptId!==attempt.id||scope.nodeId!==task.nodeId||scope.boardId!==run.boardId)throw Error('原Codex回执不属于本run/task/attempt');
 const currentOutputs=()=>{const n=useBoard.getState().nodes.find(n=>n.id===task.nodeId);if(!n||n.type!=='imageGen')throw Error('原结果节点缺失或类型变化');return remoteCanonical({results:n.data.results,picked:n.data.picked});};
 const originalOutputs=expectedOutputs===undefined?currentOutputs():remoteCanonical(expectedOutputs);let expectedVersion=originalOutputs;
 const assertOutputs=()=>{if(currentOutputs()!==expectedVersion)throw Error('查询或恢复期间原节点已出现新结果/选图，保留新稿');};
 const check=async()=>{signal.throwIfAborted();assertRun();assertOutputs();if(getAgentRun(run.id)!==run||useBoard.getState().activeId!==run.boardId)throw Error('原运行或画布变化');const current=await captureCodexRecoveryScope(task.nodeId);signal.throwIfAborted();assertRun();assertOutputs();if(current.inputSignature!==scope.inputSignature)throw Error('原Codex输入/实际参考文件已变化，拒绝旧结果覆盖新稿');};
 await check();const result=await recoverCodexOriginal(record,true,signal);await check();
 if(result.status!=='completed'||result.record.state!=='complete'){
  if(result.status==='not-dispatched'){
   if(!['prepared','failed'].includes(result.record.state)||result.record.threadId!==null||result.record.turnId!==null||result.record.dispatchSha256!==null||result.record.outputs.length||result.images.length)throw Error('原日志有派发或产物证据，保留未知');
   return{restored:false,state:result.status,terminal:{recordId:result.record.id,requestSha256:result.record.requestSha256,journalRevision:result.record.revision,threadId:null,turnId:null}};
  }
  // 原turn明确终止不是继续等待的未知。部分item仍保留人工核对，不能说全无产物。
  if(['interrupted','failed'].includes(result.status)){
   if(result.record.state==='complete'||result.record.outputs.length||result.images.length)throw Error('原turn已终止但含部分/已完成结果，保留原文件待核对');
   if(!result.record.threadId||!result.record.turnId)throw Error('原turn终止缺少真实provider身份，保留未知');
   return{restored:false,state:result.status,terminal:{recordId:result.record.id,requestSha256:result.record.requestSha256,journalRevision:result.record.revision,threadId:result.record.threadId,turnId:result.record.turnId}};
  }
  return{restored:false,state:result.status};
 }
 if(!result.images.length||result.images.length!==result.record.outputs.length)throw Error('原Codex没有完整可验证图片');
 const assetIds:string[]=[],urls:string[]=[],assertAssets:Array<()=>void>=[];
 for(let i=0;i<result.images.length;i++){
  await check();const output=result.record.outputs[i],data=await fetchBytes(result.images[i]);if(await remoteSHA(data.bytes)!==output.sha256||data.bytes.byteLength!==output.bytes)throw Error('原Codex结果实际SHA/字节不符');await check();
  const provenance={taskId:record.id,requestSha256:record.requestSha256,itemId:output.itemId,sha256:output.sha256},agentRun={runId:run.id,taskId:task.id,attemptId:attempt.id,inputAssetIds:collectAgentInputAssetIds(run,task),version:task.attempts.length};
  const input:CollectInput&{codexOriginal:NonNullable<CollectInput['codexOriginal']>}={src:result.images[i],kind:'image',boardId:run.boardId,nodeId:task.nodeId,name:task.goal,model:'Codex · 原任务恢复',contentHash:output.sha256,codexOriginal:provenance,agentRun};
  const eligible=(a:import('./types').AssetItem)=>!a.deletedAt&&a.kind==='image'&&a.nodeId===task.nodeId&&a.boardId===run.boardId&&a.createdAt>=attempt.startedAt&&(!a.agentRun||a.agentRun.runId===run.id&&a.agentRun.taskId===task.id&&a.agentRun.attemptId===attempt.id);
  const sameOriginal=(a:import('./types').AssetItem)=>a.codexOriginal?.taskId===record.id&&a.codexOriginal.requestSha256===record.requestSha256&&a.codexOriginal.itemId===output.itemId;
  const assertOriginal=(expectedId?:string)=>{const assets=useAssets.getState(),claimed=assets.items.filter(sameOriginal);if(assets.trash.some(sameOriginal))throw Error('原结果已在回收站，不重复创建；请先在图库核对');if(claimed.length>1)throw Error('原结果归属重复，保留待核对');if(claimed.some(a=>!eligible(a)||a.codexOriginal?.sha256!==output.sha256)||expectedId!==undefined&&claimed[0]?.id!==expectedId)throw Error('原图库图片归属或创建时间已变化');return claimed[0];};
  const claimed=assertOriginal();
  // 已有原身份先走统一幂等检查；文件变化/回收状态不能退回“未收录”再建一份。
  if(claimed){await collectCodexOriginalImage(input);assertOriginal(claimed.id);await check();assertOriginal(claimed.id);}
  const matches=[];for(const a of useAssets.getState().items.filter(eligible)){const frozen=remoteCanonical(a),bytes=await fetchBytes(a.path);await check();if(remoteCanonical(useAssets.getState().items.find(x=>x.id===a.id))!==frozen)throw Error('原图库结果/归属已变化');if(await remoteSHA(bytes.bytes)===output.sha256){const proof=a.codexOriginal;/* 同一原请求的不同item允许内容相同，不能据SHA互相认领。 */if(proof?.taskId===record.id&&proof.requestSha256===record.requestSha256&&proof.itemId!==output.itemId)continue;matches.push(a);}}
  if(matches.length>1)throw Error('同一原输出已有多份资产，保留核对，不继续新增');
  const existing=matches[0];
  if(existing){
    const frozen=remoteCanonical(existing);await check();if(remoteCanonical(useAssets.getState().items.find(a=>a.id===existing.id&&!a.deletedAt))!==frozen)throw Error('补原身份前图库资产归属变化');
    if(existing.codexOriginal&&remoteCanonical(existing.codexOriginal)!==remoteCanonical(provenance))throw Error('同SHA资产已有其他原Codex任务身份，保留核对');
    // 仅补本节点、本次attempt且实际字节相符的原结果；不凭全局同图SHA认领资产。
    if(!existing.codexOriginal||!existing.agentRun)useAssets.getState().patchItem(existing.id,{codexOriginal:provenance,...(!existing.agentRun?{agentRun}:{})});
  }
  assertOriginal(existing?.id);const asset=await collectCodexOriginalImage(input);assertOriginal(asset.id);await check();assertOriginal(asset.id);assertAssets.push(()=>{assertOriginal(asset.id)});assetIds.push(asset.id);urls.push(assetUrl(asset.path));
 }
 await flushAssets();await check();for(const assertAsset of assertAssets)assertAsset();
 const live=useBoard.getState().nodes.find(n=>n.id===task.nodeId);if(!live||remoteCanonical({results:live.data.results,picked:live.data.picked})!==originalOutputs||useRunTasks.getState().tasks[task.nodeId]||hasCanvasNodeFlight(run.boardId,task.nodeId))throw Error('原节点已有新结果/手动执行，不覆盖');
 const adopted=remoteCanonical({results:urls,picked:0});
 expectedVersion=adopted;
 const guardOutputs=()=>{assertRun();for(const assertAsset of assertAssets)assertAsset();const current=useBoard.getState().nodes.find(n=>n.id===task.nodeId);if(!current||remoteCanonical({results:current.data.results,picked:current.data.picked})!==adopted)throw Error('原结果采用后节点已出现新结果，保留新稿，不发布旧请求成功');};
 hooks?.beforeOutputs?.();
 for(const assertAsset of assertAssets)assertAsset();
 if(remoteCanonical(live.data.results)!==remoteCanonical(urls)||live.data.picked!==0||live.data.status!=='done'){useBoard.getState().updateData(task.nodeId,{status:'done',error:undefined,progress:undefined,results:urls,picked:0},{result:true});hooks?.afterOutputs?.();await flushBoards();}
 else hooks?.afterOutputs?.();
 guardOutputs();await check();const review=await reviewAgentOutputs(run,task,{status:'done',outputs:urls,assetIds},guardOutputs);await check();guardOutputs();
 return{restored:true,state:'completed',receipt:agentCodexReceipt(run,task,result.record,assetIds),review:{...review,outputFingerprint:agentTaskOutputFingerprint(run,task)},assetIds};
}
export async function withCodexRecoveryOwner<T>(id:string,work:()=>Promise<T>):Promise<T>{if(recoveryOwners.has(id))throw Error('原Codex任务仍在恢复');recoveryOwners.add(id);try{return await work()}finally{recoveryOwners.delete(id)}}
/** 明确把原任务结果存为原版本；不修改任何节点或Agent状态。 */
export async function collectOriginalCodexGallery(record:CodexOriginalRecord){return withCodexRecoveryOwner(record.id,async()=>{
 const result=await recoverCodexOriginal(record,true);if(result.record.state!=='complete'||result.status!=='completed')return{restored:false,state:result.status,assetIds:[]};
 const ids:string[]=[];for(let i=0;i<result.images.length;i++){
  const proof=result.record.outputs[i],raw=await fetchBytes(result.images[i]);if(await remoteSHA(raw.bytes)!==proof.sha256||raw.bytes.byteLength!==proof.bytes)throw Error('原任务图片字节不符');
  const asset=await collectCodexOriginalImage({src:result.images[i],kind:'image',boardId:record.scope?.boardId,nodeId:record.scope?.nodeId,name:`Codex 原任务 ${record.id}`,model:'Codex · 原结果取回',contentHash:proof.sha256,codexOriginal:{taskId:record.id,requestSha256:record.requestSha256,itemId:proof.itemId,sha256:proof.sha256}});ids.push(asset.id);
 }
 await flushAssets();return{restored:true,state:'completed',assetIds:ids,newGenerationCalls:0};
});}
