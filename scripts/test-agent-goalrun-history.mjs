// 真实持久化/恢复与展示、总控入口；仅隔离磁盘介质，禁止网络和模型请求。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { actualStore, fixtureRun, memoryDisk, clone, bytes } from './test-agent-cold-storage.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-goalrunfix/history');
await fs.mkdir(evidence, { recursive: true });
const fixtureBytes = await fs.readFile('scripts/fixtures/p19-goalrun.json');
const fixture = JSON.parse(fixtureBytes), rows = [], observations = {};
const originalFetch = globalThis.fetch;
let externalCalls = 0;
globalThis.fetch = async () => { externalCalls++; throw Error('历史兼容测试禁止网络和模型调用'); };
const built = await build({ stdin: { resolveDir: root, contents: [
  "export * from './src/core/agentRuntime/plan';",
  "export * from './src/core/agentRuntime/goalPlan';",
  "export * from './src/core/agentRuntime/goalSupervisor';",
  "export * from './src/core/agentRuntime/derivedQuality';",
  "export * from './src/core/agentRuntime/goalDeliveryProtocol';",
  "export { agentFingerprint } from './src/core/agentRuntime/fingerprint';",
  "export * from './src/modules/agent/agentRunPresentation';",
].join('\n') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'error' });
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const taskDraft = (id, data) => ({ id, kind: 'enhanceLocal', data: clone(data), goal: '免费本地放大到4K', dependsOn: [], inputs: ['source'], agent: 'production', skills: [], priority: 50 });
const draft = (data, id = 'upscale_4k') => ({ summary: '免费本地放大到4K', assumptions: [], questions: [], tasks: [taskDraft(id, data)] });
function historyRun(id = fixture.runId, data = fixture.badEnhance, { completed = false, interrupted = false } = {}) {
  const run = fixtureRun(id, 'open');
  run.goal = '请把原图免费本地放大到4K'; run.summary = '历史放大记录'; run.applied = true;
  run.contextSignatures = { source: 'source-signature' }; run.goalSupervisor = api.createAgentGoalState(run.goal, 'offline::fixed-chat', 'offline', 1);
  run.goalSupervisor.manifestFrozen = true;
  const t = { ...taskDraft('upscale_4k', data), nodeId: id + '_upscale_4k', status: interrupted ? 'ready' : completed ? 'succeeded' : 'needs_review', attempts: [], outputAssetIds: [], quality: [] };
  run.tasks = [t]; run.status = interrupted ? 'ready' : completed ? 'succeeded' : 'needs_review';
  if (interrupted) { run.authorization = { revision: run.revision, confirmedAt: 1 }; return run; }
  const outputSize = completed ? 3840 : 849, outputPath = 'offline/' + id + '.png', assetId = id + '-asset';
  // 人工给定旧版本证明；不由当前检查器补造新规则，也不把历史PASS当成当前交付通过。
  const checks = [
    { rule: 'derived-output', passed: true, evidence: '旧版本原节点输出与实际文件已核对' },
    { rule: 'derived-dimensions', passed: true, evidence: '旧版本目标与结果尺寸已核对' },
    { rule: 'derived-quality-gate', passed: true, evidence: '旧版本生产门通过' },
    { rule: 'derived-fallback', passed: true, evidence: '旧版本未发现方式退回' },
  ];
  const a = { id: id + '-attempt', status: 'done', signature: 'legacy-input', estimatedCost: 0, startedAt: 1, finishedAt: 2, outputFingerprint: 'legacy-output', assetIds: [assetId] };
  a.derived = { schemaVersion: 1, kind: 'enhanceLocal', costClass: 'free-local', runId: id, boardId: run.boardId, taskId: t.id, nodeId: t.nodeId, attemptId: a.id, inputSignature: a.signature, outputFingerprint: a.outputFingerprint, sourceTaskIds: [], inputNodeIds: ['source'], engine: 'local', checks, assets: [{ assetId, kind: 'image', path: outputPath, sha256: 'a'.repeat(64), width: outputSize, height: outputSize }] };
  t.attempts = [a]; t.inputSignature = a.signature; t.outputFingerprint = a.outputFingerprint; t.outputAssetIds = [assetId]; t.quality = clone(checks);
  if (completed) {
    run.goalSupervisor.phase = 'completed';
    run.goalSupervisor.coverage = run.goalSupervisor.deliverables.map(d => ({ deliverableId: d.id, taskIds: [t.id], evidence: '旧版本真实派生结果已保存' }));
  }
  return run;
}
function legacyEngineRun(id, kind, engine) {
  const run = historyRun(id, kind === 'vectorize' ? { preset: 'line-art' } : fixture.correctedEnhance), t = run.tasks[0], d = t.attempts[0].derived;
  t.kind = kind; d.kind = kind; d.engine = engine;
  if (kind === 'vectorize') {
    t.goal = '原图转智能矢量'; d.assets[0].kind = 'vector'; d.assets[0].path = 'offline/' + id + '.svg';
    d.checks = ['derived-output', 'derived-dimensions', 'derived-svg', 'derived-objects', 'derived-vector-review'].map(rule => ({ rule, passed: true, evidence: '旧版本已保存的矢量检查' }));
    t.quality = clone(d.checks);
  }
  return run;
}
function archivedCompletionRun(id = 'legacy-v1-archive') {
  const run = historyRun(id, fixture.correctedEnhance, { completed: true }), g = run.goalSupervisor, t = run.tasks[0], a = t.attempts[0], d = a.derived;
  run.conversationId = 'history-conversation'; g.round = 1;
  const candidateId = `derived:${t.outputAssetIds[0]}:${a.id}`;
  const packet = { schemaVersion: 1, authority: 'facts-only-not-pass', runId: run.id, boardId: run.boardId, conversationId: run.conversationId, revision: run.revision,
    ledgerFingerprint: api.agentGoalDeliveryLedgerFingerprint(run), contextFingerprint: 'legacy-context',
    requiredIds: g.deliverables.map(row => row.id),
    rows: g.deliverables.map(row => ({ id: row.id, title: row.title, kind: row.kind, sourceText: row.sourceText, ...(row.scope ? { scope: row.scope } : {}), ...(row.minCount ? { minCount: row.minCount } : {}), effectiveMinCount: row.minCount ?? 1, candidateIds: [candidateId], status: 'unverified', reasons: [] })),
    candidates: [{ id: candidateId, kind: 'derived', runId: run.id, taskIds: [t.id], toolReceiptIds: [], assetIds: [...t.outputAssetIds], mediaKind: 'image', sourceFingerprint: 'legacy-derived-source', currentSourceVerified: true, facts: { nodeId: t.nodeId, attemptId: a.id, outputFingerprint: a.outputFingerprint, checks: clone(d.checks) } }],
    assessments: Object.fromEntries(g.deliverables.map(row => [row.id, { candidateIds: [], verdict: 'unverified', reason: '等待原模型逐项判断' }])),
  };
  packet.sourceFingerprint = api.agentFingerprint(api.agentGoalDeliveryPacketCore(packet));
  const decision = { action: 'complete', summary: '旧版已完成放大交付', evidenceSchemaVersion: 1, evidenceFingerprint: packet.sourceFingerprint, assessments: Object.fromEntries(g.deliverables.map(row => [row.id, { candidateIds: [candidateId], verdict: 'supported', reason: '旧版本原文件与本项要求已经核对' }])) };
  g.coverage = g.deliverables.map(row => ({ deliverableId: row.id, taskIds: [t.id], evidence: '旧版本原文件与本项要求已经核对' }));
  g.receipts = [{ id: id + '-accepted', round: 1, status: 'accepted', model: g.modelKey, startedAt: 3, finishedAt: 4, estimatedCost: 0, request: { system: '旧版真实交付请求快照', user: JSON.stringify({ deliveryEvidence: packet }) }, responseText: JSON.stringify(decision) }];
  return run;
}
const storeFor = async runs => {
  const disk = memoryDisk({ 'agent-runtime.json': runs }), store = await actualStore(disk);
  let boards = { openBoardIds: ['open'], archivedBoardIds: [], protected: false };
  store.configureAgentLedgerBoards(async () => boards);
  return { store, disk, setBoards: value => { boards = value; } };
};
async function check(name, fn) {
  try { await fn(); rows.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { rows.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
try {
  await check('factor:1历史记录经完整Store加载、恢复、展示与总控读取，原数据和旧回执不改写', async () => {
    const original = historyRun(), { store, disk } = await storeFor([original]);
    store.validateAgentRunRecords([clone(original)]); await store.loadAgentRuns();
    const run = store.getAgentRun(original.id), t = run.tasks[0];
    assert.equal(store.useAgentRuns.getState().loaded, true); assert.equal(store.useAgentRuns.getState().error, undefined);
    assert.deepEqual(t.data, fixture.badEnhance); assert.equal(bytes(t.attempts), bytes(original.tasks[0].attempts));
    const view = api.deriveAgentRunPresentation(run, { boardId: 'open', nodes: [{ id: t.nodeId, type: 'enhanceLocal', data: { ...t.data, status: 'done', result: 'offline.png', resultW: 849, resultH: 849 } }] });
    assert.equal(view.plan.length, 1); assert.equal(view.plan[0].id, 'upscale_4k'); assert.equal(view.plan[0].status, 'needs_review');
    assert.equal(view.results[0].dimensions, '849×849'); assert.match(view.results[0].review, /待核对|未通过/);
    const observation = api.agentGoalObservation(run);
    assert.equal(observation.runId, fixture.runId); assert.equal(observation.tasks[0].id, 'upscale_4k'); assert.equal(observation.tasks[0].status, 'needs_review');
    assert.equal(observation.tasks[0].attempts[0].id, original.tasks[0].attempts[0].id);
    assert.equal(api.agentDerivedEvidenceCurrent(run, t), undefined, '能读取历史不等于可以冒充当前质量通过');
    assert.equal(bytes(disk.files.get('agent-runtime.json')[0].tasks[0]), bytes(original.tasks[0]));
    observations.historical = { runId: run.id, data: t.data, plan: view.plan, result: view.results[0], observation };
  });
  await check('中断的factor:1旧任务恢复为暂停且保留参数，不自动提交', async () => {
    const original = historyRun('interrupted-history', fixture.badEnhance, { interrupted: true }), { store } = await storeFor([original]);
    await store.loadAgentRuns(); const run = store.getAgentRun(original.id);
    assert.equal(run.status, 'paused'); assert.equal(run.tasks[0].status, 'pending'); assert.equal(run.authorization, undefined);
    assert.deepEqual(run.tasks[0].data, fixture.badEnhance); assert.equal(run.tasks[0].attempts.length, 0);
    assert.equal(api.agentGoalObservation(run).tasks[0].id, 'upscale_4k');
  });
  await check('新的规划仍拒绝factor:1，target:4k通过并保留安全尺寸', () => {
    assert.throws(() => api.validateAgentPlan(draft(fixture.badEnhance), ['source']), /放大倍率必须大于\s*1/);
    const accepted = api.validateAgentPlan(draft(fixture.correctedEnhance), ['source']);
    api.validateAgentPlanResources(accepted, { skills: [], comfyTemplates: [], imageNodeIds: ['source'], imageSizes: { source: { w: 849, h: 849 } } });
    assert.equal(accepted.tasks[0].data.target, '4k');
  });
  await check('历史任务可返工纠正为target:4k并真实保存，其他factor:1任务及全部旧attempt保留', async () => {
    const original = historyRun(), untouched = historyRun('untouched-history'), { store, disk } = await storeFor([original, untouched]);
    await store.loadAgentRuns();
    await assert.rejects(store.changeAgentRun(original.id, run => ({ ...run, revision: run.revision + 1, tasks: run.tasks.map(t => ({ ...t, data: { ...fixture.badEnhance, contentMode: 'photo' } })) })), /放大倍率必须大于\s*1/);
    assert.equal(bytes(store.getAgentRun(original.id).tasks[0].data), bytes(original.tasks[0].data), '失败校正不得部分写入');
    await store.changeAgentRun(original.id, run => ({ ...run, revision: run.revision + 1, tasks: run.tasks.map(t => ({ ...t, data: clone(fixture.correctedEnhance), status: 'pending', quality: [], inputSignature: undefined, outputFingerprint: undefined })) }));
    const corrected = store.getAgentRun(original.id);
    assert.deepEqual(corrected.tasks[0].data, fixture.correctedEnhance); assert.equal(corrected.tasks[0].status, 'pending');
    assert.equal(bytes(corrected.tasks[0].attempts), bytes(original.tasks[0].attempts));
    assert.equal(bytes(store.getAgentRun(untouched.id).tasks[0]), bytes(untouched.tasks[0]));
    assert.deepEqual(disk.files.get('agent-runtime.json').find(r => r.id === original.id).tasks[0].data, fixture.correctedEnhance);
  });
  await check('续批严格校验新任务，同时允许原factor:1历史任务原样留在DAG', () => {
    const run = historyRun(), note = { id: 'record', goal: '记录本次结果', kind: 'note', data: { text: '旧任务保留，下一步等待返工核对' }, dependsOn: [], inputs: [], agent: 'quality', skills: [], priority: 50 };
    const merged = api.appendAgentGoalPlan(run, [note]); assert.equal(merged.length, 2); assert.equal(bytes(merged[0]), bytes(run.tasks[0]));
    assert.throws(() => api.appendAgentGoalPlan(run, [taskDraft('new-upscale', fixture.badEnhance)]), /放大倍率必须大于\s*1/);
  });
  await check('旧completed缺derived-upscale可单独加载且旧完成覆盖逐字保留，当前新完成继续拒绝', async () => {
    const original = historyRun('single-completed', fixture.correctedEnhance, { completed: true }), { store } = await storeFor([original]);
    store.validateAgentRunRecords([clone(original)]); await store.loadAgentRuns();
    const restored = store.getAgentRun(original.id);
    assert.equal(restored.goalSupervisor.phase, 'completed'); assert.equal(restored.status, 'succeeded');
    assert.equal(bytes(restored.goalSupervisor.coverage), bytes(original.goalSupervisor.coverage));
    assert.equal(bytes(restored.tasks[0].attempts), bytes(original.tasks[0].attempts));
    assert.equal(api.verifyAgentGoalCompletion(restored, restored.goalSupervisor.coverage).ok, false);
  });
  await check('已接受v1交付归档按原快照恢复，不因缺新放大证明损坏整份账本', async () => {
    const original = archivedCompletionRun(), { store } = await storeFor([original]);
    assert.throws(() => api.validateAgentGoalDeliveryFinalization(original), /派生候选缺同源执行与确定性校验回执/);
    store.validateAgentRunRecords([clone(original)]); await store.loadAgentRuns();
    const restored = store.getAgentRun(original.id); assert.equal(restored.goalSupervisor.phase, 'completed');
    assert.equal(bytes(restored.goalSupervisor.receipts), bytes(original.goalSupervisor.receipts));
    assert.equal(bytes(restored.goalSupervisor.coverage), bytes(original.goalSupervisor.coverage));
    assert.equal(api.agentGoalObservation(restored).tasks[0].id, 'upscale_4k');
  });
  await check('每种新收紧规则各一条历史记录的混合账本全部可加载，旧完成状态不补造新证明', async () => {
    const mixed = [historyRun('legacy-factor-one'), historyRun('legacy-same-size-target', { target: { longEdge: 849 }, engine: 'local' }), historyRun('legacy-completed-proof', fixture.correctedEnhance, { completed: true }), archivedCompletionRun(), legacyEngineRun('legacy-enhance-engine', 'enhanceLocal', 'vectorize'), legacyEngineRun('legacy-vector-engine', 'vectorize', 'local')];
    const { store } = await storeFor(mixed); store.validateAgentRunRecords(clone(mixed)); await store.loadAgentRuns();
    assert.equal(store.useAgentRuns.getState().runs.length, mixed.length);
    for (const original of mixed) {
      const restored = store.getAgentRun(original.id); assert.equal(bytes(restored.tasks), bytes(original.tasks));
      assert.equal(bytes(restored.goalSupervisor), bytes(original.goalSupervisor));
      assert.equal(api.agentGoalObservation(restored).tasks[0].id, 'upscale_4k');
    }
    const completed = store.getAgentRun('legacy-completed-proof');
    assert.equal(completed.goalSupervisor.phase, 'completed');
    assert.equal(api.verifyAgentGoalCompletion(completed, completed.goalSupervisor.coverage).ok, false, '当前新交付仍缺derived-upscale，不能重认历史通过');
    const view = api.deriveAgentRunPresentation(completed, { boardId: completed.boardId, nodes: [] });
    assert.equal(view.plan[0].id, 'upscale_4k'); assert.equal(view.results[0].dimensions, '3840×3840');
    observations.mixed = mixed.map(r => ({ id: r.id, data: r.tasks[0].data, phase: r.goalSupervisor.phase, checkRules: r.tasks[0].attempts[0].derived.checks.map(q => q.rule) }));
  });
  await check('收起与重开画布也能恢复旧倍率、旧完成证明与旧方式枚举，不丢冷记录', async () => {
    const originals = [historyRun('cold-factor-one'), historyRun('cold-completed', fixture.correctedEnhance, { completed: true }), legacyEngineRun('cold-engine', 'enhanceLocal', 'vectorize')];
    const { store } = await storeFor(originals); await store.loadAgentRuns();
    await store.archiveAgentBoardRuns('open');
    assert.equal(store.useAgentRuns.getState().runs.length, 0); assert.equal(store.inspectAgentBoardRuns('open').count, originals.length);
    await store.restoreAgentBoardRuns('open');
    for (const original of originals) assert.equal(bytes(store.getAgentRun(original.id).tasks), bytes(original.tasks));
  });
  await check('原图同尺寸target的新资源规划与旧统一engine的新回执仍被严格拒绝', () => {
    const plan = api.validateAgentPlan(draft({ target: { longEdge: 849 }, engine: 'local' }), ['source']);
    assert.throws(() => api.validateAgentPlanResources(plan, { skills: [], comfyTemplates: [], imageNodeIds: ['source'], imageSizes: { source: { w: 849, h: 849 } } }), /目标.*长边.*大于.*原图/);
    for (const run of [legacyEngineRun('new-enhance-engine', 'enhanceLocal', 'vectorize'), legacyEngineRun('new-vector-engine', 'vectorize', 'local')]) assert.throws(() => api.validateAgentDerivedRecords([run]), /回执|来源/);
  });
  await check('新建记录不能绕过新规划门写入factor:1，失败后内存和磁盘不变', async () => {
    const { store, disk } = await storeFor([]); await store.loadAgentRuns(); const before = bytes(disk.snapshot());
    await assert.rejects(store.changeAgentRuns(() => [historyRun('new-factor-one')]), /放大倍率必须大于\s*1/);
    assert.deepEqual(store.useAgentRuns.getState().runs, []); assert.equal(bytes(disk.snapshot()), before);
  });
  await check('新attempt不能借历史兼容写入旧统一engine，拒绝时内存与磁盘保持原样', async () => {
    for (const [kind, engine] of [['enhanceLocal', 'vectorize'], ['vectorize', 'local']]) {
      const original = legacyEngineRun('new-attempt-' + kind, kind, kind === 'vectorize' ? 'vectorize' : 'local'), { store, disk } = await storeFor([original]);
      await store.loadAgentRuns(); const beforeLive = bytes(store.useAgentRuns.getState().runs), beforeDisk = bytes(disk.snapshot());
      await assert.rejects(store.changeAgentRun(original.id, run => ({ ...run, tasks: run.tasks.map(t => {
        const attempt = clone(t.attempts[0]); attempt.id += '-new'; attempt.derived.attemptId = attempt.id; attempt.derived.engine = engine;
        return { ...t, attempts: [...t.attempts, attempt] };
      }) })), /派生执行回执格式|回执.*无效/);
      assert.equal(bytes(store.useAgentRuns.getState().runs), beforeLive); assert.equal(bytes(disk.snapshot()), beforeDisk);
    }
  });
  await check('旧completed原样保存仍可用，但本次新变completed须具备新放大证明', async () => {
    const completed = historyRun('save-completed', fixture.correctedEnhance, { completed: true }), setup = await storeFor([completed]);
    await setup.store.loadAgentRuns();
    await setup.store.changeAgentRun(completed.id, run => ({ ...run, events: [...run.events, { id: 'read-note', at: 3, type: 'control', message: '查看旧完成结果，保存原状态' }] }));
    const saved = setup.store.getAgentRun(completed.id); assert.equal(saved.goalSupervisor.phase, 'completed');
    assert.equal(bytes(saved.tasks), bytes(completed.tasks)); assert.equal(bytes(saved.goalSupervisor), bytes(completed.goalSupervisor));
    assert(setup.disk.files.get('agent-runtime.json')[0].events.some(e => e.id === 'read-note'));
    const pending = historyRun('new-completion', fixture.correctedEnhance, { completed: true }); pending.status = 'needs_review'; pending.goalSupervisor.phase = 'ready';
    const { store, disk } = await storeFor([pending]); await store.loadAgentRuns(); const beforeLive = bytes(store.useAgentRuns.getState().runs), beforeDisk = bytes(disk.snapshot());
    await assert.rejects(store.changeAgentRun(pending.id, run => ({ ...run, status: 'succeeded', goalSupervisor: { ...run.goalSupervisor, phase: 'completed' } })), /目标完成状态缺少完整交付覆盖/);
    assert.equal(bytes(store.useAgentRuns.getState().runs), beforeLive); assert.equal(bytes(disk.snapshot()), beforeDisk);
  });
  await check('旧completed追加本次新结果必须重新过当前完成门，缺新放大证明不能保存', async () => {
    const original = historyRun('completed-new-result', fixture.correctedEnhance, { completed: true }), { store, disk } = await storeFor([original]);
    await store.loadAgentRuns(); const beforeLive = bytes(store.useAgentRuns.getState().runs), beforeDisk = bytes(disk.snapshot());
    await assert.rejects(store.changeAgentRun(original.id, run => ({ ...run, tasks: run.tasks.map(t => {
      const attempt = clone(t.attempts[0]), assetId = original.id + '-new-asset';
      attempt.id += '-new'; attempt.outputFingerprint = 'new-output'; attempt.assetIds = [assetId];
      attempt.derived.attemptId = attempt.id; attempt.derived.outputFingerprint = attempt.outputFingerprint;
      attempt.derived.assets = [{ ...attempt.derived.assets[0], assetId, path: 'offline/new-completed-result.png', sha256: 'b'.repeat(64) }];
      return { ...t, attempts: [...t.attempts, attempt], outputFingerprint: attempt.outputFingerprint, outputAssetIds: [assetId] };
    }) })), /目标完成状态缺少完整交付覆盖/);
    assert.equal(bytes(store.useAgentRuns.getState().runs), beforeLive); assert.equal(bytes(disk.snapshot()), beforeDisk);
    assert.equal(bytes(store.getAgentRun(original.id).tasks[0].attempts), bytes(original.tasks[0].attempts));
  });
  await check('旧矢量回执的统一engine可读取，但当前新完成必须拒绝能力不支持的方式', async () => {
    const original = legacyEngineRun('legacy-vector-new-completion', 'vectorize', 'local');
    original.tasks[0].status = 'succeeded'; original.goalSupervisor.coverage = original.goalSupervisor.deliverables.map(d => ({ deliverableId: d.id, taskIds: ['upscale_4k'], evidence: '旧矢量回执保留待核，不能认领本次完成' }));
    const { store, disk } = await storeFor([original]); await store.loadAgentRuns();
    const restored = store.getAgentRun(original.id); assert.equal(restored.tasks[0].attempts[0].derived.engine, 'local');
    assert.equal(bytes(restored.tasks), bytes(original.tasks));
    const current = api.verifyAgentGoalCompletion(restored, restored.goalSupervisor.coverage), beforeLive = bytes(store.useAgentRuns.getState().runs), beforeDisk = bytes(disk.snapshot());
    observations.legacyEngineCurrentCompletion = current;
    await assert.rejects(store.changeAgentRun(original.id, run => ({ ...run, status: 'succeeded', goalSupervisor: { ...run.goalSupervisor, phase: 'completed' } })), /目标完成状态缺少完整交付覆盖/);
    assert.equal(current.ok, false); assert.equal(bytes(store.useAgentRuns.getState().runs), beforeLive); assert.equal(bytes(disk.snapshot()), beforeDisk);
  });
  await check('历史模式保留明确失败的derived-upscale，不能忽略失败或篡改原检查', async () => {
    const failed = historyRun('explicit-failed-check', fixture.correctedEnhance), oldCheck = { rule: 'derived-upscale', passed: false, evidence: '未放大：输出与原图同尺寸' };
    failed.tasks[0].attempts[0].derived.checks.push(clone(oldCheck)); failed.tasks[0].quality.push(clone(oldCheck));
    const { store, disk } = await storeFor([failed]); await store.loadAgentRuns();
    const restored = store.getAgentRun(failed.id); assert.equal(api.agentDerivedEvidenceCurrent(restored, restored.tasks[0], 'historical'), undefined);
    assert.deepEqual(restored.tasks[0].attempts[0].derived.checks.at(-1), oldCheck);
    const completed = clone(failed); completed.goalSupervisor.phase = 'completed'; completed.status = 'succeeded'; completed.goalSupervisor.coverage = completed.goalSupervisor.deliverables.map(d => ({ deliverableId: d.id, taskIds: ['upscale_4k'], evidence: '不能忽略明确失败的检查' }));
    assert.throws(() => store.validateAgentRunRecords([completed]), /目标完成状态缺少完整交付覆盖/);
    const beforeLive = bytes(store.useAgentRuns.getState().runs), beforeDisk = bytes(disk.snapshot());
    await assert.rejects(store.changeAgentRun(failed.id, run => {
      const changed = clone(run); changed.tasks[0].attempts[0].derived.checks.at(-1).passed = true; return changed;
    }), /既有派生执行回执不得删除或改写/);
    assert.equal(bytes(store.useAgentRuns.getState().runs), beforeLive); assert.equal(bytes(disk.snapshot()), beforeDisk);
  });
  await check('已接受v1归档尚未终提交时恢复同一run并封口，不重问模型或重投执行', async () => {
    const original = archivedCompletionRun('accepted-before-finalization'); original.status = 'needs_review'; original.goalSupervisor.phase = 'executing'; original.goalSupervisor.coverage = [];
    const { store } = await storeFor([original]); await store.loadAgentRuns();
    const restored = store.getAgentRun(original.id); assert.equal(restored.status, 'needs_review'); assert.equal(restored.goalSupervisor.phase, 'stopped');
    assert.equal(restored.goalSupervisor.autoResume, false); assert.equal(restored.goalSupervisor.pauseReason, 'unknown');
    assert.match(restored.goalSupervisor.stopReason, /已接受但终提交未完成/);
    assert.equal(bytes(restored.tasks), bytes(original.tasks)); assert.equal(bytes(restored.goalSupervisor.receipts), bytes(original.goalSupervisor.receipts));
    let dispatches = 0;
    const forbidden = () => { dispatches++; throw Error('已采用的历史决定禁止再次派发'); };
    await api.runAgentGoalSupervisor({ get: () => store.getAgentRun(original.id), change: updater => store.changeAgentRun(original.id, updater), model: forbidden, callModel: forbidden, appendTasks: forbidden, reworkTask: forbidden, executeBatch: forbidden, executeTool: forbidden }, new AbortController().signal);
    assert.equal(dispatches, 0); assert.equal(store.getAgentRun(original.id).goalSupervisor.phase, 'stopped');
    assert.equal(bytes(store.getAgentRun(original.id).goalSupervisor.receipts), bytes(original.goalSupervisor.receipts));
  });
  await check('历史兼容仍拒绝非法字段、类型、范围、互斥参数、来源和DAG循环', async () => {
    const { store } = await storeFor([]);
    for (const data of [{ factor: 0 }, { factor: 0.5 }, { factor: 17 }, { factor: '1' }, { factor: 1, target: '4k' }, { target: { longEdge: 32769 } }, { target: '4k', engine: 'unknown' }, { target: '4k', arbitrary: true }, {}]) {
      assert.throws(() => store.validateAgentRunRecords([historyRun('bad-history', data)]), Error, JSON.stringify(data));
    }
    const invalidInput = historyRun('bad-input', fixture.correctedEnhance); invalidInput.tasks[0].inputs = ['missing']; assert.throws(() => store.validateAgentRunRecords([invalidInput]), /inputs|画布|引用/);
    const cycle = historyRun('cycle', fixture.correctedEnhance); cycle.tasks[0].inputs = []; cycle.tasks[0].dependsOn = ['upscale_4k']; assert.throws(() => store.validateAgentRunRecords([cycle]), /dependsOn|自身|循环/);
    const wrongMedia = historyRun('wrong-media', fixture.correctedEnhance); wrongMedia.tasks.push({ id: 'words', kind: 'prompt', goal: '原始文字', data: { text: '不是图片' }, dependsOn: [], inputs: [], agent: 'planner', skills: [], priority: 50, nodeId: 'words-node', status: 'succeeded', attempts: [], outputAssetIds: [], quality: [] }); wrongMedia.tasks[0].inputs = []; wrongMedia.tasks[0].dependsOn = ['words']; assert.throws(() => store.validateAgentRunRecords([wrongMedia]), /必须产出图片|必须.*图片/);
    const damaged = historyRun('bad-proof', fixture.correctedEnhance); damaged.tasks[0].attempts[0].derived.runId = 'another-run'; assert.throws(() => store.validateAgentRunRecords([damaged]), /回执|来源/);
    const badEngine = legacyEngineRun('bad-engine', 'enhanceLocal', 'arbitrary'); assert.throws(() => store.validateAgentRunRecords([badEngine]), /回执|来源/);
    const incomplete = historyRun('incomplete-completed', fixture.correctedEnhance, { completed: true }); incomplete.goalSupervisor.coverage.pop(); assert.throws(() => store.validateAgentRunRecords([incomplete]), /完成状态|交付覆盖/);
    const damagedArchive = archivedCompletionRun('damaged-archive'), receipt = damagedArchive.goalSupervisor.receipts[0], user = JSON.parse(receipt.request.user), raw = JSON.parse(receipt.responseText);
    user.deliveryEvidence.candidates[0].facts.outputFingerprint = 'wrong-current-output';
    user.deliveryEvidence.sourceFingerprint = api.agentFingerprint(api.agentGoalDeliveryPacketCore(user.deliveryEvidence)); raw.evidenceFingerprint = user.deliveryEvidence.sourceFingerprint;
    receipt.request.user = JSON.stringify(user); receipt.responseText = JSON.stringify(raw);
    assert.throws(() => store.validateAgentRunRecords([damagedArchive]), /派生候选缺同源执行与确定性校验回执/);
  });
} finally {
  globalThis.fetch = originalFetch;
  assert.equal(externalCalls, 0); assert.deepEqual(await fs.readFile('scripts/fixtures/p19-goalrun.json'), fixtureBytes);
  const result = { passed: rows.filter(r => r.passed).length, failed: rows.filter(r => !r.passed).length, rows, observations, externalCalls, realModelCalls: 0, boundaries: ['最小离线重建，不是完整用户账本', '完整Store/冷存储/恢复/展示/总控观察入口使用生产代码，仅持久介质与无关外部Store隔离', '未运行GPU、ComfyUI、OCR/Python或原生桌面'] };
  await fs.writeFile(path.join(evidence, 'history-result.json'), JSON.stringify(result, null, 2) + '\n');
  for (const row of rows.filter(r => !r.passed)) console.error(row.error);
  console.log(JSON.stringify({ passed: result.passed, failed: result.failed, externalCalls, evidence }));
  if (result.failed) process.exitCode = 1;
}
