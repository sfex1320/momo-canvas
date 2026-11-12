// P19：只读失败反馈使用真实总控和记录迁移；模型与任务执行均为离线端口。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-goalrun/read-tools');
await fs.mkdir(dir, { recursive: true });
let network = 0;
globalThis.fetch = () => { network++; throw Error('离线测试禁止网络'); };
const built = await build({ logLimit: 0, loader: { '.md': 'text' }, stdin: { resolveDir: process.cwd(), contents: "export * from './src/core/agentRuntime/goalSupervisor';export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/goalReadOutput';export {registerCapability,unregisterCapability} from './src/core/capability';" }, bundle: true, platform: 'node', format: 'cjs', write: false });
const file = path.join(dir, 'production.cjs');
await fs.writeFile(file, built.outputFiles[0].contents);
const api = require(file);
const rows = [];
async function test(name, work) { try { await work(); rows.push({ name, status: 'PASS' }); } catch (error) { rows.push({ name, status: 'FAIL', error: error.stack }); } }
const goal = '把线稿免费本地放大到4K，并整理画布';
function state() {
  const g = api.createAgentGoalState(goal, 'offline::chat', 'offline-models', 1);
  g.manifestFrozen = true;
  return { schemaVersion: 1, id: 'goalrun', boardId: 'board', conversationId: 'conversation', goal, mode: 'autonomous', status: 'paused', revision: 1, createdAt: 1, updatedAt: 1, summary: '放大结果需要检查', assumptions: [], questions: [], events: [], applied: true, elapsedMs: 1, planningCalls: 0,
    limits: { maxCalls: 12, maxCost: 0, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: false }, goalSupervisor: g,
    tasks: [{ id: 'upscale_4k', goal: '免费本地放大到4K', kind: 'enhanceLocal', data: { engine: 'local', target: '4k' }, nodeId: 'upscale-node', status: 'needs_review', dependsOn: [], inputs: [], agent: 'creative', skills: [], outputFingerprint: 'image-output', outputAssetIds: [], quality: [], attempts: [{ id: 'image-attempt', status: 'done', outputFingerprint: 'image-output' }] }] };
}
const wait = { action: 'wait', summary: '根据读取反馈改用已有检查信息', question: { id: 'inspect', text: '请查看放大结果的检查说明', options: ['继续检查', '稍后处理'], requirementChange: false } };
const read = (tool = 'goal.read_output', args = { taskId: 'upscale_4k', attemptId: 'image-attempt', offset: 0, length: 8000 }) => ({ action: 'tool', summary: '读取实际产物', tool, args });
function harness(decisions, executeTool, run = state()) {
  const requests = [], transitions = [];
  return { requests, transitions, get: () => run, ports: { get: () => run, change: async fn => { const next = fn(structuredClone(run)); api.assertAgentGoalTransition(run.goalSupervisor, next.goalSupervisor); api.validateAgentGoalRun(next); transitions.push(structuredClone(next)); run = next; },
    model: () => ({ key: 'offline::chat', signature: 'offline-models', estimatedCost: 0 }), callModel: async request => { requests.push(structuredClone(request)); const action = decisions[requests.length - 1]; assert(action, '不应额外调用模型'); return JSON.stringify(action); },
    appendTasks: async () => { throw Error('不应追加任务'); }, reworkTask: async () => { throw Error('此测试不应返工'); }, executeBatch: async () => { throw Error('此测试不应执行批次'); }, toolCatalog: () => [], executeTool } };
}
const run = h => api.runAgentGoalSupervisor(h.ports, new AbortController().signal);
const register = (id, risk, category = 'read') => api.registerCapability({ id, risk, source: 'builtin', meta: { category }, title: id, description: id, inputSchema: { type: 'object', properties: {} }, validate: () => { throw Error('不得执行注册桩'); }, confirm: () => { throw Error('不得执行注册桩'); }, run: () => { throw Error('不得执行注册桩'); } });

for (const [kind, label] of [['enhanceLocal', '图片'], ['vectorize', '矢量'], ['videoGen', '视频'], ['audioGen', '音频']]) await test(`${kind}无正文返回明确说明，不能把文件路径当正文`, () => {
  const r = state(); r.tasks[0].kind = kind;
  const outcome = api.readAgentGoalTaskOutput(r, read().args, () => { throw Error('媒体不能读取画布result作为正文'); }, text => text);
  assert.equal(outcome.kind, 'blocked'); assert.match(outcome.reason, new RegExp(`该任务产物是${label}，没有正文`)); assert.match(outcome.reason, /尺寸、文件和检查结果.*返工/);
});
await test('正文读取仍核对当前attempt、画布原文和偏移，合法读取保留complete协议', () => {
  const r = state(), t = r.tasks[0]; t.kind = 'llmText'; t.attempts[0].textOutput = '实际正文共六字';
  const args = { taskId: t.id, attemptId: 'image-attempt', offset: 0, length: 2 };
  const readText = () => t.attempts[0].textOutput;
  const result = api.readAgentGoalTaskOutput(r, args, readText, text => text);
  assert.equal(result.kind, 'done'); assert.equal(result.data.content, '实际'); assert.equal(result.data.complete, false); assert.equal(result.data.nextOffset, 2);
  for (const patch of [{ attemptId: 'old-attempt' }, { offset: 999 }, { length: 8001 }, { complete: false }]) assert.equal(api.readAgentGoalTaskOutput(r, { ...args, ...patch }, readText, text => text).kind, 'error');
  assert.equal(api.readAgentGoalTaskOutput(r, args, () => '用户改稿', text => text).kind, 'error');
});
for (const outcome of [{ kind: 'blocked', reason: '该任务产物是图片，没有正文；请查看证据中的尺寸、文件和检查结果，或返工该任务' }, { kind: 'error', phase: 'validate', error: '读取的对象不存在' }]) await test(`goal.read_output ${outcome.kind}下一轮收到反馈，读取状态明确且目标继续`, async () => {
  const h = harness([read(), wait], async () => outcome); await run(h);
  assert.equal(h.requests.length, 2); assert.equal(h.get().goalSupervisor.phase, 'waiting_user'); assert(!h.get().events.some(e => /批次执行或增量落图停止/.test(e.message)));
  const receipt = h.get().goalSupervisor.toolReceipts[0]; assert.equal(receipt.status, 'blocked'); assert.deepEqual(receipt.result, outcome);
  const feedback = JSON.parse(h.requests[1].user).decisionFeedback; assert.equal(feedback.source, 'persisted-tool-failure'); assert.equal(feedback.failedReadTool.toolReceiptId, receipt.id); assert.match(feedback.failedReadTool.error, /没有正文|不存在/);
  assert.deepEqual(h.get().goalSupervisor.receipts.map(r => r.status), ['accepted', 'accepted']);
  const adopted = h.transitions.find(s => s.goalSupervisor.receipts[0]?.status === 'accepted').goalSupervisor.receipts[0]; assert.deepEqual(h.get().goalSupervisor.receipts[0], adopted, '不得改写已采用的决定终态');
  assert(h.transitions.some(s => /读取未成功/.test(s.summary)), '已有界面应显示读取失败后正在调整');
});
await test('其它只读能力失败也反馈，按risk判定，不能借category放行写入', async () => {
  register('offline.read', 'read'); register('offline.write', 'write', 'read');
  try {
    const h = harness([read('offline.read', {}), wait], async () => ({ kind: 'error', phase: 'validate', error: '参数无效' })); await run(h); assert.equal(h.get().goalSupervisor.phase, 'waiting_user'); assert.equal(JSON.parse(h.requests[1].user).decisionFeedback.failedReadTool.tool, 'offline.read');
    const w = harness([read('offline.write', {}), wait], async () => { throw Error('写入结果未知'); }); await run(w); assert.equal(w.requests.length, 1); assert.equal(w.get().goalSupervisor.phase, 'stopped'); assert.equal(w.get().goalSupervisor.toolReceipts[0].status, 'unknown');
  } finally { api.unregisterCapability('offline.read'); api.unregisterCapability('offline.write'); }
});
await test('无效reader参数仍走原一次格式纠正，不派发工具', async () => {
  let calls = 0; const h = harness([read('goal.read_output', { ...read().args, complete: true }), wait], async () => { calls++; throw Error('不应派发'); }); await run(h);
  assert.equal(calls, 0); assert.equal(h.get().goalSupervisor.phase, 'waiting_user'); assert.equal(h.get().goalSupervisor.receipts[0].status, 'invalid'); assert.match(JSON.parse(h.requests[1].user).decisionFeedback.lastRejected.error, /正文读取参数无效/);
});
await test('重复失败读取不自动重发，预算和取消继续停止', async () => {
  let calls = 0; const h = harness([read(), read(), wait], async () => { calls++; return { kind: 'blocked', reason: '无正文' }; }); await run(h); assert.equal(calls, 1); assert.equal(h.get().goalSupervisor.phase, 'stopped');
  const r = state(); r.limits.maxCalls = 2; const b = harness([read(), wait], async () => ({ kind: 'blocked', reason: '无正文' }), r); await run(b); assert.equal(b.requests.length, 1); assert.equal(b.get().goalSupervisor.pauseReason, 'budget');
  const controller = new AbortController(), c = harness([read(), wait], async () => { controller.abort(); throw Error('已取消读取'); }); await api.runAgentGoalSupervisor(c.ports, controller.signal); assert.equal(c.requests.length, 1); assert.equal(c.get().goalSupervisor.phase, 'stopped'); assert.equal(c.get().goalSupervisor.toolReceipts[0].status, 'blocked');
});
assert.equal(network, 0);
const summary = { passed: rows.filter(r => r.status === 'PASS').length, failed: rows.filter(r => r.status === 'FAIL').length, network, rows };
await fs.writeFile(path.join(dir, 'test-results.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary)); if (summary.failed) process.exitCode = 1;
