/** MOMO_DEV_MOCK_PROVIDER：本地样图/样片，不发送模型请求。 */
import type { ModelCard } from '../types';
import type { ImageGenReq } from '../services/imageGen';
import type { VideoGenReq } from '../services/videoGen';
import { agentImageDispatch } from '../services/imageRequestDispatch';
import { validateGptImageOutputRequest } from '../gptImageOptions';
import { normalizeImageResult } from '../services/imageResult';
import { loadImage } from '../imagePixels';
import { getMockPreferences, subscribeMockPreferences } from './mockPreferences';
import { mockBackground, mockFailureDecision, mockGifOptions, mockImageCount, mockImageSize, mockSvg, parseMockGrid } from './mockRules';
import { createMockGifEncoder } from './mockGif';
import { mockVideoFallback } from './mockSample';

const description = '测试服务商生成，未调用任何模型';
let serial = 0, modeKey = '';
const attempts = new Map<string, number>();
subscribeMockPreferences(() => {
  const p = getMockPreferences(), next = `${p.failureMode}:${p.seed}`;
  if (next !== modeKey) { attempts.clear(); serial = 0; modeKey = next; }
});
function assertEnabled(signal?: AbortSignal): void {
  signal?.throwIfAborted();
  if (!getMockPreferences().enabled) throw Error('测试服务商已关闭，请到设置 → 关于与更新中打开，或换一个模型');
}
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(new DOMException('已取消', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, ms);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}
async function simulate(kind: '图片' | '视频', card: ModelCard, req: { prompt: string; signal?: AbortSignal; onProgress?: (s: string) => void; timeoutMs?: number }): Promise<number> {
  assertEnabled(req.signal);
  const prefs = { ...getMockPreferences() }, id = ++serial, key = JSON.stringify([card.model, req.prompt]), attempt = (attempts.get(key) ?? 0) + 1;
  // 仅保留最近的开发请求，不让长时间预览累积无界记录。
  if (attempts.size >= 512 && !attempts.has(key)) attempts.delete(attempts.keys().next().value!);
  attempts.set(key, attempt);
  const started = performance.now(), delay = prefs.delaySeconds * 1000;
  do {
    assertEnabled(req.signal); const elapsed = performance.now() - started;
    req.onProgress?.(`测试${kind}准备中… ${Math.min(100, Math.round(elapsed / Math.max(1, delay) * 100))}%`);
    if (elapsed >= delay) break;
    await wait(Math.min(200, delay - elapsed), req.signal);
  } while (true);
  const decision = mockFailureDecision(prefs.failureMode, prefs.seed, prefs.failureMode === 'first' ? attempt : id);
  if (decision === 'timeout') {
    req.onProgress?.('测试请求等待中…');
    await wait(Math.min(req.timeoutMs ?? 5000, 5000), req.signal);
    throw Error(`${kind}生成超时：测试请求未在时限内完成，请稍后重试（未联网）`);
  }
  if (decision === 'failure') throw Error(`${kind}生成失败（503）：测试服务暂时不可用，请重试（未调用任何模型）`);
  assertEnabled(req.signal); return id;
}
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); if (!ctx) throw Error('当前环境无法创建测试画面'); return [c, ctx];
}
function watermark(ctx: CanvasRenderingContext2D, w: number, h: number, size = Math.max(14, Math.min(w, h) / 24)): void {
  ctx.save(); ctx.font = `600 ${size}px sans-serif`; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  const text = '测试模型', width = ctx.measureText(text).width, padding = size * .4;
  ctx.fillStyle = 'rgba(35,45,65,.85)'; ctx.fillRect(w - width - padding * 3, h - size - padding * 3, width + padding * 2, size + padding * 2);
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, w - padding * 2, h - padding * 2); ctx.restore();
}
function face(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, index: number, motion = 0): void {
  const colors = ['#f2c774', '#f29d9d', '#b8c8ec', '#e3b9df', '#e5ba8e', '#a4cddc', '#c4b6e0', '#eeada0', '#d4cda8', '#cbd3ed', '#d8b9ab', '#bca9c9', '#eccfab', '#f3bfce', '#acbfd0', '#cfabb5'];
  const circle = (cx: number, cy: number, radius: number) => { ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill(); };
  ctx.save(); ctx.translate(x, y + Math.sin((motion + .125) * Math.PI * 2) * r * .08); ctx.lineWidth = r * .055; ctx.lineCap = 'round';
  ctx.fillStyle = colors[index % colors.length]; circle(0, 0, r); ctx.strokeStyle = '#4e5264'; ctx.stroke();
  ctx.fillStyle = '#4e5264';
  if (index % 4 === 1) {
    for (const dx of [-.35, .35]) { ctx.beginPath(); ctx.moveTo((dx - .12) * r, -.14 * r); ctx.lineTo(dx * r, -.23 * r); ctx.lineTo((dx + .12) * r, -.14 * r); ctx.stroke(); }
  } else { circle(-r * .33, -r * .2, r * .075); circle(r * .33, -r * .2, r * (index % 4 === 2 ? .12 : .075)); }
  ctx.beginPath();
  if (index % 3 === 0) { ctx.moveTo(-r * .35, r * .2); ctx.quadraticCurveTo(0, r * .65, r * .35, r * .2); }
  else if (index % 3 === 1) ctx.arc(0, r * .27, r * .15, 0, Math.PI * 2);
  else { ctx.moveTo(-r * .26, r * .4); ctx.quadraticCurveTo(0, r * .12, r * .26, r * .4); }
  ctx.stroke(); ctx.restore();
}
async function drawImage(card: ModelCard, req: ImageGenReq & { gridPresetId?: string }, id: number, frame = 0, totalFrames = 1): Promise<HTMLCanvasElement> {
  const { w, h } = mockImageSize(req), [c, ctx] = canvas(w, h), bg = mockBackground(req, card.model), grid = parseMockGrid(req.prompt, req.gridPresetId);
  if (grid) {
    if (!bg.transparent) { ctx.fillStyle = bg.keyColor!; ctx.fillRect(0, 0, w, h); }
    const cw = w / grid, ch = h / grid;
    for (let i = 0; i < grid * grid; i++) {
      const x = i % grid * cw, y = Math.floor(i / grid) * ch, r = Math.min(cw, ch) * .25;
      face(ctx, x + cw / 2, y + ch * .43, r, i, frame / totalFrames);
      if (i % 3 === 0) { ctx.fillStyle = '#f6b4b9'; ctx.beginPath(); ctx.arc(x + cw * .79, y + ch * .22, r * .16, 0, Math.PI * 2); ctx.fill(); }
      // 宫格切片会保留小装饰，不画格内水印，避免混进主体和后续配字。
    }
  } else {
    const reference = req.refImages?.[0];
    if (reference) {
      if (!/^(?:data:|blob:|asset:|https?:\/\/asset\.localhost\/)/iu.test(reference)) throw Error('测试服务商只读取本地参考图，请先把图片导入画布；未请求网络');
      const image = await loadImage(reference); assertEnabled(req.signal); ctx.drawImage(image, 0, 0, w, h);
      ctx.fillStyle = 'rgba(189,202,227,.32)'; ctx.fillRect(0, 0, w, h);
    } else {
      if (!bg.transparent) { ctx.fillStyle = '#edf1f6'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#dce3ee'; ctx.lineWidth = Math.max(1, w / 1024);
        const gap = Math.max(20, Math.min(w, h) / 12); for (let x = -h; x < w; x += gap) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + h, h); ctx.stroke(); } }
      face(ctx, w / 2, h * .41, Math.min(w, h) * .23, id, frame / totalFrames);
    }
    ctx.fillStyle = '#4e5264'; ctx.font = `600 ${Math.max(12, Math.min(w, h) / 28)}px sans-serif`; ctx.fillText(`本地预览 #${id}`, w * .05, h * .1);
    ctx.font = `${Math.max(12, Math.min(w, h) / 30)}px sans-serif`; ctx.fillText(Array.from(req.prompt).slice(0, 30).join(''), w * .05, h * .83, w * .9); watermark(ctx, w, h);
  }
  // 与 GPT Image 2.6 的近不透明主体一致；透明背景只保留0和254。
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let p = 3; p < pixels.data.length; p += 4) pixels.data[p] = pixels.data[p] ? 254 : 0;
  ctx.putImageData(pixels, 0, 0); return c;
}
function blobUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(Error('本地测试结果编码失败')); reader.readAsDataURL(blob); });
}
export async function generateMockImage(card: ModelCard, req: ImageGenReq & { gridPresetId?: string }): Promise<string[]> {
  assertEnabled(req.signal); validateGptImageOutputRequest(req);
  if (req.submitGuard) throw Error('测试服务商不使用远程提交，请从画布运行测试模型');
  if (req.operation === 'edit' && !req.refImages?.length) throw Error('编辑图片必须提供原图');
  const n = mockImageCount(req), { w, h } = mockImageSize(req), start = performance.now();
  if (req.imageRequests && (!req.singleSubmit || !req.onRequestImages)) throw Error('测试图片缺少原请求账本收录入口');
  const dispatch = req.imageRequests ? await agentImageDispatch(req.imageRequests, 'mock', n, 'momo-test://image', { method: 'POST', body: JSON.stringify({ model: card.model, prompt: req.prompt, n, size: `${w}x${h}`, output_format: req.outputFormat ?? 'png' }) }, req.onRequestImages!) : undefined;
  try {
    if (dispatch) { await dispatch.guard.beforeDispatch(); dispatch.guard.assertDispatch(); dispatch.guard.onDispatch(); }
    const id = await simulate('图片', card, req); const results: string[] = [];
    req.onRequestSpec?.({ requestedSize: `${w}x${h}` }); req.onResultNotice?.(description);
    for (let i = 0; i < n; i++) {
      assertEnabled(req.signal);
      if (req.outputFormat === 'svg') {
        results.push(normalizeImageResult('data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(mockSvg(w, h, req.prompt)))), '')); continue;
      }
      if (req.outputFormat === 'gif') {
        const { frames, frameMs } = mockGifOptions(req), encoder = createMockGifEncoder(w, h, frameMs);
        for (let f = 0; f < frames; f++) {
          const c = await drawImage(card, req, id + i, f, frames); assertEnabled(req.signal);
          // 每帧立即编码，避免4K×16帧同时持有整组原始像素。
          encoder.addFrame(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data); c.width = c.height = 1;
          req.onProgress?.(`测试动图绘制中… ${f + 1}/${frames} 帧`); await wait(0, req.signal);
        }
        results.push(await blobUrl(new Blob([new Uint8Array(encoder.finish())], { type: 'image/gif' })));
      } else { const c = await drawImage(card, req, id + i); results.push(c.toDataURL('image/png')); c.width = c.height = 1; }
    }
    assertEnabled(req.signal); await dispatch?.complete(results);
    req.onTiming?.({ prepareMs: 0, requestMs: performance.now() - start, bodyMs: 0, totalMs: performance.now() - start, attempts: 1 });
    return results;
  } catch (error) { await dispatch?.fail(req.signal?.aborted ? 'canceled' : 'request-error'); throw error; }
}
export async function generateMockVideo(card: ModelCard, req: VideoGenReq): Promise<string> {
  if (req.submitGuard) throw Error('测试服务商不使用远程提交，请从画布运行测试模型');
  const id = await simulate('视频', card, req), rawDuration = Number(req.duration ?? 3);
  if (!Number.isFinite(rawDuration) || rawDuration <= 0) throw Error('测试视频时长须为正数');
  const duration = Math.min(30, Math.max(1, rawDuration)), fps = Math.max(1, Math.min(30, Math.round(req.fps ?? 12)));
  const size = mockImageSize({ aspect: req.aspect, resolution: '1K' }), scale = Math.min(1, 1280 / Math.max(size.w, size.h)), w = Math.max(2, Math.round(size.w * scale / 2) * 2), h = Math.max(2, Math.round(size.h * scale / 2) * 2);
  const [c, ctx] = canvas(w, h);
  const fallback = () => {
    req.onProgress?.('当前环境无法录制，已使用本地测试样片（2秒，16:9）');
    req.onSpecApplied?.({ durationSec: 2, resolution: '180p', fps: 12, unapplied: [{ field: 'durationSec', reason: '当前环境无法录制，使用2秒本地测试样片' }, { field: 'resolution', reason: '备用测试样片固定320×180、16:9' }] });
    c.width = c.height = 1; return mockVideoFallback;
  };
  if (typeof MediaRecorder === 'undefined' || typeof c.captureStream !== 'function') return fallback();
  const mime = ['video/webm;codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type)); if (!mime) return fallback();
  let stream: MediaStream | undefined, recorder: MediaRecorder;
  try { stream = c.captureStream(fps); recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 400_000 }); }
  catch { stream?.getTracks().forEach(track => track.stop()); return fallback(); }
  req.onSpecApplied?.({ durationSec: duration, fps, resolution: `${h}p`, ...(duration !== rawDuration ? { unapplied: [{ field: 'durationSec' as const, reason: '开发测试视频最长30秒' }] } : {}) });
  const draw = (elapsed: number) => {
    ctx.fillStyle = '#edf1f6'; ctx.fillRect(0, 0, w, h); face(ctx, w * .5, h * .42, Math.min(w, h) * .22, id, elapsed);
    ctx.fillStyle = '#4e5264'; ctx.font = `600 ${Math.max(16, h / 16)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText(`测试模型  ${elapsed.toFixed(1)} / ${duration} 秒`, w / 2, h * .78); watermark(ctx, w, h);
  };
  try {
    const result = await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = []; let timer: ReturnType<typeof setInterval> | undefined;
      const cleanup = () => { if (timer) clearInterval(timer); req.signal?.removeEventListener('abort', cancel); stream!.getTracks().forEach(track => track.stop()); };
      const cancel = () => { cleanup(); if (recorder.state !== 'inactive') recorder.stop(); reject(new DOMException('已取消', 'AbortError')); };
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => { cleanup(); reject(Error('本地测试视频录制失败，请重试')); };
      recorder.onstop = () => { cleanup(); resolve(new Blob(chunks, { type: 'video/webm' })); };
      req.signal?.addEventListener('abort', cancel, { once: true }); draw(0);
      try { recorder.start(100); } catch (error) { cleanup(); reject(error); return; }
      const start = performance.now();
      timer = setInterval(() => {
        const elapsed = Math.min(duration, (performance.now() - start) / 1000); draw(elapsed); req.onProgress?.(`测试视频生成中… ${elapsed.toFixed(1)}/${duration} 秒`);
        if (elapsed >= duration && recorder.state !== 'inactive') { clearInterval(timer); recorder.stop(); }
      }, 1000 / fps);
      if (req.signal?.aborted) cancel();
    });
    assertEnabled(req.signal); if (!result.size) return fallback(); return await blobUrl(result);
  } finally { stream!.getTracks().forEach(track => track.stop()); c.width = c.height = 1; }
}
