import type { EditChannel, ModelCard, OutpaintPads } from './types';
import type { ImageGenReq } from './services/imageGen';
import { gptMarkupSupport, imageFamily, nearestAspect } from './modelMeta';
import { annotateMaskOnImage, buildOutpaintCanvas, gptOutpaintSize, maskToMarkup, maskToOpenAiMask, outpaintGeometry } from './maskCanvas';
import { inpaintInstruct, inpaintMaskPrompt, outpaintInstruct, outpaintMaskPrompt } from './editPrompts';

/** 人工编辑和助手复用同一请求构造；调用授权与收录仍由各自原执行边界负责。 */
export async function buildInpaintEditRequest(src: string, maskPng: string, prompt: string, card: ModelCard, source: { w: number; h: number }, channel: EditChannel = 'auto'): Promise<ImageGenReq> {
  if (channel === 'markup') {
    const support = gptMarkupSupport(card);
    if (!support.supported) throw Error('无法使用标注引导：' + support.reason);
    return { prompt: '按图上标注修改。红色轮廓圈出要改的东西，圈内透明以便看清目标，完成后去掉标注。' + (prompt.trim() ? '\n' + prompt.trim() : ''), refImages: [src], markup: await maskToMarkup(maskPng, source.w, source.h), n: 1, size: 'auto' };
  }
  const family = imageFamily(card), useMask = channel === 'mask' || channel === 'auto' && family === 'gpt';
  if (channel === 'mask' && card.protocol === 'gemini') throw Error('Gemini 协议没有蒙版参数：请把通道切成「指令式」，或换 OpenAI 协议的绘画模型');
  if (useMask && card.protocol !== 'gemini') return { prompt: inpaintMaskPrompt(prompt), refImages: [src], mask: await maskToOpenAiMask(maskPng, source.w, source.h), n: 1, size: 'auto' };
  return { prompt: inpaintInstruct(prompt), refImages: [src, await annotateMaskOnImage(src, maskPng)], n: 1, size: 'auto', aspect: family === 'banana' ? nearestAspect(source.w / source.h) : undefined };
}

export async function buildOutpaintEditRequest(src: string, pads: OutpaintPads, prompt: string, card: ModelCard, source: { w: number; h: number }, channel: EditChannel = 'auto'): Promise<ImageGenReq> {
  if (channel === 'markup') throw Error('标注引导用于局部重绘，请选择其他扩图通道');
  const family = imageFamily(card), useMask = (channel === 'mask' || channel === 'auto' && family === 'gpt') && card.protocol !== 'gemini';
  if (channel === 'mask' && card.protocol === 'gemini') throw Error('Gemini 协议没有蒙版参数：请把通道切成「指令式」，或换 OpenAI 协议的绘画模型');
  const expected = outpaintGeometry(source, pads), requestSize = family === 'gpt' && /gpt[-_]?image[-_]?2\.[56](?:$|[-_])/i.test(card.model) ? gptOutpaintSize(expected) : null;
  if (requestSize && !requestSize.valid) throw Error(requestSize.reason);
  if (useMask) {
    const built = await buildOutpaintCanvas(src, pads);
    return { prompt: outpaintMaskPrompt(prompt), refImages: [built.image], mask: built.mask, n: 1, size: 'auto' };
  }
  const fullW = source.w * (1 + pads.left + pads.right), fullH = source.h * (1 + pads.up + pads.down), capScale = Math.min(1, 3840 / Math.max(fullW, fullH));
  const to16 = (value: number) => Math.max(256, Math.round(value * capScale / 16) * 16);
  return { prompt: outpaintInstruct(pads, prompt), refImages: [src], n: 1, size: requestSize ? `${requestSize.w}x${requestSize.h}` : family === 'gpt' ? `${to16(fullW)}x${to16(fullH)}` : 'auto', aspect: family === 'banana' ? nearestAspect(fullW / fullH) : undefined };
}
