// 只运行确定性分区与事务校验；质量记录留在账本，不产生画布便签或空组。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

const root = process.cwd(), require = createRequire(resolve('package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { resolveDir: root, contents: "export * from './src/core/agentRuntime/semanticCanvasSections';export * from './src/core/agentRuntime/semanticCanvasLayout';export * from './src/core/agentRuntime/canvasLayout';export * from './src/core/agentRuntime/reusedAssetEvidence';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';" }, bundle: true, platform: 'node', format: 'cjs', write: false, packages: 'external', loader: { '.md': 'text' }, logLevel: 'error', plugins: [{ name: '禁止应用边界', setup(b) {
  b.onResolve({ filter: /.*/ }, a => a.kind === 'dynamic-import' ? { path: a.path, external: true } : a.path.endsWith('/capability/index') ? { path: 'capability', namespace: 'off' } : undefined);
  b.onLoad({ filter: /.*/, namespace: 'off' }, () => ({ contents: 'export const registerCapability=()=>{};', loader: 'ts' }));
} }] });
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
globalThis.fetch = () => { throw Error('质量分区测试禁止网络'); };
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA1cAAAAASUVORK5CYII=';
const goal = '保留用户目标、实际作品、复用素材、交付四个分区。';
const check = { rule: 'fresh-output', passed: true, evidence: '本次执行的真实输出' };
async function fixture() {
  const text = '写故事并画两张插图。';
  const nodes = [
    { id: 'brief-node', type: 'prompt', position: { x: 0, y: 0 }, data: { status: 'done', text, name: '原话' } },
    { id: 'image-node', type: 'imageGen', position: { x: 500, y: 0 }, data: { status: 'done', results: [png], picked: 0, name: '插图' } },
    { id: 'reuse-node', type: 'image', position: { x: 0, y: 400 }, data: { status: 'done', src: png, name: '参考图' } },
  ];
  const output = api.agentFingerprint({ results: [png], picked: 0 });
  const task = (id, kind, nodeId, data, extra = {}) => ({ id, kind, nodeId, data, goal: kind === 'prompt' ? text : '绘制森林探险插图', status: 'succeeded', dependsOn: [], inputs: [], agent: 'creative', skills: [], attempts: [], quality: [], outputAssetIds: [], ...extra });
  const run = { schemaVersion: 1, id: 'clean-run', boardId: 'board', conversationId: 'chat', goal, mode: 'autonomous', status: 'succeeded', revision: 3, applied: true, tasks: [task('brief', 'prompt', 'brief-node', { text }), task('image', 'imageGen', 'image-node', {}, { dependsOn: ['brief'], attempts: [{ id: 'actual-attempt', status: 'done', signature: 'input', outputFingerprint: output, assetIds: ['new-image'], contentChecks: [structuredClone(check)] }], quality: [structuredClone(check)], outputAssetIds: ['new-image'], outputFingerprint: output, inputSignature: 'input' })], events: [], questions: [], goalSupervisor: { enabled: true, manifestFrozen: false, toolReceipts: [] } };
  const asset = { id: 'reused-image', kind: 'image', path: 'memory.png', name: '参考图' }, result = { kind: 'done', data: { receipt: await api.createReusedAssetReceipt(asset, nodes[2], run.boardId, run.conversationId, false) } };
  run.goalSupervisor.toolReceipts.push({ id: 'reuse', tool: 'assets.reuse', status: 'intent' });
  api.bindReusedAssetReceipt(run, 'reuse', result);
  Object.assign(run.goalSupervisor.toolReceipts[0], { status: 'done', result });
  return { conversationId: 'chat', runs: [run], board: { activeId: 'board', nodes, edges: [{ id: 'e', source: 'brief-node', target: 'image-node' }] } };
}
const tests = [];
async function test(name, fn) { await fn(); tests.push({ name, exitCode: 0 }); console.log('PASS ' + name); }
await test('没有质量便签仍从同run同revision任务记录证明交付，画布只建真实成员分区', async () => {
  const s = await fixture(), run = s.runs[0], before = JSON.stringify(s), c = api.deriveSemanticCanvasSections(s, run.id);
  assert.deepEqual(c.unmet, []);
  assert.equal(c.recordSections.length, 1);
  assert.deepEqual({ ...c.recordSections[0], fingerprint: '<hash>' }, { category: 'delivery', runId: run.id, revision: run.revision, fingerprint: '<hash>' });
  assert.equal(JSON.stringify(s), before, '读取分类不能写账本或画布');
  let id = 0;
  const plan = api.planSemanticCanvasLayout(s.board.nodes, s.board.edges, c, {}, () => String(++id));
  assert.equal(plan.satisfied, true);
  assert.deepEqual(plan.sections.map(r => r.category), ['goal', 'work', 'material']);
  assert(plan.sections.every(r => r.nodeIds.length), '不得创建空交付组补数');
  s.board.nodes = api.materializeWorkbenchTransaction(s.board.nodes, s.board.edges, plan.transaction);
  assert.equal(s.board.nodes.some(n => n.id === run.id + '_quality'), false);
  assert.equal(api.verifySemanticCanvasSections(s, run.id, plan.sections, plan.source), true);
  for (const mutate of [
    v => v.runs[0].revision++,
    v => v.runs[0].tasks[1].quality[0].evidence += '变化',
    v => v.runs[0].tasks[1].attempts[0].contentChecks[0].evidence += '变化',
    v => v.runs[0].tasks[1].attempts[0].id += '-other',
    v => v.runs[0].applied = false,
    v => v.runs[0].conversationId = 'other',
    v => v.runs[0].boardId = 'other',
    v => v.board.edges[0].source = 'reuse-node',
    v => v.board.nodes.find(n => n.id === 'image-node').data.results = ['changed'],
  ]) {
    const altered = structuredClone(s); mutate(altered);
    assert.equal(api.verifySemanticCanvasSections(altered, run.id, plan.sections, plan.source), false, '记录/来源/几何变化须重新核验');
  }
  const fake = structuredClone(plan.source); fake.recordSections[0].fingerprint = 'forged';
  assert.equal(api.verifySemanticCanvasSections(s, run.id, plan.sections, fake), false);
  delete fake.recordSections;
  assert.equal(api.verifySemanticCanvasSections(s, run.id, plan.sections, fake), false, '不能删除记录证明后放行');
});
await test('记录存在不代表作品通过；失败作品或没有实际任务仍拒绝布局', async () => {
  for (const change of [r => r.tasks[1].quality[0].passed = false, r => r.tasks[1].status = 'failed', r => r.tasks[1].attempts[0].status = 'unknown', r => r.tasks = []]) {
    const s = await fixture(); change(s.runs[0]);
    const c = api.deriveSemanticCanvasSections(s, s.runs[0].id);
    assert(c.unmet.length > 0);
    const p = api.planSemanticCanvasLayout(s.board.nodes, s.board.edges, c, {}, () => 'unused');
    assert.equal(p.satisfied, false);
  }
});
await test('已有质量便签保留原文，交付来源仍绑定任务记录，不由标题代替证据', async () => {
  const s = await fixture(), run = s.runs[0], legacy = { id: run.id + '_quality', type: 'note', position: { x: 1000, y: 0 }, data: { status: 'done', name: 'Agent 质量与交付报告', text: `报告快照：任务 ${run.id}；修订 1。\n历史原文。` } };
  s.board.nodes.push(legacy);
  const original = JSON.stringify(legacy.data), c = api.deriveSemanticCanvasSections(s, run.id), member = c.members.find(m => m.nodeId === legacy.id);
  assert.equal(member.category, 'delivery');
  assert.equal(member.source.kind, 'run-delivery-record');
  assert.equal(member.source.runId, run.id);
  assert.equal(member.source.revision, run.revision);
  assert.equal(c.recordSections, undefined);
  let id = 0;
  const plan = api.planSemanticCanvasLayout(s.board.nodes, s.board.edges, c, {}, () => String(++id));
  assert.equal(plan.satisfied, true);
  const laid = api.materializeWorkbenchTransaction(s.board.nodes, s.board.edges, plan.transaction);
  assert.equal(JSON.stringify(laid.find(n => n.id === legacy.id).data), original);
  s.board.nodes = laid;
  assert.equal(api.verifySemanticCanvasSections(s, run.id, plan.sections, plan.source), true);
  const altered = structuredClone(s); altered.runs[0].tasks[1].quality[0].passed = false;
  assert.equal(api.verifySemanticCanvasSections(altered, run.id, plan.sections, plan.source), false);
  const fake = await fixture(); fake.runs[0].applied = false; fake.board.nodes.push(structuredClone(legacy));
  const rejected = api.deriveSemanticCanvasSections(fake, run.id);
  assert.equal(rejected.members.find(m => m.nodeId === legacy.id).category, 'records');
  assert(rejected.unmet.some(v => v.includes('交付')));
});
if (process.env.MOMO_QA_EVIDENCE) {
  await mkdir(process.env.MOMO_QA_EVIDENCE, { recursive: true });
  await writeFile(resolve(process.env.MOMO_QA_EVIDENCE, 'quality-record-sections.json'), JSON.stringify({ tests, passed: tests.length, modelCalls: 0 }, null, 2) + '\n');
}
console.log(`PASS ${tests.length} quality record section checks; 0 model/network/AppData.`);
