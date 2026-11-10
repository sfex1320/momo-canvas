const { completeAgentUnusedModule, actualAgentPlanningContextSource } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {actualAgentFingerprintSource} from './qa/actual-agent-fingerprint.mjs';
import {runtimeUnusedPorts,unusedRuntimeFunctions as blocked} from './qa/runtime-isolated-unused-ports.mjs';

// 真实Runtime/Bridge；仅隔离宿主、Comfy HTTP/下载，不提交任何模型请求。
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const q = globalThis.__agentComfyRecovery = { runs: [], nodes: [], items: [], saved: 0, restores: 0, requests: 0, state: 'succeeded' };
q.board = { activeId: 'board', boards: { board: {} }, get nodes() { return q.nodes; }, edges: [{ source: 'dep-node', target: 'node' }, { source: 'input-node', target: 'node' }], updateData(id, patch) { const n = q.nodes.find(n => n.id === id); n.data = { ...n.data, ...patch }; } };
q.assets = { get items() { return q.items; }, async collect(input) { q.saved++; const a = { id: `new-${q.saved}`, path: `new-${q.saved}.png`, nodeId: input.nodeId, boardId: input.boardId, kind: input.kind, createdAt: Date.now(), contentHash: 'hash:' + input.src }; q.items.push(a); return a; }, patchItem(id, patch) { Object.assign(q.items.find(a => a.id === id), patch); } };
const mocks = withAgentSignatureMock({
  ...runtimeUnusedPorts,
  './rework': ('export const agentReworkPatch=()=>{throw Error("P0恢复无修改要求时不得改提示词")};'),
  './directorBridge': ('const q=globalThis.__agentComfyRecovery;export const createAgentDirector=async()=>{throw Error("隔离恢复不得新建导演台")};export const syncAgentDirector=async()=>{if(q.onSync)return q.onSync();throw Error("P0无导演绑定不能进入P1适配器")};export const prepareAgentDirectorRework=async()=>{if(q.onPrepare)return q.onPrepare();throw Error("P0无导演绑定不能进入P1适配器")};'),
  '../stores/boardStore': 'export const useBoard={getState:()=>globalThis.__agentComfyRecovery.board,subscribe:()=>()=>{}};export const defaultData=()=>({});export const NODE_INPUTS={};export const outPortType=()=>"image";',
  '../stores/assetStore': 'export const useAssets={getState:()=>globalThis.__agentComfyRecovery.assets};',
  '../stores/agentStore': 'export const useAgent={getState:()=>({})};',
  '../stores/skillStore': 'export const useSkills={getState:()=>({skills:[],init:async()=>{}})};',
  '../stores/comfyStore': 'export const useComfy={getState:()=>({templates:[{id:"template"}]})};',
  '../services/llm': ('export const chatStream=async()=>{throw Error("恢复不得调用规划模型")};'),
  '../utils': ('export const isTauri=true;export const hashDataUrl=s=>"hash:"+s;export const uid=()=>"id";export const parseJsonLoose=JSON.parse;'),
  '../canvasTask/context': 'export const readCanvasContext=()=>({});',
  '../canvasTask/plan': ('export const assertPlanContext=()=>{};export const semanticSignature=n=>JSON.stringify(n.data);'),
  '../aiWire': ('export const applyWirePlan=()=>{throw Error("恢复不得创建节点")};'),
  '../runner': ('export const collectUpstreamParts=()=>[];export const collectUpstream=()=>({texts:["依赖正文"],images:["asset:input.png"],videos:[],audios:[]});export const runCanvasTaskNode=()=>{globalThis.__agentComfyRecovery.requests++;throw Error("恢复不得重新生成")};'),
  '../imageInfo': ('export const imageDims=async()=>({w:512,h:512});'),
  '../videoEdit': ('export const videoDuration=async()=>5;'),
  '../services/assetFiles': ('export const assetUrl=p=>"asset:"+p;export const assetToDataUrl=async p=>p;'),
  '../services/videoGen': ('export const videoEngineCapability=()=>({});'),
  '../services/comfy': ('const q=globalThis.__agentComfyRecovery;export const queryComfyJob=async(job,signal)=>{await q.onQuery?.();signal?.throwIfAborted();return {id:job.id,host:job.host,state:q.state,queriedAt:Date.now(),outputCount:1}};export const recoverComfyJobResult=async()=>{q.restores++;return {images:["data:image/png;base64,new"],videos:[],texts:[]}};'),
  '../comfyRuntime': 'export const loadComfyRuntime=async()=>{};export const useComfyRuntime={getState:()=>({})};',
  '../comfyOutput': 'export const comfyOutputRoots=()=>[];',
  '../runControl': ("export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const endTask=()=>{};export const beginTask=()=>new AbortController().signal;export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const useRunTasks={getState:()=>({tasks:{}})};useRunTasks.subscribe??=()=>()=>{};"),
  './models': 'export const agentFingerprint=JSON.stringify;export const agentModelsSignature=()=>"models";export const agentModelRegistry=()=>[];export const exactAgentModel=()=>({});export const freezeAgentModel=t=>t.data;export const safeAgentText=s=>s;export const inspectAgentModel=()=>({});',
  './store': 'const q=globalThis.__agentComfyRecovery;export const getAgentRun=id=>q.runs.find(r=>r.id===id);export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:q.runs})};export const changeAgentRuns=async u=>{q.runs=u(q.runs)};export const changeAgentRun=async(id,u)=>{q.runs=q.runs.map(r=>r.id===id?u(r):r)};',
});
try {
  mocks['../stores/boardStore']=(mocks['../stores/boardStore']+'export const flushBoards=async()=>{};');
  mocks['../stores/assetStore']+='export const flushAssets=async()=>{};';
  mocks['./models']=(mocks['./models'].replace('export const agentFingerprint=JSON.stringify;','')+await actualAgentFingerprintSource()+blocked('agentLocalTextRoutingModels agentModelAdmissionIdentity'));
  mocks['./directorBridge']+='export const agentDirectorOperationActive=()=>false;';
mocks['../services/assetFiles']+='export const fetchBytes=async path=>({bytes:new TextEncoder().encode(path),mime:"image/png"});';
for(const [key,value]of Object.entries(mocks)){const stem=resolve('src/core/agentRuntime',key);let target;for(const suffix of ['.ts','.tsx'])if((await import('node:fs')).existsSync(stem+suffix)){target=stem+suffix;break;}if(target)mocks[key]=completeAgentUnusedModule(value,target);}
  const hostDir=resolve('src/core/agentRuntime'),ports=new Map(Object.entries(mocks).map(([name,source])=>[resolve(hostDir,name),source]));
  const built = await build({ stdin: { contents: `export * from './src/core/agentRuntime/runtime';export * from './src/core/agentRuntime/bridge';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader:{'.md':'text'}, logLevel: 'error', plugins: [{ name: '恢复宿主隔离', setup(b) {
    b.onResolve({ filter: /^\./ }, a => {const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/u,'');return ports.has(path)?{path,namespace:'mock'}:undefined;});
    b.onLoad({ filter: /.*/, namespace: 'mock' }, a => ({ contents: ports.get(a.path), loader: 'js',resolveDir:hostDir }));
  } }] });
  const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); const api = module.exports;
  const reset = () => {
    Object.assign(q, { saved: 0, restores: 0, requests: 0, state: 'succeeded', onQuery: undefined });
    q.nodes = [{ id: 'node', type: 'comfy', data: { status: 'error', templateId: 'template', results: ['old.png'] } }, { id: 'input-node', type: 'image', data: { src: 'input.png' } }, { id: 'dep-node', type: 'llmText', data: { result: '依赖正文' } }];
    q.items = [{ id: 'input-asset', nodeId: 'input-node', boardId: 'board', path: 'input.png' }, { id: 'dep-asset', path: 'dep.txt' }, { id: 'old-asset', nodeId: 'node', path: 'old.png', lineage: { rootAssetId: 'root', revision: 2 } }];
    const task = { id: 'image', nodeId: 'node', kind: 'comfy', goal: '真实历史图像', data: { templateId: 'template' }, status: 'needs_review', dependsOn: ['dep'], inputs: ['input-node'], outputAssetIds: ['old-asset'], quality: [], attempts: [] };
    const run = { id: 'run', boardId: 'board', status: 'paused', applied: true, events: [], tasks: [{ id: 'dep', nodeId: 'dep-node', status: 'succeeded', outputAssetIds: ['dep-asset'] }, task] };
    task.attempts = [{ id: 'attempt', status: 'unknown', startedAt: 1, signature: api.agentTaskSignature(run, task), providerJob: { kind: 'comfy', host: 'http://offline.invalid', id: 'owned-job', acceptedAt: 1, outputNodeIds: ['2'] } }]; q.runs = [run];
  };
  reset(); const recovered = await api.recoverAgentComfyTask('run', 'image'), task = q.runs[0].tasks[1], asset = q.items.find(a => a.id === task.outputAssetIds[0]);
  assert.equal(recovered.restored, true); assert.equal(task.status, 'succeeded'); assert.equal(task.attempts.length, 1); assert.equal(task.attempts[0].id, 'attempt'); assert.equal(q.requests, 0); assert.equal(q.saved, 1); assert.equal(asset.agentRun.attemptId, 'attempt'); assert.deepEqual(new Set(asset.agentRun.inputAssetIds), new Set(['dep-asset', 'input-asset'])); assert.deepEqual(asset.lineage, { parentAssetId: 'old-asset', rootAssetId: 'root', revision: 3, reason: 'momo-regenerate' }); assert.equal(q.items.find(a => a.id === 'old-asset').path, 'old.png');
  reset();q.runs[0].tasks[1].attempts[0].status='done';const known=await api.recoverAgentComfyTask('run','image');assert.equal(known.restored,true,'已有完成回执但媒体落库失败也应只读取原任务');assert.equal(q.requests,0);assert.equal(q.runs[0].tasks[1].attempts.length,1);await assert.rejects(api.recoverAgentComfyTask('run','image'),/可恢复|未知|回执/,'已经成功恢复的同一任务不得再次收录');
  reset();q.runs[0].tasks[1].attempts[0].status='failed';await assert.rejects(api.recoverAgentComfyTask('run','image'),/可恢复|未知|回执/);assert.equal(q.restores,0,'明确供应商失败不能冒充已有完成结果');
  for(const state of ['failed','succeeded','canceled']){reset();q.runs[0].tasks[1].status=state;await assert.rejects(api.recoverAgentComfyTask('run','image'),/可恢复|未知|回执/);assert.equal(q.restores,0,`${state}任务不能借旧unknown回执重新收录`);}
  reset(); q.state = 'running'; assert.equal((await api.recoverAgentComfyTask('run', 'image')).restored, false); assert.equal(q.saved, 0); assert.equal(q.restores, 0); assert.equal(q.runs[0].tasks[1].attempts.length, 1);
  reset();q.items.find(a=>a.id==='input-asset').nodeId='另一个画布原生成节点';await api.recoverAgentComfyTask('run','image');assert.ok(q.items.find(a=>a.id===q.runs[0].tasks[1].outputAssetIds[0]).agentRun.inputAssetIds.includes('input-asset'),'引用原图库路径的新图片节点仍须保留实际参考资产ID');
  reset(); q.onQuery = async () => { q.nodes[0].data.params = { changed: true }; }; await assert.rejects(api.recoverAgentComfyTask('run', 'image'), /变化/); assert.equal(q.saved, 0); assert.equal(q.requests, 0);
  reset(); q.onQuery = async () => { await api.stopAgentRun('run'); }; await assert.rejects(api.recoverAgentComfyTask('run', 'image')); assert.equal(q.saved, 0); assert.equal(q.requests, 0);
  reset();q.runs[0].tasks[0].dependsOn=[];q.runs[0].directorBinding={projectId:'project',nodeId:'director',shots:[]};q.runs[0].tasks[1].attempts[0].status='done';q.onPrepare=async()=>{await api.stopAgentRun('run',true)};await assert.rejects(api.reworkAgentTask('run','image'),/取消|变化/);assert.equal(q.runs[0].status,'canceled','保存返工期间取消不能回到ready');q.onPrepare=undefined;
  reset();q.runs[0].directorBinding={projectId:'project',nodeId:'director',shots:[]};q.onSync=async()=>{await api.stopAgentRun('run',true);throw Error('取消同步')};await api.recoverAgentComfyTask('run','image');assert.equal(q.runs[0].status,'canceled','同步异常不能把取消覆成needs_review');q.onSync=undefined;
  console.log('通过：真实恢复入口保留原attempt、原节点/图库、直接输入与依赖来源、父版本、运行中零重提、输入变化/取消零晚写（隔离宿主）。');
} finally { delete globalThis.__agentComfyRecovery; }
