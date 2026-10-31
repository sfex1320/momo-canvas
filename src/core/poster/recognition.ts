import type {PosterBox,PosterJob,PosterPlanLayer,PosterRecognitionModel,PosterRecognitionReport} from '../types';
import {validatePosterPlan} from './skillContract.ts';
import {compactError} from '../errorText.ts';

/** 缓存只依赖图像、已校对文字和本轮真实模型/规则，不含密钥或思考正文。 */
export function recognitionFingerprint(job:PosterJob,models:PosterRecognitionModel[],rules:string){
 return JSON.stringify(['poster-recognition-v2',job.splitEngine??'ming',job.sourceHash,job.sourceSize,job.texts.map(t=>[t.confirmedText,t.sourceBox,t.sourcePolygon]),models.map(m=>[m.key,m.revision]),rules]);
}
export function recognitionReviewFingerprint(job:PosterJob){return JSON.stringify([job.sourceHash,job.splitEngine??'ming',job.plan,job.texts.map(t=>[t.confirmedText,t.sourceBox,t.sourcePolygon,t.confirmed]),job.recognitionConfig]);}
export function recognitionReady(job:PosterJob){return !job.recognition||job.recognitionReviewed===recognitionReviewFingerprint(job);}
function overlap(a:PosterBox,b:PosterBox){
 const area=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
 return area/(a[2]*a[3]+b[2]*b[3]-area||1);
}
/** 几何匹配仅用于提示分歧；不平均框、不并集像素，不将模型一致解释成质量合格。 */
export function comparePosterPlans(a:PosterPlanLayer[],b:PosterPlanLayer[]):string[]{
 const notes:string[]=[],pairs=new Map<string,string>(),used=new Set<string>();
 const edges=a.flatMap(x=>b.map(y=>({x,y,score:overlap(x.box,y.box)}))).filter(e=>e.score>=.25&&e.x.role===e.y.role&&e.x.effect===e.y.effect).sort((x,y)=>y.score-x.score);
 for(const {x,y,score}of edges){if(pairs.has(x.id)||used.has(y.id))continue;pairs.set(x.id,y.id);used.add(y.id);if(score<.8)notes.push(`「${x.name}」的范围不同，需校准边界`);}
 for(const x of a){const y=b.find(y=>y.id===pairs.get(x.id));if(!y){notes.push(`「${x.name}」缺少对应项，可能漏件、分类或光效判断不同`);continue;}
  if((x.productId?pairs.get(x.productId):undefined)!==y.productId)notes.push(`「${x.name}」的产品归属不同`);
  if(x.name.trim()!==y.name.trim())notes.push(`同一范围分别称为「${x.name}」和「${y.name}」，请核对是否同一元素`);
  if(JSON.stringify([...(x.attachments??[])].sort())!==JSON.stringify([...(y.attachments??[])].sort()))notes.push(`「${x.name}」的附属品识别不同`);
 }
 for(const y of b)if(!used.has(y.id))notes.push(`另一模型另列「${y.name}」，请检查漏件或重复拆分`);
 return [...new Set(notes)];
}
export async function runPosterRecognition(job:PosterJob,models:PosterRecognitionModel[],rules:string,signal:AbortSignal,request:(model:PosterRecognitionModel)=>Promise<unknown>):Promise<PosterRecognitionReport>{
 const unique=[...new Map(models.map(m=>[m.key,m])).values()];
 if(!unique.length||unique.length>3)throw Error('请选择1至3个不同的视觉模型');
 signal.throwIfAborted();
 const fingerprint=recognitionFingerprint(job,unique,rules);
 // 只有完整成功的报告可整轮复用；失败结果在用户重试时必须重新请求。
 if(job.recognition?.fingerprint===fingerprint&&job.recognition.candidates.length===unique.length&&job.recognition.candidates.every(c=>c.layers?.length&&!c.error))return job.recognition;
 const candidates:PosterRecognitionReport['candidates']=[],notes:string[]=[];
 // 串行调度兼容本地模型，避免多个视觉模型同时抢占显存。
 for(const model of unique){
  signal.throwIfAborted();
  const inputFingerprint=recognitionFingerprint(job,[model],rules);
  const cached=job.recognition?.candidates.find(c=>c.key===model.key&&c.inputFingerprint===inputFingerprint&&c.layers?.length&&!c.error);
  if(cached){candidates.push({...cached,...model});continue;}
  try{
   const raw=await request(model);signal.throwIfAborted();
   const checked=validatePosterPlan(raw,job.texts.map(t=>t.confirmedText),job.splitEngine);
   if(!checked.ok)throw Error(checked.errors.join('；'));
   candidates.push({...model,layers:checked.layers,inputFingerprint});
  }catch(e){signal.throwIfAborted();candidates.push({...model,error:compactError(e instanceof Error?e.message:String(e)).slice(0,300)});notes.push(`${model.label} 识别失败，未作为共同确认依据`);}
 }
 const valid=candidates.filter(c=>c.layers);
 for(const other of valid.slice(1))notes.push(...comparePosterPlans(valid[0].layers!,other.layers!).map(n=>`${other.label}：${n}`));
 if(!valid.length)notes.push('本轮没有有效规划，原计划保留；可换模型重试或手动规划');
 return {fingerprint,candidates,notes};
}
