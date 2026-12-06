import type { AgentRuntimeRun, AgentTaskDraft } from '../types';
import { agentRequirementPrefixNegated } from './capabilityDemand';

type TextTask = { id?: string; kind: string; goal: string; data?: Record<string, unknown>; dependsOn?: readonly string[]; inputs?: readonly string[]; nodeId?: string };
export type AgentTextDeliverableRequirement = { id: string; label: string; sourceText: string };
export type AgentTextTaskPurpose = { kind: 'media-prompt' | 'deliverable' | 'text'; label: string };
const TEXT_KINDS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: '故事', pattern: /故事|童话|小说|\bstor(?:y|ies)\b/giu },
  { label: '文案', pattern: /文案|广告词|宣传语|\bcopy(?:writing)?\b/giu },
  { label: '剧本', pattern: /剧本|脚本|\bscripts?\b|\bscreenplays?\b/giu },
  { label: '诗', pattern: /诗歌|诗词|短诗|小诗|(?<!史)诗(?!意|风|般)|\bpoems?\b|\bpoetry\b/giu },
  { label: '标题', pattern: /标题|标语|口号|\btitles?\b|\bheadlines?\b|\bslogans?\b/giu },
  { label: '歌词', pattern: /歌词|\blyrics?\b/giu },
  { label: '文章', pattern: /文章|短文|随笔|\barticles?\b|\bessays?\b/giu },
  { label: '简介', pattern: /简介|介绍文|介绍词|\bintroductions?\b|\bbios?\b/giu },
];
const WRITING = /(?:撰写|编写|创作|改写|续写|写出|写|拟定|拟|起|取|设计|生成|输出|提供|产出|制作|完成|整理|润色)|\b(?:write|create|compose|draft|produce|generate|provide|rewrite)\b/iu;
const TEXT_FIELD_PREFIX = /(?:包含|包括|带有|附带|含有|有|带|含|加上|添加|写上|写明|标注|显示)[^，,；;。.!?！？\n的]{0,32}$/u;
const MEDIA_OUTPUT = /(?:插图|插画|绘图|生图|图片|视频|镜头|分镜)?(?:提示词|画面描述|场景描述|场景画面|视觉描述)|\b(?:image|video|illustration|visual)\s+prompts?\b/iu;
const withoutQuotes = (source: string): string => source.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"(?:\\.|[^"\\])*"/gu, value => ' '.repeat(value.length));
const clausePrefix = (source: string): string => { const clauses = source.split(/[，,；;。.!?！？\n]|但是|但|而是|然后|不过|接着|却/u); return clauses[clauses.length - 1] ?? ''; };
const negated = (prefix: string): boolean => agentRequirementPrefixNegated(prefix) || /\b(?:no|not|without|never|do\s+not|don't)\b[^,;.!?\n]{0,80}$/iu.test(prefix);

/** 只从用户明确提出的写作动作取成品要求；给已有故事配图不新增故事交付。 */
export function agentTextDeliverableRequirements(userText?: string, requirementTexts: readonly string[] = []): AgentTextDeliverableRequirement[] {
  const result: AgentTextDeliverableRequirement[] = [];
  for (const original of [userText, ...requirementTexts].filter((source): source is string => typeof source === 'string' && !!source.trim())) {
    const prose = withoutQuotes(original);
    for (const { label, pattern } of TEXT_KINDS) {
      for (const match of prose.matchAll(new RegExp(pattern.source, pattern.flags))) {
        const prefix = clausePrefix(prose.slice(0, match.index));
        const after = prose.slice(match.index! + match[0].length);
        const writings = [...prefix.matchAll(new RegExp(WRITING.source, 'giu'))], writing = writings[writings.length - 1];
        // “文案要有标题”要求的是整份文案；“有/包含/带”等字段约束不另立成品。
        const fields = TEXT_FIELD_PREFIX.exec(prefix);
        if (fields && (!writing || fields.index >= writing.index!)) continue;
        const actionObject = writing ? prefix.slice(writing.index! + writing[0].length) : prefix;
        // 同一动作已经以剧本等为对象，括号或所属字段不能借用其前面的写作动词。
        if (TEXT_KINDS.some(item => [...actionObject.matchAll(new RegExp(item.pattern.source, item.pattern.flags))].some(parent => !TEXT_FIELD_PREFIX.test(actionObject.slice(0, parent.index)) && /^\s*(?:[（(:：]|的|中|内)/u.test(actionObject.slice(parent.index! + parent[0].length))))) continue;
        if (label === '标题' && /^(?:设计|生成|制作|完成)$/u.test(writing?.[0] ?? '') && /^\s*(?:(?:一|两|二|三|\d+)[张幅个部段]?\s*)?(?:海报|图片|图像|画面|封面|视频)/u.test(actionObject)) continue;
        // 无写作动词时只认整条要求开头的作品名，后续分句可能只是画面或作品内的字段。
        const containerRequest = label !== '标题' && !prose.slice(0, match.index).trim() && /^\s*(?:必须|应该|应当|需要|需|要)?\s*(?:包含|包括|带有|附带|含有|有|带|含)/u.test(after);
        if (!writing && !containerRequest && !/(?:来|给我|需要|想要|要)\s*(?:(?:一|两|二|三|四|五|\d+)[篇首段句个则份]?)?[^，,；;。.!?！？\n]{0,32}$/u.test(prefix)) continue;
        if (negated(prefix) || /(?:根据|依据|参考|基于|沿用|使用|读|核对|检查)[^，,；;。.!?！？\n]{0,32}$/u.test(prefix) && !/(?:再|先|并|然后|接着|请|并且)[^，,；;。.!?！？\n]{0,8}(?:写|创作|编写|输出)/u.test(prefix)) continue;
        // “故事插图”“标题海报”指媒体题材，不能仅凭其中的文字名扩大交付。
        if (/^\s*(?:的\s*)?(?:插图|插画|海报|封面|图片|视频|风格|画面)/u.test(after)) continue;
        if (!result.some(r => r.label === label)) {
          // 交付检查会再次识别sourceText，名词开头的要求须保留使它成立的约束。
          const end = match.index! + match[0].length + (containerRequest ? after.split(/[，,；;。.!?！？\n]/u)[0].length : 0);
          result.push({ id: `text-${TEXT_KINDS.findIndex(item => item.label === label) + 1}`, label, sourceText: original.slice(match.index! - prefix.length, end).trim() });
        }
        break;
      }
    }
  }
  return result;
}

function outputLabels(source: string): string[] {
  const found = TEXT_KINDS.flatMap(item => [...source.matchAll(new RegExp(item.pattern.source, item.pattern.flags))].map(match => ({ label: item.label, index: match.index!, prefix: clausePrefix(source.slice(0, match.index)) })));
  const written = found.filter(item => {
    const sentence = source.slice(0, item.index).split(/[。；;.!?！？\n]/u).pop() ?? '';
    const structuredOutput = /(?:输出|返回|产出|提供)\s*(?:JSON|结构化(?:JSON|正文|对象)?|对象)/iu.test(sentence);
    return !negated(item.prefix) && (WRITING.test(item.prefix) || structuredOutput || [item.label, item.label + '正文', item.label + '成品', item.label + '稿'].some(name => [name, '完整' + name, '独立' + name].includes(source.trim())));
  });
  return [...new Set(written.sort((a, b) => a.index - b.index).map(item => item.label))];
}

/** 判断实际要求输出什么；故事可以供插图取材，不能只凭下游图片把故事误称提示词。 */
export function agentTextTaskPurpose(task: TextTask, tasks: readonly TextTask[] = [], _userText?: string): AgentTextTaskPurpose {
  if (task.kind !== 'llmText') return { kind: 'text', label: '正文' };
  const goal = task.goal.trim(), custom = typeof task.data?.custom === 'string' ? task.data.custom.trim() : '';
  const mediaGoal = MEDIA_OUTPUT.test(goal), mediaInstruction = MEDIA_OUTPUT.test(custom);
  const explicitBody = outputLabels(custom)[0], goalBody = outputLabels(goal)[0];
  // 以加工指令为准，防止仅将任务标题改成“故事”就冒充实际成品。
  const outputOnlyMedia = /(?:只|仅)(?:需|要)?输出[^。；;\n]{0,80}(?:提示词|画面描述|场景描述|visual\s+prompt|image\s+prompt)/iu.test(custom);
  const mediaCommand = /(?:提炼|改写|转换|转成|编写|输出|生成|撰写|整理|写)[^。；;\n]{0,80}(?:提示词|画面描述|场景描述|visual\s+prompt|image\s+prompt)/iu.test(custom);
  const bodyCommand = explicitBody && !(mediaCommand && !/(?:输出|写出|创作|编写)[^。；;\n]{0,35}(?:故事正文|完整故事|文案正文|剧本正文|诗歌正文|标题正文)/u.test(custom));
  if (outputOnlyMedia || mediaGoal && !goalBody || mediaInstruction && mediaCommand && !bodyCommand) return { kind: 'media-prompt', label: '画面描述' };
  const label = explicitBody ?? goalBody;
  if (!label && task.id && tasks.some(consumer => ['imageGen', 'videoGen', 'comfy'].includes(consumer.kind) && consumer.dependsOn?.includes(task.id!) && !String(consumer.data?.prompt ?? '').trim())) return { kind: 'media-prompt', label: '画面描述' };
  return label ? { kind: 'deliverable', label } : { kind: 'text', label: '正文' };
}

/** 规划和总控共用同一产出用途识别；只认真实文字生成任务，静态原话不算成品。 */
export function agentTextDeliverableTaskIds(requirement: AgentTextDeliverableRequirement, tasks: readonly TextTask[], userText?: string): string[] {
  return tasks.filter(task => {
    const purpose = agentTextTaskPurpose(task, tasks, userText);
    const instructionLabels = outputLabels(typeof task.data?.custom === 'string' ? task.data.custom : '');
    const labels = instructionLabels.length ? instructionLabels : outputLabels(task.goal);
    return purpose.kind === 'deliverable' && labels.includes(requirement.label) && typeof task.id === 'string';
  }).map(task => task.id!);
}

/** 只对用户明确说“根据文字配图/视频”的部分要求取材连线，独立资产不扩大到该链。 */
function textBasedMediaTargets(requirement: AgentTextDeliverableRequirement, sources: readonly string[]): Set<string> {
  const targets = new Set<string>(), pattern = TEXT_KINDS.find(item => item.label === requirement.label)!.pattern;
  for (const source of sources) {
    const prose = withoutQuotes(source);
    for (const match of prose.matchAll(new RegExp(pattern.source, pattern.flags))) {
      const prefix = clausePrefix(prose.slice(0, match.index));
      if (negated(prefix) || !/(?:根据|依据|基于|参考|按照|依照|围绕|为|把|将)[^，,；;。.!?！？\n]{0,24}$/u.test(prefix)) continue;
      const after = prose.slice(match.index! + match[0].length, match.index! + match[0].length + 120).split(/[。；;.!?！？\n]|另外|另做|再设计|独立/u)[0];
      const target = /插图|插画|配图|海报|图片|图像|视频|短片|\billustrations?\b|\bimages?\b|\bposters?\b|\bvideos?\b/iu.exec(after)?.[0];
      if (target) targets.add(/插图|插画|配图|illustration/iu.test(target) ? 'illustration' : /海报|poster/iu.test(target) ? 'poster' : /视频|短片|video/iu.test(target) ? 'video' : 'image');
    }
  }
  return targets;
}
function requiresTextSource(task: TextTask, targets: Set<string>): boolean {
  if (task.kind === 'videoGen') return targets.has('video');
  if (!['imageGen', 'creativePreset', 'comfy', 'storyboard'].includes(task.kind)) return false;
  const goal = task.goal;
  if (targets.has('image')) return !/独立[^，,。；;]{0,12}(?:Logo|标志|角色|资产|素材)/iu.test(goal);
  if (targets.has('illustration') && !/\blogo\b|标志|角色卡|角色设定|人物立绘|产品主图/iu.test(goal)) return true;
  return targets.has('poster') && /海报|\bposter/iu.test(goal);
}

/** 新计划检查完整要求；增量只检查新增职责，仍可读取本任务历史文字与取材连线。 */
export function assertAgentTextDeliverablePlan(tasks: readonly AgentTaskDraft[], resources: { userText?: string; requirementTexts?: readonly string[]; historicalTaskIds?: readonly string[]; mode?: string; existingRun?: Pick<AgentRuntimeRun, 'tasks'> }): void {
  if (resources.mode === 'historical') return;
  const existing = resources.existingRun?.tasks ?? [], historicalIds = new Set([...(resources.historicalTaskIds ?? []), ...existing.map(task => task.id)]);
  const added = tasks.filter(task => !historicalIds.has(task.id));
  if (tasks.length > 0 && !added.length) return;
  const all = [...existing.filter(task => !tasks.some(current => current.id === task.id)), ...tasks];
  const addedLabels = new Set(added.flatMap(task => agentTextDeliverableRequirements(task.goal, typeof task.data.custom === 'string' ? [task.data.custom] : []).map(requirement => requirement.label)));
  for (const requirement of agentTextDeliverableRequirements(resources.userText, resources.requirementTexts)) {
    const targets = textBasedMediaTargets(requirement, [resources.userText ?? '', ...(resources.requirementTexts ?? [])]);
    // 已接受的存量计划不因新规则整单失效；新增写作或取材任务仍按其涉及的成品检查。
    if (historicalIds.size && !addedLabels.has(requirement.label) && !added.some(task => requiresTextSource(task, targets))) continue;
    const ids = new Set(agentTextDeliverableTaskIds(requirement, all, resources.userText));
    if (!ids.size) throw Error(`用户要求的${requirement.label}成品缺少实际产出任务：请新增llmText输出${requirement.label}正文，再让图片等下游从该正文取材；原话、提示词与画面描述不能代替文字成品。`);
    const dependsOnText = (task: TextTask, visited = new Set<string>()): boolean => {
      // 图片之间的角色参考不传故事正文；只沿实际文字输出检查取材，完整prompt也不会读取文字上游。
      if (['imageGen', 'videoGen'].includes(task.kind) && String(task.data?.prompt ?? '').trim()) return false;
      const sources = [...(task.dependsOn ?? []).map(id => all.find(candidate => candidate.id === id)), ...(task.inputs ?? []).map(nodeId => all.find(candidate => (candidate as TextTask).nodeId === nodeId))];
      return sources.some(source => {
        if (!source || !['llmText', 'prompt'].includes(source.kind)) return false;
        if (ids.has(source.id)) return true;
        if (visited.has(source.id)) return false;
        visited.add(source.id);
        return dependsOnText(source, visited);
      });
    };
    for (const task of added) {
      if (requiresTextSource(task, targets) && !dependsOnText(task)) throw Error(`用户要求根据${requirement.label}取材，任务 ${task.id} 尚未依赖实际${requirement.label}成品：请把该llmText或从它提炼的画面描述接到下游，不使用原话或独立自拟描述代替。`);
    }
  }
}
