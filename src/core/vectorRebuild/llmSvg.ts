import type { ImagePixels } from '../imagePixels';
import { chatCaps } from '../modelMeta';
import { chatStream } from '../services/llm';
import type { ChatMsg, LlmSvgConfig, LlmSvgRoundReport, ModelCard } from '../types';
import { auditSvg } from './svgAudit';

export { normalizeLlmSvgConfig, estimateLlmSvgCost } from './draft';

type Size = { width: number; height: number };
type DiffRegion = { x0: number; y0: number; x1: number; y1: number; error: number };
type Usage = { ok: boolean; inTok: number; outTok: number; durMs: number };
type ChatFn = (card: ModelCard, messages: ChatMsg[], opts: NonNullable<Parameters<typeof chatStream>[2]>) => Promise<{ text: string; reasoning?: string; usage?: Partial<Usage> }>;
type SharedParams = {
  card: ModelCard;
  sourcePixels: ImagePixels;
  signal: AbortSignal;
  onProgress: (message: string) => void;
  chatFn?: ChatFn;
  onUsage?: (usage: Usage) => void;
  textRemoved?: boolean;
};
type Evaluation = { renderedPixels: ImagePixels; rmse: number; edgeIou: number; alphaIou: number; topDiffRegions: DiffRegion[] };
type Result = Omit<Evaluation, 'topDiffRegions'> & { svg: string; rounds: LlmSvgRoundReport[] };

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_BYTES = 2 * 1024 * 1024;
const encoder = new TextEncoder();

export function extractDominantPalette(pixels: ImagePixels, maxColors = 10): Array<{ hex: string; ratio: number }> {
  const bins = new Float64Array(32768 * 4);
  let total = 0;
  for (let index = 0; index < pixels.data.length; index += 4) {
    const red = pixels.data[index], green = pixels.data[index + 1], blue = pixels.data[index + 2], weight = pixels.data[index + 3];
    if (weight < 16) continue;
    const bin = (((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3)) * 4;
    bins[bin] += weight;
    bins[bin + 1] += red * weight;
    bins[bin + 2] += green * weight;
    bins[bin + 3] += blue * weight;
    total += weight;
  }
  type Color = { weight: number; rgb: number[] };
  const colors: Color[] = [];
  for (let bin = 0; bin < bins.length; bin += 4) {
    const weight = bins[bin];
    if (weight) colors.push({ weight, rgb: [bins[bin + 1], bins[bin + 2], bins[bin + 3]].map(value => value / weight) });
  }
  const merged: Color[] = [];
  for (const color of colors.sort((left, right) => right.weight - left.weight)) {
    let nearest: Color | undefined;
    let threshold = 400;
    for (const other of merged) {
      const distance = (other.rgb[0] - color.rgb[0]) ** 2 + (other.rgb[1] - color.rgb[1]) ** 2 + (other.rgb[2] - color.rgb[2]) ** 2;
      if (distance < threshold) { nearest = other; threshold = distance; }
    }
    if (!nearest) merged.push(color);
    else {
      const combined = nearest.weight + color.weight;
      nearest.rgb = nearest.rgb.map((value, channel) => (value * nearest.weight + color.rgb[channel] * color.weight) / combined);
      nearest.weight = combined;
    }
  }
  return merged.sort((left, right) => right.weight - left.weight).slice(0, Math.max(0, maxColors)).map(({ rgb, weight }) => ({
    hex: '#' + rgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join(''), ratio: weight / total,
  }));
}

function sized(size: Size, limit: number): Size {
  const scale = Math.min(1, limit / Math.max(size.width, size.height));
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}

function canvas(size: Size) {
  const surface = document.createElement('canvas');
  surface.width = size.width;
  surface.height = size.height;
  const context = surface.getContext('2d');
  if (!context) throw new Error('无法创建矢量对照画布');
  return { surface, context };
}

function pixelCanvas(pixels: ImagePixels) {
  const { surface, context } = canvas(pixels);
  const image = context.createImageData(pixels.width, pixels.height);
  image.data.set(pixels.data);
  context.putImageData(image, 0, 0);
  return surface;
}

function sample(pixels: ImagePixels, size: Size): ImagePixels {
  if (pixels.width === size.width && pixels.height === size.height) return pixels;
  const { context } = canvas(size);
  context.drawImage(pixelCanvas(pixels), 0, 0, size.width, size.height);
  return context.getImageData(0, 0, size.width, size.height);
}

function grid(context: CanvasRenderingContext2D, size: Size, left: number, top: number, divisions: number, rulers: boolean) {
  const { width, height } = size;
  context.strokeStyle = 'rgba(68,96,131,0.22)';
  context.fillStyle = '#334155';
  context.font = '9px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.beginPath();
  for (let tick = 0; tick <= divisions; tick++) {
    const x = left + width * tick / divisions, y = top + height * tick / divisions;
    context.moveTo(x, top);
    context.lineTo(x, top + height);
    context.moveTo(left, y);
    context.lineTo(left + width, y);
    const label = String(Math.round(1000 * tick / divisions));
    if (rulers) {
      context.fillText(label, x, top - 10);
      context.fillText(label, left - 14, y);
    } else if (tick % 2 === 0) {
      const insetX = Math.min(left + width - 10, Math.max(left + 10, x));
      const insetY = Math.min(top + height - 6, Math.max(top + 6, y));
      if (width >= 100) context.fillText(label, insetX, top + 7);
      if (height >= 60) context.fillText(label, left + 12, insetY + (tick === 0 ? 9 : 0));
    }
  }
  context.stroke();
}

export async function renderGridGuidePng(pixels: ImagePixels, gridDivs = 10): Promise<string> {
  const size = sized(pixels, 1024), border = 28;
  const { surface, context } = canvas({ width: size.width + border * 2, height: size.height + border * 2 });
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, surface.width, surface.height);
  context.drawImage(pixelCanvas(pixels), border, border, size.width, size.height);
  grid(context, size, border, border, Number.isFinite(gridDivs) ? Math.max(1, Math.min(100, Math.floor(gridDivs))) : 10, true);
  return surface.toDataURL('image/png');
}

const shapes = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text']);
const allowed = new Set([...shapes, 'svg', 'g', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'tspan', 'title']);

function hasPaint(element: Element): boolean {
  const inherited = (name: string) => {
    for (let cursor: Element | null = element; cursor; cursor = cursor.parentElement) {
      const value = cursor.getAttribute(name);
      if (value !== null && value !== 'inherit') return value;
    }
    return null;
  };
  const positive = (name: string) => Number.parseFloat(element.getAttribute(name) ?? '0') > 0;
  const nonzero = (name: string) => Number.parseFloat(inherited(name) ?? '1') > 0;
  const tag = element.localName;
  if (element.closest('defs,clipPath,title')) return false;
  for (let cursor: Element | null = element; cursor; cursor = cursor.parentElement) {
    if (Number.parseFloat(cursor.getAttribute('opacity') ?? '1') <= 0) return false;
  }
  const fill = tag !== 'line' && inherited('fill') !== 'none' && nonzero('fill-opacity');
  const stroke = ![null, 'none'].includes(inherited('stroke')) && nonzero('stroke-opacity') && nonzero('stroke-width');
  if (!fill && !stroke) return false;
  if (tag === 'rect') return positive('width') && positive('height');
  if (tag === 'circle') return positive('r');
  if (tag === 'ellipse') return positive('rx') && positive('ry');
  if (tag === 'path') return /[LlHhVvCcSsQqTtAa]/.test(element.getAttribute('d') ?? '');
  if (tag === 'text') return Boolean(element.textContent?.trim());
  if (tag === 'line') return ['x', 'y'].some(axis => Number(element.getAttribute(`${axis}1`)) !== Number(element.getAttribute(`${axis}2`)));
  return (element.getAttribute('points')?.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi)?.length ?? 0) >= (stroke ? 4 : 6);
}

export function extractAndAuditLlmSvg(reply: string, targetSize: Size, options?: { forbidText?: boolean }): { svg: string; elementCount: number; byteLength: number } {
  const cleaned = reply.replace(/<think\b[^>]*>[\s\S]*?<\/think\s*>/gi, '').replace(/^\s*```(?:svg|xml)?\s*$/gim, '');
  const tokens = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/?svg(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'<>])*?>/g;
  let start = -1, depth = 0, raw = '';
  for (const match of cleaned.matchAll(tokens)) {
    if (match[0].startsWith('<!')) continue;
    if (match[0].startsWith('</')) {
      if (!depth) throw new Error('SVG 根元素闭合无效');
      if (--depth === 0) raw = cleaned.slice(start, match.index! + match[0].length);
    } else {
      if (!depth) {
        if (start !== -1) throw new Error('模型必须只输出一个 SVG');
        start = match.index!;
      }
      if (!match[0].endsWith('/>')) depth++;
    }
  }
  if (depth || (start < 0 && /<svg\b/.test(cleaned))) throw new Error('SVG 未完整闭合');
  if (!raw) throw new Error('模型未输出完整的 SVG 图形');
  if (!/^<svg(?:"[^"]*"|'[^']*'|[^"'<>])*?\sxmlns\s*=/.test(raw)) raw = raw.replace(/^<svg\b/, `<svg xmlns="${SVG_NS}"`);
  const audited = auditSvg(raw);
  if (!audited.ok) throw new Error(`SVG 审计未通过：${audited.reason}`);
  const parser = new DOMParser();
  const original = parser.parseFromString(raw, 'image/svg+xml');
  for (const element of original.querySelectorAll('*')) {
    if (!allowed.has(element.localName)) throw new Error(`SVG 不允许元素：${element.tagName}`);
  }
  const doc = parser.parseFromString(audited.svg, 'image/svg+xml');
  const source = doc.documentElement;
  const { width, height } = targetSize;
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) throw new Error('目标尺寸无效');
  const dimension = (name: string, fallback: number) => {
    const value = source.getAttribute(name) ?? '';
    const number = /^\s*(\d+(?:\.\d+)?|\.\d+)(?:px)?\s*$/.test(value) ? Number.parseFloat(value) : fallback;
    return Number.isFinite(number) && number > 0 ? number : fallback;
  };
  const targetBox = [0, 0, width, height];
  const supplied = source.getAttribute('viewBox');
  const sourceBox = supplied == null ? [0, 0, dimension('width', width), dimension('height', height)] : supplied.trim().split(/[\s,]+/).map(Number);
  if (sourceBox.length !== 4 || !sourceBox.every(Number.isFinite) || sourceBox[2] <= 0 || sourceBox[3] <= 0) throw new Error('SVG 的 viewBox 无效');
  let root: Element = source;
  source.removeAttribute('x');
  source.removeAttribute('y');
  source.setAttribute('width', String(width));
  source.setAttribute('height', String(height));
  if (sourceBox.some((value, index) => value !== targetBox[index])) {
    root = doc.createElementNS(SVG_NS, 'svg');
    root.setAttribute('width', String(width));
    root.setAttribute('height', String(height));
    source.setAttribute('viewBox', sourceBox.join(' '));
    source.setAttribute('preserveAspectRatio', 'none');
    doc.replaceChild(root, source);
    root.appendChild(source);
  }
  root.setAttribute('viewBox', targetBox.join(' '));
  const elements = [...root.querySelectorAll('*')];
  if (options?.forbidText && elements.some(element => element.localName === 'text' || element.localName === 'tspan')) {
    throw new Error('局部补画结果不能包含可编辑 text 元素，请将文字改绘为 path 路径轮廓');
  }
  if (!elements.some(element => shapes.has(element.localName) && hasPaint(element))) throw new Error('SVG 至少需要一个可见图形元素');
  const normalized = auditSvg(new XMLSerializer().serializeToString(root));
  if (!normalized.ok) throw new Error(`SVG 规范化后审计未通过：${normalized.reason}`);
  return { svg: normalized.svg, elementCount: elements.length, byteLength: encoder.encode(normalized.svg).length };
}

function abortable<Value>(work: Promise<Value>, signal?: AbortSignal): Promise<Value> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
    if (signal.aborted) cancel();
  });
}

function premultiplied(pixels: ImagePixels): Float32Array {
  const output = new Float32Array(pixels.data.length);
  for (let index = 0; index < output.length; index += 4) {
    const alpha = pixels.data[index + 3] / 255;
    for (let channel = 0; channel < 3; channel++) output[index + channel] = pixels.data[index + channel] * alpha / 255;
    output[index + 3] = alpha;
  }
  return output;
}

function pixelError(source: Float32Array, rendered: Float32Array, index: number): number {
  let squared = 0;
  for (let channel = 0; channel < 4; channel++) squared += (source[index + channel] - rendered[index + channel]) ** 2;
  return squared / 4;
}

function edge(data: Float32Array, width: number, height: number, x: number, y: number): boolean {
  const left = Math.max(0, x - 1), right = Math.min(width - 1, x + 1);
  const top = Math.max(0, y - 1), bottom = Math.min(height - 1, y + 1);
  for (let channel = 0; channel < 4; channel++) {
    const dx = data[(y * width + right) * 4 + channel] - data[(y * width + left) * 4 + channel];
    const dy = data[(bottom * width + x) * 4 + channel] - data[(top * width + x) * 4 + channel];
    if (dx * dx + dy * dy > 0.0144) return true;
  }
  return false;
}

export async function evaluateSvgAgainstSource(sourcePixels: ImagePixels, svg: string, signal?: AbortSignal): Promise<Evaluation> {
  signal?.throwIfAborted();
  const size = sized(sourcePixels, 512), { width, height } = size;
  const { context } = canvas(size);
  const audited = auditSvg(svg);
  if (!audited.ok) throw new Error(`无法回渲不安全的 SVG：${audited.reason}`);
  const url = URL.createObjectURL(new Blob([audited.svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await abortable(image.decode().catch(() => { throw new Error('模型 SVG 无法回渲'); }), signal);
    signal?.throwIfAborted();
    context.drawImage(image, 0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
  const renderedPixels = context.getImageData(0, 0, width, height);
  const sourceSample = sample(sourcePixels, size);
  const source = premultiplied(sourceSample), rendered = premultiplied(renderedPixels);
  let squaredError = 0, edgeIntersection = 0, edgeUnion = 0, alphaIntersection = 0, alphaUnion = 0;
  const cells = Array.from({ length: 25 }, () => ({ error: 0, count: 0 }));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const error = pixelError(source, rendered, index);
      squaredError += error;
      const cell = cells[Math.floor(y * 5 / height) * 5 + Math.floor(x * 5 / width)];
      cell.error += Math.sqrt(error);
      cell.count++;
      const sourceEdge = edge(source, width, height, x, y), renderedEdge = edge(rendered, width, height, x, y);
      const sourceAlpha = sourceSample.data[index + 3] > 16, renderedAlpha = renderedPixels.data[index + 3] > 16;
      edgeIntersection += Number(sourceEdge && renderedEdge);
      edgeUnion += Number(sourceEdge || renderedEdge);
      alphaIntersection += Number(sourceAlpha && renderedAlpha);
      alphaUnion += Number(sourceAlpha || renderedAlpha);
    }
  }
  const topDiffRegions = cells.map(({ error, count }, index) => {
    const x0 = index % 5 * 200, y0 = Math.floor(index / 5) * 200;
    return { x0, y0, x1: x0 + 200, y1: y0 + 200, error: count ? error / count : 0 };
  }).filter(region => region.error > 0.06).sort((left, right) => right.error - left.error).slice(0, 3);
  return {
    renderedPixels, topDiffRegions, rmse: Math.sqrt(squaredError / (width * height)),
    edgeIou: edgeUnion ? edgeIntersection / edgeUnion : 1, alphaIou: alphaUnion ? alphaIntersection / alphaUnion : 1,
  };
}

export async function renderComparisonTriptychPng(sourcePixels: ImagePixels, renderedPixels: ImagePixels): Promise<string> {
  const size = sized(sourcePixels, 420), { width, height } = size, header = 26;
  const { surface, context } = canvas({ width: width * 3, height: height + header });
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, surface.width, header);
  context.font = '12px sans-serif';
  context.textAlign = 'center';
  context.fillStyle = '#334155';
  ['原图', '当前 SVG', '红色差异热力图（0–1000 网格）'].forEach((title, index) => context.fillText(title, (index + 0.5) * width, 17, Math.max(1, width - 4)));
  context.drawImage(pixelCanvas(sourcePixels), 0, header, width, height);
  context.drawImage(pixelCanvas(renderedPixels), width, header, width, height);
  const source = premultiplied(sample(sourcePixels, size)), rendered = premultiplied(sample(renderedPixels, size));
  const heat = context.createImageData(width, height);
  for (let index = 0; index < heat.data.length; index += 4) {
    const strength = Math.sqrt(pixelError(source, rendered, index));
    heat.data[index] = 145 + 110 * strength;
    heat.data[index + 1] = heat.data[index + 2] = 145 * (1 - strength);
    heat.data[index + 3] = 95 + 160 * strength;
  }
  context.putImageData(heat, width * 2, header);
  grid(context, size, width * 2, header, 10, false);
  return surface.toDataURL('image/png');
}

function assertVision(card: ModelCard) {
  if (!chatCaps(card).vision) throw new Error('所选对话模型不支持识图，请换用支持视觉的大模型（如 Claude、GPT Codex、Gemini 等）');
}

function thumbnail(pixels: ImagePixels): string {
  const size = sized(pixels, 1024), { surface, context } = canvas(size);
  context.drawImage(pixelCanvas(pixels), 0, 0, size.width, size.height);
  return surface.toDataURL('image/png');
}

function makeSystem(thinking: boolean, textRemoved: boolean, preserveTextAsPaths: boolean): string {
  return [
    '你是矢量绘图工程师。仅输出一个完整闭合的 <svg>，不输出 Markdown、解释、外链或位图。',
    '仅允许 svg/g/defs/linearGradient/radialGradient/stop/clipPath/path/rect/circle/ellipse/line/polyline/polygon/text/tspan/title；禁止 script/style/filter/image/foreignObject/use、事件和外链。',
    '按实际制作件分组，例如 <g id="part-bg" data-part="bg" data-part-role="base"><title>底板</title>…</g>。data-part-role 只允许 base|title|logo|decor|text|custom。',
    '用干净的贝塞尔曲线和真实渐变还原形状，减少碎锚点。保留透明区域，不要添加无关背景。',
    thinking ? '先构思结构、叠放顺序和坐标，再准确输出 SVG。' : '简洁直接输出 <svg>，不要输出思考过程。',
    preserveTextAsPaths ? '原图文字一并绘制为矢量路径，不使用 text。' : textRemoved ? '输入已去字，只画图形，不补画或输出文字。' : '保留原图中应保留的文字。若使用 text，必须是 svg 的直接子元素，位置写在其 tspan 的 x/y 上，填充为六位 HEX。',
  ].join('\n');
}

async function drawRound(params: SharedParams, round: number, maxRounds: number, size: Size, system: string, thinking: boolean, message: ChatMsg, forbidText = false) {
  const request = async (messages: ChatMsg[]) => {
    params.signal.throwIfAborted();
    const started = performance.now();
    const controller = new AbortController();
    const cancel = () => controller.abort(params.signal.reason);
    params.signal.addEventListener('abort', cancel, { once: true });
    let outputBytes = 0, previousLength = 0, lastUnit = '', streamedText = '', ok = false, submitted = false;
    let usage: Partial<Usage> | undefined;
    const prefix = `第 ${round}/${maxRounds} 轮 · AI 正在绘制矢量`;
    try {
      params.onProgress(prefix);
      params.signal.throwIfAborted();
      const chat: ChatFn = params.chatFn ?? chatStream;
      submitted = true;
      const result = await abortable(chat(params.card, messages, {
        system, signal: controller.signal,
        ...(thinking ? { enableThinking: true } : { disableThinking: true }),
        ...(params.card.protocol === 'anthropic' ? { maxTokens: 16384 } : {}),
        onText(full) {
          controller.signal.throwIfAborted();
          const appended = full.slice(previousLength);
          if (full.length < previousLength) outputBytes = encoder.encode(full).length;
          else if (appended) outputBytes += encoder.encode(lastUnit + appended).length - encoder.encode(lastUnit).length;
          previousLength = full.length;
          lastUnit = full.slice(-1);
          streamedText = full;
          if (outputBytes > MAX_BYTES) {
            controller.abort(new Error('模型响应超过 2 MB，已中止绘制'));
            controller.signal.throwIfAborted();
          }
          params.onProgress(`${prefix}（已输出 ${(full.length / 1024).toFixed(1)} KB）`);
        },
      }), controller.signal);
      controller.signal.throwIfAborted();
      usage = result.usage;
      streamedText = result.text;
      if (encoder.encode(result.text).length > MAX_BYTES) throw new Error('模型响应超过 2 MB，已中止绘制');
      ok = true;
      return result.text;
    } finally {
      params.signal.removeEventListener('abort', cancel);
      if (submitted) params.onUsage?.({
        ok, inTok: usage?.inTok ?? Math.ceil((system.length + messages.reduce((sum, item) => sum + item.text.length + 1000 * (item.images?.length ?? 0), 0)) / 2),
        outTok: usage?.outTok ?? Math.ceil(streamedText.length / 3), durMs: usage?.durMs ?? Math.round(performance.now() - started),
      });
    }
  };
  const started = performance.now();
  const reply = await request([message]);
  let parsed: ReturnType<typeof extractAndAuditLlmSvg>;
  let repaired = false;
  let note: string | undefined;
  try { parsed = extractAndAuditLlmSvg(reply, size, { forbidText }); }
  catch (error) {
    params.signal.throwIfAborted();
    repaired = true;
    note = error instanceof Error ? error.message : String(error);
    params.onProgress(`第 ${round}/${maxRounds} 轮 · 正在修复 SVG：${note}`);
    const fixed = await request([message, { role: 'assistant', text: reply }, {
      role: 'user', text: `上次输出未通过检查：${note}。请修复并重新输出唯一、完整且闭合的 SVG，不要输出其它内容。`,
    }]);
    try { parsed = extractAndAuditLlmSvg(fixed, size, { forbidText }); }
    catch (repairError) { throw new Error(`SVG 自动修复后仍未通过检查：${repairError instanceof Error ? repairError.message : String(repairError)}`); }
  }
  const evaluation = await evaluateSvgAgainstSource(params.sourcePixels, parsed.svg, params.signal);
  const { rmse, edgeIou, alphaIou } = evaluation;
  const report: LlmSvgRoundReport = {
    round, rmse, edgeIou, alphaIou, elementCount: parsed.elementCount, byteLength: parsed.byteLength,
    elapsedMs: Math.round(performance.now() - started), selected: false, ...(repaired ? { repaired, note } : {}),
  };
  return { svg: parsed.svg, evaluation, report };
}

function resultFrom(best: Awaited<ReturnType<typeof drawRound>>, rounds: LlmSvgRoundReport[]): Result {
  best.report.selected = true;
  const { renderedPixels, rmse, edgeIou, alphaIou } = best.evaluation;
  return { svg: best.svg, rounds, renderedPixels, rmse, edgeIou, alphaIou };
}

function correction(svg: string, regions: DiffRegion[]): string {
  const areas = regions.map(({ x0, y0, x1, y1, error }) => `(${x0}, ${y0})–(${x1}, ${y1})：${(error * 100).toFixed(1)}%`).join('；');
  return `对照原图和三联图，只修正偏差大的部件坐标、形状、颜色及漏画细节，保留其余内容。归一化误差区域：${areas || '暂无显著区域'}。\n当前 SVG：\n${svg}`;
}

export async function runLlmSvgVectorize(params: SharedParams & {
  targetSize: Size; config: LlmSvgConfig; hasTransparency: boolean; isLocalPatch?: boolean;
}): Promise<Result> {
  params.signal.throwIfAborted();
  assertVision(params.card);
  const { config, sourcePixels, targetSize, hasTransparency } = params;
  const preservePaths = Boolean(config.preserveTextAsPaths || params.isLocalPatch);
  const system = makeSystem(config.thinking, !!params.textRemoved, preservePaths);
  const original = thumbnail(sourcePixels);
  const images = [original];
  if (config.gridGuide) images.push(await renderGridGuidePng(sourcePixels));
  const constraints = [
    `目标尺寸 ${targetSize.width} × ${targetSize.height}，使用 viewBox="0 0 ${targetSize.width} ${targetSize.height}"。`,
    params.isLocalPatch ? '本图为局部补画选区，补全缺失内容，并与选区四周边缘自然衔接。' : '',
    config.brief ? `补充要求：${config.brief}` : '',
  ].filter(Boolean).join('\n');
  const palette = config.paletteGuide ? extractDominantPalette(sourcePixels).map(color => `${color.hex}（${(color.ratio * 100).toFixed(1)}%）`).join('、') : '';
  let message: ChatMsg = { role: 'user', images, text: [
    constraints, '语义重绘：去掉明显水印和噪点，补齐遮挡、残缺与应当对称的结构。',
    config.gridGuide ? '第二张图是坐标辅助图，标尺 0–1000 对应目标 viewBox 各轴全长。网格和标尺不属于作品。' : '',
    palette ? `前景主色参考：${palette}。` : '',
  ].filter(Boolean).join('\n') };
  const rounds: LlmSvgRoundReport[] = [];
  let best: Awaited<ReturnType<typeof drawRound>> | undefined;
  let highest = -1;
  for (let round = 1; round <= config.maxRounds; round++) {
    params.signal.throwIfAborted();
    if (best) {
      const comparison = await renderComparisonTriptychPng(sourcePixels, best.evaluation.renderedPixels);
      message = { role: 'user', images: [original, comparison], text: `${constraints}\n${correction(best.svg, best.evaluation.topDiffRegions)}` };
    }
    let current: Awaited<ReturnType<typeof drawRound>>;
    try {
      current = await drawRound(params, round, config.maxRounds, targetSize, system, config.thinking, message, Boolean(params.isLocalPatch));
    } catch (error) {
      if (params.signal.aborted || !best) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      best.report.note = [best.report.note, `第 ${round} 轮精修失败（${reason}），已保留第 ${best.report.round} 轮最佳稿`].filter(Boolean).join('；');
      params.onProgress(`第 ${round}/${config.maxRounds} 轮精修异常，已保留前序最佳稿`);
      break;
    }
    const { rmse, alphaIou, edgeIou } = current.evaluation;
    const score = (edgeIou * 0.65 + (1 - rmse) * 0.35) * (hasTransparency ? 0.5 + 0.5 * alphaIou : 1);
    rounds.push(current.report);
    if (score > highest) { best = current; highest = score; }
  }
  params.signal.throwIfAborted();
  if (!best) throw new Error('没有可采用的 AI 矢量候选');
  return resultFrom(best, rounds);
}

export async function refineLlmSvgWithInstruction(params: SharedParams & {
  svg: string; currentRenderedPixels: ImagePixels; instruction?: string; targetSize?: Size;
  thinking: boolean; hasTransparency?: boolean; preserveTextAsPaths?: boolean;
}): Promise<Result> {
  params.signal.throwIfAborted();
  assertVision(params.card);
  const { sourcePixels, currentRenderedPixels, svg, thinking } = params;
  const size = params.targetSize ?? sourcePixels;
  const before = await evaluateSvgAgainstSource(sourcePixels, svg, params.signal);
  const comparison = await renderComparisonTriptychPng(sourcePixels, currentRenderedPixels);
  const system = makeSystem(thinking, !!params.textRemoved, !!params.preserveTextAsPaths);
  const instruction = params.instruction?.trim();
  const text = instruction ? `按用户要求增量修改当前 SVG，保留未要求修改的部件。用户要求：${instruction}\n当前 SVG：\n${svg}` : correction(svg, before.topDiffRegions);
  const current = await drawRound(params, 1, 1, size, system, thinking, {
    role: 'user', images: [thumbnail(sourcePixels), comparison],
    text: `目标尺寸 ${size.width} × ${size.height}。${params.hasTransparency ? '保留应透明的区域。' : ''}\n${text}`,
  });
  params.signal.throwIfAborted();
  return resultFrom(current, [current.report]);
}
