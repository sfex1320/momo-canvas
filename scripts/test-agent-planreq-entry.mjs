// 完整规划与追加入口的离线检查；只在HTTP边界提供规划响应，不执行任何派生任务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-ctx/planreq-entry');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-ctx/planreq-entry/evidence');
for (const value of [cache, evidence, ...['TEMP', 'TMP', 'TMPDIR'].map(key => process.env[key])]) {
  assert(value && /^G:[\\/]/iu.test(value), '缓存、证据和临时目录必须显式放在G盘');
  const sub = relative(root, resolve(value));
  assert(!sub.startsWith('..') && !isAbsolute(sub), '测试产物必须留在当前工作区');
}
const port = Number(process.env.MOMO_QA_PORT ?? 2260), origin = 'http://127.0.0.1:' + port;
assert(Number.isSafeInteger(port) && port > 0 && port < 65536, 'MOMO_QA_PORT须是有效端口');
const fixture = JSON.parse(await readFile('scripts/fixtures/p19-planreq-replay.json', 'utf8'));
const goal = fixture.userOriginal, sourceId = fixture.source.id;
const limits = { maxCalls: 2, maxCost: 1, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: true };
const plan = (kind, data) => ({ summary: '同源免费本地放大及矢量任务', assumptions: [], questions: [], tasks: [
  { id: 'up', kind, goal: '把线稿免费本地放大到4K', data, dependsOn: [], inputs: [sourceId], agent: 'production', skills: [] },
  { id: 'vec', kind: 'vectorize', goal: '把同一原图转为智能矢量', data: { preset: 'line-art' }, dependsOn: [], inputs: [sourceId], agent: 'production', skills: [] },
] });
const crop = plan('imageEdit', { operation: 'crop', aspect: '1:1' });
const target = plan('enhanceLocal', { engine: 'local', target: '4k' });
const factor = plan('enhanceLocal', { engine: 'local', factor: 5 });
const note = { id: 'requirements_record', kind: 'note', goal: '记录原始处理要求', data: { text: '免费本地4K放大、同源矢量、最终三分区。' }, dependsOn: [], inputs: [], agent: 'planner', skills: [] };
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const server = await createServer({ configFile: false, root, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['scripts/qa/agent-runtime.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, logLevel: 'error' });
const tests = [], snapshots = [], externalRequests = [], pageErrors = [];
let browser;
async function check(name, action) {
  try { await action(); tests.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, passed: false, error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error); }
}
function assertHint(text) {
  for (const token of ['enhanceLocal', 'inputs', sourceId, 'engine', 'local', 'target', '4k']) assert(text.includes(token), '修正说明缺少 ' + token);
  assert.match(text, /裁剪|裁切/u);
}
async function scenario({ responses, operation = 'propose', maxRetries = limits.maxRetries }) {
  const page = await browser.newPage(), requests = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin && url.pathname === '/__qa__/v1/chat/completions' && request.method() === 'POST') {
      const body = request.postDataJSON(); requests.push(body);
      if (requests.length > responses.length) { externalRequests.push({ method: request.method(), url: request.url(), reason: '超出离线规划响应数量' }); return route.abort(); }
      const content = JSON.stringify(responses[requests.length - 1]);
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n' });
    }
    if (url.origin === origin && ['GET', 'HEAD'].includes(request.method()) && !url.pathname.startsWith('/__qa__/')) return route.continue();
    if (/^(data:|blob:)/iu.test(request.url())) return route.continue();
    externalRequests.push({ method: request.method(), url: request.url() }); return route.abort();
  });
  try {
    await page.goto(origin + '/scripts/qa/agent-runtime.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => window.agentRuntimeQA, undefined, { timeout: 60000 });
    const result = await page.evaluate(async ({ goal, limits, sourceId, operation, legacy, note }) => {
      const q = window.agentRuntimeQA, { createAgentGoalState } = await import('/src/core/agentRuntime/goalPlan.ts');
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 849;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 849, 849); ctx.strokeRect(100, 100, 649, 649);
      const source = { id: sourceId, type: 'image', position: { x: 0, y: 0 }, selected: true, data: { src: canvas.toDataURL('image/png') } };
      const setNodes = (nodes, edges) => { const b = q.useBoard.getState(); q.useBoard.setState({ nodes, edges, boards: { [b.activeId]: { ...b.boards[b.activeId], nodes, edges } } }); };
      setNodes([source], []); await q.store.changeAgentRuns(() => []);
      let id, error;
      if (operation === 'append-crop') {
        // 装载真实历史初态；之后的追加完全经过生产校验与事务，既有证明没有伪造为放大。
        const run = structuredClone(legacy), board = q.useBoard.getState();
        run.boardId = board.activeId; run.status = 'ready'; run.modelsSignature = (await import('/src/core/agentRuntime/models.ts')).agentModelsSignature();
        run.goalSupervisor.modelsSignature = run.modelsSignature;
        for (const t of run.tasks) for (const a of t.attempts) if (a.derived) a.derived.boardId = board.activeId;
        const nodes = [source, ...run.tasks.map(t => ({ id: t.nodeId, type: t.kind, data: { ...t.data, status: 'done' }, position: { x: 500, y: t.kind === 'vectorize' ? 500 : 0 } }))];
        const edges = run.tasks.flatMap(t => t.inputs.map((input, index) => ({ id: t.id + '-edge-' + index, source: input, target: t.nodeId, sourceHandle: 'out', targetHandle: 'in' })));
        setNodes(nodes, edges); q.store.validateAgentRunRecords([run]); q.store.useAgentRuns.setState({ runs: [run] }); id = run.id;
      } else {
        try { id = await q.runtime.proposeAgentGoal(goal, 'confirm', limits, undefined, { expectedBoardId: q.useBoard.getState().activeId, onCreated: value => { id = value; } }); }
        catch (caught) { error = String(caught); }
      }
      let run = q.store.getAgentRun(id), append;
      if (operation.startsWith('append') && !error) {
        if (operation !== 'append-crop') {
          // 将已落图、未执行的确认计划作为自治追加的测试初态；不启动自治调度或任何处理。
          run = { ...structuredClone(run), mode: 'autonomous', goalSupervisor: createAgentGoalState(run.goal, 'qa::qa-chat', run.modelsSignature) };
          q.store.validateAgentRunRecords([run]); q.store.useAgentRuns.setState({ runs: [run] });
        }
        const before = JSON.stringify(run), nodesBefore = JSON.stringify(q.useBoard.getState().nodes), revision = run.revision;
        let appendError;
        try { await q.runtime.appendAgentGoalTasks(id, revision, [note]); }
        catch (caught) { appendError = String(caught); }
        const after = q.store.getAgentRun(id);
        append = { error: appendError, unchanged: JSON.stringify(after) === before, nodesUnchanged: JSON.stringify(q.useBoard.getState().nodes) === nodesBefore, revisionBefore: revision, revisionAfter: after.revision, beforeTaskIds: run.tasks.map(t => t.id), afterTaskIds: after.tasks.map(t => t.id) };
        run = after;
      }
      return { id, error, run, append, boardKinds: q.useBoard.getState().nodes.map(n => n.type), sourceDataKeys: Object.keys(source.data) };
    }, { goal, limits: { ...limits, maxRetries }, sourceId, operation, legacy: fixture.run, note });
    result.requests = requests;
    snapshots.push({ operation, error: result.error, append: result.append, calls: requests.length, limits: result.run?.limits, status: result.run?.status, planningReceipts: result.run?.planningReceipts?.map(r => ({ status: r.status, error: r.error })), taskKinds: result.run?.tasks.map(t => ({ id: t.id, kind: t.kind, data: t.data, attempts: t.attempts.length })) });
    return result;
  } finally { await page.close(); }
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  await check('真实初始规划入口拒绝crop，有限第二次规划收到可执行示例后接受本地target4k', async () => {
    const result = await scenario({ responses: [crop, target], maxRetries: 1 });
    assert.equal(result.error, undefined); assert.equal(result.requests.length, 2);
    assert.deepEqual(result.sourceDataKeys, ['src']);
    const initial = JSON.parse(result.requests[0].messages.find(m => m.role === 'user').content);
    assert.deepEqual(initial.sourceImageSizes, { [sourceId]: { w: 849, h: 849 } });
    assertHint(result.run.planningReceipts[0].error);
    assertHint(result.requests[1].messages.filter(m => m.role === 'user').at(-1).content);
    assert.deepEqual(result.run.planningReceipts.map(r => r.status), ['invalid', 'accepted']);
    assert.deepEqual(result.run.limits, { ...limits, maxRetries: 1 }); assert.equal(result.run.planningCalls, 2);
    assert.equal(result.run.applied, true); assert.deepEqual(result.boardKinds, ['image', 'enhanceLocal', 'vectorize']);
    assert(result.run.tasks.every(t => t.attempts.length === 0), '仅规划落图，不执行处理');
  });
  await check('追加入口读取旧pending factor5的849源尺寸，合法辅助记录无需另建放大任务', async () => {
    const result = await scenario({ responses: [factor], operation: 'append-factor' });
    assert.equal(result.error, undefined); assert.equal(result.requests.length, 1);
    assert.equal(result.append?.error, undefined);
    assert.equal(result.append.revisionAfter, result.append.revisionBefore + 1);
    assert.deepEqual(result.append.afterTaskIds, ['up', 'vec', note.id]);
    assert.equal(result.run.tasks.filter(t => t.kind === 'enhanceLocal').length, 1);
    assert.equal(result.run.tasks.find(t => t.id === 'up').data.factor, 5);
    assert.deepEqual(result.run.limits, limits);
    assert(result.run.tasks.every(t => t.attempts.length === 0), '追加不运行已有或新增任务');
  });
  await check('历史crop加合法记录仍缺放大任务，追加入口拒绝且原计划和画布不变', async () => {
    const result = await scenario({ responses: [], operation: 'append-crop' });
    assert.equal(result.requests.length, 0, '追加校验不调用模型');
    assertHint(result.append.error);
    assert.equal(result.append.unchanged, true); assert.equal(result.append.nodesUnchanged, true);
    assert.equal(result.append.revisionAfter, result.append.revisionBefore);
    assert(!result.run.tasks.some(t => t.id === note.id));
  });
} finally { await browser?.close(); await server.close(); }
const report = { passed: tests.filter(t => t.passed).length, failed: tests.filter(t => !t.passed).length, tests, snapshots, host: 'scripts/qa/agent-runtime.html', productionEntries: ['proposeAgentGoal', 'appendAgentGoalTasks'], externalRequests, pageErrors, realModelCalls: 0, derivedExecutions: 0 };
await writeFile(join(evidence, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
assert.deepEqual(externalRequests, [], '禁止真实网络和生成请求'); assert.deepEqual(pageErrors, []);
console.log((report.failed ? 'FAIL' : 'PASS') + ' ' + report.passed + '/' + tests.length + ' planreq production-entry checks; real model/GPU calls=0');
if (report.failed) process.exitCode = 1;
