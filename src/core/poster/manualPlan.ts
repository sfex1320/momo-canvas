import type {PosterBox,PosterJob,PosterPlanLayer,QuickElementItem} from '../types';
import {composeItemPrompt} from '../partsPrompt.ts';
import {posterPlanLimit} from './skillContract.ts';

/** 背景预留一层；仅超限时按面积选取，不改动拆件草稿或其顺序。 */
export function posterPlanFromParts(items:QuickElementItem[],engine:PosterJob['splitEngine'],copy?:Pick<PosterJob,'texts'|'sourceSize'>) {
 const count=Math.max(0,posterPlanLimit(engine)-1),selected=items.length>count?[...items].sort((a,b)=>b.box[2]*b.box[3]-a.box[2]*a.box[3]).slice(0,count):items;
 const plan:PosterPlanLayer[]=selected.map((item,index)=>({id:`parts-${index}-${item.id}`,name:item.name,description:composeItemPrompt(item)||item.description,role:item.role,box:[...item.box],...(item.role==='text'?{text:item.text??item.spec?.text}:{} )}));
 plan.push({id:'parts-background',name:'干净背景',role:'background',description:'完整干净背景，移除主体、独立装饰及全部文字，补齐被遮挡的背景。',box:[0,0,1,1]});
 return {plan:copy?syncImportedPosterCopy(plan,copy):plan,omitted:items.length-selected.length};
}

/** 文字件的参考文案不能覆盖 OCR 校对；只同步语义归属，字形仍按 OCR 原图坐标提取。 */
export function syncImportedPosterCopy(plan:PosterPlanLayer[],job:Pick<PosterJob,'texts'|'sourceSize'>):PosterPlanLayer[] {
 const slots=plan.filter(l=>l.role==='text');if(!slots.length||!job.texts.length)return plan;
 const copies=new Map(slots.map(l=>[l.id,[] as string[]]));
 for(const text of job.texts){
  const x=(text.sourceBox[0]+text.sourceBox[2]/2)/job.sourceSize.width,y=(text.sourceBox[1]+text.sourceBox[3]/2)/job.sourceSize.height;
  const distance=(l:PosterPlanLayer)=>Math.hypot(Math.max(l.box[0]-x,0,x-l.box[0]-l.box[2]),Math.max(l.box[1]-y,0,y-l.box[1]-l.box[3]));
  const target=[...slots].sort((a,b)=>distance(a)-distance(b)||a.box[2]*a.box[3]-b.box[2]*b.box[3])[0];
  copies.get(target.id)!.push(text.confirmedText);
 }
 return plan.map(l=>l.role==='text'?{...l,text:copies.get(l.id)!.join('\n')||undefined}:l);
}

/** 有计划时只进入编辑，不用默认条目覆盖人工或识别结果。 */
export function manualPosterPlan(job:Pick<PosterJob,'plan'|'texts'>):PosterPlanLayer[] {
 if(job.plan?.length)return structuredClone(job.plan);
 const text=job.texts.map(item=>item.confirmedText).filter(Boolean).join('\n');
 return [
  ...(text?[{id:'lettering',name:'原文字',role:'text' as const,text,description:`原图全部文字，文案：${text}。保留字形像素，排除其它物件。`,box:[0,0,1,1] as PosterBox}]:[]),
  {id:'subject',name:'主体（请命名）',role:'subject',description:'完整主体物件。排除独立装饰、文字、背景、投影和光晕；物件外保持透明。',box:[.2,.2,.6,.6]},
  {id:'background',name:'干净背景',role:'background',description:'完整干净背景，移除主体、独立装饰及全部文字，补齐被遮挡的背景。',box:[0,0,1,1]},
 ];
}

const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
export type PosterPlanHandle='move'|'nw'|'ne'|'sw'|'se';
/** 范围始终在原图内，最小尺寸使用一像素；数值和原图拖动共用。 */
export function clampPosterPlanBox(box:PosterBox,minSize:[number,number]=[.001,.001]):PosterBox {
 if(box.some(value=>!Number.isFinite(value)))throw Error('元素范围必须是有效数字');
 const width=clamp(box[2],minSize[0],1),height=clamp(box[3],minSize[1],1);
 return [clamp(box[0],0,1-width),clamp(box[1],0,1-height),width,height];
}
export function dragPosterPlanBox(box:PosterBox,dx:number,dy:number,handle:PosterPlanHandle,minSize:[number,number]=[.001,.001]):PosterBox {
 if(!Number.isFinite(dx)||!Number.isFinite(dy))return [...box];
 const [x,y,w,h]=clampPosterPlanBox(box,minSize);
 if(handle==='move')return [clamp(x+dx,0,1-w),clamp(y+dy,0,1-h),w,h];
 const right=x+w,bottom=y+h;
 const left=handle.includes('w')?clamp(x+dx,0,right-minSize[0]):x;
 const top=handle.includes('n')?clamp(y+dy,0,bottom-minSize[1]):y;
 const endX=handle.includes('e')?clamp(right+dx,left+minSize[0],1):right;
 const endY=handle.includes('s')?clamp(bottom+dy,top+minSize[1],1):bottom;
 return [left,top,endX-left,endY-top];
}
