// 107 个热任务、92 个已删除画布任务；真实 Store 和 G 盘 JSON，仅测持久化数据量。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { actualColdStorage, actualStore, memoryDisk, fixtureRun, boardState, bytes } from './test-agent-cold-storage.mjs';

const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-ledgerfix/benchmark');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledgerfix/benchmark');
assert.ok(cache.startsWith(path.resolve('work') + path.sep), '基准缓存必须留在本工作区 G 盘');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
const folder = await fs.mkdtemp(path.join(cache, 'orphan-bytes-'));
const local = file => { const target = path.resolve(folder, file); assert.equal(path.dirname(target), folder, '只读写本次隔离目录的直接文件'); return target; };
const HOT = 'agent-runtime.json', INDEX = 'agent-runtime-archive.json';
const deletedIds = Array.from({ length: 60 }, (_, i) => 'deleted-' + i), openIds = Array.from({ length: 15 }, (_, i) => 'open-' + i), closedIds = Array.from({ length: 6 }, (_, i) => 'history-' + i);
const runs = Array.from({ length: 107 }, (_, i) => ({ ...fixtureRun('run-' + i, i < 92 ? deletedIds[i % 60] : openIds[i - 92]), elapsedMs: 0 }));
const structuralBytes = Buffer.byteLength(JSON.stringify(runs.slice(0, 92)));
const padding = Math.floor((7_600_000 - structuralBytes) / 92);
for (const run of runs) run.events[0].message = 'x'.repeat(padding);
const orphanJsonBytes = Buffer.byteLength(JSON.stringify(runs.slice(0, 92)));
assert.ok(Math.abs(orphanJsonBytes - 7_600_000) < 20_000);
const histories = closedIds.map((id, i) => ({ ...fixtureRun('history-run-' + i, id), elapsedMs: 0 }));
const seed = memoryDisk({ [HOT]: [...histories, ...runs] }), api = await actualColdStorage();
await api.createAgentColdStorage(seed.port).initialize([...histories, ...runs], boardState([...openIds, ...deletedIds], closedIds));
for (const file of [INDEX, 'agent-runtime-archive.backup.json']) {
  const index = structuredClone(seed.files.get(INDEX)); delete index.orphanSweepVersion; delete index.preOrphanBackupFile;
  seed.files.set(file, index);
}
let writeCount = 0, writtenBytes = 0;
const reset = () => { writeCount = 0; writtenBytes = 0; };
const disk = {
  async load(file) { try { return { ok: true, value: JSON.parse(await fs.readFile(local(file), 'utf8')).v1 }; } catch (error) { return error.code === 'ENOENT' ? { ok: true, value: null } : { ok: false, reason: String(error) }; } },
  async save(file, value) { const text = JSON.stringify({ v1: value }); await fs.writeFile(local(file), text); writeCount++; writtenBytes += Buffer.byteLength(text); },
  async release() {}, now: () => 1794268800000,
};
const sources = await Promise.all(['src/core/agentRuntime/coldStorage.ts', 'src/core/agentRuntime/store.ts', 'scripts/bench-agent-cold-storage-orphans.mjs'].map(async file => ({ path: file, sha256: createHash('sha256').update(await fs.readFile(file)).digest('hex') })));
try {
  for (const [file, value] of seed.files) await disk.save(file, value);
  // 前态使用相同完整 Store/校验器的独立入口，未装配画布宿主，保留未整理的 107 条热记录。
  // 这只测迁移前后同一次普通更新的真实字节数，不宣称复现旧软件的启动算法或延迟。
  const beforeStore = await actualStore({ port: disk }); await beforeStore.loadAgentRuns();
  assert.equal(beforeStore.useAgentRuns.getState().runs.length, 107);
  const beforeBytes = (await fs.stat(local(HOT))).size;
  const change = current => current.map(run => run.id === 'run-92' ? { ...run, summary: '合成基准的一次普通更新' } : run);
  reset(); await beforeStore.changeAgentRuns(change);
  const before = { hotRuns: 107, hotFileBytes: beforeBytes, writesPerChange: writeCount, bytesPerChange: writtenBytes };
  assert.equal(writeCount, 2, '备份和主文件都必须写入');
  await disk.save(HOT, runs);
  const afterStore = await actualStore({ port: disk }); afterStore.configureAgentLedgerBoards(async () => boardState(openIds, closedIds));
  reset(); const started = performance.now(); await afterStore.loadAgentRuns();
  const migration = { durationMs: performance.now() - started, writes: writeCount, writtenBytes };
  assert.equal(afterStore.useAgentRuns.getState().runs.length, 15);
  const index = (await disk.load(INDEX)).value, diagnostics = afterStore.getAgentArchiveDiagnostics();
  assert.deepEqual(diagnostics, { orphanSweepVersion: 1, archivedBoards: 66, archivedRuns: 98, deletedBoards: 60, deletedRuns: 92 });
  assert.equal(bytes((await disk.load(index.preOrphanBackupFile)).value), bytes(runs));
  for (const id of deletedIds) {
    const entry = index.boards[id], payload = (await disk.load(entry.file)).value;
    assert.equal(entry.deleted, true); assert.equal(payload.deleted, true);
    assert.deepEqual(payload.runs.map(row => row.json), runs.filter(run => run.boardId === id).map(api.serializeAgentRun));
  }
  const afterBytes = (await fs.stat(local(HOT))).size;
  reset(); await afterStore.changeAgentRuns(change);
  const after = { hotRuns: 15, hotFileBytes: afterBytes, writesPerChange: writeCount, bytesPerChange: writtenBytes, indexFileBytes: (await fs.stat(local(INDEX))).size };
  assert.equal(writeCount, 2, '迁移后普通写入守卫不能减少');
  reset(); const restart = await actualStore({ port: disk }); restart.configureAgentLedgerBoards(async () => boardState(openIds, closedIds)); await restart.loadAgentRuns();
  assert.equal(writeCount, 0, '稳定启动不重新迁移或备份');
  const result = { status: 'PASS', exitCode: 0, command: 'node scripts/bench-agent-cold-storage-orphans.mjs', scope: '相同完整任务 Store、原校验器、G盘JSON介质；前态不装配画布宿主以保留未迁移热文件。仅比较文件字节与普通更新写入量，非旧启动算法、原生文件系统或整体性能验收。', dataset: { hotRuns: 107, orphanRuns: 92, orphanBoards: 60, openRuns: 15, alreadyColdHistoryRuns: 6, orphanJsonBytes, payload: '仅普通事件说明等量填充，不伪造真实收费或请求' }, before, after, migration, diagnostics, reductions: { hotFilePercent: (1 - after.hotFileBytes / before.hotFileBytes) * 100, updateWritesPercent: (1 - after.bytesPerChange / before.bytesPerChange) * 100 }, sources, modelCalls: 0, networkCalls: 0 };
  await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  const relative = path.relative(cache, folder), realFolder = await fs.realpath(folder);
  assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert.equal(realFolder, folder, '清理前核实真实绝对目录，不能跟随链接点');
  await fs.rm(folder, { recursive: true, force: true });
}
