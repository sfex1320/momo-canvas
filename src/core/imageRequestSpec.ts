import type { CustomProtocol, ImageRequestSpec } from './types';

type Sent = Pick<ImageRequestSpec, 'requestedAspect' | 'requestedSize' | 'requestedResolution'>;
function readSpec(body: string): Sent | undefined {
  try {
    const json = JSON.parse(body);
    if (!json || typeof json !== 'object' || Array.isArray(json)) return;
    const configs = [json, json.imageConfig, json.generationConfig?.imageConfig].filter(Boolean);
    const string = (...values: unknown[]) => values.find(v => typeof v === 'string' && v.trim()) as string | undefined;
    const field = (...names: string[]) => string(...configs.flatMap(cfg => names.map(name => cfg[name])));
    const size = field('size');
    return {
      requestedAspect: string(field('aspectRatio', 'aspect_ratio', 'aspect'), size && /^\d+:\d+$/.test(size) ? size : undefined),
      requestedResolution: string(field('imageSize', 'image_size', 'resolution'), size && /^(?:1|2|4)K$/.test(size) ? size : undefined),
      requestedSize: size && /^(?:\d+x\d+|auto)$/i.test(size) ? size : undefined,
    };
  } catch { return; }
}

/** 只读最终 JSON；另一份标记渲染用来辨认字面常量，不保存正文、鉴权或图片。 */
export function customImageRequestSpec(proto: CustomProtocol, rendered: string, marked: string, selected: Pick<ImageRequestSpec, 'selectedAspect' | 'selectedResolution'>): ImageRequestSpec {
  const sent = readSpec(rendered), markers = readSpec(marked);
  const fixedParameters: NonNullable<ImageRequestSpec['fixedParameters']> = [];
  if (sent?.requestedAspect && sent.requestedAspect === markers?.requestedAspect) fixedParameters.push('aspect');
  if (sent?.requestedResolution && sent.requestedResolution === markers?.requestedResolution) fixedParameters.push('resolution');
  return { ...selected, ...sent, requestSpecKnown: !!sent, protocolId: proto.id, protocolName: proto.name, ...(fixedParameters.length ? { fixedParameters } : {}) };
}
