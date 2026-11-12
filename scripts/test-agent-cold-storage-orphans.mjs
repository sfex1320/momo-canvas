// 真实迁移和完整任务 Store；介质故障只注入隔离内存盘，不读取用户数据。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { actualColdStorage, actualStore, memoryDisk, fixtureRun, boardState, clone, bytes } from './test-agent-cold-storage.mjs';

const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledgerfix/orphans');
await mkdir(evidence, { recursive: true });
const HOT = 'agent-runtime.json', INDEX = 'agent-runtime-archive.json', INDEX_BACKUP = 'agent-runtime-archive.backup.json';
const api = await actualColdStorage(), serialize = api.serializeAgentRun;
const live = { ...fixtureRun('live-run', 'open'), elapsedMs: 0 };
const history = fixtureRun('history-run', 'closed');
const orphans = ['deleted-a', '已删除/画布 🧾', 'deleted-a'].map((id, i) => fixtureRun('orphan-' + i, id));
const original = [orphans[0], live, orphans[1], history, orphans[2]];
const currentHot = original.filter(run => run !== history);
const isPreOrphan = file => /^agent-runtime\.pre-orphan-.+\.json$/.test(file);
const isPayload = file => /^agent-runtime-archive-board-.+\.json$/.test(file);
const checks = [], boundaries = [];
async function test(name, work) {
  try { await work(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
function assertArchived(disk, manager, hot) {
  assert.deepEqual(hot.map(run => run.id), [live.id]);
  assert.equal(serialize(hot[0]), serialize(live));
  const index = disk.files.get(INDEX);
  assert.equal(index.migrated, true); assert.equal(index.orphanSweepVersion, 1);
  assert.equal(index.pending, undefined); assert.equal(index.hotWrite, undefined);
  assert.equal(index.boards.closed.deleted, false); assert.equal(manager.counts().closed, 1);
  for (const orphan of orphans) {
    const entry = index.boards[orphan.boardId], payload = disk.files.get(entry.file);
    assert.equal(entry.deleted, true); assert.equal(payload.deleted, true);
    assert.equal(payload.runs.find(row => row.id === orphan.id)?.json, serialize(orphan));
    assert.equal(manager.findClosedRun(orphan.id), orphan.boardId);
  }
}
async function legacyDisk() {
  // 用真实通道生成历史画布的冷文件，再仅去掉新版字段，复现 migrated:true 的旧索引。
  const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port);
  await manager.initialize(clone(original), boardState(['open', ...orphans.map(run => run.boardId)], ['closed']));
  for (const name of [INDEX, INDEX_BACKUP]) {
    const index = clone(disk.files.get(INDEX));
    delete index.orphanSweepVersion; delete index.preOrphanBackupFile;
    disk.files.set(name, index);
  }
  disk.resetTrace(); return disk;
}
function assertSupplementBackup(disk) {
  const backup = disk.files.get(INDEX).preOrphanBackupFile;
  assert.ok(isPreOrphan(backup), '旧 migrated 账本必须记录独立的补扫前备份');
  assert.equal(bytes(disk.files.get(backup)), bytes(currentHot), '补扫备份必须保留整个原热文件，不能缩水');
  assert.equal([...disk.files.keys()].filter(isPreOrphan).length, 1);
}

await test('首次升级包含孤儿：历史与已删除画布一起收起，单条 JSON 和归属完整保留', async () => {
  const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port);
  const hot = await manager.initialize(clone(original), boardState()); assertArchived(disk, manager, hot);
  const index = disk.files.get(INDEX);
  assert.equal(bytes(disk.files.get(index.preColdBackupFile)), bytes(original));
  assert.equal([...disk.files.keys()].filter(isPreOrphan).length, 0, '首次迁移已有完整升级前备份');
  for (const boardId of new Set(orphans.map(run => run.boardId))) await assert.rejects(manager.restore(hot, boardId), /彻底删除/);
});
await test('旧 migrated 索引补扫前独立备份；不重迁历史，也不读取历史任务正文', async () => {
  const disk = await legacyDisk(), before = disk.snapshot(), manager = api.createAgentColdStorage(disk.port);
  const oldHistory = before[INDEX].boards.closed, hot = await manager.initialize(clone(currentHot), boardState());
  assertArchived(disk, manager, hot); assertSupplementBackup(disk);
  assert.equal(bytes(disk.files.get(INDEX).boards.closed), bytes(oldHistory));
  assert.equal(bytes(disk.files.get(oldHistory.file)), bytes(before[oldHistory.file]));
  assert.equal(disk.trace.some(event => event.file === oldHistory.file), false);
  assert.equal(disk.trace.some(event => event.operation === 'before-save' && /pre-cold/.test(event.file)), false);
  const backup = disk.files.get(INDEX).preOrphanBackupFile;
  const wroteBackup = disk.trace.findIndex(event => event.operation === 'after-save' && event.file === backup);
  const verified = disk.trace.findIndex((event, i) => i > wroteBackup && event.operation === 'load' && event.file === backup);
  const moved = disk.trace.findIndex(event => event.operation === 'before-save' && (isPayload(event.file) || event.file === HOT));
  assert.ok(verified >= 0 && moved > verified, '备份必须先写入并读回核验，再开始补扫');
  assert.ok(disk.logs.some(message => message.includes('已删除') && message.includes('3')), '开发诊断能看到此次处理的记录总数');
});
await test('补扫完成后重复启动幂等：不再备份、不再写盘、不读取稳定冷正文', async () => {
  const disk = await legacyDisk(); await api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boardState());
  const before = bytes(disk.snapshot());
  for (let i = 0; i < 3; i++) {
    disk.resetTrace(); const manager = api.createAgentColdStorage(disk.port);
    assertArchived(disk, manager, await manager.initialize(clone(disk.files.get(HOT)), boardState()));
    assert.equal(disk.trace.some(event => event.operation === 'before-save' || isPayload(event.file)), false);
    assert.equal(bytes(disk.snapshot()), before);
  }
});
await test('旧版无孤儿也只补扫一次，备份仍是本次完整热文件', async () => {
  const disk = memoryDisk({ [HOT]: [live], [INDEX]: { schemaVersion: 1, migrated: true, boards: {} } });
  await api.createAgentColdStorage(disk.port).initialize([clone(live)], boardState());
  const index = disk.files.get(INDEX); assert.equal(index.orphanSweepVersion, 1);
  assert.equal(bytes(disk.files.get(index.preOrphanBackupFile)), bytes([live]));
  disk.resetTrace(); await api.createAgentColdStorage(disk.port).initialize([clone(live)], boardState());
  assert.equal(disk.trace.some(event => event.operation === 'before-save'), false);
});
await test('旧 migrated 账本遇保护模式或未装配画布宿主时不读索引、不补扫、不设完成标记', async () => {
  for (const boards of [{ ...boardState(), protected: true }, undefined]) {
    const disk = await legacyDisk(), before = bytes(disk.snapshot());
    const hot = await api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boards);
    assert.equal(bytes(hot), bytes(currentHot)); assert.equal(bytes(disk.snapshot()), before); assert.equal(disk.trace.length, 0);
  }
});
for (const failure of ['write', 'read', 'mismatch']) await test('补扫备份' + failure + '失败时保留所有热记录并拒绝设完成标记', async () => {
  const disk = await legacyDisk(); let wrote = false;
  disk.setHook(event => {
    if (!isPreOrphan(event.file)) return;
    if (event.operation === 'before-save' && failure === 'write') throw Error('模拟备份写失败');
    if (event.operation === 'after-save') wrote = true;
    if (wrote && event.operation === 'load' && failure === 'read') return { ok: false, reason: '模拟备份读回失败' };
    if (wrote && event.operation === 'load' && failure === 'mismatch') return { ok: true, value: [] };
  });
  await assert.rejects(api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boardState()));
  assert.equal(bytes(disk.files.get(HOT)), bytes(currentHot)); assert.equal(disk.files.get(INDEX).orphanSweepVersion, undefined);
  assert.equal(disk.trace.some(event => event.operation === 'before-save' && isPayload(event.file)), false);
});
await test('补扫备份名称冲突另存，已有不同内容的证据不覆盖', async () => {
  const disk = await legacyDisk(), date = new Date(disk.port.now()).toISOString().replace(/[:.]/g, '-');
  const occupied = 'agent-runtime.pre-orphan-' + date + '.json'; disk.files.set(occupied, [live]);
  await api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boardState());
  assert.equal(bytes(disk.files.get(occupied)), bytes([live]));
  const backup = disk.files.get(INDEX).preOrphanBackupFile; assert.notEqual(backup, occupied);
  assert.equal(bytes(disk.files.get(backup)), bytes(currentHot));
});
for (const point of ['before-save', 'after-save', 'readback']) await test('孤儿补扫每个' + point + '边界中断后重载收敛，完整备份与历史保持原样', async () => {
  const seed = await legacyDisk(), before = seed.snapshot(), historyFile = before[INDEX].boards.closed.file;
  const reference = memoryDisk(before); await api.createAgentColdStorage(reference.port).initialize(clone(currentHot), boardState());
  const saves = reference.trace.filter(event => event.operation === 'after-save').length; assert.ok(saves >= 10);
  for (let failure = 1; failure <= saves; failure++) {
    const disk = memoryDisk(before); let seen = 0, waiting;
    disk.setHook(event => {
      if (point === 'readback' && event.operation === 'after-save') waiting = event.file;
      const match = point === 'readback' ? event.operation === 'load' && event.file === waiting : event.operation === point;
      if (!match) return;
      waiting = undefined;
      if (++seen === failure) throw Error('模拟补扫进程中断');
    });
    await assert.rejects(api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boardState()), /模拟补扫进程中断/);
    disk.setHook(undefined);
    const manager = api.createAgentColdStorage(disk.port), hot = await manager.initialize(clone(disk.files.get(HOT)), boardState());
    assertArchived(disk, manager, hot); assertSupplementBackup(disk);
    assert.equal(bytes(disk.files.get(historyFile)), bytes(before[historyFile]));
    const backup = before[INDEX].preColdBackupFile;
    assert.equal(bytes(disk.files.get(backup)), bytes(before[backup]));
    disk.resetTrace(); await api.createAgentColdStorage(disk.port).initialize(clone(hot), boardState());
    assert.equal(disk.trace.some(event => event.operation === 'before-save'), false);
  }
  boundaries.push({ point, stages: saves, recovered: saves });
});
await test('首次迁移孤儿时每个写后边界中断，原完整升级备份仍可追溯', async () => {
  const reference = memoryDisk({ [HOT]: original });
  await api.createAgentColdStorage(reference.port).initialize(clone(original), boardState());
  const saves = reference.trace.filter(event => event.operation === 'after-save').length;
  for (let failure = 1; failure <= saves; failure++) {
    const disk = memoryDisk({ [HOT]: original }); let seen = 0;
    disk.setHook(event => { if (event.operation === 'after-save' && ++seen === failure) throw Error('模拟首次迁移中断'); });
    await assert.rejects(api.createAgentColdStorage(disk.port).initialize(clone(original), boardState()), /模拟首次迁移中断/);
    disk.setHook(undefined); const manager = api.createAgentColdStorage(disk.port);
    assertArchived(disk, manager, await manager.initialize(clone(disk.files.get(HOT)), boardState()));
    const index = disk.files.get(INDEX);
    assert.equal(bytes(disk.files.get(index.preColdBackupFile)), bytes(original));
    assert.equal([...disk.files.keys()].filter(isPreOrphan).length, 0);
  }
  boundaries.push({ point: 'fresh-after-save', stages: saves, recovered: saves });
});
await test('补扫每次主索引提交后丢失或损坏，回退上一份索引仍能完成且不覆盖完整备份', async () => {
  const seed = await legacyDisk(), snapshots = [];
  seed.setHook((event, disk) => { if (event.operation === 'after-save' && event.file === INDEX) snapshots.push(disk.snapshot()); });
  await api.createAgentColdStorage(seed.port).initialize(clone(currentHot), boardState());
  for (const snapshot of snapshots) for (const damage of ['missing', 'invalid']) {
    const disk = memoryDisk(snapshot);
    if (damage === 'missing') disk.files.delete(INDEX); else disk.files.set(INDEX, { damaged: true });
    const manager = api.createAgentColdStorage(disk.port);
    assertArchived(disk, manager, await manager.initialize(clone(disk.files.get(HOT)), boardState()));
    assertSupplementBackup(disk);
  }
  boundaries.push({ point: 'index-fallback', stages: snapshots.length * 2, recovered: snapshots.length * 2 });
});
await test('版本完成仍保留日常归属核对，后续删除中断遗留的热任务继续安全收起', async () => {
  const disk = await legacyDisk(); await api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boardState());
  const backup = disk.files.get(INDEX).preOrphanBackupFile, originalBackup = bytes(disk.files.get(backup));
  const late = fixtureRun('late-orphan', 'deleted-after-sweep'); disk.files.set(HOT, [live, late]); disk.resetTrace();
  const manager = api.createAgentColdStorage(disk.port), hot = await manager.initialize([clone(live), clone(late)], boardState());
  assert.deepEqual(hot.map(run => run.id), [live.id]);
  const entry = disk.files.get(INDEX).boards[late.boardId]; assert.equal(entry.deleted, true);
  assert.equal(disk.files.get(entry.file).runs[0].json, serialize(late));
  assert.equal(bytes(disk.files.get(backup)), originalBackup);
  assert.equal(disk.trace.some(event => event.operation === 'before-save' && isPreOrphan(event.file)), false);
});
for (const damage of ['missing', 'unreadable']) await test('补扫热写后' + damage + '：完整 Store 仅凭迁移证明恢复，打开画布不丢', async () => {
  const disk = await legacyDisk();
  disk.setHook(event => {
    if (event.operation !== 'after-save' || event.file !== HOT) return;
    if (damage === 'missing') disk.files.delete(HOT); else disk.files.set(HOT, { damaged: true });
    throw Error('模拟热写后中断');
  });
  const first = await actualStore({ port: disk.port }); first.configureAgentLedgerBoards(async () => boardState());
  await assert.rejects(first.loadAgentRuns(), /模拟热写后中断/); assert.equal(first.useAgentRuns.getState().loaded, false);
  disk.setHook(undefined);
  const port = { ...disk.port, load: file => file === HOT && disk.files.get(HOT)?.damaged ? Promise.resolve({ ok: false, reason: '模拟损坏主文件' }) : disk.port.load(file) };
  const restarted = await actualStore({ port }); restarted.configureAgentLedgerBoards(async () => boardState()); await restarted.loadAgentRuns();
  assert.deepEqual(restarted.useAgentRuns.getState().runs.map(run => run.id), [live.id]);
  assert.equal(serialize(restarted.getAgentRun(live.id)), serialize(live)); assertSupplementBackup(disk);
});
await test('未来或损坏的补扫版本和备份路径不能被当成已完成，原记录不覆盖', async () => {
  for (const patch of [{ orphanSweepVersion: 2 }, { orphanSweepVersion: '1' }, { orphanSweepVersion: null }, { preOrphanBackupFile: '../outside.json' }]) {
    const disk = await legacyDisk(), index = { ...disk.files.get(INDEX), ...patch };
    disk.files.set(INDEX, clone(index)); disk.files.set(INDEX_BACKUP, clone(index)); const before = bytes(disk.snapshot());
    await assert.rejects(api.createAgentColdStorage(disk.port).initialize(clone(currentHot), boardState()));
    assert.equal(bytes(disk.snapshot()), before);
  }
});
await test('开发诊断可追溯已删除画布总数，费用和原调用逐字节保留且重复认领仍被拒绝', async () => {
  const disk = memoryDisk({ [HOT]: [] }), builder = await actualStore({ port: disk.port });
  const run = { ...fixtureRun('paid-orphan', 'deleted-paid'), applied: true, elapsedMs: 0 };
  const task = { id: 'task-paid', nodeId: 'node-paid', kind: 'imageGen', goal: '保留原调用', data: { prompt: '保存记录', count: 1 }, agent: 'production', skills: [], dependsOn: [], inputs: [], status: 'succeeded', outputAssetIds: ['asset-paid'], quality: [], attempts: [{ id: 'attempt-paid', status: 'done', signature: 'saved-signature', estimatedCost: 1.25, startedAt: 1, finishedAt: 2, assetIds: ['asset-paid'] }] };
  run.tasks = [task];
  const receipt = { schemaVersion: 1, id: 'original-record', revision: 3, state: 'complete', requestSha256: 'a'.repeat(64), threadId: 'saved-thread', turnId: 'saved-turn', scope: { runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: task.attempts[0].id, inputSignature: 'b'.repeat(64) }, outputs: [{ itemId: 'image-item', sha256: 'c'.repeat(64) }] };
  task.attempts[0].codexOriginalReceipt = builder.agentCodexReceipt(run, task, receipt, ['asset-paid']);
  builder.validateAgentRunRecords([run]);
  disk.files.set(HOT, [run, live, history]); disk.files.set(INDEX, { schemaVersion: 1, migrated: true, boards: {} });
  const store = await actualStore({ port: disk.port }); store.configureAgentLedgerBoards(async () => boardState()); await store.loadAgentRuns();
  const index = disk.files.get(INDEX), payload = disk.files.get(index.boards[run.boardId].file);
  assert.equal(payload.runs[0].json, serialize(run)); assert.equal(JSON.parse(payload.runs[0].json).tasks[0].attempts[0].estimatedCost, 1.25);
  assert.deepEqual(store.getAgentArchiveDiagnostics(), { orphanSweepVersion: 1, archivedBoards: 2, archivedRuns: 2, deletedBoards: 1, deletedRuns: 1 });
  assert.deepEqual(store.useAgentRunArchives.getState().counts, { 'deleted-paid': 1, closed: 1 });
  assert.deepEqual(store.useAgentRuns.getState().runs.map(run => run.id), [live.id]);
  const duplicate = clone(run); duplicate.id = 'new-run'; duplicate.boardId = 'open';
  assert.throws(() => store.assertAgentArchivedRunClaims([duplicate]), /Codex|认领/);
});

const result = { status: checks.every(check => check.passed) ? 'PASS' : 'FAIL', passed: checks.filter(check => check.passed).length, failed: checks.filter(check => !check.passed).length, checks, boundaries, modelCalls: 0, networkCalls: 0 };
await writeFile(join(evidence, 'results.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ...result, checks: undefined })); if (result.failed) process.exitCode = 1;
