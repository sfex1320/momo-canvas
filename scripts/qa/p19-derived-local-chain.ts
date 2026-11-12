import { runAgentImageGeometry, inspectAgentImageGeometry } from '../../src/core/agentRuntime/derivedImageGeometry';
import { readImagePixels } from '../../src/core/imagePixels';

const c = document.createElement('canvas'); c.width = 101; c.height = 55; const ctx = c.getContext('2d')!, pixels = ctx.createImageData(101, 55);
for (let y = 0; y < 55; y++) for (let x = 0; x < 101; x++) { const i = (y * 101 + x) * 4; pixels.data[i] = x * 2; pixels.data[i + 1] = y * 3; pixels.data[i + 2] = (x * 5 + y * 7) % 256; pixels.data[i + 3] = 255; }
ctx.putImageData(pixels, 0, 0); const source = c.toDataURL('image/png');
const api = {
  source,
  run: async (data: Record<string, unknown>, corrupt: boolean) => {
    const result = await runAgentImageGeometry(source, data);
    // 不合格端口保留真实PNG，但故意返回源图；独立审核必须识破尺寸/像素不符。
    if (corrupt) result.outputs = result.outputs.map((out, index) => index === 0 ? { ...out, src: source } : out);
    return result;
  },
  dimensions: async (src: string) => { const p = await readImagePixels(src); return { w: p.width, h: p.height }; },
  facts: async (src: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>) => ({ geometryFacts: await inspectAgentImageGeometry(src, outputs, data) }),
};
Object.assign(window, { localChainQA: api });
