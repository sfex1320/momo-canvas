// 真实历史回放 + 原规划纠正回路的受控离线响应；不代表真实模型或付费生成验收。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { withAgentSignatureMock, completeAgentUnusedModule, actualAgentPlanningContextSource } from './qa/agent-test-support.mjs';
import { actualAgentFingerprintSource } from './qa/actual-agent-fingerprint.mjs';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath = resolve(process.env.MOMO_QA_STICKER_FIXTURE ?? 'work/build-cache/stk-fixtures/dog-sticker-run.json');
if (!existsSync(fixturePath)) throw Error(`缺少真实狗狗表情包夹具：${fixturePath}`);
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')), originalFixture = structuredClone(fixture);
const buildPure = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/goalSource';export * from './src/core/agentRuntime/mediaText';export * from './src/core/agentRuntime/rework';export * from './src/core/agentRuntime/capabilityDemand';export {AGENT_DERIVED_TASK_CONTEXT} from './src/core/agentRuntime/derivedTask';export {validateMediaPrompt} from './src/core/mediaPromptRules';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const pureModule = { exports: {} }; new Function('module', 'exports', 'require', buildPure.outputFiles[0].text)(pureModule, pureModule.exports, require);
const api = pureModule.exports, results = [], measurements = {};
const check = async (name, action) => { try { await action(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack }); } };
const task = (id, kind, data, dependsOn = [], inputs = []) => ({ id, goal: id, kind, data, dependsOn, inputs, agent: 'production', skills: [], priority: 50 });
const userText = fixture.goalSupervisor.originalUserGoal, photoId = Object.keys(fixture.contextSignatures)[0];
const resources = { skills: [...new Set(fixture.tasks.flatMap(t => t.skills))], comfyTemplates: [], imageNodeIds: [photoId], userText };
const accepted = JSON.parse(fixture.planningReceipts.find(receipt => receipt.status === 'accepted').responseText);
const plannedSource = accepted.tasks.find(t => t.kind === 'prompt');
const cleanScene = '圆润Q版卡通，柔和配色', cleanSubject = '小狗：大耳朵、短腿、胸背带';
const cleanTemplate = task('dog_stickers', 'creativePreset', { presetId: 'ai-sticker9', modelId: fixture.tasks.find(t => t.kind === 'imageGen').data.modelId, scene: cleanScene, subject: cleanSubject, background: 'transparent', aspect: '1:1', captions: ['开心', '比心', '点赞', '哭泣', '生气', '震惊', '害羞', '疑问', '晚安'], captionPosition: 'bottom' }, [], [photoId]);
const draft = tasks => ({ summary: '制作一套狗狗表情包', assumptions: [], questions: [], tasks });

await check('真实首节点1143字变为127字原话，规划正文保留在详细记录', () => {
  const before = structuredClone(accepted), mapped = api.agentGoalCanvasTasks(accepted.tasks, fixture.goal, fixture.questions, userText), first = mapped.find(t => t.id === plannedSource.id);
  assert.equal(fixture.tasks.find(t => t.kind === 'prompt').data.text.length, 1143); assert.equal(userText.length, 127);
  assert.equal(first.data.text, userText); assert.equal(first.planningText, plannedSource.data.text); assert(!first.data.text.includes('Agent补充执行要点'));
  assert.deepEqual(accepted, before); assert.equal(mapped.length, accepted.tasks.length, '流程复述不能伪装成第二份作品');
  measurements.firstPrompt = { before: 1143, after: first.data.text.length, planningCharactersInDetails: first.planningText.length };
});
await check('已答问题完整保留，媒体正文不加要求前缀', () => {
  const mapped = api.agentGoalCanvasTasks(accepted.tasks, fixture.goal, [{ text: '画风', answer: '圆润卡通' }], userText), first = mapped[0];
  assert(first.data.text.startsWith(userText)); assert(first.data.text.includes('画风：圆润卡通')); assert(!first.data.text.includes('本节点模型规划内容'));
  const body = '# 小狗三镜分镜\n镜头1：小狗从桌边抬头，柔和窗光照亮毛发。\n镜头2：小狗歪头望向镜头。\n镜头3：小狗举爪，尾巴轻摆。';
  const tasks = api.agentGoalCanvasTasks([task('requirements', 'prompt', { text: body }), task('video', 'videoGen', { prompt: '', duration: '5' }, ['requirements'])], '写一份小狗三镜分镜', []);
  const artifact = tasks.find(t => t.kind === 'prompt' && t.id !== 'requirements'); assert(artifact); assert.equal(artifact.data.text, body); assert.deepEqual(tasks.find(t => t.id === 'video').dependsOn, [artifact.id]); assert(!/Agent|规划|节点/.test(artifact.goal));
});
await check('真实八张旧链被双重文字输入规则拒绝，不能冒称旧prompt合格', () => {
  const brief = fixture.tasks.find(t => t.kind === 'prompt'), media = fixture.tasks.filter(t => t.kind === 'imageGen'); assert.equal(media.length, 8);
  for (const old of media) {
    assert(old.dependsOn.includes(brief.id));
    assert.throws(() => api.validateAgentPlanResources({ tasks: [brief, old] }, resources), /画面描述|文字上游|提示词/);
    assert(api.validateMediaPrompt(old.data.prompt, { localCaption: true }).some(issue => /配字|文字/.test(issue)), '历史模型画字要求必须被本地配字规则识别');
  }
  measurements.oldMedia = { count: media.length, rejectedForDuplicateTextInput: media.length };
});
await check('干净单模板直接通过，scene不混预算、编号或模型参数', () => {
  const parsed = api.validateAgentPlan(draft([cleanTemplate]), [photoId]); api.validateAgentPlanResources(parsed, resources);
  assert.equal(parsed.tasks.length, 1); assert.equal(parsed.tasks[0].kind, 'creativePreset'); assert.equal(parsed.tasks[0].data.presetId, 'ai-sticker9');
  assert.equal(parsed.tasks[0].data.scene, cleanScene); assert.equal(parsed.tasks[0].data.subject, cleanSubject);
  assert.deepEqual(api.validateMediaPrompt(cleanScene, { kind: 'template', localCaption: true }), []);
  for (const bad of ['预算10元，画一只小狗', 'n_abcdef 的小狗', '小狗，quality=low']) {
    assert.throws(() => {
      const polluted = api.validateAgentPlan(draft([{ ...cleanTemplate, data: { ...cleanTemplate.data, scene: bad } }]), [photoId]);
      api.validateAgentPlanResources(polluted, resources);
    }, /画面描述|提示词|预算|编号|模型参数/);
  }
});
await check('非表情模板画面1200字、表情画风60字边界', () => {
  const characterSheet = scene => task('character_sheet', 'creativePreset', { presetId: 'ai-char-sheet', modelId: cleanTemplate.data.modelId, scene }, [], [photoId]);
  const atLimit = api.validateAgentPlan(draft([characterSheet('景'.repeat(1200))]), [photoId]); api.validateAgentPlanResources(atLimit, resources);
  const tooLong = api.validateAgentPlan(draft([characterSheet('景'.repeat(1201))]), [photoId]);
  assert.throws(() => api.validateAgentPlanResources(tooLong, resources), /1200/);
  const sticker = scene => ({ ...cleanTemplate, data: { ...cleanTemplate.data, scene } });
  api.validateAgentPlan(draft([sticker('风'.repeat(60))]), [photoId]);
  assert.throws(() => api.validateAgentPlan(draft([sticker('风'.repeat(61))]), [photoId]), /表情画风须为不超过60字/);
});
await check('单张与视频超600字进入原资源校验拒绝', () => {
  for (const kind of ['imageGen', 'videoGen']) {
    const data = { prompt: '景'.repeat(601), ...(kind === 'videoGen' ? { duration: '5' } : {}) };
    assert.throws(() => api.validateAgentPlanResources(draft([task('too_long', kind, data)]), resources), /600/);
  }
});
await check('真实本地配字种类拒绝模型画字；模板captions也受同一规则约束', () => {
  const painting = task('paint', 'imageGen', { prompt: '画一只微笑小狗，顶部写上中文“开心”。' });
  const caption = task('caption', 'imageEdit', { operation: 'caption', text: '开心', position: 'bottom' }, ['paint']);
  const parsed = api.validateAgentPlan(draft([painting, caption]), []);
  assert.throws(() => api.validateAgentPlanResources(parsed, resources), /本地配字|模型生成文字/);
  assert.throws(() => api.validateAgentPlanResources(draft([{ ...cleanTemplate, data: { ...cleanTemplate.data, scene: '小狗举爪，添加文字：开心' } }]), resources), /本地配字|模型生成文字/);
});
await check('空prompt返工仍消费上游，只保留最新修改；编辑只送修改原文', () => {
  const upstream = '# 场景\n起因：小狗坐在窗边，柔光照亮毛发。\n结果：它举起前爪，尾巴轻摆。\n环境音：窗外鸟鸣\n引用资产：asset_old';
  const initial = { prompt: '' }, first = { ...initial, ...api.agentReworkPatch('imageGen', initial, '把围巾改成红色') };
  assert.equal(first.prompt, ''); assert.equal(first.promptModification, '把围巾改成红色');
  const latest = { ...first, ...api.agentReworkPatch('imageGen', first, '把围巾改成蓝色') }, media = api.agentMediaPrompt(latest, [upstream], { cleanText: true });
  assert(media.includes('小狗坐在窗边')); assert(media.includes('它举起前爪')); assert(media.endsWith('修改：把围巾改成蓝色')); assert(!media.includes('红色')); assert(!/# 场景|起因：|结果：|环境音|引用资产|asset_old/.test(media));
  const edit = api.agentReworkPatch('imageGen', { prompt: '原始完整生成词', results: ['selected-image'], picked: 0 }, '只把围巾改成绿色', undefined, undefined, { outputFingerprint: 'same', currentOutputFingerprint: 'same' });
  assert.equal(api.agentMediaPrompt(edit, [upstream], { cleanText: true }), '只把围巾改成绿色');
});
await check('llmText正文清洗保留作品及元数据，画布原文不变', () => {
  const original = '# 剧本\n起因：小狗听到门铃，耳朵竖起。\n发展：它跑到门边摇尾巴。\n环境音：门铃与脚步\n引用资产：dog-photo';
  const cleaned = api.cleanAgentMediaText(original);
  assert.equal(cleaned.body, '小狗听到门铃，耳朵竖起。\n它跑到门边摇尾巴。');
  assert.deepEqual(cleaned.metadata, { titles: ['剧本'], environmentSounds: ['门铃与脚步'], assetReferences: ['dog-photo'] }); assert(original.includes('起因：'));
  assert.equal(api.agentMediaPrompt({ prompt: '' }, [original], { cleanText: true }), cleaned.body); assert.equal(api.agentMediaPrompt({ prompt: '' }, [original]), original, '普通画布保持原行为');
});
await check('表情包需求能获得真实ai-sticker9完整模板与本地配字用法', () => {
  const view = api.projectAgentCapabilityContext({ originalGoal: userText, taskSchema: api.agentPlanJsonSchema([], [photoId]), derivedTaskKinds: api.AGENT_DERIVED_TASK_CONTEXT });
  assert(view._momoCapabilityView.fullKinds.includes('creativePreset'));
  assert.equal(view.derivedTaskKinds.creativePreset.detail, undefined); assert(JSON.stringify(view.derivedTaskKinds.creativePreset).includes('ai-sticker9')); assert(JSON.stringify(view.derivedTaskKinds.creativePreset).includes('captions'));
});

await check('原Runtime纠正回路：坏prompt被拒后一次改为单creativePreset，无brief和逐张生成', async () => {
  const q = globalThis.__promptHygiene = { runs: [], serial: 0, captures: [], applied: [], drafts: [draft([task('bad_image', 'imageGen', { prompt: '小狗，预算10元，runId=bad，quality=low' })]), draft([cleanTemplate])] };
  q.board = { activeId: 'hygiene-board', boards: { 'hygiene-board': { nodes: [], edges: [] } }, nodes: [{ id: photoId, type: 'image', selected: true, position: { x: 0, y: 0 }, data: { src: 'isolated-photo-reference' } }], edges: [] };
  q.context = { snapshot: { boardId: q.board.activeId, signatures: { [photoId]: 'photo-snapshot' } }, nodes: [{ id: photoId, kind: 'image', outputType: 'image' }] };
  const mocks = withAgentSignatureMock({
    '../stores/boardStore': 'export const useBoard={getState:()=>globalThis.__promptHygiene.board};',
    '../stores/agentStore': 'export const useAgent={getState:()=>({modelId:"local::qwen",imageModelId:"image::drawing",conversationId:"hygiene-conversation"})};',
    '../stores/assetStore': 'export const useAssets={getState:()=>({items:[]})};',
    '../stores/settingsStore': 'export const useSettings={getState:()=>({settings:{customProtocols:[],comfy:{host:""},imageRequest:{}}})};export const resolveModelCard=()=>{throw Error("禁止读取实际模型")};',
    '../stores/skillStore': 'export const useSkills={getState:()=>({skills:[],init:async()=>{}})};',
    '../stores/comfyStore': 'export const useComfy={getState:()=>({templates:[]})};',
    '../services/llm': 'export const chatStream=async(_card,messages,options)=>{const q=globalThis.__promptHygiene;q.captures.push({messages:structuredClone(messages),options:{...options,signal:undefined}});const result=q.drafts[q.captures.length-1];if(!result)throw Error("不得增加纠正请求");return{text:JSON.stringify(result),completion:{protocol:"ollama",complete:true,doneReason:"stop"}}};',
    '../utils': 'export const uid=()=>"hygiene_"+(++globalThis.__promptHygiene.serial);export const parseJsonLoose=JSON.parse;export const hashDataUrl=()=>"hash";export const isTauri=()=>false;',
    '../services/assetFiles': 'export const assetUrl=p=>p;',
    '../canvasTask/context': 'export const readCanvasContext=()=>globalThis.__promptHygiene.context;',
    '../canvasTask/plan': 'export const assertPlanContext=()=>{};',
    './models': 'export const agentModelsSignature=()=>"isolated-models";export const exactAgentModel=()=>({id:"local",model:"qwen",protocol:"ollama"});export const agentModelRegistry=()=>[];export const freezeAgentModel=t=>({...t.data});export const safeAgentText=(s,max=12000)=>s.slice(0,max);export const inspectAgentModel=()=>({estimatedCost:0,resource:"isolated-test"});export const agentModelAdmissionIdentity=()=>({role:"chat",modelKey:"local::qwen",protocol:"ollama"});',
    './store': 'const q=globalThis.__promptHygiene;export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:q.runs})};export const getAgentRun=id=>q.runs.find(r=>r.id===id);export const changeAgentRuns=async update=>{q.runs=update(q.runs)};export const changeAgentRun=async(id,update)=>{q.runs=q.runs.map(r=>r.id===id?update(r):r)};',
    './bridge': 'export const applyAgentNodes=run=>globalThis.__promptHygiene.applied.push(structuredClone(run));export const validateAgentNodes=()=>{};export const collectAgentInputAssetIds=()=>[];',
    '../services/comfy': 'export const queryComfyJob=()=>{throw Error("禁止Comfy")};',
    '../canvasTask/runnerPolicy': 'export const hasCanvasNodeFlight=()=>false;',
    '../runControl': 'export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const endTask=()=>{};export const beginTask=()=>new AbortController().signal;export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(_kind,_details,command)=>command();export const useRunTasks={getState:()=>({tasks:{}}),subscribe:()=>()=>{}};',
    '../runner': 'export const collectUpstream=()=>({texts:[]});export const collectUpstreamParts=()=>[];export const readCanvasNodeOutput=id=>({images:id===globalThis.__promptHygiene.board.nodes[0].id?["isolated-photo-reference"]:[],videos:[],audios:[],texts:[]});',
    './directorBridge': 'export const agentDirectorOperationActive=()=>false;',
    './derivedPlanResources': 'export const readAgentDerivedPlanResources=async()=>({imageNodeIds:[globalThis.__promptHygiene.board.nodes[0].id],videoNodeIds:[],audioNodeIds:[],textNodeIds:[],imageSizes:{}});',
  });
  const previousFetch = globalThis.fetch; let externalCalls = 0; globalThis.fetch = async () => { externalCalls++; throw Error('禁止网络'); };
  try {
    mocks['./models'] += '\n' + await actualAgentFingerprintSource() + '\n' + actualAgentPlanningContextSource();
    for (const [key, value] of Object.entries(mocks)) for (const suffix of ['.ts', '.tsx']) { const file = resolve('src/core/agentRuntime', key + suffix); if (existsSync(file)) { mocks[key] = completeAgentUnusedModule(value, file); break; } }
    const bundled = await build({ stdin: { contents: "export {proposeAgentGoal} from './src/core/agentRuntime/runtime';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent', plugins: [{ name: '规划外部边界隔离', setup(builder) { builder.onResolve({ filter: /\?agent-test-real$/ }, args => ({ path: args.path.replace(/\?agent-test-real$/, ''), namespace: 'file' })); builder.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path) ? { path: args.path, namespace: 'mock' } : undefined); builder.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js', resolveDir: resolve('src/core/agentRuntime') })); } }] });
    const runtime = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(runtime, runtime.exports, require);
    const id = await runtime.exports.proposeAgentGoal(userText, 'manual', { ...api.DEFAULT_AGENT_LIMITS, maxCalls: 24, maxRetries: 1, allowUnknownCost: true });
    assert.equal(q.captures.length, 2, '只使用既有一次纠正，不增加模型请求通道');
    const correction = q.captures[1].messages.at(-1).text; assert.match(correction, /未通过本地校验/); assert.match(correction, /画面描述|预算|编号|模型参数/);
    const run = q.runs.find(row => row.id === id); assert.deepEqual(run.tasks.map(t => t.kind), ['creativePreset']); assert.equal(run.tasks[0].data.presetId, 'ai-sticker9'); assert(!run.tasks.some(t => t.kind === 'prompt' || t.kind === 'imageGen'));
    assert.equal(run.planningReceipts[0].status, 'invalid'); assert.equal(run.planningReceipts[1].status, 'accepted'); assert.equal(q.applied.length, 1); assert.deepEqual(q.applied[0].tasks.map(t => t.kind), ['creativePreset']);
    const planningInput = JSON.parse(q.captures[0].messages[0].text); assert(planningInput._momoCapabilityView.fullKinds.includes('creativePreset')); assert(JSON.stringify(planningInput.derivedTasks.creativePreset).includes('ai-sticker9'));
    assert.match(q.captures[0].options.system, /单(?:一|个)(?:创意)?模板[^\n。]{0,100}直接|直接[^\n。]{0,60}模板/); assert.match(q.captures[0].options.system, /不先建[^\n。]{0,20}brief|(?:只有|仅|需要)[^\n。]{0,45}文字产物/);
    assert.equal(externalCalls, 0); measurements.controlledCorrection = { modelResponses: q.captures.length, actualModelRequests: 0, externalCalls, invalidReceipts: 1, acceptedReceipts: 1, finalKinds: run.tasks.map(t => t.kind), planningRequestCharacters: q.captures.map(call => call.options.system.length + call.messages.reduce((sum, message) => sum + message.text.length, 0)) };
  } finally { globalThis.fetch = previousFetch; delete globalThis.__promptHygiene; }
});

await check('真实夹具和原规划回包均未被改写', () => assert.deepEqual(fixture, originalFixture));
const report = { passed: results.filter(row => row.passed).length, failed: results.filter(row => !row.passed).length, fixture: fixturePath, measurements, results, actualModelRequests: 0, actualAppCalls: 0 };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-a2/evidence/prompt-hygiene'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'prompt-hygiene.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report)); if (report.failed) process.exitCode = 1;
