import type { AgentRunLimits, AgentRunMode, AgentTextRoutingPolicy, AgentLocalExecutionPolicy } from '../types';
import { parseAgentLocalExecutionPolicy } from './localExecutionScope';
import { DEFAULT_AGENT_LIMITS } from './defaults';

/** 助手新目标的静态默认值；不是已有任务的授权或运行账本。 */
export type AgentAssistantPreferences = {
  mode: AgentRunMode;
  limits: AgentRunLimits;
  modelAdmissionIntervalMs: number;
  textRouting?: AgentTextRoutingPolicy;
  localExecutionScope?: AgentLocalExecutionPolicy;
};

const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const number = (value: unknown, fallback: number, min: number, max: number, integer = true): number => typeof value === 'number' && Number.isFinite(value) && (!integer || Number.isInteger(value)) && value >= min && value <= max ? value : fallback;
const modelKey = (value: unknown): value is string => typeof value === 'string' && value.length > 2 && value.length <= 512 && value.includes('::') && !/[\u0000-\u001f]/.test(value) && !['__proto__', 'prototype', 'constructor'].includes(value);
function list(value: unknown, models = true): value is string[] {
  return Array.isArray(value) && value.length <= 16 && new Set(value).size === value.length && value.every(v => models ? modelKey(v) : typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f]/.test(v) && !['__proto__', 'prototype', 'constructor'].includes(v));
}

/** 这里只规整保存格式；实际本地模型/协议仍由原路由入口在使用时核对，不静默重选。 */
function routing(value: unknown): AgentTextRoutingPolicy | undefined {
  const v = record(value);
  if (v.schemaVersion !== 1 || Object.keys(v).some(k => !['schemaVersion', 'planningModelKey', 'allowlist', 'lockKey', 'excludeKeys', 'excludeProviders'].includes(k)) || !modelKey(v.planningModelKey) || !list(v.allowlist) || !v.allowlist.length || !list(v.excludeKeys) || !list(v.excludeProviders, false) || v.lockKey !== undefined && !modelKey(v.lockKey)) return;
  const { allowlist, excludeKeys, excludeProviders } = v;
  const usable = allowlist.filter(k => !excludeKeys.includes(k) && !excludeProviders.includes(k.split('::')[0]));
  if (!usable.includes(v.planningModelKey) || v.lockKey !== undefined && !usable.includes(v.lockKey as string)) return;
  return { schemaVersion: 1, planningModelKey: v.planningModelKey, allowlist: [...v.allowlist], ...(v.lockKey !== undefined ? { lockKey: v.lockKey as string } : {}), excludeKeys: [...v.excludeKeys], excludeProviders: [...v.excludeProviders] };
}

export const AGENT_ASSISTANT_LOCAL_SCOPE_ERROR='已保存的本地混合执行范围无效或与纯文字策略冲突；新目标已阻止，不改用默认服务。';
export const AGENT_ASSISTANT_ROUTING_ERROR = '已保存的自动选模名单、规划模型、锁定或排除项无效；新目标已阻止。请在设置中重新保存有效策略，或明确清除失效策略。';
/** 显式失效与旧文件未配置必须分开；调用方在新目标开始前检查此错误。 */
export function agentAssistantPreferencesError(value: unknown): string | undefined {
  const v = record(value);
  if(v.localExecutionScope!==undefined){try{parseAgentLocalExecutionPolicy(v.localExecutionScope);if(v.textRouting!==undefined)throw Error('不能与纯文字策略混用');}catch{return AGENT_ASSISTANT_LOCAL_SCOPE_ERROR;}}
  return v.textRouting !== undefined && !routing(v.textRouting) ? AGENT_ASSISTANT_ROUTING_ERROR : undefined;
}

/** 旧值缺失或越界时回到原小额默认；不把字符串/真假值转换为费用授权。 */
export function normalizeAgentAssistantPreferences(value: unknown): AgentAssistantPreferences {
  const v = record(value), l = record(v.limits), d = DEFAULT_AGENT_LIMITS;
  const textRouting = routing(v.textRouting);
  let localExecutionScope:AgentLocalExecutionPolicy|undefined;
  if(v.localExecutionScope!==undefined){try{localExecutionScope=parseAgentLocalExecutionPolicy(v.localExecutionScope);}catch{/* 调用方沿显式错误阻止新目标，不能把失效值当授权。 */}}
  return {
    mode: v.mode === 'confirm' || v.mode === 'manual' ? v.mode : 'autonomous',
    limits: {
      maxCalls: number(l.maxCalls, d.maxCalls, 1, 100),
      maxCost: number(l.maxCost, d.maxCost, 0, 10000, false),
      maxRetries: number(l.maxRetries, d.maxRetries, 0, 3),
      maxParallel: number(l.maxParallel, d.maxParallel, 1, 4),
      perModelParallel: number(l.perModelParallel, d.perModelParallel, 1, 2),
      timeoutMs: number(l.timeoutMs, d.timeoutMs, 1, 7200000, false),
      allowUnknownCost: l.allowUnknownCost === true,
    },
    modelAdmissionIntervalMs: number(v.modelAdmissionIntervalMs, 0, 0, 600000),
    ...(textRouting ? { textRouting } : {}),
    ...(localExecutionScope ? { localExecutionScope } : {}),
  };
}
