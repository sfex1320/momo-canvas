import {memo} from 'react';
import {PartsRecognitionMenu} from './PartsRecognitionMenu';
import {IcPlus,IcMerge,IcTrash,IcWand} from '../../../ui/icons';

export const PartsStepToolbar = memo(function PartsStepToolbar({locked,count,mergeCount,hasSelected,recognitionModelId,recognitionOpen,onRecognitionOpen,onRecognitionModel,onDetect,onPlan,onAdd,onMerge,onRemove,onDescribe,onClear}: {
  locked:boolean;count:number;mergeCount:number;hasSelected:boolean;recognitionModelId?:string;recognitionOpen:boolean;onRecognitionOpen:(open:boolean)=>void;onRecognitionModel:(key?:string)=>void;
  onDetect:()=>void;onPlan:()=>void;onAdd:()=>void;onMerge:()=>void;onRemove:()=>void;onDescribe:()=>void;onClear:()=>void;
}) {
  return <fieldset className="qe-step-tools" disabled={locked} aria-label="框选与调整工具栏">
    <div className="qe-tool-group"><span>① 框选</span><div className="qe-split"><button className="btn sm primary"  title={count?'重新框选，保留已锁定件':undefined} onClick={onDetect}>自动框选（本地·免费）</button><PartsRecognitionMenu value={recognitionModelId} locked={locked} count={count} open={recognitionOpen} onOpen={onRecognitionOpen} onModel={onRecognitionModel} onPlan={onPlan}/></div></div>
    <div className="qe-tool-group"><span>② 调整</span><button className="btn sm" onClick={onAdd}><IcPlus size={14}/>添加</button><button className="btn sm" aria-label={`合并为一件（${mergeCount}）`} disabled={mergeCount<2} title={mergeCount<2?'选择至少两件后合并（Ctrl/Cmd+E）':'合并选择（Ctrl/Cmd+E）'} onClick={onMerge}><IcMerge size={14}/>合并（{mergeCount}）</button><button className="btn sm" disabled={!hasSelected&&!mergeCount} title="删除选择（Delete），5 秒内可撤销" onClick={onRemove}><IcTrash size={14}/>删除</button></div>
    <div className="qe-tool-group"><span>③ 命名</span><button className="btn sm" disabled={!count} onClick={onDescribe}><IcWand size={14}/>AI 命名与描述</button></div>
    <button className="btn sm qe-clear" disabled={!count} onClick={onClear}>清空</button>
  </fieldset>;
});
