import type { ImageGenData, ModelCard } from './types';
import { gptSize, imageFamily, nearestAspect } from './modelMeta';
import { isGrsaiHost } from './grsaiHosts';

type Dimensions = { w: number; h: number };
type SizeInput = Pick<Partial<ImageGenData>, 'size' | 'aspect' | 'resolution' | 'width' | 'height'>;
export const isAutoImageSize = (data: SizeInput) => data.aspect === 'auto' ||
  (!data.aspect && !(data.width && data.height) && (!data.size || ['auto', 'default'].includes(data.size)));

/** 自动跟随真实第一张图；无像素档位时保留原尺寸，只有显式选档才换算像素。 */
export function resolveImageSize(card: ModelCard, data: SizeInput, first: Dimensions | null, hasReference = !!first): { size?: string; aspect?: string } {
  const banana = imageFamily(card) === 'banana';
  if (!isAutoImageSize(data)) {
    if (banana) return { aspect: data.aspect };
    const preset = data.aspect ? gptSize(data.aspect, data.resolution ?? '1K') : null;
    return { size: data.width && data.height ? `${data.width}x${data.height}` : preset ? `${preset.w}x${preset.h}` : data.size === 'default' ? card.size : data.size };
  }
  if (!first || !Number.isFinite(first.w) || !Number.isFinite(first.h) || first.w <= 0 || first.h <= 0) {
    // Grsai 自定义 Banana 通道没有已核实的 auto 值，折算失败仍采用旧版方图默认。
    if (hasReference && banana && card.protocol.startsWith('custom:') && isGrsaiHost(card.baseUrl)) return { aspect: '1:1' };
    if (hasReference) throw Error('无法读取第一张参考图尺寸，请检查原图后重试');
    return banana ? {} : { size: card.size };
  }
  const ratio = `${first.w}:${first.h}`;
  if (banana && card.protocol === 'gemini') return { aspect: nearestAspect(first.w / first.h) };
  const scaled = data.resolution ? gptSize(ratio, data.resolution) : null;
  if (data.resolution && !scaled) {
    if (banana && card.protocol.startsWith('custom:') && isGrsaiHost(card.baseUrl)) return { aspect: nearestAspect(first.w / first.h) };
    throw Error('第一张参考图比例超出当前像素档位范围，请使用原尺寸或手动设置尺寸');
  }
  const dims = scaled ?? first;
  return { size: `${dims.w}x${dims.h}`, aspect: banana ? nearestAspect(first.w / first.h) : ratio };
}

/** 切换像素档位不应将自动模式写成方图，也不能冻结当前首图。 */
export function imagePixelTierPatch(data: SizeInput, resolution: string): Partial<ImageGenData> {
  if (isAutoImageSize(data)) return { resolution, aspect: 'auto', width: undefined, height: undefined, size: 'default' };
  const aspect = data.aspect ?? (data.width && data.height ? `${data.width}:${data.height}` : '1:1');
  const dims = gptSize(aspect, resolution);
  return { resolution, ...(dims ? { aspect, width: dims.w, height: dims.h, size: 'default' } : {}) };
}
