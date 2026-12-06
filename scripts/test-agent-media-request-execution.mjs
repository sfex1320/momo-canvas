// 真正beginTask→taskSignal→共享服务准备/提交入口；只替换HTTP与WebSocket边界，不执行模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const results = [], check = async (name, action) => { try { await action(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack }); } };
const originalFetch = globalThis.fetch, originalWebSocket = globalThis.WebSocket;
const host = globalThis.__agentMediaRequestTest = { requests: [], objectInfoReads: 0, deniedNetwork: 0, socketOpened: 0, socketClosed: 0, dispatches: 0 };
const captureOnly = new Error('QA_HTTP_CAPTURE_ONLY');
const objectInfo = {
  CLIPTextEncode: { input: { required: { text: ['STRING', { default: '', multiline: true }] } } },
  SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING', { default: 'qa' }] } } },
};
host.http = async (url, init = {}, options = {}) => {
  assert.equal(new URL(url).hostname, 'offline.invalid', '只允许隔离测试地址');
  if (url.endsWith('/object_info')) { host.objectInfoReads++; return new Response(JSON.stringify(objectInfo), { status: 200, headers: { 'content-type': 'application/json' } }); }
  assert.equal(init.method, 'POST'); assert(/\/(?:images\/(?:generations|edits)|videos|prompt)$/.test(new URL(url).pathname), `未覆盖的HTTP入口：${url}`);
  await options.dispatchGuard?.beforeDispatch(); options.dispatchGuard?.assertDispatch(); options.dispatchGuard?.onDispatch();
  const payload = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].filter(([, value]) => typeof value === 'string')) : JSON.parse(String(init.body));
  host.requests.push({ url, payload, signal: init.signal });
  throw captureOnly; // 已到真实适配器最终请求体；禁止进入模型/轮询/下载。
};
globalThis.fetch = async () => { host.deniedNetwork++; throw Error('禁止真实网络'); };
globalThis.WebSocket = class {
  constructor(url) { assert.equal(new URL(url).hostname, 'offline.invalid'); host.socketOpened++; }
  close() { host.socketClosed++; }
};

try {
  const bundled = await build({
    stdin: { contents: "export * from './src/core/runControl';export * from './src/core/agentRuntime/mediaPromptExecution';export * from './src/core/agentRuntime/mediaText';export {agentReworkPatch} from './src/core/agentRuntime/rework';export {generateImage,prepareRemoteImageSubmission} from './src/core/services/imageGen';export {generateVideo,prepareRemoteVideoSubmission} from './src/core/services/videoGen';export {runComfyTemplate} from './src/core/services/comfy';", resolveDir: process.cwd() },
    bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent',
    plugins: [{ name: '仅隔离HTTP边界', setup(builder) {
      builder.onResolve({ filter: /(?:^|\/)http(?:\.ts)?$/ }, args => {
        const file = resolve(args.resolveDir, args.path).replace(/\.ts$/, '').replaceAll('\\', '/');
        return file.endsWith('/src/core/services/http') ? { path: 'offline-http', namespace: 'http-boundary' } : undefined;
      });
      builder.onLoad({ filter: /.*/, namespace: 'http-boundary' }, () => ({ contents: 'export const xfetch=(...args)=>globalThis.__agentMediaRequestTest.http(...args);export const trimBase=value=>value.trim().replace(/\\/+$/, "");export const readErrorBody=response=>response.text();export const bodyTooLargeHint=detail=>"请求过大："+detail;', loader: 'js' }));
    } }],
  });
  const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
  const api = module.exports;
  api.configureRunTaskContext(id => ({ nodeId: id, boardId: 'isolated-board' }));
  api.configureRunTaskNotifications({ isViewing: () => true, onComplete() {} });
  const shown = '# 剧本\n起因：小狗坐在窗边，柔光照亮毛发。\n发展：它举起前爪，尾巴轻轻摇摆。\n结果：镜头缓缓拉近，完整保留耳朵和尾巴。\n环境音：窗外鸟鸣\n引用资产：asset_dog、asset_window';
  const body = '小狗坐在窗边，柔光照亮毛发。\n它举起前爪，尾巴轻轻摇摆。\n镜头缓缓拉近，完整保留耳朵和尾巴。';
  const latestModification = '天空改成浅蓝色', expected = body + '\n修改：' + latestModification;
  const imageCard = { id: 'offline-image', name: '隔离图片适配器', model: 'gpt-image-2.6-flare', protocol: 'openai', baseUrl: 'https://offline.invalid/v1', apiKey: '' };
  const videoCard = { id: 'offline-video', name: '隔离视频适配器', model: 'sora-2', protocol: 'openai', baseUrl: 'https://offline.invalid/v1', apiKey: '' };
  const baseRequest = { prompt: shown, n: 1, size: '1024x1024' };
  const capture = async action => {
    const before = host.requests.length; await assert.rejects(action(), error => error === captureOnly || String(error).includes('QA_HTTP_CAPTURE_ONLY'));
    assert.equal(host.requests.length, before + 1, '每次只触达一次隔离提交边界'); return host.requests.at(-1);
  };
  const withScope = async (id, kind, options, action) => {
    const stop = api.registerAgentMediaPromptExecution(id, { kind, cleanText: true, ...options });
    const signal = api.beginTask(id, kind);
    assert.equal(api.taskSignal(id), signal, '真实beginTask生成的信号必须是runner实际读取的信号');
    try { return await action(signal, stop); } finally { stop(); api.endTask(id, signal); api.flushRunNotifications(); }
  };
  const assertClean = prompt => { assert.equal(prompt, expected); assert(!/# 剧本|起因：|发展：|结果：|环境音：|引用资产：|asset_dog|asset_window/.test(prompt)); assert.equal(prompt.split('修改：').length - 1, 1); };

  await check('真实beginTask绑定Agent范围，图片共享服务发送完整上游画面与最新修改', async () => {
    await withScope('image-real-signal', 'imageGen', { modification: latestModification }, async (signal, stop) => {
      const initial = { prompt: '' }, first = { ...initial, ...api.agentReworkPatch('imageGen', initial, '天空改成红色') }, latest = { ...first, ...api.agentReworkPatch('imageGen', first, latestModification) };
      assert.equal(latest.prompt, ''); assert.equal(latest.promptModification, latestModification);
      const request = { ...baseRequest, signal }; const sent = await capture(() => api.generateImage(imageCard, request));
      assertClean(sent.payload.prompt); assert.equal(sent.signal, signal); assert.equal(request.prompt, shown, '不能修改画布展示源');
      assert.deepEqual(stop.metadata, [{ titles: ['剧本'], environmentSounds: ['窗外鸟鸣'], assetReferences: ['asset_dog、asset_window'] }]);
    });
  });
  await check('图片prepare→submit复用真实冻结请求，不重复追加修改', async () => {
    await withScope('image-prepare-signal', 'imageGen', { modification: latestModification }, async signal => {
      const before = host.requests.length, prepared = await api.prepareRemoteImageSubmission(imageCard, { ...baseRequest, signal }, () => {});
      assert.equal(host.requests.length, before, '准备步骤不得发送生成请求'); assert.equal(prepared.proof.kind, 'image');
      const sent = await capture(() => prepared.submit({ expected: prepared.proof, assertCurrent() {}, beforeSubmit: async () => {}, onDispatch: () => host.dispatches++, onProviderJob: async () => { throw Error('不应取得模型任务'); } }));
      assertClean(sent.payload.prompt); assert.equal(sent.signal, signal);
    });
  });
  await check('视频共享服务与prepare→submit使用同一真实信号且不重复修改', async () => {
    await withScope('video-real-signal', 'videoGen', { modification: latestModification }, async signal => {
      const req = { prompt: shown, duration: '4', signal };
      const direct = await capture(() => api.generateVideo(videoCard, req)); assertClean(direct.payload.prompt); assert.equal(direct.signal, signal);
      const before = host.requests.length, prepared = await api.prepareRemoteVideoSubmission(videoCard, req, () => {});
      assert.equal(host.requests.length, before); assert.equal(prepared.proof.kind, 'video');
      const sent = await capture(() => prepared.submit({ expected: prepared.proof, assertCurrent() {}, beforeSubmit: async () => {}, onDispatch: () => host.dispatches++, onProviderJob: async () => { throw Error('不应取得模型任务'); } }));
      assertClean(sent.payload.prompt); assert.equal(sent.signal, signal); assert.equal(req.prompt, shown);
    });
  });
  await check('真实图片编辑服务仅发送本次修改原文，不附原生成词或独立修改尾巴', async () => {
    const modification = '只把围巾改成绿色。', png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxDEAAAAASUVORK5CYII=';
    await withScope('edit-real-signal', 'imageGen', { operation: 'edit', modification: '旧的修改不发送' }, async signal => {
      const data = { prompt: '原始完整生成词不发送', results: [png], picked: 0 };
      const patch = api.agentReworkPatch('imageGen', data, modification, undefined, undefined, { outputFingerprint: 'same', currentOutputFingerprint: 'same' });
      const sent = await capture(() => api.generateImage(imageCard, { ...baseRequest, ...patch, operation: 'edit', refImages: patch.referenceImages, signal }));
      assert.equal(sent.payload.prompt, modification); assert(!sent.payload.prompt.includes('原始完整生成词')); assert(!sent.payload.prompt.includes('修改：'));
    });
  });
  await check('普通画布beginTask的信号不清洗，也不沿用其他Agent的修改', async () => {
    const id = 'manual-image', signal = api.beginTask(id, 'imageGen');
    try { const sent = await capture(() => api.generateImage(imageCard, { ...baseRequest, signal })); assert.equal(sent.payload.prompt, shown); assert.equal(sent.signal, signal); }
    finally { api.endTask(id, signal); api.flushRunNotifications(); }
  });
  await check('撤销Agent范围后原信号立即失效，服务恢复原提示词行为', async () => {
    await withScope('released-signal', 'imageGen', { modification: latestModification }, async (signal, stop) => {
      assertClean(api.normalizeAgentMediaRequest({ prompt: shown, signal }).prompt); stop();
      const request = { prompt: shown, signal }; assert.equal(api.normalizeAgentMediaRequest(request), request);
      const sent = await capture(() => api.generateImage(imageCard, { ...baseRequest, signal })); assert.equal(sent.payload.prompt, shown);
    });
  });

  const template = { id: 'qa-text-input', name: '隔离正向文字入口', workflow: { '1': { class_type: 'CLIPTextEncode', inputs: { text: '' }, _meta: { title: '正向提示词' } }, '2': { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'qa' } } }, params: [{ key: '1.text', nodeId: '1', input: 'text', kind: 'text', value: '', label: '正向提示词' }], outputNodeId: '2' };
  const upstream = { texts: [shown], parts: [{ nodeId: 'story', text: shown }] };
  await check('真实Comfy run入口把清洗正文映射到最终workflow，展示源与模板不变', async () => {
    const before = structuredClone(template);
    await withScope('comfy-normal-signal', 'comfy', {}, async (signal, stop) => {
      const options = { signal, upstreamTexts: [shown], upstreamTextParts: [{ nodeId: 'story', text: shown }] };
      const sent = await capture(() => api.runComfyTemplate('https://offline.invalid/comfy', template, { '1.text': '' }, options));
      assert.equal(sent.payload.prompt['1'].inputs.text, body); assert.equal(sent.signal, signal); assert.deepEqual(options.upstreamTexts, [shown]); assert.equal(stop.metadata.length, 1);
    });
    assert.deepEqual(template, before);
  });
  await check('真实Comfy空提示词返工→run入口保留完整画面和最新修改，元数据不进显式参数', async () => {
    const data = { templateId: template.id, params: { '1.text': '' } };
    const first = { ...data, ...api.agentReworkPatch('comfy', data, '天空改成红色', template, upstream) };
    const latest = { ...first, ...api.agentReworkPatch('comfy', first, latestModification, template, upstream) };
    assert(!String(latest.params['1.text']).includes('红色'));
    await withScope('comfy-rework-signal', 'comfy', {}, async signal => {
      const sent = await capture(() => api.runComfyTemplate('https://offline.invalid/comfy', template, latest.params, { signal, upstreamTexts: [shown], upstreamTextParts: upstream.parts, textInputMap: latest.textInputMap, variantId: latest.variantId }));
      assertClean(sent.payload.prompt['1'].inputs.text); assert.equal(sent.signal, signal);
    });
  });
  await check('所有任务已结束，隔离WebSocket全部关闭，无真实网络', () => {
    assert.deepEqual(api.useRunTasks.getState().tasks, {}); api.flushRunNotifications();
    assert.equal(host.deniedNetwork, 0); assert.equal(host.socketClosed, host.socketOpened); assert(host.objectInfoReads > 0); assert.equal(host.dispatches, 2);
  });
} finally {
  globalThis.fetch = originalFetch; globalThis.WebSocket = originalWebSocket;
}
const report = { passed: results.filter(row => row.passed).length, failed: results.filter(row => !row.passed).length, results, testedScope: '实际runControl信号绑定、image/video准备与提交适配器、Comfy正向工作流参数；未运行完整画布runner或模型', actualNetworkRequests: host.deniedNetwork, actualModelRequests: 0, capturedRequests: host.requests.length, objectInfoReads: host.objectInfoReads, sockets: { opened: host.socketOpened, closed: host.socketClosed } };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-a2/evidence/media-request-execution'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'media-request-execution.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report)); delete globalThis.__agentMediaRequestTest; if (report.failed) process.exitCode = 1;
