import type {AgentRuntimeRun} from '../types';
import {useAgentRuns} from './store';
import {agentRunToAguiEvents,agentRunToAguiSnapshot,type MomoAguiEvent} from './aguiAdapter';

/** 原持久store的只读事件桥。无执行/模型权限，不建第二套状态或重放旧调用。 */
export function subscribeAgentRunEvents(runId:string,listener:(event:MomoAguiEvent)=>void,options?:{signal?:AbortSignal;onError?:(error:Error)=>void}):()=>void{
 let previous:AgentRuntimeRun|undefined,lastSnapshot='',closed=false,off:()=>void=()=>{};
 const close=()=>{if(closed)return;closed=true;off();options?.signal?.removeEventListener('abort',close)};
 const update=()=>{if(closed)return;try{
  const state=useAgentRuns.getState(),run=state.runs.find(r=>r.id===runId);if(!state.loaded||!run)throw Error('原任务尚未加载或已移除');
  const snapshot=agentRunToAguiSnapshot(run),serialized=JSON.stringify(snapshot);if(serialized===lastSnapshot)return;
  const events=previous&&previous.revision===run.revision?agentRunToAguiEvents(previous,run):[];
  previous=run;lastSnapshot=serialized;
  // 先记录本次来源，防观察者重入；异常立即退订，不能干扰原store保存/调度。
  for(const event of [...events,snapshot]){if(closed)return;listener(event)}
 }catch(e){close();try{options?.onError?.(e instanceof Error?e:Error('读取原运行状态失败'))}catch{/* 观察端异常不能传播至原持久store。 */}}};
 if(options?.signal?.aborted)return close;
 off=useAgentRuns.subscribe(update);options?.signal?.addEventListener('abort',close,{once:true});update();return close;
}
