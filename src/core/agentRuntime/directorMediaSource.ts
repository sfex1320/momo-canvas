import type {AgentRuntimeRun,AgentRuntimeTask,AssetItem,DirectorTake} from '../types';
import {agentCommittedAssetReplacements,agentAssetReplacementSuperseded,assertAgentAssetReplacementReady} from './assetReplacement';
const canonical=(v:unknown):string=>JSON.stringify(v,(_key,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x);
/** 只解释已验证来源；实际文件SHA仍须由原runtime持久事务校验与probeAsset复验。 */
export function agentDirectorMediaSource(run:AgentRuntimeRun,task:AgentRuntimeTask,asset:AssetItem,projectId:string,signature:string,outputFingerprint:string){
 assertAgentAssetReplacementReady(run);
 if(task.status!=='succeeded'||!task.outputAssetIds.includes(asset.id)||asset.deletedAt||asset.kind!=='video')throw Error('导演视频不是本任务当前有效输出');
 if(task.quality.some(q=>!q.passed&&q.severity!=='warning'))throw Error('视频工程检查尚未通过');
 const record=agentCommittedAssetReplacements(run.assetReplacement).find(r=>r.taskId===task.id);
 if(record&&!agentAssetReplacementSuperseded(run,record)&&record.newAsset.id===asset.id){
  const actual={id:asset.id,kind:asset.kind,path:asset.path,boardId:asset.boardId,nodeId:asset.nodeId,director:asset.director,agentRun:asset.agentRun,lineage:asset.lineage},proof=record.newAsset;
  const saved={id:proof.id,kind:proof.kind,path:proof.path,boardId:proof.boardId,nodeId:proof.nodeId,director:proof.director,agentRun:proof.agentRun,lineage:proof.lineage};
  // 图库尺寸可空，真实解码尺寸另存probe；比较的是事务原归属，不能把外来资产改成“本次生成”。
  if(record.outputKind!=='video'||record.targetNodeId!==task.nodeId||run.revision<record.baseRevision+1||record.producerSignature!==signature||task.outputFingerprint!==outputFingerprint||canonical(actual)!==canonical(saved))throw Error('人工采用视频的原事务、输入、产物或资产归属已变化');
  return{kind:'manual-replacement' as const,identity:{runId:run.id,taskId:task.id,assetId:asset.id,inputSignature:signature,kind:'manual-replacement' as const,replacementId:record.id,sha256:proof.sha256} satisfies NonNullable<DirectorTake['agentSource']>,createdAt:record.finishedAt??record.preparedAt,finishedAt:record.finishedAt,reason:record.reason};
 }
 const attempt=task.attempts[task.attempts.length-1];
 if(!attempt||attempt.status!=='done'||asset.agentRun?.attemptId!==attempt.id||asset.agentRun.runId!==run.id||asset.agentRun.taskId!==task.id||asset.nodeId!==task.nodeId||asset.boardId!==run.boardId||asset.director&&asset.director.projectId!==projectId||signature!==attempt.signature)throw Error('视频资产不属于本轮生成attempt或导演归属冲突');
 return{kind:'generated' as const,identity:{runId:run.id,taskId:task.id,attemptId:attempt.id,assetId:asset.id,inputSignature:attempt.signature} satisfies NonNullable<DirectorTake['agentSource']>,createdAt:attempt.startedAt,finishedAt:attempt.finishedAt,reason:undefined};
}
