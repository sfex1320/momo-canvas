import {useEffect,useState} from 'react';
import type {AgentRuntimeRun,AgentRuntimeTask,AgentCanvasTextUpdatePreview} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useAgentRuns} from '../../core/agentRuntime/store';
import {agentCommittedStaticTexts,hasPendingAgentStaticText} from '../../core/agentRuntime/staticTextAdoption';
import {inspectAgentStaticText,recoverAgentStaticText} from '../../core/agentRuntime/runtime';
import {previewAgentCanvasTextUpdate,applyAgentCanvasTextUpdate} from '../../core/agentRuntime/canvasBridge';
import {semanticSignature} from '../../core/canvasTask/plan';
import {createAgentPreviewGate} from '../../core/agentRuntime/previewGate';

export function AgentStaticTextControls({run,task,busy,act}:{run:AgentRuntimeRun;task:AgentRuntimeTask;busy:boolean;act:(fn:()=>Promise<unknown>)=>void}){
 const active=useBoard(s=>s.activeId),nodes=useBoard(s=>s.nodes),[open,setOpen]=useState(false),[draft,setDraft]=useState(''),[reason,setReason]=useState(''),[preview,setPreview]=useState<AgentCanvasTextUpdatePreview>(),[notice,setNotice]=useState('');
 const [gate]=useState(()=>createAgentPreviewGate<AgentCanvasTextUpdatePreview>()),clear=()=>{gate.invalidate();setPreview(undefined)};
 useEffect(()=>{clear();setNotice('');return()=>gate.invalidate()},[gate,run.id,run.revision,run.staticTextAdoption?.phase,task.id,active,draft,reason,open]);
 useEffect(()=>{const off=[useBoard.subscribe(clear),useAgentRuns.subscribe(clear)];return()=>{gate.invalidate();off.forEach(f=>f())}},[gate]);
 if(!run.applied||!['prompt','note'].includes(task.kind)||task.textContract)return null;
 const pending=hasPendingAgentStaticText(run),own=run.staticTextAdoption?.taskId===task.id,latest=agentCommittedStaticTexts(run.staticTextAdoption).find(i=>i.taskId===task.id),disabled=busy||active!==run.boardId||['running','planning','canceled'].includes(run.status),current=String(nodes.find(n=>n.id===task.nodeId)?.data.text??'');
 const read=async(restore=false)=>{clear();setNotice('');const ticket=gate.begin(),timer=setTimeout(()=>{if(ticket.current()){setNotice('读取文字预览超时，请重试');ticket.cancel()}},30000);try{const b=useBoard.getState(),n=b.nodes.find(n=>n.id===task.nodeId);if(!n)throw Error('原静态节点已不存在');const p=await previewAgentCanvasTextUpdate({runId:run.id,boardId:run.boardId,nodeId:task.nodeId,baseRevision:run.revision,baseNodeSignature:semanticSignature(n,b.edges),text:restore?latest!.beforeText:draft,reason:restore?'明确恢复上一静态文字版本':reason,...(restore?{reversesId:latest!.id}:{})},ticket.signal);if(ticket.publish(p))setPreview(p);}catch(e){if(ticket.current())setNotice(String(e).replace(/^Error:\s*/,''));}finally{clearTimeout(timer);}};
 return <div className="agent-input-controls"><button className="btn sm" onClick={()=>{clear();if(!open)setDraft(current);setOpen(!open)}}>手工定稿</button>{open?<div>
 <small>采用原提示词或便签文字，保留旧稿，只让下游待更新；不生成、不进行模型语义审核。</small>
 <textarea className="input sm" value={draft} maxLength={12000} disabled={disabled||pending} onChange={e=>{clear();setDraft(e.target.value)}} aria-label="静态文字新稿"/>
 <button className="btn sm" disabled={disabled||pending} onClick={()=>{clear();setDraft(current)}}>读取节点当前草稿</button>
 <input className="input sm" placeholder="定稿原因" value={reason} maxLength={1200} disabled={disabled||pending} onChange={e=>{clear();setReason(e.target.value)}}/>
 <button className="btn sm" disabled={disabled||pending||!draft.trim()||!reason.trim()} onClick={()=>act(()=>read())}>预览定稿影响</button>
 {latest?<button className="btn sm" disabled={disabled||pending} onClick={()=>act(()=>read(true))}>预览恢复上一文字</button>:null}
 {preview?<div><p>{preview.record.affected.length}项下游待更新，源任务保持已确认；新增模型调用0。</p>{preview.record.affected.map(id=><small key={id}>{run.tasks.find(t=>t.id===id)?.goal||id}；</small>)}<details><summary>原文与新稿</summary><pre>{preview.record.beforeText}</pre><pre>{preview.record.afterText}</pre></details><button className="btn sm" disabled={disabled||pending} onClick={()=>{const selected=gate.take(preview);setPreview(undefined);if(selected)act(()=>applyAgentCanvasTextUpdate(selected))}}>采用定稿（不生成）</button></div>:null}
 {own&&run.staticTextAdoption?<div><small>原定稿事务：{run.staticTextAdoption.phase}</small><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{const s=await inspectAgentStaticText(run.id);setNotice(`${s.position}${s.reason?'：'+s.reason:''}`)})}>核对原定稿</button>{pending?<><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverAgentStaticText(run.id,'finish'))}>继续原定稿</button><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverAgentStaticText(run.id,'abandon'))}>放弃未采用定稿</button></>:null}</div>:null}
 {notice?<p role="status">{notice.slice(0,600)}</p>:null}</div>:null}</div>;
}
