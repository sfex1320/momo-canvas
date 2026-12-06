// 2048×2048 九宫格：真实 Worker + 本地配字 + 独立复检的主线程长任务与像素合同。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createServer } from './qa/p13-integ-vite.mjs';
const root = process.cwd(), require = createRequire(import.meta.url);
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk3-u/performance');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'MOMO_QA_PORT 须为合法端口');
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const origin = `http://127.0.0.1:${port}`, checks = [], errors = [], blocked = [];
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), logLevel: 'error', optimizeDeps: { entries: ['scripts/qa/sticker-performance.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
let browser, page, measured, comparison, production;
const check = async (name, run) => { try { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { checks.push({ name, passed: false, error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error.message); } };
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', downloadsPath: path.join(cache, 'downloads'), args: ['--disk-cache-dir=' + path.join(cache, 'chrome-cache')] });
  page = await browser.newPage(); page.setDefaultTimeout(120000); page.on('pageerror', error => errors.push(error.stack ?? String(error)));
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') || /^(?:data|blob):/.test(route.request().url()) ? route.continue() : (blocked.push(route.request().url()), route.abort()));
  await page.goto(origin + '/scripts/qa/sticker-performance.html', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForFunction(() => window.stickerPerformance);
  assert(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes('longtask')), '浏览器必须真实支持 longtask 观察');
  await page.evaluate(() => window.stickerPerformance.prepare());
  measured = await page.evaluate(() => window.stickerPerformance.measure());
  console.log(JSON.stringify({ duration: measured.duration, phases: measured.phases.map(row => ({ name: row.name, ms: row.end - row.start })), longtasks: measured.longtasks, workers: measured.workers, mainReadbacks: measured.mainReadbacks }));
  await check('2048九格拆分、配字及独立检查期间主线程无超过200ms长任务', () => assert(measured.longtasks.every(entry => entry.duration <= 200), JSON.stringify(measured.longtasks)));
  await check('拆分、配字和复检均在Worker完成，主线程不读取像素且全部Worker终止', () => { assert(measured.workers.created >= 3, '至少拆分、配字、复检三个任务'); assert.equal(measured.workers.created, measured.workers.terminated); assert.equal(measured.mainReadbacks, 0); });
  await check('九格结果通过原有完整像素与配字检查', () => { assert.equal(measured.method, 'object'); assert.equal(measured.count, 9); assert(measured.inspection.countPassed); assert(measured.inspection.outputs.every(row => row.dimensionsPassed && row.pixelsEqual && row.corePixelsEqual && row.edgePassed && row.transparentPassed && row.caption?.renderedPixelsEqual)); });
  comparison = await page.evaluate(() => window.stickerPerformance.compare());
  await check('Worker与旧主线程配字逐像素一致，布局、字体与透明统计完全一致', () => { assert.equal(comparison.rows.length, 9); for (const row of comparison.rows) { assert.equal(row.differences, 0, JSON.stringify(row)); assert.equal(row.metadataEqual, true, JSON.stringify(row)); } });
  await check('默认样式与卡通样式使用相同本机字体和字框，包含254Alpha的像素与原路径一致', () => { assert.equal(comparison.defaultRows.length, 2); assert(comparison.defaultRows.every(row => row.pixelsEqual && row.fontEqual && row.boxEqual), JSON.stringify(comparison.defaultRows)); assert(comparison.nearOpaquePixelsEqual); });
  await check('缺少Worker时真实执行相同算法，九格像素与独立复检均不变', () => { assert.equal(comparison.fallbackRows.length, 9); assert(comparison.fallbackRows.every(Boolean)); assert(comparison.fallbackPassed); });
  await check('篡改配字元数据或字框外主体仍被拒绝，提前及在途取消仍返回AbortError', () => { assert(comparison.tamperedMetadataRejected); assert(comparison.tamperedPixelsRejected); assert(comparison.canceled); assert(comparison.inFlightCanceled); });
  if (process.argv.includes('--production-worker')) {
    const dist = path.resolve(process.env.MOMO_QA_DIST ?? ''), relative = path.relative(root, dist);
    assert(process.env.MOMO_QA_DIST && relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative), '生产 Worker 必须来自当前工作区的实际构建');
    assert(process.env.MOMO_QA_BUNDLE_REPORT, '生产 Worker 验收需要本轮实际构建报告');
    const report = JSON.parse(await fs.readFile(process.env.MOMO_QA_BUNDLE_REPORT, 'utf8'));
    // 主线程兼容模块也会生成同名前缀 chunk；真正 Worker 由 Vite 记录为 JS asset。
    const workers = report.jsAssets.filter(row => /^assets\/stickerPixelWorker-[\w-]+\.js$/.test(row.file));
    assert.equal(workers.length, 1, '本轮构建应含一个表情 Worker 产物');
    const workerFile = path.join(dist, workers[0].file), workerBytes = await fs.readFile(workerFile);
    assert.equal(workerBytes.length, workers[0].bytes); assert.equal(createHash('sha256').update(workerBytes).digest('hex'), workers[0].sha256, 'Worker 必须匹配本轮产物哈希');
    const workerUrl = origin + '/' + path.relative(root, workerFile).replaceAll('\\', '/');
    production = await page.evaluate(url => window.stickerPerformance.measure(url), workerUrl);
    await check('实际生产Worker完成2048九格配字复检，无主线程像素读取、长任务或资源残留', () => {
      assert.equal(production.workers.created, 3); assert.equal(production.workers.terminated, 3); assert.equal(production.mainReadbacks, 0);
      assert(production.longtasks.every(entry => entry.duration <= 200), JSON.stringify(production.longtasks));
      assert(production.inspection.countPassed && production.inspection.outputs.every(row => row.pixelsEqual && row.corePixelsEqual && row.edgePassed && row.transparentPassed && row.caption?.renderedPixelsEqual));
    });
    const productionPixels = await page.evaluate(() => window.stickerPerformance.compare());
    await check('实际生产Worker与原主线程路径逐像素及元数据一致', () => { assert.equal(productionPixels.rows.length, 9); assert(productionPixels.rows.every(row => row.differences === 0 && row.metadataEqual)); });
    production.workerFile = path.relative(root, workerFile);
  }
  await check('没有页面异常与外部请求', () => { assert.deepEqual(errors, []); assert.deepEqual(blocked, []); });
} finally {
  await fs.writeFile(path.join(out, 'results.json'), JSON.stringify({ checks, measured, comparison, production, errors, blocked }, null, 2));
  await browser?.close(); await server.close();
}
process.exitCode = checks.some(row => !row.passed) || errors.length ? 1 : 0;
