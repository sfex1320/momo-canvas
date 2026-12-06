const { agentEvidenceDir } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
// 最小生产接线合同：读取真实源码并执行同一总控状态机，不访问网络、应用或外部FS。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = agentEvidenceDir('goal-integration');
let checks = 0;
try {
  const [runtime, conversation, engine, feed, scheduler, details, detailModel] = await Promise.all(['src/core/agentRuntime/runtime.ts', 'src/core/agentRuntime/conversation.ts', 'src/core/agentEngine.ts', 'src/modules/agent/AgentRunFeed.tsx', 'src/core/agentRuntime/scheduler.ts', 'src/modules/agent/AgentRunDetails.tsx', 'src/modules/agent/agentRunDetailModel.ts'].map(path => readFile(path, 'utf8')));
  assert.match(runtime, /goalSupervisor/); assert.match(runtime, /continueAgentGoalSupervision/); checks += 2;
  assert.match(conversation, /answerAgentPersistentGoal/); assert.match(conversation, /goalSupervisor/); checks += 2;
  assert.match(engine, /目标交付|总控|goalSupervisor/); assert.match(feed, /<AgentRunDetails\s+run=\{run\}\s+view=\{presentation\}/u); assert.match(details, /agentRunCheckRows\(run, view\)/u); assert.match(detailModel, /view\.requirements\.map\(row\s*=>/u); assert.match(details, /checks\.map\(row\s*=>/u); assert.match(details, /data-requirement-id=\{row\.id\}/u); checks += 6;
  assert.doesNotMatch(scheduler, /goalSupervisor/, '调度器仍只负责DAG批次，目标完成由原Runtime总控判定'); checks++;

  const built = await build({logLimit:0,loader:{'.md':'text'}, stdin: { contents: "export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/goalSupervisor';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false });
  const file = join(dir, 'integration.cjs'); await writeFile(file, built.outputFiles[0].contents);
  const { createAgentGoalState, runAgentGoalSupervisor } = require(file);
  const state = createAgentGoalState('剧本到角色图片完整交付', 'chat', 'models', 1);
  state.manifestFrozen = true;
  let run = { schemaVersion: 1, id: 'same-run', boardId: 'board', goal: state.originalGoal, mode: 'autonomous', status: 'paused', revision: 1, createdAt: 1, updatedAt: 1, summary: '', assumptions: [], questions: [], events: [], applied: true, goalSupervisor: state, planningCalls: 1,
    limits: { maxCalls: 4, maxCost: 1, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 1000, allowUnknownCost: true },
    tasks: [{ id: 'brief', goal: '原目标', kind: 'prompt', data: { text: state.originalGoal }, dependsOn: [], inputs: [], agent: 'planner', skills: [], nodeId: 'same-run_brief', status: 'succeeded', attempts: [], outputAssetIds: [], quality: [], outputFingerprint: 'kept' }] };
  let submissions = 0;
  const ports = { get: () => run, change: async fn => { run = fn(structuredClone(run)); }, model: () => ({ key: 'chat', signature: 'models', estimatedCost: 0 }),
    callModel: async () => { submissions++; return submissions === 1 ? JSON.stringify({ action: 'append', summary: '下一批', tasks: [{ id: 'script', goal: '剧本', kind: 'llmText', data: { op: 'custom', custom: '完整剧本' }, dependsOn: ['brief'], inputs: [], agent: 'script', skills: [] }] }) : JSON.stringify({ action: 'wait', summary: '等待关键答案', question: { id: 'delivery', text: '请确认最终交付方向', options: ['继续'] } }); },
    appendTasks: async (_run, tasks) => { run = { ...run, revision: run.revision + 1, tasks: [...run.tasks, ...tasks.map(t => ({ ...t, nodeId: `same-run_${t.id}`, status: 'pending', attempts: [], outputAssetIds: [], quality: [] }))] }; },
    reworkTask: async () => { throw Error('本用例不返工'); },
    executeBatch: async () => { run = { ...run, status: 'paused', tasks: run.tasks.map(t => t.status === 'succeeded' ? t : ({ ...t, status: 'succeeded', outputFingerprint: `${t.id}-real-output` })) }; } };
  await runAgentGoalSupervisor(ports, new AbortController().signal);
  assert.equal(run.id, 'same-run'); assert.equal(run.tasks.length, 2); assert.equal(run.tasks[0].outputFingerprint, 'kept'); assert.equal(run.goalSupervisor.phase, 'waiting_user'); assert.equal(submissions, 2); checks += 5;
  console.log(`通过 ${checks} 项：生产路径接线合同与同run持久续批；未调用真实模型或原生应用。`);
} finally { await rm(dir, { recursive: true, force: true }); }
