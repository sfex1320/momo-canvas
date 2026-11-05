import {useEffect,useRef,useState} from 'react';
import type {AgentRuntimeRun,AgentGroupInputPreview,AgentGroupForeignSelection} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {useBoardContentNodes} from '../../core/stores/boardSelectors';
import {useAgentRuns} from '../../core/agentRuntime/store';

/** 组聚合输入确认 UI：只通过 props 事务动作与 useBoard 只读订阅工作，不直写任何 store/节点/连线。 */
export function AgentGroupInputControls({run,busy,onBoard,act,loadPreview,applyPreview,inspectIntent,recoverIntent}:{
  run:AgentRuntimeRun;busy:boolean;onBoard:boolean;act:(fn:()=>Promise<unknown>)=>void;
  loadPreview:(signal:AbortSignal,selection?:AgentGroupForeignSelection[])=>Promise<AgentGroupInputPreview>;applyPreview:(p:AgentGroupInputPreview)=>Promise<unknown>;
  inspectIntent:()=>Promise<{position:string;reason?:string}>;recoverIntent:(action:'finish'|'abandon')=>Promise<unknown>;
}){
  const [open,setOpen]=useState(false),[preview,setPreview]=useState<AgentGroupInputPreview>(),[error,setError]=useState(''),[reading,setReading]=useState(false),[inspection,setInspection]=useState<string>();
  const [selected,setSelected]=useState<string[]>([]),nodes=useBoardContentNodes(useBoard),edges=useBoard(s=>s.edges),runs=useAgentRuns(s=>s.runs);
  const foreign=run.tasks.flatMap(consumer=>edges.filter(e=>e.target===consumer.nodeId&&nodes.some(n=>n.id===e.source&&n.type==='group')).flatMap(edge=>nodes.filter(n=>['imageGen','videoGen','comfy'].includes(n.type??'')&&!n.data.ignored).flatMap(n=>{let parent=n.parentId;const visited=new Set<string>();while(parent&&parent!==edge.source&&!visited.has(parent)){visited.add(parent);parent=nodes.find(n=>n.id===parent)?.parentId;}if(parent!==edge.source)return [];const owners=runs.filter(r=>r.applied&&r.boardId===run.boardId).flatMap(r=>r.tasks.filter(t=>t.nodeId===n.id).map(t=>({r,t})));if(owners.length!==1||owners[0].r.id===run.id)return [];const {r,t}=owners[0],source={runId:r.id,taskId:t.id,nodeId:n.id,revision:r.revision};return[{consumerTaskId:consumer.id,groupId:edge.source,source,label:t.goal,key:JSON.stringify([consumer.id,edge.source,source])}]})));
  const controller=useRef<AbortController|null>(null);
  const clear=()=>{controller.current?.abort();controller.current=null;setReading(false);setPreview(undefined);setError('')};
  const foreignKey=foreign.map(f=>f.key).join('|');
  useEffect(()=>{clear();setSelected([])},[foreignKey]);
  // run 版本/事务 id/阶段变化即作废在途读取与预览；卸载同样中止。
  useEffect(()=>{clear();setSelected([]);setInspection(undefined);return()=>controller.current?.abort()},[run.id,run.revision,run.groupInputAdoption?.id,run.groupInputAdoption?.phase]);
  // 只读订阅原 board store 的 nodes/edges 引用变化：画布变动清预览（含采用后落图），不另建 store。
  useEffect(()=>{
    const invalidate=()=>{controller.current?.abort();controller.current=null;setReading(false);setPreview(undefined)};
    let lastNodes=useBoard.getState().nodes,lastEdges=useBoard.getState().edges;
    const off=useBoard.subscribe(s=>{if(s.nodes!==lastNodes||s.edges!==lastEdges){lastNodes=s.nodes;lastEdges=s.edges;invalidate()}});
    return()=>{off();controller.current?.abort()};
  },[]);
  const tx=run.groupInputAdoption,pending=!!tx&&['prepared','board_saved','conflict'].includes(tx.phase);
  // busy/非本画布/运行中/取消时禁用一切变更；prepared/board_saved/conflict 只允许核对恢复，不做新预览。
  const disabled=busy||!onBoard||['running','canceled'].includes(run.status),canPreview=!pending;
  const label=(id:string)=>{const n=useBoard.getState().nodes.find(n=>n.id===id);return run.tasks.find(t=>t.id===id||t.nodeId===id)?.goal||String(n?.data.name||(n?.type==='group'?'未命名分组':n?.type==='image'?'静态图片':n?.type==='prompt'?'提示词':id))};
  const read=()=>{clear();const c=new AbortController();controller.current=c;setReading(true);const timer=setTimeout(()=>c.abort(Error('读取组输入预览超时')),30000);
    const selection:AgentGroupForeignSelection[]=[];for(const f of foreign.filter(f=>selected.includes(f.key))){let row=selection.find(s=>s.consumerTaskId===f.consumerTaskId&&s.groupId===f.groupId);if(!row){row={consumerTaskId:f.consumerTaskId,groupId:f.groupId,sources:[]};selection.push(row);}row.sources.push(f.source);}
    loadPreview(c.signal,selection)
      .then(value=>{if(controller.current===c&&!c.signal.aborted)setPreview(value)})
      .catch(e=>{if(controller.current===c)setError(String(c.signal.aborted?c.signal.reason:e).replace(/^Error:\s*/,'').slice(0,300))})
      .finally(()=>{clearTimeout(timer);if(controller.current===c){controller.current=null;setReading(false)}});
  };
  if(!open)return <div className="agent-input-controls"><button className="btn sm" onClick={()=>setOpen(true)}>核对组输入</button></div>;
  return <div className="agent-input-controls"><button className="btn sm" onClick={()=>setOpen(false)}>收起</button><div>
    <small>采用已手动连接的组出口，保留原来源与旧产物，仅相关下游待更新；不生成。</small>
    {foreign.length?<div><small>来自其他任务的组内媒体：逐项选择当前版本后预览。</small>{foreign.map(f=><label key={f.key} style={{display:'block'}}><input type="checkbox" disabled={disabled||!canPreview||reading} checked={selected.includes(f.key)} onChange={e=>{clear();setSelected(old=>e.target.checked?[...old,f.key]:old.filter(k=>k!==f.key))}}/>{label(f.consumerTaskId)} ← {label(f.groupId)} / {f.label}（{f.source.runId}，版本 {f.source.revision}）</label>)}</div>:null}
    <button className="btn sm" disabled={disabled||!canPreview} onClick={()=>void read()}>预览组输入影响</button>
    {preview?<div>
      {preview.groups.map(g=><div key={g.id+':'+(g.foreignScope?.consumerTaskId??'')}><p>组 {label(g.id)}：成员 {g.taskIds.map(label).join('、')||'无'}；静态上下文 {g.contextNodeIds.map(label).join('、')||'无'}</p>{g.foreignScope?<p>外部媒体：{g.foreignScope.foreignSources.map(s=>`${s.runId}/${s.taskId} 版本${s.revision}`).join('、')}；真实文件已核对，不加入本任务依赖。</p>:null}{g.groupTree?<details><summary>内部组归属（{g.groupTree.length} 组）</summary>{g.groupTree.map(row=><p key={row.groupId}>{label(row.groupId)}{row.parentId?`，属于 ${label(row.parentId)}`:'（根组）'}{row.ignored?'，已忽略':''}：{row.memberNodeIds.map(label).join('、')||'空组'}</p>)}</details>:null}</div>)}
      <p>待更新下游：{preview.affected.map(label).join('、')||'无'}；保留：{preview.preserved.map(label).join('、')||'无'}</p>
      <button className="btn sm" disabled={disabled||!canPreview} onClick={()=>act(()=>applyPreview(preview))}>采用组输入（不生成）</button>
    </div>:null}
    {tx?<div><small>原事务：{tx.phase}{tx.finishedAt?'':'（未完成）'}</small>
      <button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{const result=await inspectIntent();setInspection(`${result.position}${result.reason?'：'+result.reason:''}`)})}>核对原组输入事务</button>
      {pending?<><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverIntent('finish'))}>继续原组输入事务</button><button className="btn sm" disabled={disabled} onClick={()=>act(()=>recoverIntent('abandon'))}>放弃尚未采用的原事务</button></>:null}
    </div>:null}
    {inspection?<p role="status">{inspection}</p>:null}
    {reading?<p role="status">读取组输入预览…</p>:null}
    {error?<p role="status">{error}</p>:null}
  </div></div>;
}
