import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { inspect } from 'node:util';
import { designValidationCases, designRequestValidationCases, validDesignBoundaryCases, validDesignInput } from './fixtures/agent-design-validation-cases.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-actvalid/design-validation');
await mkdir(out, { recursive: true });
const legacySource = execFileSync('git', ['show', '6c14c653:src/core/agentRuntime/designRequest.ts'], { cwd: root, encoding: 'utf8' });
async function load(source) {
  const bundle = await build({ stdin: { contents: source, loader: 'ts', resolveDir: resolve('src/core/agentRuntime') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
  const module = { exports: {} }; new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, require); return module.exports;
}
const old = await load(legacySource);
const { readFile } = await import('node:fs/promises');
const current = await load(await readFile('src/core/agentRuntime/designRequest.ts', 'utf8'));
const checks = [];
async function check(name, run) {
  try { await run(); checks.push({ name, exitCode: 0 }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, exitCode: 1, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
for (const [kind, rows] of [['input', designValidationCases], ['request', designRequestValidationCases]]) {
  const normalize = kind === 'input' ? 'normalizeAgentDesignInput' : 'normalizeAgentConversationDesignRequest';
  const validate = kind === 'input' ? 'validateAgentDesignInput' : 'validateAgentConversationDesignRequest';
  for (const row of rows) await check(row.name, () => {
    const value = row.make(), before = inspect(value, { depth: null, showHidden: true });
    assert.equal(old[normalize](value), null, '单条反例在旧版也必须拒绝');
    assert.deepEqual(current[normalize](value), old[normalize](value), '校验接受范围不得变化');
    assert.equal(typeof current[validate], 'function', '必须提供只读第一条失败原因');
    assert.deepEqual(current[validate](value), { issue: row.issue });
    assert.equal(inspect(value, { depth: null, showHidden: true }), before, '读取原因不得修改输入');
  });
}
for (const row of validDesignBoundaryCases) await check(row.name, () => {
  const value = row.make(), expected = old.normalizeAgentDesignInput(value);
  assert.notEqual(expected, null, '合法边界在旧版必须接受');
  assert.deepEqual(current.normalizeAgentDesignInput(value), expected);
  assert.deepEqual(current.validateAgentDesignInput(value), { value: expected });
  const request = { contextHandle: 'design_context', input: value };
  assert.deepEqual(current.normalizeAgentConversationDesignRequest(request), old.normalizeAgentConversationDesignRequest(request));
  assert.deepEqual(current.validateAgentConversationDesignRequest(request), { value: old.normalizeAgentConversationDesignRequest(request) });
});
await check('合法归一化仍深复制，不改原文案', () => {
  const value = validDesignInput(), result = current.validateAgentDesignInput(value);
  assert.notEqual(result.value, value); result.value.requiredCopy[0].text = '修改副本';
  assert.equal(value.requiredCopy[0].text, 'Momo 品牌 E2E 测试样稿');
});
await check('多处错误只返回第一条，次序保持原规则', () => {
  const value = validDesignInput(); value.requiredCopy[0].text = ''; value.sourceAssetIds[0].role = 'video'; value.fixture = true;
  assert.deepEqual(current.validateAgentDesignInput(value), { issue: 'design.input.requiredCopy[0].text 不能为空或全为空白' });
});
await check('尺寸类型及整数反例不同时违反比例', () => {
  for (const name of ['比例尺寸类型 width', '比例尺寸类型 height', '比例尺寸整数 width', '比例尺寸整数 height']) {
    const value = designValidationCases.find(row => row.name === name).make();
    for (const [i, ratio] of [[3, 1], [16, 9], [2, 3], [2, 5]].entries()) {
      assert.equal(value.variants[i].width * ratio[1], value.variants[i].height * ratio[0], name);
    }
  }
});
const result = { baseline: '6c14c653', checks, passed: checks.filter(c => !c.exitCode).length, failed: checks.filter(c => c.exitCode).length, invalidCases: designValidationCases.length + designRequestValidationCases.length, boundaryCases: validDesignBoundaryCases.length, paidModelCalls: 0 };
await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ passed: result.passed, failed: result.failed, out }));
if (result.failed) process.exitCode = 1;
