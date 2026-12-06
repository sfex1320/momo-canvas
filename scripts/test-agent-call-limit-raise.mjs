// 离线调用计数、真实调度/总控与任务卡；不监听端口，不访问模型服务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const require = createRequire(import.meta.url), out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk-limits/call-limit-raise');
await mkdir(out, { recursive: true });
if (process.env.MOMO_QA_PORT !== undefined) assert(Number.isSafeInteger(Number(process.env.MOMO_QA_PORT)) && Number(process.env.MOMO_QA_PORT) > 0 && Number(process.env.MOMO_QA_PORT) < 65536);
const limits = await loadAgentTestModule('src/core/agentRuntime/callLimits.ts');
const { freezeAgentUserCallLimits } = await loadAgentTestModule('src/core/agentRuntime/userCallLimits.ts');
const { scheduleAgentRun } = await loadAgentTestModule('src/core/agentRuntime/scheduler.ts');
const { agentCallsWithImageRequests } = await loadAgentTestModule('src/core/agentRuntime/imageRequestLedger.ts');
const { runAgentGoalSupervisor } = await loadAgentTestModule('src/core/agentRuntime/goalSupervisor.ts');
const { createAgentGoalState } = await loadAgentTestModule('src/core/agentRuntime/goalPlan.ts');
const base = { maxCalls: 2, maxCost: 19, maxRetries: 0, maxParallel: 2, perModelParallel: 1, timeoutMs: 30000, allowUnknownCost: false };
const task = id => ({ id, kind: 'imageGen', goal: '生成表情 ' + id, nodeId: 'run_' + id, data: {}, dependsOn: [], inputs: [], agent: 'visual', skills: [], status: 'pending', attempts: [], outputAssetIds: [], quality: [] });
const makeRun = (mode = 'manual') => ({ schemaVersion: 1, id: 'run', boardId: 'board', conversationId: 'conv', goal: '制作表情包', mode, status: 'ready', revision: 1, createdAt: 1, updatedAt: 1, summary: '制作表情包', assumptions: [], questions: [], tasks: [task('a'), task('b'), task('c')], limits: { ...base }, events: [], applied: true, planningCalls: 1 });
const tests = [];
async function check(name, action) { try { await action(); tests.push({ name, passed: true }); console.log('PASS ' + name); } catch (e) { tests.push({ name, passed: false, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ': ' + e.message); } }
async function execute(source, options = {}) {
  let run = source, executed = [];
  // 复用 Runtime 继续任务的状态转换，仍由原 Scheduler 建立提交意图。
  run = { ...run, authorization: { revision: run.revision }, tasks: run.tasks.map(t => t.status === 'blocked' ? { ...t, status: 'pending' } : t) };
  await scheduleAgentRun({ get: () => run, change: async fn => { run = fn(run); },
    inspect: async t => ({ signature: 'input-' + t.id, resource: t.id, model: 'offline', estimatedCost: options.cost === undefined ? 0 : options.cost, subscription: false, requestCount: options.requestCount ?? 1 }),
    execute: async (t, submit) => { await submit(); executed.push(t.id); await new Promise(r => setImmediate(r)); return { status: 'done', outputs: ['表情'], assetIds: ['asset-' + t.id], outputFingerprint: 'out-' + t.id }; },
  }, new AbortController().signal);
  return { run, executed };
}

await check('本轮原话可放宽或收紧，最高100次/3次，费用和其他上限不变', () => {
  for (const [raw, expectedCalls, expectedRetries] of [['最多30次请求，最多重试2次', 30, 2], ['最多1次请求，0重试', 1, 0], ['最多999次请求，最多重试99次', 100, 3]]) {
    const value = freezeAgentUserCallLimits(base, raw);
    assert.deepEqual(value.limits, { ...base, maxCalls: expectedCalls, maxRetries: expectedRetries });
    assert.match(value.note, /按你的原话/u);
    if (expectedCalls > base.maxCalls) assert.equal(value.limitGrants[0].reason, 'user-words');
  }
  const capped = freezeAgentUserCallLimits(base, '最多101次请求'); assert.match(capped.note, /最多 100 次（已按上限）/u);
  for (const raw of ['不是最多30次请求', '例如最多30次请求', '他说“最多30次请求”', '上次最多30次请求。这次按设置']) assert.deepEqual(freezeAgentUserCallLimits(base, raw).limits, base);
});
await check('预估超限在手动和自主模式都暂停，尚未确认不能执行', async () => {
  for (const mode of ['manual', 'autonomous']) {
    const run = limits.pauseAgentCallLimit(makeRun(mode), 'plan-estimate');
    assert.equal(run.callLimitState.estimatedCalls, 4); assert.equal(run.callLimitState.remainingCalls, 3);
    assert.equal(run.callLimitState.decision, 'pending');
    const result = await execute(run); assert.deepEqual(result.executed, []);
  }
});
await check('实际预估复用图片批量/逐张及多阶段 requestCount，包含规划和后续检查', async () => {
  const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
  const result = await build({ entryPoints: [resolve('src/core/agentRuntime/callLimitEstimate.ts')], bundle: true, write: false, platform: 'node', format: 'cjs', loader: { '.md': 'text' }, logLevel: 'error', plugins: [{ name: '只隔离已选模型卡', setup(b) {
    b.onResolve({ filter: /^\.\/models$/ }, a => a.importer.endsWith('callLimitEstimate.ts') ? { path: 'models', namespace: 'limit-estimate' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'limit-estimate' }, () => ({ contents: 'export const inspectAgentModel=()=>{throw Error("本次数估算测试不读取费用")};export const exactAgentModel=()=>globalThis.__limitEstimateCard;', loader: 'ts' }));
  } }] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
  const estimate = module.exports;
  try {
    const run = makeRun('autonomous'); run.tasks = [{ ...task('a'), data: { count: 4 } }];
    run.goalSupervisor = createAgentGoalState('制作表情包', 'qa', 'sig'); run.goalLifecycle = { reviews: [] };
    globalThis.__limitEstimateCard = { id: 'qa', name: 'qa', model: 'gemini-2.5-flash-image', protocol: 'gemini' };
    assert.equal(estimate.agentGenerationRequestCount(run.tasks[0], {}), 4);
    assert.equal(estimate.estimateAgentCallLimit(run).estimatedCalls, 8, '规划1+图片逐张4+清单/完成2+媒体检查1');
    globalThis.__limitEstimateCard = { ...globalThis.__limitEstimateCard, protocol: 'openai', model: 'gpt-image-2.6-flare' };
    assert.equal(estimate.agentGenerationRequestCount(run.tasks[0], {}), 1);
    assert.equal(estimate.estimateAgentCallLimit(run).estimatedCalls, 5, 'OpenAI同一POST中的n不按图片张数重复计数');
    assert.equal(estimate.agentGenerationRequestCount({ ...task('multi'), kind: 'storyboard', data: { multiStepImageCount: 9 } }, {}), 9);
  } finally { delete globalThis.__limitEstimateCard; }
});
await check('按预估放宽后走原调度，全部执行，不改变其他上限或任务版本', async () => {
  const before = limits.pauseAgentCallLimit(makeRun(), 'plan-estimate'), approved = limits.decideAgentCallLimit(before, true);
  assert.equal(approved.limits.maxCalls, 4); assert.equal(approved.revision, before.revision);
  assert.deepEqual(approved.limits, { ...base, maxCalls: 4 }); limits.assertAgentCallLimitTransition(before, approved);
  assert.deepEqual(approved.tasks, before.tasks);
  const result = await execute(approved); assert.deepEqual(new Set(result.executed), new Set(['a', 'b', 'c']));
  assert.equal(result.run.status, 'succeeded'); assert.equal(agentCallsWithImageRequests(result.run), 4);
});
await check('选择原上限不再询问，耗尽后追加并保留已完成任务与证据', async () => {
  const kept = limits.decideAgentCallLimit(limits.pauseAgentCallLimit(makeRun(), 'plan-estimate'), false);
  assert.equal(limits.pauseAgentCallLimit(kept, 'plan-estimate'), kept);
  const first = await execute(kept); assert.equal(first.executed.length, 1); assert.equal(agentCallsWithImageRequests(first.run), 2);
  assert.equal(first.run.callLimitState.reason, 'budget-exhausted'); assert.equal(first.run.callLimitState.remainingSteps, 2);
  const completed = structuredClone(first.run.tasks.find(t => t.status === 'succeeded'));
  const approved = limits.decideAgentCallLimit(first.run, true); assert.equal(approved.limits.maxCalls, 4);
  const second = await execute(approved); assert.equal(second.executed.length, 2); assert(!second.executed.includes(completed.id));
  assert.deepEqual(second.run.tasks.find(t => t.id === completed.id), completed); assert.equal(second.run.status, 'succeeded');
});
await check('并发预留逐笔计数，整步请求超过剩余次数时不发起半步', async () => {
  const source = makeRun(); source.limits.maxCalls = 4;
  const result = await execute(source, { requestCount: 2 });
  assert.equal(result.executed.length, 2, '并发只启动额度容纳的两步；已落盘请求不重复预留');
  // 每个执行桩只有一笔提交，预估为两笔；实际仍只有三笔，第三步必须在完整两笔额度不足时暂停。
  assert.equal(agentCallsWithImageRequests(result.run), 3); assert.equal(result.run.callLimitState.reason, 'budget-exhausted');
});
await check('费用不足展示独立费用上限卡，未知费用仍走原授权', async () => {
  const source = makeRun(); source.limits.maxCalls = 100; source.limits.maxCost = 0;
  const expensive = await execute(source, { cost: 1 }); assert.equal(expensive.run.callLimitState.kind, 'cost'); assert.equal(expensive.run.callLimitState.decision, 'pending'); assert.equal(expensive.executed.length, 0);
  const unknown = await execute(makeRun(), { cost: null }); assert.equal(unknown.run.callLimitState, undefined); assert.equal(unknown.executed.length, 0);
});
await check('追加至少一次且总数不超过100，达到100后只能结束保留成果', () => {
  const source = makeRun(); source.limits.maxCalls = 99; source.tasks = [];
  const pending = limits.pauseAgentCallLimit(source, 'budget-exhausted', { estimatedCalls: 150, remainingCalls: 51, remainingSteps: 0 });
  const approved = limits.decideAgentCallLimit(pending, true); assert.equal(approved.limits.maxCalls, 100);
  const exhausted = limits.pauseAgentCallLimit(approved, 'budget-exhausted'); assert.throws(() => limits.decideAgentCallLimit(exhausted, true), /100/u);
  assert.equal(limits.agentCallLimitTarget(limits.pauseAgentCallLimit(makeRun(), 'budget-exhausted', { estimatedCalls: 2, remainingCalls: 0, remainingSteps: 0 })), 3);
});
await check('授权只增不改，不允许删历史、改费用、改重试或改旧记录', () => {
  const before = limits.pauseAgentCallLimit(makeRun(), 'plan-estimate'), approved = limits.decideAgentCallLimit(before, true);
  limits.validateAgentCallLimitRecords(approved);
  for (const change of [r => { r.limitGrants = []; }, r => { r.limitGrants[0].to++; }, r => { r.limitGrants[0].approvedAt++; }]) {
    const bad = structuredClone(approved); change(bad); assert.throws(() => limits.assertAgentCallLimitTransition(approved, bad));
  }
  for (const field of ['maxCost', 'maxRetries', 'allowUnknownCost', 'timeoutMs']) {
    const bad = structuredClone(approved); bad.limits[field] = typeof bad.limits[field] === 'boolean' ? !bad.limits[field] : bad.limits[field] + 1;
    assert.throws(() => limits.assertAgentCallLimitTransition(before, bad));
  }
  const old = makeRun(); limits.validateAgentCallLimitRecords(old); limits.assertAgentCallLimitTransition(old, structuredClone(old));
  for (const key of ['goalContinuationWindow', 'taskDispositions']) { const special = makeRun(); special[key] = key === 'taskDispositions' ? [{}] : {}; assert.equal(limits.pauseAgentCallLimit(special, 'plan-estimate', { estimatedCalls: 5, remainingCalls: 4, remainingSteps: 3 }), special); }
  const unauthorized = makeRun(); unauthorized.limits.maxCalls++; assert.throws(() => limits.assertAgentCallLimitTransition(makeRun(), unauthorized), /真人授权/);
  const canceled = { ...makeRun(), status: 'canceled' }; assert.equal(limits.pauseAgentCallLimit(canceled, 'budget-exhausted'), canceled);
});
await check('真实 Runtime 授权入口二次核对画布/对话/版本/次数，排队竞态零写', async () => {
  const ts = require('typescript'), source = await readFile('src/core/agentRuntime/runtime.ts', 'utf8');
  const ast = ts.createSourceFile('runtime.ts', source, ts.ScriptTarget.Latest, true);
  const declaration = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'decideAgentRunCallLimit');
  assert(declaration);
  const code = ts.transpileModule(declaration.getText(ast).replace(/^export\s+/u, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let run, hold, release, locked = false, writes = 0;
  const board = { activeId: 'board' }, agent = { conversationId: 'conv' }, running = new Map();
  const changeAgentRun = async (_id, update) => { if (hold) await new Promise(r => { release = r; }); const next = update(structuredClone(run)); limits.assertAgentCallLimitTransition(run, next); run = next; writes++; };
  const env = { getAgentRun: () => run, useBoard: { getState: () => board }, useAgent: { getState: () => agent }, running, changeAgentRun,
    assertInputMutationReady: () => { if (locked) throw Error('仍在执行'); }, agentCallLimitPending: limits.agentCallLimitPending, decideAgentCallLimit: limits.decideAgentCallLimit, estimateAgentCallLimit: limits.agentRemainingCallEstimate, pauseAgentCallLimit: limits.pauseAgentCallLimit, pauseAgentCostLimit: limits.pauseAgentCostLimit, estimateAgentCostLimit: r => limits.agentRemainingCostEstimate(r, () => ({ estimatedCost: 1 })),
    event: (type, message) => ({ id: crypto.randomUUID(), at: Date.now(), type, message }) };
  const decide = new Function(...Object.keys(env), code + ';return decideAgentRunCallLimit;')(...Object.values(env));
  run = limits.pauseAgentCallLimit(makeRun(), 'plan-estimate'); await decide('run', true, 1, 2); assert.equal(run.limits.maxCalls, 4); assert.equal(writes, 1);
  for (const mutate of [() => { board.activeId = 'other'; }, () => { agent.conversationId = 'other'; }, () => { run.revision++; }, () => { run.limits.maxCalls++; }, () => { run.status = 'canceled'; }, () => { locked = true; }]) {
    run = limits.pauseAgentCallLimit(makeRun(), 'plan-estimate'); board.activeId = 'board'; agent.conversationId = 'conv'; locked = false; hold = true; release = undefined;
    const count = writes, pending = decide('run', true, 1, 2);
    while (!release) await Promise.resolve(); mutate(); const protectedRun = structuredClone(run); release();
    await assert.rejects(pending); assert.deepEqual(run, protectedRun); assert.equal(writes, count);
  }
  hold = false; locked = false; board.activeId = 'board'; agent.conversationId = 'conv';
  const keptCostSource = makeRun(); keptCostSource.limits.maxCost = 1;
  run = limits.pauseAgentCostLimit(keptCostSource, 'plan-estimate', { kind: 'cost', estimatedCost: 3, remainingCost: 3, remainingSteps: 3 });
  await decide('run', false, 1, 1);
  assert.equal(run.callLimitState.kind, undefined); assert.equal(run.callLimitState.decision, 'pending');
  assert.deepEqual(run.limits, keptCostSource.limits); assert.equal(run.limitGrants, undefined, '保留费用上限后，仍须先确认不足的请求次数，不产生提额记录');
  const costSource = makeRun(); costSource.limits = { ...costSource.limits, maxCalls: 30, maxCost: 0 };
  run = limits.pauseAgentCostLimit(costSource, 'plan-estimate', { kind: 'cost', estimatedCost: 3, remainingCost: 3, remainingSteps: 3 });
  await decide('run', true, 1, 0, 10);
  assert.deepEqual(run.limits, { ...costSource.limits, maxCost: 10 }); assert.equal(run.limitGrants[0].kind, 'cost');
  run = limits.pauseAgentCostLimit(costSource, 'plan-estimate', { kind: 'cost', estimatedCost: 3, remainingCost: 3, remainingSteps: 3 }); hold = true; release = undefined;
  const costWrites = writes, pendingCost = decide('run', true, 1, 0, 10);
  while (!release) await Promise.resolve(); run.limits.maxCost = 1; const changedCost = structuredClone(run); release();
  await assert.rejects(pendingCost); assert.deepEqual(run, changedCost); assert.equal(writes, costWrites);
});
await check('总控次数或费用耗尽显示对应追加，未知费用/时间停止不显示', async () => {
  for (const kind of ['calls', 'cost', 'unknown', 'time']) {
    let run = { ...makeRun('autonomous'), tasks: [], goalSupervisor: createAgentGoalState('制作表情包', 'qa', 'sig') };
    run.goalSupervisor.manifestFrozen = true;
    run.planningCalls = kind === 'calls' ? 2 : 1;
    if (kind === 'cost') run.limits.maxCost = 0;
    if (kind === 'time') run.elapsedMs = run.limits.timeoutMs;
    let beforeChecks = 0;
    await runAgentGoalSupervisor({ get: () => run, change: async fn => { run = fn(run); }, beforeDecision: () => { beforeChecks++; }, model: () => ({ key: 'qa', signature: 'sig', estimatedCost: kind === 'unknown' ? null : kind === 'cost' ? 1 : 0 }), callModel: () => { throw Error('预算停止不能调用模型'); } }, new AbortController().signal);
    assert.equal(run.callLimitState?.reason, ['calls', 'cost'].includes(kind) ? 'budget-exhausted' : undefined);
    if (kind === 'calls') assert.equal(beforeChecks, 0, '次数耗尽在最终质量检查前暂停，不能留下未提交的失败审核');
  }
});
await check('多图最后检查耗尽后无伪失败记录，追加后只续查剩余作品', async () => {
  const source = await readFile('scripts/test-agent-goal-lifecycle-host.mjs', 'utf8');
  const cut = source.indexOf('const f=fixture(),host=api.createAgentGoalLifecycleHost'); assert(cut > 0);
  const entry = join(out, 'actual-quality-host-fixture.mjs');
  await writeFile(entry, source.slice(0, cut) + '\nexport {api,fixture};\n');
  const { api, fixture } = await import(pathToFileURL(entry).href), f = fixture();
  const second = structuredClone(f.run.tasks[0]); second.id = 'image2'; second.nodeId = 'node2'; second.outputAssetIds = ['asset2']; second.attempts[0].id = 'attempt2'; second.attempts[0].assetIds = ['asset2'];
  f.run.tasks.push(second); f.run.limits.maxCalls = 4;
  const asset2 = { ...structuredClone(f.asset), id: 'asset2', path: 'G:/fixture2.png', agentRun: { runId: 'run', taskId: 'image2', attemptId: 'attempt2' } };
  f.ports.assets = () => [f.asset, asset2];
  f.ports.callChat = async (_card, messages) => { f.calls.chat++; const request = JSON.parse(messages[0].text); return { text: JSON.stringify({ status: 'PASS', findings: request.criteria.map(c => ({ criterion: c.id, status: 'PASS', evidence: '图片可见红色产品', artifactIds: request.artifacts.map(a => a.id) })) }) }; };
  const host = api.createAgentGoalLifecycleHost(f.ports), signal = new AbortController().signal;
  const first = await host.prepareAgentGoalLifecycle('run', signal);
  assert.equal(first.blocked, true); assert.match(first.reason, /请求次数上限/); assert.equal(f.calls.chat, 1);
  assert.equal(f.run.goalLifecycle.reviews.length, 1); assert.equal(f.run.goalLifecycle.reviews[0].report.verdict, 'PASS');
  const saved = structuredClone(f.run.goalLifecycle.reviews[0]);
  await f.ports.change('run', run => limits.decideAgentCallLimit(limits.pauseAgentCallLimit(run, 'budget-exhausted', { estimatedCalls: 5, remainingCalls: 1, remainingSteps: 0 }), true));
  const next = await host.prepareAgentGoalLifecycle('run', signal);
  assert.equal(next.blocked, false); assert.equal(f.calls.chat, 2); assert.equal(f.run.goalLifecycle.reviews.length, 2);
  assert.deepEqual(f.run.goalLifecycle.reviews[0], saved); assert.equal(f.run.limits.maxCalls, 5);
});

await check('真实卡片包含预估/追加/结束入口与费用提示，上限来源可读', async () => {
  const { AgentCallLimitCard } = await loadAgentTestModule('src/modules/agent/AgentCallLimitCard.tsx');
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const render = run => renderToStaticMarkup(React.createElement(AgentCallLimitCard, { run, disabled: false, decide() {}, end() {} }));
  const plan = limits.pauseAgentCallLimit(makeRun(), 'plan-estimate');
  const planHtml = render(plan); assert.match(planHtml, /预计需要约 4 次请求/); assert.match(planHtml, /放宽到 4 次并继续/); assert.match(planHtml, /按 2 次执行/); assert.match(planHtml, /每次请求都按模型计费/);
  const used = await execute(limits.decideAgentCallLimit(plan, false));
  const usedHtml = render(used.run); assert.match(usedHtml, /已用完 2 次请求上限/); assert.match(usedHtml, /追加 2 次并继续/); assert.match(usedHtml, /结束，保留已完成的成果/);
  assert.equal(limits.agentCallLimitSourceLabel(limits.decideAgentCallLimit(plan, true)), '你在任务中放宽');
  assert.equal(limits.agentCallLimitSourceLabel({ ...makeRun(), callLimitSource: 'user-words' }), '按你的原话');
  const settings = await readFile('src/modules/settings/tabs/AgentTab.tsx', 'utf8'); assert.match(settings, /任务需要更多次时会在任务卡上询问/);
  await writeFile(join(out, 'cards.html'), '<!doctype html><meta charset="utf-8">' + planHtml + usedHtml);
});

await writeFile(join(out, 'summary.json'), JSON.stringify({ tests, passed: tests.filter(t => t.passed).length, failed: tests.filter(t => !t.passed).length, screenshots: process.argv.includes('--screenshots') ? '见 ui-summary.json' : '本次为逻辑检查；截图由浏览器闭环单独生成' }, null, 2));
if (process.argv.includes('--screenshots')) await (await import('./qa/agent-call-limit-ui.mjs')).captureAgentCallLimitUI(out);
if (tests.some(t => !t.passed)) process.exitCode = 1;
