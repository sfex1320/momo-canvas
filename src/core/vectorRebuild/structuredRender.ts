import type { StructuredCandidate } from './structuredCandidate';
import { canvasGradient } from './structured/gradientPaint';
/** 只绘制已验证的受控路径；偏移后的PNG与导出SVG使用同一图层顺序。 */
export async function structuredPng(s: StructuredCandidate, width: number, height: number, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  if (width * height > 16_777_216) throw Error('结构化预览超过16MP预算');
  const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法建立结构化离屏预览');
  if (s.paper !== 'none') { ctx.fillStyle = s.paper; ctx.fillRect(0, 0, width, height); }
  for (const part of s.parts.slice().sort((a,b)=>a.z-b.z)) {
    ctx.save(); const offset = s.offsets[part.id]; if (offset) ctx.translate(...offset);
    for (const paint of part.paints) {
      const path = new Path2D(paint.d);
      if (paint.fill !== 'none') { ctx.fillStyle = paint.gradient?canvasGradient(ctx,paint.gradient):paint.fill; ctx.fill(path, 'evenodd'); }
      if (paint.stroke !== 'none' && paint.width > 0) { ctx.strokeStyle = paint.stroke; ctx.lineWidth = paint.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path); }
    }
    ctx.restore();
  }
  const png = await canvas.convertToBlob({type:'image/png'}); signal?.throwIfAborted();
  return new Uint8Array(await png.arrayBuffer());
}
