import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
const project = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../package.json', import.meta.url));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qa = globalThis.__secretQA = { calls: [], failures: new Set(), toasts: [] };
const built = await build({
  stdin: { contents: `export * from './src/core/stores/settingsStore.ts';`, resolveDir: project },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  plugins: [{ name: '隔离持久化', setup(b) {
    b.onLoad({ filter: /[\\/]settingsStore\.ts$/ }, async a => ({ loader: 'ts', contents: await readFile(a.path, 'utf8') + '\nexport { encryptKeysForDisk, decryptKeysFromDisk };' }));
    b.onResolve({ filter: /(^|\/)(utils|persist|cursorTheme|localGgufStore|localAsrStore|uiStore|logStore)(\.ts)?$|^@tauri-apps\/api\/core$/ }, a => ({ path: a.path.split('/').at(-1).replace(/\.ts$/, ''), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ loader: 'js', contents: ({
      utils: 'export const isTauri=true, uid=()=>"test";',
      persist: 'export const loadJSON=async()=>null, saveJSON=async()=>{};',
      cursorTheme: 'export const normalizeCursorStyle=v=>v??"system", applyCursorStyle=()=>{};',
      localGgufStore: 'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
      localAsrStore: 'export const useLocalAsr={getState:()=>({status:{models:[]},init:async()=>{}})};',
      uiStore: 'export const toast=(...args)=>globalThis.__secretQA.toasts.push(args);',
      logStore: 'export const registerSecretSource=()=>{};',
      core: 'export const invoke=async(cmd,{s})=>{const q=globalThis.__secretQA;q.calls.push([cmd,s]);if(q.failures.has(s))throw Error("DPAPI failed");return cmd==="dpapi_encrypt"?"encrypted-"+s:s.replace(/^encrypted-/,"");};',
    })[a.path] }));
  }}],
});
const m = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(m, m.exports, require);
const { encryptKeysForDisk, decryptKeysFromDisk, normalizeProxyEndpoint, useSettings } = m.exports;
const base = structuredClone(useSettings.getState().settings);
const proxy = password => ({ id: 'p', name: '节点', url: 'http://proxy.example:8080', password });
const config = passwords => ({ ...structuredClone(base), models: { providers: [], defaults: {} }, search: { ...base.search, apiKey: '' }, eagle: { ...base.eagle, apiToken: '' }, network: { directAll: true, proxies: passwords.map(proxy) } });
const reset = () => { qa.calls = []; qa.failures.clear(); qa.toasts = []; };
reset();
let input = config(['secret', 'dpapi:existing', 'bad']);
qa.failures.add('bad');
let disk = await encryptKeysForDisk(input);
assert.deepEqual(disk.network.proxies.map(p => p.password), ['dpapi:encrypted-secret', 'dpapi:existing', 'bad']);
assert.deepEqual(qa.calls.filter(([cmd]) => cmd === 'dpapi_encrypt').map(([,s]) => s), ['secret', 'bad']);
assert.equal(input.network.proxies[0].password, 'secret');
assert.equal(normalizeProxyEndpoint(proxy('dpapi:existing')).password, 'dpapi:existing');
reset();
const proxyOnly = await decryptKeysFromDisk(config(['dpapi:encrypted-secret']));
assert.equal(proxyOnly.network.proxies[0].password, 'secret');
reset();
input = config(['dpapi:encrypted-secret', 'dpapi:broken']);
input.models.providers = [{ id: 'a', name: 'a', baseUrl: '', apiKey: 'dpapi:broken-key', models: {} }];
qa.failures.add('broken'); qa.failures.add('broken-key');
const loaded = await decryptKeysFromDisk(input);
assert.deepEqual(loaded.network.proxies.map(p => p.password), ['secret', 'dpapi:broken']);
assert.equal(loaded.models.providers[0].apiKey, 'dpapi:broken-key');
assert.equal(qa.toasts.length, 1);
assert.match(qa.toasts[0][0], /2 个 API Key 或转发密码解密失败/);
assert.equal(qa.toasts[0][1], 'err');
console.log('代理密码 DPAPI 存储测试通过');
