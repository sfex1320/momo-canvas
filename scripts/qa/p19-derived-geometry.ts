import { runAgentImageGeometry, inspectAgentImageGeometry } from '../../src/core/agentRuntime/derivedImageGeometry';
import { imageEditCapability as capability } from '../../src/core/agentRuntime/derivedCapabilities/imageEdit';
import { readImagePixels } from '../../src/core/imagePixels';

declare global { interface Window { geometryQA: { done: boolean; checks: number; error?: string; cases: string[] } } }
window.geometryQA = { done: false, checks: 0, cases: [] };
const qa = window.geometryQA;
const assert = (passed: unknown, label: string) => { if (!passed) throw Error(label); qa.checks++; };
function fixture(w: number, h: number, transparent = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d')!, pixels = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; pixels.data[i] = x % 256; pixels.data[i + 1] = y % 256; pixels.data[i + 2] = (x * 7 + y * 13) % 256; pixels.data[i + 3] = transparent ? x < w / 3 ? 0 : x < 2 * w / 3 ? 127 : 255 : 255; }
  ctx.putImageData(pixels, 0, 0); return c.toDataURL('image/png');
}
async function checksFor(source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>) {
  const facts = await inspectAgentImageGeometry(source, outputs, data), decoded = await Promise.all(outputs.map(v => readImagePixels(v.src)));
  return outputs.flatMap((v, i) => capability.outputChecks({ ...data, status: 'done', results: outputs.map(v => v.src), result: outputs[0].src }, { width: decoded[i].width, height: decoded[i].height, geometryFacts: facts, outputIndex: i }));
}
try {
  const src = fixture(101, 55), original = await readImagePixels(src), steps: string[] = [];
  for (const data of [
    { operation: 'crop', rect: { x: .1, y: .2, w: .7, h: .6 } },
    { operation: 'crop', aspect: '16:9', anchor: 'center' },
    { operation: 'crop', aspect: '1:1', anchor: 'bottom-right' },
    { operation: 'resize', width: 200, height: 150 },
    { operation: 'resize', longEdge: 1000 },
    { operation: 'gridSplit', rows: 2, cols: 3 },
    { operation: 'gridSplit', xs: [.25, .6], ys: [.5] },
  ]) {
    const result = await runAgentImageGeometry(src, data, undefined, p => steps.push(p));
    assert(result.outputs.length > 0, data.operation + '应有产物');
    const checks = await checksFor(src, result.outputs, data); assert(checks.every(q => q.passed), data.operation + '真实文件交付检查必须全通过');
    assert(result.report.includes('Agent'), '用户应能看到Agent做了什么');
    const after = await readImagePixels(src); assert(after.data.every((v, i) => v === original.data[i]), '源图逐像素保留');
    if (data.operation === 'gridSplit') assert(result.outputs.reduce((n, v) => n + v.w * v.h, 0) === 101 * 55, '切片无重叠或漏列');
    qa.cases.push(String(data.operation));
  }
  assert(steps.some(s => s.includes('核对')), '执行应包含明确检查进度');
  const cropData = { operation: 'crop', rect: { x: .1, y: .2, w: .7, h: .6 } }, crop = await runAgentImageGeometry(src, cropData);
  const actualCrop = await readImagePixels(crop.outputs[0].src); assert(actualCrop.width === 71 && actualCrop.height === 33, '独立推导裁剪71×33像素');
  const shifted = document.createElement('canvas'); shifted.width = 71; shifted.height = 33; const ctx = shifted.getContext('2d')!, img = new Image(); await new Promise<void>((ok, reject) => { img.onload = () => ok(); img.onerror = () => reject(Error('测试图加载失败')); img.src = src; }); ctx.drawImage(img, 11, 11, 71, 33, 0, 0, 71, 33);
  const wrongCrop = await checksFor(src, [{ src: shifted.toDataURL('image/png'), w: 71, h: 33 }], cropData); assert(wrongCrop.some(q => q.rule === 'derived-pixels' && !q.passed), '相同尺寸但偏移1像素不得交付');
  const wrongSize = await checksFor(src, [{ src, w: 71, h: 33 }], cropData); assert(wrongSize.some(q => q.rule === 'derived-dimensions' && !q.passed), '伪报尺寸不能通过真实解码');
  const gridData = { operation: 'gridSplit', rows: 2, cols: 3 }, grid = await runAgentImageGeometry(src, gridData), missing = await checksFor(src, grid.outputs.slice(0, -1), gridData); assert(missing.some(q => q.rule === 'derived-count' && !q.passed), '少一份切片不得自动交付');
  const wrongResize = await checksFor(src, [{ src, w: 200, h: 150 }], { operation: 'resize', width: 200, height: 150 }); assert(wrongResize.some(q => q.rule === 'derived-dimensions' && !q.passed), '未真实改尺寸的输出不得交付');
  const uniformSource = fixture(128, 64), equalGridData = { operation: 'gridSplit', rows: 2, cols: 2 }, equalGrid = await runAgentImageGeometry(uniformSource, equalGridData), duplicate = [...equalGrid.outputs]; duplicate[1] = duplicate[0]; const duplicated = await checksFor(uniformSource, duplicate, equalGridData); assert(duplicated.some(q => q.rule === 'derived-pixels' && !q.passed), '份数尺寸相同但重复切片不得交付');
  const transparent = fixture(96, 64, true), transparency = await runAgentImageGeometry(transparent, { operation: 'crop', rect: { x: 0, y: 0, w: .75, h: 1 } }); assert((await checksFor(transparent, transparency.outputs, { operation: 'crop', rect: { x: 0, y: 0, w: .75, h: 1 } })).every(q => q.passed), '透明图裁剪须保留原像素Alpha');
  const originalContext = HTMLCanvasElement.prototype.getContext; let unavailable = false;
  try { HTMLCanvasElement.prototype.getContext = (() => null) as typeof originalContext; await runAgentImageGeometry(src, cropData); } catch (e) { unavailable = /画布/.test(String(e)); } finally { HTMLCanvasElement.prototype.getContext = originalContext; }
  assert(unavailable, '本地画布不可用应报错，不能换模型或虚报成功');
  const aborted = new AbortController(); aborted.abort(); let cancelled = false; try { await runAgentImageGeometry(src, cropData, aborted.signal); } catch (e) { cancelled = e instanceof DOMException && e.name === 'AbortError'; } assert(cancelled, '取消必须终止执行');
  qa.done = true; document.body.textContent = `通过 ${qa.checks} 项真实像素检查`;
} catch (e) { qa.error = e instanceof Error ? e.stack : String(e); qa.done = true; document.body.textContent = String(qa.error); }
