import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import {createServer} from "./qa/p13-integ-vite.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p18-w8/browser');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p18-w8/evidence');
const port = Number(process.env.MOMO_QA_PORT ?? 1700);
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const server = await createServer({ configFile: false, root: process.cwd(), cacheDir: join(cache, 'vite'),
  esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['scripts/qa/onboarding.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, logLevel: 'error' });
const rows = [], errors = [], blocked = [], requests = [];
let browser;
async function check(name, run) {
  try { await run(); rows.push({ name, passed: true }); console.log('通过：' + name); }
  catch (e) { rows.push({ name, passed: false, error: e.message }); throw e; }
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, downloadsPath: join(cache, 'downloads') });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const origin = `http://127.0.0.1:${port}`;
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    requests.push({ method: request.method(), url: request.url() });
    if (url.pathname === '/system_stats' && request.method() === 'GET') return route.fulfill({ json: { system: { os: 'QA' }, devices: [{ name: 'QA 只读探活' }] } });
    blocked.push(request.url()); return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on('pageerror', e => errors.push(e.message));
  const dialog = () => page.getByRole('dialog', { name: '新手引导', exact: true });
  const setTheme = theme => page.evaluate(value => window.onboardingQA.useSettings.getState().update('theme', value), theme);
  const screenshot = async name => { await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' }); };
  const fit = async () => {
    const bounds = await dialog().evaluate(el => {
      const box = el.getBoundingClientRect();
      return { x: box.x, right: box.right, y: box.y, bottom: box.bottom, width: innerWidth, height: innerHeight, overflow: el.scrollWidth - el.clientWidth };
    });
    assert.ok(bounds.x >= 0 && bounds.right <= bounds.width + 1 && bounds.y >= 0 && bounds.bottom <= bounds.height + 1 && bounds.overflow <= 1, JSON.stringify(bounds));
  };
  await check('清空存储首次启动：浏览器预览不自动弹出（只桌面版自动），手动打开后浏览器 Codex 降级，ComfyUI 仅 GET 探活', async () => {
    await page.goto(origin + '/scripts/qa/onboarding.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.locator('.react-flow').waitFor();
    assert.equal(await dialog().count(), 0, '浏览器预览不应自动弹出新手引导');
    await page.evaluate(() => window.onboardingQA.useUi.getState().openOnboarding());
    await dialog().waitFor();
    await dialog().getByText('需要桌面版', { exact: true }).waitFor();
    await dialog().getByText('在线', { exact: true }).waitFor();
    for (const theme of ['light', 'dark', 'black']) { await setTheme(theme); await fit(); await screenshot('detect-' + theme); }
    await page.setViewportSize({ width: 390, height: 760 }); await fit(); await screenshot('detect-narrow');
    await page.setViewportSize({ width: 1360, height: 900 });
  });
  await check('第二步：服务选择三主题与窄窗口，直达 Codex 卡片并返回', async () => {
    await dialog().getByRole('button', { name: '下一步' }).click();
    for (const theme of ['light', 'dark', 'black']) { await setTheme(theme); await fit(); await screenshot('services-' + theme); }
    await page.setViewportSize({ width: 390, height: 760 }); await fit(); await screenshot('services-narrow');
    await page.setViewportSize({ width: 1360, height: 900 });
    await dialog().getByRole('button', { name: '安装/登录 Codex' }).click();
    await page.locator('.codex-bridge-card').waitFor();
    assert.equal(await dialog().count(), 0);
    await page.getByRole('dialog', { name: '设置', exact: true }).getByRole('button', { name: '关闭', exact: true }).click();
    await dialog().getByRole('heading', { name: '选择生成服务' }).waitFor();
  });
  await check('跳过后刷新：skipped 保存且不再自动显示', async () => {
    await dialog().getByRole('button', { name: '跳过', exact: true }).click();
    // 经公开持久化接口读取，兼容浏览器预览的 IndexedDB 与 localStorage 两种后端。
    for (let i = 0; ; i++) {
      const skipped = await page.evaluate(async () => (await (await import('/src/core/persist.ts')).loadJSON('settings.json', 'v4'))?.onboarding?.skipped === true);
      if (skipped) break;
      assert.ok(i < 100, '跳过状态未保存');
      await page.waitForTimeout(100);
    }
    await page.reload();
    await page.locator('.react-flow').waitFor();
    assert.equal(await dialog().count(), 0);
  });
  await check('设置 → 关于与更新：可重新打开，关闭设置浮层避免叠加', async () => {
    await page.evaluate(() => window.onboardingQA.useUi.getState().openSettings('about'));
    await page.getByRole('button', { name: '重新打开新手引导' }).click();
    await dialog().waitFor();
    assert.equal(await page.getByRole('dialog', { name: '设置', exact: true }).count(), 0);
    await dialog().getByRole('button', { name: '跳过', exact: true }).click();
  });
  await check('真实无可用模型解析错误：原文保留，toast 动作打开向导', async () => {
    const original = await page.evaluate(() => {
      const qa = window.onboardingQA;
      try { qa.resolveModelCard('video'); throw Error('应当没有视频模型'); }
      catch (e) { qa.pushError('测试生成', e.message); return e.message; }
    });
    assert.match(original, /还没有可用的/);
    const toast = page.locator('.toast.err').filter({ hasText: original });
    await toast.getByRole('button', { name: '打开新手引导' }).click();
    await dialog().waitFor(); await screenshot('error-action-opened');
    assert.equal(await page.evaluate(() => window.onboardingQA.useUi.getState().errlog[0].message), original);
  });
  await check('添加服务商直达新建表单，保存后按首模型切换两种默认并完成', async () => {
    await dialog().getByRole('button', { name: '下一步' }).click();
    await dialog().getByRole('button', { name: '添加服务商', exact: true }).click();
    const editor = page.locator('.prov-float'); await editor.waitFor();
    await screenshot('provider-form');
    // 填写真正的服务商表单；不拉取模型，不发请求，保存到本次浏览器隔离存储。
    const fields = editor.locator('.field');
    await fields.filter({ has: page.locator('label', { hasText: /^服务商名称$/ }) }).locator('input').fill('QA 服务商');
    await fields.filter({ has: page.locator('label', { hasText: /^Base URL$/ }) }).locator('input').fill('https://example.invalid/v1');
    await editor.locator('input[type="password"]').fill('qa-only-placeholder');
    const slots = editor.locator('.pe-slot');
    await slots.nth(0).locator('input').first().fill('gpt-5'); await slots.nth(0).locator('input').first().press('Enter');
    await slots.nth(1).locator('input').first().fill('gpt-image-1'); await slots.nth(1).locator('input').first().press('Enter');
    await editor.getByRole('button', { name: '保存服务商' }).click();
    await editor.waitFor({ state: 'detached' });
    await page.getByRole('dialog', { name: '设置', exact: true }).getByRole('button', { name: '关闭', exact: true }).click();
    await dialog().getByText('QA 服务商', { exact: true }).waitFor();
    await dialog().getByRole('button', { name: '使用此服务商' }).click();
    await dialog().getByRole('heading', { name: '已选择QA 服务商' }).waitFor();
    const models = await page.evaluate(() => window.onboardingQA.useSettings.getState().settings.models);
    const id = models.providers.find(p => p.name === 'QA 服务商').id;
    assert.equal(models.defaults.chat, id + '::gpt-5'); assert.equal(models.defaults.image, id + '::gpt-image-1');
    for (const theme of ['light', 'dark', 'black']) { await setTheme(theme); await fit(); await screenshot('complete-' + theme); }
    await dialog().getByRole('button', { name: '开始使用' }).click();
    for (let i = 0; ; i++) {
      const done = await page.evaluate(async () => ((await (await import('/src/core/persist.ts')).loadJSON('settings.json', 'v4'))?.onboarding?.doneAt ?? 0) > 0);
      if (done) break;
      assert.ok(i < 100, '完成状态未保存');
      await page.waitForTimeout(100);
    }
    await page.reload(); await page.locator('.react-flow').waitFor();
    assert.equal(await dialog().count(), 0);
  });
  await check('浏览器无异常、无生成或启动请求', () => {
    assert.deepEqual(errors, []);
    assert.ok(requests.every(r => r.method === 'GET'), JSON.stringify(requests));
    assert.ok(!requests.some(r => /\/prompt(?:$|\?)|generations|completions|\/responses(?:$|\?)/.test(r.url)), JSON.stringify(requests));
  });
} catch (e) { console.error(e); process.exitCode = 1; }
finally {
  await browser?.close(); await server.close();
  await writeFile(join(evidence, 'browser.json'), JSON.stringify({ rows, errors, requests, blocked, exitCode: process.exitCode ?? 0 }, null, 2));
}
