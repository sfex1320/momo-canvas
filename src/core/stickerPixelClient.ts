/** 表情像素入口：字节先经共享安全加载，耗时步骤进 Worker，不可用时同算法回退。 */
import { imagePixelBytes, pixelsPng, readImagePixels, type PixelResource } from './imagePixels';
import type { StickerKeyColor, StickerSplitOptions } from './stickerSplit';
import type { StickerImageResult, StickerPixelTask } from './stickerPixelWorker';
export type { StickerImageCell, StickerImageResult } from './stickerPixelWorker';

const active = new Set<() => void>();
const abortError = () => new DOMException('表情拆分已取消', 'AbortError');
/** 只取消本模块自己的在途 Worker，不影响绘画、拆件或其他画布任务。 */
export function releaseStickerPixelWorkers() { for (const cancel of [...active]) cancel(); }
async function mainThread(task: StickerPixelTask, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { executeStickerPixelTask } = await import('./stickerPixelWorker');
  const { renderCaption } = await import('./imageCaption');
  const result = await executeStickerPixelTask(task, async resource => {
    signal?.throwIfAborted();
    const image = await readImagePixels(resource.src!, { signal, sizeError: '表情图片过大，请先缩小图片再拆分' });
    signal?.throwIfAborted(); return image;
  }, async image => { signal?.throwIfAborted(); const src = await pixelsPng(image); signal?.throwIfAborted(); return src; }, signal,
  (resource, spec, renderSignal) => renderCaption(resource.src!, spec, renderSignal));
  signal?.throwIfAborted(); return result;
}
export async function runStickerPixelTask(task: StickerPixelTask, signal?: AbortSignal, forceMainThread = false) {
  signal?.throwIfAborted();
  if (forceMainThread || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return mainThread(task, signal);
  let worker: Worker;
  try { worker = new Worker(new URL('./stickerPixelWorker.ts', import.meta.url), { type: 'module' }); } catch { return mainThread(task, signal); }
  const response = await new Promise<{ result?: unknown; fallback?: boolean }>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown, value?: { result?: unknown; fallback?: boolean }) => {
      if (settled) return;
      settled = true; active.delete(cancel); signal?.removeEventListener('abort', cancel);
      worker.onmessage = null; worker.onerror = null; worker.onmessageerror = null; worker.terminate();
      if (error) reject(error); else resolve(value!);
    };
    const cancel = () => finish(abortError()); active.add(cancel); signal?.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }) => data.unavailable ? finish(undefined, { fallback: true }) : data.error ? finish(Error(data.error)) : finish(undefined, { result: data.result });
    worker.onerror = event => { event.preventDefault(); finish(undefined, { fallback: true }); };
    worker.onmessageerror = () => finish(undefined, { fallback: true });
    void (async () => {
      try {
        const transfer: Transferable[] = [];
        const resource = async (input: PixelResource): Promise<PixelResource> => {
          const { bytes, mime } = await imagePixelBytes(input.src!, signal); signal?.throwIfAborted();
          const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          transfer.push(buffer); return { bytes: buffer, mime, key: input.src, src: input.src?.startsWith('data:') ? 'data:' : input.src?.startsWith('blob:') ? 'blob:' : input.src };
        };
        let prepared: StickerPixelTask;
        if (task.type === 'caption') prepared = { ...task, resources: await Promise.all(task.cells.map(cell => resource({ src: cell.src }))) };
        else {
          const image = await resource(task.image);
          prepared = task.type === 'inspect' ? { ...task, image, outputs: await Promise.all(task.outputs.map(resource)) }
            : task.type === 'inspect-captioned' ? { ...task, image, resources: await Promise.all(task.outputs.map(cell => resource({ src: cell.src }))) }
            : { ...task, image };
        }
        signal?.throwIfAborted(); if (!settled) worker.postMessage(prepared, transfer);
      } catch (error) { finish(error); }
    })();
  });
  signal?.throwIfAborted(); return response.fallback ? mainThread(task, signal) : response.result;
}
export async function chooseStickerKeyColorFromImage(source: string, signal?: AbortSignal): Promise<StickerKeyColor> {
  return await runStickerPixelTask({ type: 'choose', image: { src: source } }, signal) as StickerKeyColor;
}
export async function splitStickerImage(source: string, options: StickerSplitOptions, signal?: AbortSignal, forceMainThread = false): Promise<StickerImageResult> {
  return await runStickerPixelTask({ type: 'split', image: { src: source }, options }, signal, forceMainThread) as StickerImageResult;
}
/** 重新读取原图及输出，再运行纯像素检查；执行时保存的矩形与统计不参与放行。 */
export async function inspectStickerImages(source: string, outputs: Array<{ src: string; w: number; h: number }>, options: StickerSplitOptions, signal?: AbortSignal): Promise<ReturnType<typeof import('./stickerSplit')['inspectStickerPixels']>> {
  return await runStickerPixelTask({ type: 'inspect', image: { src: source }, outputs: outputs.map(output => ({ src: output.src })), options }, signal) as ReturnType<typeof import('./stickerSplit')['inspectStickerPixels']>;
}
