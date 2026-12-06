import { Channel, invoke } from '@tauri-apps/api/core';
import { canvasPng } from './imagePixels';
import { isTauri, uid } from './utils';

type LocalLineResult = { available?: boolean; png?: string; width?: number; height?: number };

async function requestLine(image: string | null, signal: AbortSignal): Promise<LocalLineResult> {
  if (!isTauri) throw Error('本机精简线稿需要桌面版和已配置的本机 ComfyUI');
  signal.throwIfAborted();
  const taskId = 'texture-line-' + uid(16);
  const cancel = () => { void invoke('production_cancel', {taskId}).catch(() => {}); };
  const ready = new Channel<void>();
  ready.onmessage = () => { if (signal.aborted) cancel(); };
  signal.addEventListener('abort', cancel, {once:true});
  try {
    const result = await invoke<LocalLineResult>('texture_line_job', {taskId, image, ready});
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    throw Error(typeof error === 'string' ? error : error instanceof Error ? error.message : '本机线稿任务失败');
  } finally { signal.removeEventListener('abort', cancel); }
}

let probeCache: {root: string; until: number; error?: string} | undefined;

export async function probeNativeLine(signal: AbortSignal, refresh = false): Promise<void> {
  signal.throwIfAborted();
  const { loadJSON } = await import('./persist');
  const config = await loadJSON<{directory?: string; directRoot?: string}>('comfy-runtime.json','v1');
  signal.throwIfAborted();
  const root = config?.directRoot || config?.directory || '';
  if (!refresh && probeCache?.root === root && Date.now() < probeCache.until) {
    if (probeCache.error) throw Error(probeCache.error);
    return;
  }
  try {
    await invoke<void>('texture_line_installation');
    signal.throwIfAborted();
    probeCache = {root, until: Date.now() + 10 * 60_000};
  } catch (cause) {
    signal.throwIfAborted();
    const error = cause instanceof Error ? cause.message : String(cause);
    probeCache = {root, until: Date.now() + 30_000, error};
    throw cause;
  }
}
export async function generateNativeLine(image: HTMLImageElement, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
  let png: string;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('无法准备本机线稿输入');
    ctx.drawImage(image, 0, 0);
    png = await canvasPng(canvas);
  } finally { canvas.width = canvas.height = 1; }
  const result = await requestLine(png.slice(png.indexOf(',') + 1), signal);
  if (!result.png || !result.width || !result.height) throw Error('本机未返回可读取的线稿');
  return 'data:image/png;base64,' + result.png;
}

