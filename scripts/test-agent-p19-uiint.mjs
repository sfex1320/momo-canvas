import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadAgentTestModule } from './qa/agent-test-support.mjs';

const { createAgentArrangeAutoFit } = await loadAgentTestModule('src/modules/canvas/agentArrangeAutoFit.ts');
const outcome = [];
function harness(initial = []) {
  let active = 'board-a', seq = 0;
  const frames = new Map(), calls = [], nodes = new Map(), flowNodes = new Map();
  for (const [id, x] of [['group-a', 120], ['group-b', 740]]) {
    const node = { id, type: 'group', position: { x, y: 30 }, style: { width: 420, height: 300 } };
    nodes.set(id, node);
    flowNodes.set(id, { ...node, position: { ...node.position }, measured: { width: 420, height: 300 } });
  }
  const controller = createAgentArrangeAutoFit({
    activeBoardId: () => active,
    boardNode: id => nodes.get(id),
    flowNode: id => flowNodes.get(id),
    fitView: options => { calls.push(options); },
    requestFrame: cb => { frames.set(++seq, cb); return seq; },
    cancelFrame: id => frames.delete(id),
  }, initial);
  const frame = () => { const ready = [...frames.values()]; frames.clear(); ready.forEach(cb => cb()); };
  return { controller, calls, nodes, flowNodes, frame, frameCount: () => frames.size, switchBoard(id) { active = id; controller.boardChanged(); } };
}
function run(id, status, overrides = {}) {
  const { boardId = 'board-a', operation = 'apply', applied = true, receiptBoard = boardId, sections = [{ groupId: 'group-a' }, { groupId: 'group-b' }] } = overrides;
  return { id: 'run-a', boardId, goalSupervisor: { toolReceipts: [{ id, tool: 'canvas.arrange', args: { operation }, status, ...(status === 'done' ? { result: { kind: 'done', data: { applied, receipt: { schemaVersion: 1, boardId: receiptBoard, sections } } } } : {}) }] } };
}
function settle(h) { for (let i = 0; i < 6; i++) h.frame(); }

{
  const h = harness();
  h.controller.update([run('once', 'intent')]);
  h.flowNodes.delete('group-b');
  h.controller.update([run('once', 'done')]);
  settle(h);
  assert.equal(h.calls.length, 0, '节点未完成测量前不能调用 fitView');
  assert.equal(h.frameCount(), 0, '未测量时应等待变化通知，不能逐帧空转');
  for (let i = 0; i < 1000; i++) h.frame();
  h.flowNodes.set('group-b', { ...h.nodes.get('group-b'), measured: { width: 420, height: 300 } });
  h.controller.measurementsChanged();
  settle(h);
  assert.deepEqual(h.calls, [{ nodes: [{ id: 'group-a' }, { id: 'group-b' }], padding: .15, maxZoom: 1, duration: 250 }]);
  h.controller.update([run('once', 'done')]); settle(h);
  assert.equal(h.calls.length, 1, '同一回执的重复状态更新不能再次对准');
  const remounted = harness([run('once', 'done')]);
  remounted.controller.update([run('once', 'done')]); settle(remounted);
  assert.equal(remounted.calls.length, 0, '历史回执不能在重新挂载后重放');
  outcome.push('等待测量、精确参数、同回执一次、历史不重放');
}
{
  const h = harness();
  h.controller.update([run('other', 'intent', { boardId: 'board-b' })]);
  h.controller.update([run('other', 'done', { boardId: 'board-b' })]); settle(h);
  assert.equal(h.calls.length, 0, '非当前画布不对准');
  const switched = harness();
  switched.controller.update([run('switch', 'intent')]);
  switched.switchBoard('board-b'); switched.switchBoard('board-a');
  switched.controller.update([run('switch', 'done')]); settle(switched);
  assert.equal(switched.calls.length, 0, '切走画布后切回也不能抢视图');
  outcome.push('非当前画布、期间切走再切回');
}
for (const stage of ['before-done', 'after-done']) {
  const h = harness();
  h.controller.update([run(stage, 'intent')]);
  if (stage === 'before-done') h.controller.userMoved();
  h.controller.update([run(stage, 'done')]);
  if (stage === 'after-done') h.controller.userMoved();
  settle(h);
  assert.equal(h.calls.length, 0, '用户在 ' + stage + ' 手动移动视图后不能自动对准');
  outcome.push('用户移动视图：' + stage);
}
for (const [name, options] of [
  ['预览', { operation: 'preview' }],
  ['未应用', { applied: false }],
  ['错画布回执', { receiptBoard: 'board-b' }],
  ['没有分区', { sections: [] }],
]) {
  const h = harness();
  h.controller.update([run(name, 'intent', options)]);
  h.controller.update([run(name, 'done', options)]); settle(h);
  assert.equal(h.calls.length, 0, name + '不能触发对准');
  outcome.push(name + '不触发');
}
{
  const h = harness();
  h.controller.update([run('changed', 'intent')]);
  h.controller.update([run('changed', 'done')]);
  h.nodes.get('group-a').position.x += 20;
  settle(h);
  assert.equal(h.calls.length, 0, '流视图仍是旧位置时必须等待同步');
  h.flowNodes.get('group-a').position = { ...h.nodes.get('group-a').position };
  h.controller.measurementsChanged();
  settle(h);
  assert.equal(h.calls.length, 1);
  outcome.push('等待分区位置同步');
}
{
  const bridge = await loadAgentTestModule('src/core/agentRuntime/agentRunUpdates.ts');
  const snapshots = [], first = [run('bridge', 'intent')], done = [run('bridge', 'done')];
  const off = bridge.subscribeAgentRunUpdates(runs => snapshots.push(runs));
  bridge.publishAgentRunUpdates(first);
  assert.equal(bridge.getAgentRunUpdates(), first, '订阅时可读取现有快照');
  bridge.publishAgentRunUpdates(first);
  bridge.publishAgentRunUpdates(done);
  assert.deepEqual(snapshots, [first, done], '相同数组不重复通知，状态变化必须通知');
  off(); bridge.publishAgentRunUpdates([]);
  assert.equal(snapshots.length, 2, '卸载后取消订阅');
  outcome.push('轻量任务更新桥、快照与取消订阅');
}
const out = process.env.MOMO_QA_EVIDENCE;
if (out) { await fs.mkdir(out, { recursive: true }); await fs.writeFile(path.join(out, 'uiint-unit.json'), JSON.stringify({ outcome, exitCode: 0 }, null, 2)); }
console.log('PASS', outcome.length, '自动对准条件和测量边界');
