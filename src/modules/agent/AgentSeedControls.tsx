import {useEffect,useState} from 'react';
import type {AgentRuntimeRun,AgentRuntimeTask,AgentSeedUpdateRecord,AgentSeedValue} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';import {useAgentRuns} from '../../core/agentRuntime/store';
import {hasPendingAgentSeedUpdate} from '../../core/agentRuntime/seedUpdate';
import {inspectAgentSeedUpdate,recoverAgentSeedUpdate} from '../../core/agentRuntime/runtime';
import {previewAgentCanvasSeedUpdate,applyAgentCanvasSeedUpdate} from '../../core/agentRuntime/canvasBridge';
import {createAgentPreviewGate} from '../../core/agentRuntime/previewGate';
const show=(s:AgentSeedValue)=>s.present?String(s.value):'未设置';
export function AgentSeedControls({run,task,busy,act}:{run:AgentRuntimeRun;task:AgentRuntimeTask;busy:boolean;act:(fn:()=>Promise<unknown>)=>void}){
 const active=useBoard(s=>s.activeId),nodes=useBoard(s=>s.nodes),[open,setOpen]=useState(false),[draft,setDraft]=useState(''),[reason,setReason]=useState(''),[preview,setPreview]=useState<AgentSeedUpdateRecord>(),[notice,setNotice]=useState(''),[position,setPosition]=useState('');
 const [gate]=useState(()=>createAgentPreviewGate<AgentSeedUpdateRecord>()),clear=()=>{gate.invalidate();setPreview(undefined)};
 useEffect(()=>{clear();setNotice('');setPosition('');return()=>gate.invalidate()},[gate,run.id,run.revision,run.seedUpdate?.phase,task.id,active,draft,reason,open]);
 useEffect(()=>{const off=[useBoard.subscribe(clear),useAgentRuns.subscribe(clear)];return()=>{gate.invalidate();off.forEach(f=>f())}},[gate]);
 if(!run.applied||task.kind!=='imageGen')return null;let latest:AgentSeedUpdateRecord|undefined;for(let i=run.seedUpdate;i;i=i.previous)if(i.taskId===task.id&&i.phase==='committed'){latest=i;break;}
 const own=run.seedUpdate?.taskId===task.id,pending=hasPendingAgentSeedUpdate(run),disabled=busy||active!==run.boardId||['planning','running','canceled'].includes(run.status),current=nodes.find(n=>n.id===task.nodeId)?.data.seed;
 const read=async(restore=false)=>{clear();setNotice('');const ticket=gate.begin(),timer=setTimeout(()=>{if(ticket.current()){setNotice('读取种子预览超时，请重试');ticket.cancel()}},30000);try{if(!restore&&draft.trim()&&!/^\d+$/u.test(draft.trim()))throw Error('请填写非负整数，留空表示未设置');const seed=restore?latest!.before:draft.trim()?{present:true as const,value:Number(draft.trim())}:{present:false as const};const value=await previewAgentCanvasSeedUpdate({runId:run.id,boardId:run.boardId,taskId:task.id,baseRevision:run.revision,seed,reason:restore?'明确恢复上一种子值':reason,...(restore?{reversesId:latest!.id}:{})},ticket.signal);if(ticket.publish(value))setPreview(value);}catch(e){if(ticket.current())setNotice(String(e).replace(/^Error:\s*/u,''));}finally{clearTimeout(timer);}};
 return <div className="agent-input-controls"><button className="btn sm" onClick={()=>{clear();if(!open)setDraft(current===undefined?'':String(current));setOpen(!open)}}>种子参数</button>{open?<div>
 <small>预览后明确采用，仅修改原生绘画种子，本项及下游待更新，保留旧资产与尝试。本次不生成；模型是否支持固定种子取决于原接口。</small>
 <input className="input sm" inputMode="numeric" aria-label="原生绘画新种子" value={draft} placeholder="留空表示未设置，0 是有效种子" disabled={disabled||pending} onChange={e=>{clear();setDraft(e.target.value)}}/>
 <input className="input sm" aria-label="种子更新原因" value={reason} maxLength={1200} placeholder="更新原因" disabled={disabled||pending} onChange={e=>{clear();setReason(e.target.value)}}/>
 <button className="btn sm" disabled={disabled||pending||!reason.trim()} onClick={()=>act(()=>read())}>预览种子影响</button>{latest?<button className="btn sm" disabled={disabled||pending} onClick={()=>act(()=>read(true))}>预览恢复上一种子</button>:null}
 {preview?<div role="status"><small>{show(preview.before)} → {show(preview.after)}；{preview.affected.length} 项待更新，新增模型调用 0。</small><button className="btn sm" disabled={disabled||pending} onClick={()=>{const selected=gate.take(preview);setPreview(undefined);if(selected)act(()=>applyAgentCanvasSeedUpdate(selected))}}>采用种子更新（不生成）</button></div>:null}
 {own&&run.seedUpdate?<div><small>原种子事务：{run.seedUpdate.phase}</small><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{const s=await inspectAgentSeedUpdate(run.id);setPosition(s.position);setNotice(`${s.position}${s.reason?'：'+s.reason:''}`)})}>核对原种子更新</button>{pending&&position==='before'?<><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverAgentSeedUpdate(run.id,'apply-and-finish'))}>明确采用原种子意图（不生成）</button><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverAgentSeedUpdate(run.id,'abandon'))}>放弃未应用种子</button></>:pending&&position==='after'?<button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverAgentSeedUpdate(run.id,'finish'))}>完成种子保存（不生成）</button>:null}</div>:null}
 {notice?<p role="status">{notice.slice(0,600)}</p>:null}</div>:null}</div>;
}
