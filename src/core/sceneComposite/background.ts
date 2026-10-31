import {imageFingerprint} from './fingerprint.ts';
import type { SceneCompositeData, SceneInput } from '../types';

export function sceneBackgrounds(data: Pick<SceneCompositeData, 'background' | 'extraBackgrounds'>): SceneInput[] {
  return [...(data.background ? [data.background] : []), ...(Array.isArray(data.extraBackgrounds) ? data.extraBackgrounds : [])];
}

const sourceKeys=new Map<string,string>();

/** 来源顺序也是模型的参考顺序；固定长度键不持久化图片编码。 */
export function backgroundSourceKey(data: Partial<SceneCompositeData>): string {
  const compact=JSON.stringify([sceneBackgrounds(data).map(s=>[imageFingerprint(s.src),s.nodeId,s.slot]),data.backgroundMode??'fusion',data.backgroundLayout??'horizontal',data.fusionModelId??'']);
  const cached=sourceKeys.get(compact);if(cached)return cached;
  const raw = JSON.stringify({ sources: sceneBackgrounds(data).map(s => [s?.src, s?.nodeId ?? '', s?.slot ?? 'main']),
    mode: data.backgroundMode ?? 'fusion', layout: data.backgroundLayout ?? 'horizontal', model: data.fusionModelId ?? '' });
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) { const c = raw.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b); }
  const result = `scene-bg-v1-${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
  if(sourceKeys.size>=64)sourceKeys.delete(sourceKeys.keys().next().value!);sourceKeys.set(compact,result);return result;
}

export function hasCurrentFusion(data: Partial<SceneCompositeData>): boolean {
  return sceneBackgrounds(data).length > 1 && (data.backgroundMode ?? 'fusion') === 'fusion' &&
    !!data.fusedBackground?.src && data.fusedBackground.key === backgroundSourceKey(data);
}

export function effectiveBackgroundSrc(data: Partial<SceneCompositeData>): string | undefined {
  if (hasCurrentFusion(data)) return data.fusedBackground!.src;
  const backgrounds = sceneBackgrounds(data);
  return backgrounds.length === 1 ? backgrounds[0].src : undefined;
}

type ImageSize = { width: number; height: number };
export type BackgroundTile = ImageSize & { x: number; y: number };
/** 排布预览只做等比缩放：横排同高，竖排同宽，网格在等大格子中居中。 */
export function backgroundLayout(sizes: ImageSize[], layout: SceneCompositeData['backgroundLayout'] = 'horizontal'): ImageSize & { tiles: BackgroundTile[] } {
  if (!sizes.length || sizes.some(s => !Number.isFinite(s.width) || !Number.isFinite(s.height) || s.width <= 0 || s.height <= 0)) throw Error('背景图片尺寸无效');
  if (sizes.length === 1) {
    // ImageBitmap/HTMLImageElement 的尺寸是原型 getter，展开对象会丢失宽高。
    const { width, height } = sizes[0];
    return { width, height, tiles: [{ width, height, x: 0, y: 0 }] };
  }
  if (layout === 'vertical') {
    const width = Math.max(...sizes.map(s => s.width)); let y = 0;
    const tiles = sizes.map(s => { const height = Math.max(1, Math.round(s.height * width / s.width)); const tile = { x: 0, y, width, height }; y += height; return tile; });
    return { width, height: y, tiles };
  }
  if (layout === 'grid') {
    const cols = Math.ceil(Math.sqrt(sizes.length)), rows = Math.ceil(sizes.length / cols);
    const cellW = Math.max(...sizes.map(s => s.width)), cellH = Math.max(...sizes.map(s => s.height));
    const tiles = sizes.map((s, i) => { const scale = Math.min(cellW / s.width, cellH / s.height);
      const width = Math.max(1, Math.round(s.width * scale)), height = Math.max(1, Math.round(s.height * scale));
      return { x: i % cols * cellW + Math.floor((cellW - width) / 2), y: Math.floor(i / cols) * cellH + Math.floor((cellH - height) / 2), width, height }; });
    return { width: cols * cellW, height: rows * cellH, tiles };
  }
  const height = Math.max(...sizes.map(s => s.height)); let x = 0;
  const tiles = sizes.map(s => { const width = Math.max(1, Math.round(s.width * height / s.height)); const tile = { x, y: 0, width, height }; x += width; return tile; });
  return { width: x, height, tiles };
}
