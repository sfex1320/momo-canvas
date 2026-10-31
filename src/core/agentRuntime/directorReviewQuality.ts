import type {AgentRuntimeRun,AgentRuntimeTask,AgentQualityCheck,DirectorProject,DirectorVisualReview} from '../types';
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
/** 只关联真实原Take的审片回执；不产生模型请求，不解除已有失败或自动采用。 */
export function agentDirectorReviewChecks(run:AgentRuntimeRun,task:AgentRuntimeTask,project:DirectorProject,review:DirectorVisualReview):AgentQualityCheck[]{
 function fail():never{throw Error('审片回执、原Take或Agent尝试归属不一致，不能写回质量')}
 const attempt=task.attempts[task.attempts.length-1],segment=project.scenes.flatMap(s=>s.segments).find(s=>s.id===review.segmentId),frames=review.frames.filter(f=>f.segmentId===review.segmentId),take=segment?.takes?.find(t=>t.id===(review.candidateTakeId??segment.approvedTakeId));
 if(project.id!==review.projectId||project.boardId!==run.boardId||review.status!=='reviewed'||review.scope!=='sampled-still-frames'||!review.rawResponseText||!review.response||!attempt||attempt.status!=='done'||!take||take.status!=='done'||!take.assetId||!frames.length||frames.some(f=>f.takeId!==take.id||f.assetId!==take.assetId)||!task.outputAssetIds.includes(take.assetId)||!attempt.assetIds?.includes(take.assetId))fail();
 const source=take.agentSource;if(!source||source.kind==='manual-replacement'||source.runId!==run.id||source.taskId!==task.id||source.attemptId!==attempt.id||source.assetId!==take.assetId)fail();
 let raw:{reply?:unknown;findings?:unknown};try{raw=JSON.parse(review.rawResponseText.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}catch{fail()}
 if(typeof raw!.reply!=='string'||!raw!.reply.trim()||!Array.isArray(raw!.findings)||canonical(raw!.findings)!==canonical(review.response.findings??[]))fail();
 const checks:AgentQualityCheck[]=[];
 for(const [i,f]of(review.response.findings??[]).entries()){
  if(!['info','warning','blocker'].includes(f.severity)||!Array.isArray(f.frameIds)||!f.frameIds.length||f.frameIds.some(id=>!review.frames.some(frame=>frame.id===id))||!Number.isFinite(f.confidence)||f.confidence!<0||f.confidence!>1)fail();
  if(f.targetId!==segment!.id)continue;
  if(!f.frameIds.some(id=>frames.some(frame=>frame.id===id)))fail();
  checks.push({rule:`visual-review:${review.id}:${i}`,passed:f.severity==='info',...(f.severity!=='blocker'?{severity:'warning' as const}:{}),evidence:JSON.stringify({reviewId:review.id,model:review.modelId,scope:review.scope,assetId:take.assetId,frameIds:f.frameIds,confidence:f.confidence,evidence:f.evidence,suggestion:f.suggestion})});
 }
 checks.push({rule:`visual-review:${review.id}:scope`,passed:true,severity:'warning',evidence:'原模型报告仅据编号离散帧；未证明完整动态接触、连续运动或音轨，既有FAIL/UNVERIFIED不因此解除。'});return checks;
}
