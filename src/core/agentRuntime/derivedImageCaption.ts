import { renderCaption } from '../imageCaption';
import { readImagePixels } from '../imagePixels';
import { agentCaptionSpec, validateAgentCaption } from './derivedCapabilities/caption';
import type { ImageEditExecutionResult } from './derivedCapabilities/types';

/** 只返回新图，不读写画布或模型配置；原图始终保留。 */
export async function runAgentImageCaption(source: string, data: Record<string, unknown>, signal?: AbortSignal, onProgress: (message: string, percent?: number) => void = () => {}, assertCurrent: () => void = () => {}): Promise<ImageEditExecutionResult> {
  const check = () => { signal?.throwIfAborted(); assertCurrent(); };
  validateAgentCaption(data); check(); onProgress('本地排字…', 10);
  const output = await renderCaption(source, agentCaptionSpec(data), signal); check();
  onProgress('核对文字与原图像素…', 85);
  const outputs = [{ src: output.src, w: output.width, h: output.height }], facts = await inspectAgentImageCaption(source, outputs, data, signal); check();
  const report = '本地配字 · ' + String(data.text).replace(/\n/g, ' ').slice(0, 20);
  onProgress('配字完成', 100);
  return { outputs, facts, report, reportDetail: `${report}；本机字体 ${output.fontUsed}，字号 ${output.fontSize.toFixed(1)} 像素；保持原图尺寸与配字范围外的透明度，不调用模型、不计费。${output.fontFallback ? '本机未找到卡通字体，已使用默认字体。' : ''}` };
}

/** 审核时从原图重新排版与渲染；不信持久化的字框、字体或通过标记。 */
export async function inspectAgentImageCaption(source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  validateAgentCaption(data); signal?.throwIfAborted();
  const expected = await renderCaption(source, agentCaptionSpec(data), signal), input = await readImagePixels(source, { signal }), rendered = await readImagePixels(expected.src, { signal });
  signal?.throwIfAborted();
  const facts: Record<string, unknown> = { actualCount: outputs.length, sourceWidth: input.width, sourceHeight: input.height, dimensionsPassed: false, preservedPixelsEqual: false, preservedPixels: 0, changedInsidePixels: 0, renderedPixelsEqual: false, fontUsed: expected.fontUsed, fontSize: expected.fontSize, box: expected.box, lines: expected.lines };
  if (outputs.length !== 1) return facts;
  try {
    const actual = await readImagePixels(outputs[0].src, { signal }); signal?.throwIfAborted();
    Object.assign(facts, { width: actual.width, height: actual.height, dimensionsPassed: actual.width === input.width && actual.height === input.height });
    if (!facts.dimensionsPassed) return facts;
    const { x, y, w, h } = expected.box;
    let preservedPixelsEqual = true, renderedPixelsEqual = true, preservedPixels = 0, changedInsidePixels = 0;
    for (let py = 0; py < input.height; py++) {
      if (py % 64 === 0) signal?.throwIfAborted();
      for (let px = 0; px < input.width; px++) {
        const offset = (py * input.width + px) * 4, inside = px >= x && py >= y && px < x + w && py < y + h;
        let changed = false;
        for (let channel = 0; channel < 4; channel++) {
          if (actual.data[offset + channel] !== input.data[offset + channel]) changed = true;
          if (actual.data[offset + channel] !== rendered.data[offset + channel]) renderedPixelsEqual = false;
        }
        if (inside) { if (changed) changedInsidePixels++; }
        else { preservedPixels++; if (changed) preservedPixelsEqual = false; }
      }
    }
    Object.assign(facts, { preservedPixelsEqual, preservedPixels, changedInsidePixels, renderedPixelsEqual });
  } catch { signal?.throwIfAborted(); }
  return facts;
}
