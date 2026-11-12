import type { AgentGoalDeliverable, AgentRuntimeRun, AgentRuntimeTask } from '../types';
import { isAgentDerivedKind } from './derivedTask';
import { getAgentDerivedCapability } from './derivedCapabilities/index';
import { agentGoalUserText } from './goalSource';

export type FrozenSemanticSection = { id: string; title: string };
export type FrozenSemanticSections = { requested: boolean; sections: FrozenSemanticSection[]; sourceText?: string; deliverableIds: string[]; direction?: 'LR' | 'TB'; unmet: string[]; notes?: string[] };
const normalized = (s: string) => s.normalize('NFKC').replace(/\s/gu, '').toLowerCase();
const quotePairs: Record<string, string> = { '「': '」', '『': '』', '《': '》', '“': '”', '"': '"', "'": "'" };
const unquote = (s: string) => quotePairs[s[0]] === s[s.length - 1] ? s.slice(1, -1).trim() : s.trim();
const empty = (): FrozenSemanticSections => ({ requested: false, sections: [], deliverableIds: [], unmet: [] });

/** 引号内的顿号、和、斜杠属于名字；相邻的成对引号也可分隔名称。 */
function namesIn(text: string): string[] {
  const names: string[] = []; let part = '', close = '', quotedName = false;
  for (const ch of text) {
    if (close) { part += ch; if (ch === close) close = ''; }
    else if (quotePairs[ch]) {
      if (quotedName) { names.push(part.trim()); part = ''; }
      quotedName = !part.trim(); close = quotePairs[ch]; part += ch;
    }
    else if (/[、,，/／和]/u.test(ch)) { names.push(part.trim()); part = ''; quotedName = false; }
    else { part += ch; if (/\S/u.test(ch)) quotedName = false; }
  }
  if (close) throw Error('分区名的引号未闭合');
  names.push(part.trim()); return names;
}
function countOf(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const digits = '零一二三四五六七八九', value = (v: string) => v === '两' ? 2 : digits.indexOf(v);
  if (s.includes('十')) { const [a, b] = s.split('十'); return (a ? value(a) : 1) * 10 + (b ? value(b) : 0); }
  return value(s);
}
function sentenceSections(sourceText: string): FrozenSemanticSections {
  const result = { ...empty(), sourceText }, text = sourceText.replace(/[。；;.!！?？]+$/u, '').trim();
  let body: string | undefined, count: number | undefined, direction: 'LR' | 'TB' | undefined;
  // 两套旧分区已列出具体名称，继续由 semanticCanvasProfile 的历史路径解释。
  const legacyNames = /分区/u.test(text) && (/历史(?:候选|保留内容)/u.test(text) && /剧本/u.test(text) && /交付说明/u.test(text) && /复用[^。\n]{0,20}图片|复用图片/u.test(text) || ['目标', '实际作品', '复用素材', '交付'].every(name => text.includes(name)));
  const listed = text.match(/(?:整理成|整理为|分成|分为)\s*(.+?)\s*([\d一二三四五六七八九十两]+)\s*(?:个)?(分区|栏|列|组)$/u);
  const list = text.match(/(?:分区|分组)\s*[:：]\s*(.+)$/u), columns = text.match(/(?:整理成|整理为|分成|分为)\s*([\d一二三四五六七八九十两]+)\s*(?:个)?(分区|栏|列|行|区|组)\s*[:：]\s*(.+)$/u), by = text.match(/按\s*(.+?)\s*分组$/u);
  if (listed && quotePairs[listed[1].trim()[0]]) {
    body = listed[1].trim(); count = countOf(listed[2]); direction = /栏|列/u.test(listed[3]) ? 'LR' : undefined;
    // 整段引号是列举外壳；逐个名称的引号仍保护名字内的分隔符。
    if (body.indexOf(quotePairs[body[0]], 1) === body.length - 1) body = unquote(body);
  }
  else if (columns) { body = columns[3]; count = countOf(columns[1]); direction = columns[2] === '行' ? 'TB' : /栏|列/u.test(columns[2]) ? 'LR' : undefined; }
  else if (list) body = list[1];
  else if (by) body = by[1];
  else if (/^(?:左侧|左边|左|右侧|右边|右|中间|中|上方|上|下方|下)\s*[:：]/u.test(text)) body = text;
  else if (legacyNames || /按[^。\n]+分区$/u.test(text) || /(?:^|\s)(?:分区|分组)\s+[^、,，/／]+[、,，/／]/u.test(text)) { result.requested = true; result.unmet.push(`分区措辞无法唯一解析：${sourceText}`); return result; }
  else return result;
  result.requested = true;
  try {
    const tokens = namesIn(body);
    // “清晰分区排版”等泛称不声明分区；单个名字也不能虚构第二个分区。
    // 明确数量却缺名字、或列出备选名称，仍按不完整/有歧义的列举拒绝。
    if (tokens.length < 2 && !/\S\s*或\s*\S/u.test(body) && (count === undefined || count < 2) && !legacyNames) return { ...empty(), sourceText };
    const positioned = tokens.map(token => {
      if (quotePairs[token[0]]) return undefined;
      const m = token.match(/^(左侧|左边|左|中间|中部|中|右侧|右边|右|上方|上侧|上|下方|下侧|下)\s*[:：]?\s*(.+)$/u);
      if (!m) return undefined;
      const axis = /左|中|右/u.test(m[1]) ? 'LR' as const : 'TB' as const;
      return { title: unquote(m[2]), axis, rank: /左|上/u.test(m[1]) ? 0 : /中/u.test(m[1]) ? 1 : 2 };
    });
    const hasPositions = positioned.filter(Boolean).length >= 2;
    let titles = tokens.map(unquote);
    if (hasPositions) {
      if (positioned.some(v => !v) || new Set(positioned.map(v => v!.axis)).size !== 1 || new Set(positioned.map(v => v!.rank)).size !== positioned.length) throw Error('方位词混用、缺失或重复');
      const axis = positioned[0]!.axis;
      if (direction && direction !== axis) throw Error('栏/行与方位词方向冲突');
      direction = axis; titles = positioned.map(v => v!).sort((a, b) => a.rank - b.rank).map(v => v.title);
    }
    if (titles.length < 2 || titles.length > 24 || titles.some(t => !t || t.length > 80 || /[:：或]|(?:然后|并且|保持|保留)/u.test(t))) throw Error('须明确列出 2–24 个唯一分区名，附加指令请另起一句');
    if (count !== undefined && count !== titles.length) throw Error('声明的分区数量与名称数量不一致');
    if (new Set(titles.map(normalized)).size !== titles.length) throw Error('分区名称规范化后重复');
    result.sections = titles.map((title, i) => ({ id: `section-${i + 1}`, title }));
    if (direction) result.direction = direction;
  } catch (e) { result.unmet.push(`分区要求有歧义：${sourceText}（${e instanceof Error ? e.message : String(e)}）`); }
  return result;
}

/** 只认冻结清单原文；用户分区优先，补充要点不能覆盖原话或制造额外阻断。 */
export function parseFrozenSemanticSections(run: Pick<AgentRuntimeRun, 'goalSupervisor'>): FrozenSemanticSections {
  const g = run.goalSupervisor, result = empty();
  if (!g?.manifestFrozen) return result;
  let userText = g.originalGoal;
  try { userText = agentGoalUserText(g.originalGoal, g.originalUserGoal); }
  catch (e) { result.unmet.push(`分区原文来源无效：${e instanceof Error ? e.message : String(e)}`); }
  const user: FrozenSemanticSections[] = [], supplement: FrozenSemanticSections[] = [];
  for (const d of g.deliverables) {
    if (typeof d.sourceText !== 'string' || !d.sourceText) continue;
    let offset = g.originalGoal.indexOf(d.sourceText);
    // 同文片段可能只是用户列表的前半截（如少了第三项），优先采用在原文中确实结束的完整片段。
    for (let at = offset; at >= 0; at = g.originalGoal.indexOf(d.sourceText, at + 1)) {
      const tail = g.originalGoal.slice(at + d.sourceText.length);
      if (!tail || /^[\s，,。！？!?；;]/u.test(tail)) { offset = at; break; }
    }
    for (const sentence of d.sourceText.matchAll(/[^。！？!?；;\r\n]+[。！？!?；;]?/gu)) {
      const candidate = sentenceSections(sentence[0].trim());
      if (!candidate.requested) continue;
      result.requested = true; result.deliverableIds.push(d.id);
      if (d.source !== 'original-goal' || offset < 0) { result.unmet.push(`分区来源 ${d.id} 不是冻结的原目标原文`); continue; }
      // full-goal / delivery 可跨越追加边界，须按每个句子的绝对范围判断；同文多次出现优先可证明的用户来源。
      const end = offset + sentence.index + sentence[0].trimEnd().length;
      (end <= userText.length ? user : supplement).push(candidate);
    }
  }
  result.deliverableIds = [...new Set(result.deliverableIds)];
  // 用户本身有歧义时仍阻断，不能用明确的补充句代替；原话无分区才采用补充的严格规则。
  const candidates = user.length ? user : supplement;
  result.unmet.push(...candidates.flatMap(c => c.unmet));
  if (user.length && supplement.length) result.notes = [...new Set(supplement.map(c => `补充执行要点仅作说明，分区以用户原话为准：${c.sourceText}`))];
  const valid = candidates.filter(c => c.sections.length), first = valid[0];
  if (first) {
    const signature = (c: FrozenSemanticSections) => JSON.stringify(c.sections.map(s => normalized(s.title)));
    if (valid.some(c => signature(c) !== signature(first)) || new Set(valid.flatMap(c => c.direction ? [c.direction] : [])).size > 1) result.unmet.push('冻结交付清单含有互相冲突的分区名称、顺序或方向');
    result.sections = first.sections;
    result.sourceText = valid.map(c => c.sourceText!).sort((a, b) => a.length - b.length)[0];
    result.direction = valid.find(c => c.direction)?.direction;
  } else result.sourceText = candidates[0]?.sourceText;
  result.unmet = [...new Set(result.unmet)]; return result;
}

const containsName = (text: string, name: string) => {
  const target = normalized(name), source = normalized(text);
  if (!target) return false;
  if (!/^[a-z0-9_-]+$/u.test(target)) return source.includes(target);
  const escaped = name.normalize('NFKC').trim().toLowerCase().split(/\s+/u).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  return new RegExp(`(^|[^a-z0-9_-])${escaped}($|[^a-z0-9_-])`, 'u').test(text.normalize('NFKC').toLowerCase());
};
/** 来源区只承接本轮任务引用的既有输入图片，不承接任务产物。 */
export const isSemanticSourceSection = (section: FrozenSemanticSection) => /^(?:原图|原稿|源图|原始图|素材|输入|参考图)$/u.test(normalized(section.title));
/** 优先明确交付引用；派生任务无唯一引用时，仅按已知种类匹配分区名。 */
export function mapTaskToSemanticSection(task: Pick<AgentRuntimeTask, 'id' | 'goal' | 'data'> & { kind?: string; deliverable?: unknown }, deliverables: readonly AgentGoalDeliverable[], sections: FrozenSemanticSections) {
  const outputSections = sections.sections.filter(s => !isSemanticSourceSection(s));
  const references = [task.goal, task.deliverable, task.data.deliverable, task.data.deliverableId, ...(Array.isArray(task.data.deliverableIds) ? task.data.deliverableIds : [])].filter((v): v is string => typeof v === 'string');
  const explicit = deliverables.filter(d => references.some(ref => containsName(ref, d.id)));
  const relevant = explicit.length ? explicit : deliverables.filter(d => !sections.deliverableIds.includes(d.id) && references.some(ref => containsName(ref, d.sourceText) || containsName(ref, d.title)));
  const mapped = relevant.map(d => ({ d, matches: outputSections.filter(s => containsName(d.sourceText, s.title)) }));
  const matches = [...new Set(mapped.flatMap(m => m.matches.map(s => s.id)))];
  if (!relevant.length) matches.push(...outputSections.filter(s => references.some(ref => containsName(ref, s.title))).map(s => s.id));
  const ids = [...new Set(matches)];
  const fallback = ids.length !== 1 && task.kind && isAgentDerivedKind(task.kind) ? outputSections.filter(s => (getAgentDerivedCapability(task.kind!)!.sectionPatternFor?.(task.data) ?? getAgentDerivedCapability(task.kind!)!.sectionPattern).test(normalized(s.title))) : [];
  const category = ids.length === 1 ? ids[0] : fallback.length === 1 ? fallback[0].id : 'records';
  return { category, deliverableIds: mapped.filter(m => m.matches.length === 1 && m.matches[0].id === category).map(m => m.d.id), unmet: category === 'records' && ids.length > 1 ? [`任务 ${task.id} 的 goal/deliverable 引用了多个分区，未猜归属`] : [] };
}
