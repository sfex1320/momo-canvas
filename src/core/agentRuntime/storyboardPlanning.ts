import type { AgentTaskDraft, AgentTextContract } from '../types';
import { agentTextContract } from './content';
import { agentRequirementPrefixNegated } from './capabilityDemand';
import { assertAgentTextDeliverablePlan } from './textDeliverables';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

/** 只认用户当前提出的视频或分镜交付；引用、否定和电影海报不扩大任务范围。 */
function requestsVideoStoryboard(source: string): boolean {
  const prose = source.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gu, value => ' '.repeat(value.length));
  const keywords = /视频(?!感|风格|质感|\s*的?\s*(?:截图|封面|缩略图|海报))|短片|电影(?!感|风格|质感|海报|封面)|动画(?:短片|片|视频)|\d+(?:\.\d+)?\s*秒[^，,；;。.!?！？\n]{0,32}动画(?!风格|风|质感)|动画(?!风格|风|质感)[^，,；;。.!?！？\n]{0,32}\d+(?:\.\d+)?\s*秒|分镜|故事板|\bstoryboards?\b|\bvideos?\b(?!\s*(?:style|poster|cover|thumbnail|screenshot))|\b(?:film|movie)(?!\s*(?:style|poster|cover|thumbnail|screenshot))\b/giu;
  for (const match of prose.matchAll(keywords)) {
    const clauses = prose.slice(0, match.index).split(/[，,；;。.!?！？\n]|但是|但|而是|然后|不过|却/u), prefix = clauses[clauses.length - 1] ?? '';
    if (!agentRequirementPrefixNegated(prefix) && !/\b(?:no|not|without|never|do\s+not|don't)\b[^,;.!?\n]{0,80}$/iu.test(prefix)) return true;
  }
  return false;
}

/** 只读取完整JSON对象；字段名出现在说明或顶层time不等于每镜合同。 */
function instructionObjects(instruction: string): RecordValue[] {
  const result: RecordValue[] = [];
  let start = -1, depth = 0, quoted = false, escaped = false;
  for (let i = 0; i < instruction.length; i++) {
    const char = instruction[i];
    if (start < 0) { if (char === '{') { start = i; depth = 1; } continue; }
    if (quoted) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') quoted = false; continue; }
    if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try { const value: unknown = JSON.parse(instruction.slice(start, i + 1)); if (record(value)) result.push(value); } catch { /* 非JSON说明不是可证明的逐镜字段合同。 */ }
      start = -1;
    }
  }
  return result;
}
function timedShotShape(value: RecordValue): boolean {
  const items = value.shots ?? value.content;
  if (Array.isArray(items)) return items.length > 0 && items.every(item => record(item) && ('time' in item || 'prompt' in item ? text(item.time) && text(item.prompt) : ['时段', '机位', '空间', '动作', '连续性'].every(key => text(item[key]))));
  if (value.type !== 'object' || !Array.isArray(value.required) || !record(value.properties)) return false;
  const key = 'shots' in value.properties ? 'shots' : 'content', array = value.properties[key];
  if (!value.required.includes(key) || !record(array) || array.type !== 'array' || !record(array.items) || array.items.type !== 'object' || !record(array.items.properties) || !Array.isArray(array.items.required)) return false;
  const properties = array.items.properties, required = array.items.required;
  return [['time', 'prompt'], ['时段', '机位', '空间', '动作', '连续性']].some(keys => keys.every(key => required.includes(key) && record(properties[key]) && properties[key].type === 'string'));
}
function hasTimedTextContract(task: AgentTaskDraft): boolean {
  const saved = (task as AgentTaskDraft & { textContract?: AgentTextContract }).textContract;
  const contract = saved ?? (task.data.op === 'custom' ? agentTextContract(task.goal, String(task.data.custom ?? '')) : undefined);
  // 原生分镜输出schema为每一镜必填“时段”；沿用同一合同推断，不复制其标题识别规则。
  if (contract?.kind === 'storyboard') return true;
  return instructionObjects(contract?.instruction ?? String(task.data.custom ?? '')).some(timedShotShape);
}

/** 新计划与总控追加共用；存量任务保留旧合同，不逆向改写旧画布。 */
export function assertAgentStoryboardPlan(tasks: readonly AgentTaskDraft[], resources: { userText?: string; requirementTexts?: readonly string[]; historicalTaskIds?: readonly string[]; mode?: string }): void {
  assertAgentTextDeliverablePlan(tasks, resources);
  if (resources.mode === 'historical') return;
  // 原话及已确认答案优先；规划自产的交付物描述不能把插图需求升级成视频分镜。
  const requirements = resources.userText?.trim() ? resources.userText : (resources.requirementTexts ?? []).join('\n');
  for (const task of tasks) {
    if (task.kind !== 'storyboard' || resources.historicalTaskIds?.includes(task.id)) continue;
    if (requirements && !requestsVideoStoryboard(requirements)) throw Error(`任务 ${task.id} 的storyboard只用于视频分镜；插图、海报或多张图片请改用imageGen，按需使用count或多个图片任务`);
    for (const id of task.dependsOn) {
      const source = tasks.find(candidate => candidate.id === id);
      if (source?.kind === 'llmText' && !hasTimedTextContract(source)) throw Error(`任务 ${task.id} 的上游 ${source.id} 没有每镜时长合同：请使用原生分镜正文合同，或明确输出{"shots":[{"time":"0-5秒","prompt":"完整画面描述"}]}，每镜必须包含time；普通插图改用imageGen`);
    }
  }
}
