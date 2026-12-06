/** 真实预览：拖入大于 4 MiB 的 PNG、自动保存、刷新恢复、设置三主题与窄窗口。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';

const require = createRequire(import.meta.url);
const runtime = process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium} = require(join(runtime, 'playwright'));
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p18-w2/preview');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'evidence'));
await mkdir(cache, {recursive: true}); await mkdir(evidence, {recursive: true});
const port = Number(process.env.MOMO_QA_PORT ?? 1621), origin = `http://127.0.0.1:${port}`;
const server = await createServer({configFile: false, root: process.cwd(), cacheDir: join(cache, 'vite'),
  esbuild: {jsx: 'automatic'}, optimizeDeps: {entries: ['index.html']}, logLevel: 'error',
  server: {host: '127.0.0.1', port, strictPort: true, hmr: false,
    watch: {ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**']}},
});
await server.listen();
const context = await chromium.launchPersistentContext(await mkdtemp(join(cache, 'chromium-profile-')), {headless: true, viewport: {width: 1440, height: 960}});
const browser = context.browser(), rows = [], metrics = {}, errors = [];
await context.route('**/*', route => route.request().url().startsWith(origin + '/') || /^(data:|blob:)/.test(route.request().url()) ? route.continue() : route.abort());
const page = await context.newPage();
page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(120000);
page.on('pageerror', e => errors.push(e.message));
async function check(name, run) {
  await run(); rows.push({case: name, status: 'passed'}); console.log('PASS ' + name);
}
async function openSettings() {
  await page.evaluate(() => window.__momo.useUi.getState().openSettings('network'));
  await page.getByTestId('preview-storage-status').waitFor();
}
try {
  await page.goto(origin);
  await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded);
  await page.locator('.react-flow').waitFor();
  await check('真实拖入大于 4 MiB PNG，自动保存到 IndexedDB', async () => {
    metrics.image = await page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1200;
      const ctx = canvas.getContext('2d'), image = ctx.createImageData(canvas.width, canvas.height);
      let seed = 0x12345678;
      for (let p = 0; p < image.data.length; p += 4) {
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        image.data[p] = seed & 255; image.data[p + 1] = (seed >>> 8) & 255; image.data[p + 2] = (seed >>> 16) & 255; image.data[p + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'p18-large-preview.png', {type: 'image/png'}));
      const target = document.querySelector('.canvas-wrap'), rect = target.getBoundingClientRect();
      target.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2}));
      return {bytes: blob.size, width: canvas.width, height: canvas.height};
    });
    assert.ok(metrics.image.bytes > 4 * 1024 ** 2, JSON.stringify(metrics.image));
    await page.waitForFunction(() => window.__momo.useBoard.getState().nodes.some(n => n.data.name === 'p18-large-preview.png' && n.data.src));
    assert.ok(await page.evaluate(async () => {
      const {loadJSON} = await import('/src/core/persist.ts'), deadline = Date.now() + 20000;
      // waitForFunction 的同步轮询不能直接使用 async 谓词；必须等待真实读取成功。
      while (Date.now() < deadline) {
        const saved = await loadJSON('boards.json', 'v1');
        if (saved?.boards[saved.activeId]?.nodes.some(n => n.data.name === 'p18-large-preview.png' && n.data.src?.length > 6 * 1024 ** 2)) return true;
        await new Promise(done => setTimeout(done, 50));
      }
      return false;
    }), '必须等 700ms 防抖后的画布真实提交，才能开始刷新验收');
    metrics.before = await page.evaluate(async () => {
      const b = window.__momo.useBoard.getState(), n = b.nodes.find(n => n.data.name === 'p18-large-preview.png');
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(n.data.src)))].map(n => n.toString(16).padStart(2, '0')).join('');
      return {boardId: b.activeId, id: n.id, position: n.position, srcChars: n.data.src.length, hash, localStorageBoard: localStorage.getItem('momo:boards.json:v1')};
    });
    metrics.environmentBefore = await page.evaluate(async () => ({url: location.href, isTauri: (await import('/src/core/utils.ts')).isTauri, databases: await indexedDB.databases()}));
    metrics.environmentBefore.keys = await page.evaluate(() => new Promise((done, reject) => {
      const open = indexedDB.open('momo-preview'); open.onerror = () => reject(open.error);
      open.onsuccess = () => { const db = open.result, request = db.transaction('json').objectStore('json').getAllKeys(); request.onsuccess = () => { db.close(); done(request.result); }; request.onerror = () => { db.close(); reject(request.error); }; };
    }));
    assert.ok(metrics.environmentBefore.keys.includes('momo:boards.json:v1'));
    assert.equal(metrics.before.localStorageBoard, null);
    await page.screenshot({path: join(evidence, 'canvas-before-reload.png')});
  });
  await check('刷新后画布、节点、位置和图片 SHA-256 完整恢复', async () => {
    await page.reload(); await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded);
    await page.waitForFunction(() => window.__momo.useBoard.getState().nodes.some(n => n.data.name === 'p18-large-preview.png'));
    metrics.after = await page.evaluate(async () => {
      const b = window.__momo.useBoard.getState(), n = b.nodes.find(n => n.data.name === 'p18-large-preview.png');
      if (!n) return null;
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(n.data.src)))].map(n => n.toString(16).padStart(2, '0')).join('');
      return {boardId: b.activeId, id: n.id, position: n.position, srcChars: n.data.src.length, hash, localStorageBoard: localStorage.getItem('momo:boards.json:v1')};
    });
    assert.deepEqual(metrics.after, metrics.before);
    await page.locator(`.react-flow__node[data-id="${metrics.after.id}"]`).waitFor();
    await page.screenshot({path: join(evidence, 'canvas-after-reload.png')});
  });
  await check('设置显示 IndexedDB 与空间估算，三主题及窄窗口无溢出', async () => {
    await openSettings();
    const hint = page.getByTestId('preview-storage-status');
    assert.match(await hint.innerText(), /IndexedDB.*此站点已用约 [\d.]+ MiB/);
    metrics.storageStatus = await hint.innerText(); metrics.layouts = [];
    for (const [theme, name] of [['light', '云白'], ['dark', '深空蓝'], ['black', '深邃黑']]) {
      await page.evaluate(async t => { const {useSettings} = await import('/src/core/stores/settingsStore.ts'); useSettings.getState().update('theme', t); }, theme);
      await page.waitForFunction(t => document.documentElement.dataset.theme === t, theme);
      for (const [label, width, height] of [['wide', 1440, 960], ['narrow', 850, 720]]) {
        await page.setViewportSize({width, height}); await hint.scrollIntoViewIfNeeded();
        const layout = await hint.evaluate(e => ({width: e.clientWidth, scroll: e.scrollWidth, font: getComputedStyle(e).fontSize, color: getComputedStyle(e).color}));
        assert.ok(layout.width > 0 && layout.scroll <= layout.width + 1, JSON.stringify(layout));
        metrics.layouts.push({theme: name, viewport: label, ...layout});
        await page.screenshot({path: join(evidence, `settings-${theme}-${label}.png`)});
      }
    }
  });
  await check('真实配额错误 toast 可点击并打开报错中心', async () => {
    await page.setViewportSize({width: 1440, height: 960});
    await page.evaluate(async () => {
      window.__momo.useUi.getState().closeSettings();
      const p = await import('/src/core/persist.ts'), put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () { throw new DOMException('测试配额耗尽', 'QuotaExceededError'); };
      try { await p.saveJSON('preview-quota.json', 'v1', {test: true}); await p.saveJSON('preview-quota.json', 'v1', {test: true}); }
      finally { IDBObjectStore.prototype.put = put; }
    });
    const toast = page.locator('.toast.err').filter({hasText: '浏览器预览存储已满'});
    assert.equal(await toast.count(), 1); await toast.click();
    await page.waitForFunction(() => window.__momo.useUi.getState().errlogOpen);
    assert.equal(await page.getByText('浏览器预览存储已满，本次画布未保存。桌面版不受影响；可删掉大图或换用桌面版。', {exact: true}).count(), 1);
    await page.screenshot({path: join(evidence, 'quota-error-center.png')});
  });
  await check('IndexedDB 不可用时设置明确显示 localStorage 退回状态', async () => {
    const fallback = await browser.newContext({viewport: {width: 1440, height: 960}});
    await fallback.addInitScript(() => { Object.defineProperty(window, 'indexedDB', {value: undefined}); });
    const p = await fallback.newPage();
    p.on('pageerror', e => errors.push(e.message));
    try {
      await p.goto(origin, { timeout: 120000 }); await p.waitForFunction(() => window.__momo?.useBoard.getState().loaded);
      await p.evaluate(() => window.__momo.useUi.getState().openSettings('network'));
      const hint = p.getByTestId('preview-storage-status'); await hint.waitFor(); await hint.scrollIntoViewIfNeeded();
      assert.match(await hint.innerText(), /localStorage（IndexedDB 不可用，已退回）/);
      metrics.fallbackStatus = await hint.innerText();
      await p.screenshot({path: join(evidence, 'settings-localstorage-fallback.png')});
    } finally { await fallback.close(); }
  });
  assert.deepEqual(errors, []);
} catch (error) {
  metrics.failureState = await page.evaluate(async () => {
    const b = window.__momo?.useBoard.getState(), saved = await (await import('/src/core/persist.ts')).loadJSONChecked('boards.json', 'v1');
    const brief = board => board && {meta: board.meta, nodes: board.nodes?.map(n => ({id: n.id, name: n.data?.name, srcChars: n.data?.src?.length}))};
    const databases = await indexedDB.databases(), entries = await Promise.all(databases.map(info => new Promise((done, reject) => {
      const request = indexedDB.open(info.name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result, stores = Array.from(db.objectStoreNames);
        if (!stores.includes('json')) { db.close(); done({name: info.name, stores}); return; }
        const read = db.transaction('json').objectStore('json').getAllKeys();
        read.onsuccess = () => { db.close(); done({name: info.name, stores, keys: read.result}); };
        read.onerror = () => { db.close(); reject(read.error); };
      };
    })));
    return {url: location.href, storageChanges: window.storageChanges, isTauri: (await import('/src/core/utils.ts')).isTauri, databases, entries, activeId: b?.activeId, loaded: b?.loaded, boards: b && Object.fromEntries(Object.entries(b.boards).map(([id, board]) => [id, brief(board)])), saved: saved.ok ? {ok: true, activeId: saved.value?.activeId, boards: saved.value && Object.fromEntries(Object.entries(saved.value.boards).map(([id, board]) => [id, brief(board)]))} : saved, errlog: window.__momo?.useUi.getState().errlog};
  }).catch(() => null);
  rows.push({case: '预览验收', status: 'failed', error: error.stack}); process.exitCode = 1;
  console.error(error); await page.screenshot({path: join(evidence, 'failure.png')}).catch(() => {});
} finally {
  await context.close(); if (browser.isConnected()) await browser.close(); await server.close();
  await writeFile(join(evidence, 'case-results.json'), JSON.stringify(rows, null, 2));
  await writeFile(join(evidence, 'summary.json'), JSON.stringify({rows, metrics, errors, exitCode: process.exitCode ?? 0}, null, 2));
}
