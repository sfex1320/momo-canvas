/** 型号解析的回归：精确匹配、角色隔离与明确拒绝，禁止静默换卡。 */
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import ts from 'typescript';

const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk3-q/model-tests');
await mkdir(evidence, { recursive: true });
const code = ts.transpileModule(await readFile('src/core/modelKeys.ts', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const api = {};
new Function('exports', code)(api);
const provider = (id, name, image, video = []) => ({ id, name, baseUrl: '', apiKey: '', models: { image: { protocol: 'openai', models: image }, video: { protocol: 'openai', models: video } } });
const openai = provider('EF1pBdXH', 'OpenAI', ['gpt-image-2.6-flare', 'gpt-image-1'], ['video-pro']);
const codex = provider('codex-membership', 'Codex 会员', ['codex-image']);
const providers = [codex, openai];
const cases = [];
function check(name, run) {
  try { run(); cases.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
const parse = (role, input, list = providers, options) => api.resolveAssistantModelKey(role, input, list, options);
check('存在的完整键原样保留', () => assert.equal(parse('image', 'EF1pBdXH::gpt-image-2.6-flare'), 'EF1pBdXH::gpt-image-2.6-flare'));
check('唯一裸名忽略首尾空格和大小写并返回配置中的完整键', () => assert.equal(parse('image', ' GPT-IMAGE-2.6-FLARE '), 'EF1pBdXH::gpt-image-2.6-flare'));
check('角色隔离：其他角色同名不产生歧义', () => {
  const videoOnly = provider('video-only', '视频服务', [], ['gpt-image-2.6-flare']);
  assert.equal(parse('image', 'gpt-image-2.6-flare', [...providers, videoOnly]), 'EF1pBdXH::gpt-image-2.6-flare');
  assert.equal(parse('video', ' VIDEO-PRO '), 'EF1pBdXH::video-pro');
});
check('多服务商同名且默认模型不在候选时，列出服务商并给可直接回复的示例', () => {
  const other = provider('relay', '中转服务', ['GPT-IMAGE-2.6-FLARE']);
  assert.throws(() => parse('image', 'gpt-image-2.6-flare', [...providers, other], { defaultKey: 'codex-membership::codex-image' }), error => error.message === '本机有多家提供 gpt-image-2.6-flare：OpenAI、中转服务。请说明用哪一家，例如「用 OpenAI 的」。');
  assert.equal(parse('image', 'relay::GPT-IMAGE-2.6-FLARE', [...providers, other]), 'relay::GPT-IMAGE-2.6-FLARE');
});
check('默认模型仅在裸型号同名候选中参与选择，并报告使用默认', () => {
  const list = [...providers, provider('relay', '中转服务', ['gpt-image-2.6-flare'], ['video-pro'])], selected = [];
  const options = { defaultKey: 'EF1pBdXH::gpt-image-2.6-flare', onDefault: () => selected.push('image') };
  assert.equal(parse('image', 'gpt-image-2.6-flare', list, options), options.defaultKey);
  assert.deepEqual(selected, ['image']);
  assert.equal(parse('video', 'video-pro', list, { defaultKey: 'relay::video-pro' }), 'relay::video-pro');
  assert.throws(() => parse('image', 'missing-image', list, options), /没有找到/);
  assert.throws(() => parse('image', 'unknown::gpt-image-2.6-flare', list, options), /没有找到/);
});
check('服务商名称支持双冒号、间隔点、空格和「的」，只按精确名称匹配', () => {
  const list = [...providers, provider('relay', '中转服务', ['gpt-image-2.6-flare'])];
  for (const input of ['OPENAI::gpt-image-2.6-flare', 'OpenAI · gpt-image-2.6-flare', 'OpenAI gpt-image-2.6-flare', 'OpenAI 的 gpt-image-2.6-flare', ' Open AI :: GPT-IMAGE-2.6-FLARE ']) {
    assert.equal(parse('image', input, list, { defaultKey: 'relay::gpt-image-2.6-flare' }), 'EF1pBdXH::gpt-image-2.6-flare', input);
  }
  for (const input of ['Open::gpt-image-2.6-flare', 'OpenAIcloud gpt-image-2.6-flare', 'OpenAIgpt-image-2.6-flare', 'OpenAI 的 missing-image']) assert.throws(() => parse('image', input, list), /没有找到/, input);
});
check('不存在的裸名和完整键都拒绝，服务商ID不能冒充型号', () => {
  for (const input of ['missing-image', 'EF1pBdXH::missing', 'missing::gpt-image-2.6-flare', 'EF1pBdXH']) assert.throws(() => parse('image', input), error => error.message.includes(`没有找到名为 ${input} 的绘画模型`));
  assert.throws(() => parse('video', 'gpt-image-1'), /没有找到名为 gpt-image-1 的视频模型/);
});
check('同卡重复登记相同型号不会误判跨服务商重名', () => {
  assert.equal(parse('image', 'gpt-image-1', [provider('one', '唯一服务', ['gpt-image-1', 'gpt-image-1'])]), 'one::gpt-image-1');
});
// 单独提取生产选卡入口，只替换设置读取与取卡边界；纯解析器保持真实实现。
const source = await readFile('src/core/assistantPreset.ts', 'utf8');
const ast = ts.createSourceFile('assistantPreset.ts', source, ts.ScriptTarget.Latest, true);
const selected = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'selectedModel');
assert.ok(selected);
const selectedCode = ts.transpileModule(selected.getText(ast) + '\nreturn selectedModel;', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
check('显式型号取卡后必须逐字核对完整键', () => {
  const card = { id: 'codex-membership', model: 'codex-image', role: 'image', name: 'Codex 会员', protocol: 'codex', baseUrl: '', apiKey: '' };
  const select = new Function('useAgent', 'providersOfRole', 'resolveAssistantModelKey', 'resolveModelCard', 'CapabilityPreconditionError', selectedCode)(
    { getState: () => ({ imageModelId: undefined }) }, () => providers, api.resolveAssistantModelKey, () => card, Error);
  assert.throws(() => select({ preset: 'ai-sticker9', modelId: 'EF1pBdXH::gpt-image-2.6-flare' }), /没有改用其他模型|不一致|不可用/);
});
await writeFile(join(evidence, 'summary.json'), JSON.stringify({ passed: cases.filter(row => row.passed).length, failed: cases.filter(row => !row.passed).length, cases }, null, 2) + '\n');
if (cases.some(row => !row.passed)) process.exitCode = 1;
