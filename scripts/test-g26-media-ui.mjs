/** G26 媒体真实组件验收：无模型请求、无用户持久化、端口由回归驱动提供。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port) && port > 0 && port <= 65535, '请通过 MOMO_QA_PORT 提供合法端口');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.MOMO_QA_PLAYWRIGHT ?? (process.env.MOMO_QA_NODE_MODULES ? join(process.env.MOMO_QA_NODE_MODULES, 'playwright') : 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/g26-ui/media/evidence');
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/g26-ui/media');
await mkdir(evidence, { recursive: true }); await mkdir(cache, { recursive: true });
const server = await createServer({ root: process.cwd(), configFile: false, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: [], noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'zustand', 'zustand/shallow', 'zustand/react/shallow', 'nanoid', '@xyflow/react', 'ag-psd', 'jszip', 'pdf-lib', 'pdfjs-dist', 'opencc-js', 'opencc-js/t2cn'] },
  server: { host: '::1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, logLevel: 'error' });
const origin = `http://[::1]:${port}`; let browser;
const checks = [], errors = [], network = [], screenshots = [];
const check = async (name, run) => { try { await run(); checks.push({ name, pass: true }); } catch (error) { checks.push({ name, pass: false, error: error.stack }); } console.log(JSON.stringify(checks.at(-1))); };
try {
  await server.listen(); browser = await chromium.launch({ headless: true, downloadsPath: join(cache, 'downloads'), args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 780 }, serviceWorkers: 'block' });
  await context.route('**/*', route => { const u = route.request().url(); if (u.startsWith(origin + '/') || /^(data:|blob:)/.test(u)) return route.continue(); network.push(u); return route.abort(); });
  const page = await context.newPage(); page.setDefaultTimeout(5000); page.on('pageerror', error => errors.push(error.stack ?? error.message));
  await page.goto(origin + '/scripts/qa/g26-media.html', { waitUntil: 'domcontentloaded', timeout: 120000 }); await page.waitForFunction(() => window.g26media);
  const mediaSources = await page.evaluate(() => window.g26media.src);
  await context.route(origin + '/g26-mime/**', route => {
    const gif = route.request().url().includes('/gif-');
    return route.fulfill({ contentType: gif ? 'image/gif' : 'image/svg+xml', body: gif ? Buffer.from(mediaSources.gif.split(',')[1], 'base64') : Buffer.from(decodeURIComponent(mediaSources.svg.split(',')[1])) });
  });
  await page.evaluate(() => window.g26media.nodes());
  await page.locator('[data-id="gif-node"] .img-main').waitFor();
  await check('小体积单帧 GIF 仍冻结并缓存；只看 MIME；GIF 注释不误计帧数', async () => {
    const result = await page.evaluate(() => window.g26media.mediaChecks());
    assert.equal(result.staticThumb, true); assert.equal(result.reused, true); assert.equal(result.noFilenameGuess, true); assert.equal(result.mimeOnly, 'gif'); assert.equal(result.counted, 2); assert.equal(result.malformed, undefined);
  });
  await check('GIF 节点默认静态首帧、角标读实际两帧，SVG 结果有标识与说明', async () => {
    const node = page.locator('[data-id="gif-node"]');
    await page.waitForFunction(() => document.querySelector('[data-id="gif-node"] img.img-main')?.getAttribute('src')?.startsWith('data:image/webp'));
    assert.match(await node.locator('.image-media-badge').innerText(), /^GIF · 2 帧$/);
    const svg = page.locator('[data-id="result-node"] .image-media-badge').first(); assert.equal(await svg.innerText(), 'SVG'); assert.equal(await svg.getAttribute('title'), '矢量图（模型生成）');
  });
  await check('悬停仅当前 GIF 播放原图，移开恢复静态缩略图', async () => {
    const gif = page.locator('[data-id="gif-node"] img.img-main');
    const before = await gif.getAttribute('src'); assert(before.startsWith('data:image/webp'));
    await gif.hover(); assert.equal(await gif.getAttribute('src'), await page.evaluate(() => window.g26media.src.gif));
    assert.notEqual(await page.locator('[data-id="result-node"] .result-thumb img').last().getAttribute('src'), await page.evaluate(() => window.g26media.src.gif));
    await page.mouse.move(20, 20); assert.equal(await gif.getAttribute('src'), before);
  });
  await check('灯箱 GIF 原图直接播放，SVG 只用 img 按矢量显示', async () => {
    for (const kind of ['gif', 'svg']) {
      await page.evaluate(kind => window.g26media.lightbox(kind), kind); const img = page.locator('.lightbox .lb-stage img'); await img.waitFor();
      assert.equal(await img.getAttribute('src'), await page.evaluate(kind => window.g26media.src[kind], kind));
      assert.equal(await page.locator('.lightbox .image-media-badge').innerText(), kind === 'gif' ? 'GIF · 2 帧' : 'SVG');
      assert.equal(await page.locator('.lightbox .lb-stage svg,.lightbox .lb-stage script').count(), 0);
      if (kind === 'svg') assert.equal(await img.getAttribute('title'), '矢量图（模型生成）');
    }
  });
  await check('资产库 GIF/SVG 角标、卡片静止和预览原图', async () => {
    await page.evaluate(() => window.g26media.assets()); await page.locator('.a-card').first().waitFor();
    const cards = page.locator('.a-card'); assert.equal(await cards.count(), 3);
    assert.equal(await cards.filter({ hasText: 'GIF · 2 帧' }).count(), 1);
    assert.equal(await page.locator('.a-card .image-media-badge').filter({ hasText: /^SVG$/ }).count(), 2);
    const gifCard = cards.filter({ hasText: '动图 · 山野微光' }); await page.mouse.move(15, 15);
    await page.waitForFunction(() => [...document.querySelectorAll('.a-card')].find(c => c.textContent.includes('动图 · 山野微光'))?.querySelector('img')?.src.startsWith('data:image/webp'));
    await gifCard.click(); await page.locator('.a-preview .lb-stage img').waitFor(); assert.equal(await page.locator('.a-preview .lb-stage img').getAttribute('src'), await page.evaluate(() => window.g26media.src.gif));
  });
  await check('无后缀资产 URL 的灯箱从资产 MIME 识别 GIF/SVG', async () => {
    for (const kind of ['gif', 'svg']) {
      await page.evaluate(kind => window.g26media.assetLightbox(kind), kind);
      await page.waitForFunction(expected => document.querySelector('.lightbox .image-media-badge')?.textContent === expected, kind === 'gif' ? 'GIF · 2 帧' : 'SVG');
      assert.match(await page.locator('.lightbox .lb-stage img').getAttribute('src'), new RegExp(`/g26-mime/${kind}-no-extension$`));
      if (kind === 'svg') assert.equal(await page.locator('.lightbox .lb-stage img').getAttribute('title'), '矢量图（模型生成）');
    }
  });
  await check('资产另存为 GIF/SVG 沿 MIME 使用正确扩展名', async () => {
    for (const [id, ext] of [['gif', 'gif'], ['svg', 'svg']]) {
      await page.keyboard.press('Escape'); await page.evaluate(() => window.g26media.assets());
      const card = page.locator('.a-card').filter({ hasText: id === 'gif' ? '动图 · 山野微光' : '矢量 · 山野' }).first(); await card.click({ button: 'right' });
      const download = page.waitForEvent('download'); await page.locator('.a-menu').getByRole('button', { name: /另存为/ }).click();
      assert.equal((await download).suggestedFilename().split('.').pop(), ext);
    }
  });
  await check('同一无后缀 GIF 登记两条资产仍静止，悬停播放后恢复，并使用实际解码尺寸', async () => {
    const path = await page.evaluate(() => window.g26media.duplicateAssetNode());
    await page.mouse.move(20, 20);
    await page.waitForFunction(() => document.querySelector('[data-id="duplicate-node"] img.img-main')?.getAttribute('src')?.startsWith('data:image/webp'));
    const img = page.locator('[data-id="duplicate-node"] img.img-main');
    const staticSrc = await img.getAttribute('src');
    assert.match(await page.locator('[data-id="duplicate-node"] .image-media-badge').innerText(), /^GIF · 2 帧$/);
    await page.waitForFunction(() => document.querySelector('[data-id="duplicate-node"] .res-badge')?.textContent === '160×100');
    assert.match(await img.getAttribute('style'), /160\s*\/\s*100/);
    await img.hover(); assert.equal(await img.getAttribute('src'), path);
    await page.mouse.move(20, 20); assert.equal(await img.getAttribute('src'), staticSrc);
  });
  if (!process.env.G26_SKIP_SHOTS) for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    for (const width of [1280, 820]) {
      await page.setViewportSize({ width, height: 780 }); await page.evaluate(() => window.g26media.nodes()); await page.locator('[data-id="gif-node"] img').waitFor();
      await page.mouse.move(15, 15); await page.waitForTimeout(100);
      const file = `nodes-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, file), animations: 'disabled' }); screenshots.push(file);
      await page.evaluate(() => window.g26media.assets()); await page.locator('.a-card').first().waitFor();
      const assetShot = `assets-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, assetShot), animations: 'disabled' }); screenshots.push(assetShot);
    }
  }
  await check('零外部请求、零页面异常', () => { assert.deepEqual(network, []); assert.deepEqual(errors, []); });
} catch (error) { errors.push(error.stack ?? String(error)); }
finally {
  await writeFile(join(evidence, 'results.json'), JSON.stringify({ checks, errors, network, screenshots, passed: checks.filter(c => c.pass).length, failed: checks.filter(c => !c.pass).length }, null, 2));
  await browser?.close(); await server.close();
}
process.exitCode = errors.length || checks.some(c => !c.pass) ? 1 : 0;
