// 真实能力投影与制图函数，外部执行边界全部替换；不向模型提交。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), ts = require('typescript'), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/agentRuntime/capabilityDemand';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const results = [], check = async (name, fn) => { try { await fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: String(error.stack) }); } };
const description = { fields: ['presetId', 'prompt', 'stickerCaptions'], purpose: '生成整套贴纸', presetIds: ['ai-sticker9'], usage: { presetId: 'ai-sticker9', prompt: '完整主体和九种动作，文字由本地配上' } };
for (const text of ['做一套狗狗表情包', '一套表情', '表情包9宫格', '生成贴纸', 'Make puppy stickers', 'creative preset']) await check(`展开模板完整用法：${text}`, () => {
  assert(module.exports.selectAgentCapabilityKinds({ originalGoal: text }).includes('creativePreset'));
  const view = module.exports.projectAgentCapabilityContext({ originalGoal: text, derivedTaskKinds: { creativePreset: description } });
  assert.deepEqual(view.derivedTaskKinds.creativePreset, description); assert(view._momoCapabilityView.fullKinds.includes('creativePreset'));
});
for (const text of ['不要表情包，只画风景', '不用贴纸', '不要做一套表情']) await check(`否定模板仍不展开：${text}`, () => assert(!module.exports.selectAgentCapabilityKinds({ originalGoal: text }).includes('creativePreset')));
await check('普通单张图片不无故展开模板', () => assert(!module.exports.selectAgentCapabilityKinds({ originalGoal: '画一张油画风景' }).includes('creativePreset')));

const source = ts.createSourceFile('imageStudio.ts', readFileSync('src/core/studio/imageStudio.ts', 'utf8'), ts.ScriptTarget.Latest, true);
function actual(name, dependencies) {
  const node = source.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === name); assert(node, `真实函数缺失：${name}`);
  const code = ts.transpileModule(node.getText(source).replace(/^export\s+/, ''), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), `${code}\nreturn ${name};`)(...Object.values(dependencies));
}
await check('制图请求不含Skill原文，历史保留独立冻结快照', async () => {
  let serial = 0, request, saved, network = 0;
  const skill = { version: '2.0', instructionFingerprint: 'sha-skill' }, binding = { skillId: 'skill-1', values: { style: '柔和' } };
  const stack = [{ binding, skillName: '画面规范', purpose: 'compile-image-prompt', system: 'Agent内部规范：先规划，再核验预算，quality=high' }];
  const project = { boardId: 'board-1', recipes: [], imageStudio: { history: [] } };
  const base = { useDirector: { getState: () => ({ getById: () => project, updateProject: (_id, patch) => { saved = patch; } }) }, brandPrompt: (_board, prompt) => `柔光，${prompt}`, routeSkillBindings: () => stack, useSkills: { getState: () => ({ getById: () => skill }) } };
  const prompt = actual('imageStudioPrompt', base), snapshots = actual('imageStudioSkillSnapshots', base);
  assert.equal(prompt('project-1', { prompt: '窗边的小狗', engine: 'provider' }), '柔光，窗边的小狗');
  const job = { id: 'job-1', stage() {}, done() {}, fail() {}, cancel() {} };
  const run = actual('runImageStudio', {
    ...base, runningProjects: new Set(), imageStudioPrompt: prompt, imageStudioSkillSnapshots: snapshots,
    resolveModelCard: () => ({ name: '图片', model: 'image-model' }), budgetGate: () => ({}), estimateCost: () => 0,
    jobCenter: { begin: () => job }, useJobCenter: { getState: () => ({ patch() {} }) }, useUsage: { getState: () => ({ record() {} }) },
    generateImage: async (_card, params) => { request = params; binding.values.style = '之后修改'; return ['data:image/png;base64,bG9jYWw=']; },
    useAssets: { getState: () => ({ collect: async () => ({ id: 'asset-1' }), items: [] }) }, mirrorProjectAsset: async () => {}, uid: () => `id-${++serial}`,
    errMsg: error => String(error), isAbortError: () => false, useUi: { getState: () => ({ pushError() {} }) }, aspectToSize: () => '1024x1024',
    fetch: async () => { network++; throw Error('禁止网络'); },
  });
  const result = await run('project-1', { prompt: '窗边的小狗', mode: 't2i', inputAssetIds: [], engine: 'provider', providerModelKey: 'provider::image-model', confirmed: true });
  assert.equal(request.prompt, '柔光，窗边的小狗'); assert(!request.prompt.includes(stack[0].system));
  const expected = [{ skillId: 'skill-1', name: '画面规范', version: '2.0', instructionFingerprint: 'sha-skill', values: { style: '柔和' } }];
  assert.deepEqual(result.record.skillSnapshots, expected); assert.deepEqual(saved.imageStudio.history[0].skillSnapshots, expected); assert.equal(network, 0);
});
const report = { passed: results.filter(result => result.passed).length, failed: results.filter(result => !result.passed).length, results, externalCalls: 0 };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-a2/evidence/capability-prompt-demand'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'capability-prompt-demand.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report)); if (report.failed) process.exitCode = 1;
