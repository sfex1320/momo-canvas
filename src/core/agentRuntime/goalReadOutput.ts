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
