// P19-sections2：用户原话优先，补充要点不能把明确分区改成永久阻断。
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-sections2/source-priority');
await mkdir(out, { recursive: true });
let network = 0;
globalThis.fetch = () => { network++; throw Error('分区来源测试禁止网络和模型调用'); };
const { parseFrozenSemanticSections: parse } = await loadAgentTestModule('src/core/agentRuntime/semanticSectionRequirements.ts');
const { createAgentGoalState, validateAgentGoalRun, assertAgentGoalTransition } = await loadAgentTestModule('src/core/agentRuntime/goalPlan.ts');
const fixturePath = resolve('scripts/fixtures/p19-sections-source-priority.json');
const bytes = await readFile(fixturePath), fixture = JSON.parse(bytes), rows = [], replays = [];
// 从真实追加边界取测试分隔符；生产必须与对话编译共用同一常量。
const marker = fixture.runs[0].goalSupervisor.originalGoal.match(/\n\n[^\n]+：\n/u)[0];
const user = '全部完成后用真实排版工具把整个画布整理成三个分区：原图、放大、矢量。';
const names = ['原图', '放大', '矢量'];
const ambiguous = '按原图、放大、矢量的顺序整理为三个分区';
const req = (id, sourceText, source = 'original-goal') => ({ id, sourceText, source, kind: 'layout', title: sourceText, required: true });
function frozen(original, extra, texts, metadata = {}) {
  const originalGoal = original + (extra === undefined ? '' : marker + extra);
  return { goalSupervisor: { manifestFrozen: true, originalGoal, deliverables: (texts ?? [originalGoal, original, ...(extra === undefined ? [] : [extra])]).map((text, i) => req('layout-' + i, text)), ...metadata } };
}
function test(name, action) {
  try { action(); rows.push({ name, exitCode: 0 }); console.log('PASS ' + name); }
  catch (error) { rows.push({ name, exitCode: 1, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); }
}
function expectNames(run, expected = names) {
  const result = parse(run);
  assert.equal(result.requested, true);
  assert.deepEqual(result.unmet, []);
  assert.deepEqual(result.sections, expected.map((title, i) => ({ id: 'section-' + (i + 1), title })));
  return result;
}
function expectNote(result, text) {
  assert(result.notes?.some(note => note.includes(text)), '详细说明应保留补充原句：' + text);
}

for (const replay of fixture.runs) test(replay.label + ' 全部24条真实冻结要求：三区无 unmet，补充句可追溯', () => {
  assert.equal(replay.goalSupervisor.deliverables.length, 24);
  assert.equal(replay.previousArrange.satisfied, false);
  assert(replay.previousArrange.unmet.length);
  const before = JSON.stringify(replay), result = expectNames(replay);
  const supplemental = replay.label === 'run7' ? '将整个画布整理为“原图”“放大”“矢量”三个分区' : ambiguous;
  expectNote(result, supplemental);
  assert.equal(result.notes.length, new Set(result.notes).size, '跨 full-goal/delivery 的同句说明去重');
  assert.equal(JSON.stringify(replay), before, '解析不改写历史记录');
  replays.push({ label: replay.label, result });
});
test('跨边界的完整 sourceText 按句子位置区分，不能把整条当补充', () => {
  const result = expectNames(frozen(user, ambiguous, [user + marker + ambiguous]));
  expectNote(result, ambiguous);
  assert.equal(result.sourceText, user);
});
for (const extra of [ambiguous, '整理成三个分区：原图、放大', '分区：原图或参考、放大、矢量']) test('补充歧义只记说明 ' + extra, () => expectNote(expectNames(frozen(user, extra)), extra));
for (const extra of ['分区：原稿、放大、矢量', '分区：原图、矢量、放大', '分成三行：原图、放大、矢量']) test('补充名称/顺序/方向不能覆盖用户 ' + extra, () => {
  const original = extra.includes('三行') ? '分成三列：原图、放大、矢量' : user;
  const result = expectNames(frozen(original, extra));
  assert.equal(result.direction, extra.includes('三行') ? 'LR' : undefined);
  expectNote(result, extra);
});
test('用户未指定方向时补充不能擅自固定方向', () => {
  const result = expectNames(frozen(user, '分成三行：原图、放大、矢量'));
  assert.equal(result.direction, undefined);
  expectNote(result, '分成三行：原图、放大、矢量');
});
test('补充一致时正常解析并保留说明和引用', () => {
  const result = expectNames(frozen(user, '整理为“原图”“放大”“矢量”三个分区'));
  assert.deepEqual(result.deliverableIds, ['layout-0', 'layout-1', 'layout-2']);
  expectNote(result, '整理为“原图”“放大”“矢量”三个分区');
});
test('原话和补充重复同一句时可证明的用户来源优先', () => {
  const result = expectNames(frozen(user, user, [user]));
  assert.equal(result.sourceText, user);
});
for (const original of [ambiguous, '分区：原图或参考、放大、矢量', user + '分区：原图、矢量、放大', user + '整理成三个分区：原图、放大']) test('用户歧义/冲突仍阻断 ' + original, () => {
  const result = parse(frozen(original, '分区：原图、放大、矢量'));
  assert.equal(result.requested, true);
  assert(result.unmet.length > 0);
});
test('用户无分区时，明确补充分区仍严格生效', () => {
  const result = expectNames(frozen('仅执行本地放大和矢量。', '分成三行：原图、放大、矢量'));
  assert.equal(result.direction, 'TB');
});
test('用户无分区时，补充歧义仍阻断', () => {
  const result = parse(frozen('仅执行本地放大和矢量。', ambiguous));
  assert.equal(result.requested, true);
  assert(result.unmet.some(s => s.includes('分区措辞无法唯一解析')));
});
test('用户无分区时，补充内部冲突仍阻断', () => {
  const result = parse(frozen('仅执行本地放大。', '分区：原图、放大、矢量。分区：原图、矢量、放大'));
  assert(result.unmet.some(s => s.includes('互相冲突')));
});
test('用户原话行内引用同名标记不会把后面的用户冲突降为说明', () => {
  const original = user + '文中提到“' + marker.trim() + '”，仍须分区：原图、矢量、放大';
  assert(parse(frozen(original)).unmet.some(s => s.includes('互相冲突')));
});
test('新对话保存的原话边界保护用户自己写的完整标记', () => {
  const original = user + marker + ambiguous;
  const result = parse(frozen(original, '分区：原图、放大、矢量', undefined, { originalUserGoal: original }));
  assert(result.unmet.some(s => s.includes(ambiguous)));
});
test('新对话没有系统补充时，完整同名标记也全是用户原话', () => {
  const original = user + marker + ambiguous;
  assert(parse(frozen(original, undefined, undefined, { originalUserGoal: original })).unmet.length);
});
test('历史多重完整标记来源无法证明时保守严格，不吞用户歧义', () => {
  const original = user + marker + ambiguous;
  assert(parse(frozen(original, '分区：原图、放大、矢量')).unmet.length);
});
test('用户前缀元数据与冻结原文不符时不能降级补充错误', () => {
  assert(parse(frozen(user, ambiguous, undefined, { originalUserGoal: '另一个原目标' })).unmet.length);
});
for (const source of ['model', 'original-goal']) test('明确用户要求不能掩盖伪造来源 ' + source, () => {
  const run = frozen(user, ambiguous);
  run.goalSupervisor.deliverables.push(req('forged', '分区：其他、假成果', source));
  assert(parse(run).unmet.some(s => s.includes('不是冻结的原目标原文')));
});
test('补充句来自非 original-goal 的条目仍被拒绝', () => {
  const run = frozen(user, ambiguous);
  run.goalSupervisor.deliverables.at(-1).source = 'model';
  assert(parse(run).unmet.some(s => s.includes('不是冻结的原目标原文')));
});
test('未冻结和普通排版不声明分区', () => {
  const run = frozen(user, ambiguous); run.goalSupervisor.manifestFrozen = false;
  assert.equal(parse(run).requested, false);
  assert.equal(parse(frozen('整理画布并保持清晰分区排版')).requested, false);
});
test('空 sourceText 不声明分区，也不影响已有要求', () => {
  const run = frozen(user, ambiguous); run.goalSupervisor.deliverables.unshift(req('empty', ''));
  expectNames(run);
});
test('新状态保存完整用户前缀，序列化后仍能辨认用户自带的标记', () => {
  const original = user + marker + ambiguous;
  const g = createAgentGoalState(original + marker + '分区：原图、放大、矢量', 'fixture::chat', 'models-fixture', 1, original);
  assert.equal(g.originalUserGoal, original);
  const run = JSON.parse(JSON.stringify({ goalSupervisor: { ...g, manifestFrozen: true } }));
  assert(parse(run).unmet.some(s => s.includes(ambiguous)));
  assert.throws(() => createAgentGoalState(user, 'fixture::chat', 'models-fixture', 1, '伪造原话'), /追加来源不符/u);
});
test('用户前缀不可在后续状态中添加、删除或改写', () => {
  const before = createAgentGoalState(user + marker + ambiguous, 'fixture::chat', 'models-fixture', 1, user);
  for (const value of [undefined, '另一个前缀', before.originalGoal]) {
    const after = structuredClone(before);
    if (value === undefined) delete after.originalUserGoal; else after.originalUserGoal = value;
    assert.throws(() => assertAgentGoalTransition(before, after), /不可删除改写/u);
  }
  const historical = structuredClone(before); delete historical.originalUserGoal;
  assert.throws(() => assertAgentGoalTransition(historical, before), /不可删除改写/u);
});
test('historical 读取没有原话前缀的旧清单，不解析布局或改写历史', () => {
  for (const replay of fixture.runs) {
    const g = { ...createAgentGoalState(replay.goalSupervisor.originalGoal, 'fixture::chat', 'models-fixture', 1), ...structuredClone(replay.goalSupervisor) };
    const run = { id: 'historical-source-fixture', mode: 'autonomous', goal: g.originalGoal, questions: [], tasks: [], limits: { maxCalls: 12 }, goalSupervisor: g };
    const before = JSON.stringify(run);
    validateAgentGoalRun(run, 'historical');
    assert.equal(JSON.stringify(run), before);
    assert.equal('originalUserGoal' in run.goalSupervisor, false);
    assert.equal('notes' in run.goalSupervisor, false);
  }
});
assert.equal(network, 0);
const report = { passed: rows.filter(r => r.exitCode === 0).length, failed: rows.filter(r => r.exitCode !== 0).length, network, fixtureSha256: createHash('sha256').update(bytes).digest('hex'), replays, rows };
await writeFile(join(out, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, failed: report.failed, network, out }));
if (report.failed) process.exitCode = 1;
