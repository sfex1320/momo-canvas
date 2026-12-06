/** 同一份经校验的 SVG 原文用于画布主图、手动收录和文件导出。 */
export function svgSourceUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg), chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  }
  return 'data:image/svg+xml;base64,' + btoa(chunks.join(''));
}
