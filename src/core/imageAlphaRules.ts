/** 生成诊断与本地像素核验共用；近不透明像素不计作透明背景。 */
export const IMAGE_OPAQUE_ALPHA = 250;

/** Canvas/PNG 预乘往返只容许一个预乘字节；Alpha 与全不透明 RGB 必须精确相等。 */
export function imagePixelEqual(expected: ArrayLike<number>, actual: ArrayLike<number>, p: number, actualOffset = p): boolean {
  const alpha = expected[p + 3];
  if (actual[actualOffset + 3] !== alpha) return false;
  if (!alpha) return true;
  const tolerance = alpha === 255 ? 0 : Math.ceil(255 / alpha);
  for (let c = 0; c < 3; c++) if (Math.abs(actual[actualOffset + c] - expected[p + c]) > tolerance) return false;
  return true;
}
