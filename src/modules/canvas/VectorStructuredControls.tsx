import { useRef, useState } from 'react';
import type { CompactPart, StructuredCandidate } from '../../core/vectorRebuild/structuredCandidate';
import { anchorLabelsVisible, hiddenPath, laceInstructions, partBounds, partSummary, pathInstructions, pathSummary, sortedPaths } from '../../core/vectorRebuild/structuredCandidate';
import type { StructureCorrection } from '../../core/vectorRebuild/structured/types';
import { correctionParts, makeCorrection, type CorrectionGesture } from '../../core/vectorRebuild/structuredEditing';
import { IcEye, IcEyeOff, IcBox, IcChevronD, IcCheck, IcVector } from '../../ui/icons';
import { InfoTip } from '../../ui/InfoTip';
import { PopSelect } from '../../ui/PopSelect';

export function VectorStructuredDevice({value,disabled,onChange}:{value:'auto'|'gpu'|'cpu';disabled:boolean;onChange:(value:'auto'|'gpu'|'cpu')=>void}){
  return <div className="vr-compute-device" data-vr-compute-device><label>计算设备 <InfoTip>GPU 用于渲染后的核心漏黑/多黑分类（整数 WebGL2）；CPU 汇总。主色、部件与几何仍由 CPU 处理，几何按可用核数并行。自动优先 GPU；不支持、软件渲染或失败时回落 CPU 并显示原因。</InfoTip></label><PopSelect triggerIcon value={value} disabled={disabled} onChange={v=>onChange(v as 'auto'|'gpu'|'cpu')} options={[{value:'auto',label:'自动',icon:<IcCheck size={14}/>},{value:'gpu',label:'GPU',icon:<IcVector size={14}/>},{value:'cpu',label:'CPU',icon:<IcBox size={14}/>}]}/></div>;
}

export function VectorStructuredParts({value,selected,hidden,disabled,onSelect,onLocate,onHide,onRename,onReorder,adjustment}: {value:StructuredCandidate;selected:string|null;hidden:Set<string>;disabled:boolean;onSelect:(id:string)=>void;onLocate:(id:string)=>void;onHide:(id:string)=>void;onRename:(id:string,name:string)=>void;onReorder:(id:string,direction:'up'|'down')=>void;adjustment?:React.ReactNode}) {
  const [editing,setEditing]=useState<string|null>(null),[name,setName]=useState('');
  const part=value.parts.find(p=>p.id===selected),ordered=value.parts.slice().sort((a,b)=>b.z-a.z);
  const warning=(id:string)=>{const m=value.refitMetrics?.[id];if(!m)return '';const missing=m.coreMissing/Math.max(1,m.coreBlackPixels)>.005,extra=m.coreExtra/Math.max(1,m.coreColorPixels)>.005;return missing||extra?`可能${missing?'缺线':''}${missing&&extra?' / ':''}${extra?'多画':''}`:'';};
  const row=(p:CompactPart,i:number)=> <div className={`vr-part-row ${selected===p.id?'on':''}`} key={p.id} data-vr-part={p.id}>
    {editing===p.id?<input autoFocus className="input vr-part-name" aria-label="部件名称" value={name} disabled={disabled} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.stopPropagation();onRename(p.id,name);setEditing(null);}if(e.key==='Escape'){e.stopPropagation();setEditing(null);}}} onBlur={()=>setEditing(null)}/>:<button className="vr-part-name" aria-pressed={selected===p.id} title="双击定位并改名" onClick={()=>onSelect(p.id)} onDoubleClick={()=>{onLocate(p.id);setName(p.name);setEditing(p.id);}}>{p.name}{p.paths.some(path=>value.manualEdits?.[path.id])?<span className="vr-badge" data-vr-manual-edited>已手动编辑</span>:null}{value.adjustments?.[p.id]?<span className="vr-badge" data-vr-adjusted>已调节</span>:null}<small>{p.anchors} 个锚点 · 第 {p.z+1} 层{warning(p.id)?<span className="vr-warn" data-vr-part-warning>{warning(p.id)}</span>:null}</small></button>}
    <button className="icon-btn" aria-label={`上移${p.name}`} title="上移一层" disabled={disabled||i===0} onClick={()=>onReorder(p.id,'up')}><span style={{display:"flex",transform:"rotate(180deg)"}}><IcChevronD size={14}/></span></button>
    <button className="icon-btn" aria-label={`下移${p.name}`} title="下移一层" disabled={disabled||i===ordered.length-1} onClick={()=>onReorder(p.id,'down')}><IcChevronD size={14}/></button>
    <button className="icon-btn" aria-label={`${hidden.has(p.id)?'显示':'隐藏'}${p.name}`} aria-pressed={!hidden.has(p.id)} onClick={()=>onHide(p.id)}>{hidden.has(p.id)?<IcEyeOff size={15}/>:<IcEye size={15}/>}</button>
  </div>;
  const pathRow=(path:CompactPart['paths'][number])=><details key={path.id}><summary>{pathSummary(path,part,value)}</summary>{path.role==='lace'&&part?<p className="vr-hint">{laceInstructions(path,part)}</p>:null}<ol className="vr-path-instructions">{pathInstructions(path).map((text,i)=><li key={i}>{text}</li>)}</ol></details>;
  return <section className="vr-structured-results" aria-label="结构化部件与绘制说明">
    <h4>部件图层 <InfoTip>从上到下为最上层至最下层。双击部件名定位并改名；Enter确认、Esc取消。鞋带须在所属鞋之上。眼睛只改变本次预览。</InfoTip></h4>
    <div className="vr-part-list">{ordered.map((p,i)=><div key={p.id}>{row(p,i)}{p.paths.some(path=>path.role==='lace')?<details data-vr-laces={p.id}><summary>逐根鞋带（{p.paths.filter(path=>path.role==='lace').length}）</summary>{p.paths.filter(path=>path.role==='lace').map((path,i)=><button className="vr-lace-row" key={path.id} onClick={()=>onSelect(p.id)}>鞋带 #{i+1}<InfoTip>{laceInstructions(path,p)}</InfoTip></button>)}</details>:null}</div>)}</div>
    <p className="vr-hint" data-vr-part-source>部件来源：{value.parts.some(p=>p.semantic)?'语义部件识别':'几何分块（CPU）'}</p>
    {!value.metrics.shoelaces&&value.parts.some(p=>p.reference?.part==='鞋'||p.reference?.part==='鞋带')?<p className="vr-hint">当前未识别出逐根鞋带，请检查鞋类部件与识别结果。</p>:null}
    {part?<section aria-label="绘制说明" data-vr-instructions={part.id}><h4>绘制说明</h4><p className="vr-part-summary">{partSummary(value,part)}</p>
      {adjustment}
      <details><summary>可见路径与逐段说明</summary>{sortedPaths(part).filter(p=>!hiddenPath(p)).map(pathRow)}</details>
      {part.paths.some(hiddenPath)?<details data-vr-hidden-paths><summary>遮挡补全（不可见，移动部件时才会露出）</summary>{sortedPaths(part).filter(hiddenPath).map(pathRow)}</details>:null}
      {part.notes.length?<details><summary>层序、补全与不确定项</summary>{part.notes.map((note,i)=><p className="vr-hint" key={i}>{note}</p>)}</details>:null}
    </section>:<p className="vr-hint">点击部件或画面路径，查看绘制说明。</p>}
  </section>;
}

export function VectorStructureCorrections({value,corrections,gesture,tool,disabled,width,height,onTool,onCancel,onChange,onRun}: {value:StructuredCandidate;corrections:StructureCorrection[];gesture:CorrectionGesture|null;tool:CorrectionGesture['kind']|null;disabled:boolean;width:number;height:number;onTool:(tool:CorrectionGesture['kind'])=>void;onCancel:()=>void;onChange:(list:StructureCorrection[])=>void;onRun:()=>void}) {
  const [a,setA]=useState(''),[b,setB]=useState(''),[side,setSide]=useState<'left'|'right'>('left'),[error,setError]=useState('');
  const candidates=gesture?correctionParts(value,gesture):[],options=candidates.map(p=>({value:p.id,label:p.name,icon:<IcBox size={14}/>}));
  const selectedA=candidates.some(p=>p.id===a)?a:candidates[0]?.id??'',selectedB=candidates.some(p=>p.id===b)?b:candidates.find(p=>p.id!==selectedA)?.id??'';
  const displayRef=(r:{part:string;near:[number,number]})=>value.parts.filter(p=>p.reference?.part===r.part).sort((a,b)=>Math.hypot(a.reference!.near[0]-r.near[0],a.reference!.near[1]-r.near[1])-Math.hypot(b.reference!.near[0]-r.near[0],b.reference!.near[1]-r.near[1]))[0]?.name??r.part;
  return <details className="vr-more vr-corrections" data-vr-corrections><summary>结构校对 <span>{corrections.length} 条</span></summary><fieldset disabled={disabled}>
    <div className="vr-tool-row"><button className={`btn sm ${tool==='ownershipLine'?'on':''}`} onClick={()=>{setError('');onTool('ownershipLine');}}>画分界线</button><button className={`btn sm ${tool==='laceRegion'?'on':''}`} onClick={()=>{setError('');onTool('laceRegion');}}>框选鞋带区域</button>{tool?<button className="btn sm" onClick={onCancel}>取消绘制</button>:null}</div>
    {tool?<p className="vr-hint">在原图上拖出{tool==='ownershipLine'?'有向直线；左/右按起点→终点的方向判断':'鞋带区域框'}。原图像素和主色保持不变。</p>:null}
    {gesture?<div className="vr-correction-choice" data-vr-correction-choice><p className="vr-hint">{gesture.kind==='ownershipLine'?'选择线两侧相交的部件':'选择区域相交的鞋'}（源图像素 {gesture.start.map(Math.round).join(',')} → {gesture.end.map(Math.round).join(',')}）</p>
      <label>{gesture.kind==='ownershipLine'?'部件 A':'所属鞋'}<PopSelect value={selectedA} options={options} onChange={setA} disabled={disabled}/></label>
      {gesture.kind==='ownershipLine'?<><label>部件 B<PopSelect value={selectedB} options={options} onChange={setB} disabled={disabled}/></label><label>A 所在侧<PopSelect value={side} options={[{value:'left',label:'左侧（起点→终点）',icon:<IcBox size={14}/>},{value:'right',label:'右侧（起点→终点）',icon:<IcBox size={14}/>}]} onChange={v=>setSide(v as 'left'|'right')} disabled={disabled}/></label></>:null}
      {!candidates.length?<p className="vr-warn" role="alert">找不到相交部件，请重新绘制；语义部件需要已有检测框。</p>:null}
      <button className="btn sm" onClick={()=>{try{const c=makeCorrection(value,gesture,selectedA,selectedB,side,width,height);if(c.kind==='laceRegion'&&corrections.some(q=>q.kind==='laceRegion'&&q.shoe.part===c.shoe.part&&q.shoe.near.every((n,i)=>n===c.shoe.near[i])))throw Error('同一只鞋只能指定一个鞋带区域，请先删除原校对');onChange([...corrections,c]);onCancel();setError('');}catch(e){setError((e as Error).message);}}}>保存这条校对</button></div>:null}
    <ol className="vr-correction-list">{corrections.map((c,i)=><li key={i}><span>{c.kind==='ownershipLine'?`${displayRef(c.partA)} / ${displayRef(c.partB)} 分界线（A在${c.sideA==='left'?'左':'右'}侧）`:`${displayRef(c.shoe)} 鞋带区域`}</span><button className="btn sm" aria-label={`删除校对${i+1}`} onClick={()=>onChange(corrections.filter((_,j)=>j!==i))}>删除</button></li>)}</ol>
    {error?<p className="vr-warn" role="alert">{error}</p>:null}<button className="btn sm" disabled={disabled||!!gesture} onClick={onRun}>按校对重新生成</button>
  </fieldset></details>;
}

export function VectorCorrectionStage({tool,gesture,width,height,screenWidth,onGesture,onError}: {tool:CorrectionGesture['kind']|null;gesture:CorrectionGesture|null;width:number;height:number;screenWidth:number;onGesture:(g:CorrectionGesture|null)=>void;onError:(error:string)=>void}) {
  const drag=useRef<[number,number]|null>(null),[draft,setDraft]=useState<CorrectionGesture|null>(null),unit=width/Math.max(1,screenWidth);
  const point=(event:React.PointerEvent<SVGSVGElement>):[number,number]=>{const r=event.currentTarget.getBoundingClientRect();return [(event.clientX-r.left)/r.width*width,(event.clientY-r.top)/r.height*height];};
  const shown=draft??gesture;
  return <svg className="vr-structured-stage vr-correction-stage" viewBox={`0 0 ${width} ${height}`} data-vr-correction-stage style={{pointerEvents:tool?'all':'none',cursor:tool?'crosshair':undefined}}
    onPointerDown={e=>{if(!tool||e.button!==0)return;e.preventDefault();e.stopPropagation();drag.current=point(e);e.currentTarget.setPointerCapture(e.pointerId);onGesture(null);setDraft({kind:tool,start:drag.current,end:drag.current});}}
    onPointerMove={e=>{if(!tool||!drag.current)return;setDraft({kind:tool,start:drag.current,end:point(e)});}}
    onPointerUp={e=>{if(!tool||!drag.current)return;const g={kind:tool,start:drag.current,end:point(e)};drag.current=null;setDraft(null);if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);if([...g.start,...g.end].some((n,i)=>n<0||n>(i%2?height:width))){onError('校对坐标越界，请在原图范围内绘制');return;}onGesture({...g,start:g.start.map(Math.round) as [number,number],end:g.end.map(Math.round) as [number,number]});}}
    onPointerCancel={()=>{drag.current=null;setDraft(null);}} onLostPointerCapture={()=>{drag.current=null;setDraft(null);}}>
    {shown?.kind==='ownershipLine'?<g stroke="var(--accent)" strokeWidth={2*unit}><line x1={shown.start[0]} y1={shown.start[1]} x2={shown.end[0]} y2={shown.end[1]}/><circle cx={shown.start[0]} cy={shown.start[1]} r={4*unit}/><text x={shown.start[0]+6*unit} y={shown.start[1]-6*unit} fill="var(--text-1)" stroke="var(--panel-solid)" paintOrder="stroke" fontSize={12*unit}>起点 →</text></g>:shown?<rect x={Math.min(shown.start[0],shown.end[0])} y={Math.min(shown.start[1],shown.end[1])} width={Math.abs(shown.end[0]-shown.start[0])} height={Math.abs(shown.end[1]-shown.start[1])} fill="var(--accent)" fillOpacity={.15} stroke="var(--accent)" strokeWidth={2*unit}/>:null}
  </svg>;
}

/** 同一源像素viewBox承载图形、偏移与锚点。 */
export function VectorStructuredStage({value,width,height,selected,hidden,anchors,interactive,move,screenWidth,opacity,onSelect,onMove}: {value:StructuredCandidate;width:number;height:number;selected:string|null;hidden:Set<string>;anchors:boolean;interactive:boolean;move:boolean;screenWidth:number;opacity:number;onSelect:(id:string)=>void;onMove:(id:string,offset:[number,number])=>void}) {
  const svg=useRef<SVGSVGElement>(null),drag=useRef<{id:string;x:number;y:number;base:[number,number];pointer:number}|null>(null);
  const [preview,setPreview]=useState<{id:string;offset:[number,number]}|null>(null),[hover,setHover]=useState<string|null>(null);
  const unit=width/Math.max(1,screenWidth),labels:[number,number][]=[];
  const position=(x:number,y:number)=>{const rect=svg.current!.getBoundingClientRect();return [((x-rect.left)/rect.width)*width,((y-rect.top)/rect.height)*height];};
  const cancel=()=>{drag.current=null;setPreview(null);};
  return <svg ref={svg} className="vr-structured-stage" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{opacity,pointerEvents:'none'}} data-vr-structured-stage="true"
    onPointerMove={event=>{const d=drag.current;if(!d)return;event.stopPropagation();const [x,y]=position(event.clientX,event.clientY);setPreview({id:d.id,offset:[d.base[0]+x-d.x,d.base[1]+y-d.y]});}}
    onPointerUp={event=>{const d=drag.current;if(!d)return;event.stopPropagation();const [x,y]=position(event.clientX,event.clientY);const offset:[number,number]=[d.base[0]+x-d.x,d.base[1]+y-d.y];if(svg.current?.hasPointerCapture(d.pointer))svg.current.releasePointerCapture(d.pointer);cancel();if(Math.hypot(offset[0]-d.base[0],offset[1]-d.base[1])>.01)onMove(d.id,offset);}}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <path fill={value.paper} d={`M0,0H${width}V${height}H0Z`}/>
    {value.parts.slice().sort((a,b)=>a.z-b.z).filter(p=>!hidden.has(p.id)).map(part=>{
      const offset=preview?.id===part.id?preview.offset:value.offsets[part.id]??[0,0],on=part.id===selected,bounds=partBounds(part);
      return <g key={part.id} data-vr-paint-part={part.id} transform={`translate(${offset.join(' ')})`}>
        {part.paints.map((paint,i)=><path key={i} d={paint.d} fill={paint.fill} fillRule="evenodd" stroke={paint.stroke} strokeWidth={paint.width} strokeLinecap="round" strokeLinejoin="round" style={{pointerEvents:interactive?'painted':'none',cursor:move?'move':undefined}} data-vr-part-path={part.id}
          onPointerDown={event=>{if(!interactive)return;event.stopPropagation();onSelect(part.id);if(move){event.preventDefault();const [x,y]=position(event.clientX,event.clientY);drag.current={id:part.id,x,y,base:offset,pointer:event.pointerId};svg.current?.setPointerCapture(event.pointerId);}}}><title>{part.name}</title></path>)}
        {on?<rect x={bounds[0]} y={bounds[1]} width={bounds[2]-bounds[0]} height={bounds[3]-bounds[1]} fill="none" stroke="var(--accent)" strokeWidth={unit} strokeDasharray={`${4*unit} ${4*unit}`} pointerEvents="none"/>:null}
        {on&&anchors?sortedPaths(part).filter(p=>!hiddenPath(p)).flatMap(path=>(path.subpaths.length?path.subpaths:[path]).map((geometry,gi)=><g key={`${path.id}-${gi}`} data-vr-anchor-path={path.id}>{geometry.anchors.map((a,i)=>{
          const key=`${path.id}-${gi}-${i}`,description=`P${i+1} · ${a[2]!==null?`转角 ${a[2].toFixed(1)}°`:'平滑点'}`,visible=anchorLabelsVisible(geometry,1/unit)&&!labels.some(([x,y])=>Math.abs(x-a[0])<30*unit&&Math.abs(y-a[1])<18*unit);if(visible)labels.push([a[0],a[1]]);
          return <g key={i} data-vr-anchor={key} data-x={a[0]} data-y={a[1]} style={{pointerEvents:interactive?'all':'none'}} onPointerEnter={()=>setHover(key)} onPointerLeave={()=>setHover(null)}><title>{description}</title>
          {[[a[3],a[4]],[a[5],a[6]]].map(([x,y],hi)=>x!==null&&y!==null?<g key={hi} pointerEvents="none"><line x1={a[0]} y1={a[1]} x2={x} y2={y} stroke="var(--accent)" strokeWidth={unit}/><circle cx={x} cy={y} r={2*unit} fill="var(--panel-solid)" stroke="var(--accent)" strokeWidth={unit}/></g>:null)}
          {a[2]!==null?<rect x={a[0]-3*unit} y={a[1]-3*unit} width={6*unit} height={6*unit} fill="var(--panel-solid)" stroke="var(--accent)" strokeWidth={unit}/>:<circle cx={a[0]} cy={a[1]} r={3*unit} fill="var(--panel-solid)" stroke="var(--accent)" strokeWidth={unit}/>}
          {visible||hover===key?<text data-vr-anchor-label={hover===key?'hover':'auto'} x={a[0]+5*unit} y={a[1]-5*unit} fontSize={11*unit} fill="var(--text-1)" stroke="var(--panel-solid)" strokeWidth={3*unit} paintOrder="stroke" pointerEvents="none">{hover===key?description:`P${i+1}`}</text>:null}
        </g>;})}</g>)):null}
      </g>;
    })}
  </svg>;
}
