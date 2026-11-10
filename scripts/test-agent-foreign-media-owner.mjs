const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// 只抽取真实宿主守卫和指纹函数；事务及全部纯依赖直接 bundle 项目源码。
const root = path.resolve(process.env.MOMO_QA_EVIDENCE ?? process.env.MOMO_AGENT_OUTPUT_ROOT ?? 'work/build-cache/qa/foreign-media-owner');
const candidateRoot=process.env.MOMO_AGENT_CANDIDATE_ROOT&&path.resolve(process.env.MOMO_AGENT_CANDIDATE_ROOT),replacementPath=candidateRoot?path.join(candidateRoot,'src/core/agentRuntime/assetReplacement.ts'):path.resolve('src/core/agentRuntime/assetReplacement.ts');
const dir = path.join(root, 'checks');
const req = createRequire(path.resolve('package.json'));
const esbuild = createRequire(req.resolve('vite'))('esbuild');
await fs.mkdir(dir, { recursive: true });
const [hostSource, modelSource, replacementSource] = await Promise.all([
  fs.readFile('src/core/agentRuntime/groupInputHost.ts', 'utf8'),
  fs.readFile('src/core/agentRuntime/fingerprint.ts', 'utf8'),
  fs.readFile(replacementPath, 'utf8'),
]);
function extract(source, name, next) {
  const start = source.indexOf('export function ' + name + '(');
  const end = source.indexOf(next, start);
  assert(start >= 0 && end > start, '真实源码函数边界已变化：' + name);
  return source.slice(start, end);
}
const ownerFunction = extract(hostSource, 'assertAgentForeignGroupMediaOwner', '\n/** 复用原真实');
const fingerprintFunction = modelSource.slice(modelSource.indexOf('export function agentFingerprint(')).trim();
const entry = `
import {agentCommittedAssetReplacements,agentAssetReplacementSuperseded,assertAgentAssetReplacementReady} from './src/core/agentRuntime/assetReplacement';
export {createAgentOutputReplacer,validateAgentAssetReplacementRecord,agentCommittedAssetReplacements,agentAssetReplacementSuperseded,assertAgentAssetReplacementReady} from './src/core/agentRuntime/assetReplacement';
${fingerprintFunction}
${ownerFunction}
`;
const built = await esbuild.build({logLimit:0,loader:{'.md':'text'}, stdin: { contents: entry, loader: 'ts', resolveDir: process.cwd() }, bundle: true, write: false, platform: 'node', format: 'esm', plugins:candidateRoot?[{name:'限定替换候选源',setup(build){build.onLoad({filter:/assetReplacement\.ts$/},async args=>path.resolve(args.path)===path.resolve('src/core/agentRuntime/assetReplacement.ts')?{contents:await fs.readFile(replacementPath,'utf8'),loader:'ts',resolveDir:path.dirname(args.path)}:undefined);}}]:[] });
const moduleFile = path.join(dir, 'source.mjs');
await fs.writeFile(moduleFile, built.outputFiles[0].text);
const api = await import(pathToFileURL(moduleFile).href);
const stable = value => JSON.stringify(value, (_key, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x);
const hash = value => createHash('sha256').update(Buffer.isBuffer(value) || typeof value === 'string' ? value : stable(value)).digest('hex');
const signal = () => new AbortController().signal;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const ownerError = /原任务\/节点\/版本归属/;
const adoptedError = /最近原采用回执\/SHA不符/;

async function fixture(name) {
  const folder = path.join(dir, name);
  await fs.mkdir(folder, { recursive: true });
  const assets = {};
  for (const id of ['old', 'sibling', 'external', 'external2', 'external3', 'fresh']) {
    const own = ['old', 'sibling', 'fresh'].includes(id), file = path.join(folder, id + '.png');
    await fs.writeFile(file, png);
    assets[id] = {
      id, kind: 'image', path: file, width: 1, height: 1,
      boardId: own ? 'board' : 'external-board', nodeId: own ? 'node-producer' : 'external-node-' + id,
      agentRun: own ? { runId: 'run', taskId: 'producer', version: id === 'fresh' ? 2 : 1, attemptId: id === 'fresh' ? 'new-done' : 'original-done' } : { runId: 'external-run-' + id, taskId: 'external-task-' + id, version: 8, attemptId: 'external-attempt-' + id },
    };
  }
  let run = {
    schemaVersion: 1, id: 'run', boardId: 'board', revision: 1, mode: 'manual', status: 'paused', applied: true,
    createdAt: 1, updatedAt: 1, goal: '外部组媒体原归属隔离检查，无模型生成', questions: [], elapsedMs: 0, planningCalls: 0, events: [],
    limits: { maxCalls: 120, maxCost: 0, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 600000, allowUnknownCost: false },
    tasks: [{ id: 'producer', nodeId: 'node-producer', kind: 'imageGen', data: { prompt: '原输入' }, goal: '生产', agent: 'production', skills: [], dependsOn: [], inputs: [], status: 'succeeded', quality: [], inputSignature: 'original-signature', outputFingerprint: 'original-output', outputAssetIds: ['old', 'sibling'], attempts: [{ id: 'original-done', status: 'done', startedAt: 1, finishedAt: 2, assetIds: ['old', 'sibling'], signature: 'original-signature', outputFingerprint: 'original-output' }] }],
  };
  const board = { activeId: 'board', nodes: [{ id: 'node-producer', type: 'imageGen', position: { x: 0, y: 0 }, data: { status: 'done', results: [assets.old.path, assets.sibling.path], picked: 0 } }], edges: [] };
  let writes = 0, undo = 0, locked = false, interrupt = '', afterSave, selectedCaptured; 
  const read = async id => {
    assert(assets[id], '隔离资产不存在：' + id);
    const bytes = await readAgentFixture(assets[id].path);
    if (assets[id].kind === 'video') return structuredClone({ ...assets[id], sha256: hash(bytes), durationSec: 1 });
    assert(bytes.subarray(0, 8).equals(png.subarray(0, 8)), '隔离 PNG 文件头错误');
    return structuredClone({ ...assets[id], width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), sha256: hash(bytes) });
  };
  const isolationAcquire=[],isolationIdle=[];
  const ports = {
    getRun: id => { assert.equal(id, run.id); return run; }, getBoard: () => board,
    acquire: (_id,_board,target) => { isolationAcquire.push(target); assert(!locked); locked = true; return () => { locked = false; }; }, assertIdle: (_id,_board,target) => { isolationIdle.push(target); },
    readMediaAsset: read, sourceUrl: p => p,
    producerSignature: (_r, t) => hash({ id: t.id, data: t.data }), protectedSignature: () => {const hook=selectedCaptured;selectedCaptured=undefined;hook?.();return hash({});},
    outputFingerprint: () => hash(board.nodes[0].data),
    changeRun: async (_id, update) => { const next = update(structuredClone(run)); if (next.assetReplacement) api.validateAgentAssetReplacementRecord(next.assetReplacement); run = next; writes++; await fs.writeFile(path.join(folder, 'run.json'), JSON.stringify(run)); afterSave?.(run); if (interrupt && run.assetReplacement?.phase === interrupt) throw Error('受控阶段中断：' + interrupt); },
    replaceNodeOutputs: (boardId, nodeId, before, after) => { assert.equal(boardId, 'board'); assert.equal(nodeId, 'node-producer'); for (const key of Object.keys(before)) assert.equal(stable(board.nodes[0].data[key]), stable(before[key])); Object.assign(board.nodes[0].data, structuredClone(after)); undo++; },
    flushBoards: async () => fs.writeFile(path.join(folder, 'board.json'), JSON.stringify(board)),
  };
  let replacer = api.createAgentOutputReplacer(ports);
  return {
    isolationAcquire,isolationIdle,assets, read, board, get replacer(){return replacer;}, get run() { return run; }, get task() { return run.tasks[0]; }, get writes() { return writes; }, get undo() { return undo; }, get locked() { return locked; },
    set interrupt(value) { interrupt = value; }, set afterSave(value){afterSave=value;}, set selectedCaptured(value){selectedCaptured=value;},
    saveBoard:ports.flushBoards, async cold(){run=JSON.parse(await readAgentFixture(path.join(folder,'run.json'),'utf8'));Object.assign(board,JSON.parse(await readAgentFixture(path.join(folder,'board.json'),'utf8')));replacer=api.createAgentOutputReplacer(ports);},
    async legacyJSON(){const value=JSON.parse(await readAgentFixture(path.join(folder,'run.json'),'utf8'));delete value.assetReplacement.retainedOutputs;await fs.writeFile(path.join(folder,'run.json'),JSON.stringify(value));},
    async adopt(oldAssetId = 'old', newAssetId = 'external') { return replacer.replace({ runId: 'run', taskId: 'producer', oldAssetId, newAssetId, reason: '明确采用隔离外部图库原资产', signal: signal() }); },
    check(media, r = run, t = r.tasks[0]) { return api.assertAgentForeignGroupMediaOwner(r, t, media); },
  };
}

// 只扩充受控端口fixture；视频样本为本地生成、ffprobe核验的16×16 H.264 1秒黑帧。
async function comfyFixture(name) {
  const f = await fixture(name), videoPath = path.join(dir, name, 'sibling-video.mp4');
  await fs.copyFile(path.resolve('scripts/fixtures/agent-retained-video.mp4'), videoPath);
  f.assets['sibling-video'] = { id: 'sibling-video', kind: 'video', path: videoPath, durationSec: 1, boardId: 'board', nodeId: 'node-producer', agentRun: { runId: 'run', taskId: 'producer', version: 1, attemptId: 'original-done' } };
  f.task.kind = 'comfy'; f.task.data = { templateId: 'original-comfy-template' };
  f.task.outputAssetIds.push('sibling-video'); f.task.attempts[0].assetIds.push('sibling-video');
  f.board.nodes[0].type = 'comfy'; f.board.nodes[0].data.videoResults = [videoPath];
  return f;
}

const tests = [];
async function test(name, check) {
  try { await check(); tests.push({ name, status: 'PASS' }); }
  catch (error) { tests.push({ name, status: 'FAIL', error: String(error), stack: error.stack }); }
}

await test('原输出锁和每次提交守卫都收到同一完整目标，不把范围判定降成run级跳过',async()=>{const f=await fixture('isolation-ports-normal');await f.adopt();const expected={runId:'run',taskId:'producer',oldAssetId:'old',newAssetId:'external'};assert.equal(f.isolationAcquire.length,1);assert(f.isolationIdle.length>1);for(const scope of [...f.isolationAcquire,...f.isolationIdle]){assert(scope,'缺少完整范围');assert.deepEqual(Object.fromEntries(Object.keys(expected).map(k=>[k,scope[k]])),expected);}});
await test('真实原prepared JSON恢复沿同ID传递原完整目标，提交后继续核对',async()=>{const f=await fixture('isolation-ports-cold');await f.saveBoard();f.interrupt='prepared';await assert.rejects(f.adopt(),/受控阶段中断/);const transactionId=f.run.assetReplacement.id;f.interrupt='';await f.cold();const start=f.isolationAcquire.length,completed=await f.replacer.recover('run','finish',signal());assert.equal(completed.id,transactionId);assert.equal(completed.phase,'committed');assert(f.isolationAcquire.length>start);for(const scope of [...f.isolationAcquire,...f.isolationIdle]){assert(scope,'恢复未携带完整目标');assert.equal(scope.runId,'run');assert.equal(scope.taskId,'producer');assert.equal(scope.oldAssetId,'old');assert.equal(scope.newAssetId,'external');}});

await test('原任务自有媒体具备精确 run/task/node/board、当前输出ID及合法版本时通过', async () => {
  const f = await fixture('owned'), media = await f.read('old');
  f.check(media);
  const later = structuredClone(f.run); later.revision = 3;
  f.check(media, later); f.check({ ...media, agentRun: { ...media.agentRun, version: 3 } }, later);
  assert.equal(f.writes, 0);
});
await test('自有媒体 run/task/node/board 或当前输出ID错位全部拒绝', async () => {
  const f = await fixture('owned-identity'), media = await f.read('old');
  for (const change of [m => { m.agentRun.runId = 'other'; }, m => { m.agentRun.taskId = 'other'; }, m => { m.nodeId = 'other'; }, m => { m.boardId = 'other'; }, m => { m.id = 'not-current'; }, m => { delete m.agentRun; }]) {
    const changed = structuredClone(media); change(changed); assert.throws(() => f.check(changed), ownerError);
  }
});
await test('自有媒体版本缺失、非整数、非安全整数、零负值及超出run版本全部拒绝', async () => {
  const f = await fixture('owned-version'), media = await f.read('old');
  for (const version of [undefined, 0, -1, 0.5, 2, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, '1']) assert.throws(() => f.check({ ...media, agentRun: { ...media.agentRun, version } }), ownerError);
});
await test('原replacer提交合法committed后可消费外部图库媒体，原归属和旧attempt逐值保留', async () => {
  const f = await fixture('committed'), external = await f.read('external'), before = structuredClone(f.run);
  await f.adopt();
  assert.equal(f.run.assetReplacement.phase, 'committed'); assert.equal(f.run.revision, 2); assert.equal(f.undo, 1); assert(!f.locked);
  // 原mediaProof会显式保留可选undefined键，按与生产指纹一致的持久化值比较。
  assert.equal(stable(f.run.assetReplacement.newAsset), stable(external)); assert.deepEqual(await f.read('external'), external);
  assert.equal(external.agentRun.runId, 'external-run-external'); assert.equal(external.boardId, 'external-board'); assert.equal(external.agentRun.version, 8);
  assert.deepEqual(f.task.attempts, before.tasks[0].attempts); assert.deepEqual(f.run.limits, before.limits); assert.equal(f.run.planningCalls, 0);
  assert.equal(api.agentAssetReplacementSuperseded(f.run, f.run.assetReplacement), false); f.check(external);
  await f.replacer.verifyCommitted('run', signal());
});
await test('committed采用后的旧媒体、SHA、元数据及原归属改写均拒绝', async () => {
  const f = await fixture('committed-tamper'); await f.adopt(); const external = await f.read('external');
  for (const change of [m => { m.sha256 = '0'.repeat(64); }, m => { m.width++; }, m => { m.height++; }, m => { m.kind = 'video'; }, m => { m.path += '.other'; }, m => { m.boardId = 'board'; }, m => { m.nodeId = 'node-producer'; }, m => { m.agentRun.runId = 'run'; }, m => { m.agentRun.taskId = 'producer'; }, m => { m.agentRun.version = 2; }, m => { m.agentRun.attemptId = 'rewritten'; }, m => { m.id = 'old'; }]) {
    const changed = structuredClone(external); change(changed); assert.throws(() => f.check(changed), adoptedError);
  }
  const old = await f.read('old'); assert.throws(() => f.check(old), adoptedError);
});
await test('真实文件字节变化产生新SHA时拒绝，恢复原字节后原采用媒体可通过', async () => {
  const f = await fixture('committed-bytes'); await f.adopt();
  await fs.appendFile(f.assets.external.path, Buffer.from([1]));
  const changed = await f.read('external'); assert.throws(() => f.check(changed), adoptedError);
  await fs.writeFile(f.assets.external.path, png); f.check(await f.read('external'));
});
await test('只有当前outputAssetIds精确等于committed回执才通过，单改ID不能绕过采用凭证', async () => {
  const f = await fixture('committed-output-ids'); await f.adopt(); const external = await f.read('external');
  for (const ids of [['old', 'sibling'], ['external'], ['sibling', 'external'], ['external', 'sibling', 'other']]) { const r = structuredClone(f.run); r.tasks[0].outputAssetIds = ids; assert.throws(() => f.check(external, r), adoptedError); }
});
await test('第二次真实采用只接受最近committed，原previous及外部原归属保留', async () => {
  const f = await fixture('latest-committed'); await f.adopt(); const first = structuredClone(f.run.assetReplacement);
  await f.adopt('external', 'external2'); assert.deepEqual(f.run.assetReplacement.previous, first);
  assert.equal(api.agentCommittedAssetReplacements(f.run.assetReplacement)[0].id, f.run.assetReplacement.id);
  f.check(await f.read('external2')); const prior = await f.read('external'); assert.throws(() => f.check(prior), adoptedError);
  assert.equal(f.run.assetReplacement.newAsset.agentRun.runId, 'external-run-external2'); assert.equal(f.undo, 2);
});
await test('prepared后真实abandon不删除前一次committed的有效采用', async () => {
  const f = await fixture('abandoned-keeps-committed'); await f.adopt(); const firstId = f.run.assetReplacement.id;
  f.interrupt = 'prepared'; await assert.rejects(f.adopt('external', 'external2'), /受控阶段中断/); f.interrupt = '';
  await f.replacer.recover('run', 'abandon', signal()); assert.equal(f.run.assetReplacement.phase, 'abandoned');
  assert.equal(api.agentCommittedAssetReplacements(f.run.assetReplacement)[0].id, firstId); f.check(await f.read('external'));
});

function completedNewAttempt(f) {
  const r = structuredClone(f.run), t = r.tasks[0], record = r.assetReplacement;
  t.status = 'succeeded'; t.outputAssetIds = ['fresh', 'sibling']; t.inputSignature = 'new-signature'; t.outputFingerprint = 'new-output';
  t.attempts.push({ id: 'new-done', status: 'done', startedAt: record.preparedAt + 1, finishedAt: record.preparedAt + 2, assetIds: [...t.outputAssetIds], signature: t.inputSignature, outputFingerprint: t.outputFingerprint });
  return r;
}
await test('满足原superseded全部条件的新done attempt可接替采用，重新核对自有媒体归属', async () => {
  const f = await fixture('superseded'); await f.adopt(); const r = completedNewAttempt(f), fresh = await f.read('fresh');
  assert.equal(api.agentAssetReplacementSuperseded(r, r.assetReplacement), true); f.check(fresh, r);
  for (const change of [m => { m.agentRun.runId = 'external'; }, m => { m.agentRun.taskId = 'other'; }, m => { m.nodeId = 'other'; }, m => { m.boardId = 'other'; }, m => { m.agentRun.version = 3; }, m => { m.id = 'not-output'; }]) { const media = structuredClone(fresh); change(media); assert.throws(() => f.check(media, r), ownerError); }
  const prior = await f.read('external'); assert.throws(() => f.check(prior, r), ownerError);
});
await test('伪新attempt缺任一superseded条件或尾部unknown时仍受committed约束', async () => {
  const f = await fixture('not-superseded'); await f.adopt(); const fresh = await f.read('fresh');
  const changes = [
    r => { r.tasks[0].status = 'pending'; }, r => { r.tasks[0].attempts.at(-1).status = 'submitted'; }, r => { r.tasks[0].attempts.at(-1).status = 'unknown'; },
    r => { r.tasks[0].attempts.at(-1).startedAt = r.assetReplacement.preparedAt - 1; }, r => { r.tasks[0].attempts.at(-1).assetIds = []; }, r => { r.tasks[0].attempts.at(-1).assetIds = ['other']; },
    r => { delete r.tasks[0].attempts.at(-1).signature; }, r => { r.tasks[0].inputSignature = 'other'; }, r => { delete r.tasks[0].attempts.at(-1).outputFingerprint; }, r => { r.tasks[0].outputFingerprint = 'other'; },
    r => { r.tasks[0].attempts.push({ id: 'later-unknown', status: 'unknown', startedAt: r.assetReplacement.preparedAt + 3 }); },
  ];
  for (const change of changes) { const r = completedNewAttempt(f); change(r); assert.equal(api.agentAssetReplacementSuperseded(r, r.assetReplacement), false); assert.throws(() => f.check(fresh, r), adoptedError); }
});
await test('原事务prepared/output_applied/board_saved及conflict状态阻断所有外部媒体归属放行', async () => {
  for (const phase of ['prepared', 'output_applied', 'board_saved']) {
    const f = await fixture('pending-' + phase); f.interrupt = phase; await assert.rejects(f.adopt(), /受控阶段中断/); assert.equal(f.run.assetReplacement.phase, phase);
    const media = await f.read('old'); assert.throws(() => f.check(media), /资产替换尚待核对/);
  }
  const f = await fixture('pending-conflict'); await f.adopt(); const r = structuredClone(f.run); r.assetReplacement.phase = 'conflict';
  const media = await f.read('external'); assert.throws(() => f.check(media, r), /资产替换尚待核对/);
});
await test('无资产采用时的原静态/组/跨任务输出pending仍先行阻断媒体归属', async () => {
  const f = await fixture('other-pending'), media = await f.read('old');
  for (const field of ['staticTextAdoption', 'groupInputAdoption', 'outputConsumerReceipts']) {
    const r = structuredClone(f.run); r[field] = field === 'outputConsumerReceipts' ? [{ phase: 'prepared' }] : { id: 'pending-' + field, phase: 'prepared' };
    assert.throws(() => f.check(media, r), /资产替换尚待核对/);
  }
});

await test('真实Comfy多输出采用仅替一个ID后，保留的自有图片和视频仍能通过归属守卫', async () => {
  const f = await comfyFixture('comfy-retained'); await f.adopt();
  assert.equal(f.run.assetReplacement.phase, 'committed'); assert.deepEqual(f.run.assetReplacement.afterOutputAssetIds, ['external', 'sibling', 'sibling-video']);
  assert.deepEqual(f.task.outputAssetIds, f.run.assetReplacement.afterOutputAssetIds); assert.equal(f.task.kind, 'comfy');
  assert.equal(api.agentAssetReplacementSuperseded(f.run, f.run.assetReplacement), false);
  f.check(await f.read('external')); f.check(await f.read('sibling')); f.check(await f.read('sibling-video'));
  const old = await f.read('old'); assert.throws(() => f.check(old), /最近原采用回执|原任务\/节点\/版本归属/);
  await f.replacer.verifyCommitted('run', signal());
});
await test('Comfy保留输出仍要求完整自有归属，错run/task/node/board/version及任意ID均拒绝', async () => {
  const f = await comfyFixture('comfy-retained-identity'); await f.adopt(); const retained = await f.read('sibling-video');
  f.check(retained);
  for (const change of [m => { m.agentRun.runId = 'other'; }, m => { m.agentRun.taskId = 'other'; }, m => { m.nodeId = 'other'; }, m => { m.boardId = 'other'; }, m => { delete m.agentRun; }, m => { m.agentRun.version = 0; }, m => { m.agentRun.version = 0.5; }, m => { m.agentRun.version = 3; }]) {
    const wrong = structuredClone(retained); change(wrong); assert.throws(() => f.check(wrong), ownerError);
  }
  const foreign = await f.read('external'); foreign.id = 'sibling-video'; assert.throws(() => f.check(foreign), ownerError);
  const arbitrary = structuredClone(retained); arbitrary.id = 'unlisted'; assert.throws(() => f.check(arbitrary), /最近原采用回执|原任务\/节点\/版本归属/);
  const disguisedNew = structuredClone(retained); disguisedNew.id = 'external'; assert.throws(() => f.check(disguisedNew), adoptedError);
});
await test('Comfy保留输出也核完整committed.after列表，缺失/重排/新增和复活old均拒绝', async () => {
  const f = await comfyFixture('comfy-retained-output-ids'); await f.adopt(); const retained = await f.read('sibling-video');
  f.check(retained);
  for (const ids of [['sibling-video'], ['sibling-video', 'sibling', 'external'], ['external', 'sibling', 'sibling-video', 'old'], ['old', 'sibling', 'sibling-video'], ['external', 'sibling', 'sibling-video', 'unlisted']]) {
    const r = structuredClone(f.run); r.tasks[0].outputAssetIds = ids; assert.throws(() => f.check(retained, r), adoptedError);
  }
});

// 原controller真实prepared持久JSON后重建controller；不模拟phase/供应商回执。
async function preparedMixed(name){const f=await comfyFixture(name);f.board.nodes[0].data.textOut='已有Comfy文字输出';await f.saveBoard();f.interrupt='prepared';await assert.rejects(f.adopt(),/受控阶段中断：prepared/);f.interrupt='';const disk=JSON.parse(await readAgentFixture(path.join(dir,name,'run.json'),'utf8'));assert.equal(disk.assetReplacement.phase,'prepared');assert.equal(f.undo,0);await f.cold();assert.deepEqual(f.run,disk);return f;}
await test('Comfy混合输出真实prepared JSON冷恢复原ID，保留图片视频文字和旧账本',async()=>{const f=await preparedMixed('mixed-cold-valid'),id=f.run.assetReplacement.id,before=structuredClone(f.board.nodes[0].data),old=structuredClone(f.task);await f.replacer.recover('run','finish',signal());assert.equal(f.run.assetReplacement.id,id);assert.equal(f.run.assetReplacement.phase,'committed');assert.deepEqual(f.board.nodes[0].data.videoResults,before.videoResults);assert.equal(f.board.nodes[0].data.textOut,before.textOut);assert.deepEqual(f.board.nodes[0].data.results,[...before.results,f.assets.external.path]);assert.deepEqual(f.task.attempts,old.attempts);assert.deepEqual(f.task.outputAssetIds,['external','sibling','sibling-video']);await f.replacer.verifyCommitted('run',signal());});
for(const field of ['textOut','videoResults'])await test('Comfy prepared冷恢复未选'+field+'漂移必须冲突且零CAS/零终态写',async()=>{const f=await preparedMixed('mixed-cold-drift-'+field);if(field==='textOut')f.board.nodes[0].data.textOut='本轮之外的编辑';else f.board.nodes[0].data.videoResults=[...f.board.nodes[0].data.videoResults,...f.board.nodes[0].data.videoResults];const before=stable(f.run),board=stable(f.board),writes=f.writes,undo=f.undo,state=await f.replacer.inspect('run');let recoveryError;try{await f.replacer.recover('run','finish',signal());}catch(e){recoveryError=String(e);}await fs.writeFile(path.join(dir,'mixed-cold-drift-'+field,'actual.json'),JSON.stringify({inspect:state.position,recoveryError,afterPhase:f.run.assetReplacement.phase,undoBefore:undo,undoAfter:f.undo,writesBefore:writes,writesAfter:f.writes}));assert.equal(state.position,'conflict','不得将未选输出漂移当原prepared-before');assert(recoveryError&&/未选|输出|冲突/.test(recoveryError),'漂移不得finish成功');assert.equal(f.undo,undo);assert.equal(f.writes,writes);assert.equal(stable(f.run),before);assert.equal(stable(f.board),board);});
await test('普通Comfy prepared发布后未选文字变化在输出CAS前拒绝',async()=>{const f=await comfyFixture('mixed-normal-drift');f.board.nodes[0].data.textOut='已有文字';f.afterSave=r=>{if(r.assetReplacement?.phase==='prepared')f.board.nodes[0].data.textOut='发布间隙的外部编辑';};await assert.rejects(f.adopt(),/未选|输出/);assert.equal(f.undo,0);assert.equal(f.run.assetReplacement.phase,'prepared');assert.equal(f.board.nodes[0].data.textOut,'发布间隙的外部编辑');});
await test('旧pending混合JSON缺少原未选证明明确拒绝且不现场补签',async()=>{const f=await preparedMixed('mixed-legacy-pending');await f.legacyJSON();await f.cold();const before=stable(f.run),writes=f.writes,state=await f.replacer.inspect('run');assert.equal(state.position,'conflict');await assert.rejects(f.replacer.recover('run','finish',signal()),/旧|未选|证明|输出/);assert.equal(f.writes,writes);assert.equal(f.undo,0);assert.equal(stable(f.run),before);assert.equal(f.run.assetReplacement.retainedOutputs,undefined);});
await test('旧terminal混合JSON缺少可选证明仍保留原记录和合法复验',async()=>{const f=await comfyFixture('mixed-legacy-terminal');f.board.nodes[0].data.textOut='原文字';await f.adopt();await f.legacyJSON();await f.saveBoard();await f.cold();const before=stable(f.run);await f.replacer.verifyCommitted('run',signal());assert.equal((await f.replacer.inspect('run')).position,'committed');assert.equal(stable(f.run),before);assert.equal(f.run.assetReplacement.retainedOutputs,undefined);});
await test('旧单图片pending JSON仍沿原同ID恢复，不扩大legacy默认拒绝',async()=>{const f=await fixture('image-legacy-pending');await f.saveBoard();f.interrupt='prepared';await assert.rejects(f.adopt(),/受控阶段中断/);f.interrupt='';await f.legacyJSON();await f.cold();const id=f.run.assetReplacement.id;await f.replacer.recover('run','finish',signal());assert.equal(f.run.assetReplacement.id,id);assert.equal(f.run.assetReplacement.phase,'committed');});

await test('选择槽冻结后原digest await期间同data原地改未选文字必须零写拒绝',async()=>{const name='mixed-original-await-window',f=await comfyFixture(name),data=f.board.nodes[0].data;data.textOut='await前原文字';let captured;const selectedReady=new Promise(resolve=>{captured=resolve;});f.selectedCaptured=()=>captured();const action=f.adopt();await selectedReady;assert.equal(f.board.nodes[0].data,data);assert.equal(f.writes,0);assert.equal(f.undo,0);const selectedBefore=stable(data.results);data.textOut='digest await间隙外部原地编辑';const selectedUnchangedAtEdit=selectedBefore===stable(data.results);let error;try{await action;}catch(e){error=String(e);}const actual={selectedUnchangedAtEdit,sameOriginalDataObject:f.board.nodes[0].data===data,selectedSlotsUnchanged:selectedBefore===stable(data.results),phase:f.run.assetReplacement?.phase,retainedText:f.run.assetReplacement?.retainedOutputs?.textOut,writes:f.writes,undo:f.undo,error};await fs.writeFile(path.join(dir,name,'actual.json'),JSON.stringify(actual));assert(error&&/未选|输出/.test(error),'捕获选择槽之后的await编辑不得重新作为初始值采用');assert.equal(f.writes,0);assert.equal(f.undo,0);assert.equal(data.textOut,'digest await间隙外部原地编辑');});
await test('未选文字原缺失到新增槽，真实prepared冷恢复拒绝且零写',async()=>{const f=await comfyFixture('mixed-absent-new-slot');assert.equal(Object.hasOwn(f.board.nodes[0].data,'textOut'),false);await f.saveBoard();f.interrupt='prepared';await assert.rejects(f.adopt(),/受控阶段中断/);f.interrupt='';await f.cold();f.board.nodes[0].data.textOut='另一路新增文字';const writes=f.writes,before=stable(f.run),board=stable(f.board);assert.equal((await f.replacer.inspect('run')).position,'conflict');await assert.rejects(f.replacer.recover('run','finish',signal()),/未选|输出|冲突/);assert.equal(f.writes,writes);assert.equal(f.undo,0);assert.equal(stable(f.run),before);assert.equal(stable(f.board),board);});
await test('选中视频时图片兄弟槽原地漂移，prepared冷恢复拒绝且零写',async()=>{const name='mixed-selected-video-image-drift',f=await comfyFixture(name),file=path.join(dir,name,'external-video.mp4');await fs.copyFile(path.resolve('scripts/fixtures/agent-retained-video.mp4'),file);f.assets['external-video']={...structuredClone(f.assets['sibling-video']),id:'external-video',path:file,boardId:'external-board',nodeId:'external-node',agentRun:structuredClone(f.assets.external.agentRun)};f.board.nodes[0].data.textOut='保留文字';await f.saveBoard();f.interrupt='prepared';await assert.rejects(f.adopt('sibling-video','external-video'),/受控阶段中断/);f.interrupt='';await f.cold();assert.equal(f.run.assetReplacement.slot.field,'videoResults');f.board.nodes[0].data.results[1]=f.assets.external2.path;const before=stable(f.run),board=stable(f.board),writes=f.writes;assert.equal((await f.replacer.inspect('run')).position,'conflict');await assert.rejects(f.replacer.recover('run','finish',signal()),/未选|输出|冲突/);assert.equal(f.writes,writes);assert.equal(f.undo,0);assert.equal(stable(f.run),before);assert.equal(stable(f.board),board);});

const result = {
  mode: '主树真实归属守卫',
  at: new Date().toISOString(), scope: '复用主树13例及真实原replacer；增加Comfy图片+视频多输出。只执行主树真实守卫；纯fingerprint与实际事务依赖不变',
  sources: { ownerFunctionSHA256: hash(ownerFunction), fingerprintFunctionSHA256: hash(fingerprintFunction), assetReplacementSHA256: hash(replacementSource) },
  tests, pass: tests.filter(t => t.status === 'PASS').length, fail: tests.filter(t => t.status === 'FAIL').length,
  newModelCalls: 0, externalRequests: 0,
  limitations: ['未执行readAgentGroupForeignFiles或Tauri文件/真实解码宿主；PNG尺寸由固定合法IHDR读取', '新done attempt及其他pending种类为受控账本fixture；不是新生成或原生UI/进程重启验收', 'conflict用合法committed记录改阶段检查阻断；其他采用/abandon/pending阶段由原replacer生成'],
};
await fs.writeFile(path.join(dir, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
if (result.fail) process.exitCode = 1;
