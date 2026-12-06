// 真实 MCP 任务/工具链，隔离画布、节点执行与 SeedVR2 可用性检查。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const ts = require('typescript');
// 只读选模接真实函数，继续隔离真实本地模型状态与所有执行边界。
const settingsSource = ts.createSourceFile('settingsStore.ts', await readFile(resolve('src/core/stores/settingsStore.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
const settingsHelpers = ['injectLocalGgufProviders', 'flattenCard', 'providersOfRole'].map(name => {
  const node = settingsSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert(node, `缺少真实设置只读函数 ${name}`); return node.getText(settingsSource);
}).join('\n');
const settingsReadOnly = `import {isMockProvider} from ${JSON.stringify(resolve('src/core/mockProviderPolicy.ts').replaceAll('\\', '/'))};import {flattenModelCard} from ${JSON.stringify(resolve('src/core/modelCards.ts').replaceAll('\\', '/'))};const useLocalGguf={getState:()=>({models:[]})},useLocalAsr={getState:()=>({status:undefined})},LOCAL_GGUF_PROVIDER_ID="local-gguf";${ts.transpile(settingsHelpers, {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})}`;
const mark = label => { if (process.env.MOMO_QA_VERBOSE) console.log(`MCP 测试阶段：${label}`); };
const listeners = new Set();
const q = { seq: 0, runs: 0, checks: 0, available: true, settings: { comfy: { host: 'http://127.0.0.1:1909' }, mcp: { localServer: { enabled: true }, servers: [] }, models: { providers: [], defaults: {} } } };
const board = { activeId: 'b', boards: { b: { meta: { name: '测试' } } }, nodes: [
  { id: 'source', type: 'image', position: { x: 0, y: 0 }, data: { src: 'C:/input.png' } },
  { id: 'words', type: 'prompt', position: { x: 0, y: 0 }, data: { text: '文字' } },
  { id: 'movie', type: 'video', position: { x: 0, y: 0 }, data: { src: 'C:/video.mp4' } },
  { id: 'text-only-comfy', type: 'comfy', position: { x: 0, y: 0 }, data: { status: 'done', textOut: '只有文字', results: [] } },
  { id: 'slides-only', type: 'ecomImage', position: { x: 0, y: 0 }, data: { slides: [{ img: 'C:/preview.png' }] } },
], edges: [], insertFragment(nodes, edges) { this.nodes.push(...nodes); this.edges.push(...edges); }, updateData(id, patch) { Object.assign(this.nodes.find(n => n.id === id).data, patch); for (const fn of listeners) fn(this); } };
q.board = { getState: () => board, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
globalThis.__processingQa = q;
const mocks = {
  '../agentRuntime/canvasBridge': 'export const readAgentBridgeState=async()=>({});',
  '../stores/boardStore': 'export const useBoard=globalThis.__processingQa.board;export const defaultData=k=>k==="enhanceLocal"?{status:"idle",preset:"balanced",target:"4k",tileSize:0,detailStrength:0,contentMode:"auto",outputFormat:"png"}:k==="vectorize"?{status:"idle",preset:"auto",colorMode:"auto",hierarchical:"stacked",colorPrecision:0,filterSpeckle:0,pathPrecision:2,geometry:false}:{};export const wouldCycle=()=>false;',
  '../stores/settingsStore': 'export const useSettings={getState:()=>({settings:globalThis.__processingQa.settings}),subscribe:()=>()=>{}};export const resolveModelCard=()=>({id:"p",model:"m",name:"测试服务"});',
  '../stores/directorStore': 'export const useDirector={getState:()=>({projects:[],getById:()=>undefined})};',
  '../stores/comfyStore': 'export const useComfy={getState:()=>({templates:globalThis.__processingQa.templates??[]}),subscribe:()=>()=>{}};',
  '../stores/uiStore': 'export const useUi={getState:()=>({directorProjectId:undefined}),subscribe:()=>()=>{}};export const toast=()=>{};',
  '../capability': 'export const getCapability=()=>undefined;export const executeCapability=async()=>({kind:"done"});',
  '../capability/builtin': '',
  '../runControl': 'export const useRunTasks={getState:()=>({tasks:{}})};',
  '../canvasTask/runnerPolicy': 'export const hasCanvasNodeFlight=()=>!!globalThis.__processingQa.inFlight;',
  '../enhanceSeedvr': 'export const checkSeedvrAvailability=async()=>{const q=globalThis.__processingQa;q.checks++;if(q.checkHook)await q.checkHook();return q.available?{ok:true,models:{dit:["dit"],vae:["vae"]}}:{ok:false,message:"ComfyUI 离线"};};',
  '../enhanceVosr': 'export const checkVosrAvailability=async({host})=>{const q=globalThis.__processingQa;q.vosrHost=host;q.vosrChecks=(q.vosrChecks??0)+1;if(q.checkHook)await q.checkHook();return q.available?{ok:true}:{ok:false,message:"VOSR 2.0 缺少插件权重"};};',
  '../agentRuntime/derivedNodeHost': 'export const assertAgentNewDerivedAvailable=async(kind)=>{const q=globalThis.__processingQa;q.envChecks=(q.envChecks??0)+1;if(kind==="imageEdit"&&q.samAvailable===false)throw Error("本机 SAM/Python 暂不可用");if(kind==="videoEnhance"&&q.videoAvailable===false)throw Error("视频放大暂不可用：ComfyUI 离线");};',
  '../runner': 'export const collectUpstream=()=>({images:["C:/input.png"],videos:["C:/video.mp4"]});export const runCanvasTaskNode=async(id)=>{const q=globalThis.__processingQa;const n=q.board.getState().nodes.find(n=>n.id===id);q.strictRuns=(q.strictRuns??0)+1;Object.assign(n.data,{status:"done",resultUrl:"C:/video-out.mp4",resultW:1280,resultH:720,report:"Agent 视频放大",productionReady:q.missingCheck?undefined:!q.badOutput});for(const fn of q.listeners)fn(q.board.getState());return {status:"done",outputs:[n.data.resultUrl]};};export const RUNNABLE_KINDS=["imageGen","videoGen","comfy","enhanceLocal","vectorize","imageEdit","videoEnhance"];export const orderedInEdges=(id,nodes,edges)=>edges.filter(e=>e.target===id);export const flowRunNodeIds=id=>globalThis.__processingQa.flowIds??[id];export const runFlow=async(id,signal,guard)=>{const q=globalThis.__processingQa;q.runs++;if(q.beforeStart)await q.beforeStart();for(const current of q.flowIds??[id]){guard.beforeNode(current);const n=q.board.getState().nodes.find(n=>n.id===current);if(q.beforeOutput)await q.beforeOutput(n,signal);if(q.failure&&n.type==="imageEdit"){Object.assign(n.data,{status:"error",error:q.failure});for(const fn of q.listeners)fn(q.board.getState());guard.afterNode(current);return false;}if(q.blocked&&n.type==="enhanceLocal"){Object.assign(n.data,{status:"idle",blockedReason:q.blocked,report:"blocked"});for(const fn of q.listeners)fn(q.board.getState());guard.afterNode(current);return false;}if(n.type==="videoEnhance"){await guard.runNode(current,async()=>{throw Error("视频节点未走完整检查")});guard.afterNode(current);continue;}Object.assign(n.data,n.type==="enhanceLocal"?{status:"done",result:"C:/large.png",resultW:3840,resultH:2160,report:"本地处理",reportDetail:"处理完成",fidelityScore:98,qualityGate:"passed",productionReady:true,timedOut:false}:n.type==="vectorize"?{status:"done",result:"C:/result.svg",svg:"<svg></svg>",resultW:800,resultH:600,pathCount:12,report:"12 条路径",qualityScore:91}: n.type==="imageEdit"?{status:"done",result:n.data.operation==="gridSplit"?"C:/cell-1.png":"C:/edited.png",results:n.data.operation==="gridSplit"?["C:/cell-1.png","C:/cell-2.png","C:/cell-3.png","C:/cell-4.png","C:/cell-5.png","C:/cell-6.png"]:["C:/edited.png"],resultW:128,resultH:64,report:"Agent 图片编辑",productionReady:!q.badOutput}: {status:"done",results:["C:/generated.png"]});for(const fn of q.listeners)fn(q.board.getState());guard.afterNode(current);if(signal.aborted)return false;}return true;};',
  '../utils': 'export const uid=()=>String(++globalThis.__processingQa.seq);export const isTauri=false;',
  '../errorText': 'export const compactError=e=>String(e?.message??e);',
  '../services/assetFiles': 'export const localAssetPath=s=>/^[A-Z]:[\\\\/]/i.test(s)?s:null;',
};
q.listeners = listeners;
mocks['../stores/settingsStore'] += settingsReadOnly;
const dir = await mkdtemp(join(tmpdir(), 'momo-mcp-processing-'));
try {
  mark('打包真实工具模块');
  const built = await build({ entryPoints: [resolve('src/core/localMcp/tools.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '隔离', setup(b) { b.onResolve({ filter: /.*/ }, a => /[\\/]localMcp[\\/]/.test(a.importer) && Object.hasOwn(mocks, a.path) ? { path: a.path, namespace: 'mock' } : undefined); b.onLoad({ filter: /.*/, namespace: 'mock' }, a => ({ contents: mocks[a.path], loader: 'js', resolveDir: resolve('.') })); } }] });
  mark('工作流提交和字段校验');
  const file = join(dir, 'tools.cjs'); await writeFile(file, built.outputFiles[0].contents); const m = require(file);
  const call = (name, args = {}) => m.handleLocalMcpTool(name, args);
  const submit = args => call('momo_submit_task', { capability: 'canvas.create_workflow', args });
  const one = (kind, data = {}, from = 'source') => ({ nodes: [{ key: 'new_node', kind, data }], edges: from ? [{ from, to: 'new_node' }] : [] });
  const assertRejected = async (args, message) => { const r = await submit(args); assert.equal(r.isError, true, message); return r.content[0].text; };

  // 登记表校验同样约束 MCP：不能接受参数非法或错误类型的来源。
  const newNodes = [];
  for (const [kind, data, source] of [
    ['imageEdit', { operation: 'crop', aspect: '1:1', anchor: 'center' }, 'source'],
    ['imageEdit', { operation: 'resize', width: 128, height: 64 }, 'source'],
    ['imageEdit', { operation: 'gridSplit', rows: 2, cols: 3 }, 'source'],
    ['imageEdit', { operation: 'cutout', keyword: '猫' }, 'source'],
    ['videoEnhance', { resolution: 720, batchSize: 5, keepAudio: true }, 'movie'],
  ]) {
    const created = await submit(one(kind, data, source));
    assert.equal(created.isError, undefined, kind + '/' + data.operation + ': ' + JSON.stringify(created));
    assert.equal(created.structuredContent.status, 'awaiting_review');
    await m.approveLocalTask(created.structuredContent.taskId);
    assert.equal((await call('momo_task_get', { taskId: created.structuredContent.taskId })).structuredContent.status, 'done');
    newNodes.push(board.nodes.at(-1));
  }
  for (const data of [
    { operation: 'crop', aspect: '0:1' },
    { operation: 'resize', width: 4, height: 64 },
    { operation: 'gridSplit', rows: 2, cols: 7 },
    { operation: 'cutout', keyword: '' },
    { operation: 'cutout', keyword: '猫', modelId: 'missing' },
    { operation: 'cutout', keyword: '猫', arbitrary: 1 },
    { operation: 'hybrid', target: '4k', userQuote: '分区放大' },
  ]) await assertRejected(one('imageEdit', data));
  for (const data of [{ resolution: 721 }, { batchSize: 2 }, { keepAudio: false }, { unknown: true }])
    await assertRejected(one('videoEnhance', data, 'movie'));
  await assertRejected(one('imageEdit', { operation: 'resize', longEdge: 1024 }, 'movie'));
  await assertRejected(one('videoEnhance', {}, 'source'));

  for (const [kind, data] of [
    ['enhanceLocal', { engine: 'local', target: { longEdge: 2048 }, contentMode: 'poster', preset: 'balanced', outputFormat: 'png' }],
    ['enhanceLocal', { engine: 'vector', target: { mode: 'print', wMm: 100, hMm: 200, dpi: 300 }, vectorColorCount: 16 }],
    ['enhanceLocal', { engine: 'vosr', target: { longEdge: 2048 }, outputFormat: 'png', skinTexture: 'medium', skinTextureStrength: 0.65 }],
    ['enhanceLocal', { engine: 'vosr', target: '4k', skinTexture: 'light', skinTextureStrength: 0 }],
    ['enhanceLocal', { engine: 'vosr', target: '4k', skinTexture: 'off', skinTextureStrength: 1 }],
    ['vectorize', { preset: 'flat', flatColors: 24, colorMode: 'color', hierarchical: 'cutout', colorPrecision: 6, filterSpeckle: 2, pathPrecision: 3, geometry: true, quality: 'high-fidelity', exportWidthMm: 200, exportScale: 4 }],
  ]) {
    const draft = await submit(one(kind, data)); assert.equal(draft.isError, undefined, `${kind}: ${JSON.stringify(draft)}`); assert.equal(draft.structuredContent.status, 'awaiting_review');
    await m.approveLocalTask(draft.structuredContent.taskId); const done = await call('momo_task_get', { taskId: draft.structuredContent.taskId }); assert.equal(done.structuredContent.status, 'done');
    assert.deepEqual(board.nodes.at(-1).data, { ...board.nodes.at(-1).data, ...data });
  }
  for (const engine of [undefined, 'local', 'vector', 'model']) {
    for (const data of [{ skinTexture: 'off' }, { skinTexture: 'light' }, { skinTextureStrength: 0.8 }])
      assert.match(await assertRejected(one('enhanceLocal', { ...(engine === undefined ? {} : { engine }), ...data })), /皮肤质感.*VOSR/);
  }
  for (const skinTextureStrength of [-0.1, 1.1, NaN, Infinity, '0.8', null])
    await assertRejected(one('enhanceLocal', { engine: 'vosr', skinTextureStrength }));
  await assertRejected(one('enhanceLocal', { engine: 'vosr', skinTexture: 'strong' }));
  for (const kind of ['enhanceLocal', 'vectorize']) {
    await assertRejected(one(kind, {}, null), `${kind} 缺少上游必须拒绝`);
    await assertRejected(one(kind, {}, 'words'), `${kind} 不能把文字当图片`);
    await assertRejected(one(kind, {}, 'movie'), `${kind} 不能把视频当图片`);
    await assertRejected(one(kind, {}, 'text-only-comfy'), `${kind} 不能把纯文字 ComfyUI 当图片`);
    await assertRejected(one(kind, {}, 'slides-only'), `${kind} 不能把下游不可读取的电商切片预览当图片`);
    await assertRejected(one(kind, { arbitrary: 1 }), `${kind} 未知字段必须拒绝`);
  }
  assert.match(await assertRejected(one('enhanceLocal', { engine: 'model' })), /付费方式需在 MOMO 内手动运行/);
  for (const data of [{ engine: 'wrong' }, { target: { longEdge: 0 } }, { target: { longEdge: 2048, unknown: 1 } }, { contentMode: 'video' }, { detailStrength: '20' }]) await assertRejected(one('enhanceLocal', data));
  for (const data of [{ preset: 'invalid' }, { geometry: 1 }, { colorPrecision: 11 }, { flatColors: 65 }, { exportScale: 3 }]) await assertRejected(one('vectorize', data));
  const generated = await submit({ nodes: [{ key: 'gen', kind: 'imageGen', data: {} }, { key: 'enh', kind: 'enhanceLocal', data: {} }, { key: 'vec', kind: 'vectorize', data: {} }], edges: [{ from: 'gen', to: 'enh' }, { from: 'enh', to: 'vec' }] });
  assert.equal(generated.isError, undefined, '生成图及放大结果可依次作为上游');
  await m.approveLocalTask(generated.structuredContent.taskId);

  mark('新处理能力运行与失败保护');
  for (const node of newNodes) {
    const key = 'new-run-' + (node.data.operation ?? node.type);
    const args = { capability: 'canvas.run_node', args: { nodeId: node.id }, requestId: key };
    const run = await call('momo_submit_task', args);
    assert.equal(run.structuredContent?.status, 'awaiting_review', JSON.stringify(run));
    if (node.data.operation === 'cutout') { assert.match(run.structuredContent.review, /最多调用一次.*费用可能未知/); assert.match(run.structuredContent.review, /测试服务 · m/); }
    assert.equal((await call('momo_submit_task', args)).structuredContent.taskId, run.structuredContent.taskId);
    await m.approveLocalTask(run.structuredContent.taskId);
    const result = (await call('momo_task_get', { taskId: run.structuredContent.taskId })).structuredContent;
    assert.equal(result.status, 'done', JSON.stringify(result));
    assert.equal(result.result.productionReady, true);
    assert.ok(result.result.report.includes('Agent'));
    if (node.type === 'videoEnhance') { assert.deepEqual(result.result.videos, ['C:/video-out.mp4']); assert.ok(Number.isFinite(node.data.elapsedMs) && node.data.elapsedMs >= 0, '视频结果应显示本次处理用时'); }
    else if (node.data.operation === 'gridSplit') assert.deepEqual(result.result.images, ['C:/cell-1.png','C:/cell-2.png','C:/cell-3.png','C:/cell-4.png','C:/cell-5.png','C:/cell-6.png'], '切图返回全部文件且保持顺序');
    else assert.deepEqual(result.result.images, ['C:/edited.png']);
  }
  const cutout = newNodes.find(n => n.data.operation === 'cutout');
  const video = newNodes.find(n => n.type === 'videoEnhance');
  // 提交时不需要跑抠图，审阅前新增未完成上游不能绕过费用提示。
  q.flowIds = [video.id];
  const changedChain = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: video.id } });
  assert.ok(!changedChain.structuredContent.review.includes('识图对话模型'));
  q.flowIds = [cutout.id, video.id];
  const chainRuns = q.runs;
  await m.approveLocalTask(changedChain.structuredContent.taskId);
  const chainResult = (await call('momo_task_get', { taskId: changedChain.structuredContent.taskId })).structuredContent;
  assert.equal(chainResult.status, 'error'); assert.match(chainResult.error, /需要运行的节点已变化/);
  assert.equal(q.runs, chainRuns, '未经审阅的识图调用不得发生'); q.flowIds = undefined;
  q.flowIds = [video.id];
  const race = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: video.id } });
  q.beforeStart = async () => { q.flowIds = [cutout.id, video.id]; };
  q.beforeOutput = async () => { throw Error('未经审阅的节点不能开始'); };
  await m.approveLocalTask(race.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: race.structuredContent.taskId })).structuredContent.error, /需要运行的节点已变化/);
  q.flowIds = undefined; q.beforeStart = undefined; q.beforeOutput = undefined;
  // 在 beforeNode 后模拟用户的手动任务入队；外部任务不能认领它。
  const competing = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: video.id } });
  const strictBefore = q.strictRuns;
  q.beforeOutput = async () => { q.inFlight = true; };
  await m.approveLocalTask(competing.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: competing.structuredContent.taskId })).structuredContent.error, /已有运行或排队任务/);
  assert.equal(q.strictRuns, strictBefore, '不能观察并冒充用户的手动任务');
  q.inFlight = false; q.beforeOutput = undefined;
  q.samAvailable = false;
  const sam = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: cutout.id } });
  const samRuns = q.runs;
  await m.approveLocalTask(sam.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: sam.structuredContent.taskId })).structuredContent.error, /SAM.Python/);
  assert.equal(q.runs, samRuns, '环境不可用时不能调用识图模型');
  q.samAvailable = true;
  q.videoAvailable = false;
  const unavailable = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: video.id } });
  const videoRuns = q.runs;
  await m.approveLocalTask(unavailable.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: unavailable.structuredContent.taskId })).structuredContent.error, /ComfyUI/);
  assert.equal(q.runs, videoRuns, '视频环境不可用时不能提交任务');
  q.videoAvailable = true;
  for (const failure of ['识图模型拒绝请求', '识图请求超时，结果未知']) {
    const request = { capability: 'canvas.run_node', args: { nodeId: cutout.id }, requestId: 'failed-' + failure };
    const attempted = await call('momo_submit_task', request); const before = q.runs;
    q.failure = failure; await m.approveLocalTask(attempted.structuredContent.taskId); q.failure = undefined;
    const failed = (await call('momo_task_get', { taskId: attempted.structuredContent.taskId })).structuredContent;
    assert.equal(failed.status, 'error'); assert.ok(failed.error.includes(failure));
    assert.equal(q.runs, before + 1, '识图失败不应自动重试');
    const duplicate = await call('momo_submit_task', request);
    assert.equal(duplicate.structuredContent.taskId, attempted.structuredContent.taskId);
    await m.approveLocalTask(duplicate.structuredContent.taskId);
    assert.equal(q.runs, before + 1, '同 requestId 的未知结果不能重投');
  }
  q.badOutput = true;
  const bad = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: video.id } });
  await m.approveLocalTask(bad.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: bad.structuredContent.taskId })).structuredContent.error, /未通过检查/);
  assert.equal(video.data.resultUrl, 'C:/video-out.mp4', '不合格的实际产物应保留待检查');
  q.badOutput = false;
  q.missingCheck = true;
  const unchecked = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: video.id } });
  await m.approveLocalTask(unchecked.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: unchecked.structuredContent.taskId })).structuredContent.error, /未通过检查/, '缺少检查结果不能视为合格');
  q.missingCheck = false;
  const newChangedInput = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: cutout.id } });
  q.beforeOutput = async node => { node.data.keyword = '狗'; for (const fn of listeners) fn(board); };
  await m.approveLocalTask(newChangedInput.structuredContent.taskId);
  assert.equal((await call('momo_task_get', { taskId: newChangedInput.structuredContent.taskId })).structuredContent.status, 'cancelled');
  q.beforeOutput = undefined; cutout.data.keyword = '猫';
  q.flowIds = [cutout.id, cutout.id];
  const double = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: cutout.id } });
  assert.equal(double.isError, true); assert.match(double.content[0].text, /最多允许一次抠图/);
  q.flowIds = undefined;

  mark('运行与结果查询');
  for (const kind of ['enhanceLocal', 'vectorize']) {
    const node = board.nodes.find(n => n.type === kind); const run = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: node.id }, requestId: `run-${kind}` });
    assert.equal(run.structuredContent.status, 'awaiting_review'); const duplicate = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: node.id }, requestId: `run-${kind}` }); assert.equal(duplicate.structuredContent.taskId, run.structuredContent.taskId);
    await m.approveLocalTask(run.structuredContent.taskId); const result = (await call('momo_task_get', { taskId: run.structuredContent.taskId })).structuredContent;
    assert.equal(result.status, 'done', JSON.stringify(result));
    if (kind === 'enhanceLocal') assert.deepEqual(result.result.dimensions, { width: 3840, height: 2160 });
    else { assert.equal(result.result.svgAsset.url, 'C:/result.svg'); assert.equal(result.result.svgAsset.path, 'C:/result.svg'); assert.equal(result.result.svgAsset.pathCount, 12); assert.ok(!JSON.stringify(result).includes('<svg>')); }
  }
  const vectorUpscale = board.nodes.find(n => n.type === 'enhanceLocal' && n.data.engine === 'vector');
  const unsuitable = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: vectorUpscale.id } });
  q.blocked = '图片不适合矢量放大，建议改用本地放大'; await m.approveLocalTask(unsuitable.structuredContent.taskId); q.blocked = undefined;
  const rejected = (await call('momo_task_get', { taskId: unsuitable.structuredContent.taskId })).structuredContent;
  assert.equal(rejected.status, 'error'); assert.match(rejected.error, /图片不适合矢量放大/);
  assert.match((await call('momo_node_result', { nodeId: vectorUpscale.id })).structuredContent.blockedReason, /建议改用本地放大/);
  const downstream = board.nodes.find(n => n.type === 'vectorize'); q.flowIds = [vectorUpscale.id, downstream.id];
  const upstreamBlocked = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: downstream.id } });
  q.blocked = '图片不适合矢量放大，建议改用本地放大'; await m.approveLocalTask(upstreamBlocked.structuredContent.taskId); q.blocked = undefined; q.flowIds = undefined;
  assert.match((await call('momo_task_get', { taskId: upstreamBlocked.structuredContent.taskId })).structuredContent.error, /图片不适合矢量放大/, '上游筛查原因必须传回');
  mark('VOSR 可用性与地址变化保护');
  const vosrNode = board.nodes.find(n => n.type === 'enhanceLocal' && n.data.engine === 'vosr');
  vosrNode.data.result = 'C:/old-vosr.png';
  q.available = false;
  const vosrUnavailable = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: vosrNode.id } }), beforeVosr = q.runs;
  await m.approveLocalTask(vosrUnavailable.structuredContent.taskId);
  const vosrFailure = (await call('momo_task_get', { taskId: vosrUnavailable.structuredContent.taskId })).structuredContent;
  assert.equal(vosrFailure.status, 'error'); assert.match(vosrFailure.error, /VOSR 2.0 缺少插件权重/);
  assert.equal(q.runs, beforeVosr); assert.equal(vosrNode.data.result, 'C:/old-vosr.png');
  assert.equal(q.vosrHost, q.settings.comfy.host);
  q.available = true;
  const vosrReady = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: vosrNode.id } });
  assert.match(vosrReady.structuredContent.review, /VOSR 超分/);
  await m.approveLocalTask(vosrReady.structuredContent.taskId);
  assert.equal((await call('momo_task_get', { taskId: vosrReady.structuredContent.taskId })).structuredContent.status, 'done');
  const vosrChanged = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: vosrNode.id } }), beforeChangedVosr = q.runs;
  q.checkHook = async () => { q.settings.comfy.host = 'http://127.0.0.1:1908'; };
  await m.approveLocalTask(vosrChanged.structuredContent.taskId);
  assert.match((await call('momo_task_get', { taskId: vosrChanged.structuredContent.taskId })).structuredContent.error, /地址已变化/);
  assert.equal(q.runs, beforeChangedVosr);
  q.checkHook = undefined; q.settings.comfy.host = 'http://127.0.0.1:1909';
  const paid = board.nodes.find(n => n.type === 'enhanceLocal'); paid.data.engine = 'model';
  mark('付费与 SeedVR2 保护');
  const paidRun = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } }); assert.equal(paidRun.isError, true); assert.match(paidRun.content[0].text, /付费方式需在 MOMO 内手动运行/);
  const vector = board.nodes.find(n => n.type === 'vectorize'); q.flowIds = [paid.id, vector.id];
  const paidUpstream = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: vector.id } }); assert.equal(paidUpstream.isError, true, '付费上游不能借矢量节点运行'); q.flowIds = undefined;
  paid.data.engine = 'seedvr';const previous=q.runs,previousChecks=q.checks;
  for(const available of [false,true]){q.available=available;const seed=await call('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:paid.id}});assert.equal(seed.isError,true);assert.match(seed.content[0].text,/已下架.*vosr.*local/);}
  assert.match(await assertRejected(one('enhanceLocal',{engine:'seedvr',target:'4k'})),/已下架.*vosr.*local/);
  assert.equal(q.runs,previous);assert.equal(q.checks,previousChecks);paid.data.engine='local';
  mark('运行输出字段不取消');
  for (const [key, value] of Object.entries({ resultEngine: 'local', modelLocalUsed: false, hybridMaskPreview: 'data:image/png;base64,AAAA', hybridUsedLocal: false,
    skinTextureResult: { tier: 'light', applied: false, reason: 'no-face', message: '未检测到人脸', faceCount: 0, skinPixels: 0 } })) {
    const outputRun = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } });
    q.beforeOutput = async node => { node.data[key] = value; for (const fn of listeners) fn(board); };
    await m.approveLocalTask(outputRun.structuredContent.taskId);
    assert.equal((await call('momo_task_get', { taskId: outputRun.structuredContent.taskId })).structuredContent.status, 'done', `${key} 是运行输出，不应取消任务`);
    q.beforeOutput = undefined;
  }
  const changedInput = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } });
  mark('输入变化停止');
  q.beforeOutput = async node => { node.data.contentMode = 'photo'; for (const fn of listeners) fn(board); };
  await m.approveLocalTask(changedInput.structuredContent.taskId); assert.equal((await call('momo_task_get', { taskId: changedInput.structuredContent.taskId })).structuredContent.status, 'cancelled', '处理节点的真实输入变化必须停止任务');
  q.beforeOutput = undefined;
  console.log('通过：本机 MCP 图片编辑、视频放大、参数与环境校验、费用审阅、结果检查、防重、失败及输入变化保护。');
} finally { await rm(dir, { recursive: true, force: true }); delete globalThis.__processingQa; }
