// 解析实际 runner 更新和对象展开，遗漏新输出字段或出现无法分析的写法都必须失败。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const moduleCache = new Map();
async function loadModule(path) {
  path = resolve(path);
  if (!moduleCache.has(path)) moduleCache.set(path, ts.createSourceFile(path, await readFile(path, 'utf8'), ts.ScriptTarget.Latest, true));
  return moduleCache.get(path);
}
const runner = await loadModule('src/core/runner.ts');
const names = ['runEnhanceLocal', 'runVectorize'];
// 当前这两个 runner 的 upd 都只写运行状态/结果；没有需要豁免的用户输入字段。
// 如果以后确实需要由 runner 修改输入，须在这里按函数列出字段及理由，不可泛化豁免。
const inputFields = { runEnhanceLocal: new Set(), runVectorize: new Set() };

function getFunction(source, name) {
  const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  assert(fn?.body, `找不到函数体：${name}`);
  return fn;
}
async function importFunction(source, localName) {
  for (const stmt of source.statements) {
    const bindings = ts.isImportDeclaration(stmt) && stmt.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const match = bindings.elements.find(e => e.name.text === localName);
    if (!match) continue;
    const specifier = stmt.moduleSpecifier.text;
    assert(specifier.startsWith('.'), `无法分析外部对象展开：${localName}`);
    const imported = await loadModule(resolve(dirname(source.fileName), `${specifier}.ts`));
    return [imported, getFunction(imported, match.propertyName?.text ?? localName)];
  }
  return [source, getFunction(source, localName)];
}
async function objectKeys(source, expression, seen = new Set()) {
  while (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression)) expression = expression.expression;
  if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression)) {
    const [file, fn] = await importFunction(source, expression.expression.text);
    const key = `${file.fileName}:${fn.name.text}`;
    assert(!seen.has(key), `对象展开递归：${key}`);
    const next = new Set(seen).add(key), returns = [];
    const visit = n => { if (ts.isReturnStatement(n)) returns.push(n.expression); else ts.forEachChild(n, visit); };
    visit(fn.body);
    assert(returns.length && returns.every(Boolean), `无法分析对象展开返回值：${key}`);
    return (await Promise.all(returns.map(value => objectKeys(file, value, next)))).flat();
  }
  if (ts.isConditionalExpression(expression)) return [...await objectKeys(source, expression.whenTrue, seen), ...await objectKeys(source, expression.whenFalse, seen)];
  assert(ts.isObjectLiteralExpression(expression), `upd 的输出对象或展开无法静态分析：${expression.getText(source)}`);
  const keys = [];
  for (const property of expression.properties) {
    if (ts.isSpreadAssignment(property)) keys.push(...await objectKeys(source, property.expression, seen));
    else {
      assert(property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)), `无法静态分析输出字段：${property.getText(source)}`);
      keys.push(property.name.text);
    }
  }
  return keys;
}

const built = await build({ stdin: { contents: "export { DERIVED_OUTPUT_FIELDS } from './src/core/derivedOutputFields';", resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require);
const fields = new Set(mod.exports.DERIVED_OUTPUT_FIELDS);
assert.equal(fields.size, mod.exports.DERIVED_OUTPUT_FIELDS.length, '运行输出清单不能有重复项');
async function writtenFields(source, name) {
  const updates = [], fn = getFunction(source, name);
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'upd' && ts.isIdentifier(node.arguments[0]) && node.arguments[0].text === 'id') updates.push(node.arguments[1]);
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  assert(updates.length > 0 && updates.every(Boolean), `未找到有效 upd(id, {...})：${name}`);
  return { count: updates.length, written: new Set((await Promise.all(updates.map(update => objectKeys(source, update)))).flat()) };
}
for (const name of names) {
  const { count, written } = await writtenFields(runner, name);
  const missing = [...written].filter(key => !fields.has(key) && !inputFields[name].has(key));
  assert.deepEqual(missing, [], `${name} 有运行输出未登记到共享清单`);
  if (name === 'runVectorize') assert(written.has('productionReady'), '必须分析 smartVectorReport 的对象展开');
  console.log(`通过：${name} 的 ${count} 次写入共 ${written.size} 个字段均已登记`);
}
// 只在内存构造未来新增字段，确认守卫会发现未登记写入，不改实际 runner。
const insertion = getFunction(runner, 'runEnhanceLocal').body.getStart(runner) + 1;
const simulated = ts.createSourceFile(runner.fileName, runner.text.slice(0, insertion) + ' upd(id, { futureOutput: 1 });' + runner.text.slice(insertion), ts.ScriptTarget.Latest, true);
const future = await writtenFields(simulated, 'runEnhanceLocal');
assert.deepEqual([...future.written].filter(key => !fields.has(key) && !inputFields.runEnhanceLocal.has(key)), ['futureOutput']);
console.log('通过：模拟新增未登记输出会被守卫检出');
