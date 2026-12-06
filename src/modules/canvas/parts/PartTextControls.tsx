import {dismissPartText,legacyMergedPartText,useAlternatePartOcrReading} from '../../../core/partsTextSheet';
import {useEffect,useState} from 'react';
import type {QuickElementJob,QuickElementItem,PosterFont,PosterText} from '../../../core/types';
import {partTextState,partsTextAvailability,recognizePartText,removePartText,partFontMatches,restoreIgnoredPartText,refreshPartText,supplementMergedPartText} from '../../../core/partsText';
import {editQuickElements,latestQuickElements} from '../../../core/quickElements';
import {assembleParts} from '../../../core/partsAssembly';
import {quickElementReady} from '../../../core/quickElementRules';
import {PopSelect} from '../../../ui/PopSelect';
import {IcLayers} from '../../../ui/icons';
import {ExternalDepBadge} from '../../../ui/ExternalDepBadge';
import {PartTextColorControl} from './PartTextColorControl';
import {PartSheetTextControls} from './PartSheetTextControls';
import {partFontDisplayName,fitPartText} from '../../../core/partsFontMatch';
import {useEmptyPartTextFonts} from './useEmptyPartTextFonts';
import {PartTextRepairStatus} from './PartTextRepairStatus';
import {PartOcrConflictNotice} from './PartOcrConflictNotice';

type Props={
  job:QuickElementJob;item:QuickElementItem;busy:boolean;onPatch:(value:Partial<QuickElementJob>,record?:boolean)=>void;
  onAction:(fn:()=>Promise<QuickElementJob|void>,edit?:'restore-text'|'assembly-edit')=>void;
  sheetMode?:boolean;onRedraw?:(anchor:HTMLElement)=>void;
};
export function PartTextControls(props:Props) {
  const c=partTextState(props.item);useEmptyPartTextFonts(props.job,props.busy,props.onAction);
  return <>{c?.mode==='editable'&&!!c.ignored?.length&&<div className="qe-toolbar" role="status"><span className="qe-hint">已忽略 {c.ignored.length} 条低置信度识别</span><button className="btn sm" disabled={props.busy} onClick={()=>props.onAction(()=>restoreIgnoredPartText(props.job,props.item.id),'restore-text')}>恢复</button></div>}
    {(props.sheetMode&&!(props.item.textConversion?.mode==='editable'&&!props.item.textMode)||props.item.textMode!==undefined)?<PartSheetTextControls {...props}/>:<LegacyPartTextControls {...props}/>}
    {c?.mode==='editable'&&<><button className="btn sm" disabled={props.busy||!c.texts.length} onClick={()=>props.onAction(()=>refreshPartText(props.job,[props.item.id]))}>重新匹配字体和颜色</button><p className="qe-hint">只更新标记为自动的字体和颜色；手改值及旧稿中未标记的已有值均保留，空字体会补齐。</p></>}
    {legacyMergedPartText(props.item)&&<div role="status"><p className="qe-hint">这件是旧版合并的，可能缺文字</p><button className="btn sm" disabled={props.busy} onClick={()=>props.onAction(()=>supplementMergedPartText(props.job,props.item.id))}>本地补 OCR</button></div>}</>;
}
/** 已有 P4 记录保留原入口和结果坐标；新件使用总稿 OCR。 */
function LegacyPartTextControls({job,item,busy,onPatch,onAction}:Props) {
  const [available,setAvailable]=useState<{fonts:PosterFont[];ready:boolean;message:string}>({fonts:[],ready:false,message:'正在检查本地 OCR 环境…'});
  const c=partTextState(item),ready=quickElementReady(job,item);
  useEffect(()=>{let stopped=false;if(c?.mode==='editable')void partsTextAvailability().then(v=>{if(!stopped)setAvailable(v);});return()=>{stopped=true;};},[c?.mode]);
  const update=(patch:Partial<NonNullable<QuickElementItem['textConversion']>>)=>onPatch({items:job.items.map(i=>i.id===item.id?{...i,textConversion:{baseSrc:item.result!.src,mode:'bitmap',texts:[],...c,...patch}}:i)});
  const text=(id:string,patch:Partial<PosterText>)=>{
    const colorOnly=Object.keys(patch).every(k=>k==='color'||k==='colorManual')&&patch.color!==undefined;
    const old=c!.texts.find(t=>t.id===id),moved=patch.sourceBox&&JSON.stringify(patch.sourceBox)!==JSON.stringify(old?.sourceBox)||patch.sourcePolygon&&JSON.stringify(patch.sourcePolygon)!==JSON.stringify(old?.sourcePolygon);
    const conversion={...c!,texts:c!.texts.map(t=>t.id===id?{...t,...patch}:t),candidate:moved?undefined:c!.candidate,rendered:undefined};
    update(conversion);
    if(colorOnly&&c?.candidate?.adopted&&job.assembly?.groupId)onAction(()=>assembleParts(latestQuickElements(job)),'assembly-edit');
  };
  const options=(pairs:[string,string][])=>pairs.map(([value,label])=>({value,label,icon:<IcLayers size={14}/>}));
  const adopt=()=>onAction(async()=>{const next=editQuickElements(job,{items:job.items.map(i=>i.id===item.id?{...i,textConversion:{...c!,candidate:{...c!.candidate!,adopted:true}}}:i)});return next.assembly?.groupId?assembleParts(next):next;});
  return <div className="qe-text-controls" aria-label={`文字处理 · ${item.name}`}>
    <label>文字处理<PopSelect triggerIcon value={c?.mode??'bitmap'} disabled={busy||!ready} options={options([['bitmap','保留位图（默认）'],['editable','转为可编辑文字']])} onChange={mode=>onAction(async()=>{
      const next=editQuickElements(job,{items:job.items.map(i=>i.id===item.id?{...i,textConversion:{baseSrc:item.result!.src,texts:[],...c,mode:mode as 'bitmap'|'editable'}}:i)});
      return mode==='bitmap'&&next.assembly?.groupId?assembleParts(next):next;
    })}/></label>
    {/* 纯展示徽标：沿用本组件已有的本地 OCR / LaMa 环境检查结果，仅在可编辑文字（依赖本地环境）时显示 */}
    {c?.mode==='editable'&&!available.message.startsWith('正在检查')?<ExternalDepBadge kind="python" status={available.ready?'ready':'missing'} detail={available.ready?'本地 OCR 与可选 LaMa 去字需要本机 Python（海报环境）':available.message||'本地 OCR 与可选 LaMa 去字需要本机 Python（海报环境）'}/>:null}
    {c?.mode==='editable'&&<><p className="qe-hint">字体与颜色可逐条调整 · <PartTextRepairStatus job={job} item={item} busy={busy} onAction={onAction}/></p>
      <button className="btn sm" disabled={busy||!ready||!available.ready} title={!available.ready?available.message:undefined} onClick={()=>onAction(()=>recognizePartText(job,item.id))}>识别本件文字（本地）</button>
      {!available.ready&&<p className="qe-hint">{available.message}</p>}
      {c.texts.map(t=>{const local=(t.partsFontCandidates??[t.fontPostScriptName]).flatMap(name=>available.fonts.filter(f=>f.postScriptName===name)),fonts=[...local,...available.fonts.filter(f=>!local.includes(f))];return <div className="qe-text-row" key={t.id}>
        <input className="input" aria-label="校对文字" value={t.confirmedText} disabled={busy} onChange={e=>text(t.id,{confirmedText:e.target.value,confirmed:true,textManual:true})} onBlur={()=>{if(!busy&&!t.textManual)text(t.id,{textManual:true});}}/>
        <PartOcrConflictNotice text={t} busy={busy} onUseAlternate={()=>onAction(async()=>{text(t.id,await fitPartText(useAlternatePartOcrReading(t)));})}/>
        <div className="qe-toolbar"><button className="btn sm" disabled={busy} onClick={()=>update(dismissPartText(c,t))}>删除误识别</button></div>
        <PopSelect triggerIcon value={t.fontPostScriptName} disabled={busy} title="本机字体" options={fonts.map(f=>({value:f.postScriptName,label:partFontDisplayName(f),icon:<IcLayers size={14}/>}))} onChange={name=>{const f=available.fonts.find(f=>f.postScriptName===name)!;text(t.id,{fontPostScriptName:name,fontFamily:f.family,fontWeight:f.weight,fontStyle:f.style,fontConfirmed:true,fontManual:true});}}/>
        <div className="qe-toolbar"><button className="btn sm" disabled={busy||!available.fonts.length} onClick={()=>onAction(async()=>{const ranked=await partFontMatches(item,t,available.fonts);const f=ranked[0]?.font;if(f)text(t.id,{fontPostScriptName:f.postScriptName,fontFamily:f.family,fontWeight:f.weight,fontStyle:f.style,fontConfirmed:true,fontManual:true});})}>匹配字体候选</button>
        </div>
        {t.partsFontNotice&&<p className="qe-hint">{t.partsFontNotice}</p>}<PartTextColorControl color={t.color} candidates={c.colorCandidates?.[t.id]} disabled={busy} onCommit={color=>text(t.id,{color,colorManual:true})}/>
      </div>;})}
      <button className="btn sm" disabled={busy||!available.ready||!c.texts.length||c.texts.some(t=>!t.confirmed||!t.fontConfirmed||!t.confirmedText.trim())} onClick={()=>onAction(()=>removePartText(job,item.id))}>去字并检查残留</button>
      {c.candidate&&<div className="qe-text-candidate"><div className="qe-text-compare"><figure><img src={item.result!.src} alt="原高清件"/><figcaption>原高清件</figcaption></figure><figure><img src={c.candidate.src} alt="去字候选"/><figcaption>去字候选</figcaption></figure></div>
        <p className={c.candidate.residuals.length?'qe-task-error':'qe-hint'}>{c.candidate.residuals.length?c.candidate.residuals.join('；'):'OCR 未命中残字，请目视对比；无命中不等于视觉合格。'}</p>
        <div className="qe-toolbar"><button className="btn sm" disabled={busy||c.candidate.adopted} onClick={adopt}>{c.candidate.adopted?'已采用去字候选':c.candidate.residuals.length?'仍采用':'采用去字候选'}</button><button className="btn sm" disabled={busy} onClick={()=>onAction(async()=>{const next=editQuickElements(job,{items:job.items.map(i=>i.id===item.id?{...i,textConversion:{...c,mode:'bitmap'}}:i)});return next.assembly?.groupId?assembleParts(next):next;})}>改用位图</button></div>
      </div>}
    </>}
  </div>;
}
