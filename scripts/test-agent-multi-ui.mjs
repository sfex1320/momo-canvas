// 真实节点组件与内存Store；仅使用本地画布图片，不初始化应用或请求模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';
const root = process.cwd(), require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-multiint/ui'), out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/ui');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache, MOMO_P13_INTEG: process.env.MOMO_P13_INTEG ?? '1', MOMO_QA_CACHE: cache, MOMO_QA_VITE_CACHE: path.join(cache, 'vite') });
const port = Number(process.env.MOMO_QA_PORT ?? 2203), origin = 'http://127.0.0.1:' + port;
assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && !(port >= 1761 && port <= 1860), '本任务界面验收端口须为2080–2099');
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: ['scripts/qa/multiUi.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, preTransformRequests: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, esbuild: { jsx: 'automatic' } });
const errors = [], external = [], shots = [], colors = {}, imagePixels = {};
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: ['--explicitly-allowed-ports=' + port], executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1180 } });
  page.on('pageerror', error => errors.push(String(error)));
  await page.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) { external.push(url.origin); return route.abort(); } return route.continue(); });
  await page.goto(origin + '/scripts/qa/multiUi.html', { waitUntil: 'commit', timeout: 120000 });
  await page.waitForFunction(() => window.p19MultiUI?.ready, {}, { timeout: 90000 });
  await page.waitForFunction(() => [...document.images].every(image => image.complete && image.naturalWidth > 0), {}, { timeout: 30000 });
  await page.evaluate(() => window.p19MultiUI.fit());
  assert.equal(await page.locator('.react-flow__node-imageEdit').count(), 2);
  assert.equal(await page.locator('.react-flow__node-storyboard').count(), 1);
  assert.equal(await page.locator('.react-flow__node-charCard').count(), 1);
  assert.equal(await page.locator('.react-flow__node-ecomImage').count(), 1);
  assert.equal(await page.locator('[data-id="parts"]').getByRole('button', { name: '打开拆件面板', exact: true }).count(), 1);
  assert(await page.locator('[data-id="parts"]').getByText('等待确认框选', { exact: false }).count());
  assert(await page.locator('[data-id="preset"]').getByText('Agent 模板 · 4张', { exact: false }).count());
  assert.equal(await page.locator('[data-id="storyboard"] .sb-shot').count(), 2);
  assert.equal(await page.locator('[data-id="storyboard"] .sb-shot img').count(), 2, '每镜必须能看到实际图片');
  assert(await page.locator('[data-id="char"]').getByText('等待确认勾选', { exact: false }).count());
  assert(await page.locator('[data-id="ecom"]').getByText('2片已拼接', { exact: false }).count());
  const notices = await page.getByLabel('创作助手处理说明', { exact: true }).evaluateAll(elements => elements.map(element => ({ text: element.textContent, width: element.clientWidth, scroll: element.scrollWidth, whiteSpace: getComputedStyle(element).whiteSpace, children: [...element.children].map(child => ({ width: child.clientWidth, scroll: child.scrollWidth, whiteSpace: getComputedStyle(child).whiteSpace })) })));
  await fs.writeFile(path.join(out, 'notice-layout.json'), JSON.stringify(notices, null, 2) + '\n');
  for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(theme => window.p19MultiUI.setTheme(theme), theme);
    await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
    colors[theme] = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, text: getComputedStyle(document.body).color }));
    const filename = theme + '.png', screenshot = await page.screenshot({ path: path.join(out, filename), animations: 'disabled' }); shots.push(filename);
    const bounds = await page.locator('[data-id="storyboard"] .sb-shot img').first().boundingBox();
    imagePixels[theme] = await page.evaluate(async ({ source, rect }) => {
      const image = new Image(); image.src = source; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = Math.floor(rect.width * .8); canvas.height = Math.floor(rect.height * .7);
      const context = canvas.getContext('2d'); context.drawImage(image, Math.floor(rect.x + rect.width * .1), Math.floor(rect.y + rect.height * .1), canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data, colors = new Set();
      for (let i = 0; i < data.length; i += 16) colors.add(data[i] + ',' + data[i + 1] + ',' + data[i + 2]);
      return { colorCount: colors.size, width: canvas.width, height: canvas.height };
    }, { source: 'data:image/png;base64,' + screenshot.toString('base64'), rect: bounds });
    assert(imagePixels[theme].colorCount >= 4, theme + '截图中分镜实际图片不能只剩单色占位');
  }
  assert.equal(new Set(Object.values(colors).map(JSON.stringify)).size, 3, '三主题颜色应实际不同');
  await page.setViewportSize({ width: 360, height: 840 });
  for (const id of ['parts', 'char']) {
    await page.evaluate(id => window.p19MultiUI.focus(id), id);
    const bounds = await page.locator('[data-id="' + id + '"]').boundingBox();
    assert(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 360, id + '节点在360px窄窗内完整显示');
    const filename = 'narrow-' + id + '.png'; await page.screenshot({ path: path.join(out, filename), animations: 'disabled' }); shots.push(filename);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.evaluate(() => window.p19MultiUI.focus('parts'));
  await page.locator('[data-id="parts"]').getByRole('button', { name: '打开拆件面板', exact: true }).click();
  const opened = await page.evaluate(() => window.p19MultiUI.ui());
  assert.equal(opened.layerEditorNodeId, 'parts'); assert.equal(opened.layerEditorMode, 'quick'); assert.equal(opened.quickElementStep, 2);
  for (const id of ['storyboard', 'char', 'ecom']) assert.equal(await page.locator('[data-id="' + id + '"] .btn.primary').first().isDisabled(), true, '助手任务的付费按钮须回到原任务卡执行');
  await page.setViewportSize({ width: 1440, height: 1180 }); await page.evaluate(() => window.p19MultiUI.fit());
  await page.locator('[data-id="ecom"]').getByRole('button', { name: /^切片工作台/ }).click();
  const workshop = page.getByRole('dialog', { name: /切片工作台/ }); await workshop.waitFor();
  assert.equal(await workshop.getByRole('button', { name: '生成切片', exact: true }).isDisabled(), true, '切片工作台也须沿原任务卡授权执行');
  const regenerate = workshop.getByRole('button', { name: '重新生成本切片（按当前参考图与风格）', exact: true });
  assert.equal(await regenerate.count(), 2); for (const button of await regenerate.all()) assert.equal(await button.isDisabled(), true, '工作台不能绕过助手任务重生成切片');
  await workshop.getByRole('button', { name: '关闭', exact: true }).click();
  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ shots, colors, imagePixels, errors, externalRequests: external, opened, exitCode: 0,
    scope: '真实多阶段节点组件；离线图片与内存Store；拆件入口定位到步骤2；未运行真实模型或原生应用。' }, null, 2) + '\n');
  console.log('PASS multi nodes three themes, two 360px views, manual selection entrance, every-shot image; no external requests');
} catch (error) {
  await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error.stack ?? error), errors, externalRequests: external }, null, 2) + '\n');
  throw error;
} finally { await browser?.close(); await server.close(); }
