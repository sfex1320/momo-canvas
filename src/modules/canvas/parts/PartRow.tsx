import {memo} from 'react';
import type {QuickElementItem} from '../../../core/types';
import {partMaskNames,partMaskHint,isShapeMask} from '../../../core/partsMask';
import {partDescriptionStale} from '../../../core/partsPrompt';
import {IcTrash,IcLock} from '../../../ui/icons';
import {quickElementTextOnly} from '../../../core/quickElementRules';

/** 行只消费本件引用和可见状态；拖动手势由列表统一持有，不订阅整份草稿。 */
export const PartRow = memo(function PartRow({item,index,active,ready,selected,expanded,locked,onSelect,onCheck,onCheckStart,onCheckMove,onCheckEnd,onRemove,onOpen}: {
  item:QuickElementItem;index:number;active:boolean;ready:boolean;selected:boolean;expanded:boolean;locked:boolean;
  onSelect:(id:string,shift:boolean,toggle:boolean)=>void;onCheck:(id:string,checked:boolean)=>void;
  onCheckStart:(id:string,target:boolean,y:number,pointerId:number)=>void;onCheckMove:(x:number,y:number,pointerId:number)=>void;onCheckEnd:()=>void;
  onRemove:(id:string)=>void;onOpen:(id:string,anchor:HTMLElement)=>void;
}) {
  const status=item.status==='running'?'处理中':quickElementTextOnly(item)?'纯文字，无需重绘':ready?'就绪':item.result||item.status==='failed'||item.status==='stopped'?'需处理':'未处理';
  return <div data-part-id={item.id} className={`qe-task${active?' on':''}${selected?' merge-selected':''}`} onClick={e=>{if(!locked)onSelect(item.id,e.shiftKey,e.ctrlKey||e.metaKey);}}>
    <input type="checkbox" aria-label={`参与批量：${item.name}`} checked={item.selected} disabled={locked}
      onPointerDown={e=>{if(e.button!==0||locked)return;e.preventDefault();e.stopPropagation();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);onCheckStart(item.id,!item.selected,e.clientY,e.pointerId);}}
      onPointerMove={e=>onCheckMove(e.clientX,e.clientY,e.pointerId)} onPointerUp={e=>{onCheckEnd();if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}} onPointerCancel={onCheckEnd} onLostPointerCapture={onCheckEnd}
      onClick={e=>e.stopPropagation()} onChange={e=>{if((e.nativeEvent as MouseEvent).detail===0)onCheck(item.id,e.target.checked);}}/>
    <span className="qe-task-index">{index+1}</span><button className="qe-task-name" disabled={locked} aria-pressed={selected} title="单击独选，Ctrl/Cmd 点击切换，Shift 点击选择连续范围；勾选框仅控制参与批量">{ready&&!item.boxUnlocked&&<span className="qe-row-lock" title="已完成重绘，识别框已锁定"><IcLock size={12}/></span>}{item.name}</button>
    <span className="qe-task-status" title={item.error||(item.result?`${item.result.width}×${item.result.height}`:undefined)}><small>{status}</small>{partDescriptionStale(item)&&<small className="qe-hint">描述待更新</small>}{ready&&item.result?.method!=='text-only'&&(item.result?.mask?.mode==='none'?<span className="qe-badge">不抠底 · 保留整图</span>:item.result?.mask&&isShapeMask(item.result.mask.mode)?<span className="qe-badge">{partMaskNames[item.result.mask.mode]}</span>:item.result?.alpha.kind!=='transparent'&&<span className="qe-badge">无透明底</span>)}{ready&&item.result?.mask?.mode!=='none'&&item.mask?.mode!=='none'&&item.result?.maskHint==='full-bleed'&&<span className="qe-badge" title={partMaskHint}>满屏近底色</span>}{ready&&!item.result?.meetsTarget&&<span className="qe-badge">低于目标像素</span>}</span>
    <button className="qe-delete-item icon-btn" aria-label="删除本件" title="删除本件（Delete），5 秒内可撤销" disabled={locked} onClick={e=>{e.stopPropagation();onRemove(item.id);}}><IcTrash size={14}/></button>
    <button className="qe-item-trigger icon-btn" aria-label={`设置构件：${item.name}`} aria-expanded={expanded} aria-haspopup="dialog" disabled={locked}
      onClick={e=>{e.stopPropagation();onOpen(item.id,e.currentTarget.closest<HTMLElement>('.qe-task')!);}}>▸</button>
  </div>;
});
