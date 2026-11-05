import {memo,useRef} from 'react';
import type {PosterPlanLayer,QuickElementItem,QuickElementJob} from '../../../core/types';
import {PosterPlanOverlay} from '../PosterPlanOverlay';

/** 只缓存叠框所需字段；勾选和结果检查变化不复制图片引用，也不使预览失效。 */
export function usePartsPreviewPlan(items:QuickElementItem[]|undefined) {
  const ref=useRef<PosterPlanLayer[]>([]),previous=ref.current;
  if(previous.length!==(items?.length??0)||items?.some((item,n)=>previous[n].id!==item.id||previous[n].name!==item.name||previous[n].box!==item.box))
    ref.current=items?.map(item=>({id:item.id,name:item.name,description:'',role:'subject',box:item.box}))??[];
  return ref.current;
}

export const PartsPreview = memo(function PartsPreview({plan,sourceSize,selectedId,result,src,preview,background,actualPixels,locked,readOnly,mergeSelection,onPreview,onBackground,onPixels,onToggleMerge,onSelect,onChange}: {
  plan:PosterPlanLayer[];sourceSize:QuickElementJob['sourceSize'];selectedId:string;result:QuickElementItem['result'];src:string|undefined;
  preview:'source'|'result';background:'checker'|'white'|'black';actualPixels:boolean;locked:boolean;readOnly:boolean;mergeSelection:string[];
  onPreview:(value:'source'|'result')=>void;onBackground:(value:'checker'|'white'|'black')=>void;onPixels:()=>void;onToggleMerge:(id:string)=>void;onSelect:(id:string)=>void;onChange:(id:string,box:QuickElementItem['box'])=>void;
}) {
  const previewSrc=preview==='result'&&result?result.src:src;
  return <section className="qe-preview"><div className="qe-toolbar"><button className="btn sm" aria-pressed={preview==='source'} onClick={()=>onPreview('source')}>原图与范围</button><button className="btn sm" disabled={!result} aria-pressed={preview==='result'} onClick={()=>onPreview('result')}>当前素材</button>
    {preview==='result'&&<>{(['checker','white','black'] as const).map((v,i)=><button className="btn sm" key={v} aria-pressed={background===v} onClick={()=>onBackground(v)}>{['棋盘底','白底','黑底'][i]}</button>)}<button className="btn sm" aria-pressed={actualPixels} onClick={onPixels}>{actualPixels?'适合窗口':'实际像素'}</button></>}
  </div><div className={`qe-image ${preview==='result'?`${background}${actualPixels?' actual':''}`:''}`}><div className="qe-image-stage">{previewSrc&&<img src={previewSrc} alt={preview==='source'?'原图拆件范围':'当前独立素材'}/>}
    {preview==='source'&&<PosterPlanOverlay plan={plan} selectedId={selectedId} size={sourceSize} disabled={locked} readOnly={readOnly}
      multiSelection={{ids:mergeSelection,onToggle:onToggleMerge}} onSelect={onSelect} onChange={onChange}/>}
  </div></div><p className="qe-hint">{preview==='source'?`点击选件 · Alt 切换重叠框 · Shift 多选合并${!readOnly?' · 拖动调整范围':''}`:result?`${result.width}×${result.height} 像素 · ${result.alpha.message}`:''}</p></section>;
});
