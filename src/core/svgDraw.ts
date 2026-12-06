/** 对话模型直接绘制静态矢量；不读取配置或 Store，模型请求由调用方注入。 */
import { sanitizeSvg } from './sanitizeSvg';
import { normalizeSvgDrawBrief } from './svgDrawInput';

export type SvgDrawInput = { brief: string; size?: string; aspect?: string; style?: string; palette?: string; baseSvg?: string };
export type SvgDrawResult = { svg: string; width: number; height: number; elementCount: number; groups: string[]; byteLength: number; summary: string };
type SvgDrawMessage = { role: 'system' | 'user' | 'assistant'; content: string };
type SvgDrawOptions = { signal?: AbortSignal };
const MAX_BYTES = 512 * 1024, MAX_ELEMENTS = 3000, MAX_DEPTH = 64;
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
const inputFields = ['brief', 'size', 'aspect', 'style', 'palette', 'baseSvg'];
const allowedElements = new Set('svg g defs path rect circle ellipse line polyline polygon text tspan title desc linearGradient radialGradient stop clipPath mask'.split(' '));
const tags = () => /<!--[^]*?-->|<\?[^]*?\?>|<(?:[^>"']|"[^"]*"|'[^']*')*>/g;
const readSize = (text: string) => text.trim().match(/^([1-9]\d{0,3})\s*[x×]\s*([1-9]\d{0,3})$/i)?.slice(1).map(Number);
const readAspect = (text: string) => text.trim().match(/^([1-9]\d{0,3})\s*:\s*([1-9]\d{0,3})$/)?.slice(1).map(Number);

/** 短字段封闭校验；上一版代码来自调用方读取的实际 SVG。 */
export function validateSvgDrawInput(raw: unknown): SvgDrawInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('请用简短文字描述要画的矢量图');
  const data = raw as Record<string, unknown>;
  if (Object.keys(data).some(key => !inputFields.includes(key))) throw Error('矢量绘制参数包含不支持的字段');
  const brief = normalizeSvgDrawBrief(data.brief);
  for (const [key, max, label] of [['style', 80, '风格'], ['palette', 160, '配色'], ['size', 32, '尺寸'], ['aspect', 32, '比例']] as const) {
    const value = data[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > max || /[\u0000-\u001f]|data:[^;]+;base64,/i.test(value))) throw Error(`${label}须为不超过${max}字的简短文字`);
  }
  const size = typeof data.size === 'string' ? readSize(data.size) : undefined;
  const aspect = typeof data.aspect === 'string' ? readAspect(data.aspect) : undefined;
  if (data.size !== undefined && (!size || size.some(value => value > 8192))) throw Error('矢量尺寸请填写1到8192像素的宽高，例如512x512');
  if (data.aspect !== undefined && !aspect) throw Error('矢量比例请填写两个正整数，例如1:1或16:9');
  if (size && aspect && Math.abs(size[0] * aspect[1] / (size[1] * aspect[0]) - 1) > 0.01) throw Error('矢量尺寸与画幅比例不一致，请只保留所需的尺寸或比例');
  if (data.baseSvg !== undefined && (typeof data.baseSvg !== 'string' || !data.baseSvg.trim() || bytes(data.baseSvg) > MAX_BYTES)) throw Error('上一版 SVG 代码不能为空或超过512KB');
  return { ...data, brief } as SvgDrawInput;
}

export function buildSvgDrawMessages(raw: SvgDrawInput): SvgDrawMessage[] {
  const input = validateSvgDrawInput(raw);
  const system = '你直接绘制可编辑矢量图。只输出一个完整的<svg>，不要围栏或说明；必须有viewBox和明确宽高。只用基础形状、path、text、渐变、裁切与分组；按语义分组并给g设置id，例如background、subject、text。尺寸、配色和文字逐项遵守用户要求。文字用通用字体族，可按需转路径。禁止脚本、事件、foreignObject、动画、filter、use、外链图片或字体，以及<image>和feImage。本入口不嵌入参考图片。保持图形简洁，代码不超过512KB、3000个元素、64层嵌套。';
  const requirements = [`绘制要求：${input.brief}`, ...(input.size ? [`尺寸：${input.size}像素`] : []), ...(input.aspect ? [`画幅比例：${input.aspect}`] : []), ...(!input.size && !input.aspect && !input.baseSvg ? ['默认尺寸：512x512像素'] : []), ...(input.style ? [`风格：${input.style}`] : []), ...(input.palette ? [`配色：${input.palette}`] : [])];
  if (input.baseSvg) requirements.push('请在上一版 SVG 基础上修改，只改用户要求涉及的部分，保留其他图形、语义分组、id、尺寸和层次；仍输出完整 SVG。', '上一版 SVG：\n' + input.baseSvg);
  return [{ role: 'system', content: system }, { role: 'user', content: requirements.join('\n') }];
}

/** 围栏和解释文字不属于图形；多份 SVG 不猜测采用哪一份。 */
function extractSvg(reply: string): string {
  if (typeof reply !== 'string' || reply.length > 2 * MAX_BYTES) throw Error('SVG 回复过大，请将代码缩减到512KB以内');
  const start = reply.search(/<svg\b/i);
  if (start < 0) throw Error('回复中没有完整的 SVG，请输出带 viewBox 的矢量图');
  const content = reply.slice(start);
  let depth = 0, end = 0;
  for (const match of content.matchAll(tags())) {
    if (/^<svg\b/i.test(match[0])) { depth++; if (/\/\s*>$/.test(match[0])) depth--; }
    else if (/^<\/svg\s*>$/i.test(match[0])) depth--;
    if (depth === 0) { end = match.index! + match[0].length; break; }
  }
  if (!end) throw Error('SVG 代码没有完整闭合，请输出完整的矢量图');
  if (/<svg\b/i.test(content.slice(end))) throw Error('回复中有多份 SVG，请只输出一份完整图形');
  const svg = content.slice(0, end);
  if (bytes(svg) > MAX_BYTES) throw Error('SVG 代码超过512KB，请减少路径或元素');
  return svg;
}

type XmlTag = { name: string; attrs: Record<string, string>; start: number; end: number; depth: number; closing: boolean; selfClosing: boolean };
const unescapeXml = (text: string) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name]!).replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => String.fromCodePoint(code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code)));
function checkXmlText(text: string): void {
  if (text.includes('<') || /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(text)) throw Error('SVG 文字中有未转义的符号，无法解析');
  for (const match of text.matchAll(/&#(x[\da-f]+|\d+);/gi)) {
    const code = match[1], value = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
    if (!(value === 9 || value === 10 || value === 13 || value >= 32 && value <= 0xd7ff || value >= 0xe000 && value <= 0xfffd || value >= 0x10000 && value <= 0x10ffff)) throw Error('SVG 文字包含不能解析的字符');
  }
}
/** 先核对数量和层级再交给浏览器解析；无 DOMParser 时同样拒绝错配标签。 */
function parseXml(svg: string): XmlTag[] {
  const result: XmlTag[] = [], stack: string[] = [];
  let cursor = 0, elements = 0, roots = 0;
  for (const match of svg.matchAll(tags())) {
    const gap = svg.slice(cursor, match.index); checkXmlText(gap);
    if (!stack.length && gap.trim()) throw Error('SVG 根元素外出现了多余文字，无法解析');
    const tag = match[0], start = match.index!, end = start + tag.length;
    cursor = end;
    if (/^<!--|^<\?/.test(tag)) continue;
    const closing = tag.startsWith('</'), selfClosing = /\/>$/.test(tag);
    const nameMatch = tag.match(/^<\/?([A-Za-z_][\w:.-]*)/);
    if (!nameMatch) throw Error('SVG 标签格式无法解析');
    const name = nameMatch[1], attrs: Record<string, string> = {};
    if (closing) {
      if (!new RegExp(`^<\\/${name}\\s*>$`).test(tag) || stack.pop() !== name) throw Error('SVG 标签没有正确闭合，请检查分组和图形');
    } else {
      if (++elements > MAX_ELEMENTS + 1) throw Error('SVG 超过3000个元素，请简化图形');
      if (stack.length > MAX_DEPTH) throw Error('SVG 嵌套超过64层，请减少分组层级');
      if (!stack.length && (++roots !== 1 || name !== 'svg')) throw Error('SVG 必须只有一个 svg 根元素');
      const body = tag.slice(nameMatch[0].length, -(selfClosing ? 2 : 1));
      let offset = 0;
      const attr = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gy;
      while (offset < body.length) {
        if (!body.slice(offset).trim()) break;
        attr.lastIndex = offset;
        const item = attr.exec(body); if (!item) throw Error('SVG 属性格式无法解析，请给属性值加引号');
        if (Object.prototype.hasOwnProperty.call(attrs, item[1])) throw Error('SVG 属性重复，无法解析');
        const value = item[2] ?? item[3]; checkXmlText(value); attrs[item[1]] = unescapeXml(value);
        offset = attr.lastIndex;
      }
    }
    const depth = stack.length;
    result.push({ name, attrs, start, end, depth, closing, selfClosing });
    if (!closing && !selfClosing) stack.push(name);
  }
  checkXmlText(svg.slice(cursor));
  if (!result.length || stack.length || svg.slice(cursor).trim()) throw Error('SVG 代码不完整，无法解析');
  return result;
}

/** 仅保留本入口承诺的静态基础图形，位图和可递归复用的子树不进入渲染。 */
function restrictElements(svg: string, parsed: XmlTag[]): string {
  let output = '', cursor = 0, hiddenDepth: number | undefined;
  for (const tag of parsed) {
    if (hiddenDepth !== undefined) {
      if (tag.closing && tag.depth === hiddenDepth) { hiddenDepth = undefined; cursor = tag.end; }
      continue;
    }
    output += svg.slice(cursor, tag.start);
    if (!tag.closing && !allowedElements.has(tag.name)) {
      if (!tag.selfClosing) hiddenDepth = tag.depth;
    } else output += svg.slice(tag.start, tag.end);
    cursor = tag.end;
  }
  return output + svg.slice(cursor);
}

function drawingDimensions(root: XmlTag): { width: number; height: number } {
  const box = root.attrs.viewBox?.trim().split(/[\s,]+/).map(Number);
  if (!box || box.length !== 4 || box.some(value => !Number.isFinite(value)) || box[2] <= 0 || box[3] <= 0) throw Error('SVG 缺少有效的 viewBox，请设置四个数字且宽高大于零');
  const length = (value: string | undefined) => value && /^(?:\d+(?:\.\d*)?|\.\d+)(?:px)?$/.test(value.trim()) ? Number(value.trim().replace(/px$/, '')) : undefined;
  const givenWidth = length(root.attrs.width), givenHeight = length(root.attrs.height);
  const width = Math.round(givenWidth ?? (givenHeight ? givenHeight * box[2] / box[3] : box[2]));
  const height = Math.round(givenHeight ?? (givenWidth ? givenWidth * box[3] / box[2] : box[3]));
  if (![width, height].every(value => Number.isFinite(value) && value >= 1 && value <= 8192)) throw Error('SVG 尺寸须在1到8192像素之间，请缩小画幅');
  return { width, height };
}

export async function validateSvgDrawResult(reply: string, options: SvgDrawOptions = {}): Promise<SvgDrawResult> {
  options.signal?.throwIfAborted();
  let svg = sanitizeSvg(extractSvg(reply));
  const original = parseXml(svg);
  svg = restrictElements(svg, original);
  let parsed = parseXml(svg);
  if (typeof DOMParser !== 'undefined') {
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    if (document.querySelector('parsererror') || document.documentElement.localName !== 'svg' || document.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg') throw Error('SVG 格式无法解析，请输出正确闭合的 SVG 代码');
  }
  const { width, height } = drawingDimensions(parsed[0]);
  // 固定固有宽高，防止 viewBox-only 或百分比尺寸在预览中退回浏览器默认的300×150。
  const rootTag = svg.slice(0, parsed[0].end).replace(/\s+(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, '').replace(/(\/?)>$/, ` width="${width}" height="${height}"$1>`);
  svg = rootTag + svg.slice(parsed[0].end);
  const byteLength = bytes(svg); if (byteLength > MAX_BYTES) throw Error('SVG 清洗后超过512KB，请简化代码');
  parsed = parseXml(svg);
  const elementCount = parsed.filter(tag => !tag.closing).length - 1;
  const groups = parsed.filter(tag => !tag.closing && tag.name === 'g').map((tag, index) => tag.attrs.id || `未命名分组${index + 1}`);
  if (!elementCount) throw Error('SVG 是空图，请添加可见的图形');
  options.signal?.throwIfAborted();
  const { rasterizeImageBytes, readImagePixels } = await import('./imagePixels');
  const raster = await rasterizeImageBytes(new TextEncoder().encode(svg), 'image/svg+xml', { signal: options.signal, maxEdge: 256, maxMP: 0.066 });
  const url = URL.createObjectURL(new Blob([new Uint8Array(raster.bytes)], { type: 'image/png' }));
  try {
    const pixels = await readImagePixels(url, { signal: options.signal });
    let visible = 0;
    for (let index = 3; index < pixels.data.length; index += 4) if (pixels.data[index] > 8) visible++;
    if (visible < Math.max(4, Math.ceil(pixels.width * pixels.height / 10000))) throw Error('SVG 几乎没有可见像素，可能是空图、全透明或内容在画幅外');
  } finally { URL.revokeObjectURL(url); }
  options.signal?.throwIfAborted();
  return { svg, width, height, elementCount, groups, byteLength, summary: `矢量 · ${elementCount} 个元素 · ${groups.length} 个分组` };
}

/** 只修正一次无效输出；网络失败、取消和用户要求零重试时不再请求。 */
export async function generateSvgDraw(input: SvgDrawInput, request: (messages: ReturnType<typeof buildSvgDrawMessages>, attempt: number) => Promise<string>, options: SvgDrawOptions & { allowRepair?: boolean } = {}): Promise<SvgDrawResult> {
  const original = buildSvgDrawMessages(input);
  let messages = original;
  for (let attempt = 0; attempt < 2; attempt++) {
    options.signal?.throwIfAborted();
    const reply = await request(messages, attempt);
    options.signal?.throwIfAborted();
    try {
      const result = await validateSvgDrawResult(reply, options);
      const size = input.size ? readSize(input.size) : undefined, aspect = input.aspect ? readAspect(input.aspect) : undefined;
      if (size && (result.width !== size[0] || result.height !== size[1])) throw Error(`SVG 尺寸为${result.width}×${result.height}，请按用户要求改为${size[0]}×${size[1]}`);
      if (aspect && Math.abs(result.width * aspect[1] / (result.height * aspect[0]) - 1) > 0.01) throw Error(`SVG 画幅比例不符，请按用户要求改为${input.aspect}`);
      return result;
    } catch (error) {
      options.signal?.throwIfAborted();
      if (error instanceof DOMException && error.name === 'AbortError' || options.allowRepair === false || attempt === 1) throw error;
      const reason = error instanceof Error ? error.message : 'SVG 无法解析';
      messages = [...original, { role: 'assistant', content: String(reply).slice(0, 24000) }, { role: 'user', content: `SVG 校验未通过：${reason.slice(0, 400)}。只允许这一次自动修正，请保留原绘制要求并重新输出一份完整、有效且有可见内容的 SVG。` }];
    }
  }
  throw Error('SVG 绘制失败，请重新发送绘制要求');
}
