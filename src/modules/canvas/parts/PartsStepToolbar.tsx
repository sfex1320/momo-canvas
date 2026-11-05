import {memo} from 'react';
import {PopSelect} from '../../../ui/PopSelect';
import {IcPlus,IcMerge,IcTrash,IcWand,IcScan} from '../../../ui/icons';

export const PartsStepToolbar = memo(function PartsStepToolbar({locked,count,mergeCount,hasSelected,onDetect,onPlan,onAdd,onMerge,onRemove,onDescribe,onClear}: {
  locked:boolean;count:number;mergeCount:number;hasSelected:boolean;
  onDetect:()=>void;onPlan:()=>void;onAdd:()=>void;onMerge:()=>void;onRemove:()=>void;onDescribe:()=>void;onClear:()=>void;
}) {
  return <fieldset className="qe-step-tools" disabled={locked} aria-label="框选与调整工具栏">
    <div className="qe-tool-group"><span>① 框选</span><div className="qe-split"><button className="btn sm primary" disabled={!!count} title={count?'已有部件，先清空再重新框选':undefined} onClick={onDetect}>自动框选（本地·免费）</button><PopSelect size="sm" className="qe-detect-menu" aria-label="更多框选方式" value="" placeholder="" title={count?'已有部件，先清空再重新框选':'框选方式'} disabled={!!count} options={[{value:'ai',label:'AI 识别框选',icon:<IcScan size={14}/>}]} onChange={onPlan}/></div></div>
    <div className="qe-tool-group"><span>② 调整</span><button className="btn sm" onClick={onAdd}><IcPlus size={14}/>添加</button><button className="btn sm" aria-label={`合并为一件（${mergeCount}）`} disabled={mergeCount<2} title={mergeCount<2?'Shift 点击至少两件后合并':undefined} onClick={onMerge}><IcMerge size={14}/>合并（{mergeCount}）</button><button className="btn sm" disabled={!hasSelected&&!mergeCount} onClick={onRemove}><IcTrash size={14}/>删除</button></div>
    <div className="qe-tool-group"><span>③ 命名</span><button className="btn sm" disabled={!count} onClick={onDescribe}><IcWand size={14}/>AI 命名与描述</button></div>
    <button className="btn sm qe-clear" disabled={!count} onClick={onClear}>清空</button>
  </fieldset>;
});
