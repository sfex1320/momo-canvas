const { completeAgentMockExports, withAgentReactMock, withAgentFlowMock } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际boot8记录、真实Feed组件和真实待决/typed proof谓词；React宿主及原生执行端口受控。
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atProjectRoot = existsSync(resolve(sourceRoot, 'package.json'));
const taskRoot = atProjectRoot ? resolve(sourceRoot, 'work/agent-runs/20261027-autonomy-native-acceptance') : resolve(sourceRoot, '..');
const projectRoot = atProjectRoot ? sourceRoot : resolve(taskRoot, '../../..');
const require = createRequire(resolve(projectRoot, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const feedPath = resolve(sourceRoot, 'src/modules/agent/AgentRunFeed.tsx');
const feedDir = resolve(projectRoot, 'src/modules/agent');
const q = { runs: [], board: {}, agent: {}, calls: [], loaded: true, error: undefined };
globalThis.__feedKnownPreflight = q;
const ports = {
  "../../core/stores/boardSelectors": "export const useBoardContentNodes=()=>globalThis.__feedKnownPreflight.board.nodes;",
  "../../ui/Thumb": "export const Thumb=()=>null;",
  react: completeAgentMockExports('export const useEffect=()=>{};export const useMemo=f=>f();export const useRef=v=>({current:v});export const useState=v=>[v,()=>{}];',[{name:"default",source:"export default {useCallback:f=>f,useSyncExternalStore:(_subscribe,getSnapshot)=>getSnapshot(),useDebugValue:()=>{}};"}]),
  'react/jsx-runtime': 'export const jsx=(type,props,key)=>({type,props,key});export const jsxs=jsx;export const Fragment="fragment";',
  '@xyflow/react': 'export const useReactFlow=()=>({fitView:()=>{}});',
  '../../core/stores/boardStore': 'const q=globalThis.__feedKnownPreflight;export const useBoard=Object.assign(fn=>fn(q.board),{getState:()=>q.board});',
  '../../core/stores/agentStore': 'const q=globalThis.__feedKnownPreflight;export const useAgent=Object.assign(fn=>fn(q.agent),{getState:()=>q.agent});',
  '../../core/agentRuntime/store': 'const q=globalThis.__feedKnownPreflight;export const useAgentRuns=Object.assign(fn=>fn({runs:q.runs,loaded:q.loaded,error:q.error}),{getState:()=>({runs:q.runs,loaded:q.loaded,error:q.error})});export const getAgentRun=id=>{const r=q.runs.find(r=>r.id===id);if(!r)throw Error("原run不存在");return r;};export const loadAgentRuns=async()=>{};',
  '../../core/codexBridge': 'export const codexOriginalTasks=async()=>{throw Error("禁止读取回执")};',
  '../../core/agentRuntime/runtime': 'export const recoverAgentCodexTask=async()=>{throw Error("禁止恢复")};const q=globalThis.__feedKnownPreflight;export const allowAgentUnknownCost=async()=>{q.calls.push("cost");};export const answerAgentGoal=async()=>{throw Error("不得代答")};export const retryAgentGoalPlanning=()=>{throw Error("本用例不允许重新规划")};export const stopAgentRun=async()=>{throw Error("不得停止")};',
  '../../core/agentRuntime/canvasBridge': 'const q=globalThis.__feedKnownPreflight;export const materializeAgentCanvasRun=async()=>q.calls.push("materialize");export const executeAgentCanvasRun=async()=>q.calls.push("generic-execute");',
  '../../core/agentRuntime/goalSupervisorHost': 'const q=globalThis.__feedKnownPreflight;export const isAgentGoalSupervisionRunning=()=>false;export const resumeAgentPersistentGoal=async id=>q.calls.push({action:"resume",id});export const continueAgentGoalSupervision=async()=>q.calls.push("continue");export const answerAgentPersistentGoal=async()=>{throw Error("不得代答")};',
  '../../core/agentRuntime/models': 'export const safeAgentText=(v,n=60000)=>String(v).slice(0,n);',
  '../../core/agentRuntime/designVariantRework': 'export const agentDesignDeliveryPending=()=>false;',
  '../../core/agentRuntime/designDelivery': 'export const renderAgentDesignDeliveries=async()=>{throw Error("本检查不执行设计交付")};',
  '../../ui/icons': 'export const IcLoading=()=>null;',
};
// 原继续/恢复用例未授权提额；新写入端口只允许链接，调用依然拒绝。
ports.react = withAgentReactMock(ports.react);
ports['@xyflow/react'] = withAgentFlowMock(ports['@xyflow/react']);
ports['../../core/agentRuntime/runtime'] += 'export const decideAgentRunCallLimit=async()=>{throw Error("本继续专项禁止变更请求次数")};';
const transactions = [
  ['assetReplacement', 'hasPendingAgentAssetReplacement'], ['inputRebind', 'hasPendingAgentInputRebind'],
  ['seedUpdate', 'hasPendingAgentSeedUpdate'], ['imageSizeUpdate', 'hasPendingAgentImageSizeUpdate'],
  ['videoDurationUpdate', 'hasPendingAgentVideoDurationUpdate'], ['groupInputs', 'hasPendingAgentGroupInput'],
];
// 原变更守卫作为受控端口，仅核Feed继续保留每个调用；不重测事务实现。
for (const [file, name] of transactions) ports['../../core/agentRuntime/' + file] = `export const ${name}=r=>!!r.feedTransactionPending?.${file};`;
const built = await build({loader:{'.md':'text'},
  stdin: { contents: readFileSync(feedPath, 'utf8') + '\nexport { RunMessage };export { agentGoalHasPendingReceipt, agentKnownGoalResumeBlockReason } from "../../core/agentRuntime/goalResume";', sourcefile: feedPath, resolveDir: feedDir, loader: 'tsx' },
  bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic', logLevel: 'error',
  plugins: [{ name: '真实Feed和纯谓词仅隔离外部端口', setup(b) {
    b.onResolve({ filter: /.*/ }, a => Object.hasOwn(ports, a.path) ? { path: a.path, namespace: 'feed-preflight-ports' } : a.path.endsWith('.css') ? { path: 'empty', namespace: 'feed-preflight-empty' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'feed-preflight-ports' }, a => ({ contents: ports[a.path], loader: 'js' }));
    b.onLoad({ filter: /.*/, namespace: 'feed-preflight-empty' }, () => ({ contents: '', loader: 'js' }));
  } }],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const actualPath = resolve(taskRoot, 'run-boot8-before-continuation.json');
const actualText = readFileSync(actualPath, 'utf8');
const actual = JSON.parse(actualText).run;
const original = structuredClone(actual);
assert.equal(actual.goalSupervisor.phase, 'stopped');
assert.equal(actual.goalSupervisor.pauseReason, 'budget');
assert(actual.goalSupervisor.receipts.some(r => r.status === 'unknown'));
assert.equal(actual.goalSupervisor.preflightReconciliations.length, 1);
function reset() {
  const run = structuredClone(actual);
  q.runs = [run]; q.calls = []; q.loaded = true; q.error = undefined;
  q.board = { activeId: run.boardId, loaded: true, nodes: run.tasks.map(t => ({ id: t.nodeId, data: { status: 'done' } })) };
  q.agent = { running: false, conversationId: run.conversationId };
  return run;
}
function expand(tree) {
  if (!tree || typeof tree !== 'object') return tree;
  if (Array.isArray(tree)) return tree.map(expand);
  if (typeof tree.type === 'function') return expand(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: expand(tree.props?.children) } };
}
function buttons(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(buttons);
  return [...(tree.type === 'button' ? [tree] : []), ...buttons(tree.props?.children)];
}
function continueButton(run) {
  const before = structuredClone(q.runs);
  const tree = expand(api.AgentRunFeed({ runId: run.id }));
  assert.deepEqual(q.runs, before, '真实Feed渲染不能改动原任务、proof、预算或回执');
  return buttons(tree).find(b => b.props.children === '继续任务');
}
function assertBlocked(run, name) {
  const before = structuredClone(q.runs), button = continueButton(run);
  assert(!button || button.props.disabled, name + '不得出现已启用继续按钮');
  assert.deepEqual(q.calls, [], name + '不能调用执行或费用接口');
  assert.deepEqual(q.runs, before, name + '拒绝必须保留原数据');
}
let checks = 0;
async function test(name, action) { await action(); checks++; console.log('PASS ' + name); }

await test('实际boot8 typed预检证明已知未提交时，唯一原生继续任务入口可用', async () => {
  const run = reset(), before = structuredClone(run);
  assert.equal(api.agentKnownGoalResumeBlockReason(run, { boardId: q.board.activeId, conversationId: q.agent.conversationId }), '', '原正式resume资格已成立');
  assert.equal(api.agentGoalHasPendingReceipt(run), false, '原typed proof证明旧unknown未提交');
  const button = continueButton(run);
  assert(button && !button.props.disabled, 'Feed不得仅因历史unknown禁用唯一继续入口');
  assert.equal(api.agentRunFeedBlockReason(run), '');
  assert.deepEqual(run, before);
  assert.deepEqual(q.calls, [], '渲染不能自动继续');
  button.props.onClick(); await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(q.calls, [{ action: 'resume', id: run.id }], '点击必须分流原resume，不能generic执行或重建画布');
  assert.deepEqual(run, before, '受控点击不改原proof或预算');
});
if (process.argv.includes('--red-only')) process.exit(0);

const pending = [
  ['缺少typed proof', r => { delete r.goalSupervisor.preflightReconciliations; }],
  ['坏proof请求指纹', r => { r.goalSupervisor.preflightReconciliations[0].requestFingerprint = 'bad'; }],
  ['重复typed proof', r => { r.goalSupervisor.preflightReconciliations.push(structuredClone(r.goalSupervisor.preflightReconciliations[0])); }],
  ...['unknown', 'intent', 'received'].map(status => ['真实总控' + status, r => { r.goalSupervisor.receipts.push({ id: 'new-pending', status }); }]),
  ...['unknown', 'intent'].map(status => ['工具' + status, r => { r.goalSupervisor.toolReceipts.push({ id: 'tool-pending', status }); }]),
  ...['unknown', 'intent', 'received'].map(status => ['规划' + status, r => { r.planningReceipts.push({ id: 'plan-pending', status }); }]),
  ['本地正文待审', r => { r.tasks[1].contentReviewPending = true; }],
  ...['submitted', 'unknown'].map(status => ['生成attempt' + status, r => { r.tasks[1].attempts.push({ id: 'attempt-pending', status }); }]),
  ...['submitted', 'unknown'].map(status => ['正文审核' + status, r => { r.tasks[1].attempts[0].contentReviews.push({ id: 'review-pending', status }); }]),
  ...['submitted', 'receiving', 'received', 'unknown'].map(status => ['图片子请求' + status, r => { r.tasks[1].attempts[0].imageRequests = [{ id: 'image-pending', status }]; }]),
  ...['intent', 'unknown'].map(status => ['生命周期审核' + status, r => { r.goalLifecycle.reviews.push({ id: 'quality-pending', status }); }]),
  ...['checking', 'resuming'].map(phase => ['恢复回执' + phase, r => { r.goalLifecycle.recoveryReceipts.push({ phase }); }]),
];
for (const [name, mutate] of pending) await test(name + '仍阻断', () => {
  const run = reset(); mutate(run);
  assert.notEqual(api.agentRunFeedBlockReason(run), '', name + '必须保留Feed守卫');
  assertBlocked(run, name);
});
for (const [file] of transactions) await test('既有变更账本守卫仍先行：' + file, () => {
  const run = reset(); run.feedTransactionPending = { [file]: true };
  assert.notEqual(api.agentRunFeedBlockReason(run), ''); assertBlocked(run, file);
});
await test('未核对画布写入仍阻断', () => {
  const run = reset(); run.applying = true; run.applied = false;
  assert.notEqual(api.agentRunFeedBlockReason(run), ''); assertBlocked(run, '未核对画布写入');
});
for (const kind of ['真实未知peer', '运行peer', '事务peer']) await test('同画布其他任务仍阻断：' + kind, () => {
  const run = reset(), peer = structuredClone(run); peer.id = 'isolated-peer';
  if (kind === '运行peer') peer.status = 'running';
  if (kind === '事务peer') peer.feedTransactionPending = { assetReplacement: true };
  q.runs.push(peer); assertBlocked(run, kind);
});
await test('其他画布peer不扩大当前画布阻断', () => {
  const run = reset(), peer = structuredClone(run); peer.id = 'other-board-peer'; peer.boardId = 'other-board'; q.runs.push(peer);
  assert.equal(continueButton(run).props.disabled, false); assert.deepEqual(q.calls, []);
});
await test('当前画布真实运行节点仍阻断', () => {
  const run = reset(); q.board.nodes[0].data.status = 'running'; assertBlocked(run, '运行节点');
});
function legacy() {
  const run = reset(); delete run.goalSupervisor; delete run.goalLifecycle;
  run.mode = 'manual'; run.status = 'paused'; return run;
}
await test('旧非goal已知暂停继续保留', () => {
  const run = legacy(); assert.equal(api.agentRunFeedBlockReason(run), ''); assert.equal(continueButton(run).props.disabled, false);
});
for (const kind of ['planning', 'attempt', 'contentReview']) await test('旧非goal未知守卫保留：' + kind, () => {
  const run = legacy();
  if (kind === 'planning') run.planningReceipts.push({ status: 'unknown' });
  if (kind === 'attempt') run.tasks[1].attempts.push({ status: 'unknown' });
  if (kind === 'contentReview') run.tasks[1].attempts[0].contentReviews.push({ status: 'unknown' });
  assert.notEqual(api.agentRunFeedBlockReason(run), ''); assertBlocked(run, kind);
});
await test('费用待批仍需本任务显式授权，挂载不授权或执行', () => {
  const run = legacy(); run.status = 'waiting_approval'; run.limits.allowUnknownCost = false;
  run.tasks[1].status = 'waiting_approval'; run.tasks[1].error = '费用未知，需明确允许并限制调用数';
  const before = structuredClone(run), tree = expand(api.AgentRunFeed({ runId: run.id }));
  assert.equal(api.agentRunFeedNeedsCostConsent(run), true);
  assert(buttons(tree).some(b => b.props.children === '允许本任务使用未知费用模型' && !b.props.disabled));
  assert(!buttons(tree).some(b => b.props.children === '继续任务'));
  assert.deepEqual(q.calls, []); assert.deepEqual(run, before);
  run.tasks[1].attempts.push({ status: 'unknown' });
  assert.equal(api.agentRunFeedNeedsCostConsent(run), false, '未知调用不能借费用授权重投');
});
assert.deepEqual(actual, original, '原实际run对象逐字段保留');
assert.equal(readFileSync(actualPath, 'utf8'), actualText, '原实际证据文件字节不变');
delete globalThis.__feedKnownPreflight;
console.log(`PASS ${checks}项：实际typed未提交旧unknown的真实Feed继续入口、原resume分流、真实待决/事务/peer/费用/非goal守卫与原数据保留。无应用、模型或网络调用，不代表原生桌面点击已验收。`);
