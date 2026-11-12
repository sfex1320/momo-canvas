// 真实规划 Schema、严格传输适配和对话链；模型/网络端口全部离线替换。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd(), cache = path.resolve(process.env.MOMO_QA_CACHE ?? path.resolve(root, 'work/build-cache/p19-goalrun/strict'));
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/goalrun/strict');
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cases = [], state = globalThis.__p19GoalrunStrict = { requests: [], response: '', networkCalls: 0 };
const oldFetch = globalThis.fetch;
globalThis.fetch = () => { state.networkCalls++; throw Error('本测试禁止真实网络'); };
const mocks = {
  codexBridge: `export const codexText=async(request,_signal,onEvent)=>{const s=globalThis.__p19GoalrunStrict;s.requests.push(request);onEvent({delta:s.response});return {text:s.response};};`,
  http: `export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
  // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
  imageUpload: "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
  utils: `export const shrinkForVision=async s=>s;`,
  localLlm: `export const ensureRunningFromCard=()=>{throw Error('禁止启动服务')};export const isLocalGgufCard=()=>false;`,
  ollama: `export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=()=>{throw Error('禁止真实模型')};`,
  modelMeta: `export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};
async function bundle(contents, withMocks = false) {
  const output = await build({
    stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false,
    loader: { '.md': 'text' }, logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' },
    plugins: withMocks ? [{ name: '只替换网络及原生模型端口', setup(b) {
      b.onResolve({ filter: /.*/ }, args => {
        const name = args.path.replaceAll('\\', '/').split('/').at(-1).replace(/\.tsx?$/, '');
        if (mocks[name]) return { path: name, namespace: 'offline-port' };
      });
      b.onLoad({ filter: /.*/, namespace: 'offline-port' }, args => ({ contents: mocks[args.path], loader: 'ts' }));
    } }] : [],
  });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', output.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
}
const freeze = value => { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
async function check(name, test) {
  try { await test(); cases.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, error: String(error), stack: error.stack }); console.error('FAIL ' + name + ': ' + error.stack); }
}
const task = data => ({ id: 'upscale_4k', kind: 'enhanceLocal', goal: '只用免费本地放大到4K', data, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] });
const draft = data => ({ summary: '按原图放大，不使用付费模型', assumptions: ['4K 使用本地放大节点的 4k 档位'], questions: [], tasks: [task(data)] });

try {
  const api = await bundle("export * from './src/core/services/codexOutputSchema'; export {agentPlanJsonSchema,validateAgentPlan,validateAgentPlanResources} from './src/core/agentRuntime/plan';");
  const schema = freeze(api.agentPlanJsonSchema([], ['source'])), before = structuredClone(schema);
  const adapter = api.codexStrictSchemaAdapter(schema);
  assert(adapter, '真实规划 Schema 必须可以严格适配');
  const originalBranches = schema.properties.tasks.items.anyOf.filter(v => v.properties.kind.const === 'enhanceLocal');
  const wireBranches = adapter.schema.properties.tasks.items.anyOf.filter(v => v.properties.kind.const === 'enhanceLocal');
  const branchFor = field => originalBranches.find(v => v.properties.data.required.includes(field));
  // 只补严格协议要求的可选 null；期望业务数据由每个用例独立给出。
  const wireFor = (data, field = Object.hasOwn(data, 'factor') ? 'factor' : 'target') => {
    const input = draft(structuredClone(data)), fields = branchFor(field).properties.data.properties;
    input.tasks[0].data = { ...Object.fromEntries(Object.keys(fields).map(key => [key, null])), ...data };
    input.tasks[0].priority = null;
    return input;
  };
  await check('target 与 factor 严格分支互斥，4K 枚举和必填字段完整保留', () => {
    assert.equal(wireBranches.length, 2);
    for (const field of ['target', 'factor']) {
      const branch = wireBranches.find(v => v.properties.data.required.includes(field) && Object.hasOwn(v.properties.data.properties, field));
      assert(branch);
      assert(!Object.hasOwn(branch.properties.data.properties, field === 'target' ? 'factor' : 'target'));
      assert.deepEqual(branch.properties.data.required, Object.keys(branch.properties.data.properties));
      assert.equal(branch.properties.data.additionalProperties, false);
    }
    const target = wireBranches.find(v => Object.hasOwn(v.properties.data.properties, 'target')).properties.data.properties.target;
    assert.deepEqual(target.anyOf[0].enum, ['4k', '8k', '16k']);
    assert.equal(api.codexOutputSchemaIncompatibility(adapter.schema), undefined);
    assert.deepEqual(schema, before, '严格转换不得改原 Schema');
  });
  for (const [field, value] of [['target', '4k'], ['target', '8k'], ['target', '16k'], ['target', { longEdge: 3840 }], ['target', { mode: 'print', wMm: 300, hMm: 300, dpi: 300 }], ['factor', 2], ['factor', 1.5]]) {
    await check(`真实计划 ${field}=${JSON.stringify(value)} 完整还原，不生成另一种尺寸参数`, () => {
      const data = { [field]: value, engine: 'local', contentMode: 'illustration', preset: 'balanced' };
      const wire = freeze(wireFor(data)), snapshot = structuredClone(wire), restored = adapter.restore(wire);
      assert.deepEqual(restored, draft(data));
      assert.deepEqual(wire, snapshot, '还原不得改原响应');
      assert(!Object.hasOwn(restored.tasks[0].data, field === 'target' ? 'factor' : 'target'));
      const plan = api.validateAgentPlan(restored, ['source']);
      api.validateAgentPlanResources(plan, { skills: [], comfyTemplates: [], imageNodeIds: ['source'], imageSizes: { source: { w: 849, h: 849 } } });
      assert.deepEqual(plan.tasks[0].data[field], value);
      assert.equal(plan.tasks[0].data.engine, 'local');
    });
  }
  for (const field of ['target', 'factor']) {
    await check(`${field} 必填 null 保留给本地校验拒绝，不猜尺寸`, () => {
      const wire = wireFor({ [field]: null }, field), restored = adapter.restore(wire);
      assert.equal(restored.tasks[0].data[field], null);
      assert.throws(() => api.validateAgentPlan(restored, ['source']));
    });
  }
  for (const data of [{ target: '4k', factor: 2 }, { target: '4k', factor: null }, { target: null, factor: 2 }, {}]) {
    await check(`非法或歧义尺寸参数 ${JSON.stringify(data)} 仍被拒绝`, () => {
      const wire = wireFor(data, Object.hasOwn(data, 'target') ? 'target' : 'factor');
      const restored = adapter.restore(wire);
      for (const [key, value] of Object.entries(data)) assert.deepEqual(restored.tasks[0].data[key], value, '不得删除非法的互斥参数以伪装修正');
      assert.throws(() => api.validateAgentPlan(restored, ['source']));
    });
  }
  await check('真实 Codex 对话入口带严格 Schema，返回 4K 和倍率时均完整还原', async () => {
    const { chatStream } = await bundle("export {chatStream} from './src/core/services/llm';", true);
    for (const data of [{ target: '4k', engine: 'local', contentMode: 'illustration', preset: 'balanced' }, { factor: 2, engine: 'local' }]) {
      const wire = wireFor(data); state.response = JSON.stringify(wire);
      const updates = [], result = await chatStream({ id: 'codex-membership', model: 'codex-chat', protocol: 'codex' }, [], { jsonSchema: schema, onText: (full, delta) => updates.push([full, delta]) });
      const sent = state.requests.at(-1);
      assert(sent.outputSchema, '实际传输必须包含 Schema');
      assert.equal(api.codexOutputSchemaIncompatibility(sent.outputSchema), undefined);
      assert.deepEqual(JSON.parse(result.text), draft(data));
      assert.deepEqual(updates, [[state.response, state.response], [result.text, '']]);
      assert.doesNotThrow(() => api.validateAgentPlan(JSON.parse(result.text), ['source']));
    }
    assert.equal(state.requests.length, 2);
    assert.equal(state.networkCalls, 0);
    assert.deepEqual(schema, before);
  });
} finally {
  globalThis.fetch = oldFetch;
  const summary = { passed: cases.filter(c => c.passed).length, failed: cases.filter(c => !c.passed).length, networkCalls: state.networkCalls, nativeModelRequests: 0, cases };
  await writeFile(path.join(evidence, 'strict-summary.json'), JSON.stringify(summary, null, 2));
  delete globalThis.__p19GoalrunStrict;
  console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed, networkCalls: summary.networkCalls }));
  if (summary.failed) process.exitCode = 1;
}
