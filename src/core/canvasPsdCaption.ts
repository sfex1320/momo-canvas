/** 配字的像素来源与原生文字；只读当前画布快照，不调用模型或修改节点。 */
import type { AppNode, PosterFont, PosterText } from './types';
import type { ExportLayer } from './layering';
import type { StickerCaptionInfo } from './stickerCaptionShared';
import type { StickerSplitPixelsResult } from './stickerSplit';
import { loadImg } from './maskCanvas';
import { nodePreviewMedia } from './nodePreview';
import { textRuns } from './poster/export';

type Rect = { left: number; top: number; width: number; height: number };
type Caption = StickerCaptionInfo & { sourceNodeId?: string };
export type CanvasPsdCaptionContext = {
  nodes: AppNode[]; fonts: PosterFont[]; check: () => void;
  splits: Map<string, StickerSplitPixelsResult>;
};
function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('无法创建配字图层');
  return { canvas, ctx };
}
function pixels(image: HTMLImageElement) {
  const c = makeCanvas(image.naturalWidth, image.naturalHeight); c.ctx.drawImage(image, 0, 0);
  return c.ctx.getImageData(0, 0, c.canvas.width, c.canvas.height);
}
function color(value: string | undefined, fallback: string) {
  if (value === undefined) return fallback;
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  if (/^#[\da-f]{3}$/i.test(value)) return '#' + [...value.slice(1)].map(c => c + c).join('');
  throw Error('配字颜色资料不完整，请重新配字后导出');
}
/** 未配字来源必须尺寸相同、框外逐像素相等，且字框内确实有差异。 */
function matchesBase(base: ImageData, current: ImageData, box: Caption['box']) {
  if (base.width !== current.width || base.height !== current.height) return false;
  let outside = 0, changed = false;
  for (let y = 0; y < current.height; y++) for (let x = 0; x < current.width; x++) {
    const p = (y * current.width + x) * 4;
    const same = base.data[p + 3] === current.data[p + 3] && (!base.data[p + 3] || base.data[p] === current.data[p] && base.data[p + 1] === current.data[p + 1] && base.data[p + 2] === current.data[p + 2]);
    if (x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h) changed ||= !same;
    else { outside++; if (!same) return false; }
  }
  return outside > 0 && changed;
}
async function cleanSource(node: AppNode, caption: Caption, current: ImageData, context: CanvasPsdCaptionContext): Promise<string | undefined> {
  const raw = typeof node.data.rawSrc === 'string' ? node.data.rawSrc : undefined;
  if (raw && raw !== node.data.src) {
    try { const image = await loadImg(raw); context.check(); if (image.naturalWidth === current.width && image.naturalHeight === current.height && matchesBase(pixels(image), current, caption.box)) return raw; }
    catch { context.check(); /* 无法核实的来源不能当成干净底图。 */ }
  }
  const source = context.nodes.find(n => n.id === caption.sourceNodeId && n.id !== node.id && !n.data.caption), media = source && nodePreviewMedia(source);
  if (!source || media?.kind !== 'image') return undefined;
  try {
    const image = await loadImg(media.src); context.check();
    if (image.naturalWidth > 8192 || image.naturalHeight > 8192 || image.naturalWidth * image.naturalHeight > 24_000_000) return undefined;
    const split = node.data.stickerSplit as import('./types').StickerSplitInfo | undefined;
    if (!split) return image.naturalWidth === current.width && image.naturalHeight === current.height && matchesBase(pixels(image), current, caption.box) ? media.src : undefined;
    const group = context.nodes.find(n => n.id === node.parentId), order = group?.data.storyOrder;
    const preset = source.data.gridPresetId, n = preset === 'sticker9' ? 3 : preset === 'sticker16' ? 4 : Array.isArray(order) ? Math.sqrt(order.length) : 0;
    if (![3, 4].includes(n) || !Number.isInteger(split.index) || !split.rect || !split.offset) return undefined;
    const key = `${source.id}:${n}:${split.background}:${split.keyColor ?? ''}`;
    let result = context.splits.get(key);
    if (!result) {
      const { splitStickerPixels } = await import('./stickerSplit'); context.check();
      result = splitStickerPixels(pixels(image), { n, background: split.background, keyColor: split.keyColor }); context.check();
      if (context.splits.size >= 2) context.splits.delete(context.splits.keys().next().value!);
      context.splits.set(key, result);
    }
    const cell = result.cells[split.index!];
    if (!cell || result.method !== split.method || ['x', 'y', 'w', 'h'].some(k => cell.rect[k as keyof typeof cell.rect] !== split.rect![k as keyof typeof cell.rect]) || cell.offset.x !== split.offset.x || cell.offset.y !== split.offset.y) return undefined;
    const c = makeCanvas(cell.width, cell.height), data = c.ctx.createImageData(cell.width, cell.height); data.data.set(cell.data);
    if (!matchesBase(data, current, caption.box)) return undefined;
    c.ctx.putImageData(data, 0, 0); return c.canvas.toDataURL('image/png');
  } catch { context.check(); return undefined; }
}

/** 旧稿没有逐行基线时，以记录的字框和真实字体测量恢复两行以内的排字。 */
function captionLines(caption: Caption, ctx: CanvasRenderingContext2D, fontFamily: string, bold: boolean, stroke: number) {
  if (caption.lines?.length && caption.lines.length <= 2 && caption.lines.every(l => typeof l.text === 'string' && [l.x, l.y, l.width].every(Number.isFinite)) && caption.lines.map(l => l.text).join('') === caption.text.replace(/\r?\n/g, '')) return caption.lines;
  ctx.font = `${bold ? 700 : 400} ${caption.fontSize}px "${fontFamily.replace(/["\\\r\n]/g, '')}"`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const measure = (text: string) => { const m = ctx.measureText(text); return { text, width: m.width, left: Math.min(0, -m.actualBoundingBoxLeft), right: Math.max(m.width, m.actualBoundingBoxRight), ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent }; };
  let rows = caption.text.replace(/\r\n?/g, '\n').split('\n').map(measure);
  const chars = [...caption.text], pad = caption.fontSize * stroke / 2 + 1;
  if (rows.length === 1 && rows[0].right - rows[0].left + pad * 2 > caption.box.w + 1 && chars.length > 1) {
    let best = Infinity;
    for (let i = 1; i < chars.length; i++) {
      const pair = [measure(chars.slice(0, i).join('')), measure(chars.slice(i).join(''))], score = Math.max(...pair.map(r => r.right - r.left)) + Math.abs(pair[0].width - pair[1].width) * .001;
      if (score < best) { best = score; rows = pair; }
    }
  }
  const gap = caption.fontSize * .18, h = rows.reduce((sum, r) => sum + r.ascent + r.descent, 0) + gap * (rows.length - 1);
  let y = caption.box.y + (caption.box.h - h) / 2;
  return rows.map(r => { const line = { text: r.text, x: caption.box.x + (caption.box.w - (r.right - r.left)) / 2 - r.left, y: y + r.ascent, width: r.width }; y = line.y + r.descent + gap; return line; });
}

export async function collectCanvasPsdCaption(node: AppNode, image: HTMLImageElement, rect: Rect, output: { width: number; height: number }, name: string, context: CanvasPsdCaptionContext): Promise<{ baseSrc?: string; layer: ExportLayer; notices: string[] }> {
  context.check();
  const caption = node.data.caption as Caption, { box } = caption;
  if (typeof caption.text !== 'string' || !caption.text.trim() || [...caption.text.replace(/\n/g, '')].length > 40 || caption.text.split('\n').length > 2 || typeof caption.fontUsed !== 'string' || !caption.fontUsed.trim() || caption.fontUsed.length > 160 || /["\\\u0000-\u001f\u007f,;{}]/u.test(caption.fontUsed) || !box || ![box.x, box.y, box.w, box.h, caption.fontSize].every(Number.isFinite) || caption.fontSize <= 0 || box.x < 0 || box.y < 0 || box.w <= 0 || box.h <= 0 || box.x + box.w > image.naturalWidth || box.y + box.h > image.naturalHeight)
    throw Error('配字位置或字号资料不完整，请重新配字后导出');
  const style = caption.captionStyle ?? 'default', bold = caption.bold ?? true, stroke = caption.strokeWidth ?? (style === 'cartoon' ? .22 : .14);
  if (typeof bold !== 'boolean' || !Number.isFinite(stroke) || stroke < 0 || stroke > .5) throw Error('配字描边资料不完整，请重新配字后导出');
  const fill = color(caption.color, '#ffffff'), outline = color(caption.strokeColor, '#000000');
  const fontKey = String(caption.fontUsed).trim().toLowerCase();
  const exact = context.fonts.filter(f => f.postScriptName.toLowerCase() === fontKey);
  const font = (exact.length ? exact : context.fonts.filter(f => f.family.toLowerCase() === fontKey || f.label.toLowerCase() === fontKey)).sort((a, b) => Math.abs((a.weight ?? 400) - (bold ? 700 : 400)) - Math.abs((b.weight ?? 400) - (bold ? 700 : 400)))[0];
  const fontConfirmed = !!font && context.fonts.filter(f => f.postScriptName === font.postScriptName).length === 1;
  const recovered = await cleanSource(node, caption, pixels(image), context); context.check();
  const knownStyle = !!node.data.stickerSplit || caption.captionStyle !== undefined || [caption.color, caption.strokeColor, caption.strokeWidth, caption.bold].every(v => v !== undefined);
  // 旧手动配字未保存自定义颜色/描边，不能用默认样式替换它已绘制的实际效果。
  const baseSrc = knownStyle ? recovered : undefined;
  const family = font?.family ?? caption.fontUsed, probe = makeCanvas(1, 1), lines = captionLines(caption, probe.ctx, family, bold, stroke);
  const sx = rect.width / image.naturalWidth, sy = rect.height / image.naturalHeight;
  const x = rect.left + box.x * sx, y = rect.top + box.y * sy, left = Math.round(x), top = Math.round(y), right = Math.round(x + box.w * sx), bottom = Math.round(y + box.h * sy);
  const first = lines[0], baseline = caption.fontSize, center = first.x + first.width / 2;
  const text: PosterText = { id: `${node.id}:caption`, rawText: caption.text, confirmedText: lines.map(l => l.text).join('\n'), confirmed: true, fontConfirmed,
    fontPostScriptName: font?.postScriptName ?? caption.fontUsed ?? 'MOMO-Font-Unavailable', fontFamily: family, fontWeight: bold ? 700 : 400, fontStyle: font?.style,
    sourceBox: [box.x, box.y, box.w, box.h], sourcePolygon: [], confidence: null, fontSizePx: caption.fontSize,
    lineHeightPx: lines.length > 1 ? lines[1].y - first.y : caption.fontSize * 1.18, letterSpacingPx: 0, color: fill, align: 'center', rotationDeg: 0, baselinePx: baseline,
    transform: [sx, 0, 0, sy, rect.left + center * sx, rect.top + (first.y - baseline) * sy], mode: 'editable' };
  const c = makeCanvas(Math.max(1, Math.ceil(box.w)), Math.max(1, Math.ceil(box.h)));
  if (!fontConfirmed) {
    // 缺字体现时保存已有字框的实际像素，不用别的字体冒充原配字。
    c.ctx.drawImage(image, box.x, box.y, box.w, box.h, 0, 0, c.canvas.width, c.canvas.height);
  } else {
    if (typeof document.fonts?.load === 'function') await document.fonts.load(`${bold ? 700 : 400} ${caption.fontSize}px "${family.replace(/["\\\r\n]/g, '')}"`, caption.text);
    context.check(); c.ctx.font = `${bold ? 700 : 400} ${caption.fontSize}px "${family.replace(/["\\\r\n]/g, '')}"`; c.ctx.textAlign = 'center'; c.ctx.textBaseline = 'alphabetic';
    c.ctx.fillStyle = fill; c.ctx.strokeStyle = outline; c.ctx.lineWidth = caption.fontSize * stroke; c.ctx.lineJoin = 'round';
    for (const run of textRuns(text)) { const tx = center - box.x + run.x, ty = first.y - box.y + run.y; if (stroke > 0) c.ctx.strokeText(run.text, tx, ty); c.ctx.fillText(run.text, tx, ty); }
  }
  const notices = baseSrc ? [] : [`「${name}」：该表情的配字已画进图片，额外提供${fontConfirmed ? '可编辑文字' : '位图配字'}层（默认隐藏），可在 PS 中隐藏原图配字区后显示该层。`];
  if (recovered && !knownStyle) notices[0] += '旧配字未保存颜色和描边资料，已保留图片中的原配字。';
  if (baseSrc && !fontConfirmed) notices.push(`「${name}」：缺少原配字字体，配字层保留原配字区位图。`);
  if (baseSrc && Math.abs(sx - sy) > 1e-5 && stroke > 0) notices.push(`「${name}」：图片横纵缩放不同，PS 文字描边使用平均厚度。`);
  return { baseSrc, layer: { name: `${name} · 配字`, src: c.canvas.toDataURL('image/png'), box: [left / output.width, top / output.height, Math.max(1, right - left) / output.width, Math.max(1, bottom - top) / output.height],
    hidden: !baseSrc, posterText: text, textFauxBold: bold && (font?.weight ?? 400) < 600, ...(stroke > 0 ? { textStroke: { color: outline, width: caption.fontSize * stroke * (sx + sy) / 2 } } : {}) }, notices };
}
