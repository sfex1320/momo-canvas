// 直接绘制矢量的真实规划合同；模型提交边界仅作离线替身，不调用任何服务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const output = await build({
  stdin: { contents: "export * from './src/core/agentRuntime/derivedCapabilities';export * from './src/core/agentRuntime/derivedTask';export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/multiStepPolicy';export * from './src/core/agentRuntime/capabilityDemand';", resolveDir: process.cwd() },
  bundle: true, platform: 'node', format: 'cjs', write: false, metafile: true, loader: { '.md': 'text' }, logLevel: 'silent',
  plugins: [{ name: 'svg-execution-boundary', setup(api) {
    api.onResolve({ filter: /(?:^|\/)svgDrawExecution$/ }, () => ({ path: 'svg-execution', namespace: 'offline' }));
    api.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({ contents: 'export async function runSvgDrawNode(id,options){globalThis.__svgDrawExecution={id,options};}' }));
  } }],
});
// 纯登记与完整规划器分别打包：后者会经原localExecutionScope读取Store，不能冒充纯登记边界。
const registryOutput = await build({ stdin: { contents: "export * from './src/core/agentRuntime/derivedCapabilities';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, metafile: true, logLevel: 'silent' });
const svgDescriptorOutput = await build({ stdin: { contents: "export * from './src/core/agentRuntime/derivedCapabilities/svgDraw';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, metafile: true, logLevel: 'silent' });
const compiled = { exports: {} }; new Function('module', 'exports', 'require', output.outputFiles[0].text)(compiled, compiled.exports, require);
const api = compiled.exports, cases = [];
async function check(name, run) { try { await run(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { cases.push({ name, passed: false, error: String(error.stack) }); console.error('FAIL ' + name + ': ' + error.message); } }
const draft = (data = { brief: '画一个蓝色圆形的咖啡杯图标' }, refs = {}) => ({ summary: '绘制可编辑矢量图', assumptions: [], questions: [], tasks: [{ id: 'cup', goal: '咖啡杯矢量图标', kind: 'svgDraw', data, dependsOn: [], inputs: [], agent: 'creative', skills: [], ...refs }] });

await check('svgDraw是对话模型矢量能力，复用图片节点且不冒充生图', () => {
  const capability = api.getAgentDerivedCapability('svgDraw'); assert(capability, '必须登记svgDraw');
  assert(!Object.keys(registryOutput.metafile.inputs).some(file => /svg-execution|svgDrawExecution/.test(file)), '纯规划登记不能把矢量执行模块拉进编译依赖');
  assert(!Object.keys(svgDescriptorOutput.metafile.inputs).some(file => /svgDrawExecution|(?:^|\/)runner\.ts$|\/stores\//.test(file)), 'SVG纯描述与输入整理不能读取Store或执行模块');
  assert.equal(capability.costClass, 'chat'); assert.equal(capability.outputKind, 'vector'); assert.equal(api.agentTaskNodeKind('svgDraw'), 'image');
  assert.equal(api.isAgentMultiStage('svgDraw'), false); assert.equal(api.isAgentPaidImageTask('svgDraw', {}), false);
  assert.match(capability.purpose, /图标/); assert.match(capability.purpose, /Logo/i); assert.match(capability.purpose, /照片|光影/);
  assert.equal(capability.source.min, 0); assert.equal(capability.source.max, 1);
});
await check('一句话规划无需位图输入，schema与完整校验接受同一组短字段', () => {
  const data = { brief: '蓝色圆形咖啡杯', size: '512x512', aspect: '1:1', style: '扁平', palette: '#1479de #ffffff' };
  const plan = api.validateAgentPlan(draft(data), []);
  assert.equal(api.validateAgentPlanResources(plan, { skills: [], comfyTemplates: [], imageNodeIds: [] }), plan);
  const variant = api.agentPlanJsonSchema().properties.tasks.items.anyOf.find(value => value.properties.kind.const === 'svgDraw');
  assert(variant); assert(variant.properties.data.required.includes('brief'));
  assert.equal(variant.properties.data.properties.brief.maxLength, 400);
  assert.equal(variant.properties.data.additionalProperties, false);
  assert(!('svg' in variant.properties.data.properties)); assert(!('baseSvg' in variant.properties.data.properties));
});
await check('危险原文、伪造产物、非法尺寸和非图片来源都拒绝', () => {
  for (const data of [{ brief: '' }, { brief: '字'.repeat(401) + '\u0000' }, { brief: '图标', svg: '<svg/>' }, { brief: '图标', size: '0x512' }, { brief: '图标', size: '8193x512' }, { brief: '图标', aspect: '0:1' }, { brief: '图标', modelId: 'data:image/png;base64,abcd' }]) assert.throws(() => api.validateAgentPlan(draft(data), []));
  const old = api.validateAgentPlan(draft(undefined, { inputs: ['old-svg'] }), ['old-svg']);
  assert.doesNotThrow(() => api.validateAgentPlanResources(old, { skills: [], comfyTemplates: [], imageNodeIds: ['old-svg'] }));
  assert.throws(() => api.validateAgentPlanResources(old, { skills: [], comfyTemplates: [], imageNodeIds: [], videoNodeIds: ['old-svg'] }));
  assert.throws(() => api.validateAgentPlanResources(api.validateAgentPlan(draft(undefined, { inputs: ['a', 'b'] }), ['a', 'b']), { skills: [], comfyTemplates: [], imageNodeIds: ['a', 'b'] }));
});
await check('派生规划的400字要求与超长压缩沿同一合同，不能裁掉末尾危险内容', () => {
  const boundary = '图'.repeat(400), long = '蓝色杯身。' + '白色把手。'.repeat(80) + '背景透明。';
  assert.equal(api.validateAgentPlan(draft({ brief: boundary }), []).tasks[0].data.brief, boundary);
  assert.equal(api.validateAgentPlan(draft({ brief: long }), []).tasks[0].data.brief, '蓝色杯身。白色把手。背景透明。');
  assert.equal(api.validateAgentPlan(draft({ brief: '😀'.repeat(401) }), []).tasks[0].data.brief, '😀'.repeat(400));
  assert.throws(() => api.validateAgentPlan(draft({ brief: boundary + '<svg/>' }), []));
});
await check('矢量意图展开svgDraw，否定与普通油画保持按需说明', () => {
  for (const text of ['画一个矢量Logo', '直接绘制SVG图标', '做一个扁平信息图', 'draw a vector badge']) assert(api.selectAgentCapabilityKinds({ originalGoal: text }).includes('svgDraw'), text);
  assert(!api.selectAgentCapabilityKinds({ originalGoal: '不用SVG，画一幅油画风景' }).includes('svgDraw'));
});
await check('只有实际文件复验的结构与可见性证明可以交付，修改产物不能沿用旧统计', () => {
  const capability = api.getAgentDerivedCapability('svgDraw'), svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g id="subject"><circle cx="32" cy="32" r="24"/></g></svg>';
  const facts = { elementCount: 2, groups: ['subject'], byteLength: new TextEncoder().encode(svg).byteLength };
  const data = { brief: '圆形图标', size: '64x64', result: 'saved.svg', svg, status: 'done', resultW: 64, resultH: 64, pathCount: facts.elementCount, svgDrawFacts: facts };
  const actual = { width: 64, height: 64, svg, svgDrawFacts: { ...facts, validated: true } };
  assert(capability.outputChecks(data, actual).every(row => row.passed));
  assert(capability.outputChecks(data, { width: 64, height: 64, svg }).some(row => !row.passed), '不能只信节点保存的通过标记');
  assert(capability.outputChecks(data, { ...actual, svg: svg.replace('24', '12') }).some(row => !row.passed));
  assert(capability.outputChecks(data, { ...actual, svgDrawFacts: { ...actual.svgDrawFacts, elementCount: 3 } }).some(row => !row.passed));
  assert(capability.outputChecks(data, { ...actual, width: 128 }).some(row => !row.passed));
  const ratioData = { ...data, size: undefined, aspect: '1:1', resultW: 1000, resultH: 980 };
  assert(capability.outputChecks(ratioData, { ...actual, width: 1000, height: 980 }).some(row => row.rule === 'derived-dimensions' && !row.passed), '独立复验与生成端同为1%比例门，不能放宽为2.5%');
});
await check('派生描述沿原父级执行端口，不加载模型或Store', async () => {
  const capability = api.getAgentDerivedCapability('svgDraw'); let called;
  await capability.execute({ id: 'svg-node', data: { brief: '图标' }, sources: [], original: async id => { called = id; } });
  assert.equal(called, 'svg-node');
  assert.equal(globalThis.__svgDrawExecution, undefined, '纯描述不能自行进入模型执行模块；真实转发由浏览器严格入口验证');
});
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk4-svg/evidence/agent-contract'); mkdirSync(evidence, { recursive: true });
const report = { passed: cases.filter(row => row.passed).length, failed: cases.filter(row => !row.passed).length, externalCalls: 0, cases };
writeFileSync(resolve(evidence, 'agent-svg-draw.json'), JSON.stringify(report, null, 2) + '\n');
if (report.failed) process.exitCode = 1;
