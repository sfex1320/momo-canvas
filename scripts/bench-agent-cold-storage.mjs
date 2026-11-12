// 同规模合成数据；完整948e1d76/当前Store，隔离的G盘JSON文件，无用户数据。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { actualStore, fixtureRun, boardState } from './test-agent-cold-storage.mjs';

const root = process.cwd(), base = path.resolve('work/build-cache/p19-ledger/core');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledger/core');
await fs.mkdir(base, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
const folder = await fs.mkdtemp(path.join(base, 'benchmark-'));
const inside = file => { const actual = path.resolve(folder, file); if (!actual.startsWith(folder + path.sep)) throw Error('基准文件越出本用例目录'); return actual; };
const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const HOT = 'agent-runtime.json';
const openIds = Array.from({ length: 15 }, (_, i) => 'open-' + i), closedIds = Array.from({ length: 14 }, (_, i) => 'closed-' + i);
const runCount = 128, closedCount = 113, targetBytes = 14_100_000;
const runs = Array.from({ length: runCount }, (_, i) => fixtureRun('run-' + i, i < closedCount ? closedIds[i % closedIds.length] : openIds[i - closedCount]));
const structuralBytes = Buffer.byteLength(JSON.stringify(runs)), padLength = Math.floor((targetBytes - structuralBytes) / runCount);
// 使用正常事件说明填充数据，满足原Store全部校验；不构造未经验证的调用、收费或凭证。
for (const [i, run] of runs.entries()) run.events[0].message = 'Synthetic immutable evidence ' + String(i).padStart(3, '0') + ': ' + 'x'.repeat(padLength);
const originalBytes = Buffer.byteLength(JSON.stringify(runs));
assert.ok(originalBytes >= 14_000_000 && originalBytes <= 14_200_000);

function diskIn(name) {
  const dir = inside(name); let writes = 0, writtenBytes = 0, reads = 0;
  const filePath = file => { const target = path.resolve(dir, file); if (!target.startsWith(dir + path.sep)) throw Error('基准持久文件越界'); return target; };
  return {
    dir,
    stats: () => ({ writes, writtenBytes, reads }),
    reset() { writes = 0; writtenBytes = 0; reads = 0; },
    async seed(file, value) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(filePath(file), JSON.stringify({ v1: value })); },
    port: {
      async load(file) { reads++; try { return { ok: true, value: JSON.parse(await fs.readFile(filePath(file), 'utf8')).v1 ?? null }; } catch (error) { if (error.code === 'ENOENT') return { ok: true, value: null }; return { ok: false, reason: String(error) }; } },
      async save(file, value) { const text = JSON.stringify({ v1: value }); await fs.writeFile(filePath(file), text); writes++; writtenBytes += Buffer.byteLength(text); },
      async release() {},
      now: () => 1794268800000,
    },
  };
}
const samples = [], rounds = 5;
try {
  // 先完成一次迁移，后续稳态启动不把一次性整理时间混入；它单独报告。
  const migrationDisk = diskIn('migration'); await migrationDisk.seed(HOT, runs);
  const migrationStore = await actualStore({ port: migrationDisk.port });
  migrationStore.configureAgentLedgerBoards(async () => boardState(openIds, closedIds));
  migrationDisk.reset(); const migrationStart = performance.now(); await migrationStore.loadAgentRuns(); const migrationMs = performance.now() - migrationStart, migrationWrites = migrationDisk.stats();
  assert.equal(migrationStore.useAgentRuns.getState().runs.length, 15);
  for (let round = 0; round < rounds; round++) {
    for (const kind of round % 2 ? ['after', 'before'] : ['before', 'after']) {
      const disk = kind === 'after' ? migrationDisk : diskIn('before-' + round);
      if (kind === 'before') await disk.seed(HOT, runs);
      const store = await actualStore({ port: disk.port }, { baseline: kind === 'before' });
      if (kind === 'after') store.configureAgentLedgerBoards(async () => boardState(openIds, closedIds));
      disk.reset(); const loadStart = performance.now(); await store.loadAgentRuns(); const startupMs = performance.now() - loadStart;
      const loaded = store.useAgentRuns.getState().runs, inMemoryLedgerBytes = Buffer.byteLength(JSON.stringify(loaded));
      const archiveIndex = kind === 'after' ? (await disk.port.load('agent-runtime-archive.json')).value : null;
      const archiveIndexBytes = archiveIndex ? Buffer.byteLength(JSON.stringify(archiveIndex)) : 0;
      const totalLedgerBytes = inMemoryLedgerBytes + archiveIndexBytes;
      assert.equal(loaded.length, kind === 'before' ? 128 : 15);
      disk.reset(); const changeStart = performance.now();
      await store.changeAgentRuns(current => current.map(run => run.id === 'run-113' ? { ...run, summary: '本次单步说明更新-' + round } : run));
      const changeMs = performance.now() - changeStart, metrics = disk.stats();
      const row = { round: round + 1, kind, startupMs, changeMs, inMemoryLedgerBytes, archiveIndexBytes, totalLedgerBytes, inMemoryRuns: loaded.length, ...metrics };
      assert.equal(row.writes, 2, '普通change仍是备份+主文件两次写入，不能省略保护来提速');
      samples.push(row); console.log(JSON.stringify(row));
    }
  }
  const summarize = kind => {
    const selected = samples.filter(s => s.kind === kind);
    return { startupMs: median(selected.map(s => s.startupMs)), changeMs: median(selected.map(s => s.changeMs)), writtenBytes: median(selected.map(s => s.writtenBytes)), inMemoryLedgerBytes: median(selected.map(s => s.inMemoryLedgerBytes)), archiveIndexBytes: median(selected.map(s => s.archiveIndexBytes)), totalLedgerBytes: median(selected.map(s => s.totalLedgerBytes)), inMemoryRuns: selected[0].inMemoryRuns, rounds: selected.length };
  };
  const before = summarize('before'), after = summarize('after');
  const result = {
    at: new Date().toISOString(), baseline: '948e1d76', scope: '合成128run；完整真实Store/原校验/恢复/单步change，G盘隔离JSON文件。非App冷启动或操作系统RSS。',
    command: 'node scripts/bench-agent-cold-storage.mjs', exitCode: 0, measurement: process.env.MOMO_QA_BENCH_IDLE === '1' ? '根端预留空闲窗口；基线/构建/浏览器/家族回归均未并行执行' : '执行方未声明独占空闲窗口',
    dataset: { runs: runCount, closedRuns: closedCount, openRuns: 15, closedBoards: closedIds.length, openBoards: openIds.length, jsonBytes: originalBytes, distribution: '各run正常事件说明等量填充，未伪造收费/调用凭证；128run全部通过原Store校验' },
    sources: await Promise.all(['src/core/agentRuntime/store.ts', 'src/core/agentRuntime/coldStorage.ts'].map(async file => ({ path: file, sha256: createHash('sha256').update(await fs.readFile(file)).digest('hex') }))),
    before, after, oneTimeMigration: { durationMs: migrationMs, ...migrationWrites },
    reduction: { inMemoryPercent: (1 - after.inMemoryLedgerBytes / before.inMemoryLedgerBytes) * 100, totalLedgerPercent: (1 - after.totalLedgerBytes / before.totalLedgerBytes) * 100, writtenBytesPercent: (1 - after.writtenBytes / before.writtenBytes) * 100, startupRatio: before.startupMs / after.startupMs, changeRatio: before.changeMs / after.changeMs },
    samples, modelCalls: 0, networkCalls: 0,
  };
  await fs.writeFile(path.join(evidence, 'cold-storage-performance.json'), JSON.stringify(result, null, 2) + '\n');
  const fmt = v => v.toFixed(2);
  await fs.writeFile(path.join(evidence, 'performance.md'), `# 任务记录冷存储性能\n\n同机5轮交错顺序，取中位数。基线为948e1d76完整store源码，当前实现使用相同真实校验/恢复/单步写入，包含跨冷热归属守卫与迁移故障恢复。持久化端口为本工作区G盘JSON文件，未连接AppData或应用。\n\n合成${runCount}个run，${originalBytes.toLocaleString('en-US')}字节（约14.1MB）；${closedCount}个属于14张已关闭画布，15个属于15张打开画布。有效内容使用普通事件说明填充，每条run经过原Store完整校验。此分布旨在比较同等数据量，不仿造真实费用或调用。\n\n| 指标 | 迁移前 | 迁移后 |\n| --- | ---: | ---: |\n| 启动读取/校验/恢复 | ${fmt(before.startupMs)} ms | ${fmt(after.startupMs)} ms |\n| 一次changeAgentRuns | ${fmt(before.changeMs)} ms | ${fmt(after.changeMs)} ms |\n| 单次变更写盘字节数 | ${before.writtenBytes.toLocaleString('en-US')} | ${after.writtenBytes.toLocaleString('en-US')} |\n| 内存中热记录JSON字节数 | ${before.inMemoryLedgerBytes.toLocaleString('en-US')} | ${after.inMemoryLedgerBytes.toLocaleString('en-US')} |\n| 轻量索引JSON字节数 | ${before.archiveIndexBytes.toLocaleString('en-US')} | ${after.archiveIndexBytes.toLocaleString('en-US')} |\n| 热记录与索引合计JSON字节数 | ${before.totalLedgerBytes.toLocaleString('en-US')} | ${after.totalLedgerBytes.toLocaleString('en-US')} |\n| 内存中run数 | ${before.inMemoryRuns} | ${after.inMemoryRuns} |\n\n一次性迁移${fmt(migrationMs)} ms，写入${migrationWrites.writtenBytes.toLocaleString('en-US')}字节；后续启动不重复。普通变更前后均保留备份和主文件两次写入。\n\n热记录大小和单步写入量分别减少${fmt(result.reduction.inMemoryPercent)}% / ${fmt(result.reduction.writtenBytesPercent)}%。计入轻量索引后的记录总量减少${fmt(result.reduction.totalLedgerPercent)}%。这里的内存大小是记录和索引的序列化数据量，不是进程RSS；未将Node打包耗时、应用其它启动开销计入。详细样本和源码SHA见cold-storage-performance.json。\n`, 'utf8');
  console.log(JSON.stringify({ before, after, migrationMs, reduction: result.reduction, exitCode: 0 }));
} finally {
  const relative = path.relative(base, folder);
  assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  await fs.rm(folder, { recursive: true, force: true });
}
