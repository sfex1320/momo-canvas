// 表情拆分：纯像素合成样例；浏览器只验证本地 Worker，不请求绘画模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk-wire/pixels');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/stickerSplit';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, cases = [];
async function test(name, fn) { try { await fn(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); console.log('FAIL ' + name + ': ' + error.message); } }
function rect(image, x, y, w, h, rgba) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) image.data.set(rgba, (yy * image.width + xx) * 4); }
function sheet(n, key) {
  const width = n * 100, height = n * 100, image = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  if (key) rect(image, 0, 0, width, height, key === '#00FF00' ? [0, 255, 0, 255] : [255, 0, 255, 255]);
  for (let i = 0; i < n * n; i++) rect(image, i % n * 100 + 30, Math.floor(i / n) * 100 + 25, 30, 40, [40 + i * 4, 30 + i * 2, 100 + i * 3, 255]);
  return image;
}
function copiedPixels(cell, source) {
  let count = 0;
  for (let y = 0; y < cell.height; y++) for (let x = 0; x < cell.width; x++) {
    const p = (y * cell.width + x) * 4;
    if (cell.data[p + 3] !== 255) continue;
    const sx = cell.rect.x + x - cell.offset.x, sy = cell.rect.y + y - cell.offset.y, q = (sy * source.width + sx) * 4;
    assert.deepEqual([...cell.data.subarray(p, p + 4)], [...source.data.subarray(q, q + 4)]); count++;
  }
  return count;
}
await test('透明三乘三与四乘四按阅读顺序裁对象，留边居中且核心逐像素不变', () => {
  for (const n of [3, 4]) {
    const source = sheet(n), result = api.splitStickerPixels(source, { n, background: 'transparent' });
    assert.equal(result.method, 'object'); assert.equal(result.cells.length, n * n);
    result.cells.forEach((c, i) => {
      assert.equal(c.index, i); assert.equal(c.width, c.height); assert(c.transparentRatio > 0);
      assert.deepEqual(c.rect, { x: i % n * 100 + 28, y: Math.floor(i / n) * 100 + 22, w: 34, h: 46 });
      assert.deepEqual(c.offset, { x: 6, y: 0 }); assert.equal(copiedPixels(c, source), 1200);
      const core = c.data.findIndex((v, p) => p % 4 === 3 && v === 255) - 3; assert.equal(c.data[core], 40 + i * 4);
    });
    const inspected = api.inspectStickerPixels(source, result.cells, { n, background: 'transparent' });
    assert(inspected.countPassed); assert(inspected.outputs.every(o => o.dimensionsPassed && o.pixelsEqual && o.corePixelsEqual && o.transparentPassed && o.edgePassed));
  }
});
await test('近不透明250到254均计入核心且透明比例不把主体当作透明', () => {
  for (const alpha of [250, 251, 252, 253, 254]) {
    const source = sheet(3);
    for (let p = 3; p < source.data.length; p += 4) if (source.data[p] === 255) source.data[p] = alpha;
    const options = { n: 3, background: 'transparent' }, result = api.splitStickerPixels(source, options);
    const facts = api.inspectStickerPixels(source, result.cells, options);
    assert.equal(result.method, 'object');
    for (const [i, row] of facts.outputs.entries()) {
      assert.equal(row.corePixelCount, 1200); assert.equal(row.pixelsEqual, true); assert.equal(row.corePixelsEqual, true);
      assert.equal(row.edgePassed, true); assert(row.transparentRatio > .2 && row.transparentRatio < .8);
      assert.equal(row.transparentRatio, result.cells[i].transparentRatio);
    }
    for (const delta of [2, 3]) {
      const copies = structuredClone(result.cells), first = copies[0], p = first.data.findIndex((v, i) => i % 4 === 3 && v === alpha) - 3;
      first.data[p] += delta;
      const row = api.inspectStickerPixels(source, copies, options).outputs[0];
      assert.equal(row.pixelsEqual, delta === 2); assert.equal(row.corePixelsEqual, delta === 2);
    }
    const copies = structuredClone(result.cells), p = copies[0].data.findIndex((v, i) => i % 4 === 3 && v === alpha);
    copies[0].data[p] = alpha === 254 ? 255 : alpha + 1;
    const row = api.inspectStickerPixels(source, copies, options).outputs[0];
    assert.equal(row.pixelsEqual, false); assert.equal(row.corePixelsEqual, false);
  }
});
await test('同格多块合并外框，零星噪点不进入对象', () => {
  const source = sheet(3); rect(source, 65, 40, 8, 10, [100, 60, 20, 255]); rect(source, 3, 3, 2, 2, [255, 0, 0, 255]);
  const result = api.splitStickerPixels(source, { n: 3, background: 'transparent' });
  assert.equal(result.method, 'object'); assert.deepEqual(result.cells[0].rect, { x: 27, y: 22, w: 49, h: 46 });
  assert.equal(copiedPixels(result.cells[0], source), 1280);
});
// 用源图坐标定位输出，期望来自合成图的手工几何，不依赖被测算法重算。
function atSource(cell, x, y) {
  const xx = x - cell.rect.x + cell.offset.x, yy = y - cell.rect.y + cell.offset.y;
  return xx < 0 || yy < 0 || xx >= cell.width || yy >= cell.height ? [0, 0, 0, 0] : [...cell.data.subarray((yy * cell.width + xx) * 4, (yy * cell.width + xx) * 4 + 4)];
}
await test('格内16像素及更大装饰保留并扩大外框，15像素及零星噪点被清除', () => {
  for (const n of [3, 4]) {
    const source = sheet(n), yellow = [245, 200, 25, 255];
    rect(source, 8, 8, 4, 4, yellow); rect(source, 65, 40, 6, 5, yellow);
    rect(source, 20, 10, 3, 5, [255, 0, 0, 255]); rect(source, 20, 30, 2, 2, [255, 0, 0, 255]);
    const options = { n, background: 'transparent' }, result = api.splitStickerPixels(source, options), cell = result.cells[0];
    assert.equal(result.method, 'object'); assert.deepEqual(cell.rect, { x: 4, y: 4, w: 71, h: 65 });
    assert.equal(copiedPixels(cell, source), 1246);
    for (const [x, y] of [[8, 8], [11, 11], [65, 40], [70, 44]]) assert.deepEqual(atSource(cell, x, y), yellow);
    for (const [x, y] of [[20, 10], [22, 14], [20, 30], [21, 31]]) assert.equal(atSource(cell, x, y)[3], 0);
    assert(api.inspectStickerPixels(source, result.cells, options).outputs.every(row => row.pixelsEqual && row.corePixelsEqual && row.edgePassed));
  }
});
await test('贴格线及横纵对角间隙的小块就近归相邻主体且只保留一份', () => {
  const source = sheet(3), yellow = [245, 200, 25, 255];
  rect(source, 30, 25, 30, 40, [0, 0, 0, 0]); rect(source, 75, 75, 20, 20, [50, 40, 100, 255]);
  for (const [x, y] of [[98, 80], [80, 98], [98, 98]]) rect(source, x, y, 4, 4, yellow);
  const result = api.splitStickerPixels(source, { n: 3, background: 'transparent' });
  assert.equal(result.method, 'object'); assert.equal(copiedPixels(result.cells[0], source), 448);
  for (const [x, y] of [[98, 80], [80, 98], [98, 98]]) {
    assert.deepEqual(atSource(result.cells[0], x, y), yellow);
    for (const cell of result.cells.slice(1)) assert.equal(atSource(cell, x, y)[3], 0, '装饰不能复制到相邻图片');
  }
});
await test('小块与相邻主体外框重叠时归主体，等距时保留质心格', () => {
  const yellow = [245, 200, 25, 255], overlap = sheet(3);
  rect(overlap, 30, 25, 30, 40, [0, 0, 0, 0]);
  for (const [x, y, w, h] of [[40, 20, 70, 2], [40, 20, 2, 50], [40, 68, 70, 2], [108, 20, 2, 50]]) rect(overlap, x, y, w, h, [50, 40, 100, 255]);
  rect(overlap, 101, 44, 4, 4, yellow);
  const a = api.splitStickerPixels(overlap, { n: 3, background: 'transparent' });
  assert.equal(a.method, 'object'); assert.deepEqual(atSource(a.cells[0], 101, 44), yellow); assert.equal(atSource(a.cells[1], 101, 44)[3], 0);
  const tie = sheet(3);
  rect(tie, 30, 25, 30, 40, [0, 0, 0, 0]); rect(tie, 130, 25, 30, 40, [0, 0, 0, 0]);
  rect(tie, 70, 25, 20, 40, [50, 40, 100, 255]); rect(tie, 110, 25, 20, 40, [60, 40, 100, 255]); rect(tie, 98, 30, 4, 4, yellow);
  const b = api.splitStickerPixels(tie, { n: 3, background: 'transparent' });
  assert.equal(b.method, 'object'); assert.deepEqual(atSource(b.cells[1], 98, 30), yellow); assert.equal(atSource(b.cells[0], 98, 30)[3], 0);
});
await test('装饰不能充当缺失主体，也不能因扩大外框使正常主体整套退回', () => {
  const yellow = [245, 200, 25, 255], empty = sheet(3);
  rect(empty, 230, 25, 30, 40, [0, 0, 0, 0]); rect(empty, 240, 40, 4, 4, yellow);
  const a = api.splitStickerPixels(empty, { n: 3, background: 'transparent' });
  assert.equal(a.method, 'grid'); assert.match(a.reason, /第\s*3\s*格.*没找到表情/);
  const source = sheet(3);
  rect(source, 130, 25, 30, 40, [0, 0, 0, 0]); rect(source, 30, 25, 100, 40, [50, 40, 100, 255]); rect(source, 180, 25, 19, 40, [60, 40, 100, 255]);
  rect(source, 124, 1, 4, 4, yellow); rect(source, 124, 90, 4, 4, yellow);
  const b = api.splitStickerPixels(source, { n: 3, background: 'transparent' });
  assert.equal(b.method, 'object'); assert.deepEqual(atSource(b.cells[0], 124, 1), yellow); assert.deepEqual(atSource(b.cells[0], 124, 90), yellow);
  assert.equal(atSource(b.cells[1], 124, 1)[3], 0); assert.equal(atSource(b.cells[1], 124, 90)[3], 0);
});
await test('纯色去底兼容透明背景与254主体，新增装饰缺像素或软边篡改均被检查拒绝', () => {
  const source = sheet(3);
  for (let p = 3; p < source.data.length; p += 4) if (source.data[p]) source.data[p] = 254;
  rect(source, 8, 8, 4, 4, [245, 200, 25, 254]); rect(source, 65, 40, 4, 4, [230, 170, 25, 128]);
  const options = { n: 3, background: 'key', keyColor: '#00FF00' }, result = api.splitStickerPixels(source, options);
  assert.equal(result.method, 'object'); assert.equal(result.keyColor, '#00FF00');
  assert.deepEqual(atSource(result.cells[0], 8, 8), [245, 200, 25, 254]); assert.deepEqual(atSource(result.cells[0], 65, 40), [230, 170, 25, 128]);
  const inspected = api.inspectStickerPixels(source, result.cells, options);
  assert(inspected.countPassed); assert(inspected.outputs.every(row => row.pixelsEqual && row.corePixelsEqual && row.edgePassed && row.transparentPassed)); assert.equal(inspected.outputs[0].corePixelCount, 1216);
  for (const [x, y, channel, value] of [[8, 8, 3, 0], [65, 40, 3, 127], [65, 40, 0, 0]]) {
    const cells = structuredClone(result.cells), cell = cells[0], p = ((y - cell.rect.y + cell.offset.y) * cell.width + x - cell.rect.x + cell.offset.x) * 4;
    cell.data[p + channel] = value;
    const row = api.inspectStickerPixels(source, cells, options).outputs[0]; assert.equal(row.pixelsEqual, false);
    if (x === 8) assert.equal(row.corePixelsEqual, false); else assert.equal(row.edgePassed, false);
  }
});

await test('缺表情与明显跨格整套退回等分并说明具体格号', () => {
  const empty = sheet(3); rect(empty, 230, 25, 30, 40, [0, 0, 0, 0]);
  const a = api.splitStickerPixels(empty, { n: 3, background: 'transparent' });
  assert.equal(a.method, 'grid'); assert.match(a.reason, /第\s*3\s*格.*没找到表情/); assert.deepEqual(a.cells[2].rect, { x: 200, y: 0, w: 100, h: 100 });
  const crossed = sheet(3); rect(crossed, 70, 5, 110, 90, [50, 40, 100, 255]);
  const b = api.splitStickerPixels(crossed, { n: 3, background: 'transparent' });
  assert.equal(b.method, 'grid'); assert.match(b.reason, /越过格界/); assert(b.cells.every(c => c.transparentRatio > 0));
});
await test('不足四乘四的尺寸和非法背景不静默更正', () => {
  assert.throws(() => api.splitStickerPixels(sheet(3), { n: 5, background: 'transparent' }), /3|4|宫格/);
  assert.throws(() => api.splitStickerPixels({ width: 2, height: 2, data: new Uint8ClampedArray(16) }, { n: 4, background: 'transparent' }), /尺寸|宫格/);
  assert.throws(() => api.splitStickerPixels(sheet(3), { n: 3, background: 'white' }), /背景/);
});
await test('纯绿与品红去底包括封闭孔，色溢只改软边且所有不透明核心不变', () => {
  for (const key of ['#00FF00', '#FF00FF']) {
    const source = sheet(3, key), rgb = key === '#00FF00' ? [0, 255, 0, 255] : [255, 0, 255, 255];
    for (let i = 0; i < 9; i++) {
      const x = i % 3 * 100 + 30, y = Math.floor(i / 3) * 100 + 25;
      rect(source, x, y, 30, 1, key === '#00FF00' ? [20, 145, 50, 255] : [145, 15, 178, 255]);
      rect(source, x + 8, y + 10, 8, 8, rgb);
    }
    const options = { n: 3, background: 'key', keyColor: key }, result = api.splitStickerPixels(source, options);
    assert.equal(result.method, 'object'); assert.equal(result.keyColor, key); assert.equal(result.cells.length, 9);
    for (const c of result.cells) { assert(c.transparentRatio > 0); assert(c.edgeChangedPixels > 0); assert(c.edgeMaxDifference > 0); assert(c.edgeMaxDifference <= api.STICKER_EDGE_MAX_DIFFERENCE); copiedPixels(c, source); }
    const inspected = api.inspectStickerPixels(source, result.cells, options);
    assert(inspected.outputs.every(o => o.pixelsEqual && o.corePixelsEqual && o.transparentPassed && o.edgePassed));
  }
});
await test('绿色占比严格大于百分之五才选品红，透明绿色不计入', () => {
  const source = { width: 100, height: 100, data: new Uint8ClampedArray(40000) }; rect(source, 0, 0, 100, 100, [200, 100, 50, 255]);
  rect(source, 0, 0, 100, 5, [0, 210, 40, 255]); assert.equal(api.chooseStickerKeyColor(source), '#00FF00');
  rect(source, 0, 5, 1, 1, [0, 210, 40, 255]); assert.equal(api.chooseStickerKeyColor(source), '#FF00FF');
  rect(source, 0, 0, 100, 6, [0, 210, 40, 0]); assert.equal(api.chooseStickerKeyColor(source), '#00FF00');
});
await test('检查拒绝缺图、乱序、核心改色、额外背景及边缘篡改', () => {
  const source = sheet(3), options = { n: 3, background: 'transparent' }, result = api.splitStickerPixels(source, options);
  assert.equal(api.inspectStickerPixels(source, result.cells.slice(1), options).countPassed, false);
  assert(api.inspectStickerPixels(source, [...result.cells].reverse(), options).outputs.some(o => !o.pixelsEqual));
  for (const alter of ['core', 'background', 'empty']) {
    const cells = structuredClone(result.cells), c = cells[0];
    if (alter === 'core') { const p = c.data.findIndex((v, i) => i % 4 === 3 && v === 255) - 3; c.data[p]++; }
    else if (alter === 'background') c.data.set([1, 2, 3, 255], 0); else c.data.fill(0);
    const checked = api.inspectStickerPixels(source, cells, options); assert.equal(checked.outputs[0].pixelsEqual, false, alter);
  }
  const keyed = sheet(3, '#00FF00'); rect(keyed, 30, 25, 30, 1, [20, 145, 50, 255]);
  const keyOptions = { n: 3, background: 'key', keyColor: '#00FF00' }, keyResult = api.splitStickerPixels(keyed, keyOptions);
  for (const channel of [0, 3]) {
    const cells = structuredClone(keyResult.cells), c = cells[0], p = c.data.findIndex((v, i) => i % 4 === 3 && v > 0 && v < 255) - 3;
    assert(p >= 0); c.data[p + channel] = c.data[p + channel] < 128 ? c.data[p + channel] + 64 : c.data[p + channel] - 64;
    const row = api.inspectStickerPixels(keyed, cells, keyOptions).outputs[0]; assert.equal(row.pixelsEqual, false); assert.equal(row.edgePassed, false);
  }
});

await test('非整除尺寸退回等分时按整数共边覆盖原图，方形补透明不缩放', () => {
  const width = 307, height = 299, source = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  rect(source, 30, 25, 25, 30, [50, 60, 70, 255]);
  const result = api.splitStickerPixels(source, { n: 3, background: 'transparent' });
  assert.equal(result.method, 'grid'); assert.equal(result.cells.length, 9);
  assert.equal(result.cells[0].rect.x + result.cells[0].rect.w, result.cells[1].rect.x);
  assert.equal(result.cells[1].rect.x + result.cells[1].rect.w, result.cells[2].rect.x);
  assert.equal(result.cells[2].rect.x + result.cells[2].rect.w, width);
  assert.equal(result.cells[8].rect.y + result.cells[8].rect.h, height);
  assert.equal(result.cells.reduce((sum, c) => sum + c.rect.w * c.rect.h, 0), width * height);
  assert(result.cells.every(c => c.width === c.height)); assert.equal(copiedPixels(result.cells[0], source), 750);
});

if (!process.argv.includes('--pure')) await test('真实Worker与主线程、不可用回退逐像素一致，输出独立复验并释放取消任务', async () => {
  const port = Number(process.env.MOMO_QA_PORT);
  assert(Number.isInteger(port) && port >= 1 && port <= 65535, '请通过MOMO_QA_PORT提供合法QA端口');
  const origin = `http://127.0.0.1:${port}`, errors = [], external = [];
  const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: [] }, logLevel: 'error',
    plugins: [{ name: 'sticker-pixel-offline', configureServer(vite) { vite.middlewares.use('/__sticker-pixels', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body>本地表情拆分测试</body></html>'); }); } }],
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, preTransformRequests: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
  let browser;
  try {
    const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
    await server.listen(); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    const page = await browser.newPage(); page.setDefaultTimeout(60000); page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/*', route => { const u = new URL(route.request().url()); if (u.origin !== origin && !['data:', 'blob:'].includes(u.protocol)) { external.push(u.origin); return route.abort(); } return route.continue(); });
    await page.addInitScript(() => { window.stickerWorkers = { created: 0, terminated: 0 }; const Native = window.Worker; window.Worker = class extends Native { constructor(...args) { super(...args); window.stickerWorkers.created++; } terminate() { window.stickerWorkers.terminated++; super.terminate(); } }; });
    await page.goto(origin + '/__sticker-pixels');
    const facts = await page.evaluate(async () => {
      const client = await import('/src/core/stickerPixelClient.ts'), { readImagePixels } = await import('/src/core/imagePixels.ts');
      const check = (v, m) => { if (!v) throw Error(m); }, rows = [];
      for (const [n, background, keyColor] of [[3, 'transparent'], [4, 'transparent'], [3, 'key', '#00FF00'], [4, 'key', '#FF00FF']]) {
        const c = document.createElement('canvas'); c.width = c.height = n * 100; const ctx = c.getContext('2d');
        if (background === 'key') { ctx.fillStyle = keyColor; ctx.fillRect(0, 0, c.width, c.height); }
        for (let i = 0; i < n * n; i++) {
          const x = i % n * 100 + 30, y = Math.floor(i / n) * 100 + 25;
          ctx.fillStyle = `rgb(${40 + i * 4},${30 + i * 2},${100 + i * 3})`; ctx.fillRect(x, y, 30, 40);
          if (background === 'key') { ctx.fillStyle = keyColor === '#00FF00' ? 'rgb(20,145,50)' : 'rgb(145,15,178)'; ctx.fillRect(x, y, 30, 1); }
        }
        const source = c.toDataURL(), options = { n, background, keyColor }, a = await client.splitStickerImage(source, options), b = await client.splitStickerImage(source, options, undefined, true);
        check(a.cells.length === n * n, 'Worker漏图');
        for (let i = 0; i < a.cells.length; i++) {
          const [aa, bb] = await Promise.all([readImagePixels(a.cells[i].src), readImagePixels(b.cells[i].src)]);
          check(aa.data.every((v, p) => v === bb.data[p]), 'Worker与回退像素不一致');
          const { src: _a, ...ma } = a.cells[i], { src: _b, ...mb } = b.cells[i]; check(JSON.stringify(ma) === JSON.stringify(mb), 'Worker与回退统计不一致');
        }
        const inspected = await client.inspectStickerImages(source, a.cells, options);
        check(inspected.countPassed && inspected.outputs.every(o => o.pixelsEqual && o.corePixelsEqual && o.corePixelCount > 0 && o.transparentPassed && o.edgePassed), 'PNG输出独立复验失败：' + JSON.stringify(inspected));
        const Original = window.Worker; window.Worker = undefined;
        const fallback = await client.splitStickerImage(source, options); window.Worker = Original;
        const [aa, bb] = await Promise.all([readImagePixels(a.cells[0].src), readImagePixels(fallback.cells[0].src)]); check(aa.data.every((v, p) => v === bb.data[p]), '无Worker回退不一致');
        rows.push({ n, background, keyColor, count: a.cells.length, corePixels: inspected.outputs.reduce((sum, row) => sum + row.corePixelCount, 0), edgeChangedPixels: inspected.outputs.reduce((sum, row) => sum + row.edgeChangedPixels, 0), passed: true });
      }
      const green = document.createElement('canvas'); green.width = green.height = 100; const g = green.getContext('2d'); g.fillStyle = '#00aa00'; g.fillRect(0, 0, 100, 100);
      const blob = await new Promise(resolve => green.toBlob(resolve)), blobUrl = URL.createObjectURL(blob);
      check(await client.chooseStickerKeyColorFromImage(blobUrl) === '#FF00FF', '参考图绿色未避开'); check((await fetch(blobUrl)).ok, '错误回收了调用方blob地址'); URL.revokeObjectURL(blobUrl);
      const aborted = new AbortController(); aborted.abort(); let rejected = false;
      try { await client.splitStickerImage(green.toDataURL(), { n: 3, background: 'transparent' }, aborted.signal); } catch (error) { rejected = error.name === 'AbortError'; } check(rejected, '预取消未拒绝');
      const pendingController = new AbortController(), pending = client.splitStickerImage(green.toDataURL(), { n: 3, background: 'transparent' }, pendingController.signal); pendingController.abort(); rejected = false;
      try { await pending; } catch (error) { rejected = error.name === 'AbortError'; } check(rejected, '在途取消未拒绝');
      check(window.stickerWorkers.created > 0, '未使用真实Worker'); check(window.stickerWorkers.created === window.stickerWorkers.terminated, 'Worker处理后未释放');
      return { rows, workers: window.stickerWorkers, cancellationPassed: true, blobPreserved: true };
    });
    const fixture = await fs.readFile(path.join(root, 'work/build-cache/g26-fixtures/g26-transparent.png'));
    const real254 = await page.evaluate(async source => {
      const client = await import('/src/core/stickerPixelClient.ts'), { readImagePixels } = await import('/src/core/imagePixels.ts');
      const image = new Image(); image.src = source; await image.decode();
      const size = 320, gap = 32, sheet = document.createElement('canvas'); sheet.width = sheet.height = size * 3;
      const context = sheet.getContext('2d');
      for (let i = 0; i < 9; i++) context.drawImage(image, i % 3 * size + gap, Math.floor(i / 3) * size + gap, size - gap * 2, size - gap * 2);
      const src = sheet.toDataURL('image/png'), pixels = await readImagePixels(src), options = { n: 3, background: 'transparent' };
      let alpha254 = 0, alpha255 = 0;
      for (let p = 3; p < pixels.data.length; p += 4) { if (pixels.data[p] === 254) alpha254++; if (pixels.data[p] === 255) alpha255++; }
      const result = await client.splitStickerImage(src, options), facts = await client.inspectStickerImages(src, result.cells, options);
      return { alpha254, alpha255, splitRatios: result.cells.map(cell => cell.transparentRatio), ...facts };
    }, 'data:image/png;base64,' + fixture.toString('base64'));
    assert(real254.alpha254 > 0, '真实2.6夹具缩放后保留254核心');
    assert.equal(real254.method, 'object'); assert.equal(real254.countPassed, true); assert.equal(real254.outputs.length, 9);
    for (const [i, row] of real254.outputs.entries()) {
      assert(row.corePixelCount > 0); assert.equal(row.pixelsEqual, true); assert.equal(row.corePixelsEqual, true); assert.equal(row.edgePassed, true);
      assert(row.transparentRatio > .05 && row.transparentRatio < .95, '透明比应反映主体外的透明区域');
      assert.equal(row.transparentRatio, real254.splitRatios[i]);
    }
    await fs.writeFile(path.join(out, 'real-alpha254.json'), JSON.stringify(real254, null, 2) + '\n');
    assert.deepEqual(errors, []); assert.deepEqual(external, []); await fs.writeFile(path.join(out, 'worker.json'), JSON.stringify({ ...facts, errors, externalRequests: external }, null, 2) + '\n');
  } finally { await browser?.close(); await server.close(); }
});

if (!process.argv.includes('--pure')) await test('真实2.6整图九格按对象拆分，所有非噪点块及黄色闪光逐像素保留', async () => {
  const port = Number(process.env.MOMO_QA_PORT);
  assert(Number.isInteger(port) && port >= 1 && port <= 65535, '请通过MOMO_QA_PORT提供合法QA端口');
  const origin = 'http://127.0.0.1:' + port, errors = [], external = [];
  const fixturePath = path.join(root, 'work/build-cache/stk-fixtures/sticker-sheet-2.6-real.png');
  const fixture = await fs.readFile(fixturePath);
  let baseline;
  if (process.env.MOMO_QA_STICKER_BASELINE) {
    const file = path.resolve(process.env.MOMO_QA_STICKER_BASELINE), relative = path.relative(root, file);
    assert(!relative.startsWith('..') && !path.isAbsolute(relative), '旧版快照必须位于本工作区');
    baseline = await fs.readFile(file, 'utf8');
  }
  const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'real-vite'), optimizeDeps: { entries: [] }, logLevel: 'error',
    plugins: [{ name: 'sticker-real-offline', configureServer(vite) { vite.middlewares.use('/__sticker-real', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body>表情整图离线回归</body></html>'); }); } }],
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, preTransformRequests: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
  let browser;
  try {
    const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
    await server.listen(); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--disk-cache-dir=' + path.join(cache, 'real-chrome-cache')] });
    const page = await browser.newPage(); page.setDefaultTimeout(60000); page.on('pageerror', error => errors.push(String(error)));
    await page.route('**/*', route => { const u = new URL(route.request().url()); if (u.origin !== origin && !['data:', 'blob:'].includes(u.protocol)) { external.push(u.origin); return route.abort(); } return route.continue(); });
    await page.goto(origin + '/__sticker-real');
    const { pictures, ...facts } = await page.evaluate(async ({ source, baseline }) => {
      const { readImagePixels } = await import('/src/core/imagePixels.ts'), client = await import('/src/core/stickerPixelClient.ts');
      const { splitStickerPixels } = await import('/src/core/stickerSplit.ts');
      const image = await readImagePixels(source), options = { n: 3, background: 'key', keyColor: '#00FF00' };
      const result = splitStickerPixels(image, options), encoded = await client.splitStickerImage(source, options), inspection = await client.inspectStickerImages(source, encoded.cells, options);
      const { width: w, height: h, data } = image, visited = new Uint8Array(w * h), queue = new Int32Array(w * h);
      const rows = Array.from({ length: 9 }, (_, index) => ({ index, components: 0, pixels: 0, smallComponents: 0, smallPixels: 0, yellowPixels: 0, smallYellowPixels: 0, missingPixels: 0, changedPixels: 0, duplicatePixels: 0 }));
      let alpha0 = 0, alpha254 = 0, alpha255 = 0, noiseComponents = 0, noisePixels = 0;
      // 独立遍历源图的8连通块；门槛与格序是任务约定，不调用拆分器生成期望。
      for (let p = 3; p < data.length; p += 4) { if (data[p] === 0) alpha0++; if (data[p] === 254) alpha254++; if (data[p] === 255) alpha255++; }
      const pixelIn = (cell, x, y) => { const xx = x - cell.rect.x + cell.offset.x, yy = y - cell.rect.y + cell.offset.y; return xx < 0 || yy < 0 || xx >= cell.width || yy >= cell.height ? -1 : (yy * cell.width + xx) * 4; };
      for (let start = 0; start < visited.length; start++) {
        if (visited[start] || data[start * 4 + 3] < 16) continue;
        let head = 0, tail = 1, sumX = 0, sumY = 0; visited[start] = 1; queue[0] = start;
        while (head < tail) {
          const pixel = queue[head++], x = pixel % w, y = Math.floor(pixel / w); sumX += x + .5; sumY += y + .5;
          for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const next = yy * w + xx;
            if (!visited[next] && data[next * 4 + 3] >= 16) { visited[next] = 1; queue[tail++] = next; }
          }
        }
        if (tail < 16) { noiseComponents++; noisePixels += tail; continue; }
        const index = Math.min(2, Math.floor(sumY / tail * 3 / h)) * 3 + Math.min(2, Math.floor(sumX / tail * 3 / w));
        const row = rows[index], cell = result.cells[index], small = tail < w * h * .0005;
        row.components++; row.pixels += tail; if (small) { row.smallComponents++; row.smallPixels += tail; }
        for (let i = 0; i < tail; i++) {
          const pixel = queue[i], x = pixel % w, y = Math.floor(pixel / w), q = pixel * 4, p = pixelIn(cell, x, y);
          if (p < 0 || cell.data[p + 3] === 0) row.missingPixels++;
          else if ([0, 1, 2, 3].some(c => cell.data[p + c] !== data[q + c])) row.changedPixels++;
          if (data[q] >= 150 && data[q + 1] >= 110 && data[q + 2] < 100 && Math.min(data[q], data[q + 1]) - data[q + 2] >= 65) { row.yellowPixels++; if (small) row.smallYellowPixels++; }
          for (const other of result.cells) if (other.index !== index) { const p = pixelIn(other, x, y); if (p >= 0 && other.data[p + 3] > 0) row.duplicatePixels++; }
        }
      }
      const montage = (split, title) => {
        const tile = 336, canvas = document.createElement('canvas'); canvas.width = tile * 3; canvas.height = tile * 3 + 36;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#111'; ctx.font = '18px sans-serif'; ctx.fillText(title, 16, 25);
        const names = ['开心', '比心', '点赞', '哭泣', '生气', '震惊', '害羞', '疑问', '无语'];
        for (const cell of split.cells) {
          const x = cell.index % 3 * tile, y = Math.floor(cell.index / 3) * tile + 36, layer = document.createElement('canvas'); layer.width = cell.width; layer.height = cell.height;
          layer.getContext('2d').putImageData(new ImageData(cell.data, cell.width, cell.height), 0, 0);
          const scale = Math.min(304 / cell.width, 296 / cell.height), dw = cell.width * scale, dh = cell.height * scale;
          ctx.drawImage(layer, x + (tile - dw) / 2, y + 8 + (296 - dh) / 2, dw, dh); ctx.fillStyle = '#111'; ctx.fillText((cell.index + 1) + ' ' + names[cell.index], x + 16, y + 324);
        }
        return canvas;
      };
      const after = montage(result, '新版：保留小装饰'), pictures = { 'after-tiles-white.png': after.toDataURL('image/png') };
      if (baseline) {
        const module = { exports: {} }; new Function('module', 'exports', baseline)(module, module.exports);
        const before = montage(module.exports.splitStickerPixels(image, options), '旧版：小装饰被删掉'); pictures['before-tiles-white.png'] = before.toDataURL('image/png');
        const combined = document.createElement('canvas'); combined.width = before.width + after.width; combined.height = after.height;
        const ctx = combined.getContext('2d'); ctx.drawImage(before, 0, 0); ctx.drawImage(after, before.width, 0); pictures['comparison-white.png'] = combined.toDataURL('image/png');
      }
      return { width: w, height: h, method: result.method, count: result.cells.length, alpha0, alpha254, alpha255, noiseComponents, noisePixels, rows, inspection, pictures };
    }, { source: 'data:image/png;base64,' + fixture.toString('base64'), baseline });
    for (const [name, data] of Object.entries(pictures)) await fs.writeFile(path.join(out, name), Buffer.from(data.split(',')[1], 'base64'));
    await fs.writeFile(path.join(out, 'real-sheet.json'), JSON.stringify({ fixture: path.relative(root, fixturePath), ...facts, errors, externalRequests: external, realModelCalls: 0 }, null, 2) + '\n');
    assert.equal(facts.width, 2048); assert.equal(facts.height, 2048); assert.equal(facts.method, 'object'); assert.equal(facts.count, 9);
    assert(facts.alpha0 > 0 && facts.alpha254 > 0, '模型返回透明背景与254主体，键色拆分仍须兼容');
    for (const row of facts.rows) {
      assert(row.components > 0 && row.pixels > 0); assert.equal(row.missingPixels, 0, '第' + (row.index + 1) + '格有>=16像素连通块丢失');
      assert.equal(row.changedPixels, 0, '原图装饰和主体须逐像素不变'); assert.equal(row.duplicatePixels, 0, '同一块不能重复分到两格');
    }
    for (const index of [0, 2, 5]) assert(facts.rows[index].smallYellowPixels > 0, '开心/点赞/震惊源图格内确有小黄色装饰，不能以空样本通过');
    assert(facts.inspection.countPassed); assert.equal(facts.inspection.method, 'object');
    assert(facts.inspection.outputs.every(row => row.dimensionsPassed && row.pixelsEqual && row.corePixelsEqual && row.corePixelCount > 0 && row.transparentPassed && row.edgePassed));
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
  } finally { await browser?.close(); await server.close(); }
});

await fs.writeFile(path.join(out, process.argv.includes('--pure') ? 'pure-summary.json' : 'summary.json'), JSON.stringify({ passed: cases.filter(v => v.passed).length, failed: cases.filter(v => !v.passed).length, cases, workerRequested: !process.argv.includes('--pure'), workerPassed: cases.some(row => row.name.startsWith('真实Worker') && row.passed), realModelCalls: 0 }, null, 2) + '\n');
if (cases.some(v => !v.passed)) process.exitCode = 1;
