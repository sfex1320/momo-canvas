import {IcVideo} from "../../ui/icons";
import {PopSelect} from "../../ui/PopSelect";
import {useEffect,useState} from 'react';
import type {AgentRuntimeRun,AgentRuntimeTask,AgentVideoDurationUpdateRecord,AgentVideoDurationValue} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useAgentRuns} from '../../core/agentRuntime/store';
import {resolveModelCard,useSettings} from '../../core/stores/settingsStore';
import {agentVideoDurationValues} from '../../core/agentRuntime/videoDurationPolicy';
import {hasPendingAgentVideoDurationUpdate,isAgentVideoDurationUpdate,isAgentVideoAudioUpdate} from '../../core/agentRuntime/videoDurationUpdate';
import {inspectAgentVideoDurationUpdate,recoverAgentVideoDurationUpdate,inspectAgentVideoAudioUpdate,recoverAgentVideoAudioUpdate} from '../../core/agentRuntime/runtime';
import {previewAgentCanvasVideoDurationUpdate,applyAgentCanvasVideoDurationUpdate} from '../../core/agentRuntime/canvasBridge';
import {createAgentPreviewGate} from '../../core/agentRuntime/previewGate';
const show=(v:AgentVideoDurationValue)=>`${v.duration}秒`;
export function AgentVideoDurationControls({run,task,busy,act}:{run:AgentRuntimeRun;task:AgentRuntimeTask;busy:boolean;act:(fn:()=>Promise<unknown>)=>void}){
 const active=useBoard(s=>s.activeId),settings=useSettings(s=>s.settings),[open,setOpen]=useState(false),[seconds,setSeconds]=useState('10'),[reason,setReason]=useState(''),[preview,setPreview]=useState<AgentVideoDurationUpdateRecord>(),[notice,setNotice]=useState(''),[position,setPosition]=useState('');
 const [gate]=useState(()=>createAgentPreviewGate<AgentVideoDurationUpdateRecord>()),clear=()=>{gate.invalidate();setPreview(undefined)};
 useEffect(()=>{clear();setNotice('');setPosition('');return()=>gate.invalidate()},[gate,run.id,run.revision,run.videoDurationUpdate?.phase,task.id,active,seconds,reason,open]);
 useEffect(()=>{const off=[useBoard.subscribe(clear),useAgentRuns.subscribe(clear),useSettings.subscribe(clear)];return()=>{gate.invalidate();off.forEach(f=>f())}},[gate]);
 if(!run.applied||task.kind!=='videoGen')return null;
 let allowed:string[]=[],capabilityError='';try{const card=resolveModelCard('video',task.data.modelId as string|undefined);allowed=agentVideoDurationValues(card,settings.customProtocols.find(p=>p.id===card.protocol.slice(7)));}catch(e){capabilityError=String(e).replace(/^Error:\s*/u,'');}
 let latest:AgentVideoDurationUpdateRecord|undefined;for(let i=run.videoDurationUpdate;i;i=i.previous)if(isAgentVideoDurationUpdate(i)&&i.taskId===task.id&&i.phase==='committed'){latest=i;break;}
 const audioPending=!!run.videoDurationUpdate&&isAgentVideoAudioUpdate(run.videoDurationUpdate),pendingLabel=audioPending?'生成音频':'时长',inspectPending=audioPending?inspectAgentVideoAudioUpdate:inspectAgentVideoDurationUpdate,recoverPending=audioPending?recoverAgentVideoAudioUpdate:recoverAgentVideoDurationUpdate;
 const pending=hasPendingAgentVideoDurationUpdate(run),own=run.videoDurationUpdate?.taskId===task.id&&!!run.videoDurationUpdate&&(isAgentVideoDurationUpdate(run.videoDurationUpdate)||audioPending),disabled=busy||active!==run.boardId||['planning','running','canceled'].includes(run.status);
 const read=async(restore=false)=>{clear();setNotice('');const ticket=gate.begin(),timer=setTimeout(()=>{if(ticket.current()){setNotice('读取时长预览超时，请重试');ticket.cancel()}},30000);try{const timing=restore?latest!.before:{duration:seconds};const value=await previewAgentCanvasVideoDurationUpdate({runId:run.id,boardId:run.boardId,taskId:task.id,baseRevision:run.revision,timing,reason:restore?'明确恢复上一视频时长':reason,...(restore?{reversesId:latest!.id}:{})},ticket.signal);if(ticket.publish(value))setPreview(value);}catch(e){if(ticket.current())setNotice(String(e).replace(/^Error:\s*/u,''));}finally{clearTimeout(timer);}};
 return <div className="agent-input-controls"><button className="btn sm" onClick={()=>{clear();setOpen(!open)}}>视频时长</button>{open?<div>
 <small>调整本项及普通下游的待更新状态，保留旧视频和尝试。本次不生成。</small>
 {capabilityError?<small className="ar-error">{capabilityError}</small>:<>
 <PopSelect size="sm" triggerIcon aria-label="视频时长秒数" disabled={disabled||pending} value={seconds} onChange={value =>{clear();setSeconds(value)}} options={[...(allowed.map(v=>({value: v, label: (v) + "秒", icon: <IcVideo/>})) ?? [])]}/>
 <input className="input sm" aria-label="时长更新原因" value={reason} maxLength={1200} placeholder="更新原因" disabled={disabled||pending} onChange={e=>{clear();setReason(e.target.value)}}/>
 <button className="btn sm" disabled={disabled||pending||!reason.trim()} onClick={()=>act(()=>read())}>预览时长影响</button>{latest?<button className="btn sm" disabled={disabled||pending} onClick={()=>act(()=>read(true))}>预览恢复上一时长</button>:null}
 </>}
 {preview?<div role="status"><small>{show(preview.before)} → {show(preview.after)}；{preview.affected.length}项待更新。</small><button className="btn sm" disabled={disabled||pending} onClick={()=>{const selected=gate.take(preview);if(!selected)return;setPreview(undefined);act(async()=>{await applyAgentCanvasVideoDurationUpdate(selected);setNotice('已保存视频时长，未生成');})}}>采用时长更新（不生成）</button></div>:null}
 {pending&&own?<><small>原{pendingLabel}更新尚待核对，当前禁止生成。</small><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{setPosition((await inspectPending(run.id)).position)})}>核对原{pendingLabel}更新</button>{position==='before'?<><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{await recoverPending(run.id,'apply-and-finish');setPosition('')})}>明确采用原{pendingLabel}意图（不生成）</button><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{await recoverPending(run.id,'abandon');setPosition('')})}>放弃未应用{pendingLabel}更新</button></>:position==='after'?<button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{await recoverPending(run.id,'finish');setPosition('')})}>完成原{pendingLabel}保存（不生成）</button>:position==='conflict'?<small className="ar-error">原{pendingLabel}或模型已有变化，保留记录等待核对。</small>:null}</>:pending?<small>原视频参数更新尚待核对；画幅在生成栏核对，生成音频请回原对话核对，当前禁止生成。</small>:null}
 {notice?<small role="status">{notice}</small>:null}
 </div>:null}</div>;
}
