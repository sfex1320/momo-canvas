/** 开发样图规则；不读取 store、不访问网络，与浏览器绘制共用。 */
import { sanitizeSvg } from '../sanitizeSvg';
import type { MockFailureMode } from './mockPreferences';

export function parseMockGrid(prompt: string, presetId?: string): number | undefined {
  const preset: Record<string, number> = { sticker9: 3, sticker16: 4, shot9: 3, time9: 3, story4: 2, board25: 5 };
  if (presetId && preset[presetId]) return preset[presetId];
  const m = prompt.match(/([2-8])\s*[×xX乘*]\s*\1\s*(?:宫格|格|grid)/u);
  return m ? Number(m[1]) : undefined;
}
export function mockBackground(req: { prompt: string; background?: string }, model = ''): { transparent: boolean; keyColor?: '#00FF00' | '#FF00FF' } {
  const transparent = req.background ? req.background === 'transparent' : model.includes('透明') || (!/(?:不透明|不要透明|禁止透明)/u.test(req.prompt) && /透明(?:背景|底)|背景透明|transparent/iu.test(req.prompt));
  return transparent ? { transparent: true } : { transparent: false, keyColor: /#FF00FF/iu.test(req.prompt) ? '#FF00FF' : '#00FF00' };
}
export function mockImageSize(req: { size?: string; aspect?: string; resolution?: string }): { w: number; h: number } {
  const explicit = req.size?.match(/^(\d+)\s*[xX×]\s*(\d+)$/u);
  let w: number, h: number;
  if (explicit) { w = Number(explicit[1]); h = Number(explicit[2]); }
  else {
    const m = req.aspect?.match(/^(\d+(?:\.\d+)?)\s*[:：x×]\s*(\d+(?:\.\d+)?)$/u), ratio = m ? Number(m[1]) / Number(m[2]) : 1;
    if (!Number.isFinite(ratio) || ratio <= 0) throw Error('测试图片的比例无效，请重新选择');
    const edge = /4k/iu.test(req.resolution ?? req.size ?? '') ? 4096 : /2k/iu.test(req.resolution ?? req.size ?? '') ? 2048 : 1024;
    w = Math.round(ratio >= 1 ? edge : edge * ratio); h = Math.round(ratio >= 1 ? edge / ratio : edge);
  }
  if (![w, h].every(v => Number.isInteger(v) && v >= 1 && v <= 8192) || w * h > 24_000_000) throw Error('测试图片尺寸须为1–8192像素，且总像素不超过2400万');
  return { w, h };
}
export function mockImageCount(req: { n?: number }): number {
  const n = req.n ?? 1;
  if (!Number.isInteger(n) || n < 1 || n > 16) throw Error('测试图片数量须为1–16的整数');
  return n;
}
export function mockGifOptions(req: { gifFrameCount?: number; gifFrameMs?: number }): { frames: number; frameMs: number } {
  const frames = req.gifFrameCount ?? 8, frameMs = req.gifFrameMs ?? 100;
  if (!Number.isInteger(frames) || frames < 2 || frames > 16) throw Error('GIF 帧数必须为2–16的整数');
  if (!Number.isFinite(frameMs) || frameMs < 20 || frameMs > 2000) throw Error('GIF 每帧时长必须为20–2000毫秒');
  return { frames, frameMs: Math.round(frameMs / 10) * 10 };
}
/** 按种子与请求序号独立散列；同样的种子/序号在各次启动都一致。 */
export function mockFailureDecision(mode: MockFailureMode, seed: number, attempt: number): 'failure' | 'timeout' | undefined {
  if (mode === 'timeout') return 'timeout';
  if (mode === 'always' || mode === 'first' && attempt === 1) return 'failure';
  let x = (seed ^ Math.imul(attempt, 0x9e3779b9)) >>> 0;
  x = Math.imul(x ^ x >>> 16, 0x21f0aaad); x = Math.imul(x ^ x >>> 15, 0x735a2d97); x = (x ^ x >>> 15) >>> 0;
  if (mode === 'random' && x / 0x100000000 < .3) return 'failure';
}
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function mockSvg(w: number, h: number, prompt: string): string {
  return sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#edf1f6"/><circle cx="${w / 2}" cy="${h * .42}" r="${Math.min(w, h) * .22}" fill="#f2c774"/><path d="M${w * .43} ${h * .43} Q${w * .5} ${h * .56} ${w * .57} ${h * .43}" fill="none" stroke="#4e5264" stroke-width="${Math.max(2, w / 100)}"/><text x="${w * .06}" y="${h * .82}" font-size="${Math.max(12, Math.min(w, h) / 24)}" fill="#4e5264">${xml(Array.from(prompt).slice(0, 30).join(''))}</text><text x="${w * .96}" y="${h * .95}" text-anchor="end" font-size="${Math.max(12, Math.min(w, h) / 20)}" fill="#4e5264">测试模型</text></svg>`);
}
