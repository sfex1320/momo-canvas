import { readdirSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import ts from 'typescript';

const minDefaultMs = 60_000;
const unknown = Symbol('无法静态确定的值');
const shortCircuit = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);
const root = fileURLToPath(new URL('../', import.meta.url));
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { exclude: { type: 'string', multiple: true } },
});
const excluded = new Set(values.exclude?.map(file => resolve(file)));
const files = positionals.length ? positionals.map(file => resolve(file)) : ['scripts', 'scripts/qa'].flatMap(dir =>
  readdirSync(resolve(root, dir), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.mjs'))
    .map(entry => resolve(root, dir, entry.name)),
);

function memberOf(node) {
  if (ts.isPropertyAccessExpression(node)) return { receiver: node.expression, name: node.name.text };
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    return { receiver: node.expression, name: node.argumentExpression.text };
  }
  return {};
}

function slotFor(name, state) {
  return state.scopes.findLast(scope => scope.has(name)) ?? state.scopes[0];
}

function valueOf(node, state) {
  if (!node) return undefined;
  if (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node)) return valueOf(node.expression, state);
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(node)) return undefined;
  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return undefined;
    const slot = slotFor(node.text, state);
    if (!slot.has(node.text)) slot.set(node.text, {});
    return slot.get(node.text);
  }
  if (ts.isObjectLiteralExpression(node)) {
    const properties = new Map();
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = valueOf(property.expression, state)?.properties;
        if (spread) for (const [key, value] of spread) properties.set(key, value);
        else properties.clear();
      } else if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
        const key = ts.isComputedPropertyName(property.name) ? property.name.expression : property.name;
        if (ts.isComputedPropertyName(property.name) && !ts.isStringLiteralLike(key)) {
          properties.clear();
          continue;
        }
        if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) {
          properties.set(key.text, valueOf(property.initializer ?? property.name, state));
        }
      }
    }
    return { properties };
  }
  if (ts.isCallExpression(node)) {
    const { receiver, name } = memberOf(node.expression);
    if (['launch', 'connect', 'connectOverCDP'].includes(name)) return { browser: true };
    if (name === 'newPage') {
      const owner = valueOf(receiver, state);
      return { context: owner?.browser ? {} : owner };
    }
    if (name === 'context') return valueOf(receiver, state)?.context ?? unknown;
  }
  const { receiver, name } = memberOf(node);
  return valueOf(receiver, state)?.properties?.get(name) ?? unknown;
}

function declare(name, value, scope) {
  if (ts.isIdentifier(name)) scope.set(name.text, value === unknown ? {} : value);
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) declare(element.name, unknown, scope);
    }
  }
}

function fork(state) {
  return { scopes: state.scopes.map(scope => new Map(scope)), defaults: new Map(state.defaults) };
}

function lowerDefault(left, right) {
  if (Object.is(left, right)) return left;
  // 分支的同一级默认值都已知时采用较短的一项，否则无法确认实际优先级。
  return typeof left === 'number' && typeof right === 'number' ? Math.min(left, right) : NaN;
}

function mergeBranches(state, first, second) {
  for (const [index, scope] of state.scopes.entries()) {
    for (const key of scope.keys()) {
      const value = first.scopes[index].get(key);
      scope.set(key, value === second.scopes[index].get(key) ? value : {});
    }
  }
  for (const receiver of new Set([...first.defaults.keys(), ...second.defaults.keys()])) {
    const a = first.defaults.get(receiver);
    const b = second.defaults.get(receiver);
    state.defaults.set(receiver, { navigation: lowerDefault(a?.navigation, b?.navigation), general: lowerDefault(a?.general, b?.general) });
  }
}

function findShortNavigations(path, source) {
  if (!/\bgoto\b/.test(source)) return [];
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const lines = [];
  function visitBranches(state, firstNode, secondNode) {
    const first = fork(state);
    const second = fork(state);
    visit(firstNode, first);
    visit(secondNode, second);
    mergeBranches(state, first, second);
  }

  function visit(node, state) {
    if (!node) return;
    if (ts.isFunctionLike(node)) {
      // 回调可继承外层已经设置的默认值，回调内部的设置不影响外层或其他回调。
      const local = fork(state);
      const parameters = new Map();
      local.scopes.push(parameters);
      for (const parameter of node.parameters) declare(parameter.name, unknown, parameters);
      visit(node.body, local);
      return;
    }
    if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) {
      visit(node.expression ?? node.condition, state);
      visitBranches(state, node.thenStatement ?? node.whenTrue, node.elseStatement ?? node.whenFalse);
      return;
    }
    if (ts.isTryStatement(node)) {
      visitBranches(state, node.tryBlock, node.catchClause);
      visit(node.finallyBlock, state);
      return;
    }
    if (ts.isBinaryExpression(node) && shortCircuit.has(node.operatorToken.kind)) {
      visit(node.left, state);
      visitBranches(state, node.right);
      return;
    }
    if (ts.isBlock(node)) state = { ...state, scopes: [...state.scopes, new Map()] };
    if (ts.isIterationStatement(node, false) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      const local = fork(state);
      local.scopes.push(new Map());
      ts.forEachChild(node, child => visit(child, local));
      mergeBranches(state, local, state);
      return;
    }
    ts.forEachChild(node, child => visit(child, state));
    if (ts.isVariableDeclaration(node)) {
      declare(node.name, node.initializer ? valueOf(node.initializer, state) : unknown, state.scopes.at(-1));
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
      declare(node.left, valueOf(node.right, state), slotFor(node.left.text, state));
    }
    if (!ts.isCallExpression(node)) return;

    const { receiver, name } = memberOf(node.expression);
    if (name !== 'goto' && name !== 'setDefaultTimeout' && name !== 'setDefaultNavigationTimeout') return;
    const target = valueOf(receiver, state);
    if (name !== 'goto') {
      if (target === unknown) return;
      const kind = name === 'setDefaultNavigationTimeout' ? 'navigation' : 'general';
      const value = valueOf(node.arguments[0], state);
      state.defaults.set(target, { ...state.defaults.get(target), [kind]: typeof value === 'number' ? value : NaN });
      return;
    }

    if (valueOf(node.arguments[1], state)?.properties?.get('timeout') !== undefined) return;
    const page = state.defaults.get(target);
    const context = state.defaults.get(target?.context);
    const timeout = page?.navigation ?? page?.general ?? context?.navigation ?? context?.general;
    if (!(timeout >= minDefaultMs)) lines.push(tree.getLineAndCharacterOfPosition(node.expression.getStart(tree)).line + 1);
  }

  visit(tree, { scopes: [new Map()], defaults: new Map() });
  return lines;
}

const findings = [];
for (const file of [...new Set(files)].sort()) {
  if (excluded.has(file)) continue;
  const path = relative(root, file).replaceAll('\\', '/');
  for (const line of findShortNavigations(path, readFileSync(file, 'utf8'))) findings.push(`${path}:${line}`);
}

if (findings.length) {
  console.error(`以下 goto 缺少显式 timeout，且调用前没有可确认的至少 ${minDefaultMs} 毫秒导航默认时限。`);
  console.error(findings.join('\n'));
  console.error('请为 goto 设置 timeout: 120000，并保留已有的 waitUntil。');
  process.exitCode = 1;
} else {
  console.log('浏览器 goto 导航时限检查通过。');
}
