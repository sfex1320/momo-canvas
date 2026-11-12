import type { ImageEditExecutionResult } from './derivedCapabilities/types';
import { geometryOperations, resolveAgentImageGeometry, type AgentGeometryFacts } from './derivedCapabilities/imageEdit';
import { cropByRect } from '../maskCanvas';
import { loadImage, imagePng, readImagePixels } from '../imagePixels';
import { splitGridCells } from '../gridSplitPixels';
import { resampleImage } from '../resizeMath';

/** 只处理新节点的产物，不访问画布Store，不写回源图。 */
export async function runAgentImageGeometry(source: string, data: Record<string, unknown>, signal?: AbortSignal, onProgress: (message: string, percent?: number) => void = () => {}, assertCurrent: () => void = () => {}): Promise<ImageEditExecutionResult> {
  const check = () => { signal?.throwIfAborted(); assertCurrent(); };
  const operation = Object.prototype.hasOwnProperty.call(geometryOperations, String(data.operation)) ? geometryOperations[String(data.operation)] : undefined; if (!operation) throw Error('当前操作不属于本地几何编辑'); operation.validate(data);
  check(); onProgress('读取原图…', 5); const image = await loadImage(source); check();
  const plan = resolveAgentImageGeometry(data, { w: image.naturalWidth, h: image.naturalHeight }), outputs: ImageEditExecutionResult['outputs'] = [];
  if (data.operation === 'crop') {
    onProgress('裁剪所选区域…', 30); const out = await cropByRect(source, plan.rect!); check(); outputs.push({ src: out.dataUrl, w: out.w, h: out.h });
  } else if (data.operation === 'resize') {
    const target = plan.cells[0]; onProgress('按目标尺寸重采样…', 30);
    // 原生资产先经P6a字节入口转PNG副本，再复用尺寸编辑的真实重采样核心。
    const safe = await imagePng(source, { signal }); check(); const src = await resampleImage(safe, target.w, target.h); check(); outputs.push({ src, w: target.w, h: target.h });
  } else {
    const cells = await splitGridCells(source, plan.xs!, plan.ys!, { image, check, onCell: (index, total) => onProgress(`切出第${index + 1}/${total}份…`, 10 + Math.round(70 * index / total)) });
    check(); outputs.push(...cells.map(cell => ({ src: cell.dataUrl, w: cell.w, h: cell.h })));
  }
  check(); onProgress('核对实际尺寸与像素…', 90);
  const facts = await inspectAgentImageGeometry(source, outputs, data, signal); check();
  const verified = facts as unknown as AgentGeometryFacts, passed = verified.countPassed && verified.outputs.every(v => v.dimensionsPassed && (data.operation === 'resize' || v.pixelsEqual === true));
  const first = plan.cells[0], report = data.operation === 'gridSplit' ? `Agent 切图 · ${outputs.length}份` : `Agent ${operation.label} · ${first.w}×${first.h}`;
  onProgress('图片编辑完成', 100);
  return { outputs, report, reportDetail: `${report}；源图保留。${!passed ? '实际输出未通过尺寸或像素检查，请检查结果。' : data.operation === 'resize' ? '已核对真实输出尺寸。' : '已将每份输出与原图对应区域逐像素核对。'}`, facts };
}

/** 从实际文件重读证据；不采信执行器宣称的尺寸或像素通过值。 */
export async function inspectAgentImageGeometry(source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  signal?.throwIfAborted(); const input = await readImagePixels(source, { signal }), plan = resolveAgentImageGeometry(data, { w: input.width, h: input.height });
  const facts: AgentGeometryFacts = { expectedCount: plan.cells.length, actualCount: outputs.length, expected: plan.cells, countPassed: plan.cells.length === outputs.length, outputs: [] };
  for (let index = 0; index < outputs.length; index++) {
    signal?.throwIfAborted(); const expected = plan.cells[index];
    try {
      const actual = await readImagePixels(outputs[index].src, { signal }), dimensionsPassed = !!expected && Math.abs(actual.width - expected.w) <= 1 && Math.abs(actual.height - expected.h) <= 1;
      let pixelsEqual: boolean | undefined;
      if (data.operation !== 'resize') {
        pixelsEqual = !!expected && actual.width === expected.w && actual.height === expected.h;
        if (pixelsEqual) outer: for (let y = 0; y < actual.height; y++) for (let x = 0; x < actual.width; x++) {
          const srcOffset = ((expected.y + y) * input.width + expected.x + x) * 4, outOffset = (y * actual.width + x) * 4;
          for (let channel = 0; channel < 4; channel++) if (input.data[srcOffset + channel] !== actual.data[outOffset + channel]) { pixelsEqual = false; break outer; }
        }
      }
      facts.outputs.push({ width: actual.width, height: actual.height, dimensionsPassed, ...(pixelsEqual === undefined ? {} : { pixelsEqual }) });
    } catch { signal?.throwIfAborted(); facts.outputs.push({ dimensionsPassed: false, ...(data.operation === 'resize' ? {} : { pixelsEqual: false }) }); }
  }
  return facts as unknown as Record<string, unknown>;
}
