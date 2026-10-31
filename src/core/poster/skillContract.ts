import type {PosterJob,PosterPlanLayer} from '../types';
import {productLinkErrors} from './products.ts';
export function posterPlanLimit(engine:PosterJob['splitEngine']){return engine==='sam2'||engine==='grabcut'?16:6;}
export function posterPlanEngineRules(engine:PosterJob['splitEngine']){return `本次执行引擎：${engine??'ming'}；语义层上限以本条为准：2至${posterPlanLimit(engine)}层（覆盖旧版Skill中的六层限制）。每个独立实体和每个产品的独立效果分别列层，不因上限而合并不同产品的阴影。超出上限须明确说明未覆盖部分，不得声称完整拆分。`;}
export function validatePosterPlan(raw:unknown,confirmedCopy:string[],engine?:PosterJob['splitEngine']):{ok:boolean;errors:string[];layers?:PosterPlanLayer[]}{
 const errors:string[]=[];const layers=(raw as {layers?:unknown[]})?.layers;
 const limit=posterPlanLimit(engine);
 if(!Array.isArray(layers)||layers.length<2||layers.length>limit)return {ok:false,errors:[`layers必须包含2至${limit}个语义层`]};
 const ids=new Set<string>(),copies:string[]=[];
 layers.forEach((raw,i)=>{const l=raw as PosterPlanLayer;
  if(!l||typeof l.id!=='string'||ids.has(l.id))errors.push(`layers[${i}].id缺失或重复`);else ids.add(l.id);
  if(!['text','subject','logo','decoration','background'].includes(l?.role))errors.push(`layers[${i}].role无效`);
  if(!Array.isArray(l?.box)||l.box.length!==4||l.box.some(v=>!Number.isFinite(v)||v<0||v>1)||l.box[2]<=0||l.box[3]<=0||l.box[0]+l.box[2]>1.00001||l.box[1]+l.box[3]>1.00001)errors.push(`layers[${i}].box必须在画布内`);
  if(typeof l?.description!=='string'||!l.description.trim()||typeof l.name!=='string')errors.push(`layers[${i}]缺少名称或分层描述`);
  if(l?.role==='text'&&typeof l.text==='string')copies.push(...l.text.split('\n'));
  if(l?.effect!==undefined&&(!['shadow','glow','reflection'].includes(l.effect)||l.role!=='decoration'))errors.push(`layers[${i}].effect仅允许装饰层的shadow/glow/reflection`);
  if(l?.attachments!==undefined&&(l.role!=='subject'||!Array.isArray(l.attachments)||l.attachments.length>16||l.attachments.some(v=>typeof v!=='string'||!v.trim()||v.length>100)))errors.push(`layers[${i}].attachments必须是主体附属品名称列表`);
  for(const key of ['positivePoints','negativePoints'] as const)if(l?.[key]!==undefined&&(!Array.isArray(l[key])||l[key]!.length>32||l[key]!.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1))))errors.push(`layers[${i}].${key}必须是归一化坐标点`);
  if(l?.transparentMaterial!==undefined&&typeof l.transparentMaterial!=='boolean')errors.push(`layers[${i}].transparentMaterial必须是布尔值`);
 });
 if((layers[layers.length-1] as PosterPlanLayer)?.role!=='background'||layers.slice(0,-1).some(l=>(l as PosterPlanLayer)?.role==='background'))errors.push('背景必须只有一层且位于最后');
 const expected=confirmedCopy.flatMap(t=>t.split('\n'));
 for(const copy of expected)if(copies.filter(t=>t===copy).length!==expected.filter(t=>t===copy).length)errors.push(`确认文案归属不符：${copy.slice(0,30)}`);
 if(copies.some(t=>!expected.includes(t)))errors.push('层计划不得新增或改写确认文案');
 errors.push(...productLinkErrors(layers.filter(l=>l&&typeof l==='object') as PosterPlanLayer[]));
 return {ok:!errors.length,errors,layers:errors.length?undefined:layers as PosterPlanLayer[]};
}
