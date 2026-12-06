// 规划覆盖必须来自真实放大任务；不调用图片模型、桌面或 GPU。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { resolveDir: process.cwd(), contents: "export * from './src/core/agentRuntime/plan'; export * from './src/core/agentRuntime/derivedQuality'; export * from './src/core/agentRuntime/derivedTask'; export * from './src/core/agentRuntime/goalReadCapability'; export * from './src/core/agentRuntime/enhanceRequirementEvidence';" }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', loader: { '.md': 'text' } });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const { validateAgentPlanResources } = mod.exports;
const results = [], check = async (name, fn) => { try { await fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack ?? String(error) }); } };
const source = 'source', base = { skills: [], comfyTemplates: [], imageNodeIds: [source], requirementImageNodeIds: [source], imageSizes: { source: { w: 849, h: 849 } }, userText: '把原图只用本地放大到4K，不要付费' };
const task = (kind, data, id = 'upscale', input = source) => ({ id, kind, data, inputs: input ? [input] : [], dependsOn: [], goal: '放大到4K', skills: [], agent: 'production' });
const enhance = task('enhanceLocal', { engine: 'local', target: '4k' });
const validate = (tasks, extra = {}) => validateAgentPlanResources({ tasks }, { ...base, ...extra });
const correction = error => /enhanceLocal/.test(error.message) && /inputs/.test(error.message) && /source/.test(error.message) && /engine["']?\s*:\s*["']local/.test(error.message) && /target["']?\s*:\s*["']4k/.test(error.message);
await check('没有任何派生任务也不能遗漏用户放大要求', () => assert.throws(() => validate([task('prompt', { text: '4k' }, 'text', '')]), correction));
await check('裁剪和改尺寸均不能代替本地放大', () => { for (const data of [{ operation: 'crop', aspect: '1:1' }, { operation: 'resize', width: 3840, height: 3840 }]) assert.throws(() => validate([task('imageEdit', data)]), correction); });
await check('登记要求同样必须有放大任务', () => assert.throws(() => validate([task('vectorize', {})], { userText: '处理图片', requirementTexts: ['原图只用本地放大到4K'] }), correction));
await check('正确种类、来源和target通过', () => assert.doesNotThrow(() => validate([enhance])));
await check('唯一源图不能被另一个输入替代', () => assert.throws(() => validate([{ ...enhance, inputs: ['second'] }], { imageNodeIds: [source, 'second'], imageSizes: { ...base.imageSizes, second: { w: 600, h: 600 } } }), correction));
await check('指明第二张图片时须匹配其来源', () => { const extra = { requirementImageNodeIds: [source, 'second'], imageNodeIds: [source, 'second'], imageSizes: { ...base.imageSizes, second: { w: 600, h: 600 } }, userText: '第二张图片只用本地放大到4K' }; assert.throws(() => validate([enhance], extra), /enhanceLocal.*second/s); assert.doesNotThrow(() => validate([{ ...enhance, inputs: ['second'] }], extra)); });
await check('用户只用本地放大时不能换为矢量、SeedVR2或付费模型', () => { for (const engine of ['vector', 'seedvr', 'model']) assert.throws(() => validate([{ ...enhance, data: { engine, target: '4k' } }], { seedvr: { available: true } }), /本地|engine.*local/s); });
await check('未要求本地方式时仍可使用已有矢量放大', () => assert.doesNotThrow(() => validate([{ ...enhance, data: { engine: 'vector', target: '4k' } }], { userText: '把图片放大到4K' })));
await check('VOSR原话要求不能用本地结果覆盖，条目简写仍保留指定方式', () => {
  const userText = '把原图用 VOSR 2.0 本地超分放大到4K';
  assert.throws(() => validate([enhance], { userText, vosr: { available: true } }), /VOSR.*engine.*vosr/);
  assert.doesNotThrow(() => validate([{ ...enhance, data: { engine: 'vosr', target: '4k' } }], { userText, vosr: { available: true } }));
  const run = completed(); Object.assign(run, { goal: userText, questions: [] });
  assert.equal(mod.exports.agentEnhanceDeliverableRequirements(run, { kind: 'image', sourceText: '原图放大到4K' })[0].engine, 'vosr');
});
await check('否定本地方式不会反过来要求改用本地', () => assert.doesNotThrow(() => validate([{ ...enhance, data: { engine: 'vosr', target: '4k' } }], { userText: '不要用本地放大，用VOSR把图片放大到4K', vosr: { available: true } })));
await check('明确请求已下架图片方式也不静默换方式', () => assert.throws(() => validate([{ ...enhance, data: { engine: 'seedvr', target: '4k' } }], { userText: '用SeedVR2把图片放大到4K', seedvr: { available: true } }), /已下架.*vosr.*local/));
await check('历史模式仍能读取原crop计划', () => assert.doesNotThrow(() => validate([task('imageEdit', { operation: 'crop', aspect: '1:1' })], { mode: 'historical' })));
await check('没有放大目标的裁剪计划保持可用', () => assert.doesNotThrow(() => validate([task('imageEdit', { operation: 'crop', aspect: '1:1' })], { userText: '把图片裁成正方形' })));
await check('明确否定放大时不要求新增放大任务', () => { for (const prefix of ['不', '不要', '不用', '无需', '禁止', '不得', '避免', '别']) assert.doesNotThrow(() => validate([task('imageEdit', { operation: 'crop', aspect: '1:1' })], { userText: `${prefix}放大到4K，仅裁剪图片` }), prefix); });
await check('多项来源要求不能仅满足其中一项', () => assert.throws(() => validate([enhance], { userText: 'source放大到4K；second放大到8K', imageNodeIds: [source, 'second'], requirementImageNodeIds: [source, 'second'] }), /8K.*enhanceLocal|enhanceLocal.*8K/s));
await check('追加后整体已有待办放大任务时不强制重复新增', () => assert.doesNotThrow(() => validate([enhance, task('note', { text: '继续整理' }, 'note', '')])));
// 成功状态和声明的target不能替代当前同源执行证据与实际输出尺寸。
function completed(width = 3840, data = enhance.data) {
  const t = { ...structuredClone(enhance), data, nodeId: 'node-upscale', status: 'succeeded', inputSignature: 'input', outputFingerprint: 'output', outputAssetIds: ['asset'], quality: [], attempts: [] };
  const derived = { schemaVersion: 1, kind: 'enhanceLocal', engine: data.engine ?? 'local', costClass: 'free-local', runId: 'run', boardId: 'board', taskId: t.id, nodeId: t.nodeId, attemptId: 'attempt', inputSignature: 'input', outputFingerprint: 'output', sourceTaskIds: [], inputNodeIds: [source], assets: [{ assetId: 'asset', kind: 'image', path: 'fixture/upscale.png', sha256: 'a'.repeat(64), width, height: width }], checks: ['derived-output', 'derived-dimensions', 'derived-quality-gate', 'derived-fallback', 'derived-upscale'].map(rule => ({ rule, passed: true, evidence: '离线尺寸夹具' })), facts: { sourceWidth: 849, sourceHeight: 849 } };
  t.attempts.push({ id: 'attempt', status: 'done', signature: 'input', outputFingerprint: 'output', assetIds: ['asset'], derived });
  return { id: 'run', boardId: 'board', contextSignatures: { source: 'source-signature' }, tasks: [t] };
}
await check('已有成功同源4K输出时可只追加排版相关步骤', () => { const existingRun = completed(); assert.doesNotThrow(() => validate([existingRun.tasks[0], task('note', { text: '下一步' }, 'note', '')], { existingRun, historicalTaskIds: ['upscale'] })); });
await check('已有成功但输出849像素时不能豁免新增放大', () => { const existingRun = completed(849); assert.throws(() => validate([existingRun.tasks[0]], { existingRun, historicalTaskIds: ['upscale'] }), correction); });
await check('旧的低清enhance不挡住正确的新补救', () => { const existingRun = completed(866, { factor: 1.02, engine: 'local' }); assert.doesNotThrow(() => validate([existingRun.tasks[0], { ...enhance, id: 'repair' }], { existingRun, historicalTaskIds: ['upscale'] })); });
await check('已有成功缺当前来源证据时不能只用target豁免', () => { const existingRun = completed(); existingRun.tasks[0].attempts[0].derived.inputSignature = 'stale'; assert.throws(() => validate(existingRun.tasks, { existingRun, historicalTaskIds: ['upscale'] }), correction); });
await check('整体覆盖不重新检查旧任务的停用技能、旧输入或SeedVR2环境', () => { const existingRun = completed(4096, { engine: 'seedvr', target: { longEdge: 4096 } }); existingRun.tasks[0].inputs = ['old-source']; existingRun.tasks[0].skills = ['disabled-old-skill']; assert.doesNotThrow(() => validate([...existingRun.tasks, { ...enhance, id: 'repair' }], { existingRun, historicalTaskIds: ['upscale'] })); });
await check('实际4K输出可证明放大要求，低清、换源、换引擎、resize均不可', () => {
  const run = completed(), requirement = { sourceText: base.userText, label: '4K', longEdge: 3840, engine: 'local', inputNodeIds: [source] };
  assert(mod.exports.agentEnhanceTaskSatisfies(run, run.tasks[0], requirement));
  for (const change of [t => { t.attempts[0].derived.assets[0].width = t.attempts[0].derived.assets[0].height = 849; }, t => { t.inputs = ['another']; }, t => { t.kind = 'imageEdit'; t.data = { operation: 'resize', width: 3840, height: 3840 }; }, t => { t.data.engine = 'vector'; }]) { const bad = structuredClone(run); change(bad.tasks[0]); assert.equal(mod.exports.agentEnhanceTaskSatisfies(bad, bad.tasks[0], requirement), false); }
});
await check('倍数要求按记录的真实源尺寸核对实际输出，不读节点显示宽高', () => {
  const run = completed(3396), requirement = { label: '4倍', factor: 4, inputNodeIds: [source], sourceText: '原图放大4倍' };
  assert(mod.exports.agentEnhanceTaskSatisfies(run, run.tasks[0], requirement)); run.tasks[0].attempts[0].derived.assets[0].width = run.tasks[0].attempts[0].derived.assets[0].height = 3395; assert.equal(mod.exports.agentEnhanceTaskSatisfies(run, run.tasks[0], requirement), false);
});
await check('read_capability的enhanceLocal说明明确engine/target/factor、像素与真实任务示例', () => {
  const outcome = mod.exports.readAgentCapability({ kind: 'enhanceLocal' }, mod.exports.agentPlanJsonSchema(), [], mod.exports.AGENT_DERIVED_TASK_CONTEXT);
  assert.equal(outcome.kind, 'done'); const text = JSON.stringify(outcome.data); for (const word of ['engine', 'local', 'target', 'factor', '3840', '4096', '二选一', 'inputs']) assert(text.includes(word), word);
});
await check('交付和反馈沿用冻结图片顺序，前置prompt不能占第N张图片', () => {
  const run = completed(); Object.assign(run, { goal: '第二张图片只用本地放大到4K；第一张图片放大到8K', questions: [], contextSignatures: { prompt: 'p', first: 'a', second: 'b' }, planningReceipts: [{ status: 'accepted', request: { messages: [{ role: 'user', text: JSON.stringify({ sourceImageSizes: { first: { w: 800, h: 800 }, second: { w: 849, h: 849 } } }) }] } }] });
  const requirements = mod.exports.agentRunEnhanceRequirements(run); assert.deepEqual(requirements.find(r => r.label === '4K').inputNodeIds, ['second']);
  const row = mod.exports.agentEnhanceDeliverableRequirements(run, { kind: 'image', sourceText: '第二张图片只用本地放大到4K' }); assert.deepEqual(row[0].inputNodeIds, ['second']);
});
await check('原规划没有已有图片时不能把唯一prompt源误绑定给生成后放大的图片', () => {
  const run = completed(); Object.assign(run, { goal: '生成图片，再放大到4K', questions: [], contextSignatures: { prompt: 'p' }, planningReceipts: [{ status: 'accepted', request: { messages: [{ role: 'user', text: '{"sourceImageSizes":{}}' }] } }] });
  assert.equal(mod.exports.agentRunEnhanceRequirements(run)[0].inputNodeIds, undefined);
});
await check('无冻结图片目录的旧记录不能把第N张降为被错误引用的唯一源', () => {
  const run = completed(); Object.assign(run, { goal: '第二张图片放大到4K', questions: [], contextSignatures: { prompt: 'p', source: 'a', second: 'b' } });
  const requirement = mod.exports.agentRunEnhanceRequirements(run)[0]; assert.deepEqual(requirement.inputNodeIds, []); assert.equal(mod.exports.agentEnhanceTaskSatisfies(run, run.tasks[0], requirement), false);
});
const report = { passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, results, networkCalls: 0 };
if (process.env.MOMO_QA_EVIDENCE) { mkdirSync(process.env.MOMO_QA_EVIDENCE, { recursive: true }); writeFileSync(resolve(process.env.MOMO_QA_EVIDENCE, 'summary.json'), JSON.stringify(report, null, 2) + '\n'); }
for (const r of results.filter(r => !r.passed)) console.error(`FAIL ${r.name}\n${r.error}`);
console.log(`${report.failed ? 'FAIL' : 'PASS'} ${report.passed}/${results.length} planreq coverage`); if (report.failed) process.exitCode = 1;
