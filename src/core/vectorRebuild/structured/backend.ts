/** Worker 后端。SVG 为本模块生成的 path 子集，直接交给 Canvas Path2D，避免 Worker 无 DOMParser 及 SVG 位图解码差异。 */
import type { RasterBackend, RasterPixels } from './types';
import { svgGradients, canvasGradient } from './gradientPaint';

export function createOffscreenRasterBackend(): RasterBackend {
  function context(width: number, height: number) {
    if (typeof OffscreenCanvas === 'undefined') throw Error('当前浏览器不支持离屏画布');
    const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('无法创建离屏绘图上下文');
    return ctx;
  }
  return {
    async decode(bytes, mimeType = 'image/png'): Promise<RasterPixels> {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mimeType }));
      try {
        const { width, height } = bitmap, ctx = context(width, height);
        ctx.drawImage(bitmap, 0, 0);
        return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
      } finally { bitmap.close(); }
    },
    async renderToPixels(svg, width, height): Promise<RasterPixels> {
      const ctx = context(width, height);
      const gradients=svgGradients(svg),fills=new Map([...gradients].map(([id,g])=>[id,canvasGradient(ctx,g)]));
      for (const [tag] of svg.matchAll(/<path\b[^>]*>/g)) {
        const attr = (key: string) => tag.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1];
        const d = attr('d'); if (!d) throw Error('结构化路径缺少绘制数据');
        const path = new Path2D(d), fill = attr('fill'), stroke = attr('stroke');
        if (fill && fill !== 'none') { const ref=/^url\(#([\w.-]+)\)$/.exec(fill);if(ref&&!fills.has(ref[1]))throw Error('结构化路径的渐变引用不存在');ctx.fillStyle = ref?fills.get(ref[1])!:fill; ctx.fill(path, attr('fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero'); }
        if (stroke && stroke !== 'none') {
          ctx.strokeStyle = stroke; ctx.lineWidth = Number(attr('stroke-width') ?? 1);
          ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path);
        }
      }
      return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
    },
  };
}
