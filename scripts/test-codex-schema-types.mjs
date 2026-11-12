// Codex 传输 Schema 的显式类型离线回归，不发送真实请求。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd(), cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-keyorder2/schema');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/keyorder2/schema');
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cases = [], measurements = [], oldFetch = globalThis.fetch;
let networkCalls = 0;
globalThis.fetch = () => { networkCalls++; throw Error('本测试禁止真实网络'); };
const state = globalThis.__codexSchemaTypesTest = { requests: [], respond: undefined, ollamaRequests: [] };
const mocks = {
  codexBridge: `export const codexText=async(request,_signal,onEvent)=>{const s=globalThis.__codexSchemaTypesTest;s.requests.push(request);const text=s.respond(request);onEvent({delta:text});return {text};};`,
  http: `export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
  // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
  imageUpload: "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
  utils: `export const shrinkForVision=async s=>s;`,
  localLlm: `export const ensureRunningFromCard=()=>{throw Error('禁止启动服务')};export const isLocalGgufCard=()=>false;`,
  ollama: `export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=async(_card,_msgs,opts)=>{globalThis.__codexSchemaTypesTest.ollamaRequests.push(opts);return {text:'原响应',reasoning:''};};`,
  modelMeta: `export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};

async function bundle(contents, offline = false) {
  const result = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false,
    loader: { '.md': 'text' }, logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' },
    plugins: offline ? [{ name: '只替换外部模型与网络端口', setup(b) {
      b.onResolve({ filter: /.*/ }, a => { const name = a.path.replaceAll('\\', '/').split('/').at(-1).replace(/\.tsx?$/, ''); if (Object.hasOwn(mocks, name)) return { path: name, namespace: 'offline' }; });
      b.onLoad({ filter: /.*/, namespace: 'offline' }, a => ({ contents: mocks[a.path], loader: 'ts' }));
    } }] : [],
  });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
}
// 提取生产声明以隔离 Host 的 Store/原生服务；不复制 schema 或替换业务函数。
async function declarations(file, names) {
  const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
  return names.map(name => { const node = source.statements.find(n => ts.isFunctionDeclaration(n) ? n.name?.text === name : ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(source) === name)); assert(node, '缺真实声明 ' + name); return node.getText(source); }).join('\n');
}
async function check(name, test) {
  try { await test(); cases.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, error: String(error), stack: error.stack }); console.error('FAIL ' + name + ': ' + error.stack); }
}
const freeze = value => { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const closed = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
// 独立枚举 Schema 位置，业务 const/enum/default 中的对象绝不当作子 Schema。
function nodes(schema, at = '$') {
  if (!object(schema)) return [];
  const result = [[at, schema]];
  for (const key of ['properties', '$defs', 'definitions']) if (object(schema[key])) for (const [name, child] of Object.entries(schema[key])) result.push(...nodes(child, at + '.' + key + '.' + name));
  if (object(schema.items)) result.push(...nodes(schema.items, at + '.items'));
  if (Array.isArray(schema.anyOf)) schema.anyOf.forEach((child, index) => result.push(...nodes(child, at + '.anyOf.' + index)));
  return result;
}
const missingTypes = schema => nodes(schema).filter(([, s]) => !Object.hasOwn(s, 'type') && !Object.hasOwn(s, 'anyOf') && !Object.hasOwn(s, '$ref')).map(([at]) => at);
const literals = schema => nodes(schema).flatMap(([at, s]) => ['const', 'enum'].filter(key => Object.hasOwn(s, key)).map(key => [at, key, s[key]]));
function fits(s, value) {
  if (Object.hasOwn(s, 'const')) { try { assert.deepEqual(value, s.const); } catch { return false; } }
  if (s.enum && !s.enum.some(v => { try { assert.deepEqual(value, v); return true; } catch { return false; } })) return false;
  if (s.anyOf && !s.anyOf.some(b => fits(b, value))) return false;
  if (s.type && !(Array.isArray(s.type) ? s.type : [s.type]).some(t => t === 'null' ? value === null : t === 'object' ? object(value) : t === 'array' ? Array.isArray(value) : t === 'integer' ? Number.isInteger(value) : typeof value === t)) return false;
  if (s.properties) {
    if (!object(value) || (s.required ?? []).some(key => !Object.hasOwn(value, key))) return false;
    if (s.additionalProperties === false && Object.keys(value).some(key => !Object.hasOwn(s.properties, key))) return false;
    if (!Object.entries(s.properties).every(([key, child]) => !Object.hasOwn(value, key) || fits(child, value[key]))) return false;
  }
  if (Array.isArray(value) && (value.length < (s.minItems ?? 0) || value.length > (s.maxItems ?? Infinity))) return false;
  return !Array.isArray(value) || !s.items || value.every(v => fits(s.items, v));
}
// 按声明位置生成带严格 null、保序改名和字母排序的响应，不调用待测 restore 生成期望值。
function emit(original, wire, value) {
  if (original.anyOf) {
    const index = original.anyOf.findIndex(branch => fits(branch, value)); assert(index >= 0, '样例须匹配真实联合分支');
    return emit(original.anyOf[index], wire.anyOf[index], value);
  }
  if (wire.type === 'string' && object(value) && (original.type === 'object' || original.properties)) return JSON.stringify(value);
  if (object(value) && original.properties) {
    const names = Object.keys(original.properties), wireNames = Object.keys(wire.properties); assert.equal(names.length, wireNames.length);
    return Object.fromEntries(wireNames.map((key, index) => {
      const name = names[index], child = (original.required ?? []).includes(name) ? wire.properties[key] : wire.properties[key].anyOf[0];
      return [key, Object.hasOwn(value, name) ? emit(original.properties[name], child, value[name]) : null];
    }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }
  if (Array.isArray(value) && original.items) return value.map(v => emit(original.items, wire.items, v));
  return structuredClone(value);
}
function wireValue(original, wire, value) {
  return !original.properties && wire.properties ? { [Object.keys(wire.properties)[0]]: emit(original, Object.values(wire.properties)[0], value) } : emit(original, wire, value);
}

try {
  const local = await declarations('src/core/agentRuntime/localExecutionScope.ts', ['localKinds', 'agentLocalExecutionKindAllowed', 'projectAgentLocalExecutionTaskSchema']);
  const goal = await declarations('src/core/agentRuntime/goalPlan.ts', ['clauses', 'negative', 'agentGoalProhibitedKinds', 'assertAgentGoalTaskScope']);
  const host = await declarations('src/core/agentRuntime/goalSupervisorHost.ts', ['futureGoalKindAllowed', 'agentGoalFutureTaskSchema', 'continuationArgsSchema', 'continuationDecisionSchema']);
  const continuation = await declarations('src/core/agentRuntime/goalContinuationWindow.ts', ['need', 'same', 'windowLayoutTools', 'agentGoalContinuationStage']);
  const api = await bundle(`export * from './src/core/services/codexOutputSchema';
    import {agentPlanJsonSchema} from './src/core/agentRuntime/plan'; export {agentPlanJsonSchema};
    import {agentDerivedOutputKind,getAgentDerivedCapability,isAgentPaidImageTask,AGENT_DERIVED_CAPABILITIES} from './src/core/agentRuntime/derivedCapabilities/index'; export {AGENT_DERIVED_CAPABILITIES};
    import {isAgentDerivedKind} from './src/core/agentRuntime/derivedTask';
    import {agentFingerprint as fp} from './src/core/agentRuntime/fingerprint';
    export {agentGoalDecisionJsonSchema} from './src/core/agentRuntime/goalDecisionSchema';
    ${local}\n${goal}\n${continuation}\n${host}\nexport {continuationDecisionSchema};`);
  await check('const 按 JSON 值补齐类型，整数与小数分开且不修改原 Schema', () => {
    for (const [value, type] of [['continue', 'string'], [1, 'integer'], [1.25, 'number'], [true, 'boolean'], [null, 'null'], [{ type: '业务字段' }, 'object'], [[1, 'a'], 'array']]) {
      const original = freeze({ const: value }), before = structuredClone(original), wire = api.sanitizeCodexOutputSchema(original);
      assert.equal(wire.type, type, JSON.stringify(value));
      assert.deepEqual(wire.const, value); assert.deepEqual(original, before);
    }
  });
  await check('enum 推断全部成员类型，去重且保留字面量', () => {
    for (const [values, type] of [[['4k', '8k', '16k'], 'string'], [[1, 2], 'integer'], [[1.5, 2.5], 'number'], [[false, true], 'boolean'], [[null], 'null'], [['a', null, 'b'], ['string', 'null']]]) {
      const original = freeze({ enum: values }), wire = api.sanitizeCodexOutputSchema(original);
      assert.deepEqual(wire.type, type); assert.deepEqual(wire.enum, values); assert.deepEqual(original, { enum: values });
    }
  });
  const compoundCases = [
    ['字符串数组常量', { const: ['asset-a', 'asset-b'] }, { const: ['asset-a', 'asset-b'], type: 'array', items: { type: 'string' } }],
    ['同类型整数数组', { const: [1, 2] }, { const: [1, 2], type: 'array', items: { type: 'integer' } }],
    ['混合标量数组', { const: [1, 'a', 1.5, true, null] }, { const: [1, 'a', 1.5, true, null], type: 'array', items: { type: ['integer', 'string', 'number', 'boolean', 'null'] } }],
    ['空数组常量', { const: [] }, { const: [], type: 'array', items: { type: 'string' }, maxItems: 0 }],
    ['空对象常量', { const: {} }, { const: {}, type: 'object', properties: {}, required: [], additionalProperties: false }],
    ['嵌套对象、数组和业务关键字', { const: { type: '正文', properties: { uniqueItems: true }, rows: [{ id: 1 }, { id: 'a' }], empty: [] } }, {
      const: { type: '正文', properties: { uniqueItems: true }, rows: [{ id: 1 }, { id: 'a' }], empty: [] }, type: 'object',
      properties: {
        type: { type: 'string' },
        properties: { type: 'object', properties: { uniqueItems: { type: 'boolean' } }, required: ['uniqueItems'], additionalProperties: false },
        rows: { type: 'array', items: { type: 'object', properties: { id: { type: ['integer', 'string'] } }, required: ['id'], additionalProperties: false } },
        empty: { type: 'array', items: { type: 'string' }, maxItems: 0 },
      }, required: ['type', 'properties', 'rows', 'empty'], additionalProperties: false,
    }],
    ['同键对象枚举合并逐字段类型', { enum: [{ id: 1, label: '甲' }, { label: '乙', id: null }] }, {
      enum: [{ id: 1, label: '甲' }, { label: '乙', id: null }], type: 'object', properties: { id: { type: ['integer', 'null'] }, label: { type: 'string' } }, required: ['id', 'label'], additionalProperties: false,
    }],
    ['异键对象枚举按成员闭合分支', { enum: [{ left: 1 }, { right: 'a' }, {}] }, {
      enum: [{ left: 1 }, { right: 'a' }, {}], anyOf: [
        { type: 'object', properties: { left: { type: 'integer' } }, required: ['left'], additionalProperties: false },
        { type: 'object', properties: { right: { type: 'string' } }, required: ['right'], additionalProperties: false },
        { type: 'object', properties: {}, required: [], additionalProperties: false },
      ],
    }],
    ['复合值和标量混合枚举', { enum: [1, 1.5, true, null, {}, []] }, {
      enum: [1, 1.5, true, null, {}, []], anyOf: [
        { type: 'integer' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' },
        { type: 'object', properties: {}, required: [], additionalProperties: false },
        { type: 'array', items: { type: 'string' }, maxItems: 0 },
      ],
    }],
    ['不同长度数组枚举合并元素', { enum: [[1, 'a'], [], [false, null]] }, {
      enum: [[1, 'a'], [], [false, null]], type: 'array', items: { type: ['integer', 'string', 'boolean', 'null'] },
    }],
    ['空数组枚举', { enum: [[]] }, { enum: [[]], type: 'array', items: { type: 'string' }, maxItems: 0 }],
    ['嵌套空数组不限制非空同级成员', { const: [[1, 2], []] }, { const: [[1, 2], []], type: 'array', items: { type: 'array', items: { type: 'integer' } } }],
    ['异键对象数组元素按成员闭合', { const: [{ a: 1 }, { b: false }] }, { const: [{ a: 1 }, { b: false }], type: 'array', items: { anyOf: [
      { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'], additionalProperties: false },
      { type: 'object', properties: { b: { type: 'boolean' } }, required: ['b'], additionalProperties: false },
    ] } }],
    ['已有元素和数量约束保留', { const: [1], items: { type: 'number', minimum: 0 }, minItems: 1 }, { const: [1], items: { type: 'number', minimum: 0 }, minItems: 1, type: 'array' }],
  ];
  for (const [name, source, expected] of compoundCases) await check('复合字面量完整形状：' + name, () => {
    const original = freeze(source), before = structuredClone(original), wire = api.sanitizeCodexOutputSchema(original);
    assert.deepEqual(wire, expected, '期望必须由字面值独立推导');
    assert.equal(JSON.stringify(wire), JSON.stringify(expected), '完整传输字节固定');
    assert.equal(api.codexOutputSchemaIncompatibility(wire), undefined);
    assert.equal(api.codexOutputSchemaTypeIncompatibility(wire), undefined);
    assert.deepEqual(api.sanitizeCodexOutputSchema(wire), wire, '复合形状清洗须幂等');
    for (const value of Object.hasOwn(source, 'const') ? [source.const] : source.enum) assert(fits(wire, value), '每个原字面成员仍可通过');
    assert.deepEqual(original, before, '不得补写原业务 Schema');
    assert.notStrictEqual(wire, original);
  });
  await check('补形状不放宽原复合 const/enum，空集合和对象键保持精确', () => {
    const cases = [
      [{ const: [] }, [['x'], {}, null]],
      [{ const: {} }, [{ extra: 1 }, [], null]],
      [{ const: ['a', 'b'] }, [['a'], ['b', 'a'], ['a', 'b', 'b']]],
      [{ enum: [{ a: 1 }, { b: 'x' }] }, [{ a: 2 }, { a: 1, b: 'x' }, { a: 1, extra: true }, {}]],
    ];
    for (const [source, rejected] of cases) {
      const wire = api.sanitizeCodexOutputSchema(source);
      assert.equal(api.codexOutputSchemaIncompatibility(wire), undefined);
      assert.equal(api.codexOutputSchemaTypeIncompatibility(wire), undefined);
      for (const value of rejected) assert.equal(fits(wire, value), false, '字面值之外的数据仍拒绝');
    }
  });
  await check('嵌套属性、items、anyOf、$defs、旧 definitions 及改名键全部补齐，业务字面量不遍历', () => {
    const source = freeze({ ...closed({ Action: { const: 'continue' }, rows: { type: 'array', items: { anyOf: [{ enum: ['a', null] }, closed({ ready: { const: false } })] } } }),
      $defs: { token: { const: 7 } }, definitions: { old: { enum: [1.5, 2.5] } }, default: { const: '业务值', uniqueItems: true }, uniqueItems: true });
    const before = structuredClone(source), wire = api.sanitizeCodexOutputSchema(source);
    assert.equal(wire.properties.Action.type, 'string');
    assert.deepEqual(wire.properties.rows.items.anyOf[0].type, ['string', 'null']);
    assert.equal(wire.properties.rows.items.anyOf[1].properties.ready.type, 'boolean');
    assert.equal(wire.$defs.token.type, 'integer'); assert.equal(wire.definitions.old.type, 'number');
    assert(!Object.hasOwn(wire.properties.rows.items, 'type'), 'anyOf 节点不加 type');
    assert(!Object.hasOwn(wire, 'uniqueItems')); assert.deepEqual(wire.default, before.default);
    assert.deepEqual(literals(wire), literals(source)); assert.deepEqual(source, before);
    assert.deepEqual(missingTypes(wire), []); assert.deepEqual(api.sanitizeCodexOutputSchema(wire), wire, '清洗须幂等');
  });
  await check('已有 type、anyOf 与 $ref 节点不推断，const/enum 内对象和数组字段原样保留', () => {
    for (const source of [{ type: ['number', 'null'], enum: [1, null] }, { type: 'number', const: 1 }, { anyOf: [{ type: 'string' }], const: 'x' }, { $ref: '#/$defs/token', const: 'x' }]) assert.deepEqual(api.sanitizeCodexOutputSchema(freeze(source)), source);
    for (const literal of [{ const: { properties: { fake: { const: 1 } }, uniqueItems: true } }, { enum: [[{ enum: ['业务数据'] }], { const: '固定值', default: { uniqueItems: true } }] }]) {
      const wire = api.sanitizeCodexOutputSchema(freeze(literal));
      for (const key of ['const', 'enum']) if (Object.hasOwn(literal, key)) assert.deepEqual(wire[key], literal[key]);
    }
  });
  await check('显式类型检查器遍历全部 Schema 位置，豁免 anyOf/$ref 本身且不漏掉分支', () => {
    assert.equal(api.codexOutputSchemaTypeIncompatibility({ anyOf: [{ type: 'string' }, { $ref: '#/$defs/token' }] }), undefined);
    assert.equal(api.codexOutputSchemaTypeIncompatibility({ type: 'object', const: { enum: [] }, default: { properties: { fake: {} } } }), undefined);
    for (const source of [{}, { const: 'x' }, { enum: [] }, closed({ missing: { enum: ['a'] } }), { type: 'array', items: { const: 1 } }, { anyOf: [{ enum: ['a'] }] }, { type: 'string', $defs: { missing: { const: true } } }, { type: 'string', definitions: { missing: {} } }]) assert.equal(typeof api.codexOutputSchemaTypeIncompatibility(source), 'string');
    const empty = api.sanitizeCodexOutputSchema({ enum: [] }); assert(!Object.hasOwn(empty, 'type'), '空 enum 不猜类型');
    const cycle = { type: 'array' }; cycle.items = cycle;
    assert.equal(typeof api.codexOutputSchemaTypeIncompatibility(cycle), 'string');
  });
  await check('局部判别改名后 const 补 type 的最终字节等于人工传输合同', () => {
    const source = freeze(closed({ decision: { anyOf: [closed({ action: { const: 'continue' }, data: { type: 'string' } }), closed({ action: { const: 'complete' }, goal: { type: 'string' } })] }, optional: { anyOf: [{ const: false }, { type: 'null' }] } }));
    const expected = closed({ decision: { anyOf: [closed({ Action: { const: 'continue', type: 'string' }, data: { type: 'string' } }), closed({ Action: { const: 'complete', type: 'string' }, goal: { type: 'string' } })] }, optional: { anyOf: [{ const: false, type: 'boolean' }, { type: 'null' }] } });
    const ordered = api.codexKeyOrderSchemaAdapter(source), sent = api.sanitizeCodexOutputSchema(ordered.schema);
    assert.equal(JSON.stringify(sent), JSON.stringify(expected));
    assert.deepEqual(ordered.restore({ decision: { Action: 'complete', goal: '' }, optional: false }), { decision: { action: 'complete', goal: '' }, optional: false });
    assert.deepEqual(missingTypes(sent), []);
  });

  function transport(source) {
    const reason = api.codexOutputSchemaIncompatibility(source), strict = reason ? api.codexStrictSchemaAdapter(source) : undefined;
    assert(!reason || strict, '真实 schema 必须可严格适配：' + reason);
    const ordered = api.codexKeyOrderSchemaAdapter(strict ? strict.schema : source), wire = api.sanitizeCodexOutputSchema(ordered.schema);
    assert.deepEqual(literals(wire), literals(ordered.schema), '补 type 不得改写任何 const/enum');
    return { schema: wire, before: ordered.schema, restore: value => strict ? strict.restore(ordered.restore(value)) : ordered.restore(value) };
  }
  const task = (id, kind, data) => ({ id, goal: '处理原图并交付', kind, data, dependsOn: [], inputs: ['source'], agent: 'production', skills: [] });
  const dataSamples = {
    enhanceLocal: { target: '4k', engine: 'local', contentMode: 'illustration', preset: 'balanced' },
    vectorize: { preset: 'flat', flatColors: 8, colorMode: 'color', hierarchical: 'stacked', geometry: true, quality: 'balanced' },
    imageEdit: { operation: 'crop', rect: { x: 0, y: 0, w: 0.5, h: 1 } },
    videoEnhance: { resolution: 1080, batchSize: 5, keepAudio: true },
    audioGen: { text: '测试旁白', voice: 'voice-a', modelId: 'audio-model' }, videoDub: { mode: 'mix' },
    sceneComposite: { backgroundInput: 'source' },
    relight: { outMode: 'image', azimuth: 35, elevation: 20, brightness: 60, color: '#ffffff', mainLight: { enabled: true, preset: 'window' }, auxiliaryLights: [{ id: 'fill', azimuth: -30, elevation: 20, brightness: 30, color: '#ffffff' }] },
    multiAngle: { outMode: 'image', preset: 'custom', yaw: 30, pitch: 10, shot: 2, foregroundOcclusion: 'none' },
    parts: { resolution: '4K', quality: 'high', redraw: false, assemble: true, exportFormats: ['psd', 'zip'], outputScale: 2 },
    storyboard: { count: 4, shotSec: 3, resolution: '2K' }, ecomImage: { mode: 'product', sliceCount: 3, seed: 0, resolution: '2K' },
    charCard: { deliverables: ['turnaround', 'closeup'], style: 'clean', lang: 'zh' }, creativePreset: { presetId: 'ai-story4', scene: '猫走过草地', aspect: '16:9' },
  };
  assert.deepEqual(Object.keys(dataSamples).sort(), Object.keys(api.AGENT_DERIVED_CAPABILITIES).sort(), '新派生能力必须补类型与往返样本');
  const plan = api.agentPlanJsonSchema(['skill'], ['source']);
  const draft = { summary: '按原图处理', assumptions: [], questions: [], tasks: Object.entries(dataSamples).map(([kind, data]) => task('task_' + kind, kind, data)) };
  draft.tasks.push(task('by_factor', 'enhanceLocal', { factor: 1.5, engine: 'local' }), task('by_pixels', 'enhanceLocal', { target: { longEdge: 3840 } }), task('by_print', 'enhanceLocal', { target: { mode: 'print', wMm: 300, hMm: 300, dpi: 300 } }));
  const run = { id: 'schema-types-run', boardId: 'board', revision: 1, goal: '处理图片并整理文字', mode: 'autonomous', questions: [],
    tasks: [{ ...task('done', 'enhanceLocal', dataSamples.enhanceLocal), status: 'succeeded', attempts: [] }, { ...task('failed', 'vectorize', dataSamples.vectorize), status: 'failed', attempts: [{ status: 'failed' }] }],
    goalSupervisor: { enabled: true, manifestFrozen: true, originalGoal: '处理图片并整理文字', deliverables: [{ id: 'full-goal', required: true }], reworkCount: 0, reworkedTaskIds: [], receipts: [], toolReceipts: [{ id: 'layout-done', status: 'done', result: { kind: 'done' } }] } };
  const tools = [{ id: 'canvas.arrange' }, { id: 'assets.reuse' }], future = api.agentGoalFutureTaskSchema(run, ['skill'], ['source']);
  const decision = api.agentGoalDecisionJsonSchema(run, future, tools);
  const complete = { action: 'complete', summary: '已处理', coverage: [{ deliverableId: 'full-goal', taskIds: ['done'], toolReceiptIds: ['layout-done'], evidence: '输出已完成' }] };
  const evidencePacket = { schemaVersion: 1, runId: run.id, boardId: run.boardId, revision: run.revision, sourceFingerprint: 'evidence-fingerprint', requiredIds: ['full-goal'], rows: [{ id: 'full-goal', candidateIds: ['candidate-done'] }, { id: 'optional', candidateIds: [] }] };
  const evidenceDecision = api.agentGoalDecisionJsonSchema(run, future, tools, evidencePacket);
  const evidenceComplete = { action: 'complete', summary: '证据逐项对应', evidenceSchemaVersion: 1, evidenceFingerprint: 'evidence-fingerprint', assessments: { 'full-goal': { candidateIds: ['candidate-done'], verdict: 'supported', reason: '输出与要求对应' } } };
  const firstRun = structuredClone(run); firstRun.goalSupervisor.manifestFrozen = false;
  const first = api.agentGoalDecisionJsonSchema(firstRun, future, tools);
  const firstValue = { action: 'decompose', summary: '保留原要求', requirements: [{ id: 'req-extra-1', title: '完整目标', sourceText: run.goal, kind: 'goal', required: true, source: 'original-goal' }] };
  const corpus = [
    ['plan', plan, [draft]], ['future', future, [draft]], ['first-decision', first, [firstValue]],
    ['decision', decision, [{ action: 'continue', summary: '继续' }, { action: 'append', summary: '追加', tasks: [draft.tasks[0]] }, { action: 'tool', summary: '布局预览', tool: 'canvas.arrange', args: { operation: 'preview', scope: 'board', runId: run.id, direction: 'LR' } }, { action: 'rework', summary: '局部修正', taskId: 'failed', instruction: '保留已有轮廓', fixScope: 'local' }, { action: 'wait', summary: '等待选择', question: { id: 'choice', text: '请选择', options: ['继续'], requirementChange: false } }, complete]],
    ['evidence-decision', evidenceDecision, [evidenceComplete]],
  ];
  for (const [kind, data] of Object.entries(dataSamples)) {
    const branches = plan.properties.tasks.items.anyOf.filter(branch => branch.properties.kind.const === kind); assert(branches.length, '缺派生分支 ' + kind);
    corpus.push(['derived-' + kind, { anyOf: branches }, [task('derived', kind, data)]]);
  }
  const previewRun = structuredClone(run); previewRun.goalContinuationWindow = { id: 'window' };
  previewRun.goalSupervisor.receipts = Array.from({ length: 14 }, (_, i) => ({ id: 'parent-' + i }));
  previewRun.goalSupervisor.toolReceipts = Array.from({ length: 4 }, (_, i) => ({ id: 'prefix-' + i }));
  const previewArgs = { operation: 'preview', scope: 'board', runId: run.id, direction: 'TB', gap: 80 }, applyArgs = { operation: 'apply', handle: 'layout-handle' };
  function withTool(r, operation, args, data, round) {
    const result = structuredClone(r);
    result.goalSupervisor.receipts.push({ id: 'parent-' + operation, status: 'accepted', round, finishedAt: 1, responseText: JSON.stringify({ action: 'tool', tool: 'canvas.arrange', args }) });
    result.goalSupervisor.toolReceipts.push({ id: operation, status: 'done', tool: 'canvas.arrange', args, round, at: 2, continuationWindowId: 'window', result: { kind: 'done', data } }); return result;
  }
  const applyRun = withTool(previewRun, 'preview', previewArgs, { handle: 'layout-handle', scope: 'board', positions: [] }, 13);
  const completeRun = withTool(applyRun, 'apply', applyArgs, { applied: true, receipt: { schemaVersion: 1, boardId: run.boardId, scope: 'board', runId: run.id, nodePositions: [{ id: 'node', x: 0, y: 0 }] } }, 14);
  for (const [name, r, value] of [['preview', previewRun, { action: 'tool', summary: '预览布局', tool: 'canvas.arrange', args: previewArgs }], ['apply', applyRun, { action: 'tool', summary: '采用布局', tool: 'canvas.arrange', args: applyArgs }], ['complete', completeRun, complete]]) corpus.push(['continuation-' + name, api.continuationDecisionSchema(r, decision), [value]]);
  corpus.push(['continuation-evidence-complete', api.continuationDecisionSchema(completeRun, evidenceDecision), [evidenceComplete]]);
  for (const [name, source, values] of corpus) {
    await check('真实 ' + name + ' 全节点显式类型、const/enum 保留及逐字段往返', () => {
      const original = freeze(source), before = structuredClone(original), adapted = transport(original), wire = adapted.schema;
      const missingBefore = missingTypes(adapted.before), missingAfter = missingTypes(wire);
      measurements.push({ name, nodes: nodes(wire).length, missingBefore: missingBefore.length, missingAfter: missingAfter.length, beforeExamples: missingBefore.slice(0, 3) });
      assert.deepEqual(missingAfter, [], name + ' 缺 type');
      assert.equal(api.codexOutputSchemaTypeIncompatibility(wire), undefined); assert.equal(api.codexOutputSchemaIncompatibility(wire), undefined);
      for (const value of values) {
        assert(fits(original, value), name + ' 样本不符合真实 schema');
        const raw = freeze(wireValue(original, wire, value)); assert(fits(wire, raw), name + ' 传输值不符合类型或 const/enum');
        assert.deepEqual(adapted.restore(raw), value, name + ' 还原逐字段相等');
      }
      assert.deepEqual(original, before, '业务 schema 不可改写');
    });
  }
  await check('真实 Codex 发送入口在 strict/keyorder 后补 type 并复检，连续决定及证据 complete 还原', async () => {
    const { chatStream } = await bundle("export {chatStream} from './src/core/services/llm';", true);
    for (const [name, source, values] of corpus.filter(([name]) => !name.startsWith('derived-'))) {
      const value = values.at(-1), before = structuredClone(source);
      state.respond = request => {
        assert(request.outputSchema, name + ' 实际请求须带 schema'); assert.deepEqual(missingTypes(request.outputSchema), []);
        assert.equal(api.codexOutputSchemaIncompatibility(request.outputSchema), undefined);
        assert.equal(JSON.stringify(request.outputSchema), JSON.stringify(transport(source).schema), name + ' 必须发送 sanitize(局部改名 schema) 的完整字节');
        return JSON.stringify(wireValue(source, request.outputSchema, value));
      };
      const result = await chatStream({ id: 'membership', model: 'codex-chat', protocol: 'codex' }, [], { jsonSchema: source });
      assert.deepEqual(JSON.parse(result.text), value); assert.deepEqual(source, before);
    }
    const mixed = closed({ value: { enum: ['keep', 1, 1.25, true, null] } });
    for (const value of ['keep', 1, 1.25, true, null]) {
      state.respond = request => { assert.deepEqual(Object.values(request.outputSchema.properties)[0].type, ['string', 'integer', 'number', 'boolean', 'null']); return JSON.stringify(wireValue(mixed, request.outputSchema, { value })); };
      const result = await chatStream({ id: 'membership', model: 'codex-chat', protocol: 'codex' }, [], { jsonSchema: mixed }); assert.deepEqual(JSON.parse(result.text), { value });
    }
    // 复合常量在补齐形状后必须实际发送，字节期望独立于被测清洗器。
    for (const [source, expected] of [
      [closed({ value: { const: { z: 1 } } }), closed({ value: { const: { z: 1 }, type: 'object', properties: { z: { type: 'integer' } }, required: ['z'], additionalProperties: false } })],
      [closed({ value: { enum: [[1, 2]] } }), closed({ value: { enum: [[1, 2]], type: 'array', items: { type: 'integer' } } })],
    ]) {
      const value = { value: source.properties.value.const ?? source.properties.value.enum[0] };
      state.respond = request => {
        assert.equal(JSON.stringify(request.outputSchema), JSON.stringify(expected));
        assert.equal(api.codexOutputSchemaIncompatibility(request.outputSchema), undefined);
        assert.equal(api.codexOutputSchemaTypeIncompatibility(request.outputSchema), undefined);
        return JSON.stringify(value);
      };
      const result = await chatStream({ id: 'membership', model: 'codex-chat', protocol: 'codex' }, [], { jsonSchema: source }); assert.deepEqual(JSON.parse(result.text), value);
    }
    // 真正缺少形状或无法推断类型的 Schema 仍走原兼容回退，不发送坏 Schema。
    for (const source of [closed({ value: { type: 'array' } }), closed({ value: { enum: [] } })]) {
      state.respond = request => { assert(!Object.hasOwn(request, 'outputSchema')); return '{"value":[]}'; };
      const result = await chatStream({ id: 'membership', model: 'codex-chat', protocol: 'codex' }, [], { jsonSchema: source }); assert.deepEqual(JSON.parse(result.text), { value: [] });
    }
    await chatStream({ id: 'local', name: '离线本地模型', model: 'local', protocol: 'ollama', baseUrl: 'http://127.0.0.1:2480' }, [], { jsonSchema: plan });
    assert.strictEqual(state.ollamaRequests[0].jsonSchema, plan, '其他协议不改 schema');
  });
} finally {
  globalThis.fetch = oldFetch;
  const summary = { passed: cases.filter(c => c.passed).length, failed: cases.filter(c => !c.passed).length, networkCalls, nativeModelRequests: 0, interceptedCodexRequests: state.requests.length, measurements, cases };
  await writeFile(path.join(evidence, 'schema-types-summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed, networkCalls }));
  delete globalThis.__codexSchemaTypesTest;
  if (summary.failed) process.exitCode = 1;
}
