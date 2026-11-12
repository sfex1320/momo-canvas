// 运行真实 persist 适配层；原生插件替身模拟磁盘与内存缓存相互独立。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const state = { disk: new Map(), resources: new Set(), trace: [], failSave: false };
globalThis.__p19Persist = state;
const plugin = `const q=globalThis.__p19Persist;export class LazyStore {
 constructor(file){this.file=file;this.data=structuredClone(q.disk.get(file)??{});q.resources.add(this);q.trace.push(['open',file]);}
 async get(key){if(this.closed)throw Error('closed');return structuredClone(this.data[key]);}
 async set(key,value){if(this.closed)throw Error('closed');this.data[key]=structuredClone(value);}
 async save(){q.trace.push(['save',this.file]);if(q.failSave)throw Error('模拟磁盘保存失败');q.disk.set(this.file,structuredClone(this.data));}
 async close(){this.closed=true;q.resources.delete(this);q.trace.push(['close',this.file]);}
}`;
const built = await build({ entryPoints: ['src/core/persist.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error', plugins: [{ name: '原生缓存隔离', setup(b) {
  b.onResolve({ filter: /(?:^\.\/utils$|@tauri-apps\/plugin-store)/ }, a => ({ path: a.path === './utils' ? 'utils' : 'plugin', namespace: 'persist-port' }));
  b.onLoad({ filter: /.*/, namespace: 'persist-port' }, a => ({ contents: a.path === 'utils' ? 'export const isTauri=true;' : plugin, loader: 'js' }));
} }] });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, rows = [];
async function check(name, run) { try { await run(); rows.push({ name, status: 'PASS' }); console.log('PASS ' + name); } catch (e) { rows.push({ name, status: 'FAIL', error: e.stack }); console.error(e); } }
await check('冷文件写读后释放全部原生资源，空文件读取正常', async () => {
  await api.saveJSON('cold.json', 'v1', { json: '中文\\原样\n保存' }, { throwOnError: true, release: true });
  assert.equal(state.resources.size, 0);
  assert.deepEqual(await api.loadJSONChecked('cold.json', 'v1', { fresh: true, release: true }), { ok: true, value: { json: '中文\\原样\n保存' } });
  assert.equal(state.resources.size, 0);
  assert.deepEqual(await api.loadJSONChecked('missing.json', 'v1', { fresh: true, release: true }), { ok: true, value: null });
  assert.equal(state.resources.size, 0);
});
await check('读回核验重开磁盘，不把失败save留下的内存缓存当成成功', async () => {
  await api.saveJSON('hot.json', 'v1', ['原记录'], { throwOnError: true });
  state.failSave = true;
  await assert.rejects(api.saveJSON('hot.json', 'v1', ['未落盘记录'], { throwOnError: true }));
  state.failSave = false;
  assert.deepEqual(await api.loadJSONChecked('hot.json', 'v1', { fresh: true, release: true }), { ok: true, value: ['原记录'] });
  assert.equal(state.resources.size, 0);
});
await check('普通持久化继续复用原缓存，显式release后不保留句柄', async () => {
  const count = state.trace.filter(e => e[0] === 'open').length;
  await api.saveJSON('regular.json', 'v1', [1], { throwOnError: true });
  await api.loadJSONChecked('regular.json', 'v1');
  assert.equal(state.trace.filter(e => e[0] === 'open').length, count + 1);
  await api.releaseJSONStore('regular.json'); assert.equal(state.resources.size, 0);
});
delete globalThis.__p19Persist;
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledger/persist'); await fs.mkdir(evidence, { recursive: true });
const result = { pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length, tests: rows, nativeGui: false, userDataReads: 0 };
await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2) + '\n');
if (result.fail) process.exitCode = 1;
