import type {DirectorProject,DirectorSegment,DirectorSlotValue} from '../types';
import {effectiveSlots,constrainPictureCapacity,type ResolvedMedia} from '../directorRefs';
import {directorReferenceSupport} from '../directorRecipeSupport';
import {isImageLoaderClass} from '../services/comfy';
import {useComfy} from '../stores/comfyStore';
import {useSkills} from '../stores/skillStore';
import {useAssets} from '../stores/assetStore';
import {bindingMatchesRoute,routeCtxOfRecipe} from './skillRoute';
import {resolveVideoSpec} from './videoSpec';
import {specCapabilityFor} from './specCapability';
import {validateH3Segment,type H3ValidationIssue} from './validators';
import {useH3ValidatorSettings} from './h3ValidatorSettings';
import {profileForRecipe} from './capabilityProfile';

/** 与 ux-f 共用容量裁剪：只建立 ID 快照，不读取或上传资产字节。 */
export function h3ReferenceSnapshot(project:DirectorProject,seg:DirectorSegment){
  const recipe=project.recipes.find(r=>r.id===(seg.recipeId??project.defaultRecipeId));
  const template=recipe?.engine==='comfy'?useComfy.getState().templates.find(t=>t.id===recipe.templateId):undefined;
  const support=directorReferenceSupport(recipe,template);
  const allowed=(s:DirectorSlotValue)=>s.semantic==='firstFrame'?support.firstFrame:s.semantic==='lastFrame'?support.lastFrame:s.semantic==='referenceVideo'?support.video:s.semantic==='referenceAudio'?support.audio:support.referenceImage;
  const assets=useAssets.getState().items;
  const slots=effectiveSlots(project,seg).filter(allowed).map(s=>({...s,assetIds:s.assetIds.filter(id=>assets.some(a=>a.id===id&&!a.deletedAt))})).filter(s=>s.assetIds.length);
  const entries=slots.filter(s=>s.semantic!=='referenceVideo'&&s.semantic!=='referenceAudio').flatMap(slot=>slot.assetIds.map(assetId=>({slot,assetId,url:assetId})));
  const images={entries,orderedAll:entries.map(e=>e.url),refs:entries.filter(e=>e.slot.semantic!=='firstFrame'&&e.slot.semantic!=='lastFrame').map(e=>e.url),snapshot:slots};
  const media:ResolvedMedia={images,snapshot:slots,videos:[],audios:[]};
  const count=template?Object.values(template.workflow).filter(n=>isImageLoaderClass(n.class_type)).length:recipe?.capabilitySnapshot?.referenceImages;
  const pictureCapacity=typeof count==='number'?Math.max(0,count):undefined;
  const result=constrainPictureCapacity(media,pictureCapacity);
  const baseMode=recipe?.mode&&recipe.mode!=='r2v';
  return{slots:result.media?.snapshot??[],pictureCount:(baseMode?result.media?.images.orderedAll.length:result.media?.images.refs.length)??0,pictureCapacity,recipe,template,omitted:result.omittedImageLabels??[]};
}

/** 已明确选择其他模型时不把“未执行”当作 H3 检查通过。 */
export function h3ValidationApplies(project:DirectorProject,seg:DirectorSegment):boolean{
  const recipe=project.recipes.find(r=>r.id===(seg.recipeId??project.defaultRecipeId));
  const template=recipe?.engine==='comfy'?useComfy.getState().templates.find(t=>t.id===recipe.templateId):undefined;
  return !recipe||profileForRecipe(recipe,template?.name).family==='h3'||Object.values(template?.workflow??{}).some(n=>/MiniMaxH3/i.test(n.class_type));
}

export function validateProjectSegment(project:DirectorProject,seg:DirectorSegment,options:{enabled?:Record<string,boolean>;required?:string[]}={}){
  const refs=h3ReferenceSnapshot(project,seg),route=routeCtxOfRecipe(project,refs.recipe);
  if(!h3ValidationApplies(project,seg))return [];
  const required=[...(options.required??[])];
  for(const b of project.skillBindings??[]){const sk=useSkills.getState().getById(b.skillId);if(b.enabled&&sk?.enabled&&bindingMatchesRoute(b,route))required.push(...(sk.validators??[]));}
  const capability=specCapabilityFor(refs.recipe),spec=resolveVideoSpec(project,seg,capability),step=capability.duration?.step;
  const supportsFractionalDuration=!!(step&&step<1)||!!refs.recipe?.capabilitySnapshot?.durations?.some(d=>!Number.isInteger(d));
  const mode=refs.recipe?.mode,promptMode=mode==='t2v'||mode==='i2v'||mode==='fl2v'||mode==='l2v'?mode:'r2v';
  return validateH3Segment({executionEn:seg.promptOverride??seg.h3Prompt?.en.promptBody??'',reviewZh:seg.h3Prompt?.zhDraft?.promptBody??seg.h3Prompt?.zh?.promptBody,durationSec:seg.durationSec,promptMode,pictureCount:refs.pictureCount,pictureCapacity:refs.pictureCapacity,videoDurationSec:spec.applied.durationSec??spec.requested.durationSec,supportsFractionalDuration},{enabled:{...useH3ValidatorSettings.getState().enabledFor(project.id),...options.enabled},required});
}

export type H3BatchValidationResult={
  errors:{segmentId:string;summary:string;issues:H3ValidationIssue[]}[];
  warning:string;
};

/** 批量校验仅作提示；异常段保留，不能把未完成校验当作有错而跳过。 */
export function validateBatchSegments(project:DirectorProject,segments:readonly DirectorSegment[]):H3BatchValidationResult{
  const errors:H3BatchValidationResult['errors']=[];
  let unavailable=0;
  for(const seg of segments){
    try{
      const issues=validateProjectSegment(project,seg).filter(i=>i.severity==='error');
      if(issues.length)errors.push({segmentId:seg.id,summary:seg.summary,issues});
    }catch{unavailable++;}
  }
  return{errors,warning:unavailable?`单段校验暂不可用，${unavailable} 段未完成检查，将照常生成。`:''};
}
