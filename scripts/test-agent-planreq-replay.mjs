// 真实 run4 的离线回放：裁剪执行证明保留，不能自证为用户要求的放大结果。
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-ctx/planreq-replay');
await mkdir(evidence, { recursive: true });
const fixtureText = await readFile('scripts/fixtures/p19-planreq-replay.json', 'utf8');
const fixture = JSON.parse(fixtureText), before = JSON.stringify(fixture);
const originalFetch = globalThis.fetch;
let networkRequests = 0;
globalThis.fetch = () => { networkRequests++; throw Error('回放禁止网络'); };
const bundled = await build({ stdin: { resolveDir: root, contents: [
  "export * from './src/core/agentRuntime/plan';",
  "export * from './src/core/agentRuntime/goalPlan';",
  "export * from './src/core/agentRuntime/goalSupervisor';",
  "export * from './src/core/agentRuntime/goalDeliveryEvidence';",
  "export * from './src/core/agentRuntime/derivedQuality';",
].join('\n') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, require);
const api = mod.exports, results = [], metrics = {};
async function check(name, fn) {
  try { await fn(); results.push({ name, passed: true }); }
  catch (error) { results.push({ name, passed: false, error: error.stack ?? String(error) }); }
}
const sourceId = fixture.source.id;
const resources = (full = false) => ({ skills: [...new Set(fixture.planned.tasks.flatMap(t => t.skills))], comfyTemplates: [], imageNodeIds: [sourceId], requirementImageNodeIds: [sourceId], imageSizes: { [sourceId]: fixture.source.pixels }, userText: full ? fixture.run.goal : fixture.userOriginal, requirementTexts: full ? fixture.run.goalSupervisor.deliverables.map(d => d.sourceText) : [] });
const draft = () => api.validateAgentPlan(structuredClone(fixture.planned), [sourceId]);
function corrected(target) {
  const plan = draft(), task = plan.tasks.find(t => t.id === 'upscale_4k');
  task.kind = 'enhanceLocal'; task.data = { engine: 'local', target };
  return plan;
}
function assertCorrection(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  assert.match(text, /enhanceLocal/u, '修正提示必须指出真实放大任务');
  assert(text.includes(sourceId), '修正提示必须指向真实原图节点');
  assert.match(text, /inputs/u);
  assert.match(text, /engine/u);
  assert.match(text, /local/u);
  assert.match(text, /target/u);
  assert.match(text, /4k/iu);
}
function evidenceFor(run) {
  const assets = run.tasks.flatMap(t => t.attempts.at(-1).derived.assets.map(p => ({ id: p.assetId, kind: p.kind, path: p.path, boardId: run.boardId, nodeId: t.nodeId, agentRun: { runId: run.id, taskId: t.id, attemptId: t.attempts.at(-1).id } })));
  return api.buildAgentGoalDeliveryEvidence(run, { boardId: run.boardId, conversationId: run.conversationId, nodes: fixture.board.nodes, edges: fixture.board.edges, assets, assetVersions: {}, nodeSourceHashes: {}, reuseSourceHashes: {}, assetByteHashes: Object.fromEntries(run.tasks.flatMap(t => t.attempts.at(-1).derived.assets.map(p => [p.assetId, p.sha256]))), taskSources: Object.fromEntries(run.tasks.map(t => [t.id, { input: t.inputSignature, output: t.outputFingerprint }])) });
}

await check('真实夹具保留用户原话、24项要求、849裁剪事实和被拒prompt；脱敏且精简', () => {
  assert.equal(fixture.schemaVersion, 1);
  assert.equal(fixture.provenance.runId, 'agent_SNV44ESqgyKRF2');
  assert.equal(fixture.run.goalSupervisor.deliverables.length, 24);
  assert.equal(fixture.run.tasks.length, 2);
  assert.equal(fixture.run.tasks[0].attempts.at(-1).derived.assets[0].width, 849);
  assert.equal(fixture.run.tasks[0].attempts.at(-1).derived.engine, 'crop');
  assert.equal(JSON.parse(fixture.run.goalSupervisor.receipts[0].responseText).tasks[0].kind, 'prompt');
  assert(!/[A-Za-z]:[\\/]/u.test(fixtureText), '不含本机绝对路径');
  assert(!/data:image|base64,|<svg|<path|apiKey|access_token/iu.test(fixtureText), '不保留媒体、SVG正文或密钥');
  assert(Buffer.byteLength(fixtureText) < 60000, '只保存可回放的最小事实，不复制完整849KB记录');
});
await check('真实初次crop计划拒绝并给出enhanceLocal原图local4k改正示例', () => {
  assert.throws(() => api.validateAgentPlanResources(draft(), resources()), error => { assertCorrection(error.message); assert.match(error.message, /裁剪|裁切/u); metrics.planningRejection = error.message; return true; });
});
await check('同源本地enhanceLocal target4k满足纯用户原话', () => {
  assert.doesNotThrow(() => api.validateAgentPlanResources(corrected('4k'), resources()));
  metrics.correctedUserTarget = { engine: 'local', target: '4k', longEdge: 3840 };
});
await check('完整记录另有4096要求，不将4K3840假报4096；显式4096通过', () => {
  assert.throws(() => api.validateAgentPlanResources(corrected('4k'), resources(true)), /4096/u);
  assert.doesNotThrow(() => api.validateAgentPlanResources(corrected({ longEdge: 4096 }), resources(true)));
  metrics.fullRecordTarget = { longEdge: 4096, reason: '真实原文及登记要求包含Agent补充的4096；纯用户4K另行回放，不改写历史冲突' };
});
await check('historical沿旧规则读取原crop计划', () => {
  const plan = api.validateAgentPlan(structuredClone(fixture.planned), [sourceId], { mode: 'historical' });
  assert.doesNotThrow(() => api.validateAgentPlanResources(plan, { ...resources(true), mode: 'historical' }));
});
await check('真实prompt补救仍拒绝，decisionFeedback明确append放大及正确inputs/data', () => {
  const run = structuredClone(fixture.run), receipt = run.goalSupervisor.receipts[0];
  const response = JSON.parse(receipt.responseText);
  assert.throws(() => api.appendAgentGoalPlan(run, response.tasks), /工具动作|enhanceLocal/u);
  const feedback = api.agentGoalObservation(run).decisionFeedback;
  assert(feedback, '须反馈这条实际被拒决定');
  assert.equal(feedback.lastRejected.receiptId, receipt.id);
  assertCorrection(feedback);
  assert.match(JSON.stringify(feedback), /append/u);
  metrics.repairFeedback = feedback;
});
await check('裁剪derived回执可读且保留，当前放大要求不能采用它或矢量为放大证据', () => {
  const run = structuredClone(fixture.run), crop = run.tasks.find(t => t.id === 'upscale_4k');
  const originalProof = JSON.stringify(crop.attempts.at(-1).derived);
  assert(api.agentDerivedEvidenceCurrent(run, crop), '真实裁剪检查仍有效，不能篡改历史执行事实');
  const packet = evidenceFor(run), candidate = packet.candidates.find(c => c.taskIds.includes(crop.id));
  assert(candidate, '真实裁剪仍进入原始事实候选表，按要求筛选用途');
  assert.equal(candidate.facts.kind, 'imageEdit');
  assert.equal(candidate.facts.width, 849);
  const rows = packet.rows.filter(row => /放大到4K/u.test(row.sourceText) && row.kind === 'image');
  assert(rows.length, '真实登记有4K放大条目');
  for (const row of rows) assert.equal(row.candidateIds.length, 0, 'crop和vectorize都不能冒充放大执行');
  assert.equal(JSON.stringify(crop.attempts.at(-1).derived), originalProof);
  metrics.derived = { candidates: packet.candidates.length, excludedCrop: candidate.id, enhanceRows: rows.map(r => ({ id: r.id, candidateIds: r.candidateIds })) };
});
await check('旧coverage直接引用crop也不能绕过当前放大交付门，historical保持旧语义', () => {
  const run = structuredClone(fixture.run), row = run.goalSupervisor.deliverables.find(d => d.kind === 'image' && /放大到4K/u.test(d.sourceText));
  run.goalSupervisor.deliverables = [row];
  const coverage = [{ deliverableId: row.id, taskIds: ['upscale_4k'], evidence: '真实文件为849×849，crop检查通过。' }];
  const current = api.verifyAgentGoalCompletion(run, coverage);
  assert.equal(current.ok, false, '真实裁剪成功不能等于4K放大完成');
  assert.match(current.reason, /放大|enhanceLocal|4K/u);
  assert.equal(api.verifyAgentGoalCompletion(run, coverage, 'historical').ok, true, '历史完成语义保持不重判');
  metrics.completionRejection = current.reason;
});

assert.equal(JSON.stringify(fixture), before, '回放不改写夹具');
assert.equal(networkRequests, 0);
globalThis.fetch = originalFetch;
const summary = { passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, networkRequests, fixtureBytes: Buffer.byteLength(fixtureText), metrics, results };
await writeFile(join(evidence, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
for (const row of results.filter(r => !r.passed)) console.error('FAIL ' + row.name + '\n' + row.error);
console.log('planreq run4 replay ' + summary.passed + '/' + results.length + ', network=' + networkRequests);
if (summary.failed) process.exitCode = 1;
