import {useEffect} from 'react';
import {useBackgroundSession} from '../../core/backgroundSession';
import {beginTask,endTask,updateTask} from '../../core/runControl';
import type {PartAdjustments,PartAdjustment,StructuredProgress} from '../../core/vectorRebuild/structured/types';
import type {StructuredCandidate} from '../../core/vectorRebuild/structuredCandidate';
import {pointSliderTolerance,tolerancePointSlider} from '../../core/vectorRebuild/structured/refit';
import {manualConflictCount} from '../../core/vectorRebuild/structured/manual';
import type {CSSProperties} from 'react';
import {InfoTip} from '../../ui/InfoTip';
import {NumberInput} from '../../ui/NumberInput';
import {pushError} from '../../core/stores/uiStore';

export type AdjustmentActivity={name:string;busy:boolean;status:string;startedAt:number;cancel:()=>void};
type Props={sessionId?:string;nodeId?:string;boardId?:string;base:StructuredCandidate;partId:string;disabled:boolean;onRefit:(patch:PartAdjustments,signal:AbortSignal,onProgress:(p:StructuredProgress)=>void)=>Promise<StructuredCandidate>;onApply:(value:StructuredCandidate,signal:AbortSignal)=>Promise<void>;onBusy:(busy:boolean)=>void;onActivity?:(value:AdjustmentActivity|null)=>void};
/** 200ms合并快速输入；只提交最新一轮，计算与保存共同受取消守卫约束。 */
export function VectorStructuredAdjustment(props:Props){
  const {useState,useRef}=useBackgroundSession(`adjust:${props.nodeId??"qa"}:${props.sessionId??"qa"}:${props.partId}`);
  const {base,partId,disabled}=props,part=base.parts.find(p=>p.id===partId)!;
  const initial=base.adjustments?.[partId]??{tolerance:base.options.tolerance,smoothing:50};
  const [value,setValue]=useState<PartAdjustment>(initial),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
  const live=useRef(props);live.current=props;
  const [confirmation,setConfirmation]=useState<{count:number;resolve:(ok:boolean)=>void}|null>(null);
  const confirmationRef=useRef(confirmation);confirmationRef.current=confirmation;

  const confirmOverwrite=(ids:string[])=>{const count=manualConflictCount(base,ids);return count?new Promise<boolean>(resolve=>setConfirmation({count,resolve})):Promise.resolve(true);};
  const answer=(ok:boolean)=>{confirmation?.resolve(ok);setConfirmation(null);};
  const controller=useRef<AbortController|null>(null),pending=useRef<PartAdjustment|null>(null),active=useRef(false),revision=useRef(0),skip=useRef(true),alive=useRef(true);
  const timerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
  const startedAt=useRef(0);
  const equal=(a:PartAdjustment,b:PartAdjustment)=>a.tolerance===b.tolerance&&a.smoothing===b.smoothing;
  const run=async(patch:PartAdjustments,token:number)=>{
    const taskId=`vector-adjust:${props.nodeId??"qa"}`, signal=beginTask(taskId,'部件调节',{nodeId:props.nodeId,boardId:props.boardId,editor:'vector'});
    const c=new AbortController(),stop=()=>{c.abort();confirmationRef.current?.resolve(false);};signal.addEventListener('abort',stop);controller.current=c;active.current=true;startedAt.current=Date.now();setStatus('准备计算');setBusy(true);live.current.onBusy(true);setError('');
    try{
      const result=await live.current.onRefit(patch,c.signal,p=>{updateTask(taskId,{progress:p.stage,percent:p.total?Math.round(100*p.completed/p.total):undefined},signal);if(!c.signal.aborted&&alive.current)setStatus(`${p.stage} ${p.completed}/${p.total}${p.detail?` · ${p.detail}`:''}`);});
      // 让同一轮事件中的取消先完成，再进入持久化；取消与结果同 tick 时不写候选或历史。
      await new Promise<void>(resolve=>setTimeout(resolve,0));
      c.signal.throwIfAborted();
      if(!alive.current||token!==revision.current)return;
      if(!await confirmOverwrite(Object.keys(patch)))return;
      c.signal.throwIfAborted();
      if(!alive.current||token!==revision.current)return;
      setStatus('保存调节');await live.current.onApply(result,c.signal);
      if(alive.current&&token===revision.current)setStatus('');
    }catch(error){endTask(taskId,signal,{error:(error as Error).message,cancelled:c.signal.aborted});throw error;}
    finally{signal.removeEventListener('abort',stop);endTask(taskId,signal,{cancelled:c.signal.aborted});if(controller.current===c){controller.current=null;active.current=false;if(alive.current){setBusy(false);live.current.onBusy(false);}}}
  };
  const pump=async()=>{
    if(active.current)return;
    while(pending.current&&alive.current){
      const next=pending.current;pending.current=null;const token=revision.current;
      try{await run({[partId]:next},token);}
      catch(e){if(alive.current&&token===revision.current&&(e as Error).name!=='AbortError'){setError((e as Error).message);pushError('部件调节',(e as Error).message);pending.current=null;break;}}
    }
  };
  const lastScheduled=useRef(value);
  useEffect(()=>{skip.current=false;},[]);
  useEffect(()=>{
    if(lastScheduled.current===value)return;lastScheduled.current=value;
    if(skip.current){skip.current=false;return;}
    const timer=timerRef.current=setTimeout(()=>{pending.current=value;void pump();},200);
    return()=>clearTimeout(timer);
  },[value]);
  // 卸载不改变运行版本；显式取消与输入变化仍立即中止本轮。
  const cancel=()=>{if(timerRef.current)clearTimeout(timerRef.current);revision.current++;pending.current=null;controller.current?.abort();controller.current=null;active.current=false;setBusy(false);live.current.onBusy(false);confirmationRef.current?.resolve(false);setConfirmation(null);skip.current=true;setValue({...initial});setStatus('');setError('');};
  const changeValue=(next:PartAdjustment)=>{
    revision.current++;pending.current=null;controller.current?.abort();setValue(next);
  };
  const adjustScope=async(scope:'part'|'type'|'all')=>{
    if(active.current||disabled)return;
    if(timerRef.current)clearTimeout(timerRef.current);
    pending.current=null;const token=++revision.current;
    try{
      const type=part.reference?.part??part.name.replace(/（[左右]）$| \d+$/g,''),ids=scope==='all'?base.parts:scope==='type'?base.parts.filter(p=>(p.reference?.part??p.name.replace(/（[左右]）$| \d+$/g,''))===type):[part];
      await run(Object.fromEntries(ids.map(p=>[p.id,value])),token);
    }catch(e){if(alive.current&&token===revision.current&&(e as Error).name!=='AbortError'){setError((e as Error).message);pushError('部件调节',(e as Error).message);}}
    finally{if(pending.current)void pump();}
  };
  const metric=base.refitMetrics?.[partId],missing=metric&&metric.coreMissing/Math.max(1,metric.coreBlackPixels)>.005,extra=metric&&metric.coreExtra/Math.max(1,metric.coreColorPixels)>.005,dirty=!equal(value,initial);
  useEffect(()=>{live.current.onActivity?.(busy?{name:part.name,busy,status,startedAt:startedAt.current,cancel}:null);},[busy,status]);

  return <section className="vr-adjustment" aria-label="部件调节" data-vr-adjustment={partId}>
    <h4>调节 <InfoTip>点数越少，轮廓平滑和简化越强，底形与承托同步拟合曲线。默认单侧限制0.27px；简端按轮廓尺寸逐步放宽。独立元素及孔洞保留。计算中显示上次实际点数，完成后更新并应用，可撤销。质量按部件原掩码外扩3px测量，不计手动位移。</InfoTip></h4>
    <label className="vr-adjustment-label">点数 <span data-vr-anchor-comparison aria-live="polite">实际 {part.anchors}{busy?' · 计算中':dirty?' · 待更新':''}</span></label>
    <input className="range" style={{...({'--vr-range-fill':`${tolerancePointSlider(value.tolerance)}%`} as CSSProperties), backgroundSize: `${Math.max(0, Math.min(100, (Number(tolerancePointSlider(value.tolerance)) - Number(0)) / (Number(100) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" aria-label="部件点数" min={0} max={100} step={1} disabled={disabled} value={tolerancePointSlider(value.tolerance)} onChange={e=>{changeValue({...value,tolerance:pointSliderTolerance(Number(e.target.value))});}}/>
    <div className="vr-adjustment-scale"><span>更少</span><span>简化 {Math.round(100-tolerancePointSlider(value.tolerance))}%</span><span>更多</span></div>
    <label className="vr-adjustment-label">平滑度 <NumberInput className="input sm" aria-label="部件平滑度数值" min={0} max={100} step={1} disabled={disabled} value={value.smoothing} onChange={e=>{changeValue({...value,smoothing:Math.max(0,Math.min(100,Number(e.target.value)))});}}/></label>
    <input className="range" style={{...({'--vr-range-fill':`${value.smoothing}%`} as CSSProperties), backgroundSize: `${Math.max(0, Math.min(100, (Number(value.smoothing) - Number(0)) / (Number(100) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" aria-label="部件平滑度" min={0} max={100} step={1} disabled={disabled} value={value.smoothing} onChange={e=>{changeValue({...value,smoothing:Number(e.target.value)});}}/>
    <div className="vr-adjustment-actions"><button className="btn sm" disabled={disabled||busy} onClick={()=>void adjustScope('part')}>应用此部件</button><button className="btn sm" disabled={disabled||busy} onClick={()=>void adjustScope('type')}>应用同类部件</button><button className="btn sm" disabled={disabled||busy} onClick={()=>void adjustScope('all')}>应用全部部件</button><button className="btn sm" disabled={disabled||busy} onClick={async()=>{const token=revision.current;if(!await confirmOverwrite([partId])||!alive.current||token!==revision.current)return;setValue({tolerance:base.options.tolerance,smoothing:50});}}>恢复默认</button>{dirty||busy?<button className="btn sm" disabled={disabled} onClick={cancel}>取消调节</button>:null}</div>
    {status?<p className="vr-hint" role="status" aria-live="polite">{busy?'正在调节 · ':''}{status}</p>:null}
    {missing||extra?<p className="vr-warn" data-vr-adjustment-warning>可能{missing?'缺线':''}{missing&&extra?' / ':''}{extra?'多画':''}（核心漏黑 {((metric?.coreMissing??0)/Math.max(1,metric?.coreBlackPixels??0)*100).toFixed(3)}% · 多黑 {((metric?.coreExtra??0)/Math.max(1,metric?.coreColorPixels??0)*100).toFixed(3)}%）</p>:null}
    {confirmation?<div className="vr-manual-confirm-shade"><div className="vr-manual-confirm" role="alertdialog" aria-modal="true" aria-label="覆盖手动编辑" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();answer(false);}if(e.key==='Tab'){e.preventDefault();e.stopPropagation();const buttons=e.currentTarget.querySelectorAll('button');(document.activeElement===buttons[0]?buttons[1]:buttons[0])?.focus();}}}><p>将覆盖 {confirmation.count} 条路径的手动编辑</p><div className="vr-tool-row"><button autoFocus className="btn" onClick={()=>answer(false)}>取消</button><button className="btn primary" onClick={()=>answer(true)}>确认覆盖</button></div></div></div>:null}
    {error?<p className="vr-warn" role="alert">{error}</p>:null}
  </section>;
}
