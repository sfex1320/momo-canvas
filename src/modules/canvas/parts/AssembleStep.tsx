import {PartTextControls} from './PartTextControls';
import {visibleBox,placementFromVisible} from '../../../core/partsAssemble';
import {openPartVector,partMember} from '../../../core/partsVector';
import {useEffect, useMemo, useState} from 'react';
import type {QuickElementJob, QuickElementItem} from '../../../core/types';
import {assembleParts, focusPartsAssembly, preparePartsAssembly, partsPreviewLayers} from '../../../core/partsAssembly';
import {composePositionedLayers} from '../../../core/layering';
import {layerOutputSize, layerRect} from '../../../core/layerGeometry';
import {quickElementReady} from '../../../core/quickElementRules';
import {errMsg} from '../../../core/utils';
import {PopSelect} from '../../../ui/PopSelect';
import {IcLayers} from '../../../ui/icons';
import {PosterPlanOverlay} from '../PosterPlanOverlay';
import {AssemblyPreview} from './AssemblyPreview';

const options = (pairs: [string,string][]) => pairs.map(([value,label]) => ({value,label,icon:<IcLayers size={14}/>}));
export function AssembleStep({job,current,busy,onPatch,onAction,onRedraw,onError}: {
  job: QuickElementJob; current: boolean; busy: boolean; onPatch: (patch: Partial<QuickElementJob>) => void;
  onAction: (fn: () => Promise<QuickElementJob | void>) => void; onRedraw: (id: string) => void; onError: (message: string) => void;
}) {
  const [prepared,setPrepared] = useState<QuickElementJob>(), [preview,setPreview] = useState(''), [selected,setSelected] = useState(''), [loading,setLoading] = useState(true);
  useEffect(() => {let cancelled = false;setLoading(true);setPrepared(undefined);
    void preparePartsAssembly(job).then(async value => {
      const size = layerOutputSize(value.sourceSize.width,value.sourceSize.height,value.assembly!.outputScale);
      const src = await composePositionedLayers(partsPreviewLayers(value),size.width,size.height);
      if (!cancelled) {setPrepared(value);setPreview(src);}
    }).catch(e => {if(!cancelled){setPreview('');onError(errMsg(e));}}).finally(() => {if(!cancelled)setLoading(false);});
    return () => {cancelled=true;};
  },[job]);
  const c = job.assembly, size = layerOutputSize(job.sourceSize.width,job.sourceSize.height,c?.outputScale ?? 2);
  const limited = size.width < job.sourceSize.width * (c?.outputScale ?? 2) || size.height < job.sourceSize.height * (c?.outputScale ?? 2);
  const items = useMemo(()=>prepared?.items.filter(i => i.selected && quickElementReady(prepared,i)) ?? [],[prepared]);
  const skipped = useMemo(()=>job.items.filter(i => i.selected && !quickElementReady(job,i)),[job]);
  const patchItem = (id: string, patch: Partial<QuickElementItem>) => onPatch({items:(prepared?.items ?? job.items).map(i => i.id===id?{...i,...patch}:i)});
  const config = (patch: Partial<NonNullable<QuickElementJob['assembly']>>) => onPatch({assembly:{outputScale:2,background:'sampled',fingerprint:'',...c,...patch}});
  return <div className="qe-body qe-assemble">
    <AssemblyPreview src={preview} reference={job.sourceSrc} loading={loading}>
      {!!items.length && <PosterPlanOverlay plan={items.map(i=>({...i,role:'subject',box:visibleBox(i.placement!.box,i.placement!.alpha)}))} selectedId={selected || items[0]?.id || ''} size={job.sourceSize} disabled={busy || loading}
        aspect={id=>{const p=items.find(i=>i.id===id)!.placement!,b=visibleBox(p.box,p.alpha);return b[2]*job.sourceSize.width/(b[3]*job.sourceSize.height);}} onSelect={setSelected}
        onChange={(id,box)=>{const i=items.find(i=>i.id===id)!;patchItem(id,{placement:{...i.placement!,box:placementFromVisible(box,i.placement!.alpha),manual:true}});}}/>}
    </AssemblyPreview>
    <section className="qe-controls"><h3>④ 原位组装</h3>
      {!!skipped.length && <div className="qe-skipped" role="region" aria-label="未就绪部件"><span>未就绪，组装时跳过（{skipped.length}）</span><div className="qe-toolbar">{skipped.map(i => <button key={i.id} className="btn sm" disabled={busy} onClick={() => onRedraw(i.id)}>{i.name}</button>)}</div></div>}
      <fieldset disabled={busy}><div className="qe-config"><label>输出倍率<PopSelect value={String(c?.outputScale ?? 2)} options={options([['1','1 倍'],['2','2 倍'],['4','4 倍']])} onChange={v=>config({outputScale:Number(v) as 1|2|4})}/></label>
      <label>背景<PopSelect value={c?.background ?? 'sampled'} options={options([['sampled','取样底色'],['transparent','透明']])} onChange={v=>config({background:v as 'sampled'|'transparent'})}/></label></div>
      <p className="qe-output-size">{size.width} × {size.height} <small>像素</small></p>
      {limited && <p className="qe-hint">已限制在 8192 边、2400 万像素以内。</p>}
      <div className="qe-toolbar"><button className="btn primary" disabled={loading || !items.length} onClick={()=>onAction(()=>assembleParts(job))}>组装到画布</button>
      <button className="btn" disabled={!c?.groupId} onClick={()=>{try{focusPartsAssembly(job);}catch(e){onError(errMsg(e));}}}>定位到图层组</button></div></fieldset>
      <div className="qe-list" aria-label="组装部件清单">{items.map(item=>{
        const p=item.placement!,r=item.result!,rect=layerRect(p.box,size.width,size.height),ratio=r.width/rect.width;
        return <div key={item.id} className={`qe-task ${selected===item.id?'on':''}`}><div className="qe-toolbar"><button className="qe-task-name" onClick={()=>setSelected(item.id)}>{item.name}</button>
          {p.deviation>.03 && <span className="qe-deviation">偏差 {(p.deviation*100).toFixed(1)}%</span>}</div>
          <div className="qe-config"><label>贴合方式<PopSelect value={p.fit} disabled={busy} options={options([['contain','等比居中'],['stretch','拉伸贴合']])} onChange={v=>patchItem(item.id,{placement:{...p,fit:v as 'contain'|'stretch',manual:false}})}/></label>
          <p className={`qe-hint ${ratio<1?'qe-enlarged':''}`}>有效像素比 {ratio.toFixed(2)}{ratio<1?' · 会被放大':''}</p></div>
          <div className="qe-toolbar"><button className="btn sm" disabled={busy} onClick={()=>patchItem(item.id,{placement:undefined})}>重置位置</button><button className="btn sm" disabled={busy} onClick={()=>onRedraw(item.id)}>重绘本件</button>{p.manual&&<small>已手动微调</small>}</div>
          <button className="btn sm" disabled={busy||!current||!partMember(job,item.id)} onClick={()=>{try{openPartVector(job,item.id);}catch(e){onError(errMsg(e));}}}>矢量化</button>
          {(selected===item.id||!selected&&item===items[0])&&<PartTextControls sheetMode job={job} item={job.items.find(i=>i.id===item.id)!} busy={busy} onPatch={onPatch} onAction={onAction} onRedraw={()=>onRedraw(item.id)}/>}
        </div>;
      })}</div>
    </section>
  </div>;
}
