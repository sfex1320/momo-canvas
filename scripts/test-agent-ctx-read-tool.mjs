// 说明读取复用真实总控、严格校验和持久回执；模型仅为离线动作桩。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { resolveDir: process.cwd(), contents: "export * from './src/core/agentRuntime/goalSupervisor';export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/goalPreflight';export * from './src/core/agentRuntime/goalReadCapability';export * from './src/core/agentRuntime/plan';" }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
const results = [], out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-ctx/read-tool');
const check = async (name, fn) => { try { await fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack }); } };
let externalCalls = 0; globalThis.fetch = () => { externalCalls++; throw Error('禁止真实网络请求'); };
const goal = '将原图免费本地放大到4K，保留原图。', schema = api.agentPlanJsonSchema([], ['source']);
const catalog = [{ id: 'goal.read_capability', risk: 'read', costClass: 'none', description: '读取能力完整说明', inputSchema: api.agentGoalReadCapabilityInputSchema }];
const wait = { action: 'wait', summary: '已读取所需说明', question: { id: 'review', text: '请查看当前结果', options: ['已查看'] } };
function initial() {
  const g = api.createAgentGoalState(goal, 'offline::chat', 'models', 1); g.manifestFrozen = true;
  return { schemaVersion: 1, id: 'ctx', boardId: 'board', conversationId: 'conversation', goal, mode: 'autonomous', status: 'paused', revision: 1, createdAt: 1, updatedAt: 1, summary: '', assumptions: [], questions: [], events: [], applied: true, elapsedMs: 1, planningCalls: 0, tasks: [],
    limits: { maxCalls: 8, maxCost: 0, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: false }, goalSupervisor: g };
}
async function run(decisions) {
  let live = initial(); const requests = [], snapshots = []; let reads = 0;
  await api.runAgentGoalSupervisor({ get: () => live, change: async fn => { const next = fn(structuredClone(live)); api.assertAgentGoalTransition(live.goalSupervisor, next.goalSupervisor); api.validateAgentGoalRun(next); live = JSON.parse(JSON.stringify(next)); snapshots.push(structuredClone(live)); },
    model: () => ({ key: 'offline::chat', signature: 'models', estimatedCost: 0 }), observation: r => ({ ...api.agentGoalObservation(r), taskSchema: schema }), toolCatalog: () => catalog,
    callModel: async request => { requests.push(JSON.parse(request.user)); const next = decisions[requests.length - 1]; assert(next, '不应额外调用模型'); return JSON.stringify(next); },
    executeTool: async (_r, tool, args) => { assert.equal(tool, 'goal.read_capability'); reads++; return api.readAgentCapability(args, schema, catalog, api.agentGoalObservation(live).derivedTaskKinds); },
    appendTasks: async () => { throw Error('不应执行新任务'); }, reworkTask: async () => { throw Error('不应返工'); }, executeBatch: async () => { throw Error('不应运行节点'); },
  }, new AbortController().signal);
  return { live, requests, snapshots, reads };
}
await check('普通只读调用先存意图，再存完整结果，下一轮原样展开', async () => {
  const h = await run([{ action: 'tool', tool: 'goal.read_capability', args: { kind: 'audioGen' }, summary: '读取音频能力说明' }, wait]);
  assert.equal(h.requests.length, 2); assert.equal(h.reads, 1); assert.equal(h.live.goalSupervisor.phase, 'waiting_user');
  assert.equal(h.requests[0].derivedTaskKinds.audioGen.detail, 'index');
  const receipt = h.live.goalSupervisor.toolReceipts[0]; assert.equal(receipt.status, 'done'); assert.equal(receipt.result.kind, 'done');
  assert.equal(receipt.result.text, JSON.stringify(receipt.result.data));
  assert(h.snapshots.some(r => r.goalSupervisor.toolReceipts?.[0]?.status === 'intent'));
  assert.equal(h.requests[1].tools[0].result.data.kind, 'audioGen');
  assert(!h.requests[1].derivedTaskKinds.audioGen.detail); assert(h.requests[1]._momoCapabilityView.fullKinds.includes('audioGen'));
  assert.deepEqual(h.live.tasks, []); assert.equal(h.live.limits.maxCost, 0); assert.equal(h.live.goalSupervisor.receipts[0].status, 'accepted');
});
await check('非法读取保存明确失败并反馈下一轮，不冒充已经展开', async () => {
  const h = await run([{ action: 'tool', tool: 'goal.read_capability', args: { kind: 'missing' }, summary: '读取说明' }, wait]);
  assert.equal(h.live.goalSupervisor.phase, 'waiting_user'); assert.equal(h.live.goalSupervisor.toolReceipts[0].status, 'blocked');
  assert.equal(h.requests[1].decisionFeedback.source, 'persisted-tool-failure'); assert.equal(h.requests[1].derivedTaskKinds.audioGen.detail, 'index');
});
await check('中断且无结果的说明读取沿用普通只读恢复，写入和正文专用预检仍保护', () => {
  const r = initial(), receipt = { id: 'read', tool: 'goal.read_capability', status: 'unknown', args: { kind: 'audioGen' } };
  assert.equal(api.agentGoalToolReceiptHasPendingResult(r, receipt), false);
  assert.equal(api.agentGoalToolReceiptHasPendingResult(r, { ...receipt, status: 'intent' }), true);
  assert.equal(api.agentGoalToolReceiptHasPendingResult(r, { ...receipt, result: { kind: 'done', data: {} } }), true);
  assert.equal(api.agentGoalToolReceiptHasPendingResult(r, { ...receipt, tool: 'canvas.arrange' }), true);
  assert.equal(api.agentGoalToolReceiptHasPendingResult(r, { ...receipt, tool: 'goal.read_output' }), true);
});
mkdirSync(out, { recursive: true }); writeFileSync(resolve(out, 'summary.json'), JSON.stringify({ results, externalCalls }, null, 2));
for (const r of results.filter(r => !r.passed)) console.error(`FAIL ${r.name}\n${r.error}`);
console.log(JSON.stringify({ passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, externalCalls }));
assert.equal(externalCalls, 0); if (results.some(r => !r.passed)) process.exitCode = 1;
