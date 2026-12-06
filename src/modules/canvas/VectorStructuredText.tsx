import {useEffect,useRef,useState} from 'react';
import type {VectorRebuildDraft} from '../../core/types';
import type {StructuredCandidate} from '../../core/vectorRebuild/structuredCandidate';
import {structuredTextSettings,structuredTextSummary,type StructuredTextSettings,type StructuredTextDraft} from '../../core/vectorRebuild/structured/text';
import {isTauri,errMsg} from '../../core/utils';
import {PopSelect} from '../../ui/PopSelect';
import {ExternalDepBadge} from '../../ui/ExternalDepBadge';
import {InfoTip} from '../../ui/InfoTip';
import {IcVector,IcText} from '../../ui/icons';

export function VectorStructuredText({source,config,disabled,onChange,onBusy,onAction}:{source:VectorRebuildDraft['source'];config:VectorRebuildDraft['config'];disabled:boolean;onChange:(settings:StructuredTextSettings)=>void;onBusy:(busy:boolean)=>void;onAction:(work:(signal:AbortSignal)=>Promise<void>)=>Promise<void>}) {
  const settings=structuredTextSettings(config),plan=settings.textDraft,mode=settings.textMode??'trace';
  const [environment,setEnvironment]=useState({ready:false,message:isTauri?'正在检查本地 OCR 与字体…':'浏览器预览不支持本地 OCR / LaMa，请在桌面版使用；当前按描摹处理'});
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  // 纯展示：环境检查完成前不显示徽标，避免先红后绿地闪一下。
  const checkingEnvironment=isTauri&&!environment.ready&&environment.message.startsWith('正在检查');
  const controller=useRef<AbortController|null>(null),alive=useRef(true),sourceKey=useRef(source.hash),busyCallback=useRef(onBusy);busyCallback.current=onBusy;sourceKey.current=source.hash;
  useEffect(()=>{alive.current=true;let current=true;controller.current?.abort();setBusy(false);busyCallback.current(false);setError('');
    if(isTauri)void import('../../core/vectorRebuild/structuredText').then(m=>m.structuredTextAvailability()).then(value=>{if(current)setEnvironment(value);}).catch(e=>{if(current)setEnvironment({ready:false,message:errMsg(e)});});
    return ()=>{current=false;alive.current=false;controller.current?.abort();busyCallback.current(false);};
  },[source.hash]);
  const recognize=async()=>onAction(async signal=>{
    signal.throwIfAborted();
    const ctrl=new AbortController(),hash=source.hash;controller.current?.abort();controller.current=ctrl;setBusy(true);onBusy(true);setError('');
    const cancel=()=>ctrl.abort(signal.reason);signal.addEventListener('abort',cancel,{once:true});
    try{const {recognizeStructuredText}=await import('../../core/vectorRebuild/structuredText'),textDraft=await recognizeStructuredText(source,ctrl.signal);ctrl.signal.throwIfAborted();if(alive.current&&sourceKey.current===hash)onChange({textMode:'font',textDraft});}
    catch(e){if(alive.current&&!ctrl.signal.aborted)setError(errMsg(e));throw e;}
    finally{signal.removeEventListener('abort',cancel);if(controller.current===ctrl){controller.current=null;if(alive.current){setBusy(false);busyCallback.current(false);}}}
  });
  const update=(value:StructuredTextDraft)=>onChange({textMode:'font',textDraft:value});
  return <section data-vr-native-text className="vr-subsection">
    <label>文字<InfoTip>描摹保留现有色块；换成真字体使用本地 OCR、去字和本机字体。未选行保留原图像素，复杂背景的补底和字体需目视复核。</InfoTip>
      <PopSelect title="文字" value={mode} disabled={disabled||busy} triggerIcon options={[
        {value:'trace',label:'描摹',icon:<IcVector size={14}/>},
        {value:'font',label:'换成真字体',icon:<IcText size={14}/>,disabled:!environment.ready,desc:environment.ready?'本地识别并使用可编辑字体':environment.message},
      ]} onChange={v=>{if(v==='trace')onChange({textMode:'trace',...(plan?{textDraft:plan}:{})});else if(environment.ready){onChange({textMode:'font',...(plan?{textDraft:plan}:{})});if(!plan)void recognize();}}}/>
      {!checkingEnvironment?<ExternalDepBadge kind="python" status={environment.ready?'ready':'missing'} detail="换成真字体需要本机 Python（OCR 与可选 LaMa 去字）"/>:null}
    </label>
    <p className="gp-hint vr-hint" data-vr-text-environment>{environment.message}</p>
    {mode==='font'?<>
      <div className="vr-setting-row"><button type="button" className="btn sm" disabled={disabled||busy||!environment.ready} onClick={()=>void recognize()}>{plan?'重新识别文字':'识别文字'}</button>{busy?<button type="button" className="btn sm" onClick={()=>controller.current?.abort()}>取消识别</button>:null}<span className="gp-hint vr-hint" role="status">{busy?'正在识别文字、选择字体与颜色…':plan?`识别 ${plan.rows.length} 行，已选 ${plan.selectedIds.length} 行`:''}</span></div>
      {plan?<div style={{maxHeight:176,overflowY:'auto',display:'grid',gap:6}} data-vr-text-rows>
        {plan.rows.length?<label className="gp-hint vr-hint"><input type="checkbox" aria-label="全选文字行" checked={plan.selectedIds.length===plan.rows.length} disabled={disabled||busy} onChange={e=>update({...plan,selectedIds:e.target.checked?plan.rows.map(t=>t.id):[]})}/>全选文字行</label>:<span className="gp-hint vr-hint">未识别到可替换的文字，本次继续描摹。</span>}
        {plan.rows.map(t=><label key={t.id} style={{display:'flex',gap:6,alignItems:'start',minWidth:0}} title={`${t.fontFamily||t.fontPostScriptName} · 字重 ${t.fontWeight??400} · ${t.fontSizePx}px · ${t.color}`}><input type="checkbox" aria-label={`替换文字：${t.confirmedText}`} checked={plan.selectedIds.includes(t.id)} disabled={disabled||busy} onChange={e=>update({...plan,selectedIds:e.target.checked?[...plan.selectedIds,t.id]:plan.selectedIds.filter(id=>id!==t.id)})}/><span style={{minWidth:0,overflowWrap:'anywhere'}}>{t.confirmedText}<small className="gp-hint vr-hint" style={{display:'block'}}>{t.fontFamily||t.fontPostScriptName} · {t.fontSizePx}px · 字重 {t.fontWeight??400}</small></span></label>)}
      </div>:null}
      {error?<p className="gp-hint vr-hint" role="alert">{error}</p>:null}
    </>:null}
  </section>;
}
export function VectorStructuredTextStatus({value}:{value:StructuredCandidate}) {
  if(!value.textLayer&&!value.textNotice)return null;
  return <div className="gp-hint vr-hint" data-vr-native-text-status role="status">{value.textLayer?<><p>{structuredTextSummary(value.textLayer)}</p>{value.textLayer.note?<p>{value.textLayer.note}</p>:null}<p>文字层未参与图形像素守门，请检查字形与位置。</p></>:value.textNotice}</div>;
}
