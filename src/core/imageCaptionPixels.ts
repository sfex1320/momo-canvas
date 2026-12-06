/** 本地绘字像素边界；按需加载，Worker 只处理准备好的字节。 */
import { captionCssFont, createCaptionMeasure, layoutCaption, normalizeCaptionSpec, type CaptionSpec, type CaptionResult, type NormalizedCaptionSpec, type CaptionLayout } from './imageCaption';
import { canvasPng, checkImageSize, type PixelResource } from './imagePixels';
import { sniffImageBytes } from './services/imageResult';

/** 两种画布共用字体、字框与绘字规则；此处不读取资源或加载原生模块。 */
export function drawCaption(canvas: HTMLCanvasElement | OffscreenCanvas, input: NormalizedCaptionSpec): CaptionLayout {
  const { width, height } = canvas, ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const layout = layoutCaption(input, width, height, createCaptionMeasure(ctx));
  const { box, fontSize, fontUsed } = layout;
  ctx.save();
  try {
    // 字形测量在浏览器间略有差异；限定到完整外框，保证框外像素不受绘字影响。
    ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.font = captionCssFont(fontUsed, fontSize, input.bold); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = input.color; ctx.strokeStyle = input.strokeColor; ctx.lineWidth = fontSize * input.strokeWidth; ctx.lineJoin = 'round';
    for (const line of layout.lines) { if (input.strokeWidth > 0) ctx.strokeText(line.text, line.x, line.y); ctx.fillText(line.text, line.x, line.y); }
  } finally { ctx.restore(); }
  return layout;
}

/** Worker 只接收已准备的安全字节，不引用主线程资源加载或原生文件模块。 */
export async function renderCaptionResource(resource: PixelResource, spec: CaptionSpec, signal?: AbortSignal): Promise<CaptionResult> {
  signal?.throwIfAborted(); const input = normalizeCaptionSpec(spec);
  if (!resource.bytes) throw Error('图片尚未准备完成，请重新处理');
  const bytes = new Uint8Array(resource.bytes), mime = sniffImageBytes(bytes) ?? resource.mime ?? 'application/octet-stream';
  if (mime === 'image/gif') throw Error('动图暂不支持本地配字，可以先转成静态图');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime })); }
  catch { throw Error('读取图片失败（本地临时图片）：图片解码失败'); }
  let canvas: OffscreenCanvas | undefined;
  try {
    signal?.throwIfAborted(); checkImageSize(bitmap.width, bitmap.height, '图片过大，请先缩小到长边8192像素、2400万像素以内再配字');
    canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Object.assign(Error('当前环境无法配字'), { workerUnavailable: true });
    context.drawImage(bitmap, 0, 0);
    const { width, height } = canvas, layout = drawCaption(canvas, input);
    signal?.throwIfAborted(); const result = await canvasPng(canvas); signal?.throwIfAborted();
    return { ...layout, src: result, width, height };
  } finally { bitmap.close(); if (canvas) canvas.width = canvas.height = 1; }
}
