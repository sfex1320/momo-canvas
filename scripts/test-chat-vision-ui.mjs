import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
import react from '@vitejs/plugin-react';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p16-m'), evidence = resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-chat-vision-ui');
assert.match(root, /^G:[\\/]/i);
for (const dir of [cache, evidence]) assert.match(dir, /^G:[\\/]/i, '缓存与证据必须在 G 盘');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const require = createRequire(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'placeholder.js'));
const { chromium } = require('playwright');
const stubs = {
  localGgufStore: 'import {create} from "zustand";export const useLocalGguf=create(()=>({models:[],init:async()=>{},getByName:()=>undefined}));',
  localAsrStore: 'import {create} from "zustand";export const useLocalAsr=create(()=>({loaded:true,status:{models:[]},init:async()=>{}}));',
  uiStore: 'import {create} from "zustand";export const useUi=create(()=>({setSideEditorOpen:()=>{},openSettings:()=>{}}));export const toast=()=>{};',
  logStore: 'export const registerSecretSource=()=>{};',
  modelList: 'export const fetchModelList=async()=>{throw Error("验收禁止模型请求");};',
  http: 'export const privateHost=()=>undefined;export const xfetch=async()=>{throw Error("验收禁止外部网络");};',
  external: 'export const openExternal=()=>{throw Error("验收禁止打开外部程序");};',
  GgufImportDialog: 'export const GgufManageDialog=()=>null;',
  ModelCatalogTools: 'export const ModelCatalogTools=()=>null;',
};
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>P16-M 识图组件验收</title><div id="root"></div><script type="module" src="/scripts/qa/chat-vision.tsx"></script></html>';
await writeFile(join(cache, 'index.html'), html);
const server = await createServer({
  configFile: false, root, cacheDir: join(cache, 'vite'),
  plugins: [{ name: '隔离非本次功能的宿主边界', enforce: 'pre', resolveId(source) {
    const name = source.split('/').at(-1).replace(/\.tsx?$/, '');
    return stubs[name] ? '\0chat-vision:' + name : undefined;
  }, load(id) { return id.startsWith('\0chat-vision:') ? stubs[id.slice('\0chat-vision:'.length)] : undefined; }, configureServer(server) {
    // 固定访问入口，缓存可迁移；显式经 HTML 转换补齐 React 预览前导代码。
    server.middlewares.use('/__qa/chat-vision.html', (_req, res, next) => {
      server.transformIndexHtml('/__qa/chat-vision.html', html).then(content => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(content);
      }).catch(next);
    });
  } }, react({ exclude: /[\\/]work[\\/]/ })],
  server: { host: '127.0.0.1', port: Number(process.env.MOMO_QA_PORT ?? 1680), strictPort: true, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  optimizeDeps: { entries: ['scripts/qa/chat-vision.tsx'] },
});
const rows = [], errors = [], externalRequests = [], metrics = {}, screenshots = [];
let browser;
async function check(name, fn) {
  try { await fn(); rows.push({ name, passed: true }); console.log('通过：' + name); }
  catch (e) { rows.push({ name, passed: false, error: e.stack }); throw e; }
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, env: process.env, args: ['--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(10000);page.setDefaultNavigationTimeout(120000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue();
    externalRequests.push(route.request().url()); return route.abort();
  });
  await page.goto(`http://127.0.0.1:${server.config.server.port}/__qa/chat-vision.html`);
  await page.waitForFunction(() => window.chatVisionQA?.useSettings.getState().loaded);
  const openEditor = async () => { await page.locator('.pcard').filter({ hasText: 'OpenAI · 识图设置' }).click(); await page.getByRole('dialog', { name: '服务商配置', exact: true }).waitFor(); };
  const control = model => page.getByRole('button', { name: `识图 · ${model}`, exact: true });
  const save = async () => { await page.getByRole('button', { name: '保存服务商', exact: true }).click(); await page.getByRole('dialog', { name: '服务商配置', exact: true }).waitFor({ state: 'detached' }); };
  const choose = async (model, label) => {
    await control(model).click();
    const layer = page.locator('.pop-layer').filter({ has: page.locator('.pop-title', { hasText: `识图 · ${model}` }) });
    assert.equal(await layer.locator('.pi-icon').count(), 3, '三态选项均带图标');
    await layer.locator('.pop-item').filter({ has: page.getByText(label, { exact: true }) }).click();
  };
  const pickerNote = async (model, grouped = false) => {
    await page.getByTestId('chat-picker').getByRole('button').click();
    if (grouped) await page.locator('.mp-layer > .pop-list > .pop-item[aria-haspopup="menu"]').filter({ has: page.getByText('OpenAI · 识图设置', { exact: true }) }).click();
    const item = page.locator('.mp-layer .pop-item').filter({ has: page.locator('.pi-label').getByText(model, { exact: true }) });
    const text = await item.innerText(); await page.keyboard.press('Escape'); if (grouped) await page.keyboard.press('Escape');
    return text;
  };
  await check('模型列表提供三态入口并显示自动的实际判断，其他用途没有识图开关', async () => {
    await openEditor();
    assert.equal(await control('gpt-6-luna').count(), 1, '应显示识图开关');
    assert.match(await control('gpt-6-luna').innerText(), /自动 · 支持识图/);
    assert.match(await control('custom-chat').innerText(), /自动 · 不支持识图/);
    assert.equal(await page.getByRole('button', { name: '识图 · gpt-image-2', exact: true }).count(), 0);
    assert.equal(await page.getByText('选错会导致图片被忽略或请求报错，以服务商文档为准', { exact: true }).count(), 1);
    await page.getByRole('button', { name: '取消', exact: true }).click();
  });
  await check('已知与未知模型三态切换保存后，选择器视觉备注同步更新', async () => {
    for (const [model, label, want] of [
      ['gpt-6-luna', '不支持识图', false], ['gpt-6-luna', '支持识图', true], ['gpt-6-luna', '自动 · 支持识图', true],
      ['custom-chat', '支持识图', true], ['custom-chat', '不支持识图', false], ['custom-chat', '自动 · 不支持识图', false],
    ]) {
      await openEditor(); await choose(model, label); await save();
      assert.equal((await pickerNote(model)).includes('视觉'), want, `${model} / ${label}`);
      assert.equal(await page.evaluate(model => { const q = window.chatVisionQA, p = q.useSettings.getState().settings.models.providers[0]; return q.chatCaps(q.resolveModelCard('chat', `${p.id}::${model}`)).vision; }, model), want);
    }
  });
  await check('恢复自动移除覆盖，取消草稿不改运行设置，刷新后保留覆盖', async () => {
    assert.equal(await page.evaluate(() => window.chatVisionQA.useSettings.getState().settings.models.providers[0].models.chat.visionOverrides), undefined);
    await openEditor(); await choose('gpt-6-luna', '不支持识图');
    await page.getByRole('button', { name: '取消', exact: true }).click();
    assert.match(await pickerNote('gpt-6-luna'), /视觉/);
    await openEditor(); await choose('custom-chat', '支持识图'); await choose('gpt-6-luna', '不支持识图'); await save();
    await page.reload(); await page.waitForFunction(() => window.chatVisionQA?.useSettings.getState().loaded);
    assert.match(await pickerNote('custom-chat'), /视觉/);
    assert.equal((await pickerNote('gpt-6-luna')).includes('视觉'), false);
  });
  await check('分组选择器与默认选项备注随覆盖变化', async () => {
    await page.evaluate(() => window.chatVisionQA.useSettings.getState().update('modelPickerMode', 'provider'));
    assert.match(await pickerNote('custom-chat', true), /视觉/);
    assert.equal((await pickerNote('gpt-6-luna', true)).includes('视觉'), false);
    await page.evaluate(() => {
      const q = window.chatVisionQA, p = structuredClone(q.useSettings.getState().settings.models.providers[0]);
      p.models.chat.visionOverrides['gpt-6-luna'] = true; q.useSettings.getState().upsertProvider(p);
    });
    await page.getByTestId('chat-picker').getByRole('button').click();
    assert.match(await page.locator('.mp-layer .pop-item').filter({ has: page.getByText('默认 · gpt-6-luna', { exact: true }) }).innerText(), /视觉/);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.chatVisionQA.useSettings.getState().update('modelPickerMode', 'flat'));
  });
  await check('删除再添加模型立即清掉草稿中的覆盖', async () => {
    await openEditor();
    await page.getByRole('button', { name: '移除 custom-chat', exact: true }).click();
    const input = page.getByPlaceholder('输入模型名回车添加，如 deepseek-chat');
    await input.fill('custom-chat'); await input.press('Enter');
    assert.match(await control('custom-chat').innerText(), /自动 · 不支持识图/);
    await save(); assert.equal((await pickerNote('custom-chat')).includes('视觉'), false);
  });
  await check('三主题及窄窗口的长模型名和下拉均不溢出', async () => {
    // 四个状态同时呈现：已知自动、手动不支持、手动支持、未知自动。
    await openEditor(); await choose('gpt-6-luna', '自动 · 支持识图'); await choose('gpt-6.1-terra', '不支持识图'); await choose('custom-chat', '支持识图'); await save();
    for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(theme => window.chatVisionQA.useSettings.getState().update('theme', theme), theme);
      await page.setViewportSize({ width: 1440, height: 1000 }); await openEditor();
      await control('gpt-6-luna').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidence, `${theme}.png`), animations: 'disabled' }); screenshots.push(`${theme}.png`);
      await control('gpt-6-luna').click();
      await page.screenshot({ path: join(evidence, `${theme}-options.png`), animations: 'disabled' }); screenshots.push(`${theme}-options.png`);
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 720, height: 820 });
      await control('gpt-6-luna').scrollIntoViewIfNeeded();
      const sizes = await page.evaluate(() => {
        const panel = document.querySelector('.prov-float');
        const elements = [...panel.querySelectorAll('.pe-chip, .pe-chat-vision, .pe-chat-vision .pop-trigger')];
        const bounds = panel.getBoundingClientRect();
        return { panelWidth: bounds.width, panelScroll: panel.scrollWidth, left: bounds.left, right: bounds.right, viewport: innerWidth,
          bodyOverflow: document.documentElement.scrollWidth > innerWidth,
          overflowing: elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className) };
      });
      metrics[`${theme}-narrow`] = sizes;
      assert.ok(sizes.panelScroll <= sizes.panelWidth + 1, JSON.stringify(sizes));
      assert.ok(sizes.left >= 0 && sizes.right <= sizes.viewport && !sizes.bodyOverflow, JSON.stringify(sizes));
      assert.deepEqual(sizes.overflowing, []);
      await control('gpt-6-luna').click();
      const pop = await page.locator('.pop-layer').last().boundingBox();
      assert.ok(pop.x >= 0 && pop.x + pop.width <= 720, JSON.stringify(pop));
      await page.screenshot({ path: join(evidence, `${theme}-narrow.png`), animations: 'disabled' }); screenshots.push(`${theme}-narrow.png`);
      await page.keyboard.press('Escape'); await page.getByRole('button', { name: '取消', exact: true }).click();
    }
  });
  await check('隔离运行无页面错误、无外部网络或模型请求', () => { assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); });
} catch (e) {
  if (!rows.some(r => !r.passed)) rows.push({ name: '组件宿主启动', passed: false, error: e.stack });
  console.error(e.stack); process.exitCode = 1;
} finally {
  await browser?.close(); await server.close();
  await writeFile(join(evidence, 'ui-summary.json'), JSON.stringify({ exitCode: process.exitCode ?? 0, passed: rows.filter(r => r.passed).length, total: rows.length, results: rows, metrics, screenshots, errors, externalRequests, realModelRequests: 0, cache, evidence, temp: { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR } }, null, 2) + '\n');
}
