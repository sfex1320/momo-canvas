// 规划明确拒绝与真正未知分流；不接网络或用户数据。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const out = resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk-cost/rejection');
await mkdir(out, { recursive: true });
const policy = await loadAgentTestModule('src/core/agentRuntime/planningPolicy.ts');
const records = await loadAgentTestModule('src/core/agentRuntime/planningReceipts.ts');
const { agentRunUserStatus, agentStopMessage } = await loadAgentTestModule('src/core/agentRuntime/agentUserStatus.ts');
const tests = [];
async function check(name, fn) { try { await fn(); tests.push({ name, passed: true }); console.log('PASS ' + name); } catch (e) { tests.push({ name, passed: false, error: String(e.stack ?? e) }); console.error('FAIL ' + name + ': ' + e.message); } }
const signal = new AbortController().signal;
await check('明确400不冒充网络中断，文案说明拒绝原因', () => {
  assert.equal(typeof policy.agentPlanningRejection, 'function');
  for (const error of [Object.assign(Error('invalid_json_schema timed out'), { httpStatus: 400 }), Error('对话请求失败 400: invalid_json_schema'), Error('HTTP 400 invalid_json_schema')]) {
    const mapped = policy.agentPlanningRequestError(error, signal);
    assert.equal(policy.agentPlanningInterruption(mapped), undefined);
    assert.equal(policy.agentPlanningRejection(mapped)?.status, 400);
    assert.match(String(mapped), /invalid_json_schema/, '详细记录保留服务端拒绝原因');
    assert.match(agentStopMessage(String(mapped)), /^规划请求被拒：/);
    assert.doesNotMatch(agentStopMessage(String(mapped)), /结果.*尚未确认/);
  }
});
await check('408、499、网络中断与任意正文数字不能解除未知保护', () => {
  for (const error of [Object.assign(Error('timeout'), { httpStatus: 408 }), Error('HTTP 499 closed'), Error('schema maximum 400'), Error('模型流式响应失败：upstream HTTP 400 after partial output'), Error('ECONNRESET')]) assert.equal(policy.agentPlanningRejection(error), undefined);
  assert.equal(policy.agentPlanningInterruption(policy.agentPlanningRequestError(Error('ECONNRESET'), signal))?.kind, 'network');
  const controller = new AbortController(); controller.abort(Error('用户取消'));
  assert.equal(policy.agentPlanningRequestError(Error('HTTP 400 invalid_json_schema'), controller.signal).message, 'HTTP 400 invalid_json_schema');
});
await check('拒绝终态可显式重新规划，历史不可改；旧假unknown也不阻塞其他问题', () => {
  const fp = value => JSON.stringify(value), request = { system: '规划', messages: [{ role: 'user', text: '做表情包' }] };
  const receipt = { schemaVersion: 1, id: 'p1', runId: 'r', boardId: 'b', revision: 1, model: 'qa::chat', protocol: 'openai', startedAt: 1, status: 'intent', request, requestFingerprint: fp(request) };
  const run = { id: 'r', boardId: 'b', revision: 1, status: 'planning', tasks: [], questions: [], limits: { maxCalls: 20, timeoutMs: 10000 }, planningCalls: 1 };
  const intent = records.appendAgentPlanningReceipt(run, receipt, fp);
  const rejected = records.finishAgentPlanningReceipt(intent, 'p1', { status: 'rejected', error: '规划请求被拒：模型不接受请求格式（400）。' }, fp);
  rejected.status = 'failed';
  assert.equal(policy.agentPlanningReceiptHasPendingResult(rejected, rejected.planningReceipts[0]), false);
  assert.equal(policy.agentPlanningRetrySource(rejected).id, 'p1');
  const retry = { ...receipt, id: 'p2', revision: 2, startedAt: rejected.planningReceipts[0].finishedAt + 1, retryOf: 'p1' };
  records.appendAgentPlanningReceipt({ ...rejected, revision: 2 }, retry, fp);
  const bad = structuredClone(rejected.planningReceipts); bad[0].error = '改写';
  assert.throws(() => records.assertAgentPlanningReceiptTransition(rejected.planningReceipts, bad));
  const legacy = { ...rejected, planningReceipts: [{ ...rejected.planningReceipts[0], status: 'unknown', error: 'Error: 对话请求失败 400: invalid_json_schema' }] };
  assert.equal(policy.agentPlanningReceiptHasPendingResult(legacy, legacy.planningReceipts[0]), false);
  assert.equal(policy.agentPlanningRetrySource(legacy)?.id, 'p1');
  const unknown = { ...legacy, planningReceipts: [{ ...legacy.planningReceipts[0], error: '无法确认结果' }] };
  assert.equal(policy.agentPlanningReceiptHasPendingResult(unknown, unknown.planningReceipts[0]), true);
  const view = { delivered: false, stats: { active: 0, activeDone: 0 }, results: [] };
  assert.equal(agentRunUserStatus({ ...rejected, error: '规划请求被拒：模型不接受请求格式（400）。' }, view).tone, 'failed');
  const asking = agentRunUserStatus({ ...run, status: 'waiting_approval', questions: [{ id: 'q', text: '继续还是暂不生成？', options: ['继续', '暂不生成'] }] }, view, { question: true });
  assert.equal(asking.tone, 'attention'); assert.doesNotMatch(asking.message, /结果.*尚未确认/);
});
await writeFile(join(out, 'summary.json'), JSON.stringify({ tests, passed: tests.filter(t => t.passed).length, failed: tests.filter(t => !t.passed).length }, null, 2));
if (tests.some(t => !t.passed)) process.exitCode = 1;
