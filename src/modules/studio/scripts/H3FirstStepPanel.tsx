import {useEffect,useRef,useState} from 'react';
import type {DirectorProject} from '../../../core/types';
import {useDirector} from '../../../core/stores/directorStore';
import {useDirectorCtx} from '../../../core/directorContext';
import {useUi} from '../../../core/stores/uiStore';
import {errMsg} from '../../../core/utils';
import {planH3Story,applyH3StoryPlan,runH3FirstStep} from '../../../core/studio/h3FirstStep';
import {SkillBindingCard} from '../shared/SkillBindingCard';
import {RecipeSelect} from '../../director/RecipeSelect';
import {IcCheck,IcClose,IcWarn,IcChevronD,IcLock,IcStop} from '../../../ui/icons';
import {InfoTip} from '../../../ui/InfoTip';
import {NumberInput} from '../../../ui/NumberInput';

export function H3FirstStepPanel({project,story}:{project:DirectorProject;story?:string}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [plan,setPlan]=useState<Awaited<ReturnType<typeof planH3Story>>>();
  const [selected,setSelected]=useState<string[]>([]);
  const [report,setReport]=useState<Awaited<ReturnType<typeof runH3FirstStep>>>();
  const [viewStep,setViewStep]=useState(0),[reachedStep,setReachedStep]=useState(0),[kitOpen,setKitOpen]=useState(false);
  const [stepNotes,setStepNotes]=useState<Record<number,string>>({});
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[project.id]);
  const segments=project.scenes.flatMap(s=>s.segments);
  const act=async(kind:'plan'|'write')=>{
    controller.current?.abort();const flight=new AbortController();controller.current=flight;setBusy(true);setReport(undefined);
    let activeStep=kind==='plan'?0:1;
    try{
      if(kind==='plan'){
        setViewStep(0);setReachedStep(0);setMessage('正在按剧情规划分段…');setStepNotes({0:'正在按剧情规划分段…'});
        const result=await planH3Story(project.id,story?.trim()||project.script,flight.signal);
        if(!flight.signal.aborted){setPlan(result);setMessage('规划已完成，请审阅标题与时长。');setStepNotes({0:'规划已完成，请审阅标题与时长。'});}
      }else{
        setViewStep(1);setReachedStep(1);setStepNotes(old=>({0:old[0]??'分段规划已采用'}));
        const result=await runH3FirstStep(project.id,{segmentIds:selected.length?selected:undefined,signal:flight.signal,onProgress:p=>{const step=p.stage==='validate'?2:p.stage==='correct'?3:1;activeStep=step;setViewStep(step);setReachedStep(step);const text=`${({write:'写英文执行稿',review:'写中文审阅稿',validate:'校验',correct:'按具体错误纠正一次'} as const)[p.stage]} · ${p.done}/${p.total}`;setMessage(text);setStepNotes(old=>({...old,[step]:text}));}});
        setReport(result);if(!result.cancelled){setViewStep(3);setReachedStep(3);}const text=result.cancelled?'已取消，已完成片段保留。':`完成 ${result.ok} 段，待处理 ${result.failed} 段，跳过 ${result.skipped} 段。`;setMessage(text);setStepNotes(old=>({...old,[result.cancelled?activeStep:3]:text}));
      }
    }catch(e){const text=flight.signal.aborted?'已取消，已完成片段保留。':errMsg(e);setMessage(text);setStepNotes(old=>({...old,[activeStep]:text}));}
    finally{setBusy(false);}
  };
  const currentStep=Math.max(reachedStep,segments.length?1:0);
  const steps=['分段规划','中英双稿','单段校验','修正与完成'];
  const complete=!!report&&!report.cancelled&&!report.failed;
  return <section className="h3-first-step">
    <button className="st-group-h h3-fold h3-first-title" aria-expanded={open} onClick={()=>setOpen(!open)}><IcChevronD size={12} className={open?'':'h3-chevron-closed'}/>从故事生成分段 · 第一步</button>
    {open&&<div className="h3-first-body">
      <nav className="h3-stepper" aria-label="第一步流程进度">{steps.map((label,index)=>{
        const done=index<currentStep||complete;
        return <button type="button" key={label} className={`h3-step${viewStep===index?' active':''}${done?' done':''}`} disabled={index>currentStep} aria-current={viewStep===index?'step':undefined} onClick={()=>setViewStep(index)}><span className="h3-step-mark">{report?.failed&&index===3?<IcClose size={13} className="h3-status error"/>:report?.failed&&index===2?<IcWarn size={13} className="h3-status warning"/>:done?<IcCheck size={13}/>:index+1}</span><span>{label}</span></button>;
      })}</nav>
      <div className="h3-fold-row"><div className={`st-group h3-kit${kitOpen?' open':''}`}><button className="st-group-h h3-fold" aria-expanded={kitOpen} onClick={()=>setKitOpen(!kitOpen)}><IcChevronD size={12} className="chev"/>本项目的 H3 拍片套件</button>{kitOpen&&<div className="st-group-b"><SkillBindingCard project={project}/></div>}</div><InfoTip>按分段、写作、提示词与校验四个环节绑定 Skill。</InfoTip></div>
      <div className="st-field h3-recipe"><label>目标配方 <InfoTip>只读取提示词模式与参考入口，不提交视频；片段配方优先。</InfoTip></label><RecipeSelect project={project} target="project"/></div>
      <div className="h3-step-content" aria-label={steps[viewStep]}>
        <div className="h3-step-heading"><b>{steps[viewStep]}</b><InfoTip>{viewStep===0?'规划后暂停，确认标题和时长再采用。':viewStep===1?'勾选后只处理所选段；不勾选则处理全部未锁定段。':viewStep===2?'按本项目启用规则校验，错误可在检查器定位。':'不合格仅自动纠正一次；结构锁和执行稿锁保护的段跳过。'}</InfoTip></div>
        {viewStep===0&&!segments.length&&!plan&&<button className="st-btn primary" disabled={busy||!(story?.trim()||project.script?.trim())} onClick={()=>void act('plan')}>分段规划</button>}
        {viewStep===0&&plan&&<div className="h3-plan"><span className="st-hint">规划预览 · {plan.scenes.reduce((n,s)=>n+s.segments.length,0)} 段</span><div className="h3-plan-list">{plan.scenes.map((scene,si)=><div key={scene.id}>{scene.segments.map((s,gi)=><div className="h3-plan-row" key={s.id}><input className="st-input" aria-label="规划片段标题" value={s.summary} onChange={e=>setPlan(p=>p?{...p,scenes:p.scenes.map((x,i)=>i===si?{...x,segments:x.segments.map((g,j)=>j===gi?{...g,summary:e.target.value}:g)}:x)}:p)}/><NumberInput className="st-input h3-plan-duration" min={5} max={14} step={1} aria-label="规划片段时长" value={s.durationSec} onChange={e=>{const v=Number(e.target.value);setPlan(p=>p?{...p,scenes:p.scenes.map((x,i)=>i===si?{...x,segments:x.segments.map((g,j)=>j===gi?{...g,durationSec:v}:g)}:x)}:p);}}/><span className="st-hint">秒</span></div>)}</div>)}</div><div className="h3-inline-actions"><button className="st-btn primary" disabled={busy} onClick={()=>{try{applyH3StoryPlan(project.id,plan);setPlan(undefined);useDirector.getState().updateProject(project.id,{script:story?.trim()||project.script});setViewStep(1);setReachedStep(1);setMessage('已采用规划，可调整片段后写双稿。');setStepNotes({0:'分段规划已采用'});}catch(e){useUi.getState().toast(errMsg(e),'err');}}}>采用分段，暂停审阅</button><button className="st-btn ghost" onClick={()=>setPlan(undefined)}>放弃草案</button></div></div>}
        {segments.length>0&&viewStep<=1&&<>
          <p className="st-hint">共 {segments.length} 段{viewStep===1?' · 勾选后只处理所选段':' · 规划已采用'}</p>
          <div className="h3-segment-list" aria-label="片段清单">{segments.map((s,i)=>{
            const checked=selected.includes(s.id),locked=s.locks?.structure||s.locks?.executionEn||s.promptFinalOverride;
            return <button type="button" role="checkbox" aria-checked={checked} disabled={busy||viewStep===0} key={s.id} className={`skill-ctx h3-segment-row${checked?' on':''}`} onClick={()=>setSelected(checked?selected.filter(id=>id!==s.id):[...selected,s.id])}><span className="skill-ctx-box">{checked&&<IcCheck size={10}/>}</span><span className="h3-segment-title">{i+1}. {s.summary}</span><span className="st-hint">{s.durationSec} 秒</span>{locked&&<span className="h3-lock" title="已锁定"><IcLock size={12}/><span className="st-hint">已锁定</span></span>}</button>;
          })}</div>
          {viewStep===1&&<button className="st-btn primary" disabled={busy} onClick={()=>void act('write')}>写双稿并校验{selected.length?`（${selected.length} 段）`:''}</button>}
        </>}
        {<>
          {(stepNotes[viewStep]||viewStep===currentStep&&message||busy&&viewStep===currentStep)&&<div className="h3-progress" role="status"><span className="st-hint">{viewStep===currentStep?message:stepNotes[viewStep]}</span>{busy&&viewStep===currentStep&&<button className="st-btn sm ghost" onClick={()=>controller.current?.abort()}><IcStop size={12}/>取消当前流程</button>}</div>}
          {report&&viewStep>=2&&<div className="h3-report-list">{report.segments.map(s=>{
            const failed=!!s.error||s.issues.some(i=>i.severity==='error'),Icon=failed?IcClose:s.skipped?IcWarn:IcCheck;
            return <div key={s.segmentId} className="h3-issue-row"><Icon size={14} className={`h3-status ${failed?'error':s.skipped?'warning':'ok'}`}/><div className="h3-issue-copy"><b>{segments.find(x=>x.id===s.segmentId)?.summary??'片段'} · {failed?'待处理':s.skipped?'已跳过':'已通过'}</b>{(s.error||s.issues.length>0||s.corrected)&&<p className="st-hint">{s.error||s.issues.map(i=>i.message).join('；')}{s.corrected&&' · 已纠正一次'}</p>}</div><button className="st-btn sm ghost" onClick={()=>{useDirectorCtx.getState().setSeg(s.segmentId);useDirector.getState().updateProject(project.id,{studioUi:{...project.studioUi,station:'h3',inspectorOpen:{...project.studioUi?.inspectorOpen,prompt:true}}});}}>定位</button></div>;
          })}</div>}
          {report&&!busy&&viewStep===3&&segments.length>0&&<button className="st-btn sm" onClick={()=>setViewStep(1)}>返回双稿步骤</button>}
        </>}
      </div>
    </div>}
  </section>;
}
