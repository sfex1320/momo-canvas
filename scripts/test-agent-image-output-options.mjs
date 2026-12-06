// Agent 生图参数合同：真实规划、选模、增量与 MCP 模块；只隔离状态与执行边界，不请求模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = process.cwd(), req = createRequire(path.join(root, 'package.json'));
const ts = req('typescript'), { build } = createRequire(req.resolve('vite'))('esbuild');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/stk/stk-agent/options-test');
const temp = path.resolve(process.env.TEMP ?? 'work/build-cache/stk-agent');
assert.equal(path.parse(temp).root.toLowerCase(), 'g:\\', '测试临时目录必须位于 G 盘');
const tests = [], hashes = {}, q = { agent: {}, seq: 0, calls: 0, writes: 0 };
const previousFetch = globalThis.fetch;
globalThis.__stkOptions = q;
globalThis.fetch = async () => { q.calls++; throw Error('本专项禁止真实网络与模型请求'); };
await fs.mkdir(evidence, { recursive: true });

async function test(name, fn) {
  try { await fn(); tests.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
  catch (error) { tests.push({ name, status: 'FAIL', error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error); }
}
const provider = (id, model, protocol = 'openai', baseUrl = 'https://fixture.invalid/v1') => ({
  id, name: '测试' + id, baseUrl, apiKey: '', models: { image: { protocol, models: [model] } },
});
function reset(providers = [provider('g26', 'gpt-image-2.6-flare'), provider('g25', 'gpt-image-2.5'), provider('flat', 'flux'), provider('quota', 'gpt-image-2.6-flare', 'codex')]) {
  q.agent = {};
  q.settings = { models: { providers, defaults: {} }, customProtocols: [], pricing: { overrides: {} }, search: {}, comfy: { host: 'http://127.0.0.1:8188' }, mcp: { servers: [], localServer: { enabled: true } } };
  q.nodes = []; q.edges = [];
  q.board = { getState: () => ({ activeId: 'board', boards: { board: {} }, nodes: q.nodes, edges: q.edges }), subscribe: () => () => {} };
}
const task = (data = {}, extra = {}) => ({ id: 'picture', kind: 'imageGen', goal: '根据同一形象制作素材', data: { prompt: '卡通形象', count: 1, modelId: 'g26::gpt-image-2.6-flare', ...data }, dependsOn: [], inputs: [], agent: 'production', skills: [], priority: 50, ...extra });
const plan = (t) => ({ summary: '素材计划', assumptions: [], questions: [], tasks: [t] });
const resources = (imageOutputValidator) => ({ skills: [], comfyTemplates: [], imageNodeIds: ['photo'], textNodeIds: ['words'], imageOutputValidator });
const fields = ['background', 'outputFormat', 'gifFrameCount', 'gifFrameMs', 'gifSize', 'complexity', 'svgModel', 'svgReasoning'];
const allData = { background: 'transparent', outputFormat: 'png', gifFrameCount: 8, gifFrameMs: 120, gifSize: 'auto', complexity: 'medium', svgModel: 'gpt-5', svgReasoning: 'high' };
const sha = text => createHash('sha256').update(text).digest('hex');

try {
  reset();
  const storeText = await fs.readFile(path.join(root, 'src/core/stores/settingsStore.ts'), 'utf8');
  const storeSource = ts.createSourceFile('settingsStore.ts', storeText, ts.ScriptTarget.Latest, true);
  const helperNames = ['flattenCard', 'selectModel', 'resolveModelCard', 'providersOfRole'];
  const helpers = helperNames.map(name => { const n = storeSource.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name); assert(n, name); return n.getText(storeSource); }).join('\n');
  const core = path.join(root, 'src/core');
  const storeMock = `import {isMockModelKey,isMockProvider,MOCK_PROVIDER_ID} from '${path.join(core, "mockProviderPolicy.ts").replaceAll("\\", "/")}';import {modelKey,splitModelKey} from '${path.join(core, 'modelKeys.ts').replaceAll('\\', '/')}';export {modelKey,splitModelKey};import {flattenModelCard} from '${path.join(core, 'modelCards.ts').replaceAll('\\', '/')}';const q=globalThis.__stkOptions;export const useSettings={getState:()=>({settings:q.settings}),subscribe:()=>()=>{},setState:()=>{q.writes++;throw Error('测试禁止写设置')}};const useLocalGguf={getState:()=>({models:[]})},injectLocalGgufProviders=p=>p,ROLE_LABEL={chat:'对话',image:'绘画',video:'视频'},useLocalAsr={getState:()=>{throw Error('测试不查询ASR')}};${ts.transpile(helpers, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext })}`;
  const mocks = new Map([
    [path.join(core, 'stores/settingsStore'), storeMock],
    [path.join(core, 'stores/agentStore'), 'export const useAgent={getState:()=>globalThis.__stkOptions.agent};'],
    [path.join(core, 'stores/boardStore'), 'export const useBoard={getState:()=>globalThis.__stkOptions.board.getState(),subscribe:()=>()=>{}};export const defaultData=()=>({status:"idle",results:[],count:1});export const wouldCycle=(edges,from,to)=>{const seen=new Set();const walk=id=>id===from||(!seen.has(id)&&(seen.add(id),edges.filter(e=>e.source===id).some(e=>walk(e.target))));return walk(to)};'],
    [path.join(core, 'stores/assetStore'), 'export const useAssets={getState:()=>({items:[]})};'],
    [path.join(core, 'stores/comfyStore'), 'export const useComfy={getState:()=>({templates:[]}),subscribe:()=>()=>{}};'],
    [path.join(core, 'stores/directorStore'), 'export const useDirector={getState:()=>({getById:()=>undefined})};'],
    [path.join(core, 'stores/uiStore'), 'export const useUi={getState:()=>({}),subscribe:()=>()=>{}};export const toast=()=>{};export const pushError=()=>{throw Error("禁止执行边界报错")};'],
    [path.join(core, 'capability/budget'), 'export const budgetGate=()=>({});'],
    [path.join(core, 'runner'), 'export const RUNNABLE_KINDS=["imageGen","videoGen","comfy"];export const collectUpstream=()=>({images:[],videos:[],texts:[]});export const flowRunNodeIds=id=>[id];export const orderedInEdges=(id,nodes,edges)=>edges.filter(e=>e.target===id);export const runFlow=()=>{throw Error("禁止执行模型")};export const runCanvasTaskNode=()=>{throw Error("禁止执行模型")};'],
    [path.join(core, 'runControl'), 'export const useRunTasks={getState:()=>({tasks:{}})};export const beginTask=()=>{throw Error("禁止执行")};export const endTask=()=>{};export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const trackRunCommand=()=>{throw Error("禁止执行")};export const acquireSlot=()=>{throw Error("禁止执行")};export const isAbortError=e=>e?.name==="AbortError";'],
  ]);
  const optionPath = path.join(core, 'agentRuntime/imageOutputOptions.ts');
  const baseline = process.argv.includes('--baseline');
  const hasOptions = !baseline && await fs.access(optionPath).then(() => true, () => false);
  const baselinePaths = new Set(['agentRuntime/plan.ts', 'agentRuntime/models.ts', 'agentRuntime/goalPlan.ts', 'agentRuntime/incrementalPlan.ts', 'localMcp/tasks.ts'].map(file => path.join(core, file)));
  const contents = [
    "export * from './src/core/agentRuntime/plan';",
    "export * from './src/core/agentRuntime/models';",
    "export * from './src/core/agentRuntime/goalPlan';",
    "export * from './src/core/agentRuntime/incrementalPlan';",
    "export * from './src/core/localMcp/tasks';",
    "export {resolveModelCard} from './src/core/stores/settingsStore';",
    hasOptions ? "export * from './src/core/agentRuntime/imageOutputOptions';" : '',
  ].join('\n');
  const built = await build({ stdin: { resolveDir: root, contents }, bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent', loader: { '.md': 'text' }, plugins: [{
    name: '只隔离配置与执行边界', setup(b) {
      b.onResolve({ filter: /^\./ }, a => { const key = path.resolve(a.resolveDir, a.path).replace(/\.tsx?$/u, ''); return mocks.has(key) ? { path: key, namespace: 'qa' } : undefined; });
      b.onLoad({ filter: /.*/, namespace: 'qa' }, a => ({ contents: mocks.get(a.path), loader: 'js', resolveDir: core }));
      if (baseline) b.onLoad({ filter: /\.ts$/ }, a => baselinePaths.has(a.path) ? { contents: execFileSync('git', ['show', 'ca72a625:' + path.relative(root, a.path).replaceAll('\\', '/')], { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }), loader: 'ts', resolveDir: path.dirname(a.path) } : undefined);
    },
  }] });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, req);
  const api = module.exports;

  await test('首次规划开放全部8个原生生图字段，落地值不丢失', () => {
    for (const field of fields) assert(api.AGENT_FIELDS.imageGen.includes(field), field + ' 没有进入字段白名单');
    const p = api.validateAgentPlan(plan(task(allData)), []);
    for (const field of fields) assert.equal(p.tasks[0].data[field], allData[field]);
  });
  await test('JSON schema 枚举与边界和 ImageGenData 一致', () => {
    const schema = api.agentPlanJsonSchema().properties.tasks.items.anyOf.find(t => t.properties.kind.const === 'imageGen').properties.data.properties;
    assert.deepEqual(schema.background.enum, ['transparent']);
    assert.deepEqual(schema.outputFormat.enum, ['png', 'gif', 'svg']);
    assert.equal(schema.gifFrameCount.type, 'integer'); assert.equal(schema.gifFrameCount.minimum, 2); assert.equal(schema.gifFrameCount.maximum, 16);
    assert.equal(schema.gifFrameMs.minimum, 20); assert.equal(schema.gifFrameMs.maximum, 2000);
    assert.deepEqual(schema.gifSize.enum, ['auto', 'inherit']); assert.deepEqual(schema.complexity.enum, ['low', 'medium', 'high']);
    assert.deepEqual(schema.svgReasoning.enum, ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']); assert.equal(schema.svgModel.type, 'string'); assert.equal(schema.svgModel.maxLength, 100);
  });
  await test('白名单后仍拒绝错误枚举/数值/类型/过长SVG模型，边界有效', () => {
    const invalid = { background: ['opaque', '', true], outputFormat: ['webp', 1], gifFrameCount: [1, 17, 2.5, '8'], gifFrameMs: [19, 2001, NaN, Infinity, '200'], gifSize: ['1024', false], complexity: ['auto', 3], svgReasoning: ['extreme', 3], svgModel: ['x'.repeat(101), 1] };
    for (const [field, values] of Object.entries(invalid)) for (const value of values) assert.throws(() => api.validateAgentPlan(plan(task({ [field]: value })), []), `${field}=${value}`);
    for (const gifFrameCount of [2, 16]) for (const gifFrameMs of [20, 2000]) assert.doesNotThrow(() => api.validateAgentPlan(plan(task({ outputFormat: 'gif', gifFrameCount, gifFrameMs })), []));
  });
  await test('首次规划拒绝GIF透明及SVG多张，无静默降级', () => {
    assert.throws(() => api.validateAgentPlan(plan(task({ outputFormat: 'gif', background: 'transparent' })), []), /GIF.*透明|透明.*GIF/);
    assert.throws(() => api.validateAgentPlan(plan(task({ outputFormat: 'svg', count: 2 })), []), /SVG.*1|SVG.*单/);
  });
  await test('最终选模校验透明/GIF/SVG/复杂度，不支持时含任务/模型/可替代模型键', () => {
    reset();
    const cases = [{ background: 'transparent' }, { outputFormat: 'gif', gifFrameCount: 8 }, { outputFormat: 'svg' }, { complexity: 'low' }];
    for (const data of cases) {
      assert.doesNotThrow(() => api.freezeAgentModel(task(data)));
      const t = task({ ...data, modelId: 'flat::flux' });
      assert.throws(() => api.freezeAgentModel(t), e => /picture|根据同一形象/.test(e.message) && /flux/.test(e.message) && e.message.includes('g26::gpt-image-2.6-flare'));
    }
    assert.doesNotThrow(() => api.freezeAgentModel(task({ modelId: 'g25::gpt-image-2.5', background: 'transparent' })));
    assert.throws(() => api.freezeAgentModel(task({ modelId: 'g25::gpt-image-2.5', outputFormat: 'gif' })), /g26::gpt-image-2\.6-flare/);
    assert.throws(() => api.freezeAgentModel(task({ modelId: 'quota::gpt-image-2.6-flare', background: 'transparent' })), /透明/);
  });
  await test('没有支持模型时说明当前能力缺失，拒绝仅帧数/SVG设置的静默丢参', () => {
    reset([provider('flat', 'flux')]);
    for (const [data, label] of [[{ background: 'transparent' }, /当前没有可用的支持透明背景/], [{ outputFormat: 'gif' }, /当前没有可用的支持动图/]]) assert.throws(() => api.freezeAgentModel(task({ ...data, modelId: 'flat::flux' })), label);
    for (const data of [{ gifFrameCount: 8 }, { gifFrameMs: 120 }, { gifSize: 'inherit' }, { svgModel: 'gpt-5' }, { svgReasoning: 'high' }]) assert.throws(() => api.freezeAgentModel(task({ ...data, modelId: 'flat::flux' })), /支持|2\.6/);
    reset();
  });
  await test('模型目录只写true能力，Grsai按实际OpenAI路由判定，规划压缩保留能力', () => {
    reset(); reset([...q.settings.models.providers, provider('grsai', 'gpt-image-2.6-sunburst', 'gemini', 'https://grsaiapi.com')]);
    const rows = api.agentModelRegistry(), projected = api.agentPlanningModelContext(rows);
    assert.deepEqual(rows.find(r => r.key === 'g26::gpt-image-2.6-flare').imageFeatures, { transparent: true, gif: true, svg: true, complexity: true, markup: true });
    assert.deepEqual(rows.find(r => r.key === 'g25::gpt-image-2.5').imageFeatures, { transparent: true, markup: true });
    for (const row of rows) assert(Object.values(row.imageFeatures ?? {}).every(v => v === true));
    assert.equal(rows.find(r => r.key === 'flat::flux').imageFeatures?.gif, undefined); assert.equal(rows.find(r => r.key.startsWith('quota::')).imageFeatures?.transparent, undefined);
    assert.equal(rows.find(r => r.key.startsWith('grsai::')).imageFeatures.gif, true);
    for (const row of rows) assert.deepEqual(projected.models.find(r => r.key === row.key).imageFeatures, row.imageFeatures);
    const before = JSON.stringify(rows.map(({ imageFeatures, ...row }) => row)).length, after = JSON.stringify(rows).length;
    const planningBefore = JSON.stringify({ ...projected, models: projected.models.map(({ imageFeatures, ...row }) => row) }).length, planningAfter = JSON.stringify(projected).length;
    q.contextGrowth = { models: rows.length, registryCharactersBefore: before, registryCharactersAfter: after, addedCharacters: after - before, planningCharactersBefore: planningBefore, planningCharactersAfter: planningAfter, planningAddedCharacters: planningAfter - planningBefore };
    assert.equal(q.writes, 0);
  });
  await test('资源校验在落地前拒绝SVG直接图片与图片任务依赖，文字依赖仍可用', () => {
    reset();
    const svg = task({ outputFormat: 'svg' }, { inputs: ['photo'] });
    assert.throws(() => api.validateAgentPlanResources(api.validateAgentPlan(plan(svg), ['photo']), resources(api.validateAgentImageTask)), /SVG.*参考|SVG.*图片/);
    const source = task({}, { id: 'source' }), derived = task({ outputFormat: 'svg' }, { dependsOn: ['source'] });
    assert.throws(() => api.validateAgentPlanResources(api.validateAgentPlan({ ...plan(derived), tasks: [source, derived] }, []), resources(api.validateAgentImageTask)), /SVG.*参考|SVG.*图片/);
    const words = { id: 'words', kind: 'prompt', goal: '矢量图描述', data: { text: '一颗星星' }, agent: 'creative', dependsOn: [], inputs: [], skills: [] };
    assert.throws(() => api.validateAgentPlanResources(api.validateAgentPlan({ ...plan(derived), tasks: [words, { ...derived, dependsOn: ['words'] }] }, []), resources(api.validateAgentImageTask)), /文字上游|上游正文/, '自写完整提示词不能再连文字上游');
    assert.doesNotThrow(() => api.validateAgentPlanResources(api.validateAgentPlan({ ...plan(derived), tasks: [words, { ...derived, data: { ...derived.data, prompt: '' }, dependsOn: ['words'] }] }, []), resources(api.validateAgentImageTask)), '留空提示词仍可读取文字上游，SVG的图片来源禁令不扩大到文字');
  });
  await test('实际runtime首次规划与追加资源对象合并保留独立生图和派生任务图片来源', async () => {
    const source = await fs.readFile(path.join(core, 'agentRuntime/runtime.ts'), 'utf8');
    const sf = ts.createSourceFile('runtime.ts', source, ts.ScriptTarget.Latest, true), calls = [];
    const visit = node => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'validateAgentPlanResources') {
        assert(ts.isObjectLiteralExpression(node.arguments[1]), '校验资源须来自可求值的实际参数对象');
        let parent = node.parent;
        while (parent && !ts.isFunctionDeclaration(parent)) parent = parent.parent;
        calls.push({ phase: parent?.name?.text ?? 'unknown', expression: node.arguments[1].getText(sf) });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf); assert.equal(calls.length, 2, '首次规划和后续追加必须都核验实际资源对象');
    const env = { context: { snapshot: { signatures: { photo: 'sig' } } }, drafts: [{ inputs: ['photo'] }], readCanvasNodeOutput: () => ({ images: ['photo.png'] }), derivedResources: { imageNodeIds: ['derived-photo'] }, run: { tasks: [], goal: 'goal', questions: [] }, skillCatalog: [], skills: [], useComfy: { getState: () => ({ templates: [] }) }, sourceImageSizes: {}, requirementImageNodeIds: [], imageSizes: {}, freezeAgentModel: () => { throw Error('资源构造不得执行或换模型'); } };
    const actual = calls.map(({ phase, expression }) => {
      const evaluate = new Function(...Object.keys(env), ts.transpile('return (' + expression + ');', { target: ts.ScriptTarget.ES2022 }));
      return { phase, imageNodeIds: evaluate(...Object.values(env)).imageNodeIds };
    });
    hashes['src/core/agentRuntime/runtime.ts'] = sha(source);
    await fs.writeFile(path.join(evidence, 'runtime-image-resources.json'), JSON.stringify({ source: hashes['src/core/agentRuntime/runtime.ts'], actual, expected: ['derived-photo', 'photo'] }, null, 2) + '\n');
    assert.deepEqual(actual.map(row => [...row.imageNodeIds].sort()), calls.map(() => ['derived-photo', 'photo']), '混合任务的派生来源不能覆盖独立生图参考照片');
  });
  await test('总控追加和增量计划仍按相同字段及组合拒绝', () => {
    reset();
    const run = { id: 'run', boardId: 'board', schemaVersion: 1, applied: true, revision: 1, status: 'paused', tasks: [], questions: [], goal: '制作形象素材', contextSignatures: {}, goalSupervisor: { enabled: true, deliverables: [] }, limits: { maxCalls: 12 } };
    for (const data of [{ outputFormat: 'gif', background: 'transparent' }, { outputFormat: 'svg', count: 2 }, { gifFrameCount: 17 }]) assert.throws(() => api.appendAgentGoalPlan(run, [task(data)], []));
    const original = { ...task(), nodeId: 'run_picture', status: 'pending', attempts: [], outputAssetIds: [], quality: [] };
    const board = { activeId: 'board', nodes: [{ id: original.nodeId, type: 'imageGen', position: { x: 0, y: 0 }, data: { ...original.data } }], edges: [] };
    const snapshot = { run: { ...run, tasks: [original] }, board, assets: [], files: [], inFlightNodeIds: [] };
    const ports = { fingerprint: api.agentFingerprint, callCount: () => 0, describeTask: () => ({ signature: 'current-input', outputFingerprint: '', inputAssetIds: [], requiredAssetIds: [] }), sourceUrl: a => a.path, previewRework: () => ({ outputFormat: 'gif', background: 'transparent' }), validateImageOutput: api.validateAgentImageTask };
    const result = api.planAgentIncrementalChange(snapshot, { kind: 'task-rework', taskId: 'picture', instruction: '生成透明动图' }, ports);
    assert.notEqual(result.status, 'ready', '返工增量不能跳过生图组合校验');
    assert(result.conflicts.some(c => /GIF.*透明|透明.*GIF/.test(c.message)));
  });
  await test('增量返工使用最终模型与图片来源校验，缺能力校验或未知字段不能放行', () => {
    reset();
    const t = { ...task(), nodeId: 'run_picture', status: 'pending', attempts: [], outputAssetIds: [], quality: [] };
    const snapshot = { run: { id: 'run', boardId: 'board', schemaVersion: 1, applied: true, revision: 1, status: 'paused', tasks: [t], limits: { maxCalls: 12 } }, board: { activeId: 'board', nodes: [{ id: t.nodeId, type: 'imageGen', position: { x: 0, y: 0 }, data: { ...t.data } }], edges: [] }, assets: [], files: [], inFlightNodeIds: [] };
    const ports = { fingerprint: api.agentFingerprint, callCount: () => 0, describeTask: () => ({ signature: 'current-input', outputFingerprint: '', inputAssetIds: [], requiredAssetIds: [] }), sourceUrl: a => a.path, validateImageOutput: api.validateAgentImageTask };
    const intent = { kind: 'task-rework', taskId: t.id, instruction: '改生图参数' };
    const preview = (patch, extra = {}) => api.planAgentIncrementalChange(snapshot, intent, { ...ports, previewRework: () => patch, ...extra });
    assert.equal(preview({ background: 'transparent' }).status, 'ready');
    const unsupported = preview({ modelId: 'flat::flux', background: 'transparent' });
    assert.notEqual(unsupported.status, 'ready'); assert(unsupported.conflicts.some(c => c.message.includes('g26::gpt-image-2.6-flare')));
    assert.notEqual(preview({ background: 'transparent' }, { validateImageOutput: undefined }).status, 'ready');
    assert.notEqual(preview({ background: 'transparent', admin: true }).status, 'ready');
    snapshot.board.nodes.push({ id: 'photo', type: 'image', position: { x: 0, y: 0 }, data: { src: 'photo.png' } }); t.inputs = ['photo']; snapshot.board.edges.push({ id: 'photo_input', source: 'photo', target: t.nodeId });
    const reference = preview({ outputFormat: 'svg' });
    assert.notEqual(reference.status, 'ready'); assert(reference.conflicts.some(c => /SVG.*参考|SVG.*图片/.test(c.message)));
  });
  await test('真实任务输入/配置指纹包含全部新增字段，改变参数使旧成果失效', async () => {
    reset();
    const source = await fs.readFile(path.join(core, 'agentRuntime/bridge.ts'), 'utf8'), sf = ts.createSourceFile('bridge.ts', source, ts.ScriptTarget.Latest, true);
    const node = { id: 'run_picture', type: 'imageGen', data: { prompt: '卡通人物', count: 1 } }, t = { ...task(), nodeId: node.id }, run = { id: 'run', boardId: 'board', tasks: [t] }, board = { nodes: [node], edges: [] };
    const keys = sf.statements.find(s => ts.isVariableStatement(s) && s.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === 'outputKeys'));
    assert(keys); const functions = ['agentTaskConfiguration', 'agentTaskSignature'].map(name => { const n = sf.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name); assert(n); return n.getText(sf).replace(/^export\s+/, ''); }).join('\n');
    const env = { derivedOutputKeys: [], agentFingerprint: api.agentFingerprint, useBoard: { getState: () => board }, agentTaskNode: () => node, agentRunModelsSignature: () => 'model-signature', isAgentDerivedKind: () => false, agentDesignContractForTask: () => undefined, collectUpstream: () => ({ texts: [], images: [] }), useComfy: { getState: () => ({ templates: [] }) } };
    const generated = ts.transpile(keys.getText(sf) + '\n' + functions + '\nreturn {agentTaskConfiguration,agentTaskSignature};', { target: ts.ScriptTarget.ES2022 });
    const api2 = new Function(...Object.keys(env), generated)(...Object.values(env));
    for (const fn of Object.values(api2)) for (const [field, value] of Object.entries(allData)) { const before = fn(run, t); node.data[field] = value; assert.notEqual(fn(run, t), before, field); delete node.data[field]; }
    hashes['src/core/agentRuntime/bridge.ts'] = sha(source);
  });
  await test('本机MCP接收相同字段且在审阅前拒绝能力、组合和SVG参考图', () => {
    reset(); q.nodes = [{ id: 'photo', type: 'image', position: { x: 0, y: 0 }, data: { src: 'photo.png' } }];
    const submit = (data, edges = []) => api.submitLocalTask({ capability: 'canvas.create_workflow', args: { nodes: [{ key: 'image', kind: 'imageGen', data: { prompt: '卡通图', modelId: 'g26::gpt-image-2.6-flare', count: 1, ...data } }], edges } });
    for (const data of [{ background: 'transparent', complexity: 'high' }, { outputFormat: 'gif', gifFrameCount: 8, gifFrameMs: 120, gifSize: 'inherit' }, { outputFormat: 'svg', svgModel: 'gpt-5', svgReasoning: 'max' }]) assert.equal(submit(data).status, 'awaiting_review');
    assert.throws(() => submit({ background: 'transparent', modelId: 'flat::flux' }), /g26::gpt-image-2\.6-flare/);
    assert.throws(() => submit({ outputFormat: 'gif', background: 'transparent' }), /GIF.*透明|透明.*GIF/);
    assert.throws(() => submit({ outputFormat: 'svg', count: 2 }), /SVG.*1|SVG.*单/);
    assert.throws(() => submit({ outputFormat: 'gif', gifFrameCount: 17 }), /帧数|gifFrameCount/);
    assert.throws(() => submit({ outputFormat: 'svg' }, [{ from: 'photo', to: 'image' }]), /SVG.*参考|SVG.*图片/);
    assert.equal(q.calls, 0);
  });
  if (!baseline) await test('合成PNG/GIF/SVG的实际像素与字节检查包含通过和拒绝路径', async () => {
    const previousEvidence = process.env.MOMO_QA_EVIDENCE;
    const previousTemp = Object.fromEntries(['TEMP', 'TMP', 'TMPDIR'].map(key => [key, process.env[key]]));
    process.env.MOMO_QA_EVIDENCE = path.join(evidence, 'output-checks');
    try {
      const { imageOutputCheckResults } = await import('./test-agent-image-output-checks.mjs');
      assert(Array.isArray(imageOutputCheckResults) && imageOutputCheckResults.length >= 15);
      assert(imageOutputCheckResults.every(row => row.passed), '本地格式检查存在失败');
    } finally {
      for (const [key, value] of Object.entries({ ...previousTemp, MOMO_QA_EVIDENCE: previousEvidence })) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
} catch (error) {
  tests.push({ name: '测试模块加载', status: 'FAIL', error: String(error.stack ?? error) }); console.error(error);
} finally {
  const result = { at: new Date().toISOString(), baseline: process.argv.includes('--baseline'), exitCode: tests.some(t => t.status === 'FAIL') ? 1 : 0, pass: tests.filter(t => t.status === 'PASS').length, fail: tests.filter(t => t.status === 'FAIL').length, tests, contextGrowth: q.contextGrowth, hashes, networkCalls: q.calls, settingsWrites: q.writes };
  await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ pass: result.pass, fail: result.fail, contextGrowth: result.contextGrowth, networkCalls: result.networkCalls, settingsWrites: result.settingsWrites }));
  if (result.fail) process.exitCode = 1;
  globalThis.fetch = previousFetch;
  delete globalThis.__stkOptions;
}
