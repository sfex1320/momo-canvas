// 执行真实 ensure/scope/所有权判断；仅隔离渲染写盘和已有成品的像素复核端口。
// 本测试证明在途接线与复用策略，不冒称真实渲染、字体、PSD 或原生 IO 验收。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url), ts = require('typescript');
const { transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const output = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk4-psd/psd-design-delivery');
await mkdir(output, { recursive: true });
const source = await readFile('src/core/agentRuntime/designDelivery.ts', 'utf8');
const ast = ts.createSourceFile('designDelivery.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const names = ['psdDesignOwners', 'ownsPsdDesignDelivery', 'check', 'scope', 'ensureAgentPsdDesignDeliveries'];
const declarations = names.map(name => {
  const statement = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name || ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === name));
  assert(statement, `必须执行生产模块中的 ${name}`);
  return statement.getText(ast).replace(/^export\s+/u, '');
}).join('\n');
const host = { run: undefined, board: undefined, assets: undefined };
const nativeBoundaries = `
const getAgentRun = (id: string) => { if (h.run.id !== id) throw Error('测试读取了错误原任务'); return h.run; };
const useBoard = { getState: () => h.board }, useAssets = { getState: () => h.assets }, isTauri = true;
async function renderAgentDesignDeliveries(runId: string, options: { signal: AbortSignal }) {
  const run = getAgentRun(runId); scope(runId, run.designBinding.taskId);
  h.renderCalls++; await h.renderHook?.(); options.signal.throwIfAborted(); scope(runId, run.designBinding.taskId);
  const binding = run.designBinding, latest = run.tasks.find((task: any) => task.id === binding.taskId).attempts.at(-1);
  const variants = binding.variantRework ? binding.contract.variants.filter((variant: any) => variant.id === binding.variantRework.variantId) : binding.contract.variants;
  const deliveries = variants.map((variant: any) => ({ id: 'boundary-' + h.renderCalls + '-' + variant.id, variantId: variant.id, status: 'current', attemptId: latest.id }));
  binding.deliveries.push(...deliveries); for (const delivery of deliveries) binding.current[delivery.variantId] = delivery.id;
  return structuredClone(deliveries);
}
async function verifyAgentDesignCurrentDelivery(runId: string, variantId: string, signal: AbortSignal) {
  const run = getAgentRun(runId); scope(runId, run.designBinding.taskId, false, true); signal.throwIfAborted();
  h.verifyCalls++; await h.verifyHook?.(); scope(runId, run.designBinding.taskId, false, true);
  const binding = run.designBinding, delivery = binding.deliveries.find((item: any) => item.id === binding.current[variantId]);
  if (!delivery) throw Error('原成品不存在'); return structuredClone(delivery);
}
`;
const compiled = await transform(nativeBoundaries + declarations + '\nexport { ensureAgentPsdDesignDeliveries, scope };', { loader: 'ts', format: 'cjs', target: 'es2022' });
const module = { exports: {} }; new Function('module', 'exports', 'h', compiled.code)(module, module.exports, host);
const api = module.exports, rows = [];
function reset() {
  const layout = { id: 'layout', nodeId: 'layout-node', kind: 'llmText', status: 'succeeded', contentReviewPending: false, data: { op: 'custom', customMode: 'create', modelId: 'offline::fixed' }, textContract: { kind: 'text' }, attempts: [{ id: 'layout-attempt', status: 'done' }] };
  host.run = { id: 'run', boardId: 'board', revision: 3, applied: true, status: 'running', authorization: { revision: 3 }, tasks: [layout, { id: 'psd', nodeId: 'psd-node', kind: 'psdExport', status: 'running', dependsOn: ['layout'] }], designBinding: { taskId: 'layout', contract: { variants: [{ id: 'wide' }, { id: 'portrait' }] }, current: {}, deliveries: [] } };
  host.board = { loaded: true, activeId: 'board', boards: { board: {} }, nodes: [{ id: 'layout-node', type: 'llmText', data: { ...layout.data } }] };
  host.assets = { loaded: true, items: [] }; host.renderCalls = 0; host.verifyCalls = 0; host.renderHook = undefined; host.verifyHook = undefined;
}
const ensure = signal => api.ensureAgentPsdDesignDeliveries('run', signal ?? new AbortController().signal);
async function test(name, fn) {
  reset(); try { await fn(); rows.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { rows.push({ name, passed: false, error: error.stack }); console.error('FAIL ' + name + ': ' + error.stack); }
}

await test('同revision唯一PSD依赖已通过布局，可越过原在途scope；再次只复核current', async () => {
  assert.throws(() => api.scope('run', 'layout'), /等待原任务停止/u, '普通调用仍不能采用在途设计');
  const created = await ensure();
  assert.deepEqual(created.map(item => [item.variantId, item.attemptId]), [['wide', 'layout-attempt'], ['portrait', 'layout-attempt']]);
  assert.equal(host.renderCalls, 1); assert.equal(host.verifyCalls, 0);
  assert.throws(() => api.scope('run', 'layout'), /等待原任务停止/u, 'ensure返回后必须撤销临时所有权');
  const reused = await ensure(); assert.deepEqual(reused, created);
  assert.equal(host.renderCalls, 1, '已有同attempt的两份成品不能重复渲染或写盘'); assert.equal(host.verifyCalls, 2, '每份复用仍须走原文件复核端口');
  assert.throws(() => api.scope('run', 'layout'), /等待原任务停止/u);
});

await test('无授权和旧revision均在任何渲染前拒绝', async () => {
  for (const authorization of [undefined, { revision: 2 }, { revision: 4 }]) {
    reset(); host.run.authorization = authorization;
    await assert.rejects(ensure(), /唯一 PSD|本轮/u); assert.equal(host.renderCalls, 0); assert.equal(host.verifyCalls, 0);
    assert.throws(() => api.scope('run', 'layout'), /等待原任务停止/u);
  }
});

await test('错误依赖、未运行PSD和两个并发PSD都不能认领同一布局', async () => {
  for (const mutate of [() => { host.run.tasks[1].dependsOn = ['other-layout']; }, () => { host.run.tasks[1].status = 'pending'; }, () => { host.run.tasks.push({ ...host.run.tasks[1], id: 'psd-second' }); }]) {
    reset(); mutate(); await assert.rejects(ensure(), /唯一 PSD|本轮/u); assert.equal(host.renderCalls, 0); assert.equal(host.verifyCalls, 0);
  }
});

await test('布局失败、审核未完和原attempt非done都不发布', async () => {
  for (const mutate of [() => { host.run.tasks[0].status = 'needs_review'; }, () => { host.run.tasks[0].contentReviewPending = true; }, () => { host.run.tasks[0].attempts[0].status = 'unknown'; }]) {
    reset(); mutate(); await assert.rejects(ensure(), /布局尚未通过/u); assert.equal(host.renderCalls, 0); assert.equal(host.verifyCalls, 0);
  }
});

await test('临时所有权不放开错误画布、节点模型或未落图状态', async () => {
  for (const mutate of [() => { host.board.activeId = 'another-board'; }, () => { host.board.nodes[0].data.modelId = 'changed::model'; }, () => { host.run.applied = false; }]) {
    reset(); mutate(); await assert.rejects(ensure(), /画布|模型|停止/u); assert.equal(host.renderCalls, 0);
    host.board.activeId = 'board'; host.board.nodes[0].data.modelId = 'offline::fixed'; host.run.applied = true;
    const result = await ensure(); assert.equal(result.length, 2, '拒绝后的所有权必须释放，修复现场可沿原任务继续');
  }
});

await test('渲染等待中revision或授权改变，真实scope拒绝迟到继续并释放所有权', async () => {
  for (const mutate of [() => { host.run.revision++; }, () => { host.run.authorization = undefined; }, () => { host.run.tasks[1].dependsOn = ['other']; }]) {
    reset(); host.renderHook = mutate; await assert.rejects(ensure(), /等待原任务停止/u);
    assert.equal(host.renderCalls, 1); assert.deepEqual(host.run.designBinding.current, {});
    host.run.revision = 3; host.run.authorization = { revision: 3 }; host.run.tasks[1].dependsOn = ['layout']; host.renderHook = undefined;
    assert.equal((await ensure()).length, 2, '迟到失败不能留下所有权使原任务永远卡住');
  }
});

await test('旧attempt成品不能冒充本次current；复核失败不重新渲染', async () => {
  const first = await ensure(); host.run.tasks[0].attempts.push({ id: 'new-layout-attempt', status: 'done' });
  const next = await ensure(); assert.equal(host.renderCalls, 2); assert(next.every(item => item.attemptId === 'new-layout-attempt')); assert.notDeepEqual(next, first);
  host.verifyHook = () => { throw Error('离线边界：原文件字节已变化'); };
  await assert.rejects(ensure(), /原文件字节已变化/u); assert.equal(host.renderCalls, 2, '复核不通过须报告，不能用重新渲染掩盖');
  host.verifyHook = undefined; assert.deepEqual(await ensure(), next);
});

await test('取消和渲染失败均释放所有权；普通非PSD在途scope继续受限', async () => {
  const canceled = new AbortController(); canceled.abort(); await assert.rejects(ensure(canceled.signal)); assert.equal(host.renderCalls, 0);
  host.renderHook = () => { throw Error('离线边界：写盘失败'); }; await assert.rejects(ensure(), /写盘失败/u);
  assert.throws(() => api.scope('run', 'layout'), /等待原任务停止/u);
  host.renderHook = undefined; assert.equal((await ensure()).length, 2);
});

await test('已结束设计收尾复用同attempt的成品，不依赖运行中的PSD', async () => {
  const first = await ensure(); host.run.status = 'succeeded'; host.run.tasks[1].status = 'succeeded'; host.run.authorization = undefined;
  assert.deepEqual(await ensure(), first); assert.equal(host.renderCalls, 1); assert.equal(host.verifyCalls, 2);
});

const result = { checks: rows, passed: rows.filter(row => row.passed).length, failed: rows.filter(row => !row.passed).length, source: { path: 'src/core/agentRuntime/designDelivery.ts', sha256: createHash('sha256').update(source).digest('hex'), declarations: names }, newModelCalls: 0, realNativeIO: 0, scope: '生产ensure/scope/私有所有权AST，渲染写盘及像素回读为明确离线边界；不冒充真实设计成品、字体或PSD验收' };
await writeFile(resolve(output, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ passed: result.passed, failed: result.failed, newModelCalls: 0, realNativeIO: 0, output }));
if (result.failed) process.exitCode = 1;
