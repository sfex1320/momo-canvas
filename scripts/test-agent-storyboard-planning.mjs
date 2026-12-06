// 本轮小狗故事回归：真实规划资源校验和规划请求AST，不调用任何模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url), ts = require('typescript');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/capabilityDemand';export * from './src/core/agentRuntime/goalContext';export * from './src/core/agentRuntime/localExecutionScope';export * from './src/core/agentRuntime/goalTaskScope';export {agentGoalModelRoleAllowed} from './src/core/agentRuntime/goalModelContext';export {AGENT_DERIVED_TASK_CONTEXT} from './src/core/agentRuntime/derivedTask';export {MEDIA_PROMPT_RULES} from './src/core/mediaPromptRules';export {AGENT_IMAGE_GENERATION_RULES} from './src/core/agentRuntime/imageGenerationRules';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(mod, mod.exports, require);
const api = mod.exports, results = [];
const check = (name, fn) => { try { fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: String(error.stack ?? error) }); } };
const originalGoal = '写一段三句话的小狗冒险故事，然后根据故事画 2 张不同场景的插图，画质用低档。';
const task = (id, kind, goal, data, dependsOn = []) => ({ id, kind, goal, data, dependsOn, inputs: [], agent: 'production', skills: [] });
const body = task('story', 'llmText', '产出恰好三句话的故事，并提供与正文一致的两条绘图场景描述。', { op: 'custom', customMode: 'create', custom: '输出JSON {"story":"三句话故事","shots":[{"prompt":"森林相遇"},{"prompt":"溪边渡河"}]}' });
const board = task('illustrations', 'storyboard', '按shots生成森林相遇与溪边渡河两张独立插图，均使用低画质；保持角色形象一致，核对实际收录两张且场景不同。', { count: 2, shotSec: 5 }, ['story']);
const resources = userText => ({ skills: [], comfyTemplates: [], userText });
const validate = (tasks, source = originalGoal, extra = {}) => api.validateAgentPlanResources({ tasks }, { ...resources(source), ...extra });
check('真实两张插图请求不能用视频分镜节点', () => assert.throws(() => validate([body, board]), /视频分镜|插图.*imageGen|storyboard.*视频/));
check('视频目标也不能把无逐镜时长的通用JSON接入storyboard', () => assert.throws(() => validate([body, board], '请为小狗冒险视频制作两镜分镜图。'), /时长|时段|time/));
check('原话中的分镜否定不授权分镜节点', () => assert.throws(() => validate([body, board], '不要视频或分镜，只画2张插图。'), /视频分镜|插图.*imageGen|storyboard.*视频/));
check('自产交付要求中的视频分镜不能升级用户的纯插图原话', () => assert.throws(() => validate([body, board], originalGoal, { requirementTexts: ['生成视频分镜'] }), /视频分镜|插图.*imageGen|storyboard.*视频/));
for (const source of ['只画2张电影海报。', '不要视频，画两张有电影感的插图。', 'No video or storyboard, draw two illustrations only.', '用户说过“做视频”，本轮只画两张插图。']) check(`静态或引用请求不授权分镜：${source}`, () => assert.throws(() => validate([body, board], source), /视频分镜|插图.*imageGen|storyboard.*视频/));
check('不要做视频但明确要视频分镜参考图仍可使用storyboard', () => {
  const native = { ...body, goal: '写两镜视频分镜', data: { op: 'custom', customMode: 'create', custom: '写两镜分镜，分别写出时段、机位、空间、动作、连续性。' } };
  assert.doesNotThrow(() => validate([native, board], '只制作两个视频分镜参考图，不生成视频。'));
});
check('真正视频分镜沿原生分镜合同保留每镜时段', () => {
  const native = { ...body, goal: '写两镜分镜稿', data: { op: 'custom', customMode: 'create', custom: '写小狗冒险视频的两镜分镜。' } };
  assert.doesNotThrow(() => validate([native, board], '为10秒小狗冒险视频做两镜分镜图。'));
});
check('通用JSON合同逐镜明确time与prompt可以接入视频分镜', () => {
  const native = { ...body, goal: '生成画面正文', data: { op: 'custom', customMode: 'create', custom: '输出JSON {"shots":[{"time":"0-5秒","prompt":"森林相遇"},{"time":"5-10秒","prompt":"溪边渡河"}]}' } };
  assert.doesNotThrow(() => validate([native, board], '请给小狗冒险视频做两镜分镜参考图。'));
});
check('只在序言提到时长不能弥补shots实际合同缺time', () => {
  const without = { ...body, data: { ...body.data, custom: '总时长10秒；输出JSON {"story":"三句话故事","shots":[{"prompt":"森林相遇"},{"prompt":"溪边渡河"}]}' } };
  assert.throws(() => validate([without, board], '制作小狗冒险视频的分镜图。'), /时长|时段|time/);
});
check('不能仅因顶层time字段存在就视为逐镜时间合同', () => {
  const without = { ...body, data: { ...body.data, custom: '输出JSON {"time":"10秒","shots":[{"prompt":"森林相遇"},{"prompt":"溪边渡河"}]}' } };
  assert.throws(() => validate([without, board], '制作小狗冒险视频的分镜图。'), /时长|时段|time/);
});
check('每镜中任一项缺time仍在规划阶段拒绝', () => {
  const without = { ...body, goal: '生成画面正文', data: { ...body.data, custom: '输出JSON {"shots":[{"time":"0-5秒","prompt":"森林相遇"},{"prompt":"溪边渡河"}]}' } };
  assert.throws(() => validate([without, board], '制作小狗冒险视频的分镜图。'), /时长|时段|time/);
});
check('JSON Schema的逐镜time与prompt均为必填才可接视频分镜', () => {
  const schema = { type: 'object', required: ['shots'], properties: { shots: { type: 'array', items: { type: 'object', required: ['time', 'prompt'], properties: { time: { type: 'string' }, prompt: { type: 'string' } } } } } };
  const source = { ...body, goal: '生成画面正文', data: { ...body.data, custom: '按JSON Schema输出：' + JSON.stringify(schema) } };
  assert.doesNotThrow(() => validate([source, board], '小狗冒险视频的分镜参考图。'));
  schema.properties.shots.items.required = ['prompt']; source.data.custom = '按JSON Schema输出：' + JSON.stringify(schema);
  assert.throws(() => validate([source, board], '小狗冒险视频的分镜参考图。'), /时长|时段|time/);
});
check('缺顶层必填或数组类型的Schema不能冒充逐镜合同', () => {
  const schema={type:'object',required:['shots'],properties:{shots:{type:'array',items:{type:'object',required:['time','prompt'],properties:{time:{type:'string'},prompt:{type:'string'}}}}}};
  for(const mutate of [s=>delete s.type,s=>delete s.required,s=>delete s.properties.shots.type,s=>delete s.properties.shots.items.type]){
    const broken=structuredClone(schema);mutate(broken);
    const source={...body,goal:'生成画面正文',data:{...body.data,custom:'按JSON Schema输出：'+JSON.stringify(broken)}};
    assert.throws(()=>validate([source,board],'制作小狗冒险视频。'),/时长|时段|time/);
  }
});
check('英文与中文混合字段遵循真实执行解析的分支选择',()=>{
  const source={...body,goal:'生成画面正文',data:{...body.data,custom:'输出JSON '+JSON.stringify({shots:[{time:'',prompt:'画面','时段':'0-5秒','机位':'全景','空间':'森林','动作':'相遇','连续性':'同一小狗'}]})}};
  assert.throws(()=>validate([source,board],'制作小狗冒险视频。'),/时长|时段|time/);
});
check('视频封面图片不授权视频分镜，明确秒数动画仍可规划分镜',()=>{
  const source={...body,goal:'生成分镜',data:{...body.data,custom:'编写视频分镜，每镜包含时段、机位、空间、动作、连续性。'}};
  assert.throws(()=>validate([source,board],'画两张视频封面图。'),/storyboard|视频分镜|插图/);
  assert.doesNotThrow(()=>validate([source,board],'制作10秒小狗冒险动画，先画2张带时段的关键帧。'));
});
check('插图可直接用两个imageGen并以前图作下一张角色参考', () => {
  const first = task('forest', 'imageGen', '根据已完成故事绘制第1张独立插图：清晨森林相遇；使用低档画质，确立豆豆与小松鼠的角色形象。', { prompt: '', quality: 'low' }, ['story']);
  const second = task('river', 'imageGen', '根据故事绘制第2张独立插图：溪边渡河；沿用角色形象并核对场景不同。', { prompt: '', quality: 'low' }, ['story', 'forest']);
  assert.doesNotThrow(() => validate([body, first, second]));
});
check('同风格独立图片可用imageGen.count=2', () => assert.doesNotThrow(() => validate([task('pictures', 'imageGen', '两张森林插图', { prompt: '晨光森林中冒险的小狗，柔和水彩插画', count: 2, quality: 'low' })], '画2张同风格的森林小狗插图，画质用低档。')));
check('总控追加storyboard仍校验历史llmText的真实合同', () => assert.throws(() => validate([body, board], '为小狗视频做两镜分镜。', { historicalTaskIds: ['story'] }), /时长|时段|time/));
check('历史分镜任务不因本轮新增规划规则被改写', () => assert.doesNotThrow(() => validate([body, board], originalGoal, { historicalTaskIds: ['story', 'illustrations'] })));
check('historical模式只重验旧合同不施加新路由规则', () => assert.doesNotThrow(() => validate([body, board], originalGoal, { mode: 'historical' })));
for (const text of ['画2张插图', '制作两张海报', '生成2张图片', 'Draw two illustrations', 'Create three posters']) check(`图片能力完整展开：${text}`, () => {
  const kinds = api.selectAgentCapabilityKinds({ originalGoal: text });
  assert(kinds.includes('imageGen')); assert(!kinds.includes('storyboard'));
});

// 统计实际runtime构造块的离线请求；未把fixture目录中的旧任务当作527秒冒险任务。
const runtimeText = readFileSync('src/core/agentRuntime/runtime.ts', 'utf8'), ast = ts.createSourceFile('runtime.ts', runtimeText, ts.ScriptTarget.Latest, true);
const names = ['SYSTEM', 'scope', 'planningDemand', 'taskSchema', 'planningCapabilities', 'messages', 'request'];
const declarations = new Map();
function visit(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && names.includes(node.name.text) && !declarations.has(node.name.text)) declarations.set(node.name.text, node.getText(ast));
  ts.forEachChild(node, visit);
}
const system = ast.statements.filter(ts.isVariableStatement).flatMap(s => [...s.declarationList.declarations]).find(d => d.name.getText(ast) === 'SYSTEM');
const propose = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'proposeAgentGoal');
assert(system && propose);
visit(system);
visit(propose);
let promptMetrics;
check('离线执行实际规划SYSTEM、能力投影、消息和request构造并记录分段字数', () => {
  for (const name of names) assert(declarations.has(name), `真实规划块缺${name}`);
  const inputs = {
    ...api, goal: originalGoal, run: { goal: originalGoal, questions: [], contentPolicy: { version: 1, source: originalGoal, referenceAssetIds: [] } }, previous: undefined,
    answeredQuestions: [], mode: 'autonomous', limits: { ...api.DEFAULT_AGENT_LIMITS }, context: { nodes: [], edges: [], snapshot: { signatures: {} } },
    prefs: { modelId: 'fixture::chat', imageModelId: 'fixture::image' }, textRouting: undefined,
    planningModels: { models: [{ key: 'fixture::chat', role: 'chat', protocol: 'codex' }, { key: 'fixture::image', role: 'image', protocol: 'openai', imageCount: { max: 1 } }] },
    skillCatalog: [], sourceImageSizes: {}, useComfy: { getState: () => ({ templates: [] }) }, planningSkill: undefined, confirmedInstructions: '', planningTimeoutMs: 360000,
    card: { protocol: 'codex' },
  };
  const code = names.map(name => `const ${declarations.get(name)};`).join('\n');
  const js = ts.transpileModule(code + '\nreturn request;', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const request = new Function(...Object.keys(inputs), js)(...Object.values(inputs));
  const first = JSON.parse(request.messages[0].text);
  promptMetrics = { source: 'runtime.ts生产AST构造；离线空画布＋两模型最小目录；非527秒真实请求', unit: 'UTF-16字符串长度，非token计数', systemCharacters: request.system.length,
    messages: request.messages.map((message, index) => ({ index, role: message.role, characters: message.text.length })), contextSections: Object.fromEntries(Object.entries(first).map(([key, value]) => [key, JSON.stringify(value).length])), schemaCharacters: JSON.stringify(request.jsonSchema).length,
    runtimeSha256: createHash('sha256').update(runtimeText).digest('hex'), totalInputCharacters: request.system.length + request.messages.reduce((sum, message) => sum + message.text.length, 0), realAdventureRequestFound: false };
  assert.equal(first.goal, originalGoal); assert(request.system.length > 2000); assert(promptMetrics.contextSections.taskSchema > 0);
});
const historicalSources = ['work/build-cache/agent-native-fixtures/agent-runtime.json', 'work/build-cache/stk-fixtures/dog-sticker-run.json'];
const receiptMetrics = [];
const collect = (value, file) => {
  if (!value || typeof value !== 'object') return;
  if (typeof value.goal === 'string' && Array.isArray(value.tasks)) {
    if (!value.goal.includes('三句话') || !value.goal.includes('小狗')) return;
    for (const receipt of value.planningReceipts ?? []) if (receipt.request?.system && Array.isArray(receipt.request.messages)) receiptMetrics.push({ file, runId: value.id, receiptId: receipt.id, systemCharacters: receipt.request.system.length, messages: receipt.request.messages.map(m => ({ role: m.role, characters: m.text?.length ?? 0 })) });
    return;
  }
  for (const item of Object.values(value)) if (typeof item === 'object') collect(item, file);
};
for (const file of historicalSources) if (existsSync(file)) collect(JSON.parse(readFileSync(file, 'utf8')), file);
if (promptMetrics) promptMetrics.realAdventureRequestFound = receiptMetrics.length > 0;
const report = { passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, results, promptMetrics, realAdventureRequestMetrics: receiptMetrics, searchedHistoricalSources: historicalSources, externalCalls: 0 };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk3-n2/evidence/storyboard-planning'); mkdirSync(evidence, { recursive: true });
writeFileSync(resolve(evidence, 'storyboard-planning.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, failed: report.failed, failures: results.filter(r => !r.passed), promptMetrics }, null, 2));
if (report.failed) process.exitCode = 1;
