import type {QuickElementJob,QuickElementItem} from '../../../core/types';
import {modelRemovePartText,keepPartOriginalText,partTextCanUseResult} from '../../../core/partsText';
import {assembleParts} from '../../../core/partsAssembly';
import {useRef,useState} from 'react';
import {PopLayer,PopSelect} from '../../../ui/PopSelect';
import {IcLayers,IcImage} from '../../../ui/icons';
import {editQuickElements} from '../../../core/quickElements';

/** 状态与操作放在既有灰字旁的浮层，不挤动文字/字体/颜色控件。 */
export function PartTextRepairStatus({job,item,busy,onAction}:{job:QuickElementJob;item:QuickElementItem;busy:boolean;onAction:(fn:()=>Promise<QuickElementJob|void>)=>void}) {
  const anchor=useRef<HTMLSpanElement>(null),[open,setOpen]=useState(false);
  const report=item.result?.textRemoval,blur=report?.blur?.suspected,method=report?.method==='lama'?'LaMa':report?.method==='model-inpaint'?'模型局部去字':'模型标区域';
  const local=report?.modelId?.startsWith('comfy-template:')??(item.config?.modelId??job.config.modelId)?.startsWith('comfy-template:');
  const ready=!!item.result&&partTextCanUseResult(job,item);
  const localOnly=job.textRepairPolicy==='local';
  // 有可操作下拉，使用点击浮层；普通 InfoTip 的离焦延迟关闭会打断嵌套菜单。
  return <span ref={anchor} style={{display:'inline-flex'}}><button type="button" className="qe-hint" aria-label="去字方式与质量" aria-expanded={open} aria-haspopup="dialog" onClick={()=>setOpen(!open)} style={{border:0,padding:0,background:'transparent',color:'var(--text-3)',cursor:'pointer'}}>{method}{blur?' · 可能模糊':''} ⓘ</button>
    {open&&<PopLayer anchorRef={anchor} onClose={()=>setOpen(false)} style={{zIndex:2200,minWidth:0,width:'min(320px, calc(100vw - 16px))',maxWidth:320,maxHeight:'calc(100vh - 16px)',overflow:'auto',padding:'12px 14px',background:'var(--panel-solid)',border:'1px solid var(--border)',borderRadius:10,boxShadow:'var(--panel-shadow)',color:'var(--text-2)',fontSize:'11.5px',lineHeight:1.65,overflowWrap:'anywhere',fontWeight:400,textAlign:'left'}}><div role="dialog" aria-label="去字设置">
    <label>残字补救<PopSelect triggerIcon title="残字补救" disabled={busy} value={job.textRepairPolicy??'auto'} options={[
      {value:'auto',label:'自动（可能多计费一次）',icon:<IcImage size={14}/>},
      {value:'local',label:'只用本地 LaMa（不再付费）',icon:<IcLayers size={14}/>},
    ]} onChange={value=>onAction(async()=>editQuickElements(job,{textRepairPolicy:value as 'auto'|'local'}))}/></label>
    <p className="qe-hint">{localOnly?'本作业只用本地 LaMa；大面积或模糊的候选进入残字审阅。':'残字超过 4% 或 LaMa 可能模糊时，同模型局部去字可能多计费一次。'} 此设置不使已有重绘失效。</p>
    <p className="qe-hint" role="status">方式：{method} · {report?.extraCalls?local?`本地额外运行 ${report.extraCalls} 次`:`多计费 ${report.extraCalls} 次`:'未额外计费'}</p>
    <p className="qe-hint">{report?.message||(localOnly?'按设置只用本地补救；重绘后仍需检查候选。':'重绘使用原图裁片和文字区域标注图；残字较大或 LaMa 可能模糊时，同模型局部去字会多计费 1 次。')}</p>
    {report?.blur&&<p className="qe-hint">{blur?'去字区域可能模糊':'未检测到明显模糊'} · 周边外颜色 {(report.blur.novelFraction*100).toFixed(1)}% · 纹理比 {report.blur.textureRatio.toFixed(2)}。仍需目视检查。</p>}
    {ready&&<div className="qe-toolbar">{!localOnly&&<button className="btn sm" disabled={busy} onClick={()=>onAction(()=>modelRemovePartText(job,item.id))}>用模型局部去字</button>}{(item.textConversion?.candidate||blur)&&<button className="btn sm" disabled={busy} onClick={()=>onAction(async()=>{const next=keepPartOriginalText(job,item.id);return next.assembly?.groupId?assembleParts(next):next;})}>保留原文字</button>}</div>}
    {ready&&!localOnly&&<p className="qe-hint">{local?'本地模板会额外运行 1 次':'模型局部去字会多计费 1 次'}，使用本件已选模型；失败保留 LaMa 候选。</p>}
    </div></PopLayer>}
  </span>;
}
