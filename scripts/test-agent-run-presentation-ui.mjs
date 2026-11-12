import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

// 直接执行真实展示投影；内存产物不读取历史夹具、用户数据或外部服务。
const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-uifix');
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? join(root, 'docs/qa/p19/ui/presentation'));
await mkdir(cache, { recursive: true });
await mkdir(out, { recursive: true });
globalThis.fetch = () => { throw Error('本展示测试禁止网络请求'); };
const entry = 'src/modules/agent/agentRunPresentation.ts';
const api = await loadAgentTestModule(entry);
const quality = await loadAgentTestModule('src/core/agentRuntime/derivedQuality.ts');
const require = createRequire(resolve(root, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');

const task = (id, kind, extra = {}) => ({
  id, nodeId: `node-${id}`, goal: `制作${id}`, kind, status: 'succeeded',
  data: {}, dependsOn: [], inputs: [], skills: [], agent: 'production',
  attempts: [{ id: `attempt-${id}`, status: 'done', signature: `input-${id}`, startedAt: 1000, finishedAt: 9000, assetIds: [`asset-${id}`] }],
  outputAssetIds: [`asset-${id}`], quality: [], ...extra,
});
const node = (t, data) => ({ id: t.nodeId, type: t.kind, position: { x: 0, y: 0 }, data });
const image = task('image', 'imageGen');
const vector = task('vector', 'vectorize', { inputSignature: 'input-vector' });
const video = task('video', 'videoGen');
const text = task('text', 'llmText');
text.attempts[0].textOutput = 'data:image/png;base64,这是作品正文，不是图片来源';
const timed = task('timed', 'prompt');
timed.attempts[0].finishedAt = 2500;
const running = task('running', 'imageGen', { status: 'running', attempts: [], outputAssetIds: [] });
const requested = task('requested', 'imageGen', { status: 'pending', attempts: [], outputAssetIds: [] });
const firstImage = 'data:image/png;base64,AA==', pickedImage = 'data:image/png;base64,AQ==';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">'
  + Array.from({ length: 35 }, (_, i) => `<path d="M${i} 0v10"/>`).join('') + '</svg>';
const vectorData = {
  status: 'done', result: 'memory://vector.svg', svg, pathCount: 35,
  resultW: 640, resultH: 480, width: 999, height: 777,
  elapsedMs: 9000, qualityScore: 95, productionReady: true,
};
const fingerprint = quality.agentDerivedNodeOutputFingerprint(vectorData);
vector.outputFingerprint = fingerprint;
Object.assign(vector.attempts[0], {
  outputFingerprint: fingerprint,
  derived: {
    schemaVersion: 1, runId: 'presentation-run', boardId: 'presentation-board',
    taskId: vector.id, nodeId: vector.nodeId, attemptId: vector.attempts[0].id,
    kind: 'vectorize', engine: 'vectorize', costClass: 'free-local',
    inputSignature: vector.inputSignature, outputFingerprint: fingerprint,
    sourceTaskIds: [], inputNodeIds: [],
    checks: quality.agentDerivedOutputChecks('vectorize', vectorData, { width: 640, height: 480, svg }),
    assets: [{ assetId: 'asset-vector', path: 'memory-vector.svg', kind: 'vector', sha256: 'a'.repeat(64), width: 640, height: 480 }],
  },
});
const run = {
  schemaVersion: 1, id: 'presentation-run', boardId: 'presentation-board', conversationId: 'presentation-conversation',
  revision: 1, createdAt: 1, updatedAt: 9000, goal: '检查设计进度与现有成果', summary: '',
  status: 'running', mode: 'manual', applied: true, assumptions: [], questions: [], events: [],
  limits: { maxCalls: 8, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false },
  tasks: [image, vector, video, text, timed, running, requested],
};
const board = {
  boardId: run.boardId,
  nodes: [
    node(image, { status: 'done', results: [firstImage, pickedImage], picked: 1, resultW: 3840, resultH: 3840, width: 999, height: 777, elapsedMs: 9000 }),
    node(vector, vectorData),
    node(video, { status: 'done', resultUrl: 'memory://selected-video.mp4', result: 'memory://wrong-video', results: [firstImage], resultW: 1920, resultH: 1080, width: 8, height: 8 }),
    node(text, { status: 'done', result: text.attempts[0].textOutput, elapsedMs: 3000 }),
    node(timed, { status: 'done' }),
    node(running, { status: 'running', progressPct: 42 }),
    node(requested, { status: 'idle', width: 1200, height: 900 }),
  ],
};
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}
const originalRun = structuredClone(run), originalBoard = structuredClone(board);
freeze(run); freeze(board);
assert(quality.agentDerivedEvidenceCurrent(run, vector), '派生夹具必须通过真实来源、检查项与指纹核对');

const tests = [], mutations = [];
async function test(name, fn) {
  if (process.argv.includes('--mutation-check') && !name.includes('内存字段回退')) return;
  try { await fn(); tests.push({ name, passed: true }); }
  catch (error) { tests.push({ name, passed: false, error: String(error.stack ?? error) }); }
}
function checkPlan(candidate) {
  const view = candidate.deriveAgentRunPresentation(run, board);
  assert.equal(view.plan.length, 7, '计划必须覆盖当前七项任务');
  const row = id => view.plan.find(item => item.id === id);
  assert.equal(row('image').metric, '3840×3840', '尺寸必须来自实际输出，不能显示请求尺寸');
  const vectorPaths = [row('vector').title, row('vector').metric]
    .flatMap(value => value?.match(/\d+(?:\.\d+)?\s*(?:条\s*)?路径/gu) ?? []);
  assert.deepEqual(vectorPaths, ['35 条路径'], '矢量计划行标题或指标必须恰好一次显示实际35条路径，不得重复或混入错误路径数');
  assert.equal(row('text').metric, '用时 3.0 秒', '节点实际用时必须按毫秒换算，优先于旧尝试时间');
  assert.equal(row('timed').metric, '用时 1.5 秒', '无节点用时时使用已完成尝试的实际起止时间');
  assert.equal(row('requested').metric, undefined, '没有产物时不能把请求宽高冒充成果尺寸');
  assert.equal(row('running').progress, 42, '进度必须来自当前节点 progressPct');
  assert.equal(row('running').status, 'running');
  checkUnfinishedPlan(candidate);
  return view;
}
function checkUnfinishedPlan(candidate) {
  const cases = [
    ['待做', 'pending', false], ['进行中', 'running', false], ['失败', 'failed', false],
    ['返工中', 'running', true], ['受阻', 'blocked', false], ['等待执行', 'ready', false],
    ['等待确认', 'waiting_approval', false], ['需要核对', 'needs_review', false], ['已停止', 'canceled', false],
  ];
  for (const [name, status, rework] of cases) for (const kind of ['imageGen', 'vectorize', 'llmText']) {
    const previous = { ...image.attempts[0], ...(kind === 'llmText' ? { textOutput: '上一版正文' } : {}) };
    const current = { id: 'current-attempt', signature: 'new-input', status: status === 'failed' ? 'error' : 'running', startedAt: 10000 };
    const unfinished = { ...image, kind, status, attempts: rework ? [previous, current] : [current] };
    const staleBoard = { boardId: run.boardId, nodes: [node(unfinished, {
      status: status === 'failed' ? 'error' : status === 'running' ? 'running' : 'done',
      result: pickedImage, results: [pickedImage], resultW: 3840, resultH: 3840,
      svg, pathCount: 35, elapsedMs: 3000, progressPct: 42,
    })] };
    const view = candidate.deriveAgentRunPresentation({ ...run, tasks: [unfinished] }, staleBoard);
    assert.equal(view.plan[0].metric, undefined, `${name}/${kind} 不能把节点旧尺寸、路径数或用时当成本轮产物指标`);
    assert.equal(view.plan[0].progress, status === 'running' ? 42 : undefined, `${name}/${kind} 只为正在执行的任务读取进度`);
    assert.equal(view.delivered, false);
  }
}
await test('计划展示实际尺寸、35路径、3.0秒、尝试用时和42%进度', () => checkPlan(api));
await test('待做、进行中、失败、返工及其他未完成状态不显示旧产物指标', () => checkUnfinishedPlan(api));
await test('统一媒体来源采用picked选图、视频resultUrl、SVG，正文不作图片', () => {
  const view = api.deriveAgentRunPresentation(run, board);
  const row = id => view.plan.find(item => item.id === id);
  const result = id => view.results.find(item => item.taskId === id);
  assert.equal(row('image').previewSrc, pickedImage);
  assert.equal(row('image').previewKind, 'image');
  assert.equal(result('image').previewSrc, pickedImage);
  assert.notEqual(result('image').previewSrc, firstImage);
  assert.equal(result('image').dimensions, '3840×3840');
  assert.equal(row('video').previewSrc, 'memory://selected-video.mp4');
  assert.equal(row('video').previewKind, 'video');
  assert.equal(result('video').previewSrc, 'memory://selected-video.mp4');
  assert.equal(result('video').previewKind, 'video');
  assert.equal(result('video').dimensions, '1920×1080');
  const expectedSvg = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  assert.equal(row('vector').previewSrc, expectedSvg);
  assert.equal(row('vector').previewKind, 'image');
  assert.equal(result('vector').previewSrc, expectedSvg);
  assert.equal(result('vector').dimensions, '640×480');
  assert.equal(result('vector').available, true);
  assert.equal(row('text').previewSrc, undefined);
  assert.equal(row('text').previewKind, undefined);
  assert.equal(result('text').kind, 'text');
  assert.equal(result('text').text, 'data:image/png;base64,这是作品正文，不是图片来源');
  assert.equal(result('text').previewSrc, undefined);
});
await test('切画布及删节点后不能沿旧展示定位，切画布不暴露媒体预览', () => {
  const view = api.deriveAgentRunPresentation(run, board);
  assert.deepEqual(api.selectAgentRunResultNodes(view, board, image.nodeId), ['node-image']);
  const switched = { ...board, boardId: 'other-board' };
  assert.deepEqual(api.selectAgentRunResultNodes(view, switched), []);
  assert.deepEqual(api.selectAgentRunResultNodes(view, switched, image.nodeId), []);
  const foreignView = api.deriveAgentRunPresentation(run, switched);
  assert(foreignView.plan.every(row => !row.available && row.previewSrc === undefined));
  assert(foreignView.results.every(result => !result.available && result.previewSrc === undefined));
  const deleted = { ...board, nodes: board.nodes.filter(item => item.id !== image.nodeId) };
  assert.deepEqual(api.selectAgentRunResultNodes(view, deleted, image.nodeId), []);
  const missing = api.deriveAgentRunPresentation(run, deleted);
  assert.equal(missing.plan.find(row => row.id === 'image').available, false);
  assert.equal(missing.results.find(result => result.taskId === 'image').available, false);
});
await test('进度边界钳制且忽略无穷值和NaN', () => {
  for (const [progressPct, expected] of [[-8, 0], [135, 100], [Infinity, undefined], [NaN, undefined]]) {
    const nodes = board.nodes.map(item => item.id === running.nodeId ? { ...item, data: { ...item.data, progressPct } } : item);
    const view = api.deriveAgentRunPresentation(run, { ...board, nodes });
    assert.equal(view.plan.find(row => row.id === 'running').progress, expected);
  }
});
await test('读取及定位投影不修改原run或board，也不把运行成功冒充目标交付', () => {
  const view = api.deriveAgentRunPresentation(run, board);
  api.selectAgentRunResultNodes(view, board);
  assert.deepEqual(run, originalRun);
  assert.deepEqual(board, originalBoard);
  assert.equal(view.delivered, false);
  const executed = { ...run, status: 'succeeded', tasks: run.tasks.map(item => ({ ...item, status: 'succeeded' })) };
  assert.equal(api.deriveAgentRunPresentation(executed, board).delivered, false, '执行项全成功仍不能冒充完整目标已通过交付');
});

// 在内存中变异真实展示模块；不改产品文件、不触发开发服务重载。
const source = await readFile(resolve(entry), 'utf8');
const variants = [
  ['遗漏计划字段', 'plan: planRows(run, board, disposed)', 'plan: []'],
  ['误用请求尺寸', 'dimensions(data?.resultW, data?.resultH)', 'dimensions(data?.width, data?.height)'],
  ['路径数回退', '`${paths} 条路径`', '`0 条路径`'],
  ['耗时单位回退', '(elapsed / 1000).toFixed(1)', '(elapsed / 1).toFixed(1)'],
  ['进度字段回退', 'Math.min(100, Math.max(0, data.progressPct))', '0'],
  ['未完成任务显示旧产物', "t.status === 'succeeded' ? pathCount", 'true ? pathCount'],
];
await test('同一行为断言拒绝六种仅内存字段回退变异', async () => {
  for (const [name, before, after] of variants) {
    assert(source.includes(before), `变异锚点已变化：${name}`);
    const built = await build({
      entryPoints: [resolve(entry)], bundle: true, write: false, platform: 'node', format: 'cjs', loader: { '.md': 'text' }, logLevel: 'error',
      plugins: [{ name: '受限内存展示变异', setup(b) {
        b.onLoad({ filter: /[\\/]agentRunPresentation\.ts$/ }, () => ({ contents: source.replace(before, after), loader: 'ts', resolveDir: resolve(root, 'src/modules/agent') }));
      } }],
    });
    const module = { exports: {} };
    new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
    assert.throws(() => checkPlan(module.exports), assert.AssertionError, `测试未捕获回退：${name}`);
    mutations.push({ name, rejected: true, productFilesWritten: false });
  }
});
const summary = {
  scope: '真实纯展示模块与有效内存派生记录；不读取历史夹具，不替代缺失历史夹具的四项验收',
  tests, mutations, pass: tests.filter(row => row.passed).length, fail: tests.filter(row => !row.passed).length,
  newModelCalls: 0, externalRequests: 0,
};
await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (summary.fail) process.exitCode = 1;
