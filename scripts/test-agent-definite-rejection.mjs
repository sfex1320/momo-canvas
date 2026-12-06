// 原图片适配器、请求账本、runner/bridge执行边界与调度器；仅HTTP/桌面端口隔离，0真实请求。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { completeAgentUnusedModule, agentEvidenceDir } from './qa/agent-test-support.mjs';

const root = process.cwd(), core = path.join(root, 'src/core');
const require = createRequire(import.meta.url), ts = require('typescript');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? path.join(root, 'work/build-cache/stk3-n1'));
await fs.mkdir(cache, { recursive: true });
const dir = await fs.mkdtemp(path.join(cache, 'definite-rejection-'));
const originalFetch = globalThis.fetch, tests = [], q = {};
globalThis.__imageRejectionQA = q;
const jsonBody = { error: { message: "Unknown parameter: 'negative_prompt'.", type: 'invalid_request_error', code: 'unknown_parameter', param: 'negative_prompt' } };
const rawMessage = "生图请求失败（400）：[param=negative_prompt · code=unknown_parameter] Unknown parameter: 'negative_prompt'.";
let api;
async function test(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, status: 'FAIL', error: String(error) }); console.log('FAIL ' + name + ': ' + error); }
}
function fixture(limits = {}) {
  return { schemaVersion: 1, id: 'run', boardId: 'board', goal: '隔离错误分类，不生成图片', mode: 'autonomous', status: 'ready', revision: 1,
    createdAt: 1, updatedAt: 1, summary: 's', assumptions: [], questions: [], events: [], applied: true, planningCalls: 0,
    limits: { maxCalls: 12, maxCost: 12, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 10000, allowUnknownCost: false, ...limits },
    authorization: { revision: 1 }, tasks: [{ id: 'task', nodeId: 'node', kind: 'imageGen', goal: '绘制', data: { count: 1 }, dependsOn: [], inputs: [], agent: 'image', skills: [], status: 'pending', attempts: [], outputAssetIds: [], quality: [] }] };
}
function submitted() {
  const run = fixture(); run.status = 'running'; run.tasks[0].status = 'running';
  run.tasks[0].attempts = [{ id: 'attempt', status: 'submitted', signature: 'sig', startedAt: 1, estimatedCost: 1 }];
  return run;
}
function imageServiceHost() {
  let run = submitted();
  const hooks = {
    assertCurrent() {},
    beforeRequest: async request => { run = api.appendAgentImageRequest(run, 'task', 'attempt', { ...request, estimatedCost: 1 }, 'request'); return 'request'; },
    received: async (id, n) => { run = api.recordAgentImageResponse(run, 'task', 'attempt', id, n); },
    accepted: async (id, ids) => { run = api.recordAgentImageProviderTasks(run, 'task', 'attempt', id, ids); },
    progress: async (id, n, complete) => { run = api.recordAgentImageProgress(run, 'task', 'attempt', id, n, complete); },
    assets: async (id, ids) => { run = api.registerAgentImageRequestAssets(run, 'task', 'attempt', id, ids); },
    failed: async (id, code, error) => { run = api.failAgentImageRequest(run, 'task', 'attempt', id, code, Date.now(), error); },
  };
  return { hooks, get: () => run };
}
const descriptor = { protocol: 'openai', requestSha256: 'a'.repeat(64), requestedImages: 1, estimatedCost: 1 };
const receipt = run => run.tasks[0].attempts.at(-1).imageRequests?.at(-1);
function createError(status, body = JSON.stringify(jsonBody), message = rawMessage) {
  // RED基线保留旧Error行为；缺实现须表现为业务断言失败，不因缺模块而无法启动。
  return api.createImageRequestError ? api.createImageRequestError(status, body, message) : Error(message);
}
function extract(file, name, dependencies) {
  const source = ts.createSourceFile(file, require('node:fs').readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert(node, '必须抽取真实函数 ' + name);
  const text = ts.transpileModule(node.getText(source).replace(/^export\s+/, ''), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(dependencies), text + '\nreturn ' + name)(...Object.values(dependencies));
}
function runnerHost(error) {
  const node = { id: 'node', type: 'imageGen', data: { status: 'idle' } };
  const noop = async () => {};
  const run = extract('src/core/runner.ts', 'runCanvasTaskNode', {
    useBoard: { getState: () => ({ activeId: 'board', nodes: [node], boards: {} }) }, CanvasRunnerPolicy: api.CanvasRunnerPolicy,
    runImageGen: async (_id, policy) => { await policy.submit(); policy.error = error; },
    runCanvasDerivedTask: noop, runAudioGen: noop, runVideoDub: noop, runVideoGen: noop, runLlmText: noop, runComfy: noop,
    runEnhanceLocal: noop, runRelight: noop, runMultiAngle: noop, runVectorize: noop, runAgentLocalEdit: noop,
    gatedFlight: (_kind, fn, id, policy) => ({ observed: false, promise: Promise.resolve().then(() => fn(id, policy)).then(() => policy.result()) }),
    collectUpstream: () => ({ images: [], videos: [] }), settleNodeLibraryCollections: noop,
  });
  return run('node', { boardId: 'board', beforeSubmit: async () => {} });
}
function bridgeHost(result, run = submitted()) {
  const noop = () => {};
  const execute = extract('src/core/agentRuntime/bridge.ts', 'executeAgentTask', {
    assertAgentContentTaskScope: noop, agentFingerprint: JSON.stringify, getAgentRun: () => run,
    assertAgentLocalExecutionScopeLive: noop, agentTaskNode: () => ({ id: 'node', type: 'imageGen', data: {} }),
    agentTaskSignature: () => 'sig', agentTextRequest: () => undefined, collectUpstream: () => ({ images: [], texts: [] }),
    runCanvasTaskNode: async () => result, safeAgentText: value => String(value).slice(0, 1000),
    isAgentImageRequestTask: api.isAgentImageRequestTask, isAgentMultiStage: api.isAgentMultiStage,
    getImageRequestRejection: api.getImageRequestRejection ?? (() => undefined),
    isDefiniteImageRequestRejection: api.isDefiniteImageRequestRejection ?? (() => false),
  });
  return execute(run, run.tasks[0], async () => {}, new AbortController().signal);
}
async function schedulerHost(errorFactory, limits = {}, options = {}) {
  let run = fixture(limits), calls = 0, posts = 0;
  if (options.mixed) run.tasks[0].data.count = 2;
  const ports = { get: () => run, change: async update => {
    const history = api.captureAgentImageRequestHistory([run]), next = update(run);
    api.validateAgentImageRequests([next]); api.assertAgentImageRequestHistory(history, [next]); run = next;
  }, inspect: async () => ({ signature: 'sig', resource: 'test-image', model: 'image', estimatedCost: options.mixed ? 2 : 1, subscription: false }),
    execute: async (_task, beforeSubmit) => {
      const hooks = await beforeSubmit(); calls++;
      const request = { protocol: options.mixed ? 'gemini' : 'openai', requestSha256: 'a'.repeat(64), requestedImages: 1 };
      if (options.mixed) {
        const first = await hooks.beforeRequest(request); posts++;
        await hooks.received(first, 1); await hooks.assets(first, ['asset-' + calls + '-first']);
      }
      const id = await hooks.beforeRequest(request); posts++;
      if (errorFactory === 'success-second' && calls > 1) {
        await hooks.received(id, 1); await hooks.assets(id, ['asset-' + calls]);
        return { status: 'done', outputs: ['fixture-image'], assetIds: ['asset-' + calls] };
      }
      const error = typeof errorFactory === 'function' ? errorFactory() : createError(400);
      await hooks.failed(id, api.isDefiniteImageRequestRejection?.(error) ? 'provider-rejected' : 'request-error', error);
      // 原runner与bridge实际返回值，原始对象必须完整穿透。
      const runnerResult = await runnerHost(error);
      if (options.mixed) { runnerResult.outputs = ['fixture-first-image']; runnerResult.assetIds = ['asset-' + calls + '-first']; }
      return bridgeHost(runnerResult, run);
    } };
  await api.scheduleAgentRun(ports, new AbortController().signal);
  return { run, calls, posts };
}
function goalSupervisorHost(source) {
  // 复用test-agent-goal-supervisor的最小端口；生产总控负责全部pending判定。
  const goal = api.createAgentGoalState(source.goal, 'provider::chat', 'models-v1', 1);
  goal.manifestFrozen = true;
  let run = { ...source, goalSupervisor: goal };
  const calls = [];
  const denyExecution = async () => { throw Error('本次总控观察禁止追加、返工或执行生成'); };
  const ports = {
    get: () => run,
    change: async update => {
      const history = api.captureAgentImageRequestHistory([run]), next = update(structuredClone(run));
      api.validateAgentImageRequests([next]); api.assertAgentImageRequestHistory(history, [next]); run = next;
    },
    model: () => ({ key: 'provider::chat', signature: 'models-v1', estimatedCost: 0 }),
    callModel: async request => {
      calls.push(request); assert.equal(calls.length, 1, '隔离观察最多允许一次总控模型调用');
      // 真实wait协议在一次观察后确定停下，不执行付费操作，也不伪造完成交付。
      return JSON.stringify({ action: 'wait', summary: '已读到本轮生图失败原因，结束隔离观察', question: { id: 'inspect-rejection', text: '本次隔离观察已结束，后续如何处理？', options: ['检查参数设置', '结束本次测试'], requirementChange: false } });
    },
    appendTasks: denyExecution, reworkTask: denyExecution, executeBatch: denyExecution,
  };
  return { ports, calls, get: () => run };
}
try {
  const hasOutcome = await fs.access(path.join(core, 'imageRequestOutcome.ts')).then(() => true, () => false);
  const ports = new Map([
    [path.join(core, 'utils'), `export const isTauri=false;export const errMsg=e=>String(e?.message??e);export const parseJsonLoose=JSON.parse;export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(',')[1],'base64')],{type:'image/png'});export const toDataUrl=async s=>{const q=globalThis.__imageRejectionQA;if(q.downloadError){q.downloadCalls++;throw q.downloadError;}return s;};`],
    [path.join(core, 'stores/logStore'), `export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};`],
    [path.join(core, 'stores/settingsStore'), `export const resolveModelCard=()=>{throw Error('禁止自动备用模型')};export const useSettings={getState:()=>({settings:{retry:{submitMax:2,fallbackImage:'backup',backoffBaseMs:1,backoffMaxMs:1},models:{providers:[],defaults:{}},network:{directAll:false},customProtocols:[]}})};`],
    [path.join(core, 'imageInfo'), `export const imageDims=async()=>({w:1024,h:1024});`],
  ]);
  for (const [key, source] of ports) ports.set(key, completeAgentUnusedModule(source, key + '.ts'));
  const built = await build({ logLimit: 0, loader: { '.md': 'text' }, stdin: { resolveDir: root, contents:
    "export {generateImage} from './src/core/services/imageGen';export {runGenWithFallback} from './src/core/retry';export {CanvasRunnerPolicy} from './src/core/canvasTask/runnerPolicy';export {scheduleAgentRun} from './src/core/agentRuntime/scheduler';export {agentCallCount,agentReservedCost} from './src/core/agentRuntime/content';export * from './src/core/agentRuntime/imageRequestLedger';export {isAgentImageRequestTask} from './src/core/agentRuntime/derivedCapabilities/index';export {isAgentMultiStage} from './src/core/agentRuntime/multiStepPolicy';export {agentStopMessage} from './src/core/agentRuntime/agentUserStatus';export {createAgentGoalState} from './src/core/agentRuntime/goalPlan';export {runAgentGoalSupervisor,AGENT_GOAL_PENDING_RECEIPT_STOP_REASON} from './src/core/agentRuntime/goalSupervisor';" + (hasOutcome ? "export * from './src/core/imageRequestOutcome';" : '') },
    bundle: true, platform: 'node', format: 'cjs', write: false, plugins: [{ name: '仅隔离桌面端口和外部请求', setup(b) {
      b.onResolve({ filter: /^\./ }, a => { const key = path.resolve(a.resolveDir, a.path).replace(/\.tsx?$/u, ''); return ports.has(key) ? { path: key, namespace: 'port' } : undefined; });
      b.onResolve({ filter: /codexBridge$/ }, () => ({ path: 'codex-denied', namespace: 'port' }));
      b.onLoad({ filter: /.*/, namespace: 'port' }, a => ({ contents: a.path === 'codex-denied' ? `export const codexGenerate=async()=>{throw Error('禁止Codex请求')};export const recoverCodexOriginal=async()=>{throw Error('禁止Codex恢复')};` : ports.get(a.path), loader: 'js', resolveDir: core }));
    } }] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); api = module.exports;

  await test('真实400 unknown_parameter回包必须成为failed且保留中文具体原因', async () => {
    const smallPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jwWQAAAAASUVORK5CYII=';
    for (const refImages of [undefined, [smallPng]]) {
      const h = imageServiceHost(); let posts = 0;
      globalThis.fetch = async (url, init) => {
        posts++; assert.match(String(url), refImages ? /\/images\/edits$/u : /\/images\/generations$/u);
        assert.equal(init.body instanceof FormData, !!refImages, '参考图真实经过FormData提交，纯生图经过JSON提交');
        if (refImages) assert.equal(init.body.get('image').type, 'image/png'); else assert.equal(JSON.parse(init.body).model, 'gpt-image-2.6-flare');
        return new Response(JSON.stringify(jsonBody), { status: 400, headers: { 'content-type': 'application/json' } });
      };
      let error; try { await api.generateImage({ id: 'provider', protocol: 'openai', baseUrl: 'https://fixture.invalid', model: 'gpt-image-2.6-flare' }, { prompt: 'fixture', n: 1, size: '1024x1024', refImages, singleSubmit: true, imageRequests: h.hooks, onRequestImages: async () => {} }); } catch (e) { error = e; }
      const run = h.get(); assert(error); assert.equal(posts, 1); assert.equal(receipt(run).status, 'failed');
      const evidence = api.getImageRequestRejection?.(error); assert.equal(evidence?.status, 400); assert.match(evidence.reason, /参数.*negative_prompt|negative_prompt.*参数/); assert.match(error.message, /unknown_parameter/);
      assert.equal(api.agentCallCount(run), 1); assert.equal(api.agentReservedCost(run), 1);
    }
  });
  await test('真实HTTP的5xx/超时/断网/2xx解析/已接收任务/下载404均保持unknown且只提交一次', async () => {
    for (const scenario of ['server-500', 'timeout', 'network', 'invalid-json', 'accepted-id', 'download-404']) {
      const h = imageServiceHost(); let posts = 0;
      q.downloadError = scenario === 'download-404' ? Error('下载图片失败（404）：Not Found') : undefined; q.downloadCalls = 0;
      globalThis.fetch = async (url, init) => {
        posts++; assert.equal(init.method, 'POST', '本组不允许轮询或实际下载网络请求'); assert.match(String(url), /\/images\/generations$/u);
        if (scenario === 'timeout') throw Error('请求超时');
        if (scenario === 'network') throw TypeError('Failed to fetch');
        if (scenario === 'invalid-json') return new Response('not-json', { status: 200, headers: { 'content-type': 'application/json' } });
        const body = scenario === 'accepted-id' ? { task_id: 'provider-existing', status: 'queued' }
          : scenario === 'download-404' ? { data: [{ url: 'https://fixture.invalid/image.png' }] } : jsonBody;
        return new Response(JSON.stringify(body), { status: scenario === 'server-500' ? 500 : 200, headers: { 'content-type': 'application/json' } });
      };
      let error; try { await api.generateImage({ id: 'provider', protocol: 'openai', baseUrl: 'https://fixture.invalid', model: 'gpt-image-2.6-flare' }, { prompt: 'fixture', n: 1, singleSubmit: true, imageRequests: h.hooks, onRequestImages: async () => {} }); } catch (e) { error = e; }
      const run = h.get(); assert(error, scenario); assert.equal(posts, 1, scenario); assert.equal(api.isDefiniteImageRequestRejection(error), false, scenario);
      assert.equal(receipt(run).status, 'unknown', scenario); assert.equal(api.agentCallCount(run), 1); assert.equal(api.agentReservedCost(run), 1);
      if (scenario === 'accepted-id') assert.deepEqual(receipt(run).providerTaskIds, ['provider-existing']);
      if (scenario === 'download-404') assert.equal(q.downloadCalls, 1, '只有隔离的图片下载边界返回404，不发真实GET');
    }
    q.downloadError = undefined;
  });
  await test('runner保留原Error身份，bridge仅凭真实拒绝证据分类failed', async () => {
    const error = createError(400), result = await runnerHost(error);
    assert.equal(result.imageRequestError, error, '原错误对象不能压成字符串或复制JSON');
    const classified = await bridgeHost(result); assert.equal(classified.status, 'failed'); assert.match(classified.error, /参数.*negative_prompt|negative_prompt.*参数/);
  });
  for (const status of [400, 401, 403, 404, 413, 415, 422]) await test('同步初始POST ' + status + '结构化拒绝可证实未受理', () => {
    const error = createError(status); let run = api.appendAgentImageRequest(submitted(), 'task', 'attempt', descriptor, 'request');
    run = api.failAgentImageRequest(run, 'task', 'attempt', 'request', 'provider-rejected', 5, error); assert.equal(receipt(run).status, 'failed');
  });
  await test('拒绝字符串、伪造属性、未解析错误体不能伪造未受理证据', async () => {
    for (const error of [Error(rawMessage), Object.assign(Error(rawMessage), { status: 400, providerRejected: true, imageRequestRejection: { status: 400 } }), createError(400, '<html>bad request</html>'), createError(400, '{}'), createError(400, JSON.stringify({ data: [{ url: 'accepted' }] }))]) {
      assert.equal(api.isDefiniteImageRequestRejection?.(error) ?? false, false);
      let run = api.appendAgentImageRequest(submitted(), 'task', 'attempt', descriptor, 'request');
      run = api.failAgentImageRequest(run, 'task', 'attempt', 'request', 'provider-rejected', 5, error); assert.equal(receipt(run).status, 'unknown');
      const result = await bridgeHost({ status: 'failed', outputs: [], error: error.message, imageRequestError: error }); assert.equal(result.status, 'unknown');
    }
  });
  await test('错误包装里的任务ID和已接收结果同样不能证明未受理', () => {
    for (const key of ['task_id', 'taskId', 'job_id', 'id', 'status_url', 'statusUrl', 'result', 'output']) for (const nested of [false, true]) {
      const body = structuredClone(jsonBody); (nested ? body.error : body)[key] = key === 'result' || key === 'output' ? { images: ['accepted'] } : 'provider-task';
      const error = createError(400, JSON.stringify(body)); assert.equal(api.isDefiniteImageRequestRejection?.(error) ?? false, false, (nested ? 'error.' : '') + key);
    }
  });
  for (const status of [200, 201, 202, 408, 409, 429, 499, 500, 502, 503]) await test(status + '不能作为同步未受理证明', () => {
    const error = createError(status); assert.equal(api.isDefiniteImageRequestRejection?.(error) ?? false, false);
    let run = api.appendAgentImageRequest(submitted(), 'task', 'attempt', descriptor, 'request');
    run = api.failAgentImageRequest(run, 'task', 'attempt', 'request', 'provider-rejected', 5, error); assert.equal(receipt(run).status, 'unknown');
  });
  await test('已有远端任务ID或已知响应后即使有拒绝Error也保持unknown', () => {
    for (const state of ['accepted', 'received', 'receiving']) {
      let run = api.appendAgentImageRequest(submitted(), 'task', 'attempt', descriptor, 'request');
      if (state === 'accepted') run = api.recordAgentImageProviderTasks(run, 'task', 'attempt', 'request', ['provider-task']);
      else if (state === 'received') run = api.recordAgentImageResponse(run, 'task', 'attempt', 'request', 1);
      else run = api.recordAgentImageProgress(run, 'task', 'attempt', 'request', 1, false);
      run = api.failAgentImageRequest(run, 'task', 'attempt', 'request', 'provider-rejected', 5, createError(400));
      assert.equal(receipt(run).status, 'unknown'); assert.equal(api.agentCallCount(run), 1);
      assert.throws(() => api.appendAgentImageRequest(run, 'task', 'attempt', descriptor, 'next'));
    }
  });
  await test('同步明确拒绝仅沿现有maxRetries返工一次，旧记录和费用不退还', async () => {
    const { run, calls } = await schedulerHost('success-second', { maxRetries: 1 });
    assert.equal(calls, 2); assert.equal(run.tasks[0].attempts.length, 2); assert.deepEqual(run.tasks[0].attempts.map(a => a.status), ['failed', 'done']);
    assert.equal(run.tasks[0].status, 'succeeded'); assert.equal(api.agentCallCount(run), 2); assert.equal(api.agentReservedCost(run), 2);
  });
  await test('同attempt已有成功图片再遇拒绝不得重做整批，原产物和两笔费用保留', async () => {
    const { run, calls, posts } = await schedulerHost(() => createError(400), { maxRetries: 1 }, { mixed: true });
    assert.equal(calls, 1); assert.equal(posts, 2); assert.equal(run.tasks[0].attempts.length, 1); assert.equal(run.tasks[0].status, 'needs_review');
    const attempt = run.tasks[0].attempts[0]; assert.equal(attempt.status, 'unknown'); assert.deepEqual(attempt.imageRequests.map(r => r.status), ['done', 'failed']);
    assert.deepEqual(attempt.assetIds, ['asset-1-first']); assert.equal(api.agentCallCount(run), 2); assert.equal(api.agentReservedCost(run), 2);
  });
  await test('连续明确拒绝不超过原maxRetries+1及maxCalls，0重试仍只提交一次', async () => {
    for (const limits of [{ maxRetries: 1 }, { maxRetries: 0 }, { maxRetries: 1, maxCalls: 1 }]) {
      const { run, calls } = await schedulerHost(() => createError(400), limits);
      const expected = limits.maxRetries === 0 || limits.maxCalls === 1 ? 1 : 2;
      assert.equal(calls, expected); assert.equal(run.tasks[0].attempts.length, expected); assert.equal(api.agentCallCount(run), expected); assert.equal(api.agentReservedCost(run), expected);
      assert.ok(run.tasks[0].attempts.every(a => a.status === 'failed' && a.imageRequests[0].status === 'failed'));
      assert.equal(run.limits.maxRetries, limits.maxRetries); assert.equal(run.limits.maxCalls, limits.maxCalls ?? 12);
    }
  });
  await test('真实总控能读取明确拒绝并调用一次模型，未知提交仍在模型调用前停止', async () => {
    const definite = await schedulerHost(() => createError(400), { maxRetries: 0 });
    assert.equal(definite.calls, 1); assert.equal(definite.run.tasks[0].attempts[0].status, 'failed');
    const known = goalSupervisorHost(definite.run);
    await api.runAgentGoalSupervisor(known.ports, new AbortController().signal);
    assert.equal(known.calls.length, 1, '明确未受理的failed应越过真实总控pending守门');
    assert.equal(known.get().goalSupervisor.phase, 'waiting_user'); assert.equal(known.get().goalSupervisor.stopReason, '等待关键用户答案');
    assert.doesNotMatch(known.get().goalSupervisor.stopReason, /未知提交结果/);
    assert.match(known.calls[0].user, /negative_prompt/, '真实总控必须收到本轮具体拒绝原因');
    assert.equal(known.get().tasks[0].attempts[0].status, 'failed'); assert.equal(receipt(known.get()).status, 'failed');
    assert.equal(api.agentCallCount(known.get()), 2, '生图拒绝和一次总控均沿原预算计数');

    const uncertain = await schedulerHost(() => Error('网络超时，结果未知'), { maxRetries: 0 });
    assert.equal(uncertain.calls, 1); assert.equal(uncertain.run.tasks[0].attempts[0].status, 'unknown');
    const unknown = goalSupervisorHost(uncertain.run);
    await api.runAgentGoalSupervisor(unknown.ports, new AbortController().signal);
    assert.equal(unknown.calls.length, 0); assert.equal(unknown.get().goalSupervisor.phase, 'stopped');
    assert.equal(unknown.get().goalSupervisor.stopReason, api.AGENT_GOAL_PENDING_RECEIPT_STOP_REASON);
    assert.match(unknown.get().goalSupervisor.stopReason, /未知提交结果/);
    assert.equal(unknown.get().tasks[0].attempts[0].status, 'unknown'); assert.equal(receipt(unknown.get()).status, 'unknown');
    assert.equal(api.agentCallCount(unknown.get()), 1, '未知提交只保留原占位，不新增总控或生图调用');
  });
  await test('网络/超时/取消/5xx/2xx解析下载失败/异步失败均不触发返工', async () => {
    for (const message of ['网络连接中断', 'timeout', '已取消', 'HTTP 500', 'HTTP 408', 'HTTP 409', 'HTTP 429', '200响应解析失败', '下载图片失败 404', '原图片异步任务失败，已保留原ID，不重投', 'content_policy safety rejected']) {
      const { run, calls } = await schedulerHost(() => Error(message), { maxRetries: 1 });
      assert.equal(calls, 1, message); assert.equal(run.tasks[0].status, 'needs_review', message); assert.equal(run.tasks[0].attempts[0].status, 'unknown', message); assert.equal(receipt(run).status, 'unknown', message);
    }
  });
  await test('严格singleSubmit拒绝不会在生成层重试或切换备用模型', async () => {
    let calls = 0; const error = createError(400);
    await assert.rejects(api.runGenWithFallback('image', { id: 'p', model: 'm', protocol: 'openai' }, undefined, async () => { calls++; throw error; }, { singleSubmit: true }), e => e === error);
    assert.equal(calls, 1);
  });
  await test('明确内容审核拒绝和原文含结果未知均展示真实中文原因，纯未知仍保守暂停', async () => {
    for (const body of [jsonBody, { error: { type: 'invalid_request_error', code: 'content_policy_violation', message: '内容审核拒绝，结果未知' } }]) {
      const error = createError(400, JSON.stringify(body), '生图请求失败（400）：' + body.error.message + ' 结果未知');
      const classified = await bridgeHost(await runnerHost(error)), shown = api.agentStopMessage(classified.error);
      assert.equal(classified.status, 'failed'); assert.equal(shown, api.getImageRequestRejection(error).reason.split('。')[0] + '。');
      assert.doesNotMatch(shown, /结果未知|暂停|尚未确认|需要核对/);
    }
    assert.match(api.agentStopMessage('结果未知，原请求待核对'), /有一次操作的结果尚未确认/);
  });
  const result = { tests, pass: tests.filter(t => t.status === 'PASS').length, fail: tests.filter(t => t.status === 'FAIL').length, realNetworkCalls: 0, newModelCalls: 0, appConnections: 0 };
  const out = path.join(agentEvidenceDir('definite-rejection'), 'result.json'); await fs.writeFile(out, JSON.stringify(result, null, 2)); console.log(JSON.stringify({ ...result, out })); if (result.fail) process.exitCode = 1;
} finally { globalThis.fetch = originalFetch; delete globalThis.__imageRejectionQA; await fs.rm(dir, { recursive: true, force: true }); }
