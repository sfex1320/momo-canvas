// 真实多步账本离线回放：媒体字节与模型端口均隔离，不读取 AppData，不调用真实模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { withAgentSignatureMock } from './qa/agent-test-support.mjs';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const saved = JSON.parse(readFileSync('work/build-cache/stk-fixtures/multistep-story-run.json', 'utf8')), original = structuredClone(saved);
const dir = resolve('src/core/agentRuntime'), mocks = withAgentSignatureMock({
  './store': 'export const getAgentRun=()=>{throw Error("禁止真实Store")};export const changeAgentRun=async()=>{throw Error("禁止真实写入")};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
  './bridge': 'export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
  './models': 'export const agentFingerprint=JSON.stringify;export const exactAgentModel=()=>{throw Error("禁止真实选模")};',
  // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
  './psdExportHost': `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
  '../stores/assetStore': 'export const useAssets={getState:()=>({items:[]})};',
  '../stores/boardStore': 'export const useBoard={getState:()=>({activeId:"",nodes:[]})};',
  '../stores/agentStore': 'export const useAgent={getState:()=>({conversationId:""})};',
  '../stores/settingsStore': 'export const useSettings={getState:()=>({settings:{comfy:{host:""}}})};export const resolveModelCard=()=>{throw Error("禁止真实选模")};',
  '../services/assetFiles': 'export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error("禁止真实文件")};export const assetToDataUrl=async()=>{throw Error("禁止真实媒体")};',
  '../services/llm': 'export const chatStream=async()=>{throw Error("禁止真实模型")};',
  '../modelMeta': 'export const chatCaps=()=>({vision:true});',
  '../pricing': 'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',
  '../imageInfo': 'export const imageDims=async()=>({w:1024,h:1024});',
  '../services/comfy': 'export const pingComfy=async()=>{throw Error("禁止网络")};export const queryComfyJob=async()=>{throw Error("禁止网络")};',
  './multiStepParts': 'export const inspectAgentPartsFile=()=>{throw Error("禁止拆件")};export const inspectAgentParts=inspectAgentPartsFile;export const agentPartsSelectionSignature=inspectAgentPartsFile;export const prepareAgentParts=inspectAgentPartsFile;export const runAgentParts=inspectAgentPartsFile;export const agentPartsFileSha256=inspectAgentPartsFile;',
  './derivedVideo': 'export const inspectAgentDerivedVideo=async()=>{throw Error("禁止视频")};',
  './derivedNodeHost': 'export const readAgentNewDerivedFacts=async()=>{throw Error("禁止派生")};',
  './runtime': 'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止恢复")};',
  './goalSupervisorHost': 'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
});
const byPath = new Map(Object.entries(mocks).map(([p, contents]) => [resolve(dir, p), contents]));
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/goalLifecycleHost';export * from './src/core/agentRuntime/goalQuality';export * from './src/core/agentRuntime/goalMediaParameters';export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/agentUserStatus';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent', plugins: [{ name: '离线执行边界', setup(b) {
  b.onResolve({ filter: /^\./ }, a => { const path = resolve(a.resolveDir, a.path).replace(/\.tsx?$/, ''); return byPath.has(path) && (!path.endsWith('modelMeta') || a.importer.replaceAll('\\', '/').endsWith('/goalLifecycleHost.ts')) ? { path, namespace: 'boundary' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'boundary' }, a => ({ contents: byPath.get(a.path), loader: 'ts', resolveDir: dir }));
} }] });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); const api = module.exports;
const signal = new AbortController().signal, results = [];
async function check(name, fn) { try { await fn(); results.push({ name, passed: true }); } catch (e) { results.push({ name, passed: false, error: e.stack }); } }
function fixture() {
  let run = structuredClone(saved); run.goalLifecycle.reviews = []; run.limits.maxCalls = 30; run.elapsedMs = 0;
  const images = run.tasks.filter(t => t.kind === 'imageGen'), assets = images.map((t, i) => ({ id: t.outputAssetIds[0], kind: 'image', name: t.goal, path: `memory:${i}`, boardId: run.boardId, agentRun: { runId: run.id, taskId: t.id, attemptId: t.attempts.at(-1).id } }));
  const requests = [], source = (_r, t) => JSON.stringify({ output: t.outputFingerprint, data: t.data, attempt: t.attempts.at(-1) });
  const ports = { get: () => run, change: async (_id, fn) => { const next = fn(structuredClone(run)); api.validateAgentGoalLifecycle(next); api.assertAgentGoalLifecycleTransition(run, next); run = next; }, list: () => [run], load: async () => {}, assets: () => assets, source,
    readUpstreamText: (_r, t) => ({ text: t.attempts.at(-1)?.textOutput ?? t.data.text, outputFingerprint: t.outputFingerprint }),
    readBytes: async p => new Uint8Array([0, 0, Number(p.slice(-1))]), dataUrl: async p => 'data:image/png;base64,' + Buffer.from([0, 0, Number(p.slice(-1))]).toString('base64'), dimensions: async () => ({ w: 1024, h: 1024 }),
    model: () => ({ card: { id: 'offline', model: 'vision', protocol: 'openai' }, vision: true, estimate: 0 }), callChat: async (_card, messages, options) => {
      const q = JSON.parse(messages[0].text); requests.push({ q, images: messages[0].images, system: options.system });
      const findings = q.criteria.map(c => { const pass = !/画质|quality/iu.test(c.source) && q.artifacts.filter(a => a.kind === 'image').length === 2; return { criterion: c.id, status: pass ? 'PASS' : 'UNVERIFIED', evidence: pass ? '隔离回执：两张图片均已输入；不代表真实视觉验收' : '第二张未提供或要求从外观判断画质', artifactIds: q.artifacts.map(a => a.id) }; });
      return { text: JSON.stringify({ status: findings.some(f => f.status === 'UNVERIFIED') ? 'UNVERIFIED' : 'PASS', findings }) };
    }, rework: async () => { throw Error('禁止真实返工'); }, continueGoal: async () => { throw Error('禁止真实继续'); }, queryOriginal: async () => 'unverified', recoverOriginal: async () => { throw Error('禁止真实恢复'); }, layoutVerified: () => false };
  return { get run() { return run; }, ports, requests, assets, host: api.createAgentGoalLifecycleHost(ports) };
}
await check('完成覆盖拒绝把两段插图描述充当三句话故事', () => {
  const coverage = saved.goalSupervisor.deliverables.map(d => ({ deliverableId: d.id, taskIds: d.kind === 'text' ? ['forest_prompt', 'creek_prompt'] : ['forest_image', 'creek_image'], evidence: '本轮已有实际产物' }));
  const result = api.verifyAgentGoalCompletion(saved, coverage); assert.equal(result.ok, false); assert.match(result.reason, /故事|文字成品|正文用途/);
});
await check('真实第二张依赖第一张但仍待做时不提前审核，产齐后再核对两张', async () => {
  const f = fixture(), second = f.run.tasks.find(t => t.id === 'creek_image'); assert(second.dependsOn.includes('forest_image'));
  second.status = 'pending'; second.attempts = []; second.outputAssetIds = []; delete second.outputFingerprint;
  const result = await f.host.prepareAgentGoalLifecycle(f.run.id, signal);
  assert.equal(result.blocked, false); assert.equal(result.reworked, false); assert.equal(f.requests.length, 0); assert.deepEqual(f.run.goalLifecycle.reviews, []);
  Object.assign(second, structuredClone(saved.tasks.find(t => t.id === 'creek_image')));
  const ready = await f.host.prepareAgentGoalLifecycle(f.run.id, signal); assert.equal(ready.blocked, false); assert.equal(f.requests.length, 2); assert(f.requests.every(r => r.images.length === 2));
});
await check('读取第二张实际尺寸期间模型端点变化时零审核与提交意图', async () => {
  const f = fixture(); let endpoint = 'http://model-before.invalid';
  f.ports.model = () => ({ card: { id: 'offline', model: 'vision', protocol: 'openai', baseUrl: endpoint }, vision: true, estimate: 0 });
  const originalDataUrl = f.ports.dataUrl; f.ports.dataUrl = async (...args) => { if (args[0] === f.assets[1].path) endpoint = 'http://model-after.invalid'; return originalDataUrl(...args); };
  await assert.rejects(f.host.prepareAgentGoalLifecycle(f.run.id, signal), /来源变化/);
  assert.equal(f.requests.length, 0); assert.deepEqual(f.run.goalLifecycle.reviews, []);
});
await check('两张成果都进入实际核查输入，低档由发送账本核实而非视觉判断', async () => {
  const f = fixture(), result = await f.host.prepareAgentGoalLifecycle(f.run.id, signal);
  assert.equal(result.blocked, false, result.reason); assert.equal(f.requests.length, 2);
  for (const { q, images } of f.requests) {
    assert.equal(images.length, 2); assert.deepEqual(q.artifacts.map(a => a.taskId), ['forest_image', 'creek_image'], '不同任务审核中的图片顺序应保持同一交付顺序');
    assert(!q.criteria.some(c => c.id === 'req-extra-1')); const facts = q.programFacts.runAdoptedOutputs.filter(r => r.kind === 'image'); assert.equal(facts.reduce((n, r) => n + r.count, 0), 2);
    assert(facts.every(r => r.parameters.configured.quality === 'low' && r.parameters.requests.every(s => s.sentParameters.quality === 'low' && s.sentParameters.size === '1024x1024' && s.sentParameters.model === 'gpt-image-2.6-flare')));
  }
  assert(f.run.goalLifecycle.reviews.filter(r => r.taskId.endsWith('_image')).every(r => r.report.findings.some(v => v.criterion === 'req-extra-1' && v.status === 'PASS')));
  await f.host.prepareAgentGoalLifecycle(f.run.id, signal); assert.equal(f.requests.length, 2, '同一组成果与参数事实不重复核查');
});
await check('发送账本与节点意图不同必须拦下，不能按节点low假通过', async () => {
  const f = fixture(); f.run.tasks.find(t => t.id === 'creek_image').attempts.at(-1).imageRequests[0].sentParameters.quality = 'high';
  const result = await f.host.prepareAgentGoalLifecycle(f.run.id, signal); assert.equal(result.blocked, true); assert.equal(f.requests.length, 0); assert.match(result.reason, /画质|质量/);
});
await check('缺实际发送记录保留无法确认，不让视觉猜参数', async () => {
  const f = fixture(); delete f.run.tasks.find(t => t.id === 'creek_image').attempts.at(-1).imageRequests[0].sentParameters;
  const result = await f.host.prepareAgentGoalLifecycle(f.run.id, signal); assert.equal(result.blocked, true); assert.equal(f.requests.length, 0); assert.doesNotMatch(result.reason, /UNVERIFIED|programFacts|\brun\b/i); assert.match(result.reason, /无法.*确认/);
});
await check('发送尺寸达标但实际图片缩小不能作为尺寸交付通过', async () => {
  const f = fixture(); f.run.goal += '，尺寸为1024×1024'; f.run.goalSupervisor.originalGoal = f.run.goal;
  f.run.goalSupervisor.deliverables.push({ id: 'exact-size', kind: 'image', title: '尺寸为1024×1024', sourceText: '尺寸为1024×1024', required: true, minCount: 2, source: 'original-goal' });
  f.ports.dimensions = async () => ({ w: 512, h: 512 });
  const result = await f.host.prepareAgentGoalLifecycle(f.run.id, signal); assert.equal(result.blocked, true); assert.equal(f.requests.length, 0); assert.match(result.reason, /实际.*尺寸|实际.*像素/);
});
await check('相关第二张来源变化时拒绝正在核查的第一张结论', async () => {
  const f = fixture(), originalCall = f.ports.callChat;
  f.ports.callChat = async (...args) => { const response = await originalCall(...args); f.run.tasks.find(t => t.id === 'creek_image').outputFingerprint = 'changed'; return response; };
  await assert.rejects(f.host.prepareAgentGoalLifecycle(f.run.id, signal), /来源|变化/);
  assert(f.run.goalLifecycle.reviews.some(r => r.status === 'unknown'));
});
await check('真实旧停止原因转换为完成成果、未确认事项和可采用的普通话', () => {
  const message = api.agentStopMessage(saved.goalSupervisor.stopReason); assert.doesNotMatch(message, /UNVERIFIED|programFacts|\brun\b/i); assert.match(message, /无法自动确认/); assert.match(message, /直接采用/); assert.match(message, /还有 2 项/); assert(message.length < 180, '旧诊断只展示未确认事项，不能把已确认的画面长段落混入');
  const status = api.agentRunUserStatus(saved, { delivered: false, stats: { active: 5, activeDone: 5 }, results: [{ kind: 'media', title: '插图 1' }, { kind: 'media', title: '插图 2' }] }); assert.doesNotMatch(status.message, /UNVERIFIED|programFacts|\brun\b/i); assert.match(status.message, /两张插图|2 张插图/);
});

function mediaFacts(f) {
  const artifacts = f.assets.map(asset => ({ id: asset.id, assetId: asset.id, kind: 'image', width: 1024, height: 1024, taskId: asset.agentRun.taskId }));
  const facts = { currentAttempt: {}, runAdoptedOutputs: f.run.tasks.filter(t => t.kind === 'imageGen').map(t => ({ taskId: t.id, kind: 'image', count: t.outputAssetIds.length, parameters: api.goalMediaParameters(f.run, t, t.outputAssetIds) })) };
  return { artifacts, facts };
}
await check('尺寸模型和实际张数由程序核对，混合条款仍保留画面内容', () => {
  const f = fixture(), { artifacts, facts } = mediaFacts(f);
  const criteria = [{ id: 'size', source: '尺寸为1024×1024', instruction: '尺寸为1024×1024' }, { id: 'model', source: '使用gpt-image-2.6-flare', instruction: '使用gpt-image-2.6-flare' }, { id: 'count', source: '只生成2张图片', instruction: '恰好两张图片' }, { id: 'mixed', source: '低档画质的小狗站在红色桥上', instruction: '低档画质的小狗站在红色桥上' }];
  const result = api.reviewGoalMediaParameters(criteria, artifacts, facts);
  assert(result.findings.every(f => f.status === 'PASS')); assert.deepEqual(result.criteria.map(c => c.id), ['mixed']); assert.match(result.criteria[0].source, /小狗站在红色桥上/); assert.doesNotMatch(result.criteria[0].source, /低档画质/);
  const upper = api.reviewGoalMediaParameters([{ id: 'upper', source: '最多1张图片', instruction: '最多一张' }], artifacts, facts); assert.equal(upper.findings[0].status, 'FAIL', '明确最多不能按至少放行');
});
await check('共用跨图内容要求时，各张画质只核对该条款指定成果', () => {
  const f=fixture();f.run.tasks.find(t=>t.id==='creek_image').attempts.at(-1).imageRequests[0].sentParameters.quality='high';
  const {artifacts,facts}=mediaFacts(f);
  const result=api.reviewGoalMediaParameters([{id:'first-low',source:'画质用低档',instruction:'第一张低档',taskIds:['forest_image']},{id:'second-high',source:'画质用高档',instruction:'第二张高档',taskIds:['creek_image']}],artifacts,facts);
  assert.equal(result.criteria.length,0);assert.deepEqual(result.findings.map(f=>f.status),['PASS','PASS']);assert(result.findings.every(f=>f.artifactIds.length===1));
});
await check('生产准备核查也按第一张第二张的原文范围匹配不同画质', async () => {
  const f=fixture();f.run.goal='画2张不同场景插图，第一张画质用低档，第二张画质用高档。';f.run.goalSupervisor.originalGoal=f.run.goal;f.run.goalSupervisor.originalUserGoal=f.run.goal;
  f.run.goalSupervisor.deliverables=[{id:'images',title:'不同场景插图',sourceText:'画2张不同场景插图',kind:'image',minCount:2,required:true},{id:'first',title:'第一张低档',sourceText:'第一张画质用低档',kind:'image',minCount:1,required:true},{id:'second',title:'第二张高档',sourceText:'第二张画质用高档',kind:'image',minCount:1,required:true}];
  f.run.tasks.find(t=>t.id==='creek_image').attempts.at(-1).imageRequests[0].sentParameters.quality='high';
  const result=await f.host.prepareAgentGoalLifecycle(f.run.id,signal);assert.equal(result.blocked,false,result.reason);assert.equal(f.requests.length,2);
});
await check('参数事实不能接收其他任务、旧版本或失败请求冒认', () => {
  const f = fixture(), t = f.run.tasks.find(t => t.id === 'forest_image'), original = structuredClone(t.attempts.at(-1).imageRequests[0]);
  for (const patch of [{ runId: 'other' }, { boardId: 'other' }, { taskId: 'other' }, { nodeId: 'other' }, { attemptId: 'old' }, { status: 'failed' }, { assetIds: ['other'] }]) {
    t.attempts.at(-1).imageRequests = [{ ...original, ...patch }]; assert.equal(api.goalMediaParameters(f.run, t, t.outputAssetIds).requests.length, 0);
  }
});
await check('不能只引用另一张图就为当前任务出具内容通过报告', async () => {
  const f=fixture(), imageTasks=f.run.tasks.filter(t=>t.kind==='imageGen'), artifacts=imageTasks.map(t=>{const a=t.attempts.at(-1);return {id:t.outputAssetIds[0],assetId:t.outputAssetIds[0],kind:'image',runId:f.run.id,boardId:f.run.boardId,taskId:t.id,attemptId:a.id,revision:f.run.revision,attemptSignature:a.signature,sourceSignature:t.outputFingerprint};});
  const report=await api.reviewGoalTaskQuality({run:f.run,taskId:imageTasks[0].id,artifacts:[artifacts[0]],relatedArtifacts:[artifacts[1]],criteria:[{id:'cross',source:'两张图的场景不同',instruction:'两张图的场景不同',taskIds:imageTasks.map(t=>t.id)}],signal},{readCurrentSource:async()=>'same',inspectTechnical:async()=>[],loadImage:async()=>({dataUrl:'data:image/png;base64,AAAA'}),visualReview:async()=>({status:'PASS',findings:[{criterion:'cross',status:'PASS',evidence:'只核对了第二张',artifactIds:[artifacts[1].id]}]})});
  assert.equal(report.verdict,'UNVERIFIED');assert.match(report.findings.at(-1).evidence,/无效|遗漏|引用/);
});
await check('只有纯审美偏好的未核实保留为建议，具体画面缺失仍阻断', async () => {
  const f = fixture(), t = f.run.tasks.find(t => t.id === 'forest_image'), a = t.attempts.at(-1), artifact = { id: t.outputAssetIds[0], assetId: t.outputAssetIds[0], kind: 'image', runId: f.run.id, boardId: f.run.boardId, taskId: t.id, attemptId: a.id, revision: f.run.revision, attemptSignature: a.signature, sourceSignature: t.outputFingerprint };
  const ports = { readCurrentSource: async () => 'same', inspectTechnical: async () => [], loadImage: async () => ({ dataUrl: 'data:image/png;base64,AAAA' }), visualReview: async q => ({ status: 'UNVERIFIED', findings: q.criteria.map(c => ({ criterion: c.id, status: 'UNVERIFIED', evidence: '该审美偏好无法客观确认', artifactIds: [artifact.id] })) }) };
  const report = await api.reviewGoalTaskQuality({ run: f.run, taskId: t.id, artifacts: [artifact], criteria: [{ id: 'aesthetic', source: '画面美观', instruction: '画面美观' }], signal }, ports);
  assert.equal(report.verdict, 'PASS'); assert.equal(report.findings.at(-1).status, 'UNVERIFIED'); assert.equal(report.findings.at(-1).advisory, true, '保留未核实事实，不能把审美喜好写成已验证');
  const missing = await api.reviewGoalTaskQuality({ run: f.run, taskId: t.id, artifacts: [artifact], criteria: [{ id: 'dog', source: '红围巾小狗', instruction: '红围巾小狗' }], signal }, ports); assert.equal(missing.verdict, 'UNVERIFIED'); assert(!missing.findings.at(-1).advisory);
});

assert.deepEqual(saved, original, '真实夹具不可改写');
const summary = { fixture: 'multistep-story-run.json', passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, actualModelRequests: 0, actualAppDataReads: 0, results };
const out = process.env.MOMO_QA_EVIDENCE; if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'multistep-delivery.json'), JSON.stringify(summary, null, 2)); }
console.log(JSON.stringify(summary, null, 2)); process.exitCode = summary.failed ? 1 : 0;
