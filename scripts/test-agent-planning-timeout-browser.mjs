// 实际规划入口、持久化、任务卡和对话；只隔离对话传输，不调用真实模型。
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const require = createRequire(import.meta.url), root = process.cwd();
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-plantime/browser');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-plantime/evidence', 'browser');
await mkdir(cache, { recursive: true }); await mkdir(out, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT ?? 2460), origin = `http://127.0.0.1:${port}`;
assert(Number.isInteger(port) && port >= 1 && port <= 65535);
const virtual = '\0plantime-offline-model';
const model = `
const state = window.plantimeModel = { calls: [], responses: [], pending: [] };
export async function chatStream(card, messages, opts = {}) {
  if (!opts.system?.startsWith('你是 Momo 原生自主创作规划师')) return { text: JSON.stringify({action:'workflow',operation:'create'}), reasoning:'' };
  const row = {protocol:card.protocol, model:card.id+'::'+card.model, messages:structuredClone(messages), timeout:opts.ollamaHeaderTimeoutMs, schema:opts.jsonSchema, signal:opts.signal};
  state.calls.push(row);
  const reply = state.responses.shift();
  if (reply === 'network') throw TypeError('Failed to fetch');
  const result = plan => ({text:JSON.stringify(plan),reasoning:'',completion:card.protocol==='ollama'?{protocol:'ollama',complete:true,doneReason:'stop'}:undefined});
  if (reply) return result(reply);
  return new Promise((resolve,reject)=>{
    const stop=()=>reject(Error('已取消 Codex 请求；已提交的远程计算可能仍计入额度'));
    opts.signal.addEventListener('abort',stop,{once:true});
    state.pending.push(plan=>{opts.signal.removeEventListener('abort',stop);resolve(result(plan));});
  });
}
export const chatOnce=async()=>{throw Error('不允许额外模型调用')};
export const chatPromptResult=chatOnce;
`;
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: ['scripts/qa/agent-runtime.html'] },
  plugins: [{ name: 'plantime-offline-transport', enforce: 'pre', resolveId(source, importer) {
    if (source.endsWith('/services/llm') && /(?:agentRuntime\/runtime|agentEngine)\.ts$/.test(importer?.replaceAll('\\', '/') ?? '')) return virtual;
  }, load(id) { if (id === virtual) return model; } }],
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } }, logLevel: 'error' });
const goal = '请把这张线稿用免费本地放大到4K，再转成智能矢量，整理成三个分区。';
const limits = { maxCalls: 8, maxCost: 1, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 3600000, allowUnknownCost: true };
const plan = (data = { target: '4k' }, kind = 'enhanceLocal') => ({ summary: '同源本地4K放大与智能矢量', assumptions: [], questions: [], tasks: [
  { id: 'up', kind, goal: '免费本地放大到4K', data: { ...(kind === 'enhanceLocal' ? { engine: 'local' } : {}), ...data }, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] },
  { id: 'vec', kind: 'vectorize', goal: '同源转成智能矢量', data: { preset: 'line-art' }, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] },
] });
let browser; const tests = [], shots = [], errors = [], external = [];
async function check(name, action) { try { await action(); tests.push({ name, exitCode: 0 }); console.log('PASS ' + name); } catch (e) { tests.push({ name, exitCode: 1, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ': ' + e); } }
async function fixture(protocol = 'codex', admission = false, mode = 'confirm', maxRetries = limits.maxRetries) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue(); external.push(url.origin); return route.abort(); });
  await page.goto(origin + '/scripts/qa/agent-runtime.html', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.agentRuntimeQA && window.plantimeModel);
  await page.evaluate(async ({ protocol, goal, limits }) => {
    const q = window.agentRuntimeQA;
    const config = structuredClone(q.useSettings.getState().settings.models); config.providers[0].models.chat.protocol = protocol;
    q.useSettings.getState().importSettings({ models: config });
    q.useAgent.setState({ messages: [], running: false, conversationId: 'plantime-chat', modelId: 'qa::qa-chat' });
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 849; canvas.getContext('2d').strokeRect(100, 100, 649, 649);
    const source = { id: 'source', type: 'image', position: { x: 0, y: 0 }, selected: true, data: { src: canvas.toDataURL('image/png') } };
    const board = q.useBoard.getState(), boardId = board.activeId;
    q.useBoard.setState({ nodes: [source], edges: [], boards: { [boardId]: { ...board.boards[boardId], nodes: [source], edges: [] } } });
    await q.store.changeAgentRuns(() => []);
    window.plantime = { goal, limits, boardId };
  }, { protocol, goal, limits: { ...limits, maxRetries } });
  await page.clock.install({ time: new Date('2026-11-11T12:00:00Z') });
  await page.evaluate(({ admission, mode }) => {
    const q = window.agentRuntimeQA, f = window.plantime;
    const messageId = q.useAgent.getState().beginAssistant(); f.messageId = messageId;
    f.done = q.runtime.proposeAgentGoal(f.goal, mode, f.limits, undefined, { conversationId: 'plantime-chat', sourceMessageId: messageId, expectedBoardId: f.boardId, ...(admission ? { modelAdmissionIntervalMs: 1 } : {}), onCreated: id => { f.id = id; q.useAgent.getState().updateMsg(messageId, { agentRunId: id }); } }).then(id => { f.result = id; }, e => { f.error = String(e); });
  }, { admission, mode });
  await page.waitForFunction(() => window.plantimeModel.calls.length === 1);
  return page;
}
const state = page => page.evaluate(() => { const q = window.agentRuntimeQA, f = window.plantime; return { run: q.store.getAgentRun(f.id), allRuns: q.store.useAgentRuns.getState().runs.length, calls: window.plantimeModel.calls.map(c => ({ protocol: c.protocol, timeout: c.timeout, aborted: c.signal.aborted, payload: JSON.parse(c.messages[0].text) })), error: f.error, result: f.result }; });
async function timeout(page, ms = 361000) { await page.clock.fastForward(ms); await page.waitForFunction(() => !!window.plantime.error); return state(page); }
try {
  await server.listen(); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  await check('远程183秒返回有效计划可采用，不受旧三分钟门截断', async () => {
    const page = await fixture(); await page.clock.fastForward(183000);
    await page.evaluate(plan => window.plantimeModel.pending[0](plan), plan());
    await page.waitForFunction(() => !!window.plantime.result);
    const s = await state(page); assert.equal(s.run.planningReceipts[0].status, 'accepted'); assert.equal(s.run.applied, true); assert.equal(s.run.planningCalls, 1); assert.equal(s.calls[0].aborted, false); await page.close();
  });
  await check('远程超过三分钟保持在途，六分钟超时如实记录并显示重试入口', async () => {
    const page = await fixture();
    await page.clock.fastForward(183000); let s = await state(page);
    assert.equal(s.calls[0].aborted, false); assert.equal(s.run.status, 'planning'); assert.equal(s.calls[0].timeout, 360000);
    await page.clock.fastForward(178000); await page.waitForFunction(() => !!window.plantime.error); s = await state(page);
    assert.equal(s.run.planningCalls, 1); assert.equal(s.run.planningReceipts[0].interruption, 'timeout');
    for (const text of [s.error, s.run.error, s.run.planningReceipts[0].error, s.run.events.at(-1).message]) { assert.match(text, /规划超时.*6 分钟/); assert.doesNotMatch(text, /已取消/); }
    assert.match(s.run.planningReceipts[0].error, /这次请求可能仍计入会员额度/);
    const card = page.locator(`[data-agent-run-id="${s.run.id}"]`); await card.getByRole('button', { name: '重新规划', exact: true }).waitFor();
    assert.equal(await card.getByRole('button', { name: '重新规划', exact: true }).isEnabled(), true);
    assert.doesNotMatch(await card.innerText(), /有一次操作的结果尚未确认|已取消 Codex 请求|会员额度/);
    for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.screenshot({ path: join(out, `timeout-${theme}.png`), animations: 'disabled' }); shots.push(`timeout-${theme}.png`);
    }
    await page.setViewportSize({ width: 1014, height: 551 });
    assert(await card.getByRole('button', { name: '重新规划', exact: true }).isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: join(out, 'timeout-narrow.png'), animations: 'disabled' }); shots.push('timeout-narrow.png');
    await card.locator('.ag-run-details > summary').click(); await card.locator('.ag-run-technical > summary').click(); await card.getByText('这次请求可能仍计入会员额度', { exact: false }).waitFor();
    const oldReceipt = structuredClone(s.run.planningReceipts[0]);
    await page.evaluate(plan => window.plantimeModel.responses.push(plan), plan());
    await card.getByRole('button', { name: '重新规划', exact: true }).click();
    await page.waitForFunction(() => window.agentRuntimeQA.store.getAgentRun(window.plantime.id).applied);
    s = await state(page); assert.equal(s.allRuns, 1); assert.equal(s.run.revision, 2); assert.equal(s.run.planningCalls, 2); assert.deepEqual(s.run.limits, limits);
    assert.deepEqual(s.run.planningReceipts[0], oldReceipt); assert.equal(s.run.planningReceipts[1].retryOf, oldReceipt.id); assert.equal(s.run.planningReceipts[1].status, 'accepted');
    assert(s.run.elapsedMs >= 360000); assert.equal(s.run.tasks.find(t => t.kind === 'enhanceLocal').data.target, '4k');
    assert.equal(await page.evaluate(async () => (await import('/src/core/agentRuntime/goalResume.ts')).agentGoalHasPendingReceipt(window.agentRuntimeQA.store.getAgentRun(window.plantime.id))), false);
    await page.close();
  });
  await check('本地Ollama仍在三分钟停止', async () => { const page = await fixture('ollama'); await page.clock.fastForward(179000); assert.equal((await state(page)).calls[0].aborted, false); const s = await timeout(page, 2000); assert.equal(s.calls[0].timeout, 180000); assert.match(s.run.error, /规划超时.*3 分钟/); await page.close(); });
  await check('自主目标的初次规划中断也可在原任务内重试，不提前执行', async () => {
    const page = await fixture('codex', false, 'autonomous'), before = await timeout(page);
    assert.equal(before.run.goalSupervisor.originalGoal, goal);
    await page.getByRole('button', { name: '重新规划', exact: true }).click();
    await page.waitForFunction(() => window.plantimeModel.calls.length === 2);
    const after = await state(page); assert.equal(after.run.id, before.run.id); assert.equal(after.run.mode, 'autonomous'); assert.equal(after.run.planningCalls, 2); assert.deepEqual(after.run.limits, limits); assert.equal(after.run.tasks.length, 0); assert.equal(after.run.applied, false);
    await page.getByRole('button', { name: '停止任务', exact: true }).click();
    await page.waitForFunction(() => window.agentRuntimeQA.store.getAgentRun(window.plantime.id).status === 'paused'); await page.close();
  });
  await check('重规划继续执行能力展开、放大覆盖和4K要求校验', async () => {
    for (const bad of [plan({ operation: 'crop', aspect: '1:1' }, 'imageEdit'), plan({ factor: 1 })]) {
      const page = await fixture('openai', false, 'confirm', 1); await timeout(page);
      await page.evaluate(({ bad, good }) => window.plantimeModel.responses.push(bad, good), { bad, good: plan() });
      await page.getByRole('button', { name: '重新规划', exact: true }).click();
      await page.waitForFunction(() => window.agentRuntimeQA.store.getAgentRun(window.plantime.id).applied);
      const s = await state(page); assert.equal(s.run.planningCalls, 3); assert.deepEqual(s.run.planningReceipts.map(r => r.status), ['unknown', 'invalid', 'accepted']);
      assert.equal(s.run.limits.maxRetries, 1, '自动校正用例须明确允许一次重试');
      assert.equal(s.run.tasks.find(t => t.kind === 'enhanceLocal').data.target, '4k');
      assert(s.calls[1].payload.sourceImageSizes.source.w === 849); assert(JSON.stringify(s.calls[1].payload.taskSchema).includes('enhanceLocal')); assert(JSON.stringify(s.calls[2].payload).includes('4k'));
      await page.close();
    }
  });
  await check('网络中断可显式重试，沿用共享模型间隔政策与计数', async () => {
    const page = await fixture('codex', true); const s0 = await timeout(page);
    await page.evaluate(() => window.plantimeModel.responses.push('network'));
    await page.getByRole('button', { name: '重新规划', exact: true }).click(); await page.clock.fastForward(100);
    await page.waitForFunction(() => window.agentRuntimeQA.store.getAgentRun(window.plantime.id).planningReceipts.length === 2 && window.agentRuntimeQA.store.getAgentRun(window.plantime.id).status === 'failed');
    let s = await state(page); assert.equal(s.run.planningCalls, 2); assert.equal(s.run.planningReceipts[1].interruption, 'network'); assert.equal(s.run.planningReceipts[1].retryOf, s0.run.planningReceipts[0].id);
    await page.evaluate(plan => window.plantimeModel.responses.push(plan), plan());
    await page.getByRole('button', { name: '重新规划', exact: true }).click(); await page.clock.fastForward(100);
    await page.waitForFunction(() => window.agentRuntimeQA.store.getAgentRun(window.plantime.id).applied);
    s = await state(page); assert.equal(s.run.planningCalls, 3); assert.equal(s.run.modelAdmission.intervalMs, 1); assert.equal(s.allRuns, 1); await page.close();
  });
  await check('主动停止保留原取消文案，不出现重新规划', async () => {
    const page = await fixture(); await page.getByRole('button', { name: '停止任务', exact: true }).click(); await page.waitForFunction(() => !!window.plantime.error);
    const s = await state(page); assert.match(s.error, /已取消 Codex 请求/); assert.equal(s.run.planningReceipts[0].interruption, undefined); assert.equal(await page.getByRole('button', { name: '重新规划', exact: true }).count(), 0); await page.close();
  });
  await check('上下文、模型、调用额度或已有落图变化时不允许重规划', async () => {
    for (const change of ['context', 'model', 'budget', 'applied']) {
      const page = await fixture(); await timeout(page);
      const result = await page.evaluate(async change => {
        const q = window.agentRuntimeQA, id = window.plantime.id;
        if (change === 'context') q.useBoard.getState().updateData('source', { name: 'source', src: 'data:image/png;base64,Y2hhbmdlZA==' });
        if (change === 'model') q.useAgent.setState({ modelId: 'qa::different' });
        if (change === 'budget') await q.store.changeAgentRun(id, r => ({ ...r, planningCalls: 3 }));
        if (change === 'applied') await q.store.changeAgentRun(id, r => ({ ...r, applied: true }));
        try { await q.runtime.retryAgentGoalPlanning(id); return { error: '', calls: window.plantimeModel.calls.length }; } catch (e) { return { error: String(e), calls: window.plantimeModel.calls.length }; }
      }, change); assert(result.error, change); assert.equal(result.calls, 1); await page.close();
    }
  });
  await check('完整主助手对话显示规划超时，主动停止仍保持原文', async () => {
    const engineSource = await readFile('src/core/agentEngine.ts', 'utf8');
    assert.match(engineSource, /agentPlanningConversationMessage\(e, isAbortError\(e\) \? "已停止。可以继续输入新的要求。"/);
    const page = await fixture(); await page.getByRole('button', { name: '停止任务', exact: true }).click(); await page.waitForFunction(() => !!window.plantime.error);
    await page.evaluate(async ({ goal, limits }) => {
      const q = window.agentRuntimeQA; await q.store.changeAgentRuns(() => []); q.useAgent.setState({ messages: [], running: false, draft: goal, mode: 'agent', autonomousPrefs: { mode: 'confirm', limits } });
      window.plantimeConversation = (await import('/src/core/agentEngine.ts')).sendAgentMessage();
    }, { goal, limits });
    await page.waitForFunction(() => window.plantimeModel.calls.length === 2); await page.clock.fastForward(361000);
    await page.waitForFunction(() => window.agentRuntimeQA.useAgent.getState().running === false);
    const text = await page.evaluate(() => window.agentRuntimeQA.useAgent.getState().messages.filter(m => m.role === 'assistant').map(m => m.text).join('\n'));
    assert.match(text, /规划超时.*6 分钟/); assert.doesNotMatch(text, /已取消 Codex 请求|已停止。可以继续输入新的要求/); await page.close();
  });
  assert.deepEqual(external, []); assert.deepEqual(errors, []); assert.equal(tests.filter(t => t.exitCode).length, 0, '有未通过的场景');
} catch (e) { console.error(e); process.exitCode = 1; }
finally { await writeFile(join(out, 'summary.json'), JSON.stringify({ tests, shots, errors, external, exitCode: tests.some(t => t.exitCode) || process.exitCode ? 1 : 0, scope: '完整生产规划入口与React任务卡；仅替换对话传输，虚拟时钟，不访问桌面或付费后端' }, null, 2)); await browser?.close(); await server.close(); }
if (tests.some(t => t.exitCode)) process.exitCode = 1;
