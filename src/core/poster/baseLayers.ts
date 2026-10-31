import type {PosterJob} from '../types';
/** 按文字关联隐藏旧像素；艺术字与正文不能再共用一个不可拆的开关。 */
export function posterBaseLayers(job:PosterJob){
 const allEditable=job.texts.length>0&&job.texts.every(t=>t.mode==='editable');
 return job.layers.filter(l=>!l.textId).map(l=>{
  const visible=l.visibilityBeforeTextReplacement??l.visible;
  const replace=l.sourceTextId?job.texts.some(t=>t.id===l.sourceTextId&&t.mode==='editable'):allEditable&&l.role==='text';
  return job.originalTextCleared&&replace?{...l,visibilityBeforeTextReplacement:visible,visible:false}:{...l,visible,visibilityBeforeTextReplacement:undefined};
 });
}
