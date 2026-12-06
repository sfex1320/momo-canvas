/** 本地模糊锐化：独立高斯参考、线性光/Alpha/选区以及资源边界。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const temporary = path.resolve('work/build-cache/ux-m/tmp');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temporary;
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-m/agents/pixels');
await fs.mkdir(out, { recursive: true }); await fs.mkdir(temporary, { recursive: true });
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = path.join(out, 'blurSharpen.mjs');
await build({ entryPoints: ['src/core/blurSharpen.ts'], bundle: true, platform: 'node', format: 'esm', outfile: bundled });
const core = await import(pathToFileURL(bundled).href + '?' + Date.now());
const { processBlurSharpen, sharpenRadiusPx, selectionFeatherPx, validateBlurSharpenSize } = core;
const checks = [], metrics = {};
const test = async (name, run) => { try { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { checks.push({ name, passed: false, error: error.stack }); console.error('FAIL ' + name + ': ' + error.message); } };
const fixture = (w, h, color) => { const a = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.set(color(x, y), (y * w + x) * 4); return a; };
const linear = n => { const v = n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
const srgb = n => 255 * (n <= .0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - .055);
// 故意使用朴素二维核，不复用实现里的核或盒式卷积。
function referenceGaussian(a, w, h, sigma) {
  const radius = Math.ceil(sigma * 3), kernel = [], out = new Uint8ClampedArray(a.length); let total = 0;
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) { const weight = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma)); kernel.push([dx, dy, weight]); total += weight; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4; let alpha = 0, r = 0, g = 0, b = 0;
    for (const [dx, dy, weight] of kernel) { const q = (Math.max(0, Math.min(h - 1, y + dy)) * w + Math.max(0, Math.min(w - 1, x + dx))) * 4, coverage = a[q + 3] / 255 * weight; alpha += coverage; r += linear(a[q]) * coverage; g += linear(a[q + 1]) * coverage; b += linear(a[q + 2]) * coverage; }
    out[p + 3] = alpha / total * 255; if (alpha > 1e-8) { out[p] = srgb(r / alpha); out[p + 1] = srgb(g / alpha); out[p + 2] = srgb(b / alpha); }
  } return out;
}
await test('模糊半径 0 与锐化强度 0 逐字节保留包括透明隐藏颜色', () => {
  const a = fixture(31, 19, (x, y) => [x * 7 % 256, y * 11 % 256, (x + y) * 13 % 256, (x * 3 + y) % 256]);
  assert.deepEqual(processBlurSharpen(a, 31, 19, { mode: 'blur', radius: 0 }).pixels, a);
  assert.deepEqual(processBlurSharpen(a, 31, 19, { mode: 'sharpen', amount: 0 }).pixels, a);
});
await test('与朴素二维线性光高斯参考一致，小半径最大误差 1、大半径 MAE≤2.5/最大≤10', () => {
  const w = 47, h = 35, a = fixture(w, h, (x, y) => [30 + 150 * Math.abs(Math.sin(x / 11)), 40 + y * 3, 70 + (x * 13 + y * 7) % 130, 255]);
  metrics.reference = [];
  for (const sigma of [.5, 1.5, 4, 8]) { const expected = referenceGaussian(a, w, h, sigma), actual = processBlurSharpen(a, w, h, { mode: 'blur', radius: sigma }).pixels; let sum = 0, max = 0, n = 0;
    for (let p = 0; p < a.length; p++) if (p % 4 !== 3) { const d = Math.abs(expected[p] - actual[p]); sum += d; max = Math.max(max, d); n++; }
    metrics.reference.push({ sigma, mae: sum / n, max }); assert.ok(sum / n <= 2.5, `sigma ${sigma} MAE ${sum / n}`); assert.ok(max <= (sigma < 2 ? 1 : 10), `sigma ${sigma} max ${max}`);
  }
});
await test('黑白边界在线性光中混合，无暗边、常色边缘延伸无黑边', () => {
  const a = fixture(101, 21, x => x < 50 ? [0, 0, 0, 255] : [255, 255, 255, 255]);
  const actual = processBlurSharpen(a, 101, 21, { mode: 'blur', radius: 8 }).pixels, center = actual[(10 * 101 + 50) * 4];
  metrics.edgeMiddle = center; assert.ok(center >= 184 && center <= 199, `中间应在线性光半亮度附近，实际 ${center}`);
  const color = fixture(21, 17, () => [81, 140, 212, 255]), blurred = processBlurSharpen(color, 21, 17, { mode: 'blur', radius: 100 }).pixels;
  for (let p = 0; p < color.length; p++) assert.ok(Math.abs(color[p] - blurred[p]) <= 1);
});
await test('预乘 Alpha 无透明洋红渗色；锐化 Alpha 不变；模糊 Alpha 扩散符合参考', () => {
  const w = 35, h = 17, a = fixture(w, h, x => x < 18 ? [10, 180, 40, 255] : [255, 0, 255, 0]);
  const actual = processBlurSharpen(a, w, h, { mode: 'blur', radius: 1.5 }).pixels, expected = referenceGaussian(a, w, h, 1.5);
  for (let p = 0; p < actual.length; p += 4) { assert.ok(Math.abs(actual[p + 3] - expected[p + 3]) <= 1); if (actual[p + 3]) { assert.ok(Math.abs(actual[p] - 10) <= 1); assert.ok(Math.abs(actual[p + 1] - 180) <= 1); assert.ok(Math.abs(actual[p + 2] - 40) <= 1); } }
  const sharp = processBlurSharpen(a, w, h, { mode: 'sharpen', amount: 200 }).pixels;
  for (let p = 3; p < actual.length; p += 4) assert.equal(sharp[p], a[p]);
});
await test('选区外逐字节不变，内向羽化单调且空蒙版处理整图', () => {
  const w = 81, h = 31, a = fixture(w, h, (x, y) => [x % 2 ? 150 : 100, 110, 120, (x + y) % 9 === 0 ? 150 : 255]);
  const mask = new Uint8ClampedArray(w * h); for (let y = 3; y < h - 3; y++) for (let x = 8; x < 73; x++) mask[y * w + x] = 255;
  const result = processBlurSharpen(a, w, h, { mode: 'blur', radius: 8, mask, brush: 64 });
  assert.equal(result.local, true); for (let p = 0; p < mask.length; p++) if (!mask[p]) for (let c = 0; c < 4; c++) assert.equal(result.pixels[p * 4 + c], a[p * 4 + c]);
  const mono = fixture(w, h, x => [x % 2 ? 180 : 80, 120, 120, 255]);
  const feathered = processBlurSharpen(mono, w, h, { mode: 'blur', radius: 8, mask, brush: 64 }).pixels;
  const differences = [8, 10, 12, 14, 16].map(x => feathered[(15 * w + x) * 4] - mono[(15 * w + x) * 4]);
  assert.ok(differences.every((n, i) => !i || n >= differences[i - 1]), `过渡非单调 ${differences}`);
  const blank = new Uint8ClampedArray(w * h), whole = processBlurSharpen(a, w, h, { mode: 'blur', radius: 8 });
  assert.deepEqual(processBlurSharpen(a, w, h, { mode: 'blur', radius: 8, mask: blank }).pixels, whole.pixels);
});
await test('锐化抑制三阶以内细噪、限制每通道过冲≤8级且极暗极亮不生白边', () => {
  const w = 99, h = 41, a = fixture(w, h, x => [x < 20 ? 0 : x < 50 ? 80 : x < 80 ? 190 : 255, 120, 170, 255]);
  const sharp = processBlurSharpen(a, w, h, { mode: 'sharpen', amount: 200 }).pixels;
  for (let p = 0; p < a.length; p++) if (p % 4 !== 3) assert.ok(Math.abs(sharp[p] - a[p]) <= 8, `过冲 ${sharp[p]} vs ${a[p]}`);
  for (let y = 0; y < h; y++) for (const x of [0, 19, 80, 98]) assert.equal(sharp[(y * w + x) * 4], a[(y * w + x) * 4]);
  const noise = fixture(w, h, (x, y) => [128 + ((x + y) % 3 - 1) * 2, 128, 128, 255]);
  assert.deepEqual(processBlurSharpen(noise, w, h, { mode: 'sharpen', amount: 200 }).pixels, noise);
});
await test('半径/羽化按原图像素定义，预览缩放一致；尺寸和数值错误中文拒绝', () => {
  assert.equal(sharpenRadiusPx(2400, 1430), 1.5); assert.equal(sharpenRadiusPx(2400, 1430, .5), .75);
  assert.equal(selectionFeatherPx(2400, 1430, 64), 7.68); assert.equal(selectionFeatherPx(2400, 1430, 64, .5), 3.84);
  for (const [w, h] of [[8193, 1], [6000, 5000], [0, 10], [2.5, 10]]) assert.throws(() => validateBlurSharpenSize(w, h), /像素|尺寸/);
  const a = fixture(2, 2, () => [80, 90, 100, 255]);
  assert.throws(() => processBlurSharpen(a, 2, 2, { mode: 'blur', radius: NaN }), /模糊/);
  assert.throws(() => processBlurSharpen(a, 2, 2, { mode: 'sharpen', amount: 201 }), /锐化/);
  assert.throws(() => processBlurSharpen(a, 2, 2, { mode: 'blur', mask: new Uint8ClampedArray(3) }), /选区/);
});
await test('2400×1430 半径20原尺寸≤1.5秒，算法缓冲≤20字节/像素（含输入输出）', () => {
  const w = 2400, h = 1430, a = fixture(w, h, (x, y) => [x % 256, y % 256, (x + y) % 256, 255]);
  processBlurSharpen(a.subarray(0, 400 * 400 * 4), 400, 400, { mode: 'blur', radius: 20 });
  const times = []; let result; for (let i = 0; i < 3; i++) { const started = performance.now(); result = processBlurSharpen(a, w, h, { mode: 'blur', radius: 20 }); times.push(performance.now() - started); }
  metrics.large = { width: w, height: h, radius: 20, timesMs: times, fastestMs: Math.min(...times), medianMs: [...times].sort((x, y) => x - y)[1], workingBytes: result.workingBytes, bytesPerPixel: result.workingBytes / (w * h), rssBytes: process.memoryUsage().rss };
  assert.ok(metrics.large.medianMs <= 1500, `中位耗时 ${metrics.large.medianMs.toFixed(1)}ms`);
  assert.ok(result.workingBytes <= w * h * 20 + 1_048_576); assert.equal(result.pixels.length, a.length);
});
const clientBundle = path.join(out, 'blurSharpenClient.mjs');
await build({ entryPoints: ['src/core/blurSharpenClient.ts'], bundle: true, platform: 'node', format: 'esm', outfile: clientBundle,
  plugins: [{ name: 'client-byte-boundary', setup(b) { b.onResolve({ filter: /^\.\/imagePixels$/ }, () => ({ path: 'imagePixels', namespace: 'pixels-stub' })); b.onLoad({ filter: /.*/, namespace: 'pixels-stub' }, () => ({ contents: 'export const rasterizeImageBytes=async(bytes,mime,options)=>{globalThis.__blurRasterOptions=options;return {bytes,mime};};' })); } }] });
const { processBlurSharpenImage } = await import(pathToFileURL(clientBundle).href + '?' + Date.now());
const originalWorker = globalThis.Worker;
const workers = []; let behavior = 'success';
const workerResult = { url: 'data:image/png;base64,AA==', width: 9, height: 7, sourceWidth: 9, sourceHeight: 7, elapsedMs: 5, local: false, radiusPx: 8, featherPx: 0, effectiveRadiusPx: 8, effectiveFeatherPx: 0, workingBytes: 100 };
class FakeWorker {
  onmessage; onerror; onmessageerror; terminated = 0;
  constructor() { if (behavior === 'constructor-error') throw Error('worker unavailable'); workers.push(this); }
  terminate() { this.terminated++; }
  postMessage(message, transfer) { this.request = message; this.transfer = transfer; const reply = this.onmessage;
    if (behavior === 'post-error') throw Error('cannot clone');
    if (behavior === 'pending') return;
    queueMicrotask(() => {
      if (behavior === 'error') this.onerror?.({});
      else if (behavior === 'message-error') this.onmessageerror?.({});
      else if (behavior === 'worker-error') reply?.({ data: { error: '合成计算失败' } });
      else if (behavior === 'empty') reply?.({ data: {} });
      else reply?.({ data: { result: workerResult } });
    });
  }
}
globalThis.Worker = FakeWorker;
await test('Worker 客户端传安全字节、选区与预览参数；成功立即终止', async () => {
  behavior = 'success'; const result = await processBlurSharpenImage('data:image/png;base64,AA==', { mode: 'blur', radius: 8, maxDimension: 512, mask: 'data:image/png;base64,AQ==' });
  assert.deepEqual(result, workerResult); const w = workers.at(-1);
  assert.equal(w.terminated, 1); assert.equal(w.onmessage, null); assert.equal(w.transfer.length, 2);
  assert.equal(w.request.options.maxDimension, 512); assert.equal(w.request.options.mask, undefined); assert.equal(w.request.options.mode, 'blur');
  assert.ok(w.request.image.bytes instanceof ArrayBuffer); assert.ok(w.request.mask.bytes instanceof ArrayBuffer);
  assert.equal(globalThis.__blurRasterOptions.rejectOversize, true); assert.equal(globalThis.__blurRasterOptions.maxEdge, 8192); assert.equal(globalThis.__blurRasterOptions.maxMP, 24);
});
await test('Worker 取消终止且拒绝迟到回包；预先取消不创建 Worker', async () => {
  behavior = 'pending'; const controller = new AbortController(), pending = processBlurSharpenImage('data:image/png;base64,AA==', { mode: 'blur' }, { signal: controller.signal });
  const before = workers.length; while (workers.length === before) await new Promise(resolve => setTimeout(resolve, 0));
  const w = workers.at(-1), late = w.onmessage; controller.abort(); await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(w.terminated, 1); late({ data: { result: workerResult } }); assert.equal(w.terminated, 1);
  const count = workers.length; await assert.rejects(processBlurSharpenImage('data:image/png;base64,AA==', { mode: 'sharpen' }, { signal: controller.signal }), { name: 'AbortError' }); assert.equal(workers.length, count);
});
await test('Worker 创建/发送/执行/解码错误均中文拒绝且清理资源，不转主线程', async () => {
  for (const [mode, expression] of [['constructor-error', /无法启动/], ['post-error', /发送原图/], ['error', /运行失败/], ['message-error', /结果无法读取/], ['worker-error', /合成计算失败/], ['empty', /有效图片/]]) {
    behavior = mode; const count = workers.length;
    await assert.rejects(processBlurSharpenImage('data:image/png;base64,AA==', { mode: 'sharpen' }), expression);
    if (workers.length > count) assert.equal(workers.at(-1).terminated, 1);
  }
  behavior = 'success'; for (const maxDimension of [0, 15, 8193, NaN]) await assert.rejects(processBlurSharpenImage('data:image/png;base64,AA==', { mode: 'blur', maxDimension }), /预览尺寸/);
  delete globalThis.Worker; await assert.rejects(processBlurSharpenImage('data:image/png;base64,AA==', { mode: 'blur' }), /不支持/);
});
globalThis.Worker = originalWorker;
await fs.writeFile(path.join(out, 'results.json'), JSON.stringify({ checks, metrics }, null, 2));
console.log(JSON.stringify({ passed: checks.filter(c => c.passed).length, total: checks.length, metrics }));
process.exitCode = checks.some(c => !c.passed) ? 1 : 0;
