// 规划时限和中断展示的纯规则；不访问网络、桌面或用户数据。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/p19-plantime/evidence', 'policy');
await mkdir(out, { recursive: true });
const tests = [];
try {
  const policy = await loadAgentTestModule('src/core/agentRuntime/planningPolicy.ts');
  const status = await loadAgentTestModule('src/core/agentRuntime/agentUserStatus.ts');
  for (const protocol of ['codex', 'openai', 'anthropic', 'gemini']) {
    assert.equal(policy.agentPlanningTimeoutMs(protocol, 3600000), 360000);
    assert.equal(policy.agentPlanningTimeoutMs(protocol, 200000), 200000);
  }
  for (const protocol of ['ollama', 'llamacpp']) assert.equal(policy.agentPlanningTimeoutMs(protocol, 3600000), 180000);
  tests.push('远程六分钟、本地三分钟，受原总时限约束');
  const timeout = policy.agentPlanningTimeoutError(360000, 'codex');
  assert.match(timeout.message, /规划超时.*6 分钟/);
  assert.doesNotMatch(timeout.message, /取消|结果.*未确认|额度/);
  assert.equal(status.agentStopMessage(String(timeout)), timeout.message);
  assert.equal(policy.agentPlanningInterruption(timeout)?.kind, 'timeout');
  assert.equal(policy.agentPlanningInterruption(Error('用户暂停或手动接管')), undefined);
  tests.push('规划超时保留明确原因，用户主动停止不分类为超时');
  const old = '已停止。可以继续输入新的要求。';
  assert.equal(policy.agentPlanningConversationMessage(Error('用户取消'), old), old);
  assert.equal(policy.agentPlanningConversationMessage(timeout, old), timeout.message);
  tests.push('对话保留超时原因和原用户停止文案');
  for (const message of ['Failed to fetch', 'stream disconnected before completion', 'connection closed', 'connection reset']) {
    const error = policy.agentPlanningRequestError(Error(message), new AbortController().signal);
    assert.equal(policy.agentPlanningInterruption(error)?.kind, 'network');
    assert.match(error.message, /规划时网络连接中断/);
  }
  assert.equal(policy.agentPlanningInterruption(policy.agentPlanningRequestError(Error('401 Unauthorized'), new AbortController().signal)), undefined);
  tests.push('精确传输中断可重试，认证错误不冒充网络中断');
  const admission = await loadAgentTestModule('src/core/agentRuntime/modelAdmission.ts');
  let now = 1000, serial = 0, saved;
  const coordinator = admission.createAgentModelAdmissionCoordinator({ load: async () => null, save: async value => { saved = structuredClone(value); }, id: () => `lease-${++serial}`, clock: { wall: () => now, mono: () => now, wait: async () => {} } });
  const identity = { key: 'qa::chat', kind: 'model', role: 'chat', protocol: 'codex', configFingerprint: 'models', resource: 'qa::chat' };
  const request = stage => ({ identity, owner: { runId: 'run', boardId: 'board', revision: 1, stage }, intervalMs: 100, deadlineAt: now + 10000 });
  const signal = new AbortController().signal;
  const first = await coordinator.tryAcquire(request('planning'), signal); assert.equal(first.kind, 'acquired');
  await coordinator.intent(first.lease, 'planning-intent'); await coordinator.finish(first.lease, 'unknown');
  await coordinator.abandonPlanning(first.lease);
  assert.equal(saved.entries[0].lease, undefined); assert.equal(saved.entries[0].notBefore, 1100);
  assert.equal((await coordinator.tryAcquire(request('planning'), signal)).kind, 'waiting', '明确放弃仍保留原模型冷却');
  now = 1100; const review = await coordinator.tryAcquire(request('review'), signal); assert.equal(review.kind, 'acquired');
  await coordinator.intent(review.lease, 'review-intent'); await coordinator.finish(review.lease, 'unknown');
  await assert.rejects(coordinator.abandonPlanning(review.lease), /只能显式放弃已中断的原规划占位/);
  assert.equal(saved.entries[0].lease.phase, 'unknown');
  tests.push('显式重规划仅释放原规划占位，保留冷却并拒绝审核占位');
  console.log('PASS ' + tests.join('；'));
  await writeFile(join(out, 'summary.json'), JSON.stringify({ exitCode: 0, tests }, null, 2));
} catch (error) {
  await writeFile(join(out, 'failure.json'), JSON.stringify({ exitCode: 1, tests, error: String(error.stack ?? error) }, null, 2));
  throw error;
}
