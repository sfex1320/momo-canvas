// Codex 判别键传输的离线回归：真实 schema/校验，模拟后端按字母排序；不调用模型。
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
const state = globalThis.__codexKeyOrderTest = { requests: [], respond: undefined, ollama: [], networkCalls: 0 };
const oldFetch = globalThis.fetch, cases = [], orders = [];
globalThis.fetch = () => { state.networkCalls++; throw Error('禁止真实网络'); };
const mocks = {
  codexBridge: `export const codexText=async(request,_signal,onEvent)=>{const s=globalThis.__codexKeyOrderTest;s.requests.push(request);const text=s.respond(request);onEvent({delta:text});return {text};};`,
  http: `export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
  // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
  imageUpload: "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
  utils: `export const shrinkForVision=async s=>s;`,
  localLlm: `export const ensureRunningFromCard=()=>{throw Error('禁止启动服务')};export const isLocalGgufCard=()=>false;`,
  ollama: `export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=async(_card,_msgs,opts)=>{globalThis.__codexKeyOrderTest.ollama.push(opts);return {text:'原响应',reasoning:''};};`,
  modelMeta: `export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};
async function bundle(contents, offline = false) {
  const result = await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false,
    loader: { '.md': 'text' }, logLevel: 'silent', define: { 'import.meta.env.DEV': 'false' },
    plugins: offline ? [{ name: '禁网模型端口', setup(b) {
      b.onResolve({ filter: /.*/ }, a => { const name = a.path.replaceAll('\\', '/').split('/').at(-1).replace(/\.tsx?$/, ''); if (Object.hasOwn(mocks, name)) return { path: name, namespace: 'offline' }; });
      b.onLoad({ filter: /.*/, namespace: 'offline' }, a => ({ contents: mocks[a.path], loader: 'ts' }));
    } }] : [],
  });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
}
async function declarations(file, names) {
  const source = ts.createSourceFile(file, await readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
  return names.map(name => { const node = source.statements.find(n => ts.isFunctionDeclaration(n) ? n.name?.text === name : ts.isVariableStatement(n) && n.declarationList.declarations.some(d => d.name.getText(source) === name)); assert(node, '缺真实声明 ' + name); return node.getText(source); }).join('\n');
}
const closed = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const freeze = v => { if (v && typeof v === 'object') { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
async function check(name, test) {
  try { await test(); cases.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { cases.push({ name, passed: false, error: String(error), stack: error.stack }); console.error('FAIL ' + name + ': ' + error.stack); }
}
// 独立按声明位置配对原/传输 schema，不调用待测映射器构造响应。
function emit(original, wire, value) {
  if (Array.isArray(original.anyOf)) {
    const index = original.anyOf.findIndex(branch => fits(branch, value)); assert(index >= 0, '样例须匹配真实联合分支');
    return emit(original.anyOf[index], wire.anyOf[index], value);
  }
  if (wire.type === 'string' && object(value) && (original.type === 'object' || original.properties)) return JSON.stringify(value);
  if (object(value) && original.properties) {
    const names = Object.keys(original.properties), wireNames = Object.keys(wire.properties);
    assert.equal(names.length, wireNames.length);
    return Object.fromEntries(wireNames.map((key, index) => {
      const name = names[index], child = (original.required ?? []).includes(name) ? wire.properties[key] : wire.properties[key].anyOf[0];
      return [key, Object.hasOwn(value, name) ? emit(original.properties[name], child, value[name]) : null];
    }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }
  if (Array.isArray(value) && original.items) return value.map(v => emit(original.items, wire.items, v));
  return structuredClone(value);
}
function fits(s, value) {
  if (Object.hasOwn(s, 'const')) { try { assert.deepEqual(value, s.const); } catch { return false; } }
  if (s.enum && !s.enum.some(v => { try { assert.deepEqual(value, v); return true; } catch { return false; } })) return false;
  if (s.anyOf && !s.anyOf.some(b => fits(b, value))) return false;
  if (s.type && !(Array.isArray(s.type) ? s.type : [s.type]).some(t => t === 'null' ? value === null : t === 'object' ? object(value) : t === 'array' ? Array.isArray(value) : t === 'integer' ? Number.isInteger(value) : typeof value === t)) return false;
  if (s.properties) {
    if (!object(value) || (s.required ?? []).some(k => !Object.hasOwn(value, k))) return false;
    if (s.additionalProperties === false && Object.keys(value).some(k => !Object.hasOwn(s.properties, k))) return false;
    if (!Object.entries(s.properties).every(([k, child]) => !Object.hasOwn(value, k) || fits(child, value[k]))) return false;
  }
  return !Array.isArray(value) || !s.items || value.every(v => fits(s.items, v));
}
function wireValue(original, wire, value) {
  return !original.properties && wire.properties ? { [Object.keys(wire.properties)[0]]: emit(original, Object.values(wire.properties)[0], value) } : emit(original, wire, value);
}

try {
  const host = await declarations('src/core/agentRuntime/goalSupervisorHost.ts', ['futureGoalKindAllowed', 'agentGoalFutureTaskSchema']);
  const local = await declarations('src/core/agentRuntime/localExecutionScope.ts', ['localKinds', 'agentLocalExecutionKindAllowed', 'projectAgentLocalExecutionTaskSchema']);
  const goal = await declarations('src/core/agentRuntime/goalPlan.ts', ['clauses', 'negative', 'agentGoalProhibitedKinds', 'assertAgentGoalTaskScope']);
  const api = await bundle(`export * from './src/core/services/codexOutputSchema';
    import {agentPlanJsonSchema} from './src/core/agentRuntime/plan'; export {agentPlanJsonSchema,validateAgentPlan} from './src/core/agentRuntime/plan';
    import {agentDerivedOutputKind,getAgentDerivedCapability,isAgentPaidImageTask} from './src/core/agentRuntime/derivedCapabilities/index';
    import {isAgentDerivedKind} from './src/core/agentRuntime/derivedTask';
    export {agentGoalDecisionJsonSchema} from './src/core/agentRuntime/goalDecisionSchema';
    ${local}\n${goal}\n${host}`);
  const schema = api.agentPlanJsonSchema(['skill'], ['source']);
  const run = { id: 'keyorder-run', boardId: 'board', revision: 1, goal: '处理图片并整理文字', questions: [], tasks: [],
    goalSupervisor: { enabled: true, manifestFrozen: true, originalGoal: '处理图片并整理文字', deliverables: [{ id: 'full-goal', required: true }], toolReceipts: [] } };
  const future = api.agentGoalFutureTaskSchema(run, ['skill'], ['source']);
  const decision = api.agentGoalDecisionJsonSchema(run, future, [{ id: 'canvas.arrange' }]);
  function transport(s) {
    const strict = api.codexOutputSchemaIncompatibility(s) ? api.codexStrictSchemaAdapter(s) : undefined;
    assert(!api.codexOutputSchemaIncompatibility(s) || strict, '真实 schema 必须严格适配');
    const ordered = api.codexKeyOrderSchemaAdapter(strict ? strict.schema : s);
    return { schema: api.sanitizeCodexOutputSchema(ordered.schema), restore: v => strict ? strict.restore(ordered.restore(v)) : ordered.restore(v) };
  }
  await check('真实任务及决定只改判别键，按字母排序仍先于 data/goal 生成', () => {
    for (const [name, s] of [['plan', schema], ['future', future], ['decision', decision]]) {
      const strict = api.codexStrictSchemaAdapter(s); assert(strict);
      const adapted = typeof api.codexKeyOrderSchemaAdapter === 'function' ? api.codexKeyOrderSchemaAdapter(strict.schema) : { schema: strict.schema };
      let count = 0;
      function visit(original, wire) {
        if (original.properties) {
          const names = Object.keys(original.properties), keys = Object.keys(wire.properties), sorted = [...keys].sort();
          assert.equal(keys.length, names.length);
          names.forEach((key, index) => { if (!Object.hasOwn(original.properties[key], 'const')) assert.equal(keys[index], key, name + ' 普通属性不能改名'); });
          if (original.properties.kind?.const !== undefined && names.includes('data') || original.properties.action?.const !== undefined) {
            const tag = names.includes('action') ? 'action' : 'kind', at = sorted.indexOf(keys[names.indexOf(tag)]);
            assert.equal(keys[names.indexOf(tag)], tag === 'kind' ? 'Kind' : 'Action');
            assert.equal(at, 0, tag + ' 必须先生成');
            if (names.includes('data')) assert(at < sorted.indexOf(keys[names.indexOf('data')]), 'kind 必须先于 data');
            if (names.includes('goal')) assert(at < sorted.indexOf(keys[names.indexOf('goal')]), 'kind 必须先于 goal');
            orders.push({ schema: name, discriminator: tag, value: original.properties[tag].const, sortedOriginalKeys: sorted.map(k => names[keys.indexOf(k)]) }); count++;
          }
          names.forEach((k, i) => visit(original.properties[k], wire.properties[keys[i]]));
        }
        for (const key of ['$defs', 'definitions']) if (original[key]) Object.keys(original[key]).forEach(k => visit(original[key][k], wire[key][k]));
        if (original.items) visit(original.items, wire.items);
        original.anyOf?.forEach((child, i) => visit(child, wire.anyOf[i]));
      }
      visit(strict.schema, adapted.schema); assert(count > 0);
    }
  });
  await check('原严格适配器保留现有名字及 restore 语义', () => {
    const s = closed({ zeta: { type: 'integer' }, mango: { type: 'integer' }, alpha: { type: 'integer' } });
    const a = api.codexStrictSchemaAdapter(s); assert.deepEqual(a.schema, s); assert.deepEqual(a.restore({ zeta: 1, mango: 2, alpha: 3 }), { zeta: 1, mango: 2, alpha: 3 });
  });
  await check('联合只改共享 const 判别键，传输 JSON 字节与人工合同一致', () => {
    const s = { anyOf: [closed({ data: { type: 'string' }, kind: { const: 'first' }, goal: { type: 'string' } }), closed({ goal: { type: 'string' }, kind: { const: 'second' }, data: { type: 'string' } })] };
    const expected = { anyOf: [closed({ data: { type: 'string' }, Kind: { const: 'first' }, goal: { type: 'string' } }), closed({ goal: { type: 'string' }, Kind: { const: 'second' }, data: { type: 'string' } })] };
    const a = api.codexKeyOrderSchemaAdapter(freeze(s));
    assert.equal(JSON.stringify(a.schema), JSON.stringify(expected));
    for (const value of [{ data: '', kind: 'first', goal: '任务' }, { goal: '任务', kind: 'second', data: '内容' }]) {
      const raw = emit(s, a.schema, value); assert.equal(Object.keys(raw)[0], 'Kind'); assert.deepEqual(a.restore(freeze(raw)), value);
    }
  });
  await check('普通对象、非判别 const、缺失/可选/enum 判别键及同值联合保持原名', () => {
    const variants = [
      closed({ zeta: { type: 'number' }, kind: { const: 'ordinary' }, action: { const: 'ordinary' } }),
      { anyOf: [closed({ kind: { const: 'a' } }), closed({ kind: { const: 'a' } })] },
      { anyOf: [closed({ kind: { const: 'a' } }), closed({ data: { type: 'number' } })] },
      { anyOf: [closed({ kind: { const: 'a' } }), closed({ kind: { enum: ['b'] } })] },
      { anyOf: [{ ...closed({ kind: { const: 'a' } }), required: [] }, closed({ kind: { const: 'b' } })] },
      { anyOf: [closed({ kind: { const: 'a' } }), { type: 'null' }] },
    ];
    for (const s of variants) assert.equal(JSON.stringify(api.codexKeyOrderSchemaAdapter(freeze(s)).schema), JSON.stringify(s));
    const repeated = { anyOf: ['a', 'a', 'b'].map(kind => closed({ kind: { const: kind }, data: { type: 'string' } })) };
    assert.deepEqual(api.codexKeyOrderSchemaAdapter(repeated).schema.anyOf.map(branch => Object.keys(branch.properties)), [['Kind', 'data'], ['Kind', 'data'], ['Kind', 'data']]);
  });
  await check('mode/type 等共享必填 const 字段通用改名，同值常量仍保留原名', () => {
    for (const [tag, alias] of [['mode', 'Mode'], ['type', 'Type'], ['variant', 'Variant']]) {
      const s = { anyOf: ['a', 'b'].map(value => closed({ data: { type: 'number' }, [tag]: { const: value }, format: { const: 'json' } })) };
      const expected = { anyOf: ['a', 'b'].map(value => closed({ data: { type: 'number' }, [alias]: { const: value }, format: { const: 'json' } })) }, a = api.codexKeyOrderSchemaAdapter(freeze(s));
      assert.equal(JSON.stringify(a.schema), JSON.stringify(expected));
      for (const value of [{ data: 0, [tag]: 'a', format: 'json' }, { data: 1, [tag]: 'b', format: 'json' }]) {
        const raw = emit(s, a.schema, value); assert.equal(Object.keys(raw)[0], alias); assert.deepEqual(a.restore(freeze(raw)), value);
      }
    }
  });
  await check('完全不相关的嵌套 Kind 不改变当前联合默认别名', () => {
    const s = closed({ variants: { anyOf: ['a', 'b'].map(kind => closed({ kind: { const: kind }, data: { type: 'number' } })) }, unrelated: closed({ Kind: { type: 'number' } }) });
    const expected = closed({ variants: { anyOf: ['a', 'b'].map(kind => closed({ Kind: { const: kind }, data: { type: 'number' } })) }, unrelated: closed({ Kind: { type: 'number' } }) }), a = api.codexKeyOrderSchemaAdapter(freeze(s));
    assert.equal(JSON.stringify(a.schema), JSON.stringify(expected));
    const value = { variants: { kind: 'b', data: 0 }, unrelated: { Kind: 1 } };
    assert.deepEqual(a.restore(emit(s, a.schema, value)), value);
  });
  await check('同位置跨分支的嵌套对象/数组固定字面量保护局部判别别名', () => {
    const literal = { Kind: 1 }, dynamic = { anyOf: ['a', 'b'].map(kind => closed({ kind: { const: kind }, data: { type: 'number' } })) };
    for (const array of [false, true]) {
      const fixed = { ...closed({ Kind: { type: 'number' } }), const: literal };
      const s = { anyOf: [closed({ action: { const: 'fixed' }, payload: array ? { type: 'array', items: closed({ Kind: { type: 'number' } }), const: [literal] } : fixed }), closed({ action: { const: 'dynamic' }, payload: array ? { type: 'array', items: dynamic } : dynamic })] };
      const a = api.codexKeyOrderSchemaAdapter(freeze(s)), payload = a.schema.anyOf[1].properties.payload, variants = array ? payload.items : payload;
      assert.deepEqual(variants.anyOf.map(branch => Object.keys(branch.properties)), [['AKind', 'data'], ['AKind', 'data']]);
      assert.deepEqual(a.schema.anyOf.map(branch => Object.keys(branch.properties)), [['Action', 'payload'], ['Action', 'payload']]);
      for (const value of [{ action: 'fixed', payload: array ? [literal] : literal }, { action: 'dynamic', payload: array ? [{ kind: 'b', data: 0 }] : { kind: 'b', data: 0 } }]) assert.deepEqual(a.restore(freeze(emit(s, a.schema, value))), value);
    }
  });
  await check('Kind/Action 名称冲突跨分支一致避让，替代判别键仍排序最先', () => {
    for (const [tag, existing, alias] of [['kind', ['Kind', 'AKind'], 'AAKind'], ['action', ['Action', 'AAction'], 'AAAction']]) {
      const s = { anyOf: [closed({ [tag]: { const: 'first' }, [existing[0]]: { type: 'number' }, data: { type: 'string' } }), closed({ goal: { type: 'string' }, [existing[1]]: { type: 'number' }, [tag]: { const: 'second' } })] };
      const a = api.codexKeyOrderSchemaAdapter(freeze(s)), expected = { anyOf: [closed({ [alias]: { const: 'first' }, [existing[0]]: { type: 'number' }, data: { type: 'string' } }), closed({ goal: { type: 'string' }, [existing[1]]: { type: 'number' }, [alias]: { const: 'second' } })] };
      assert.equal(JSON.stringify(a.schema), JSON.stringify(expected));
      a.schema.anyOf.forEach(branch => assert.equal(Object.keys(branch.properties).sort()[0], alias));
      for (const value of [{ [tag]: 'first', [existing[0]]: 0, data: '' }, { goal: '', [existing[1]]: 0, [tag]: 'second' }]) assert.deepEqual(a.restore(emit(s, a.schema, value)), value);
    }
  });
  const tasks = [
    { id: 'local4k', goal: '免费本地放大到4K', kind: 'enhanceLocal', dependsOn: [], inputs: ['source'], agent: 'production', skills: [], data: { target: '4k', engine: 'local', contentMode: 'illustration', preset: 'balanced' } },
    { id: 'crop', goal: '原图裁剪', kind: 'imageEdit', dependsOn: [], inputs: ['source'], agent: 'production', skills: [], data: { operation: 'crop', aspect: '1:1' } },
    { id: 'brief', goal: '保留原文', kind: 'prompt', dependsOn: [], inputs: [], agent: 'planner', skills: [], data: { text: '免费本地放大到4K' } },
    { id: 'comfy', goal: '自由参数', kind: 'comfy', dependsOn: [], inputs: [], agent: 'production', skills: ['skill'], data: { templateId: 'template', params: { zeta: 0, alpha: false, text: '保留键名' } } },
  ];
  for (const task of tasks) await check(task.kind + ' 规划/append 往返且通过原规划校验', () => {
    const plan = { summary: '按要求处理', assumptions: [], questions: [], tasks: [task] };
    for (const [s, value] of [[schema, plan], [decision, { action: 'append', summary: '追加处理', tasks: [task] }]]) {
      const snapshot = structuredClone(s), a = transport(freeze(s)), wire = wireValue(s, a.schema, value), before = structuredClone(wire);
      const restored = a.restore(freeze(wire)); assert.deepEqual(restored, value); assert.deepEqual(wire, before); assert.deepEqual(s, snapshot);
      assert(fits(s, restored)); assert.doesNotThrow(() => api.validateAgentPlan(s === schema ? restored : { ...plan, tasks: restored.tasks }, ['source']));
    }
  });
  for (const [name, value] of [
    ['tool 自由 args', { action: 'tool', summary: '整理', tool: 'canvas.arrange', args: { zeta: 0, alpha: false, nested: { __momo_0_action: '原样' } } }],
    ['wait 嵌套对象数组', { action: 'wait', summary: '确认需求', question: { id: 'question', text: '选择尺寸', options: ['4K', '8K'], requirementChange: false } }],
    ['complete 可选数组', { action: 'complete', summary: '检查覆盖', coverage: [{ deliverableId: 'full-goal', taskIds: [], evidence: '仅测试形状' }] }],
  ]) await check(name + ' 往返', () => { const a = transport(decision); assert.deepEqual(a.restore(wireValue(decision, a.schema, value)), value); });
  await check('$defs/definitions/items/嵌套 anyOf 仅改判别键，数据常量不当 schema 遍历', () => {
    const literal = { properties: { z: { type: 'object' } }, required: ['z'], uniqueItems: true };
    const pair = { anyOf: ['a', 'b'].map(kind => closed({ zeta: { type: 'number' }, kind: { const: kind }, alpha: { type: 'number' } })) };
    const s = { ...closed({ rows: { type: 'array', items: { anyOf: [pair, { type: 'null' }] } }, literal: { const: literal }, choice: { enum: [literal] }, fallback: { type: 'string', default: literal } }), $defs: { Pair: pair }, definitions: { Legacy: pair } };
    const a = transport(s), names = Object.keys(a.schema.properties), value = { rows: [{ zeta: 0, kind: 'b', alpha: 2 }, null], literal, choice: literal, fallback: '' };
    for (const union of [a.schema.$defs.Pair, a.schema.definitions.Legacy, a.schema.properties.rows.items.anyOf[0]]) for (const branch of union.anyOf) {
      assert.deepEqual(Object.keys(branch.properties), ['zeta', 'Kind', 'alpha']); assert.equal(Object.keys(branch.properties).sort()[0], 'Kind');
    }
    assert.deepEqual(a.schema.properties[names[1]].const, literal); assert.deepEqual(a.schema.properties[names[2]].enum, [literal]); assert.deepEqual(a.schema.properties[names[3]].default, literal);
    assert.deepEqual(a.restore(wireValue(s, a.schema, value)), value);
    assert.equal(api.codexStrictSchemaAdapter({ ...s, $ref: '#/$defs/Pair' }), undefined);
  });
  await check('不同联合分支的字段位置不同也可解名，不按值猜种类', () => {
    const s = { anyOf: [closed({ zeta: { type: 'number' }, kind: { const: 'first' } }), closed({ kind: { const: 'second' }, alpha: closed({ z: { type: 'number' }, a: { type: 'number' } }) })] };
    const a = transport(s);
    for (const value of [{ zeta: 0, kind: 'first' }, { kind: 'second', alpha: { z: 1, a: 2 } }]) assert.deepEqual(a.restore(wireValue(s, a.schema, value)), value);
    const keys = a.schema.anyOf.map(branch => Object.keys(branch.properties).find(key => branch.properties[key].const !== undefined));
    assert.deepEqual(keys, ['Kind', 'Kind'], '同位置判别键不能随声明位置改变');
    const bad = { Kind: 'first', kind: 'second' }, restored = a.restore(bad);
    assert.deepEqual(restored, bad, '两种传输键还原同名时不能静默覆盖'); assert.equal(fits(s, restored), false);
  });
  await check('含对象/数组 const 或 enum 的固定字面量与其内部约束一致', () => {
    const fixed = { zeta: 1, alpha: 2 }, pair = { ...closed({ zeta: { type: 'number' }, alpha: { type: 'number' } }), const: fixed };
    for (const s of [pair, { ...pair, const: undefined, enum: [fixed] }, { type: 'array', items: pair, const: [fixed] }]) {
      if (s.const === undefined) delete s.const;
      const a = transport(s), value = s.type === 'array' ? [fixed] : fixed;
      // 固定复合字面量不改内部键，避免 const/enum 与 properties 的名字不一致。
      const wire = s.type === 'array' && a.schema.properties ? { [Object.keys(a.schema.properties)[0]]: value } : value;
      assert(fits(a.schema, wire), '传输约束仍能接受原字面量'); assert.deepEqual(a.restore(wire), value);
    }
  });
  await check('联合的固定字面量键不能被其它分支的判别映射误认', () => {
    const value = { Kind: 1 };
    for (const literal of [{ const: value }, { enum: [value] }]) {
      const s = { anyOf: [literal, { anyOf: ['a', 'b'].map(kind => closed({ kind: { const: kind }, data: { type: 'number' } })) }] }, a = api.codexKeyOrderSchemaAdapter(s);
      assert.deepEqual(a.restore(value), value, '合法字面量必须逐字段保留');
      assert.deepEqual(a.schema.anyOf[1].anyOf.map(branch => Object.keys(branch.properties)), [['AKind', 'data'], ['AKind', 'data']]);
      assert.deepEqual(a.restore({ AKind: 'b', data: 0 }), { kind: 'b', data: 0 });
    }
  });
  await check('40 个普通属性、已有旧前缀、空键及特殊名字逐字节保留', () => {
    const properties = Object.fromEntries(['__momo_0_zeta', '__proto__', 'constructor', '', ...Array.from({ length: 40 }, (_, i) => 'field' + (40 - i))].map(k => [k, { type: 'number' }]));
    const s = closed(properties), a = transport(s), value = Object.fromEntries(Object.keys(properties).map((k, i) => [k, i]));
    assert.equal(JSON.stringify(a.schema), JSON.stringify(s));
    assert.deepEqual(a.restore(wireValue(s, a.schema, value)), value); assert.equal(Object.getPrototypeOf(a.restore(wireValue(s, a.schema, value))), Object.prototype);
    assert.deepEqual(transport(s).schema, a.schema, '同 schema 映射必须确定');
  });
  await check('未知键、跨作用域键及还原重名冲突均保留给原校验拒绝', () => {
    const s = { anyOf: ['a', 'b'].map(kind => closed({ kind: { const: kind }, zeta: { type: 'number' }, nested: closed({ inner: { type: 'number' } }) })) }, a = transport(s);
    const wire = wireValue(s, a.schema, { kind: 'a', zeta: 1, nested: { inner: 2 } });
    for (const extra of [{ unknown: { z: null } }, { inner: 3 }, { kind: 'b' }]) {
      const restored = a.restore({ ...wire, ...extra }); for (const key of Object.keys(extra)) assert(Object.hasOwn(restored, key), '不能丢弃未知键 ' + key);
      assert.equal(fits(s, restored), false, '未知键/重名不能被洗成合法对象');
    }
    const wrongScope = { ...wire, nested: { ...wire.nested, Kind: 'b' } }, restoredScope = a.restore(wrongScope);
    assert.deepEqual(restoredScope.nested, { inner: 2, Kind: 'b' }); assert.equal(fits(s, restoredScope), false, '其它位置的判别别名仍是未知键');
    const plan = { summary: '拒绝未知权限', assumptions: [], questions: [], tasks: [tasks[0]] }, p = transport(schema), bad = wireValue(schema, p.schema, plan);
    bad.unknownPermission = true; assert.throws(() => api.validateAgentPlan(p.restore(bad), ['source']));
    const collision = wireValue(schema, p.schema, plan); collision.tasks[0].kind = 'prompt';
    const rejected = p.restore(collision); assert.equal(rejected.tasks[0].Kind, tasks[0].kind); assert.equal(rejected.tasks[0].kind, 'prompt'); assert.throws(() => api.validateAgentPlan(rejected, ['source']));
  });
  await check('映射快照独立，响应顺序/false/0/空串/null不丢失', () => {
    const s = { anyOf: ['a', 'b'].map(kind => closed({ kind: { const: kind }, zeta: { type: 'number' }, mango: { type: 'boolean' }, alpha: { type: 'string' }, nil: { type: 'null' } })) }, a = transport(s);
    const value = { kind: 'b', zeta: 0, mango: false, alpha: '', nil: null }, wire = wireValue(s, a.schema, value);
    const first = a.restore(wire); assert.deepEqual(first, value);
    s.anyOf = []; a.schema.anyOf = []; assert.deepEqual(a.restore(wire), value); assert.deepEqual(a.restore(wire), value);
  });
  const { chatStream } = await bundle("export {chatStream} from './src/core/services/llm';", true);
  const card = { id: 'codex-membership', model: 'codex-chat', protocol: 'codex' };
  await check('chatStream 普通兼容 schema 原名及传输字节不变，并还原最终回调', async () => {
    const s = freeze(closed({ zeta: { type: 'number' }, mango: { type: 'number' }, alpha: { type: 'number' } })), value = { zeta: 1, mango: 2, alpha: 3 }, updates = [];
    state.respond = request => { assert.equal(JSON.stringify(request.outputSchema), JSON.stringify(s)); return JSON.stringify(emit(s, request.outputSchema, value)); };
    const result = await chatStream(card, [], { jsonSchema: s, onText: (...args) => updates.push(args) });
    assert.deepEqual(JSON.parse(result.text), value); assert.deepEqual(updates.at(-1), [result.text, '']);
    assert.equal(JSON.stringify(state.requests.at(-1).outputSchema), JSON.stringify(s)); assert.notStrictEqual(state.requests.at(-1).outputSchema, s);
  });
  await check('chatStream 真实规划及决定先解名、再恢复可选null与JSON字符串', async () => {
    for (const [s, value] of [[schema, { summary: '免费处理', assumptions: [], questions: [], tasks }], [decision, { action: 'append', summary: '追加', tasks }], [decision, { action: 'tool', summary: '工具', tool: 'canvas.arrange', args: { z: 0, a: false } }]]) {
      state.respond = request => JSON.stringify(wireValue(s, request.outputSchema, value));
      const result = await chatStream(card, [], { jsonSchema: s }); assert.deepEqual(JSON.parse(result.text), value);
      assert.equal(JSON.stringify(state.requests.at(-1).outputSchema).includes('"uniqueItems":'), false);
    }
  });
  await check('无schema/不可适配/非JSON仍走原返回，Ollama schema不变', async () => {
    state.respond = () => '原响应';
    for (const s of [undefined, { $ref: '#/missing' }]) { assert.equal((await chatStream(card, [], { jsonSchema: s })).text, '原响应'); assert.equal(Object.hasOwn(state.requests.at(-1), 'outputSchema'), false); }
    assert.equal((await chatStream(card, [], { jsonSchema: schema })).text, '原响应');
    await chatStream({ ...card, protocol: 'ollama', baseUrl: 'http://offline.invalid' }, [], { jsonSchema: schema }); assert.strictEqual(state.ollama.at(-1).jsonSchema, schema);
    assert.equal(state.networkCalls, 0);
  });
} finally {
  globalThis.fetch = oldFetch;
  const summary = { baseline: 'd19bd589', passed: cases.filter(c => c.passed).length, failed: cases.filter(c => !c.passed).length, networkCalls: state.networkCalls, realModelRequests: 0, orders, cases };
  await writeFile(path.join(evidence, 'summary.json'), JSON.stringify(summary, null, 2));
  delete globalThis.__codexKeyOrderTest;
  console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed, networkCalls: summary.networkCalls }));
  if (summary.failed) process.exitCode = 1;
}
