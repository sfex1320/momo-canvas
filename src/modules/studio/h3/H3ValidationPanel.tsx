import {useEffect,useRef,useState} from 'react';
import type {DirectorProject,DirectorSegment} from '../../../core/types';
import {H3_VALIDATORS,type H3ValidationIssue} from '../../../core/studio/validators';
import {validateProjectSegment,h3ValidationApplies} from '../../../core/studio/h3Validation';
import {useH3ValidatorSettings} from '../../../core/studio/h3ValidatorSettings';
import {useSkills} from '../../../core/stores/skillStore';
import {useAssets} from '../../../core/stores/assetStore';
import {useComfy} from '../../../core/stores/comfyStore';
import {errMsg} from '../../../core/utils';
import {IcCheck,IcClose,IcWarn,IcChevronD} from '../../../ui/icons';
import {InfoTip} from '../../../ui/InfoTip';

/** 检查只读正文和元数据；定位回到已有执行稿文本框。 */
export function H3ValidationPanel({project,seg,onLocate}:{project:DirectorProject;seg:DirectorSegment;onLocate:(line:number)=>void}){
  const settings=useH3ValidatorSettings(s=>s.byProject[project.id]);
  const settingsLoaded=useH3ValidatorSettings(s=>s.loaded);
  useSkills(s=>s.skills);useAssets(s=>s.items);useComfy(s=>s.templates);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [resultsOpen,setResultsOpen]=useState(true),[pluginsOpen,setPluginsOpen]=useState(false);
  const flight=useRef<AbortController|null>(null);
  useEffect(()=>{void useH3ValidatorSettings.getState().init();return()=>flight.current?.abort();},[project.id,seg.id]);
  const issues=validateProjectSegment(project,seg),errors=issues.filter(i=>i.severity==='error'),warnings=issues.filter(i=>i.severity==='warning');
  const locked=!!(seg.locks?.executionEn||(seg.locks?.structure??seg.locked)||seg.locks?.reviewZh||seg.promptFinalOverride);
  const fix=async(issue:H3ValidationIssue)=>{
    const controller=new AbortController();flight.current=controller;setBusy(true);setMessage('正在按这条错误重写并复检…');
    try{const {correctH3SegmentIssue}=await import('../../../core/studio/h3FirstStep');const result=await correctH3SegmentIssue(project.id,seg.id,issue,controller.signal);setMessage(result.some(i=>i.severity==='error')?'已修正并复检，仍有错误，请展开明细处理。':'已修正并复检。');}
    catch(e){setMessage(controller.signal.aborted?'已取消':errMsg(e));}finally{setBusy(false);}
  };
  const revisions=(project.promptRevisions??[]).filter(r=>r.segmentId===seg.id);
  let trace='';
  for(const revision of [...revisions].reverse()){
    try{const note=JSON.parse(revision.note??'');if(note.kind==='h3-skill'){trace=(note.skills??[]).map((s:{name:string;usedReferences?:string[];omittedReferences?:unknown[];warnings?:string[]})=>`${s.name}；参考：${s.usedReferences?.join('、')||'无'}${s.omittedReferences?.length?'；未带：'+JSON.stringify(s.omittedReferences):''}${s.warnings?.length?'；'+s.warnings.join('；'):''}`).join('\n');break;}}catch{/* 旧修订记录仍可显示 */}
  }
  const applies=h3ValidationApplies(project,seg);
  const StatusIcon=errors.length?IcClose:warnings.length||!applies?IcWarn:IcCheck;
  const status=errors.length?'error':warnings.length||!applies?'warning':'ok';
  return <div className="h3-validation">
    {trace&&<div className="st-hint h3-trace">本次 Skill：{trace.split('\n').map(s=>s.split('；')[0]).join('、')} <InfoTip label="参考资料详情">{trace}</InfoTip></div>}
    <div className={`st-group${resultsOpen?' open':''}`}>
      {issues.length?<button className="st-group-h h3-fold" aria-expanded={resultsOpen} onClick={()=>setResultsOpen(!resultsOpen)}><IcChevronD size={12} className="chev"/><StatusIcon size={14} className={`h3-status ${status}`}/><span>单段校验 · {errors.length?`${errors.length} 项错误`: `${warnings.length} 项提醒`}</span></button>:<div className="h3-validation-summary"><StatusIcon size={14} className={`h3-status ${status}`}/><span>单段校验 · {applies?'当前启用规则未发现问题':'当前配方不适用 H3 检查'}</span><InfoTip>素材是否可读仍由生成预检核对。</InfoTip></div>}
      {issues.length>0&&resultsOpen&&<div className="h3-issue-list" role="list" aria-label="校验结果">{issues.map((issue,i)=>{
        const Icon=issue.severity==='error'?IcClose:IcWarn;
        return <div className="h3-issue-row" role="listitem" key={`${issue.ruleId}-${i}`}>
          <Icon size={14} className={`h3-status ${issue.severity}`}/>
          <div className="h3-issue-copy"><b title={issue.section}>{H3_VALIDATORS.find(v=>v.id===issue.validatorId)?.name??issue.ruleId} · 第 {issue.line} 行</b><p className="st-hint">{issue.message}</p></div>
          <div className="h3-inline-actions">{issue.autoFixable&&!locked&&<button className="st-btn sm ghost" disabled={busy} onClick={()=>void fix(issue)}>让 Skill 修正</button>}<button className="st-btn sm ghost" onClick={()=>onLocate(issue.line)}>定位</button></div>
        </div>;
      })}</div>}
    </div>
    <div className={`st-group${pluginsOpen?' open':''}`}><div className="h3-fold-row"><button className="st-group-h h3-fold" aria-expanded={pluginsOpen} onClick={()=>setPluginsOpen(!pluginsOpen)}><IcChevronD size={12} className="chev"/>校验插件开关</button><InfoTip>本项目独立保存；Skill 必需规则仍会执行，不运行包内脚本。</InfoTip></div>{pluginsOpen&&<div className="st-group-b h3-plugin-list">{H3_VALIDATORS.map(v=>{const on=settings?.[v.id]!==false;return <button type="button" role="checkbox" aria-checked={on} key={v.id} title={v.description} className={`skill-ctx${on?' on':''}`} disabled={!settingsLoaded} onClick={()=>useH3ValidatorSettings.getState().setEnabled(project.id,v.id,!on)}><span className="skill-ctx-box">{on&&<IcCheck size={10}/>}</span>{v.name}</button>;})}</div>}</div>
    {busy&&<button className="st-btn sm" onClick={()=>flight.current?.abort()}>取消修正</button>}{message&&<span className="st-hint" role="status">{message}</span>}
  </div>;
}
