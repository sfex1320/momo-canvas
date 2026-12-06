// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/multiStepParts(?:\.ts)?$/},()=>({path:'parts-file-check',namespace:'p19-uncovered-parts'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-parts'},()=>({loader:'js',contents:`export const inspectAgentPartsFile=async()=>{throw Error('本排版专项未覆盖拆件导出检查');};`}));
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际冻结三条排版原文与真实Host映射/位置守卫；仅隔离模型、Store及文件外部边界。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const isolatedRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atProjectRoot = existsSync(resolve(isolatedRoot, 'package.json'));
const taskRoot = atProjectRoot ? resolve(isolatedRoot, 'work/agent-runs/20261027-autonomy-native-acceptance') : resolve(isolatedRoot, '..');
const projectRoot = atProjectRoot ? isolatedRoot : resolve(taskRoot, '../../..');
const require = createRequire(resolve(projectRoot, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const hostDir = resolve(projectRoot, 'src/core/agentRuntime');
const hostPath = resolve(isolatedRoot, 'src/core/agentRuntime/goalLifecycleHost.ts');
const mocks = withAgentSignatureMock({
  './store': 'export const getAgentRun=()=>{throw Error("禁止实际Store")};export const changeAgentRun=async()=>{};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
  './bridge': 'export const agentTaskSignature=()=>"input";export const agentTaskOutputFingerprint=()=>"output";',
  './models': 'export const agentFingerprint=JSON.stringify;export const agentModelsSignature=()=>"models";export const exactAgentModel=()=>({});',
  // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
  './psdExportHost': `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
  '../stores/assetStore': 'export const useAssets={getState:()=>({items:[]})};',
  '../stores/boardStore': 'export const useBoard={getState:()=>({activeId:"board",nodes:[]})};',
  '../stores/agentStore': 'export const useAgent={getState:()=>({conversationId:"conversation"})};',
  '../services/assetFiles': completeAgentMockExports('export const fetchBytes=async()=>{throw Error("禁止实际文件读取")};export const assetToDataUrl=async()=>{throw Error("禁止实际图片读取")};',[{name:"localAssetPath",source:"export const localAssetPath=()=>{throw Error(\"隔离测试未覆盖端口：localAssetPath\")};"}]),
  '../services/llm': 'export const chatStream=async()=>{throw Error("禁止实际模型")};',
  '../modelMeta': completeAgentMockExports('export const chatCaps=()=>({vision:true});',[{name:"grsaiGptRoute",source:"export {grsaiGptRoute} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/modelMeta.ts?agent-test-real")+";"},{name:"normalizeGptImageSize",source:"export {normalizeGptImageSize} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/modelMeta.ts?agent-test-real")+";"}]),
  '../pricing': 'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',
  '../imageInfo': 'export const imageDims=async()=>({w:1,h:1});',
  '../services/comfy': completeAgentMockExports('export const queryComfyJob=async()=>{throw Error("禁止网络")};',[{name:"pingComfy",source:"export const pingComfy=()=>{throw Error(\"隔离测试未覆盖端口：pingComfy\")};"}]),
  './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
  // 音频/人工编辑文件检查不属于本图片Host用例；若意外调用必须失败。
  './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './runtime': 'export const reworkAgentGoalTask=async()=>{throw Error("禁止实际返工")};export const recoverAgentComfyTask=async()=>{throw Error("禁止实际恢复")};',
  './goalSupervisorHost': 'export const continueAgentGoalSupervision=async()=>{throw Error("禁止实际总控")};',
});

const portsByPath = new Map(Object.entries(mocks).map(([path, contents]) => [resolve(hostDir, path), contents]));
const built = await build({logLimit:0,loader:{'.md':'text'},
  stdin: { contents: readFileSync(hostPath, 'utf8') + '\nexport { manifestFrom as inspectManifestFrom };', resolveDir: hostDir, sourcefile: hostPath, loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error',
  plugins: [{ name: '仅隔离实际外部边界', setup(b) {blockUncoveredMultiStage(b);b.onResolve({filter:/\?agent-test-real$/},a=>({path:a.path.replace(/\?agent-test-real$/,''),namespace:'file'}));
    b.onResolve({ filter: /^\./ }, a => {
      const path = resolve(a.resolveDir, a.path).replace(/\.tsx?$/, '');
      return portsByPath.has(path) ? { path, namespace: 'layout-source-boundary' } : undefined;
    });
    b.onLoad({ filter: /.*/, namespace: 'layout-source-boundary' }, a => ({ contents: portsByPath.get(a.path), loader: 'js', resolveDir: hostDir }));
  } }],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const actualPath = resolve(taskRoot, 'run-boot8-rework-result.json');
const actualText = readAgentFixtureSync(actualPath, 'utf8');
const actualRun = JSON.parse(actualText).run;
const actualBefore = structuredClone(actualRun);
const mixedReason = '多个独立排版要求尚未全部绑定真实回执';
const layouts = actualRun.goalSupervisor.deliverables.filter(d => d.kind === 'layout');
assert.deepEqual(layouts.map(d => [d.id, d.sourceText, d.scope]), [
  ['layout-10', '最后规范排版整个画布', 'board'],
  ['layout-27', '4.排版：规范整个画布排版', 'board'],
  ['req-extra-4', '最后规范排版整个画布', undefined],
]);
const layoutTasks = ['brief_rainroad', 'notes_rainroad_summary', 'script_rainroad'];
function fixture() {
  const run = structuredClone(actualRun);
  const coverage = run.goalSupervisor.deliverables.map(d => ({
    deliverableId: d.id,
    taskIds: [d.kind === 'layout' ? layoutTasks[layouts.findIndex(l => l.id === d.id)] : 'script_rainroad'],
    evidence: '隔离映射覆盖，不代表当前真实成品或实际排版验收',
  }));
  return { run, coverage };
}
function inspect(f) {
  const before = structuredClone(f);
  const manifest = api.inspectManifestFrom(f.run, f.coverage);
  assert.deepEqual(f, before, '映射不得改写原run、冻结行、scope、coverage、任务或回执');
  return manifest;
}
let checks = 0;
function test(name, action) { action(); checks++; console.log('PASS ' + name); }

test('实际第三条冻结行缺scope仍属于同一全画布要求，三条coverage均进入派生布局', () => {
  const f = fixture(), manifest = inspect(f);
  assert.equal(manifest.uncoveredRequirements.includes(mixedReason), false, '不得把原文同一全画布要求误成board/task混合');
  assert.equal(manifest.layout.scope, 'board');
  assert.deepEqual([...manifest.layout.taskIds].sort(), [...layoutTasks].sort());
  assert.deepEqual([...manifest.layout.nodeIds].sort(), f.run.tasks.map(t => t.nodeId).sort());
  assert.equal(Object.hasOwn(f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4'), 'scope'), false, '原缺省字段不能补写');
});
if (process.argv.includes('--red-only')) process.exit(0);

for (const phrase of ['排版整个画布', '排版全画布', '排版全部画布', '整个画布排版', '全画布排版', '全部画布排版', '规范整个画布排版', '对全部画布进行规范排版']) {
  test('明确肯定且绑定的缺省scope推断全画布：' + phrase, () => {
    const f = fixture(), third = f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4');
    third.sourceText = phrase; f.run.goal += '；' + phrase;
    assert.equal(inspect(f).uncoveredRequirements.includes(mixedReason), false);
  });
}
for (const phrase of ['不要规范排版整个画布', '不必规范整个画布排版', '禁止全画布排版', '无需全部画布排版', '是否规范排版整个画布', '如果需要就规范排版整个画布', '考虑规范排版整个画布', '规范画布排版', '规范部分画布排版', '整个画布']) {
  test('否定、疑问、条件或含糊原文不扩大缺省scope：' + phrase, () => {
    const f = fixture(), third = f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4');
    third.sourceText = phrase; f.run.goal += '；' + phrase;
    assert.equal(inspect(f).uncoveredRequirements.includes(mixedReason), true);
  });
}
for (const prefix of ['不要', '是否', '如果需要就']) {
  test('sourceText不能截掉同一原文子句的否定或条件：' + prefix, () => {
    const f = fixture(), third = f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4');
    third.sourceText = '规范排版整个画布'; f.run.goal += '；' + prefix + third.sourceText;
    assert.equal(inspect(f).uncoveredRequirements.includes(mixedReason), true);
  });
}
test('未逐字绑定原目标的sourceText保持未覆盖', () => {
  const f = fixture(), third = f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4');
  third.sourceText = '对全部画布进行规范排版';
  const manifest = inspect(f);
  assert.equal(manifest.uncoveredRequirements.includes(third.title), true);
  assert.equal(manifest.layout.taskIds.includes('script_rainroad'), false);
});
for (const scope of ['task', 'board']) {
  test('显式scope原样保留：' + scope, () => {
    const f = fixture(); f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4').scope = scope;
    assert.equal(inspect(f).uncoveredRequirements.includes(mixedReason), scope === 'task');
  });
}
test('异常null范围不当作缺省scope扩大为全画布', () => {
  const f = fixture(); f.run.goalSupervisor.deliverables.find(d => d.id === 'req-extra-4').scope = null;
  assert.equal(inspect(f).uncoveredRequirements.includes(mixedReason), true);
});
for (const id of layouts.map(d => d.id)) {
  test('任一原布局行缺coverage仍阻断：' + id, () => {
    const f = fixture(); f.coverage = f.coverage.filter(c => c.deliverableId !== id);
    assert.equal(inspect(f).uncoveredRequirements.includes(layouts.find(d => d.id === id).title), true);
  });
}
function receiptFixture() {
  const f = fixture(), manifest = inspect(f);
  const board = { activeId: f.run.boardId, nodes: [...f.run.tasks.map((t, i) => ({ id: t.nodeId, position: { x: i * 500, y: 0 } })), { id: 'isolated-reused-node', position: { x: 1500, y: 0 } }] };
  const receipt = { schemaVersion: 1, boardId: f.run.boardId, scope: 'board', nodePositions: board.nodes.map(n => ({ id: n.id, ...n.position })) };
  f.run.goalSupervisor.toolReceipts.push({ id: 'isolated-layout-receipt', tool: 'canvas.arrange', status: 'done', args: { operation: 'apply' }, at: 1, round: 1, result: { kind: 'done', data: { applied: true, receipt } } });
  return { ...f, board, layout: manifest.layout, receipt };
}
function verify(f) {
  const before = structuredClone(f);
  const result = api.verifyAgentGoalLayoutReceipt(f.run, f.layout, f.board);
  assert.deepEqual(f, before, '布局守卫不得修改原数据');
  return result;
}
test('派生全画布范围仍要求真实apply回执覆盖全部当前节点', () => assert.equal(verify(receiptFixture()), true));
for (const id of [...actualRun.tasks.map(t => t.nodeId), 'isolated-reused-node']) {
  test('漏任务或复用节点的位置仍阻断：' + id, () => {
    const f = receiptFixture(); f.receipt.nodePositions = f.receipt.nodePositions.filter(p => p.id !== id);
    assert.equal(verify(f), false);
  });
}
for (const [name, mutate] of [
  ['排版后新增节点', f => f.board.nodes.push({ id: 'isolated-late-node', position: { x: 2000, y: 0 } })],
  ['原节点移动', f => { f.board.nodes[0].position.x++; }],
  ['全画布伪装task回执', f => { f.receipt.scope = 'task'; f.receipt.runId = f.run.id; }],
  ['重复位置身份', f => f.receipt.nodePositions.push({ ...f.receipt.nodePositions[0] })],
  ['当前画布变化', f => { f.board.activeId = 'other'; }],
]) test(name + '仍阻断', () => { const f = receiptFixture(); mutate(f); assert.equal(verify(f), false); });

assert.deepEqual(actualRun, actualBefore, '原实际run对象保持逐字段一致');
assert.equal(readAgentFixtureSync(actualPath, 'utf8'), actualText, '原实际证据文件字节不变');
console.log(`PASS ${checks}项：实际三布局冻结行的effective scope、来源/肯否/显式scope边界、逐行coverage、全板当前节点/复用节点守卫及原字段保留。未调用应用、模型或网络，不代表真实布局交付验收。`);
