// P19：相邻引号列表与 run7 冻结清单回放；只调用生产解析器，不请求模型或用户文件。
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-sections/quoted-list');
await mkdir(out, { recursive: true });
let network = 0;
globalThis.fetch = () => { network++; throw Error('分区解析测试禁止网络和模型调用'); };
const { parseFrozenSemanticSections: parse } = await loadAgentTestModule('src/core/agentRuntime/semanticSectionRequirements.ts');
const fixturePath = resolve('scripts/fixtures/p19-sections-replay.json');
const bytes = await readFile(fixturePath), fixture = JSON.parse(bytes), rows = [];
function test(name, action) {
  try { action(); rows.push({ name, exitCode: 0 }); }
  catch (error) { rows.push({ name, exitCode: 1, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
const frozen = texts => ({ goalSupervisor: { manifestFrozen: true, originalGoal: texts.join('。'), deliverables: texts.map((text, i) => ({ id: 'layout-' + i, kind: 'layout', title: text, sourceText: text, source: 'original-goal', required: true })) } });
function expectNames(text, names) {
  const result = parse(frozen([text]));
  assert.equal(result.requested, true);
  assert.deepEqual(result.unmet, []);
  assert.deepEqual(result.sections, names.map((title, i) => ({ id: 'section-' + (i + 1), title })));
  return result;
}
const pairs = [['“', '”'], ['「', '」'], ['『', '』'], ['《', '》'], ['"', '"'], ["'", "'"]];
const names = ['原图', '放大', '矢量'];
for (const [open, close] of pairs) for (const separator of ['', ' ', '　\t', '、']) {
  const list = names.map(name => open + name + close).join(separator);
  for (const text of [`将整个画布整理为${list}三个分区`, `整理成三个分区：${list}`, `分区：${list}`, `按${list}分组`]) {
    test('成对名称 ' + text, () => expectNames(text, names));
  }
}
for (const [open, close] of pairs) {
  test('保护名称内分隔符 ' + open, () => expectNames(`整理为${open}摄影、绘画/插画和设计${close}${open}成片${close}两个分区`, ['摄影、绘画/插画和设计', '成片']));
  test('保留整段引号外壳 ' + open, () => expectNames(`整理为${open}原图、放大、矢量${close}三个分区`, names));
}
for (const text of ['分为“原图”「放大」《矢量》三组', '分区：“原图”和“放大”/“矢量”', '整理成“原图”“放大”“矢量”三栏', '分成三列：“原图”“放大”“矢量”']) {
  test('混合引号/分隔/方向 ' + text, () => {
    const result = expectNames(text, names);
    if (/栏|列/u.test(text)) assert.equal(result.direction, 'LR');
  });
}
test('24 个相邻引号名称保持数量上限', () => {
  const titles = Array.from({ length: 24 }, (_, i) => '区' + (i + 1));
  expectNames('整理为' + titles.map(s => '“' + s + '”').join('') + '24个分区', titles);
});
const invalid = [
  ['整理为“原图”“放大”三个分区', /数量与名称数量不一致/u],
  ['整理为“原图”“放大”“矢量”两个分区', /数量与名称数量不一致/u],
  ['整理为“原图”“放大”0个分区', /数量与名称数量不一致/u],
  ['整理为“原图”“原图”两个分区', /规范化后重复/u],
  ['分区：“Ａ”“a”', /规范化后重复/u],
  ['分区：“原 图”“原图”', /规范化后重复/u],
  ['整理为“原图”“保留放大”“矢量”三个分区', /须明确列出/u],
  ['整理为“原图”“然后放大”“矢量”三个分区', /须明确列出/u],
  ['整理为“原图”“放大或矢量”两个分区', /须明确列出/u],
  ['分区：“原图”“保持放大”', /须明确列出/u],
  ['分区：“原图”“并且放大”', /须明确列出/u],
  ['分区：“原图”“放大：结果”', /须明确列出/u],
  ['整理为“原图”“”两个分区', /须明确列出/u],
  ['整理为“原图”“放大三个分区', /引号未闭合/u],
  ['分区：“原图”、、“放大”', /须明确列出/u],
  ['分成两行：左“原图”、右“放大”', /方向冲突/u],
  ['分成两列：上“原图”、下“放大”', /方向冲突/u],
  ['分区：左“原图”、上“放大”', /方位词混用/u],
  ['分区：左“原图”、左“放大”', /方位词混用/u],
  ['分区：左“原图”、右“放大”、矢量', /方位词混用/u],
  ['整理为' + Array.from({ length: 25 }, (_, i) => '“区' + i + '”').join('') + '25个分区', /须明确列出/u],
];
for (const [text, reason] of invalid) test('仍拒绝歧义 ' + text, () => {
  const result = parse(frozen([text]));
  assert.equal(result.requested, true);
  assert.equal(result.sections.length, 0);
  assert.equal(result.unmet.length, 1);
  assert.match(result.unmet[0], reason);
});
for (const texts of [
  ['分区：“原图”“放大”“矢量”', '分区：“原图”“矢量”“放大”'],
  ['整理为“原图”“放大”两栏', '分成两行：“原图”“放大”'],
]) test('冻结清单真实顺序/方向冲突仍拒绝 ' + texts.join('；'), () => assert(parse(frozen(texts)).unmet.some(s => /互相冲突/u.test(s))));
test('正确候选不能掩盖冻结清单中的错误候选', () => {
  const result = parse(frozen(['分区：原图、放大、矢量', '整理为“原图”“放大”三个分区']));
  assert.equal(result.unmet.length, 1);
  assert.match(result.unmet[0], /数量与名称数量不一致/u);
});
test('相邻引号列表仍须来自冻结原目标', () => {
  const run = frozen(['分区：“原图”“放大”“矢量”']);
  run.goalSupervisor.deliverables[0].source = 'model';
  assert.match(parse(run).unmet[0], /不是冻结的原目标原文/u);
  run.goalSupervisor.deliverables[0].source = 'original-goal';
  run.goalSupervisor.originalGoal = '只保留原图';
  assert.match(parse(run).unmet[0], /不是冻结的原目标原文/u);
});
let replay;
test('run7 全部冻结清单：两种措辞签名一致、三区无 unmet', () => {
  const g = fixture.goalSupervisor;
  for (const d of g.deliverables) { assert.equal(d.source, 'original-goal'); assert(g.originalGoal.includes(d.sourceText), d.id); }
  assert.equal(fixture.previousArrange.satisfied, false);
  assert.match(fixture.previousArrange.unmet[0], /分区要求有歧义/u);
  const ids = ['derived-4', 'layout-4', 'derived-19', 'layout-19'];
  const candidates = ids.map(id => {
    const d = g.deliverables.find(d => d.id === id); assert(d, id);
    const parsed = parse({ goalSupervisor: { ...g, deliverables: [d] } });
    assert.deepEqual(parsed.unmet, [], id);
    assert.deepEqual(parsed.sections.map(s => s.title), names, id);
    return { id, signature: JSON.stringify(parsed.sections) };
  });
  assert.equal(new Set(candidates.map(c => c.signature)).size, 1);
  const result = parse(fixture);
  assert.deepEqual(result.unmet, []);
  assert.deepEqual(result.sections.map(s => s.title), names);
  assert.deepEqual(result.deliverableIds, ['full-goal', 'derived-4', 'layout-4', 'derived-19', 'layout-19', 'delivery']);
  replay = { candidates, result };
});
assert.equal(network, 0);
const report = { passed: rows.filter(r => r.exitCode === 0).length, failed: rows.filter(r => r.exitCode !== 0).length, network, fixtureSha256: createHash('sha256').update(bytes).digest('hex'), replay, rows };
await writeFile(join(out, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, failed: report.failed, network, out }));
if (report.failed) process.exitCode = 1;
