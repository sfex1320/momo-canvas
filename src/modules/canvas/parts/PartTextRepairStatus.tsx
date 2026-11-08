import type {QuickElementJob,QuickElementItem} from '../../../core/types';
import {modelRemovePartText,keepPartOriginalText,partTextCanUseResult} from '../../../core/partsText';
import {assembleParts} from '../../../core/partsAssembly';
import {InfoTip} from '../../../ui/InfoTip';

/** 状态与操作放在既有灰字旁的浮层，不挤动文字/字体/颜色控件。 */
export function PartTextRepairStatus({job,item,busy,onAction}:{job:QuickElementJob;item:QuickElementItem;busy:boolean;onAction:(fn:()=>Promise<QuickElementJob|void>)=>void}) {
  const report=item.result?.textRemoval,blur=report?.blur?.suspected,method=report?.method==='lama'?'LaMa':report?.method==='model-inpaint'?'模型局部去字':'模型标区域';
  const local=report?.modelId?.startsWith('comfy-template:')??(item.config?.modelId??job.config.modelId)?.startsWith('comfy-template:');
  const ready=!!item.result&&partTextCanUseResult(job,item);
  return <InfoTip label="去字方式与质量" trigger={<span className="qe-hint">{method}{blur?' · 可能模糊':''} ⓘ</span>}>
    <p className="qe-hint" role="status">方式：{method} · {report?.extraCalls?local?`本地额外运行 ${report.extraCalls} 次`:`多计费 ${report.extraCalls} 次`:'未额外计费'}</p>
    <p className="qe-hint">{report?.message||'重绘使用原图裁片和文字区域标注图；残字较大或 LaMa 可能模糊时，同模型局部去字会多计费 1 次。'}</p>
    {report?.blur&&<p className="qe-hint">{blur?'去字区域可能模糊':'未检测到明显模糊'} · 周边外颜色 {(report.blur.novelFraction*100).toFixed(1)}% · 纹理比 {report.blur.textureRatio.toFixed(2)}。仍需目视检查。</p>}
    {ready&&<div className="qe-toolbar"><button className="btn sm" disabled={busy} onClick={()=>onAction(()=>modelRemovePartText(job,item.id))}>用模型局部去字</button>{(item.textConversion?.candidate||blur)&&<button className="btn sm" disabled={busy} onClick={()=>onAction(async()=>{const next=keepPartOriginalText(job,item.id);return next.assembly?.groupId?assembleParts(next):next;})}>保留原文字</button>}</div>}
    {ready&&<p className="qe-hint">{local?'本地模板会额外运行 1 次':'模型局部去字会多计费 1 次'}，使用本件已选模型；失败保留 LaMa 候选。</p>}
  </InfoTip>;
}
