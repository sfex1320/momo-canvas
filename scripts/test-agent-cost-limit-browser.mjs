// 真实规划/对话/任务卡的离线闭环；仅本地响应，不调用真实模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk-cost/browser');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? cache);
await mkdir(cache, { recursive: true }); await mkdir(out, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port < 65536, '请通过 MOMO_QA_PORT 指定合法端口');
const origin = 'http://127.0.0.1:' + port;
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const server = await createServer({ configFile: false, root, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' }, optimizeDeps: { entries: ['scripts/qa/agent-runtime.html'] }, logLevel: 'error',
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
const budget = { maxCalls: 30, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 300000, allowUnknownCost: false };
const questionPlan = { summary: '等待预算确认', assumptions: [], questions: [{ id: 'budget', text: '当前费用上限为0元，请调高预算后继续，还是暂不生成？', options: ['继续', '暂不生成'] }], tasks: [] };
const notePlan = { summary: '按新预算继续', assumptions: [], questions: [], tasks: [{ id: 'record', kind: 'note', goal: '保存要求', data: { text: '按用户授权继续准备表情包' }, dependsOn: [], inputs: [], agent: 'planner', skills: [] }] };
const imagePlan = { summary: '生成表情', assumptions: [], questions: [], tasks: [{ id: 'image', kind: 'imageGen', goal: '生成卡通表情', data: { modelId: 'qa::qa-image', prompt: '卡通猫微笑表情', aspect: '1:1', resolution: '1K', count: 1 }, dependsOn: [], inputs: [], agent: 'production', skills: [] }] };
let browser, page, responses = [], requests = [];
const tests = [], screenshots = [], errors = [], external = [], snapshots = [];
async function check(name, fn) { try { await fn(); tests.push({ name, passed: true }); console.log('PASS ' + name); } catch (e) { tests.push({ name, passed: false, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ': ' + e.message); } }
async function prepare(replies) {
  responses = [...replies]; requests = [];
  await page.evaluate(async () => {
    const q = window.agentRuntimeQA;
    await q.store.changeAgentRuns(() => []); q.useBoard.setState({ nodes: [], edges: [] });
    q.useAgent.setState({ messages: [], running: false });
    q.useSettings.getState().importSettings({ ...q.useSettings.getState().settings, pricing: { overrides: { 'qa-image': { perImage: 3 } } } });
  });
}
async function propose(mode = 'confirm') {
  return page.evaluate(async ({ budget, mode }) => {
    const q = window.agentRuntimeQA; let id, error;
    try { id = await q.runtime.proposeAgentGoal('根据照片制作卡通表情包', mode, budget, undefined, { conversationId: q.useAgent.getState().conversationId, onCreated: value => { id = value; } }); } catch (e) { error = String(e); }
    const run = id ? q.store.getAgentRun(id) : undefined;
    if (id) q.useAgent.setState({ messages: [...q.useAgent.getState().messages, { id: 'message-' + id, role: 'assistant', kind: 'agent', text: '任务进度', time: Date.now(), agentRunId: id }] });
    return { id, error, run };
  }, { budget, mode });
}
try {
  await server.listen(); browser = await chromium.launch({ headless: true }); page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin && url.pathname === '/__qa__/v1/chat/completions' && request.method() === 'POST') {
      requests.push(request.postDataJSON()); const reply = responses.shift();
      if (!reply) { external.push('超出离线响应次数'); return route.abort(); }
      if (reply.httpStatus) return route.fulfill({ status: reply.httpStatus, contentType: 'application/json', body: JSON.stringify({ error: { message: 'invalid_json_schema' } }) });
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: JSON.stringify(reply) } }] }) + '\n\ndata: [DONE]\n\n' });
    }
    if (url.origin === origin && ['GET', 'HEAD'].includes(request.method()) && !url.pathname.startsWith('/__qa__/') || /^(data:|blob:)/iu.test(request.url())) return route.continue();
    external.push(request.url()); return route.abort();
  });
  await page.goto(origin + '/scripts/qa/agent-runtime.html', { waitUntil: 'domcontentloaded', timeout: 120000 }); await page.waitForFunction(() => window.agentRuntimeQA);
  for (const mode of ['confirm', 'autonomous']) await check('真实规划按既有单价超费用先询问，零生成：' + mode, async () => {
    await prepare([imagePlan]); const result = await propose(mode);
    assert.equal(result.error, undefined); assert.equal(result.run.callLimitState?.kind, 'cost');
    assert.equal(result.run.callLimitState.estimatedCost, 3); assert.equal(result.run.callLimitState.decision, 'pending');
    assert.equal(result.run.tasks[0].attempts.length, 0); assert.equal(requests.length, 1);
    assert.match(requests[0].messages[0].content, /照常按用户完整需求生成可执行计划/);
    snapshots.push({ mode, limits: result.run.limits, state: result.run.callLimitState });
  });
  await check('费用卡云白/深空蓝/深邃黑及窄窗口无横向溢出', async () => {
    const card = page.locator('[data-agent-run-id]').first();
    await card.getByRole('button', { name: '放宽到 ¥3 并继续' }).waitFor();
    for (const width of [1280, 360]) for (const theme of ['light', 'dark', 'black']) {
      await page.setViewportSize({ width, height: 1000 }); await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await card.scrollIntoViewIfNeeded(); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const file = 'cost-' + theme + '-' + width + '.png'; await page.screenshot({ path: join(out, file), animations: 'disabled' }); screenshots.push(file);
    }
  });
  await check('0元空计划→设置10元→回复继续仅出卡→按当前设置授权后原任务非空', async () => {
    await prepare([questionPlan, notePlan]); const first = await propose(); assert.equal(first.error, undefined);
    const reply = await page.evaluate(async () => {
      const q = window.agentRuntimeQA, run = q.store.useAgentRuns.getState().runs[0], prefs = q.useAgent.getState().autonomousPrefs;
      q.useAgent.getState().setAutonomousPrefs({ ...prefs, limits: { ...prefs.limits, maxCost: 10 } });
      const { answerPendingAgentConversation } = await import('/src/core/agentRuntime/conversation.ts');
      const handled = await answerPendingAgentConversation('已经换好、预算调到10元，继续');
      return { handled, run: q.store.getAgentRun(run.id) };
    });
    assert.equal(reply.handled, true); assert.equal(reply.run.limits.maxCost, 0); assert.equal(reply.run.tasks.length, 0); assert.equal(requests.length, 1);
    const card = page.locator('[data-agent-run-id]').first();
    await card.getByRole('button', { name: '按当前设置的 ¥10 继续' }).click();
    await page.waitForFunction(id => window.agentRuntimeQA.store.getAgentRun(id).tasks.length > 0, first.id);
    const next = await page.evaluate(id => window.agentRuntimeQA.store.getAgentRun(id), first.id);
    assert.equal(next.id, first.id); assert.equal(next.limits.maxCost, 10); assert.equal(next.limitGrants.length, 1); assert.equal(next.limitGrants[0].kind, 'cost'); assert.equal(requests.length, 2);
    assert.deepEqual(next.limits, { ...budget, maxCost: 10 }); snapshots.push({ before: first.run.limits, after: next.limits, grants: next.limitGrants });
  });
  await check('400规划失败可重新规划，不阻塞同画布下一任务的提问按钮', async () => {
    await prepare([{ httpStatus: 400 }, { ...questionPlan, questions: [{ id: 'ask', text: '希望继续还是暂不生成？', options: ['继续', '暂不生成'] }] }]);
    const refused = await propose(); assert.equal(refused.run.status, 'failed'); assert.equal(refused.run.planningReceipts[0].status, 'rejected');
    const second = await propose(); assert.equal(second.error, undefined);
    const firstCard = page.locator('[data-agent-run-id="' + refused.id + '"]');
    await firstCard.getByRole('button', { name: '重新规划' }).waitFor(); assert.equal(await firstCard.getByRole('button', { name: '重新规划' }).isEnabled(), true);
    assert.match(await firstCard.innerText(), /规划请求被拒：/); assert.doesNotMatch(await firstCard.innerText(), /结果.*尚未确认/);
    const questionCard = page.locator('[data-agent-run-id="' + second.id + '"]');
    for (const option of ['继续', '暂不生成']) assert.equal(await questionCard.getByRole('button', { name: option, exact: true }).isEnabled(), true);
    assert.doesNotMatch(await questionCard.innerText(), /结果.*尚未确认/);
    // 真正的未知回执仍锁住选项，不能为修正文案绕过保护。
    await page.evaluate(id => { const q = window.agentRuntimeQA; q.store.useAgentRuns.setState(state => ({ runs: state.runs.map(run => run.id === id ? { ...run, planningReceipts: run.planningReceipts.map(r => ({ ...r, status: 'unknown', error: '无法确认结果' })) } : run) })); }, refused.id);
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === '暂不生成' && b.disabled));
    assert.equal(await questionCard.getByRole('button', { name: '暂不生成', exact: true }).isEnabled(), false);
    assert.match(await questionCard.innerText(), /选项暂不可用/);
  });
  await check('无真实请求与页面异常', () => { assert.deepEqual(errors, []); assert.deepEqual(external, []); });
} finally { await browser?.close(); await server.close(); }
await writeFile(join(out, 'summary.json'), JSON.stringify({ tests, passed: tests.filter(t => t.passed).length, failed: tests.filter(t => !t.passed).length, screenshots, snapshots, errors, external, realModelCalls: 0 }, null, 2));
if (tests.some(t => !t.passed)) process.exitCode = 1;
