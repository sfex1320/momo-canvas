import { ENHANCE_ENGINES } from '../types';
import type { AgentTaskDraft, AgentTaskKind } from '../types';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import type { AgentDerivedKind } from './derivedCapabilities/index';
import { imageEditOperations } from './derivedCapabilities/imageEdit';
import { agentDerivedTargetLong } from './derivedCapabilities/legacy';
import { agentPlainText } from './agentPlainText';
import { agentTextTaskPurpose } from './textDeliverables';

type DisplayTask = Pick<AgentTaskDraft, 'kind' | 'goal'> & Partial<Pick<AgentTaskDraft, 'data' | 'id' | 'dependsOn'>>;
export type AgentTaskTitleContext = { tasks: readonly { id?: string; kind: string; goal: string; data?: Record<string, unknown>; dependsOn?: readonly string[] }[]; originalGoal?: string };
export type AgentTaskDisplayOutput = { width?: unknown; height?: unknown; pathCount?: unknown };
const BASIC_NAMES: Record<Exclude<AgentTaskKind, AgentDerivedKind>, string> = {
  prompt: '提示词', note: '便签', llmText: '文本创作', imageGen: '生成图片', videoGen: '生成视频', comfy: 'ComfyUI 工作流',
};
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** 中文能力名沿用现有登记，图片编辑按实际操作、放大按实际方式区分。 */
export function agentTaskKindName(task: Pick<DisplayTask, 'kind' | 'data'>): string {
  const data = task.data ?? {};
  if (task.kind === 'imageGen' && data.outputFormat === 'gif') return '生成动图';
  if (task.kind === 'imageGen' && data.outputFormat === 'svg') return '生成矢量图（SVG）';
  if (task.kind === 'enhanceLocal') return ENHANCE_ENGINES.find(e => e.value === (data.engine ?? 'local'))?.label ?? '';
  if (task.kind === 'imageEdit' && typeof data.operation === 'string' && Object.prototype.hasOwnProperty.call(imageEditOperations, data.operation)) return imageEditOperations[data.operation].label;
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
export function agentTaskDisplayTitle(task: DisplayTask, output: AgentTaskDisplayOutput = {}, context?: AgentTaskTitleContext): string {
  if (context && ['prompt', 'note', 'llmText', 'imageGen', 'videoGen'].includes(task.kind)) return agentCanvasTaskTitle(task, undefined, context);
  const data = task.data ?? {};
  const name = agentTaskKindName(task) || '任务';
  let detail: string | undefined;
  if (task.kind === 'enhanceLocal' || task.kind === 'videoEnhance') {
    if (positive(output.width) && positive(output.height)) detail = `${output.width}×${output.height}`;
    else if (task.kind === 'enhanceLocal') {
      if (positive(data.factor)) detail = `${Number(data.factor.toFixed(2))} 倍`;
      else if (data.target !== undefined) {
        try { detail = `长边 ${agentDerivedTargetLong(data.target)}`; } catch { /* 旧稿无有效目标时只显示名称。 */ }
      }
    }
  } else if (task.kind === 'imageGen' && data.outputFormat === 'gif') {
    const frames = data.gifFrameCount ?? 9;
    if (typeof frames === 'number' && Number.isInteger(frames) && frames >= 2 && frames <= 16) detail = `${frames} 帧`;
  } else if (task.kind === 'imageGen' && data.outputFormat === 'svg') {
    // SVG 名称已说明输出格式，不追加长执行要求。
  } else if (task.kind === 'imageGen' && data.background === 'transparent') {
    detail = '透明背景';
  } else if (task.kind === 'vectorize') {
    if (typeof output.pathCount === 'number' && Number.isSafeInteger(output.pathCount) && output.pathCount >= 0) detail = `${output.pathCount} 条路径`;
  } else if (!getAgentDerivedCapability(task.kind)) detail = agentTaskGoalExcerpt(task.goal);
  return detail ? `${name} · ${detail}` : name;
}

/** 画布只显示作品短名；原目标和执行要求留在计划与详细记录中。 */
export function agentCanvasTaskTitle(task: { id?: string; kind: string; goal: string; data?: Record<string, unknown>; dependsOn?: readonly string[] }, ordinal?: number, context?: AgentTaskTitleContext): string {
  const data = task.data ?? {}, goal = task.goal;
  const kind = typeof data.agentCapability === 'string' ? data.agentCapability : task.kind;
  const purpose = agentTextTaskPurpose({ ...task, kind }, context?.tasks, context?.originalGoal);
  let name: string;
  if (kind === 'prompt') name = /原话|原始要求|用户要求|创作要求/u.test(goal) ? '原话' : '提示词';
  else if (kind === 'note') name = '说明';
  else if (kind === 'llmText') name = purpose.label;
  else if (kind === 'imageGen') name = data.outputFormat === 'gif' ? '动图' : data.outputFormat === 'svg' ? '矢量图' : /插图|插画|配图|\billustration/iu.test(goal) ? '插图' : /海报|\bposter/iu.test(goal) ? '海报' : /\blogo\b/iu.test(goal) ? 'Logo' : '图片';
  else if (kind === 'videoGen') name = '视频';
  else name = agentTaskKindName({ kind: kind as AgentTaskKind, data }) || '作品';
  const numbered = /^(?:imageGen|videoGen)$/u.test(kind) || kind === 'llmText' && purpose.kind === 'media-prompt' || kind === 'prompt' && name !== '原话';
  const explicit = goal.match(/第\s*([1-9]\d*|[一二三四五六七八九十])\s*(?:张|幅|条|个|段)/u)?.[1];
  const explicitNumber = explicit && (/^\d+$/u.test(explicit) ? explicit : String('一二三四五六七八九十'.indexOf(explicit) + 1));
  const peers = context?.tasks.filter(candidate => {
    const candidateKind = typeof candidate.data?.agentCapability === 'string' ? candidate.data.agentCapability : candidate.kind;
    return candidateKind === kind && (kind !== 'llmText' || agentTextTaskPurpose(candidate, context.tasks, context.originalGoal).kind === 'media-prompt');
  });
  const ownIndex = peers && task.id ? peers.findIndex(candidate => candidate.id === task.id) : -1;
  const number = explicitNumber || (peers && peers.length > 1 && ownIndex >= 0 ? ownIndex + 1 : ordinal);
  if (numbered && number) name += ` ${number}`;
  // 只采用明确的短场景标签，说明句、字段名和预算等参数不能冒充作品标题。
  const label = numbered ? goal.match(/[：:]\s*([^。；;，,\n]+)/u)?.[1]?.trim() : undefined;
  const safe = label && Array.from(label).length <= 10 && !/shots|prompt|JSON|画质|质量|核对|预算|执行|生成|模型|角色一致|保持|使用|要求|收录|字段/iu.test(label);
  const title = safe ? `${name} · ${label}` : name;
  return Array.from(title).slice(0, 16).join('');
}
