import wf1024 from '../../../integrations/ming/poster-1024.json';
import wf512 from '../../../integrations/ming/poster-512.json';
import type {ComfyImageOutput,ComfyTemplate,PosterJob,PosterLayer} from '../types';
import {runComfyTemplate,normalizeHost} from '../services/comfy';
import {xfetch} from '../services/http';
import {toDataUrl} from '../utils';
import {stageFingerprint} from './state';
import {selectMingLayers,validateMingWorkflow} from './mingContract';
import {isolatedDescription} from './isolation';
export {selectMingLayers} from './mingContract';

export function posterTemplate(size:512|1024):ComfyTemplate {
 const workflow=structuredClone(size===512?wf512:wf1024) as ComfyTemplate['workflow'];
 validateMingWorkflow(workflow);
 return {id:`poster-ming-${size}-v1`,name:`海报 MING ${size} · 独立副本`,workflow,params:[],outputNodeId:'22',createdAt:0};
}
/** 新版 ComfyUI 原子按 prompt 取消；旧版本只删所属排队项，不冒险全局 interrupt。 */
export async function cancelPosterPrompt(host:string,promptId:string) {
 const base=normalizeHost(host);
 const response=await xfetch(`${base}/api/jobs/${encodeURIComponent(promptId)}/cancel`,{method:'POST'});
 if(response.status===404||response.status===405) {
  await xfetch(`${base}/queue`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({delete:[promptId]})});
  return false;
 }
 if(!response.ok)throw Error('ComfyUI 未确认停止，本轮结果将保留为候选');
 return true;
}
export async function decomposePoster(job:PosterJob,host:string,signal:AbortSignal,callbacks:{progress:(m:string)=>void;prompt:(p:string)=>void;image:(o:ComfyImageOutput)=>Promise<void>}) {
 if(!job.sourceSrc||!job.plan)throw Error('缺少原图或分层计划');
 const tpl=posterTemplate(job.inferenceTier??(job.inferenceSize.width<=512?512:1024));
 tpl.workflow['8'].inputs.value=job.plan.length;
 // 与随附MING模板保持一致；普通数字列表会让模型忽略层的归属。
 tpl.workflow['10'].inputs.value=job.plan.map((l,i)=>`Layer ${i+1}: ${isolatedDescription(l,job.plan!)}`).join('\n');
 tpl.workflow['16'].inputs.seed=job.seed??20260925;
 tpl.workflow['22'].inputs.filename_prefix=`MOMO_Poster/${job.id}`;
 let promptId=job.promptId??'';
 const base=normalizeHost(host);
 if(promptId&&job.decompositionFingerprint===stageFingerprint(job,'decomposing')){
  const response=await xfetch(`${base}/history/${encodeURIComponent(promptId)}`,{signal});
  if(response.ok){const entry=(await response.json())[promptId];const files=entry?.outputs?.['22']?.images;
   if(entry?.status?.status_str==='success'&&Array.isArray(files)){
    const outputs:ComfyImageOutput[]=[];
    for(const [batchIndex,file]of files.entries()){
     signal.throwIfAborted();callbacks.progress(`恢复已完成图层 ${batchIndex+1}/${files.length}…`);
     const old=job.partialOutputs?.find(o=>o.promptId===promptId&&o.nodeId==='22'&&o.batchIndex===batchIndex);
     const src=old?.src??await toDataUrl(`${base}/view?${new URLSearchParams({filename:file.filename,subfolder:file.subfolder??'',type:file.type??'output'})}`,(url,init)=>xfetch(url as string,{...init,signal}));
     const output={nodeId:'22',batchIndex,promptId,src};if(!old)await callbacks.image(output);outputs.push(output);
    }
    return selectMingLayers(outputs,'22',promptId,job.plan.length).map((out,i):PosterLayer=>({id:job.plan![i].id,name:job.plan![i].name,role:job.plan![i].role,productId:job.plan![i].productId,effect:job.plan![i].effect,attachments:job.plan![i].attachments,src:out.src,box:[0,0,1,1],zIndex:job.plan!.length-1-i,visible:true,origin:'ming',sourceHash:job.sourceHash,inferred:true,adopted:false}));
   }
   if(!entry){const q=await(await xfetch(`${base}/queue`,{signal})).json();if([...(q.queue_running??[]),...(q.queue_pending??[])].some((r:unknown[])=>r[1]===promptId))throw Error('上一轮仍在 ComfyUI 执行，请等待或停止后再恢复');}
  }
 }
 const stop=()=>{if(promptId)void cancelPosterPrompt(host,promptId).catch(()=>callbacks.progress('停止未获确认；结果不会自动采用'));};
 signal.addEventListener('abort',stop,{once:true});
 try {
  const result=await runComfyTemplate(host,tpl,{}, {signal,upstreamImages:[job.sourceSrc],imageSlotMap:{'4.image':job.sourceSrc},strictImageDownload:true,onProgress:callbacks.progress,onPromptId:p=>{promptId=p;callbacks.prompt(p);if(signal.aborted)stop();},onImageOutput:callbacks.image});
  return selectMingLayers(result.imageOutputs??[],'22',promptId,job.plan.length).map((out,i):PosterLayer=>({id:job.plan![i].id,name:job.plan![i].name,role:job.plan![i].role,productId:job.plan![i].productId,effect:job.plan![i].effect,attachments:job.plan![i].attachments,src:out.src,box:[0,0,1,1],zIndex:job.plan!.length-1-i,visible:true,origin:'ming',sourceHash:job.sourceHash,inferred:true,adopted:false}));
 } finally {signal.removeEventListener('abort',stop);}
}
