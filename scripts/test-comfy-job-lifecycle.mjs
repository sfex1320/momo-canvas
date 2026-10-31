import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// 真实服务＋隔离HTTP；不启动软件、服务或模型，不读取用户配置。
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const original = new Map(['fetch', 'WebSocket', 'FileReader', '__comfyJobQa'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const fixtures = new Map(), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1cAAAAASUVORK5CYII=', 'base64');
let sequence = 0, checks = 0;
const fixture = (options = {}) => {
  const host = `http://job-${++sequence}.invalid`, state = { host, id: `job-${sequence}`, requests: [], pending: false, running: false, complete: false, foreign: true, ...options };
  fixtures.set(host, state); return state;
};
const job = q => ({ kind: 'comfy', host: q.host, id: q.id, acceptedAt: Date.now(), outputNodeIds: ['2'], workflowNodeIds: ['1', '2'] });
const template = { id: 'qa', name: '任务回执回归', createdAt: 1, outputNodeId: '2', params: [], workflow: { '1': { class_type: 'MockImage', inputs: {} }, '2': { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'qa' } } } };
globalThis.__comfyJobQa = { async fetch(input, init = {}) {
  const u = new URL(String(input)), q = fixtures.get(u.origin); assert.ok(q, '仅允许隔离地址'); init.signal?.throwIfAborted();
  q.requests.push({ method: init.method ?? 'GET', path: u.pathname, body: init.body ? JSON.parse(init.body) : undefined });
  if (u.pathname === '/object_info') { q.onObjectInfo?.(); return Response.json({ MockImage: { input: { required: {} } }, SaveImage: { input: { required: { images: ['IMAGE', {}], filename_prefix: ['STRING', {}] } }, output_node: true } }); }
  if (u.pathname === '/prompt') return Response.json({ prompt_id: q.id });
  if (u.pathname === `/history/${q.id}`) return Response.json(q.fail ? { [q.id]: { status: { status_str: 'error', messages: ['模型终态失败详情含network'] } } } : q.complete ? { [q.id]: { status: { status_str: 'success' }, outputs: { '2': { images: [{ filename: 'own.png', type: 'output' }] }, '9': { images: [{ filename: 'foreign.png', type: 'output' }], text: ['不得串入'] } } } } : {});
  if (u.pathname === '/queue' && (!init.method || init.method === 'GET')) return Response.json({ queue_running: q.running ? [[1, q.id]] : [], queue_pending: [...(q.pending ? [[2, q.id]] : []), ...(q.foreign ? [[3, 'foreign-job']] : [])] });
  if (u.pathname === `/api/jobs/${q.id}/cancel`) {
    if (q.legacy) return new Response('', { status: 404 });
    q.pending = false; q.running = false; return Response.json({ cancelled: true });
  }
  if (u.pathname === '/queue' && init.method === 'POST') { assert.deepEqual(JSON.parse(init.body), { delete: [q.id] }); q.pending = false; return new Response('', { status: 200 }); }
  if (u.pathname === '/view') { assert.equal(u.searchParams.get('filename'), 'own.png'); return new Response(png, { headers: { 'content-type': 'image/png' } }); }
  throw Error(`禁止的请求 ${u.pathname}`);
} };
globalThis.fetch = async () => { throw Error('禁止真实联网'); };
globalThis.WebSocket = class { close() {} };
globalThis.FileReader = class { readAsDataURL(blob) { void blob.arrayBuffer().then(bytes => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`; this.onload?.(); }); } };
try {
  const built = await build({ entryPoints: ['src/core/services/comfy.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '任务协议隔离', setup(b) {
    b.onResolve({ filter: /^\.\/http$/ }, () => ({ path: 'http', namespace: 'mock' }));
    b.onResolve({ filter: /modules\/comfy\/wfGraph$/ }, () => ({ path: 'graph', namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, a => ({ contents: a.path === 'http' ? `export const trimBase=u=>u.replace(/\\/+$/,'');export const xfetch=(...a)=>globalThis.__comfyJobQa.fetch(...a);export const readErrorBody=async r=>r.text();` : `export const zhNode=n=>n.class_type;`, loader: 'js' }));
  } }] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  const service = module.exports;
  let q = fixture({ pending: true }); assert.equal((await service.queryComfyJob(job(q))).state, 'pending'); assert.ok(q.requests.every(r => r.method === 'GET')); checks += 2;
  q = fixture({ complete: true }); const restored = await service.recoverComfyJobResult(job(q)); assert.equal(restored.images.length, 1); assert.deepEqual(restored.texts, []); assert.ok(q.requests.every(r => r.method === 'GET')); checks += 3;
  assert.throws(() => service.validateComfyJob({ ...job(q), host: 'http://user:secret@host' }), /凭据/); assert.throws(() => service.validateComfyJob({ ...job(q), id: '../other' }), /无效/); checks += 2;
  q = fixture({ complete: true }); let receipt, release; const gate = new Promise(r => { release = r; });
  const pending = service.runComfyTemplate(q.host, template, {}, { onProviderJob: async value => { receipt = value; await gate; } });
  for (let n = 0; !receipt && n < 100; n++) await new Promise(r => setTimeout(r, 5));
  assert.ok(receipt); assert.ok(!q.requests.some(r => r.path.startsWith('/history'))); release(); await pending;
  assert.equal(receipt.id, q.id); assert.deepEqual(receipt.workflowNodeIds.sort(), ['1', '2']); checks += 4;
  q = fixture({ pending: true }); const controller = new AbortController(), recorded = [];
  await assert.rejects(service.runComfyTemplate(q.host, template, {}, { signal: controller.signal, cancelOnAbort: true, onProviderJob: async value => { recorded.push(structuredClone(value)); if (!value.cancellation) controller.abort(); } }));
  assert.equal(recorded[0].id, q.id); assert.equal(recorded.at(-1).cancellation.state, 'cancelled'); assert.equal(q.requests.filter(r => r.path.endsWith('/cancel')).length, 1); assert.equal(q.foreign, true); checks += 4;
  q = fixture({ legacy: true, pending: true }); const removed = await service.cancelComfyJob(job(q)); assert.equal(removed.state, 'cancelled'); assert.equal(q.foreign, true); assert.ok(q.requests.some(r => r.path === '/queue' && r.method === 'POST')); checks += 3;
  q = fixture({ legacy: true, running: true }); assert.equal((await service.cancelComfyJob(job(q))).state, 'unsupported'); assert.ok(!q.requests.some(r => r.path === '/queue' && r.method === 'POST')); checks += 2;
  let changed = false; q = fixture({ onObjectInfo: () => { changed = true; } });
  await assert.rejects(service.runComfyTemplate(q.host, template, {}, { beforeSubmit: async () => { assert.ok(changed); throw Error('准备期间模型配置变化'); } }), /配置变化/); assert.ok(!q.requests.some(r => r.path === '/prompt')); checks += 2;
  q = fixture({ fail: true }); await assert.rejects(service.runComfyTemplate(q.host, template, {}), error => error.providerTaskFailed === true && error.message.includes('network')); checks++;
  for (const state of fixtures.values()) assert.ok(!state.requests.some(r => r.path === '/interrupt' || r.body?.clear)); checks++;
  console.log(`通过 ${checks} 项：异步回执先落盘、恢复仅GET原任务、输出范围、按ID取消、旧服务排队删除、禁止全局中断/清队列（隔离HTTP）。`);
} finally {
  for (const [key, descriptor] of original) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
}
