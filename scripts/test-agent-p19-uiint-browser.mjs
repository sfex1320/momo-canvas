import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-uiint/browser');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const port = Number(process.env.MOMO_QA_PORT ?? 2120), origin = `http://127.0.0.1:${port}`;
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: ['scripts/qa/agent-p19-uiint.html'] }, server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
const errors = [], externalRequests = [], screenshots = [], checks = {};
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if (!['http:', 'https:'].includes(url.protocol) || url.origin === origin) return route.continue(); externalRequests.push(url.origin); return route.abort(); });
  async function open(width = 1440, offscreen = false) {
    const page = await context.newPage(); page.on('pageerror', error => errors.push(String(error)));
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin + '/scripts/qa/agent-p19-uiint.html' + (offscreen ? '?offscreen=1' : ''), { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => window.p19Uiint?.ready());
    await page.evaluate(() => window.p19Uiint.setTheme('light'));
    await page.evaluate(async () => { await window.p19Uiint.setViewport({ x: 0, y: 0, zoom: .4 }); });
    await page.locator('.react-flow__node').first().waitFor();
    await page.waitForTimeout(300);
    if (offscreen) await page.evaluate(async () => { await window.p19Uiint.setViewport({ x: -10000, y: -10000, zoom: .4 }); });
    await page.waitForTimeout(150);
    await page.evaluate(() => window.p19Uiint.resetStarts());
    return page;
  }
  async function applyAndWait(page) {
    await page.evaluate(() => { window.p19Uiint.begin(); window.p19Uiint.finish(); });
    await page.waitForFunction(() => window.p19Uiint.state().starts > 0, null, { timeout: 15000 });
    await page.waitForTimeout(400);
    const state = await page.evaluate(() => window.p19Uiint.state());
    const bounds = await page.evaluate(() => {
      const canvas = document.querySelector('.uiint-canvas').getBoundingClientRect();
      return window.p19Uiint.state().groups.map(id => { const node = document.querySelector(`.react-flow__node[data-id="${id}"]`).getBoundingClientRect(); return { id, left: node.left - canvas.left, top: node.top - canvas.top, right: node.right - canvas.left, bottom: node.bottom - canvas.top, canvasWidth: canvas.width, canvasHeight: canvas.height }; });
    });
    for (const b of bounds) assert(b.left >= -1 && b.top >= -1 && b.right <= b.canvasWidth + 1 && b.bottom <= b.canvasHeight + 1, '自动对准后分区应完整可见：' + JSON.stringify(b));
    return { state, bounds };
  }
  const page = await open();
  checks.applied = await applyAndWait(page);
  const beforeRepeat = await page.evaluate(() => window.p19Uiint.state());
  await page.evaluate(() => window.p19Uiint.repeat()); await page.waitForTimeout(450);
  const afterRepeat = await page.evaluate(() => window.p19Uiint.state());
  assert.equal(afterRepeat.starts, beforeRepeat.starts, '重复发布同一回执不能再次触发视图动画');
  assert.deepEqual(afterRepeat.viewport, beforeRepeat.viewport);
  checks.once = { before: beforeRepeat, after: afterRepeat };
  // 审查修正（uiint2）：说明移入默认收起的「详细记录」，成果区不再常驻；展开后的可见性与样式由 test-agent-p19-uiint2-review.mjs 检查。
  assert.equal(await page.locator('.ag-run-results').getByText('排版完成后会自动对准分区', { exact: false }).count(), 0, '成果区不再常驻自动对准说明');
  checks.hintInResults = 0;
  for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(value => window.p19Uiint.setTheme(value), theme); await page.waitForTimeout(80);
    const file = `auto-fit-${theme}.png`; await page.screenshot({ path: path.join(out, file), animations: 'disabled' }); screenshots.push(file);
  }
  await page.close();
  const narrow = await open(390); checks.narrow = await applyAndWait(narrow);
  assert(await narrow.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '窄窗口不能横向溢出');
  await narrow.screenshot({ path: path.join(out, 'auto-fit-narrow.png'), animations: 'disabled' }); screenshots.push('auto-fit-narrow.png'); await narrow.close();
  const offscreen = await open(1440, true); checks.offscreen = await applyAndWait(offscreen); await offscreen.close();
  const other = await open();
  await other.evaluate(() => { window.p19Uiint.begin('another-board'); window.p19Uiint.finish(); }); await other.waitForTimeout(500);
  checks.otherBoard = await other.evaluate(() => window.p19Uiint.state());
  assert.equal(checks.otherBoard.starts, 0, '非当前画布不能触发视图动画'); await other.close();
  const manual = await open();
  await manual.evaluate(() => window.p19Uiint.begin());
  const canvas = await manual.locator('.uiint-canvas').boundingBox();
  await manual.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2); await manual.mouse.wheel(0, -300); await manual.waitForTimeout(250);
  const beforeFinish = await manual.evaluate(() => window.p19Uiint.state()); assert(beforeFinish.starts > 0, '滚轮必须真实改变视图');
  await manual.evaluate(() => window.p19Uiint.finish()); await manual.waitForTimeout(650);
  const afterFinish = await manual.evaluate(() => window.p19Uiint.state());
  assert.equal(afterFinish.starts, beforeFinish.starts, '用户缩放后不应再自动对准'); assert.deepEqual(afterFinish.viewport, beforeFinish.viewport);
  checks.manual = { before: beforeFinish, after: afterFinish }; await manual.close();
  const programmatic = await open();
  await programmatic.evaluate(() => window.p19Uiint.begin());
  await programmatic.evaluate(async () => { await window.p19Uiint.setViewport({ x: 25, y: 30, zoom: .5 }); });
  await programmatic.waitForTimeout(100);
  const beforeProgrammaticFinish = await programmatic.evaluate(() => window.p19Uiint.state());
  await programmatic.evaluate(() => window.p19Uiint.finish());
  await programmatic.waitForFunction(previous => window.p19Uiint.state().starts > previous, beforeProgrammaticFinish.starts, { timeout: 15000 });
  await programmatic.waitForTimeout(400);
  checks.programmatic = { before: beforeProgrammaticFinish, after: await programmatic.evaluate(() => window.p19Uiint.state()) };
  await programmatic.close();
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ checks, screenshots, errors, externalRequests, exitCode: 0 }, null, 2));
  console.log('PASS 真实 ReactFlow 自动对准、只一次、非当前画布、真实滚轮与三主题/窄窗截图');
} catch (error) {
  await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error), checks, errors, externalRequests }, null, 2)); throw error;
} finally { await browser?.close(); await server.close(); }
