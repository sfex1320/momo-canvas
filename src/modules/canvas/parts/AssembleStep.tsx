import {visibleBox,placementFromVisible} from '../../../core/partsAssemble';
import {openPartVector} from '../../../core/partsVector';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {QuickElementJob,QuickElementItem} from '../../../core/types';
import {assembleParts,focusPartsAssembly,cachedPartsAssembly,cachedPartsPreview,partsAssemblyPreview,partsAssemblyItems,partsAssemblyTexts,partTextLayerId} from '../../../core/partsAssembly';
import {layerOutputSize} from '../../../core/layerGeometry';
import {quickElementReady} from '../../../core/quickElementRules';
import {errMsg} from '../../../core/utils';
import {PopSelect} from '../../../ui/PopSelect';
import {IcLayers,IcImage,IcMaskNone} from '../../../ui/icons';
import {PosterPlanOverlay} from '../PosterPlanOverlay';
import {AssemblyPreview} from './AssemblyPreview';
import {AssemblyLayers} from './AssemblyLayers';

const scales=['1','2','4'].map(value=>({value,label:value+' 倍',icon:<IcLayers size={14}/>}));
const backgrounds=[{value:'sampled',label:'取样底色',icon:<IcImage size={14}/>},{value:'transparent',label:'透明',icon:<IcMaskNone size={14}/>}];
export function AssembleStep({job,busy,onPatch,onAction,onRedraw,onError,selectedId,onSelect,onPrepared}: {
  job:QuickElementJob;current:boolean;busy:boolean;onPatch:(patch:Partial<QuickElementJob>,record?:boolean,assemblyKeys?:(keyof NonNullable<QuickElementJob['assembly']>)[])=>void;
  onAction:(fn:()=>Promise<QuickElementJob|void>,edit?:'assembly')=>void;onRedraw:(id:string)=>void;onError:(message:string)=>void;
  selectedId?:string;onSelect?:(id:string)=>void;onPrepared?:(job:QuickElementJob)=>void;
}) {
  const [prepared,setPrepared]=useState<QuickElementJob>(()=>cachedPartsAssembly(job)??job),[preview,setPreview]=useState(()=>cachedPartsPreview(job)??''),[reference,setReference]=useState(job.sourceSrc),[localSelected,setLocalSelected]=useState(''),[loading,setLoading]=useState(!cachedPartsPreview(job));
  const callbacks=useRef({onPrepared,onError});callbacks.current={onPrepared,onError};
  useEffect(()=>{let cancelled=false;setLoading(true);
    // 新预览准备时保留旧画面、框与图层，避免往返及拖框闪空。
    void partsAssemblyPreview(job).then(value=>{if(!cancelled){setPrepared(value.job);setPreview(value.preview);setReference(value.reference);callbacks.current.onPrepared?.(value.job);}})
      .catch(e=>{if(!cancelled)callbacks.current.onError(errMsg(e));}).finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[job]);
  const view=useMemo(()=>{
    const cached=cachedPartsAssembly(job);if(cached)return cached;
    if(prepared.id!==job.id)return job;
    return {...job,assembly:{...prepared.assembly,...job.assembly} as QuickElementJob['assembly'],items:job.items.map(item=>{
      const old=prepared.items.find(i=>i.id===item.id);
      return old?.result?.src===item.result?.src?{...item,placement:item.placement??old?.placement}:item;
    })};
  },[job,prepared]);
  const c=view.assembly,size=layerOutputSize(job.sourceSize.width,job.sourceSize.height,c?.outputScale??2);
  const limited=size.width<job.sourceSize.width*(c?.outputScale??2)||size.height<job.sourceSize.height*(c?.outputScale??2);
  const items=useMemo(()=>partsAssemblyItems(view,true).filter(i=>i.placement),[view]);
  // 图层清单已按就绪筛选；选层时复用集合，不逐行重复计算重绘指纹。
  const vectorIds=useMemo(()=>new Set(items.map(i=>i.id)),[items]);
  const visible=useMemo(()=>items.filter(i=>!c?.hidden?.includes(i.id)),[items,c?.hidden]);
  const textLayers=useMemo(()=>items.flatMap(i=>partsAssemblyTexts(view,i).map(layer=>({id:partTextLayerId(i.id,layer.text.id),itemId:i.id,layer}))),[view,items]);
  const selected=selectedId??localSelected,textSelection=textLayers.find(t=>t.id===selected);
  const active=textSelection||items.some(i=>i.id===selected)?selected:items[items.length-1]?.id??'';
  const select=(id:string)=>{setLocalSelected(id);onSelect?.(id);};
  const skipped=useMemo(()=>job.items.filter(i=>i.selected&&!quickElementReady(job,i)),[job]);
  const patchItem=(id:string,patch:Partial<QuickElementItem>)=>onPatch({items:job.items.map(i=>i.id===id?{...i,...patch}:i)});
  const config=(patch:Partial<NonNullable<QuickElementJob['assembly']>>)=>onPatch({assembly:{outputScale:2,background:'sampled',fingerprint:'',...c,...patch}},true,Object.keys(patch) as (keyof NonNullable<QuickElementJob['assembly']>)[]);
  return <div className="qe-body qe-assemble">
    <AssemblyPreview src={preview} reference={reference} loading={loading}>
      {!!visible.length&&<PosterPlanOverlay plan={visible.map(i=>({...i,role:'subject',box:visibleBox(i.placement!.box,i.placement!.alpha)}))} selectedId={textSelection?'':active} size={job.sourceSize} disabled={busy} stacking="order"
        aspect={id=>{const p=visible.find(i=>i.id===id)!.placement!,b=visibleBox(p.box,p.alpha);return b[2]*job.sourceSize.width/(b[3]*job.sourceSize.height);}} onSelect={select}
        onChange={(id,box)=>{const item=items.find(i=>i.id===id)!;patchItem(id,{placement:{...item.placement!,box:placementFromVisible(box,item.placement!.alpha),manual:true}});}}/>}
      {textSelection&&!c?.hidden?.includes(textSelection.itemId)&&!c?.hidden?.includes(textSelection.id)&&<div className="qe-text-highlight" data-text-highlight={textSelection.id} role="img" aria-label={`选中文字：${textSelection.layer.text.confirmedText}`} style={{left:`${textSelection.layer.box[0]*100}%`,top:`${textSelection.layer.box[1]*100}%`,width:`${textSelection.layer.box[2]*100}%`,height:`${textSelection.layer.box[3]*100}%`}}/>}
    </AssemblyPreview>
    <section className="qe-controls"><div className="qe-assembly-heading"><h3>④ 原位组装</h3><small>{loading?'正在更新预览…':'可直接进入⑤导出'}</small></div>
      {!!skipped.length&&<div className="qe-skipped" role="region" aria-label="未就绪部件"><span>未就绪，组装时跳过（{skipped.length}）</span><div className="qe-toolbar">{skipped.map(i=><button key={i.id} className="btn sm" disabled={busy} onClick={()=>onRedraw(i.id)}>{i.name}</button>)}</div></div>}
      <fieldset disabled={busy}><div className="qe-config"><label>输出倍率<PopSelect value={String(c?.outputScale??2)} options={scales} triggerIcon onChange={v=>config({outputScale:Number(v) as 1|2|4})}/></label>
      <label>背景<PopSelect value={c?.background??'sampled'} options={backgrounds} triggerIcon onChange={v=>config({background:v as 'sampled'|'transparent'})}/></label></div>
      <p className="qe-output-size">{size.width} × {size.height} <small>像素</small></p>
      {limited&&<p className="qe-hint">已限制在 8192 边、2400 万像素以内。</p>}
      <div className="qe-toolbar"><button className="btn primary" disabled={loading||!items.length} onClick={()=>onAction(()=>assembleParts(job,{},prepared),'assembly')}>组装到画布</button>
      <button className="btn" disabled={!job.assembly?.groupId} onClick={()=>{try{focusPartsAssembly(job);}catch(e){onError(errMsg(e));}}}>定位到图层组</button></div>
      <p className="qe-hint">画布输出可选，当前图层可直接导出。</p></fieldset>
      <AssemblyLayers job={view} items={items} size={size} selectedId={active} busy={busy} onSelect={select} onPatchItem={patchItem} onConfig={config} onRedraw={onRedraw}
        canVector={id=>vectorIds.has(id)} onVector={id=>{try{openPartVector(job,id);}catch(e){onError(errMsg(e));}}}/>
    </section>
  </div>;
}
