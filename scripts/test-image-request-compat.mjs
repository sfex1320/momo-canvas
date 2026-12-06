// 真实适配器与能力判定；所有 HTTP、上传、Codex 入口均为桩，不发真实请求。
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const root = process.cwd(), req = createRequire(path.join(root, 'package.json'));
const { build } = createRequire(req.resolve('vite'))('esbuild');
const q = globalThis.__imageCompat = { calls: [], queue: [], customCalls: [], codex: 0, uploads: 0 };
const core = path.join(root, 'src/core');
const ports = new Map([
  ['utils', `export const isTauri=false;export const errMsg=e=>String(e?.message??e);export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(',')[1],'base64')],{type:'image/png'});export const toDataUrl=async(s,fetcher)=>{await fetcher(s);return 'data:image/png;base64,YWJj';};`],
  ['stores/localGgufStore', `export const useLocalGguf={getState:()=>({getByName:()=>undefined})};`],
  ['stores/logStore', `export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};`],
  ['stores/settingsStore', `export const useSettings={getState:()=>({settings:{customProtocols:[]}})};`],
  ['imageInfo', `export const imageDims=async()=>({w:1024,h:1024});`],
  ['imageUpload', `export const prepareImageUpload=async(refImages,mask)=>{globalThis.__imageCompat.uploads++;return {refImages,mask}};`],
  ['services/http', `export const trimBase=s=>s.replace(/\\/$/,'');export const readErrorBody=r=>r.text();export const bodyTooLargeHint=()=> '过大';export async function xfetch(url,init,options){const guard=options?.dispatchGuard;await guard?.beforeDispatch();guard?.assertDispatch();guard?.onDispatch();const q=globalThis.__imageCompat;q.calls.push({url,init,options});const next=q.queue.shift()??{data:[{b64_json:'YWJj'}]};return new Response(JSON.stringify(next.body??next),{status:next.status??200,headers:{'content-length':'123'}});}`],
  ['services/customProto', `export const extractResultStrings=()=>[globalThis.__imageCompat.customResult??'data:image/png;base64,YWJj'];export const resolveCustomProto=async()=>({name:'隔离模板',submit:{url:'https://fixture.invalid',body:'{}'}});export const runCustomFlow=async(proto,vars,onProgress,signal,options)=>{globalThis.__imageCompat.customCalls.push({signal,options});await new Promise(r=>setTimeout(r,10));return {};};export const render=s=>s;`],
  ['codexBridge', `export const codexGenerate=async()=>{globalThis.__imageCompat.codex++;await new Promise(r=>setTimeout(r,10));return ['data:image/png;base64,YWJj'];};`],
]);
const bundle = await build({ stdin: { resolveDir: root, contents: "export {generateImage,prepareRemoteImageSubmission} from './src/core/services/imageGen';export {imageAlpha} from './src/core/imageAlpha';export * from './src/core/modelMeta';" }, bundle: true, write: false, platform: 'node', format: 'cjs', define: { 'import.meta.env.DEV': 'false' }, plugins: [{ name: '隔离请求', setup(b) {
  b.onResolve({ filter: /^\./ }, a => { const key = path.relative(core, path.resolve(a.resolveDir, a.path)).replaceAll('\\', '/').replace(/\.tsx?$/, '');return ports.has(key) ? { path: key, namespace: 'port' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'port' }, a => ({ contents: ports.get(a.path), loader: 'js', resolveDir: core }));
} }] });
const m = { exports: {} };new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(m, m.exports, req);
const api = m.exports, image = 'data:image/png;base64,YWJj';let failed = 0;
async function test(name, fn) { q.calls = [];q.queue = [];q.customCalls = [];q.uploads = 0;q.codex = 0;delete q.customResult;try { await fn();console.log('PASS ' + name); } catch (e) { failed++;console.error('FAIL ' + name, e); } }
const card = (model = 'gpt-image-2.5-sunburst', protocol = 'openai') => ({ id: 'fixture', model, protocol, baseUrl: 'https://fixture.invalid/v1', apiKey: '' });
const request = extra => ({ prompt: '隔离测试', size: '1024x1024', ...extra });
await test('P7 GPT 显式宽高在 multipart 与 JSON 中统一对齐，回调报告实际发送值', async () => {
  for (const refImages of [[image], undefined]) {
    q.calls=[];let sent;
    await api.generateImage(card(),request({size:'3000x2160',refImages,onRequestSpec:s=>sent=s}));
    const body=q.calls[0].init.body;
    assert.equal(body instanceof FormData?body.get('size'):JSON.parse(body).size,'3008x2160');
    assert.deepEqual(sent,{requestedSize:'3008x2160'});assert.equal(q.calls.length,1);
  }
});
await test('P7 非 GPT 显式宽高保持原值，非法 GPT 比例零提交', async () => {
  let sent;await api.generateImage(card('legacy-image'),request({size:'3000x2160',refImages:[image],onRequestSpec:s=>sent=s}));
  assert.equal(q.calls[0].init.body.get('size'),'3000x2160');assert.equal(sent.requestedSize,'3000x2160');
  q.calls=[];await assert.rejects(api.generateImage(card(),request({size:'4000x1000'})),/比例/);assert.equal(q.calls.length,0);
});
await test('P7 400 JSON 提取 message、param、code 并保留中文上下文，长错误截断', async () => {
  for(const refImages of [[image],undefined]){
    q.queue=[{status:400,body:{error:{message:"Invalid size '3000x2160'. Width and height must both be divisible by 16.",param:'size',code:'invalid_value',type:'image_generation_user_error'}}}];
    await assert.rejects(api.generateImage(card(),request({refImages})),e=>{assert.match(e.message,/请求失败（400 尺寸无效）/);assert.match(e.message,/Invalid size/);assert.match(e.message,/param=size/);assert.match(e.message,/code=invalid_value/);assert.ok(!e.message.includes('{'));return true;});
  }
  q.queue=[{status:400,body:{error:{message:'尺寸详情'.repeat(2000),param:'size',code:'invalid_value'}}}];
  await assert.rejects(api.generateImage(card(),request()),e=>{assert.ok(e.message.length<1100);assert.match(e.message,/已截断/);return true;});
});
await test('generate、edits、Gemini 提交显式携带原服务商，保留超时与取消信号', async () => {
  for (const operation of ['generate', 'edits', 'gemini']) {
    q.calls = [];
    const c = { ...card(operation === 'gemini' ? 'gemini-image' : undefined, operation === 'gemini' ? 'gemini' : 'openai'), id: `provider-${operation}` };
    const signal = new AbortController().signal;
    if (operation === 'gemini') q.queue = [{ candidates: [{ content: { parts: [{ inline_data: { data: 'YWJj', mime_type: 'image/png' } }] } }] }];
    await api.generateImage(c, request({ refImages: operation === 'edits' ? [image] : undefined, timeoutMs: 12345, signal }));
    assert.equal(q.calls.length, 1);assert.equal(q.calls[0].options?.providerId, c.id);assert.equal(q.calls[0].options.timeoutMs, 12345);assert.equal(q.calls[0].init.signal, signal);
  }
});
await test('自定义流程与跨主机结果下载沿用原服务商', async () => {
  const c = { ...card('image', 'custom:test'), id: 'provider-custom' }, signal = new AbortController().signal;
  q.customResult = 'https://cdn.invalid/custom.png';
  await api.generateImage(c, request({ timeoutMs: 12345, signal }));
  assert.equal(q.customCalls.length, 1);assert.equal(q.customCalls[0].options.providerId, c.id);assert.equal(q.customCalls[0].options.submitTimeoutMs, 12345);assert.equal(q.customCalls[0].signal, signal);
  assert.equal(q.calls.length, 1);assert.equal(q.calls[0].url, q.customResult);assert.equal(q.calls[0].options?.providerId, c.id);assert.equal(q.calls[0].options.timeoutMs, 300_000);assert.equal(q.calls[0].init.signal, signal);
});
await test('严格 GPT Image 首次请求不含 response_format', async () => {
  await api.generateImage(card(), request({ singleSubmit: true }));assert.equal(q.calls.length, 1);assert.equal(JSON.parse(q.calls[0].init.body).response_format, undefined);
});
await test('GPT 2.5 generate 与 edits 透明 PNG 参数及耗时', async () => {
  for (const refImages of [undefined, [image]]) {
    const timings = [];q.calls = [];
    await api.generateImage(card(), request({ refImages, background: 'transparent', onTiming: t => timings.push(t) }));
    const body = q.calls[0].init.body, get = k => body instanceof FormData ? body.get(k) : JSON.parse(body)[k];
    assert(!get('response_format'));assert.equal(get('background'), 'transparent');assert.equal(get('output_format'), 'png');
    assert.equal(timings.at(-1).attempts, 1);for (const k of ['prepareMs', 'requestMs', 'bodyMs']) assert(timings.at(-1)[k] >= 0);assert.equal(timings.at(-1).responseBytes, 123);
  }
});
await test('非 GPT 保留兼容重试，并按地址与模型记忆 response_format 拒绝', async () => {
  const c = card('legacy-image');q.queue = [{ status: 400, body: { error: 'Unknown parameter response_format' } }, { data: [{ b64_json: 'YWJj' }] }];let timing;
  await api.generateImage(c, request({ onTiming: t => timing = t }));assert.equal(q.calls.length, 2);assert.equal(JSON.parse(q.calls[0].init.body).response_format, 'b64_json');assert(!('response_format' in JSON.parse(q.calls[1].init.body)));assert.equal(timing.attempts, 2);assert.match(timing.retryReason, /response_format/);
  q.calls = [];await api.generateImage(c, request());assert.equal(q.calls.length, 1);assert(!('response_format' in JSON.parse(q.calls[0].init.body)));
  q.calls = [];await api.generateImage({ ...c, baseUrl: 'https://other.invalid' }, request());assert.equal(JSON.parse(q.calls[0].init.body).response_format, 'b64_json');
});
await test('严格非 GPT 拒绝只提交一次，仍记忆供后续请求使用', async () => {
  const c = card('strict-legacy');q.queue = [{ status: 400, body: { error: 'response_format 不支持' } }];let timing;
  await assert.rejects(api.generateImage(c, request({ singleSubmit: true, onTiming: t => timing = t })), /400/);assert.equal(q.calls.length, 1);assert.equal(timing.attempts, 1);
  q.calls = [];await api.generateImage(c, request({ singleSubmit: true }));assert(!('response_format' in JSON.parse(q.calls[0].init.body)));
});
await test('GPT 家族别名不发 response_format，旧请求不新增透明参数', async () => {
  for (const model of ['gpt-image-1', 'chatgpt-image-latest', 'relay/gpt-image-2.5-flare', 'gpt_image_1']) {
    q.calls = [];await api.generateImage(card(model), request());const body = JSON.parse(q.calls[0].init.body);assert(!('response_format' in body));assert(!('background' in body));assert(!('output_format' in body));
  }
});
await test('透明能力各分支；不支持协议在准备/请求前拒绝', async () => {
  for (const model of ['gpt-image-2.5', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst-2026-09-08']) assert.equal(api.transparentBackgroundSupport(card(model)).supported, true);
  for (const c of [card('gpt-image-2'), card('gpt-image-1'), card('gpt-image-2.50'), card('chatgpt-image-latest'), ...['codex', 'gemini', 'custom:test'].map(p => card(undefined, p))]) {
    const support = api.transparentBackgroundSupport(c);assert.equal(support.supported, false);assert.match(support.reason, /[\u4e00-\u9fff]/);
    await assert.rejects(api.generateImage(c, request({ background: 'transparent', refImages: [image], upload: {} })), /透明|协议|GPT Image 2\.5/);
  }
  assert.equal(q.calls.length, 0);assert.equal(q.codex, 0);assert.equal(q.uploads, 0);
});
await test('URL 结果单独记录下载时间', async () => {
  const c = { ...card(), id: 'provider-download' }, signal = new AbortController().signal;
  q.queue = [{ data: [{ url: 'https://cdn.invalid/image.png' }] }];let timing;
  await api.generateImage(c, request({ signal, onTiming: t => timing = t }));assert.equal(timing.attempts, 1);assert(timing.downloadMs >= 0);assert.equal(q.calls.length, 2);
  assert.equal(q.calls[1].options?.providerId, c.id);assert.equal(q.calls[1].options.timeoutMs, 300_000);assert.equal(q.calls[1].init.signal, signal);
});
await test('Gemini 多次提交与 custom/Codex 整段耗时', async () => {
  let timing;
  q.queue = Array.from({ length: 2 }, () => ({ candidates: [{ content: { parts: [{ inline_data: { data: 'YWJj', mime_type: 'image/png' } }] } }] }));
  await api.generateImage(card('gemini-image', 'gemini'), request({ n: 2, onTiming: t => timing = t }));assert.equal(timing.attempts, 2);assert(timing.prepareMs >= 0);assert(timing.requestMs >= 0);
  for (const protocol of ['custom:test', 'codex']) {
    await api.generateImage(card('image', protocol), request({ onTiming: t => timing = t }));
    assert(timing.prepareMs >= 0);assert(timing.requestMs >= 5);assert(timing.totalMs >= timing.requestMs);
  }
});
await test('诊断回调抛异常不会改变结果', async () => {
  assert.deepEqual(await api.generateImage(card(), request({ onTiming: () => { throw Error('诊断失败'); } })), [image]);assert.equal(q.calls.length, 1);
});
await test('导演提交守卫：准备不提交，GPT 实际单次提交与计时一致', async () => {
  let timing, dispatches = 0;
  const prepared = await api.prepareRemoteImageSubmission(card(), request({ background: 'transparent', onTiming: t => timing = t }), () => {});
  assert.equal(q.calls.length, 0);assert.equal(timing.attempts, 0);
  await prepared.submit({ expected: prepared.proof, beforeSubmit: async () => {}, assertCurrent: () => {}, onDispatch: () => dispatches++, onProviderJob: async () => {} });
  assert.equal(q.calls.length, 1);assert.equal(dispatches, 1);assert.equal(timing.attempts, 1);assert(!('response_format' in JSON.parse(q.calls[0].init.body)));assert.equal(q.calls[0].options?.providerId, card().id);assert(q.calls[0].options.dispatchGuard);
});
await test('Agent 账本：真实派发才计数；保存意图失败不发送或补跑', async () => {
  let timing, saved = 0, collected = 0;
  const hooks = { assertCurrent: () => {}, beforeRequest: async () => { saved++;return 'fixture-request'; }, received: async () => {}, progress: async () => {}, failed: async () => {} };
  const r = request({ singleSubmit: true, imageRequests: hooks, onRequestImages: async (_, images) => { collected += images.length; }, onTiming: t => timing = t });
  await api.generateImage(card(), r);assert.equal(saved, 1);assert.equal(collected, 1);assert.equal(timing.attempts, 1);assert.equal(q.calls.length, 1);
  q.calls = [];hooks.beforeRequest = async () => { throw Error('意图保存失败'); };
  await assert.rejects(api.generateImage(card(), r), /意图保存失败/);assert.equal(timing.attempts, 0);assert.equal(q.calls.length, 0);
});
await test('Grsai 路由先转换再验证能力，仍使用原模型', async () => {
  const c = { ...card('gpt-image-2.5-flare', 'custom:grsai'), baseUrl: 'https://grsaiapi.com' };
  assert.equal(api.transparentBackgroundSupport(c).supported, false);assert.equal(api.transparentBackgroundSupport(api.grsaiGptRoute(c)).supported, true);
  await api.generateImage(c, request({ background: 'transparent' }));assert.equal(q.calls.length, 1);assert.equal(q.calls[0].url, 'https://grsaiapi.com/v1/images/generations');assert.equal(JSON.parse(q.calls[0].init.body).model, c.model);
});
await test('异步轮询与提交耗时分开，查询不计作生成提交', async () => {
  const c = { ...card(), id: 'provider-poll' }, signal = new AbortController().signal;
  q.queue = [{ task_id: 'fixture-task', status_url: '/status/fixture-task' }, { data: [{ b64_json: 'YWJj' }] }];let timing;
  await api.generateImage(c, request({ signal, onTiming: t => timing = t }));assert.equal(timing.attempts, 1);assert.equal(q.calls.length, 2);assert(timing.pollMs >= 2900);assert(timing.requestMs < timing.pollMs);
  assert.equal(q.calls[1].url, 'https://fixture.invalid/status/fixture-task');assert.equal(q.calls[1].options?.providerId, c.id);assert.equal(q.calls[1].init.signal, signal);
});
await test('Alpha 检查：无画布未知、有透明/不透明像素、4K 采样上限及失败降级', async () => {
  assert.equal(await api.imageAlpha(image), null);
  let pixels = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 128, 0, 0, 0, 255]), canvas, fail = false;
  const oldDocument = globalThis.document, oldImage = globalThis.Image;
  globalThis.Image = class { naturalWidth = 3840;naturalHeight = 2160;set src(_) { queueMicrotask(() => this.onload?.()); } };
  globalThis.document = { createElement: () => canvas = { getContext: () => ({ drawImage: () => { if (fail) throw Error('跨域'); }, getImageData: () => ({ data: pixels }) }) } };
  try {
    assert.deepEqual(await api.imageAlpha(image), { hasAlpha: true, transparentFraction: 0.5 });assert(canvas.width * canvas.height <= 512 * 512);
    pixels.fill(255);assert.deepEqual(await api.imageAlpha(image), { hasAlpha: false, transparentFraction: 0 });
    fail = true;assert.equal(await api.imageAlpha(image), null);
  } finally { if (oldDocument === undefined) delete globalThis.document;else globalThis.document = oldDocument;if (oldImage === undefined) delete globalThis.Image;else globalThis.Image = oldImage; }
});
delete globalThis.__imageCompat;
if (failed) process.exitCode = 1;
