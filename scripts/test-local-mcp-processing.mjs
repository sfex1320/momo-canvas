// 真实 MCP 任务/工具链，隔离画布、节点执行与 SeedVR2 可用性检查。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const mark = label => { if (process.env.MOMO_QA_VERBOSE) console.log(`MCP 测试阶段：${label}`); };
const listeners = new Set();
const q = { seq: 0, runs: 0, checks: 0, available: true, settings: { comfy: { host: 'http://127.0.0.1:1909' }, mcp: { localServer: { enabled: true }, servers: [] }, models: { providers: [], defaults: {} } } };
const board = { activeId: 'b', boards: { b: { meta: { name: '测试' } } }, nodes: [
  { id: 'source', type: 'image', position: { x: 0, y: 0 }, data: { src: 'C:/input.png' } },
  { id: 'words', type: 'prompt', position: { x: 0, y: 0 }, data: { text: '文字' } },
  { id: 'movie', type: 'video', position: { x: 0, y: 0 }, data: { src: 'C:/video.mp4' } },
  { id: 'text-only-comfy', type: 'comfy', position: { x: 0, y: 0 }, data: { status: 'done', textOut: '只有文字', results: [] } },
  { id: 'slides-only', type: 'ecomImage', position: { x: 0, y: 0 }, data: { slides: [{ img: 'C:/preview.png' }] } },
], edges: [], insertFragment(nodes, edges) { this.nodes.push(...nodes); this.edges.push(...edges); } };
q.board = { getState: () => board, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
globalThis.__processingQa = q;
const mocks = {
  '../agentRuntime/canvasBridge': 'export const readAgentBridgeState=async()=>({});',
  '../stores/boardStore': 'export const useBoard=globalThis.__processingQa.board;export const defaultData=k=>k==="enhanceLocal"?{status:"idle",preset:"balanced",target:"4k",tileSize:0,detailStrength:0,contentMode:"auto",outputFormat:"png"}:k==="vectorize"?{status:"idle",preset:"auto",colorMode:"auto",hierarchical:"stacked",colorPrecision:0,filterSpeckle:0,pathPrecision:2,geometry:false}:{};export const wouldCycle=()=>false;',
  '../stores/settingsStore': 'export const useSettings={getState:()=>({settings:globalThis.__processingQa.settings}),subscribe:()=>()=>{}};export const resolveModelCard=()=>({id:"p",model:"m"});',
  '../stores/directorStore': 'export const useDirector={getState:()=>({projects:[],getById:()=>undefined})};',
  '../stores/comfyStore': 'export const useComfy={getState:()=>({templates:globalThis.__processingQa.templates??[]}),subscribe:()=>()=>{}};',
  '../stores/uiStore': 'export const useUi={getState:()=>({directorProjectId:undefined}),subscribe:()=>()=>{}};export const toast=()=>{};',
  '../capability': 'export const getCapability=()=>undefined;export const executeCapability=async()=>({kind:"done"});',
  '../capability/builtin': '',
  '../runControl': 'export const useRunTasks={getState:()=>({tasks:{}})};',
  '../canvasTask/runnerPolicy': 'export const hasCanvasNodeFlight=()=>false;',
  '../enhanceSeedvr': 'export const checkSeedvrAvailability=async()=>{const q=globalThis.__processingQa;q.checks++;if(q.checkHook)await q.checkHook();return q.available?{ok:true,models:{dit:["dit"],vae:["vae"]}}:{ok:false,message:"ComfyUI 离线"};};',
  '../runner': 'export const RUNNABLE_KINDS=["imageGen","videoGen","comfy","enhanceLocal","vectorize"];export const orderedInEdges=(id,nodes,edges)=>edges.filter(e=>e.target===id);export const flowRunNodeIds=id=>globalThis.__processingQa.flowIds??[id];export const runFlow=async(id,signal,guard)=>{const q=globalThis.__processingQa;q.runs++;for(const current of q.flowIds??[id]){guard.beforeNode(current);const n=q.board.getState().nodes.find(n=>n.id===current);if(q.beforeOutput)await q.beforeOutput(n,signal);if(q.blocked&&n.type==="enhanceLocal"){Object.assign(n.data,{status:"idle",blockedReason:q.blocked,report:"blocked"});for(const fn of q.listeners)fn(q.board.getState());guard.afterNode(current);return false;}Object.assign(n.data,n.type==="enhanceLocal"?{status:"done",result:"C:/large.png",resultW:3840,resultH:2160,report:"本地处理",reportDetail:"处理完成",fidelityScore:98,qualityGate:"passed",productionReady:true,timedOut:false}:n.type==="vectorize"?{status:"done",result:"C:/result.svg",svg:"<svg></svg>",resultW:800,resultH:600,pathCount:12,report:"12 条路径",qualityScore:91}: {status:"done",results:["C:/generated.png"]});for(const fn of q.listeners)fn(q.board.getState());guard.afterNode(current);if(signal.aborted)return false;}return true;};',
  '../utils': 'export const uid=()=>String(++globalThis.__processingQa.seq);export const isTauri=false;',
  '../errorText': 'export const compactError=e=>String(e?.message??e);',
  '../services/assetFiles': 'export const localAssetPath=s=>/^[A-Z]:[\\\\/]/i.test(s)?s:null;',
};
q.listeners = listeners;
const dir = await mkdtemp(join(tmpdir(), 'momo-mcp-processing-'));
try {
  mark('打包真实工具模块');
  const built = await build({ entryPoints: [resolve('src/core/localMcp/tools.ts')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', plugins: [{ name: '隔离', setup(b) { b.onResolve({ filter: /.*/ }, a => /[\\/]localMcp[\\/]/.test(a.importer) && Object.hasOwn(mocks, a.path) ? { path: a.path, namespace: 'mock' } : undefined); b.onLoad({ filter: /.*/, namespace: 'mock' }, a => ({ contents: mocks[a.path], loader: 'js' })); } }] });
  mark('工作流提交和字段校验');
  const file = join(dir, 'tools.cjs'); await writeFile(file, built.outputFiles[0].contents); const m = require(file);
  const call = (name, args = {}) => m.handleLocalMcpTool(name, args);
  const submit = args => call('momo_submit_task', { capability: 'canvas.create_workflow', args });
  const one = (kind, data = {}, from = 'source') => ({ nodes: [{ key: 'new_node', kind, data }], edges: from ? [{ from, to: 'new_node' }] : [] });
  const assertRejected = async (args, message) => { const r = await submit(args); assert.equal(r.isError, true, message); return r.content[0].text; };

  for (const [kind, data] of [
    ['enhanceLocal', { engine: 'local', target: { longEdge: 2048 }, contentMode: 'poster', preset: 'balanced', outputFormat: 'png' }],
    ['enhanceLocal', { engine: 'vector', target: { mode: 'print', wMm: 100, hMm: 200, dpi: 300 }, vectorColorCount: 16 }],
    ['enhanceLocal', { engine: 'seedvr', seedvrDitModel: 'dit', target: '8k' }],
    ['vectorize', { preset: 'flat', flatColors: 24, colorMode: 'color', hierarchical: 'cutout', colorPrecision: 6, filterSpeckle: 2, pathPrecision: 3, geometry: true, quality: 'high-fidelity', exportWidthMm: 200, exportScale: 4 }],
  ]) {
    const draft = await submit(one(kind, data)); assert.equal(draft.isError, undefined, `${kind}: ${JSON.stringify(draft)}`); assert.equal(draft.structuredContent.status, 'awaiting_review');
    await m.approveLocalTask(draft.structuredContent.taskId); const done = await call('momo_task_get', { taskId: draft.structuredContent.taskId }); assert.equal(done.structuredContent.status, 'done');
    assert.deepEqual(board.nodes.at(-1).data, { ...board.nodes.at(-1).data, ...data });
  }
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
  const paid = board.nodes.find(n => n.type === 'enhanceLocal'); paid.data.engine = 'model';
  mark('付费与 SeedVR2 保护');
  const paidRun = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } }); assert.equal(paidRun.isError, true); assert.match(paidRun.content[0].text, /付费方式需在 MOMO 内手动运行/);
  const vector = board.nodes.find(n => n.type === 'vectorize'); q.flowIds = [paid.id, vector.id];
  const paidUpstream = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: vector.id } }); assert.equal(paidUpstream.isError, true, '付费上游不能借矢量节点运行'); q.flowIds = undefined;
  paid.data.engine = 'seedvr'; q.available = false;
  const seed = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } }); const previous = q.runs;
  await m.approveLocalTask(seed.structuredContent.taskId); const failed = (await call('momo_task_get', { taskId: seed.structuredContent.taskId })).structuredContent;
  assert.equal(failed.status, 'error'); assert.match(failed.error, /ComfyUI 离线/); assert.equal(q.runs, previous); assert.equal(q.checks, 1);
  q.available = true; const ready = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } }); await m.approveLocalTask(ready.structuredContent.taskId); assert.equal((await call('momo_task_get', { taskId: ready.structuredContent.taskId })).structuredContent.status, 'done');
  const selectedModel = paid.data.seedvrDitModel; paid.data.seedvrDitModel = 'missing';
  const wrongModel = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } }); const oldRuns = q.runs;
  await m.approveLocalTask(wrongModel.structuredContent.taskId); assert.match((await call('momo_task_get', { taskId: wrongModel.structuredContent.taskId })).structuredContent.error, /模型不可用/); assert.equal(q.runs, oldRuns);
  paid.data.seedvrDitModel = selectedModel;
  const changedHost = await call('momo_submit_task', { capability: 'canvas.run_node', args: { nodeId: paid.id } });
  q.checkHook = async () => { q.settings.comfy.host = 'http://127.0.0.1:1908'; };
  await m.approveLocalTask(changedHost.structuredContent.taskId); assert.match((await call('momo_task_get', { taskId: changedHost.structuredContent.taskId })).structuredContent.error, /地址已变化/); assert.equal(q.runs, oldRuns);
  q.checkHook = undefined; q.settings.comfy.host = 'http://127.0.0.1:1909'; paid.data.engine = 'local';
  mark('运行输出字段不取消');
  for (const [key, value] of Object.entries({ resultEngine: 'local', modelLocalUsed: false, hybridMaskPreview: 'data:image/png;base64,AAAA', hybridUsedLocal: false })) {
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
  console.log('通过：本机 MCP 免费放大/矢量提交、严格校验、上游保护、付费拦截、SeedVR2 预检及实际输出查询。');
} finally { await rm(dir, { recursive: true, force: true }); delete globalThis.__processingQa; }
