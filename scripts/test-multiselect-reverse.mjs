/** 多选反推运行桥；替身模型、真实任务登记，不访问网络。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const output = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-a/reverse');
const tmp = resolve('work/build-cache/ux-a/tmp');
await mkdir(output, { recursive: true }); await mkdir(tmp, { recursive: true });
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = tmp;
const q = globalThis.__multiReverse = {};
const modules = {
  './stores/boardStore': 'export const useBoard={getState:()=>globalThis.__multiReverse.board,subscribe:fn=>{const q=globalThis.__multiReverse;q.listeners.add(fn);return()=>q.listeners.delete(fn)}};',
  './stores/settingsStore': 'export const resolveModelCard=role=>{const q=globalThis.__multiReverse;q.roles.push(role);if(q.modelError)throw q.modelError;return q.card;};',
  './stores/usageStore': 'export const useUsage={getState:()=>({record:(...args)=>globalThis.__multiReverse.usage.push(args)})};',
  './stores/uiStore': 'const q=globalThis.__multiReverse;export const useUi={getState:()=>q.ui};export const toast=(...args)=>q.notices.push(args);export const pushError=(...args)=>q.errors.push(args);',
  './modelMeta': 'export const chatCaps=card=>({vision:card.visionOverride});',
  './services/llm': 'export const chatPromptResult=(...args)=>{const q=globalThis.__multiReverse;q.requests.push(args);return q.model(...args)};',
  './imageUpload': 'export const prepareImageReference=async(src,cfg,signal)=>{signal.throwIfAborted();globalThis.__multiReverse.prepared.push(src);return "prepared:"+src;};',
  './utils': 'export const errMsg=e=>e instanceof Error?e.message:String(e);',
};
const bundle = await build({ stdin: { contents: 'export * from "./src/core/multiSelectReverse";export * from "./src/core/runControl";', resolveDir: process.cwd() }, bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'reverse-stubs', setup(b) {
  b.onResolve({ filter: /^\.\/(stores\/boardStore|stores\/settingsStore|stores\/usageStore|stores\/uiStore|modelMeta|services\/llm|imageUpload|utils)$/ }, a => ({ path: a.path, namespace: 'reverse-stub' }));
  b.onLoad({ filter: /.*/, namespace: 'reverse-stub' }, a => ({ contents: modules[a.path], loader: 'js' }));
} }] });
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, require);
const r = mod.exports, checks = [];
const image = (id, y, src = id) => ({ id, type: 'image', position: { x: 0, y }, data: { src, status: 'idle' } });
function setup(text = '', type = 'prompt') {
  q.listeners = new Set(); q.requests = []; q.errors = []; q.notices = []; q.roles = []; q.prepared = []; q.usage = []; q.settings = [];
  q.card = { id: 'chat-provider', model: 'vision-chat', name: '视觉模型', protocol: 'openai', visionOverride: true }; q.modelError = undefined;
  const nodes = [image('lower', 250), image('upper', 0), { id: 'target', type, position: { x: 500, y: 0 }, data: { status: 'idle', [type === 'llmText' ? 'result' : 'text']: text } }];
  q.history = [];
  q.board = { loaded: true, activeId: 'board', nodes, edges: [], boards: { board: { nodes }, other: { nodes: [] } }, archived: {},
    updateData(id, patch, options) {
      assert.equal(options.boardId, 'board'); assert.equal(options.commit, true); assert.equal(options.historyStep, true);
      q.history.push(structuredClone(q.board.nodes));
      q.board.nodes = q.board.nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n); q.emit();
    },
    undo() { q.board.nodes = q.history.pop(); q.emit(); },
  };
  q.emit = () => { for (const listener of q.listeners) listener(); };
  q.ui = { toast: (...args) => q.notices.push(args), openSettings: tab => q.settings.push(tab) };
  q.model = async (_card, msgs) => `描述 ${msgs[0].images[0]}`;
  r.configureRunTaskContext(() => ({})); r.configureRunTaskNotifications({ isViewing: () => true, onComplete: () => {} });
  r.useRunTasks.setState({ tasks: {}, recent: [] });
}
const options = { imageIds: ['lower', 'upper'], targetId: 'target', mode: 'replace', language: 'zh' };
const target = () => q.board.nodes.find(n => n.id === 'target');
async function test(name, run) { await run(); checks.push(name); console.log('PASS ' + name); }

await test('无视觉模型不发请求，提示附设置入口', async () => {
  setup(); q.card.visionOverride = false;
  assert.equal(await r.startReversePrompt(options), 'unavailable');
  assert.equal(q.requests.length, 0); assert.equal(q.prepared.length, 0); assert.equal(q.history.length, 0);
  const notice = q.notices.find(row => row[0].includes('当前对话模型不能看图'));
  assert.ok(notice); notice[2].run(); assert.deepEqual(q.settings, ['models']);
  assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
});
await test('逐图按位置反推，合并分段替换，一次写入可撤销，使用对话默认模型', async () => {
  setup('旧正文'); const before = structuredClone(q.board.nodes);
  assert.equal(await r.startReversePrompt(options), 'written');
  assert.deepEqual(q.roles, ['chat']); assert.deepEqual(q.prepared, ['upper', 'lower']); assert.equal(q.requests.length, 2);
  assert.match(target().data.text, /^图1：描述 prepared:upper\n\n图2：描述 prepared:lower$/);
  assert.ok(q.requests.every(args => args[3] instanceof AbortSignal));
  assert.ok(q.requests.every(args => /中文/.test(args[2])));
  assert.equal(q.history.length, 1); assert.equal(q.usage.length, 2); assert.ok(q.usage.every(row => row[1].ok));
  assert.equal(q.board.edges.length, 0); assert.equal(q.board.nodes.length, 3); q.board.undo(); assert.deepEqual(q.board.nodes, before);
});
await test('英文追加到末尾；文本处理节点写入可编辑结果', async () => {
  setup('原来的英文', 'llmText');
  assert.equal(await r.startReversePrompt({ ...options, imageIds: ['upper'], mode: 'append', language: 'en' }), 'written');
  assert.equal(target().data.result, '原来的英文\n\n描述 prepared:upper');
  assert.match(q.requests[0][2], /英文/); assert.equal(q.history.length, 1);
});
await test('单图空目标直接写入，不加无意义编号', async () => {
  setup(); assert.equal(await r.startReversePrompt({ ...options, imageIds: ['upper'] }), 'written');
  assert.equal(target().data.text, '描述 prepared:upper');
});

function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
async function pending() {
  const started = deferred(), response = deferred();
  q.model = async () => { started.resolve(); return response.promise; };
  const result = r.startReversePrompt({ ...options, imageIds: ['upper'] });
  await started.promise;
  const task = r.useRunTasks.getState().tasks[r.reversePromptTaskId('target')];
  assert.equal(task.kind, '反推提示词'); assert.equal(task.nodeId, 'target'); assert.equal(task.boardId, 'board');
  return { result, response };
}
for (const change of ['切换画布', '删除目标', '修改正文', '修改来源', '归档画布', '删除后重建同ID']) {
  await test(`${change}立即放弃所有权，迟到响应不写回`, async () => {
    setup('旧正文'); const { result, response } = await pending();
    if (change === '切换画布') q.board.activeId = 'other';
    else if (change === '删除目标' || change === '删除后重建同ID') q.board.nodes = q.board.nodes.filter(n => n.id !== 'target');
    else if (change === '修改正文') target().data.text = '用户手改';
    else if (change === '修改来源') q.board.nodes.find(n => n.id === 'upper').data.src = 'new-source';
    else q.board.archived.board = q.board.boards.board;
    q.emit();
    if (change === '删除后重建同ID') { q.board.nodes.push({ id: 'target', type: 'prompt', position: { x: 0, y: 0 }, data: { text: '旧正文' } }); q.emit(); }
    response.resolve('迟到描述'); assert.equal(await result, 'cancelled');
    assert.equal(q.history.length, 0); assert.deepEqual(q.errors, []); assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
  });
}
await test('主动取消立即结束登记，模型忽略signal仍不写回', async () => {
  setup('旧正文'); const { result, response } = await pending();
  assert.ok(r.abortNode(r.reversePromptTaskId('target')));
  assert.equal(await result, 'cancelled'); assert.equal(target().data.text, '旧正文'); assert.equal(q.history.length, 0);
  assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0); response.resolve('迟到描述'); await Promise.resolve();
  assert.equal(target().data.text, '旧正文'); assert.deepEqual(q.errors, []);
});
await test('同节点已有任务不夺取所有权、不发请求', async () => {
  setup(); const other = r.beginTask('other-work', '别的工作', { nodeId: 'target', boardId: 'board' });
  assert.equal(await r.startReversePrompt(options), 'unavailable'); assert.equal(q.requests.length, 0);
  assert.ok(!other.aborted); r.endTask('other-work', other, { cancelled: true });
});
await test('模型失败走报错中心，失败记账且原正文保留', async () => {
  setup('旧正文'); q.model = async () => { throw Error('替身连接失败'); };
  assert.equal(await r.startReversePrompt(options), 'failed'); assert.equal(target().data.text, '旧正文');
  assert.deepEqual(q.errors, [['反推提示词', '替身连接失败']]); assert.equal(q.usage.length, 1); assert.equal(q.usage[0][1].ok, false);
  assert.equal(q.history.length, 0); assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
});
await test('多图空响应不能由图号冒充正文，不写回部分结果', async () => {
  for (const emptyAt of [1, 2]) {
    setup('旧正文'); let call = 0;
    q.model = async () => ++call === emptyAt ? ' \n\t ' : '正常描述';
    assert.equal(await r.startReversePrompt(options), 'failed'); assert.equal(target().data.text, '旧正文');
    assert.equal(q.history.length, 0); assert.equal(q.requests.length, emptyAt);
    assert.match(q.errors[0][1], new RegExp(`第 ${emptyAt} 张图片没有返回可用提示词`));
    assert.equal(q.usage.at(-1)[1].ok, false); assert.equal(Object.keys(r.useRunTasks.getState().tasks).length, 0);
  }
});
await test('未配置模型、无图片或无目标不提交', async () => {
  setup(); q.modelError = Error('尚未配置对话模型');
  assert.equal(await r.startReversePrompt(options), 'failed'); assert.equal(q.requests.length, 0); assert.equal(q.errors.length, 1);
  setup(); assert.equal(await r.startReversePrompt({ ...options, imageIds: ['missing'] }), 'unavailable');
  assert.equal(await r.startReversePrompt({ ...options, targetId: 'missing' }), 'unavailable'); assert.equal(q.requests.length, 0);
  setup('便笺正文', 'note'); assert.equal(await r.startReversePrompt(options), 'unavailable'); assert.equal(q.requests.length, 0);
});
await writeFile(resolve(output, 'results.json'), JSON.stringify({ checks, passed: checks.length }, null, 2));
console.log(`多选反推：${checks.length} 项通过`);
