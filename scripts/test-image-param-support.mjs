// 运行真实图片适配器；只录制请求，不发网络或读取用户数据。
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

const root = process.cwd(), core = path.join(root, 'src/core');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk3-n1');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await fs.mkdir(cache, { recursive: true });
if (process.env.MOMO_QA_PORT !== undefined) {
  const port = Number(process.env.MOMO_QA_PORT);
  assert(Number.isInteger(port) && port > 0 && port <= 65535, 'MOMO_QA_PORT 必须是合法端口');
}
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8/x8AAwMCAO+jhWQAAAAASUVORK5CYII=';
const image = 'data:image/png;base64,' + png;
const q = globalThis.__imageParamSupport = { calls: [], codex: [], custom: [] };
const ports = new Map([
  ['utils', `export const isTauri=false;export const errMsg=e=>String(e?.message??e);export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(',')[1],'base64')],{type:'image/png'});export const toDataUrl=async()=>{throw Error('禁止下载外部图片')};`],
  ['stores/localGgufStore', 'export const useLocalGguf={getState:()=>({getByName:()=>undefined})};'],
  ['stores/logStore', 'export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};'],
  ['stores/settingsStore', 'export const useSettings={getState:()=>({settings:{customProtocols:[]}})};'],
  ['imageInfo', 'export const imageDims=async()=>({w:1024,h:1024});'],
  ['imageUpload', 'export const prepareImageUpload=async(refImages,mask)=>({refImages,mask});'],
  ['services/http', `export const trimBase=s=>s.endsWith('/')?s.slice(0,-1):s;export const readErrorBody=r=>r.text();export const bodyTooLargeHint=()=> '参考图过大';export async function xfetch(url,init,opts){const guard=opts?.dispatchGuard;await guard?.beforeDispatch();guard?.assertDispatch();guard?.onDispatch();globalThis.__imageParamSupport.calls.push({url,init});const response=url.includes(':generateContent')?{candidates:[{content:{parts:[{inline_data:{mime_type:'image/png',data:${JSON.stringify(png)}}}]}}]}:{data:[{b64_json:${JSON.stringify(png)}}]};return new Response(JSON.stringify(response),{status:200});}`],
  ['services/customProto', `export const extractResultStrings=()=>[${JSON.stringify(image)}];export const resolveCustomProto=async()=>({name:'测试中转站',submit:{url:'https://fixture.invalid',body:'{}'}});export const runCustomFlow=async(proto,vars)=>{globalThis.__imageParamSupport.custom.push(vars);return {}};export const render=s=>s;`],
  ['codexBridge', `export const codexGenerate=async req=>{globalThis.__imageParamSupport.codex.push(req);return [${JSON.stringify(image)}]};`],
]);
const bundled = await build({ stdin: { contents: "export {generateImage} from './src/core/services/imageGen';export * from './src/core/modelMeta';export {filterGptImageOptions,gptImageOutputOptions} from './src/core/gptImageOptions';export {hiddenImageParameterNotice} from './src/modules/canvas/generationParameterNotice';", resolveDir: root }, bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' }, plugins: [{ name: '只录制请求', setup(b) {
  b.onResolve({ filter: /^\./ }, a => {
    const key = path.relative(core, path.resolve(a.resolveDir, a.path)).replaceAll('\\', '/').replace(/\.tsx?$/, '');
    return ports.has(key) ? { path: key, namespace: 'port' } : undefined;
  });
  b.onLoad({ filter: /.*/, namespace: 'port' }, a => ({ contents: ports.get(a.path), loader: 'js', resolveDir: core }));
} }] });
const module = { exports: {} };new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const card = (model = 'gpt-image-2.6-flare', protocol = 'openai', baseUrl = 'https://fixture.invalid/v1') => ({ id: 'fixture', name: model, model, protocol, baseUrl, apiKey: '' });
const request = extra => ({ prompt: '小狗在森林探险', negative: '文字、水印', seed: 42, size: '1024x1024', singleSubmit: true, ...extra });
const read = () => { const body = q.calls.at(-1).init.body;return body instanceof FormData ? Object.fromEntries(body) : JSON.parse(body); };
const checks = [];
async function test(name, run) {
  q.calls = [];q.codex = [];q.custom = [];
  try { await run();checks.push({ name, exitCode: 0 });console.log('PASS ' + name); }
  catch (error) { checks.push({ name, exitCode: 1, error: String(error.stack ?? error) });console.error('FAIL ' + name, error); }
}
await test('GPT Image 所有别名 JSON / FormData 不发负向字段或种子，中文意图并入末行', async () => {
  for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2', 'gpt-image-1', 'chatgpt-image-latest', 'gpt_image_2.6-relay']) {
    for (const refImages of [undefined, [image]]) {
      q.calls = [];const notices = [], req = request({ refImages, onResultNotice: n => notices.push(n) });
      await api.generateImage(card(model), req);const sent = read();
      assert.equal(Object.hasOwn(sent, 'negative_prompt'), false, model + ' 不应发送 negative_prompt');
      assert.equal(Object.hasOwn(sent, 'seed'), false, model + ' 不应发送 seed');
      assert.equal(sent.prompt, '小狗在森林探险\n画面中不要出现：文字、水印');
      assert.equal(q.calls.length, 1);
      assert(notices.some(n => n.includes('该模型不支持反向提示词，已并入提示词')));
      assert(notices.some(n => n.includes('不支持种子，未发送')));
      assert.equal(req.negative, '文字、水印', '节点保存值不可变');assert.equal(req.seed, 42);assert.equal(req.prompt, '小狗在森林探险');
    }
  }
});
await test('英文提示词用 Avoid 末行；空白 negative 不追加，seed=0 仍被正确移除', async () => {
  await api.generateImage(card(), request({ prompt: 'A puppy explores the woods', negative: 'text, watermark', seed: 0 }));
  assert.equal(read().prompt, 'A puppy explores the woods\nAvoid: text, watermark');assert.equal(read().seed, undefined);
  const notices = [];await api.generateImage(card(), request({ negative: '  ', seed: undefined, onResultNotice: n => notices.push(n) }));
  assert.equal(read().prompt, '小狗在森林探险');assert.equal(notices.length, 0);
});
await test('Seedream / FLUX / Qwen / 普通中转站维持两条路径原字段', async () => {
  for (const model of ['seedream-4', 'flux-dev', 'qwen-image', 'relay-image']) for (const refImages of [undefined, [image]]) {
    await api.generateImage(card(model), request({ refImages }));const sent = read();
    assert.equal(sent.negative_prompt, '文字、水印');assert.equal(String(sent.seed), '42');assert.equal(sent.prompt, '小狗在森林探险');
  }
  await api.generateImage(card('gpt-image-2.6-flare', 'custom:test'), request());
  assert.equal(q.custom.at(-1).negative, '文字、水印');assert.equal(q.custom.at(-1).seed, '42');
});
await test('Grsai GPT 先路由能力；Codex 不发送无效字段但保留负向意图', async () => {
  await api.generateImage(card(undefined, 'custom:grsai', 'https://grsaiapi.com'), request());
  assert.equal(read().negative_prompt, undefined);assert.equal(read().seed, undefined);assert.match(read().prompt, /画面中不要出现：文字、水印$/);
  const notices = [];await api.generateImage(card('default', 'codex'), request({ onResultNotice: n => notices.push(n) }));
  const sent = q.codex.at(-1);assert.equal(sent.negative, undefined);assert.equal(sent.seed, undefined);assert.match(sent.prompt, /画面中不要出现：文字、水印$/);
  assert(notices.some(n => n.includes('反向提示词，已并入提示词')));assert(notices.some(n => n.includes('不支持种子，未发送')));
});
await test('同一纯能力判断供界面与执行使用，不依赖 store', async () => {
  assert.equal(api.imageNegativeSupport(card()).supported, false);assert.equal(api.imageSeedSupport(card()).supported, false);
  assert.equal(api.imageNegativeSupport(card('flux-dev')).supported, true);assert.equal(api.imageSeedSupport(card('flux-dev')).supported, true);
  assert.equal(api.imageNegativeSupport(card('default', 'codex')).supported, false);assert.equal(api.imageSeedSupport(card('default', 'codex')).supported, false);
});
await test('代表模型的界面能力集合与实际序列化一致，原生 Gemini 不引入额外提示词', async () => {
  const cases = [
    ['gpt-image-2.6-flare', 'openai', false, false, true],
    ['gpt-image-2.5', 'openai', false, false, true],
    ['gemini-2.5-flash-image', 'gemini', false, false, false],
    ['nano-banana', 'openai', true, true, false],
    ['seedream-4', 'openai', true, true, false],
    ['flux-dev', 'openai', true, true, false],
    ['qwen-image', 'openai', true, true, false],
    ['kolors', 'openai', true, true, false],
    ['relay-image', 'openai', true, true, false],
    ['default', 'codex', false, false, true],
  ];
  for (const [model, protocol, seed, negative, negativeInPrompt] of cases) {
    const modelCard = card(model, protocol);
    const visible = api.imageGenerationSupport(modelCard);
    assert.equal(visible.seed, seed, model + ' 种子显示集合');
    assert.equal(visible.negative, negative, model + ' 反向提示词显示集合');
    assert.equal(visible.negativeInPrompt, negativeInPrompt, model + ' 反向意图去向');
    for (const refImages of [undefined, [image]]) {
      q.calls = [];q.codex = [];
      const req = request({ refImages }), snapshot = JSON.stringify(req);
      const result = await api.generateImage(modelCard, req);
      assert.equal(result.length, 1, model + ' 真实适配器应解析录制替身结果');
      const sent = protocol === 'codex' ? q.codex.at(-1) : read();
      if (protocol === 'gemini') {
        assert.equal(sent.contents[0].parts.at(-1).text, req.prompt, '原生 Gemini 保持原请求，不新增负向语句');
        assert.equal(sent.seed, undefined);assert.equal(sent.negative_prompt, undefined);
        assert.equal(sent.generationConfig?.seed, undefined);assert.equal(sent.generationConfig?.negativePrompt, undefined);
      } else {
        assert.equal(sent.seed !== undefined, visible.seed, model + ' 种子发送集合');
        assert.equal(sent[protocol === 'codex' ? 'negative' : 'negative_prompt'] !== undefined, visible.negative, model + ' 反向字段发送集合');
        assert.equal(sent.prompt.includes('画面中不要出现：文字、水印'), negativeInPrompt, model + ' 只按既有规则并入提示词');
      }
      assert.equal(JSON.stringify(req), snapshot, model + ' 发送不得修改保存值');
    }
  }
});
await test('不支持字段隐藏后保留，同一节点切回支持型号时恢复发送（包括种子 0）', async () => {
  const saved = request({ seed: 0 }), snapshot = JSON.stringify(saved);
  for (const modelCard of [card('flux-dev'), card(), card('gemini-2.5-flash-image', 'gemini'), card('default', 'codex'), card('flux-dev')]) {
    q.calls = [];q.codex = [];
    await api.generateImage(modelCard, saved);
    assert.equal(JSON.stringify(saved), snapshot, '切换型号不能清掉节点原值');
  }
  assert.equal(read().seed, 0);assert.equal(read().negative_prompt, saved.negative);
});
await test('已解析模板按占位符判断，无配置的自定义协议保持能力未知可见', async () => {
  const modelCard = card('nano-banana', 'custom:fixture');
  assert.equal(api.imageGenerationSupport(modelCard).seed, true);
  assert.equal(api.imageGenerationSupport(modelCard).negative, true);
  for (const [body, seed, negative] of [
    ['{"prompt":"{{prompt}}"}', false, false],
    ['{"seed":"{{seed}}"}', true, false],
    ['{"negative":"{{negative}}"}', false, true],
    ['{"seed":"{{seed}}","negative":"{{negative}}"}', true, true],
    ['{"seed":"{{ seed }}","negative":"{{ negative }}"}', false, false],
  ]) {
    const support = api.imageGenerationSupport(modelCard, [{ id: 'fixture', submit: { url: 'https://fixture.invalid', body } }]);
    assert.equal(support.seed, seed);assert.equal(support.negative, negative);
  }
  const urlSupport = api.imageGenerationSupport(modelCard, [{ id: 'fixture', submit: { url: 'https://fixture.invalid?seed={{seed}}&negative={{negative}}', body: '{}' } }]);
  assert.equal(urlSupport.seed, true);assert.equal(urlSupport.negative, true);
  const headerSupport = api.imageGenerationSupport(modelCard, [{ id: 'fixture', submit: { url: 'https://fixture.invalid', body: '{}', headers: { 'X-Seed': '{{seed}}', 'X-Negative': '{{negative}}' } } }]);
  assert.equal(headerSupport.seed, true);assert.equal(headerSupport.negative, true);
});
await test('隐藏底注只汇总有保存值的项：零种子有效、空白文字忽略、模型恢复后消失', async () => {
  assert.equal(api.imageQualityNotice(card('gpt-image-2.6-flare', 'custom:unknown'), []), undefined, '未知模板不能误判质量不支持');
  assert.equal(api.imageQualityNotice(card('default', 'codex'), []).includes('不接收质量'), true);
  const qualityProto = { id: 'quality', submit: { url: '/image', body: '{}', headers: { quality: '{{quality}}' } } };
  assert.equal(api.imageQualityNotice(card('gpt-image-2.6-flare', 'custom:quality'), [qualityProto]), undefined, '质量变量经请求头发送时也保留入口');
  for (const data of [{}, { negative: ' \n ' }, { outputFormat: 'png' }]) assert.equal(api.hiddenImageParameterNotice(data, card()), '');
  assert.equal(api.hiddenImageParameterNotice({ seed: 0 }), '', '无模型时不谎报不支持');
  const saved = Object.freeze({ seed: 0, negative: '文字、水印' }), snapshot = JSON.stringify(saved);
  const gpt = api.hiddenImageParameterNotice(saved, card());
  assert.match(gpt, /随机种子/);assert.match(gpt, /反向提示词（已并入提示词）/);assert.doesNotMatch(gpt, /GIF|SVG|复杂度|透明背景/);
  const gemini = api.hiddenImageParameterNotice(saved, card('gemini-2.5-flash-image', 'gemini'));
  assert.match(gemini, /反向提示词（已填内容不发送）/);assert.doesNotMatch(gemini, /已并入提示词/);
  assert.equal(api.hiddenImageParameterNotice(saved, card('flux-dev')), '', '切回支持模型后底注应消失');
  assert.equal(JSON.stringify(saved), snapshot, '汇总不得清空已保存值');
  const extras = Object.freeze({ background: 'transparent', outputFormat: 'gif', gifFrameCount: 8, svgModel: 'gpt-6.1-sol', complexity: 'high' });
  const extrasSnapshot = JSON.stringify(extras), notice = api.hiddenImageParameterNotice(extras, card('flux-dev'));
  for (const label of ['GIF 设置', 'SVG 设置', '复杂度', '透明背景（需改用支持的模型）']) assert.ok(notice.includes(label), label);
  assert.equal(JSON.stringify(extras), extrasSnapshot);
  const unknown = api.hiddenImageParameterNotice(saved, card('nano-banana', 'custom:unknown'));
  assert.equal(unknown, '', '未解析模板保持未知参数入口');
});
await test('2.6 输出/复杂度与请求共用能力，换型号只过滤发送副本，再切回保留原值', async () => {
  const saved = { outputFormat: 'gif', gifFrameCount: 8, gifFrameMs: 200, complexity: 'high' }, snapshot = JSON.stringify(saved);
  for (const modelCard of [card(), card('gpt-image-2.5'), card('nano-banana'), card('gemini-2.5-flash-image', 'gemini'), card('default', 'codex'), card()]) {
    const features = api.gptImage26Features(modelCard), filtered = api.filterGptImageOptions(modelCard, saved);
    const sent = api.gptImageOutputOptions(modelCard, filtered.request);
    assert.equal(Object.hasOwn(sent, 'output_format'), features.gif);
    assert.equal(Object.hasOwn(sent, 'complexity'), features.complexity);
    assert.equal(JSON.stringify(saved), snapshot, '输出设置必须保留');
    if (features.gif) assert.deepEqual(sent, { output_format: 'gif', frame_count: 8, frame_duration_ms: 200, complexity: 'high' });
    else assert.deepEqual(sent, {});
  }
});
if (process.env.MOMO_QA_EVIDENCE) {
  await fs.mkdir(process.env.MOMO_QA_EVIDENCE, { recursive: true });
  await fs.writeFile(path.join(process.env.MOMO_QA_EVIDENCE, 'image-param-support.json'), JSON.stringify({ checks }, null, 2));
}
delete globalThis.__imageParamSupport;
if (checks.some(c => c.exitCode)) process.exitCode = 1;
