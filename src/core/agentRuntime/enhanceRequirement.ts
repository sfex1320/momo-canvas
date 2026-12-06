import { agentDerivedTargetLong } from './derivedCapabilities/legacy';

type ImageSize = { w: number; h: number };
export type AgentEnhanceRequirement = {
  sourceText: string;
  label: string;
  longEdge?: number;
  factor?: number;
  engine?: 'local' | 'vosr';
  inputNodeIds?: readonly string[];
};

const action = /放大|超分|高清增强|提高(?:图片|图像)?分辨率|提升(?:图片|图像)?分辨率|upscal(?:e|ing)|enhanceLocal/iu;
const image = /图片|图像|线稿|原图|照片|海报|封面|截图|帧图|image|picture|photo/iu;
const otherMedia = /视频|影片|电影|音频|video|audio/iu;
const validSize = (size?: ImageSize): size is ImageSize => !!size && Number.isInteger(size.w) && Number.isInteger(size.h) && size.w > 0 && size.h > 0;
const normalize = (text: string) => text.replace(/[０-９Ｋｋ]/g, value => String.fromCharCode(value.charCodeAt(0) - 0xfee0));
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function ordinal(value: string): number {
  if (/^\d+$/.test(value)) return Number(value);
  const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (value === '十') return 10;
  if (value.includes('十')) { const [ten, unit] = value.split('十'); return (ten ? digits[ten] : 1) * 10 + (unit ? digits[unit] : 0); }
  return digits[value] ?? NaN;
}

function sourceIds(text: string, imageNodeIds: readonly string[]): readonly string[] | undefined {
  const ids = imageNodeIds.filter(id => new RegExp(`(^|[^A-Za-z0-9_-])${escaped(id)}(?=$|[^A-Za-z0-9_-])`, 'u').test(text));
  const index = text.match(/第\s*([一二两三四五六七八九十\d]+)\s*(?:张|幅|个)(?:图片|图像|图)?/u);
  if (index) { const id = imageNodeIds[ordinal(index[1]) - 1]; if (id && !ids.includes(id)) ids.push(id); }
  return ids.length ? ids : undefined;
}

function negated(text: string): boolean {
  // “不要付费的本地放大”仍是明确的放大要求，否定费用不能否定动作。
  const subject = text.replace(/(?:不要|不用|无需|不需要|禁止)\s*(?:额外)?付费|(?:不要|别|不能)忘(?:记)?/gu, '');
  return /(?:不要|不用|无需|不需要|禁止|不得|避免|不必|别|不再|不是要)[^，,；;。.!?！？]{0,16}$|不(?:\s|再|进行|使用|采用|将|把|让|对|图片|图像|原图|线稿|照片|海报)*$/u.test(subject);
}

function targetsOtherMedia(text: string, actionIndex?: number): boolean {
  const prefix = actionIndex === undefined ? text : text.slice(0, actionIndex);
  const media = [...prefix.matchAll(/图片|图像|线稿|原图|照片|海报|封面|截图|帧图|image|picture|photo|视频|影片|电影|音频|video|audio/giu)].pop()
    ?? [...text.matchAll(/图片|图像|线稿|原图|照片|海报|封面|截图|帧图|image|picture|photo|视频|影片|电影|音频|video|audio/giu)].pop();
  return !!media && otherMedia.test(media[0]);
}

function requestedEngine(text: string): AgentEnhanceRequirement['engine'] {
  const positive = (pattern: RegExp) => [...text.matchAll(pattern)].some(match => !negated(text.slice(0, match.index).split(/[，,]+/u).pop() ?? ''));
  // “VOSR 本地超分”指本机 ComfyUI 方式，不能误改成 local 算法。
  if (positive(/\bVOSR(?:\s*2(?:\.0)?)?\b/giu)) return 'vosr';
  if (positive(/本地\s*(?:放大|超分|高清增强)|(?:只(?:能)?(?:用|使用)|仅(?:用|使用))\s*本地/gu)) return 'local';
}

/** 只解析用户原话和已登记要求；任务自身goal、摘要及模型假设都不能生成用户约束。 */
export function agentEnhanceRequirements(userText: string | undefined, requirementTexts: readonly string[] = [], imageNodeIds: readonly string[] = []): AgentEnhanceRequirement[] {
  const requirements: AgentEnhanceRequirement[] = [];
  for (const original of [userText ?? '', ...requirementTexts]) {
    const normalized = normalize(original);
    for (const sentence of normalized.split(/[；;。!！?？\n]+/u)) {
      let currentAction = false, currentSource: readonly string[] | undefined;
      // 旧“只用本地”的整句约束保持；VOSR 仅沿本子句/同一来源承接。
      const sentenceEngine = requestedEngine(sentence);
      let engine: AgentEnhanceRequirement['engine'] = sentenceEngine === 'local' ? 'local' : undefined;
      for (const clause of sentence.split(/[，,]+/u)) {
        const match = action.exec(clause), scoped = sourceIds(clause, imageNodeIds);
        if (scoped && currentSource && (scoped.length !== currentSource.length || scoped.some(id => !currentSource!.includes(id)))) engine = sentenceEngine === 'local' ? 'local' : undefined;
        if (scoped) currentSource = scoped;
        engine = requestedEngine(clause) ?? engine;
        if (targetsOtherMedia(clause, match?.index)) { currentAction = false; currentSource = undefined; engine = sentenceEngine === 'local' ? 'local' : undefined; continue; }
        if (match) currentAction = !negated(clause.slice(0, match.index));
        else if (image.test(clause) && !/(?:长边|最长边|目标|输出)/u.test(clause)) currentAction = false;
        if (!currentAction) continue;
        const append = (index: number, requirement: Omit<AgentEnhanceRequirement, 'sourceText' | 'inputNodeIds'>) => {
          if (negated(clause.slice(match?.index ?? 0, index))) return;
          requirements.push({ ...requirement, sourceText: clause.trim(), ...(engine ? { engine } : {}), ...(currentSource ? { inputNodeIds: currentSource } : imageNodeIds.length === 1 ? { inputNodeIds: imageNodeIds } : {}) });
        };
        for (const target of clause.matchAll(/(?<![\d.])(16|8|4)\s*k\b/giu)) {
          const index = target.index!;
          // “4K原图放大2倍”中的4K描述源图；“4K放大图”则是结果规格。
          if (match && index < match.index && !/^\s*(?:放大|超分|高清增强)/u.test(clause.slice(index + target[0].length))) continue;
          append(index, { label: `${target[1]}K`, longEdge: Number(target[1]) * 960 });
        }
        for (const target of clause.matchAll(/(?:长边|最长边|long\s*edge)\s*(?:至少|达到|不少于|不小于|不低于|为|是|[:：=]|of|to)?\s*(\d+)\s*(?:像素|pixels?|px)/giu)) append(target.index!, { label: `长边${target[1]}像素`, longEdge: Number(target[1]) });
        for (const target of clause.matchAll(/(?<![\d.])(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:倍|[x×](?![\d.]))/giu)) {
          if (match && target.index! < match.index) continue;
          const factor = /^\d/u.test(target[1]) ? Number(target[1]) : ordinal(target[1]);
          if (Number.isFinite(factor) && factor > 1) append(target.index!, { label: `${factor}倍`, factor });
        }
      }
    }
  }
  return requirements;
}

/** 与节点同用四舍五入的长边；无法换算时明确要求读取源图，不能猜倍率。 */
export function assertAgentEnhanceRequirement(data: Record<string, unknown>, source: ImageSize | undefined, requirements: readonly AgentEnhanceRequirement[], inputNodeId?: string): void {
  for (const requirement of requirements) {
    if (requirement.inputNodeIds && (!inputNodeId || !requirement.inputNodeIds.includes(inputNodeId))) continue;
    if (requirement.engine && (data.engine ?? 'local') !== requirement.engine) throw Error(requirement.engine === 'vosr'
      ? `用户要求使用 VOSR 2.0 放大到 ${requirement.label}，请用 engine:"vosr"；不能换用其他方式`
      : `用户要求只用本地放大到 ${requirement.label}，请用 engine:"local"；不能换用矢量放大、VOSR、SeedVR2或付费模型`);
    const size = validSize(source) ? source : undefined;
    const preset = requirement.longEdge === 3840 ? '4k' : requirement.longEdge === 7680 ? '8k' : requirement.longEdge === 15360 ? '16k' : undefined;
    const correction = requirement.factor !== undefined ? `请用 factor:${requirement.factor} 或换算后达到要求的 target` : preset ? `请用 target:"${preset}"` : `请用 target:{longEdge:${requirement.longEdge}}`;
    const error = `用户要求放大到 ${requirement.label}，${correction}`;
    if (requirement.factor !== undefined && !size) throw Error(`${error}；须先读取实际源图尺寸再换算`);
    const minimum = requirement.factor !== undefined ? Math.round(Math.max(size!.w, size!.h) * requirement.factor) : requirement.longEdge!;
    if (data.factor !== undefined && !size) throw Error(`${error}；尚未读取实际源图尺寸，不能用倍率猜测输出`);
    const longEdge = data.factor !== undefined ? Math.round(Math.max(size!.w, size!.h) * Number(data.factor)) : agentDerivedTargetLong(data.target);
    if (longEdge < minimum) throw Error(`${error}（计划长边${longEdge}像素，至少需要${minimum}像素）`);
  }
}
