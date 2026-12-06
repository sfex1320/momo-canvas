import type { GoalScopeRun } from './goalMediaScope';
import { agentGoalMediaKindAllowed, agentGoalRunProhibitedKinds } from './goalMediaScope';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { agentLocalExecutionHasImageProof, agentLocalExecutionKindAllowed } from './localExecutionScope';

/** 每个范围只核对一次原话、真实补答及本地纯图片模板证明。 */
export function agentGoalTaskScope(run: GoalScopeRun) {
  const prohibited = agentGoalRunProhibitedKinds(run);
  const comfyImageOnly = !!run.localExecutionScope && prohibited.has('video') && !prohibited.has('image') && agentLocalExecutionHasImageProof(run);
  function allowsKind(kind: string, data: Record<string, unknown> = {}): boolean {
    return agentLocalExecutionKindAllowed(run, kind) && agentGoalMediaKindAllowed(kind, data, prohibited, comfyImageOnly);
  }
  return { prohibited, allowsKind };
}

export function agentGoalDerivedTaskCatalog(scope: ReturnType<typeof agentGoalTaskScope>, descriptions: Record<string, unknown>) {
  const entries = Object.entries(descriptions).filter(([kind]) => getAgentDerivedCapability(kind) && scope.allowsKind(kind));
  if (entries.length && descriptions.dependency !== undefined) entries.push(['dependency', descriptions.dependency]);
  return Object.fromEntries(entries);
}
