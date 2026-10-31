import type {PosterJob,PosterRepairConfig,PosterRepairCandidate} from '../types';

const defaultConfig:PosterRepairConfig={method:'telea',prompt:'',resolution:'original',quality:'auto'};
function layerFor(job:PosterJob,id:string){const layer=job.layers.find(l=>l.id===id);if(!layer)throw Error('图层不存在');return layer;}
export function repairInputSrc(job:PosterJob,id:string,config:PosterRepairConfig){
 const layer=layerFor(job,id);
 if(config.base==='original')return job.repairVersions?.[id]?.[0]?.src??layer.src;
 if(config.base==='candidate'){
  const candidate=job.repairCandidates?.[id];if(!candidate||candidate.baseSrc!==layer.src)throw Error('候选已失效，请选择当前图层或重新选择历史版本');
  return candidate.src;
 }
 return layer.src;
}
export function recordRepairCandidate(job:PosterJob,id:string,candidate:PosterRepairCandidate):Partial<PosterJob>{
 const layer=layerFor(job,id),versions=[...(job.repairVersions?.[id]??[])];
 if(!versions.length)versions.push({src:layer.src,maskSrc:'',method:'original'});
 const previous=job.repairCandidates?.[id];if(previous&&!versions.some(v=>v.src===previous.src))versions.push(previous);
 const next={...candidate,baseSrc:layer.src,createdAt:candidate.createdAt??Date.now()};if(!versions.some(v=>v.src===next.src))versions.push(next);
 const config=job.layerRepairConfigs?.[id]??job.repairConfig??defaultConfig;
 return {repairVersions:{...job.repairVersions,[id]:versions},repairCandidates:{...job.repairCandidates,[id]:next},layerRepairConfigs:{...job.layerRepairConfigs,[id]:{...config,base:'candidate'}}};
}
export function selectRepairVersion(job:PosterJob,id:string,src:string):Partial<PosterJob>{
 const version=job.repairVersions?.[id]?.find(v=>v.src===src);if(!version)throw Error('该历史版本已不存在');
 return recordRepairCandidate(job,id,version);
}
export function discardRepairCandidate(job:PosterJob,id:string):Partial<PosterJob>{
 const config=job.layerRepairConfigs?.[id]??job.repairConfig??defaultConfig;
 return {repairCandidates:{...job.repairCandidates,[id]:undefined},layerRepairConfigs:{...job.layerRepairConfigs,[id]:{...config,base:'layer'}}};
}
export function adoptRepairCandidate(job:PosterJob,id:string):Partial<PosterJob>{
 const layer=layerFor(job,id),candidate=job.repairCandidates?.[id];if(!candidate||candidate.baseSrc!==layer.src)throw Error('候选已失效，请重新选择');
 return {...recordRepairCandidate(job,id,candidate),...discardRepairCandidate(job,id),layers:job.layers.map(l=>l.id===id?{...l,src:candidate.src,origin:'repaired',inferred:true,adopted:false,isolationReviewed:undefined}:l),stage:'repairing',previewSrc:undefined,separationTextFingerprint:undefined,residualCheckFingerprint:undefined};
}
