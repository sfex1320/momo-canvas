// 回放849×849线稿未放大的真实缺口；模型、文件传输和原生放大均不执行。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/derivedTask';export * from './src/core/agentRuntime/derivedQuality';export * from './src/core/agentRuntime/derivedCapabilities';export * from './src/core/agentRuntime/scheduler';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); const api = module.exports;
const source = { w: 849, h: 849 }, resources = { skills: [], comfyTemplates: [], imageNodeIds: ['source'], imageSizes: { source } };
const task = data => ({ id: 'upscale_4k', kind: 'enhanceLocal', data, goal: '免费本地放大到4K', dependsOn: [], inputs: ['source'], agent: 'production', skills: [] });
const draft = data => ({ summary: '免费本地放大到4K', assumptions: ['4K使用本地放大节点的4k档位'], questions: [], tasks: [task(data)] });
const validate = data => api.validateAgentPlan(draft(data), ['source']);
const results = [];
async function check(name, fn) { try { await fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: String(error.stack ?? error) }); } }
const validData = { target: '4k', engine: 'local', contentMode: 'illustration', preset: 'balanced' };
const badData = { preset: 'balanced', contentMode: 'illustration', engine: 'local', factor: 1 };
const completed = data => ({ status: 'done', result: 'G:/fixture/upscale.png', resultW: 849, resultH: 849, productionReady: true, qualityGate: 'passed', report: '仅缩放 · 0.3 秒', ...data });
const actual = { width: 849, height: 849, sourceWidth: 849, sourceHeight: 849 };
const passes = checks => checks.every(q => q.passed || q.severity === 'warning');
await check('VOSR进入规划清单且必须先核实本机可用性', () => {
  const capability = api.getAgentDerivedCapability('enhanceLocal');
  assert(capability.engines.includes('vosr'));
  assert.deepEqual(capability.requirements({ engine: 'vosr' }), ['vosr']);
  assert(api.agentDerivedFieldSchema('enhanceLocal', 'engine').enum.includes('vosr'));
  const plan = validate({ target: '4k', engine: 'vosr' });
  assert.throws(() => api.validateAgentPlanResources(plan, resources), /VOSR.*尚未核实/);
  assert.throws(() => api.validateAgentPlanResources(plan, { ...resources, vosr: { available: false, reason: '缺少 VOSR 插件' } }), /缺少 VOSR 插件/);
  assert.doesNotThrow(() => api.validateAgentPlanResources(plan, { ...resources, vosr: { available: true } }));
});
await check('VOSR交付核对实际方式，其他方式的同尺寸结果不能冒充', () => {
  const data = completed({ target: '4k', engine: 'vosr', resultEngine: 'vosr', resultW: 3840, resultH: 3840, qualityGate: undefined, report: 'VOSR 2.0 · 4×' });
  const facts = { ...actual, width: 3840, height: 3840 };
  assert(passes(api.agentDerivedOutputChecks('enhanceLocal', data, facts)));
  const capability = api.getAgentDerivedCapability('enhanceLocal');
  assert(capability.requiredChecksFor(data).includes('derived-vosr-route'));
  for (const resultEngine of [undefined, 'local', 'seedvr']) {
    const checks = api.agentDerivedOutputChecks('enhanceLocal', { ...data, resultEngine }, facts);
    assert.equal(checks.find(q => q.rule === 'derived-vosr-route')?.passed, false);
    assert(!passes(checks));
  }
});
await check('皮肤质感仅VOSR允许，强度必须为0到1的有限数值', () => {
  for (const skinTexture of ['off', 'light', 'medium']) for (const skinTextureStrength of [undefined, 0, 0.35, 1]) {
    const data = { target: '4k', engine: 'vosr', skinTexture, ...(skinTextureStrength === undefined ? {} : { skinTextureStrength }) };
    assert.doesNotThrow(() => validate(data));
  }
  for (const engine of [undefined, 'local', 'vector', 'model']) for (const data of [{ skinTexture: 'off' }, { skinTexture: 'light' }, { skinTextureStrength: 0.8 }])
    assert.throws(() => validate({ target: '4k', engine, ...data }), /皮肤质感.*VOSR/);
  for (const skinTextureStrength of [-0.1, 1.01, NaN, Infinity, '0.8', null])
    assert.throws(() => validate({ target: '4k', engine: 'vosr', skinTextureStrength }), /skinTextureStrength/);
  assert.throws(() => validate({ target: '4k', engine: 'vosr', skinTexture: 'strong' }), /skinTexture/);
});
await check('请求质感但未应用时如实记录警告，保留VOSR完整交付', () => {
  const base = completed({ target: '4k', engine: 'vosr', skinTexture: 'medium', resultEngine: 'vosr', resultW: 3840, resultH: 3840, qualityGate: undefined, report: 'VOSR 2.0 · 4×' });
  const facts = { ...actual, width: 3840, height: 3840 };
  for (const [reason, message] of [['no-face', '未检测到人脸'], ['empty-mask', '皮肤蒙版为空'], ['misaligned', '原图与底图未对齐'], ['zero-strength', '强度为 0'], ['error', '本机模型读取失败']]) {
    const checks = api.agentDerivedOutputChecks('enhanceLocal', { ...base, skinTextureResult: { tier: 'medium', applied: false, reason, message, faceCount: 0, skinPixels: 0 } }, facts);
    const texture = checks.find(q => q.rule === 'derived-skin-texture');
    assert(texture); assert.equal(texture.severity, 'warning'); assert.match(texture.evidence, /未应用/); assert(texture.evidence.includes(message)); assert(passes(checks));
  }
  const applied = api.agentDerivedOutputChecks('enhanceLocal', { ...base, skinTextureResult: { tier: 'medium', applied: true, reason: 'applied', message: '已应用', faceCount: 2, skinPixels: 1800 } }, facts).find(q => q.rule === 'derived-skin-texture');
  assert.equal(applied.passed, true); assert.match(applied.evidence, /已应用/); assert.match(applied.evidence, /2/); assert.match(applied.evidence, /1800/);
  const absent = api.agentDerivedOutputChecks('enhanceLocal', base, facts).find(q => q.rule === 'derived-skin-texture');
  assert.equal(absent.severity, 'warning'); assert.match(absent.evidence, /未记录/);
  assert(!api.agentDerivedOutputChecks('enhanceLocal', { ...base, skinTexture: 'off' }, facts).some(q => q.rule === 'derived-skin-texture'));
});
await check('真实factor:1在规划时拒绝，错误指出4K修正写法', () => assert.throws(() => validate(badData), /放大倍率必须大于\s*1.*target\s*[:=]\s*["']?4k/i));
for (const factor of [-1, 0, 0.5, 1, NaN, Infinity, '2']) await check(`非法倍率${String(factor)}不通过`, () => assert.throws(() => validate({ factor, engine: 'local' }), /放大倍率必须大于\s*1/));
await check('合法target:4k通过实际规划资源校验并得到3840', () => { const plan = api.validateAgentPlanResources(validate(validData), resources); assert.equal(plan.tasks[0].data.target, '4k'); assert.deepEqual(api.resolveAgentEnhanceTarget(plan.tasks[0].data, source), { target: '4k', longEdge: 3840, width: 3840, height: 3840 }); });
await check('合法factor:2通过规划并得到1698', () => { const plan = api.validateAgentPlanResources(validate({ factor: 2 }), resources); assert.equal(api.resolveAgentEnhanceTarget(plan.tasks[0].data, source).longEdge, 1698); });
await check('factor小于等于1在schema中被排除', () => { const schema = api.agentDerivedFieldSchema('enhanceLocal', 'factor'); assert.equal(schema.exclusiveMinimum, 1); assert.equal(schema.maximum, 16); });
for (const longEdge of [848, 849]) await check(`target长边${longEdge}不能作为849源图的放大目标`, () => assert.throws(() => api.validateAgentPlanResources(validate({ target: { longEdge } }), resources), /目标.*长边.*大于.*原图/));
await check('factor四舍五入后未放大仍拒绝', () => assert.throws(() => api.validateAgentPlanResources(validate({ factor: 1.000001 }), resources), /目标.*长边.*大于.*原图/));
await check('4K也必须大于4096源图', () => assert.throws(() => api.validateAgentPlanResources(validate(validData), { ...resources, imageSizes: { source: { w: 4096, h: 3000 } } }), /目标.*长边.*大于.*原图/));
await check('打印尺寸换算后等尺寸仍拒绝', () => assert.throws(() => api.validateAgentPlanResources(validate({ target: { mode: 'print', wMm: 71.882, hMm: 71.882, dpi: 300 } }), resources), /目标.*长边.*大于.*原图/));
await check('原有268MP安全上限不放宽', () => assert.throws(() => api.validateAgentPlanResources(validate({ target: { longEdge: 32768 } }), resources), /安全上限/));
await check('输出与原图同尺寸时给出明确失败原因', () => { const checks = api.agentDerivedOutputChecks('enhanceLocal', completed(badData), actual), check = checks.find(q => q.rule === 'derived-upscale'); assert(check); assert.equal(check.passed, false); assert.match(check.evidence, /未放大：输出与原图同尺寸/); assert(!passes(checks)); });
await check('错误4K任务产物缩到848也不通过', () => { const checks = api.agentDerivedOutputChecks('enhanceLocal', completed({ ...validData, resultW: 848, resultH: 848 }), { ...actual, width: 848, height: 848 }); assert.equal(checks.find(q => q.rule === 'derived-upscale').passed, false); assert(!passes(checks)); });
await check('同长边改画幅仍不算放大', () => { const checks = api.agentDerivedOutputChecks('enhanceLocal', completed({ ...validData, resultW: 849, resultH: 600 }), { ...actual, width: 849, height: 600 }); assert.equal(checks.find(q => q.rule === 'derived-upscale').passed, false); });
await check('未知源图尺寸不可推断放大通过', () => { for (const sourceWidth of [undefined, NaN, 0, -1]) { const checks = api.agentDerivedOutputChecks('enhanceLocal', completed(validData), { ...actual, sourceWidth }); assert.equal(checks.find(q => q.rule === 'derived-upscale').passed, false); } });
await check('实际3840输出通过全部原门和新门', () => { const checks = api.agentDerivedOutputChecks('enhanceLocal', completed({ ...validData, resultW: 3840, resultH: 3840 }), { ...actual, width: 3840, height: 3840 }); assert(passes(checks)); });
await check('新门进入免费/付费任务必需检查项，不能省略', () => { const capability = api.getAgentDerivedCapability('enhanceLocal'); assert(capability.requiredChecks.includes('derived-upscale')); assert(capability.requiredChecksFor({ engine: 'local' }).includes('derived-upscale')); assert(capability.requiredChecksFor({ engine: 'model' }).includes('derived-upscale')); });
await check('删除放大检查后原真实证据入口拒绝交付', () => {
  const checks = api.agentDerivedOutputChecks('enhanceLocal', completed({ ...validData, resultW: 3840, resultH: 3840 }), { ...actual, width: 3840, height: 3840 });
  const derived = { schemaVersion: 1, kind: 'enhanceLocal', costClass: 'free-local', runId: 'proof-run', boardId: 'board', taskId: 'upscale_4k', nodeId: 'proof-node', attemptId: 'attempt', inputSignature: 'input', outputFingerprint: 'output', sourceTaskIds: [], inputNodeIds: ['source'], engine: 'local', assets: [{ assetId: 'asset', kind: 'image', path: 'G:/fixture/upscale.png', sha256: 'a'.repeat(64), width: 3840, height: 3840 }], checks };
  const t = { ...task(validData), nodeId: 'proof-node', status: 'succeeded', inputSignature: 'input', outputFingerprint: 'output', outputAssetIds: ['asset'], attempts: [{ id: 'attempt', status: 'done', signature: 'input', outputFingerprint: 'output', assetIds: ['asset'], derived }] }, run = { id: 'proof-run', boardId: 'board', tasks: [t] };
  assert(api.agentDerivedEvidenceCurrent(run, t)); derived.checks = checks.filter(q => q.rule !== 'derived-upscale'); assert.equal(api.agentDerivedEvidenceCurrent(run, t), undefined);
});
await check('真实调度器将未放大产物置为needs_review且不自动重投', async () => {
  const outputChecks = api.agentDerivedOutputChecks('enhanceLocal', completed(badData), actual);
  let run = { schemaVersion: 1, id: 'run-goalrun-enhance', boardId: 'board', conversationId: 'conversation', goal: '免费本地放大到4K', revision: 1, status: 'ready', mode: 'autonomous', applied: true, authorization: { revision: 1, confirmedAt: 1 }, tasks: [{ ...task(validData), nodeId: 'node-upscale', priority: 50, status: 'pending', attempts: [], outputAssetIds: [], quality: [], inputSignature: 'source-input' }], summary: '回放未放大输出', assumptions: [], questions: [], events: [], limits: { maxCalls: 12, maxCost: 0, maxRetries: 1, maxParallel: 1, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost: false }, createdAt: 1, updatedAt: 1 };
  let calls = 0;
  const ports = { get: () => run, change: async fn => { run = fn(structuredClone(run)); }, inspect: async () => ({ signature: 'source-input', resource: 'local', estimatedCost: 0, subscription: false }), execute: async (_task, submit) => { await submit(); calls++; return { status: 'done', outputs: ['G:/fixture/upscale.png'], quality: outputChecks, outputFingerprint: 'same-size-output', assetIds: ['unaccepted-output'] }; } };
  await api.scheduleAgentRun(ports, new AbortController().signal);
  assert.equal(run.tasks[0].status, 'needs_review'); assert.equal(run.status, 'needs_review'); assert.equal(calls, 1); assert.deepEqual(run.tasks[0].outputAssetIds, []);
  assert(run.tasks[0].quality.some(q => !q.passed && /未放大：输出与原图同尺寸/.test(q.evidence)));
  run.status = 'ready'; await api.scheduleAgentRun(ports, new AbortController().signal); assert.equal(calls, 1);
});
const failed = results.filter(r => !r.passed), report = { passed: results.length - failed.length, failed: failed.length, results, externalCalls: 0 };
if (process.env.MOMO_QA_EVIDENCE) { mkdirSync(process.env.MOMO_QA_EVIDENCE, { recursive: true }); writeFileSync(resolve(process.env.MOMO_QA_EVIDENCE, 'summary.json'), JSON.stringify(report, null, 2)); }
for (const failure of failed) console.error(`FAIL ${failure.name}\n${failure.error}`);
console.log(`${failed.length ? 'FAIL' : 'PASS'} ${report.passed}/${results.length} goalrun enhance checks; model/network/GPU calls=0`);
if (failed.length) process.exitCode = 1;
