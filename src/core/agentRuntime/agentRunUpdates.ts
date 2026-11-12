import type { AgentRuntimeRun } from '../types';

// 画布可监听运行中的任务，不必因此提前加载完整 Agent Runtime。
let current: readonly AgentRuntimeRun[] = [];
const listeners = new Set<(runs: readonly AgentRuntimeRun[]) => void>();
export const getAgentRunUpdates = () => current;
export function subscribeAgentRunUpdates(listener: (runs: readonly AgentRuntimeRun[]) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function publishAgentRunUpdates(runs: readonly AgentRuntimeRun[]) {
  if (current === runs) return;
  current = runs;
  for (const listener of listeners) {
    try { listener(runs); } catch (error) { console.error('画布任务视图更新失败', error); }
  }
}
