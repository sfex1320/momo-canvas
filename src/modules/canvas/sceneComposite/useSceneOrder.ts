import { useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';

/** 拖动期间只预排本地列表，松开后一次提交；取消不改实际层序。 */
export function useSceneOrder<T>(items:T[], keyOf:(item:T)=>string, commit:(items:T[])=>void, kind:string, payload?:(item:T,data:DataTransfer)=>void, onPlane?:(item:T,regionId:string)=>void, onCanvas?:(item:T,x:number,y:number)=>boolean) {
  const [order,setOrder]=useState<string[]>(), [dragged,setDragged]=useState<string>();
  const orderRef=useRef<string[]|undefined>(undefined), active=useRef<string|undefined>(undefined);
  const elements=useRef(new Map<string,HTMLElement>()), positions=useRef(new Map<string,number>());
  const key=items.map(keyOf).join('\n');
  const base=useRef(key);
  const pointer=useRef<{id:string;x:number;y:number;moving:boolean}|undefined>(undefined),suppressClick=useRef(false);
  const sorted=order && base.current===key ? order.flatMap(k=>items.filter(v=>keyOf(v)===k)) : items;
  const clear=()=>{active.current=undefined;orderRef.current=undefined;setOrder(undefined);setDragged(undefined);};
  useLayoutEffect(()=>{
    const next=new Map<string,number>();
    elements.current.forEach((el,k)=>{const y=el.getBoundingClientRect().top,old=positions.current.get(k);next.set(k,y);
      if(old!==undefined && Math.abs(old-y)>1 && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        el.animate([{transform:`translateY(${old-y}px)`},{transform:'translateY(0)'}],{duration:160,easing:'ease-out'});
    });positions.current=next;
  },[order,key]);
  const bind=(item:T):HTMLAttributes<HTMLDivElement> & {ref:(el:HTMLDivElement|null)=>void}=>{
    const id=keyOf(item);
    return {ref:el=>{if(el)elements.current.set(id,el);else elements.current.delete(id);},draggable:false,
      'aria-label':'拖动调整顺序',className:dragged===id?'sc-order dragging':'sc-order',
      onPointerDown:e=>{
        const button=(e.target as Element).closest('button');
        if(e.button!==0 || (button && !button.matches('.sc-product-card')))return;
        e.preventDefault();pointer.current={id,x:e.clientX,y:e.clientY,moving:false};base.current=key;
        // 按下就捕获：快速从缩略图边缘移出时，第一个 move 也不能丢失。
        (button??e.currentTarget).setPointerCapture(e.pointerId);
      },
      onPointerMove:e=>{
        const p=pointer.current;if(!p || base.current!==key)return;
        if(!p.moving && Math.hypot(e.clientX-p.x,e.clientY-p.y)<6)return;
        if(!p.moving){e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);p.moving=true;active.current=id;setDragged(id);orderRef.current=items.map(keyOf);payload?.(item,new DataTransfer());}
        const keys=orderRef.current!,rest=keys.filter(k=>k!==id);
        const hit=rest.find(k=>{const el=elements.current.get(k);if(!el)return false;const r=el.getBoundingClientRect();return e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom;});
        if(!hit)return;
        const r=elements.current.get(hit)!.getBoundingClientRect(),at=rest.indexOf(hit)+(e.clientY>r.top+r.height/2?1:0);
        rest.splice(at,0,id);if(rest.join('\n')!==keys.join('\n')){orderRef.current=rest;setOrder(rest);}
      },
      onPointerUp:e=>{
        const p=pointer.current;pointer.current=undefined;
        if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
        if(!p?.moving)return;
        suppressClick.current=true;
        const plane=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-sc-drop-region]')?.getAttribute('data-sc-drop-region');
        if(onCanvas?.(item,e.clientX,e.clientY)) { /* 已在画面自由放置 */ }
        else if(plane && onPlane)onPlane(item,plane);
        else if(base.current===key && orderRef.current && [...elements.current.values()].some(el=>{const r=el.getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;}))
          commit(orderRef.current.flatMap(k=>items.filter(v=>keyOf(v)===k)));
        clear();
      },
      onPointerCancel:()=>{pointer.current=undefined;clear();},
      onClickCapture:e=>{if(suppressClick.current){e.preventDefault();e.stopPropagation();suppressClick.current=false;}},
      onDragStart:e=>{pointer.current=undefined;active.current=id;base.current=key;const keys=items.map(keyOf);orderRef.current=keys;setOrder(keys);setDragged(id);
        e.dataTransfer.setData(`application/x-momo-scene-order-${kind}`,id);e.dataTransfer.effectAllowed='copyMove';payload?.(item,e.dataTransfer);},
      onDragOver:e=>{if(!active.current || base.current!==key)return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';
        const keys=orderRef.current ?? items.map(keyOf),rest=keys.filter(k=>k!==active.current),at=rest.indexOf(id);if(at<0)return;
        const rect=e.currentTarget.getBoundingClientRect(),after=e.clientY>rect.top+rect.height/2;
        rest.splice(at+(after?1:0),0,active.current);if(rest.join('\n')!==keys.join('\n')){orderRef.current=rest;setOrder(rest);}},
      onDrop:e=>{if(!active.current)return;e.preventDefault();e.stopPropagation();if(base.current===key && orderRef.current)commit(orderRef.current.flatMap(k=>items.filter(v=>keyOf(v)===k)));clear();},
      onDragEnd:clear};
  };
  return {items:sorted,bind};
}
