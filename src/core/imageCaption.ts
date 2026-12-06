/** 本地配字：字段校验、字体检测与排版不依赖 store；只有渲染入口读取图片。 */
import { sniffImageBytes } from './services/imageResult';

export const CAPTION_FONTS = [
  { value: 'Microsoft YaHei', label: '微软雅黑' },
  { value: 'SimHei', label: '黑体' },
  { value: 'KaiTi', label: '楷体' },
  { value: 'STXingkai', label: '华文行楷' },
  { value: 'Source Han Sans SC', label: '思源黑体' },
  { value: 'Source Han Sans CN', label: '思源黑体 CN' },
  { value: 'Noto Sans CJK SC', label: 'Noto Sans CJK' },
  { value: 'Noto Sans SC', label: 'Noto Sans 简体中文' },
  { value: 'DengXian', label: '等线' },
  { value: 'SimSun', label: '宋体' },
] as const;
/** 同款字体的英文与中文名称相邻，按角色圆润程度优先选择本机可用者。 */
export const CARTOON_CAPTION_FONTS = [
  { value: 'HYDaBaiTu', label: '汉仪大白兔' }, { value: 'HYDaBaiTuW', label: '汉仪大白兔 W' }, { value: '汉仪大白兔', label: '汉仪大白兔' }, { value: '汉仪大白兔W', label: '汉仪大白兔 W' },
  { value: 'HYPangDunDun', label: '汉仪胖墩墩' }, { value: 'HYPangDunDunW', label: '汉仪胖墩墩 W' }, { value: '汉仪胖墩墩', label: '汉仪胖墩墩' }, { value: '汉仪胖墩墩W', label: '汉仪胖墩墩 W' },
  { value: 'HYPengPengChe', label: '汉仪碰碰车' }, { value: 'HYPengPengCheW', label: '汉仪碰碰车 W' }, { value: '汉仪碰碰车', label: '汉仪碰碰车' }, { value: '汉仪碰碰车W', label: '汉仪碰碰车 W' },
  { value: 'FZKaTong-M19', label: '方正卡通' }, { value: '方正卡通简体', label: '方正卡通简体' }, { value: 'FZYTK', label: '方正姚体' },
  { value: 'ZCOOL KuaiLe', label: '站酷快乐体' }, { value: '站酷快乐体', label: '站酷快乐体' }, { value: 'YouYuan', label: '幼圆' }, { value: '幼圆', label: '幼圆' },
] as const;
export type CaptionStyle = 'default' | 'cartoon';
export type CaptionFontOption = { value: string; label: string; available: boolean };
const validFontName = (font: unknown): font is string => typeof font === 'string' && !!font.trim() && font.length <= 160 && !/["\\\u0000-\u001f\u007f,;{}]/u.test(font);
export const CAPTION_FIELDS = ['text', 'position', 'size', 'color', 'strokeColor', 'strokeWidth', 'font', 'bold', 'captionStyle'] as const;
export type CaptionSpec = {
  text: string; position?: 'bottom' | 'top' | 'center'; size?: 'auto' | number;
  color?: string; strokeColor?: string; strokeWidth?: number; font?: string; bold?: boolean; captionStyle?: CaptionStyle;
};
export type NormalizedCaptionSpec = Required<CaptionSpec>;
const colorSchema = { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' };
export const CAPTION_FIELD_SCHEMAS: Record<typeof CAPTION_FIELDS[number], Record<string, unknown>> = {
  // 单行最多40字；两行总长度最多41个码点（其中一个为换行），不让额外换行占用字数。
  text: { type: 'string', minLength: 1, maxLength: 41, pattern: '^[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*[^\\s\\u0000-\\u0009\\u000b-\\u001f\\u007f][^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$', anyOf: [
    { type: 'string', maxLength: 40, pattern: '^[^\\n\\r]*$' },
    { type: 'string', maxLength: 41, pattern: '^[^\\n\\r]*\\n[^\\n\\r]*$' },
  ] },
  position: { type: 'string', enum: ['bottom', 'top', 'center'] },
  size: { anyOf: [{ type: 'string', const: 'auto' }, { type: 'number', minimum: .06, maximum: .3 }] },
  color: colorSchema, strokeColor: colorSchema,
  strokeWidth: { type: 'number', minimum: 0, maximum: .5 },
  font: { type: 'string', minLength: 1, maxLength: 160, pattern: '^[^"\\\\\\u0000-\\u001f\\u007f,;{}]*[^\\s"\\\\\\u0000-\\u001f\\u007f,;{}][^"\\\\\\u0000-\\u001f\\u007f,;{}]*$' },
  bold: { type: 'boolean' }, captionStyle: { type: 'string', enum: ['default', 'cartoon'] },
};
const hexColor = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** 不裁去空格、不改写内容；Windows 手动换行统一为换行符。 */
export function normalizeCaptionSpec(spec: CaptionSpec): NormalizedCaptionSpec {
  if (!spec || typeof spec !== 'object' || typeof spec.text !== 'string') throw Error('请输入要配上的文字');
  const text = spec.text.replace(/\r\n/g, '\n');
  if (!text.trim()) throw Error('请输入要配上的文字');
  if (text.split('\n').length > 2) throw Error('配字最多两行，请减少换行');
  if (Array.from(text.replace(/\n/g, '')).length > 40) throw Error('配字最多40字，请缩短文字');
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text)) throw Error('文字包含不支持的控制字符，请只使用文字和换行');
  const captionStyle = spec.captionStyle === undefined ? 'default' : spec.captionStyle;
  if (captionStyle !== 'default' && captionStyle !== 'cartoon') throw Error('配字样式请选择默认或卡通');
  const position = spec.position === undefined ? 'bottom' : spec.position;
  if (!['bottom', 'top', 'center'].includes(position)) throw Error('文字位置须选择底部、顶部或居中');
  const size = spec.size === undefined ? 'auto' : spec.size;
  if (size !== 'auto' && (typeof size !== 'number' || !Number.isFinite(size) || size < .06 || size > .3)) throw Error('字号须为自动或短边的6%到30%');
  const color = spec.color === undefined ? '#ffffff' : spec.color, strokeColor = spec.strokeColor === undefined ? '#000000' : spec.strokeColor;
  if (typeof color !== 'string' || typeof strokeColor !== 'string' || !hexColor.test(color) || !hexColor.test(strokeColor)) throw Error('文字和描边颜色须为 #RGB 或 #RRGGBB');
  const strokeWidth = spec.strokeWidth === undefined ? (captionStyle === 'cartoon' ? .22 : .14) : spec.strokeWidth;
  if (typeof strokeWidth !== 'number' || !Number.isFinite(strokeWidth) || strokeWidth < 0 || strokeWidth > .5) throw Error('描边粗细须为字号的0%到50%');
  const font = spec.font === undefined ? 'auto' : spec.font;
  if (!validFontName(font)) throw Error('请选择列表中的本机字体或自动字体');
  const bold = spec.bold === undefined ? true : spec.bold;
  if (typeof bold !== 'boolean') throw Error('粗体须选择开启或关闭');
  return { text, position, size, color, strokeColor, strokeWidth, font, bold, captionStyle };
}
export const validateCaptionSpec = normalizeCaptionSpec;

export type CaptionMetrics = { width: number; actualBoundingBoxLeft?: number; actualBoundingBoxRight?: number; actualBoundingBoxAscent?: number; actualBoundingBoxDescent?: number };
/** font 可以是单一字体名，也可以是检测字体时使用的 CSS 字体序列。 */
export type CaptionMeasure = (text: string, fontSize: number, font: string, bold: boolean) => number | CaptionMetrics;
export type CaptionLine = { text: string; x: number; y: number; width: number };
export type CaptionBox = { x: number; y: number; w: number; h: number };
export type CaptionLayout = { fontUsed: string; fontSize: number; box: CaptionBox; lines: CaptionLine[]; fontFallback?: boolean };
export type CaptionResult = CaptionLayout & { src: string; width: number; height: number };
type Ink = { text: string; width: number; left: number; right: number; ascent: number; descent: number };
const stackFor = (font: string) => font.includes('"') || /^(?:serif|sans-serif|monospace)$/.test(font) ? font : JSON.stringify(font);
export const captionCssFont = (font: string, size: number, bold: boolean) => `${bold ? 700 : 400} ${size}px ${stackFor(font)}`;
/** 共用 Canvas 测宽边界；不使用 document.fonts.check 作为安装证明。 */
export function createCaptionMeasure(ctx?: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D): CaptionMeasure {
  const context = ctx ?? (typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null);
  if (!context) throw Error('当前环境无法测量本机文字');
  return (text, size, font, bold) => {
    context.font = captionCssFont(font, size, bold);
    context.textAlign = 'left'; context.textBaseline = 'alphabetic';
    return context.measureText(text);
  };
}
function measuredWidth(value: number | CaptionMetrics) {
  const width = typeof value === 'number' ? value : value.width;
  if (!Number.isFinite(width) || width < 0) throw Error('文字测量失败，请换一个本机字体');
  return width;
}
/** 候选分别叠在两种兜底字体前测量；度量实际变化才认为可用。 */
function captionFontAvailable(font: string, measure: CaptionMeasure): boolean {
  const probes = ['本地配字收到谢谢老板', 'Wi1lMW 0123456789'];
  return ['monospace', 'serif'].some(fallback => probes.some(text => {
    const actual = measure(text, 32, `${JSON.stringify(font)}, ${fallback}`, false), base = measure(text, 32, fallback, false);
    if (Math.abs(measuredWidth(actual) - measuredWidth(base)) > .01) return true;
    if (typeof actual === 'number' || typeof base === 'number') return false;
    return (['actualBoundingBoxLeft', 'actualBoundingBoxRight', 'actualBoundingBoxAscent', 'actualBoundingBoxDescent'] as const).some(key => typeof actual[key] === 'number' && typeof base[key] === 'number' && Math.abs(actual[key]! - base[key]!) > .01);
  }));
}
/** 同一字体的名称别名只显示一次，保留实际测量可用的名称。 */
function uniqueCaptionFonts(fonts: CaptionFontOption[]): CaptionFontOption[] {
  const names = new Map<string, CaptionFontOption>();
  for (const font of fonts) { const previous = names.get(font.label); if (!previous || !previous.available && font.available) names.set(font.label, font); }
  return [...names.values()];
}
export function getCaptionFonts(measure: CaptionMeasure = createCaptionMeasure()): CaptionFontOption[] {
  return uniqueCaptionFonts([...CAPTION_FONTS, ...CARTOON_CAPTION_FONTS].map(font => ({ ...font, available: captionFontAvailable(font.value, measure) })));
}
/** 复用现有本机字体清单；浏览器或本机环境不可用时保留测量候选列表。 */
export async function listCaptionFonts(signal?: AbortSignal, measure: CaptionMeasure = createCaptionMeasure()): Promise<CaptionFontOption[]> {
  signal?.throwIfAborted();
  const rows = new Map(getCaptionFonts(measure).map(font => [font.value, font]));
  try {
    const { posterFonts } = await import('./services/posterLocal'); signal?.throwIfAborted();
    const inventory = await posterFonts(false, signal); signal?.throwIfAborted();
    const { partFontCoversText, partFontDisplayName } = await import('./partsFontMatch'); signal?.throwIfAborted();
    for (const [index, font] of inventory.entries()) {
      signal?.throwIfAborted();
      if (validFontName(font.family) && !rows.has(font.family) && partFontCoversText(font, '中文配字')) rows.set(font.family, { value: font.family, label: partFontDisplayName(font), available: captionFontAvailable(font.family, measure) });
      // 大量字体分批测量，避免占满编辑界面的一帧。
      if (index % 32 === 31) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  } catch (error) { if (signal?.aborted) throw error; }
  signal?.throwIfAborted();
  return uniqueCaptionFonts([...rows.values()]);
}
export function resolveCaptionFont(font = 'auto', measure: CaptionMeasure = createCaptionMeasure(), captionStyle: CaptionStyle = 'default'): string {
  if (font !== 'auto' && validFontName(font) && captionFontAvailable(font, measure)) return font;
  if (captionStyle === 'cartoon') { const cartoon = CARTOON_CAPTION_FONTS.find(row => captionFontAvailable(row.value, measure)); if (cartoon) return cartoon.value; }
  return CAPTION_FONTS.find(row => captionFontAvailable(row.value, measure))?.value ?? 'sans-serif';
}
function measureInk(text: string, fontSize: number, font: string, bold: boolean, measure: CaptionMeasure): Ink {
  const value = measure(text, fontSize, font, bold), width = measuredWidth(value);
  const metrics = typeof value === 'number' ? {} as CaptionMetrics : value;
  const finite = (n: number | undefined, fallback: number) => n !== undefined && Number.isFinite(n) ? n : fallback;
  return { text, width, left: Math.min(0, -finite(metrics.actualBoundingBoxLeft, 0)), right: Math.max(width, finite(metrics.actualBoundingBoxRight, width)),
    ascent: Math.max(0, finite(metrics.actualBoundingBoxAscent, fontSize * .8)), descent: Math.max(0, finite(metrics.actualBoundingBoxDescent, fontSize * .2)) };
}
/** 纯排版：可注入测宽在 Node 验证，外框包含描边与抗锯齿保护。 */
export function layoutCaption(spec: CaptionSpec, width: number, height: number, measure: CaptionMeasure): CaptionLayout {
  const input = normalizeCaptionSpec(spec);
  if (![width, height].every(v => Number.isSafeInteger(v) && v >= 8) || Math.max(width, height) > 8192 || width * height > 24_000_000) throw Error('图片尺寸须在8到8192像素内，且不超过2400万像素');
  const short = Math.min(width, height), margin = Math.ceil(short * .04), availableWidth = width - margin * 2, availableHeight = height - margin * 2;
  const fontUsed = resolveCaptionFont(input.font, measure, input.captionStyle), manual = input.text.split('\n'), chars = Array.from(input.text);
  const make = (fontSize: number) => {
    const padding = fontSize * input.strokeWidth / 2 + 1;
    const ink = (text: string) => measureInk(text, fontSize, fontUsed, input.bold, measure);
    let rows = manual.map(ink);
    if (manual.length === 1 && chars.length > 1 && rows[0].right - rows[0].left + padding * 2 > availableWidth) {
      let best = Infinity;
      for (let i = 1; i < chars.length; i++) {
        const pair = [ink(chars.slice(0, i).join('')), ink(chars.slice(i).join(''))];
        const score = Math.max(...pair.map(v => v.right - v.left)) + Math.abs(pair[0].width - pair[1].width) * .001;
        if (score < best) { best = score; rows = pair; }
      }
    }
    const gap = fontSize * .18, blockHeight = rows.reduce((sum, v) => sum + v.ascent + v.descent, 0) + gap * (rows.length - 1) + padding * 2;
    const blockWidth = Math.max(...rows.map(v => v.right - v.left)) + padding * 2;
    return { rows, padding, gap, blockHeight, blockWidth, fits: blockWidth <= availableWidth + 1e-7 && blockHeight <= availableHeight + 1e-7 };
  };
  let fontSize = short * (input.size === 'auto' ? .16 : input.size), block = make(fontSize);
  if (!block.fits) {
    let low = .01, high = fontSize;
    if (!make(low).fits) throw Error('图片尺寸太小，无法完整排下文字');
    for (let i = 0; i < 28; i++) { const mid = (low + high) / 2; if (make(mid).fits) low = mid; else high = mid; }
    fontSize = Math.floor(low * 100) / 100; block = make(fontSize);
  }
  const top = input.position === 'top' ? margin : input.position === 'bottom' ? height - margin - block.blockHeight : (height - block.blockHeight) / 2;
  let nextY = top + block.padding;
  const lines = block.rows.map(row => {
    const x = (width - (row.right - row.left)) / 2 - row.left, y = nextY + row.ascent;
    nextY = y + row.descent + block.gap;
    return { text: row.text, x, y, width: row.width };
  });
  const left = Math.max(margin, Math.floor((width - block.blockWidth) / 2 + 1e-7)), right = Math.min(width - margin, Math.ceil((width + block.blockWidth) / 2 - 1e-7));
  const y = Math.max(margin, Math.floor(top + 1e-7)), bottom = Math.min(height - margin, Math.ceil(top + block.blockHeight - 1e-7));
  return { fontUsed, fontSize, box: { x: left, y, w: right - left, h: bottom - y }, lines, ...(input.captionStyle === 'cartoon' ? { fontFallback: (input.font === 'auto' || input.font !== fontUsed) && !CARTOON_CAPTION_FONTS.some(row => row.value === fontUsed) } : {}) };
}

/** 原图保持原尺寸与 Alpha，仅文字外框内会发生变化；不调用模型、不计费。 */
export async function renderCaption(src: string, spec: CaptionSpec, signal?: AbortSignal): Promise<CaptionResult> {
  signal?.throwIfAborted(); const input = normalizeCaptionSpec(spec);
  const raw = /^(data|blob):/i.test(src) ? await (async () => {
    const response = await fetch(src, { signal }); if (!response.ok) throw Error(`读取图片失败 ${response.status}`);
    return { bytes: new Uint8Array(await response.arrayBuffer()), mime: response.headers.get('content-type') ?? 'application/octet-stream' };
  })() : await (await import('./services/assetFiles')).fetchBytes(src);
  signal?.throwIfAborted(); const mime = sniffImageBytes(raw.bytes) ?? raw.mime.split(';')[0].toLowerCase();
  if (mime === 'image/gif') throw Error('动图暂不支持本地配字，可以先转成静态图');
  const { rasterizeImageBytes, imageCanvas, canvasPng } = await import('./imagePixels');
  const { drawCaption } = await import('./imageCaptionPixels'); signal?.throwIfAborted();
  const prepared = await rasterizeImageBytes(raw.bytes, mime, { signal, rejectOversize: true });
  signal?.throwIfAborted(); const url = URL.createObjectURL(new Blob([new Uint8Array(prepared.bytes)], { type: prepared.mime }));
  let canvas: HTMLCanvasElement | undefined;
  try {
    canvas = await imageCanvas(url, { signal, sizeError: '图片过大，请先缩小到长边8192像素、2400万像素以内再配字' });
    signal?.throwIfAborted(); const { width, height } = canvas, layout = drawCaption(canvas, input);
    signal?.throwIfAborted(); const result = await canvasPng(canvas); signal?.throwIfAborted();
    return { ...layout, src: result, width, height };
  } finally { URL.revokeObjectURL(url); if (canvas) canvas.width = canvas.height = 1; }
}
