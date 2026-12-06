// GPT Image 2.6 核心合同：真实协议适配器 + 录制桩，不启动服务、不发网络请求。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = process.cwd(), core = path.join(root, 'src/core');
const taskTemp = path.resolve(process.env.MOMO_QA_CACHE ?? path.join(root, 'work/build-cache/g26-core'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = taskTemp;
await fs.mkdir(taskTemp, { recursive: true });
if (process.env.MOMO_QA_PORT !== undefined) {
  const port = Number(process.env.MOMO_QA_PORT);
  assert(Number.isInteger(port) && port > 0 && port <= 65535, 'MOMO_QA_PORT 必须是合法端口');
}
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? path.join(taskTemp, 'request-tests'));
assert(evidence.toLowerCase().startsWith(root.toLowerCase() + path.sep), '测试证据必须保存在当前工作区');
await fs.mkdir(evidence, { recursive: true });
const req = createRequire(path.join(root, 'package.json'));
const { build } = createRequire(req.resolve('vite'))('esbuild');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8/x8AAwMCAO+jhWQAAAAASUVORK5CYII=';
const fixture = {
  png,
  gif: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  jpeg: '/9j/4AAQSkZJRgABAQEASABIAAD/2Q==',
  webp: 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  svg: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="19" height="23"><rect width="19" height="23" fill="red"/></svg>').toString('base64'),
};
const image = `data:image/png;base64,${png}`;
const q = globalThis.__gpt26 = { calls: [], queue: [], customCalls: [], codexCalls: [], uploads: 0 };
const ports = new Map([
  ['utils', `export const isTauri=false;export const errMsg=e=>String(e?.message??e);export const dataUrlToBlob=s=>{const m=s.match(/^data:([^;,]+)/);return new Blob([Buffer.from(s.split(',')[1],'base64')],{type:m?.[1]??'image/png'})};export const toDataUrl=async(s,fetcher)=>{await fetcher(s);return globalThis.__gpt26.downloadResult??${JSON.stringify(image)}};`],
  ['stores/localGgufStore', 'export const useLocalGguf={getState:()=>({getByName:()=>undefined})};'],
  ['stores/logStore', 'export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};'],
  ['stores/settingsStore', 'export const useSettings={getState:()=>({settings:{customProtocols:[]}})};'],
  ['imageInfo', 'export const imageDims=async()=>({w:1024,h:1024});'],
  ['imageUpload', 'export const prepareImageUpload=async(refImages,mask,cfg,signal,onProgress)=>{const q=globalThis.__gpt26;q.uploads++;q.uploadPairs.push({refImages,mask});for(const stage of q.uploadStages)onProgress?.(stage);return q.uploadResult??{refImages,mask}};'],
  ['services/http', `export const trimBase=s=>s.replace(/\\/$/,'');export const readErrorBody=r=>r.text();export const bodyTooLargeHint=()=> '上传图片过大';export async function xfetch(url,init,options){const guard=options?.dispatchGuard;await guard?.beforeDispatch();guard?.assertDispatch();guard?.onDispatch();const q=globalThis.__gpt26;q.calls.push({url,init,options});const next=q.queue.shift()??{data:[{b64_json:${JSON.stringify(png)}}]};return new Response(JSON.stringify(next.body??next),{status:next.status??200,headers:{'content-type':'application/json'}});}`],
  ['services/customProto', `export const extractResultStrings=()=>[globalThis.__gpt26.customResult??${JSON.stringify(image)}];export const resolveCustomProto=async()=>({name:'隔离模板',submit:{url:'https://fixture.invalid',body:'{"image":"{{image}}","prompt":"{{prompt}}"}'}});export const runCustomFlow=async(proto,vars)=>{globalThis.__gpt26.customCalls.push({proto,vars});return {}};export const render=s=>s;`],
  ['codexBridge', `export const codexGenerate=async r=>{globalThis.__gpt26.codexCalls.push(r);return [${JSON.stringify(image)}]};`],
]);
async function compile(contents, resolveDir) {
  const bundled = await build({ stdin: { contents, resolveDir, loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'cjs', define: { 'import.meta.env.DEV': 'false' }, logLevel: 'silent', plugins: [{ name: '仅录制请求', setup(b) {
    b.onResolve({ filter: /^\./ }, a => {
      const key = path.relative(core, path.resolve(a.resolveDir, a.path)).replaceAll('\\', '/').replace(/\.tsx?$/, '');
      return ports.has(key) ? { path: key, namespace: 'port' } : undefined;
    });
    b.onLoad({ filter: /.*/, namespace: 'port' }, a => ({ contents: ports.get(a.path), loader: 'js', resolveDir: core }));
  } }] });
  const m = { exports: {} };new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(m, m.exports, req);return m.exports;
}
const api = await compile("export { generateImage } from './src/core/services/imageGen';export * from './src/core/modelMeta';", root);
const baselineSource = execFileSync('git', ['show', '591dd019:src/core/services/imageGen.ts'], { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 });
const baseline = await compile(baselineSource, path.join(core, 'services'));
const card = (model = 'gpt-image-2.6-flare', protocol = 'openai') => ({ id: 'fixture', model, protocol, name: model, baseUrl: 'https://fixture.invalid/v1', apiKey: '' });
const request = extra => ({ prompt: '隔离录制测试', size: '1024x1024', ...extra });
const jsonBody = () => JSON.parse(q.calls.at(-1).init.body);
const results = [], recordings = [];
function reset() { Object.assign(q, { calls: [], queue: [], customCalls: [], codexCalls: [], uploads: 0, uploadPairs: [], uploadResult: undefined, uploadStages: [], customResult: undefined, downloadResult: undefined }); }
async function test(name, run) {
  reset();try { await run();results.push({ name, exitCode: 0 });console.log('PASS ' + name); }
  catch (e) { results.push({ name, exitCode: 1, error: String(e?.stack ?? e) });console.error('FAIL ' + name, e); }
}
async function recordedBody(call) {
  if (!(call.init.body instanceof FormData)) return call.init.body;
  const values = [];
  for (const [key, value] of call.init.body) values.push([key, typeof value === 'string' ? value : { name: value.name, type: value.type, bytes: Buffer.from(await value.arrayBuffer()).toString('hex') }]);
  return values;
}
async function rejectWithoutSend(c, extra, pattern) {
  reset();await assert.rejects(api.generateImage(c, request(extra)), e => { assert.match(e.message, /[\u3400-\u9fff]/);assert.match(e.message, pattern);return true; });
  assert.equal(q.calls.length, 0, '非法设置不得发送 HTTP');assert.equal(q.customCalls.length, 0);assert.equal(q.codexCalls.length, 0);assert.equal(q.uploads, 0, '非法设置应在上传准备前拒绝');
}

await test('型号前缀识别、能力只在 OpenAI 开启，其他系列保持原语义', async () => {
  for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-relay-special', 'gpt_image_2.6-sunburst']) {
    assert.equal(api.isGptImage26(model), true, model);assert.deepEqual(api.gptImage26Features(card(model)), { gif: true, svg: true, complexity: true });
  }
  for (const model of ['gpt-image-2.5', 'gpt-image-2', 'gpt-image-2.60-flare', 'gemini-image', 'seedream-4']) assert.equal(api.isGptImage26(model), false, model);
  for (const protocol of ['codex', 'gemini', 'custom:fixture']) { const f = api.gptImage26Features(card(undefined, protocol));assert.equal(f.gif, false);assert.equal(f.svg, false);assert.equal(f.complexity, false); }
  for (const model of ['gpt-image-2.5-flare', 'gpt-image-2.6-sunburst']) assert.equal(api.gptMarkupSupport(card(model)).supported, true);
});
await test('2.6 GIF generations 正确发送字段并将时长按 10ms 取整', async () => {
  await api.generateImage(card(), request({ outputFormat: 'gif', gifFrameCount: 6, gifFrameMs: 137, complexity: 'medium' }));
  assert.equal(q.calls.length, 1);assert.match(q.calls[0].url, /\/images\/generations$/);
  assert.equal(q.calls[0].init.body, '{"model":"gpt-image-2.6-flare","prompt":"隔离录制测试","n":1,"size":"auto","output_format":"gif","frame_count":6,"frame_duration_ms":140,"complexity":"medium"}');
  assert.equal(jsonBody().response_format, undefined);
});
await test('GIF 单帧默认和显式自动发送 auto，沿用时才发送节点尺寸（两种端点）', async () => {
  for (const refImages of [undefined, [image]]) for (const gifSize of [undefined, 'auto', 'inherit']) {
    reset();const specs = [];
    await api.generateImage(card(), request({ outputFormat: 'gif', gifSize, refImages, size: '512x512', onRequestSpec: s => specs.push(s) }));
    assert.equal(q.calls.length, 1);
    const sent = q.calls[0].init.body, expected = gifSize === 'inherit' ? '512x512' : 'auto';
    assert.equal(sent instanceof FormData ? sent.get('size') : JSON.parse(sent).size, expected);
    assert.equal(specs.at(-1).requestedSize, expected, '尺寸诊断必须使用实际发送的单帧尺寸');
  }
});
await test('GIF 自动单帧不受静态图的旧尺寸约束', async () => {
  await api.generateImage(card(), request({ outputFormat: 'gif', size: '16x9000' }));assert.equal(jsonBody().size, 'auto');
});
await test('SVG 作者模型与全部推理强度只在 SVG generations 发送，缺省不注入', async () => {
  for (const svgReasoning of [undefined, 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
    reset();await api.generateImage(card(), request({ outputFormat: 'svg', svgModel: ' custom-author ', svgReasoning }));
    assert.deepEqual(jsonBody().svg, { model: 'custom-author', ...(svgReasoning ? { reasoning: { effort: svgReasoning } } : {}) });
  }
  for (const svgModel of [undefined, '', '   ']) {
    reset();await api.generateImage(card(), request({ outputFormat: 'svg', svgModel, svgReasoning: 'high' }));assert.equal(jsonBody().svg, undefined);
  }
  for (const outputFormat of ['png', 'gif']) {
    reset();await api.generateImage(card(), request({ outputFormat, svgModel: 'gpt-6.1-terra', svgReasoning: 'high' }));assert.equal(jsonBody().svg, undefined);
  }
});
await test('SVG 参考图在上传和 HTTP 之前拒绝', async () => {
  await rejectWithoutSend(card(), { outputFormat: 'svg', refImages: [image], svgModel: 'gpt-6.1-terra', upload: {} }, /SVG 只能文字生成，不能带参考图：请断开上游图片，或改用静态图片\/GIF/);
});
await test('GIF/SVG 两条真实 400 翻译为可操作中文，保留原 code 且只有一笔提交', async () => {
  q.queue = [{ status: 400, body: { error: { message: "No supported sheet fits 4 GIF frames at size '1024x1024'. Invalid size '4096x2048'. The longest edge must be less than or equal to 3840. Invalid size '2048x4096'.", param: 'size', code: 'invalid_value' } } }];
  await assert.rejects(api.generateImage(card(), request({ outputFormat: 'gif', gifSize: 'inherit', gifFrameCount: 4 })), e => {
    assert.match(e.message, /动图的 4 帧要拼成一张总图，当前单帧 1024×1024 放不下（长边不能超过 3840）。请改用『自动』单帧尺寸、把单帧调到 512×512 左右，或减少帧数/);
    assert.match(e.message, /code=invalid_value/);assert.match(e.message, /No supported sheet fits/);return true;
  });assert.equal(q.calls.length, 1);
  reset();q.queue = [{ status: 400, body: { error: { message: "SVG generation requires 'svg.model'.", param: 'svg.model', code: 'missing_required_parameter' } } }];
  await assert.rejects(api.generateImage(card(), request({ outputFormat: 'svg' })), e => {
    assert.match(e.message, /当前账号要求指定 SVG 生成模型：请在参数里填写『SVG 生成模型』（例如 gpt-6.1-terra）/);
    assert.match(e.message, /code=missing_required_parameter/);assert.match(e.message, /SVG generation requires/);return true;
  });assert.equal(q.calls.length, 1);
});
await test('2.6 SVG generations 保留 n=1，未指定新字段时不注入默认值', async () => {
  await api.generateImage(card('gpt-image-2.6-sunburst'), request({ outputFormat: 'svg', n: 1 }));
  assert.equal(q.calls.length, 1);assert.equal(jsonBody().n, 1);assert.equal(jsonBody().output_format, 'svg');
  assert.equal(jsonBody().frame_count, undefined);assert.equal(jsonBody().frame_duration_ms, undefined);assert.equal(jsonBody().complexity, undefined);assert.equal(jsonBody().svg, undefined);
});
await test('2.6 GIF edits multipart 字段为字符串，参考图文件保留 PNG', async () => {
  await api.generateImage(card(), request({ refImages: [image], outputFormat: 'gif', gifFrameCount: 16, gifFrameMs: 20, complexity: 'low' }));
  assert.equal(q.calls.length, 1);assert.match(q.calls[0].url, /\/images\/edits$/);const fd = q.calls[0].init.body;
  assert(fd instanceof FormData);for (const [key, value] of Object.entries({ output_format: 'gif', frame_count: '16', frame_duration_ms: '20', complexity: 'low' })) assert.equal(fd.get(key), value);
  assert.equal(fd.get('image').type, 'image/png');assert.equal(fd.get('image').name, 'ref_0.png');assert.equal(fd.has('mask'), false);assert.equal(fd.has('response_format'), false);
});
await test('2.6 PNG 可透明，GIF/SVG 之外不发送帧参数', async () => {
  await api.generateImage(card(), request({ outputFormat: 'png', background: 'transparent', complexity: 'high', gifFrameCount: 8, gifFrameMs: 100 }));
  assert.equal(jsonBody().output_format, 'png');assert.equal(jsonBody().background, 'transparent');assert.equal(jsonBody().complexity, 'high');assert.equal(jsonBody().frame_count, undefined);assert.equal(jsonBody().frame_duration_ms, undefined);
});
await test('标注编辑只附 markup.png，不附 mask；2.5/2.6 都可使用', async () => {
  for (const model of ['gpt-image-2.5-flare', 'gpt-image-2.6-sunburst']) {
    reset();await api.generateImage(card(model), request({ operation: 'edit', refImages: [image], markup: image }));const fd = q.calls[0].init.body;
    assert.equal(fd.has('mask'), false);assert.equal(fd.get('markup').name, 'markup.png');assert.equal(fd.get('markup').type, 'image/png');assert.equal(Buffer.from(await fd.get('markup').arrayBuffer()).toString('base64'), png);assert.equal(fd.get('image').name, 'ref_0.png');
  }
});
await test('标注与首图共用上传压缩坐标，使用成对返回的 PNG 副本', async () => {
  const pngCopy = Buffer.from([...Buffer.from(png, 'base64'), 0]).toString('base64');
  const markupCopy = Buffer.from([...Buffer.from(png, 'base64'), 1]).toString('base64');
  q.uploadResult = { refImages: [`data:image/png;base64,${pngCopy}`], mask: `data:image/png;base64,${markupCopy}` };
  await api.generateImage(card(), request({ operation: 'edit', refImages: [image], markup: image, upload: { enabled: true, maxMB: 1, maxEdge: 512, maxMP: 1 } }));
  assert.equal(q.uploadPairs.length, 1);assert.equal(q.uploadPairs[0].mask, image, '标注应和原图作为一对准备');
  const fd = q.calls[0].init.body;assert.equal(fd.has('mask'), false);
  assert.equal(Buffer.from(await fd.get('image').arrayBuffer()).toString('base64'), pngCopy);
  assert.equal(Buffer.from(await fd.get('markup').arrayBuffer()).toString('base64'), markupCopy);
});
await test('GIF 与 SVG 参考图转换说明都进入结果记录', async () => {
  for (const stage of ['GIF 已转成 PNG 第一帧', 'SVG 已栅格化为 PNG']) {
    reset();const notices = [], progress = [];q.uploadStages = [stage];
    await api.generateImage(card(), request({ refImages: [image], onProgress: s => progress.push(s), onResultNotice: s => notices.push(s) }));
    assert.equal(progress[0], stage);
    assert.equal(progress[1], '正在发送生图请求，等待服务商响应');
    assert.match(progress[2], /已收到服务商响应，正在接收结果/);
    assert.equal(progress.at(-1), '结果已接收，正在解析并保存图片');assert.deepEqual(notices, [stage], '转换说明应能跟随结果保存');
  }
});
await test('旧节点 JSON/multipart 保留快照，仅修正 GPT 不支持的反向字段与种子', async () => {
  const cases = [
    [card(), {}], [card('gpt-image-2.5-sunburst'), {}], [card('gpt-image-2'), { quality: 'medium', seed: 5, negative: '模糊' }],
    [card('legacy-image'), { n: 2 }], [card('gemini-image', 'gemini'), { aspect: '16:9', resolution: '2K' }],
    [card('gpt-image-2.5-flare'), { background: 'transparent', quality: 'max' }],
  ];
  for (const [c, extra] of cases) for (const refImages of [undefined, [image]]) {
    const r = request({ ...extra, refImages });
    const response = c.protocol === 'gemini' ? { candidates: [{ content: { parts: [{ inline_data: { data: png, mime_type: 'image/png' } }] } }] } : { data: [{ b64_json: png }] };
    reset();q.queue = [response];await baseline.generateImage(c, r);const before = await recordedBody(q.calls[0]);
    // 明确变更的协议合同：GPT 不再发送两个非法字段，中文负向意图移到提示词末行。
    // 其余全部字段/文件仍逐字节比较；预期由旧录制独立推导，不调用生产归一化函数。
    let expected = before;
    const changedContract = c.protocol === 'openai' && /(?:chat)?gpt[-_]?image/i.test(c.model) && (extra.seed !== undefined || !!extra.negative);
    if (changedContract) {
      const prompt = r.prompt + (extra.negative ? '\n画面中不要出现：' + extra.negative : '');
      if (Array.isArray(before)) expected = before.filter(([key]) => !['seed', 'negative_prompt'].includes(key)).map(([key, value]) => [key, key === 'prompt' ? prompt : value]);
      else { const body = JSON.parse(before);delete body.seed;delete body.negative_prompt;body.prompt = prompt;expected = JSON.stringify(body); }
    }
    reset();q.queue = [response];await api.generateImage(c, r);const after = await recordedBody(q.calls[0]);assert.deepEqual(after, expected, `${c.model} ${refImages ? 'edits' : 'generate'}`);
    recordings.push({ model: c.model, protocol: c.protocol, mode: refImages ? 'edit' : 'generate', before, expected, after, changedContract, matchesExpected: true });
  }
});
await test('2.5 及其他型号忽略仅 2.6 可用的复杂度和帧设置，Codex/自定义协议不携带新字段', async () => {
  const ignored = { outputFormat: 'png', gifFrameCount: 7, gifFrameMs: 120, gifSize: 'inherit', svgModel: 'gpt-6.1-terra', svgReasoning: 'high', complexity: 'low' };
  for (const c of [card('gpt-image-2.5-flare'), card('legacy-extra-fields')]) {
    reset();await baseline.generateImage(c, request());const before = await recordedBody(q.calls[0]);
    reset();await api.generateImage(c, request(ignored));assert.deepEqual(await recordedBody(q.calls[0]), before);
  }
  for (const protocol of ['codex', 'custom:fixture']) {
    reset();await api.generateImage(card(undefined, protocol), request(ignored));const sent = protocol === 'codex' ? q.codexCalls[0] : q.customCalls[0].vars;
    assert(sent);for (const key of ['outputFormat', 'gifFrameCount', 'gifFrameMs', 'gifSize', 'svgModel', 'svgReasoning', 'svg', 'complexity', 'markup', 'output_format', 'frame_count', 'frame_duration_ms']) assert.equal(sent[key], undefined, `${protocol} ${key}`);
    assert.equal(q.calls.length, 0);
  }
});
await test('GIF/SVG 与透明背景互斥、GIF 不接受蒙版、SVG 数量超限零提交', async () => {
  await rejectWithoutSend(card(), { outputFormat: 'gif', background: 'transparent' }, /透明|GIF/);
  await rejectWithoutSend(card(), { outputFormat: 'svg', background: 'transparent' }, /透明|SVG/);
  await rejectWithoutSend(card(), { outputFormat: 'gif', refImages: [image], mask: image, upload: {} }, /蒙版|GIF/);
  await rejectWithoutSend(card(), { outputFormat: 'svg', n: 2 }, /1|一张|数量/);
});
await test('GIF 帧数 2–16 且为整数、每帧 20–2000ms，边界合法', async () => {
  for (const gifFrameCount of [1, 17, 2.5, NaN, Infinity]) await rejectWithoutSend(card(), { outputFormat: 'gif', gifFrameCount }, /帧|2|16/);
  for (const gifFrameMs of [0, 19, 2001, NaN, Infinity]) await rejectWithoutSend(card(), { outputFormat: 'gif', gifFrameMs }, /20|时长|每帧/);
  for (const gifFrameCount of [2, 16]) { reset();await api.generateImage(card(), request({ outputFormat: 'gif', gifFrameCount, gifFrameMs: 20 }));assert.equal(q.calls.length, 1);assert.equal(jsonBody().frame_count, gifFrameCount); }
});
await test('GIF 时长上界 2000ms 合法，非法尺寸与推理值零提交', async () => {
  await api.generateImage(card(), request({ outputFormat: 'gif', gifFrameMs: 2000 }));assert.equal(jsonBody().frame_duration_ms, 2000);
  await rejectWithoutSend(card(), { outputFormat: 'gif', gifSize: 'invalid' }, /单帧尺寸/);
  await rejectWithoutSend(card(), { outputFormat: 'svg', svgModel: 'gpt-6.1-terra', svgReasoning: 'invalid' }, /推理强度/);
});
await test('切换不支持的型号或协议后忽略残留 GIF/SVG 设置，保留原始输入并说明静态生成', async () => {
  for (const c of [card('gpt-image-2.5-flare'), card('gpt-image-2'), card('seedream-4'), card(undefined, 'codex'), card(undefined, 'custom:fixture'), card(undefined, 'gemini')]) {
    for (const outputFormat of ['gif', 'svg']) {
      reset();const notices=[];
      // 残留帧参数即使越界也不校验；本次有效的静态请求不包含它们。
      const input=Object.freeze(request({outputFormat,gifFrameCount:99,gifFrameMs:1,complexity:'old-value',refImages:[image],onResultNotice:s=>notices.push(s)}));
      if(c.protocol==='gemini')q.queue=[{candidates:[{content:{parts:[{inline_data:{data:png,mime_type:'image/png'}}]}}]}];
      assert.deepEqual(await api.generateImage(c,input),[image]);
      const sent=c.protocol==='codex'?q.codexCalls[0]:c.protocol.startsWith('custom:')?q.customCalls[0].vars:q.calls[0].init.body;
      assert(sent);for(const key of ['outputFormat','gifFrameCount','gifFrameMs','complexity','output_format','frame_count','frame_duration_ms']){
        if(sent instanceof FormData)assert.equal(sent.has(key),false,key);else if(typeof sent==='string')assert.equal(JSON.parse(sent)[key],undefined,key);else assert.equal(sent[key],undefined,key);
      }
      assert.match(notices.join('；'),new RegExp('不支持.*'+outputFormat,'i'));assert.match(notices.join('；'),/静态图片/);
      assert.equal(input.outputFormat,outputFormat);assert.equal(input.gifFrameCount,99);assert.equal(input.gifFrameMs,1);assert.equal(input.complexity,'old-value');
      assert.equal(q.calls.length,c.protocol==='codex'||c.protocol.startsWith('custom:')?0:1);
    }
  }
});
await test('忽略残留输出设置不影响 markup 支持与互斥校验', async () => {
  for (const c of [card('gpt-image-2'), card(undefined, 'codex'), card(undefined, 'custom:fixture'), card(undefined, 'gemini')]) await rejectWithoutSend(c, { outputFormat:'gif',markup: image, refImages: [image], upload: {} }, /标注|协议|通道|支持/);
  await rejectWithoutSend(card(), { markup: image, mask: image, refImages: [image], upload: {} }, /同时|蒙版|标注/);
  await rejectWithoutSend(card('gpt-image-2.5-flare'), {outputFormat:'gif', markup:image,mask:image,refImages:[image]}, /同时|蒙版|标注/);
  await rejectWithoutSend(card(), { markup: image }, /原图|编辑|参考图/);
  reset();await api.generateImage(card('gpt-image-2.5-flare'),request({outputFormat:'gif',markup:image,refImages:[image]}));assert.equal(q.calls.length,1);assert.equal(q.calls[0].init.body.has('output_format'),false);assert.equal(q.calls[0].init.body.get('markup').name,'markup.png');assert.equal(q.calls[0].init.body.has('mask'),false);
});
await test('GIF/SVG 服务端拒绝保留 code/param、提示账号权限且不重试', async () => {
  for (const outputFormat of ['gif', 'svg']) {
    reset();q.queue = [{ status: 403, body: { error: { message: `Access to ${outputFormat.toUpperCase()} preview is not enabled for this account`, code: 'feature_not_enabled', param: 'output_format' } } }];
    await assert.rejects(api.generateImage(card(), request({ outputFormat })), e => { assert.match(e.message, /当前账号|未开通|权限/);assert.match(e.message, new RegExp(outputFormat, 'i'));assert.match(e.message, /feature_not_enabled/);return true; });assert.equal(q.calls.length, 1);
  }
  reset();q.queue = [{ status: 400, body: { error: { message: 'GIF preview access is required for this model', code: 'preview_access_required', param: 'output_format' } } }];
  await assert.rejects(api.generateImage(card(), request({ outputFormat: 'gif' })), e => { assert.match(e.message, /当前账号|未开通|权限/);assert.match(e.message, /preview_access_required/);return true; });assert.equal(q.calls.length, 1);
  for (const param of ['frame_count', 'frame_duration_ms', 'output_format', 'complexity', 'markup']) {
    reset();q.queue = [{ status: 400, body: { error: { message: 'The supplied field is invalid', param, code: 'invalid_value' } } }];
    await assert.rejects(api.generateImage(card(), request({ outputFormat: 'gif' })), e => { assert.match(e.message, new RegExp(`param=${param}`));assert.match(e.message, /code=invalid_value/);assert.match(e.message, /supplied field is invalid/);return true; });assert.equal(q.calls.length, 1);
  }
});
await test('裸 GIF/SVG/PNG/JPEG/WebP 根据文件头得到正确 MIME', async () => {
  const mimes = { gif: 'image/gif', svg: 'image/svg+xml', png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
  for (const [format, b64] of Object.entries(fixture)) {
    reset();q.queue = [{ data: [{ b64_json: b64 }] }];const out = await api.generateImage(card(), request());assert.equal(out.length, 1);assert.ok(out[0].startsWith(`data:${mimes[format]};base64,`), `${format}: ${out[0].slice(0, 50)}`);
  }
});
await test('响应 output_format 是后备提示；与文件头冲突时采用文件头并记录原因', async () => {
  reset();q.queue = [{ output_format: 'png', data: [{ b64_json: fixture.gif }] }];const notices = [];
  const out = await api.generateImage(card(), request({ onResultNotice: s => notices.push(s) }));assert.ok(out[0].startsWith('data:image/gif;base64,'));assert.ok(notices.length >= 1);assert.match(notices.join(' '), /GIF|gif/);assert.match(notices.join(' '), /PNG|png/);
  reset();q.queue = [{ output_format: 'gif', data: [{ b64_json: 'YWJj' }] }];const unknown = await api.generateImage(card(), request());assert.equal(unknown[0], 'data:image/gif;base64,YWJj');
});
await test('短图片编码和已有 dataURL 同样嗅探文件头，不按 200 字符门槛丢弃', async () => {
  for (const item of [fixture.gif, { image: fixture.gif }, { b64_json: `data:image/png;base64,${fixture.gif}` }]) {
    reset();q.queue = [{ data: [item] }];const out = await api.generateImage(card(), request());assert.deepEqual(out, [`data:image/gif;base64,${fixture.gif}`]);
  }
});
await test('自定义协议 URL 下载与 Gemini 内联 SVG 都在交付前净化', async () => {
  const unsafe = '<svg xmlns="http://www.w3.org/2000/svg" width="19" height="23" onload="alert(1)"><script>alert(2)</script><image href="https://outside.invalid/a.png"/><rect width="19" height="23" fill="red"/></svg>';
  const b64 = Buffer.from(unsafe).toString('base64');
  for (const protocol of ['custom:fixture', 'gemini']) {
    reset();const c = card(protocol === 'gemini' ? 'gemini-image' : undefined, protocol);
    if (protocol === 'gemini') q.queue = [{ candidates: [{ content: { parts: [{ inline_data: { data: b64, mime_type: 'image/svg+xml' } }] } }] }];
    else { q.customResult = 'https://fixture.invalid/model.svg';q.downloadResult = `data:image/svg+xml;base64,${b64}`; }
    const out = await api.generateImage(c, request());assert.equal(out.length, 1);assert.ok(out[0].startsWith('data:image/svg+xml;base64,'));
    const safe = Buffer.from(out[0].split(',')[1], 'base64').toString('utf8');
    assert.doesNotMatch(safe, /<script\b|\bonload\s*=|https:\/\/outside\.invalid/i);assert.match(safe, /<rect\b/);
  }
});

await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify({ baseline: '591dd019', networkRequests: 0, total: results.length, passed: results.filter(r => r.exitCode === 0).length, failed: results.filter(r => r.exitCode !== 0).length, results }, null, 2) + '\n');
await fs.writeFile(path.join(evidence, 'request-before-after.json'), JSON.stringify(recordings, null, 2) + '\n');
delete globalThis.__gpt26;
if (results.some(r => r.exitCode !== 0)) process.exitCode = 1;
