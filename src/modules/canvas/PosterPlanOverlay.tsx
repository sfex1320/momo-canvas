import {useEffect,useRef,useState} from 'react';
import type {PosterBox,PosterPlanLayer} from '../../core/types';
import {clampPosterPlanBox,dragPosterPlanBox,type PosterPlanHandle} from '../../core/poster/manualPlan';
import {IcLock} from '../../ui/icons';

/** 复用原图预览定位元素，拖动预览只在松手后提交一次草稿。 */
type PartsSelection={ids:readonly string[];onChange:(ids:string[])=>void;onBoxes:(boxes:{id:string;box:PosterBox}[])=>void;onLocked:()=>void};
type OverlayProps={plan:PosterPlanLayer[];selectedId:string;size:{width:number;height:number};disabled:boolean;onSelect:(id:string)=>void;onChange:(id:string,box:PosterBox)=>void;aspect?:number|((id:string)=>number);readOnly?:boolean;multiSelection?:{ids:readonly string[];onToggle:(id:string)=>void};locked?:(id:string)=>boolean;onUnlock?:(id:string)=>void;stacking?:'area'|'order';selection?:PartsSelection};
export function PosterPlanOverlay(props:OverlayProps){
 // 拆件选择独立启用；海报、文字定位与④组装仍走原有手势。
 return props.selection?<PartsSelectionOverlay {...props} selection={props.selection}/>:<LegacyPlanOverlay {...props}/>;
}
function LegacyPlanOverlay({plan,selectedId,size,disabled,onSelect,onChange,aspect,readOnly=false,multiSelection,locked,onUnlock,stacking='area'}:OverlayProps){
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

/** 拆件统一选择：指针期间只绘制临时框，松手一次提交全部变化件。 */
function PartsSelectionOverlay({plan,selectedId,size,disabled,readOnly,locked,onUnlock,selection}:OverlayProps&{selection:PartsSelection}){
 const MODIFIED_CLICK_SLOP=6,CLICK_SLOP=3; // CSS 像素：修饰键点击容忍手抖，普通拖动保持原阈值。
 const layers=plan.filter(i=>i.role!=='background'&&i.role!=='text'),stacked=[...layers].sort((a,b)=>b.box[2]*b.box[3]-a.box[2]*a.box[3]);
 type Handle=PosterPlanHandle|'n'|'s'|'w'|'e';
 type Gesture={x:number;y:number;width:number;height:number;left:number;top:number;hit?:string;handle:Handle;ids:string[];base:string[];boxes:{id:string;box:PosterBox}[];bounds?:PosterBox;next?:{id:string;box:PosterBox}[];rubber:boolean;toggle:boolean;shift:boolean;alt:boolean;moved:boolean};
 const gesture=useRef<Gesture|null>(null),[draft,setDraft]=useState<{id:string;box:PosterBox}[]>([]),[rubber,setRubber]=useState<PosterBox|null>(null);
 const rootRef=useRef<HTMLDivElement>(null),cancelGesture=useRef<()=>boolean>(()=>false);
 useEffect(()=>{const root=rootRef.current, cancel=(e:Event)=>{if(cancelGesture.current())e.preventDefault();};root?.addEventListener('parts-cancel-gesture',cancel);return()=>root?.removeEventListener('parts-cancel-gesture',cancel);},[]);
 const toggle=(id:string,base=selection.ids)=>base.includes(id)?base.filter(v=>v!==id):[...base,id];
 const enclosing=(boxes:PosterBox[]):PosterBox=>{const x=Math.min(...boxes.map(b=>b[0])),y=Math.min(...boxes.map(b=>b[1]));return [x,y,Math.max(...boxes.map(b=>b[0]+b[2]))-x,Math.max(...boxes.map(b=>b[1]+b[3]))-y];};
 const selected=layers.filter(i=>selection.ids.includes(i.id)),lockedCount=selected.filter(i=>locked?.(i.id)).length;
 const bounds=selected.length>=2?enclosing(selected.map(i=>draft.find(d=>d.id===i.id)?.box??i.box)):undefined;
 const finish=(cancel=false)=>{const g=gesture.current;gesture.current=null;rootRef.current?.removeAttribute('data-parts-gesture');
  if(g&&cancel)selection.onChange(g.base);
  if(g&&!cancel&&!disabled){if(!g.moved||g.toggle&&!g.shift){if(g.bounds)return;if(g.hit)selection.onChange(g.toggle?toggle(g.hit,g.base):[g.hit]);else selection.onChange(g.toggle?g.base:[]);}
   else if(!g.rubber&&!readOnly&&g.next?.length)selection.onBoxes(g.next);}
  setDraft([]);setRubber(null);
 };
 cancelGesture.current=()=>{if(!gesture.current)return false;finish(true);return true;};
 return <div ref={rootRef} className="poster-plan-overlay qe-selection-overlay" onPointerDown={e=>{
  if(disabled||e.button!==0||(e.target as HTMLElement).closest('.qe-overlay-lock'))return;e.preventDefault();e.stopPropagation();
  const root=e.currentTarget,rect=root.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
  const hits=layers.filter(i=>x>=i.box[0]&&y>=i.box[1]&&x<=i.box[0]+i.box[2]&&y<=i.box[1]+i.box[3]).sort((a,b)=>a.box[2]*a.box[3]-b.box[2]*b.box[3]);
  const handle=(e.target as HTMLElement).dataset.resize as Handle|undefined,group=!!(e.target as HTMLElement).dataset.groupResize;
  const hit=handle?layers.find(i=>i.id===selectedId):e.altKey&&hits.length?hits[(hits.findIndex(i=>i.id===selectedId)+1)%hits.length]:e.ctrlKey||e.metaKey?hits[0]:e.shiftKey?(hits.find(i=>!selection.ids.includes(i.id))??hits[0]):hits[0];
  const base=[...selection.ids],modified=!handle&&(e.shiftKey||e.ctrlKey||e.metaKey),ids=group?base:hit?(base.includes(hit.id)?base:[hit.id]):[];
  const boxes=layers.filter(i=>ids.includes(i.id)&&!locked?.(i.id)).map(i=>({id:i.id,box:[...i.box] as PosterBox}));
  gesture.current={x:e.clientX,y:e.clientY,width:rect.width,height:rect.height,left:rect.left,top:rect.top,hit:hit?.id,handle:handle??'move',ids,base,boxes,bounds:group?bounds:undefined,rubber:!handle&&!e.ctrlKey&&!e.metaKey&&(e.shiftKey||!hit),toggle:modified,shift:!handle&&e.shiftKey&&!e.ctrlKey&&!e.metaKey,alt:!handle&&e.altKey,moved:false};
  root.dataset.partsGesture='true';
  (hit?Array.from(root.querySelectorAll<HTMLButtonElement>('[data-selection-id]')).find(el=>el.dataset.selectionId===hit.id):root)?.focus({preventScroll:true});root.setPointerCapture(e.pointerId);
  if(hit&&!modified&&!base.includes(hit.id))selection.onChange([hit.id]);
 }} onPointerMove={e=>{
  const g=gesture.current;if(!g||disabled)return;let dx=(e.clientX-g.x)/g.width,dy=(e.clientY-g.y)/g.height;
  if(!g.moved&&(g.toggle?Math.hypot(e.clientX-g.x,e.clientY-g.y)<=MODIFIED_CLICK_SLOP:Math.hypot(e.clientX-g.x,e.clientY-g.y)<CLICK_SLOP))return;
  if(!g.moved){g.moved=true;if(!g.rubber&&!g.toggle&&!readOnly&&!g.alt){selection.onChange(g.hit?[...g.ids.filter(id=>id!==g.hit),g.hit]:g.ids);if(g.ids.some(id=>locked?.(id)))selection.onLocked();}}
  if(g.rubber){const x=Math.max(0,Math.min(1,(g.x-g.left)/g.width)),y=Math.max(0,Math.min(1,(g.y-g.top)/g.height)),endX=Math.max(0,Math.min(1,(e.clientX-g.left)/g.width)),endY=Math.max(0,Math.min(1,(e.clientY-g.top)/g.height));
   const box:PosterBox=[Math.min(x,endX),Math.min(y,endY),Math.abs(endX-x),Math.abs(endY-y)];setRubber(box);
   const hits=layers.filter(i=>i.box[0]<=box[0]+box[2]&&i.box[0]+i.box[2]>=box[0]&&i.box[1]<=box[1]+box[3]&&i.box[1]+i.box[3]>=box[1]&&!(i.box[0]<=box[0]&&i.box[1]<=box[1]&&i.box[0]+i.box[2]>=box[0]+box[2]&&i.box[1]+i.box[3]>=box[1]+box[3])).map(i=>i.id);
   selection.onChange([...new Set([...(g.toggle?g.base:[]),...hits])]);return;}
  if(readOnly||g.alt||!g.boxes.length||g.toggle)return;
  if(g.handle==='move'){
   dx=Math.max(Math.max(...g.boxes.map(i=>-i.box[0])),Math.min(dx,Math.min(...g.boxes.map(i=>1-i.box[0]-i.box[2]))));
   dy=Math.max(Math.max(...g.boxes.map(i=>-i.box[1])),Math.min(dy,Math.min(...g.boxes.map(i=>1-i.box[1]-i.box[3]))));
   g.next=g.boxes.map(i=>({id:i.id,box:[i.box[0]+dx,i.box[1]+dy,i.box[2],i.box[3]]}));
  }else if(g.bounds){
   const [x,y,w,h]=g.bounds,axisX=/[we]/.test(g.handle),axisY=/[ns]/.test(g.handle),center=e.altKey,ratio=e.shiftKey&&axisX&&axisY;
   const ax=center?x+w/2:g.handle.includes('w')?x+w:x,ay=center?y+h/2:g.handle.includes('n')?y+h:y;
   let sx=axisX?1+(g.handle.includes('w')?-dx:dx)/w*(center?2:1):1,sy=axisY?1+(g.handle.includes('n')?-dy:dy)/h*(center?2:1):1;
   // 先约束整个仿射变换，避免逐框夹紧导致相对位置或比例漂移。
   const limit=(start:number,length:number,anchor:number)=>Math.min(...[start-anchor,start+length-anchor].filter(v=>v!==0).map(v=>v>0?(1-anchor)/v:-anchor/v));
   const minX=Math.max(...g.boxes.map(i=>1/size.width/i.box[2])),minY=Math.max(...g.boxes.map(i=>1/size.height/i.box[3]));
   const maxX=limit(x,w,ax),maxY=limit(y,h,ay),clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
   if(ratio)sx=sy=clamp(Math.abs(sx-1)>=Math.abs(sy-1)?sx:sy,Math.max(minX,minY),Math.min(maxX,maxY));
   else {if(axisX)sx=clamp(sx,minX,maxX);if(axisY)sy=clamp(sy,minY,maxY);}
   g.next=g.boxes.map(i=>({id:i.id,box:clampPosterPlanBox([ax+(i.box[0]-ax)*sx,ay+(i.box[1]-ay)*sy,i.box[2]*sx,i.box[3]*sy],[1/size.width,1/size.height])}));
  }else {const i=g.boxes.find(i=>i.id===g.hit);if(i)g.next=[{id:i.id,box:dragPosterPlanBox(i.box,dx,dy,g.handle as PosterPlanHandle,[1/size.width,1/size.height])}];}
  if(g.next)setDraft(g.next);
 }} onPointerUp={()=>finish()} onPointerCancel={()=>finish(true)} onLostPointerCapture={()=>{if(gesture.current)finish(true);}} tabIndex={-1}>
 {layers.map(layer=>{const box=draft.find(i=>i.id===layer.id)?.box??layer.box,selected=selection.ids.includes(layer.id),primary=selected&&selectedId===layer.id,boxLocked=!!locked?.(layer.id);
  return <button type="button" key={layer.id} data-selection-id={layer.id} className={`poster-plan-box${primary?' on':''}${selected?' merge-selected':''}`} aria-label={`编辑元素范围：${layer.name}`} aria-pressed={selected} data-merge-selected={selected} disabled={disabled}
   style={{left:`${box[0]*100}%`,top:`${box[1]*100}%`,width:`${box[2]*100}%`,height:`${box[3]*100}%`,zIndex:stacked.indexOf(layer)+1}}
   title={`单击独选，Shift/Ctrl/Cmd 点击切换，Alt 循环重叠框；Shift 从任意位置拖动框选${readOnly?'；只读预览':boxLocked?'；识别框已锁定':'；拖动移动全部未锁定选择，主选中四角调整范围'}`}
   onClick={e=>{if(e.detail===0)selection.onChange(e.shiftKey||e.ctrlKey||e.metaKey?toggle(layer.id):[layer.id]);}}>
   <span className="poster-plan-box-name">{layer.name}</span>
   {boxLocked&&<span className="qe-overlay-lock" role="button" tabIndex={disabled?-1:0} aria-label={`解锁识别框：${layer.name}`} title="已完成重绘，点击解锁识别框" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(!disabled&&!readOnly)onUnlock?.(layer.id);}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!disabled&&!readOnly)onUnlock?.(layer.id);}}}><IcLock size={14}/></span>}
   {primary&&!bounds&&!readOnly&&!boxLocked&&(['nw','ne','sw','se'] as const).map(handle=><span key={handle} data-resize={handle} className={`poster-plan-handle ${handle}`} aria-hidden="true"/>)}
  </button>;
 })}
 {bounds&&!readOnly&&<div className="qe-selection-bounds" style={{left:`${bounds[0]*100}%`,top:`${bounds[1]*100}%`,width:`${bounds[2]*100}%`,height:`${bounds[3]*100}%`}}>
  {!!lockedCount&&<small className="qe-selection-locks">{lockedCount} 件已锁定未缩放</small>}
  {(['nw','n','ne','e','se','s','sw','w'] as const).map(handle=><button type="button" key={handle} aria-label={`缩放选区：${handle}`} title="拖动缩放全部未锁定选择；Shift 锁定比例，Alt 从中心缩放" disabled={disabled||lockedCount===selected.length} data-resize={handle} data-group-resize="true" className={`poster-plan-handle ${handle}`}/>)}
 </div>}
 {rubber&&<div className="qe-selection-marquee" style={{left:`${rubber[0]*100}%`,top:`${rubber[1]*100}%`,width:`${rubber[2]*100}%`,height:`${rubber[3]*100}%`}}/>}
 </div>;
}
