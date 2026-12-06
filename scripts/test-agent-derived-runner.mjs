// 复用原适配器与提交策略；原生处理函数作为唯一执行端口隔离，不启动GPU/ComfyUI。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const q = globalThis.__derivedRunner = { nodes: [], assets: [], calls: [], dims: { w: 1280, h: 720 } };
const mocks = {
  '../stores/boardStore': `const q=globalThis.__derivedRunner;export const useBoard={getState:()=>({nodes:q.nodes,updateData:(id,p)=>{Object.assign(q.nodes.find(n=>n.id===id).data,p)}})};`,
  '../stores/assetStore': `const q=globalThis.__derivedRunner;export const useAssets={getState:()=>({items:q.assets,collect:async input=>{q.calls.push('collect');const a={id:'owned',...input,path:'G:/owned',boardId:'board'};q.assets.push(a);return a;}})};`,
  '../imageInfo': `export const imageDims=async()=>globalThis.__derivedRunner.dims;`,
  '../services/assetFiles': `export const assetUrl=p=>p;export const assetToDataUrl=async p=>p;`,
  // caption 的只读字段合同使用真实实现；新渲染分支的字节读取仍为拒绝执行边界。
  './services/assetFiles': `export const fetchBytes=()=>{throw Error('本测试禁止图片字节读取');};`,
  // 配字字段与校验仍读真实模块；本专项不读取原生字体清单。
  './services/posterLocal': `export const posterFonts=()=>{throw Error('本派生运行测试禁止读取本机字体');};`,
  '../utils': `export const isTauri=true;`,
  '../enhanceEstimate': `export const estimateEnhanceResources=()=>({ramMb:100});`,
};
const built = await build({ stdin: { contents: "export * from './src/core/canvasTask/derivedRunner';export * from './src/core/canvasTask/runnerPolicy';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '隔离原生边界', setup(b) { b.onResolve({ filter: /.*/ }, a => mocks[a.path] ? { path: a.path, namespace: 'port' } : undefined); b.onLoad({ filter: /.*/, namespace: 'port' }, a => ({ contents: mocks[a.path], loader: 'js' })); } }] });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
let checks = 0;
function reset(kind, data) { q.nodes = [{ id: 'fixed', type: kind, data: { status: 'idle', ...data } }]; q.assets = []; q.calls = []; }
const policy = () => new api.CanvasRunnerPolicy('board', async () => { q.calls.push('submit'); });
reset('enhanceLocal', { engine: 'local', factor: 2, target: '4k' });
let p = policy();
await api.runCanvasDerivedTask('fixed', p, async id => { assert.equal(id, 'fixed'); assert.deepEqual(q.calls, ['submit']); assert.deepEqual(q.nodes[0].data.target, { longEdge: 2560 }); q.calls.push('native'); Object.assign(q.nodes[0].data, { status: 'done', result: 'G:/up.png', resultW: 2560, resultH: 1440, productionReady: true }); q.assets.push({ id: 'native-image', nodeId: id, boardId: 'board', kind: 'image', path: 'G:/up.png' }); }, ['image']);
assert.equal(p.result().status, 'done'); assert.deepEqual(p.assetIds, ['native-image']); assert(!q.calls.includes('collect')); checks += 4;
reset('vectorize', { quality: 'balanced' }); p = policy();
await api.runCanvasDerivedTask('fixed', p, async () => Object.assign(q.nodes[0].data, { status: 'done', result: 'G:/v.svg', productionReady: true }), ['image']);
assert.equal(p.result().status, 'done'); assert.equal(q.calls.filter(c => c === 'collect').length, 1); assert.equal(q.assets[0].kind, 'vector'); checks += 3;
reset('enhanceLocal', { engine: 'model', target: '4k', modelId: 'fixed::image', imageModelId: 'fixed::image', modelFocus: 'flat' }); p = policy();
await api.runCanvasDerivedTask('fixed', p, async id => { assert.deepEqual(q.calls, ['submit']); assert.equal(id, 'fixed'); assert.equal(q.nodes[0].data.engine, 'model'); assert.equal(q.nodes[0].data.imageModelId, 'fixed::image'); assert.equal(q.nodes[0].data.modelFocus, 'flat'); q.calls.push('paid-native'); Object.assign(q.nodes[0].data, { status: 'done', result: 'G:/model.png', resultW: 3840, resultH: 2160, resultEngine: 'model', modelLocalUsed: false, productionReady: true }); q.assets.push({ id: 'paid-model', nodeId: id, boardId: 'board', kind: 'image', path: 'G:/model.png' }); }, ['image']);
assert.equal(p.result().status, 'done'); assert.deepEqual(p.assetIds, ['paid-model']); assert.deepEqual(q.calls, ['submit', 'paid-native']); checks += 8;
reset('enhanceLocal', { engine: 'model', target: '4k', modelId: 'fixed::image', imageModelId: 'other::image' }); p = policy(); await assert.rejects(api.runCanvasDerivedTask('fixed', p, async () => { throw Error('不能运行'); }, ['image']), /不一致/); assert.equal(q.calls.length, 0); checks += 2;
reset('enhanceLocal', { engine: 'local', factor: 16, target: '4k' }); q.dims = { w: 4096, h: 4096 }; p = policy(); await assert.rejects(api.runCanvasDerivedTask('fixed', p, async () => { throw Error('不能运行'); }, ['image']), /安全上限/); assert.equal(q.calls.length, 0); checks += 2; q.dims = { w: 1280, h: 720 };
reset('enhanceLocal', { target: '4k', engine: 'local' }); p = policy(); await api.runCanvasDerivedTask('fixed', p, async () => Object.assign(q.nodes[0].data, { status: 'done', result: 'G:/warning.png', productionReady: false }), ['image']); assert.equal(p.result().status, 'done'); assert.deepEqual(p.assetIds, []); checks += 2;
reset('enhanceLocal', { target: '4k', engine: 'local' }); p = policy(); await assert.rejects(api.runCanvasDerivedTask('fixed', p, async () => { throw Error('不应执行'); }, [])); assert.equal(p.submitted, false); checks += 2;
reset('enhanceLocal', { target: '4k', engine: 'vosr' }); p = policy(); await api.runCanvasDerivedTask('fixed', p, async () => { q.calls.push('native'); Object.assign(q.nodes[0].data, { status: 'error', error: 'network timeout，原任务结果未知' }); }, ['image']); assert.equal(p.result().status, 'unknown'); assert.deepEqual(q.calls, ['submit', 'native']); checks += 2;
reset('enhanceLocal', { target: '4k', engine: 'seedvr', result: 'G:/old-seedvr.png', status: 'done' }); p = policy();
const retiredSnapshot = JSON.stringify(q.nodes);
await assert.rejects(api.runCanvasDerivedTask('fixed', p, async () => { q.calls.push('不应执行'); }, ['image']), /SeedVR2 图片增强已下架.*vosr.*local/);
assert.equal(p.submitted, false); assert.deepEqual(q.calls, []); assert.deepEqual(q.assets, []); assert.equal(JSON.stringify(q.nodes), retiredSnapshot); checks += 5;
reset('enhanceLocal', { engine: 'local', factor: 2, target: '8k', agentFactorTarget: '4k' }); p = policy(); await assert.rejects(api.runCanvasDerivedTask('fixed', p, async () => { throw Error('不能覆盖手改'); }, ['image']), /手动修改/); assert.equal(p.submitted, false); assert.equal(q.nodes[0].data.target, '8k'); checks += 3;
// 已有同 ID 的在途任务只观察，不能再次执行适配器。
let executions = 0, finish;
const a = api.canvasNodeFlight('board:fixed', async () => { executions++; await new Promise(ok => { finish = ok; }); return { status: 'done', outputs: ['same'] }; });
await Promise.resolve(); const b = api.canvasNodeFlight('board:fixed', async () => { executions++; return { status: 'done', outputs: ['duplicate'] }; });
assert.equal(b.observed, true); finish(); assert.deepEqual(await a.promise, await b.promise); assert.equal(executions, 1); checks += 3;
console.log(`PASS ${checks} strict derived runner checks; native/model/network calls=0`);
