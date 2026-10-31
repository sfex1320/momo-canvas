import { InfoTip } from "../../ui/InfoTip";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { VectorProjectiveRedrawObject, VectorProjectiveRedrawSurface, VectorRedrawPoint, VectorStructureSource } from "../../core/types";
import { sha256Hex } from "../../core/vectorRebuild/hash";
import { fetchBytes, localAssetPath, sniffExt } from "../../core/services/assetFiles";
type Box=[number,number,number,number];
type Props={object:VectorProjectiveRedrawObject;surface:VectorProjectiveRedrawSurface;reference?:VectorStructureSource&{src:string};selectedPointId?:string;frozen:boolean;onSelect:(id:string)=>void;onPoint:(id:string,space:"model"|"reference",point:VectorRedrawPoint)=>void};
function bounds(o:VectorProjectiveRedrawObject):Box{
  if(o.geometry.kind==='rectangle'){const g=o.geometry;return[g.x-g.width*.05,g.y-g.height*.05,g.width*1.1,g.height*1.1];}
  const ps=o.geometry.contours.flatMap(c=>c.segments.flat()),xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);
  const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(1,Math.max(...xs)-x),h=Math.max(1,Math.max(...ys)-y);return[x-w*.05,y-h*.05,w*1.1,h*1.1];
}
function geometryD(o:VectorProjectiveRedrawObject):string{
  if(o.geometry.kind==='rectangle'){const g=o.geometry;return`M${g.x} ${g.y}h${g.width}v${g.height}h${-g.width}Z`;}
  return o.geometry.contours.map(c=>`M${c.segments[0][0].join(' ')} `+c.segments.map(s=>`C${s.slice(1).map(p=>p.join(' ')).join(' ')}`).join(' ')+(c.closed?'Z':'')).join(' ');
}
/** 仅受控几何和验过字节的栅格参考；原始 SVG 从不挂入应用 DOM。 */
export function VectorReferenceRedrawStage(props:Props){
  const{object,surface,reference,selectedPointId,frozen,onSelect,onPoint}=props;
  const[zoom,setZoom]=useState(1),[image,setImage]=useState<{key:string;src?:string;url?:string;error?:string}>({key:""});
  const[draft,setDraft]=useState<{id:string;space:"model"|"reference";point:VectorRedrawPoint}|null>(null);
  const refKey=JSON.stringify(reference?[reference.hash,reference.width,reference.height]:null),refSrc=reference?.src;
  // 本地拖动只更新draft；大图地址直接比较，不进入JSON身份键。
  const scope=useMemo(()=>JSON.stringify([object.master,object.geometry,surface,refKey]),[object.master,object.geometry,surface,refKey]);
  const modelBounds=useMemo(()=>bounds(object),[object.geometry]);
  const modelD=useMemo(()=>geometryD(object),[object.geometry]);
  const live=useRef({scope,refSrc,frozen,onPoint});live.current={scope,refSrc,frozen,onPoint};
  const drag=useRef<{scope:string;refSrc?:string;id:string;space:"model"|"reference";pointer:number;svg:SVGSVGElement;point:VectorRedrawPoint}|null>(null);
  useEffect(()=>{
    let alive=true,url:string|undefined;
    if(!reference){setImage({key:refKey,src:refSrc});return;}
    setImage({key:refKey,src:refSrc});
    const assertCurrent=()=>{if(!alive)throw Error("参考预览读取已失效");};
    void(async()=>{
      if(!/^(data:|blob:)/i.test(reference.src)&&!localAssetPath(reference.src))throw Error("参考预览只读取已绑定的本地媒体");
      if(reference.src.startsWith('data:')&&reference.src.length>140_000_000)throw Error("参考图片超限");
      const{bytes}=await fetchBytes(reference.src,{maxBytes:96*1024*1024,assertCurrent});assertCurrent();
      if(bytes.length>96*1024*1024||await sha256Hex(bytes)!==reference.hash)throw Error("绑定参考实际字节与身份不符");assertCurrent();
      const ext=sniffExt(bytes);if(!ext||!['png','jpg','webp'].includes(ext))throw Error("绑定参考须为PNG/JPEG/WebP栅格图片");
      url=URL.createObjectURL(new Blob([bytes.slice().buffer],{type:ext==='jpg'?'image/jpeg':`image/${ext}`}));
      const img=new Image();img.src=url;await img.decode();assertCurrent();
      if(img.naturalWidth!==reference.width||img.naturalHeight!==reference.height)throw Error("绑定参考真实尺寸不符");
      setImage({key:refKey,src:refSrc,url});
    })().catch(e=>{if(url){URL.revokeObjectURL(url);url=undefined;}if(alive)setImage({key:refKey,src:refSrc,error:e instanceof Error?e.message:String(e)});});
    return()=>{alive=false;if(url)URL.revokeObjectURL(url);};
  },[refKey,refSrc]);
  useEffect(()=>{drag.current=null;setDraft(null);},[scope,refSrc,frozen]);
  const natural=(e:PointerEvent<SVGElement>,svg:SVGSVGElement):VectorRedrawPoint|null=>{
    const matrix=svg.getScreenCTM();if(!matrix)return null;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return Number.isFinite(p.x)&&Number.isFinite(p.y)?[p.x,p.y]:null;
  };
  const stage=(space:"model"|"reference",box:Box)=>{
    const w=Math.max(260,Math.min(520,box[2]))*zoom,h=w*box[3]/box[2],radius=5*box[2]/w,labelSize=12*box[2]/w;
    const end=(e:PointerEvent<SVGSVGElement>,cancel=false)=>{
      const current=drag.current;drag.current=null;setDraft(null);
      if(current&&current.pointer===e.pointerId&&!cancel&&current.scope===live.current.scope&&current.refSrc===live.current.refSrc&&!live.current.frozen)live.current.onPoint(current.id,current.space,current.point);
    };
    return <div className="vr-redraw-preview" data-vr-redraw-stage={space}><strong>{space==='model'?'母版自然坐标':'绑定参考像素'}</strong><div className="vr-redraw-scroll"><div className="vr-redraw-sheet" style={{width:w,height:h}}>
      {space==='reference'&&image.key===refKey&&image.src===refSrc&&image.url?<img src={image.url} alt="编辑稿绑定参考" draggable={false}/>:null}
      <svg aria-label={space==='model'?'母版测点预览':'参考测点预览'} width={w} height={h} viewBox={box.join(' ')} onPointerDown={e=>{if(frozen||!selectedPointId||e.target!==e.currentTarget&&!(e.target instanceof SVGPathElement))return;const point=natural(e,e.currentTarget);if(point)onPoint(selectedPointId,space,point);}} onPointerMove={e=>{const d=drag.current;if(!d||d.pointer!==e.pointerId||d.scope!==live.current.scope||d.refSrc!==live.current.refSrc||live.current.frozen)return;const point=natural(e,e.currentTarget);if(point){d.point=point;setDraft({id:d.id,space,point});}}} onPointerUp={e=>end(e)} onPointerCancel={e=>end(e,true)}>
        {space==='model'?<path d={modelD} fill={object.style.fill} stroke={object.style.stroke} strokeWidth={object.style.strokeWidthPx} fillRule={object.style.fillRule} opacity={object.style.opacity} strokeLinecap={object.style.linecap} strokeLinejoin={object.style.linejoin} strokeMiterlimit={object.style.miterLimit} vectorEffect="non-scaling-stroke"/>:null}
        {surface.points.map((p,i)=>{const coordinate=draft?.id===p.id&&draft.space===space?draft.point:p[space];if(!coordinate)return null;return <g key={p.id} className={p.id===selectedPointId?'selected':''}><circle aria-label={`${space==='model'?'母版':'参考'}对应点 ${i+1}`} tabIndex={frozen?-1:0} role="button" cx={coordinate[0]} cy={coordinate[1]} r={radius} onFocus={()=>!frozen&&onSelect(p.id)} onKeyDown={e=>{if(frozen)return;const d=e.shiftKey?10:1;const directions:Record<string,VectorRedrawPoint>={ArrowLeft:[-d,0],ArrowRight:[d,0],ArrowUp:[0,-d],ArrowDown:[0,d]};const offset=directions[e.key];if(offset){e.preventDefault();onPoint(p.id,space,[coordinate[0]+offset[0],coordinate[1]+offset[1]]);}}} onPointerDown={e=>{e.preventDefault();e.stopPropagation();if(frozen)return;onSelect(p.id);const svg=e.currentTarget.ownerSVGElement!;drag.current={scope,refSrc,id:p.id,space,pointer:e.pointerId,svg,point:coordinate};svg.setPointerCapture(e.pointerId);}}/><text x={coordinate[0]+radius*1.3} y={coordinate[1]-radius} fontSize={labelSize}>{i+1}</text></g>;})}
      </svg>
    </div></div></div>;
  };
  const validRef=!!reference&&image.key===refKey&&image.src===refSrc&&!!image.url;
  return <div className="vr-redraw-stages"><div className="vr-tool-row"><span>预览倍率 {zoom*100}%</span>{[1,2,4].map(z=><button type="button" className="btn sm" key={z} onClick={()=>setZoom(z)}>{z}×</button>)}</div><span className="vr-context-help"><InfoTip label="参数说明">先添加或选择编号，再点击两图取点；拖动编号或用方向键微调（Shift 为10单位）。放大可滚动，坐标保持自然单位。</InfoTip></span>{stage('model',modelBounds)}{validRef?stage('reference',[0,0,reference!.width,reference!.height]):<p className="vr-warn">{image.key===refKey&&image.src===refSrc&&image.error?image.error:reference?'正在核验绑定参考…':'旧绑定参考不可用；当前活动参考未替代它。'}</p>}</div>;
}
