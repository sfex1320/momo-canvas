import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parsePattern, serializePattern, movePatternBlock, removePatternBlock, appendPatternBlock } from '../src/core/namePattern.ts';

// 仅加载保存服务实际使用的纯函数，避免引入浏览器与 Tauri 依赖。
const ts = createRequire(import.meta.url)('typescript');
const source = ts.createSourceFile('utils.ts', readFileSync(new URL('../src/core/utils.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const functions = source.statements.filter(s => ts.isFunctionDeclaration(s) && ['sanitizeFilename', 'buildFilename'].includes(s.name?.text)).map(s => s.getText(source)).join('\n');
const { buildFilename } = await import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(functions, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText).toString('base64')}`);
const NativeDate = Date;
globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [2026, 6, 18, 15, 30, 42])); } };
try {
  const patterns = ['', '{date}_{time}_{model}', '我的作品_{date}', '{model}-final', '{date}{time}', '{date}定稿_{model}', '{xxx}', '前缀{xxx}_{date}--.{model} 尾部', '{date}_{date}', ' _- . ', '{date}\n{seed}', '{{date}}', '{prompt}.{size}-{ratio}_{n}_{seed}'];
  const meta = { model: 'gpt-image-2', prompt: '赛博朋克城市夜景', size: '2560x1440', ratio: '16x9', n: 3, seed: 12345 };
  for (const pattern of patterns) {
    const result = serializePattern(parsePattern(pattern));
    assert.equal(result, pattern, `旧模板无损往返：${pattern}`);
    assert.equal(buildFilename(result, meta), buildFilename(pattern, meta), '保存服务输出保持一致');
  }
  assert.equal(parsePattern('{xxx}').blocks[0].kind, 'text', '未知变量保留为自定义文字');
  assert.deepEqual(parsePattern('{date}{time}').separators, ['']);
  assert.deepEqual(parsePattern('').blocks, []);
  assert.equal(parsePattern('我的作品_{date}').blocks[0].value, '我的作品');
  assert.deepEqual(parsePattern('我的作品_{date}').separators, ['_']);
  assert.equal(parsePattern('{model}-final').blocks[1].value, 'final');
  assert.deepEqual(parsePattern('{model}-final').separators, ['-']);
  assert.deepEqual(parsePattern('{date}_{xxx}-{model}').separators, ['_', '-']);
  const base = parsePattern('{date}-{time}.{model}');
  assert.equal(serializePattern(movePatternBlock(base, 0, 2)), '{time}-{model}.{date}');
  assert.equal(serializePattern(movePatternBlock(base, 2, 0)), '{model}-{date}.{time}');
  assert.equal(serializePattern(removePatternBlock(base, 1)), '{date}-{model}');
  assert.equal(serializePattern(removePatternBlock(base, 0)), '{time}.{model}');
  assert.equal(serializePattern(removePatternBlock(base, 2)), '{date}-{time}');
  assert.equal(serializePattern(removePatternBlock(parsePattern('{date}'), 0)), '');
  assert.equal(serializePattern(appendPatternBlock(parsePattern(''), { kind: 'variable', value: '{date}' })), '{date}');
  assert.equal(serializePattern(appendPatternBlock(base, { kind: 'variable', value: '{n}' })), '{date}-{time}.{model}_{n}');
  assert.equal(serializePattern(base), '{date}-{time}.{model}', '编辑操作不改写原输入');
  console.log(`通过：${patterns.length} 种模板往返与实际 buildFilename 兼容，及区块移动、删除、追加。`);
} finally { globalThis.Date = NativeDate; }
