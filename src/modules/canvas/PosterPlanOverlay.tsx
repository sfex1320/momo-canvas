import {useRef,useState} from 'react';
import type {PosterBox,PosterPlanLayer} from '../../core/types';
import {dragPosterPlanBox,type PosterPlanHandle} from '../../core/poster/manualPlan';

/** 复用原图预览定位元素，拖动预览只在松手后提交一次草稿。 */
export function PosterPlanOverlay({plan,selectedId,size,disabled,onSelect,onChange}:{plan:PosterPlanLayer[];selectedId:string;size:{width:number;height:number};disabled:boolean;onSelect:(id:string)=>void;onChange:(id:string,box:PosterBox)=>void}){
 const drag=useRef<{id:string;box:PosterBox;x:number;y:number;width:number;height:number;handle:PosterPlanHandle;next:PosterBox}|null>(null);
 const [draft,setDraft]=useState<{id:string;box:PosterBox}|null>(null);
 const minimum:[number,number]=[1/Math.max(1,size.width),1/Math.max(1,size.height)];
 const finish=()=>{const current=drag.current;drag.current=null;setDraft(null);if(current&&!disabled&&current.next.some((value,index)=>value!==current.box[index]))onChange(current.id,current.next);};
 return <div className="poster-plan-overlay">{plan.filter(layer=>layer.role!=='background'&&layer.role!=='text').map(layer=>{
  const box=draft?.id===layer.id?draft.box:layer.box,selected=layer.id===selectedId;
  return <button type="button" key={layer.id} className={`poster-plan-box${selected?' on':''}`} aria-label={`编辑元素范围：${layer.name}`} aria-pressed={selected} disabled={disabled}
   style={{left:`${box[0]*100}%`,top:`${box[1]*100}%`,width:`${box[2]*100}%`,height:`${box[3]*100}%`}}
   title="拖动移动，拖动四角调整范围" onClick={()=>onSelect(layer.id)}
   onPointerDown={event=>{if(disabled)return;event.preventDefault();event.stopPropagation();event.currentTarget.focus({preventScroll:true});onSelect(layer.id);const rect=event.currentTarget.parentElement!.getBoundingClientRect();drag.current={id:layer.id,box:[...layer.box],next:[...layer.box],x:event.clientX,y:event.clientY,width:rect.width,height:rect.height,handle:((event.target as HTMLElement).dataset.resize as PosterPlanHandle)??'move'};event.currentTarget.setPointerCapture(event.pointerId);}}
   onPointerMove={event=>{const current=drag.current;if(!current||current.id!==layer.id)return;current.next=dragPosterPlanBox(current.box,(event.clientX-current.x)/current.width,(event.clientY-current.y)/current.height,current.handle,minimum);setDraft({id:layer.id,box:current.next});}}
   onPointerUp={finish} onPointerCancel={()=>{drag.current=null;setDraft(null);}} onLostPointerCapture={()=>{if(drag.current)finish();}}
   onKeyDown={event=>{const direction=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[event.key];if(disabled||!direction)return;event.preventDefault();const step=event.shiftKey?10:1;onChange(layer.id,dragPosterPlanBox(layer.box,direction[0]*step/size.width,direction[1]*step/size.height,'move',minimum));}}>
   <span className="poster-plan-box-name">{layer.name}</span>
   {selected&&(['nw','ne','sw','se'] as const).map(handle=><span key={handle} data-resize={handle} className={`poster-plan-handle ${handle}`} aria-hidden="true"/>)}
  </button>;
 })}</div>;
}
