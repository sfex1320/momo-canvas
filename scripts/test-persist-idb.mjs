/** 浏览器预览持久化：真实 Chromium、真实 IndexedDB；故障仅在对应 API 边界注入。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';

const require = createRequire(import.meta.url);
const runtime = process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium} = require(join(runtime, 'playwright'));
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p18-w2/persist-idb');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'evidence'));
await mkdir(cache, {recursive: true});
await mkdir(evidence, {recursive: true});
const port = Number(process.env.MOMO_QA_PORT ?? 1620);
const server = await createServer({
  configFile: false, root: process.cwd(), cacheDir: join(cache, 'vite'),
  esbuild: {jsx: 'automatic'}, optimizeDeps: {entries: []}, logLevel: 'error',
  plugins: [{name: 'persist-test-page', configureServer(vite) {
    vite.middlewares.use('/__persist-idb', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><html><body>持久化测试</body></html>');
    });
  }}],
  server: {host: '127.0.0.1', port, strictPort: true, hmr: false,
    watch: {ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**']}},
});
await server.listen();
const browser = await chromium.launch({headless: true});
const rows = [], metrics = {}, errors = [];
async function check(name, run) {
  try { await run(); rows.push({case: name, status: 'passed'}); console.log('PASS ' + name); }
  catch (error) { rows.push({case: name, status: 'failed', error: error.stack}); console.error('FAIL ' + name + ': ' + error.message); }
}
async function fixture(init, arg) {
  const context = await browser.newContext();
  if (init) await context.addInitScript(init, arg);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${port}/__persist-idb`, { timeout: 120000 });
  await page.evaluate(async () => { window.persist = await import('/src/core/persist.ts'); });
  return {context, page};
}
try {
  const {context, page} = await fixture();
  await check('结构化克隆往返，键不再写入 localStorage', async () => {
    const result = await page.evaluate(async () => {
      const value = {text: '画布', date: new Date('2026-01-01'), bytes: new Uint8Array([1, 8, 255]), map: new Map([['a', 3]])};
      await window.persist.saveJSON('qa.json', 'roundtrip', value, {throwOnError: true});
      value.bytes[0] = 99;
      const saved = await window.persist.loadJSON('qa.json', 'roundtrip');
      return {text: saved.text, date: saved.date instanceof Date, bytes: Array.from(saved.bytes), map: saved.map instanceof Map && saved.map.get('a'), legacy: localStorage.getItem('momo:qa.json:roundtrip')};
    });
    assert.deepEqual(result, {text: '画布', date: true, bytes: [1, 8, 255], map: 3, legacy: null});
  });
  await check('不可克隆的函数字段按 JSON 语义丢弃，其余字段保留', async () => {
    const result = await page.evaluate(async () => {
      const value = {text: '画布', version: 3, nested: {items: [1, '二', null], enabled: true}, callback: () => {}, absent: undefined};
      await window.persist.saveJSON('qa.json', 'json-fallback', value, {throwOnError: true});
      const saved = await window.persist.loadJSON('qa.json', 'json-fallback');
      return {saved, hasCallback: Object.hasOwn(saved, 'callback'), hasAbsent: Object.hasOwn(saved, 'absent')};
    });
    assert.deepEqual(result, {saved: {text: '画布', version: 3, nested: {items: [1, '二', null], enabled: true}}, hasCallback: false, hasAbsent: false});
  });
  await check('旧键迁移且 IndexedDB 新值优先', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const p = window.persist, key = 'momo:legacy.json:v1';
      localStorage.setItem(key, JSON.stringify({version: 1}));
      const first = await p.loadJSONChecked('legacy.json', 'v1'), removed = localStorage.getItem(key) === null;
      localStorage.setItem(key, JSON.stringify({version: 0}));
      const second = await p.loadJSON('legacy.json', 'v1');
      localStorage.removeItem(key);
      return {first, removed, second};
    }), {first: {ok: true, value: {version: 1}}, removed: true, second: {version: 1}});
  });
  await check('超过 6 MiB 的值提交后刷新仍可读取', async () => {
    metrics.largeValueBytes = await page.evaluate(async () => {
      const bytes = new Uint8Array(7 * 1024 * 1024); let seed = 0x12345678;
      for (let i = 0; i < bytes.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; bytes[i] = 32 + ((seed >>> 0) % 95); }
      const text = new TextDecoder().decode(bytes);
      await window.persist.saveJSON('large.json', 'v1', {text}, {throwOnError: true});
      return new Blob([text]).size;
    });
    await page.reload();
    await page.evaluate(async () => { window.persist = await import('/src/core/persist.ts'); });
    assert.equal(await page.evaluate(async () => (await window.persist.loadJSON('large.json', 'v1'))?.text.length), 7 * 1024 * 1024);
  });
  await check('缺失、损坏旧 JSON 和 IndexedDB 读取失败严格区分', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const p = window.persist;
      const missing = await p.loadJSONChecked('absent.json', 'v1');
      localStorage.setItem('momo:broken.json:v1', '{broken');
      const broken = await p.loadJSONChecked('broken.json', 'v1');
      const original = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function () { throw new DOMException('读取失败', 'UnknownError'); };
      try { return {missing, broken: broken.ok, failed: (await p.loadJSONChecked('absent.json', 'v1')).ok}; }
      finally { IDBObjectStore.prototype.get = original; }
    }), {missing: {ok: true, value: null}, broken: false, failed: false});
  });
  await check('迁移写入失败保留旧键，仍能读出旧数据', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const p = window.persist, key = 'momo:migration-failure.json:v1', raw = JSON.stringify({safe: true});
      localStorage.setItem(key, raw);
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () { throw new DOMException('空间不足', 'QuotaExceededError'); };
      try { return {loaded: await p.loadJSONChecked('migration-failure.json', 'v1'), retained: localStorage.getItem(key) === raw}; }
      finally { IDBObjectStore.prototype.put = original; }
    }), {loaded: {ok: true, value: {safe: true}}, retained: true});
  });
  await check('事务中止必须拒绝保存，原值不变', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const p = window.persist;
      await p.saveJSON('abort.json', 'v1', '旧值', {throwOnError: true});
      const original = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) { const request = original.apply(this, args); queueMicrotask(() => this.transaction.abort()); return request; };
      let rejected = false;
      try { await p.saveJSON('abort.json', 'v1', '新值', {throwOnError: true}); } catch { rejected = true; }
      finally { IDBObjectStore.prototype.put = original; }
      return {rejected, value: await p.loadJSON('abort.json', 'v1')};
    }), {rejected: true, value: '旧值'});
  });
  await check('配额报错按 file:key 去重，成功后复位，保留 throwOnError', async () => {
    const result = await page.evaluate(async () => {
      const p = window.persist, {useUi} = await import('/src/core/stores/uiStore.ts');
      const push = useUi.getState().pushError, original = IDBObjectStore.prototype.put;
      let calls = 0, rejected = false, jsonConversions = 0, fallbackRejected = false;
      useUi.setState({errlog: [], toasts: [], pushError: (...args) => { calls++; push(...args); }});
      const fail = () => { IDBObjectStore.prototype.put = function () { throw new DOMException('空间不足', 'QuotaExceededError'); }; };
      try {
        fail();
        await p.saveJSON('quota.json', 'a', 1);
        await p.saveJSON('quota.json', 'a', 2);
        try { await p.saveJSON('quota.json', 'a', {toJSON() { jsonConversions++; return 3; }}, {throwOnError: true}); } catch (e) { rejected = e.name === 'QuotaExceededError'; }
        const once = calls, errorToast = useUi.getState().toasts.some(t => t.type === 'err'), message = useUi.getState().errlog[0]?.message;
        await p.saveJSON('quota.json', 'b', 1);
        const independent = calls;
        IDBObjectStore.prototype.put = original;
        await p.saveJSON('quota.json', 'a', 4, {throwOnError: true});
        fail(); await p.saveJSON('quota.json', 'a', 5);
        const reset = calls;
        IDBObjectStore.prototype.put = function () { throw new DOMException('无法克隆', 'DataCloneError'); };
        await p.saveJSON('quota.json', 'other', () => {});
        const other = calls;
        IDBObjectStore.prototype.put = original;
        await p.saveJSON('quota.json', 'fallback-quota', {before: true}, {throwOnError: true});
        IDBObjectStore.prototype.put = function (value, key) {
          if (value && typeof value === 'object' && !Object.hasOwn(value, 'callback')) throw new DOMException('空间不足', 'QuotaExceededError');
          return original.call(this, value, key);
        };
        try { await p.saveJSON('quota.json', 'fallback-quota', {callback: () => {}, value: 1}, {throwOnError: true}); } catch (e) { fallbackRejected = e.name === 'QuotaExceededError'; }
        return {once, independent, reset, other, rejected, errorToast, message, jsonConversions, fallbackRejected, fallbackNotified: calls, fallbackValue: await p.loadJSON('quota.json', 'fallback-quota')};
      } finally { IDBObjectStore.prototype.put = original; useUi.setState({pushError: push}); }
    });
    assert.deepEqual({...result, message: undefined}, {once: 1, independent: 2, reset: 3, other: 3, rejected: true, errorToast: true, message: undefined, jsonConversions: 0, fallbackRejected: true, fallbackNotified: 4, fallbackValue: {before: true}});
    assert.match(result.message, /浏览器预览存储已满.*未保存.*桌面版/);
  });
  await context.close();
  for (const unavailable of ['missing', 'open-throws', 'open-error']) await check(`IndexedDB ${unavailable} 时 localStorage 兼容`, async () => {
    const f = await fixture(({mode}) => {
      if (mode === 'missing') Object.defineProperty(window, 'indexedDB', {value: undefined});
      else if (mode === 'open-throws') indexedDB.open = () => { throw new DOMException('禁止使用', 'SecurityError'); };
      else indexedDB.open = () => { const request = {}; setTimeout(() => request.onerror?.(), 0); return request; };
    }, {mode: unavailable});
    try {
      assert.deepEqual(await f.page.evaluate(async mode => {
        const p = window.persist;
        const saving = p.saveJSON('fallback.json', 'v1', {works: true}, {throwOnError: true});
        const immediate = mode !== 'missing' || localStorage.getItem('momo:fallback.json:v1') === '{"works":true}';
        await saving;
        const raw = localStorage.getItem('momo:fallback.json:v1'), value = await p.loadJSONChecked('fallback.json', 'v1');
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = () => { throw new DOMException('禁止读取', 'SecurityError'); };
        let failed; try { failed = await p.loadJSONChecked('fallback.json', 'v1'); } finally { Storage.prototype.getItem = get; }
        return {raw, value, immediate, missing: await p.loadJSONChecked('none.json', 'v1'), failed: failed.ok};
      }, unavailable), {raw: '{"works":true}', value: {ok: true, value: {works: true}}, immediate: true, missing: {ok: true, value: null}, failed: false});
    } finally { await f.context.close(); }
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close(); await server.close();
  await writeFile(join(evidence, 'case-results.json'), JSON.stringify(rows, null, 2));
  await writeFile(join(evidence, 'summary.json'), JSON.stringify({rows, metrics, errors, exitCode: rows.some(r => r.status === 'failed') ? 1 : 0}, null, 2));
}
process.exitCode = rows.some(r => r.status === 'failed') ? 1 : 0;
