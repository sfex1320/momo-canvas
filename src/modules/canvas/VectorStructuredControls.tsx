import {structuredTextSvg} from '../../core/vectorRebuild/structured/text';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CompactPart, StructuredCandidate } from '../../core/vectorRebuild/structuredCandidate';
import { anchorLabelsVisible, hiddenPath, laceInstructions, partBounds, partSummary, pathInstructions, pathSummary, sortedPaths } from '../../core/vectorRebuild/structuredCandidate';
import type { PaletteColor, StructureCorrection } from '../../core/vectorRebuild/structured/types';
import { correctionParts, makeCorrection, type CorrectionGesture } from '../../core/vectorRebuild/structuredEditing';
import { IcEye, IcEyeOff, IcBox, IcChevronD, IcCheck, IcVector } from '../../ui/icons';
import { InfoTip } from '../../ui/InfoTip';
import { PopSelect } from '../../ui/PopSelect';
import { paletteColorKey, similarColorGroups } from '../../core/vectorRebuild/structured/colorMerge';
import { analyzeMergePalette, cachedMergePalette, mergePaletteKey, mergePaletteRegions } from '../../core/vectorRebuild/structured/paletteClient';
import type { MergePalette } from '../../core/vectorRebuild/structured/paletteWorker';

/** 只重放主色及颜色校对，色板与区域预览与完整生成使用同一算法。 */
function useMergePalette(src:string|undefined,value:StructuredCandidate,width:number,height:number,enabled:boolean){
  const [state,setState]=useState<{key:string;value?:MergePalette;error?:string}>({key:''});
  const key=mergePaletteKey(src,width,height,value.options,value.corrections);
  useEffect(()=>{
    if(!enabled){setState({key});return;}
    const hit=cachedMergePalette(key);if(hit){setState({key,value:hit});return;}
    if(!src){setState({key,error:'原图不可用，无法分析颜色'});return;}
    const controller=new AbortController();setState({key});
    void analyzeMergePalette(key,{src,width,height,options:value.options,corrections:value.corrections},controller.signal)
      .then(result=>{if(!controller.signal.aborted)setState({key,value:result});})
      .catch(error=>{if(!controller.signal.aborted)setState({key,error:error instanceof Error?error.message:String(error)});});
    return ()=>controller.abort();
  },[key,enabled]);
  return enabled?(state.key===key?state:{key,value:cachedMergePalette(key)}):{key};
}
/** 框选后只取各色块数，不能在 render/useMemo 中遍历整图标签。 */
function useMergeRegions(value:MergePalette|undefined,gesture:CorrectionGesture|null,width:number,height:number,partial:boolean){
  const [state,setState]=useState<{key:string;source?:MergePalette;value?:Uint32Array;error?:string}>({key:''});
  const box=gesture?.kind==='regionMerge'?[Math.min(gesture.start[0],gesture.end[0]),Math.min(gesture.start[1],gesture.end[1]),Math.max(gesture.start[0],gesture.end[0]),Math.max(gesture.start[1],gesture.end[1])] as [number,number,number,number]:null;
  const key=JSON.stringify([box,width,height,partial]);
  useEffect(()=>{
    setState({key,source:value});if(!value||!box)return;
    const controller=new AbortController();
    void mergePaletteRegions(value,box,width,height,partial,controller.signal)
      .then(result=>{if(!controller.signal.aborted)setState({key,source:value,value:result});})
      .catch(error=>{if(!controller.signal.aborted)setState({key,source:value,error:error instanceof Error?error.message:String(error)});});
    return ()=>controller.abort();
  },[value,key]);
  // 换候选时即刻撤去旧色块，不能在 effect 启动前沿用旧确认按钮。
  return state.source===value&&state.key===key?state:{key};
}
/** 渐变仅作色板显示；目标条目的完整元数据由核心原样保留。 */
export function paletteSwatch(p:PaletteColor):string {
  const g=p.gradient;if(!g)return p.hex;
  const colors=g.stops.map(s=>s.color+' '+(s.offset*100)+'%').join(', ');
  return g.type==='radial'?'radial-gradient(circle, '+colors+')':'linear-gradient('+ (Math.atan2(g.y2-g.y1,g.x2-g.x1)*180/Math.PI+90)+'deg, '+colors+')';
}

export function VectorStructuredDevice({value,disabled,onChange}:{value:'auto'|'gpu'|'cpu';disabled:boolean;onChange:(value:'auto'|'gpu'|'cpu')=>void}){
  return <div className="vr-compute-device" data-vr-compute-device><label>计算设备 <InfoTip>GPU 用于渲染后的核心漏黑/多黑分类（整数 WebGL2）；CPU 汇总。主色、部件与几何仍由 CPU 处理，几何按可用核数并行。自动优先 GPU；不支持、软件渲染或失败时回落 CPU 并显示原因。</InfoTip></label><PopSelect triggerIcon value={value} disabled={disabled} onChange={v=>onChange(v as 'auto'|'gpu'|'cpu')} options={[{value:'auto',label:'自动',icon:<IcCheck size={14}/>},{value:'gpu',label:'GPU',icon:<IcVector size={14}/>},{value:'cpu',label:'CPU',icon:<IcBox size={14}/>}]}/></div>;
}

export function VectorStructureOptimizeSetting({value,disabled,onChange}:{value:'auto'|'off';disabled:boolean;onChange:(value:'auto'|'off')=>void}){
  return <div className="vr-setting-row" data-vr-optimize-setting><label>结构优化 <InfoTip>合并近色碎块，精简锚点。可切回优化前。</InfoTip><PopSelect title="结构优化" triggerIcon value={value} disabled={disabled} onChange={v=>onChange(v as 'auto'|'off')} options={[{value:'auto',label:'自动',icon:<IcVector size={14}/>},{value:'off',label:'关闭',icon:<IcBox size={14}/>}]} /></label></div>;
}
export function VectorStructureOptimization({value,disabled,onSwitch}:{value:StructuredCandidate;disabled:boolean;onSwitch:(active:'before'|'after')=>void}){
  const o=value.optimization;if(!o)return null;
  if(o.failure)return <p className="vr-hint" data-vr-optimization-failure title={o.failure}>结构优化未生效，已保留原结果</p>;
  return <div data-vr-optimization><p className="vr-hint" data-vr-optimization-summary>对象 {o.before.objects}→{o.after.objects}，锚点 {o.before.anchors}→{o.after.anchors}</p><div className="vr-tool-row"><div className="vr-seg" role="group" aria-label="优化对比">{(['before','after'] as const).map(active=><button key={active} type="button" aria-pressed={o.active===active} className={o.active===active?'on':''} disabled={disabled} onClick={()=>onSwitch(active)}>{active==='before'?'优化前':'优化后'}</button>)}</div><button type="button" className="btn sm" disabled={disabled||o.active==='before'} onClick={()=>onSwitch('before')}>退回优化前</button><InfoTip>RGB MAE {o.before.mae.toFixed(2)}→{o.after.mae.toFixed(2)}；{o.revertedObjects} 个对象退回原结构。</InfoTip></div></div>;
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
    <p className="vr-hint" data-vr-part-source>部件来源：{value.modelVersion?.startsWith('vision:')?`视觉模型（${value.modelVersion.slice(7)}）`:value.parts.some(p=>p.semantic)?'语义部件识别':'几何分块（CPU）'}</p>
    {!value.metrics.shoelaces&&value.parts.some(p=>p.reference?.part==='鞋'||p.reference?.part==='鞋带')?<p className="vr-hint">当前未识别出逐根鞋带，请检查鞋类部件与识别结果。</p>:null}
    {part?<section aria-label="绘制说明" data-vr-instructions={part.id}><h4>绘制说明</h4><p className="vr-part-summary">{partSummary(value,part)}</p>
      {adjustment}
      <details><summary>可见路径与逐段说明</summary>{sortedPaths(part).filter(p=>!hiddenPath(p)).map(pathRow)}</details>
      {part.paths.some(hiddenPath)?<details data-vr-hidden-paths><summary>遮挡补全（不可见，移动部件时才会露出）</summary>{sortedPaths(part).filter(hiddenPath).map(pathRow)}</details>:null}
      {part.notes.length?<details><summary>层序、补全与不确定项</summary>{part.notes.map((note,i)=><p className="vr-hint" key={i}>{note}</p>)}</details>:null}
    </section>:<p className="vr-hint">点击部件或画面路径，查看绘制说明。</p>}
  </section>;
}

export function VectorStructureCorrections({value,src,corrections,gesture,tool,disabled,width,height,onTool,onCancel,onChange,onRun,onColors}: {value:StructuredCandidate;src?:string;corrections:StructureCorrection[];gesture:CorrectionGesture|null;tool:CorrectionGesture['kind']|null;disabled:boolean;width:number;height:number;onTool:(tool:CorrectionGesture['kind'])=>void;onCancel:()=>void;onChange:(list:StructureCorrection[])=>void;onRun:(list?:StructureCorrection[])=>void;onColors?:(colors:string[])=>void}) {
  const [a,setA]=useState(''),[b,setB]=useState(''),[side,setSide]=useState<'left'|'right'>('left'),[error,setError]=useState('');
  const [delta,setDelta]=useState(10),[selected,setSelected]=useState<string[]>([]),[target,setTarget]=useState(''),[partial,setPartial]=useState(false),[regionTarget,setRegionTarget]=useState(''),[regionMode,setRegionMode]=useState<'solid'|'gradient'>('solid');
  const [paletteOpen,setPaletteOpen]=useState(false);
  const anchor=useRef(0),analysis=useMergePalette(src,value,width,height,paletteOpen||tool==='regionMerge'||gesture?.kind==='regionMerge'),palette=analysis.value?.palette??[];
  const signature=analysis.key;
  useEffect(()=>{setSelected([]);setTarget('');onColors?.([]);},[signature]);
  const groups=useMemo(()=>similarColorGroups(palette,delta),[palette,delta]);
  const regions=useMergeRegions(analysis.value,gesture,width,height,partial);
  const regionColors=palette.map((p,i)=>({...p,blocks:regions.value?.[i]??0})).filter(p=>p.blocks),regionCount=regions.value?.reduce((n,count)=>n+count,0)??0;
  const candidates=gesture&&gesture.kind!=='regionMerge'?correctionParts(value,gesture):[],options=candidates.map(p=>({value:p.id,label:p.name,icon:<IcBox size={14}/>}));
  const selectedA=candidates.some(p=>p.id===a)?a:candidates[0]?.id??'',selectedB=candidates.some(p=>p.id===b)?b:candidates.find(p=>p.id!==selectedA)?.id??'';
  const dominant=(list:PaletteColor[])=>list.length?paletteColorKey(list.slice().sort((a,b)=>b.pixels-a.pixels)[0]):undefined;
  const colorOptions=(list:PaletteColor[])=>list.map(p=>({value:paletteColorKey(p),label:p.hex+(p.gradient?' · 渐变':''),icon:<i className="vr-color-chip" style={{background:paletteSwatch(p)}}/>}));
  const selectedPalette=palette.filter(p=>selected.includes(paletteColorKey(p))),mergeTarget=selected.includes(target)?target:dominant(selectedPalette)??'';
  const displayRef=(r:{part:string;near:[number,number]})=>value.parts.filter(p=>p.reference?.part===r.part).sort((a,b)=>Math.hypot(a.reference!.near[0]-r.near[0],a.reference!.near[1]-r.near[1])-Math.hypot(b.reference!.near[0]-r.near[0],b.reference!.near[1]-r.near[1]))[0]?.name??r.part;
  const run=(list:StructureCorrection[])=>{try{setError('');onCancel();onRun(list);}catch(e){setError((e as Error).message);}};
  const pending=JSON.stringify(corrections)!==JSON.stringify(value.corrections);
  return <>
    <details className="vr-more vr-colors" aria-label="颜色" data-vr-colors open={paletteOpen} onToggle={event=>{if(event.target===event.currentTarget)setPaletteOpen(event.currentTarget.open);}}><summary>颜色与相近色合并 <InfoTip>单击选择；Ctrl 切换，Shift 连选。舞台描边显示所选颜色。Lab 色差按单链聚类，合并到每组占比最大的颜色。合并只修改重建结果；删除记录后重新生成可恢复。</InfoTip></summary>
      <fieldset disabled={disabled||pending||!analysis.value}>
        <div className="vr-palette" role="listbox" aria-label="色板" aria-multiselectable="true">{palette.map((p,i)=><button key={paletteColorKey(p)} type="button" role="option" aria-selected={selected.includes(paletteColorKey(p))} data-vr-color={paletteColorKey(p)} className={`vr-color-row ${selected.includes(paletteColorKey(p))?'on':''}`} onClick={e=>{
          let next:string[];if(e.shiftKey){const range=palette.slice(Math.min(anchor.current,i),Math.max(anchor.current,i)+1).map(paletteColorKey);next=e.ctrlKey||e.metaKey?[...new Set([...selected,...range])]:range;}else{next=e.ctrlKey||e.metaKey?(selected.includes(paletteColorKey(p))?selected.filter(c=>c!==paletteColorKey(p)):[...selected,paletteColorKey(p)]):[paletteColorKey(p)];anchor.current=i;}setSelected(next);onColors?.(palette.filter(p=>next.includes(paletteColorKey(p))).map(p=>p.hex));
        }}><i className="vr-color-chip" style={{background:paletteSwatch(p)}}/><span>{p.hex}</span><small>{(p.share*100).toFixed(1)}%</small></button>)}</div>
        <label className="vr-color-threshold">相近色合并 <InfoTip>色差 0–40；相邻两色低于阈值即入同组，链中首尾的差异可能大于阈值。请先看舞台，再确认合并。</InfoTip><input aria-label="相近色色差" type="range" min={0} max={40} step={1} value={delta} onChange={e=>setDelta(Number(e.target.value))}/><span>{delta}</span></label>
        <div className="vr-tool-row"><small className="vr-hint" data-vr-color-preview>{palette.length} 色 → {groups.length} 色</small><button className="btn sm" disabled={disabled||pending||groups.every(g=>g.length<2)} onClick={()=>run([...corrections,...groups.filter(g=>g.length>1).map(g=>({kind:'paletteMerge' as const,source:`面板相近色合并 ΔE≤${delta}`,from:g.map(paletteColorKey),into:dominant(g)!}))])}>合并</button></div>
        <div className="vr-tool-row"><PopSelect value={mergeTarget} disabled={disabled||pending||selected.length<2} options={colorOptions(selectedPalette)} onChange={setTarget}/><button className="btn sm" disabled={disabled||pending||selected.length<2} onClick={()=>run([...corrections,{kind:'paletteMerge',source:'面板所选颜色合并',from:selected,into:mergeTarget}])}>合并所选</button></div>
      </fieldset>
      {analysis.value?.diagnostics.mergeWarnings?.map((warning,i)=><p key={i} className="vr-hint" role="status">{warning}</p>)}
      {analysis.error?<p className="vr-warn" role="alert">{analysis.error}</p>:paletteOpen&&!analysis.value?<p className="vr-hint" role="status">正在分析颜色…</p>:null}
      {pending?<p className="vr-hint">校对有变更，请按校对重新生成。</p>:null}
    </details>
    <details className="vr-more vr-corrections" data-vr-corrections><summary>结构校对 <span>{corrections.length} 条</span></summary><fieldset disabled={disabled}>
    <div className="vr-tool-row"><button className={`btn sm ${tool==='ownershipLine'?'on':''}`} onClick={()=>{setError('');onTool('ownershipLine');}}>画分界线</button><button className={`btn sm ${tool==='laceRegion'?'on':''}`} onClick={()=>{setError('');onTool('laceRegion');}}>框选鞋带区域</button><button className={`btn sm ${tool==='regionMerge'?'on':''}`} disabled={pending||(tool==='regionMerge'&&!analysis.value)} onClick={()=>{setError('');setRegionTarget('');onTool('regionMerge');}}>框选合并</button>{tool?<button className="btn sm" onClick={onCancel}>取消绘制</button>:null}</div>
    {tool?<p className="vr-hint">在原图上拖出{tool==='ownershipLine'?'有向直线；左/右按起点→终点的方向判断':tool==='regionMerge'?'合并区域框':'鞋带区域框'}。</p>:null}
    {gesture?<div className="vr-correction-choice" data-vr-correction-choice><p className="vr-hint">{gesture.kind==='ownershipLine'?'选择线两侧相交的部件':gesture.kind==='regionMerge'?'确认框内色块':'选择区域相交的鞋'}（{gesture.start.map(Math.round).join(',')} → {gesture.end.map(Math.round).join(',')}）</p>
      {gesture.kind==='regionMerge'?<>
        <label>选框范围 <InfoTip>默认只包含完全在框内的四连通色块。“相交”会修改整个相交块，可能包含框外背景。</InfoTip><PopSelect value={partial?'partial':'inside'} options={[{value:'inside',label:'完全在框内',icon:<IcBox size={14}/>},{value:'partial',label:'相交',icon:<IcVector size={14}/> }]} onChange={v=>setPartial(v==='partial')}/></label>
        <p className="vr-hint" data-vr-region-preview>{regionColors.length} 色 · {regionCount} 块{regionColors.map(p=>` · ${p.hex} ${p.blocks}块`).join('')}</p>
        {regions.error||analysis.error?<p className="vr-warn" role="alert">{regions.error??analysis.error}</p>:!regions.value?<p className="vr-hint" role="status">正在分析颜色…</p>:null}
        <label>合并方式<PopSelect value={regionMode} options={[{value:'solid',label:'合并为纯色',icon:<IcBox size={14}/>},{value:'gradient',label:'合并为渐变',icon:<IcVector size={14}/>}]} onChange={v=>setRegionMode(v as 'solid'|'gradient')}/></label>
        <label>目标色<PopSelect disabled={!analysis.value} value={palette.some(p=>paletteColorKey(p)===regionTarget)?regionTarget:''} options={[{value:'',label:'框内面积最大色',icon:<IcBox size={14}/>},...colorOptions(palette)]} onChange={setRegionTarget}/></label>
        <button className="btn sm" disabled={!regionCount||pending} onClick={()=>{try{const c=makeCorrection(value,gesture,'','','left',width,height);if(c.kind!=='regionMerge')return;run([...corrections,{...c,partial,...(regionMode==='gradient'?{mode:regionMode}:{}),...(regionTarget?{into:regionTarget}:{})}]);}catch(e){setError((e as Error).message);}}}>确认合并</button>
      </>:<>
        <label>{gesture.kind==='ownershipLine'?'部件 A':'所属鞋'}<PopSelect value={selectedA} options={options} onChange={setA} disabled={disabled}/></label>
        {gesture.kind==='ownershipLine'?<><label>部件 B<PopSelect value={selectedB} options={options} onChange={setB} disabled={disabled}/></label><label>A 所在侧<PopSelect value={side} options={[{value:'left',label:'左侧（起点→终点）',icon:<IcBox size={14}/>},{value:'right',label:'右侧（起点→终点）',icon:<IcBox size={14}/>}]} onChange={v=>setSide(v as 'left'|'right')} disabled={disabled}/></label></>:null}
        {!candidates.length?<p className="vr-warn" role="alert">找不到相交部件，请重新绘制；语义部件需要已有检测框。</p>:null}
        <button className="btn sm" onClick={()=>{try{const c=makeCorrection(value,gesture,selectedA,selectedB,side,width,height);if(c.kind==='laceRegion'&&corrections.some(q=>q.kind==='laceRegion'&&q.shoe.part===c.shoe.part&&q.shoe.near.every((n,i)=>n===c.shoe.near[i])))throw Error('同一只鞋只能指定一个鞋带区域，请先删除原校对');onChange([...corrections,c]);onCancel();setError('');}catch(e){setError((e as Error).message);}}}>保存这条校对</button>
      </>}
    </div>:null}
    <ol className="vr-correction-list">{corrections.map((c,i)=><li key={i}><span>{c.kind==='ownershipLine'?`${displayRef(c.partA)} / ${displayRef(c.partB)} 分界线（A在${c.sideA==='left'?'左':'右'}侧）`:c.kind==='laceRegion'?`${displayRef(c.shoe)} 鞋带区域`:c.kind==='paletteMerge'?`颜色合并 ${c.from.join('、')} → ${c.into}`:`框选${c.mode==='gradient'?'渐变':'纯色'}合并 [${c.box.join(',')}] · ${c.partial?'相交':'完全在框内'} → ${c.into??'面积最大色'}`}</span><button className="btn sm" aria-label={`删除校对${i+1}`} onClick={()=>onChange(corrections.filter((_,j)=>j!==i))}>删除</button></li>)}</ol>
    {error?<p className="vr-warn" role="alert">{error}</p>:null}<button className="btn sm" disabled={disabled||!!gesture} onClick={()=>onRun()}>按校对重新生成</button>
  </fieldset></details></>;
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
export function VectorStructuredStage({value,colors=[],width,height,selected,hidden,anchors,interactive,move,screenWidth,opacity,onSelect,onMove}: {value:StructuredCandidate;colors?:string[];width:number;height:number;selected:string|null;hidden:Set<string>;anchors:boolean;interactive:boolean;move:boolean;screenWidth:number;opacity:number;onSelect:(id:string)=>void;onMove:(id:string,offset:[number,number])=>void}) {
  const svg=useRef<SVGSVGElement>(null),drag=useRef<{id:string;x:number;y:number;base:[number,number];pointer:number}|null>(null);
  const [preview,setPreview]=useState<{id:string;offset:[number,number]}|null>(null),[hover,setHover]=useState<string|null>(null);
  const unit=width/Math.max(1,screenWidth),labels:[number,number][]=[];
  const position=(x:number,y:number)=>{const rect=svg.current!.getBoundingClientRect();return [((x-rect.left)/rect.width)*width,((y-rect.top)/rect.height)*height];};
  const cancel=()=>{drag.current=null;setPreview(null);};
  return <svg ref={svg} className="vr-structured-stage" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{opacity,pointerEvents:'none'}} data-vr-structured-stage="true"
    onPointerMove={event=>{const d=drag.current;if(!d)return;event.stopPropagation();const [x,y]=position(event.clientX,event.clientY);setPreview({id:d.id,offset:[d.base[0]+x-d.x,d.base[1]+y-d.y]});}}
    onPointerUp={event=>{const d=drag.current;if(!d)return;event.stopPropagation();const [x,y]=position(event.clientX,event.clientY);const offset:[number,number]=[d.base[0]+x-d.x,d.base[1]+y-d.y];if(svg.current?.hasPointerCapture(d.pointer))svg.current.releasePointerCapture(d.pointer);cancel();if(Math.hypot(offset[0]-d.base[0],offset[1]-d.base[1])>.01)onMove(d.id,offset);}}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <path data-vr-color-highlight={colors.includes(value.paper)||undefined} stroke={colors.includes(value.paper)?"var(--accent)":undefined} strokeWidth={3*unit} fill={value.paper} d={`M0,0H${width}V${height}H0Z`}/>
    {value.parts.slice().sort((a,b)=>a.z-b.z).filter(p=>!hidden.has(p.id)).map(part=>{
      const offset=preview?.id===part.id?preview.offset:value.offsets[part.id]??[0,0],on=part.id===selected,bounds=partBounds(part);
      return <g key={part.id} data-vr-paint-part={part.id} transform={`translate(${offset.join(' ')})`}>
        {part.paints.map((paint,i)=><path key={i} data-vr-color-highlight={colors.includes(paint.fill)||colors.includes(paint.stroke)||undefined} d={paint.d} fill={paint.fill} fillRule={paint.fillRule??'evenodd'} stroke={colors.includes(paint.fill)||colors.includes(paint.stroke)?"var(--accent)":paint.stroke} strokeWidth={colors.includes(paint.fill)||colors.includes(paint.stroke)?Math.max(paint.width,2*unit):paint.width} strokeLinecap="round" strokeLinejoin="round" style={{pointerEvents:interactive?'painted':'none',cursor:move?'move':undefined}} data-vr-part-path={part.id}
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
    {value.textLayer?<g pointerEvents="none" aria-label="真字体文字层" dangerouslySetInnerHTML={{__html:structuredTextSvg(value.textLayer)}}/>:null}
  </svg>;
}
