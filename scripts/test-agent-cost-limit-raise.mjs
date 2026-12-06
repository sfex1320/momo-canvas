// 离线费用授权：真实预算闸和授权记录，不访问模型或用户数据。
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk-cost/cost-limit');
await mkdir(out, { recursive: true });
const api = await loadAgentTestModule('src/core/agentRuntime/callLimits.ts');
const { scheduleAgentRun } = await loadAgentTestModule('src/core/agentRuntime/scheduler.ts');
const base = { maxCalls: 30, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: false };
const task = id => ({ id, kind: 'imageGen', goal: '制作表情', nodeId: 'node_' + id, data: {}, dependsOn: [], inputs: [], agent: 'visual', skills: [], status: 'pending', attempts: [], outputAssetIds: [], quality: [] });
const makeRun = (mode = 'manual') => ({ schemaVersion: 1, id: 'run', boardId: 'board', conversationId: 'conv', goal: '根据照片制作九个表情', mode, status: 'ready', revision: 1, createdAt: 1, updatedAt: 1, summary: '', assumptions: [], questions: [], tasks: [task('a'), task('b'), task('c')], limits: { ...base }, events: [], applied: true, planningCalls: 1 });
const estimate = { kind: 'cost', estimatedCost: 3, remainingCost: 3, remainingSteps: 3 };
const tests = [];
async function check(name, fn) { try { await fn(); tests.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { tests.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); } }
async function execute(source, cost = 1) {
  let run = { ...source, authorization: { revision: source.revision }, tasks: source.tasks.map(t => t.status === 'blocked' ? { ...t, status: 'pending' } : t) }, executed = [];
  await scheduleAgentRun({ get: () => run, change: async fn => { run = fn(run); },
    inspect: async t => ({ signature: t.id, resource: 'offline', estimatedCost: cost, subscription: false }),
    execute: async (t, submit) => { await submit(); executed.push(t.id); return { status: 'done', outputs: ['表情'], assetIds: ['asset_' + t.id] }; },
  }, new AbortController().signal);
  return { run, executed };
}

await check('规划超过费用上限时手动和自主模式都先询问，未同意零提交', async () => {
  assert.equal(typeof api.pauseAgentCostLimit, 'function', '费用应复用次数授权模块');
  for (const mode of ['manual', 'autonomous']) {
    const run = api.pauseAgentCostLimit(makeRun(mode), 'plan-estimate', estimate);
    assert.equal(run.callLimitState.kind, 'cost'); assert.equal(run.callLimitState.decision, 'pending');
    assert.deepEqual((await execute(run)).executed, []);
  }
});
await check('放宽仅改变本任务费用上限，保留次数和版本，原调度完成', async () => {
  const run = api.pauseAgentCostLimit(makeRun(), 'plan-estimate', estimate), next = api.decideAgentCallLimit(run, true);
  assert.deepEqual(next.limits, { ...base, maxCost: 3 }); assert.equal(next.revision, 1);
  assert.deepEqual(next.tasks, run.tasks); api.assertAgentCallLimitTransition(run, next);
  assert.equal(next.limitGrants[0].kind, 'cost'); assert.equal((await execute(next)).run.status, 'succeeded');
});
await check('按原上限执行到费用边界，再追加后只执行剩余步骤', async () => {
  const source = makeRun(); source.limits.maxCost = 1;
  const pending = api.pauseAgentCostLimit(source, 'plan-estimate', estimate), kept = api.decideAgentCallLimit(pending, false);
  assert.equal(api.pauseAgentCostLimit(kept, 'plan-estimate', estimate), kept);
  const first = await execute(kept); assert.deepEqual(first.executed, ['a']);
  assert.equal(first.run.callLimitState.reason, 'budget-exhausted'); assert.equal(first.run.callLimitState.kind, 'cost');
  const done = structuredClone(first.run.tasks[0]), approved = api.decideAgentCallLimit(first.run, true);
  assert.equal(approved.limits.maxCost, 3);
  const second = await execute(approved); assert.deepEqual(second.executed, ['b', 'c']); assert.equal(second.run.status, 'succeeded'); assert.deepEqual(second.run.tasks[0], done);
});
await check('当前设置10元可作为单任务授权目标；不能降低或超10000元', () => {
  const run = api.pauseAgentCostLimit(makeRun(), 'plan-estimate', estimate);
  const next = api.decideAgentCallLimit(run, true, 100, 10);
  assert.equal(next.limits.maxCost, 10); assert.deepEqual(next.limits, { ...base, maxCost: 10 });
  for (const target of [0, -1, 10000.01, Infinity, NaN]) assert.throws(() => api.decideAgentCallLimit(run, true, 100, target));
  api.validateAgentCallLimitRecords(next); api.assertAgentCallLimitTransition(run, next);
});
await check('费用与次数授权分类且只增不改，旧缺kind记录仍是次数', () => {
  const source = makeRun(); source.limits.maxCalls = 2;
  const calls = api.decideAgentCallLimit(api.pauseAgentCallLimit(source, 'plan-estimate'), true, 50);
  delete calls.limitGrants[0].kind; // 旧版本没有类型字段，不能改写原记录。
  api.validateAgentCallLimitRecords(calls);
  const next = api.decideAgentCallLimit(api.pauseAgentCostLimit(calls, 'plan-estimate', estimate), true, 100);
  assert.equal(next.limitGrants[0].kind, undefined);
  api.validateAgentCallLimitRecords(next); api.assertAgentCallLimitTransition(calls, next);
  assert.equal(next.limitGrants.length, 2); assert.equal(next.limitGrants[1].kind, 'cost'); assert.equal(api.agentCallLimitSourceLabel(next), '你在任务中放宽');
  for (const mutate of [r => r.limitGrants.shift(), r => { r.limitGrants[0].to++; }, r => { r.limitGrants[1].kind = 'calls'; }, r => { r.limits.maxRetries++; }, r => { r.limits.allowUnknownCost = true; }]) {
    const bad = structuredClone(next); mutate(bad); assert.throws(() => { api.validateAgentCallLimitRecords(bad); api.assertAgentCallLimitTransition(calls, bad); });
  }
  const old = makeRun(); api.validateAgentCallLimitRecords(old); api.assertAgentCallLimitTransition(old, structuredClone(old));
  const unauthorized = structuredClone(old); unauthorized.limits.maxCost = 10; assert.throws(() => api.assertAgentCallLimitTransition(old, unauthorized));
});
await check('零预算空计划提问可放宽，未知费用保持独立授权', async () => {
  const source = makeRun(); source.tasks = []; source.applied = false; source.status = 'waiting_approval'; source.questions = [{ id: 'budget', text: '当前费用上限为0元，请调高预算后继续，还是暂不生成？', options: ['继续', '暂不生成'] }];
  assert.equal(api.agentNeedsCostLimitConsent(source), true);
  const pending = api.pauseAgentCostLimit(source, 'plan-estimate', { kind: 'cost', estimatedCost: null, remainingCost: null, remainingSteps: 0 });
  assert.equal(pending.status, 'waiting_approval'); assert.equal(pending.callLimitState.decision, 'pending');
  const raised = api.decideAgentCallLimit(pending, true, 100, 10); assert.equal(raised.limits.maxCost, 10);
  const unknown = await execute(makeRun(), null); assert.equal(unknown.run.callLimitState, undefined); assert.deepEqual(unknown.executed, []); assert.equal(unknown.run.status, 'waiting_approval');
});

await check('费用预留包含并发在途步骤，不能共同花掉同一份预算', async () => {
  const source = makeRun(); source.limits.maxCost = 1.5; source.limits.maxParallel = 3; source.limits.perModelParallel = 2;
  const first = await execute(source); assert.deepEqual(first.executed, ['a']);
  assert.equal(first.run.tasks.reduce((n, t) => n + t.attempts.length, 0), 1);
  assert.equal(first.run.callLimitState.kind, 'cost'); assert.equal(first.run.callLimitState.estimatedCost, 3);
});
await check('仅提问的空计划合法，完全空计划和增量空计划仍拒绝', async () => {
  const { validateAgentPlan } = await loadAgentTestModule('src/core/agentRuntime/plan.ts');
  const plan = { summary: '等待补充', assumptions: [], questions: [{ id: 'budget', text: '费用上限为0元，继续还是暂不生成？', options: ['继续', '暂不生成'] }], tasks: [] };
  assert.equal(validateAgentPlan(plan, [], { questionOnly: true }).tasks.length, 0);
  assert.throws(() => validateAgentPlan({ ...plan, questions: [] }, []));
  assert.throws(() => validateAgentPlan({ ...plan, questions: [{ ...plan.questions[0], text: '' }] }, []));
  assert.throws(() => validateAgentPlan(plan, []));
});
await check('最后质检费用不足不写伪失败记录，追加后同源检查可通过', async () => {
  const source = await readFile('scripts/test-agent-goal-lifecycle-host.mjs', 'utf8');
  const cut = source.indexOf('const f=fixture(),host=api.createAgentGoalLifecycleHost'); assert(cut > 0);
  const entry = join(out, 'quality-cost-fixture.mjs'); await writeFile(entry, source.slice(0, cut) + '\nexport {api,fixture};\n');
  const { api: quality, fixture } = await import(pathToFileURL(entry).href), f = fixture();
  f.run.limits.maxCost = 0; const originalModel = f.ports.model;
  f.ports.model = run => ({ ...originalModel(run), estimate: 1 });
  const host = quality.createAgentGoalLifecycleHost(f.ports), signal = new AbortController().signal;
  const blocked = await host.prepareAgentGoalLifecycle('run', signal);
  assert.equal(blocked.blocked, true); assert.equal(f.calls.chat, 0); assert.equal(f.run.goalLifecycle.reviews.length, 0);
  assert.equal(f.run.callLimitState.kind, 'cost'); assert.equal(f.run.callLimitState.estimatedCost, 1);
  await f.ports.change('run', run => api.decideAgentCallLimit(run, true));
  const resumed = await host.prepareAgentGoalLifecycle('run', signal);
  assert.equal(resumed.blocked, false); assert.equal(f.calls.chat, 1); assert.equal(f.run.goalLifecycle.reviews.length, 1); assert.equal(f.run.goalLifecycle.reviews[0].report.verdict, 'PASS');
});

await writeFile(join(out, 'cost-limit-summary.json'), JSON.stringify({ tests, passed: tests.filter(t => t.passed).length, failed: tests.filter(t => !t.passed).length }, null, 2));
if (tests.some(t => !t.passed)) process.exitCode = 1;
