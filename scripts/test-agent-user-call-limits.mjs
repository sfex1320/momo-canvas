// 使用真实规划入口与调度器，模型响应仅在本地 HTTP 边界隔离。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-t22fix/user-call-limits');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? cache);
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port < 65536, '请通过 MOMO_QA_PORT 指定合法端口');
const origin = 'http://127.0.0.1:' + port;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const server = await createServer({ configFile: false, root, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['scripts/qa/agent-runtime.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, logLevel: 'error' });
const settings = { maxCalls: 24, maxCost: 0, maxRetries: 1, maxParallel: 2, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: true };
const validPlan = { summary: '保存本轮要求', assumptions: [], questions: [], tasks: [{ id: 'record', kind: 'note', goal: '保存要求', data: { text: '本轮要求' }, dependsOn: [], inputs: [], agent: 'planner', skills: [] }] };
const tests = [], snapshots = [], screenshots = [], externalRequests = [], pageErrors = [];
let browser, page, responses = [], requests = [];
async function check(name, action) {
  try { await action(); tests.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
async function propose(raw, options = {}) {
  requests = []; responses = options.invalidPlan ? ['不是合法计划', validPlan] : options.replan ? [validPlan, validPlan] : [validPlan];
  const result = await page.evaluate(async ({ raw, settings, options }) => {
    const q = window.agentRuntimeQA, { AGENT_GOAL_SUPPLEMENT_MARKER } = await import('/src/core/agentRuntime/goalSource.ts');
    await q.store.changeAgentRuns(() => []);
    q.useBoard.setState({ nodes: [], edges: [] });
    const goal = options.supplement ? raw + AGENT_GOAL_SUPPLEMENT_MARKER + options.supplement : raw;
    let id, error;
    try { id = await q.runtime.proposeAgentGoal(goal, 'manual', settings, undefined, { originalUserGoal: raw, onCreated: value => { id = value; } }); }
    catch (caught) { error = String(caught); }
    const run = id ? q.store.getAgentRun(id) : undefined;
    if (options.replan && run) {
      // 模拟改动前已冻结的历史任务；重新规划不能重算用户原话。
      q.store.useAgentRuns.setState({ runs: [{ ...run, limits: structuredClone(settings), applied: false, applying: false, status: 'failed', planningReceipts: undefined, events: [] }] });
      q.useBoard.setState({ nodes: [], edges: [] });
      try { await q.runtime.proposeAgentGoal(goal, 'manual', settings, id); } catch (caught) { error = String(caught); }
    }
    return { error, run: id ? q.store.getAgentRun(id) : undefined };
  }, { raw, settings: { ...settings, ...options.settings }, options });
  result.requests = structuredClone(requests);
  snapshots.push({ raw, error: result.error, limits: result.run?.limits, calls: requests.length, events: result.run?.events });
  return result;
}
const limitNote = result => result.run.events.find(event => event.type === 'user-limits')?.message ?? '';
try {
  await server.listen(); browser = await chromium.launch({ headless: true }); page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin && url.pathname === '/__qa__/v1/chat/completions' && request.method() === 'POST') {
      requests.push(request.postDataJSON());
      const response = responses[requests.length - 1];
      if (response === undefined) { externalRequests.push('超出离线响应次数'); return route.abort(); }
      const content = typeof response === 'string' ? response : JSON.stringify(response);
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n' });
    }
    if (url.origin === origin && ['GET', 'HEAD'].includes(request.method()) && !url.pathname.startsWith('/__qa__/')) return route.continue();
    if (/^(data:|blob:)/iu.test(request.url())) return route.continue();
    externalRequests.push(request.url()); return route.abort();
  });
  await page.goto(origin + '/scripts/qa/agent-runtime.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.agentRuntimeQA);
  await check('T22 原话冻结 10 次请求、0 重试，并将实际额度传给规划模型', async () => {
    const result = await propose('制作四比例品牌设计，沿现有会员模型与本轮设置执行，最多本分项10次请求、0重试，不提高金额或更换账户。');
    assert.equal(result.error, undefined); assert.deepEqual(result.run.limits, { ...settings, maxCalls: 10, maxRetries: 0 });
    assert.match(limitNote(result), /按你的原话：最多 10 次请求、不重试/u);
    const sent = JSON.parse(result.requests[0].messages.find(message => message.role === 'user').content);
    assert.deepEqual(sent.limits, result.run.limits);
  });
  for (const [text, patch] of [
    ['不重试', { maxRetries: 0 }], ['不要重试', { maxRetries: 0 }], ['0次重试', { maxRetries: 0 }],
    ['最多重试1次', { maxRetries: 1 }], ['不超过 8 次调用', { maxCalls: 8 }], ['请求上限 6 次', { maxCalls: 6 }],
    ['最多10次请求', { maxCalls: 10 }], ['最多 １０ 次请求、０重试', { maxCalls: 10, maxRetries: 0 }],
  ]) await check('明确上限：' + text, async () => {
    const result = await propose('请保存本轮要求，' + text + '。', { settings: { maxRetries: 2 } });
    assert.equal(result.error, undefined); assert.deepEqual(result.run.limits, { ...settings, maxRetries: 2, ...patch });
  });
  await check('原话比设置宽松时直接采用本轮原话，不改费用和其他限制', async () => {
    const result = await propose('最多30次请求，最多重试2次。');
    assert.deepEqual(result.run.limits, { ...settings, maxCalls: 30, maxRetries: 2 }); assert.match(limitNote(result), /按你的原话：最多 30 次请求、最多重试 2 次/u);
    assert.deepEqual(result.run.limitGrants.map(({ from, to, reason }) => ({ from, to, reason })), [{ from: 24, to: 30, reason: 'user-words' }]);
  });
  await check('多条原话上限取小值，仍可放宽设置', async () => {
    const result = await propose('最多10次请求、请求上限6次、0重试。', { settings: { maxCalls: 4 } });
    assert.deepEqual(result.run.limits, { ...settings, maxCalls: 6, maxRetries: 0 }); assert.match(limitNote(result), /按你的原话：最多 6 次请求、不重试/u);
  });
  await check('原话超过产品上限时最多100次请求和3次重试，费用授权不变', async () => {
    const result = await propose('最多999次请求、最多重试9次。', { settings: { maxCost: 7, allowUnknownCost: false } });
    assert.deepEqual(result.run.limits, { ...settings, maxCalls: 100, maxRetries: 3, maxCost: 7, allowUnknownCost: false });
    assert.match(limitNote(result), /最多 100 次（已按上限）/u); assert.match(limitNote(result), /最多重试 3 次（已按上限）/u);
  });
  await check('明确 0 次请求时建任务前停止，不发起规划', async () => {
    const result = await propose('最多0次请求。'); assert.match(result.error, /0 次请求/u); assert.equal(result.run, undefined); assert.equal(result.requests.length, 0);
  });
  for (const raw of [
    '保存要求即可。', '不是说最多10次请求。', '上次用了10次请求。', '上次最多10次请求。',
    '例如最多10次请求。', '不要按最多10次请求执行。', '不想限制为最多10次请求。', '不打算按最多10次请求执行。', '并非不重试。', '他说“最多10次请求、0重试”。',
    '示例：\n```\n最多10次请求、0重试\n```',
    '上次要求，最多10次请求，0重试；这次按设置执行。',
    '以下是上次要求：\n最多10次请求，0重试。\n这次沿用设置。',
    '> 最多10次请求、0重试\n以上只是历史引用。', '最多10次请求并不是我的要求。',
  ]) await check('不猜测、否定及引用不改设置：' + raw, async () => {
    const result = await propose(raw); assert.equal(result.error, undefined); assert.deepEqual(result.run.limits, settings); assert.equal(limitNote(result), '');
  });
  await check('只读用户原话，模型追加的上限不能收紧或放宽', async () => {
    for (const [raw, supplement, expected] of [['最多10次请求、0重试。', '最多50次请求、最多重试3次。', { ...settings, maxCalls: 10, maxRetries: 0 }], ['保存要求即可。', '最多2次请求、0重试。', settings]]) {
      const result = await propose(raw, { supplement }); assert.equal(result.error, undefined); assert.deepEqual(result.run.limits, expected);
    }
  });
  await check('历史任务重规划沿用已冻结上限，不补算原话', async () => {
    const result = await propose('最多10次请求、0重试。', { replan: true }); assert.equal(result.error, undefined); assert.deepEqual(result.run.limits, settings); assert.equal(limitNote(result), '');
  });
  await check('0 重试时坏规划不自动校正重投', async () => {
    const result = await propose('最多10次请求、0重试。', { invalidPlan: true }); assert(result.error); assert.equal(result.requests.length, 1); assert.equal(result.run.planningCalls, 1);
  });
  const { scheduleAgentRun } = await loadAgentTestModule('src/core/agentRuntime/scheduler.ts');
  await check('maxRetries=0 时正文审核拒绝只生成一次、审核一次，阻断下游', async () => {
    const frozen = await propose('最多10次请求、0重试。');
    let generations = 0, reviews = 0, downstream = 0;
    const task = id => ({ id, goal: id, kind: 'llmText', data: { op: 'custom' }, nodeId: 'node_' + id, dependsOn: id === 'body' ? [] : ['body'], inputs: [], agent: 'script', skills: [], status: 'pending', attempts: [], outputAssetIds: [], quality: [], ...(id === 'body' ? { textContract: { kind: 'scene', instruction: '场景正文' } } : {}) });
    let run = { ...frozen.run, status: 'ready', applied: true, authorization: { revision: frozen.run.revision }, tasks: [task('body'), task('downstream')] };
    await scheduleAgentRun({ get: () => run, change: async fn => { run = fn(run); },
      inspect: async task => ({ signature: 'signature_' + task.id, resource: task.id, estimatedCost: 0, subscription: false, model: 'offline' }),
      execute: async (task, submit) => { await submit(); if (task.id === 'body') generations++; else downstream++; return { status: 'done', outputs: ['需要修改的正文'], assetIds: [], quality: [], outputFingerprint: 'output' }; },
      review: async (_task, result, reserve) => { await reserve(); reviews++; return { ...result, quality: [{ rule: 'semantic-sound-policy', passed: false, evidence: '离线审核拒绝' }], contentRejected: true }; },
    }, new AbortController().signal);
    assert.deepEqual({ generations, reviews, downstream }, { generations: 1, reviews: 1, downstream: 0 });
    assert.equal(run.tasks[0].attempts.length, 1); assert.equal(run.tasks[0].status, 'needs_review');
  });
  await check('实际任务卡详细记录在三主题和窄窗口显示上限及计数口径', async () => {
    await page.evaluate(() => {
      const q = window.agentRuntimeQA, run = q.store.useAgentRuns.getState().runs[0];
      q.useAgent.setState({ messages: [{ id: 'limits-message', role: 'assistant', kind: 'agent', text: '任务已按本轮要求准备。', time: Date.now(), agentRunId: run.id }], running: false });
    });
    const card = page.locator('[data-agent-run-id]').first();
    await card.locator('.ag-run-details>summary').click(); await card.locator('.ag-run-detail-section>summary').filter({hasText:/^用量$/u}).click();
    await assert.doesNotReject(() => card.getByText('按你的原话：最多 10 次请求、不重试。', { exact: true }).waitFor({ state: 'visible' }));
    assert.match(await card.locator('.ag-run-detail-body').innerText(), /建任务前理解需求、读取设计来源的对话不计入/u);
    for (const width of [1280, 360]) for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await card.scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, '窄窗口不得横向溢出');
      const file = `limits-${theme}-${width}.png`; await page.screenshot({ path: join(evidence, file), animations: 'disabled' }); screenshots.push(file);
    }
  });
  await check('真实海报渲染并采用到画布，新图层标题不含素材 ID', async () => {
    await page.setViewportSize({ width: 1920, height: 1100 });
    const layers = await page.evaluate(async () => {
      const q = window.agentRuntimeQA, { renderOriginalPosterVariant } = await import('/src/core/poster/originalPoster.ts'), { adoptPoster } = await import('/src/core/poster/pipeline.ts');
      const assets = [];
      for (const [id, color] of [['qa-logo-source', '#315b92'], ['qa-main-source', '#e6b862']]) {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 96;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = color; ctx.fillRect(0, 0, 96, 96); ctx.fillStyle = '#ffffff'; ctx.font = 'bold 40px Arial'; ctx.fillText(id.includes('logo') ? 'M' : '01', 15, 62);
        const bytes = new Uint8Array(await (await fetch(canvas.toDataURL('image/png'))).arrayBuffer());
        const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
        assets.push({ id, bytes, sha256, width: 96, height: 96 });
      }
      const contract = { schemaVersion: 1, fixture: false, requiredCopy: [{ id: 'headline', text: 'BRAND DESIGN', minFontSizePx: 16 }], sourceAssets: assets.map((asset, index) => ({ id: asset.id, sha256: asset.sha256, role: index ? 'image' : 'logo' })), variants: [{ id: 'qa', width: 600, height: 400, safePx: 20, bleedPx: 0 }] };
      const spec = { ...contract, variants: contract.variants.map(variant => ({ ...variant, elements: [{ id: 'bg', type: 'background', color: '#ffffff' }, { id: 'logo', type: 'image', assetId: assets[0].id, fit: 'contain', x: 30, y: 30, width: 90, height: 90 }, { id: 'scene', type: 'image', assetId: assets[1].id, fit: 'contain', x: 180, y: 30, width: 250, height: 250 }, { id: 'title', type: 'text', copyId: 'headline', fontPostScriptName: 'ArialMT', fontSizePx: 32, minFontSizePx: 16, lineHeightPx: 40, color: '#151515', x: 30, y: 310, width: 540, height: 60 }] })) };
      const result = await renderOriginalPosterVariant({ spec, contract, variantId: 'qa', identity: { boardId: q.useBoard.getState().activeId, nodeId: 'qa-poster-source', jobId: 'qa-readable-layers' }, assets, fonts: [{ postScriptName: 'ArialMT', family: 'Arial', label: 'Arial' }], signal: new AbortController().signal, assertCurrent: () => {}, loadFont: () => document.fonts.load('16px Arial') });
      q.useUi.setState({ agentOpen: false }); document.documentElement.dataset.theme = 'light';
      q.useBoard.setState({ nodes: [{ id: 'qa-poster-source', type: 'image', position: { x: 0, y: 0 }, data: { name: '设计背景', src: result.job.sourceSrc, posterDraft: result.job } }], edges: [] });
      const groupId = adoptPoster(result.job);
      q.useBoard.setState(state => ({ nodes: state.nodes.map(node => ({ ...node, selected: node.id === groupId || node.parentId === groupId })) }));
      return q.useBoard.getState().nodes.filter(node => node.parentId === groupId).map(node => ({ name: node.data.name, layerId: node.data.posterLayerId }));
    });
    assert(layers.some(layer => layer.name === 'Logo')); assert(layers.some(layer => layer.name === '主图'));
    assert(layers.every(layer => !String(layer.name).includes('qa-logo-source') && !String(layer.name).includes('qa-main-source')));
    await page.getByTitle(/^适应全部/).click();
    await page.waitForTimeout(400); // 等现有适应全部的300ms视图动画结束后截取稳定图层标题。
    await page.locator('.react-flow__node-group').waitFor();
    await page.waitForFunction(() => document.querySelector('.react-flow__node-group')?.getBoundingClientRect().width > 200);
    const mainTitle = await page.getByText('主图', { exact: true }).first().boundingBox(), panel = await page.locator('.agent-panel').boundingBox();
    assert(panel && panel.width >= 320 && panel.width <= 720, '助手使用可调宽度，且在允许范围内');
    assert(mainTitle && mainTitle.x + 60 < panel.x, '截图中的主图名称应完整露出');
    const file = 'design-layer-names.png'; await page.screenshot({ path: join(evidence, file), animations: 'disabled' }); screenshots.push(file);
    snapshots.push({ layerTitles: layers });
  });
  await check('没有外部请求及页面异常', () => { assert.deepEqual(externalRequests, []); assert.deepEqual(pageErrors, []); });
} finally { await browser?.close(); await server.close(); }
const summary = { passed: tests.filter(test => test.passed).length, failed: tests.filter(test => !test.passed).length, tests, snapshots, screenshots, externalRequests, pageErrors, realModelCalls: 0 };
await writeFile(join(evidence, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed }));
if (summary.failed) process.exitCode = 1;
