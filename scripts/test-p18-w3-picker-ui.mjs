import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {createServer} from "./qa/p13-integ-vite.mjs";
import react from '@vitejs/plugin-react';

const root = process.cwd();
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p18-w3/browser');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? "work/build-cache/qa/test-p18-w3-picker-ui");
for (const value of [root, cache, evidence]) assert.match(value, /^G:[\\/]/i);
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true });
await mkdir(evidence, { recursive: true });
const runtime = createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js');
const { chromium } = runtime('playwright');
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/scripts/qa/p18-w3-picker.tsx"></script></html>';
const server = await createServer({
  configFile: false, root, cacheDir: join(cache, 'vite'),
  plugins: [{ name: 'p18-w3-isolated-html', configureServer(dev) {
    dev.middlewares.use('/__qa/picker.html', (_req, res, next) => {
      dev.transformIndexHtml('/__qa/picker.html', html).then(body => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(body);
      }).catch(next);
    });
  } }, react()],
  server: { host: '127.0.0.1', port: Number(process.env.MOMO_QA_PORT ?? 1630), strictPort: true,
    watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  optimizeDeps: { entries: ['scripts/qa/p18-w3-picker.tsx'] },
});
let browser;
const errors = [], external = [], screenshots = [], metrics = {}, checks = [];
async function check(name, body) {
  try { await body(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.stack }); throw error; }
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', env: process.env, args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(180000);
  page.setDefaultNavigationTimeout(180000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    external.push(url.origin); return route.abort();
  });
  const base = `http://127.0.0.1:${server.config.server.port}/__qa/picker.html`;
  await page.goto(base + '?view=settings', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.dm-grid .model-picker .pop-trigger');
  await check('设置页默认、直选及通用下拉提供完整悬停名称', async () => {
    const follow = page.locator('[data-qa="default-picker"] .pop-trigger');
    assert.equal(await follow.getAttribute('title'), '跟随默认 · 测试服务商完整名称 · quality-image-model-version-2026-ultra-long');
    const codex = page.locator('.dm-grid .pop-trigger').first();
    assert.equal(await codex.getAttribute('title'), '已指定 · Codex 会员 · 本机桥接 · Codex 对话');
    assert.equal(await page.locator('[data-qa="plain-picker"] .pop-trigger').getAttribute('title'), '其他入口的完整模型名称');
    assert.equal(await page.locator('[data-qa="custom-title"] .pop-trigger').getAttribute('title'), '自定义说明');
    await page.evaluate(() => window.p18W3QA.useSettings.getState().update('modelPickerMode', 'provider'));
    assert.equal(await codex.getAttribute('title'), '已指定 · Codex 会员 · 本机桥接 · Codex 对话');
    await page.evaluate(() => window.p18W3QA.useSettings.getState().update('modelPickerMode', 'flat'));
  });
  const grid = page.locator('.dm-grid');
  const measure = async locator => locator.evaluate(el => ({ width: el.getBoundingClientRect().width, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, text: el.textContent, title: el.getAttribute('title') }));
  await check('设置页按卡片空间伸展，三主题和窄窗口保留原顺序', async () => {
    const first = grid.locator('.pop-trigger').first();
    const old = await page.addStyleTag({ content: '.dm-grid{grid-template-columns:repeat(5,minmax(0,1fr))!important}@media(max-width:1180px){.dm-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}}' });
    metrics.settingsBefore = await measure(first); await old.evaluate(el => el.remove());
    metrics.settingsAfter = await measure(first);
    assert.ok(metrics.settingsAfter.width > metrics.settingsBefore.width + 40, JSON.stringify(metrics));
    for (const [theme, width] of [['light', 1440], ['dark', 1440], ['black', 1440], ['light', 720]]) {
      await page.setViewportSize({ width, height: 900 }); await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      await grid.scrollIntoViewIfNeeded();
      const bounds = await grid.evaluate(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, scroll: el.scrollWidth, client: el.clientWidth, labels: [...el.querySelectorAll('.dm-lab')].map(n => n.textContent) }; });
      metrics[`settings-${theme}-${width}`] = bounds;
      assert.ok(bounds.left >= 0 && bounds.right <= width && bounds.scroll <= bounds.client + 1, JSON.stringify(bounds));
      const file = `settings-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, file), animations: 'disabled' }); screenshots.push(file);
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + '?view=generation', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.gd-toolbar .model-picker .pop-trigger');
  await check('生图节点显示完整悬停名称，触发器按内容伸展且不溢出', async () => {
    const trigger = page.locator('.gd-toolbar .model-picker .pop-trigger').first();
    const old = await page.addStyleTag({ content: '.gd-toolbar .model-picker .pt-label{max-width:190px!important}' });
    metrics.generationBefore = await measure(trigger); await old.evaluate(el => el.remove());
    metrics.generationAfter = await measure(trigger);
    assert.ok(metrics.generationAfter.width > metrics.generationBefore.width + 20, JSON.stringify(metrics));
    for (const [theme, width] of [['light', 1440], ['dark', 1440], ['black', 1440], ['light', 720]]) {
      await page.setViewportSize({ width, height: 900 }); await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      await trigger.hover();
      assert.equal(await trigger.getAttribute('title'), '跟随默认 · 测试服务商完整名称 · quality-image-model-version-2026-ultra-long');
      const box = await trigger.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
      metrics[`generation-${theme}-${width}`] = { ...box, title: await trigger.getAttribute('title') };
      const file = `generation-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, file), animations: 'disabled' }); screenshots.push(file);
    }
  });
  await check('无未捕获页面错误或外部请求', () => { assert.deepEqual(errors, []); assert.deepEqual(external, []); });
} catch (error) { console.error(error.stack); process.exitCode = 1; }
finally {
  await browser?.close(); await server.close();
  await writeFile(join(evidence, 'picker-ui.json'), JSON.stringify({ exitCode: process.exitCode ?? 0, checks, metrics, screenshots, errors, external, realModelRequests: 0, nativeTitleScreenshot: '浏览器原生 title 不进入 Playwright 页面截图，完整内容由 DOM 断言和本记录核验' }, null, 2) + '\n');
}
