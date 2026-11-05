import {useEffect,useRef,useState} from 'react';
import type {StructuredCandidate,CompactPath} from '../../core/vectorRebuild/structuredCandidate';
import {hiddenPath} from '../../core/vectorRebuild/structuredCandidate';
import {contours,manualGeometry,manualPathD,paintedManualGeometry,editSubpath,moveAnchors,moveHandle,constrainDelta,splitAnchor,deleteAnchor,toggleAnchor,nearestParameter,replaceManualGeometry,type ManualGeometry} from '../../core/vectorRebuild/structured/manual';
import {matchHotkey} from '../../core/utils';

type Props={value:StructuredCandidate;width:number;height:number;screenWidth:number;disabled:boolean;active:boolean;showHidden:boolean;hidden:Set<string>;toggleKey:string;onSelect:(id:string)=>void;onPreview:(s:StructuredCandidate|null)=>void;onCommit:(s:StructuredCandidate,partId:string)=>Promise<void>;onError:(s:string)=>void};
type Drag={pointer:number;start:[number,number];path:CompactPath;partId:string;geometry:ManualGeometry;ids:string[];handle?:{index:number;sub:number;side:'in'|'out'};box?:boolean;shift:boolean};
const key=(g:number,i:number)=>`${g}:${i}`;
/** 安全叠加层：仅渲染校验后的d与受控属性。命中/锚点/手柄尺寸按屏幕像素折算。 */
export function VectorDirectSelection(props:Props){
  const {value,width,height,screenWidth,disabled,active,showHidden,hidden}=props;
  const [pathId,setPathId]=useState<string|null>(null),[ids,setIds]=useState<string[]>([]),[draft,setDraft]=useState<ManualGeometry|null>(null),[box,setBox]=useState<[number,number,number,number]|null>(null),[menu,setMenu]=useState<{x:number;y:number}|null>(null),[message,setMessage]=useState('');
  const svg=useRef<SVGSVGElement>(null),drag=useRef<Drag|null>(null),latest=useRef<StructuredCandidate|null>(null),live=useRef(props);live.current=props;
  const part=value.parts.find(p=>p.paths.some(p=>p.id===pathId)),path=part?.paths.find(p=>p.id===pathId),geometry=draft??(path?manualGeometry(path):null),unit=width/Math.max(1,screenWidth),interactive=active&&!disabled;
  const local=(x:number,y:number,partId?:string):[number,number]=>{const r=svg.current!.getBoundingClientRect(),offset=partId?value.offsets[partId]??[0,0]:[0,0];return [(x-r.left)/r.width*width-offset[0],(y-r.top)/r.height*height-offset[1]];};
  const cancel=()=>{drag.current=null;latest.current=null;setDraft(null);setBox(null);live.current.onPreview(null);};
  useEffect(()=>{cancel();setMenu(null);},[active]);
  useEffect(()=>{if(path&&hiddenPath(path)&&!showHidden){cancel();setPathId(null);setIds([]);}},[showHidden]);
  useEffect(()=>()=>{live.current.onPreview(null);},[]);
  const preview=(d:Drag,g:ManualGeometry)=>{try{const next=replaceManualGeometry(value,d.path.id,g,width,height);latest.current=next;setDraft(g);props.onPreview(next);}catch(e){props.onError((e as Error).message);}};
  const commit=async(next:StructuredCandidate,partId:string)=>{try{await props.onCommit(next,partId);}catch(e){props.onError((e as Error).message);}finally{cancel();}};
  const edit=(fn:(g:ManualGeometry)=>ManualGeometry)=>{
    if(!interactive||!path||!part||!ids.length||drag.current)return;
    try{const next=replaceManualGeometry(value,path.id,fn(manualGeometry(path)),width,height);void commit(next,part.id);}catch(e){props.onError((e as Error).message);}
  };
  const toggle=()=>edit(g=>{for(const id of ids){const [gi,i]=id.split(':').map(Number);g=editSubpath(g,gi,q=>toggleAnchor(q,i));}return g;});
  useEffect(()=>{
    const down=(e:KeyboardEvent)=>{
      if(!interactive||e.repeat||e.isComposing||e.defaultPrevented||document.querySelector('[role="alertdialog"]')||e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
      if(e.key==='Escape'){if(drag.current){e.preventDefault();e.stopImmediatePropagation();cancel();}setMenu(null);return;}
      const toggling=matchHotkey(e,props.toggleKey),deleting=e.key==='Delete'||e.key==='Backspace',arrow=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key);
      if(!path||!ids.length||(!toggling&&!deleting&&!arrow))return;
      e.preventDefault();e.stopImmediatePropagation();if(drag.current)return;
      if(toggling){toggle();return;}
      if(deleting){let max=0;edit(g=>{const selected=ids.map(id=>id.split(':').map(Number)).sort((a,b)=>b[1]-a[1]);for(const [gi,i]of selected)g=editSubpath(g,gi,q=>{const r=deleteAnchor(q,i);max=Math.max(max,r.deviation);return r.geometry;});setIds([]);setMessage(`合并偏差 ${max.toFixed(6)} px（同参数512点最大采样偏差）`);return g;});return;}
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      const step=e.shiftKey?1:.1,delta:[number,number]=[e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0];
      edit(g=>{for(let gi=0;gi<contours(g).length;gi++)g=editSubpath(g,gi,q=>moveAnchors(q,ids.filter(id=>id.startsWith(gi+':')).map(id=>Number(id.split(':')[1])),delta));return g;});
    };
    const blur=()=>cancel();window.addEventListener('keydown',down,true);window.addEventListener('blur',blur);return()=>{window.removeEventListener('keydown',down,true);window.removeEventListener('blur',blur);};
  });
  const begin=(e:React.PointerEvent,gi:number,i:number,side?:'in'|'out')=>{
    if(!interactive||!path||!part||e.button!==0)return;e.preventDefault();e.stopPropagation();setMenu(null);
    const id=key(gi,i),selected=side?ids.includes(id)?ids:[id]:e.shiftKey?ids.includes(id)?ids.filter(k=>k!==id):[...ids,id]:ids.includes(id)?ids:[id];setIds(selected);
    if(!selected.includes(id))return;
    drag.current={pointer:e.pointerId,start:local(e.clientX,e.clientY,part.id),path,partId:part.id,geometry:manualGeometry(path),ids:selected,handle:side?{index:i,sub:gi,side}:undefined,shift:e.shiftKey};svg.current?.setPointerCapture(e.pointerId);
  };
  return <>
    <svg ref={svg} className="vr-structured-stage vr-direct-stage" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" data-vr-direct-stage data-vr-selected-path={pathId??''} style={{pointerEvents:interactive?'all':'none'}}
      onPointerDown={e=>{if(!interactive||e.button!==0)return;setMenu(null);if(!path||!part){setIds([]);return;}const start=local(e.clientX,e.clientY,part.id);drag.current={pointer:e.pointerId,start,path,partId:part.id,geometry:manualGeometry(path),ids,box:true,shift:e.shiftKey};setBox([...start,...start]);svg.current?.setPointerCapture(e.pointerId);e.preventDefault();e.stopPropagation();}}
      onPointerMove={e=>{const d=drag.current;if(!d)return;e.stopPropagation();const p=local(e.clientX,e.clientY,d.partId);if(d.box){setBox([...d.start,...p]);return;}
        if(d.handle){const {sub,index,side}=d.handle;preview(d,editSubpath(d.geometry,sub,g=>moveHandle(g,index,side,p,e.altKey)));}
        else {const delta=constrainDelta([p[0]-d.start[0],p[1]-d.start[1]],e.shiftKey);let g=d.geometry;for(let gi=0;gi<contours(g).length;gi++)g=editSubpath(g,gi,q=>moveAnchors(q,d.ids.filter(id=>id.startsWith(gi+':')).map(id=>Number(id.split(':')[1])),delta));preview(d,g);}
      }}
      onPointerUp={e=>{const d=drag.current;if(!d)return;e.stopPropagation();drag.current=null;
        if(d.box){const p=local(e.clientX,e.clientY,d.partId),selected=contours(d.geometry).flatMap((g,gi)=>g.anchors.flatMap((a,i)=>a[0]>=Math.min(d.start[0],p[0])&&a[0]<=Math.max(d.start[0],p[0])&&a[1]>=Math.min(d.start[1],p[1])&&a[1]<=Math.max(d.start[1],p[1])?[key(gi,i)]:[]));setIds([...new Set([...(d.shift?d.ids:[]),...selected])]);setBox(null);}
        else {const next=latest.current;latest.current=null;if(next)void commit(next,d.partId);else cancel();}
        if(svg.current?.hasPointerCapture(e.pointerId))svg.current.releasePointerCapture(e.pointerId);
      }} onPointerCancel={cancel} onLostPointerCapture={()=>{if(drag.current)cancel();}}
      onContextMenu={e=>{if(!interactive||!ids.length)return;e.preventDefault();e.stopPropagation();const r=svg.current!.getBoundingClientRect();setMenu({x:e.clientX-r.left,y:e.clientY-r.top});}}>
      {value.parts.slice().sort((a,b)=>a.z-b.z).filter(p=>!hidden.has(p.id)).map(p=><g key={p.id} transform={`translate(${(value.offsets[p.id]??[0,0]).join(' ')})`}>
        {p.paths.filter(q=>showHidden||!hiddenPath(q)).map(q=><g key={q.id}><path data-vr-direct-path={q.id} d={manualPathD(pathId===q.id&&draft?draft:q)} fill="none" fillRule="evenodd" stroke="transparent" strokeWidth={10*unit} strokeDasharray={hiddenPath(q)?`${4*unit} ${3*unit}`:undefined} style={{pointerEvents:'stroke',cursor:'default'}}
          onPointerDown={e=>{if(!interactive||e.button!==0)return;e.preventDefault();e.stopPropagation();props.onSelect(p.id);if(pathId!==q.id){setPathId(q.id);setIds([]);setDraft(null);}setMenu(null);}}
          onDoubleClick={e=>{if(!interactive)return;e.preventDefault();e.stopPropagation();const at=local(e.clientX,e.clientY,p.id),g=paintedManualGeometry(value,q),nearest=contours(g).flatMap((g,gi)=>g.segments.map((_,i)=>({gi,i,...nearestParameter(g,i,at)}))).sort((a,b)=>a.distance-b.distance)[0];if(!nearest||nearest.distance>10*unit)return;
            const next=replaceManualGeometry(value,q.id,editSubpath(g,nearest.gi,g=>splitAnchor(g,nearest.i,Math.max(1e-8,Math.min(1-1e-8,nearest.t)))) ,width,height);setPathId(q.id);setIds([key(nearest.gi,nearest.i+1)]);setMessage('已加点，曲线形状保持不变');void commit(next,p.id);
          }}><title>直接选择路径：{p.name} · {q.role}</title></path>{hiddenPath(q)?<path d={manualPathD(q)} fill="none" stroke="var(--accent)" strokeWidth={unit} strokeDasharray={`${4*unit} ${3*unit}`} pointerEvents="none"/>:null}</g>)}
      </g>)}
      {part&&geometry&&path&&!hidden.has(part.id)&&(showHidden||!hiddenPath(path))?<g transform={`translate(${(value.offsets[part.id]??[0,0]).join(' ')})`} data-vr-direct-anchors>
        {/* 透明宽描边负责命中，细线单独绘制，避免选中路径命中宽度缩水。 */}
        <path d={manualPathD(geometry)} fill="none" stroke="var(--accent)" strokeWidth={unit} strokeDasharray={hiddenPath(path)?`${4*unit} ${3*unit}`:undefined} pointerEvents="none"/>
        {contours(geometry).map((g,gi)=><g key={gi}>{g.anchors.map((a,i)=><g key={i}>
          {([['in',3],['out',5]] as const).map(([side,k])=>a[k]!==null?<g key={side}>
            <line x1={a[0]} y1={a[1]} x2={a[k]!} y2={a[k+1]!} stroke="var(--accent)" strokeWidth={unit} pointerEvents="none"/>
            <circle data-vr-handle={`${gi}:${i}:${side}`} cx={a[k]!} cy={a[k+1]!} r={3*unit} fill="var(--panel-solid)" stroke="var(--accent)" strokeWidth={unit} onPointerDown={e=>begin(e,gi,i,side)}/>
            <circle cx={a[k]!} cy={a[k+1]!} r={7*unit} fill="transparent" onPointerDown={e=>begin(e,gi,i,side)}/>
          </g>:null)}
          <g data-vr-direct-anchor={key(gi,i)} data-vr-anchor-kind={a[2]===null?'smooth':'corner'} data-vr-anchor-selected={ids.includes(key(gi,i))} onPointerDown={e=>begin(e,gi,i)}>
            {a[2]===null?<circle cx={a[0]} cy={a[1]} r={3.5*unit} fill={ids.includes(key(gi,i))?'var(--accent)':'var(--panel-solid)'} stroke="var(--accent)" strokeWidth={unit}/>:<rect x={a[0]-3.5*unit} y={a[1]-3.5*unit} width={7*unit} height={7*unit} fill={ids.includes(key(gi,i))?'var(--accent)':'var(--panel-solid)'} stroke="var(--accent)" strokeWidth={unit}/>}
            <circle cx={a[0]} cy={a[1]} r={7*unit} fill="transparent"/><title>P{i+1} · {a[2]===null?'平滑点':`转角 ${a[2].toFixed(1)}°`}</title>
          </g>
        </g>)}</g>)}
        {box?<rect x={Math.min(box[0],box[2])} y={Math.min(box[1],box[3])} width={Math.abs(box[2]-box[0])} height={Math.abs(box[3]-box[1])} fill="var(--accent)" fillOpacity={.12} stroke="var(--accent)" strokeWidth={unit} pointerEvents="none"/>:null}
      </g>:null}
    </svg>
    {menu?<div role="menu" className="vr-anchor-menu" style={{left:menu.x,top:menu.y}}><button role="menuitem" className="btn sm" onClick={()=>{setMenu(null);toggle();}}>切换转角/平滑</button></div>:null}
    {message?<span className="vr-anchor-message" role="status" data-vr-merge-deviation>{message}</span>:null}
  </>;
}
