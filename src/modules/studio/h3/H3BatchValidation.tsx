import {useState} from 'react';
import type {H3BatchValidationResult} from '../../../core/studio/h3Validation';
import {IcCheck,IcChevronD,IcWarn} from '../../../ui/icons';
import {InfoTip} from '../../../ui/InfoTip';

/** 预检留在片段列表内；本地免费批量无需再确认一次。 */
export function H3BatchValidation({report,skipErrors,onSkipErrors,disabled}:{
  report:H3BatchValidationResult|null;skipErrors:boolean;onSkipErrors:(skip:boolean)=>void;disabled:boolean;
}){
  const [open,setOpen]=useState(false);
  return <section className="h3-batch-validation" aria-label="批量校验">
    <div className="h3-batch-option">
      <button type="button" role="checkbox" aria-checked={skipErrors} className={`skill-ctx h3-batch-skip${skipErrors?' on':''}`} disabled={disabled} onClick={()=>onSkipErrors(!skipErrors)}>
        <span className="skill-ctx-box">{skipErrors&&<IcCheck size={10}/>}</span>跳过有错误的段
      </button>
      <InfoTip>默认照常生成。勾选后只跳过明确有校验错误的段；引擎、预算和原任务待核保护仍按原预检执行。</InfoTip>
    </div>
    {report&&<>
      {report.errors.length>0?<div className={`st-group${open?' open':''}`}>
        <button type="button" className="st-group-h h3-fold" aria-expanded={open} onClick={()=>setOpen(!open)}><IcChevronD size={12} className="chev"/><IcWarn size={14} className="h3-status warning"/>{report.errors.length} 段有校验问题</button>
        {open&&<div className="h3-batch-issues" role="list" aria-label="批量校验明细">{report.errors.map(row=><div role="listitem" key={row.segmentId}><b>{row.summary||'未命名片段'}</b>{row.issues.map((issue,i)=><p className="st-hint" key={`${issue.ruleId}-${i}`}>{issue.message}</p>)}</div>)}</div>}
      </div>:!report.warning&&<p className="st-hint">本次批量校验未发现错误。</p>}
      {report.warning&&<p className="st-hint" role="status">{report.warning}</p>}
    </>}
  </section>;
}
