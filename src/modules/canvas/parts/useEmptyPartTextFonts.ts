import {useEffect,useRef} from 'react';
import type {QuickElementJob} from '../../../core/types';
import {partTextState,refreshPartText} from '../../../core/partsText';
import {quickElementsBusy} from '../../../core/quickElements';
import {imageFingerprint} from '../../../core/imageKey';

const filling=new Set<string>();
/** 面板和单件入口共用一次补全，失败不在每次渲染时自动重试。 */
export function useEmptyPartTextFonts(job:QuickElementJob|undefined,busy:boolean,onAction:(fn:()=>Promise<QuickElementJob|void>)=>void) {
  const attempted=useRef('');
  useEffect(()=>{
    if(!job||busy||quickElementsBusy(job.id)||filling.has(job.id)||job.items.some(i=>i.textConversion?.mergeOcrPending))return;
    const ids=job.items.filter(i=>i.textMode==='editable'&&partTextState(i)?.texts.some(t=>!t.fontPostScriptName)).map(i=>i.id);
    const key=JSON.stringify([job.id,imageFingerprint(job.sourceSrc),ids.map(id=>[id,job.items.find(i=>i.id===id)!.textConversion!.texts.filter(t=>!t.fontPostScriptName).map(t=>t.id)])]);
    if(!ids.length||attempted.current===key)return;attempted.current=key;
    onAction(async()=>{if(filling.has(job.id)||quickElementsBusy(job.id))return;filling.add(job.id);try{return await refreshPartText(job,ids,true);}finally{filling.delete(job.id);}});
  },[job,busy,onAction]);
}
