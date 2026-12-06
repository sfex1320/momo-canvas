import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), ts = require('typescript'), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/capabilityCoverage';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const { AGENT_FIELDS, AGENT_RUNNABLE_EXCLUSIONS, AGENT_EDIT_ACTION_COVERAGE } = mod.exports;
const runner = readFileSync('src/core/runner.ts', 'utf8'), ast = ts.createSourceFile('runner.ts', runner, ts.ScriptTarget.Latest, true);
let registry, kinds;
function visit(n) { if (ts.isVariableDeclaration(n)) { if (n.name.getText(ast) === 'RUNNERS') registry = n.initializer; if (n.name.getText(ast) === 'RUNNABLE_KINDS') kinds = n.initializer; } ts.forEachChild(n, visit); } visit(ast);
assert(ts.isObjectLiteralExpression(registry), 'RUNNERS 需可枚举的真实注册表');
assert.match(kinds.getText(ast), /^Object\.keys\(RUNNERS\)/, '守卫必须跟随生产 RUNNABLE_KINDS');
const runnableKinds = registry.properties.map(p => p.name.getText(ast).replaceAll(/["']/g, ''));
assert.equal(new Set(runnableKinds).size, runnableKinds.length);
for (const kind of runnableKinds) { assert(Boolean(AGENT_FIELDS[kind]) !== Boolean(AGENT_RUNNABLE_EXCLUSIONS[kind]), `${kind} 必须且只能规划开放或有明确排除原因`); if (AGENT_RUNNABLE_EXCLUSIONS[kind]) assert(AGENT_RUNNABLE_EXCLUSIONS[kind].trim().length > 8); }
for (const kind of Object.keys(AGENT_RUNNABLE_EXCLUSIONS)) assert(runnableKinds.includes(kind), `删除旧排除登记：${kind}`);
const menu = ts.createSourceFile('NodeEditMenu.tsx', readFileSync('src/modules/canvas/NodeEditMenu.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), actions = new Set(['视频配音']);
function menus(n) { if (ts.isJsxSelfClosingElement(n) && n.tagName.getText(menu) === 'EditTool') { const label = n.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(menu) === 'label'); if (label && ts.isStringLiteral(label.initializer)) actions.add(label.initializer.text); } ts.forEachChild(n, menus); } menus(menu);
for (const action of actions) { const entry = AGENT_EDIT_ACTION_COVERAGE[action]; assert(entry, `编辑菜单新动作未登记：${action}`); assert(Boolean(entry.planKind) !== Boolean(entry.reason), action); if (entry.planKind) assert(AGENT_FIELDS[entry.planKind]); else assert(entry.reason.trim().length > 8); }
for (const [action, entry] of Object.entries(AGENT_EDIT_ACTION_COVERAGE)) {
  if (entry.retired) {
    assert(!actions.has(action), `已下架动作不得重新出现在菜单：${action}`);
    assert(!entry.planKind && !entry.operation && entry.reason?.startsWith('已下架'), `下架动作必须保留明确原因且无可执行映射：${action}`);
  } else assert(actions.has(action), `清理已删除菜单动作：${action}`);
}
console.log(`PASS capability coverage: ${runnableKinds.length} runnable kinds, ${actions.size} edit actions; new registrations fail closed`);
