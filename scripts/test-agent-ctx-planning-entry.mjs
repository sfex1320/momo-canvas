// 复用已有浏览器 Agent 宿主，走完整生产 proposeAgentGoal；只在 HTTP 边界提供离线模型响应。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const label = process.argv.find(arg => arg.startsWith('--label='))?.slice(8) ?? 'after';
assert(/^[a-z0-9_-]+$/.test(label));
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-ctx/planning-entry');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-ctx/planning-entry/evidence', label);
for (const value of [cache, evidence, ...['TEMP', 'TMP', 'TMPDIR'].map(key => process.env[key])]) {
  assert(value && /^G:[\\/]/i.test(value), '测试缓存、证据和临时目录必须显式放在 G 盘');
  const sub = relative(root, resolve(value));
  assert(!sub.startsWith('..') && !isAbsolute(sub), '测试产物必须留在当前工作区');
}
const port = Number(process.env.MOMO_QA_PORT ?? 2260), origin = `http://127.0.0.1:${port}`;
assert(Number.isInteger(port) && port >= 1 && port <= 65535, 'QA 端口必须是 1–65535 的整数');
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const server = await createServer({
  configFile: false, root, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' },
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  logLevel: 'error',
});
const goal = '请把这张线稿用免费本地放大到4K，再转成智能矢量，整理成三个分区。';
const plan = data => ({ summary: '本地放大及智能矢量计划', assumptions: [], questions: [], tasks: [
  { id: 'up', kind: 'enhanceLocal', goal: '免费本地放大到4K', data: { engine: 'local', ...data }, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] },
  { id: 'vec', kind: 'vectorize', goal: '转成智能矢量', data: { preset: 'line-art' }, dependsOn: ['up'], inputs: [], agent: 'production', skills: [] },
] });
const tests = [], externalRequests = [], pageErrors = [];
let browser;
async function fixture({ responses = [plan({ target: '4k' })], maxCalls = 1, maxRetries = 0, admission = false, mutation } = {}) {
  const page = await browser.newPage(), requests = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin && url.pathname === '/__qa__/v1/chat/completions' && request.method() === 'POST') {
      const body = request.postDataJSON(); requests.push(body);
      if (mutation === 'response') await page.evaluate(() => window.__ctxfix.changeModel());
      const text = JSON.stringify(responses[Math.min(requests.length - 1, responses.length - 1)]);
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n` });
    }
    if (url.origin === origin && ['GET', 'HEAD'].includes(request.method()) && !url.pathname.startsWith('/__qa__/')) return route.continue();
    if (/^(data:|blob:)/.test(request.url())) return route.continue();
    externalRequests.push({ method: request.method(), url: request.url() }); return route.abort();
  });
  try {
    await page.goto(origin + '/scripts/qa/agent-runtime.html', { timeout: 120000 });
    await page.waitForFunction(() => window.agentRuntimeQA);
    const result = await page.evaluate(async ({ goal, maxCalls, maxRetries, admission, mutation }) => {
      const q = window.agentRuntimeQA, models = await import('/src/core/agentRuntime/models.ts');
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 849;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 849, 849); ctx.strokeRect(100, 100, 649, 649);
      const source = { id: 'source', type: 'image', position: { x: 0, y: 0 }, selected: true, data: { src: canvas.toDataURL('image/png') } };
      const board = q.useBoard.getState(), boardId = board.activeId;
      q.useBoard.setState({ nodes: [source], edges: [], boards: { [boardId]: { ...board.boards[boardId], nodes: [source], edges: [] } } });
      await q.store.changeAgentRuns(() => []);
      const changeModel = () => {
        const config = structuredClone(q.useSettings.getState().settings.models);
        config.providers[0].baseUrl += '/changed';
        q.useSettings.getState().importSettings({ models: config });
      };
      window.__ctxfix = { changeModel };
      let id, error;
      try {
        id = await q.runtime.proposeAgentGoal(goal, 'confirm', { maxCalls, maxCost: 1, maxRetries, maxParallel: 1, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: true }, undefined, {
          expectedBoardId: boardId, ...(admission ? { modelAdmissionIntervalMs: 1 } : {}),
          onCreated: value => { id = value; if (mutation === 'dimensions') changeModel(); },
        });
      } catch (caught) { error = String(caught); }
      const run = q.store.getAgentRun(id);
      return { error, run, sourceDataKeys: Object.keys(source.data), liveModelsSignature: models.agentModelsSignature(), boardKinds: q.useBoard.getState().nodes.map(n => n.type) };
    }, { goal, maxCalls, maxRetries, admission, mutation });
    result.requests = requests;
    return result;
  } finally { await page.close(); }
}
const sentUser = (result, index = 0) => JSON.parse(result.requests[index].messages.find(message => message.role === 'user').content);
const snapshots = [];
async function check(name, action) {
  try { await action(); tests.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error); }
}
function record(name, result) {
  snapshots.push({ name, error: result.error, calls: result.requests.length, status: result.run.status, applied: result.run.applied,
    modelAdmission: result.run.modelAdmission ?? null, signaturesEqual: result.run.modelsSignature === result.liveModelsSignature,
    receipts: result.run.planningReceipts?.map(receipt => ({ status: receipt.status, error: receipt.error })),
    sourceImageSizes: result.requests.map((_request, index) => sentUser(result, index).sourceImageSizes),
    correction: result.requests[1]?.messages.filter(message => message.role === 'user').at(-1).content,
  });
}
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  await check('无准入也调用一次规划模型，真实849 PNG尺寸进入user，1.02倍被4K门拒绝', async () => {
    const r = await fixture({ responses: [plan({ factor: 1.02 })] }); record('ordinary-factor', r);
    assert.equal(r.requests.length, 1, r.error); assert.deepEqual(r.sourceDataKeys, ['src']);
    assert.equal(r.run.modelAdmission, undefined); assert.equal(r.run.modelsSignature, r.liveModelsSignature);
    assert.deepEqual(sentUser(r).sourceImageSizes, { source: { w: 849, h: 849 } });
    assert.doesNotMatch(r.error ?? '', /规划期间模型配置变化/); assert.match(r.error, /4K.*target:"4k"/);
    assert.equal(r.run.status, 'failed'); assert.equal(r.run.planningReceipts[0].status, 'invalid');
    assert.match(r.run.planningReceipts[0].error, /866像素.*3840像素/); assert.equal(r.run.applied, false);
  });
  await check('无准入的target:4k一次通过生产校验并落图，不执行本地处理', async () => {
    const r = await fixture(); record('ordinary-target', r);
    assert.equal(r.requests.length, 1, r.error); assert.equal(r.error, undefined);
    assert.deepEqual(sentUser(r).sourceImageSizes, { source: { w: 849, h: 849 } });
    assert.equal(r.run.planningReceipts[0].status, 'accepted'); assert.equal(r.run.applied, true);
    assert.equal(r.run.tasks.find(task => task.id === 'up').data.target, '4k');
    assert.deepEqual(r.boardKinds, ['image', 'enhanceLocal', 'vectorize']);
    assert(r.run.tasks.every(task => task.attempts.length === 0));
  });
  await check('原有限校正将target:4k提示发给同一模型，改正计划才接受', async () => {
    const r = await fixture({ responses: [plan({ factor: 1.02 }), plan({ target: '4k' })], maxCalls: 2, maxRetries: 1 }); record('ordinary-correction', r);
    assert.equal(r.error, undefined); assert.equal(r.requests.length, 2);
    assert.match(r.requests[1].messages.filter(message => message.role === 'user').at(-1).content, /target:"4k"/);
    assert.deepEqual(r.run.planningReceipts.map(receipt => receipt.status), ['invalid', 'accepted']);
    assert.equal(r.run.limits.maxRetries, 1, '自动校正用例须明确允许一次重试');
    assert.equal(r.run.tasks.find(task => task.id === 'up').data.target, '4k');
  });
  await check('配置准入的同一849 PNG和target:4k仍一次通过', async () => {
    const r = await fixture({ admission: true }); record('admission-target', r);
    assert.equal(r.error, undefined); assert.equal(r.requests.length, 1); assert.equal(r.run.modelAdmission.intervalMs, 1);
    assert.deepEqual(sentUser(r).sourceImageSizes, { source: { w: 849, h: 849 } });
    assert.equal(r.run.planningReceipts[0].status, 'accepted'); assert.equal(r.run.applied, true);
  });
  for (const mutation of ['dimensions', 'response']) await check(`准入路径${mutation === 'dimensions' ? '尺寸读取前' : '模型返回前'}改模型卡仍拒绝`, async () => {
    const r = await fixture({ admission: true, mutation }); record('admission-change-' + mutation, r);
    assert.match(r.error, /规划期间模型配置变化/); assert.notEqual(r.run.modelsSignature, r.liveModelsSignature);
    assert.equal(r.requests.length, mutation === 'dimensions' ? 0 : 1); assert.equal(r.run.applied, false);
    assert(!r.run.planningReceipts?.some(receipt => receipt.status === 'accepted'));
  });
} finally { await browser?.close(); await server.close(); }
assert.deepEqual(externalRequests, [], '测试不得连接真实模型或外部网络'); assert.deepEqual(pageErrors, []);
const report = { label, passed: tests.filter(test => test.passed).length, failed: tests.filter(test => !test.passed).length, tests, snapshots,
  host: 'scripts/qa/agent-runtime.html + agent-runtime.tsx', productionEntry: 'proposeAgentGoal（完整模块，未提取或替换守卫）',
  runtimeSHA256: createHash('sha256').update(await readFile('src/core/agentRuntime/runtime.ts')).digest('hex'), externalRequests, pageErrors, realModelCalls: 0 };
await writeFile(join(evidence, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`${report.failed ? 'FAIL' : 'PASS'} ${report.passed}/${tests.length} production planning-entry checks; real model/network calls=0`);
if (report.failed) process.exitCode = 1;
