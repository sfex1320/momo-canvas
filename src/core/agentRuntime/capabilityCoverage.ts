import { AGENT_DERIVED_CAPABILITIES } from './derivedCapabilities/index';
import type { AgentDerivedKind } from './derivedCapabilities/index';
/** 新可运行节点/编辑动作必须明确归属，不能用通配符吞掉新能力。 */
export const AGENT_RUNNABLE_EXCLUSIONS: Record<string, string> = {
};
export const AGENT_EDIT_ACTION_COVERAGE: Record<string, { planKind?: AgentDerivedKind; operation?: string; reason?: string; note?: string }> = {
  '矢量重建': { reason: '交互重建工位仍需人工校对；Agent可规划vectorize智能矢量节点' },
  ...Object.fromEntries(Object.values(AGENT_DERIVED_CAPABILITIES).flatMap(c => Object.entries(c.editActions ?? {}).map(([action, operation]) => [action, { planKind: c.kind as AgentDerivedKind, ...(typeof operation === 'string' ? { operation } : {}), ...(['videoDub','sceneComposite'].includes(c.kind) || operation === 'mark' ? { note: '已接入（含人工步骤）' } : {}) }]))),
};
export const AGENT_DERIVED_ENGINE_EXCLUSIONS: Record<string, string> = {};
