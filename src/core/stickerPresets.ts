import type { StickerBackground, StickerKeyColor } from './stickerSplit';
import { normalizeCaptionSpec } from './imageCaption';
import { validateMediaPrompt } from './mediaPromptRules';

export const STICKER_STYLE_LIMIT = 60;
export const STICKER_SUBJECT_LIMIT = 160;
const STICKER_INPUT_LIMIT = 12000;
const STICKER_PROMPT_LIMIT = 1200;

/** 先检查完整原文再压缩，不能把末尾的链接、控制字符或执行用语裁掉放行。 */
function stickerText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || Array.from(value).length > max) throw Error(`${label}须为不超过${max}字的文字`);
  if (/[\u0000-\u001f\u007f-\u009f]|data:[^,\s]*,/iu.test(value)) throw Error(`${label}只能描述画面，不能包含图片编码、链接格式或控制字符`);
  const issues = validateMediaPrompt(value, { kind: 'template' }).filter(issue => !issue.startsWith('画面提示词共'));
  if (issues.length) throw Error(`${label}：${issues.join('；')}`);
  return value.trim();
}

/** 重复约束按第一次出现保留，句序与其余标点不变。 */
function compactRepeatedClauses(value: string): string {
  const seen = new Set<string>();
  return (value.match(/[^。；;]+[。；;]?/gu) ?? []).filter(clause => {
    const key = clause.replace(/[。；;]$/u, '').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key); return true;
  }).join('');
}

/** 160字是常用外观要求预算；较长的正常描述先去重复，再按原顺序收束。 */
export function normalizeStickerSubject(value?: string): string | undefined {
  if (value === undefined) return undefined;
  const text = stickerText(value, '角色外观与改动要求', STICKER_INPUT_LIMIT);
  if (Array.from(text).length <= STICKER_SUBJECT_LIMIT) return text || undefined;
  return Array.from(compactRepeatedClauses(text)).slice(0, STICKER_SUBJECT_LIMIT).join('').trim() || undefined;
}

export function normalizeStickerStyle(value: string): string {
  return stickerText(value, '表情画风', STICKER_STYLE_LIMIT);
}

/** 同时用于本轮原话与模板字段，避免助手漏写主体时丢失动物要求。 */
export function isAnimalStickerSubject(text: string): boolean {
  return /动物|宠物|猫|狗|柯基|犬|兔|仓鼠|刺猬|狐狸|不(?:要|应|可|能)?拟人化|非拟人|\b(?:pet|dog|cat|corgi|puppy|kitten|canine|feline|animal)\b|\b(?:no|not|without)\s+anthropomorph/iu.test(text);
}

/** 标签只用于本地命名，英文动作说明交给模型；禁止把标签画到图上。 */
export const STICKER_EXPRESSIONS = [
  { label: '开心大笑', description: 'Laugh happily with an open-mouthed smile and joyful eyes.' },
  { label: '比心', description: 'Make a heart gesture with the hands and a warm affectionate smile.' },
  { label: '点赞', description: 'Give an enthusiastic thumbs-up with a confident smile.' },
  { label: '哭泣', description: 'Cry with visible tears and a clearly sorrowful facial expression.' },
  { label: '生气', description: 'Look angry with furrowed eyebrows and a tense, expressive pose.' },
  { label: '震惊', description: 'React in shock with wide eyes and an open mouth.' },
  { label: '害羞', description: 'Look shy and bashful with blushing cheeks and a modest pose.' },
  { label: '疑问', description: 'Look puzzled as if asking a question, with a tilted head and raised eyebrow; no question-mark symbol.' },
  { label: '无语', description: 'Look speechless and unimpressed, with a deadpan face and a restrained shrug.' },
  { label: '困了', description: 'Look sleepy, yawning or rubbing the eyes; no sleep letters or symbols.' },
  { label: '加油', description: 'Cheer enthusiastically with a raised fist and an encouraging smile.' },
  { label: '谢谢', description: 'Show thanks with a grateful smile and a polite bow or hands held together.' },
  { label: 'OK', description: 'Make an OK hand gesture with a cheerful, reassuring smile; do not write the letters.' },
  { label: '再见', description: 'Wave goodbye with an open hand and a friendly smile.' },
  { label: '委屈', description: 'Look hurt and wronged, with watery eyes and a small pout.' },
  { label: '得意', description: 'Look proud and pleased with a playful self-satisfied grin.' },
] as const;

export function isStickerPreset(id: string | undefined): boolean {
  return id === 'sticker9' || id === 'sticker16' || id === 'ai-sticker9' || id === 'ai-sticker16';
}

/** 未指定的位置按原阅读顺序补足，不随机重排表情。 */
export function normalizeStickerExpressions(n: number, expressions?: string[]): string[] {
  if (n !== 3 && n !== 4) throw Error('表情包仅支持9个或16个表情');
  if (expressions !== undefined && (!Array.isArray(expressions) || expressions.length > n * n || expressions.some(value => typeof value !== 'string' || !value.trim() || Array.from(value).length > 40))) throw Error(`表情列表每项须为1–40字，最多${n * n}项`);
  expressions?.forEach(value => stickerText(value, '每格表情动作', 40));
  return Array.from({ length: n * n }, (_, index) => expressions?.[index]?.trim() ?? STICKER_EXPRESSIONS[index].label);
}

/** 缺项不配字；空串有意跳过，其余与手动配字共用40字、最多两行的规则。 */
export function normalizeStickerCaptions(n: number, captions?: string[]): string[] | undefined {
  if (captions === undefined) return undefined;
  if (![3, 4].includes(n) || !Array.isArray(captions) || captions.length > n * n || captions.some(value => typeof value !== 'string')) throw Error(`配字列表须为文字，最多${n * n}项`);
  return Array.from({ length: n * n }, (_, index) => {
    const value = captions[index] ?? '';
    return value === '' ? '' : normalizeCaptionSpec({ text: value }).text;
  });
}

/** 手动模板与创作助手共用；短提示只说明角色、动作和必要的拆分约束。 */
export function buildStickerPrompt(n: number, scene: string, expressions: string[] | undefined, background: StickerBackground, keyColor: StickerKeyColor = '#00FF00', subject?: string): string {
  let labels = normalizeStickerExpressions(n, expressions), identity = normalizeStickerSubject(subject);
  const style = normalizeStickerStyle(scene), animal = isAnimalStickerSubject([subject, style].filter(Boolean).join('，'));
  if (background !== 'transparent' && background !== 'key') throw Error('表情背景请选择透明或纯色去底');
  if (keyColor !== '#00FF00' && keyColor !== '#FF00FF') throw Error('表情去底颜色无效');
  // 主体和画风已带句末标点时直接沿用，避免模板拼出双句号。
  const sentence = (value: string) => /[。！？.!?…]$/u.test(value) ? value : value + '。';
  const render = () => [
    `生成1张1:1方图，隐形${n}×${n}宫格，共${n * n}个卡通表情，从左到右、从上到下排列。`,
    '以参考图的同一角色为准，按主体说明保留或去除外观特征；全套角色比例和画风一致。',
    animal ? '保持动物身体结构与自然四足姿态，不拟人化，爪不当手用。' : '未指定改动的脸型、发型与服装配色保持一致。',
    ...(identity ? [`主体说明：${sentence(identity)}`] : []),
    style ? `画风：${sentence(style)}` : '画风清晰、表情鲜明、线条和配色统一。',
    '每格恰好一个独立表情和完整动作，居中；四周留白至少10%，肢体、毛发、道具不越格，不连接邻格。',
    '不画格线、边框、分隔、文字、字母、数字、标点、水印或拟声字；下面的表情词只用于表演，配字后续在本机添加。',
    background === 'transparent'
      ? '整图背景及角色周围空隙全透明；不画布景、地面、投影或棋盘格。'
      : `整图背景及角色周围空隙统一为纯色${keyColor}；无渐变、纹理、明暗变化、地面、投影或棋盘格；角色细节不用该色。`,
    '每格动作：' + labels.map((label, index) => `${index + 1}.${label}`).join('；'),
  ].join('\n');
  let prompt = render();
  if (Array.from(prompt).length <= STICKER_PROMPT_LIMIT) return prompt;
  // 只缩短发给绘画模型的动作修饰语，逐格原文和本地配字元数据始终保留。
  labels = labels.map(label => label.replace(/轻轻地|缓缓地|慢慢地|十分|非常|特别|自然地|格外|极其|显得|看起来/gu, ''));
  prompt = render();
  if (Array.from(prompt).length <= STICKER_PROMPT_LIMIT) return prompt;
  if (identity) identity = compactRepeatedClauses(identity);
  prompt = render();
  const excess = Array.from(prompt).length - STICKER_PROMPT_LIMIT;
  if (excess > 0 && identity) identity = Array.from(identity).slice(0, Math.max(0, Array.from(identity).length - excess)).join('');
  return render();
}
