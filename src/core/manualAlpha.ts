/** 直接手绘只修改透明度，恢复范围始终受原始可用像素约束。 */
export type AlphaPixels = { width: number; height: number; data: Uint8ClampedArray };

function sameSize(source: AlphaPixels, target: AlphaPixels) {
  if (source.width !== target.width || source.height !== target.height ||
    source.data.length !== source.width * source.height * 4 || target.data.length !== source.data.length) {
    throw Error('蒙版与原像素尺寸不一致');
  }
}

/** 计算结果只提供 Alpha；颜色和恢复上限来自本次编辑的原像素。 */
export function createManualAlpha(source: AlphaPixels, current?: AlphaPixels): AlphaPixels {
  sameSize(source, current ?? source);
  const data = new Uint8ClampedArray(source.data);
  if (current) for (let i = 3; i < data.length; i += 4) data[i] = Math.min(data[i], current.data[i]);
  return { width: source.width, height: source.height, data };
}

/** 连续圆笔刷；保留恢复原 Alpha，删除清为透明，画外部分裁切。 */
export function paintManualAlpha(
  target: AlphaPixels,
  source: AlphaPixels,
  from: [number, number],
  to: [number, number],
  radius: number,
  keep: boolean,
): void {
  sameSize(source, target);
  if (![...from, ...to, radius].every(Number.isFinite) || radius <= 0) throw Error('笔刷位置与大小无效');
  const left = Math.max(0, Math.floor(Math.min(from[0], to[0]) - radius));
  const right = Math.min(target.width - 1, Math.ceil(Math.max(from[0], to[0]) + radius));
  const top = Math.max(0, Math.floor(Math.min(from[1], to[1]) - radius));
  const bottom = Math.min(target.height - 1, Math.ceil(Math.max(from[1], to[1]) + radius));
  const dx = to[0] - from[0], dy = to[1] - from[1], length = dx * dx + dy * dy;
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const px = x + 0.5 - from[0], py = y + 0.5 - from[1];
    const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
    if ((px - t * dx) ** 2 + (py - t * dy) ** 2 > radius * radius) continue;
    const index = (y * target.width + x) * 4 + 3;
    target.data[index] = keep ? source.data[index] : 0;
  }
}
