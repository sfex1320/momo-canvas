import {memo,useRef} from 'react';
import type {PosterPlanLayer,QuickElementItem,QuickElementJob} from '../../../core/types';
import {PosterPlanOverlay} from '../PosterPlanOverlay';
import {useBoard} from '../../../core/stores/boardStore';
import {quickElementReady} from '../../../core/quickElementRules';
import {editQuickElements,latestQuickElements} from '../../../core/quickElements';

type PartPreviewLayer=PosterPlanLayer&{boxLocked?:boolean;boxUnlocked?:boolean;jobId?:string};
const previewJob=(items:QuickElementItem[]|undefined)=>useBoard.getState().nodes.map(n=>(n.data as {quickElementJob?:QuickElementJob}).quickElementJob).find(job=>job?.items===items);

/** 只缓存叠框所需字段；勾选和结果检查变化不复制图片引用，也不使预览失效。 */
export function usePartsPreviewPlan(items:QuickElementItem[]|undefined) {
  // 面板已按草稿更新；读取当前来源，仅把锁状态加入精确的预览缓存。
  const job=previewJob(items),ref=useRef<PartPreviewLayer[]>([]),previous=ref.current;
  const boxLocked=(item:QuickElementItem)=>!!job&&quickElementReady(job,item)&&!item.boxUnlocked;
  if(previous.length!==(items?.length??0)||items?.some((item,n)=>previous[n].id!==item.id||previous[n].name!==item.name||previous[n].box!==item.box||previous[n].boxLocked!==boxLocked(item)||previous[n].boxUnlocked!==item.boxUnlocked||previous[n].jobId!==job?.id))
    ref.current=items?.map(item=>({id:item.id,name:item.name,description:'',role:'subject',box:item.box,boxLocked:boxLocked(item),boxUnlocked:item.boxUnlocked,jobId:job?.id}))??[];
  return ref.current;
}

export const PartsPreview = memo(function PartsPreview({plan,sourceSize,selectedId,result,src,preview,background,actualPixels,locked,readOnly,selectionIds,onPreview,onBackground,onPixels,onSelection,onBoxes,onLockedMove,onSelect,onChange}: {
  plan:PartPreviewLayer[];sourceSize:QuickElementJob['sourceSize'];selectedId:string;result:QuickElementItem['result'];src:string|undefined;
  preview:'source'|'result';background:'checker'|'white'|'black';actualPixels:boolean;locked:boolean;readOnly:boolean;selectionIds:string[];
  onPreview:(value:'source'|'result')=>void;onBackground:(value:'checker'|'white'|'black')=>void;onPixels:()=>void;onSelection:(ids:string[])=>void;onBoxes:(boxes:{id:string;box:QuickElementItem['box']}[])=>void;onLockedMove:()=>void;onSelect:(id:string)=>void;onChange:(id:string,box:QuickElementItem['box'])=>void;
}) {
  const previewSrc=preview==='result'&&result?result.src:src;
  const unlock=(id:string)=>{const jobId=plan.find(p=>p.id===id)?.jobId,job=useBoard.getState().nodes.map(n=>(n.data as {quickElementJob?:QuickElementJob}).quickElementJob).find(j=>j?.id===jobId);if(!job||locked||readOnly)return;const current=latestQuickElements(job);editQuickElements(current,{items:current.items.map(i=>i.id===id?{...i,boxUnlocked:true}:i)});};
  return <section className="qe-preview"><div className="qe-toolbar"><button className="btn sm" aria-pressed={preview==='source'} onClick={()=>onPreview('source')}>原图与范围</button><button className="btn sm" disabled={!result} aria-pressed={preview==='result'} onClick={()=>onPreview('result')}>当前素材</button>
    {preview==='result'&&<>{(['checker','white','black'] as const).map((v,i)=><button className="btn sm" key={v} aria-pressed={background===v} onClick={()=>onBackground(v)}>{['棋盘底','白底','黑底'][i]}</button>)}<button className="btn sm" aria-pressed={actualPixels} onClick={onPixels}>{actualPixels?'适合窗口':'实际像素'}</button></>}
  </div><div className={`qe-image ${preview==='result'?`${background}${actualPixels?' actual':''}`:''}`}><div className="qe-image-stage">{previewSrc&&<img src={previewSrc} alt={preview==='source'?'原图拆件范围':'当前独立素材'}/>}
    {preview==='source'&&<PosterPlanOverlay plan={plan} selectedId={selectedId} size={sourceSize} disabled={locked} readOnly={readOnly}
      locked={id=>!!plan.find(p=>p.id===id)?.boxLocked} onUnlock={unlock}
      selection={{ids:selectionIds,onChange:onSelection,onBoxes,onLocked:onLockedMove}} onSelect={onSelect} onChange={onChange}/>}
  </div></div><p className="qe-hint">{preview==='source'?`已选 ${selectionIds.length} 件 · 单击独选 · Shift/Ctrl/Cmd 点击切换 · Alt 循环重叠框 · 空白拖动框选，Shift 任意起点追加${!readOnly?' · 拖动或方向键移动全部未锁定选择':' · 只读预览'}`:result?`${result.width}×${result.height} 像素 · ${result.mask?.mode==='none'?'不抠底 · 保留整图':result.alpha.message}${result.mask?.mode==='none'&&result.notice?.includes('补满透明区域')?' · '+result.notice:''}`:''}</p>
  {preview==='source'&&plan.find(p=>p.id===selectedId)?.boxUnlocked&&<p className="qe-hint" role="status">已解锁：移动或改尺寸后该件需要重绘</p>}</section>;
});
