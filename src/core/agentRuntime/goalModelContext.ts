import type { AgentRuntimeRun } from '../types';
type Row = { key: string; role: 'chat' | 'image' | 'video' | 'audio' };
type Preferences = { modelId?: string | null; imageModelId?: string | null; videoModelId?: string | null };
/** 本地范围以本轮冻结策略为准；普通目标沿用助手显式偏好。 */
export function agentGoalModelPreferences(run: Pick<AgentRuntimeRun, 'localExecutionScope'> & Partial<Pick<AgentRuntimeRun, 'planningReceipts'>>, assistant: Preferences): Preferences {
  if (run.localExecutionScope) return { modelId: run.localExecutionScope.policy.chatModelKey, imageModelId: null, videoModelId: null };
  // 已接受的原规划记录保存本轮的角色选择；页面重载短暂缺值不能把目录扩大到所有服务。
  let locked: Record<string, unknown> = {};
  for (const receipt of [...(run.planningReceipts ?? [])].reverse()) {
    if (receipt.status !== 'accepted') continue;
    for (const message of receipt.request.messages) {
      if (message.role !== 'user' || typeof message.text !== 'string') continue;
      try {
        const value: unknown = JSON.parse(message.text);
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          const models = (value as { lockedModels?: unknown }).lockedModels;
          if (models && typeof models === 'object' && !Array.isArray(models)) locked = models as Record<string, unknown>;
        }
      } catch { /* 纠正提示与用户原话不一定是JSON，不作为模型偏好来源。 */ }
      if (Object.keys(locked).length) break;
    }
    if (Object.keys(locked).length) break;
  }
  const saved = (role: string) => typeof locked[role] === 'string' && locked[role] ? locked[role] as string : undefined;
  return { modelId: assistant.modelId === undefined ? saved('chat') : assistant.modelId,
    imageModelId: assistant.imageModelId === undefined ? saved('image') : assistant.imageModelId,
    videoModelId: assistant.videoModelId === undefined ? saved('video') : assistant.videoModelId };
}
export const agentGoalModelRoleAllowed = (role: Row['role'], prohibited: ReadonlySet<string>) => role === 'chat' || !prohibited.has(role);

/** 只投影本轮观测目录；不更改注册表、默认值、选模结果或调用/费用权限。 */
export function scopeAgentGoalModelRegistry<T extends Row>(registry: ReadonlyArray<T>, run: Pick<AgentRuntimeRun, 'tasks' | 'goalSupervisor'>, preferences: Preferences, prohibited: ReadonlySet<string>) {
  const frozenModels: Row[] = [], pinned = new Set<string>(), pair = (role: Row['role'], key: string) => `${role}\0${key}`;
  const keep = (role: Row['role'], key: string) => {
    if (!registry.some(row => row.role === role && row.key === key)) throw Error('总控或已冻结任务模型目录已失效，未隐藏旧模型或选择备用服务');
    if (!pinned.has(pair(role, key))) { pinned.add(pair(role, key)); frozenModels.push({ role, key }); }
  };
  const goal = run.goalSupervisor;
  if (!goal?.enabled || typeof goal.modelKey !== 'string' || !goal.modelKey) throw Error('原持久目标模型身份缺失');
  keep('chat', goal.modelKey);
  for (const task of run.tasks) {
    const key = task.data.modelId; if (key === undefined || key === null || key === '') continue;
    if (typeof key !== 'string') throw Error('已冻结任务模型身份无效');
    const role = task.kind === 'llmText' ? 'chat' : task.kind === 'imageGen' ? 'image' : task.kind === 'videoGen' ? 'video' : task.kind === 'audioGen' ? 'audio' : undefined;
    if (role) keep(role, key);
    else {
      const existing = registry.filter(row => row.key === key); if (!existing.length) throw Error('已冻结任务模型目录已失效');
      for (const row of existing) keep(row.role, key);
    }
  }
  const futureCandidates: Partial<Record<Row['role'], string[]>> & Record<'chat' | 'image' | 'video', string[]> = { chat: [], image: [], video: [], ...(registry.some(r => r.role === 'audio') ? { audio: [] } : {}) };
  for (const role of ['chat', 'image', 'video', ...(futureCandidates.audio ? ['audio' as const] : [])] as const) {
    // 与原目标范围门相同：禁用的新媒体角色不广告；旧冻结行仍保留供核对。
    if (!agentGoalModelRoleAllowed(role, prohibited)) continue;
    const preferred = role === 'chat' ? preferences.modelId : role === 'image' ? preferences.imageModelId : role === 'video' ? preferences.videoModelId : undefined;
    if (preferred !== undefined && preferred !== null && typeof preferred !== 'string') throw Error('助手该角色的显式选模无效，未回退全部目录');
    if (preferred && !registry.some(row => row.role === role && row.key === preferred)) throw Error('助手该角色指定模型已失效，禁止静默切换供应商');
    futureCandidates[role] = registry.filter(row => row.role === role && (!preferred || row.key === preferred)).map(row => row.key);
  }
  return { registry: registry.filter(row => pinned.has(pair(row.role, row.key)) || (futureCandidates[row.role] ?? []).includes(row.key)),
    modelSelectionScope: { futureCandidates, frozenModels,
      references: 'futureCandidates是本轮未来任务的选模交集；frozenModels只供原总控与已有任务核对，禁止角色不开放新生成。注册表、选路、权限和预算均不变。' } };
}
