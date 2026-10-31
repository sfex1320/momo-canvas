import {getAgentRun,loadAgentRuns,changeAgentRun,useAgentRuns} from './store';
import {agentContinuationGrant,createAgentGoalContinuationWindow,validateAgentGoalContinuationWindow} from './goalContinuationWindow';
import {agentGoalHasPendingReceipt} from './goalResume';
import {agentFingerprint as fp} from './fingerprint';
import {useBoard} from '../stores/boardStore';
import {useAgent} from '../stores/agentStore';
import {useAssets} from '../stores/assetStore';
import {agentModelsSignature,exactAgentModel} from './models';
import {agentTaskSignature,agentTaskOutputFingerprint,agentTaskNode} from './bridge';
import {assertAgentTaskDispositionLive} from './taskDisposition';
import {readReusedAssetReceipt,reuseAssetVersion,reuseHashBytes} from './reusedAssetEvidence';
/** 真人授权维护入口，不注册成模型能力，不启动或调用模型。 */
export async function grantAgentGoalContinuationWindow(id:string,grant:Record<string,unknown>,signal=new AbortController().signal){
 signal.throwIfAborted();await loadAgentRuns();signal.throwIfAborted();const original=structuredClone(getAgentRun(id)),normalized=agentContinuationGrant(grant);
 if(original.goalContinuationWindow){validateAgentGoalContinuationWindow(original);if(fp(original.goalContinuationWindow.grant)!==fp(normalized))throw Error('不能用新授权改写原窗口');return structuredClone(original.goalContinuationWindow);}
 const candidate=createAgentGoalContinuationWindow(original,normalized),snapshot=fp(original);
 let assetStamp:string|undefined,nodeSource:string|undefined;
 const check=()=>{signal.throwIfAborted();const r=getAgentRun(id),b=useBoard.getState(),a=useAgent.getState();
  if(fp(r)!==snapshot||!b.loaded||b.activeId!==r.boardId||a.conversationId!==r.conversationId||agentGoalHasPendingReceipt(r))throw Error('窗口来源CAS、原画布/对话或未知回执变化');
  const card=exactAgentModel('chat',r.goalSupervisor!.modelKey);let url:URL;try{url=new URL(card.baseUrl??'');}catch{throw Error('仅原本机模型允许此窗口');}
  if(r.goalSupervisor!.modelKey!=='w5gKFyrb::qwen3.5:27b'||r.goalSupervisor!.modelsSignature!==agentModelsSignature()||card.protocol!=='ollama'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('原本机零费模型配置变化');
  assertAgentTaskDispositionLive(r,{boardId:b.activeId!,conversationId:a.conversationId,nodes:b.nodes,edges:b.edges,runs:useAgentRuns.getState().runs});
  for(const task of r.tasks.filter(t=>['script_generation','delivery_note'].includes(t.id))){const last=task.attempts[task.attempts.length-1];if(agentTaskSignature(r,task)!==last.signature||agentTaskOutputFingerprint(r,task)!==last.outputFingerprint||agentTaskNode(r,task).data.result!==last.textOutput)throw Error('合格正文实际输入或输出变化');}
  if(assetStamp&&(fp(useAssets.getState().items.find(a=>a.id===candidate.reuseAssetId))!==assetStamp||String(b.nodes.find(n=>n.id===readReusedAssetReceipt(r,candidate.reuseReceiptId).nodeId)?.data.src??'')!==nodeSource))throw Error('复用源核对期间变化');return r;
 };
 check();const assets=useAssets.getState(),matches=assets.items.filter(a=>a.id===candidate.reuseAssetId&&!a.deletedAt&&!assets.trash.some(t=>t.id===a.id));
 if(!assets.loaded||matches.length!==1)throw Error('实际复用资产已移除');const asset=structuredClone(matches[0]),receipt=readReusedAssetReceipt(original,candidate.reuseReceiptId),node=useBoard.getState().nodes.find(n=>n.id===receipt.nodeId),src=String(node?.data.src??'');
 assetStamp=fp(asset);nodeSource=src;
 if(!src||await reuseAssetVersion(asset)!==candidate.reuseAssetVersion||await reuseHashBytes(new TextEncoder().encode(src))!==receipt.nodeSourceHash)throw Error('实际复用版本/节点来源变化');check();
 if(fp(useAssets.getState().items.find(a=>a.id===asset.id))!==fp(asset))throw Error('资产核对期间版本变化');
 const runtime=await import('./runtime');let saved:typeof candidate|undefined;
 await runtime.withAgentGoalContinuationWindowOwnership(id,normalized,signal,async owned=>{owned.throwIfAborted();check();await changeAgentRun(id,r=>{owned.throwIfAborted();check();saved=candidate;return{...r,goalContinuationWindow:candidate};});});
 if(!saved)throw Error('窗口授权没有落盘');return structuredClone(saved);
}
