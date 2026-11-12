import type { AgentRuntimeRun, AgentRuntimeTask, NodeKind } from '../types';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { agentFingerprint } from './fingerprint';

export const isAgentMultiStage = (kind: string): boolean => getAgentDerivedCapability(kind)?.multiStage === true;
export const agentTaskNodeKind = (kind: string): NodeKind => (getAgentDerivedCapability(kind)?.nodeKind ?? kind) as NodeKind;
export function agentMultiRequestCount(kind: string, data: Record<string, unknown>): number {
  if (!isAgentMultiStage(kind)) return Number(data.count ?? 1);
  const count = data.multiStepImageCount ?? getAgentDerivedCapability(kind)?.requestCount?.(data) ?? 1;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > 16) throw Error('本次最多生成16张图片，请减少镜头、切片或勾选素材后继续');
  return count;
}
export type AgentMultiConfirmation = { taskId: string; kind: string; selection: string; signature: string; questionId: string; skipRedraw?: boolean };
export function agentMultiQuestion(_run: AgentRuntimeRun, task: AgentRuntimeTask, selection: string, signature: string) {
  const suffix = agentFingerprint({ taskId: task.id, selection, signature });
  return { id: `multi_${task.id}_${suffix}`.slice(0, 64), text: task.kind === 'parts'
    ? '已完成免费拆件框选。请打开该结果节点的「拆件面板」，确认或调整要保留的框，再选「已确认」；只要原图拆件可选「跳过重绘只要框选」。重绘将按当前模型和任务预算计费。'
    : '已准备角色卡。请在该角色卡节点勾选要生成的素材，再选「已确认素材」。只生成当前勾选项，按当前模型和任务预算计费。',
    options: task.kind === 'parts' ? ['已确认', '跳过重绘只要框选'] : ['已确认素材'], requirementChange: false,
  };
}
/** 回答只确认当时可见的选择；任意选择/来源变更都需要重新询问。 */
export function acceptAgentMultiConfirmation(confirmation: AgentMultiConfirmation, answer: string, current: { taskId: string; kind: string; selection: string; signature: string }): AgentMultiConfirmation {
  if (confirmation.taskId !== current.taskId || confirmation.kind !== current.kind || confirmation.selection !== current.selection || confirmation.signature !== current.signature) throw Error('素材或框选已变化，请重新确认当前选择');
  const options = current.kind === 'parts' ? ['已确认', '跳过重绘只要框选'] : ['已确认素材'];
  if (!options.includes(answer.trim())) throw Error('请使用本次问题中的确认选项继续');
  return { ...confirmation, ...(current.kind === 'parts' ? { skipRedraw: answer.trim() === options[1] } : {}) };
}
