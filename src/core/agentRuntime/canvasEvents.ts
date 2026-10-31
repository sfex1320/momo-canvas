import type {AgentRuntimeRun} from '../types';
import type {MomoAguiEvent} from './aguiAdapter';
type Options={signal?:AbortSignal;onError?:(error:Error)=>void};
export type AgentCanvasEventPorts={getRun:(id:string)=>AgentRuntimeRun;getBoard:()=>{loaded?:boolean;activeId:string};subscribeBoard:(listener:()=>void)=>()=>void;subscribeOriginal:(id:string,listener:(event:MomoAguiEvent)=>void,options?:Options)=>()=>void};
/** 仅给原只读AG-UI订阅增加当前画布作用域；不保存事件、重放调用或触发执行。 */
export function createAgentCanvasEventSubscription(p:AgentCanvasEventPorts){return function subscribe(runId:string,listener:(event:MomoAguiEvent)=>void,options?:Options):()=>void{
 let closed=false,offEvents=()=>{},offBoard=()=>{};
 const close=()=>{if(closed)return;closed=true;offEvents();offBoard();options?.signal?.removeEventListener('abort',close)};
 const fail=(error:unknown)=>{close();try{options?.onError?.(error instanceof Error?error:Error('原画布事件订阅失效'))}catch{/* 观察端错误不能影响原状态或持久化。 */}};
 if(options?.signal?.aborted){close();return close;}
 const scope=()=>{const b=p.getBoard(),r=p.getRun(runId);if(b.loaded===false||!b.activeId||r.boardId!==b.activeId)throw Error('任务已不属于当前画布，原事件订阅已结束')};
 try{
  if(typeof runId!=='string'||!runId.trim()||runId.length>128||typeof listener!=='function')throw Error('原画布事件参数无效');scope();
  options?.signal?.addEventListener('abort',close,{once:true});
  offBoard=p.subscribeBoard(()=>{if(closed)return;try{scope()}catch(error){fail(error)}});
  offEvents=p.subscribeOriginal(runId,event=>{if(closed)return;scope();listener(event)},{onError:fail});
  // 原订阅会同步发首快照，观察者可能在返回前切板/取消/抛错。
  if(closed){offEvents();offBoard();}
 }catch(error){fail(error);}
 return close;
};}
