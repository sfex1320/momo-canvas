// 真实规划器，离线检查派生任务合同；不加载用户设置或发送模型请求。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/multiStepPolicy';export {agentCanvasTaskTitle} from './src/core/agentRuntime/taskDisplayTitle';export * from './src/core/canvasTask/plan';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const { validateAgentPlan, agentPlanJsonSchema, validateAgentPlanResources } = mod.exports;
let checks = 0;
const task = (kind, data = {}, extra = {}) => ({ id: 'derived', kind, data, goal: '派生处理', dependsOn: [], inputs: ['source'], agent: 'production', skills: [], ...extra });
const draft = (...tasks) => ({ summary: '派生能力测试', assumptions: [], questions: [], tasks });
const validate = (...tasks) => validateAgentPlan(draft(...tasks), ['source']);
assert.equal(validate(task('enhanceLocal', { target: '4k', engine: 'local' })).tasks[0].kind, 'enhanceLocal'); checks++;
for (const engine of ['local', 'vector', 'vosr', 'model']) { assert.equal(validate(task('enhanceLocal', { target: { longEdge: 3840 }, engine })).tasks[0].data.engine, engine); checks++; }
assert.throws(() => validate(task('enhanceLocal', { target: '4k', engine: 'seedvr' })), /SeedVR2 图片增强已下架.*vosr.*local/); checks++;
const modelData = { target: '4k', engine: 'model', modelId: 'fixed::image', imageModelId: 'fixed::image', modelFocus: 'flat' };
assert.deepEqual(validate(task('enhanceLocal', modelData)).tasks[0].data, { contentMode: 'auto', ...modelData }); checks++;
assert.equal(validate(task('enhanceLocal', { factor: 2 })).tasks[0].data.factor, 2); checks++;
assert.equal(validate(task('vectorize', { preset: 'flat', flatColors: 12, geometry: true, pathPrecision: 2, filterSpeckle: 4 })).tasks[0].kind, 'vectorize'); checks++;
for (const [kind, data, extra] of [
  ['enhanceLocal', { target: '4k' }, { inputs: [] }], ['vectorize', {}, { inputs: [] }],
  ['enhanceLocal', { target: '4k', engine: 'model', modelId: 'fixed::image', imageModelId: 'other::image' }], ['enhanceLocal', { target: '4k', engine: 'hybrid' }],
  ['enhanceLocal', { target: { longEdge: 32769 } }], ['enhanceLocal', { target: { longEdge: 10 } }],
  ['enhanceLocal', { target: { longEdge: 3840, command: 'forbidden' } }], ['enhanceLocal', { target: '4k', factor: 2 }],
  ['enhanceLocal', { factor: 0 }], ['enhanceLocal', { target: '4k', modelId: 'paid' }],
  ['vectorize', { flatColors: 65 }], ['vectorize', { filterSpeckle: 41 }], ['vectorize', { pathPrecision: 5 }],
  ['vectorize', { colorPrecision: 1.5 }], ['vectorize', { geometry: 'true' }], ['vectorize', { svg: '<svg/>' }],
]) { assert.throws(() => validate(task(kind, data, extra))); checks++; }
const prompt = { ...task('prompt', { text: '文本' }, { id: 'prompt', inputs: [] }) };
assert.throws(() => validate(prompt, task('vectorize', {}, { dependsOn: ['prompt'], inputs: [] })), /图片/); checks++;
const image = task('imageGen', { prompt: '图片' }, { id: 'image', inputs: [] });
assert.equal(validate(image, task('enhanceLocal', { target: '4k' }, { dependsOn: ['image'], inputs: [] })).tasks.length, 2); checks++;
const resources = { skills: [], comfyTemplates: [], imageNodeIds: ['source'] };
assert.throws(() => validateAgentPlanResources(validate(task('enhanceLocal', { engine: 'vosr', target: '4k' })), resources), /VOSR|队列|显存/); checks++;
for (const vosr of [{ available: false, reason: 'ComfyUI 离线' }, { available: false, reason: '队列忙' }]) {
  assert.throws(() => validateAgentPlanResources(validate(task('enhanceLocal', { engine: 'vosr', target: '4k' })), { ...resources, vosr }), /离线|队列/); checks++;
}
assert.doesNotThrow(() => validateAgentPlanResources(validate(task('enhanceLocal', { engine: 'vosr', target: '4k' })), { ...resources, vosr: { available: true } })); checks++;
// 资源检查也须拒绝绕过规划校验的旧图片请求；本机可用不能重新开放下架方式。
for (const available of [false, true]) {
  assert.throws(() => validateAgentPlanResources(draft(task('enhanceLocal', { engine: 'seedvr', target: '4k' })), { ...resources, seedvr: { available } }), /SeedVR2 图片增强已下架.*vosr.*local/); checks++;
}
const video = validate(task('videoEnhance', { resolution: 1080, keepAudio: true }));
const videoResources = { ...resources, imageNodeIds: [], videoNodeIds: ['source'] };
assert.doesNotThrow(() => validateAgentPlanResources(video, { ...videoResources, seedvr: { available: true } })); checks++;
assert.throws(() => validateAgentPlanResources(video, { ...videoResources, seedvr: { available: false, reason: 'ComfyUI 离线' } }), /视频放大.*离线/); checks++;
assert.throws(() => validateAgentPlanResources(validate(task('vectorize')), { ...resources, imageNodeIds: [] }), /图片/); checks++;
assert.throws(() => validateAgentPlanResources(validate(task('enhanceLocal', { target: { longEdge: 32768 } })), { ...resources, imageSizes: { source: { w: 1000, h: 1000 } } }), /安全上限/); checks++;
assert.throws(() => validateAgentPlanResources(validate(task('enhanceLocal', { factor: 16 })), { ...resources, imageSizes: { source: { w: 4000, h: 3000 } } }), /安全上限/); checks++;
const variants = agentPlanJsonSchema().properties.tasks.items.anyOf;
for (const kind of ['enhanceLocal', 'vectorize']) { const schema = variants.find(v => v.properties.kind.const === kind); assert(schema); assert.equal(schema.properties.data.additionalProperties, false); checks += 2; }
// 原生产落图函数与原 wire 实例化器；仅 Store/模型配置/端口元数据作为边界注入。
const ts = require('typescript');
function functions(file, names) { const source = readFileSync(file, 'utf8'), ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true); return ast.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text)).map(n => n.getText(ast)).join('\n'); }
const landingSource = functions('src/core/agentRuntime/bridge.ts', ['prepareAgentNodes', 'validateAgentNodes', 'applyAgentNodes']) + '\n' + functions('src/core/aiWire.ts', ['prepareWirePlan', 'validateWirePlan', 'applyWirePlan']);
const source = { id: 'source', type: 'image', position: { x: 10, y: 20 }, data: { src: 'fixture', status: 'idle' } }, board = { activeId: 'board', boards: { board: {} }, nodes: [source], edges: [], insertFragment(nodes, edges) { this.nodes.push(...nodes); this.edges.push(...edges); } };
let nextId = 0;
const env = { agentCanvasTaskTitle: mod.exports.agentCanvasTaskTitle, agentTaskNodeKind: mod.exports.agentTaskNodeKind, isAgentMultiStage: mod.exports.isAgentMultiStage, useBoard: { getState: () => board }, defaultData: kind => ({ status: 'idle', ...(kind === 'enhanceLocal' ? { target: '4k' } : {}) }), NODE_INPUTS: { enhanceLocal: { image: true }, vectorize: { image: true } }, outPortType: kind => ['image', 'enhanceLocal'].includes(kind) ? 'image' : null, assertAgentLocalExecutionScopeLive() {}, assertAgentLocalComfyPlanInputs() {}, assertAgentContentTaskScope() {}, assertPlanContext: mod.exports.assertPlanContext, agentRunModelsSignature: () => 'models', readCanvasNodeOutput() {}, uid: () => 'u' + nextId++, edgeClassFor: () => 'image', wouldCycle: () => false };
const landingModule = { exports: {} }, js = ts.transpileModule(landingSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
new Function('module', 'exports', ...Object.keys(env), js)(landingModule, landingModule.exports, ...Object.values(env));
const landed = { id: 'run', boardId: 'board', modelsSignature: 'models', contextSignatures: { source: mod.exports.semanticSignature(source, []) }, summary: '落图', tasks: validate(task('enhanceLocal', { factor: 2 }, { id: 'up' }), task('vectorize', { preset: 'line-art' }, { id: 'vec', inputs: [], dependsOn: ['up'] })).tasks.map(t => ({ ...t, nodeId: 'run_' + t.id })) };
landingModule.exports.validateAgentNodes(landed); assert.equal(board.nodes.length, 1); checks++;
landingModule.exports.applyAgentNodes(landed); assert.deepEqual(board.nodes.map(n => n.id), ['source', 'run_up', 'run_vec']); assert.equal(board.nodes[1].data.factor, 2); assert.equal(board.nodes[1].data.agentFactorTarget, '4k'); assert.equal(board.nodes[2].data.preset, 'line-art'); assert.deepEqual(board.edges.map(e => [e.source, e.target]), [['source', 'run_up'], ['run_up', 'run_vec']]); checks += 5;
const nodeSnapshot = JSON.stringify(board.nodes); assert.throws(() => landingModule.exports.applyAgentNodes(landed), /已存在|重复/); assert.equal(JSON.stringify(board.nodes), nodeSnapshot); checks += 2;
const edgeSnapshot = JSON.stringify(board.edges);
assert.throws(() => {
  const rejected = { ...landed, tasks: validate(task('enhanceLocal', { target: '4k', engine: 'seedvr' })).tasks };
  landingModule.exports.applyAgentNodes(rejected);
}, /SeedVR2 图片增强已下架.*vosr.*local/);
assert.equal(JSON.stringify(board.nodes), nodeSnapshot); assert.equal(JSON.stringify(board.edges), edgeSnapshot); checks += 3;
console.log(`PASS ${checks} derived plan checks`);
