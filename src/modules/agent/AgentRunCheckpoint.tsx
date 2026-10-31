import {useEffect,useState} from 'react';
import type {MomoAguiSnapshotState} from '../../core/agentRuntime/aguiAdapter';
import {subscribeAgentCanvasEvents} from '../../core/agentRuntime/canvasBridge';

/** 原运行状态的观察视图；不参与任务执行或授权。 */
export function AgentRunCheckpoint({runId}:{runId:string}){
 const [state,setState]=useState<MomoAguiSnapshotState>(),[error,setError]=useState(false);
 useEffect(()=>{setState(undefined);setError(false);return subscribeAgentCanvasEvents(runId,event=>{if(event.type==='STATE_SNAPSHOT')setState(event.snapshot)},{onError:()=>setError(true)})},[runId]);
 if(error)return <small>恢复状态暂不可读，原任务记录保留，请重新打开核对。</small>;
 if(!state)return null;
 return <details><summary>已保存的运行检查点 · 版本 {state.revision}</summary><small>任务 {state.counts.tasks} 项 · 已记录调用 {state.counts.attempts} 次 · 结果未知 {state.counts.unknown} 次</small><small>最近保存：{new Date(state.updatedAt).toLocaleString()}。恢复时核对原任务，不自动重新提交未知结果。</small><small>运行标识：{state.threadId} · 画布：{state.boardId}</small></details>;
}
