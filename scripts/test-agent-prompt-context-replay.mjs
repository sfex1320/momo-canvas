// 只回放复制到本工作区的真实记录，不读取图片地址、不调用任何模型。
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
const root = process.cwd(), require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const originalFetch = globalThis.fetch; let network = 0;
globalThis.fetch = () => { network++; throw Error('此测试禁止网络请求'); };
const built = await build({ stdin: { resolveDir: root, contents: [
  "export * from './src/core/agentRuntime/goalContext';",
  "export * from './src/core/agentRuntime/goalModelContext';",
  "export * from './src/core/agentRuntime/goalReadCapability';",
  "export { creativePresetCapability } from './src/core/agentRuntime/derivedCapabilities/creativePreset';",
].join('\n') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); const api = module.exports;
const fixturePath = 'work/build-cache/stk-fixtures/dog-sticker-run.json';
const run = JSON.parse(await readFile(fixturePath, 'utf8')), beforeRun = JSON.stringify(run);
const planning = run.planningReceipts.at(-1), planningInput = JSON.parse(planning.request.messages[0].text);
const latest = run.goalSupervisor.receipts.at(-1), source = JSON.parse(latest.request.user);
const fields = value => Object.fromEntries(Object.entries(value).map(([name, data]) => [name, JSON.stringify(data)?.length ?? 0]));
const checks = [], metrics = { fixturePath, persistedRound: latest.round, blockedRound: run.goalSupervisor.round,
  historicalBlockedContext: run.goalSupervisor.contextLimitDetails, planningRequestCharacters: planning.request.messages.reduce((n, m) => n + m.text.length, 0) + planning.request.system.length,
  persistedRequestCharacters: latest.request.user.length, sourceFields: fields(source), replayBasis: '第4轮超限全文未落盘；回放最后持久化第3轮，并按原scope函数重现偏好缺失后的模型目录扩张。' };
async function check(name, fn) { try { await fn(); checks.push({ name, pass: true }); } catch (error) { checks.push({ name, pass: false, error: error.stack ?? String(error) }); } }
await check('最后持久化真实请求无改写回放，原记录不变', () => {
  const result = api.fitAgentGoalContext(source);
  assert(result.characters <= 60000, `真实请求回放超限：${result.characters}`);
  assert.deepEqual(result.context.originalGoal, source.originalGoal);
  assert.equal(JSON.stringify(run), beforeRun);
  metrics.persistedReplay = { before: latest.request.user.length, after: result.characters, level: result.level, fields: fields(result.context) };
});
await check('当前页面偏好缺值沿已接受原规划锁恢复，显式新选择和本机范围仍优先', () => {
  const selected = api.agentGoalModelPreferences(run, { modelId: run.goalSupervisor.modelKey });
  assert.equal(selected.imageModelId, planningInput.lockedModels.image);
  assert.equal(selected.modelId, planningInput.lockedModels.chat);
  assert.equal(api.agentGoalModelPreferences(run, { imageModelId: 'explicit::new' }).imageModelId, 'explicit::new');
  assert.deepEqual(api.agentGoalModelPreferences({ ...run, localExecutionScope: { policy: { chatModelKey: 'local::chat' } } }, { imageModelId: 'external::image' }), { modelId: 'local::chat', imageModelId: null, videoModelId: null });
  const malformed = structuredClone(run); malformed.planningReceipts = [{ ...planning, request: { ...planning.request, messages: [{ role: 'user', text: '普通原话' }] } }];
  assert.equal(api.agentGoalModelPreferences(malformed, {}).imageModelId, undefined);
});
await check('偏好丢失导致的真实模型目录扩张仍压到六万字，候选与透明动图能力保留', () => {
  const scope = api.scopeAgentGoalModelRegistry(planningInput.models, run, { modelId: run.goalSupervisor.modelKey }, new Set());
  const replay = { ...source, models: scope.registry, modelContextLegend: planningInput.modelContextLegend, modelSelectionScope: scope.modelSelectionScope };
  // 不添加填充字符；增长全部来自原规划记录中的真实模型元数据。
  const snapshot = JSON.stringify(replay), result = api.fitAgentGoalContext(replay);
  assert(snapshot.length > 60000, `未重现目录扩张：${snapshot.length}`);
  assert(result.characters <= 60000, `目录扩张后仍超限：${result.characters}`);
  assert(result.level >= 3);
  const kept = result.context.models.filter(row => row.role === 'image');
  const possible = scope.registry.filter(row => row.role === 'image');
  assert.deepEqual(kept.map(row => row.key), possible.map(row => row.key), '同角色合法候选不能按样本或价格删掉');
  for (const row of kept) {
    const original = possible.find(other => other.key === row.key);
    assert.deepEqual(row.imageFeatures, original.imageFeatures, row.key + ' 能力丢失');
    assert.deepEqual(row.imageCount, original.imageCount, row.key + ' 数量边界丢失');
    assert.deepEqual(row.costEstimate, original.costEstimate, row.key + ' 价格依据丢失');
  }
  const chosen = kept.find(row => row.key === planningInput.lockedModels.image);
  assert.equal(chosen.imageFeatures.transparent, true); assert.equal(chosen.imageFeatures.gif, true);
  assert.deepEqual(chosen, possible.find(row => row.key === chosen.key), '本轮已冻结型号保留完整参数');
  assert.equal(JSON.stringify(replay), snapshot); assert.equal(JSON.stringify(run), beforeRun);
  metrics.preferenceLossReplay = { before: snapshot.length, after: result.characters, level: result.level, originalFields: fields(replay), compressedFields: fields(result.context), imageCandidates: kept.length };
});
await check('超限时任务目录转可读取索引，完整模板用法仍从当前允许能力读取', () => {
  const fullSchema = planning.request.jsonSchema, preset = api.creativePresetCapability;
  const descriptions = { creativePreset: { fields: preset.fields, purpose: preset.purpose, ...preset.plannerContext, costClass: preset.costClass } };
  const replay = { ...source, taskSchema: fullSchema, derivedTaskKinds: descriptions, models: planningInput.models, modelContextLegend: planningInput.modelContextLegend };
  const result = api.fitAgentGoalContext(replay); assert(result.characters <= 60000, '完整目录无法有界投影');
  const detail = api.readAgentCapability({ kind: 'creativePreset' }, fullSchema, [], descriptions);
  assert.equal(detail.kind, 'done');
  assert(detail.data.derivedTaskKind.presets.some(preset => preset.id === 'ai-sticker9'));
  assert.match(detail.data.derivedTaskKind.stickers, /本地配字|本地排字/);
  assert.equal(result.context.originalGoal, source.originalGoal);
  metrics.fullDirectoryReplay = { before: JSON.stringify(replay).length, after: result.characters, level: result.level, fields: fields(result.context) };
});
assert.equal(network, 0); globalThis.fetch = originalFetch;
const result = { pass: checks.filter(row => row.pass).length, fail: checks.filter(row => !row.pass).length, networkRequests: network, modelCalls: 0, metrics, checks };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-a2/evidence'); await mkdir(evidence, { recursive: true });
await writeFile(join(evidence, 'prompt-context-replay.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result)); if (result.fail) process.exitCode = 1;
