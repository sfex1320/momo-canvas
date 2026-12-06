import { canvasPng, pixelsPng } from './imagePixels';
import { buildTextureColor } from './textureGuide';
import { textureSourceTone } from './textureSourceTone';
import { prepareTexturePixels, type TextureMethod, type TextureStrength } from './textureCleanup';

self.onmessage = async (event: MessageEvent<{ bitmap: ImageBitmap; method: TextureMethod; strength: TextureStrength; identity?: boolean; toneFromSource?: boolean; lineBitmap?: ImageBitmap }>) => {
  const { bitmap, method, strength, identity, lineBitmap } = event.data;
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Error('无法创建纹理处理画布');
    context.drawImage(bitmap, 0, 0);
    const source = { width, height, data: context.getImageData(0, 0, width, height).data };

    const encode = (data: Uint8ClampedArray) => pixelsPng({ width, height, data });
    let urls: string[];
    let lineSize;
    if (method === 'guides' && lineBitmap) {
      const paper = new OffscreenCanvas(lineBitmap.width, lineBitmap.height);
      try {
        const ctx = paper.getContext('2d');
        if (!ctx) throw Error('无法读取所选线稿');
        ctx.drawImage(lineBitmap, 0, 0);
        urls = [await encode(buildTextureColor(source, strength)), await canvasPng(paper)];
        lineSize = { w: lineBitmap.width, h: lineBitmap.height };
      } finally { paper.width = paper.height = 1; }
    } else {
      const result = prepareTexturePixels(source, method, strength);
      urls = result.smooth ? [await encode(result.smooth)] : [await encode(result.color!), await encode(result.line!)];
    }
    let identitySize;
    if (method === 'guides' && identity) {
      const ratio = Math.min(1, 1024 / Math.max(width, height));
      const proxy = new OffscreenCanvas(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
      const ctx = proxy.getContext('2d');
      if (!ctx) throw Error('无法创建原图外观参考');
      try {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, proxy.width, proxy.height);
        urls.unshift(await canvasPng(proxy));
        identitySize = { w: proxy.width, h: proxy.height };
      } finally { proxy.width = proxy.height = 1; }
    }
    const sourceTone = method === 'guides' && event.data.toneFromSource ? textureSourceTone(source) : '';
    self.postMessage({ urls, width, height, identitySize, lineSize, sourceTone });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '纹理处理失败' });
  } finally {
    bitmap.close();
    lineBitmap?.close();
    canvas.width = canvas.height = 1;
  }
};
