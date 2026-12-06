// 用户实测要求的纯模板回放；不发模型请求、不启动浏览器。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = process.cwd(), cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk3-w');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? resolve(cache, 'evidence/sticker-requirements'));
await mkdir(cache, { recursive: true }); await mkdir(out, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/stickerPresets';export * from './src/core/agentRuntime/derivedCapabilities/creativePreset';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const api = module.exports, cases = [], measurements = {};
async function test(name, action) { try { await action(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { cases.push({ name, passed: false, error: error.stack }); console.error('FAIL ' + name + ': ' + error.message); } }
const subject = '保留附图柯基的脸型、立耳、黄白毛色和额头白纹，搭配柯基长身短腿的完整犬体；去除蓝紫背带、人物及原背景。仅用自然犬类姿态，爪不能当手，不直立、不做人类手势。整图及切分后的每张均为1:1，各张独立配字。';
const expressions = ['开心：四爪着地，张嘴吐舌', '爱你哦：自然趴卧，亲昵歪头舔鼻', '哭泣：低头垂耳，眼含泪滴', '生气：四爪撑地，皱鼻低吼', '震惊：身体微后缩，竖耳瞪眼', '害羞：耳朵稍向后，低头侧目', '疑问：自然坐姿，歪头竖耳', '晚安：蜷身闭眼熟睡', '撒娇打滚：躺地翻滚，四爪自然蜷曲'];
const captions = ['汪汪！', '呜汪～', '呜呜……', '呜——汪！', '汪？！', '呜～', '呜？', '呼噜～', '嘤嘤～'];
const data = { presetId: 'ai-sticker9', subject, scene: '可爱卡通，九格角色特征一致', expressions, captions, captionStyle: 'cartoon' };

await test('真实柯基要求逐格保留，去除配饰与自然动物约束进入无字提示词', () => {
  api.validateAgentCreativePreset(data);
  const plan = api.buildAgentCreativePreset(data, 'gpt', { transparentSupported: true }), prompt = plan.imageData.prompt;
  assert(prompt.length <= 1200); assert(prompt.includes('去除蓝紫背带')); assert(prompt.includes('不拟人化')); assert(prompt.includes('爪不当手用'));
  assert(!/保留[^。；\n]*配饰/.test(prompt)); assert(!prompt.includes('头发、手脚'));
  assert(prompt.includes('不画格线、边框、分隔、文字'));
  expressions.forEach((expression, index) => assert(prompt.includes(`${index + 1}.${expression}`)));
  assert.deepEqual(plan.imageData.stickerExpressions, expressions); assert.deepEqual(plan.imageData.stickerCaptions, captions);
  assert.equal(plan.imageData.stickerCaptionStyle, 'cartoon'); assert.equal(plan.imageData.stickerSubject, subject);
  captions.forEach(caption => assert(!prompt.includes(caption)));
  measurements.real = { length: prompt.length, count: plan.expectedCount, prompt };
});
await test('主体和画风已有句末标点时不再补句号，保留内部标点', () => {
  for (const [ending, suffix] of [['。', '。'], ['！', '！'], ['？', '？'], ['.', '.'], ['!', '!'], ['?', '?'], ['…', '…'], ['', '。']]) {
    const identity = `保留柯基犬体；自然四足，爪不作手${ending}`, scene = `可爱卡通${ending}`;
    const prompt = api.buildAgentCreativePreset({ ...data, subject: identity, scene }).imageData.prompt;
    assert.equal(prompt.split('\n').find(line => line.startsWith('主体说明：')), `主体说明：保留柯基犬体；自然四足，爪不作手${suffix}`);
    assert.equal(prompt.split('\n').find(line => line.startsWith('画风：')), `画风：可爱卡通${suffix}`);
    assert(!prompt.includes('。。'));
  }
});
await test('400字重复主体确定性压缩到160字，不改变首条外观改动要求', () => {
  const source = '去除蓝紫背带；柯基长身短腿；' + '保持自然犬类姿态；'.repeat(50);
  assert(source.length >= 400);
  const normalized = api.normalizeStickerSubject(source);
  assert(normalized.length <= 160); assert(normalized.startsWith('去除蓝紫背带')); assert(normalized.includes('柯基长身短腿'));
  assert.equal(api.normalizeStickerSubject(source), normalized);
  const plan = api.buildAgentCreativePreset({ ...data, subject: source });
  assert(plan.imageData.prompt.length <= 1200); assert.equal(plan.imageData.stickerSubject, normalized);
  assert.equal(api.buildAgentCreativePreset({ ...data, subject: source }).imageData.prompt, plan.imageData.prompt);
  measurements.long = { before: source.length, after: normalized.length, prompt: plan.imageData.prompt.length };
});
await test('16格长动作与最大风格主体确定性收敛到1200字，metadata逐格不改', () => {
  const actions = Array.from({ length: 16 }, (_, i) => `${i + 1}开心：轻轻地缓缓地十分非常特别自然地张嘴吐舌摆尾`.padEnd(40, '呀'));
  const input = { ...data, presetId: 'ai-sticker16', scene: '可爱'.repeat(30), subject: '去除蓝紫背带；' + '毛'.repeat(151), expressions: actions, captions: Array.from({ length: 16 }, (_, i) => `汪${i}`) };
  const plan = api.buildAgentCreativePreset(input), prompt = plan.imageData.prompt;
  assert(prompt.length <= 1200); assert(prompt.includes('去除蓝紫背带'));
  assert.deepEqual(plan.imageData.stickerExpressions, actions); assert.deepEqual(plan.imageData.stickerCaptions, input.captions);
  for (let i = 0; i < 16; i++) assert(prompt.includes(`${i + 1}.${i + 1}开心：`));
  assert.equal(api.buildAgentCreativePreset(input).imageData.prompt, prompt);
  measurements.sixteen = { length: prompt.length, count: plan.expectedCount };
});
await test('完整原始主体先检查安全，不能把160字后的违规内容截掉放行', () => {
  for (const bad of ['data:image/png;base64,AA==', 'data:image/svg+xml,<svg/>', '\u0000', '\u007f', '总控读取节点', 'Agent', 'n_private', 'quality=high', '预算10元']) {
    assert.throws(() => api.normalizeStickerSubject('毛'.repeat(200) + bad), undefined, bad);
    assert.throws(() => api.buildAgentCreativePreset({ ...data, subject: '毛'.repeat(200) + bad }), undefined, bad);
  }
});
await test('风格与动作复用内部用语检查，60与40字边界仍封闭', () => {
  assert.equal(api.normalizeStickerStyle('风'.repeat(60)), '风'.repeat(60)); assert.throws(() => api.normalizeStickerStyle('风'.repeat(61)));
  for (const bad of ['data:image/png;base64,AA==', '总控', 'n_private', '画\u0000面', '质量quality=high']) {
    assert.throws(() => api.normalizeStickerStyle(bad));
    assert.throws(() => api.normalizeStickerExpressions(3, [bad]));
  }
  assert.throws(() => api.normalizeStickerExpressions(3, ['动'.repeat(41)]));
  assert.equal(api.normalizeStickerExpressions(3, ['动'.repeat(40)])[0].length, 40);
});
await test('原话动物与不拟人化识别可复用，普通人物保持脸型发型与服装一致', () => {
  for (const text of ['这只柯基', '宠物照片', '猫咪', '小狗', '不要拟人化', '不拟人化', 'dog portrait', 'corgi']) assert(api.isAnimalStickerSubject(text), text);
  assert.equal(api.isAnimalStickerSubject('保留人物脸型与短发，去除帽子'), false);
  const prompt = api.buildStickerPrompt(3, '可爱卡通', undefined, 'transparent', undefined, '保留人物脸型与短发，去除帽子');
  assert(!prompt.includes('自然四足')); assert(prompt.includes('脸型')); assert(prompt.includes('发型')); assert(prompt.includes('服装配色')); assert(prompt.includes('去除帽子'));
});
await writeFile(resolve(out, 'summary.json'), JSON.stringify({ cases, measurements }, null, 2));
const failed = cases.filter(row => !row.passed);
console.log(`${cases.length - failed.length}/${cases.length} passed`);
if (failed.length) process.exitCode = 1;
