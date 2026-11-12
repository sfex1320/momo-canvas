import type { AgentRuntimeRun, AgentRuntimeTask } from '../types';
import type { ExecOutcome } from '../capability';
import { getAgentDerivedCapability } from './derivedCapabilities/index';

export const AGENT_GOAL_READ_OUTPUT_ARGS_ERROR = '正文读取参数无效';
export const AGENT_GOAL_READ_OUTPUT_STOP = `批次执行或增量落图停止：${AGENT_GOAL_READ_OUTPUT_ARGS_ERROR}`;
const inputKeys = ['taskId', 'attemptId', 'offset', 'length'];
export const agentGoalReadOutputInputSchema = { type: 'object', additionalProperties: false, required: ['taskId', 'attemptId'], properties: {
  taskId: { type: 'string', minLength: 1 }, attemptId: { type: 'string', minLength: 1 }, offset: { type: 'integer', minimum: 0 }, length: { type: 'integer', minimum: 1, maximum: 8000 },
} };
export function agentGoalReadOutputHasExtraArgs(args: unknown): boolean {
  return !!args && typeof args === 'object' && !Array.isArray(args) && Object.keys(args).some(key => !inputKeys.includes(key));
}
/** 决定采用前和本地读取入口共用；complete只属于读取结果，绝不丢弃错误输入。 */
export function assertAgentGoalReadOutputArgs(args: unknown): asserts args is { taskId: string; attemptId: string; offset?: number; length?: number } {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error(AGENT_GOAL_READ_OUTPUT_ARGS_ERROR);
  const value = args as Record<string, unknown>;
  if (agentGoalReadOutputHasExtraArgs(value) || typeof value.taskId !== 'string' || !value.taskId || typeof value.attemptId !== 'string' || !value.attemptId
    || value.offset !== undefined && (!Number.isSafeInteger(value.offset) || (value.offset as number) < 0)
    || value.length !== undefined && (!Number.isSafeInteger(value.length) || (value.length as number) < 1 || (value.length as number) > 8000)) throw Error(AGENT_GOAL_READ_OUTPUT_ARGS_ERROR);
}

/** 只读输入失败返回明确反馈；节点绑定和存储异常仍交宿主停止处理。 */
export function readAgentGoalTaskOutput(run: AgentRuntimeRun, args: unknown, readNodeText: (task: AgentRuntimeTask) => string, safeText: (text: string, max: number) => string): ExecOutcome {
  try { assertAgentGoalReadOutputArgs(args); } catch { return { kind: 'error', phase: 'validate', error: AGENT_GOAL_READ_OUTPUT_ARGS_ERROR }; }
  const task = run.tasks.find(t => t.id === args.taskId), attempt = task?.attempts[task.attempts.length - 1];
  if (!task || !attempt || attempt.id !== args.attemptId || attempt.status !== 'done') return { kind: 'error', phase: 'validate', error: '正文必须绑定当前任务最新已完成的真实 attempt；请使用证据中的 taskId 和 attemptId' };
  if (!attempt.textOutput) {
    const kind = getAgentDerivedCapability(task.kind)?.outputKind ?? (task.kind === 'videoGen' ? 'video' : task.kind === 'imageGen' || task.kind === 'comfy' ? 'image' : undefined);
    const label = kind === 'vector' ? '矢量' : kind === 'video' ? '视频' : kind === 'audio' ? '音频' : kind === 'image' ? '图片' : '文件';
    return { kind: 'blocked', reason: `该任务产物是${label}，没有正文；请查看证据中的尺寸、文件和检查结果，或返工该任务` };
  }
  const offset = args.offset ?? 0, length = args.length ?? 8000;
  if (offset >= attempt.textOutput.length) return { kind: 'error', phase: 'validate', error: `正文读取偏移越界；正文共 ${attempt.textOutput.length} 字，offset 须小于正文长度` };
  if (readNodeText(task) !== attempt.textOutput) return { kind: 'error', phase: 'precondition', error: '正文与当前画布原稿不一致；请核对当前产物后再读取或返工' };
  const end = Math.min(attempt.textOutput.length, offset + length), data = { taskId: task.id, attemptId: attempt.id, outputFingerprint: task.outputFingerprint, offset, length: attempt.textOutput.length, content: safeText(attempt.textOutput.slice(offset, end), length), complete: end === attempt.textOutput.length, nextOffset: end };
  return { kind: 'done', text: JSON.stringify(data), data };
}
