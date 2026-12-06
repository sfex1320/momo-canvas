// 生产bridge/调度器/CanvasRunnerPolicy/多阶段生成器/原图片请求记录完整链路。
// 仅隔离持久Store、已有非本范围事务、模型与文件传输；实际PNG解码使用无界面浏览器。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';
const root = process.cwd(), require = createRequire(import.meta.url), { build, transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve('work/build-cache/p19-multiint/chain'), evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/chain'); await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true }); Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const q = globalThis.__multiChain = { run: undefined, board: undefined, assets: [], files: new Map(), generated: [], usage: [], budget: [], externalRequests: [], modelCalls: 0, textCalls: 0, mode: 'success', cards: {}, settings: {} };
globalThis.fetch = async () => { q.externalRequests.push('node-fetch'); throw Error('禁止真实网络'); };
const fail = name => `export const ${name} = ()=>{throw Error('当前链路不使用${name}')};`;
const ports = {
  // 分镜/角色卡链不开放 PSD；bridge 新增的惰性分支若被误选，立即拒绝。
  psdExportHost: `export const inspectAgentPsdExport=()=>{throw Error('当前媒体链路不允许检查PSD')};export const executeAgentPsdExport=()=>{throw Error('当前媒体链路不允许导出PSD')};export const reviewAgentPsdExport=()=>{throw Error('当前媒体链路不允许读回PSD')};`,
  boardStore: `const q=globalThis.__multiChain;export const useBoard={getState:()=>q.board};export const defaultData=kind=>({status:'idle',...(kind==='prompt'||kind==='note'?{text:''}:kind==='llmText'?{op:'optimize',result:''}:kind==='storyboard'?{story:'',count:4,shotSec:5,style:'',tone:'',shots:[]}:kind==='charCard'?{deliverables:[],prompts:{},results:{},style:'auto',lang:'zh'}:{results:[],picked:0})});export const NODE_INPUTS={prompt:{},note:{},llmText:{text:true,image:true},storyboard:{text:true,image:true},charCard:{text:true,image:true},ecomImage:{text:true,image:true},imageGen:{text:true,image:true},imageEdit:{text:true,image:true}};export const NODE_LABEL={prompt:'提示词',llmText:'文本',storyboard:'分镜',charCard:'角色卡',ecomImage:'长图'};export const outPortType=(kind)=>['prompt','llmText','combine','stylePreset'].includes(kind)?'text':['storyboard','image','imageGen','charCard','imageEdit'].includes(kind)?'image':null;export const edgeClassFor=()=> 'image';export const wouldCycle=()=>false;`,
  assetStore: `const q=globalThis.__multiChain;export const useAssets={getState:()=>({items:q.assets,trash:[],loaded:true,collect:(input,options)=>q.collect(input,options)})};`,
  settingsStore: `const q=globalThis.__multiChain;export const useSettings={getState:()=>({settings:q.settings})};export const resolveModelCard=(role,key)=>{const card=q.cards[role];if(!card)throw Error('模型不存在');return card;};export const providersOfRole=()=>[];${fail('flattenCard')}`,
  agentStore: `export const useAgent={getState:()=>({conversationId:'conversation',imageModelId:undefined,modelId:undefined})};`,
  comfyStore: `export const useComfy={getState:()=>({templates:[]})};`,
  skillStore: `export const useSkills={getState:()=>({skills:[]})};`,
  usageStore: `export const useUsage={getState:()=>({record:(card,usage)=>globalThis.__multiChain.usage.push({model:card.model,...usage})})};`,
  assetFiles: `const q=globalThis.__multiChain;export const assetToDataUrl=async src=>q.files.get(src)?.src??src;export const assetUrl=src=>src;export const localAssetPath=src=>typeof src==='string'&&src.startsWith('G:')?src:null;export const fetchBytes=async src=>({bytes:q.bytes(src)});${fail('storeAssetFile')}`,
  imageInfo: `export const imageDims=async src=>globalThis.__multiChain.dimensions(src);`,
  budget: `export const budgetGate=(cost,label,options)=>{globalThis.__multiChain.budget.push({cost,label,options});return {};};`,
  imageGeneration: `export const generateImage=(card,request)=>globalThis.__multiChain.generate(card,request);`,
  runtime: `export const verifyAgentTaskInputBinding=async()=>{};`,
  goalPlan: `export const recoverAgentGoalRuns=runs=>runs;`,
  designDelivery: `${fail('verifyAgentDesignSourcesForSubmit')}`,
  store: `const q=globalThis.__multiChain;export const getAgentRun=id=>{if(q.run.id!==id)throw Error('错误run');return q.run;};export const changeAgentRun=(id,fn)=>q.change(fn);export const useAgentRuns={getState:()=>({runs:[q.run]})};`,
  runner: `import {CanvasRunnerPolicy} from '${root.replaceAll('\\', '/')}/src/core/canvasTask/runnerPolicy.ts';import {runAgentMultiNode} from '${root.replaceAll('\\', '/')}/src/core/agentRuntime/multiStepRunner.ts';const q=globalThis.__multiChain;export const collectUpstream=id=>q.upstream(id);export const readCanvasNodeOutput=n=>({texts:n.type==='llmText'&&n.data.result?[n.data.result]:n.type==='prompt'?[n.data.text]:[],images:[],videos:[],audios:[]});export const runCanvasTaskNode=async(id,opts)=>{const p=new CanvasRunnerPolicy(opts.boardId,opts.beforeSubmit,opts.assertCurrent,opts.onProviderJob,opts.textRequest);try{const n=q.board.nodes.find(n=>n.id===id);if(n.type==='llmText'){q.textCalls++;await p.submit();p.assertCurrent?.();q.board.updateData(id,{result:q.storyText,status:'done'},{result:true});p.outputs=[q.storyText];p.completed=true;}else await runAgentMultiNode(id,opts.agentCapability,p,q.upstream(id),opts.signal);}catch(e){p.error=e;}return {...p.result(),imageRequestError:p.error};};`,
  runControl: `export const useRunTasks={getState:()=>({tasks:{}})};export const trackRunCommand=(_name,_scope,fn)=>fn();${['beginTask','endTask','taskSignal','isAbortError','abortNode','acquireSlot','updateTask','configureRunTaskNotifications','isRunTaskError','markRunViewed','runTaskLabel'].map(fail).join('')}`,
  quickElements: `${fail('editQuickElements')}`,
  uiStore: `export const useUi={getState:()=>({})};${fail('toast')}`,
  llm: `${fail('chatOnce')}${fail('chatStream')}`,
  videoGen: `${['videoEngineCapability','buildOpenAiVideoBody','buildSiliconflowVideoBody','buildZhipuVideoBody','buildCustomVideoVars'].map(fail).join('')}`,
  videoDecodeHost: `${fail('readAgentFullVideoDecode')}`,
  comfy: `${fail('recoverComfyJobResult')}${fail('pingComfy')}`,
  comfyRuntime: `export const useComfyRuntime={getState:()=>({jobs:[]})};${fail('loadComfyRuntime')}`,
  // 地址与目录判断复用真实纯函数；VOSR 探活仍是本链路拒绝的执行边界。
  comfyOutput: `export {localComfyHost,comfyOutputRoots} from '${root.replaceAll('\\', '/')}/src/core/comfyOutput.ts';`,
  enhanceVosr: `${fail('checkVosrAvailability')}`,
  derivedNodeHost: `${fail('assertAgentNewDerivedAvailable')}${fail('readAgentNewDerivedFacts')}`,
  multiStepParts: `${fail('runAgentParts')}${fail('prepareAgentParts')}${fail('inspectAgentParts')}${fail('inspectAgentPartsFile')}${fail('agentPartsSelectionSignature')}`,
  multiStepPreset: `${fail('runAgentCreativePreset')}${fail('inspectAgentCreativePreset')}`,
};
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/bridge';export * from './src/core/agentRuntime/scheduler';export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/multiStepHuman';export * from './src/core/agentRuntime/models';export * from './src/core/agentRuntime/derivedQuality';export * from './src/core/agentRuntime/imageRequestLedger';export * from './src/core/services/imageRequestDispatch';export {createImageRequestError} from './src/core/imageRequestOutcome';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', loader: { '.md': 'text' }, plugins: [{ name: '内存边界并拒绝无关能力', setup(b) {
  b.onResolve({ filter: /.*/ }, args => { const name = args.path.split('/').pop(), importer = args.importer.replaceAll('\\', '/'); if (ports[name] && (name !== 'store' || importer.includes('/agentRuntime/')) && (name !== 'budget' || args.path.includes('capability/budget'))) return { path: name, namespace: 'multi-chain' }; });
  b.onLoad({ filter: /.*/, namespace: 'multi-chain' }, args => ({ contents: ports[args.path], loader: 'js', resolveDir: root }));
} }] }).catch(error => { console.error(error.errors?.map(v => `${v.location?.file}:${v.location?.line}: ${v.text}`).join('\n') ?? error); throw error; });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const port = Number(process.env.MOMO_QA_PORT ?? 2200); assert(Number.isInteger(port) && port >= 1024 && port <= 65535 && !(port >= 1761 && port <= 1860)); const origin = 'http://127.0.0.1:' + port;
const fixtureScript = (await transform(await fs.readFile('scripts/qa/multiChain.ts', 'utf8'), {loader:'ts', format:'iife', target:'es2022'})).code;
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), optimizeDeps: { entries: [] }, plugins: [{name:'multi-chain-offline-page',configureServer(vite){vite.middlewares.use('/__multi-chain',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><body><script>'+fixtureScript+'</script></body></html>');});}}], server: { host: '127.0.0.1', port, strictPort: true, hmr:false, preTransformRequests:false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } } });
let browser, page, images, serial = 0, checks = 0; const pageErrors = [], cases = [];
const check = (value, label) => { assert(value, label); checks++; };
q.bytes = src => { const data = q.files.get(src)?.src ?? src; if (typeof data !== 'string' || !data.startsWith('data:')) throw Error('内存文件不存在'); return Buffer.from(data.split(',')[1], 'base64'); };
q.collect = async (input, options = {}) => { options.assertCurrent?.(); const id = options.assetId ?? `local-${++serial}`, previous = q.assets.find(a => a.id === id); if (previous) return previous; const file = path.join(cache, 'memory', id + '.png'); q.files.set(file, { src: input.src }); const asset = { ...input, id, path: file, mime: 'image/png', createdAt: Date.now(), boardId: input.boardId ?? q.board.activeId }; q.assets.unshift(asset); return asset; };
q.change = async fn => { const history = api.captureAgentImageRequestHistory([q.run]), next = fn(structuredClone(q.run)); api.validateAgentImageRequests([next]); api.assertAgentImageRequestHistory(history, [next]); api.validateAgentDerivedRecords([next]); q.run = next; };
q.upstream = id => { const out = { texts: [], images: [], videos: [], audios: [] }; for (const edge of q.board.edges.filter(e => e.target === id)) { const n = q.board.nodes.find(n => n.id === edge.source); if (n.type === 'prompt') out.texts.push(n.data.text); else if (n.type === 'llmText' && n.data.result) out.texts.push(n.data.result); else if (n.type === 'image') out.images.push(n.data.src); } return out; };
q.generate = async (card, request) => {
  check(request.singleSubmit === true, '生产多阶段强制singleSubmit'); check(request.n === 1, '每笔真实请求只有一张'); check(!!request.imageRequests, '每笔请求必须携带原记录端口');
  const payload = JSON.stringify({ prompt: request.prompt, refs: request.refImages, model: card.model, n: request.n });
  const dispatch = await api.agentImageDispatch(request.imageRequests, 'openai', 1, 'https://offline.invalid/images', { method: 'POST', body: payload }, request.onRequestImages);
  await dispatch.guard.beforeDispatch(); dispatch.guard.assertDispatch(); dispatch.guard.onDispatch(); q.modelCalls++;
  const a = q.run.tasks.find(t => ['storyboard','charCard'].includes(t.kind)).attempts.at(-1); check(a.imageRequests.at(-1).status === 'submitted', '模型边界前已保存真实请求意图'); q.generated.push({ prompt: request.prompt, requestId: a.imageRequests.at(-1).id, model: card.model });
  if (q.mode === 'refused') { const error=api.createImageRequestError(400,JSON.stringify({error:{type:'invalid_request_error',code:'content_policy_violation',message:'content policy rejected'}}),'content_policy: safety reject'); await dispatch.fail('provider-rejected',error); throw error; }
  if (q.mode === 'unknown') { await dispatch.fail('request-error'); throw Error('网络超时，结果未知'); }
  const source = q.mode === 'bad-output' ? 'data:image/png;base64,invalid' : images[q.modelCalls - 1]; await dispatch.complete([source]); return [source];
};
async function scenario(mode, { unknownPrice = false, allowUnknownCost = false } = {}) {
  q.mode = mode; q.modelCalls = 0; q.textCalls = 0; q.generated = []; q.assets = []; q.files = new Map(); q.budget = []; q.usage = [];
  q.cards = { chat: { id: 'chat', model: 'qwen3.5', protocol: 'ollama', name: '离线聊天', baseUrl: 'http://127.0.0.1:11434' }, image: { id: 'image', model: unknownPrice ? 'unpriced-image' : 'gpt-image-1', protocol: 'openai', name: '离线绘画', baseUrl: 'https://offline.invalid' } };
  q.settings = { models: { providers: [], defaults: {} }, customProtocols: [], comfy: { host: 'http://127.0.0.1:8188' }, pricing: { overrides: {} }, search: {} };
  const isChar = mode === 'char-human';
  q.storyText = isChar ? JSON.stringify({ profile: { name:'小鱼', intro:'红衣女孩', appearance:['黑发'], outfit:['红衣'], palette:['#ff0000'], keywords:['开朗'] }, prompts:{turnaround:'黑发红衣女孩三视图',portrait:'黑发红衣女孩立绘'} }) : JSON.stringify({ shots: [{ time: '0-5秒', prompt: '第一镜：猫推门' }, { time: '5-10秒', prompt: '第二镜：猫坐下' }] });
  q.board = { activeId: 'board', loaded: true, boards: { board: {} }, nodes: [], edges: [], archived: {}, insertFragment(nodes, edges) { this.nodes.push(...nodes); this.edges.push(...edges); }, updateData(id, patch) { Object.assign(this.nodes.find(n => n.id === id).data, patch); } };
  const draft = api.validateAgentPlan({ summary: '正文后逐项出图', assumptions: [], questions: [], tasks: [{ id: 'goal', goal: '原目标', kind: 'prompt', data: { text: isChar ? '按勾选生成角色素材' : '写两镜分镜正文并生成两张图' }, dependsOn: [], inputs: [], agent: 'planner', skills: [] }, { id: 'body', goal: isChar ? '写角色素材正文JSON' : '写两镜分镜正文JSON', kind: 'llmText', data: { op: 'custom', customMode: 'create', custom: isChar ? '写profile/promptsJSON' : '写两镜JSON，含time和prompt', modelId: 'chat::qwen3.5' }, dependsOn: ['goal'], inputs: [], agent: 'storyboard', skills: [] }, { id: 'draw', goal: isChar ? '按确认素材生成角色套件' : '将两镜正文逐镜生成图片', kind: isChar ? 'charCard' : 'storyboard', data: { ...(isChar ? {deliverables:['turnaround','portrait'],style:'auto',lang:'zh'} : { count: 2, shotSec: 5, style: '动画' }), modelId: `image::${q.cards.image.model}` }, dependsOn: ['body'], inputs: [], agent: 'production', skills: [] }] }, []);
  q.run = { schemaVersion: 1, id: 'multi-' + mode, boardId: 'board', conversationId: 'conversation', goal: '先写两镜分镜正文再生成两张图片', mode: 'autonomous', status: 'ready', revision: 1, createdAt: 1, updatedAt: 1, summary: draft.summary, assumptions: [], questions: [], events: [], applied: true, contextSignatures: {}, modelsSignature: api.agentModelsSignature(), limits: { ...api.DEFAULT_AGENT_LIMITS, maxCalls: 6, maxCost: 2, maxRetries: 0, maxParallel: 1, perModelParallel: 1, timeoutMs: 60000, allowUnknownCost }, authorization: { revision: 1, confirmedAt: 1 }, tasks: draft.tasks.map(t => ({ ...t, nodeId: `multi-${mode}_${t.id}`, status: 'pending', attempts: [], outputAssetIds: [], quality: [] })), goalSupervisor: { enabled: true, phase: 'executing', manifestFrozen: true, deliverables: [], receipts: [], answerHistory: [], coverage: [] } };
  api.validateAgentNodes(q.run); api.applyAgentNodes(q.run); check(q.board.nodes.length === 3 && q.board.edges.length === 2, '原bridge实际落图3节点和2条来源边');
  const schedulerPorts = { get: () => q.run, change: q.change, prepare: (task, signal) => api.prepareAgentMultiTask(q.run.id, task, signal), inspect: task => api.inspectAgentTask(q.run, task), execute: (task, before, signal, provider) => api.executeAgentTask(q.run, task, before, signal, provider) };
  await api.scheduleAgentRun(schedulerPorts, new AbortController().signal);
  if (isChar) {
    check(q.run.goalSupervisor.phase === 'waiting_user' && q.modelCalls === 0, '角色素材先用原提问暂停，零图片请求');
    const questionId=q.run.goalSupervisor.question.id, node=q.board.nodes.find(n=>n.data.agentCapability==='charCard'); check(q.run.goalSupervisor.question.options.includes('已确认素材'), '原问题提供继续选项');
    q.board.updateData(node.id,{deliverables:['portrait']}); await api.answerAgentMultiQuestion(q.run,questionId,'已确认素材');
    await q.change(run=>({...run,status:'ready',goalSupervisor:{...run.goalSupervisor,phase:'executing',question:undefined}}));
    await api.scheduleAgentRun(schedulerPorts,new AbortController().signal);
  }
  const task = q.run.tasks.find(t => t.id === 'draw'), a = task.attempts.at(-1);
  if (mode === 'success') {
    check(task.status === 'succeeded', '完整生产链路成功才succeeded：' + JSON.stringify({ status: task.status, error: task.error, quality: task.quality })); check(q.modelCalls === 2 && q.textCalls === 1, '正文一次，图片两笔'); check(a.imageRequests.length === 2 && a.imageRequests.every(r => r.status === 'done'), '原图片记录恰好两笔成功'); check(task.outputAssetIds.length === 2, '两镜资产齐全'); check(a.derived.checks.every(c => c.passed), '本轮确定性交付门全部通过'); check(!!api.agentDerivedEvidenceCurrent(q.run, task), '原持久证据可交付'); check(api.agentCallsWithImageRequests(q.run) === 3, '两笔图片替代父占位不重复计数');
  } else if (mode === 'char-human') { check(task.status === 'succeeded', '真实提问与继续后角色素材成功：'+task.error); check(q.modelCalls===1&&a.imageRequests.length===1,'只按用户确认后的一项收费'); check(q.board.nodes.find(n=>n.id===task.nodeId).data.results.portrait.length===1,'勾选的立绘有图'); check(q.board.nodes.find(n=>n.id===task.nodeId).data.results.turnaround===undefined,'已取消勾选的三视图未生成'); check(a.derived.checks.every(c=>c.passed),'角色交付检查全部通过'); }
  else if (mode === 'unknown-price') { check(task.status === 'waiting_approval', '未知费用需原授权按钮继续'); check(q.modelCalls === 0 && !a, '未知价未授权无图片意图或模型请求'); }
  else if (mode === 'refused') { check(task.status === 'failed', '模型明确拒绝保持failed'); check(q.modelCalls === 1 && a.imageRequests[0].status === 'failed', '拒绝不继续第二镜'); }
  else if (mode === 'unknown') { check(task.status === 'needs_review', '已提交未知等待人工核对'); check(q.modelCalls === 1 && a.imageRequests[0].status === 'unknown', '未知保留请求占位'); const count = q.modelCalls; await api.scheduleAgentRun(schedulerPorts, new AbortController().signal); check(q.modelCalls === count, '重开调度不自动重投已提交未知'); }
  else if (mode === 'bad-output') { check(task.status !== 'succeeded', '坏PNG不可交付'); check(q.modelCalls === 1, '坏图停止第二镜'); }
  cases.push({ mode, runStatus: q.run.status, status: task.status, calls: q.modelCalls, textCalls: q.textCalls, requests: a?.imageRequests?.map(r => ({ sequence: r.sequence, status: r.status, estimatedCost: r.estimatedCost })), failedChecks: task.quality.filter(c => !c.passed), error: task.error });
}
try {
  await server.listen(); browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--explicitly-allowed-ports=' + port] }); page = await browser.newPage(); page.on('pageerror', e => pageErrors.push(String(e))); await page.route('**/*', route => { const u = new URL(route.request().url()); if (u.origin !== origin && !['data:', 'blob:'].includes(u.protocol)) { q.externalRequests.push(u.origin); return route.abort(); } return route.continue(); }); await page.goto(origin + '/__multi-chain', { timeout: 120000 }); await page.waitForFunction(() => !!window.multiChain); images = await page.evaluate(() => window.multiChain.images); q.dimensions = src => page.evaluate(src => window.multiChain.dimensions(src), q.files.get(src)?.src ?? src);
  for (const mode of ['success', 'refused', 'unknown', 'bad-output']) await scenario(mode); await scenario('unknown-price', { unknownPrice: true }); await scenario('success', { unknownPrice: true, allowUnknownCost: true }); await scenario('char-human'); check(pageErrors.length === 0 && q.externalRequests.length === 0, '没有浏览器错误或真实网络');
  await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify({ checks, cases, pageErrors, externalRequests: q.externalRequests, realModelRequests: 0, exitCode: 0 }, null, 2) + '\n'); console.log(`PASS ${checks} native production chain assertions`);
} catch (error) { await fs.writeFile(path.join(evidence, 'failure.json'), JSON.stringify({ error: String(error.stack ?? error), cases, currentRun: q.run, pageErrors, externalRequests: q.externalRequests }, null, 2) + '\n'); throw error; } finally { await browser?.close(); await server.close(); }
