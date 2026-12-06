import {useEffect,useState} from 'react';
import type {PosterFont,PosterText,QuickElementItem,QuickElementJob} from '../../../core/types';
import {partTextState,partsTextAvailability,setPartTextMode,recognizeSheetPartText,usePartResultText,removePartText,partFontMatches,partTextCanUseResult} from '../../../core/partsText';
import {partFontDisplayName,ensurePartTextFont,roundPartTextNumber,fitPartText} from '../../../core/partsFontMatch';
import {sheetTextsFromOcr,positionSheetText,dismissPartText,useAlternatePartOcrReading} from '../../../core/partsTextSheet';
import {quickElementReady,quickElementFingerprint} from '../../../core/quickElementRules';
import {editQuickElements,latestQuickElements} from '../../../core/quickElements';
import {assembleParts} from '../../../core/partsAssembly';
import {clampPosterPlanBox} from '../../../core/poster/manualPlan';
import {uid} from '../../../core/utils';
import {PopSelect} from '../../../ui/PopSelect';
import {NumberInput} from '../../../ui/NumberInput';
import {IcLayers} from '../../../ui/icons';
import {ExternalDepBadge} from '../../../ui/ExternalDepBadge';
import {PosterPlanOverlay} from '../PosterPlanOverlay';
import {PartTextColorControl} from './PartTextColorControl';
import {PartTextRepairStatus} from './PartTextRepairStatus';
import {PartOcrConflictNotice} from './PartOcrConflictNotice';

export function PartSheetTextControls({job,item,busy,onPatch,onAction,onRedraw}: {
  job:QuickElementJob;item:QuickElementItem;busy:boolean;onPatch:(value:Partial<QuickElementJob>)=>void;
  onAction:(fn:()=>Promise<QuickElementJob|void>,edit?:'assembly-edit')=>void;onRedraw?:(anchor:HTMLElement)=>void;
}) {
  const [available,setAvailable]=useState<{fonts:PosterFont[];ready:boolean;ocrReady?:boolean;lamaReady?:boolean;message:string}>({fonts:[],ready:false,message:'正在检查本地 OCR 环境…'});
  const [positionId,setPositionId]=useState(''),[ranked,setRanked]=useState<Record<string,PosterFont[]>>({});
  useEffect(()=>{let stopped=false;void partsTextAvailability().then(value=>{if(!stopped)setAvailable(value);});return()=>{stopped=true;};},[item.id]);
  const c=partTextState(item),editable=item.textMode==='editable',ocrReady=available.ocrReady??available.ready;
  const ready=quickElementReady(job,item),allConfirmed=!!c?.texts.length&&c.texts.every(t=>t.confirmed&&t.fontConfirmed&&t.confirmedText.trim());
  const residuals=c?.candidate?.adopted?c.candidate.residuals:item.result?.textResiduals;
  const options=(values:[string,string][])=>values.map(([value,label])=>({value,label,icon:<IcLayers size={14}/>}));
  const update=(patch:Partial<NonNullable<QuickElementItem['textConversion']>>)=>onPatch({items:job.items.map(i=>i.id===item.id?{...i,textConversion:{...c!,...patch}}:i)});
  const change=(id:string,patch:Partial<PosterText>)=>{
    const colorOnly=Object.keys(patch).every(k=>k==='color'||k==='colorManual')&&patch.color!==undefined;
    const old=c!.texts.find(t=>t.id===id),moved=patch.sourceBox&&JSON.stringify(patch.sourceBox)!==JSON.stringify(old?.sourceBox)||patch.sourcePolygon&&JSON.stringify(patch.sourcePolygon)!==JSON.stringify(old?.sourcePolygon);
    const next={...c!,texts:c!.texts.map(t=>t.id===id?{...t,...patch}:t),candidate:moved?undefined:c!.candidate,rendered:undefined};
    update(next);
    if(colorOnly&&ready&&job.assembly?.groupId&&allConfirmed)onAction(()=>assembleParts(latestQuickElements(job)),'assembly-edit');
  };
  const adopt=()=>onAction(async()=>{
    if(!ready&&!partTextCanUseResult(job,item))throw Error('本件要求已变化，请重新重绘');
    const updated={...item,textConversion:{...c!,candidate:{...c!.candidate!,adopted:true}},result:{...item.result!,textResiduals:c!.candidate!.residuals,textCheckError:undefined}};
    updated.result.inputFingerprint=quickElementFingerprint(job,updated);
    const next=editQuickElements(job,{items:job.items.map(i=>i.id===item.id?updated:i)});
    return next.assembly?.groupId?assembleParts(next):next;
  });
  const add=()=>{
    const [x,y,w,h]=item.box,s=job.sourceSize,b:[number,number,number,number]=[(x+w*.15)*s.width,(y+h*.35)*s.height,w*s.width*.7,Math.max(1,h*s.height*.15)];
    const t=ensurePartTextFont({...sheetTextsFromOcr([{text:'新文字',polygon:[[b[0],b[1]],[b[0]+b[2],b[1]],[b[0]+b[2],b[1]+b[3]],[b[0],b[1]+b[3]]],confidence:null}],s)[0],id:'manual-'+uid(8),fontManual:true,colorManual:true},available.fonts);
    const conversion=c?.source==='sheet'?c:{source:'sheet' as const,baseSrc:job.sourceSrc,sourceSize:job.sourceSize,sheetBox:[...item.box] as QuickElementItem['box'],mode:'editable' as const,texts:[]};
    onPatch({items:job.items.map(i=>i.id===item.id?{...i,textMode:'editable',textConversion:{...conversion,texts:[...conversion.texts,t],candidate:undefined,rendered:undefined}}:i)});setPositionId(t.id);
  };
  const position=c?.texts.find(t=>t.id===positionId);
  return <section className="qe-text-controls qe-sheet-text" aria-label={`文字处理 · ${item.name}`}>
    {/* 纯展示徽标：沿用本组件已有的本地 OCR / LaMa 环境检查结果，检查完成前不显示 */}
    <h4>文字{!!residuals?.length&&<span className="qe-badge qe-residual-badge" role="status">残留文字</span>}{!available.message.startsWith('正在检查')?<ExternalDepBadge kind="python" status={available.ready?'ready':'missing'} detail={available.ready?'本地 OCR 与可选 LaMa 去字需要本机 Python（海报环境）':available.message||'本地 OCR 与可选 LaMa 去字需要本机 Python（海报环境）'}/>:null}</h4>
    <label>文字处理<PopSelect triggerIcon value={editable?'editable':'raster'} disabled={busy} options={options([['raster','保留位图（默认）'],['editable','转为可编辑文字']])} onChange={value=>onAction(()=>setPartTextMode(job,[item.id],value as 'raster'|'editable'))}/></label>
    {editable&&<>
      <p className="qe-hint">字体与颜色可逐条调整 · <PartTextRepairStatus job={job} item={item} busy={busy} onAction={onAction}/></p>
      <div className="qe-toolbar"><button className="btn sm" disabled={busy||!ocrReady} title={!ocrReady?available.message:undefined} onClick={()=>onAction(()=>recognizeSheetPartText(job,item.id))}>识别总稿裁片（本地）</button><button className="btn sm" disabled={busy} onClick={add}>手动添加文字</button></div>
      {(!ocrReady||c?.ocrError)&&<p className="qe-hint" role="status">{c?.ocrError||available.message}；可手动添加文字并在总稿上定位。</p>}
      {item.result&&!ready&&<div className="qe-text-paths"><p className="qe-hint">已有带字高清件，选择处理方式：</p><button className="btn sm" disabled={busy||!onRedraw} onClick={e=>onRedraw?.(e.currentTarget)}>去字重绘本件（推荐，计费 1 次）</button><button className="btn sm" disabled={busy||!available.ready||!partTextCanUseResult(job,item)} onClick={()=>onAction(()=>usePartResultText(job,item.id))}>本地 LaMa 去字（免费）</button></div>}
      {c&&<><p className="qe-hint">来源：{c.source==='sheet'?'总稿裁片':'高清结果（P4）'} · {c.texts.length} 条{!c.texts.length?'，可手动添加':''}</p>
      {c.texts.map(t=>{
        const local=ranked[t.id]??(t.partsFontCandidates??[t.fontPostScriptName]).flatMap(name=>available.fonts.filter(f=>f.postScriptName===name)),fonts=[...local,...available.fonts.filter(f=>!local.some(v=>v.postScriptName===f.postScriptName))];
        return <div className={`qe-text-row${t.confidence!==null&&t.confidence<.98?' qe-text-low-confidence':''}`} key={t.id}>
          {t.confidence!==null&&t.confidence<.98&&<span className="qe-badge qe-confidence">低置信度 {(t.confidence*100).toFixed(1)}% · 请校对</span>}
          <input className="input sm" aria-label="校对文字" value={t.confirmedText} disabled={busy} onChange={e=>change(t.id,{confirmedText:e.target.value,confirmed:true,textManual:true})} onBlur={()=>{if(!busy&&!t.textManual)change(t.id,{textManual:true});}}/>
          <PartOcrConflictNotice text={t} busy={busy} onUseAlternate={()=>onAction(async()=>{change(t.id,await fitPartText(useAlternatePartOcrReading(t)));})}/>
          <div className="qe-toolbar"><button className="btn sm" disabled={busy} onClick={()=>update(dismissPartText(c,t))}>删除误识别</button></div>
          <label>本机字体<PopSelect triggerIcon value={t.fontPostScriptName} title="本机字体" disabled={busy} options={fonts.map(f=>({value:f.postScriptName,label:partFontDisplayName(f),icon:<IcLayers size={14}/>}))} onChange={name=>{const f=available.fonts.find(f=>f.postScriptName===name);if(f)change(t.id,{fontPostScriptName:name,fontFamily:f.family,fontWeight:f.weight,fontStyle:f.style,fontConfirmed:true,fontManual:true});}}/></label>
          <div className="qe-toolbar"><button className="btn sm" disabled={busy||!available.fonts.length} onClick={()=>onAction(async()=>{const matches=await partFontMatches(item,t,available.fonts);setRanked(value=>({...value,[t.id]:matches.map(v=>v.font)}));})}>匹配字体候选</button></div>
          <div className="qe-config"><label>字号（像素）<NumberInput className="input sm" aria-label="文字字号" min={1} max={4096} step={0.1} value={roundPartTextNumber(t.fontSizePx)} disabled={busy} onChange={e=>{const size=roundPartTextNumber(Number(e.target.value));if(size>0)change(t.id,{fontManual:true,fontSizePx:size,lineHeightPx:roundPartTextNumber(size*1.2),baselinePx:roundPartTextNumber(size*.85)});}}/></label><label>方向<PopSelect triggerIcon value={t.orientation==='vertical'?'vertical':t.rotationDeg===90?'rotate90':t.rotationDeg===-90?'rotate-90':'horizontal'} disabled={busy} options={options([['horizontal','横排'],['vertical','竖排（逐字）'],['rotate90','旋转 90°'],['rotate-90','旋转 -90°']])} onChange={value=>change(t.id,positionSheetText({...t,orientation:value==='vertical'?'vertical':'horizontal',rotationDeg:value==='rotate90'?90:value==='rotate-90'?-90:0}))}/></label></div>
          {t.partsFontNotice&&<p className="qe-hint">{t.partsFontNotice}</p>}<PartTextColorControl color={t.color} candidates={c.colorCandidates?.[t.id]} disabled={busy} onCommit={color=>change(t.id,{color,colorManual:true})}/>
          {c.source==='sheet'&&<button className="btn sm" aria-pressed={positionId===t.id} disabled={busy} onClick={()=>setPositionId(positionId===t.id?'':t.id)}>在总稿上定位</button>}
        </div>;
      })}
      {position&&c.source==='sheet'&&<div className="qe-sheet-text-position" role="region" aria-label="文字总稿定位"><p className="qe-hint">拖动或缩放单框，位置按总稿像素保存。</p><div className="qe-sheet-text-stage"><img src={job.sourceSrc} alt="总稿文字定位"/><PosterPlanOverlay plan={[{id:position.id,name:position.confirmedText,description:'文字位置',role:'subject',box:[position.sourceBox[0]/job.sourceSize.width,position.sourceBox[1]/job.sourceSize.height,position.sourceBox[2]/job.sourceSize.width,position.sourceBox[3]/job.sourceSize.height]}]} selectedId={position.id} size={job.sourceSize} disabled={busy} onSelect={()=>{}} onChange={(_,box)=>{const b=clampPosterPlanBox(box,[1/job.sourceSize.width,1/job.sourceSize.height]);change(position.id,positionSheetText(position,[b[0]*job.sourceSize.width,b[1]*job.sourceSize.height,b[2]*job.sourceSize.width,b[3]*job.sourceSize.height]));}}/></div></div>}
      {!!residuals?.length&&<div className="qe-text-residual"><p className="qe-task-error">仍命中：{residuals.join('；')}</p><div className="qe-toolbar"><button className="btn sm" disabled={busy||!available.ready||!allConfirmed||!ready} onClick={()=>onAction(()=>removePartText(job,item.id))}>本地 LaMa 去字</button><button className="btn sm" disabled={busy||!onRedraw} onClick={e=>onRedraw?.(e.currentTarget)}>重绘本件</button></div></div>}
      {item.result?.textCheckError&&<p className="qe-hint">残字检查未完成：{item.result.textCheckError}</p>}
      {c.source==='result'&&<button className="btn sm" disabled={busy||!available.ready||!allConfirmed} onClick={()=>onAction(()=>removePartText(job,item.id))}>去字并检查残留</button>}
      {c.candidate&&<div className="qe-text-candidate"><div className="qe-text-compare"><figure><img src={item.result!.src} alt="原高清件"/><figcaption>原高清件</figcaption></figure><figure><img src={c.candidate.src} alt="去字候选"/><figcaption>去字候选</figcaption></figure></div><p className={c.candidate.residuals.length?'qe-task-error':'qe-hint'}>{c.candidate.residuals.length?c.candidate.residuals.join('；'):'OCR 未命中残字，请目视检查。'}</p><button className="btn sm" disabled={busy||c.candidate.adopted} onClick={adopt}>{c.candidate.adopted?'已采用去字候选':c.candidate.residuals.length?'仍采用':'采用去字候选'}</button></div>}
      </>}
    </>}
  </section>;
}
