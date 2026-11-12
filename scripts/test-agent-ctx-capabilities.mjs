// 完整说明只进入相关请求；所有执行与严格输出规则仍读原始schema。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/capabilityDemand';export * from './src/core/agentRuntime/goalReadCapability';export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/derivedTask';export * from './src/core/agentRuntime/goalContext';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', loader: { '.md': 'text' } });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); const api = module.exports;
const catalog = [
  { id: 'canvas.arrange', risk: 'write', description: '将整个画布整理成分区。较长的使用说明。', costClass: 'none', inputSchema: { type: 'object', additionalProperties: false, properties: { operation: { enum: ['preview', 'apply'] }, scope: { enum: ['board'] } } } },
  { id: 'director.segment_status', risk: 'read', description: '查看导演台分镜生成状态。较长的使用说明。', costClass: 'none', inputSchema: { type: 'object', properties: { projectId: { type: 'string' } } } },
];
const input = { originalGoal: '把当前线稿用免费本地放大到4K，同一原图转智能矢量，整理为原图、放大、矢量三个分区。', taskSchema: api.agentPlanJsonSchema([], ['source']), derivedTaskKinds: api.AGENT_DERIVED_TASK_CONTEXT, capabilityCatalog: catalog, tasks: [], deliverables: [] };
const before = JSON.stringify(input), view = api.projectAgentCapabilityContext(input), results = [];
const check = (name, fn) => { try { fn(); results.push({ name, passed: true }); } catch (error) { results.push({ name, passed: false, error: error.stack }); } };
check('相关完整展开、不相关保留种类用途字段费用索引', () => {
  assert(view._momoCapabilityView.fullKinds.includes('enhanceLocal'));
  assert(view._momoCapabilityView.fullKinds.includes('vectorize'));
  assert(!view._momoCapabilityView.fullKinds.includes('audioGen'));
  assert.deepEqual(view.derivedTaskKinds.enhanceLocal, input.derivedTaskKinds.enhanceLocal);
  assert.equal(view.derivedTaskKinds.audioGen.detail, 'index');
  for (const key of ['kind', 'purpose', 'fields', 'costClass']) assert(key in view.derivedTaskKinds.audioGen);
  assert.equal(view.capabilityCatalog[0].inputSchema, input.capabilityCatalog[0].inputSchema);
  assert.equal(view.capabilityCatalog[1].detail, 'index');
  assert.deepEqual(view.capabilityCatalog[1].fields, ['projectId']);
  assert.equal(JSON.stringify(input), before);
});
for (const [text, kind] of [['裁剪原图', 'imageEdit'], ['抠图', 'imageEdit'], ['扩图', 'imageEdit'], ['音频朗读', 'audioGen'], ['视频放大', 'videoEnhance'], ['拆件重绘', 'parts'], ['多角度出图', 'multiAngle'], ['分镜图', 'storyboard'], ['商品主图', 'ecomImage'], ['角色卡', 'charCard'], ['创意预设', 'creativePreset']]) check(`关键词${text}`, () => assert(api.selectAgentCapabilityKinds({ originalGoal: text }).includes(kind)));
check('已有任务与登记要求都展开，不能依赖当前原话', () => { const selected = api.selectAgentCapabilityKinds({ originalGoal: '继续', tasks: [{ kind: 'videoDub' }], deliverables: [{ sourceText: '请做局部重打光' }] }); assert(selected.includes('videoDub')); assert(selected.includes('relight')); });
check('登记要求中的明确任务种类和旁白同义词也展开', () => {
  assert(api.selectAgentCapabilityKinds({ requirements: [{ kind: 'multiAngle', sourceText: '请处理已登记事项' }] }).includes('multiAngle'));
  assert(api.selectAgentCapabilityKinds({ originalGoal: '为开场生成一段旁白' }).includes('audioGen'));
});
check('混合费用能力的索引保留所有费用类别', () => {
  const classes = view.derivedTaskKinds.imageEdit.costClass;
  assert(Array.isArray(classes)); assert(classes.includes('free-local')); assert(classes.includes('chat')); assert(classes.includes('paid'));
});
check('读取完整原schema，回执下一轮继续展开', () => {
  const result = api.readAgentCapability({ kind: 'audioGen' }, input.taskSchema, catalog, input.derivedTaskKinds);
  assert.equal(result.kind, 'done');
  assert.equal(result.text, JSON.stringify(result.data), '普通只读结果必须同时提供可持久化的文字和结构化数据');
  const variants = input.taskSchema.properties.tasks.items.anyOf.filter(v => v.properties.kind.const === 'audioGen');
  assert.deepEqual(result.data.taskSchema.properties.tasks.items.anyOf, variants);
  const next = api.projectAgentCapabilityContext({ ...input, tools: [{ tool: 'goal.read_capability', status: 'done', args: { kind: 'audioGen' }, result }] });
  assert.deepEqual(next.derivedTaskKinds.audioGen, input.derivedTaskKinds.audioGen);
  assert(next._momoCapabilityView.fullKinds.includes('audioGen'));
});
check('真实总控压缩入口按需展开，不能把完整目录覆盖回去', () => {
  const fitted = api.fitAgentGoalContext(input).context;
  assert.equal(fitted.derivedTaskKinds.audioGen.detail, 'index');
  assert.equal(fitted.capabilityCatalog[1].detail, 'index');
  assert(fitted._momoCapabilityView.fullKinds.includes('enhanceLocal'));
  assert.equal(JSON.stringify(input), before);
});
check('未成功的读取不能冒充展开', () => { const next = api.projectAgentCapabilityContext({ ...input, tools: [{ tool: 'goal.read_capability', status: 'blocked', args: { kind: 'audioGen' }, result: { kind: 'blocked' } }] }); assert.equal(next.derivedTaskKinds.audioGen.detail, 'index'); });
check('工具读取只返回本次允许目录，非法字段和未开放种类拒绝', () => { assert.equal(api.readAgentCapability({ kind: 'director.segment_status' }, input.taskSchema, catalog, input.derivedTaskKinds).kind, 'done'); for (const args of [{ kind: 'missing' }, { kind: 'audioGen', confirmed: true }, { kind: 'audioGen', token: 'bad' }, {}, { kind: [] }]) assert.equal(api.readAgentCapability(args, input.taskSchema, catalog, input.derivedTaskKinds).kind, 'error'); });
check('精简视图幂等；原完整schema不变且严格校验仍拒绝未知字段', () => {
  assert.deepEqual(api.projectAgentCapabilityContext(view), view);
  assert.equal(JSON.stringify(input), before);
  const draft = { summary: '创建音频', assumptions: [], questions: [], tasks: [{ id: 'audio', goal: '朗读', kind: 'audioGen', data: { text: '测试', confirmed: true }, inputs: [], dependsOn: [], agent: 'production', skills: [] }] };
  assert.throws(() => api.validateAgentPlan(draft, []), /未授权字段/);
  assert.match(api.agentCapabilityValidationHint('参数无效', draft, view), /goal\.read_capability.*audioGen/);
});
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-ctx/capabilities'); mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'summary.json'), JSON.stringify({ results, before: before.length, after: JSON.stringify(view).length }, null, 2));
console.log(JSON.stringify({ passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, results: results.filter(r => !r.passed) }, null, 2));
if (results.some(r => !r.passed)) process.exitCode = 1;
