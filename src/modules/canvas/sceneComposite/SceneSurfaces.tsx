import {useSceneHandleSize} from './useSceneHandleSize';
import { useEffect, useId, useRef, useState, type PointerEvent, type RefObject } from 'react';
import type { SceneLayer, ScenePoint, SceneQuad, SceneRegion } from '../../../core/types';
import { mapQuad, quadInverse } from '../../../core/sceneComposite/geometry';
import { validSceneQuad } from '../../../core/sceneComposite/state';
import { normalizeManualQuad, transformOnScenePlane } from '../../../core/sceneComposite/surface';

export const SCENE_LAYER_DRAG = 'application/x-momo-scene-layer';
const outline=(p:ScenePoint[])=>p.map(v=>`${v[0]*1000},${v[1]*1000}`).join(' ');
type Props={ zoom?:number; id:string; regions:SceneRegion[]; selected?:SceneRegion; layer?:SceneLayer;
  onSelect:(region?:SceneRegion)=>void; onApply:(region:SceneRegion,layerId?:string)=>void;
  onDrop:(data:DataTransfer,region:SceneRegion,point:ScenePoint)=>void;
  onRegion:(region:SceneRegion,done:boolean)=>void; onLayer:(layer:SceneLayer,done:boolean)=>void };

/** 选面、素材落点和透视校准共享同一层，不把透明孔洞当可落点。 */
export function SceneSurfaces({zoom=1,id,regions,selected,layer,onSelect,onApply,onDrop,onRegion,onLayer}:Props) {
  const svg=useRef<SVGSVGElement>(null);
  const [size,setSize]=useState({width:1000,height:1000});
  useEffect(()=>{if(!svg.current)return;const observer=new ResizeObserver(([entry])=>{const {width,height}=entry.contentRect;if(width&&height)setSize({width,height});});observer.observe(svg.current);return()=>observer.disconnect();},[]);
  const clipId=useId().replace(/:/g,'');
  const gesture=useRef<{start:ScenePoint;region:SceneRegion;corner?:number;layer?:SceneLayer;lastRegion?:SceneRegion} | null>(null);
  const point=(e:{clientX:number;clientY:number}):ScenePoint=>{const r=svg.current!.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
  const start=(e:PointerEvent,region:SceneRegion,corner?:number)=>{
    if(e.button!==0)return;
    e.preventDefault();e.stopPropagation();svg.current?.setPointerCapture(e.pointerId);
    gesture.current={start:point(e),region,corner,layer};
  };
  const update=(e:PointerEvent,done=false)=>{
    const g=gesture.current;if(!g?.region.quad)return;
    if(g.corner !== undefined){
      const quad=g.region.quad.map(p=>[...p]) as SceneQuad;
      quad[g.corner]=point(e).map(v=>Math.max(-2,Math.min(3,v))) as ScenePoint;
      if(validSceneQuad(quad,-2,3)){
        g.lastRegion={...g.region,quad};onRegion(g.lastRegion,done);
      }else if(done)onRegion(g.lastRegion ?? g.region,true);
    }else if(g.layer){
      const inv=quadInverse(g.region.quad),a=inv(g.start),b=inv(point(e));
      onLayer({...g.layer,quad:transformOnScenePlane(g.layer.quad,g.region.quad,[b[0]-a[0],b[1]-a[1]])},done);
    }
  };
  const end=(e:PointerEvent)=>{update(e,true);gesture.current=null;if(svg.current?.hasPointerCapture(e.pointerId))svg.current.releasePointerCapture(e.pointerId);};
  return <svg ref={svg} className="sc-surfaces nodrag nowheel" viewBox="0 0 1000 1000" preserveAspectRatio="none" onPointerDown={e=>{if(e.target===e.currentTarget)onSelect();}} onPointerMove={e=>update(e)} onPointerUp={end} onPointerCancel={e=>{const g=gesture.current;gesture.current=null;if(g?.corner!==undefined)onRegion(g.region,true);else if(g?.layer)onLayer(g.layer,true);if(svg.current?.hasPointerCapture(e.pointerId))svg.current.releasePointerCapture(e.pointerId);}}>
    {regions.filter(r=>!r.hidden && r.polygon.length>=3).sort((a,b)=>{
      const area=(r:SceneRegion)=>Math.abs(r.polygon.reduce((s,p,i)=>{const n=r.polygon[(i+1)%r.polygon.length];return s+p[0]*n[1]-n[0]*p[1];},0));return area(b)-area(a);
    }).map(r=>{
      const shape=r.polygon, q=r.quad, center=q ? mapQuad(q,.5,.2) : shape[0];
      const path=[shape,...r.holes].map(p=>`M${outline(p).split(' ').join(' L')} Z`).join(' ');
      return <g key={r.id} className={selected?.id===r.id?'sc-surface on':'sc-surface'}>
        <path d={path} fillRule="evenodd" className="sc-surface-hit" role="button" aria-label={`选择平面 ${r.name}`} aria-pressed={selected?.id===r.id} tabIndex={0}
          onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(r);}if(e.key==='Escape')onSelect();}}
          data-sc-drop-id={id} data-sc-drop-role="layer" data-sc-drop-region={selected?.id===r.id?r.id:undefined}
          onPointerDown={e=>{e.stopPropagation();onSelect(r);}} onClick={e=>{e.stopPropagation();onSelect(r);}} onDoubleClick={()=>onApply(r)}
          onDragOver={e=>{e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';}}
          onDrop={e=>{e.preventDefault();e.stopPropagation();onDrop(e.dataTransfer,r,point(e));}}><title>{r.name}：点击选面，拖入素材自动贴合</title></path>
        {selected?.id===r.id && <>
          <path d={path} className="sc-surface-edge-under" fillRule="evenodd"/>
          <path d={path} className="sc-surface-edge" fillRule="evenodd"/>
          <defs><clipPath id={clipId}><path d={path} clipRule="evenodd"/></clipPath></defs>
          {q && <g className="sc-surface-grid" clipPath={`url(#${clipId})`}>{[.25,.5,.75].map(t=><g key={t}><polyline points={outline([mapQuad(q,t,0),mapQuad(q,t,1)])}/><polyline points={outline([mapQuad(q,0,t),mapQuad(q,1,t)])}/></g>)}<polygon points={outline(q)}/></g>}
          <text transform={`translate(${center[0]*1000} ${center[1]*1000}) scale(${size.height/size.width} 1)`} style={{fontSize:12*1000/size.height}} className="sc-surface-name">{r.name}{r.sizeCm ? ` · ${r.sizeCm[0]} × ${r.sizeCm[1]} cm` : ''}</text>
        </>}
      </g>;
    })}
    {selected?.quad && selected.quad.map((p,i)=><ellipse key={i} cx={p[0]*1000} cy={p[1]*1000} rx={6*1000/size.width/zoom} ry={6*1000/size.height/zoom} className="sc-handle" onPointerDown={e=>start(e,selected,i)}><title>校准平面角 {i+1}</title></ellipse>)}
    {layer?.mode==='plane' && !layer.surfacePatches?.length && selected?.quad && layer.regionId===selected.id && <>
      <polygon points={outline(layer.quad)} className="sc-surface-product"/>
      <ellipse cx={mapQuad(layer.quad,.5,.5)[0]*1000} cy={mapQuad(layer.quad,.5,.5)[1]*1000} rx={9*1000/size.width/zoom} ry={9*1000/size.height/zoom} className="sc-handle sc-move" onPointerDown={e=>start(e,selected)}><title>沿当前平面移动素材，保持透视</title></ellipse>
    </>}
  </svg>;
}

/** 四次点选定义真实平面棱线，不从矩形包围框生成透视。 */
export function ScenePlanePicker({onComplete,viewportRef,space,zoom=1}:{onComplete:(quad:SceneQuad)=>void;viewportRef:RefObject<HTMLDivElement|null>;space:RefObject<boolean>;zoom?:number}) {
  const svg=useRef<SVGSVGElement>(null),handleSize=useSceneHandleSize(svg,zoom);
  const [points,setPoints]=useState<ScenePoint[]>([]),[hover,setHover]=useState<ScenePoint>(),[error,setError]=useState('');
  useEffect(()=>{const viewport=viewportRef.current;if(!viewport)return;
    const point=(e:{clientX:number;clientY:number}):ScenePoint=>{const r=svg.current!.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(v=>Math.max(-2,Math.min(3,v))) as ScenePoint;};
    const move=(e:globalThis.PointerEvent)=>{if(!space.current)setHover(point(e));};
    const down=(e:globalThis.PointerEvent)=>{if(space.current||e.button!==0)return;e.preventDefault();e.stopPropagation();const next=[...points,point(e)];
      if(next.length===4){const q=normalizeManualQuad(next);if(q){onComplete(q);setPoints([]);setError('');}else setError('四角不能交叉、重叠或凹折。请重选第四角；顺逆时针均可。');}else setPoints(next);};
    window.addEventListener('pointermove',move);viewport.addEventListener('pointerdown',down);
    return()=>{window.removeEventListener('pointermove',move);viewport.removeEventListener('pointerdown',down);};
  },[points,onComplete,viewportRef,space]);
  return <><svg ref={svg} className="sc-surfaces sc-plane-picker" viewBox="0 0 1000 1000" preserveAspectRatio="none">
    <polyline className="sc-outline" points={outline([...points,...(hover?[hover]:[])])}/>{points.map((p,i)=><ellipse key={i} cx={p[0]*1000} cy={p[1]*1000} rx={handleSize.rx} ry={handleSize.ry} className="sc-handle"/>)}
  </svg><span className="sc-plane-instruction">{error || `沿边依次点选四角 · ${points.length}/4 · 顺逆时针均可 · 滚轮缩放，空格拖动`}</span></>;
}
