import type {PosterJob,PosterPlanLayer} from '../../core/types';
import {ModelPicker} from '../../ui/ModelPicker';
import {modelKey,splitModelKey,providersOfRole,useSettings,resolveModelCard} from '../../core/stores/settingsStore';
import {chatCaps} from '../../core/modelMeta';
import {recognitionReady,recognitionReviewFingerprint} from '../../core/poster/recognition';

/** 复用统一模型选择器；识别配置只保存在当前海报草稿。 */
export function PosterRecognitionControls({job,disabled,onPatch,onRun,onManual,compact=false}:{job:PosterJob;disabled:boolean;onPatch:(p:Partial<PosterJob>)=>void;onRun:(fresh?:boolean)=>void;onManual?:()=>void;compact?:boolean}){
 useSettings(s=>s.settings.models);
 const config=job.recognitionConfig??{},reviewers=config.reviewerIds??[];
 const modelErrors:string[]=[];
 const checkedCard=(key?:string)=>{
  if(key){const {pid,model}=splitModelKey(key),provider=providersOfRole('chat').find(p=>p.id===pid);if(!provider||(model&&!provider.models.chat?.models.includes(model)))throw Error('所选识别模型已不可用，请重新选择；未改用默认模型');}
  const card=resolveModelCard('chat',key);if(!chatCaps(card).vision)throw Error(`「${card.model}」不支持看图，请选择视觉模型`);return card;
 };
 let primary=config.modelId;
 [config.modelId,...reviewers].forEach((key,i)=>{try{const c=checkedCard(key);if(!i)primary=modelKey(c.id,c.model);}catch(e){modelErrors.push(`${i?`交叉识别模型 ${i}`:'主识别模型'}：${e instanceof Error?e.message:String(e)}`);}});
 const failed=!!job.recognition?.candidates.some(c=>c.error||!c.layers?.length);
 const mixedFailure=failed&&!!job.recognition?.candidates.some(c=>c.layers?.length);
 const nextReviewer=providersOfRole('chat').flatMap(p=>(p.models.chat?.models??[]).map(m=>modelKey(p.id,m))).find(k=>{try{return k!==primary&&!reviewers.includes(k)&&chatCaps(resolveModelCard('chat',k)).vision;}catch{return false;}});
 const selectPlan=(plan:PosterPlanLayer[])=>onPatch({plan:structuredClone(plan),recognitionReviewed:undefined,layerPlanFingerprint:JSON.stringify(plan),separationReviewRequired:true});
 const models=<>
  <label>主识别模型<ModelPicker role="chat" value={config.modelId} onChange={modelId=>onPatch({recognitionConfig:{...config,modelId},recognitionReviewed:undefined})}/></label>
  {reviewers.map((key,i)=><div key={i}><label>交叉识别模型 {i+1}<ModelPicker role="chat" value={key} onChange={key=>onPatch({recognitionConfig:{...config,reviewerIds:key?reviewers.map((v,n)=>n===i?key:v):reviewers.filter((_,n)=>n!==i)},recognitionReviewed:undefined})}/></label><button className="btn" onClick={()=>onPatch({recognitionConfig:{...config,reviewerIds:reviewers.filter((_,n)=>n!==i)},recognitionReviewed:undefined})}>移除此复核模型</button></div>)}
  <button className="btn" disabled={disabled||reviewers.length>=2||!nextReviewer} onClick={()=>{if(nextReviewer)onPatch({recognitionConfig:{...config,reviewerIds:[...reviewers,nextReviewer]},recognitionReviewed:undefined});}}>添加交叉识别模型</button>
  <p>可添加最多两个复核模型；调用可能计费。</p>
 </>;
 const candidates=job.recognition&&<>
   {job.recognition.candidates.map(c=><div key={c.key}><b>{c.label}</b>{c.error?<p role="alert" className="poster-error">{c.error}</p>:<><p>{c.layers?.map(l=>`${l.name}${l.effect?'（光效）':''}`).join('、')}</p><details><summary>查看范围与归属</summary>{c.layers?.map(l=><p key={l.id}>{l.name} · {({text:'文字',subject:'主体',decoration:'装饰',logo:'Logo',background:'背景'})[l.role]} · 范围 {l.box.map(v=>`${Math.round(v*100)}%`).join(' / ')}{l.attachments?.length?` · 附属品：${l.attachments.join('、')}`:''}{l.effect?` · ${{shadow:'投影',glow:'光晕',reflection:'倒影'}[l.effect]}`:''}{l.productId?` · 随 ${c.layers?.find(p=>p.id===l.productId)?.name??l.productId} 移动`:''}</p>)}</details><button className="btn" onClick={()=>selectPlan(c.layers!)}>采用此识别计划，继续校准</button></>}</div>)}
   {mixedFailure&&<button className="btn" disabled={!!modelErrors.length} onClick={()=>onRun(true)}>重新识别全部（可能计费）</button>}
 </>;
 return <fieldset disabled={disabled} className="poster-recognition-config">
  {compact?<details className="poster-advanced" open={failed||!!modelErrors.length||undefined}><summary>识别模型{reviewers.length?` · ${reviewers.length} 个复核`:''}</summary>{models}</details>:models}
  {modelErrors.map((message,i)=><p role="alert" className="poster-error" key={i}>{message}</p>)}
  <button className={`btn ${compact&&!job.plan?.length?'primary':''}`} disabled={!!modelErrors.length} onClick={()=>onRun(!!job.recognition&&!failed)}>{failed?'重试失败模型（可能计费）':compact?(job.recognition?'重新识别元素（可能计费）':'识别元素（可能计费）'):'AI 规划（可能计费）'}</button>
  {onManual&&(failed||!!modelErrors.length)&&<button className="btn" onClick={onManual}>手动规划</button>}
  {job.recognition&&<>
   {compact?<details className="poster-advanced" open={failed||undefined}><summary>识别结果 · {job.recognition.candidates.length} 个模型</summary>{candidates}</details>:candidates}
   {job.recognition.notes.map((n,i)=><p className="poster-error" key={i}>{n}</p>)}
   <label><input type="checkbox" disabled={!job.plan?.length} checked={recognitionReady(job)} onChange={e=>onPatch({recognitionReviewed:e.target.checked?recognitionReviewFingerprint(job):undefined})}/>{compact?'已核对元素范围与归属':'已核对本计划的元素范围、附属品和独立光效'}</label>
  </>}
 </fieldset>;
}
