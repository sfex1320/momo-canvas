/** 独立短生命周期 Worker：完成或取消就释放，不占用拆件缓存。 */
import { decodeImagePixels, pixelsPng, type ImagePixels, type PixelResource } from './imagePixels';
import { chooseStickerKeyColor, inspectStickerPixels, splitStickerPixels, type StickerCellPixels, type StickerSplitOptions, type StickerSplitPixelsResult } from './stickerSplit';
import type { CaptionSpec, CaptionResult } from './imageCaption';
import { renderCaptionResource } from './imageCaptionPixels';
import { executeCaptionStickerCells, executeInspectCaptionedStickerImages, type StickerCaptionCell, type StickerCaptionInfo, type StickerCaptionOptions, type StickerCaptionPixelIO } from './stickerCaptionShared';

export type StickerImageCell = Omit<StickerCellPixels, 'data'> & { src: string; w: number; h: number };
export type StickerImageResult = Omit<StickerSplitPixelsResult, 'cells'> & { cells: StickerImageCell[] };
export type StickerPixelTask = { type: 'choose'; image: PixelResource } | { type: 'split'; image: PixelResource; options: StickerSplitOptions } | { type: 'inspect'; image: PixelResource; outputs: PixelResource[]; options: StickerSplitOptions }
  | { type: 'caption'; cells: StickerCaptionCell[]; options: StickerCaptionOptions; resources?: PixelResource[] }
  | { type: 'inspect-captioned'; image: PixelResource; outputs: StickerCaptionCell[]; options: StickerSplitOptions & StickerCaptionOptions; saved?: Array<{ caption?: StickerCaptionInfo }>; resources?: PixelResource[] };
async function stickerResourceBytes(resource: PixelResource, signal?: AbortSignal): Promise<PixelResource> {
  signal?.throwIfAborted();
  if (resource.bytes) return resource;
  // 新编码的本地配字结果无需绕回主线程；资产和远程图仍须由客户端先按共享规则取字节。
  if (!resource.src || !/^(?:data|blob):/i.test(resource.src)) throw Error('图片尚未准备完成，请重新处理');
  const response = await fetch(resource.src, { signal });
  if (!response.ok) throw Error(`读取图片失败 ${response.status}`);
  const result = { ...resource, bytes: await response.arrayBuffer(), mime: response.headers.get('content-type') ?? 'application/octet-stream' };
  signal?.throwIfAborted(); return result;
}
async function decodeStickerResource(resource: PixelResource): Promise<ImagePixels> {
  return decodeImagePixels(await stickerResourceBytes(resource));
}
async function renderStickerResource(resource: PixelResource, spec: CaptionSpec, signal?: AbortSignal): Promise<CaptionResult> {
  return renderCaptionResource(await stickerResourceBytes(resource, signal), spec, signal);
}
/** 纯调度由真实 Worker 和主线程回退共同使用，算法与 PNG 编码完全一致。 */
export async function executeStickerPixelTask(task: StickerPixelTask, decode: (resource: PixelResource) => Promise<ImagePixels> = decodeStickerResource, encode: (image: ImagePixels) => Promise<string> = pixelsPng, signal?: AbortSignal, render: (resource: PixelResource, spec: CaptionSpec, signal?: AbortSignal) => Promise<CaptionResult> = renderStickerResource) {
  if (task.type === 'caption' || task.type === 'inspect-captioned') {
    const resources = new Map(task.resources?.map(resource => [resource.key, resource]));
    if (task.type === 'inspect-captioned') resources.set(task.image.key, task.image);
    const io: StickerCaptionPixelIO = {
      read: src => decode(resources.get(src) ?? { src }),
      render: (src, spec, renderSignal) => render(resources.get(src) ?? { src }, spec, renderSignal),
      encode,
    };
    return task.type === 'caption'
      ? executeCaptionStickerCells(task.cells, task.options, io, signal, () => signal?.throwIfAborted())
      : executeInspectCaptionedStickerImages(task.image.key ?? task.image.src!, task.outputs, task.options, task.saved, io, signal);
  }
  const image = await decode(task.image);
  if (task.type === 'choose') return chooseStickerKeyColor(image);
  if (task.type === 'inspect') {
    const outputs: ImagePixels[] = [];
    for (const output of task.outputs) outputs.push(await decode(output));
    return inspectStickerPixels(image, outputs, task.options);
  }
  const result = splitStickerPixels(image, task.options), cells: StickerImageCell[] = [];
  for (const cell of result.cells) {
    const { data, ...metadata } = cell;
    cells.push({ ...metadata, src: await encode({ width: cell.width, height: cell.height, data }), w: cell.width, h: cell.height });
  }
  return { ...result, cells } satisfies StickerImageResult;
}
// 被主线程回退导入时不设置 window.onmessage。
if (typeof document === 'undefined' && typeof self !== 'undefined') {
  const scope = self as unknown as { onmessage: ((event: MessageEvent<StickerPixelTask>) => void) | null; postMessage: (value: unknown) => void };
  scope.onmessage = async ({ data: task }) => {
    try {
      if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') { scope.postMessage({ unavailable: true }); return; }
      scope.postMessage({ result: await executeStickerPixelTask(task) });
    } catch (error) { scope.postMessage({ error: error instanceof Error ? error.message : String(error), unavailable: !!(error as { workerUnavailable?: boolean })?.workerUnavailable }); }
  };
}
