/** 模糊锐化运行桥：真实任务控制/落位算法，隔离像素、画布与图库边界。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const output = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-m/agents/runtime');
await mkdir(output, { recursive: true });
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = resolve('work/build-cache/ux-m/tmp');
const q = globalThis.__blurSharpenRuntime = {};
const stubs = {
  './stores/boardStore': 'const q=globalThis.__blurSharpenRuntime;export const useBoard={getState:()=>q.board,subscribe:f=>{q.boardListeners.add(f);return()=>q.boardListeners.delete(f)}};',
  './stores/assetStore': 'export const useAssets={getState:()=>globalThis.__blurSharpenRuntime.assets};',
  './stores/uiStore': 'const q=globalThis.__blurSharpenRuntime;export const useUi={getState:()=>q.ui,subscribe:f=>{q.uiListeners.add(f);return()=>q.uiListeners.delete(f)}};export const toast=(...v)=>q.notices.push(v);export const pushError=(...v)=>q.errors.push(v);',
  './blurSharpenClient': 'export const processBlurSharpenImage=(...args)=>globalThis.__blurSharpenRuntime.process(...args);',
  './nodeImages': 'export const nodeMainImage=(node,nodes)=>node?.data.src??node?.data.results?.[node.data.picked??0]??(node?.data.sourceId?nodes?.find(n=>n.id===node.data.sourceId)?.data.src:node?.data.result);',
  './utils': 'export const uid=()=>String(globalThis.__blurSharpenRuntime.next++);export const errMsg=e=>e instanceof Error?e.message:String(e);',
};
const bundled = await build({ stdin: { contents: 'export * from "./src/core/blurSharpenRuntime"; export * from "./src/core/runControl";', resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'blur-runtime-boundaries', setup(b) {
    b.onResolve({ filter: /^\.\/(stores\/boardStore|stores\/assetStore|stores\/uiStore|blurSharpenClient|nodeImages|utils)$/ }, a => ({ path: a.path, namespace: 'blur-stub' }));
    b.onLoad({ filter: /.*/, namespace: 'blur-stub' }, a => ({ contents: stubs[a.path], loader: 'js' }));
  } }] });
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, require);
const r = mod.exports, checks = [];
const result = { url: 'filtered', width: 640, height: 400, elapsedMs: 230, local: false, radiusPx: 8, featherPx: 4 };
function setup({ grouped = false, sourceKind = 'image' } = {}) {
  q.boardListeners = new Set(); q.uiListeners = new Set(); q.errors = []; q.notices = []; q.calls = []; q.collected = []; q.history = []; q.next = 1;
  const source = { id: 'source', type: sourceKind, parentId: grouped ? 'group' : undefined, position: { x: 12, y: 23 }, measured: { width: 320, height: 260 }, data: { status: 'done', name: '验收原图', ...(sourceKind === 'image' ? { src: 'original' } : { results: ['original'], picked: 0 }) } };
  const nodes = grouped ? [{ id: 'group', type: 'group', position: { x: 1000, y: 2000 }, data: { status: 'done', layerGroup: true }, measured: { width: 600, height: 500 } }, source] : [source];
  q.board = { loaded: true, activeId: 'board', boards: { board: { nodes, edges: [] }, other: { nodes: [], edges: [] } }, archived: {}, nodes, edges: [],
    insertFragment(nodes, edges, options) { assert.equal(options.expectedBoardId, q.board.activeId); assert.equal(options.preserveSelection, true); q.history.push(structuredClone({ nodes: q.board.nodes, edges: q.board.edges })); q.board.nodes = [...q.board.nodes, ...nodes]; q.board.edges = [...q.board.edges, ...edges]; q.emitBoard(); },
    updateData(id, patch, options) { assert.equal(options.boardId, 'board'); assert.equal(options.result, true); q.board.nodes = q.board.nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n); q.emitBoard(); },
    undo() { Object.assign(q.board, q.history.pop()); q.emitBoard(); },
  };
  q.ui = { mediaEdit: { nodeId: 'source', mode: 'blurSharpen', filterSessionId: 'session-a', filterSource: 'original', filterMode: 'blur', blurRadius: 8, sharpenAmount: 60, brush: 64, undoTick: 0, clearTick: 0 },
    patchMediaEdit(patch) { q.ui.mediaEdit = { ...q.ui.mediaEdit, ...patch }; q.emitUi(); },
    closeMediaEdit() { q.ui.mediaEdit = null; q.emitUi(); }, addGallery(row) { q.gallery = row; },
  };
  q.emitBoard = () => { for (const f of q.boardListeners) f(q.board); };
  q.emitUi = () => { for (const f of q.uiListeners) f(q.ui); };
  q.assets = { collect: async (input, guard) => { guard?.assertCurrent(); q.collected.push(input); return { id: 'asset', ...input }; } };
  q.process = async (...args) => { q.calls.push(args); return structuredClone(result); };
  r.configureRunTaskContext(() => ({})); r.configureRunTaskNotifications({ isViewing: () => true, onComplete: () => {} });
  r.useRunTasks.setState({ tasks: {}, recent: [] });
}
async function test(name, run) { await run(); checks.push({ name, passed: true }); console.log('PASS ' + name); }

await test('原图不变；下游新图片与连线同一撤销步；收录实际操作及画布归属', async () => {
  setup(); const before = structuredClone(q.board.nodes[0]);
  const id = await r.applyBlurSharpen('source');
  assert.ok(id); assert.equal(q.board.nodes.length, 2); assert.deepEqual(q.board.nodes[0], before);
  assert.equal(q.calls[0][0], 'original'); assert.equal(q.calls[0][1].maxDimension, undefined, '应用必须使用原尺寸');
  assert.equal(q.board.edges.length, 1); assert.equal(q.board.edges[0].source, 'source'); assert.equal(q.board.edges[0].target, id);
  assert.equal(q.board.edges[0].sourceHandle, 'out'); assert.equal(q.board.edges[0].targetHandle, 'in');
  const output = q.board.nodes.find(n => n.id === id);
  assert.equal(output.data.src, 'filtered'); assert.equal(output.data.model, '高斯模糊 · 8px');
  assert.equal(output.data.blurSharpen.sourceNodeId, 'source'); assert.equal(output.data.blurSharpen.mode, 'blur'); assert.equal(output.data.blurSharpen.radius, 8);
  assert.equal(output.data.blurSharpen.local, false); assert.equal(output.data.blurSharpen.elapsedMs, 230);
  assert.match(output.data.reportDetail, /640×400/); assert.match(output.data.reportDetail, /8 位|8位/); assert.match(output.data.reportDetail, /ICC/);
  assert.equal(q.collected.length, 1); assert.equal(q.collected[0].nodeId, id); assert.equal(q.collected[0].boardId, 'board');
  assert.equal(q.collected[0].model, output.data.model); assert.equal(q.collected[0].deduplicate, true); assert.match(q.collected[0].prompt, /验收原图/);
  assert.match(output.data.reportDetail, /已存入资产库/); assert.equal(q.ui.mediaEdit, null); assert.equal(q.history.length, 1);
  assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0); assert.deepEqual(q.errors, []);
  q.board.undo(); assert.equal(q.board.nodes.length, 1); assert.equal(q.board.edges.length, 0);
});
await test('局部锐化传递蒙版，入库与摘要使用实际方式及参数', async () => {
  setup(); Object.assign(q.ui.mediaEdit, { filterMode: 'sharpen', sharpenAmount: 92, mask: 'selection' });
  q.process = async (...args) => { q.calls.push(args); return { ...result, local: true, radiusPx: 0.6, featherPx: 4 }; };
  const id = await r.applyBlurSharpen('source'), output = q.board.nodes.find(n => n.id === id);
  assert.equal(q.calls[0][1].mode, 'sharpen'); assert.equal(q.calls[0][1].amount, 92); assert.equal(q.calls[0][1].mask, 'selection');
  assert.match(output.data.model, /锐化 · 92%/); assert.match(output.data.model, /局部/); assert.equal(output.data.blurSharpen.local, true);
  assert.equal(output.data.blurSharpen.amount, 92); assert.match(output.data.report, /局部/); assert.match(output.data.reportDetail, /0.6/);
});
await test('组内源图以绝对位置落位且避开已有节点', async () => {
  setup({ grouped: true });
  q.board.nodes.push({ id: 'blocker', type: 'image', position: { x: 1472, y: 2023 }, data: { src: 'other', status: 'done', dims: { w: 640, h: 400 } }, measured: { width: 320, height: 260 } });
  const id = await r.applyBlurSharpen('source'), output = q.board.nodes.find(n => n.id === id);
  assert.equal(output.parentId, undefined); assert.ok(output.position.x >= 1000, '须使用父组绝对横坐标'); assert.ok(output.position.y >= 1900, '须使用父组绝对纵坐标');
  const blocker = q.board.nodes.find(n => n.id === 'blocker');
  assert.ok(output.position.x + 320 + 48 <= blocker.position.x || output.position.x >= blocker.position.x + 320 + 48 || output.position.y + 260 + 48 <= blocker.position.y || output.position.y >= blocker.position.y + 260 + 48);
});
await test('生成结果节点同样通过当前真实主图执行', async () => {
  setup({ sourceKind: 'imageGen' }); const id = await r.applyBlurSharpen('source');
  assert.ok(id); assert.equal(q.calls[0][0], 'original'); assert.deepEqual(q.board.nodes[0].data.results, ['original']);
});
async function pendingCase(change) {
  setup(); let release, started; const ready = new Promise(resolve => { started = resolve; });
  q.process = async (...args) => { q.calls.push(args); started(); return new Promise(resolve => { release = resolve; }); };
  const promise = r.applyBlurSharpen('source'); await ready;
  const task = Object.values(r.useRunTasks.getState().tasks)[0]; assert.equal(task.nodeId, 'source'); assert.equal(task.boardId, 'board'); assert.equal(task.mediaMode, 'blurSharpen');
  assert.equal(task.editor, 'media');
  change(); q.emitBoard(); q.emitUi();
  assert.equal(q.calls[0][2].signal.aborted, true, '所有权变化必须立即取消客户端');
  release(structuredClone(result)); assert.equal(await promise, undefined);
  assert.equal(q.board.nodes.some(n => n.data.src === 'filtered'), false); assert.equal(q.collected.length, 0); assert.equal(q.history.length, 0);
  assert.deepEqual(q.errors, []); assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
}
for (const [name, change] of [
  ['手动停止', () => r.abortNode(r.blurSharpenTaskId('source'))],
  ['换源', () => { q.board.nodes[0].data.src = 'changed'; }],
  ['切画布', () => { q.board.activeId = 'other'; q.board.nodes = []; }],
  ['删节点', () => { q.board.nodes = []; }],
  ['关闭会话', () => { q.ui.mediaEdit = null; }],
  ['重新进入同图会话', () => { q.ui.mediaEdit.filterSessionId = 'session-b'; }],
  ['调整模糊半径', () => { q.ui.mediaEdit.blurRadius = 18; }],
  ['调整锐化强度', () => { q.ui.mediaEdit.sharpenAmount = 120; }],
  ['切换方式', () => { q.ui.mediaEdit.filterMode = 'sharpen'; }],
  ['更换选区', () => { q.ui.mediaEdit.mask = 'new-mask'; }],
  ['改变羽化相关笔刷大小', () => { q.ui.mediaEdit.brush = 300; }],
  ['归档源画布', () => { q.board.archived.board = true; }],
]) await test(name + '：拒绝 Worker 迟到结果且不入库', () => pendingCase(change));
await test('其他编辑/运行任务占用源图时不重复执行', async () => {
  setup(); const signal = r.beginTask('media:source', '其他编辑', { nodeId: 'source', boardId: 'board' });
  assert.equal(await r.applyBlurSharpen('source'), undefined); assert.equal(q.calls.length, 0); r.endTask('media:source', signal);
  setup(); q.board.nodes[0].data.status = 'running'; assert.equal(await r.applyBlurSharpen('source'), undefined); assert.equal(q.calls.length, 0);
});
await test('重复点击应用只创建一个任务', async () => {
  setup(); let finish, started; const ready = new Promise(resolve => { started = resolve; });
  q.process = async (...args) => { q.calls.push(args); started(); return new Promise(resolve => { finish = resolve; }); };
  const first = r.applyBlurSharpen('source'); await ready; assert.equal(await r.applyBlurSharpen('source'), undefined);
  assert.equal(q.calls.length, 1); finish(result); assert.ok(await first); assert.equal(q.board.nodes.length, 2);
});
await test('预览/对比状态变化不改变任务所有权', async () => {
  setup(); let finish, started; const ready = new Promise(resolve => { started = resolve; });
  q.process = async (...args) => { q.calls.push(args); started(); return new Promise(resolve => { finish = resolve; }); };
  const pending = r.applyBlurSharpen('source'); await ready;
  q.ui.patchMediaEdit({ filterCompare: true, filterPreviewBusy: false, filterPreview: 'new-preview' });
  assert.equal(q.calls[0][2].signal.aborted, false); finish(result); assert.ok(await pending);
});
await test('资产失败不回滚已生成的成品，错误单独说明', async () => {
  setup(); q.assets.collect = async () => { throw Error('图库磁盘写入失败'); };
  const id = await r.applyBlurSharpen('source'); assert.ok(id); assert.equal(q.board.nodes.length, 2); assert.equal(q.history.length, 1);
  assert.equal(q.errors.length, 1); assert.match(q.errors[0][1], /图库磁盘写入失败/);
});
for (const [name, change] of [
  ['取消', () => r.abortNode(r.blurSharpenTaskId('source'))],
  ['删除成品', () => { q.board.nodes = q.board.nodes.filter(n => n.id === 'source'); q.emitBoard(); }],
  ['更换成品', () => { q.board.nodes.find(n => n.id !== 'source').data.src = 'changed-output'; q.emitBoard(); }],
  ['切换画布', () => { q.board.activeId = 'other'; q.board.nodes = []; q.emitBoard(); }],
]) await test(`收录等待期间${name}，不继续收录`, async () => {
  setup(); let released, started; const ready = new Promise(resolve => { started = resolve; });
  q.assets.collect = async (input, guard) => { started(); await new Promise(resolve => { released = resolve; }); guard.assertCurrent(); q.collected.push(input); return input; };
  const pending = r.applyBlurSharpen('source'); await ready; change(); released(); await pending;
  assert.equal(q.collected.length, 0); assert.deepEqual(q.errors, []);
  assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
});
await test('像素失败清理任务且保持会话供修正，中文错误写入报错中心', async () => {
  setup(); q.process = async () => { throw Error('当前图片超过像素上限'); };
  assert.equal(await r.applyBlurSharpen('source'), undefined); assert.equal(q.history.length, 0); assert.equal(q.board.nodes.length, 1);
  assert.equal(q.ui.mediaEdit.filterError, '当前图片超过像素上限'); assert.deepEqual(q.errors, [['模糊锐化', '当前图片超过像素上限']]);
  assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
});
await test('无有效会话或源图时不计算、不新建节点', async () => {
  setup(); q.ui.mediaEdit = null; assert.equal(await r.applyBlurSharpen('source'), undefined); assert.equal(q.calls.length, 0);
  setup(); q.board.nodes[0].data.src = undefined; assert.equal(await r.applyBlurSharpen('source'), undefined); assert.equal(q.calls.length, 0);
});
await writeFile(join(output, 'runtime.json'), JSON.stringify({ checks, passed: checks.length, total: checks.length, exitCode: 0, coverage: '运行桥/任务控制/落位算法为真实模块；像素计算/画布与图库为边界替身；未调用模型或桌面应用' }, null, 2));
console.log(`PASS ${checks.length} 项模糊锐化运行桥验收`);
