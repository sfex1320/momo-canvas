import type { PosterJob, PosterStage } from '../types';
import { acceptsPosterResult } from './geometry.ts';

const running: PosterStage[]=['analyzing','decomposing','repairing','typesetting','exporting'];
const next: Record<PosterStage, PosterStage[]>={
  draft:['analyzing','review_text'], analyzing:['review_text'], review_text:['analyzing','decomposing'],
  decomposing:['repairing'], repairing:['typesetting'], typesetting:['review_result'],
  review_result:['review_text','repairing','typesetting','exporting'], exporting:['completed'], completed:['review_text','typesetting','exporting'],
  failed:running, cancelled:running,
};

/** 完整的确定性依赖签名，不使用短哈希避免碰撞误复用。文案与图像分层分开失效。 */
export function stageFingerprint(job: PosterJob, stage: PosterStage): string {
  const base={stage,source:job.sourceHash,size:job.sourceSize};
  const decomposition={requestFormat:'poster-masks-v1-ming-ownership-v4',engine:job.splitEngine??'ming',inference:job.inferenceTier??job.inferenceSize,model:job.modelRevision,workflow:job.workflowFingerprint,plan:job.plan??job.layerPlanFingerprint,seed:job.seed};
  if (stage==='analyzing') return JSON.stringify({...base,ocr:job.ocrRevision});
  if (stage==='decomposing') return JSON.stringify({...base,...decomposition});
  return JSON.stringify({...base,...decomposition,output:job.outputSize,matrix:job.inferenceToOutput,texts:job.texts,layers:job.layers,repair:job.repairRevision,preserveSourceAlpha:job.preserveSourceAlpha});
}

export function transitionPosterStage(job: PosterJob, stage: PosterStage): PosterJob {
  const interrupted=(stage==='failed'||stage==='cancelled')&&running.includes(job.stage);
  if (!interrupted&&!next[job.stage].includes(stage)) throw Error(`海报阶段不能从 ${job.stage} 跳到 ${stage}`);
  if (stage==='completed'&&!job.completedStages.exporting) throw Error('导出尚未完成，不能标记完成阶段');
  return {...job,stage,revision:job.revision+1};
}

export function recoverPosterJob(job: PosterJob): PosterJob {
  return running.includes(job.stage)?{...job,stage:'cancelled',revision:job.revision+1}:job;
}

export function acceptPosterStage(job: PosterJob, result: {boardId:string;inputRevision:number;stage:PosterStage;fingerprint:string;assetIds:string[]}): PosterJob {
  if (!acceptsPosterResult(result.boardId,result.inputRevision,job.boardId,job.inputRevision)||stageFingerprint(job,result.stage)!==result.fingerprint) throw Error('海报结果已过期或属于其他画布，只能保留为待审版本');
  if (job.completedStages[result.stage]?.fingerprint===result.fingerprint) return job;
  if (job.stage!==result.stage||!running.includes(result.stage)) throw Error('结果与当前运行阶段不符');
  const recorded={...job,completedStages:{...job.completedStages,[result.stage]:{fingerprint:result.fingerprint,assetIds:[...new Set(result.assetIds)]}}};
  return transitionPosterStage(recorded,next[result.stage][0]);
}
