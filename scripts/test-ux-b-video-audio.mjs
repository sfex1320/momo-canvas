// 参数能力与原请求体对照；只执行纯构造器，不连接网络或模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire, register } from 'node:module';
import { pathToFileURL } from 'node:url';
const root = process.cwd();
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-b/video-audio-tests');
await fs.mkdir(out, { recursive: true });
const require = createRequire(path.join(root, 'package.json'));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const bundle = await build({ entryPoints: ['src/core/modelMeta.ts'], bundle: true, write: false, platform: 'node', format: 'esm', logLevel: 'silent' });
const compiled = path.join(out, 'model-meta.mjs');
await fs.writeFile(compiled, bundle.outputFiles[0].contents);
const { videoGenerationSupport, audioVoiceSupport } = await import(pathToFileURL(compiled));
assert.equal(typeof videoGenerationSupport, 'function', '缺少共享视频参数判断');
assert.equal(typeof audioVoiceSupport, 'function', '缺少共享音色参数判断');
register(pathToFileURL(path.join(root, 'scripts/ts-resolve-hook.mjs')));
const { buildArkSeedanceBody, buildDashscopeWanBody, buildGoogleVideoBody } = await import('../src/core/services/videoAdapters.ts');
const { buildOpenAiVideoBody, buildZhipuVideoBody, buildSiliconflowVideoBody, buildCustomVideoVars } = await import('../src/core/services/videoGen.ts');
const { render } = await import('../src/core/services/customProto.ts');
const tests = [];
const check = async (name, run) => {
  try { await run(); tests.push({ name, passed: true }); console.log('通过 ' + name); }
  catch (error) { tests.push({ name, passed: false, error: error.stack }); console.error('失败 ' + name + ': ' + error.message); }
};
const card = (protocol, model = 'fixture-model') => ({ id: 'fixture', name: '离线参数检查', role: 'video', baseUrl: 'https://fixture.invalid', apiKey: '', protocol, model });
const req = { prompt: '离线参数检查', duration: '7', resolution: '720p', aspect: '9:16', audio: false, image: 'data:image/png;base64,first_marker', lastFrame: 'data:image/png;base64,tail_marker', refImages: ['ref_first_marker', 'ref_second_marker'] };
const builders = {
  ark: c => buildArkSeedanceBody(c, req).body,
  dashscope: c => { const r = buildDashscopeWanBody(c, req); return { ...r.params, ...r.input }; },
  google: c => { const r = buildGoogleVideoBody(c, req); return { ...r.parameters, ...r.instance }; },
  zhipu: c => buildZhipuVideoBody(c, req).body,
  siliconflow: c => buildSiliconflowVideoBody(req, c.model).body,
  openai: c => buildOpenAiVideoBody(req, c.model, 'generic').body,
};
for (const [protocol, construct] of Object.entries(builders)) await check(protocol + ' 显隐范围与原适配器发送字段一致', () => {
  const c = card(protocol), before = structuredClone(req), support = videoGenerationSupport(c), body = construct(c), json = JSON.stringify(body);
  const sent = {
    duration: ['duration', 'seconds', 'durationSeconds'].some(k => Object.hasOwn(body, k)),
    resolution: ['resolution', 'size', 'image_size'].some(k => Object.hasOwn(body, k)),
    aspect: ['aspectRatio', 'ratio', 'size', 'image_size'].some(k => Object.hasOwn(body, k)),
    audio: ['audio', 'with_audio', 'generate_audio'].some(k => Object.hasOwn(body, k)),
    lastFrame: json.includes('tail_marker'),
    referenceImages: json.includes('ref_second_marker'),
  };
  assert.deepEqual(support, sent);
  assert.deepEqual(req, before, '能力检查和请求构造不得修改节点参数');
});
await check('未知自定义协议保持所有参数可见', () => {
  assert(Object.values(videoGenerationSupport(card('custom:unknown'))).every(Boolean));
  assert.equal(audioVoiceSupport(card('custom:unknown')), true);
});
await check('已解析自定义协议按真实模板变量显示，切换模型保留所有原值', () => {
  const d = { duration: '7', resolution: '720p', aspect: '9:16', audio: false, useTail: true, refMode: 'reference', voice: '原有音色' }, saved = structuredClone(d);
  const proto = { id: 'fixture', name: '离线模板', submit: { url: '/generate', body: '{"prompt":"{{prompt}}","size":"{{size}}"}' } };
  const c = card('custom:fixture'), support = videoGenerationSupport(c, [proto]);
  assert.deepEqual(support, { duration: false, resolution: true, aspect: true, audio: false, lastFrame: false, referenceImages: false });
  assert.equal(audioVoiceSupport(c, [proto]), false);
  const body = JSON.parse(render(proto.submit.body, buildCustomVideoVars(c, req)));
  assert.equal(body.size, '720x1280');
  assert.equal(Object.hasOwn(body, 'duration'), false);
  const voiceProto = { ...proto, submit: { url: '/speech', body: '{"voice":"{{voice}}"}' } };
  assert.equal(audioVoiceSupport(c, [voiceProto]), true);
  assert.equal(JSON.parse(render(voiceProto.submit.body, { voice: d.voice })).voice, d.voice);
  assert.equal(videoGenerationSupport(card('openai')).duration, true);
  assert.equal(buildOpenAiVideoBody({ ...req, duration: d.duration }, 'fixture', 'generic').body.seconds, d.duration);
  assert.deepEqual(d, saved);
});
await check('自定义模板的 URL、轮询及 size 别名沿用现有变量扫描规则', () => {
  const proto = { id: 'fixture', submit: { url: '/generate?duration={{duration}}', body: '{"aspect":"{{aspect}}","audio":{{audio}},"image2":"{{image2}}","images":{{images}}}' }, poll: { url: '/poll?resolution={{resolution}}&voice={{voice}}' } };
  assert(Object.values(videoGenerationSupport(card('custom:fixture'), [proto])).every(Boolean));
  assert.equal(audioVoiceSupport(card('custom:fixture'), [proto]), true);
});
await check('APIMart 动态请求字段不被原始模板固定值误隐藏', async () => {
  const { PROTO_PRESETS } = await import('../src/core/protoPresets.ts');
  const { presetVideoParameters } = await import('../src/core/services/videoProtocolParameters.ts');
  const proto = { id: 'preset-apimart-video', ...structuredClone(PROTO_PRESETS.find(p => p.key === 'apimart-video').proto) };
  const c = card('custom:preset-apimart-video', 'seedance-2.0');
  assert.deepEqual(videoGenerationSupport(c, [proto]), { duration: true, resolution: true, aspect: true, audio: true, lastFrame: true, referenceImages: false });
  const plain = presetVideoParameters(proto, buildCustomVideoVars(c, { prompt: req.prompt, duration: '7' }));
  assert.equal(JSON.parse(render(plain.proto.submit.body, plain.vars)).duration, 7);
  const paired = presetVideoParameters(proto, buildCustomVideoVars(c, { prompt: req.prompt, duration: '7', resolution: '720p', audio: false, image: req.image, lastFrame: req.lastFrame }));
  const sent = JSON.parse(render(paired.proto.submit.body, paired.vars));
  assert.equal(sent.duration, 7);
  assert.equal(sent.resolution, '720p');
  assert.equal(sent.generate_audio, false);
  assert.equal(sent.image_with_roles[1].url, req.lastFrame);
  assert.equal(proto.submit.body.includes('"duration":5'), true, '原模板不写回');
});
await check('海螺旧家族无比例选择器但已存画幅仍发送，不误报为不支持', async () => {
  const { videoFamily, videoMeta } = await import('../src/core/videoMeta.ts');
  const ts = require('typescript');
  const text = await fs.readFile('src/modules/canvas/GenConfigPanel.tsx', 'utf8');
  const ast = ts.createSourceFile('GenConfigPanel.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'hiddenVideo') expression = node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert(expression, '须检验实际面板底注公式');
  const summarize = new Function('videoSupport', 'd', 'showAudio', 'showTail', 'showReferences', 'meta', 'return (' + expression + ')');
  const c = card('openai', 'hailuo-02'), meta = videoMeta(videoFamily(c)), d = { aspect: '9:16' }, saved = structuredClone(d);
  assert.deepEqual(meta.aspects, []);
  const support = videoGenerationSupport(c);
  assert.equal(support.aspect, true);
  assert.deepEqual(summarize(support, d, false, true, false, meta), []);
  assert.equal(buildOpenAiVideoBody({ prompt: req.prompt, resolution: '720p', aspect: d.aspect }, c.model, 'hailuo').body.size, '720x1280');
  assert.deepEqual(d, saved);
});
for (const protocol of ['openai', 'google', 'generic']) await check(protocol + ' 音频沿原 speech 适配器显示音色', () => assert.equal(audioVoiceSupport(card(protocol)), true));
const result = { scope: '共享纯能力函数与原视频请求构造器，无真实网络/生成', tests, passed: tests.filter(t => t.passed).length, failed: tests.filter(t => !t.passed).length };
await fs.writeFile(path.join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ passed: result.passed, failed: result.failed }));
if (result.failed) process.exitCode = 1;
