import type { ImagePixels } from './imagePixels';

type Hue = 'blue' | 'red' | 'warm';

function hueFamily(r: number, g: number, b: number, spread: number, maximum: number): Hue | undefined {
  const degrees = maximum === r ? (60 * (g - b) / spread + 360) % 360
    : maximum === g ? 60 * (b - r) / spread + 120 : 60 * (r - g) / spread + 240;
  if (degrees >= 195 && degrees <= 262) return 'blue';
  if (degrees >= 343 || degrees <= 18) return 'red';
  if (degrees > 18 && degrees <= 57) return 'warm';
}

function medianLuma(histogram: Uint16Array, count: number): number {
  const left = Math.ceil(count / 2), right = Math.floor(count / 2) + 1;
  let sum = 0, first = -1;
  for (let luma = 0; luma < histogram.length; luma++) {
    sum += histogram[luma];
    if (sum >= left && first < 0) first = luma;
    if (sum >= right) return (first + luma) / 2;
  }
  return 0;
}

/** 只描述原图可量得的亮暗和明显主色，以不超过 64×64 的均匀网格采样。 */
export function textureSourceTone({width, height, data}: ImagePixels): string {
  const cols = Math.min(64, width), rows = Math.min(64, height);
  const histogram = new Uint16Array(256);
  const votes: Record<Hue, number> = { blue: 0, red: 0, warm: 0 };
  let opaque = 0, colored = 0, blueSpread = 0;
  for (let row = 0; row < rows; row++) {
    const y = Math.floor((row + 0.5) * height / rows);
    for (let col = 0; col < cols; col++) {
      const x = Math.floor((col + 0.5) * width / cols);
      const p = (y * width + x) * 4;
      if (data[p + 3] < 240) continue;
      opaque++;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const luma = Math.round((54 * r + 183 * g + 19 * b) / 256);
      histogram[luma]++;
      const maximum = Math.max(r, g, b), spread = maximum - Math.min(r, g, b);
      if (luma < 15 || luma > 235 || spread < Math.max(12, maximum * 0.10)) continue;
      colored++;
      const family = hueFamily(r, g, b, spread, maximum);
      if (family) votes[family]++;
      if (family === 'blue') blueSpread += spread;
    }
  }
  if (!opaque || opaque < cols * rows * 0.5) return '';
  const median = medianLuma(histogram, opaque);
  const traits: string[] = [];
  if (median <= 77) traits.push('偏暗的整体明度');
  if (median >= 188) traits.push('偏亮的整体明度');
  for (const family of ['blue', 'red', 'warm'] as const) {
    // 只有同时覆盖过半画面和至少 78% 可辨色像素才能代表整体色调。
    if (votes[family] < opaque * 0.58 || votes[family] < colored * 0.78) continue;
    if (family === 'blue') traits.push(blueSpread / votes.blue < 65 ? '冷蓝灰主调' : '冷蓝主调');
    if (family === 'red') traits.push('偏红的暖色主调');
    if (family === 'warm') traits.push('偏暖的整体色调');
    break;
  }
  return traits.length ? '保留' + traits.join('和') + '。' : '';
}
