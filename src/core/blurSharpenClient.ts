/** 模糊锐化客户端：读取安全字节后交给独立 Worker，取消即终止，不在主线程做像素回退。 */
import { rasterizeImageBytes } from './imagePixels';
import type { BlurSharpenOptions } from './blurSharpen';

export type BlurSharpenImageOptions = Omit<BlurSharpenOptions, 'mask' | 'scale'> & { mask?: string; maxDimension?: number };
export type BlurSharpenImageResult = {
  url: string;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  elapsedMs: number;
  local: boolean;
  radiusPx: number;
  featherPx: number;
  effectiveRadiusPx: number;
  effectiveFeatherPx: number;
  workingBytes: number;
};
const MAX_BYTES = 128 * 1024 * 1024;
async function resource(src: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const raw = /^(data|blob):/i.test(src) ? await (async () => { const response = await fetch(src, { signal }); if (!response.ok) throw Error(`读取图片失败 ${response.status}`); return { bytes: new Uint8Array(await response.arrayBuffer()), mime: response.headers.get('content-type') ?? 'application/octet-stream' }; })() : await (await import('./services/assetFiles')).fetchBytes(src, { maxBytes: MAX_BYTES, assertCurrent: () => signal?.throwIfAborted() });
  signal?.throwIfAborted();
  if (!raw.bytes.length || raw.bytes.length > MAX_BYTES) throw Error('模糊锐化的输入图片须在 128MiB 以内');
  // SVG/GIF 沿用本地编辑的静态 PNG 口径，但禁止悄悄缩小超限原图。
  const result = await rasterizeImageBytes(raw.bytes, raw.mime, { signal, maxEdge: 8192, maxMP: 24, rejectOversize: true });
  signal?.throwIfAborted();
  const bytes = result.bytes.buffer.slice(result.bytes.byteOffset, result.bytes.byteOffset + result.bytes.byteLength) as ArrayBuffer;
  return { bytes, mime: result.mime };
}
export async function processBlurSharpenImage(src: string, options: BlurSharpenImageOptions, hooks: { signal?: AbortSignal; onProgress?: (stage: string) => void } = {}): Promise<BlurSharpenImageResult> {
  const { signal, onProgress } = hooks;
  signal?.throwIfAborted();
  if (typeof Worker === 'undefined') throw Error('当前环境不支持模糊锐化，请使用支持 Worker 的浏览器或桌面版');
  if (options.maxDimension !== undefined && (!Number.isInteger(options.maxDimension) || options.maxDimension < 16 || options.maxDimension > 8192)) throw Error('模糊锐化预览尺寸须在 16–8192 像素之间');
  onProgress?.('读取原图');
  const image = await resource(src, signal), mask = options.mask ? await resource(options.mask, signal) : undefined;
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try { worker = new Worker(new URL('./blurSharpenWorker.ts', import.meta.url), { type: 'module' }); }
    catch { reject(Error('无法启动模糊锐化，请检查浏览器 Worker 支持')); return; }
    let settled = false;
    const cleanup = () => { signal?.removeEventListener('abort', cancel); worker.onmessage = worker.onerror = worker.onmessageerror = null; worker.terminate(); };
    const fail = (error: unknown) => { if (settled) return; settled = true; cleanup(); reject(error); };
    const cancel = () => fail(new DOMException('已取消模糊锐化', 'AbortError'));
    worker.onerror = () => fail(Error('模糊锐化运行失败，请重新打开工具'));
    worker.onmessageerror = () => fail(Error('模糊锐化结果无法读取'));
    worker.onmessage = (event: MessageEvent<{ progress?: string; error?: string; result?: BlurSharpenImageResult }>) => {
      if (settled) return;
      if (event.data.progress) { onProgress?.(event.data.progress); return; }
      if (event.data.error) { fail(Error(event.data.error)); return; }
      const result = event.data.result;
      if (!result || !result.url || !Number.isInteger(result.width) || !Number.isInteger(result.height) || result.width < 1 || result.height < 1) { fail(Error('模糊锐化未返回有效图片')); return; }
      if (signal?.aborted) { cancel(); return; }
      settled = true; cleanup(); resolve(result);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) { cancel(); return; }
    const { mask: _mask, ...settings } = options;
    void _mask;
    try { worker.postMessage({ image, mask, options: settings }, [image.bytes, ...(mask ? [mask.bytes] : [])]); }
    catch { fail(Error('无法向模糊锐化发送原图')); }
  });
}
