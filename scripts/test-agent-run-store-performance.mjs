// 真实 Store 与完整校验器；只替换持久介质，不读取用户数据或请求模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { actualStore, fixtureRun, memoryDisk, clone, bytes } from './test-agent-cold-storage.mjs';

const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-d/evidence/run-store');
await fs.mkdir(evidence, { recursive: true });
const rows = [], timings = [];
const receiptPayload = '离线生成等待记录，保留每次请求的原始说明。'.repeat(2500).slice(0, 50000);
const goalRun = id => {
  const run = fixtureRun(id, 'open');
  run.status = 'ready';
  run.goalSupervisor = {
    schemaVersion: 1, enabled: true, originalGoal: run.goal, phase: 'ready', round: 8, maxRounds: 16,
    modelKey: 'offline::fixed-chat', modelsSignature: 'offline', autoResume: true,
    deliverables: [{ id: 'full-goal', title: '原始目标', kind: 'goal', sourceText: run.goal, minCount: 1, source: 'original-goal', required: true }],
    receipts: Array.from({ length: 8 }, (_, i) => ({ id: id + '-receipt-' + i, round: i + 1, status: 'invalid', model: 'offline::fixed-chat', startedAt: i + 1, finishedAt: i + 2, estimatedCost: 0, request: { system: '离线性能用例', user: receiptPayload } })),
    toolReceipts: [], coverage: [], reworkCount: 0, reworkedTaskIds: [], createdAt: 1, updatedAt: 2,
  };
  return run;
};
async function setup(runs = [goalRun('focused'), goalRun('untouched')]) {
  const disk = memoryDisk({ 'agent-runtime.json': runs }), store = await actualStore(disk);
  store.configureAgentLedgerBoards(async () => ({ openBoardIds: ['open'], archivedBoardIds: [], protected: false }));
  await store.loadAgentRuns();
  // 恢复会把待执行目标暂停并补计时；先保存这个真实恢复边界，再注入写入故障。
  await store.changeAgentRuns(runs => runs);
  disk.resetTrace();
  return { disk, store };
}
async function check(name, fn) {
  const start = performance.now();
  try { await fn(); rows.push({ name, status: 'PASS', elapsedMs: performance.now() - start }); console.log('PASS ' + name); }
  catch (error) { rows.push({ name, status: 'FAIL', elapsedMs: performance.now() - start, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}

await check('单目标更新只隔离一次大记录，其他目标沿用已经核验的对象', async () => {
  const { store, disk } = await setup(), untouched = store.getAgentRun('untouched');
  const originalClone = globalThis.structuredClone, counts = { focused: 0, untouched: 0 };
  globalThis.structuredClone = function (value, options) {
    if (value?.goalSupervisor?.enabled && value.id in counts) counts[value.id]++;
    return originalClone(value, options);
  };
  const started = performance.now();
  try { await store.changeAgentRun('focused', run => ({ ...run, updatedAt: run.updatedAt + 1 })); }
  finally { globalThis.structuredClone = originalClone; }
  const elapsedMs = performance.now() - started;
  timings.push({ hotspot: 'changeAgentRun', elapsedMs, rootClones: counts, goalSupervisorChars: JSON.stringify(untouched.goalSupervisor).length, writtenBytes: disk.writeBytes });
  assert.ok(store.getAgentRun('untouched') === untouched, '没有改动的目标必须保留引用，不重复隔离和逐目标校验');
  assert.equal(counts.focused, 1, '当前目标只做一次完整隔离');
  assert.equal(counts.untouched, 0, '其他目标不做完整隔离');
  assert.ok(bytes(disk.files.get('agent-runtime.json')) === bytes(store.useAgentRuns.getState().runs), '内存与主文件内容一致');
  store.validateAgentRunRecords(clone(disk.files.get('agent-runtime.json')));
});

await check('非法原地修改仍拒绝，并保留 live 与磁盘原文', async () => {
  const { store, disk } = await setup(), liveBefore = bytes(store.useAgentRuns.getState().runs), diskBefore = bytes(disk.snapshot());
  await assert.rejects(store.changeAgentRun('focused', run => { run.goalSupervisor.receipts[0].request.user = '篡改旧请求'; return run; }), /终态|改写|来源/);
  assert.ok(bytes(store.useAgentRuns.getState().runs) === liveBefore, '非法更新不修改内存');
  assert.ok(bytes(disk.snapshot()) === diskBefore, '非法更新不修改磁盘');
  await assert.rejects(store.changeAgentRuns(runs => { runs[0].goalSupervisor.receipts[0].request.user = '通用入口篡改'; return runs; }), /终态|改写|来源/);
  assert.ok(bytes(store.useAgentRuns.getState().runs) === liveBefore, '通用非法更新不修改内存');
  assert.ok(bytes(disk.snapshot()) === diskBefore, '通用非法更新不修改磁盘');
});

await check('主文件保存失败不公开新状态，backup 保留上一份有效记录', async () => {
  const { store, disk } = await setup(), previous = clone(store.useAgentRuns.getState().runs);
  disk.setHook(event => { if (event.operation === 'before-save' && event.file === 'agent-runtime.json') throw Error('隔离磁盘主文件写入失败'); });
  await assert.rejects(store.changeAgentRun('focused', run => ({ ...run, summary: '写入失败的新说明' })), /主文件写入失败/);
  assert.ok(bytes(store.useAgentRuns.getState().runs) === bytes(previous), '主文件失败不发布内存状态');
  assert.ok(bytes(disk.files.get('agent-runtime.json')) === bytes(previous), '主文件失败保留旧主文件');
  assert.ok(bytes(disk.files.get('agent-runtime.backup.json')) === bytes(previous), '主文件失败保留有效备份');
  disk.setHook(undefined);
  await store.changeAgentRun('focused', run => ({ ...run, summary: '失败后继续保存' }));
  assert.equal(store.getAgentRun('focused').summary, '失败后继续保存');
  assert.equal(disk.files.get('agent-runtime.json')[0].summary, '失败后继续保存');
});

await check('backup 保存失败阻止主文件和 live 更新', async () => {
  const { store, disk } = await setup(), previous = bytes(store.useAgentRuns.getState().runs), diskBefore = bytes(disk.snapshot());
  disk.setHook(event => { if (event.operation === 'before-save' && event.file === 'agent-runtime.backup.json') throw Error('隔离磁盘备份写入失败'); });
  await assert.rejects(store.changeAgentRun('focused', run => ({ ...run, summary: '备份失败的新说明' })), /备份写入失败/);
  assert.ok(bytes(store.useAgentRuns.getState().runs) === previous, '备份失败不发布内存状态');
  assert.ok(bytes(disk.snapshot()) === diskBefore, '备份失败不修改磁盘');
});

await check('连续排队更新不丢事件，通用入口仍拒绝全局重复节点归属', async () => {
  const { store, disk } = await setup();
  const nextEvent = index => run => ({ ...run, events: [...run.events, { id: 'queued-' + index, at: index + 10, type: 'control', message: '保留排队更新 ' + index }] });
  await Promise.all(Array.from({ length: 8 }, (_, i) => store.changeAgentRun('focused', nextEvent(i))));
  assert.deepEqual(store.getAgentRun('focused').events.slice(1).map(e => e.id), Array.from({ length: 8 }, (_, i) => 'queued-' + i));
  assert.ok(bytes(disk.files.get('agent-runtime.json')) === bytes(store.useAgentRuns.getState().runs), '排队更新全部保存到主文件');
  const task = id => ({ id: 'note', goal: '记录已保存内容', kind: 'note', data: { text: '离线记录' }, dependsOn: [], inputs: [], agent: 'quality', skills: [], priority: 50, nodeId: id, status: 'succeeded', attempts: [], outputAssetIds: [], quality: [] });
  const before = bytes(disk.snapshot());
  await assert.rejects(store.changeAgentRuns(runs => runs.map(run => ({ ...run, tasks: [task('same-node')] }))), /同一画布节点|认领/);
  assert.ok(bytes(disk.snapshot()) === before, '重复节点不写盘');
  await store.changeAgentRuns(runs => runs.map(run => ({ ...run, tasks: [task(run.id + '-node')] })));
  const scopedBefore = bytes(disk.snapshot()), peer = store.getAgentRun('untouched');
  await assert.rejects(store.changeAgentRun('focused', run => ({ ...run, tasks: run.tasks.map(t => ({ ...t, nodeId: 'untouched-node' })) })), /同一画布节点|认领/);
  assert.ok(store.getAgentRun('untouched') === peer, '拒绝失败仍保留其他目标引用');
  assert.ok(bytes(disk.snapshot()) === scopedBefore, '复用其他目标的校验也不得绕过全局节点归属');
  const damaged = clone(store.useAgentRuns.getState().runs);
  damaged[1].limits.maxParallel = 0;
  assert.throws(() => store.validateAgentRunRecords(damaged), /运行限制无效/);
});

const result = { status: rows.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', tests: rows, timings, modelCalls: 0, networkCalls: 0, userDataReads: 0 };
await fs.writeFile(path.join(evidence, 'run-store-result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ status: result.status, tests: rows.length, failed: rows.filter(row => row.status === 'FAIL').length, timings }));
if (result.status !== 'PASS') process.exitCode = 1;
