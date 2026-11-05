import {useState} from 'react';
import type {AgentRuntimeRun,AgentRuntimeTask,CodexOriginalRecord} from '../../core/types';
import {codexOriginalTasks} from '../../core/codexBridge';
import {recoverAgentCodexTask} from '../../core/agentRuntime/runtime';
// 仅开放本地核对入口；是否确实未派发仍由Rust校验完整日志链。
export const canCheckCodexOriginal=(r:CodexOriginalRecord)=>Boolean(r.turnId)||(['prepared','failed'].includes(r.state)&&r.threadId===null&&r.turnId===null&&r.dispatchSha256===null&&!r.outputs.length);
export function AgentCodexRecoveryControls({run,task,busy,act}:{run:AgentRuntimeRun;task:AgentRuntimeTask;busy:boolean;act:(fn:()=>Promise<unknown>)=>void}){
 const[records,setRecords]=useState<CodexOriginalRecord[]>([]),[notice,setNotice]=useState('');const a=task.attempts[task.attempts.length-1];
 if(task.kind!=='imageGen'||!a||!['unknown','done'].includes(a.status)||!run.applied)return null;
 const disabled=busy||['running','planning','canceled'].includes(run.status);
 return <div className="ar-repair" aria-label="原Codex图片任务恢复"><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{const all=await codexOriginalTasks();const own=all.records.filter(r=>r.scope?.runId===run.id&&r.scope.taskId===task.id&&r.scope.attemptId===a.id&&r.scope.boardId===run.boardId&&r.scope.nodeId===task.nodeId);setRecords(own);setNotice((own.length?'仅列本次原attempt回执；不会新建会话或生成。':'没有完整原回执；旧记录不能补猜thread/turn，保持待核对。')+(all.errors.length?` 另有${all.errors.length}份损坏记录保留待核对。`:''));})}>读取原Codex任务回执（不生成）</button>{records.map(r=><div key={r.id}><small>原任务 {r.id} · {r.state} · {r.turnId?'已记录原turn':canCheckCodexOriginal(r)?'可核对原日志是否未派发':'派发结果未知，禁止重新提交'}</small><button className="btn sm" disabled={disabled||!canCheckCodexOriginal(r)} onClick={()=>act(async()=>{const result=await recoverAgentCodexTask(run.id,task.id,r);setNotice(result.restored?'原图片已恢复到本节点和图库；新增生成0次，视觉质量仍待检查。':`原任务状态：${result.state}；没有提交新任务。`);})}>查询原Codex任务并恢复</button></div>)}{notice?<small role="status">{notice}</small>:null}</div>;
}
