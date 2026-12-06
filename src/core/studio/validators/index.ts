/** 声明式内置校验插件。纯函数，不读取文件、不调用模型，也不执行 Skill 脚本。 */
import { isOfficialH3Prompt, H3_OFFICIAL_FIELDS } from '../h3Official.ts';
import { isOfficialH3BasePrompt } from '../h3AuthoringCore.ts';
import { validateZhAgainstEn } from '../h3BilingualCore.ts';
import { validateMediaPrompt } from '../../mediaPromptRules.ts';

export type H3ValidationInput = {
  executionEn: string;
  reviewZh?: string;
  durationSec: number;
  /** 缺省沿用 Ref2VA；基础模式使用官方三段正文。 */
  promptMode?: 'r2v' | 't2v' | 'i2v' | 'fl2v' | 'l2v';
  /** 实际将投喂的图片数，须由调用方按接力和配方容量裁剪后提供。缺省表示尚未绑定。 */
  pictureCount?: number;
  pictureCapacity?: number;
  supportsFractionalDuration?: boolean;
  videoDurationSec?: number;
  modelNames?: readonly string[];
  /** 可选的单段事实时间线；未提供时以执行正文为时间线。 */
  timeline?: readonly { startMs: number; endMs: number; dialogue?: string }[];
};
export type H3ValidationIssue = {
  validatorId: string;
  ruleId: string;
  severity: 'error' | 'warning';
  message: string;
  line: number;
  section?: string;
  autoFixable: boolean;
};
export type H3ValidatorOptions = { enabled?: Record<string, boolean>; required?: readonly string[] };
export type H3Validator = {
  id: string;
  name: string;
  description: string;
  validate: (input: H3ValidationInput) => H3ValidationIssue[];
};

type Body = { text: string; offset: number; malformed: boolean };
function promptBody(raw: string): Body {
  const starts = [...raw.matchAll(/<<<PROMPT_START>>>/g)], ends = [...raw.matchAll(/<<<PROMPT_END>>>/g)];
  if (!starts.length && !ends.length) return { text: raw.trim(), offset: raw.slice(0, raw.indexOf(raw.trim())).split('\n').length - 1, malformed: false };
  if (starts.length !== 1 || ends.length !== 1 || ends[0].index! < starts[0].index!) return { text: raw.trim(), offset: 0, malformed: true };
  const start = starts[0].index! + starts[0][0].length, before = raw.slice(0, start);
  const inner = raw.slice(start, ends[0].index), leading = inner.length - inner.trimStart().length;
  return { text: inner.trim(), offset: (before + inner.slice(0,leading)).split('\n').length - 1, malformed: false };
}
function body(input: H3ValidationInput): string { return promptBody(input.executionEn).text; }
function isRef(input:H3ValidationInput):boolean { return !input.promptMode || input.promptMode==='r2v'; }
function visualSection(input:H3ValidationInput):string { return isRef(input)?'detailed_description':'integrated_multimodal_description'; }
function section(text: string, name: string): string {
  const re = new RegExp(`^${name}\\s*:[ \\t]*`, 'im'), match = re.exec(text);
  if (!match) return '';
  const rest = text.slice(match.index + match[0].length);
  const next = rest.search(new RegExp(`^(?:${H3_OFFICIAL_FIELDS.join('|')}|integrated_multimodal_description)\\s*:`, 'im'));
  return next < 0 ? rest : rest.slice(0,next);
}
function issue(input: H3ValidationInput, validatorId: string, ruleId: string, message: string, sectionName?: string, needle?: string): H3ValidationIssue {
  const p = promptBody(input.executionEn), text = p.text;
  if (sectionName==='detailed_description') sectionName=visualSection(input);
  let at = needle ? text.indexOf(needle) : -1;
  if (at < 0 && sectionName) at = text.indexOf(sectionName + ':');
  return { validatorId, ruleId, severity: 'error', message, section: sectionName, line: p.offset + text.slice(0, Math.max(0,at)).split('\n').length, autoFixable: true };
}
function numbers(text: string, re: RegExp): number[] { return [...text.matchAll(re)].map(m=>Number(m[1])); }
function unique(values: number[]): number[] { return [...new Set(values)]; }
function continuous(values: number[]): boolean { return values.every((n,i)=>n === i+1); }
function timestamp(value: string): number {
  const m = /^(\d{2}):([0-5]\d)\.(\d{3})$/.exec(value);
  return m ? Number(m[1])*60000 + Number(m[2])*1000 + Number(m[3]) : NaN;
}
type Interval = { start: number; end: number; source: string; index: number; text: string };
function intervals(text: string): Interval[] {
  const hits = [...text.matchAll(/(?:From\s+)?(\d{2}:[0-5]\d\.\d{3})\s*(?:-|–|—|to)\s*(\d{2}:[0-5]\d\.\d{3})/gi)];
  return hits.map((m,i)=>({start:timestamp(m[1]),end:timestamp(m[2]),source:m[0],index:m.index!,text:text.slice(m.index!+m[0].length,hits[i+1]?.index)}));
}
function tags(text: string): string[] { return [...text.matchAll(/<d>\[([A-Za-z][A-Za-z -]*)\]([^<]+)<\/d>/gi)].map(m=>m[2].trim()); }

const structure: H3Validator = {
  id:'h3-structure', name:'H3 官方正文结构', description:'Ref2VA 六段、基础模式三段，官方小节齐全且顺序固定。',
  validate(input) {
    const p=promptBody(input.executionEn), out:H3ValidationIssue[]=[];
    if (p.malformed) out.push(issue(input,'h3-structure','H3-FENCE','提示词围栏必须成对且各出现一次。'));
    if (!(isRef(input)?isOfficialH3Prompt(p.text):isOfficialH3BasePrompt(p.text))) out.push(issue(input,'h3-structure','H3-STRUCTURE',isRef(input)?'Ref2VA 正文必须从 subject_definitions: 开始，且官方六个小节各一次、顺序固定。':'H3 基础模式正文必须从 integrated_multimodal_description: 开始，且官方三个小节各一次、顺序固定。'));
    for (const field of [...H3_OFFICIAL_FIELDS,'integrated_multimodal_description']) {
      if (new RegExp(`^${field}\\s*:`, 'im').test(p.text) && !section(p.text,field).trim()) out.push(issue(input,'h3-structure','H3-EMPTY-SECTION',`${field} 小节内容为空。`,field));
    }
    return out;
  },
};
const subjects: H3Validator = {
  id:'h3-subjects',name:'局部主体与说话人编号',description:'Subject 定义、引用与说话人首次发声顺序从 1 连续。',
  validate(input) {
    const text=body(input), defs=numbers(section(text,'subject_definitions'),/^[ \t]*<Subject\s+(\d+)\s*>/gim), out:H3ValidationIssue[]=[];
    if (unique(defs).length!==defs.length) out.push(issue(input,'h3-subjects','H3-SUBJECT-DUPLICATE','subject_definitions 中存在重复 Subject 定义。','subject_definitions'));
    if (!continuous(unique(defs))) out.push(issue(input,'h3-subjects','H3-SUBJECT-SEQUENCE',`Subject 必须按本段从 1 连续定义，当前为 ${defs.join(', ')}。`,'subject_definitions'));
    const unknown=isRef(input)?unique(numbers(text,/<Subject\s+(\d+)\s*>/gi)).filter(n=>!defs.includes(n)):[];
    if (unknown.length) out.push(issue(input,'h3-subjects','H3-SUBJECT-UNDEFINED',`引用了未定义的 Subject：${unknown.join(', ')}。`,'detailed_description',`<Subject ${unknown[0]}>`));
    const speakers=unique(numbers(text,/\(S(\d+)\)/g)).sort((a,b)=>a-b);
    if (!continuous(speakers)) out.push(issue(input,'h3-subjects','H3-SPEAKER-SEQUENCE','说话人编号须在本段从 (S1) 连续编号。','detailed_description'));
    // 只按实际有声事件分配编号；音色定义中的 S 标记不构成一次发声。
    const detailed=section(text,visualSection(input)), first:number[]=[];
    for (const m of detailed.matchAll(/<d>[\s\S]*?<\/d>/g)) {
      const prefix=detailed.slice(0,m.index), prior=prefix.lastIndexOf('</d>');
      const ids=numbers(prefix.slice(prior<0?0:prior+4),/\(S(\d+)\)/g), spoken=ids[ids.length-1];
      if (spoken!==undefined && !first.includes(spoken)) first.push(spoken);
    }
    if (!continuous(first)) out.push(issue(input,'h3-subjects','H3-SPEAKER-ORDER','说话人须按本段实际首次发声顺序分配 S1、S2 等编号。','detailed_description'));
    return out;
  },
};
const pictures: H3Validator = {
  id:'h3-pictures',name:'实际图片槽',description:'Picture 连续、不超过 9，与配方容量和实际槽位相符。',
  validate(input) {
    const nums=unique(numbers(body(input),/<Picture\s+(\d+)\s*>/gi)).sort((a,b)=>a-b),out:H3ValidationIssue[]=[];
    if (!continuous(nums)) out.push(issue(input,'h3-pictures','H3-PICTURE-SEQUENCE',`Picture 必须从 1 连续编号，当前为 ${nums.join(', ')}。`,'subject_definitions'));
    if (nums.some(n=>n>9)) out.push(issue(input,'h3-pictures','H3-PICTURE-LIMIT','MiniMax H3 每段最多引用 9 张图片。','subject_definitions'));
    if (input.pictureCapacity!==undefined && nums.some(n=>n>input.pictureCapacity!)) out.push(issue(input,'h3-pictures','H3-PICTURE-CAPACITY',`Picture 引用超过当前配方的 ${input.pictureCapacity} 个图片入口。`,'subject_definitions'));
    if (input.pictureCount!==undefined && (nums.length!==input.pictureCount || nums.some(n=>n>input.pictureCount!))) out.push(issue(input,'h3-pictures','H3-PICTURE-SNAPSHOT',`执行稿引用 ${nums.length} 个 Picture，实际参考槽为 ${input.pictureCount} 张（含有效桥接帧）。`,'subject_definitions'));
    return out;
  },
};
const timeline: H3Validator = {
  id:'h3-timeline',name:'毫秒时间线',description:'MM:SS.mmm 区间无空档、无重叠，终点等于片段时长。',
  validate(input) {
    const detailed=section(body(input),visualSection(input)),rows=intervals(detailed),out:H3ValidationIssue[]=[];
    if (!rows.length) return [issue(input,'h3-timeline','H3-TIMELINE-MISSING','缺少毫秒时间区间；使用 MM:SS.mmm-MM:SS.mmm 或 From MM:SS.mmm to MM:SS.mmm。','detailed_description')];
    let cursor=0;
    for (let i=0;i<rows.length;i++) {
      const row=rows[i];
      if (row.start!==cursor || row.end<=row.start) out.push(issue(input,'h3-timeline','H3-TIMELINE-CONTINUITY',`第 ${i+1} 个时间区间须从 ${(cursor/1000).toFixed(3)} 秒开始且终点大于起点，当前 ${row.source}。`,'detailed_description',row.source));
      const expected=input.timeline?.[i];
      if (expected && (row.start!==expected.startMs || row.end!==expected.endMs)) out.push(issue(input,'h3-timeline','H3-TIMELINE-SNAPSHOT',`第 ${i+1} 个时间区间与单段事实时间线不一致。`,'detailed_description',row.source));
      cursor=row.end;
    }
    if (cursor!==Math.round(input.durationSec*1000)) out.push(issue(input,'h3-timeline','H3-TIMELINE-END',`时间线终点为 ${(cursor/1000).toFixed(3)} 秒，应等于片段时长 ${input.durationSec} 秒。`,'detailed_description',rows[rows.length-1].source));
    if (input.timeline && input.timeline.length!==rows.length) out.push(issue(input,'h3-timeline','H3-TIMELINE-COUNT','执行稿时间区间数量与单段事实时间线不一致。','detailed_description'));
    return out;
  },
};
const duration: H3Validator = {
  id:'h3-duration',name:'时长范围与规格',description:'默认 5–14 整数秒；支持小数时严格大于 4、小于 15 秒。',
  validate(input) {
    const d=input.durationSec,out:H3ValidationIssue[]=[];
    if (!Number.isFinite(d) || d<=4 || d>=15 || (!input.supportsFractionalDuration && !Number.isInteger(d))) out.push(issue(input,'h3-duration','H3-DURATION-RANGE',input.supportsFractionalDuration?'H3 片段时长必须严格大于 4 秒且小于 15 秒。':'H3 片段时长必须是 5–14 的整数秒。'));
    if (input.videoDurationSec!==undefined && Math.round(input.videoDurationSec*1000)!==Math.round(d*1000)) out.push(issue(input,'h3-duration','H3-DURATION-SPEC',`片段时长 ${d} 秒与实际视频规格 ${input.videoDurationSec} 秒不一致。`));
    return out;
  },
};
const dialogue: H3Validator = {
  id:'h3-dialogue',name:'双语对白与发声',description:'语言标签、说话人、时间区间对白与中英原文对应。',
  validate(input) {
    const text=body(input),out:H3ValidationIssue[]=[],detailed=section(text,visualSection(input));
    const opened=[...text.matchAll(/<d>/gi)],closed=[...text.matchAll(/<\/d>/gi)],parsed=tags(text);
    if (tags(detailed).length!==parsed.length) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-SECTION',`对白只能放在 ${visualSection(input)} 的实际发声时间区间内。`,'detailed_description'));
    if (opened.length!==parsed.length || closed.length!==parsed.length) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-TAG','对白须使用 <d>[Language]原文</d>，语言方括号禁止填写 [S1]。','detailed_description','<d>'));
    for (const m of detailed.matchAll(/<d>[\s\S]*?<\/d>/g)) {
      const prefix=detailed.slice(0,m.index),prior=prefix.lastIndexOf('</d>');
      if (!/\(S\d+\)/.test(prefix.slice(prior<0?0:prior+4))) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-SPEAKER','每次发声须明确本段说话人 (S1)、(S2) 等。','detailed_description',m[0]));
      const rows=intervals(detailed);
      if (rows.length && !rows.some(row=>row.index<=m.index!)) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-TIMELINE','对白必须位于一个已声明的时间区间内。','detailed_description',m[0]));
    }
    if (input.timeline) {
      const expected=input.timeline.flatMap(row=>(row.dialogue??'').split(/\s*[；;|]\s*/).flatMap(part=>{const hit=/^(S\d+)\s*[:：]\s*(.+)$/.exec(part);return hit?[{speaker:hit[1],text:hit[2].trim()}]:[];}));
      const events=[...detailed.matchAll(/<d>\[([A-Za-z][A-Za-z -]*)\]([^<]+)<\/d>/gi)].map(m=>{
        const prefix=detailed.slice(0,m.index),prior=prefix.lastIndexOf('</d>'),ids=numbers(prefix.slice(prior<0?0:prior+4),/\(S(\d+)\)/g);
        return {speaker:`S${ids[ids.length-1]}`,text:m[2].trim()};
      });
      if (JSON.stringify(expected)!==JSON.stringify(events)) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-SNAPSHOT','执行稿对白与单段事实时间线的对白、说话人或顺序不一致。','detailed_description'));
      const rows=intervals(detailed);
      for (let i=0;i<rows.length;i++) {
        const expectedLines=(input.timeline[i]?.dialogue??'').split(/\s*[；;|]\s*/).flatMap(part=>{const hit=/^S\d+\s*[:：]\s*(.+)$/.exec(part);return hit?[hit[1].trim()]:[];});
        if (JSON.stringify(tags(rows[i].text))!==JSON.stringify(expectedLines)) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-INTERVAL',`第 ${i+1} 个时间区间的对白与事实时间线不一致。`,'detailed_description',rows[i].source));
      }
    }
    if (input.reviewZh!==undefined) {
      const zh=promptBody(input.reviewZh).text;
      for (const problem of validateZhAgainstEn(zh,text).filter(p=>isRef(input)||!p.startsWith('中文稿缺结构小节'))) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-BILINGUAL',problem,'detailed_description'));
      if (!isRef(input)&&!isOfficialH3BasePrompt(zh)) out.push(issue(input,'h3-dialogue','H3-DIALOGUE-BILINGUAL','中文稿须保持 H3 基础模式的官方三段结构。','detailed_description'));
    }
    return out;
  },
};
const language: H3Validator = {
  id:'h3-language',name:'英文执行正文',description:'描述使用英文；原语对白和可见文字保留，参数和内部编号不入正文。',
  validate(input) {
    const text=body(input),out:H3ValidationIssue[]=[];
    // 官方允许原语对白、歌词和可见文字。只豁免明确的 visible text/sign/reads 等画面文字。
    const clean=text.replace(/<d>[\s\S]*?<\/d>/gi,m=>m.replace(/[^\r\n]/g,' ')).replace(/((?:visible text|sign(?:\s+\w+){0,3}|reads|lettering|caption)\s*(?:[:=]|reads|says|displays|shows)?\s*)["“][^"”\n]*["”]/gi,(all:string,prefix:string)=>prefix+' '.repeat(all.length-prefix.length));
    const han=/[\u3400-\u9fff]/.exec(clean);
    if (han) out.push(issue(input,'h3-language','H3-LANGUAGE-ENGLISH','英文执行稿的画面描述含中文；只在原语对白、歌词和明确的画面可见文字中保留原文。',undefined,text.slice(han.index,han.index+1)));
    // 六段 H3 合同天然长于通用画面摘要，复用同源内容规则但不套用摘要 600 字预算。
    for (const problem of validateMediaPrompt(clean,{kind:'video',modelNames:input.modelNames}).filter(p=>!p.startsWith('画面提示词共'))) {
      const lines=clean.split('\n'),line=lines.findIndex(ln=>validateMediaPrompt(ln,{kind:'video',modelNames:input.modelNames}).includes(problem));
      const item=issue(input,'h3-language','H3-MEDIA-CONTENT',problem);
      if (line>=0) item.line=promptBody(input.executionEn).offset+line+1;
      out.push(item);
    }
    if (/\b(?:MiniMax\s+H3|kimi-code\/|gpt-\d[\w.-]*|seedance(?:[- ]\d[\w.-]*)?)\b/i.test(clean)) out.push(issue(input,'h3-language','H3-MODEL-NAME','执行正文包含模型名称；请移到模型或配方设置。'));
    return out;
  },
};

export const H3_VALIDATORS: readonly H3Validator[] = [structure,subjects,pictures,timeline,duration,dialogue,language];
/** Skill 的 required 声明覆盖项目的关闭开关，未知名称仅报告提醒。 */
export function validateH3Segment(input:H3ValidationInput,options:H3ValidatorOptions={}):H3ValidationIssue[] {
  const required=new Set(options.required??[]),known=new Set(H3_VALIDATORS.map(v=>v.id)),out:H3ValidationIssue[]=[];
  for (const name of required) if (!known.has(name)) out.push({validatorId:name,ruleId:'H3-VALIDATOR-UNKNOWN',severity:'warning',message:`Skill 声明了未知校验器「${name}」，已忽略。`,line:1,autoFixable:false});
  for (const v of H3_VALIDATORS) if (options.enabled?.[v.id]!==false || required.has(v.id)) out.push(...v.validate(input));
  return out;
}




