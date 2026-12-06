// 真实严格适配器与 Agent 规划器；不使用历史运行夹具或调用外部服务。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({
  stdin: { contents: "export { codexStrictSchemaAdapter } from './src/core/services/codexOutputSchema'; export { agentPlanJsonSchema, validateAgentPlan } from './src/core/agentRuntime/plan';", resolveDir: resolve('.') },
  bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent',
});
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const { codexStrictSchemaAdapter: adapt, agentPlanJsonSchema, validateAgentPlan } = mod.exports;
const checks = [];
async function check(name, fn) {
  try { await fn(); checks.push({ name, ok: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, ok: false }); console.error('FAIL ' + name + ': ' + error.stack); }
}
const branch = (field, schema = { type: 'string' }) => ({
  type: 'object', additionalProperties: false, required: ['kind', field],
  properties: { kind: { const: 'same-kind' }, [field]: schema, optional: { type: 'string' } },
});
const schema = { anyOf: [branch('left'), branch('right')] };

await check('同 kind 分支按必填键区分，并删除可选 null', () => {
  const a = adapt(schema);
  assert(a);
  const left = { kind: 'same-kind', left: 'L', optional: null };
  const right = { kind: 'same-kind', right: 'R', optional: null };
  assert.deepEqual(a.restore({ value: Object.freeze(left) }), { kind: 'same-kind', left: 'L' });
  assert.deepEqual(a.restore({ value: Object.freeze(right) }), { kind: 'same-kind', right: 'R' });
});
await check('必填字段为非空值以外的有效假值时仍可识别', () => {
  for (const [value, type] of [[0, 'number'], [false, 'boolean'], ['', 'string']]) {
    const a = adapt({ anyOf: [branch('left', { type }), branch('right')] });
    assert.deepEqual(a.restore({ value: { kind: 'same-kind', left: value, optional: null } }), { kind: 'same-kind', left: value });
  }
});
await check('必填 null 按子 schema 决定是否匹配', () => {
  for (const nullable of [
    { type: 'null' }, { const: null }, { enum: ['x', null] },
    { type: ['string', 'null'] }, { anyOf: [{ type: 'string' }, { type: 'null' }] },
    { type: ['object', 'null'], additionalProperties: false, required: ['tag'], properties: { tag: { const: 'ok' } } },
  ]) {
    const a = adapt({ anyOf: [branch('left', nullable), branch('right')] });
    assert.deepEqual(a.restore({ value: { kind: 'same-kind', left: null, optional: null } }), { kind: 'same-kind', left: null });
  }
  const a = adapt(schema);
  const invalid = { kind: 'same-kind', left: null, optional: null };
  assert.deepEqual(a.restore({ value: invalid }), invalid, '无匹配分支时保留坏值供原校验拒绝');
  const right = { kind: 'same-kind', left: null, right: 'R', optional: null };
  assert.deepEqual(a.restore({ value: right }), { kind: 'same-kind', left: null, right: 'R' }, '未知键必须保留，交原校验拒绝');
});
await check('子 schema 的多种限制必须同时允许 null', () => {
  for (const nonnullable of [
    { type: 'string' }, { const: 'x' }, { enum: ['x'] },
    { anyOf: [{ type: 'string' }, { type: 'number' }] },
    { type: 'string', enum: [null, 'x'] }, { type: 'number', const: null },
    { type: 'string', anyOf: [{ type: 'null' }, { type: 'string' }] },
  ]) {
    const a = adapt({ anyOf: [branch('left', nonnullable), branch('right')] });
    const invalid = { kind: 'same-kind', left: null, optional: null };
    assert.deepEqual(a.restore({ value: invalid }), invalid, '不允许 null 时不能猜测分支');
  }
});
await check('无唯一匹配或非对象时保留原值', () => {
  const a = adapt(schema), both = { kind: 'same-kind', left: 'L', right: 'R', optional: null };
  assert.deepEqual(a.restore({ value: both }), both);
  assert.deepEqual(a.restore({ value: { kind: 'same-kind', optional: null } }), { kind: 'same-kind', optional: null });
  assert.equal(a.restore({ value: 'not-object' }), 'not-object');
  assert.equal(a.restore({ value: null }), null);
});
for (const [field, value] of [['target', '4k'], ['factor', 2]]) {
  await check(`真实规划 schema ${field} 分支还原后通过本地校验`, () => {
    const original = { summary: '放大图片', assumptions: [], questions: [], tasks: [{
      id: 'up', goal: '放大到目标尺寸', kind: 'enhanceLocal', data: { [field]: value },
      dependsOn: [], inputs: ['source'], agent: 'production', skills: [],
    }] };
    const input = structuredClone(original);
    Object.assign(input.tasks[0].data, { engine: null, contentMode: null, preset: null, vectorColorCount: null, modelId: null, imageModelId: null, modelFocus: null, skinTexture: null, skinTextureStrength: null });
    input.tasks[0].priority = null;
    const a = adapt(agentPlanJsonSchema([], ['source']));
    assert(a);
    const wireBranch = a.schema.properties.tasks.items.anyOf.find(v => v.properties.kind.const === 'enhanceLocal' && Object.hasOwn(v.properties.data.properties, field));
    assert(wireBranch, '必须存在对应的严格传输分支');
    assert.deepEqual(Object.keys(input.tasks[0]).sort(), Object.keys(wireBranch.properties).sort());
    assert.deepEqual(Object.keys(input.tasks[0].data).sort(), Object.keys(wireBranch.properties.data.properties).sort());
    const restored = a.restore(input);
    assert.deepEqual(restored, original);
    const validated = validateAgentPlan(restored, ['source']);
    assert.equal(validated.tasks[0].data[field], value);
    assert.equal(validated.tasks[0].data.engine, 'local');
    assert.equal(validated.tasks[0].priority, 50);
  });
}
await check('VOSR 皮肤参数严格还原，其他方式拒绝使用', () => {
  const original = { summary: 'VOSR 放大', assumptions: [], questions: [], tasks: [{
    id: 'up', goal: '放大并保留皮肤质感', kind: 'enhanceLocal',
    data: { target: '4k', engine: 'vosr', skinTexture: 'light', skinTextureStrength: 0 },
    dependsOn: [], inputs: ['source'], agent: 'production', skills: [],
  }] };
  const schema = agentPlanJsonSchema([], ['source']);
  const branch = schema.properties.tasks.items.anyOf.find(v => v.properties.kind.const === 'enhanceLocal' && v.properties.data.required.includes('target'));
  const input = structuredClone(original);
  input.tasks[0].data = { ...Object.fromEntries(Object.keys(branch.properties.data.properties).map(key => [key, null])), ...original.tasks[0].data };
  input.tasks[0].priority = null;
  const restored = adapt(schema).restore(input);
  assert.deepEqual(restored, original);
  assert.deepEqual(validateAgentPlan(restored, ['source']).tasks[0].data, { contentMode: 'auto', ...original.tasks[0].data });
  for (const engine of ['local', 'vector', 'model']) {
    const invalid = structuredClone(restored); invalid.tasks[0].data.engine = engine;
    assert.throws(() => validateAgentPlan(invalid, ['source']), /皮肤质感参数仅适用于 VOSR/);
  }
});
await check('既有 Comfy 自由参数及 llmText 操作仍按原计划还原', () => {
  const original = { summary: '规划', assumptions: [], questions: [], tasks: [
    { id: 'brief', goal: '目标', kind: 'prompt', data: { text: '场景' }, dependsOn: [], inputs: [], agent: 'planner', skills: [] },
    { id: 'comfy', goal: '图片', kind: 'comfy', data: { templateId: 'template', params: { steps: 20, enabled: false } }, dependsOn: ['brief'], inputs: ['source'], agent: 'production', skills: [] },
    { id: 'script', goal: '正文', kind: 'llmText', data: { op: 'custom', custom: '写出正文', customMode: 'create' }, dependsOn: ['brief'], inputs: [], agent: 'script', skills: [] },
  ] };
  const wire = structuredClone(original);
  wire.tasks.forEach(task => { task.priority = null; });
  Object.assign(wire.tasks[1].data, { variantId: null, params: '{"steps":20,"enabled":false}' });
  wire.tasks[2].data.modelId = null;
  const a = adapt(agentPlanJsonSchema([], ['source'])), restored = a.restore(wire);
  assert.deepEqual(restored, original);
  assert.doesNotThrow(() => validateAgentPlan(restored, ['source']));
  const invalid = structuredClone(wire); invalid.tasks[1].data.templateId = null;
  const rejected = a.restore(invalid);
  assert.equal(rejected.tasks[1].data.templateId, null);
  assert.throws(() => validateAgentPlan(rejected, ['source']));
});
await check('真实 Codex 对话链还原放大计划且不调用外部服务', async () => {
  const state = globalThis.__codexRequiredQa = { requests: [], response: '' };
  const mocks = {
    codexBridge: `export const codexText=async(request,_signal,onEvent)=>{const q=globalThis.__codexRequiredQa;q.requests.push(request);onEvent({delta:q.response});return {text:q.response};};`,
    http: `export const xfetch=()=>{throw Error('禁止网络')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
    // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
    imageUpload: "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
    utils: `export const shrinkForVision=async s=>s;`,
    localLlm: `export const ensureRunningFromCard=()=>{throw Error('禁止启动')};export const isLocalGgufCard=()=>false;`,
    ollama: `export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=()=>{throw Error('禁止模型')};`,
    modelMeta: `export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
  };
  const oldFetch = globalThis.fetch;
  globalThis.fetch = () => { throw Error('禁止网络'); };
  try {
    const output = await build({
      stdin: { contents: "export { chatStream } from './src/core/services/llm';", resolveDir: resolve('.'), loader: 'ts' },
      bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' },
      plugins: [{ name: '隔离原生与网络端口', setup(b) {
        b.onResolve({ filter: /.*/ }, args => { const name = args.path.replaceAll('\\', '/').split('/').at(-1).replace(/\.tsx?$/, ''); if (mocks[name]) return { path: name, namespace: 'stub' }; });
        b.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: mocks[args.path], loader: 'ts' }));
      } }],
    });
    const module = { exports: {} }; new Function('module', 'exports', 'require', output.outputFiles[0].text)(module, module.exports, require);
    for (const [field, value] of [['target', '4k'], ['factor', 2]]) {
      const raw = { summary: '放大', assumptions: [], questions: [], tasks: [{ id: 'up', goal: '处理', kind: 'enhanceLocal',
        data: { [field]: value, engine: null, contentMode: null, preset: null, vectorColorCount: null, modelId: null, imageModelId: null, modelFocus: null, skinTexture: null, skinTextureStrength: null },
        dependsOn: [], inputs: ['source'], agent: 'production', skills: [], priority: null }] };
      state.response = JSON.stringify(raw);
      const updates = [], result = await module.exports.chatStream({ id: 'codex-membership', model: 'codex-chat', protocol: 'codex' }, [], {
        jsonSchema: agentPlanJsonSchema([], ['source']), onText: (full, delta) => updates.push([full, delta]),
      });
      assert(state.requests.at(-1).outputSchema, '实际请求须携带严格 schema');
      const restored = JSON.parse(result.text);
      assert.deepEqual(restored.tasks[0].data, { [field]: value });
      assert.equal(Object.hasOwn(restored.tasks[0], 'priority'), false);
      assert.equal(validateAgentPlan(restored, ['source']).tasks[0].data[field], value);
      assert.deepEqual(updates, [[state.response, state.response], [result.text, '']]);
    }
  } finally {
    globalThis.fetch = oldFetch;
    delete globalThis.__codexRequiredQa;
  }
});
console.log(JSON.stringify({ passed: checks.filter(c => c.ok).length, failed: checks.filter(c => !c.ok).length }));
if (checks.some(c => !c.ok)) process.exitCode = 1;
