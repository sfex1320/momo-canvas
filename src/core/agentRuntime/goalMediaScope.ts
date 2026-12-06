import type { AgentRuntimeRun } from '../types';
import { getAgentDerivedCapability, isAgentPaidImageTask } from './derivedCapabilities/index';

export type GoalScopeRun = Pick<AgentRuntimeRun, 'goal' | 'questions' | 'localExecutionScope'>;

export const agentGoalClauses = (goal: string) => goal.split(/[，,。；;\n]|但是|不过|然而|但/).map(s => s.trim()).filter(Boolean);
export const isNegativeGoalClause = (clause: string) => /不要|不必|无需|不得|禁止|不生成|不制作|不输出|不写|不调整|不排版|先不|暂不|避免|不需要/.test(clause);
/** 明确否定只收紧权限，不由名词命中反推生成授权。 */
export function agentGoalProhibitedKinds(goal: string): Set<string> {
  const result = new Set<string>();
  for (const clause of agentGoalClauses(goal).filter(isNegativeGoalClause)) {
    // “不要把图片降到1K”等质量约束不是禁止图片生成，否定必须实际修饰生成/布局动作。
    const prohibition = "(?:不要|不必|无需|不得|禁止|不需要|避免|先不|暂不|不)(?:再|额外|重新|新增|继续|自动|实际|任何|进行|去)*";
    const mediaAction = `${prohibition}(?:生成|制作|绘制|产出|交付|输出|生图)`;
    if (new RegExp(`${mediaAction}[^，,。；;\\n]{0,30}(?:图片|图像|海报|参考图)|${prohibition}生图`).test(clause)) result.add("image");
    if (new RegExp(`${mediaAction}[^，,。；;\\n]{0,30}(?:视频|影片|短片|成片)`).test(clause)) result.add("video");
    if (new RegExp(`${mediaAction}[^，,。；;\\n]{0,30}(?:音频|配音|旁白|音乐|音效)`).test(clause)) result.add("audio");
    if (new RegExp(`${prohibition}(?:调整|改变|重排|整理|移动)[^，,。；;\\n]{0,20}(?:布局|排版|画布|节点)|${prohibition}(?:排版|布局)`).test(clause)) result.add("layout");
  }
  return result;
}

export function agentGoalRunProhibitedKinds(run: GoalScopeRun, originalGoal = run.goal): Set<string> {
  const answers = (run.questions ?? []).flatMap(question => question.answer ? [question.answer] : []);
  return agentGoalProhibitedKinds([run.localExecutionScope?.originalGoal ?? originalGoal, ...answers].join('\n'));
}

/** 只按用户禁令、派生产物种类及本次参数判断；PSD 等文件导出走 other。 */
export function agentGoalMediaKindAllowed(kind: string, data: Record<string, unknown>, prohibited: ReadonlySet<string>, comfyImageOnly: boolean): boolean {
  const noImage = prohibited.has('image'), noVideo = prohibited.has('video');
  if (kind === 'imageGen' || kind === 'svgDraw') return !noImage;
  if (kind === 'videoGen') return !noVideo;
  if (kind === 'comfy') return !noImage && (!noVideo || comfyImageOnly);
  const capability = getAgentDerivedCapability(kind);
  if (noImage && capability?.outputKind === 'image' && (isAgentPaidImageTask(kind, data) || capability.multiStage && capability.costClass === 'paid')) return false;
  switch (capability?.outputKind) {
    case 'audio': return !prohibited.has('audio');
    case 'image':
    case 'vector':
    case 'video': return !(noImage && noVideo);
    default: return true;
  }
}
