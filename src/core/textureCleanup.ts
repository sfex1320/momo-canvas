import { processBlurSharpen } from './blurSharpen';
import { buildTextureGuides } from './textureGuide';
import type { ImagePixels } from './imagePixels';

export type TextureMethod = 'smooth' | 'guides';
export type TextureStrength = 'light' | 'medium' | 'strong';

export const textureStyles = {
  original: { label: '保留原画风', prompt: '沿用原作的材质与原有光线。' },
  editorial: { label: '自然光摄影', prompt: '自然光摄影，保留主体外貌、既有主光方向和背景层次。' },
  cel: { label: '平涂动画', prompt: '平涂动画，用有限色板和两到三层明暗描绘主体。' },
  gouache: { label: '不透明水粉', prompt: '不透明水粉，背景用宽阔色面，细笔触集中在主体。' },
};

export function texturePrompt(style: keyof typeof textureStyles, notes: string, identity = false, direction = textureStyles[style].prompt) {
  return [
    notes.trim(),
    direction.trim(),
    '只减弱背景的重复细棱与颗粒。',
    identity ? '以彩色原图为主，色稿辅助明暗，线稿辅助轮廓。' : '色稿确定颜色与明暗，线稿辅助轮廓。',
  ].filter(Boolean).join('\n');
}


type GuidePixels = { line: Uint8ClampedArray; color: Uint8ClampedArray; smooth?: never };
type SmoothPixels = { smooth: Uint8ClampedArray; line?: never; color?: never };

export function prepareTexturePixels(image: ImagePixels, method: TextureMethod, strength: TextureStrength, sourceLongEdge = Math.max(image.width,image.height)): GuidePixels | SmoothPixels {
  const { width, height, data } = image;
  const scale = Math.max(.5, Math.min(4, sourceLongEdge / 1024));
  const pitch = { light: 1.5, medium: 2.5, strong: 4 }[strength] * scale;
  if (method === 'guides') return buildTextureGuides(image, strength);
  const filtered = processBlurSharpen(data, width, height, { mode: 'blur', dither: false, radius: Math.min(5, pitch * .65) }).pixels;
  const threshold = { light: 12, medium: 22, strong: 34 }[strength];
  const blend = { light: .4, medium: .65, strong: .88 }[strength];
  for (let p = 0; p < data.length; p += 4) {
    const deviation = Math.max(Math.abs(filtered[p] - data[p]), Math.abs(filtered[p+1] - data[p+1]), Math.abs(filtered[p+2] - data[p+2]));
    // 只混合低对比残差，陡变处逐渐退回原值；透明边界保留原色。
    const fraction = data[p+3] === 255 && filtered[p+3] === 255 ? blend / (1 + (deviation / threshold) ** 4) : 0;
    for (let c = 0; c < 3; c++) filtered[p+c] = data[p+c] + (filtered[p+c] - data[p+c]) * fraction;
    filtered[p+3] = data[p+3];
  }
  return { smooth: filtered };
}

