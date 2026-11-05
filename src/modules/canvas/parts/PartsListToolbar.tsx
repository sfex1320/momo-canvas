import {memo,type RefObject} from 'react';
import {InfoTip} from '../../../ui/InfoTip';

export const PartsListToolbar = memo(function PartsListToolbar({step,locked,count,chosen,mergeCount,batchOpen,batchAnchor,onBatch,onMerge,onChecks}: {
  step:2|3;locked:boolean;count:number;chosen:number;mergeCount:number;batchOpen:boolean;batchAnchor:RefObject<HTMLButtonElement|null>;
  onBatch:()=>void;onMerge:()=>void;onChecks:(value:boolean|'invert')=>void;
}) {
  return <>
    <div className="qe-list-head"><h3>{step===2?'② 识别框选':'③ 高清重绘'} <InfoTip label="拆件流程说明">框选只保存范围，不生成裁片节点；按总稿逐件重绘，检查真实 Alpha 和清晰度后交付。</InfoTip></h3>
      <button ref={batchAnchor} className="btn sm" disabled={locked} aria-expanded={batchOpen} onClick={onBatch}>批量设置</button></div>
    {step===3&&mergeCount>=2&&<button className="btn sm qe-merge-action" disabled={locked} onClick={onMerge}>合并为一件（{mergeCount}）</button>}
    <div className="qe-check-tools"><span>已勾选 {chosen}/{count}</span><button className="btn sm" disabled={locked} onClick={()=>onChecks(true)}>全选</button><button className="btn sm" disabled={locked} onClick={()=>onChecks('invert')}>反选</button><button className="btn sm" aria-label="取消勾选" disabled={locked} onClick={()=>onChecks(false)}>取消</button></div>
  </>;
});
