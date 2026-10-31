import type {PosterBox,PosterJob,PosterPlanLayer} from '../types';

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
