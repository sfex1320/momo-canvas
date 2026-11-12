/** 对话追加与冻结来源解析共用；换行也是边界，行内提及标题不算系统补充。 */
export const AGENT_GOAL_SUPPLEMENT_MARKER = '\n\nAgent补充执行要点（不得覆盖上面的原始需求及禁止约束）：\n';

/** 新对话明确保存用户前缀，包括没有追加要点的情况，避免用户自己写同名标题被误切。 */
export function assertAgentGoalUserSource(compiled: string, originalUserGoal: string): void {
  if (typeof originalUserGoal !== 'string' || !originalUserGoal.trim() || originalUserGoal.length > 12000
    || !(compiled === originalUserGoal || compiled.startsWith(originalUserGoal + AGENT_GOAL_SUPPLEMENT_MARKER) && !!compiled.slice(originalUserGoal.length + AGENT_GOAL_SUPPLEMENT_MARKER.length).trim())) throw Error('用户原话与冻结目标的追加来源不符');
}

export function agentGoalUserText(compiled: string, originalUserGoal?: string): string {
  if (originalUserGoal !== undefined) { assertAgentGoalUserSource(compiled, originalUserGoal); return originalUserGoal; }
  const first = compiled.indexOf(AGENT_GOAL_SUPPLEMENT_MARKER);
  // 历史没有独立原话字段；多个完整标记无法证明哪段是用户引用，保守保留全部严格要求。
  return first > 0 && first === compiled.lastIndexOf(AGENT_GOAL_SUPPLEMENT_MARKER) && compiled.slice(first + AGENT_GOAL_SUPPLEMENT_MARKER.length).trim()
    ? compiled.slice(0, first) : compiled;
}
