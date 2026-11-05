import {useEffect,useRef,useState} from 'react';
import type {AgentRuntimeRun,AgentRuntimeTask} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useBoardContentNodes} from '../../core/stores/boardSelectors';
import {useAssets} from '../../core/stores/assetStore';
import {useAgentRuns} from '../../core/agentRuntime/store';
import {previewAgentSharedOutputReplacement,type AgentSharedOutputPreview} from '../../core/agentRuntime/incrementalPreview';
import {applyAgentSharedOutputReplacement,inspectAgentAssetReplacement,recoverAgentAssetReplacement} from '../../core/agentRuntime/runtime';
import {agentManualOutputConsumerCandidates,agentTransitiveOutputConsumerCandidates,agentCurrentOutputConsumerCandidates} from '../../core/agentRuntime/outputConsumers';
import {agentGroupedOutputConsumerCandidates,agentHasGroupedOutputRoutes} from '../../core/agentRuntime/groupedOutputConsumers';
import {agentFingerprint} from '../../core/agentRuntime/fingerprint';
type Act=(fn:()=>Promise<unknown>)=>void;
/** 显式选择原生产输出的完整消费者；原单run采用入口保持独立。 */
export function AgentSharedOutputControls({run,task,oldId,newId,reason,disabled,pending,act,manual=false}:{run:AgentRuntimeRun;task:AgentRuntimeTask;oldId:string;newId:string;reason:string;disabled:boolean;pending:boolean;act:Act;manual?:boolean}){
 const activeId=useBoard(s=>s.activeId),nodes=useBoardContentNodes(useBoard),edges=useBoard(s=>s.edges),runs=useAgentRuns(s=>s.runs),[currentMode,setCurrentMode]=useState(false),[selected,setSelected]=useState<string[]>([]),[preview,setPreview]=useState<AgentSharedOutputPreview>(),[error,setError]=useState(''),[reading,setReading]=useState(false),request=useRef<AbortController|null>(null);
 const clear=()=>{request.current?.abort();request.current=null;setPreview(undefined);setReading(false);setError('')};
 useEffect(()=>{clear();return()=>request.current?.abort()},[activeId,nodes,edges,runs,oldId,newId,reason,selected,currentMode,manual]);
 useEffect(()=>{clear();setSelected([]);setCurrentMode(false)},[manual]);
 useEffect(()=>useBoard.subscribe((state,previous)=>{if(state.nodes!==previous.nodes||state.edges!==previous.edges)clear()}),[]);
 useEffect(()=>useAssets.subscribe(()=>clear()),[]);
 if(manual&&task.kind==='videoGen'&&run.directorBinding)return null;
 if(manual&&!edges.some(e=>e.source===task.nodeId&&runs.some(r=>r.id!==run.id&&r.applied&&r.boardId===run.boardId&&r.tasks.some(t=>t.nodeId===e.target))))return null;
 let candidates:Array<{run:AgentRuntimeRun;task:AgentRuntimeTask;key:string}|undefined>=[],candidateError='';
 if(manual){try{candidates=agentManualOutputConsumerCandidates(runs,{activeId,nodes,edges},run.id,task.id,agentFingerprint).map(s=>{const owner=runs.find(r=>r.id===s.runId),consumer=owner?.tasks.find(t=>t.id===s.taskId);if(!owner||!consumer)throw Error('人工完成消费者已变化');return{run:owner,task:consumer,key:owner.id+' / '+consumer.id}})}catch(e){candidateError=String(e).replace(/^Error:\s*/,'').slice(0,300)}}else if(currentMode){try{candidates=agentCurrentOutputConsumerCandidates(runs,{activeId,nodes,edges},run.id,task.id,oldId,agentFingerprint).map(s=>{const owner=runs.find(r=>r.id===s.runId),consumer=owner?.tasks.find(t=>t.id===s.taskId);if(!owner||!consumer)throw Error('当前产物消费者已变化');return{run:owner,task:consumer,key:owner.id+' / '+consumer.id}})}catch(e){candidateError=String(e).replace(/^Error:\s*/,'').slice(0,300)}}else if(!nodes.find(n=>n.id===task.nodeId)?.parentId){
  try{candidates=agentTransitiveOutputConsumerCandidates(runs,{activeId,nodes,edges},run.id,task.id,agentFingerprint).map(s=>{const owner=runs.find(r=>r.id===s.runId),consumer=owner?.tasks.find(t=>t.id===s.taskId);if(!owner||!consumer)throw Error('输出消费者已变化，请重新核对原任务');return{run:owner,task:consumer,key:owner.id+' / '+consumer.id};});}
  catch(e){candidateError=String(e).replace(/^Error:\s*/,'').slice(0,300);}
 }else if(agentHasGroupedOutputRoutes(runs,{activeId,nodes,edges},run.id,task.id)){
  try{candidates=agentGroupedOutputConsumerCandidates(runs,{activeId,nodes,edges},run.id,task.id,agentFingerprint).map(s=>{const owner=runs.find(r=>r.id===s.runId),consumer=owner?.tasks.find(t=>t.id===s.taskId);if(!owner||!consumer)throw Error('组输出消费者已变化，请重新核对原任务');return{run:owner,task:consumer,key:owner.id+' / '+consumer.id};});}catch(e){candidateError=String(e).replace(/^Error:\s*/,'').slice(0,300);}
 }else{
  const sourceIds=new Set([task.nodeId]);let parent=nodes.find(n=>n.id===task.nodeId)?.parentId;while(parent&&!sourceIds.has(parent)&&sourceIds.size<=5){sourceIds.add(parent);parent=nodes.find(n=>n.id===parent)?.parentId;}
  const targetIds=new Set(edges.filter(e=>sourceIds.has(e.source)).map(e=>e.target));if(sourceIds.size>1)for(const r of runs.filter(r=>r.applied&&r.boardId===run.boardId))for(const t of r.tasks)if(t.groupInputs?.bindings.some(b=>b.foreignScope?.foreignSources.some(s=>s.runId===run.id)))targetIds.add(t.nodeId);
  candidates=[...targetIds].map(id=>{const owners=runs.filter(r=>r.applied&&r.boardId===run.boardId).flatMap(r=>r.tasks.filter(t=>t.nodeId===id).map(t=>({run:r,task:t,key:r.id+' / '+t.id})));return owners.length===1?owners[0]:undefined;});
 }
 const available=candidates.filter((c):c is NonNullable<typeof c>=>!!c),external=available.some(c=>c.run.id!==run.id);
 if(!external&&!run.assetReplacement?.sharedOutput&&!candidateError)return null;
 const read=async()=>{clear();if(candidateError){setError(candidateError);return;}const c=new AbortController();request.current=c;setReading(true);const timer=setTimeout(()=>c.abort(Error('读取跨任务输出影响超时')),manual&&task.kind==='videoGen'?180000:30000);try{const consumers=available.filter(v=>selected.includes(v.key)).map(v=>({runId:v.run.id,taskId:v.task.id}));if(consumers.length!==selected.length)throw Error('已选消费者变化，请重新选择');const value=await previewAgentSharedOutputReplacement(run.id,{taskId:task.id,oldAssetId:oldId,newAssetId:!manual&&currentMode?oldId:newId,...(manual?{operation:'complete-manual' as const}:currentMode?{operation:'adopt-current' as const}:{}),reason:reason.trim(),consumers},c.signal);if(request.current===c&&!c.signal.aborted)setPreview(value);}catch(e){if(request.current===c)setError(String(c.signal.aborted?c.signal.reason:e).replace(/^Error:\s*/,'').slice(0,300));}finally{clearTimeout(timer);if(request.current===c){request.current=null;setReading(false)}}};
 return <details><summary>{manual?'人工完成并同步原消费者':'跨任务同步此产物的消费者'}</summary>{!manual?<label><input type="checkbox" aria-label="同步当前已完成产物" checked={currentMode} disabled={disabled||pending||reading} onChange={e=>{clear();setSelected([]);setCurrentMode(e.target.checked)}}/>同步当前已完成产物（保留媒体，只明确更新原下游引用）</label>:null}<small>逐项选择全部直接消费者、后续跨任务根、组出口及来源版本关联项，再预览每个任务的下游。只采用已有媒体，旧产物、尝试与预算保留，不生成。</small>{candidateError?<p role="status">{candidateError}</p>:null}{candidates.some(c=>!c)?<p>存在未明确归属的输出连接，请先核对原任务。</p>:null}{available.map(v=><label key={v.key}><input type="checkbox" aria-label={`选择输出消费者 ${v.key}`} checked={selected.includes(v.key)} disabled={disabled||pending||reading} onChange={e=>setSelected(s=>e.target.checked?[...s,v.key]:s.filter(k=>k!==v.key))}/>{v.run.goal} / {v.task.goal}</label>)}
 <button className="btn sm" disabled={disabled||pending||reading||!!candidateError||!oldId||(!currentMode||manual)&&!newId||!reason.trim()||!selected.length} onClick={()=>void read()}>预览跨任务产物影响</button>
 {preview&&!candidateError?<div role="status" aria-label="跨任务产物替换影响"><p>状态：{preview.plan.status}；新增模型调用0</p>{preview.scope.participants.map(p=><p key={p.runId}>{runs.find(r=>r.id===p.runId)?.goal||p.runId}：{p.affectedTaskIds.map(id=>runs.find(r=>r.id===p.runId)?.tasks.find(t=>t.id===id)?.goal||id).join('、')||'保留生产者，不重生成'}</p>)}{preview.plan.conflicts.map((c,i)=><p key={i}>{c.message}</p>)}<button className="btn sm" disabled={disabled||pending||reading||preview.plan.status!=='ready'} onClick={()=>{const value=preview;clear();act(()=>applyAgentSharedOutputReplacement(value));}}>{manual?'明确人工完成并同步所选任务（不生成）':currentMode?'明确同步当前已完成产物（不生成）':'一次采用并同步所选任务（不生成）'}</button></div>:null}
 {error?<p role="status">{error}</p>:null}</details>;
}
export function AgentOutputConsumerStatus({run,disabled,act}:{run:AgentRuntimeRun;disabled:boolean;act:Act}){
 const [result,setResult]=useState('');const rows=(run.outputConsumerReceipts??[]).filter(r=>!['committed','abandoned'].includes(r.phase));if(!rows.length)return null;
 return <div className="agent-input-controls">{rows.map(r=><div key={r.id}><small>此任务正在参与原产物更新：{useAgentRuns.getState().runs.find(x=>x.id===r.ownerRunId)?.goal||r.ownerRunId}（{r.phase}）。请沿同一原意图核对，暂不执行。</small><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{const v=await inspectAgentAssetReplacement(r.ownerRunId);setResult(v.position+(v.reason?'：'+v.reason:''));})}>核对原输出集合</button><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverAgentAssetReplacement(r.ownerRunId,'finish'))}>继续原输出集合（不生成）</button></div>)}{result?<p role="status">{result}</p>:null}</div>;
}
