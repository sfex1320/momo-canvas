import {useRef,useState} from 'react';
import type {ScenePoint,SceneStroke} from '../../../core/types';

/** 画笔只写可撤销的蒙版笔迹，不改原图像素。 */
export function SceneBrush({strokes,radius,erase,aspect,onChange}:{strokes:SceneStroke[];radius:number;erase:boolean;aspect:number;onChange:(strokes:SceneStroke[],done:boolean)=>void}){
  const root=useRef<SVGSVGElement>(null),active=useRef<{base:SceneStroke[];stroke:SceneStroke}|undefined>(undefined);
  const [hover,setHover]=useState<ScenePoint>();
  const point=(e:{clientX:number;clientY:number}):ScenePoint=>{const r=root.current!.getBoundingClientRect();return[(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
  return <svg ref={root} className="sc-brush" role="img" aria-label={erase?'去除画笔':'保留画笔'} viewBox="0 0 1000 1000" preserveAspectRatio="none"
    onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();root.current?.setPointerCapture(e.pointerId);const stroke={points:[point(e)],radius,erase};active.current={base:strokes,stroke};onChange([...strokes,stroke],false);}}
    onPointerMove={e=>{const p=point(e);setHover(p);const a=active.current;if(!a)return;const last=a.stroke.points[a.stroke.points.length-1];if(Math.hypot(p[0]-last[0],(p[1]-last[1])/aspect)<radius/8)return;a.stroke={...a.stroke,points:[...a.stroke.points,p]};onChange([...a.base,a.stroke],false);}}
    onPointerUp={e=>{const a=active.current;active.current=undefined;if(a)onChange([...a.base,a.stroke],true);if(root.current?.hasPointerCapture(e.pointerId))root.current.releasePointerCapture(e.pointerId);}}
    onPointerCancel={()=>{const a=active.current;active.current=undefined;if(a)onChange(a.base,false);}}
    onPointerLeave={()=>setHover(undefined)}>
    {hover&&<><ellipse cx={hover[0]*1000} cy={hover[1]*1000} rx={radius*1000} ry={radius*aspect*1000} className="sc-brush-ring-under"/><ellipse cx={hover[0]*1000} cy={hover[1]*1000} rx={radius*1000} ry={radius*aspect*1000} className="sc-brush-ring"/></>}
  </svg>;
}
