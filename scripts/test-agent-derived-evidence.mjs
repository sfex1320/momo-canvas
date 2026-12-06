// 真实纯规划/调度/证据/完成门/S3本地检查，只有文件运输与执行端口受控。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const modules = ['plan', 'scheduler', 'derivedTask', 'derivedQuality', 'derivedLifecycle', 'goalPlan', 'goalDeliveryEvidence', 'goalDeliveryProtocol', 'goalLifecycleHost', 'store'];
const built = await build({ stdin: { contents: modules.map(n => `export * from './src/core/agentRuntime/${n}';`).join('\n') + "\nexport * from './src/modules/agent/agentRunPresentation';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
let checks = 0;
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="2160"><path d="M0 0H3840V2160H0Z"/></svg>';
const enhanceData = { status: 'done', engine: 'local', target: '4k', result: 'G:/enhance.png', resultW: 3840, resultH: 2160, productionReady: true, qualityGate: 'passed' };
const vectorData = { status: 'done', result: 'G:/vector.svg', svg, resultW: 3840, resultH: 2160, pathCount: 1, productionReady: true, qualityScore: 92 };
const enhanceFacts = { width: 3840, height: 2160, sourceWidth: 1280, sourceHeight: 720 }, vectorFacts = { width: 3840, height: 2160, svg };
const pass = qs => qs.every(q => q.passed || q.severity === 'warning');
assert(pass(api.agentDerivedOutputChecks('enhanceLocal', enhanceData, enhanceFacts))); checks++;
assert(pass(api.agentDerivedOutputChecks('vectorize', vectorData, vectorFacts))); checks++;
// VTracer 的声明与注释都属于 SVG 文件头，文件与节点正文仍须逐字相同。
const svgRule = (nodeSvg, fileSvg) => api.agentDerivedOutputChecks('vectorize', { ...vectorData, svg: nodeSvg }, { ...vectorFacts, svg: fileSvg }).find(q => q.rule === 'derived-svg').passed;
const vtracerSvg = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generator: visioncortex VTracer -->\n${svg}`;
assert.equal(svgRule(vtracerSvg, vtracerSvg), true, '带 VTracer 注释的 SVG 应通过'); checks++;
const prologSvg = `<?xml version="1.0"?>\n<!-- 一 -->\n<!DOCTYPE svg PUBLIC "example > id" "example.dtd" [<!ENTITY mark "a > b">]>\n<!-- 二 -->\n<!DOCTYPE svg>\n${svg}`;
assert.equal(svgRule(prologSvg, prologSvg), true, '多个注释和 DOCTYPE 均应通过'); checks++;
const commentInDtd = `<!DOCTYPE svg [<!-- ] > --> <!ENTITY mark '>'>]>${svg}`;
assert.equal(svgRule(commentInDtd, commentInDtd), true, 'DOCTYPE 内注释和引号不能提前结束声明'); checks++;
for (const invalid of [`<!-- <svg></svg> -->\n<html></html>`, `<svg-other></svg>`, `${svg} trailing`, `<html>${svg}</html>`, `<!-- 未结束 ${svg}`, `<!DOCTYPE svg [${svg}`]) {
  assert.equal(svgRule(invalid, invalid), false, `非 SVG 根或结尾不可通过：${invalid}`); checks++;
}
assert.equal(svgRule(svg, vtracerSvg), false, '文件正文与节点正文不一致必须拒绝'); checks++;
for (const [kind, data, facts] of [
  ['enhanceLocal', enhanceData, { ...enhanceFacts, width: 1920 }],
  ['enhanceLocal', { ...enhanceData, qualityGate: 'warning', productionReady: false }, enhanceFacts],
  ['enhanceLocal', { ...enhanceData, engine: 'seedvr', report: '已改用本地' }, enhanceFacts],
  ['enhanceLocal', { ...enhanceData, engine: 'vector', qualityGate: undefined, productionReady: false }, enhanceFacts],
  ['vectorize', { ...vectorData, productionReady: undefined, qualityScore: undefined }, vectorFacts],
  ['vectorize', { ...vectorData, productionReady: false }, vectorFacts],
  ['vectorize', { ...vectorData, pathCount: 0 }, vectorFacts],
  ['vectorize', vectorData, { ...vectorFacts, svg: '<svg></svg>' }],
]) { assert(!pass(api.agentDerivedOutputChecks(kind, data, facts))); checks++; }
const baseTask = (id, kind, data, dependsOn = [], inputs = []) => ({ id, nodeId: 'run_' + id, goal: id, kind, data, dependsOn, inputs, agent: 'production', skills: [], priority: 50, status: 'succeeded', attempts: [], outputAssetIds: [], quality: [], inputSignature: 'input-' + id });
function fixture() {
  const tasks = [baseTask('up', 'enhanceLocal', { engine: 'local', target: '4k' }, [], ['source']), baseTask('vec', 'vectorize', {}, ['up'])];
  const nodes = tasks.map((t, i) => ({ id: t.nodeId, type: t.kind, position: { x: i * 400, y: 0 }, data: structuredClone(i ? vectorData : enhanceData) }));
  const assets = tasks.map((t, i) => ({ id: 'asset-' + t.id, path: i ? vectorData.result : enhanceData.result, kind: i ? 'vector' : 'image', nodeId: t.nodeId, boardId: 'board', name: t.id, agentRun: { runId: 'run', taskId: t.id, attemptId: 'attempt-' + t.id } }));
  const run = { schemaVersion: 1, id: 'run', boardId: 'board', conversationId: 'conversation', goal: '放大到4K并矢量化', revision: 1, status: 'paused', mode: 'autonomous', applied: true, tasks, summary: '本地派生', assumptions: [], questions: [], events: [], limits: { maxCalls: 12, maxCost: 0, maxRetries: 0, maxParallel: 2, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false }, createdAt: 1, updatedAt: 1 };
  run.goalSupervisor = api.createAgentGoalState(run.goal, 'p::chat', 'models'); run.goalSupervisor.manifestFrozen = true;
  run.goalSupervisor.deliverables = [{ id: 'full-goal', kind: 'goal', title: run.goal, sourceText: run.goal, required: true }, { id: 'upscale', kind: 'image', title: '放大到4K', sourceText: '放大到4K', required: true }, { id: 'vector', kind: 'image', title: '矢量化', sourceText: '矢量化', required: true }, { id: 'delivery', kind: 'delivery', title: run.goal, sourceText: run.goal, required: true }];
  tasks.forEach((t, i) => {
    const outputFingerprint = api.agentDerivedNodeOutputFingerprint(nodes[i].data), quality = api.agentDerivedOutputChecks(t.kind, nodes[i].data, i ? vectorFacts : enhanceFacts);
    const proof = { schemaVersion: 1, kind: t.kind, costClass: 'free-local', runId: run.id, boardId: run.boardId, taskId: t.id, nodeId: t.nodeId, attemptId: 'attempt-' + t.id, inputSignature: t.inputSignature, outputFingerprint, sourceTaskIds: t.dependsOn, inputNodeIds: t.inputs, engine: i ? 'vectorize' : 'local', assets: [{ assetId: assets[i].id, kind: assets[i].kind, path: assets[i].path, sha256: createHash('sha256').update(i ? svg : 'native-image').digest('hex'), width: 3840, height: 2160 }], checks: quality, ...(i ? { objects: 1, qualityScore: 92 } : {}) };
    Object.assign(t, { outputFingerprint, quality, outputAssetIds: [assets[i].id], attempts: [{ id: proof.attemptId, status: 'done', signature: t.inputSignature, outputFingerprint, assetIds: [assets[i].id], derived: proof, startedAt: 1, finishedAt: 2, estimatedCost: 0 }] });
  });
  const ctx = { boardId: run.boardId, conversationId: run.conversationId, nodes, edges: [{ source: 'source', target: tasks[0].nodeId }, { source: tasks[0].nodeId, target: tasks[1].nodeId }], assets, assetVersions: {}, nodeSourceHashes: {}, assetByteHashes: Object.fromEntries(tasks.map(t => [t.outputAssetIds[0], t.attempts[0].derived.assets[0].sha256])), reuseSourceHashes: {}, taskSources: Object.fromEntries(tasks.map(t => [t.id, { input: t.inputSignature, output: t.outputFingerprint }])) };
  return { run, ctx, tasks, nodes, assets };
}
const f = fixture(), packet = api.buildAgentGoalDeliveryEvidence(f.run, f.ctx);
const saved = JSON.parse(JSON.stringify({ ...f.run, modelsSignature: 'models', contextSignatures: { source: 'source-signature' } }));
api.validateAgentRunRecords([saved]); checks++;
const frozen = api.captureAgentDerivedHistory([saved]), tampered = structuredClone(saved); tampered.tasks[0].attempts[0].derived.checks[0].evidence = '改写历史'; assert.throws(() => api.assertAgentDerivedHistory(frozen, [tampered]), /不得删除或改写/); checks++;
assert.equal(packet.candidates.filter(c => c.kind === 'derived').length, 2); assert(packet.candidates.every(c => c.currentSourceVerified)); checks += 2;
assert.deepEqual(packet.candidates[1].facts.sourceTaskIds, ['up']); assert.equal(packet.candidates[1].facts.costClass, 'free-local'); checks += 2;
const decision = { action: 'complete', summary: '完成本地派生', evidenceSchemaVersion: 1, evidenceFingerprint: packet.sourceFingerprint, assessments: Object.fromEntries(packet.rows.map(row => [row.id, { candidateIds: row.id === 'upscale' ? [packet.candidates[0].id] : row.id === 'vector' ? [packet.candidates[1].id] : packet.candidates.map(c => c.id), verdict: 'supported', reason: '受控语义选择实际派生回执；非模型审核' }])) };
const resolution = api.resolveAgentGoalDeliveryEvidence(f.run, packet, packet, decision); assert(resolution.ready); assert(api.verifyAgentGoalCompletion(f.run, resolution.coverage).ok); checks += 2;
for (const mutate of [g => g.tasks[0].attempts[0].derived.checks[0].passed = false, g => g.tasks[0].attempts[0].derived.nodeId = 'foreign', g => g.tasks[0].attempts[0].derived.assets[0].sha256 = '', g => g.tasks[0].attempts[0].derived.inputSignature = 'stale', g => g.tasks[0].attempts.push({ id: 'new', status: 'unknown' })]) {
  const g = fixture(); mutate(g); assert.equal(api.buildAgentGoalDeliveryEvidence(g.run, g.ctx).candidates.filter(c => c.kind === 'derived' && c.taskIds.includes('up')).length, 0); assert.equal(api.verifyAgentGoalCompletion(g.run, resolution.coverage).ok, false); checks += 2;
}
const stale = structuredClone(f.ctx); stale.assetByteHashes[f.assets[0].id] = '3'.repeat(64); const stalePacket = api.buildAgentGoalDeliveryEvidence(f.run, stale);
assert.equal(stalePacket.rows.find(r => r.id === 'upscale').candidateIds.length, 0, '失效放大不再可选；矢量不能代替放大证据');
assert.equal(stalePacket.rows.find(r => r.id === 'vector').candidateIds.length, 1, '真实矢量仍可用于矢量要求，未因放大失效被误删');
assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run, packet, stalePacket, decision).ready, false); checks += 2;
const artifact = (t, asset) => ({ id: asset.id, assetId: asset.id, path: asset.path, sha256: t.attempts[0].derived.assets[0].sha256, runId: 'run', boardId: 'board', taskId: t.id, attemptId: t.attempts[0].id, attemptSignature: t.inputSignature, sourceSignature: t.outputFingerprint, kind: 'image', revision: 1 });
for (const [i, t] of f.tasks.entries()) {
  const input = { run: f.run, task: t, artifacts: [artifact(t, f.assets[i])], criteria: [{ id: 'derived', instruction: '本地派生', source: f.run.goal }], snapshot: 'source', signal: new AbortController().signal };
  const ports = { dataUrl: async () => 'data:image/png;base64,AAAA', dimensions: async () => ({ w: 3840, h: 2160 }) };
  assert.equal((await api.reviewAgentDerivedArtifacts(input, ports)).verdict, 'PASS'); checks++;
  assert.equal((await api.reviewAgentDerivedArtifacts({ ...input, artifacts: [{ ...input.artifacts[0], sha256: 'changed' }] }, ports)).verdict, 'FAIL'); checks++;
  assert.equal((await api.reviewAgentDerivedArtifacts(input, { ...ports, dimensions: async () => ({ w: 100, h: 100 }) })).verdict, 'FAIL'); checks++;
}
const view = api.deriveAgentRunPresentation(f.run, { boardId: 'board', nodes: f.nodes });
assert.equal(view.results.filter(r => r.kind === 'derived').length, 2); assert(view.results[0].dimensions.includes('3840')); assert(view.results[1].previewSrc.startsWith('data:image/svg+xml')); assert.deepEqual(api.selectAgentRunResultNodes(view, { boardId: 'board', nodes: f.nodes }), ['run_up', 'run_vec']); checks += 4;
const changedNodes = structuredClone(f.nodes); changedNodes[0].data.result = 'changed'; assert.equal(api.deriveAgentRunPresentation(f.run, { boardId: 'board', nodes: changedNodes }).results[0].available, false); checks++;
changedNodes[0].data.resultW = 100; assert.equal(api.deriveAgentRunPresentation(f.run, { boardId: 'board', nodes: changedNodes }).results[0].dimensions, '3840×2160'); checks++;
// 同调度器成功重入零调用；中断/重载不自动重提，不新建第二个固定节点。
let run = structuredClone(f.run), calls = 0; run.status = 'ready'; run.authorization = { revision: 1, confirmedAt: 1 };
const ports = { get: () => run, change: async fn => { run = fn(structuredClone(run)); }, inspect: async t => ({ signature: t.inputSignature, resource: 'local', estimatedCost: 0, subscription: false }), execute: async () => { calls++; throw Error('成功任务不可再执行'); } };
await api.scheduleAgentRun(ports, new AbortController().signal); assert.equal(calls, 0); assert.equal(run.status, 'succeeded'); checks += 2;
const interrupted = structuredClone(f.run); interrupted.tasks[1].status = 'running'; interrupted.tasks[1].attempts[0].status = 'submitted';
const recovered = api.recoverAgentRuns([interrupted])[0]; assert.equal(recovered.tasks[1].status, 'needs_review'); assert.equal(recovered.tasks[1].attempts[0].status, 'unknown'); assert.equal(recovered.tasks[1].nodeId, 'run_vec'); checks += 3;
// 首次调度按图片依赖串行落到原固定节点；本地步骤零费用，回执持久化后成功重入零重跑。
run = structuredClone(f.run); run.status = 'ready'; run.authorization = { revision: 1, confirmedAt: 1 }; run.tasks.forEach(t => Object.assign(t, { status: 'pending', attempts: [], outputAssetIds: [], quality: [], outputFingerprint: undefined }));
const order = [];
ports.execute = async (t, submit) => { await submit(); order.push(t.id); const a = run.tasks.find(v => v.id === t.id).attempts.at(-1), source = f.tasks.find(v => v.id === t.id), derived = { ...source.attempts[0].derived, attemptId: a.id }; return { status: 'done', outputs: [source.kind], assetIds: source.outputAssetIds, outputFingerprint: source.outputFingerprint, quality: source.quality, derived }; };
await api.scheduleAgentRun(ports, new AbortController().signal); assert.deepEqual(order, ['up', 'vec']); assert.equal(run.tasks[0].attempts[0].estimatedCost, 0); assert.equal(run.tasks[1].attempts[0].derived.attemptId, run.tasks[1].attempts[0].id); assert.deepEqual(run.tasks.map(t => t.nodeId), ['run_up', 'run_vec']); checks += 4;
run.status = 'ready'; await api.scheduleAgentRun(ports, new AbortController().signal); assert.deepEqual(order, ['up', 'vec']); checks++;
// 生产生命周期宿主确实走本地分支，不选视觉模型、不占模型审核次数；重复核验复用本地回执。
let localRun = structuredClone(f.run); localRun.goalLifecycle = api.createAgentGoalLifecycleState(); let modelCalls = 0;
const lifePorts = { get: () => localRun, change: async (_id, fn) => { localRun = fn(structuredClone(localRun)); }, list: () => [localRun], load: async () => {}, assets: () => f.assets, source: (_r, t) => t.inputSignature + ':' + t.outputFingerprint, readBytes: async p => new TextEncoder().encode(p.endsWith('.svg') ? svg : 'native-image'), dataUrl: async () => 'data:image/png;base64,AAAA', dimensions: async () => ({ w: 3840, h: 2160 }), model: () => { modelCalls++; throw Error('本地派生不能选视觉模型'); }, callChat: async () => { modelCalls++; throw Error('禁止模型'); }, rework: async () => { throw Error('不能重跑原任务'); }, continueGoal: async () => {}, queryOriginal: async () => 'unverified', recoverOriginal: async () => {}, layoutVerified: () => true };
const host = api.createAgentGoalLifecycleHost(lifePorts), localCheck = await host.prepareAgentGoalLifecycle('run', new AbortController().signal);
assert.equal(localCheck.blocked, false); assert.equal(modelCalls, 0); assert.equal(localRun.goalLifecycle.reviews.length, 2); assert(localRun.goalLifecycle.reviews.every(v => v.model === 'local-evidence')); checks += 4;
await host.prepareAgentGoalLifecycle('run', new AbortController().signal); assert.equal(localRun.goalLifecycle.reviews.length, 2); assert.equal(api.agentGoalLifecycleCalls(localRun), 0); checks += 2;
const delivered = await host.verifyAgentGoalDelivery('run', resolution.coverage, new AbortController().signal); assert.equal(delivered.ok, true); assert.equal(modelCalls, 0); checks += 2;
// 文件型派生证据不能被计成额外图片；此处仅测试冻结证据表，不冒充真实PSD文件检查。
const psdFixture = fixture(), psdTask = psdFixture.tasks[1], psdProof = psdTask.attempts[0].derived;
const psdFiles = [{ name: '秋日海报.psd', layerCount: 5, editableTextCount: 2, fallbackText: [], storage: 'file' }];
psdTask.kind = 'psdExport'; psdTask.data = { title: '秋日海报' };
psdProof.kind = psdProof.engine = 'psdExport'; psdProof.assets[0].kind = 'other'; psdProof.assets[0].path = 'G:/fixture/秋日海报.psd';
psdProof.checks = ['derived-output', 'psd-readback', 'psd-layer-order', 'psd-layer-geometry', 'psd-editable-text', 'psd-composite', 'psd-layer-composite', 'psd-saved'].map(rule => ({ rule, passed: true, evidence: '冻结证据表的合成夹具' }));
psdProof.facts = { fileRecords: true, files: psdFiles }; psdTask.quality = psdProof.checks;
psdFixture.assets[1].kind = 'other'; psdFixture.assets[1].path = psdProof.assets[0].path;
const psdPacket = api.buildAgentGoalDeliveryEvidence(psdFixture.run, psdFixture.ctx), psdCandidate = psdPacket.candidates.find(c => c.facts.kind === 'psdExport');
assert(psdCandidate, '真实登记的文件证据仍须可供交付采用');
assert.equal(psdCandidate.mediaKind, undefined, 'PSD文件不得冒充额外图片满足数量要求');
assert.deepEqual(psdCandidate.facts.psdFiles, psdFiles, '总控须看到真实图层数、可编辑文字数及回退说明');
assert.equal(psdPacket.candidates.filter(c => c.mediaKind === 'image').length, 1); checks += 4;
console.log(`PASS ${checks} derived checks: outputs, bytes, evidence, complete, feed and recovery; model/network/GPU calls=0`);
