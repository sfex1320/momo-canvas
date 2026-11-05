import {useRef,useState} from 'react';
import type {PosterBox,PosterPlanLayer} from '../../core/types';
import {dragPosterPlanBox,type PosterPlanHandle} from '../../core/poster/manualPlan';
import {IcLock} from '../../ui/icons';

/** 复用原图预览定位元素，拖动预览只在松手后提交一次草稿。 */
export function PosterPlanOverlay({plan,selectedId,size,disabled,onSelect,onChange,aspect,readOnly=false,multiSelection,locked,onUnlock,stacking='area'}:{plan:PosterPlanLayer[];selectedId:string;size:{width:number;height:number};disabled:boolean;onSelect:(id:string)=>void;onChange:(id:string,box:PosterBox)=>void;aspect?:number|((id:string)=>number);readOnly?:boolean;multiSelection?:{ids:readonly string[];onToggle:(id:string)=>void};locked?:(id:string)=>boolean;onUnlock?:(id:string)=>void;stacking?:'area'|'order'}){
 const drag=useRef<{id:string;box:PosterBox;x:number;y:number;width:number;height:number;handle:PosterPlanHandle;next:PosterBox}|null>(null);
 const pointerSelected=useRef(false);
 const [draft,setDraft]=useState<{id:string;box:PosterBox}|null>(null);
 const minimum:[number,number]=[1/Math.max(1,size.width),1/Math.max(1,size.height)];
 const area=(layer:PosterPlanLayer)=>layer.box[2]*layer.box[3];
 // 海报默认让小框在上；原位组装显式使用底→顶层序，选中态不改变层序。
 const layers=plan.filter(layer=>layer.role!=='background'&&layer.role!=='text');
 const stacked=stacking==='order'?layers:[...layers].sort((a,b)=>area(b)-area(a));
 const finish=()=>{const current=drag.current;drag.current=null;setDraft(null);if(current&&!disabled&&!readOnly&&!locked?.(current.id)&&current.next.some((value,index)=>value!==current.box[index]))onChange(current.id,current.next);};
 return <div className="poster-plan-overlay">{layers.map(layer=>{
  const box=draft?.id===layer.id?draft.box:layer.box,selected=layer.id===selectedId;
  const merged=!!multiSelection?.ids.includes(layer.id),boxLocked=!!locked?.(layer.id);
  return <button type="button" key={layer.id} className={`poster-plan-box${selected?' on':''}${merged?' merge-selected':''}`} aria-label={`编辑元素范围：${layer.name}`} aria-pressed={selected} disabled={disabled} data-merge-selected={multiSelection?merged:undefined}
   style={{left:`${box[0]*100}%`,top:`${box[1]*100}%`,width:`${box[2]*100}%`,height:`${box[3]*100}%`,zIndex:stacked.indexOf(layer)+1}}
   title={`点击选件，Alt 切换重叠框${multiSelection?'，Shift 多选合并':''}${readOnly?'':boxLocked?'；识别框已锁定':'；拖动移动，四角调整范围'}`} onClick={event=>{if(pointerSelected.current&&event.detail>0){pointerSelected.current=false;return;}if(multiSelection&&event.shiftKey)multiSelection.onToggle(layer.id);else onSelect(layer.id);}}
   onPointerDown={event=>{if(disabled||event.button!==0)return;event.preventDefault();event.stopPropagation();pointerSelected.current=true;event.currentTarget.focus({preventScroll:true});
    const rect=event.currentTarget.parentElement!.getBoundingClientRect(),x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
    const hits=layers.filter(i=>x>=i.box[0]&&y>=i.box[1]&&x<=i.box[0]+i.box[2]&&y<=i.box[1]+i.box[3]).sort((a,b)=>stacking==='order'?layers.indexOf(b)-layers.indexOf(a):area(a)-area(b));
    const handle=(event.target as HTMLElement).dataset.resize as PosterPlanHandle|undefined;
    const hit=event.altKey&&hits.length?hits[(hits.findIndex(i=>i.id===selectedId)+1)%hits.length]:handle?layer:hits[0]??layer;
    if(multiSelection&&event.shiftKey){multiSelection.onToggle(hit.id);return;}
    onSelect(hit.id);if(event.altKey||readOnly||locked?.(hit.id))return;
    drag.current={id:hit.id,box:[...hit.box],next:[...hit.box],x:event.clientX,y:event.clientY,width:rect.width,height:rect.height,handle:handle??'move'};event.currentTarget.setPointerCapture(event.pointerId);}}
   onPointerMove={event=>{const current=drag.current;if(!current)return;
    const dx=(event.clientX-current.x)/current.width,dy=(event.clientY-current.y)/current.height;
    const ratio=typeof aspect==='function'?aspect(current.id):aspect;
    if(ratio&&Number.isFinite(ratio)&&ratio>0){
     const [x,y,w,h]=current.box,handle=current.handle;
     if(handle==='move')current.next=[x+dx,y+dy,w,h];
     else{
      const normalized=ratio*size.height/size.width,wx=handle.includes('w')?-dx:dx,hy=handle.includes('n')?-dy:dy;
      const change=Math.abs(wx/w)>=Math.abs(hy/h)?wx:hy*normalized;
      const width=Math.max(minimum[0],minimum[1]*normalized,w+change),height=width/normalized;
      current.next=[handle.includes('w')?x+w-width:x,handle.includes('n')?y+h-height:y,width,height];
     }
    }else current.next=dragPosterPlanBox(current.box,dx,dy,current.handle,minimum);
    setDraft({id:current.id,box:current.next});}}
   onPointerUp={finish} onPointerCancel={()=>{drag.current=null;setDraft(null);}} onLostPointerCapture={()=>{if(drag.current)finish();}}
   onKeyDown={event=>{const direction=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[event.key];if(disabled||readOnly||boxLocked||!direction)return;event.preventDefault();const step=event.shiftKey?10:1;onChange(layer.id,aspect?[layer.box[0]+direction[0]*step/size.width,layer.box[1]+direction[1]*step/size.height,layer.box[2],layer.box[3]]:dragPosterPlanBox(layer.box,direction[0]*step/size.width,direction[1]*step/size.height,'move',minimum));}}>
   <span className="poster-plan-box-name">{layer.name}</span>
   {boxLocked&&<span className="qe-overlay-lock" role="button" tabIndex={disabled?-1:0} aria-label={`解锁识别框：${layer.name}`} title="已完成重绘，点击解锁识别框" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(!disabled&&!readOnly)onUnlock?.(layer.id);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!disabled&&!readOnly)onUnlock?.(layer.id);}}}><IcLock size={14}/></span>}
   {selected&&!readOnly&&!boxLocked&&(['nw','ne','sw','se'] as const).map(handle=><span key={handle} data-resize={handle} className={`poster-plan-handle ${handle}`} aria-hidden="true"/>)}
  </button>;
 })}</div>;
}
