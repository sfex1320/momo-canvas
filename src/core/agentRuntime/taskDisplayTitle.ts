import { ENHANCE_ENGINES } from '../types';
import type { AgentTaskDraft, AgentTaskKind } from '../types';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import type { AgentDerivedKind } from './derivedCapabilities/index';
import { imageEditOperations } from './derivedCapabilities/imageEdit';
import { agentDerivedTargetLong } from './derivedCapabilities/legacy';
import { agentPlainText } from './agentPlainText';

type DisplayTask = Pick<AgentTaskDraft, 'kind' | 'data' | 'goal'>;
export type AgentTaskDisplayOutput = { width?: unknown; height?: unknown; pathCount?: unknown };
const BASIC_NAMES: Record<Exclude<AgentTaskKind, AgentDerivedKind>, string> = {
  prompt: '提示词', note: '便签', llmText: '文本创作', imageGen: '生成图片', videoGen: '生成视频', comfy: 'ComfyUI 工作流',
};
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** 中文能力名沿用现有登记，图片编辑按实际操作、放大按实际方式区分。 */
export function agentTaskKindName(task: Pick<DisplayTask, 'kind' | 'data'>): string {
  if (task.kind === 'enhanceLocal') return ENHANCE_ENGINES.find(e => e.value === (task.data.engine ?? 'local'))?.label ?? '';
  if (task.kind === 'imageEdit' && typeof task.data.operation === 'string' && Object.prototype.hasOwnProperty.call(imageEditOperations, task.data.operation)) return imageEditOperations[task.data.operation].label;
  const capability = getAgentDerivedCapability(task.kind);
  return capability ? capability.assetName.replace(/^Agent\s*/u, '').replace(/结果$/u, '') : Object.prototype.hasOwnProperty.call(BASIC_NAMES, task.kind) ? BASIC_NAMES[task.kind as keyof typeof BASIC_NAMES] : '';
}

/** 只清洗展示副本；先删完整标识再截短，避免留下半个节点 ID 或签名。 */
export function agentTaskGoalExcerpt(goal: string): string {
  const cleaned = agentPlainText(goal.replace(/(?:n_|agent_)[A-Za-z0-9_-]+/gu, '')
    .replace(/画布\s*[:：]?\s*[A-Za-z0-9_-]+/gu, '')
    .replace(/\b[a-f0-9]{16,}(?::\d+)?\b/giu, ''));
  const first = cleaned.split(/[。！？!?\n]|\.(?=\s|$)/u).map(s => s.replace(/\s+/gu, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).find(Boolean) ?? '';
  const chars = Array.from(first);
  return chars.length > 18 ? chars.slice(0, 17).join('') + '…' : first;
}

/** 用户标题不参与规划、指纹或执行；产物信息由调用方读取当前结果后传入。 */
export function agentTaskDisplayTitle(task: DisplayTask, output: AgentTaskDisplayOutput = {}): string {
  const name = agentTaskKindName(task) || '任务';
  let detail: string | undefined;
  if (task.kind === 'enhanceLocal' || task.kind === 'videoEnhance') {
    if (positive(output.width) && positive(output.height)) detail = `${output.width}×${output.height}`;
    else if (task.kind === 'enhanceLocal') {
      if (positive(task.data.factor)) detail = `${Number(task.data.factor.toFixed(2))} 倍`;
      else if (task.data.target !== undefined) {
        try { detail = `长边 ${agentDerivedTargetLong(task.data.target)}`; } catch { /* 旧稿无有效目标时只显示名称。 */ }
      }
    }
  } else if (task.kind === 'vectorize') {
    if (typeof output.pathCount === 'number' && Number.isSafeInteger(output.pathCount) && output.pathCount >= 0) detail = `${output.pathCount} 条路径`;
  } else if (!getAgentDerivedCapability(task.kind)) detail = agentTaskGoalExcerpt(task.goal);
  return detail ? `${name} · ${detail}` : name;
}
