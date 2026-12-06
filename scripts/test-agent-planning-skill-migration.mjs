// 真实种子与目录合并回归；只读取本工作区固定基线，不调用模型或用户状态。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const root = process.cwd(), require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const legacy = execFileSync('git', ['show', '4752c0ab:skills/autonomous-task-planning/SKILL.md'], { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 }).replace(/\r\n/g, '\n');
const built = await build({ stdin: { resolveDir: root, contents: "export * from './src/core/skillCatalog';export * from './src/core/agentRuntime/skillSeeds';" }, bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent', plugins: [{ name: '真实内置Skill原文', setup(b) {
  b.onResolve({ filter: /\?raw$/ }, a => ({ path: resolve(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw-skill' }));
  b.onLoad({ filter: /.*/, namespace: 'raw-skill' }, async a => ({ contents: await readFile(a.path, 'utf8'), loader: 'text' }));
} }] });
const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const { agentRuntimeSkillSeeds, mergeSkillCatalog } = module.exports, seeds = agentRuntimeSkillSeeds(), id = 'builtin-agent-autonomous-task-planning', seed = seeds.find(s => s.id === id);
const raw = await readFile('skills/autonomous-task-planning/SKILL.md', 'utf8');
const old = { ...seed, version: '1.0.0', instructions: legacy, name: '我的规划方法', description: '用户的说明', enabled: false, starred: true, createdAt: 7, updatedAt: 9, variables: [{ key: 'audience', label: '受众', default: '朋友' }], bindings: ['user-binding'] };
const merge = (installed, deleted = [], builtins = seeds) => mergeSkillCatalog(builtins, installed, deleted);
const rows = []; const test = (name, fn) => { try { fn(); rows.push({ name, pass: true }); } catch (error) { rows.push({ name, pass: false, error: error.stack ?? String(error) }); } };
test('规划种子升级1.1.0且实际正文包含最短链路和提示词规则', () => {
  assert.equal(seed.version, '1.1.0'); assert.equal(seed.instructions, raw); assert.notEqual(raw.replace(/\r\n/g, '\n'), legacy);
  for (const text of ['creativePreset', 'ai-sticker9', '本地配字', '600', '1200', '不先建 brief']) assert(raw.includes(text), text);
});
test('固定基线旧原文升级，仅正文与版本变化，全部用户元数据和绑定保留', () => {
  const result = merge([old]).find(s => s.id === id);
  assert.deepEqual(result, { ...old, version: '1.1.0', instructions: seed.instructions });
});
test('只允许CRLF与LF差异，CRLF旧原文仍升级', () => {
  const item = { ...old, instructions: legacy.replace(/\n/g, '\r\n') };
  assert.deepEqual(merge([item]).find(s => s.id === id), { ...item, version: '1.1.0', instructions: seed.instructions });
});
for (const instructions of [legacy + '用户补充', legacy + '\n', ' ' + legacy, legacy.slice(0, -1), legacy.replace('先小样', '按需小样'), '自己编写的规划规则']) test('用户改过正文保持：' + JSON.stringify(instructions.slice(-14)), () => {
  const item = { ...old, instructions }; assert.deepEqual(merge([item]).find(s => s.id === id), item);
});
for (const version of ['0.9.0', '1.0.1', '1.1.0', '2.0.0']) test('其它保存版本不迁移：' + version, () => {
  const item = { ...old, version }; assert.deepEqual(merge([item]).find(s => s.id === id), item);
});
test('同id的导入Skill即使旧正文和版本相同也不迁移', () => {
  const item = { ...old, source: 'import' }; assert.deepEqual(merge([item]).find(s => s.id === id), item);
});
test('同名用户Skill不迁移，不按名称猜测内置身份', () => {
  const item = { ...old, id: 'my-own-planning', name: seed.name, source: 'user' }; assert.deepEqual(merge([item]).find(s => s.id === item.id), item);
});
test('缺少内置种子或种子未升级不擅自改写', () => {
  assert.deepEqual(merge([old], [], []), [old]); assert.deepEqual(merge([old], [], [{ ...seed, version: '1.0.0' }]), [old]);
});
test('非内置来源的种子不能触发内置升级', () => {
  assert.deepEqual(merge([old], [], [{ ...seed, source: 'import' }]), [old]);
});
test('删除标记阻断旧保存项与新种子，更新不复活', () => {
  const deleted = [id], before = [...deleted]; assert(!merge([old], deleted).some(s => s.id === id)); assert.deepEqual(deleted, before);
});
test('二次合并幂等且不修改输入种子、保存项或其它技能', () => {
  const installed = [structuredClone(old)], builtins = structuredClone(seeds), snapshot = JSON.stringify({ installed, builtins });
  const result = merge(installed, [], builtins); assert.deepEqual(merge(result, [], builtins), result); assert.equal(JSON.stringify({ installed, builtins }), snapshot);
  for (const other of seeds.filter(s => s.id !== id)) assert.deepEqual(result.find(s => s.id === other.id), other);
});
const result = { pass: rows.filter(r => r.pass).length, fail: rows.filter(r => !r.pass).length, baselineRevision: '4752c0ab', modelCalls: 0, stateWrites: 0, rows };
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-a2/evidence'); await mkdir(evidence, { recursive: true }); await writeFile(join(evidence, 'planning-skill-migration.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result)); if (result.fail) process.exitCode = 1;
