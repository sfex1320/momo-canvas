import "./early-workflow.css";
import {IcLeaf,IcInfo,IcClose,IcLayers,IcMusic,IcSparkles,IcFlow,IcScissors} from "../../../ui/icons";
import {PopSelect} from "../../../ui/PopSelect";
import {jobCenter} from '../../../core/studio/jobCenter';
import {useBackgroundSession} from '../../../core/backgroundSession';
import {charactersInSegment} from "../../../core/studio/objectIndex";
import {lazy,Suspense,useState,useEffect} from "react";
const H3FirstStepPanel=lazy(()=>import('./H3FirstStepPanel').then(m=>({default:m.H3FirstStepPanel})));
import {useAssets} from '../../../core/stores/assetStore';
import {useBoardContentNodes} from '../../../core/stores/boardSelectors';
import {useBoard} from '../../../core/stores/boardStore';
import {useAgentRuns} from '../../../core/agentRuntime/store';
import {agentFingerprint} from '../../../core/agentRuntime/models';
import {shotBibleKinds,assertShotBibleSupported,resolveShotBiblePins} from '../../../core/agentRuntime/shotBiblePins';
import {previewDirectorShotBiblePins,adoptDirectorShotBiblePins,shotBiblePinAdoptionIssue} from '../../../core/agentRuntime/directorBridge';
import {useDirector} from "../../../core/stores/directorStore";
import {useDirectorCtx} from "../../../core/directorContext";
import {authoringProblems, authoredText, parseAuthorTime, parseTimedActions, shouldRelay, timeChip} from "../../../core/studio/authoring";
import {uid} from "../../../core/utils";
import {toast} from "../../../core/stores/uiStore";
import {H3AuthoringPanel} from "../h3/H3AuthoringPanel";
import {IcPlus, IcTrash, IcArrowR} from "../../../ui/icons";
import type {DirectorProject, DirectorSegment, DirectorShot, DirectorBibleChoice,AgentBibleSelection} from "../../../core/types";

const kindNames={character:'角色',scene:'场景',prop:'道具',style:'风格'};
function ShotBiblePinControls({project,segment,shot}:{project:DirectorProject;segment:DirectorSegment;shot:DirectorShot}){
  const {useState,useRef}=useBackgroundSession(`director-pins:${project.id}:${segment.id}:${shot.id}`);
  const runs=useAgentRuns(s=>s.runs),nodes=useBoardContentNodes(useBoard),assets=useAssets(s=>s.items);
  const [choices,setChoices]=useState<DirectorBibleChoice[]>([]),[preview,setPreview]=useState<Awaited<ReturnType<typeof previewDirectorShotBiblePins>>>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const flight=useRef<AbortController|null>(null);

  useEffect(()=>setPreview(undefined),[project,segment,runs,nodes,assets]);
  useEffect(()=>useBoard.subscribe((state,previous)=>{if(state.nodes!==previous.nodes)setPreview(undefined)}),[setPreview]);
  let reason='',state='未绑定';try{assertShotBibleSupported(project,segment);if(shot.biblePins){resolveShotBiblePins(project,segment,{runs,nodes,assets,fingerprint:agentFingerprint});state=shotBiblePinAdoptionIssue(project.id)?'来源待核对':'已绑定此版本；当前约束待审';}}catch(e){reason=String(e);state=shot.biblePins?'来源待核对':'未绑定';}
  const change=(kind:AgentBibleSelection['kind'],patch:Partial<DirectorBibleChoice>)=>{setPreview(undefined);setChoices(old=>{const current=old.find(c=>c.kind===kind)??{kind,mode:'versions' as const,versions:[]};return [...old.filter(c=>c.kind!==kind),{...current,...patch}];});};
  const act=async(apply:boolean)=>{flight.current?.abort();const controller=new AbortController();flight.current=controller;setBusy(true);setMessage('');const job=jobCenter.begin({projectId:project.id,segmentId:segment.id,kind:'analyze',label:'本镜资料版本',cancellable:true,cancelRun:()=>controller.abort()});try{if(apply){if(!preview)throw Error('请先查看本镜影响');await adoptDirectorShotBiblePins(preview,controller.signal);setPreview(undefined);setMessage('已保存本镜绑定；旧Take与媒体保留，当前约束待审。');}else setPreview(await previewDirectorShotBiblePins(project.id,segment.id,shot.id,choices,controller.signal));job.done();}catch(e){if(controller.signal.aborted)job.cancel();else job.fail(String(e));setMessage(String(e));}finally{setBusy(false);}};
  return <details><summary>本镜资料版本 · {state}</summary><p className="st-hint">镜头 {shot.id}。单镜自动编译首批需明确硬切；每类均须明确选择版本或不使用。绑定不生成，不改变全局采用。</p>{shotBiblePinAdoptionIssue(project.id)&&<p className="sw-notice">{shotBiblePinAdoptionIssue(project.id)}</p>}{reason&&<p className="sw-notice">{reason}</p>}
    {shotBibleKinds.map(kind=>{const choice=choices.find(c=>c.kind===kind),entities=kind==='character'?project.characters:kind==='style'?(project.agentStyleBible?[{id:`${project.agentStyleBible.runId}_style_${project.agentStyleBible.taskId}`,name:'项目风格',agentBible:project.agentStyleBible}]:[]):(project.assetDefinitions??[]).filter(d=>d.kind===kind);return <div key={kind}><label>{kindNames[kind]}<PopSelect size="sm" triggerIcon value={choice?.mode??''} disabled={busy} onChange={value =>change(kind,{mode:value as DirectorBibleChoice['mode'],versions:[]})} aria-label={kindNames[kind] + "资料选择"} options={[{value: "", label: "未指定（请选择）", icon: <IcInfo/>}, {value: "none", label: "明确不使用此类资料", icon: <IcClose/>}, {value: "versions", label: "明确选择实体与版本", icon: <IcLayers/>}]}/></label>{choice?.mode==='versions'&&entities.map(entity=>{const value=choice.versions.find(v=>v.entityId===entity.id);return <div className="sw-row" key={entity.id}><label><input type="checkbox" checked={!!value} disabled={busy} onChange={e=>change(kind,{versions:e.target.checked?[...choice.versions,{entityId:entity.id,versionId:''}]:choice.versions.filter(v=>v.entityId!==entity.id)})}/>{entity.name}</label>{value&&<PopSelect size="sm" triggerIcon value={value.versionId} disabled={busy} onChange={value =>change(kind,{versions:choice.versions.map(v=>v.entityId===entity.id?{...v,versionId:value}:v)})} aria-label={entity.name + "资料版本"} options={[{value: "", label: "明确选择版本", icon: <IcInfo/>}, ...(entity.agentBible?.versions.map(v=>({value: v.id, label: (v.id) + " · " + (v.name), icon: <IcLayers/>})) ?? [])]}/>}</div>;})}</div>;})}
    <button className="st-btn" disabled={busy||!!reason} onClick={()=>void act(false)}>查看本镜绑定影响</button>{preview&&<div><p className="st-hint">仅本镜资料变更；预算变化 0；保留 {preview.oldTakeIds.length} 个旧Take。</p><pre>{preview.text||'本镜明确不使用四类资料'}</pre><pre>{preview.pins.receipts.map(r=>`${r.selection.kind} ${r.selection.versionId}\n来源 ${r.version.source.runId}/${r.version.source.attemptId}；审核 ${r.reviewId}`).join('\n')}</pre><p>{preview.slots.map((s,i)=>`${i+1}. ${s.semantic==='firstFrame'?'首帧':'参考图'} · ${s.label}：${s.assetIds.join('、')}`).join('；')||'无版本参考图片'}</p><button className="st-btn primary" disabled={busy||!!reason} onClick={()=>void act(true)}>明确绑定本镜（不生成）</button></div>}{message&&<p className="sw-notice">{message}</p>}
  </details>;
}

function TimeLabel({value,onChange,label}:{value:number;onChange:(v:number)=>void;label:string}) {
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState("");
  return editing ? <input className="st-input sw-time-input" aria-label={label} autoFocus value={draft} onChange={e=>setDraft(e.target.value)} onBlur={()=>{const n=parseAuthorTime(draft);if(n!==null)onChange(n);else toast("请输入秒、毫秒或 00:00.000 时间", "err");setEditing(false);}} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();if(e.key==="Escape")setEditing(false);}}/> : <button className="sw-time" title={label} onClick={()=>{setDraft(timeChip(value));setEditing(true);}}>{timeChip(value)}</button>;
}
export function SegmentWriter({project}:{project:DirectorProject}) {
  const selected=useDirectorCtx(s=>s.segId),setSelected=useDirectorCtx(s=>s.setSeg);
  const segments=project.scenes.flatMap(s=>s.segments),seg=segments.find(s=>s.id===selected)??segments[0];
  const chosenIds=seg?.characterIds??(seg?charactersInSegment(project,seg).map(c=>c.id):[]);
  const patch=(p:Partial<DirectorSegment>)=>useDirector.getState().patchSegment(project.id,seg.id,p);
  const [raw,setRaw]=useState("");
  const go=(station:"scripts"|"characters"|"h3"|"post")=>useDirector.getState().updateProject(project.id,{studioUi:{...project.studioUi,station}});
  const add=()=>{
    const current=useDirector.getState().getById(project.id)!;
    const scene=current.scenes.find(s=>s.id===seg?.sceneId)??current.scenes[0]??{id:uid(8),location:"场景 1",segments:[]};
    const next:DirectorSegment={id:uid(8),sceneId:scene.id,summary:`片段 ${segments.length+1}`,durationSec:8,dialogue:[],shots:[],characterIds:[],definitionIds:[],musicIntent:"none",relayMode:"auto"};
    const scenes=current.scenes.some(s=>s.id===scene.id)?current.scenes.map(s=>s.id===scene.id?{...s,segments:[...s.segments,next]}:s):[{...scene,segments:[next]}];
    useDirector.getState().updateProject(project.id,{scenes});setSelected(next.id);
  };
  const shotPatch=(id:string,p:Partial<DirectorShot>)=>patch({shots:seg.shots.map(s=>s.id===id?{...s,...p}:s)});
  return <div className="sw-layout">
    <aside className="sw-list"><div className="sw-list-head"><b>分段剧本</b><button className="st-btn" onClick={add} aria-label="新增片段"><IcPlus size={14}/></button></div><button className="st-btn" onClick={()=>go("scripts")}>剧本库</button>{segments.map((s,i)=><button key={s.id} className={`sw-segment ${seg?.id===s.id?"on":""}`} onClick={()=>setSelected(s.id)}><small>{String(i+1).padStart(2,"0")} · {timeChip(s.durationSec)}</small><b>{s.summary}</b><span>{s.approvedTakeId?"已采用":"待制作"}</span></button>)}</aside>
    {!seg ? <main className="sw-page">
      <section className="st-empty sc-start">
        <h2>编写第一个片段</h2>
        <div className="sc-start-actions">
          <button className="st-btn primary" onClick={add}><IcPlus size={14}/>新增片段</button>
          <button className="st-btn" onClick={()=>go("scripts")}>从剧本库拆分</button>
        </div>
      </section>
      <Suspense fallback={null}><H3FirstStepPanel key={project.id} project={project}/></Suspense>
    </main>:<main className="sw-page" key={seg.id}>
      <Suspense fallback={null}><H3FirstStepPanel key={project.id} project={project}/></Suspense>
      <header className="sw-header"><div><label htmlFor="sw-segment-name">片段名称</label><input id="sw-segment-name" className="st-input" aria-label="片段名称" value={seg.summary} onChange={e=>patch({summary:e.target.value})}/></div><button className="st-btn primary" onClick={()=>{setSelected(seg.id);go("h3");}}>生成与选片 <IcArrowR size={14}/></button></header>
      {(seg.promptOverride||seg.promptFinalOverride)&&<div className="sw-notice">本段已有执行稿。下方修改会保留旧执行稿，完成后请用“准备执行稿”生成待审版本再采用。</div>}
      <section><div className="sw-section-title"><h3>出场素材</h3><button className="st-btn" onClick={()=>go("characters")}>定义素材</button></div><div className="sw-chips">{project.characters.map(c=><label key={c.id}><input type="checkbox" checked={chosenIds.includes(c.id)} onChange={e=>patch({characterIds:e.target.checked?[...chosenIds,c.id]:chosenIds.filter(id=>id!==c.id)})}/>{c.name}</label>)}</div><div className="sw-chips">{(project.assetDefinitions??[]).map(d=><label key={d.id}><input type="checkbox" checked={seg.definitionIds?.includes(d.id)??false} onChange={e=>patch({definitionIds:e.target.checked?[...(seg.definitionIds??[]),d.id]:(seg.definitionIds??[]).filter(id=>id!==d.id)})}/><small>{d.kind==="scene"?"场景":"道具"}</small>{d.name}</label>)}</div>{!project.characters.length&&!project.assetDefinitions?.length&&<p className="st-hint">尚未添加人物、场景或道具。</p>}</section>
      <section><div className="sw-section-title"><h3>动作时间轴</h3><span>片段时长 <TimeLabel label="片段时长" value={seg.durationSec} onChange={durationSec=>{if(durationSec<=0)return;patch({durationSec,videoSpec:{...seg.videoSpec,user:{...seg.videoSpec?.user,durationSec}}});}}/></span></div>
        <div className="sw-actions">{seg.shots.map((shot,i)=><div className="sw-action" key={shot.id}><div className="sw-range"><span>{String(i+1).padStart(2,"0")}</span><TimeLabel label={`第 ${i+1} 行开始`} value={shot.startSec} onChange={startSec=>shotPatch(shot.id,{startSec})}/><span>—</span><TimeLabel label={`第 ${i+1} 行结束`} value={shot.endSec} onChange={endSec=>shotPatch(shot.id,{endSec})}/><button className="icon-btn" aria-label={`删除第 ${i+1} 行`} onClick={()=>patch({shots:seg.shots.filter(s=>s.id!==shot.id)})}><IcTrash size={13}/></button></div><textarea className="st-area" rows={2} placeholder="动作、表情、人物之间的交互…" value={shot.action} onChange={e=>shotPatch(shot.id,{action:e.target.value})}/><div className="sw-row"><input className="st-input" placeholder="机位 / 运镜（可选）" value={shot.camera} onChange={e=>shotPatch(shot.id,{camera:e.target.value})}/><input className="st-input" placeholder="本行对白 / 音效（可选）" value={shot.audio} onChange={e=>shotPatch(shot.id,{audio:e.target.value})}/></div><ShotBiblePinControls project={project} segment={seg} shot={shot}/></div>)}</div>
        <button className="st-btn" onClick={()=>{const start=seg.shots[seg.shots.length-1]?.endSec??0;const end=Math.max(start+1,seg.durationSec);patch({durationSec:end,shots:[...seg.shots,{id:uid(8),startSec:start,endSec:end,action:"",audio:"",camera:"",shotSize:""}],videoSpec:{...seg.videoSpec,user:{...seg.videoSpec?.user,durationSec:end}}});}}><IcPlus size={14}/>继续记录</button>
        <details className="sw-import"><summary>从文本识别时间行</summary><textarea className="st-area" rows={4} value={raw} onChange={e=>setRaw(e.target.value)} placeholder={'0.000s-2.500s 人物走入房间\n2.500s-8.000s 停步回头'}/><button className="st-btn" onClick={()=>{const rows=parseTimedActions(raw);if(!rows.length)return toast("未识别到时间范围", "err");const offset=seg.shots[seg.shots.length-1]?.endSec??0;const shots=rows.map(r=>({...r,id:uid(8),startSec:r.startSec+offset,endSec:r.endSec+offset}));const durationSec=Math.max(seg.durationSec,...shots.map(s=>s.endSec));patch({shots:[...seg.shots,...shots],durationSec,videoSpec:{...seg.videoSpec,user:{...seg.videoSpec?.user,durationSec}}});setRaw("");}}>识别并追加</button></details>
        {authoringProblems(seg).map(msg=><p className="sw-notice" key={msg}>{msg}</p>)}
      </section>
      <section><h3>场景与声音</h3><label>对白（每行一句）<textarea className="st-area" rows={2} value={seg.dialogue.join("\n")} onChange={e=>patch({dialogue:e.target.value.split("\n")})}/></label><div className="sw-row"><label>配乐<PopSelect size="sm" triggerIcon value={seg.musicIntent??"none"} onChange={value =>patch({musicIntent:value as DirectorSegment["musicIntent"]})} aria-label={"配乐"} options={[{value: "none", label: "无配乐", icon: <IcClose/>}, {value: "ambient", label: "仅环境声", icon: <IcLeaf/>}, {value: "music", label: "有配乐", icon: <IcMusic/>}]}/></label><label>衔接<PopSelect size="sm" triggerIcon value={seg.relayMode??"auto"} onChange={value =>patch({relayMode:value as DirectorSegment["relayMode"]})} aria-label={"衔接"} options={[{value: "auto", label: "同场景自动接力", icon: <IcSparkles/>}, {value: "continue", label: "承接上一段", icon: <IcFlow/>}, {value: "cut", label: "硬切换场", icon: <IcScissors/>}]}/></label></div><p className="st-hint">{shouldRelay(project,seg)?"将引用上一段的可用画面。":"本段独立生成。"}</p><label>承接状态<input className="st-input" value={seg.continuityIn??""} onChange={e=>patch({continuityIn:e.target.value})} placeholder="上一段结束时人物位置、朝向与动作…"/></label><label>结束状态<input className="st-input" value={seg.continuityOut??""} onChange={e=>patch({continuityOut:e.target.value})} placeholder="留给下一段的动作、视线、声音…"/></label></section>
      <section><button className="st-btn" disabled={!!authoringProblems(seg).length||seg.shots.some(sh=>!!sh.biblePins)} onClick={()=>patch({characterIds:chosenIds,relayMode:seg.relayMode??"auto",musicIntent:seg.musicIntent??"none",h3Authoring:{zh:authoredText(project,{...seg,characterIds:chosenIds}),rules:seg.h3Authoring?.rules??""}})}>准备执行稿</button><H3AuthoringPanel key={seg.id} project={project} seg={seg}/></section>
    </main>}
  </div>;
}
