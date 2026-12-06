// 长图指纹必须沿用既有算法；缓存命中和内存上限只通过实际计算与 Map 占用验证。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const file = resolve('src/core/agentRuntime/fingerprint.ts');
const compiled = await transform(await readFile(file, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2020' });
let multiplications = 0, peakEntries = 0, peakCharacters = 0;
class ObservedMap extends Map {
  set(key, value) {
    const result = super.set(key, value);
    // 缓存短暂插入后再淘汰也要计入峰值，因此允许一次入项的瞬时余量。
    peakEntries = Math.max(peakEntries, this.size);
    peakCharacters = Math.max(peakCharacters, [...this.keys()].reduce((n, k) => n + (typeof k === 'string' ? k.length : 0), 0));
    return result;
  }
}
const instrumentedMath = Object.create(Math);
instrumentedMath.imul = (...args) => { multiplications++; return Math.imul(...args); };
const module = { exports: {} };
vm.runInNewContext(compiled.code, { module, exports: module.exports, Map: ObservedMap, Math: instrumentedMath }, { filename: file });
const { agentFingerprint } = module.exports;
function original(value) {
  const normalize = v => Array.isArray(v) ? v.map(normalize) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, normalize(x)])) : v;
  const text = JSON.stringify(normalize(value)) ?? 'null'; let a = 2166136261, b = 5381;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ text.charCodeAt(i); }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}:${text.length}`;
}
const image = `data:image/png;base64,${'AQID+/09'.repeat(150000)}`;
const values = [undefined, null, true, false, 0, -0, NaN, Infinity, '换行\n引号"反斜线\\\u0000😀\ud800',
  [undefined, , null, { z: '最后', a: '最先' }], { '10': 10, '2': 2, z: undefined, a: NaN },
  new Date(0), new Uint8Array([0, 2, 255]), { results: [image], history: [{ results: [image] }], nested: { '😀': '\udfff' } },
  image, { z: image, a: [image, undefined, ''] }];
for (const value of values) assert.equal(agentFingerprint(value), original(value), '新旧指纹必须逐字节一致');
assert.equal(agentFingerprint({ z: image, a: 1 }), agentFingerprint({ a: 1, z: image }), '属性插入顺序不影响稳定语义');
const mutable = { nested: { text: 'before' }, result: image };
const before = agentFingerprint(mutable);
mutable.nested.text = 'after';
assert.equal(agentFingerprint(mutable), original(mutable));
assert.notEqual(agentFingerprint(mutable), before, '原地修改不得命中旧对象的缓存');

const repeated = { results: [image], picked: 0 };
agentFingerprint(repeated);
multiplications = 0;
assert.equal(agentFingerprint(structuredClone(repeated)), original(repeated));
assert.equal(multiplications, 0, '相同长文本再次核验不应逐字符重复 FNV');
const tailChanged = { results: [image.slice(0, -1) + 'X'], picked: 0 };
assert.notEqual(agentFingerprint(tailChanged), agentFingerprint(repeated), '同长度图片末尾改变也必须重新核验');
const eviction = `data:image/png;base64,${'B'.repeat(70000)}`;
agentFingerprint(eviction);
for (let i = 0; i < 40; i++) agentFingerprint(`${i}:${eviction}`);
multiplications = 0;
assert.equal(agentFingerprint(eviction), original(eviction));
assert.ok(multiplications > 0, '条数上限后最早的未使用项必须淘汰');
const recentlyUsed = `hot:${eviction}`;
agentFingerprint(recentlyUsed);
for (let i = 0; i < 30; i++) agentFingerprint(`recent-${i}:${eviction}`);
agentFingerprint(recentlyUsed);
agentFingerprint(`recent-30:${eviction}`); agentFingerprint(`recent-31:${eviction}`);
multiplications = 0; agentFingerprint(recentlyUsed);
assert.equal(multiplications, 0, '最近使用的长文本应保留，不能按首次写入时间淘汰');

const large = 'C'.repeat(2 * 1024 * 1024);
for (let i = 0; i < 20; i++) agentFingerprint({ image: large, revision: i });
multiplications = 0; agentFingerprint({ image: large, revision: 0 });
assert.ok(multiplications > 0, '未到条数上限时，累计字符预算仍须淘汰旧项');
assert.ok(peakEntries <= 33, `缓存条数有界，峰值 ${peakEntries}`);
assert.ok(peakCharacters <= 34 * 1024 * 1024 + 1024, `缓存字符总量有界，峰值 ${peakCharacters}`);
const tooLarge = 'D'.repeat(33 * 1024 * 1024);
assert.equal(agentFingerprint(tooLarge), original(tooLarge));
multiplications = 0;
agentFingerprint(tooLarge);
assert.ok(multiplications > 0, '超过总预算的单项不应留在缓存');
const small = { text: 'small' };
agentFingerprint(small); multiplications = 0; agentFingerprint(small);
assert.ok(multiplications > 0, '短文本不挤占长图缓存');
assert.throws(() => agentFingerprint(1n), /BigInt/, '既有不支持的值保持显式失败');
const cycle = {}; cycle.self = cycle;
assert.throws(() => agentFingerprint(cycle), /stack|recursion/i, '循环对象仍不能假装生成指纹');
console.log(JSON.stringify({ result: 'PASS', cases: values.length + 12, peakEntries, peakCharacters, maxCachedCharacters: 32 * 1024 * 1024 }));
