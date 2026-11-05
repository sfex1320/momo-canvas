/** 面板运行会话由模块持有。视图卸载只取消订阅，异步回调仍更新同一会话；重开不重启任务。 */
import {useEffect,useSyncExternalStore, useRef as useViewRef, type useState, type useRef} from 'react';
import {useRunTasks} from './runControl';
type Cell = {value: unknown; set?: (next: unknown) => void};
type Session = {id:number;cells: Cell[]; refs: {current: unknown}[]; version: number; mounted:number; touched:number; listeners: Set<() => void>};
const sessions = new Map<string, Session>();
let sessionSerial=0;
export function forgetBackgroundSession(key: string) { sessions.delete(key); }
function hasTask(key: string) {
  const id = key.split(':')[1];
  return Object.values(useRunTasks.getState().tasks).some(task => task.nodeId === id || task.projectId === id);
}
export function useBackgroundSession(key: string): {useState: typeof useState; useRef: typeof useRef; sessionId:number} {
  const view = useViewRef<{key: string; session: Session} | null>(null);
  if (!view.current || view.current.key !== key) {
    let session = sessions.get(key);
    // 只有在途任务需要接回；空闲重开从权威草稿初始化，不复用旧视图与 DOM 引用。
    // 抠图/精细蒙版的未采用候选只存在于视图会话；完成后查看仍要接回，换源由调用方校验。
    const localCandidate = /^(precision|cutout):/.test(key);
    if (!session || !hasTask(key) && !localCandidate) {
      session = {id:++sessionSerial,cells: [], refs: [], version: 0, mounted:0, touched:Date.now(), listeners: new Set()};
      sessions.set(key, session);
    }
    view.current = {key, session};
  }
  const owner = view.current.session;owner.touched=Date.now();
  useEffect(()=>{owner.mounted++;return()=>{owner.mounted--;queueMicrotask(sweepSessions);};},[owner]);
  useSyncExternalStore(listener => {owner.listeners.add(listener);return () => {owner.listeners.delete(listener);};}, () => owner.version);
  let stateIndex = 0, refIndex = 0;
  const state = (initial?: unknown) => {
    const index = stateIndex++;
    if (!owner.cells[index]) owner.cells[index] = {value: typeof initial === 'function' ? initial() : initial};
    const cell = owner.cells[index];
    cell.set ??= (next: unknown) => {
      const value = typeof next === 'function' ? next(cell.value) : next;
      if (Object.is(value, cell.value)) return;
      cell.value = value; owner.version++; owner.listeners.forEach(notify => notify());
    };
    return [cell.value, cell.set];
  };
  const ref = (initial: unknown) => owner.refs[refIndex++] ?? (owner.refs[refIndex - 1] = {current: initial});
  return {useState: state as typeof useState, useRef: ref as typeof useRef,sessionId:owner.id};
}
function sweepSessions(){
  const tasks=Object.values(useRunTasks.getState().tasks);
  const retained=new Set(useRunTasks.getState().recent.map(task=>task.sessionId));
  const idle=[...sessions].filter(([key,s])=>!s.mounted&&!retained.has(s.id)&&!tasks.some(t=>(t.nodeId===key.split(':')[1]||t.projectId===key.split(':')[1]))).sort((a,b)=>a[1].touched-b[1].touched);
  // 保留近期完成但尚待审阅的局部候选；仅淘汰最旧的空闲视图缓存。
  for(const [key] of idle.slice(0,Math.max(0,idle.length-24)))sessions.delete(key);
}
useRunTasks.subscribe(()=>queueMicrotask(sweepSessions));
