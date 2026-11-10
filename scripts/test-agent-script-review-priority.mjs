const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 锁定27b第4真实候选与默认职责误归因；仅纯请求/renderer/审核协议，无应用、模型或网络。
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atProjectRoot = existsSync(resolve(sourceRoot, 'package.json'));
const taskRoot = atProjectRoot ? resolve(sourceRoot, 'work/agent-runs/20261027-autonomy-native-acceptance') : resolve(sourceRoot, '..');
const projectRoot = atProjectRoot ? sourceRoot : resolve(taskRoot, '../../..');
const workRoot = atProjectRoot ? resolve(taskRoot, 'isolated-script-review-priority/work') : resolve(sourceRoot, 'work');
const require = createRequire(resolve(projectRoot, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch = () => { throw Error('本专项禁止应用、模型或网络请求'); };
async function load(path) {
  const built = await build({logLimit:0,loader:{'.md':'text'}, stdin: { contents: readFileSync(path, 'utf8'), sourcefile: path, resolveDir: resolve(projectRoot, 'src/core/agentRuntime'), loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error' });
  const module = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require); return module.exports;
}
const baseline = await load(resolve(workRoot, 'content.before.ts'));
const api = await load(resolve(sourceRoot, 'src/core/agentRuntime/content.ts'));
const fixturePath = resolve(workRoot, 'native-false-review.json'), fixtureText = readAgentFixtureSync(fixturePath, 'utf8');
const snapshot = JSON.parse(fixtureText), run = snapshot.runs.find(r => r.id === 'agent_0b0XV_tlVNafIw');
const original = structuredClone(run), task = run.tasks.find(t => t.id === 'script_generation'), saved = task.attempts[3];
const failed = saved.contentReviews.at(-1), oldVerdict = JSON.parse(failed.responseText);
assert.equal(task.attempts.length, 4); assert.equal(saved.id, 'c0343dd7-8850-4880-ad86-2bfef312a1bb');
assert.deepEqual([saved.textOutput.length, [...saved.textOutput.matchAll(/\p{Script=Han}/gu)].length, [...saved.textOutput.replace(/\s/g, '')].length], [121, 95, 116]);
assert(['【标题】', '【人物】', '【分镜一】', '【分镜二】'].every(label => saved.textOutput.includes(label)));
assert(saved.textOutput.endsWith('明天见')); assert(!saved.textOutput.includes('环境音：'));
assert.equal(oldVerdict.passed, false); assert.equal(oldVerdict.violations.length, 1);
assert(oldVerdict.violations[0].reason.includes('只写有起因、发展、结果的实际剧本正文'));
assert(task.textContract.instruction.includes('将标题与人物放在起因字段，分镜一放在发展字段，分镜二放在结果字段'));
function freeze(value) { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }
freeze(run);
let checks = 0;
function test(name, action) { action(); checks++; console.log('PASS ' + name); }

test('实际第4候选审核职责不得把软件默认三字段升为额外用户硬要求', () => {
  const request = api.agentTextReviewRequest(run.contentPolicy, task.textContract, saved.textOutput);
  assert(!request.system.includes('只写有起因、发展、结果的实际剧本正文'), '审核不能继续将生成默认职责作为本次用户硬结构');
  assert(request.system.includes('协议容器')); assert(request.system.includes('当前节点明确结构'));
  assert(request.system.includes('不能升为额外用户硬要求'));
});
if (process.argv.includes('--red-only')) process.exit(0);

test('审核只改变职责提示，原goal/当前合同/完整候选/双计数/证据枚举逐项不变', () => {
  const before = baseline.agentTextReviewRequest(run.contentPolicy, task.textContract, saved.textOutput);
  const after = api.agentTextReviewRequest(run.contentPolicy, task.textContract, saved.textOutput);
  assert.deepEqual(JSON.parse(after.user), JSON.parse(before.user));
  const input = JSON.parse(after.user);
  assert.equal(input.originalRequirements, run.contentPolicy.source); assert.equal(input.candidateText, saved.textOutput);
  assert.equal(input.currentContract.instruction, task.textContract.instruction);
  assert(input.candidateLengthEvidence.evidence.includes('95个汉字/116个可见字符'));
  assert(input.allowedEvidenceQuotes.some(quote => quote.includes('【标题】雨夜归途【人物】')));
  assert(after.system.includes('剧情推进')); assert(after.system.includes('字数'));
  assert(after.system.includes('末尾')); assert(after.system.includes('声源'));
});
test('实际生成system/user/jsonSchema及其余请求字段全部保持基线', () => {
  const before = baseline.agentTextRequest(run, task, { texts: [] }), after = api.agentTextRequest(run, task, { texts: [] });
  assert.equal(after.system, before.system); assert.equal(after.user, before.user); assert.deepEqual(after.jsonSchema, before.jsonSchema); assert.deepEqual(after, before);
  assert(after.system.includes('只写有起因、发展、结果的实际剧本正文'), '生成默认职责仍原样保留');
});
test('四次旧raw/request仍原样重建，旧false不覆盖、不硬编码PASS', () => {
  for (const attempt of task.attempts) {
    assert.equal(api.renderAgentTextCandidate(attempt.request, JSON.parse(attempt.modelResponseText)), attempt.textOutput);
    assert.deepEqual(api.agentTextGenerationSchema('script', attempt.request.requiredAssetIds, attempt.request.environmentSoundAllowed), baseline.agentTextGenerationSchema('script', attempt.request.requiredAssetIds, attempt.request.environmentSoundAllowed));
  }
  assert(api.parseAgentTextReview(oldVerdict, saved.textOutput, run.contentPolicy).some(check => !check.passed));
  assert.deepEqual(run, original);
});
for (const kind of ['scene', 'character', 'storyboard', 'style', 'prop', 'text']) test('其他种类审核请求保持基线：' + kind, () => {
  const contract = { kind, instruction: '本项明确合同，不代写其他工位。' };
  assert.deepEqual(api.agentTextReviewRequest(run.contentPolicy, contract, '实际候选正文'), baseline.agentTextReviewRequest(run.contentPolicy, contract, '实际候选正文'));
});
for (const [name, text, reason] of [
  ['真实缺分镜二标签', saved.textOutput.replace('【分镜二】', ''), '当前原始要求明确须有分镜二标签，候选缺失。'],
  ['真实末尾不符', saved.textOutput + '稍后再见', '当前合同明确结果末尾为明天见，但候选之后还有文字。'],
]) test('清楚的标签/末尾失败仍可被拒绝：' + name, () => {
  const request = api.agentTextReviewRequest(run.contentPolicy, task.textContract, text), input = JSON.parse(request.user);
  assert.equal(input.candidateText, text); assert.equal(input.currentContract.instruction, task.textContract.instruction);
  const quote = input.allowedEvidenceQuotes.at(-1);
  assert(api.parseAgentTextReview({ passed: false, violations: [{ rule: 'explicit-facts', quote, reason }] }, text, run.contentPolicy).some(check => !check.passed));
});
test('明确硬字数与声音白名单仍严格检查完整正文', () => {
  const policy = api.agentContentPolicy('编写剧本，正文总长80–150汉字。环境音仅脚步。');
  const text = saved.textOutput + '雨声轰鸣' + '字'.repeat(100);
  const checks = api.agentTextRuleChecks(policy, { kind: 'script', instruction: '当前明确剧本结构' }, text);
  assert(checks.some(check => check.rule === 'text-length' && !check.passed && check.severity !== 'warning'));
  assert(checks.some(check => check.rule === 'environment-sound-allowlist' && !check.passed));
  assert.equal(JSON.parse(api.agentTextReviewRequest(policy, task.textContract, text).user).candidateText, text);
});
test('字段修正审核继续保留整稿/当前字段范围及全部来源', () => {
  const field = { sourceAttemptId: saved.id, sourceSignature: saved.signature, artifactInstruction: task.textContract.instruction, fieldInstruction: '只修结果字段末尾', fields: { 'content.结果': '【分镜二】告别：明天见' } };
  const before = baseline.agentTextReviewRequest(run.contentPolicy, task.textContract, saved.textOutput, false, field);
  const after = api.agentTextReviewRequest(run.contentPolicy, task.textContract, saved.textOutput, false, field);
  assert.deepEqual(JSON.parse(after.user), JSON.parse(before.user)); assert.deepEqual(after.contractSnapshot, before.contractSnapshot);
  assert(after.system.includes('仍逐项检查合并后整稿是否满足全部原始事实'));
});
assert.deepEqual(run, original); assert.equal(readAgentFixtureSync(fixturePath, 'utf8'), fixtureText);
console.log(`PASS ${checks}项：实际第4候选审核来源优先级、完整正文与真实失败保留、生成system/user/Schema逐项不变、旧四次请求及renderer可重建（0模型/应用/网络）。提示效果仍待实际新模型审核，不代表交付通过。`);
