import {IcResize,IcSparkles,IcAspect,IcImage,IcUpscale,IcMax} from "../../ui/icons";
import {PopSelect} from "../../ui/PopSelect";
import {useEffect,useState} from 'react';
import type {AgentRuntimeRun,AgentRuntimeTask,AgentImageSizeUpdateRecord,AgentImageSizeValue} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';import {useAgentRuns} from '../../core/agentRuntime/store';import {useSettings} from '../../core/stores/settingsStore';
import {GPT_RATIOS,GPT_TIERS} from '../../core/modelMeta';
import {agentImageSizeChoice} from '../../core/agentRuntime/imageSizePolicy';
import {hasPendingAgentImageSizeUpdate} from '../../core/agentRuntime/imageSizeUpdate';
import {inspectAgentImageSizeUpdate,recoverAgentImageSizeUpdate} from '../../core/agentRuntime/runtime';
import {previewAgentCanvasImageSizeUpdate,applyAgentCanvasImageSizeUpdate} from '../../core/agentRuntime/canvasBridge';
import {createAgentPreviewGate} from '../../core/agentRuntime/previewGate';
const show=(s:AgentImageSizeValue)=>s.width&&s.height?`${s.width} × ${s.height} · ${s.resolution??'原档位'}`:s.aspect==='auto'?'跟随首图/模型默认':s.size??'原缺省';
export function AgentImageSizeControls({run,task,busy,act}:{run:AgentRuntimeRun;task:AgentRuntimeTask;busy:boolean;act:(fn:()=>Promise<unknown>)=>void}){
 const active=useBoard(s=>s.activeId),[open,setOpen]=useState(false),[mode,setMode]=useState('preset'),[ratio,setRatio]=useState('16:9'),[tier,setTier]=useState('1K'),[reason,setReason]=useState(''),[preview,setPreview]=useState<Extract<AgentImageSizeUpdateRecord,{parameter?:'size'}>>(),[notice,setNotice]=useState(''),[position,setPosition]=useState('');
 const [gate]=useState(()=>createAgentPreviewGate<AgentImageSizeUpdateRecord>()),clear=()=>{gate.invalidate();setPreview(undefined)};
 useEffect(()=>{clear();setNotice('');setPosition('');return()=>gate.invalidate()},[gate,run.id,run.revision,run.imageSizeUpdate?.phase,task.id,active,mode,ratio,tier,reason,open]);
 useEffect(()=>{const off=[useBoard.subscribe(clear),useAgentRuns.subscribe(clear),useSettings.subscribe(clear)];return()=>{gate.invalidate();off.forEach(f=>f())}},[gate]);
 if(!run.applied||task.kind!=='imageGen')return null;let latest:Extract<AgentImageSizeUpdateRecord,{parameter?:'size'}>|undefined;for(let i=run.imageSizeUpdate;i;i=i.previous)if(i.parameter!=='count'&&i.taskId===task.id&&i.phase==='committed'){latest=i;break;}
 const own=run.imageSizeUpdate?.parameter!=='count'&&run.imageSizeUpdate?.taskId===task.id,pending=hasPendingAgentImageSizeUpdate(run),disabled=busy||active!==run.boardId||['planning','running','canceled'].includes(run.status);
 const read=async(restore=false)=>{clear();setNotice('');const ticket=gate.begin(),timer=setTimeout(()=>{if(ticket.current()){setNotice('读取尺寸预览超时，请重试');ticket.cancel()}},30000);try{const dimensions=restore?latest!.before:agentImageSizeChoice(mode==='auto'?{mode:'auto'}:{mode:'preset',ratio,tier});const value=await previewAgentCanvasImageSizeUpdate({runId:run.id,boardId:run.boardId,taskId:task.id,baseRevision:run.revision,dimensions,reason:restore?'明确恢复上一尺寸参数包':reason,...(restore?{reversesId:latest!.id}:{})},ticket.signal);if(value.parameter==='count')throw Error('数量记录不能作为尺寸预览');if(ticket.publish(value))setPreview(value);}catch(e){if(ticket.current())setNotice(String(e).replace(/^Error:\s*/u,''));}finally{clearTimeout(timer);}};
 return <div className="agent-input-controls"><button className="btn sm" onClick={()=>{clear();setOpen(!open)}}>尺寸参数</button>{open?<div>
 <small>支持 GPT Image / OpenAI 和 Codex 会员图片。比例、档位和宽高整包采用，本项及普通下游待更新，保留旧产物和尝试。会员通道传递目标尺寸，实际像素仍须核对。本次不生成。</small>
 <PopSelect size="sm" triggerIcon aria-label="绘画尺寸模式" disabled={disabled||pending} value={mode} onChange={value =>{clear();setMode(value)}} options={[{value: "preset", label: "明确比例与像素档位", icon: <IcResize/>}, {value: "auto", label: "跟随首图或模型默认", icon: <IcSparkles/>}]}/>
 {mode==='preset'?<><PopSelect size="sm" triggerIcon aria-label="绘画尺寸比例" disabled={disabled||pending} value={ratio} onChange={value =>{clear();setRatio(value)}} options={[...(GPT_RATIOS.map(v=>({value: (v), label: (v), icon: <IcAspect ratio={(v)}/>})) ?? [])]}/><PopSelect size="sm" triggerIcon aria-label="绘画尺寸档位" disabled={disabled||pending} value={tier} onChange={value =>{clear();setTier(value)}} options={[...(GPT_TIERS.map(v=>({value: (v), label: (v), icon: v==='4K'?<IcMax/>:v==='2K'?<IcUpscale/>:<IcImage/>})) ?? [])]}/></>:null}
 <input className="input sm" aria-label="尺寸更新原因" value={reason} maxLength={1200} placeholder="更新原因" disabled={disabled||pending} onChange={e=>{clear();setReason(e.target.value)}}/>
 <button className="btn sm" disabled={disabled||pending||!reason.trim()} onClick={()=>act(()=>read())}>预览尺寸影响</button>{latest?<button className="btn sm" disabled={disabled||pending} onClick={()=>act(()=>read(true))}>预览恢复上一尺寸</button>:null}
 {preview?<div role="status"><small>{show(preview.before)} → {show(preview.after)}；{preview.affected.length}项待更新；新增模型调用0。</small><button className="btn sm" disabled={disabled||pending} onClick={()=>{const selected=gate.take(preview);if(!selected)return;setPreview(undefined);act(async()=>{await applyAgentCanvasImageSizeUpdate(selected);setNotice('已保存尺寸参数包，未生成');})}}>采用尺寸更新（不生成）</button></div>:null}
 {pending&&own?<><small>原尺寸更新尚待核对，当前禁止生成。</small><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{setPosition((await inspectAgentImageSizeUpdate(run.id)).position)})}>核对原尺寸更新</button>{position==='before'?<><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{await recoverAgentImageSizeUpdate(run.id,'apply-and-finish');setPosition('')})}>明确采用原尺寸意图（不生成）</button><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{await recoverAgentImageSizeUpdate(run.id,'abandon');setPosition('')})}>放弃未应用尺寸更新</button></>:position==='after'?<button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{await recoverAgentImageSizeUpdate(run.id,'finish');setPosition('')})}>完成原尺寸保存（不生成）</button>:position==='conflict'?<small className="ar-error">原尺寸或模型已有变化，保留记录等待核对。</small>:null}</>:null}
 {notice?<small role="status">{notice}</small>:null}
 </div>:null}</div>;
}
