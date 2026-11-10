const { agentEvidenceDir } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
// 持久目标总控状态机；模型、执行与磁盘均为隔离端口，不调用真实生成服务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = agentEvidenceDir('goal-supervisor');
let checks = 0;
let createAgentGoalState, appendAgentGoalPlan, verifyAgentGoalCompletion, recoverAgentGoalRuns, runAgentGoalSupervisor, agentGoalObservation;
const draft = (id = 'script') => ({ id, goal: id === 'script' ? '完整剧本' : '角色参考图', kind: id === 'script' ? 'llmText' : 'imageGen', data: id === 'script' ? { op: 'custom', custom: '创作完整剧本' } : { prompt: '角色参考图', count: 1 }, dependsOn: ['brief'], inputs: [], agent: id === 'script' ? 'script' : 'production', skills: [] });
function makeRun() {
  const goal = createAgentGoalState('先写剧本，再制作角色参考图并完整交付', 'provider::chat', 'models-v1', 1);
  goal.manifestFrozen = true;
  return { schemaVersion: 1, id: 'run', boardId: 'board', goal: goal.originalGoal, mode: 'autonomous', status: 'paused', revision: 1, createdAt: 1, updatedAt: 1, summary: '首批', assumptions: [], questions: [], events: [], applied: true,
    limits: { maxCalls: 8, maxCost: 10, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 10000, allowUnknownCost: true }, planningCalls: 1, goalSupervisor: goal,
    tasks: [{ id: 'brief', goal: '原始目标', kind: 'prompt', data: { text: goal.originalGoal }, dependsOn: [], inputs: [], agent: 'planner', skills: [], nodeId: 'run_brief', status: 'succeeded', attempts: [], outputAssetIds: [], quality: [], outputFingerprint: 'brief-output' }], authorization: { revision: 1, confirmedAt: 1 } };
}
function harness(decisions, run = makeRun()) {
  const calls = [], batches = [], reworks = [], appends = [];
  const ports = {
    get: () => run,
    change: async update => { run = update(structuredClone(run)); },
    model: () => ({ key: 'provider::chat', signature: 'models-v1', estimatedCost: 0 }),
    callModel: async request => { calls.push(request); const next = decisions[calls.length - 1]; if (!next) throw Error('没有测试决策'); if (next === 'unknown') throw Error('网络结果未知'); return JSON.stringify(next); },
    appendTasks: async (_run, tasks) => { appends.push(tasks.map(t => t.id)); run = { ...run, revision: run.revision + 1, tasks: [...run.tasks, ...tasks.map(t => ({ ...t, nodeId: `run_${t.id}`, status: 'pending', attempts: [], outputAssetIds: [], quality: [] }))] }; },
    reworkTask: async (_run, taskId, instruction) => { reworks.push([taskId, instruction]); run = { ...run, revision: run.revision + 1, tasks: run.tasks.map(t => t.id === taskId ? { ...t, status: 'pending' } : t) }; },
    executeBatch: async () => { batches.push(run.tasks.map(t => t.id)); run = { ...run, status: 'paused', tasks: run.tasks.map(t => t.status === 'succeeded' ? t : ({ ...t, status: 'succeeded', outputFingerprint: `${t.id}-output`, outputAssetIds: t.kind === 'imageGen' ? [`${t.id}-asset`] : [], attempts:[{id:`${t.id}-attempt`,status:'done',...(t.kind==='llmText'?{textOutput:'角色小雨的完整剧本'}:{assetIds:[`${t.id}-asset`]}),outputFingerprint:`${t.id}-output`}] })) }; },
  };
  return { ports, calls, batches, reworks, appends, get: () => run, set: value => { run = value; } };
}
try {
  const result = await build({logLimit:0,loader:{'.md':'text'}, stdin: { contents: "export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/goalSupervisor';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false });
  const file = join(dir, 'goal.cjs'); await writeFile(file, result.outputFiles[0].contents);
  ({ createAgentGoalState, appendAgentGoalPlan, verifyAgentGoalCompletion, recoverAgentGoalRuns, runAgentGoalSupervisor, agentGoalObservation } = require(file));
  const textOnly = createAgentGoalState('只写剧本，不要生成图片或视频，也不要调整画布布局','provider::chat','models-v1');
  assert.ok(textOnly.deliverables.every(d=>!['image','video','layout'].includes(d.kind)),'否定的图片/视频/布局不能冻结为必交付项'); checks++;
  const observed = makeRun(); observed.tasks.push({ ...draft(), nodeId: 'run_script', status: 'succeeded', outputFingerprint: 'text-fp', outputAssetIds: [], quality: [], attempts: [{id:'real-attempt',status:'done',textOutput:'角色：小雨，场景：旧书店。',outputFingerprint:'text-fp'}] });
  assert.match(JSON.stringify(agentGoalObservation(observed)), /小雨/,'总控必须看到绑定实际attempt的正文'); checks++;
  const incomplete = makeRun(); incomplete.goal = '生成3张产品参考图并规范排版整个画布，完整交付'; incomplete.goalSupervisor = {...createAgentGoalState(incomplete.goal,'provider::chat','models-v1'),manifestFrozen:true}; incomplete.tasks = [{...draft('image'),nodeId:'run_image',status:'succeeded',outputFingerprint:'image-fp',outputAssetIds:['one-image'],quality:[],attempts:[{id:'a',status:'done',assetIds:['one-image'],outputFingerprint:'image-fp'}]}];
  assert.equal(verifyAgentGoalCompletion(incomplete,incomplete.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:['image'],evidence:'模型声称全部交付'}))).ok,false,'一图无布局不能覆盖三图及全画布排版'); checks++;
  let run = makeRun();
  const appended = appendAgentGoalPlan(run, [draft()], []);
  assert.equal(appended[0].id, 'brief'); assert.equal(appended[1].id, 'script'); assert.equal(appended[1].nodeId, 'run_script');
  assert.throws(() => appendAgentGoalPlan(run, [{ ...draft(), id: 'brief' }], []), /重复/); checks += 3;
  assert.equal(verifyAgentGoalCompletion({ ...run, tasks: appended.map(t => ({ ...t, status: 'succeeded', outputFingerprint: 'evidence' })) }, [{ deliverableId: 'full-goal', taskIds: ['script'], evidence: '真实剧本正文' }]).ok, false, '原始目标未覆盖不能完成'); checks++;

  let h = harness([{ action: 'append', summary: '补齐剧本', tasks: [draft()] }, { action: 'append', summary: '继续角色图', tasks: [{ ...draft('character'), dependsOn: ['script'] }] }, { action: 'complete', summary: '目标交付', coverage: hCoverage() }]);
  function hCoverage() { return [{ deliverableId: 'full-goal', taskIds: ['character'], evidence: '角色图资产' }, { deliverableId: 'script', taskIds: ['script'], evidence: '完整剧本' }, { deliverableId: 'assets', taskIds: ['character'], evidence: '角色图资产' }, { deliverableId: 'images', taskIds: ['character'], evidence: '角色图资产' }, { deliverableId: 'delivery', taskIds: ['character'], evidence: '画布和资产已保存' }]; }
  await runAgentGoalSupervisor(h.ports, new AbortController().signal);
  assert.deepEqual(h.appends, [['script'], ['character']]); assert.equal(h.batches.length, 2); assert.equal(h.get().goalSupervisor.phase, 'completed'); assert.equal(h.get().status, 'succeeded'); checks += 4;

  // 协议2允许一次有界校正；第二份仍不覆盖交付，不能用耗尽桩队列冒充生产拒绝。
  h = harness(Array.from({length:2},()=>({ action: 'complete', summary: '误报完成', coverage: [{ deliverableId: 'script', taskIds: ['brief'], evidence: '只有首批' }] })));
  await runAgentGoalSupervisor(h.ports, new AbortController().signal);
  assert.notEqual(h.get().status, 'succeeded'); assert.equal(h.get().goalSupervisor.phase, 'stopped'); assert.match(h.get().goalSupervisor.stopReason, /交付|覆盖/); assert.equal(h.calls.length,2,'只允许原协议的一次校正'); checks += 4;

  h = harness([{ action: 'append', summary: '剧本', tasks: [draft()] }]);
  h.set({ ...h.get(), tasks: [...h.get().tasks, { ...draft(), nodeId: 'run_script', status: 'failed', error: '明确失败', attempts: [{id:'known-failed-script',status:'failed',error:'该项已明确失败'}], outputAssetIds: [], quality: [] }] });
  h.ports.callModel = async () => JSON.stringify({ action: 'rework', taskId: 'script', instruction: '只修正明确失败项', summary: '局部返工' });
  await runAgentGoalSupervisor(h.ports, new AbortController().signal);
  // 第二次模型仍要求同一返工，必须以防空转停止而非无限循环。
  assert.equal(h.reworks.length, 1); assert.equal(h.get().goalSupervisor.phase, 'stopped'); assert.match(h.get().goalSupervisor.stopReason, /进展|重复|上限|返工/); checks += 3;

  h = harness(['unknown', { action: 'complete', summary: '不应重发', coverage: [] }]);
  await runAgentGoalSupervisor(h.ports, new AbortController().signal);
  assert.equal(h.calls.length, 1); assert.equal(h.get().goalSupervisor.receipts[0].status, 'unknown');
  await runAgentGoalSupervisor(h.ports, new AbortController().signal); assert.equal(h.calls.length, 1); checks += 3;

  h = harness([{ action: 'append', summary: '不应调用', tasks: [draft()] }]);
  h.set({ ...h.get(), limits: { ...h.get().limits, maxCalls: 1 } });
  await runAgentGoalSupervisor(h.ports, new AbortController().signal); assert.equal(h.calls.length, 0); assert.match(h.get().goalSupervisor.stopReason, /调用|预算/); checks += 2;

  const legacy = makeRun(); delete legacy.goalSupervisor;
  assert.equal(recoverAgentGoalRuns([legacy])[0].goalSupervisor, undefined, '旧run不得自动启用'); checks++;
  const recovering = makeRun(); recovering.goalSupervisor.receipts = [{ id: 'intent', round: 1, status: 'intent', startedAt: 1, request: { system: 's', user: 'u' }, model: 'provider::chat', estimatedCost: 0 }];
  recovering.goalSupervisor.phase = 'supervising'; recovering.tasks[0].outputAssetIds = ['kept-asset'];
  const recovered = recoverAgentGoalRuns([recovering])[0];
  assert.equal(recovered.goalSupervisor.receipts[0].status, 'unknown'); assert.equal(recovered.goalSupervisor.phase, 'stopped'); assert.deepEqual(recovered.tasks[0].outputAssetIds, ['kept-asset']); checks += 3;
  console.log(`通过 ${checks} 项：持久增量计划、批次续轮、有限返工、交付覆盖、防重/防空转、预算、旧run与恢复。`);
} finally { await rm(dir, { recursive: true, force: true }); }
