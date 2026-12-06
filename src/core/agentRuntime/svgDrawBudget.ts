import type { AgentRuntimeRun } from '../types';
import { agentCallsWithImageRequests } from './imageRequestLedger';

/** 一次绘制最多两笔同模型请求；先持久化占位，再进入聊天服务。 */
export function appendSvgDrawRequest(run: AgentRuntimeRun, taskId: string, attemptId: string, sequence: number): AgentRuntimeRun {
  if (run.status !== 'running' || run.authorization?.revision !== run.revision) throw Error('矢量绘制运行授权已失效');
  const task = run.tasks.find(row => row.id === taskId), attempt = task?.attempts.find(row => row.id === attemptId);
  if (task?.kind !== 'svgDraw' || !attempt || attempt.status !== 'submitted') throw Error('矢量绘制请求的原提交归属已变化');
  const previous = attempt.svgDrawCalls ?? 0;
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 2 || sequence !== previous + 1) throw Error('矢量绘制修正次数或请求顺序无效');
  if (sequence === 2 && run.limits.maxRetries < 1) throw Error('本任务不允许自动重试，未发出矢量修正请求');
  // 首笔已经由父提交意图占用一次；第二笔才增加全局次数。
  if (sequence === 2 && agentCallsWithImageRequests(run) >= run.limits.maxCalls) throw Error('达到本任务模型调用上限，未发出矢量修正请求');
  return { ...run, tasks: run.tasks.map(row => row.id !== taskId ? row : { ...row, attempts: row.attempts.map(value => value.id !== attemptId ? value : { ...value, svgDrawCalls: sequence }) }) };
}
