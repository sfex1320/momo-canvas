import {useEffect,useRef,useState,type RefObject,type PointerEvent} from 'react';

/** 查看变换独立于合成数据；捕获指针后移出图片仍可继续抓手。 */
export function useSceneViewport(ref:RefObject<HTMLDivElement|null>){
  const [view,setView]=useState({zoom:1,x:0,y:0}),[hand,setHand]=useState(false),[dragging,setDragging]=useState(false);
  const space=useRef(false),gesture=useRef<{id:number;x:number;y:number;panX:number;panY:number}|undefined>(undefined);
  const zoom=(factor:number,cursor?:{x:number;y:number})=>setView(v=>{
    const next=Math.max(.2,Math.min(5,v.zoom*factor)),r=next/v.zoom,p=cursor??{x:0,y:0};
    return {zoom:next,x:p.x+(v.x-p.x)*r,y:p.y+(v.y-p.y)*r};
  });
  useEffect(()=>{const el=ref.current;if(!el)return;
    const wheel=(e:WheelEvent)=>{e.preventDefault();e.stopPropagation();if(gesture.current)return;const r=el.getBoundingClientRect();zoom(Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.003),{x:e.clientX-r.left-r.width/2,y:e.clientY-r.top-r.height/2});};
    const down=(e:KeyboardEvent)=>{if(e.code!=='Space'||(e.target as Element)?.closest('input,textarea,select,[contenteditable="true"]'))return;e.preventDefault();space.current=true;setHand(true);};
    const up=(e:KeyboardEvent)=>{if(e.code==='Space'){space.current=false;setHand(false);}};
    const blur=()=>{space.current=false;setHand(false);gesture.current=undefined;setDragging(false);};
    el.addEventListener('wheel',wheel,{passive:false});window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur);
    return()=>{el.removeEventListener('wheel',wheel);window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);};
  },[ref]);
  const end=(e:PointerEvent)=>{if(!gesture.current)return;e.stopPropagation();gesture.current=undefined;setDragging(false);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);};
  return {view,hand,dragging,space,zoom,reset:()=>setView({zoom:1,x:0,y:0}),bind:{
    onPointerDownCapture:(e:PointerEvent)=>{if(!space.current||e.button!==0)return;e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);gesture.current={id:e.pointerId,x:e.clientX,y:e.clientY,panX:view.x,panY:view.y};setDragging(true);},
    onPointerMoveCapture:(e:PointerEvent)=>{const g=gesture.current;if(!g)return;e.preventDefault();e.stopPropagation();setView(v=>({...v,x:g.panX+e.clientX-g.x,y:g.panY+e.clientY-g.y}));},
    onPointerUpCapture:end,onPointerCancelCapture:end,
  }};
}
