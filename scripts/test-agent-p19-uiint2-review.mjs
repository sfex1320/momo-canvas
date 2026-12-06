import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-uiint2/browser');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(cache, 'evidence'));
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const port = Number(process.env.MOMO_QA_PORT ?? 2120), origin = `http://127.0.0.1:${port}`;
const server = await createServer({ root: process.cwd(), configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: ['scripts/qa/agent-p19-uiint.html'] }, server: { host: '127.0.0.1', port, strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
const errors = [], requests = [], checks = {}, screenshots = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if (!['http:', 'https:'].includes(url.protocol) || url.origin === origin) return route.continue(); requests.push(url.origin); return route.abort(); });
  async function open(width = 1440) {
    const page = await context.newPage(); page.on('pageerror', error => errors.push(String(error)));
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin + '/scripts/qa/agent-p19-uiint.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => window.p19Uiint?.ready());
    await page.evaluate(() => window.p19Uiint.setTheme('light'));
    await page.evaluate(async () => { await window.p19Uiint.setViewport({ x: 0, y: 0, zoom: .4 }); });
    await page.locator('.react-flow__node').first().waitFor(); await page.waitForTimeout(300);
    await page.evaluate(() => window.p19Uiint.resetStarts());
    return page;
  }
  async function apply(page) {
    await page.evaluate(() => { window.p19Uiint.begin(); window.p19Uiint.finish(); });
    await page.waitForFunction(() => window.p19Uiint.state().starts > 0, null, { timeout: 15000 });
    await page.waitForTimeout(400);
  }
  const page = await open(); await apply(page);
  const hint = page.getByText('排版完成后会自动对准分区；期间调整视图或切换画布时保留当前位置。', { exact: true });
  await hint.waitFor({ state: 'attached' });
  assert.equal(await hint.count(), 1, '说明只保留一处');
  assert.equal(await hint.isVisible(), false, '任务卡默认不显示自动对准说明');
  assert.equal(await page.locator('.ag-run-results').getByText('排版完成后会自动对准分区', { exact: false }).count(), 0, '成果区不再常驻说明');
  const details = page.locator('.ag-run-details');
  assert.equal(await details.getAttribute('open'), null, '详细记录默认收起');
  await details.locator('summary').first().click();
  assert.equal(await hint.isVisible(), true, '展开详细记录后可查看说明');
  assert.equal(await details.getByText('排版完成后会自动对准分区', { exact: false }).count(), 1);
  const style = await hint.evaluate(el => { const probe = document.createElement('span'); probe.style.color = 'var(--text-3)'; document.body.append(probe); const expectedColor = getComputedStyle(probe).color; probe.remove(); return { width: el.getBoundingClientRect().width, parentWidth: el.parentElement.clientWidth - parseFloat(getComputedStyle(el.parentElement).paddingLeft) - parseFloat(getComputedStyle(el.parentElement).paddingRight), fontSize: getComputedStyle(el).fontSize, color: getComputedStyle(el).color, expectedColor }; });
  assert(style.width >= style.parentWidth - 2 && parseFloat(style.fontSize) <= 12 && style.color === style.expectedColor, '说明保留完整内容宽度、灰色小字：' + JSON.stringify(style));
  await details.locator('summary').first().click(); assert.equal(await hint.isVisible(), false);
  checks.hint = { defaultHidden: true, detailsVisible: true, hiddenAgain: true, style };
  const before = await page.evaluate(() => window.p19Uiint.state());
  await page.evaluate(() => window.p19Uiint.repeat()); await page.waitForTimeout(450);
  const after = await page.evaluate(() => window.p19Uiint.state());
  assert.equal(before.starts, 1); assert.equal(after.starts, 1); assert.deepEqual(after.viewport, before.viewport);
  checks.once = { before, after };
  for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(value => window.p19Uiint.setTheme(value), theme); await page.waitForTimeout(80);
    const file = `review-${theme}.png`; await page.screenshot({ path: path.join(out, file), animations: 'disabled' }); screenshots.push(file);
  }
  await page.close();
  const narrow = await open(390); await apply(narrow);
  assert.equal(await narrow.getByText('排版完成后会自动对准分区', { exact: false }).isVisible(), false);
  assert(await narrow.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '窄窗口不能横向溢出');
  await narrow.screenshot({ path: path.join(out, 'review-narrow.png'), animations: 'disabled' }); screenshots.push('review-narrow.png'); await narrow.close();
  const manual = await open(); await manual.evaluate(() => window.p19Uiint.begin());
  const canvas = await manual.locator('.uiint-canvas').boundingBox();
  await manual.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2); await manual.mouse.wheel(0, -300); await manual.waitForTimeout(250);
  const moved = await manual.evaluate(() => window.p19Uiint.state()); assert(moved.starts > 0);
  await manual.evaluate(() => window.p19Uiint.finish()); await manual.waitForTimeout(650);
  const stayed = await manual.evaluate(() => window.p19Uiint.state());
  assert.equal(stayed.starts, moved.starts); assert.deepEqual(stayed.viewport, moved.viewport);
  checks.manual = { before: moved, after: stayed }; await manual.close();
  assert.deepEqual(errors, []); assert.deepEqual(requests, []);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ checks, screenshots, errors, externalRequests: requests, exitCode: 0 }, null, 2));
  console.log('PASS 说明默认隐藏、详情可见、自动对准一次、手动缩放及三主题/窄窗');
} catch (error) { await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error), checks, errors, externalRequests: requests }, null, 2)); throw error; }
finally { await browser?.close(); await server.close(); }
