// 真实调度器与续批恢复规则；隔离模型/落盘端口，不发外部请求。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { agentEvidenceDir } from './qa/agent-test-support.mjs';

const root = process.cwd(), require = createRequire(import.meta.url), ts = require('typescript');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const tests = [], out = agentEvidenceDir('agent-event-language');
const built = await build({ stdin: { resolveDir: root, contents: "export {scheduleAgentRun} from './src/core/agentRuntime/scheduler';export {withdrawAgentUnlandedAppend} from './src/core/agentRuntime/appendLanding';" }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'error' });
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const sources = new Map();
async function extract(file, name, deps) {
  const source = sources.get(file) ?? await fs.readFile(path.join(root, file), 'utf8'); sources.set(file, source);
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const statement = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name || ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(ast) === name));
  assert(statement, '必须使用产品真实实现：' + name);
  const code = ts.transpileModule(statement.getText(ast).replace(/^export\s+/u, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  return new Function(...Object.keys(deps), code + '\nreturn ' + name)(...Object.values(deps));
}
async function test(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, status: 'FAIL', error: String(error) }); console.error('FAIL ' + name + ': ' + error); }
}
const task = (id, kind = 'llmText') => ({ id, nodeId: 'node-' + id, kind, goal: kind === 'llmText' ? '写三句话故事' : '生成第一张插图', agent: kind === 'llmText' ? 'chat' : 'image', skills: [], data: {}, inputs: [], dependsOn: [], status: 'pending', attempts: [], outputAssetIds: [], quality: [], ...(kind === 'llmText' ? { textContract: { kind: 'prose' } } : {}) });
const fixture = () => ({ schemaVersion: 1, id: 'task-record', boardId: 'board', goal: '三句话故事和一张插图', mode: 'autonomous', revision: 1, status: 'ready', applied: true, createdAt: 1, updatedAt: 1, summary: '', assumptions: [], questions: [], events: [], tasks: [task('story')], authorization: { revision: 1 }, limits: { maxCalls: 10, maxCost: 10, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 10000, allowUnknownCost: false } });

await test('正文生成、审核与结束事件使用用户文案，原说明逐条保留', async () => {
  let run = fixture();
  await api.scheduleAgentRun({ get: () => run, change: async fn => { run = fn(run); }, inspect: async () => ({ signature: 'input', resource: 'chat', estimatedCost: 0, subscription: false, model: 'test-model' }), execute: async (_task, submit) => { await submit(); return { status: 'done', outputs: ['第一句。第二句。第三句。'], outputFingerprint: 'output' }; }, review: async (_task, result, submit) => { await submit(); return { ...result, quality: [{ rule: 'content', passed: true, evidence: '三句均存在' }] }; } }, new AbortController().signal);
  const expected = [
    ['已持久化提交意图', /^已开始处理/u],
    ['已持久化本轮原始正文候选，尚未通过内容审核', /^正文已完成，等待检查$/u],
    ['已持久化正文审核提交意图；占用同一总调用预算', /^正在检查正文$/u],
    ['本轮调度结束，保留全部有效中间产物', /^这一步已结束，已有成果已保留$/u],
  ];
  for (const [original, publicText] of expected) {
    const event = run.events.find(e => e.technicalMessage === original);
    assert(event, '缺少原说明：' + original); assert.match(event.message, publicText);
    assert.equal(event.type, 'scheduler'); assert(event.id); assert(Number.isFinite(event.at));
    if (!original.startsWith('本轮调度')) assert.equal(event.taskId, 'story');
    assert.doesNotMatch(event.message, /持久化|意图|候选|回执|账本|封存|指纹|revision|总控|programFacts|UNVERIFIED|attempt|调度|派生|宿主|签名/iu);
  }
  assert.equal(run.tasks[0].status, 'succeeded'); assert.equal(run.tasks[0].attempts.length, 1); assert.equal(run.tasks[0].attempts[0].contentReviews.length, 1);
});

await test('新增续批事件仍可证明零节点未落图，兼容历史原文并拒绝计数变化', async () => {
  const event = await extract('src/core/agentRuntime/runtime.ts', 'event', { uid: () => 'event', safeAgentText: value => value });
  const original = '持久化 1 项续批落图意图；保留 1 项原任务与全部旧资产';
  const recorded = event('canvas', original);
  assert.equal(recorded.message, '正在向画布添加 1 项任务'); assert.equal(recorded.technicalMessage, original); assert.equal(recorded.type, 'canvas');
  const make = () => { const run = fixture(); run.tasks = [task('existing', 'prompt'), { ...task('added', 'prompt'), nodeId: run.id + '_added' }]; run.goalSupervisor = { enabled: true }; run.events = [recorded]; return run; };
  const live = { boardId: 'board', nodes: [{ id: 'node-existing', type: 'prompt', data: {} }], edges: [], assets: [] };
  for (const entry of [recorded, { ...recorded, message: original, technicalMessage: undefined }]) {
    const run = make(); run.events = [entry]; const next = api.withdrawAgentUnlandedAppend(run, live);
    assert.equal(next.tasks.length, 1); assert.deepEqual(next.tasks[0], run.tasks[0]); assert.equal(next.revision, run.revision);
    assert.equal(run.tasks.length, 2, '恢复必须返回新对象而非改写原记录');
  }
  const wrong = make(); wrong.events = [{ ...recorded, technicalMessage: original.replace('1 项续批', '2 项续批') }];
  assert.equal(api.withdrawAgentUnlandedAppend(wrong, live), wrong, '原说明计数不符时不撤回');
  const referenced = make(); referenced.events.push({ id: 'referenced', at: 3, type: 'goal-supervisor', message: '部分要求无法自动确认，请查看检查结果。', technicalMessage: 'UNVERIFIED：需要核对 ' + referenced.tasks[1].nodeId });
  assert.equal(api.withdrawAgentUnlandedAppend(referenced, live), referenced, '技术原文已有新增节点引用时仍拒绝撤回，翻译不能移除原保护');
  const plain = event('other', '原始说明未转换'); assert.equal(plain.message, '原始说明未转换'); assert.equal(plain.technicalMessage, undefined);
});

await test('未知结果和无法核实事件翻译，原停止原因及其他精确锚点不变', async () => {
  const unknown = '存在未知提交结果，已停止且不会重发；请先核对原回执';
  const stop = await extract('src/core/agentRuntime/goalSupervisor.ts', 'stop', { goalOf: run => run.goalSupervisor, AGENT_GOAL_PENDING_RECEIPT_STOP_REASON: unknown, closeAgentGoalContinuationWindow: run => run, agentCostLimitMessage: () => false, agentCallLimitMessage: () => false });
  const exactAnchor = '批次执行或增量落图停止：工具写入结果需核对：参数不合法：programFacts/UNVERIFIED 不是允许的字段';
  const cases = [[unknown, '有一次操作的结果尚未确认，任务已暂停，请先查看已有结果。'], ['UNVERIFIED：programFacts 缺少证据', '部分要求无法自动确认，请查看检查结果。'], ['交付前准备未通过：UNVERIFIED：缺少证据', '部分要求无法自动确认，请查看检查结果。'], [exactAnchor, exactAnchor], ['精确 preflightError 保持原文', '精确 preflightError 保持原文']];
  for (const [reason, expected] of cases) {
    let run = { ...fixture(), goalSupervisor: { enabled: true } }; const ports = { change: async fn => { run = fn(run); } };
    await stop(ports, reason, false, 'unknown');
    assert.equal(run.goalSupervisor.stopReason, reason); assert.equal(run.goalSupervisor.phase, 'stopped'); assert.equal(run.goalSupervisor.autoResume, false);
    const last = run.events.at(-1); assert.equal(last.message, expected); assert.equal(last.type, 'goal-supervisor');
    assert.equal(last.technicalMessage, expected === reason ? undefined : reason);
  }
});

const summary = { tests, passed: tests.filter(t => t.status === 'PASS').length, failed: tests.filter(t => t.status === 'FAIL').length, externalRequests: 0, modelRequests: 0 };
await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (summary.failed) process.exitCode = 1;
