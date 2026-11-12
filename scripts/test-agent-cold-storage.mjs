// 真实冷存储与Store；只替换持久介质和外部Store，不连接用户数据或模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { completeAgentUnusedModule } from './qa/agent-test-support.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const HOT = 'agent-runtime.json', INDEX = 'agent-runtime-archive.json';
export const clone = v => JSON.parse(JSON.stringify(v));
const slash = v => v.replaceAll('\\', '/');
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const sorted = v => Array.isArray(v) ? v.map(sorted) : plain(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
export const bytes = v => JSON.stringify(sorted(v));
const sha = v => createHash('sha256').update(v).digest('hex');
export const boardState = (open = ['open'], closed = ['closed']) => ({ openBoardIds: open, archivedBoardIds: closed, protected: false });
export const fixtureRun = (id = 'run', boardId = 'closed', payload = '') => ({
  schemaVersion: 1, id, boardId, goal: '保存原任务记录与调用信息', mode: 'autonomous', status: 'succeeded', revision: 7,
  summary: '记录逐字节保留', assumptions: [], questions: [], contextSignatures: {}, tasks: [],
  limits: { maxCalls: 24, maxCost: 0, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 3600000, allowUnknownCost: false },
  events: [{ id: 'e-' + id, at: 1, type: 'control', message: payload || '中文、"引号"、反斜线\\、换行\n和表情🧾原样保存' }],
  createdAt: 1, updatedAt: 2,
});

export function memoryDisk(initial = {}) {
  const files = new Map(Object.entries(initial).map(([name, value]) => [name, clone(value)]));
  const trace = [], logs = [];
  let hook, writeBytes = 0;
  const disk = {
    files, trace, logs,
    get writeBytes() { return writeBytes; },
    resetTrace() { trace.length = 0; writeBytes = 0; },
    setHook(fn) { hook = fn; },
    snapshot() { return Object.fromEntries([...files].map(([name, value]) => [name, clone(value)])); },
    port: {
      async load(file) {
        const event = { operation: 'load', file }; trace.push(event);
        const override = await hook?.(event, disk);
        if (override !== undefined) return override;
        return { ok: true, value: files.has(file) ? clone(files.get(file)) : null };
      },
      async save(file, value) {
        const event = { operation: 'before-save', file, value: clone(value) }; trace.push(event);
        await hook?.(event, disk);
        const text = JSON.stringify(value); writeBytes += Buffer.byteLength(text);
        files.set(file, JSON.parse(text));
        const committed = { operation: 'after-save', file, value: clone(value) }; trace.push(committed);
        await hook?.(committed, disk);
      },
      async release(file) { const event = { operation: 'release', file }; trace.push(event); await hook?.(event, disk); },
      log(message) { logs.push(String(message)); },
      now: () => 1794268800000,
    },
  };
  return disk;
}

export async function actualColdStorage() {
  assert.ok(syncFs.existsSync(path.join(root, 'src/core/agentRuntime/coldStorage.ts')), '缺少真实coldStorage实现');
  const built = await build({ entryPoints: ['src/core/agentRuntime/coldStorage.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error' });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

/** 使用完整Store及原校验器；持久化进程端口只返回本用例的隔离数据。 */
export async function actualStore(state, { baseline = false } = {}) {
  const token = '__p19Ledger' + Math.random().toString(16).slice(2); globalThis[token] = state;
  const storePath = path.join(root, 'src/core/agentRuntime/store.ts');
  const baselineSource = baseline ? execFileSync('git', ['show', '948e1d76:src/core/agentRuntime/store.ts'], { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }) : undefined;
  const prefix = `const q=globalThis[${JSON.stringify(token)}];`;
  const mocks = new Map();
  mocks.set(path.resolve('src/core/persist'), `${prefix}export const loadJSONChecked=async(file,_key,options)=>q.port.load(file,options);export const saveJSON=async(file,_key,value)=>q.port.save(file,value);export const loadJSON=async(file)=>{const r=await q.port.load(file);return r.ok?r.value:null;};export const releaseJSON=async(file)=>q.port.release?.(file);export const releaseJSONStore=releaseJSON;`);
  mocks.set(path.resolve('src/core/agentRuntime/models'), `export {agentFingerprint} from ${JSON.stringify(slash(path.resolve('src/core/agentRuntime/fingerprint.ts')))};export const safeAgentText=(v,n=12000)=>String(v).slice(0,n);export const agentModelsSignature=()=> 'offline';export const exactAgentModel=()=>{throw Error('本测试禁止模型解析或运输')};`);
  mocks.set(path.resolve('src/core/agentRuntime/modelsSignature'), `export const agentModelsSignature=()=> 'offline';`);
  mocks.set(path.resolve('src/core/stores/settingsStore'), `export const useSettings={getState:()=>({settings:{models:{providers:[]},comfy:{host:'http://127.0.0.1:8909'},budget:{}}})};export const resolveModelCard=()=>{throw Error('本测试不请求模型')};`);
  mocks.set(path.resolve('src/core/stores/boardStore'), `${prefix}export const useBoard={getState:()=>({loaded:true,activeId:'open',boards:{open:{}},archived:{closed:{}},nodes:[],edges:[],init:async()=>{}})};`);
  mocks.set(path.resolve('src/core/stores/agentStore'), `export const useAgent={getState:()=>({conversationId:'conv',messages:[]})};`);
  mocks.set(path.resolve('src/core/stores/comfyStore'), `export const useComfy={getState:()=>({loaded:true,templates:[]})};`);
  mocks.set(path.resolve('src/core/stores/assetStore'), `export const useAssets={getState:()=>({items:[],trash:[],folders:[]})};`);
  mocks.set(path.resolve('src/core/stores/logStore'), `export const registerSecretSource=()=>{};export const redactSecrets=v=>v;export const sanitizeBody=v=>v;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};`);
  for (const [key, source] of mocks) if (syncFs.existsSync(key + '.ts')) mocks.set(key, completeAgentUnusedModule(source, key + '.ts'));
  const built = await build({ stdin: { resolveDir: root, contents: "export * from './src/core/agentRuntime/store';export * from './src/core/agentRuntime/localExecutionScope';export * from './src/core/agentRuntime/boardLedger';export {agentCodexReceipt} from './src/core/agentRuntime/codexReceipt';" }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'error', plugins: [{ name: 'P19本地持久端口', setup(b) {
    b.onResolve({ filter: /^\./ }, a => { const key = path.resolve(a.resolveDir, a.path).replace(/\.tsx?$/, ''); return mocks.has(key) ? { path: key, namespace: 'p19-port' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'p19-port' }, a => ({ contents: mocks.get(a.path), loader: 'ts', resolveDir: path.dirname(a.path) }));
    if (baselineSource) b.onLoad({ filter: /[\\/]agentRuntime[\\/]store\.ts$/ }, a => path.resolve(a.path) === storePath ? { contents: baselineSource, loader: 'ts', resolveDir: path.dirname(storePath) } : undefined);
  } }] });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  return module.exports;
}

const isPayload = file => file !== HOT && file !== INDEX && !/backup|pre-cold|conflict|evidence/.test(file);
const findPayloadFiles = disk => [...disk.files.keys()].filter(isPayload);
function assertPreserved(disk, runs, serializer) {
  const text = JSON.stringify(disk.snapshot());
  for (const run of runs) assert.ok(text.includes(JSON.stringify(serializer(run)).slice(1, -1)) || [...disk.files.values()].some(value => Array.isArray(value) && value.some(r => r.id === run.id && serializer(r) === serializer(run))), `任务${run.id}必须至少有一份完整的持久证据`);
}
export function minimalImageTemplate() {
  const workflow = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'image.safetensors' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'clip.safetensors' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'vae.safetensors' } },
    '4': { class_type: 'Qwen21UnifiedEncode', inputs: { clip: ['2', 0], vae: ['3', 0], width: ['9', 0], height: ['9', 1], mode: '文生图', prompt: '保存原记录' } },
    '5': { class_type: 'QwenImage21Cache', inputs: { model: ['1', 0] } },
    '6': { class_type: 'KSampler', inputs: { model: ['5', 0], positive: ['4', 0], negative: ['4', 1], latent_image: ['9', 2], seed: 1 } },
    '7': { class_type: 'VAEDecode', inputs: { samples: ['6', 0], vae: ['3', 0] } },
    '8': { class_type: 'SaveImage', inputs: { images: ['7', 0], filename_prefix: 'ledger' } },
    '9': { class_type: 'Qwen21Canvas', inputs: { width: 512, height: 512 } },
  };
  return { id: 'tpl', name: '隔离本地图片模板', workflow, outputNodeId: '8', params: [], variants: [{ id: 'default', nodeIds: Object.keys(workflow), outputNodeIds: ['8'], params: [] }] };
}

export async function runColdStorageTests() {
  const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledger/core');
  await fs.mkdir(evidence, { recursive: true });
  const rows = [], started = performance.now();
  const test = async (name, fn) => { try { await fn(); rows.push({ name, status: 'PASS' }); console.log('PASS ' + name); } catch (error) { rows.push({ name, status: 'FAIL', error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error.message); } };
  const api = await actualColdStorage(), serialize = api.serializeAgentRun;
  assert.equal(typeof serialize, 'function');
  const run = fixtureRun(), open = fixtureRun('open-run', 'open'), original = [run, open];
  const setup = async () => { const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port); const hot = await manager.initialize(clone(original), boardState(['open', 'closed'], [])); return { disk, manager, hot }; };
  await test('关闭→冷存储→恢复逐字节一致，冷写读验成功后才删热记录', async () => {
    const { disk, manager, hot } = await setup(); disk.resetTrace();
    const closed = await manager.archive(hot, 'closed');
    assert.deepEqual(closed.map(r => r.id), ['open-run']); assert.equal(manager.counts().closed, 1); assert.equal(manager.findClosedRun(run.id), 'closed');
    const payload = findPayloadFiles(disk).at(0); assert.ok(payload, '按画布写入独立冷文件');
    const wroteCold = disk.trace.findIndex(e => e.operation === 'after-save' && e.file === payload), verifiedCold = disk.trace.findIndex((e, i) => i > wroteCold && e.operation === 'load' && e.file === payload), wroteHot = disk.trace.findIndex(e => e.operation === 'after-save' && e.file === HOT);
    assert.ok(wroteCold >= 0 && verifiedCold > wroteCold && wroteHot > verifiedCold);
    assert.ok(disk.trace.some(e => e.operation === 'release' && e.file === payload), '冷文件使用后释放');
    disk.resetTrace(); const restored = await manager.restore(closed, 'closed');
    assert.deepEqual(new Map(restored.map(r => [r.id, serialize(r)])), new Map(original.map(r => [r.id, serialize(r)])));
    assert.equal(manager.counts().closed ?? 0, 0); assert.equal(manager.findClosedRun(run.id), undefined);
    assert.deepEqual(await manager.restore(restored, 'closed'), restored);
  });
  await test('彻底删除画布后花费和调用记录仍保留在冷文件并标记已删除', async () => {
    const { disk, manager, hot } = await setup(); const closed = await manager.archive(hot, 'closed'); await manager.archive(closed, 'closed', true);
    assert.equal(manager.counts().closed, 1); assertPreserved(disk, [run], serialize);
    const index = disk.files.get(INDEX), payloads = findPayloadFiles(disk).map(f => disk.files.get(f));
    assert.ok(JSON.stringify([index, ...payloads]).includes('"deleted":true'), '必须持久标记画布已删除');
  });
  await test('升级首次迁移只移动不在打开列表的任务，先备份原完整记录', async () => {
    const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port);
    const hot = await manager.initialize(clone(original), boardState());
    assert.deepEqual(hot.map(r => r.id), ['open-run']);
    const backups = [...disk.files.keys()].filter(f => /^agent-runtime\.pre-cold-.+\.json$/.test(f)); assert.equal(backups.length, 1);
    assert.equal(bytes(disk.files.get(backups[0])), bytes(original));
    const backupSave = disk.trace.findIndex(e => e.operation === 'after-save' && e.file === backups[0]), mainSave = disk.trace.findIndex(e => e.operation === 'after-save' && e.file === HOT); assert.ok(backupSave >= 0 && mainSave > backupSave);
    assert.equal(manager.counts().closed, 1);
    const fresh = api.createAgentColdStorage(disk.port); await fresh.initialize(clone(hot), boardState()); assert.equal([...disk.files.keys()].filter(f => /^agent-runtime\.pre-cold-/.test(f)).length, 1);
  });
  await test('画布保护模式及尚未取得画布列表均不做迁移或写文件', async () => {
    for (const boards of [{ ...boardState(), protected: true }, undefined]) {
      const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port);
      const hot = await manager.initialize(clone(original), boards); assert.equal(bytes(hot), bytes(original)); assert.equal(disk.trace.filter(e => e.operation === 'after-save').length, 0);
    }
  });
  await test('再次启动只加载轻量索引，未恢复的冷文件不读入', async () => {
    const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port); const hot = await manager.initialize(clone(original), boardState());
    disk.resetTrace(); const fresh = api.createAgentColdStorage(disk.port), next = await fresh.initialize(clone(hot), boardState());
    assert.equal(bytes(next), bytes(hot)); assert.equal(fresh.counts().closed, 1); assert.equal(fresh.findClosedRun(run.id), 'closed');
    assert.equal(disk.trace.filter(e => e.operation === 'load' && isPayload(e.file)).length, 0, '稳定启动不得读取冷任务正文');
  });
  for (const direction of ['archive', 'restore']) await test(direction + '每个已写盘边界崩溃后重载收敛且所有记录字节不丢', async () => {
    const reference = await setup(); let startHot = reference.hot;
    if (direction === 'restore') startHot = await reference.manager.archive(startHot, 'closed');
    const before = reference.disk.snapshot(); reference.disk.resetTrace();
    await reference.manager[direction](startHot, 'closed');
    const boundaryCount = reference.disk.trace.filter(e => e.operation === 'after-save').length; assert.ok(boundaryCount >= 2);
    for (let failure = 1; failure <= boundaryCount; failure++) {
      const disk = memoryDisk(before), manager = api.createAgentColdStorage(disk.port); let current = await manager.initialize(clone(startHot), direction === 'archive' ? boardState(['open', 'closed'], []) : boardState());
      let seen = 0; disk.setHook(e => { if (e.operation === 'after-save' && ++seen === failure) throw Error('模拟进程中断-' + failure); });
      // 最后一次空冷文件清理发生在热文件和新索引都已核验后：结果已提交，保留正确live并记录清理失败。
      if (direction === 'restore' && failure === boundaryCount) {
        const restored = await manager.restore(current, 'closed');
        assert.deepEqual(new Map(restored.map(r => [r.id, serialize(r)])), new Map(original.map(r => [r.id, serialize(r)])));
        assert.equal(manager.counts().closed ?? 0, 0); assert.ok(disk.logs.some(message => message.includes('旧文件的空内容清理未完成')));
      } else await assert.rejects(manager[direction](current, 'closed'), /模拟进程中断/);
      disk.setHook(undefined); assertPreserved(disk, original, serialize);
      const restarted = api.createAgentColdStorage(disk.port), boards = direction === 'archive' ? boardState() : boardState(['open', 'closed'], []);
      current = await restarted.initialize(clone(disk.files.get(HOT) ?? startHot), boards);
      assert.deepEqual(current.map(r => r.id).sort(), direction === 'archive' ? ['open-run'] : original.map(r => r.id).sort(), direction + '边界' + failure);
      assertPreserved(disk, original, serialize);
      for (const r of current) assert.equal(serialize(r), serialize(original.find(o => o.id === r.id)));
    }
  });
  await test('冷文件写入失败及读回不一致都不能移除热记录', async () => {
    for (const mode of ['write', 'read', 'mismatch']) {
      const { disk, manager, hot } = await setup(); let wrote = false;
      disk.setHook(e => {
        if (!isPayload(e.file)) return;
        if (e.operation === 'before-save' && mode === 'write') throw Error('模拟冷写失败');
        if (e.operation === 'after-save') wrote = true;
        if (e.operation === 'load' && wrote && mode === 'read') return { ok: false, reason: '模拟冷读失败' };
        if (e.operation === 'load' && wrote && mode === 'mismatch') return { ok: true, value: { corrupted: true } };
      });
      await assert.rejects(manager.archive(hot, 'closed')); assert.equal(bytes(disk.files.get(HOT)), bytes(original)); assertPreserved(disk, original, serialize);
    }
  });
  await test('恢复热账本写入失败时冷记录仍完整存在', async () => {
    const { disk, manager, hot } = await setup(), closed = await manager.archive(hot, 'closed'), before = disk.snapshot();
    disk.setHook(e => { if (e.file === HOT && e.operation === 'before-save') throw Error('模拟热写失败'); });
    await assert.rejects(manager.restore(closed, 'closed'), /模拟热写失败/); assertPreserved(disk, original, serialize);
    for (const file of findPayloadFiles(disk)) assert.equal(bytes(disk.files.get(file)), bytes(before[file]));
  });
  await test('初迁备份失败不移动原记录', async () => {
    const disk = memoryDisk({ [HOT]: original }), manager = api.createAgentColdStorage(disk.port);
    disk.setHook(e => { if (e.operation === 'before-save' && /pre-cold/.test(e.file)) throw Error('模拟升级备份失败'); });
    await assert.rejects(manager.initialize(clone(original), boardState()), /模拟升级备份失败/); assert.equal(bytes(disk.files.get(HOT)), bytes(original));
  });
  await test('同ID相同内容按打开画布保留一份并记录恢复日志', async () => {
    for (const opened of [true, false]) {
      const { disk, manager, hot } = await setup(); await manager.archive(hot, 'closed'); disk.files.set(HOT, clone(original));
      const fresh = api.createAgentColdStorage(disk.port), next = await fresh.initialize(clone(original), opened ? boardState(['open', 'closed'], []) : boardState());
      assert.equal(next.some(r => r.id === run.id), opened); assert.equal(fresh.counts().closed ?? 0, opened ? 0 : 1); assert.ok(disk.logs.length > 0); assertPreserved(disk, original, serialize);
    }
  });
  for (const revision of [7, 8]) await test('同ID不同内容revision=' + revision + '保留双方证据并报错，不静默合并', async () => {
    const { disk, manager, hot } = await setup(); await manager.archive(hot, 'closed');
    const altered = { ...clone(run), revision, goal: '这是另一份未允许合并的内容' }; disk.files.set(HOT, [altered, clone(open)]);
    const fresh = api.createAgentColdStorage(disk.port); await assert.rejects(fresh.initialize(clone(disk.files.get(HOT)), boardState()));
    assertPreserved(disk, [run, altered, open], serialize); assert.ok(disk.logs.length > 0);
    const evidenceFiles = [...disk.files.keys()].filter(f => /conflict|evidence/.test(f)); assert.ok(evidenceFiles.length > 0, '冲突有独立持久证据文件');
  });
  await test('同ID被改到另一打开画布也必须检测冲突，不能按原画布分组漏检', async () => {
    const { disk, manager, hot } = await setup(); await manager.archive(hot, 'closed');
    const altered = { ...clone(run), boardId: 'open' }; disk.files.set(HOT, [altered, clone(open)]);
    const fresh = api.createAgentColdStorage(disk.port);
    await assert.rejects(fresh.initialize(clone(disk.files.get(HOT)), boardState()));
    assertPreserved(disk, [run, altered, open], serialize); assert.ok([...disk.files.keys()].some(f => /conflict/.test(f)));
  });
  await test('首次迁移每个写盘边界中断后重试，升级前完整备份从不被缩水版本覆盖', async () => {
    const originals = [fixtureRun('first', 'closed-a'), fixtureRun('second', 'closed-b'), open], boards = boardState(['open'], ['closed-a', 'closed-b']);
    const reference = memoryDisk({ [HOT]: originals }); await api.createAgentColdStorage(reference.port).initialize(clone(originals), boards);
    const boundaries = reference.trace.filter(e => e.operation === 'after-save').length; assert.ok(boundaries >= 6);
    for (let failure = 1; failure <= boundaries; failure++) {
      const disk = memoryDisk({ [HOT]: originals }), manager = api.createAgentColdStorage(disk.port); let seen = 0;
      disk.setHook(e => { if (e.operation === 'after-save' && ++seen === failure) throw Error('模拟初迁中断-' + failure); });
      await assert.rejects(manager.initialize(clone(originals), boards), /模拟初迁中断/); disk.setHook(undefined);
      const fullBackups = [...disk.files].filter(([f, v]) => /pre-cold/.test(f) && bytes(v) === bytes(originals)).map(([f]) => f);
      assert.ok(fullBackups.length >= 1, '迁移前就已保存完整备份');
      const restarted = api.createAgentColdStorage(disk.port), next = await restarted.initialize(clone(disk.files.get(HOT) ?? originals), boards);
      assert.deepEqual(next.map(r => r.id), ['open-run']); assertPreserved(disk, originals, serialize);
      for (const name of fullBackups) assert.equal(bytes(disk.files.get(name)), bytes(originals), '原完整升级备份必须保持原字节');
    }
  });
  await test('恢复热文件已写但读回失败时保留冷副本，重载后按打开列表去重', async () => {
    const { disk, manager, hot } = await setup(), closed = await manager.archive(hot, 'closed'); let wrote = false;
    disk.setHook(e => { if (e.operation === 'after-save' && e.file === HOT) wrote = true; if (wrote && e.operation === 'load' && e.file === HOT) return { ok: false, reason: '模拟热读回失败' }; });
    await assert.rejects(manager.restore(closed, 'closed')); disk.setHook(undefined); assertPreserved(disk, original, serialize);
    const restarted = api.createAgentColdStorage(disk.port), next = await restarted.initialize(clone(disk.files.get(HOT)), boardState(['open', 'closed'], []));
    assert.equal(next.length, 2); assert.equal(restarted.counts().closed ?? 0, 0); assertPreserved(disk, original, serialize);
  });
  await test('稳定冷文件丢失、内容被改或画布归属变更时拒绝恢复，保留所有源文件', async () => {
    for (const mode of ['missing', 'content', 'board']) {
      const { disk, manager, hot } = await setup(), closed = await manager.archive(hot, 'closed');
      const entry = disk.files.get(INDEX).boards.closed, payload = clone(disk.files.get(entry.file));
      if (mode === 'missing') disk.files.delete(entry.file);
      if (mode === 'content') { payload.runs[0].json = '{broken'; disk.files.set(entry.file, payload); }
      if (mode === 'board') { payload.boardId = 'another'; disk.files.set(entry.file, payload); }
      const before = disk.snapshot(); await assert.rejects(manager.restore(closed, 'closed'));
      assert.equal(bytes(disk.files.get(HOT)), bytes(before[HOT]));
      for (const file of findPayloadFiles(disk)) assert.equal(bytes(disk.files.get(file)), bytes(before[file]));
    }
  });
  await test('冷索引和备份索引同时损坏时停止，不把坏读取当首次初始化', async () => {
    const { disk, manager, hot } = await setup(), closed = await manager.archive(hot, 'closed');
    disk.files.set(INDEX, { broken: true }); disk.files.set('agent-runtime-archive.backup.json', { broken: true }); const before = disk.snapshot();
    await assert.rejects(api.createAgentColdStorage(disk.port).initialize(clone(closed), boardState()));
    assert.equal(bytes(disk.snapshot()), bytes(before));
  });
  await test('主冷索引缺失时使用已持久备份找回冷记录，不当成空索引覆盖', async () => {
    const { disk, manager, hot } = await setup(), closed = await manager.archive(hot, 'closed'); disk.files.delete(INDEX);
    const restarted = api.createAgentColdStorage(disk.port), next = await restarted.initialize(clone(closed), boardState());
    assert.equal(bytes(next), bytes(closed)); assert.equal(restarted.counts().closed, 1); assert.equal(restarted.findClosedRun(run.id), 'closed'); assertPreserved(disk, original, serialize);
  });
  await test('真实Store的冻结本地执行范围仍不能被普通changeAgentRuns删除', async () => {
    const disk = memoryDisk({ [HOT]: [] }), state = { port: disk.port }, store = await actualStore(state);
    await store.loadAgentRuns(); const protectedRun = fixtureRun('frozen-run', 'open');
    const template = minimalImageTemplate();
    protectedRun.localExecutionScope = store.createAgentLocalExecutionScope({ schemaVersion: 1, chatModelKey: 'local::test', comfyTemplateIds: ['tpl'], maxComfyCalls: 2 }, { id: protectedRun.id, boardId: protectedRun.boardId, createdAt: 1, originalGoal: protectedRun.goal, compiledGoal: protectedRun.goal, sourceKind: 'public-goal' }, { model: { id: 'local', model: 'test', protocol: 'ollama', baseUrl: 'http://127.0.0.1:11434' }, modelsSignature: 'offline', comfyHost: 'http://127.0.0.1:8909', templates: [template] });
    store.validateAgentRunRecords([protectedRun]); store.useAgentRuns.setState({ runs: [protectedRun], loaded: true }); disk.files.set(HOT, [clone(protectedRun)]); disk.resetTrace();
    await assert.rejects(store.changeAgentRuns(() => []), /已冻结本地范围的目标和调用账本不得删除/);
    assert.equal(bytes(store.useAgentRuns.getState().runs), bytes([protectedRun])); assert.equal(disk.trace.filter(e => e.operation === 'after-save').length, 0);
  });
  await test('真实Store收起前等待在途写回，最终版本和新增调用说明进入冷记录，恢复仍可查', async () => {
    const disk = memoryDisk({ [HOT]: original }), store = await actualStore({ port: disk.port });
    store.configureAgentLedgerBoards(async () => boardState(['open', 'closed'], [])); await store.loadAgentRuns(); let settled = false;
    store.registerAgentLedgerSettler(async boardId => {
      assert.equal(boardId, 'closed'); await Promise.resolve();
      await store.changeAgentRun('run', current => ({ ...current, revision: current.revision + 1, events: [...current.events, { id: 'last-receipt', at: 3, type: 'control', message: '关闭时最后一份调用记录' }] })); settled = true;
    });
    await store.archiveAgentBoardRuns('closed'); assert.equal(settled, true); assert.equal(store.useAgentRuns.getState().runs.length, 1);
    assert.throws(() => store.getAgentRun('run'), /该任务所在画布已关闭，恢复画布后可查看/);
    await store.restoreAgentBoardRuns('closed'); const restored = store.getAgentRun('run');
    assert.equal(restored.revision, run.revision + 1); assert.ok(restored.events.some(e => e.id === 'last-receipt')); assert.equal(store.inspectAgentBoardRuns('closed').count, 1);
  });
  await test('真实Store在途工作未能结算时拒绝收起，内存和热文件仍完整', async () => {
    const disk = memoryDisk({ [HOT]: original }), store = await actualStore({ port: disk.port });
    store.configureAgentLedgerBoards(async () => boardState(['open', 'closed'], [])); await store.loadAgentRuns();
    const beforeLive = bytes(store.useAgentRuns.getState().runs), beforeDisk = bytes(disk.files.get(HOT));
    store.registerAgentLedgerSettler(async () => { throw Error('模拟在途工作尚未结算'); }); disk.resetTrace();
    await assert.rejects(store.archiveAgentBoardRuns('closed'), /模拟在途工作尚未结算/);
    assert.equal(bytes(store.useAgentRuns.getState().runs), beforeLive); assert.equal(bytes(disk.files.get(HOT)), beforeDisk); assert.equal(disk.trace.filter(e => e.operation === 'after-save').length, 0);
  });
  for (const direction of ['archive', 'restore']) for (const damage of ['missing', 'unreadable']) await test('迁移专用证明恢复' + direction + '热写后' + damage + '，真实Store重启不丢打开画布任务', async () => {
    const disk = memoryDisk({ [HOT]: original }); let boards = boardState(['open', 'closed'], []);
    const source = await actualStore({ port: disk.port }); source.configureAgentLedgerBoards(async () => boards); await source.loadAgentRuns();
    const expected = clone(source.useAgentRuns.getState().runs);
    if (direction === 'restore') { boards = boardState(); await source.archiveAgentBoardRuns('closed'); boards = boardState(['open', 'closed'], []); }
    else boards = boardState();
    disk.setHook(event => {
      if (event.operation === 'after-save' && event.file === HOT) {
        if (damage === 'missing') disk.files.delete(HOT); else disk.files.set(HOT, { damagedJson: true });
        throw Error('模拟迁移主热文件写入后中断');
      }
    });
    await assert.rejects(direction === 'archive' ? source.archiveAgentBoardRuns('closed') : source.restoreAgentBoardRuns('closed'), /模拟迁移主热文件写入后中断/);
    disk.setHook(undefined);
    const recoveryPort = { ...disk.port, load: async file => file === HOT && disk.files.get(HOT)?.damagedJson ? { ok: false, reason: '模拟原文件JSON损坏，读取失败' } : disk.port.load(file) };
    const restarted = await actualStore({ port: recoveryPort }); restarted.configureAgentLedgerBoards(async () => boards); await restarted.loadAgentRuns();
    const next = restarted.useAgentRuns.getState().runs;
    assert.deepEqual(next.map(r => r.id).sort(), direction === 'archive' ? ['open-run'] : ['open-run', 'run']);
    for (const item of next) assert.equal(serialize(item), serialize(expected.find(r => r.id === item.id)));
    assertPreserved(disk, expected, serialize);
    if (direction === 'restore') assert.equal(restarted.getAgentRun('run').id, 'run'); else assert.throws(() => restarted.getAgentRun('run'), /该任务所在画布已关闭，恢复画布后可查看/);
  });
  await test('没有专用迁移证明时普通热文件读取失败仍拒绝，不借备份放宽守卫', async () => {
    const disk = memoryDisk({ [HOT]: { damagedJson: true }, 'agent-runtime.backup.json': original }), before = disk.snapshot();
    const blockedPort = { ...disk.port, load: async file => file === HOT ? { ok: false, reason: '普通热文件读取失败' } : disk.port.load(file) };
    const store = await actualStore({ port: blockedPort }); store.configureAgentLedgerBoards(async () => boardState());
    await assert.rejects(store.loadAgentRuns(), /读取失败/); assert.equal(bytes(disk.snapshot()), bytes(before)); assert.equal(store.useAgentRuns.getState().loaded, false);
  });
  // 沿用test-agent-codex-receipts的合法原record形状，并补齐完整Store要求的普通任务字段。
  function codexRun(store, id, boardId, recordId = 'journal-task', threadId = 'provider-thread', turnId = 'provider-turn') {
    const run = { ...fixtureRun(id, boardId), applied: true }, assetId = 'asset-' + id;
    const task = { id: 'task-' + id, nodeId: 'node-' + id, kind: 'imageGen', goal: '保存原图片任务', data: { prompt: '保留原图', count: 1 }, agent: 'production', skills: [], dependsOn: [], inputs: [], status: 'succeeded', outputAssetIds: [assetId], quality: [], attempts: [{ id: 'attempt-' + id, status: 'done', signature: 'saved-agent-signature', estimatedCost: 0, startedAt: 1, finishedAt: 2, assetIds: [assetId] }] };
    run.tasks = [task];
    const record = { schemaVersion: 1, id: recordId, revision: 3, state: 'complete', requestSha256: 'a'.repeat(64), threadId, turnId, scope: { runId: run.id, boardId, taskId: task.id, nodeId: task.nodeId, attemptId: task.attempts[0].id, inputSignature: 'b'.repeat(64) }, outputs: [{ itemId: 'image-item-' + id, sha256: 'c'.repeat(64) }] };
    task.attempts[0].codexOriginalReceipt = store.agentCodexReceipt(run, task, record, [assetId]); store.validateAgentRunRecords([run]); return run;
  }
  for (const duplicate of ['record', 'turn']) await test('冷任务保留Codex ' + duplicate + '认领，另一合法热任务不得重复使用', async () => {
    const disk = memoryDisk({ [HOT]: [] }), store = await actualStore({ port: disk.port });
    store.configureAgentLedgerBoards(async () => boardState(['open', 'closed'], [])); await store.loadAgentRuns();
    const cold = codexRun(store, 'receipt-old', 'closed'); await store.changeAgentRuns(() => [cold]); await store.archiveAgentBoardRuns('closed');
    const candidate = codexRun(store, 'receipt-new', 'open', duplicate === 'record' ? 'journal-task' : 'journal-new', duplicate === 'record' ? 'other-thread' : 'provider-thread', duplicate === 'record' ? 'other-turn' : 'provider-turn');
    const before = bytes(disk.snapshot()), live = bytes(store.useAgentRuns.getState().runs);
    await assert.rejects(store.changeAgentRuns(runs => [...runs, candidate]), /Codex|凭证|认领/);
    assert.equal(bytes(disk.snapshot()), before); assert.equal(bytes(store.useAgentRuns.getState().runs), live);
    const coldBytes = bytes(findPayloadFiles(disk).map(file => [file, disk.files.get(file)]));
    const legal = codexRun(store, 'receipt-unrelated', 'open', 'journal-unrelated', 'provider-thread', 'unrelated-turn');
    await store.changeAgentRuns(runs => [...runs, legal]); assert.equal(store.getAgentRun(legal.id).id, legal.id);
    assert.equal(bytes(findPayloadFiles(disk).map(file => [file, disk.files.get(file)])), coldBytes);
  });
  await test('普通change不能把冷任务同ID重新插回热集合绕过专用恢复', async () => {
    const disk = memoryDisk({ [HOT]: [] }), store = await actualStore({ port: disk.port });
    store.configureAgentLedgerBoards(async () => boardState(['open', 'closed'], [])); await store.loadAgentRuns();
    const cold = fixtureRun('already-cold', 'closed'); await store.changeAgentRuns(() => [cold]); await store.archiveAgentBoardRuns('closed');
    const before = bytes(disk.snapshot()), live = bytes(store.useAgentRuns.getState().runs);
    await assert.rejects(store.changeAgentRuns(runs => [...runs, clone(cold)]), /收起|关闭|恢复|任务/);
    assert.equal(bytes(disk.snapshot()), before); assert.equal(bytes(store.useAgentRuns.getState().runs), live);
    await store.restoreAgentBoardRuns('closed'); await store.changeAgentRun(cold.id, value => ({ ...value, summary: '恢复后可继续常规编辑' }));
    assert.equal(store.getAgentRun(cold.id).summary, '恢复后可继续常规编辑');
  });
  await test('已冷藏的同画布节点归属不能被另一合法热任务重新认领', async () => {
    const disk = memoryDisk({ [HOT]: [] }), store = await actualStore({ port: disk.port });
    store.configureAgentLedgerBoards(async () => boardState(['open', 'closed'], [])); await store.loadAgentRuns();
    const cold = codexRun(store, 'node-old', 'closed'); await store.changeAgentRuns(() => [cold]); await store.archiveAgentBoardRuns('closed');
    const candidate = codexRun(store, 'node-new', 'closed', 'journal-new', 'thread-new', 'turn-new'); candidate.tasks[0].nodeId = cold.tasks[0].nodeId; candidate.tasks[0].attempts[0].codexOriginalReceipt.scope.nodeId = cold.tasks[0].nodeId; store.validateAgentRunRecords([candidate]);
    const before = bytes(disk.snapshot()), live = bytes(store.useAgentRuns.getState().runs);
    await assert.rejects(store.changeAgentRuns(runs => [...runs, candidate]), /节点|归属|认领/);
    assert.equal(bytes(disk.snapshot()), before); assert.equal(bytes(store.useAgentRuns.getState().runs), live);
    const coldBytes = bytes(findPayloadFiles(disk).map(file => [file, disk.files.get(file)]));
    const legal = clone(candidate); legal.boardId = 'open'; legal.tasks[0].attempts[0].codexOriginalReceipt.scope.boardId = 'open'; store.validateAgentRunRecords([legal]);
    await store.changeAgentRuns(runs => [...runs, legal]); assert.equal(store.getAgentRun(legal.id).tasks[0].nodeId, cold.tasks[0].nodeId);
    assert.equal(bytes(findPayloadFiles(disk).map(file => [file, disk.files.get(file)])), coldBytes);
  });
  await test('冷任务图片请求ID保留全局认领，改成另一合法热任务scope仍不能复用', async () => {
    const disk = memoryDisk({ [HOT]: [] }), store = await actualStore({ port: disk.port });
    store.configureAgentLedgerBoards(async () => boardState(['open', 'closed'], []));
    const cold = codexRun(store, 'image-request-old', 'closed'), oldTask = cold.tasks[0], oldAttempt = oldTask.attempts[0]; delete oldAttempt.codexOriginalReceipt;
    oldAttempt.imageRequests = [{ schemaVersion: 1, id: 'global-image-request', runId: cold.id, boardId: cold.boardId, taskId: oldTask.id, nodeId: oldTask.nodeId, attemptId: oldAttempt.id, revision: cold.revision, sequence: 1, protocol: 'openai', requestSha256: 'd'.repeat(64), requestedImages: 1, startedAt: 1, estimatedCost: 0, status: 'done', respondedAt: 2, finishedAt: 3, outputCount: 1, assetIds: [...oldAttempt.assetIds] }];
    store.validateAgentRunRecords([cold]); disk.files.set(HOT, [clone(cold)]); await store.loadAgentRuns(); await store.archiveAgentBoardRuns('closed');
    const candidate = codexRun(store, 'image-request-new', 'open', 'journal-new', 'thread-new', 'turn-new'), task = candidate.tasks[0], attempt = task.attempts[0];
    delete attempt.codexOriginalReceipt; delete attempt.finishedAt; delete attempt.assetIds; candidate.status = 'running'; candidate.authorization = { revision: candidate.revision, confirmedAt: 1 }; task.status = 'running'; task.outputAssetIds = []; attempt.status = 'submitted';
    attempt.imageRequests = [{ schemaVersion: 1, id: 'global-image-request', runId: candidate.id, boardId: candidate.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: attempt.id, revision: candidate.revision, sequence: 1, protocol: 'openai', requestSha256: 'e'.repeat(64), requestedImages: 1, startedAt: 4, estimatedCost: 0, status: 'submitted' }];
    store.validateAgentRunRecords([candidate]); const before = bytes(disk.snapshot()), live = bytes(store.useAgentRuns.getState().runs);
    await assert.rejects(store.changeAgentRuns(runs => [...runs, candidate]), /图片|请求|认领|重复/);
    assert.equal(bytes(disk.snapshot()), before); assert.equal(bytes(store.useAgentRuns.getState().runs), live);
    const coldBytes = bytes(findPayloadFiles(disk).map(file => [file, disk.files.get(file)]));
    const legal = clone(candidate); legal.tasks[0].attempts[0].imageRequests[0].id = 'brand-new-image-request';
    await store.changeAgentRuns(runs => [...runs, legal]); assert.equal(store.getAgentRun(legal.id).tasks[0].attempts[0].imageRequests[0].id, 'brand-new-image-request');
    assert.equal(bytes(findPayloadFiles(disk).map(file => [file, disk.files.get(file)])), coldBytes);
  });
  const sources = await Promise.all(['src/core/agentRuntime/coldStorage.ts', 'src/core/agentRuntime/store.ts'].map(async file => ({ path: file, sha256: sha(await fs.readFile(file)) })));
  const result = { at: new Date().toISOString(), durationMs: performance.now() - started, sources, pass: rows.filter(r => r.status === 'PASS').length, fail: rows.filter(r => r.status === 'FAIL').length, tests: rows, modelCalls: 0, networkCalls: 0, nativeAppConnections: 0, scope: '真实冷存储/完整Store；进程内可故障注入持久端口，不是真实桌面或用户数据迁移' };
  await fs.writeFile(path.join(evidence, 'cold-storage-result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ pass: result.pass, fail: result.fail, durationMs: result.durationMs }));
  if (result.fail) process.exitCode = 1;
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runColdStorageTests();
