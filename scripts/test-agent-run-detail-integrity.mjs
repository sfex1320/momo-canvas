// 任务卡当前来源反例：受控内存记录，不改真实夹具，不访问用户数据或模型。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk4-ux');
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'detail-integrity'));
await mkdir(out, { recursive: true });
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { throw Error('本展示反例禁止网络请求'); };
const detail = await loadAgentTestModule('src/modules/agent/agentRunDetailModel.ts');
const technical = await loadAgentTestModule('src/core/agentRuntime/qualityReportText.ts');
const presentation = await loadAgentTestModule('src/modules/agent/agentRunPresentation.ts');
const billing = await loadAgentTestModule('src/core/agentRuntime/imageRequestLedger.ts');
const { agentFingerprint } = await loadAgentTestModule('src/core/agentRuntime/fingerprint.ts');
const tests = [];
async function test(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, status: 'FAIL', error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error); }
}
const image = color => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="${color}"/></svg>`);
const nodeOutput = color => ({ results: [image(color)], picked: 0 });
function fixture() {
  const output = nodeOutput('white'), fingerprint = agentFingerprint(output);
  const task = { id: 'picture', nodeId: 'node-picture', kind: 'imageGen', goal: '生成第一张插图', agent: 'image', skills: [], data: { prompt: '白色场景，不要水印', quality: 'low', size: '1024x1024', count: 1 }, dependsOn: [], inputs: [], status: 'succeeded', inputSignature: 'input-picture', outputFingerprint: fingerprint, outputAssetIds: ['asset-picture'], quality: [], attempts: [{ id: 'attempt-picture', status: 'done', signature: 'input-picture', outputFingerprint: fingerprint, model: '测试服务商 · gpt-image-2.6-flare', startedAt: 1000, finishedAt: 3000, estimatedCost: 0.2, assetIds: ['asset-picture'], imageRequests: [{ schemaVersion: 1, id: 'request-picture', runId: 'detail-integrity', boardId: 'detail-board', taskId: 'picture', nodeId: 'node-picture', attemptId: 'attempt-picture', revision: 2, sequence: 1, protocol: 'openai', requestSha256: 'a'.repeat(64), requestedImages: 1, startedAt: 1000, respondedAt: 2000, finishedAt: 3000, estimatedCost: 0.2, status: 'done', outputCount: 1, assetIds: ['asset-picture'], sentParameters: { model: 'gpt-image-2.6-flare', quality: 'low', size: '1024x1024', n: 1 } }] }] };
  const requirements = [
    { id: 'quality', kind: 'image', title: '低档画质', sourceText: '低档画质' },
    { id: 'size', kind: 'image', title: '图片尺寸', sourceText: '尺寸 1024x1024' },
    { id: 'content', kind: 'image', title: '画面无水印', sourceText: '不要水印' },
  ].map(row => ({ ...row, required: true, minCount: 1, scope: 'task' }));
  const run = { schemaVersion: 1, id: 'detail-integrity', boardId: 'detail-board', conversationId: 'detail-conversation', revision: 2, createdAt: 1, updatedAt: 4000, goal: '低档画质，尺寸 1024x1024，不要水印', summary: '', mode: 'autonomous', status: 'needs_review', applied: true, assumptions: [], questions: [], events: [], tasks: [task], limits: { maxCalls: 20, maxCost: 10, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false }, goalSupervisor: { schemaVersion: 1, enabled: true, originalGoal: '低档画质，尺寸 1024x1024，不要水印', modelKey: 'test::chat', modelsSignature: 'models', phase: 'stopped', autoResume: false, pauseReason: 'user', round: 1, maxRounds: 16, receipts: [], toolReceipts: [], deliverables: requirements, manifestFrozen: true, coverage: requirements.map(r => ({ deliverableId: r.id, taskIds: ['picture'], evidence: '本项关联第一张插图' })), reworkCount: 0, reworkedTaskIds: [], createdAt: 1, updatedAt: 4000 }, goalLifecycle: { schemaVersion: 1, autoResume: true, pauseReason: 'none', reviews: [], recoveryReceipts: [], reworkCount: 0, reworkedTaskIds: [] } };
  const board = { boardId: run.boardId, nodes: [{ id: task.nodeId, type: 'imageGen', position: { x: 0, y: 0 }, data: { status: 'done', ...output, resultW: 1024, resultH: 1024 } }] };
  return { run, board, task };
}
const viewFor = f => presentation.deriveAgentRunPresentation(f.run, f.board);
const rowsFor = f => detail.agentRunCheckRows(f.run, viewFor(f));
function reviewFor(f, status = 'PASS', evidence = '画面没有水印', suggestion) {
  const attempt = f.task.attempts.at(-1), sourceSnapshot = '受控内存来源快照';
  const binding = { runId: f.run.id, boardId: f.run.boardId, revision: f.run.revision, taskId: f.task.id, nodeId: f.task.nodeId, attemptId: attempt.id, attemptSignature: attempt.signature, sourceSnapshot, artifacts: [{ id: 'asset-picture', assetId: 'asset-picture', sourceSignature: attempt.outputFingerprint }] };
  return { id: 'review-picture', key: 'review-picture-key', taskId: f.task.id, attemptId: attempt.id, startedAt: 3100, finishedAt: 3900, model: 'test::review', estimatedCost: 0.1, status: status === 'UNVERIFIED' ? 'unknown' : 'done', sourceSnapshot, report: { schemaVersion: 1, checkedAt: 3900, originalGoal: f.run.goal, binding, verdict: status, repair: status === 'FAIL' ? 'content-rework' : status === 'UNVERIFIED' ? 'wait' : 'none', findings: [{ criterion: 'content', status, evidence, ...(suggestion ? { suggestion } : {}), artifactIds: ['asset-picture'] }] } };
}

await test('真实展示投影核对当前输出，已保存实际尺寸与低画质可分别通过', () => {
  const f = fixture(), view = viewFor(f), result = view.results.find(r => r.taskId === f.task.id);
  assert.equal(result.outputCurrent, true, '必须由真实节点输出核对得到当前标记，不能由测试写入通过标记');
  const rows = detail.agentRunCheckRows(f.run, view);
  assert.equal(rows.find(r => r.id === 'quality').status, 'pass');
  assert.equal(rows.find(r => r.id === 'size').status, 'pass', '实际1024×1024与发送尺寸一致时应可通过尺寸核对');
  assert.equal(rows.find(r => r.id === 'content').status, 'unverified', '参数核对不能代替画面审核');
  const unknownView = structuredClone(view); for (const row of unknownView.results) delete row.outputCurrent;
  assert.notEqual(detail.agentRunCheckRows(f.run, unknownView).find(r => r.id === 'quality').status, 'pass', '缺少当前来源核对标记不能冒充已核对');
});

await test('人工替换任务输出而保留旧生成记录，旧低画质证明不能批准当前图片', () => {
  const f = fixture(), oldAttempt = structuredClone(f.task.attempts[0]);
  const changed = nodeOutput('black');
  f.task.outputAssetIds = ['asset-manually-adopted']; f.task.outputFingerprint = agentFingerprint(changed); f.run.revision += 1;
  f.board.nodes[0].data = { status: 'done', ...changed, resultW: 1024, resultH: 1024 };
  assert.deepEqual(f.task.attempts[0], oldAttempt, '此反例必须保留旧attempt，与真实人工采用路径一致');
  const view = viewFor(f), result = view.results.find(r => r.taskId === f.task.id);
  assert.notEqual(result.outputCurrent, true, '当前采用项与旧生成输出不同，不能认作旧请求的当前结果');
  assert.notEqual(detail.agentRunCheckRows(f.run, view).find(r => r.id === 'quality').status, 'pass');
});

await test('未保存发送参数、请求失败或当前节点被换图时不确认低档画质', () => {
  for (const mutate of [f => { delete f.task.attempts[0].imageRequests[0].sentParameters; }, f => { f.task.attempts[0].imageRequests[0].status = 'failed'; }, f => { Object.assign(f.board.nodes[0].data, nodeOutput('red')); }]) {
    const f = fixture(); mutate(f);
    assert.notEqual(rowsFor(f).find(r => r.id === 'quality').status, 'pass');
  }
});

await test('当前完整生命周期报告可以显示已检查，缺少当前输出核对时保持待确认', () => {
  const f = fixture(); f.run.goalLifecycle.reviews = [reviewFor(f)];
  const result = viewFor(f).results.find(r => r.taskId === f.task.id);
  assert.equal(detail.agentResultReviewLabel(f.run, result), '✓ 已检查');
  assert.equal(rowsFor(f).find(r => r.id === 'content').status, 'pass');
  const withoutProof = { ...result }; delete withoutProof.outputCurrent;
  assert.equal(detail.agentResultReviewLabel(f.run, withoutProof), '⚠ 待你确认');
});

await test('其他任务、画布、版本、尝试或产物的审核不能提升当前成果状态', () => {
  const cases = [
    ['其他任务记录', r => { r.report.binding.runId = 'foreign'; }],
    ['其他画布', r => { r.report.binding.boardId = 'foreign'; }],
    ['其他版本', r => { r.report.binding.revision += 1; }],
    ['其他尝试', r => { r.report.binding.attemptId = 'foreign'; }],
    ['其他输入来源', r => { r.report.binding.attemptSignature = 'foreign'; }],
    ['其他输出来源', r => { r.report.binding.artifacts[0].sourceSignature = 'foreign'; }],
    ['其他资产', r => { r.report.binding.artifacts[0].assetId = 'foreign'; }],
    ['空产物绑定', r => { r.report.binding.artifacts = []; }],
    ['不匹配来源快照', r => { r.report.binding.sourceSnapshot = 'foreign'; }],
  ];
  for (const [name, mutate] of cases) {
    const f = fixture(), record = reviewFor(f); mutate(record); f.run.goalLifecycle.reviews = [record];
    const result = viewFor(f).results.find(r => r.taskId === f.task.id);
    assert.equal(detail.agentResultReviewLabel(f.run, result), '⚠ 待你确认', name);
    assert.notEqual(rowsFor(f).find(r => r.id === 'content').status, 'pass', name + '不能批准画面要求');
  }
});

await test('单步费用包含审核与区域定位，父预留和图片子请求不重复计费', () => {
  const f = fixture(), attempt = f.task.attempts[0];
  attempt.estimatedCost = 0.4;
  attempt.imageRequests = [{ ...attempt.imageRequests[0], estimatedCost: 0.7 }, { ...attempt.imageRequests[0], id: 'request-picture-2', sequence: 2, estimatedCost: 0.8 }];
  attempt.regionRequest = { estimatedCost: 0.2 };
  attempt.contentReviews = [{ id: 'review-one', status: 'done', startedAt: 3100, finishedAt: 3200, estimatedCost: 0.3 }, { id: 'review-two', status: 'done', startedAt: 3300, finishedAt: 3900, estimatedCost: 0.4 }];
  const expected = billing.agentCostWithImageRequests({ tasks: [f.task] });
  assert.equal(expected, 2.4, '此反例独立口径为图片1.5+定位0.2+审核0.7');
  const step = detail.agentRunDetailSteps(f.run).find(r => r.id === f.task.id);
  assert.equal(Number(/¥\s*(\d+(?:\.\d+)?)/u.exec(step.cost)?.[1]), Number(expected.toFixed(2)), '单步与统一计费函数必须相同');
});

await test('详细步骤遵循真实执行先后，静态完成项按记录时间，未执行项在尾部', () => {
  const f = fixture();
  const executed = (id, start) => ({ ...structuredClone(f.task), id, nodeId: 'node-' + id, attempts: [{ ...structuredClone(f.task.attempts[0]), id: 'attempt-' + id, startedAt: start, finishedAt: start + 100 }], outputAssetIds: [] });
  const staticTask = id => ({ ...executed(id, 1), kind: 'prompt', data: { text: '保存的要求' }, attempts: [], outputAssetIds: [] });
  const accepted = staticTask('static-accepted'); accepted.acceptedStaticText = { text: accepted.data.text, inputSignature: accepted.inputSignature, outputFingerprint: accepted.outputFingerprint, acceptedAt: 2000, source: 'canvas-static' };
  const completedByEvent = staticTask('static-event');
  const pending = { ...staticTask('pending'), status: 'pending' };
  f.run.tasks = [executed('late', 5000), pending, accepted, executed('first', 1000), completedByEvent];
  f.run.events = [{ id: 'static-done', type: 'scheduler', at: 3000, taskId: completedByEvent.id, message: '本轮输出检查通过' }];
  assert.deepEqual(detail.agentRunDetailSteps(f.run).map(r => r.id), ['first', 'static-accepted', 'static-event', 'late', 'pending']);
});

await test('未通过与无法确认保留具体原因，用户能知道要改哪部分', () => {
  for (const [status, evidence, suggestion, expected] of [
    ['FAIL', '第 1 张插图右下角仍有水印', '删除右下角水印后再检查', /水印/u],
    ['UNVERIFIED', '背包被画面遮挡，无法确认颜色', '请确认背包颜色是否符合要求', /背包|遮挡/u],
  ]) {
    const f = fixture(); f.run.goalLifecycle.reviews = [reviewFor(f, status, evidence, suggestion)];
    const row = rowsFor(f).find(r => r.id === 'content');
    assert.equal(row.status, status === 'FAIL' ? 'fail' : 'unverified');
    assert.match(row.reason, expected, '应显示此项的具体原因，不能只写“没有通过”');
  }
});

await test('尚未运行或旧记录缺少输入正文时，详细步骤保持可读且不补造结果', () => {
  for (const kind of ['imageGen', 'llmText']) for (const data of [undefined, null, {}]) {
    const { run } = fixture();
    const task = { id: 'not-run', nodeId: 'node-not-run', kind, goal: '尚未运行', status: 'pending', dependsOn: [], inputs: [], attempts: [], outputAssetIds: [], quality: [], ...(data === undefined ? {} : { data }) };
    run.tasks = [task];
    delete run.goalSupervisor;
    delete run.goalLifecycle;
    const before = structuredClone(run);
    const steps = detail.agentRunDetailSteps(run);
    assert.equal(steps.length, 1);
    assert.equal(steps[0].elapsed, '未调用模型');
    assert.equal(steps[0].prompt, undefined);
    assert.equal(steps[0].model, undefined);
    assert.equal(steps[0].cost, undefined);
    assert.deepEqual(steps[0].parameters, []);
    assert.equal(steps[0].status, 'pending');
    const record = technical.agentTechnicalRecordText(run);
    assert.match(record, /尚未运行/u);
    assert.ok(!record.includes('实际提交参数：'), '没有执行结果时不补造已发送参数');
    assert.deepEqual(run, before, '展示兼容不能迁移或改写原记录');
  }
});

globalThis.fetch = originalFetch;
const summary = { scope: '真实展示模块与明确标注的内存反例；不修改三条真实任务夹具', tests, passed: tests.filter(row => row.status === 'PASS').length, failed: tests.filter(row => row.status === 'FAIL').length, externalRequests: 0, modelRequests: 0 };
await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (summary.failed) process.exitCode = 1;
