import {useRef} from 'react';
import {PopLayer} from '../../../ui/PopSelect';
import {ModelPicker} from '../../../ui/ModelPicker';
import {IcChevronD,IcScan} from '../../../ui/icons';

/** 与 PopSelect 共用浮层和选项样式；顶部复用完整模型选择器，支持嵌套键盘与 Esc。 */
export function PartsRecognitionMenu({value,locked,count,open,onOpen,onModel,onPlan}:{value?:string;locked:boolean;count:number;open:boolean;onOpen:(open:boolean)=>void;onModel:(key?:string)=>void;onPlan:()=>void}) {
  const anchor=useRef<HTMLDivElement>(null);
  return <div ref={anchor} className="pop-wrap qe-detect-menu">
    <button type="button" className={`pop-trigger${open?' open':''}`} aria-label="更多框选方式" aria-expanded={open} disabled={locked} title={count?'重新识别，保留已锁定件':'框选方式'} onClick={()=>onOpen(!open)}><IcChevronD size={13} className="pt-chevron"/></button>
    {open&&<PopLayer anchorRef={anchor} className="qe-recognition-menu" onClose={()=>onOpen(false)}>
      <label className="qe-recognition-model">识图模型<ModelPicker role="chat" compact value={value} disabled={locked} onChange={onModel}/></label>
      <p className="qe-hint">框选与 AI 命名共用；选定后不会自动换模型。</p>
      <div className="pop-list"><button type="button" className="pop-item" aria-label="AI 识别框选" disabled={locked} onClick={()=>{onOpen(false);onPlan();}}><span className="pi-icon"><IcScan size={14}/></span><span className="pi-text"><span className="pi-label">AI 识别框选</span>{!!count&&<span className="pi-desc">重新识别，保留已锁定件</span>}</span></button></div>
    </PopLayer>}
  </div>;
}
