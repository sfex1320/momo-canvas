// 同一模块图中的完整画布Store、完整Agent运行Store与冷存储；只替换磁盘和无关工作台边界。
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import syncFs from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { memoryDisk, fixtureRun as coreFixtureRun, bytes } from './test-agent-cold-storage.mjs';
import { completeAgentUnusedModule } from './qa/agent-test-support.mjs';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-ledger/board-integration');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true });
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/ledger/board-integration');
await mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const HOT = 'agent-runtime.json', INDEX = 'agent-runtime-archive.json';
// 使用已有恢复逻辑的正常落盘字段，往返对比不掺入旧版本缺省字段迁移。
const fixtureRun = (...args) => ({ ...coreFixtureRun(...args), elapsedMs: 0 });
const record = id => ({ meta: { id, name: '隔离画布 ' + id, updatedAt: 1 }, nodes: [], edges: [] });
const boards = () => ({ activeId: 'live', order: ['live', 'other'], boards: { live: record('live'), other: record('other') }, archived: { closed: record('closed') } });
const slash = path => path.replaceAll('\\', '/');
async function actualWorkbench(disk) {
  const token = '__p19BoardLedger' + Math.random().toString(16).slice(2);
  const state = { port: disk.port, errors: [], aborted: [] }; globalThis[token] = state;
  const prefix = `const q=globalThis[${JSON.stringify(token)}];`, mocks = new Map();
  mocks.set(resolve('src/core/persist'), `${prefix}export const loadJSONChecked=async(file,_key,options)=>q.port.load(file,options);export const saveJSON=async(file,_key,value)=>q.port.save(file,value);export const loadJSON=async(file)=>{const r=await q.port.load(file);return r.ok?r.value:null;};export const releaseJSON=async(file)=>q.port.release?.(file);export const releaseJSONStore=releaseJSON;`);
  mocks.set(resolve('src/core/blobStore'), `export const externalizeBoards=async(value,ready)=>{const frozen=structuredClone(value);await ready?.();return frozen;};export const hydrateBoards=async value=>structuredClone(value);export const gcBlobs=async()=>{};`);
  mocks.set(resolve('src/core/runControl'), `${prefix}export const configureRunTaskContext=()=>{};export const useRunTasks={getState:()=>({tasks:{}})};export const taskSignal=()=>undefined;export const abortNode=id=>q.aborted.push(id);export const abortNodeTasks=id=>q.aborted.push(id);`);
  mocks.set(resolve('src/core/agentRuntime/models'), `export {agentFingerprint} from ${JSON.stringify(slash(resolve('src/core/agentRuntime/fingerprint.ts')))};export const safeAgentText=(v,n=12000)=>String(v).slice(0,n);export const agentModelsSignature=()=> 'offline';export const exactAgentModel=()=>{throw Error('本测试禁止模型解析或运输')};`);
  mocks.set(resolve('src/core/agentRuntime/modelsSignature'), `export const agentModelsSignature=()=> 'offline';`);
  mocks.set(resolve('src/core/stores/settingsStore'), `export const useSettings={getState:()=>({settings:{models:{providers:[]},comfy:{host:'http://127.0.0.1:8909'},budget:{}}})};export const resolveModelCard=()=>{throw Error('本测试不请求模型')};`);
  mocks.set(resolve('src/core/stores/agentStore'), `export const useAgent={getState:()=>({conversationId:'conv',messages:[]})};`);
  mocks.set(resolve('src/core/stores/comfyStore'), `export const useComfy={getState:()=>({loaded:true,templates:[]})};`);
  mocks.set(resolve('src/core/stores/assetStore'), `export const useAssets={getState:()=>({items:[],trash:[],folders:[]})};`);
  mocks.set(resolve('src/core/stores/directorStore'), `export const useDirector={getState:()=>({getById:()=>undefined,projects:[]})};`);
  mocks.set(resolve('src/core/stores/genPrefStore'), `export const genPrefFor=()=>({});export const useGenPref={getState:()=>({remember:()=>{}})};`);
  mocks.set(resolve('src/core/stores/uiStore'), `${prefix}const noop=()=>{};export const useUi={getState:()=>({closeMediaEdit:noop,setVectorRebuildNodeId:noop,setLayerEditorNodeId:noop,setPlanarSheetNodeId:noop,toasts:[]}),setState:noop};export const pushError=(...args)=>q.errors.push(args);export const toast=(...args)=>q.errors.push(args);`);
  mocks.set(resolve('src/core/stores/logStore'), `export const registerSecretSource=()=>{};export const redactSecrets=v=>v;export const sanitizeBody=v=>v;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};`);
  for (const [key, source] of mocks) if (syncFs.existsSync(key + '.ts')) mocks.set(key, completeAgentUnusedModule(source, key + '.ts'));
  const built = await build({ stdin: { resolveDir: root, contents: `export * from './src/core/agentRuntime/store';export {useBoard,flushBoards} from './src/core/stores/boardStore';export * from './src/core/agentRuntime/boardLedger';export {serializeAgentRun} from './src/core/agentRuntime/coldStorage';` }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'error', plugins: [{ name: '完整画布与任务，仅替存储边界', setup(b) {
    b.onResolve({ filter: /^\./ }, a => { const key = resolve(a.resolveDir, a.path).replace(/\.tsx?$/, ''); return mocks.has(key) ? { path: key, namespace: 'board-ledger-port' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'board-ledger-port' }, a => ({ contents: mocks.get(a.path), loader: 'ts', resolveDir: dirname(a.path) }));
  } }] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
  return { ...module.exports, state };
}

const checks = [];
async function test(name, work) {
  try { await work(); checks.push({ name, passed: true }); console.log('通过：' + name); }
  catch (error) { checks.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('失败：' + name, error); }
}
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
await test('完整Store联合往返：关闭→冷存储→恢复逐字节→彻底删除仍保留调用记录', async () => {
  const original = fixtureRun('live-run', 'live'), disk = memoryDisk({ 'boards.json': boards(), [HOT]: [original] });
  const app = await actualWorkbench(disk); await app.loadAgentRuns();
  assert.equal(app.useBoard.getState().loaded, true); assert.equal(app.useBoard.getState().activeId, 'live');
  const expected = app.serializeAgentRun(original); assert.equal(app.serializeAgentRun(app.getAgentRun(original.id)), expected);
  disk.resetTrace(); assert.equal(await app.useBoard.getState().archiveBoard('live'), true);
  assert.ok(app.useBoard.getState().archived.live); assert.equal(app.useAgentRuns.getState().runs.length, 0); assert.deepEqual(disk.files.get(HOT), []);
  let index = disk.files.get(INDEX), payload = disk.files.get(index.boards.live.file);
  assert.equal(payload.runs[0].json, expected); assert.equal(app.useAgentRunArchives.getState().runBoards['live-run'], 'live');
  assert.throws(() => app.getAgentRun('live-run'), /该任务所在画布已关闭，恢复画布后可查看/);
  const boardSave = disk.trace.findIndex(e => e.operation === 'after-save' && e.file === 'boards.json');
  const hotRemoval = disk.trace.findIndex(e => e.operation === 'after-save' && e.file === HOT && e.value.length === 0);
  assert.ok(boardSave >= 0 && hotRemoval > boardSave, '画布归属必须在热记录移除前真实保存');
  await app.useBoard.getState().restoreBoard('live');
  assert.equal(app.useBoard.getState().activeId, 'live'); assert.equal(app.serializeAgentRun(app.getAgentRun('live-run')), expected);
  assert.equal(app.useAgentRunArchives.getState().runBoards['live-run'], undefined);
  await app.useBoard.getState().archiveBoard('live'); await app.useBoard.getState().purgeBoard('live');
  assert.ok(!app.useBoard.getState().boards.live && !app.useBoard.getState().archived.live);
  index = disk.files.get(INDEX); payload = disk.files.get(index.boards.live.file);
  assert.equal(index.boards.live.deleted, true); assert.equal(payload.deleted, true); assert.equal(payload.runs[0].json, expected); assert.deepEqual(disk.files.get(HOT), []);
  const restartDisk = memoryDisk(disk.snapshot()), restarted = await actualWorkbench(restartDisk); await restarted.loadAgentRuns();
  assert.equal(restarted.useAgentRuns.getState().runs.length, 0); assert.equal(restarted.useAgentRunArchives.getState().runBoards['live-run'], 'live');
  assert.equal(restartDisk.trace.filter(e => e.operation === 'load' && e.file.startsWith('agent-runtime-archive-board-')).length, 0, '启动不读取已收起的任务正文');
});
await test('首次任务加载真实等待画布init结束，再迁移非打开画布并保留原热文件备份', async () => {
  const original = fixtureRun('closed-run', 'closed'), disk = memoryDisk({ 'boards.json': boards(), [HOT]: [original] });
  const gate = deferred(), entered = deferred(); disk.setHook(async event => { if (event.operation === 'load' && event.file === 'boards.json') { entered.resolve(); await gate.promise; } });
  const app = await actualWorkbench(disk), loading = app.loadAgentRuns(); await entered.promise;
  assert.equal(app.useBoard.getState().loaded, false); assert.equal(disk.trace.some(e => e.operation === 'load' && e.file === HOT), false);
  gate.resolve(); await loading; assert.equal(app.useBoard.getState().loaded, true); assert.equal(app.useAgentRuns.getState().runs.length, 0);
  const backup = [...disk.files.keys()].find(name => name.startsWith('agent-runtime.pre-cold-')); assert.ok(backup); assert.equal(bytes(disk.files.get(backup)), bytes([original]));
  const index = disk.files.get(INDEX); assert.equal(index.boards.closed.deleted, false); assert.equal(disk.files.get(index.boards.closed.file).runs[0].json, app.serializeAgentRun(original));
});
await test('旧 migrated 账本随真实画布列表补扫：删除记录只在冷存储，历史数量和恢复保持正确', async () => {
  const original = [fixtureRun('orphan-run', 'deleted-before-upgrade'), fixtureRun('closed-run', 'closed'), fixtureRun('live-run', 'live')];
  const disk = memoryDisk({ 'boards.json': boards(), [HOT]: original, [INDEX]: { schemaVersion: 1, migrated: true, boards: {} } });
  const app = await actualWorkbench(disk); await app.loadAgentRuns();
  assert.deepEqual(app.useAgentRuns.getState().runs.map(run => run.id), ['live-run']);
  assert.deepEqual(Object.keys(app.useBoard.getState().archived), ['closed']);
  assert.equal(app.useBoard.getState().boards['deleted-before-upgrade'], undefined);
  assert.deepEqual(app.useAgentRunArchives.getState().counts, { 'deleted-before-upgrade': 1, closed: 1 });
  const index = disk.files.get(INDEX); assert.equal(index.orphanSweepVersion, 1);
  assert.equal(bytes(disk.files.get(index.preOrphanBackupFile)), bytes(original));
  assert.equal(index.boards['deleted-before-upgrade'].deleted, true); assert.equal(index.boards.closed.deleted, false);
  assert.deepEqual(app.getAgentArchiveDiagnostics(), { orphanSweepVersion: 1, archivedBoards: 2, archivedRuns: 2, deletedBoards: 1, deletedRuns: 1 });
  await app.useBoard.getState().restoreBoard('closed');
  assert.deepEqual(app.useAgentRuns.getState().runs.map(run => run.id), ['live-run', 'closed-run']);
  assert.equal(app.serializeAgentRun(app.getAgentRun('closed-run')), app.serializeAgentRun(original[1]));
  assert.equal(app.getAgentArchiveDiagnostics().deletedRuns, 1);
  assert.equal(app.useAgentRunArchives.getState().counts.closed, undefined);
  assert.equal(app.useBoard.getState().boards['deleted-before-upgrade'], undefined);
});
await test('旧 migrated 孤儿记录遇真实画布读取保护模式不补扫，升级标记保持未完成', async () => {
  const original = fixtureRun('protected-orphan', 'deleted-before-upgrade');
  const disk = memoryDisk({ [HOT]: [original], [INDEX]: { schemaVersion: 1, migrated: true, boards: {} } });
  disk.setHook(event => event.operation === 'load' && ['boards.json', 'boards.backup.rolling.json', 'boards.backup.startup.json'].includes(event.file) ? { ok: false, reason: '隔离画布读取失败' } : undefined);
  const before = bytes(disk.snapshot()), app = await actualWorkbench(disk); await app.loadAgentRuns();
  assert.equal(bytes(disk.snapshot()), before); assert.equal(app.serializeAgentRun(app.getAgentRun(original.id)), app.serializeAgentRun(original));
  assert.equal(disk.trace.some(event => event.operation === 'before-save' || event.file === INDEX), false);
  assert.equal(disk.files.get(INDEX).orphanSweepVersion, undefined);
});
await test('真实画布保护模式不迁移：主列表和两份备份读取失败，原任务和磁盘保持不变', async () => {
  const original = fixtureRun('must-stay-hot', 'closed'), disk = memoryDisk({ [HOT]: [original] });
  disk.setHook(event => event.operation === 'load' && ['boards.json', 'boards.backup.rolling.json', 'boards.backup.startup.json'].includes(event.file) ? { ok: false, reason: '隔离故障注入' } : undefined);
  const before = bytes(disk.snapshot()), app = await actualWorkbench(disk); await app.loadAgentRuns();
  assert.equal(app.serializeAgentRun(app.getAgentRun(original.id)), app.serializeAgentRun(original)); assert.equal(bytes(disk.snapshot()), before);
  assert.equal(disk.trace.filter(e => e.operation === 'after-save').length, 0); assert.ok(app.state.errors.some(args => args.join(' ').includes('保护模式')));
  await assert.rejects(app.useBoard.getState().archiveBoard(app.useBoard.getState().activeId), /保护模式/);
});
const result = { status: checks.every(c => c.passed) ? 'PASS' : 'FAIL', passed: checks.filter(c => c.passed).length, failed: checks.filter(c => !c.passed).length, checks, modelCalls: 0, networkCalls: 0, nativeAppConnections: 0, scope: '完整boardStore、agentRuntime/store、boardLedger、coldStorage联合；持久化/blob介质及无关工作台Store隔离' };
await writeFile(join(evidence, 'results.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result)); if (result.failed) process.exitCode = 1;
