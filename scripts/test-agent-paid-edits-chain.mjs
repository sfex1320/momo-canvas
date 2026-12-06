// 生产schema/落图/严格runner/NodeHost/PNG/请求账本/证据/调度/文件交付；仅模型和存储运输为离线桩。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
const root = process.cwd(), require = createRequire(import.meta.url), ts = require('typescript'), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-paid/edits-chain'), out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/paid/edits-chain');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true }); Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const q = globalThis.__paidEditChain = { board: undefined, assets: [], files: new Map(), submissions: 0, nativeCalls: 0 };
const modules = ['agentRuntime/multiStepPolicy', 'agentRuntime/taskDisplayTitle', 'agentRuntime/plan', 'agentRuntime/scheduler', 'agentRuntime/derivedQuality', 'agentRuntime/derivedOutputHost', 'agentRuntime/derivedLifecycle', 'agentRuntime/goalPlan', 'agentRuntime/goalDelivery', 'canvasTask/derivedRunner', 'canvasTask/runnerPolicy', 'canvasTask/plan', 'services/codexOutputSchema'];
const mocks = {
  '../stores/boardStore': 'export const useBoard={getState:()=>globalThis.__paidEditChain.board};',
  '../stores/assetStore': 'export const useAssets={getState:()=>({items:globalThis.__paidEditChain.assets,collect:()=>{throw Error("NodeHost应已收录最终结果")}})};',
  '../imageInfo': 'export const imageDims=src=>globalThis.__paidEditChain.dimensions(src);',
  '../services/assetFiles': 'export const assetUrl=src=>src;export const assetToDataUrl=async src=>globalThis.__paidEditChain.files.get(src)??src;export const fetchBytes=async src=>({bytes:globalThis.__paidEditChain.bytes(src)});',
  '../utils': 'export const isTauri=true;',
};
const bundle = await build({ stdin: { contents: modules.map(m => `export * from './src/core/${m}';`).join('\n'), resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent', plugins: [{ name: '链路存储运输隔离', setup(b) {
  b.onResolve({ filter: /.*/ }, a => { if (/(?:canvasTask\/derivedRunner|agentRuntime\/derivedOutputHost)\.ts$/.test(a.importer.replaceAll('\\', '/')) && mocks[a.path]) return { path: a.path, namespace: 'chain' }; });
  b.onLoad({ filter: /.*/, namespace: 'chain' }, a => ({ contents: mocks[a.path], loader: 'js' }));
} }] });
const mod = { exports: {} }; new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
const functions = (file, names) => { const ast = ts.createSourceFile(file, readFileSync(file, 'utf8'), 99, true); return ast.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text)).map(n => n.getText(ast)).join('\n'); };
let ids = 0;
const env = { agentCanvasTaskTitle: api.agentCanvasTaskTitle, agentTaskNodeKind: api.agentTaskNodeKind, isAgentMultiStage: api.isAgentMultiStage, useBoard: { getState: () => q.board }, defaultData: () => ({ status: 'idle', results: [], picked: 0 }), NODE_INPUTS: { imageEdit: { image: true } }, outPortType: kind => ['image', 'imageEdit'].includes(kind) ? 'image' : null, assertAgentLocalExecutionScopeLive() {}, assertAgentLocalComfyPlanInputs() {}, assertAgentContentTaskScope() {}, assertPlanContext: api.assertPlanContext, agentRunModelsSignature: () => 'fixed-models', readCanvasNodeOutput() {}, uid: () => 'wire-' + (++ids), edgeClassFor: () => 'image', wouldCycle: () => false };
const landing = { exports: {} }, source = functions('src/core/agentRuntime/bridge.ts', ['prepareAgentNodes', 'validateAgentNodes', 'applyAgentNodes']) + '\n' + functions('src/core/aiWire.ts', ['prepareWirePlan', 'validateWirePlan', 'applyWirePlan']);
new Function('module', 'exports', ...Object.keys(env), ts.transpileModule(source, { compilerOptions: { target: 99, module: 1 } }).outputText)(landing, landing.exports, ...Object.values(env));
const browserSource = String.raw`
import { runAgentNewDerivedNode, readAgentNewDerivedFacts } from './src/core/agentRuntime/derivedNodeHost';
import { readImagePixels, pixelsPng } from './src/core/imagePixels';
import { agentImageDispatch, agentImageRequestAssetId } from './src/core/services/imageRequestDispatch';
const q=globalThis.__paidBrowser={};
const sourceFixture=async()=>{const data=new Uint8ClampedArray(128*96*4);for(let y=0;y<96;y++)for(let x=0;x<128;x++){const i=(y*128+x)*4;data[i]=(x*5)%256;data[i+1]=(y*7)%256;data[i+2]=(x*11+y*13)%256;data[i+3]=255;}return pixelsPng({width:128,height:96,data});};
q.collect=async input=>{const id=input.id??'final-'+(++q.counter),path=q.prefix+'/'+id+'.png';q.files.set(path,input.src);const asset={...input,id,path,boardId:q.board.activeId};q.assets.unshift(asset);return asset;};
q.dispatch=agentImageDispatch;
globalThis.paidChainQA={
 source:await sourceFixture(),
 dimensions:async src=>{const p=await readImagePixels(src);return {w:p.width,h:p.height};},
 facts:readAgentNewDerivedFacts,
 run:async({node,sourceNode,source,prefix,mode,owner})=>{
  q.files=new Map([[sourceNode.data.src,source]]);q.assets=[];q.counter=0;q.rawIds=[];q.posts=0;q.usage=[];q.prefix=prefix;q.mode=mode;q.operation=node.data.operation;
  q.board={activeId:'board',nodes:[structuredClone(sourceNode),structuredClone(node)],edges:[{source:sourceNode.id,target:node.id}],updateData(id,patch){Object.assign(this.nodes.find(n=>n.id===id).data,patch);}};
  const originalSource=q.board.nodes[0].data.src;
  const assertCurrent=()=>{if(q.board.nodes[0].data.src!==originalSource)throw new DOMException('来源图片已变化，禁止旧结果写回','AbortError');};
  q.assertCurrent=assertCurrent;
  const call=(method,args)=>globalThis.paidChainHook({method,args});
  const hooks={owner,beforeRequest:async request=>{const id=await call('beforeRequest',[request]);q.requestId=id;return id;},assertCurrent,assertReceiptOwner:id=>{if(id!==q.requestId)throw Error('请求不属于本次任务');},received:(...args)=>call('received',args),accepted:(...args)=>call('accepted',args),progress:(...args)=>call('progress',args),assets:(...args)=>call('assets',args),failed:(...args)=>call('failed',args)};
  const onRequestImages=async(id,images,offset=0)=>{const assetIds=[];for(const [i,src]of images.entries()){const assetId=await agentImageRequestAssetId(id,offset+i);const a=await q.collect({id:assetId,src,kind:'image',nodeId:node.id,boardId:'board',name:'模型原始输出',agentRun:{runId:owner.runId,taskId:owner.taskId,attemptId:owner.attemptId,inputAssetIds:[],version:owner.revision}});q.rawIds.push(a.id);assetIds.push(a.id);}await hooks.assets(id,assetIds);q.board.updateData(node.id,{paidOriginalAssetIds:[...q.rawIds]});};
  let error;
  try{await runAgentNewDerivedNode(node.id,[originalSource],{assertCurrent,paidEdit:{imageRequests:hooks,onRequestImages}});}catch(e){error={message:e.message,name:e.name};}
  if(mode==='bad'&&!error){const final=q.board.nodes[1].data.derivedAssetIds[0],asset=q.assets.find(a=>a.id===final),image=await readImagePixels(asset.path);image.data[(q.operation==='outpaint'?32:0)*4]^=255;q.files.set(asset.path,await pixelsPng(image));}
  return {node:q.board.nodes[1],source:q.board.nodes[0],assets:q.assets,files:[...q.files],posts:q.posts,rawIds:q.rawIds,usage:q.usage,error};
 }
};
`;
const browserMocks = {
  board: 'export const useBoard={getState:()=>globalThis.__paidBrowser.board};',
  assets: 'export const useAssets={getState:()=>({items:globalThis.__paidBrowser.assets,collect:input=>globalThis.__paidBrowser.collect(input)})};',
  files: 'const q=()=>globalThis.__paidBrowser;export const assetUrl=src=>src;export const assetToDataUrl=async src=>q().files.get(src)??src;export const fetchBytes=async src=>{const url=q().files.get(src);if(!url)throw Error("没有此本次内存文件");return {bytes:Uint8Array.from(atob(url.split(",")[1]),c=>c.charCodeAt(0)),mime:"image/png"};};',
  settings: 'export const resolveModelCard=()=>({id:"offline",model:"gpt-image-2.5",name:"离线图片模型",protocol:"openai"});',
  // 保留配字的真实字段合同；本图片编辑链不执行原生字体查询。
  nativeFonts: 'export const posterFonts=()=>{throw Error("本图片编辑链禁止读取本机字体")};',
  models: 'export const exactAgentModel=()=>{throw Error("本图片编辑链不执行打光模型读取")};',
  usage: 'export const useUsage={getState:()=>({loaded:true,init:async()=>{},record:(_card,opts)=>globalThis.__paidBrowser.usage.push(opts)})};',
  utils: 'export const isTauri=true;export const errMsg=e=>e instanceof Error?e.message:String(e);export const parseJsonLoose=JSON.parse;',
  unused: 'export const readAgentSamAvailability=()=>{throw Error("不运行SAM")};export const inspectAgentCutout=readAgentSamAvailability,runAgentCutout=readAgentSamAvailability,inspectAgentHybrid=readAgentSamAvailability,runAgentHybrid=readAgentSamAvailability,inspectAgentDerivedVideo=readAgentSamAvailability,readAgentVideoEnhanceAvailability=readAgentSamAvailability,runAgentVideoEnhance=readAgentSamAvailability,readSeedvrVideoMetadata=readAgentSamAvailability,readAgentMediaFacts=readAgentSamAvailability,readAgentManualMediaFacts=readAgentSamAvailability;',
  generation: String.raw`export async function generateImage(card,req){const q=globalThis.__paidBrowser;const dispatch=await q.dispatch(req.imageRequests,card.protocol,1,'https://offline.invalid/images/edits',{method:'POST',body:JSON.stringify({prompt:req.prompt,mask:req.mask,refs:req.refImages})},req.onRequestImages);await dispatch.guard.beforeDispatch();dispatch.guard.assertDispatch();dispatch.guard.onDispatch();q.posts++;
const c=document.createElement('canvas');c.width=q.operation==='outpaint'?192:128;c.height=96;const ctx=c.getContext('2d');ctx.fillStyle='#45bdcf';ctx.fillRect(0,0,c.width,c.height);const images=[c.toDataURL('image/png')];await dispatch.complete(images);if(q.mode==='source-changed')q.board.nodes[0].data.src='user-selected-new-source.png';return images;}`,
};
const browserBundle = await build({ stdin: { contents: browserSource, loader: 'ts', sourcefile: 'paid-chain-browser.ts', resolveDir: root }, bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent', plugins: [{ name: 'NodeHost离线边界', setup(b) {
  b.onResolve({ filter: /.*/ }, a => { const target = a.path.replaceAll('\\', '/'); const match = target.endsWith('/stores/boardStore') ? 'board' : target.endsWith('/stores/assetStore') ? 'assets' : target.endsWith('/services/assetFiles') ? 'files' : target.endsWith('/services/posterLocal') ? 'nativeFonts' : target.endsWith('/stores/settingsStore') ? 'settings' : target.endsWith('/stores/usageStore') ? 'usage' : target.endsWith('/imageGeneration') ? 'generation' : target.endsWith('/utils') ? 'utils' : /\/(?:derivedCutout|derivedHybrid|derivedVideo|enhanceSeedvrVideo|derivedMedia|manualMedia)$/.test(target) ? 'unused' : target === './models' && a.importer.replaceAll('\\', '/').endsWith('/agentRuntime/derivedNodeHost.ts') ? 'models' : undefined; if (match) return { path: match, namespace: 'browser-port' }; });
  b.onLoad({ filter: /.*/, namespace: 'browser-port' }, a => ({ contents: browserMocks[a.path], loader: 'js' }));
} }] });
await fs.writeFile(path.join(cache, 'browser.js'), browserBundle.outputFiles[0].text);
const port = Number(process.env.MOMO_QA_PORT ?? 2182); assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && (port < 1761 || port > 1860), 'paid edits chain须使用合法整数QA端口，并避开系统保留段');
const origin = 'http://127.0.0.1:' + port, server = http.createServer((req, res) => { res.setHeader('Content-Type', req.url === '/browser.js' ? 'application/javascript' : 'text/html'); res.end(req.url === '/browser.js' ? browserBundle.outputFiles[0].text : '<!doctype html><meta charset="utf-8"><script type="module" src="/browser.js"></script>'); });
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
let browser, page, checks = 0; const cases = [], errors = [], externalRequests = [];
const ok = (value, label) => { assert(value, label); checks++; }, project = data => Object.fromEntries(Object.entries(data).filter(([key]) => api.AGENT_FIELDS.imageEdit.includes(key)));
const sourcePath = path.join(cache, 'memory-files', 'source.png');
async function scenario(data, mode) {
  q.assets = []; q.files = new Map(); q.submissions = 0; q.nativeCalls = 0;
  const sourceImage = await page.evaluate(() => globalThis.paidChainQA.source); q.files.set(sourcePath, sourceImage);
  const sourceNode = { id: 'source', type: 'image', position: { x: 12, y: 34 }, data: { status: 'done', src: sourcePath, name: '用户原图' } }, original = JSON.stringify(sourceNode), originalBytes = q.bytes(sourcePath);
  q.board = { activeId: 'board', boards: { board: {} }, nodes: [sourceNode], edges: [], insertFragment(nodes, edges) { this.nodes.push(...nodes); this.edges.push(...edges); }, updateData(id, patch) { Object.assign(this.nodes.find(n => n.id === id).data, patch); } };
  const goal = '按原图' + ({ outpaint: '向左右各扩展32像素', inpaint: '修改中心区域为蓝色', textEdit: '把中心文字春日改为秋日' })[data.operation];
  const raw = { summary: goal, assumptions: [], questions: [], tasks: [{ id: 'edit', goal, kind: 'imageEdit', data, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] }] };
  const schema = api.agentPlanJsonSchema([], ['source']), strict = api.codexStrictSchemaAdapter(schema), variants = schema.properties.tasks.items.anyOf.filter(v => v.properties.kind.const === 'imageEdit' && v.properties.data.properties.operation.const === data.operation && Object.keys(data).every(k => k in v.properties.data.properties));
  ok(variants.length === 1, '模型计划只有明确的对应参数分支'); const transport = structuredClone(raw), fields = variants[0].properties.data.properties; transport.tasks[0].data = { ...Object.fromEntries(Object.keys(fields).map(k => [k, null])), ...data }; transport.tasks[0].priority = null;
  const draft = api.validateAgentPlan(strict.restore(transport), ['source']); api.validateAgentPlanResources(draft, { skills: [], comfyTemplates: [], imageNodeIds: ['source'], imageSizes: { source: { w: 128, h: 96 } } }); checks++;
  let run = { schemaVersion: 1, id: 'paid-chain-' + mode, boardId: 'board', conversationId: 'offline', goal, mode: 'autonomous', status: 'ready', revision: 1, createdAt: 1, updatedAt: 1, summary: goal, assumptions: [], questions: [], events: [], applied: true, modelsSignature: 'fixed-models', contextSignatures: { source: api.semanticSignature(sourceNode, []) }, limits: { ...api.DEFAULT_AGENT_LIMITS, maxCalls: 10, maxCost: 10, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 60000 }, authorization: { revision: 1, confirmedAt: 1 }, tasks: draft.tasks.map(t => ({ ...t, nodeId: 'paid-chain-' + mode + '_' + t.id, status: 'pending', attempts: [], outputAssetIds: [], quality: [] })), goalSupervisor: { enabled: true, manifestFrozen: true, deliverables: [{ id: 'edited', title: goal, sourceText: goal, required: true, kind: 'image', minCount: 1 }], coverage: [], toolReceipts: [], receipts: [] } };
  if (mode === 'source-before') { sourceNode.data.src = 'user-selected-new-source.png'; assert.throws(() => landing.exports.applyAgentNodes(run), /变化/); ok(q.board.nodes.length === 1 && !q.submissions, '来源在落图前变化拒绝整个方案'); cases.push({ operation: data.operation, mode, submitted: 0, delivered: false }); return; }
  landing.exports.validateAgentNodes(run); landing.exports.applyAgentNodes(run); ok(q.board.nodes.length === 2 && q.board.edges.length === 1 && q.board.edges[0].source === 'source' && q.board.edges[0].target === run.tasks[0].nodeId, '生产落图保留唯一来源连线');
  let nativeResult;
  const ports = { get: () => run, change: async update => { run = update(structuredClone(run)); }, inspect: async task => ({ signature: 'input-' + task.id, resource: 'offline::gpt-image-2.5', estimatedCost: 1, subscription: false, model: '离线图片模型', previousOutputFingerprint: api.agentDerivedNodeOutputFingerprint(q.board.nodes[1].data) }), execute: async (task, beforeSubmit, signal) => {
    const node = q.board.nodes[1], policy = new api.CanvasRunnerPolicy('board', async () => { q.submissions++; q.hooks = await beforeSubmit(); return q.hooks; }, () => signal.throwIfAborted());
    try { await api.runCanvasDerivedTask(task.nodeId, policy, async () => {
      q.nativeCalls++; assert(q.hooks, '生产调度器须提供本次原图片请求端口');
      nativeResult = await page.evaluate(args => globalThis.paidChainQA.run(args), { node, sourceNode, source: sourceImage, prefix: path.join(cache, 'memory-files'), mode, owner: q.hooks.owner });
      q.assets = nativeResult.assets; q.files = new Map(nativeResult.files); Object.assign(node.data, nativeResult.node.data); Object.assign(sourceNode.data, nativeResult.source.data);
      if (nativeResult.error) { const error = new Error(nativeResult.error.message); error.name = nativeResult.error.name; throw error; }
    }, [sourcePath]); } catch (error) { policy.error = error; }
    const result = policy.result(); if (result.status !== 'done') return result;
    const current = run.tasks[0], outputFingerprint = api.agentDerivedNodeOutputFingerprint(node.data);
    return api.reviewAgentDerivedOutput({ run, task: current, node, result, assets: result.assetIds.map(id => q.assets.find(a => a.id === id)), source: sourcePath, signature: 'input-' + task.id, outputFingerprint, verify: () => signal.throwIfAborted(), signal, paidProtocol: 'openai', paidOriginalAssets: q.assets.filter(a => nativeResult.rawIds.includes(a.id)), readFacts: async (kind, source, outputs, data) => page.evaluate(({ kind, source, outputs, data }) => globalThis.paidChainQA.facts(kind, source, outputs, data), { kind, source: q.files.get(source), outputs: outputs.map(o => ({ ...o, src: q.files.get(o.src) ?? o.src })), data }) });
  } };
  await api.scheduleAgentRun(ports, new AbortController().signal);
  const task = run.tasks[0], coverage = [{ deliverableId: 'edited', taskIds: [task.id], evidence: '本轮新结果、实际文件像素与来源连接的确定性核对' }], complete = api.verifyAgentGoalCompletion(run, coverage);
  ok(q.nativeCalls === 1 && q.submissions === 1 && nativeResult.posts === 1, '原调度意图、NodeHost和实际图片提交均一次');
  ok(task.attempts.length === 1 && task.attempts[0].imageRequests.length === 1 && task.attempts[0].imageRequests[0].status === 'done', '原逐请求账本完整保存已收到并收录的模型输出');
  ok(nativeResult.usage.length === 1 && nativeResult.usage[0].ok, '真实模型服务返回只记一次用量');
  if (mode === 'ok' || mode === 'bad') { ok(JSON.stringify(sourceNode) === original, '源节点的位置与数据保持'); assert.deepEqual(q.bytes(sourcePath), originalBytes); checks++; }
  if (mode === 'ok') {
    ok(task.status === 'succeeded' && complete.ok, '正确产物可经原调度与完成检查'); ok(!!api.agentDerivedEvidenceCurrent(run, task), '同源当前确定性证据有效'); api.validateAgentDerivedRecords([run]); checks++;
    const d = task.attempts[0].derived; ok(d.costClass === 'paid' && d.assets.length === 1 && task.outputAssetIds.length === 1 && !nativeResult.rawIds.includes(task.outputAssetIds[0]), '最终合成结果与模型原始输出分开，付费证据归属最终新图'); ok(d.checks.every(c => c.passed), '所有必需确定性检查通过');
    const artifacts = d.assets.map(a => ({ id: a.assetId, kind: 'image', runId: run.id, boardId: run.boardId, taskId: task.id, attemptId: d.attemptId, revision: run.revision, attemptSignature: d.inputSignature, sourceSignature: d.outputFingerprint, assetId: a.assetId, path: a.path, sha256: a.sha256 }));
    const quality = await api.reviewAgentDerivedArtifacts({ run, task, artifacts, criteria: [{ id: 'preservation', instruction: '尺寸和保护区域必须合格', source: goal }], snapshot: 'current-source', signal: new AbortController().signal }, { dataUrl: async path => q.files.get(path), dimensions: q.dimensions }); ok(quality.verdict === 'PASS', 'S3按真实文件复核证据');
    const deliveryInput = { run, requirements: [{ id: 'edited', description: goal, source: goal, taskIds: [task.id], kind: 'image', minCount: 1, requireFile: true, requireQuality: true }], artifacts, qualityReports: [quality], signal: new AbortController().signal };
    const deliveryPorts = { inspectFile: async path => ({ exists: q.files.has(path), byteLength: q.bytes(path).length, sha256: createHash('sha256').update(q.bytes(path)).digest('hex') }), readCurrentSource: async () => 'current-source' };
    const delivery = await api.verifyGoalDelivery(deliveryInput, deliveryPorts); ok(delivery.complete, '真实文件与版本核对后才完成交付');
    const stale = await api.verifyGoalDelivery(deliveryInput, { ...deliveryPorts, readCurrentSource: async () => 'source-changed' }); ok(!stale.complete, '审核后来源变化拒绝最终交付');
    const changed = structuredClone(run); changed.tasks[0].attempts[0].derived.checks.find(c => c.rule === 'derived-preserved-pixels').passed = false; ok(!api.verifyAgentGoalCompletion(changed, coverage).ok, '保护像素失败不能以模型自称完成交付');
  } else if (mode === 'bad') { ok(task.status === 'needs_review' && !complete.ok, '同尺寸坏图被复核识破，保留结果待检查'); ok(task.attempts[0].derived.checks.some(c => c.rule === 'derived-preserved-pixels' && !c.passed), '坏图拒绝来自实际保护区像素'); api.validateAgentDerivedRecords([run]); checks++; }
  else { ok(task.status === 'needs_review' && !complete.ok && !task.outputAssetIds.length, '运行期间来源变化不写回旧结果、不冒充交付'); ok(sourceNode.data.src === 'user-selected-new-source.png' && q.board.nodes[1].data.results.length === 0, '保留用户换入的新来源，拒绝旧合成图'); }
  cases.push({ operation: data.operation, mode, status: task.status, attemptStatus: task.attempts[0].status, requestStatus: task.attempts[0].imageRequests[0].status, assets: task.outputAssetIds.length, submissions: q.submissions, posts: nativeResult.posts, delivered: complete.ok, failedChecks: task.attempts.flatMap(a => (a.derived?.checks ?? []).filter(c => !c.passed).map(c => c.rule)) });
}
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); }); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' }); page = await browser.newPage();
  page.on('pageerror', e => errors.push(String(e))); await page.exposeFunction('paidChainHook', async ({ method, args }) => { if (!q.hooks || typeof q.hooks[method] !== 'function') throw Error('没有本次原请求端口'); return q.hooks[method](...args); });
  await page.route('**/*', route => { const url = new URL(route.request().url()); if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) { externalRequests.push(url.origin); return route.abort(); } return route.continue(); });
  await page.goto(origin, { timeout: 120000 }); await page.waitForFunction(() => !!globalThis.paidChainQA);
  q.dimensions = src => page.evaluate(src => globalThis.paidChainQA.dimensions(src), q.files.get(src) ?? src); q.bytes = src => Buffer.from((q.files.get(src) ?? src).split(',')[1], 'base64');
  const planned = [{ operation: 'outpaint', direction: 'horizontal', pixels: 32, modelId: 'offline::gpt-image-2.5' }, { operation: 'inpaint', rect: { x: .25, y: .25, w: .5, h: .5 }, prompt: '蓝色', modelId: 'offline::gpt-image-2.5' }, { operation: 'textEdit', rect: { x: .25, y: .25, w: .5, h: .5 }, oldText: '春日', newText: '秋日', modelId: 'offline::gpt-image-2.5' }];
  for (const data of planned) for (const mode of ['ok', 'bad', 'source-changed', 'source-before']) await scenario(data, mode);
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); checks += 2; await fs.writeFile(path.join(out, 'summary.json'), JSON.stringify({ checks, cases, errors, externalRequests, realModelCalls: 0, ports: '生产调度/逐请求账本/NodeHost/实际PNG/证据/交付；模型与文件运输隔离', exitCode: 0 }, null, 2) + '\n'); console.log(`PASS ${checks} paid edit full-chain assertions: schema→landing→strict runner→NodeHost→PNG→ledger→evidence→delivery`);
} catch (error) { await fs.writeFile(path.join(out, 'failure.json'), JSON.stringify({ error: String(error), stack: error.stack, cases, errors, externalRequests }, null, 2) + '\n'); throw error; }
finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); }
