import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const q = globalThis.__derivedAvailability = { calls: [], queue: { queue_running: [], queue_pending: [] }, stats: { devices: [{ type: 'cuda', vram_free: 8e9 }] }, ok: true };
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/derivedAvailability';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '只读资源端口', setup(b) { b.onResolve({ filter: /services\/http$/ }, a => ({ path: a.path, namespace: 'port' })); b.onLoad({ filter: /.*/, namespace: 'port' }, () => ({ contents: `export const xfetch=async(url,opts)=>{const q=globalThis.__derivedAvailability;q.calls.push(url);opts.signal?.throwIfAborted();if(q.reject)throw Error('offline');return{ok:q.ok,json:async()=>url.endsWith('/queue')?q.queue:q.stats};};`, loader: 'js' })); } }] });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
let checks = 0;
assert.equal((await api.readAgentSeedvrAvailability('http://127.0.0.1:8188')).available, true); assert.equal(q.calls.length, 2); assert(q.calls.every(u => /\/(?:queue|system_stats)$/.test(u))); checks += 3;
for (const host of ['https://remote.invalid', 'http://user:pass@localhost:8188', 'file:///tmp']) { const count = q.calls.length; assert.equal((await api.readAgentSeedvrAvailability(host)).available, false); assert.equal(q.calls.length, count); checks += 2; }
q.queue.queue_pending = [['queued']]; assert.equal((await api.readAgentSeedvrAvailability('http://localhost:8188')).available, false); checks++;
q.queue = { queue_running: [['running']], queue_pending: [] }; assert.equal((await api.readAgentSeedvrAvailability('http://localhost:8188')).available, false); checks++;
q.queue = {}; assert.equal((await api.readAgentSeedvrAvailability('http://localhost:8188')).available, false); checks++;
q.queue = { queue_running: [], queue_pending: [] }; q.stats.devices[0].vram_free = 0; assert.equal((await api.readAgentSeedvrAvailability('http://localhost:8188')).available, false); checks++;
q.stats.devices = [{ type: 'cpu', vram_free: 1e12 }]; assert.equal((await api.readAgentSeedvrAvailability('http://localhost:8188')).available, false); checks++;
q.reject = true; assert.equal((await api.readAgentSeedvrAvailability('http://localhost:8188')).available, false); checks++;
const c = new AbortController(); c.abort(); await assert.rejects(api.readAgentSeedvrAvailability('http://localhost:8188', c.signal)); checks++;
console.log(`PASS ${checks} SeedVR2 preflight checks; all requests stubbed and read-only`);
