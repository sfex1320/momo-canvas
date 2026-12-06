/** 每个预览/应用任务独占一个 Worker；客户端取消即终止全部计算和编码。 */
import { processBlurSharpen, validateBlurSharpenSize } from './blurSharpen';
import { decodeImagePixels, pixelsPng, type ImagePixels, type PixelResource } from './imagePixels';
import type { BlurSharpenImageOptions, BlurSharpenImageResult } from './blurSharpenClient';

const context = self as unknown as { postMessage: (value: unknown) => void; onmessage: ((event: MessageEvent) => void) | null };
function resized(image: ImagePixels, maximum?: number): ImagePixels {
  if (!maximum || Math.max(image.width, image.height) <= maximum) return image;
  const ratio = maximum / Math.max(image.width, image.height), width = Math.max(1, Math.round(image.width * ratio)), height = Math.max(1, Math.round(image.height * ratio));
  const source = new OffscreenCanvas(image.width, image.height), target = new OffscreenCanvas(width, height);
  try {
    const sourceContext = source.getContext('2d'), targetContext = target.getContext('2d', { willReadFrequently: true });
    if (!sourceContext || !targetContext) throw Error('无法创建模糊锐化预览画布');
    sourceContext.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
    targetContext.drawImage(source, 0, 0, width, height);
    return { width, height, data: targetContext.getImageData(0, 0, width, height).data };
  } finally { source.width = source.height = target.width = target.height = 1; }
}
context.onmessage = async (event: MessageEvent<{ image: PixelResource; mask?: PixelResource; options: Omit<BlurSharpenImageOptions, 'mask'> }>) => {
  try {
    const started = performance.now(), { image: resource, mask: maskResource, options } = event.data;
    context.postMessage({ progress: '解码原图' });
    const original = await decodeImagePixels({ ...resource, sizeError: '模糊锐化支持单边 8192、总像素 2400 万以内的图片，请先缩小图片后处理' });
    validateBlurSharpenSize(original.width, original.height);
    const sourceWidth = original.width, sourceHeight = original.height, image = resized(original, options.maxDimension), scale = image.width / sourceWidth;
    if (image !== original) original.data = new Uint8ClampedArray(0);
    let mask: Uint8ClampedArray | undefined;
    if (maskResource) {
      const decoded = await decodeImagePixels({ ...maskResource, sizeError: '模糊锐化选区尺寸超过处理上限' });
      if (decoded.width !== sourceWidth || decoded.height !== sourceHeight) throw Error('选区尺寸与原图不一致，请清空选区后重新涂选');
      const smaller = resized(decoded, options.maxDimension); mask = new Uint8ClampedArray(image.width * image.height);
      for (let p = 0; p < mask.length; p++) mask[p] = smaller.data[p * 4 + 3];
      decoded.data = new Uint8ClampedArray(0);
    }
    context.postMessage({ progress: options.mode === 'blur' ? '在线性光中模糊' : '锐化细节并抑制过冲' });
    const processed = processBlurSharpen(image.data, image.width, image.height, { ...options, mask, scale });
    context.postMessage({ progress: '编码图片' });
    const url = await pixelsPng({ ...image, data: processed.pixels });
    const result: BlurSharpenImageResult = { url, width: image.width, height: image.height, sourceWidth, sourceHeight, elapsedMs: performance.now() - started, local: processed.local, radiusPx: processed.radiusPx, featherPx: processed.featherPx, effectiveRadiusPx: processed.effectiveRadiusPx, effectiveFeatherPx: processed.effectiveFeatherPx, workingBytes: processed.workingBytes };
    context.postMessage({ result });
  } catch (error) {
    context.postMessage({ error: error instanceof Error ? error.message : '模糊锐化失败，请检查原图' });
  }
};
