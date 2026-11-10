const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际27b冻结失败快照；纯内容协议与原公开rework函数，原生Store/画布边界受控，禁止模型及网络。
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const atProjectRoot = existsSync(resolve(sourceRoot, 'package.json'));
const taskRoot = atProjectRoot ? resolve(sourceRoot, 'work/agent-runs/20261027-autonomy-native-acceptance') : resolve(sourceRoot, '..');
const projectRoot = atProjectRoot ? sourceRoot : resolve(taskRoot, '../../..');
const workRoot = atProjectRoot ? resolve(taskRoot, 'isolated-content-explanation/work') : resolve(sourceRoot, 'work');
const require = createRequire(resolve(projectRoot, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch = () => { throw Error('本专项禁止网络、模型或应用请求'); };
const coreDir = resolve(projectRoot, 'src/core/agentRuntime');
const contentPath = resolve(sourceRoot, 'src/core/agentRuntime/content.ts');
const runtimePath = resolve(sourceRoot, 'src/core/agentRuntime/runtime.ts');
const runtime = readFileSync(runtimePath, 'utf8');
const start = runtime.indexOf('export async function reworkAgentGoalTask(');
const end = runtime.indexOf('/** 用户先核对供应商', start);
assert(start > 0 && end > start, '仅提取原公开返工函数及原goal所有权包装');
const q = {};
globalThis.__explanationContractQA = q;
const prefix = `
import {isAgentTaskDispositionProtected} from ${JSON.stringify(resolve(coreDir, 'taskDisposition.ts'))};
import * as content from ${JSON.stringify(contentPath)};
export * from ${JSON.stringify(contentPath)};
import {compileAgentSkillContract,assertAgentSkillSourcesForSubmit} from ${JSON.stringify(resolve(coreDir, 'skillContracts.ts'))};
import {agentFingerprint} from ${JSON.stringify(resolve(coreDir, 'fingerprint.ts'))};
import {affectedAgentTasks} from ${JSON.stringify(resolve(coreDir, 'plan.ts'))};
const {agentTextExplanationContract,agentTextRequest,assertAgentTextRepairSource}=content;
const q=globalThis.__explanationContractQA,locks=new Set(),running=new Map(),boardLocks=new Map(),goalReworkOwners=new Set();
const getAgentRun=()=>q.run,useSkills={getState:()=>({skills:q.skills})},activeSkills=()=>q.skills;
const assertInputMutationReady=()=>{q.guards++;if(q.inputBlocked)throw Error('原输入事务尚待核对')};
const assertAgentBoardInputReady=assertInputMutationReady,assertInputBoardIdle=()=>{if(q.boardBusy)throw Error('原画布仍在途')};
const agentTaskNode=(_r,t)=>q.nodes.find(n=>n.id===t.nodeId);
const agentTaskSignature=(r,t)=>agentFingerprint(agentTaskNode(r,t).data);
const agentTaskOutputFingerprint=(r,t)=>String(agentTaskNode(r,t).data.result??'');
const useBoard={getState:()=>({activeId:q.boardId,updateData:(id,patch)=>{q.nodeWrites++;Object.assign(q.nodes.find(n=>n.id===id).data,patch)}})};
const useRunTasks={getState:()=>({tasks:q.nodeFlights})},hasCanvasNodeFlight=(_b,id)=>!!q.nodeFlights[id];
const createAgentDesignVariantRework=()=>{throw Error('本专项不改设计比例')},isCompleteAgentH3Prompt=()=>false;
const collectUpstream=()=>({texts:[]}),collectUpstreamParts=()=>[],useComfy={getState:()=>({templates:[]})};
const safeAgentText=(s,n)=>String(s).slice(0,n);
const agentReworkPatch=(_k,data,instruction)=>({custom:String(data.custom??'')+'\\n本轮局部修改（优先于原要求中的冲突部分）：'+instruction});
const agentTextMatchesCurrentRepairSource=()=>false,createAgentTextCurrentSourceProtection=()=>{throw Error('本专项不提交字段patch')};
const flushBoards=async()=>{q.flushes++;q.drift?.()},changeAgentRun=async(_id,update)=>{q.run=update(structuredClone(q.run));};
const publishAgentQuality=()=>{},event=(type,message,taskId)=>({id:'qa-'+q.run.events.length,at:1,type,message,taskId});
`;
const built = await build({logLimit:0,loader:{'.md':'text'},
  stdin: { contents: prefix + runtime.slice(start, end), sourcefile: runtimePath, resolveDir: coreDir, loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error',
  plugins: [{ name: '仅隔离原生返工边界', setup(b) {
    b.onLoad({ filter: /content\.ts$/ }, a => a.path === contentPath ? { contents: readFileSync(contentPath, 'utf8'), loader: 'ts', resolveDir: coreDir } : undefined);
    b.onResolve({ filter: /^\.\/models$/ }, a => a.importer.endsWith('skillContracts.ts') ? { path: 'fingerprint', namespace: 'explanation-model-boundary' } : undefined);
    b.onLoad({ filter: /.*/, namespace: 'explanation-model-boundary' }, () => ({ contents: `export {agentFingerprint} from ${JSON.stringify(resolve(coreDir, 'fingerprint.ts'))};`, loader: 'js', resolveDir: coreDir }));
    b.onResolve({ filter: /^\.\/(?:directorBridge|designDelivery)$/ }, () => ({ path: 'forbidden', namespace: 'explanation-native-boundary' }));
    b.onLoad({ filter: /.*/, namespace: 'explanation-native-boundary' }, () => ({ contents: 'export const prepareAgentDirectorRework=async()=>{throw Error("本专项禁止导演操作")};export const verifyAgentDesignCurrentDelivery=async()=>{throw Error("本专项禁止设计操作")};', loader: 'js' }));
  } }],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, require);
const api = module.exports;
const fixturePath = resolve(workRoot, 'revision27b-fixture.json');
const fixtureText = readAgentFixtureSync(fixturePath, 'utf8');
const snapshot = JSON.parse(fixtureText), native = snapshot.runs.find(r => r.id === 'agent_0b0XV_tlVNafIw');
const nativeBefore = structuredClone(native);
const note = native.tasks.find(t => t.id === 'delivery_note'), script = native.tasks.find(t => t.id === 'script_generation');
const originalNoteInstruction = note.textContract.skillScope.selectionInstruction;
const saved = script.attempts[2], oldReview = saved.contentReviews.at(-1);
assert.equal(note.textContract.kind, 'script');
assert(note.textContract.instruction.includes('请重新生成《雨夜归途》二镜头短剧本'), '实际错误自动返工污染仍完整保留');
assert(oldReview.responseText.includes('违反‘禁止生成图片、视频或音频’'), '锁定实际第三审核误归因');
let checks = 0;
async function test(name, action) { await action(); checks++; console.log('PASS ' + name); }

await test('实际27b交付说明合同优先text，不把剧本背景或已污染的新instruction当成当前作品', () => {
  assert.equal(api.agentTextContract(note.goal, originalNoteInstruction).kind, 'text');
  assert.equal(api.agentTextContract(note.goal, note.textContract.instruction).kind, 'text');
});
if (process.argv.includes('--red-only')) process.exit(0);
for (const [goal, instruction, kind] of [
  ['生成分镜创作说明', '基于已有分镜，撰写一段约50字的创作说明。', 'text'],
  ['交付说明', '只写交付说明，不重写剧本。', 'text'],
  ['生成《雨夜归途》的交付说明', '提供一份创作说明。', 'text'],
  ['生成二镜头短剧本', '参考交付说明，输出完整剧本，不要写创作说明。', 'script'],
  ['生成分镜', '依据交付说明，生成分镜。', 'storyboard'],
  ['场景定义', '只写场景定义，参考创作说明。', 'scene'],
  ['角色定义', '输出角色定义，不输出交付说明。', 'character'],
  ['完整剧本', '生成参考交付说明的剧本。', 'script'],
  ['完整剧本', '人物把交付说明交给搭档。', 'script'],
  ['完整剧本', '参考“旧模板，生成创作说明，约50字”，只输出完整剧本。', 'script'],
  ['完整剧本', '参考「旧模板，生成交付说明，约50字」，只输出完整剧本。', 'script'],
  ['完整剧本', '参考`旧模板，生成创作说明，约50字`，只输出完整剧本。', 'script'],
  ['完整剧本', '参考``旧模板，生成创作说明，约50字``，只输出完整剧本。', 'script'],
  ['完整剧本', '参考"旧模板，生成交付说明，约50字"，只输出完整剧本。', 'script'],
  ['完整剧本', '参考```旧模板，生成创作说明，约50字```，只输出完整剧本。', 'script'],
  ['完整剧本', '参考~~~旧模板，生成交付说明，约50字~~~，只输出完整剧本。', 'script'],
  ['完整剧本', '参考```\n生成创作说明，约50字\n```，只输出完整剧本。', 'script'],
]) await test('明确交付与背景/否定边界：' + goal + ' / ' + kind, () => assert.equal(api.agentTextContract(goal, instruction).kind, kind));

await test('实际原goal正文总长80–150进入原长度链路，不从说明约50字串值', () => {
  const length = api.agentTextLengthRequirement(native.contentPolicy, script.textContract);
  assert.deepEqual([length?.min, length?.max, length?.unit, length?.approximate], [80, 150, 'unspecified', false]);
  assert(native.goal.includes(length.source)); assert(length.source.includes('正文总长80–150字'));
  assert.equal(api.agentTextLengthRequirement(native.contentPolicy, api.agentTextContract(note.goal, originalNoteInstruction)), undefined);
  const request = api.agentTextRequest(native, script, { texts: [] });
  assert(request.system.includes('原始长度要求：')); assert(request.system.includes('80–150字'));
  assert.deepEqual(request.jsonSchema, api.agentTextGenerationSchema('script', [], undefined, undefined, 132));
});
for (const label of ['总长', '长度', '总长度', '总字数', '字数']) await test('同工位等义长度：正文' + label, () => {
  const source = `仅写一份二镜头短剧本，正文${label}严格控制在80至150汉字；随后追加约50字交付说明。`;
  const length = api.agentTextLengthRequirement(api.agentContentPolicy(source), { kind: 'script', instruction: '正文' });
  assert.deepEqual([length?.min, length?.max, length?.unit], [80, 150, 'han']); assert(source.includes(length.source));
});
for (const source of [
  '只交付说明，正文总长50–60字。', '编写剧本。正文总长80–150字。',
  '参考：编写剧本，正文总长80–150字。', '不要编写剧本，正文总长80–150字。',
  '引用“编写剧本，正文总长80–150字”作为资料。', '编写剧本，人物为甲乙，正文总长80–150字。',
  '编写剧本，正文总长80–150字或200–300字。', '编写剧本和场景定义，正文总长80–150字。',
]) await test('长度仍按原文同工位保守提取：' + source, () => assert.equal(api.agentTextLengthRequirement(api.agentContentPolicy(source), { kind: 'script', instruction: '模型给999字不是用户长度' }), undefined));

await test('实际失败候选完整进入审核，补清renderer/媒体动作责任且不覆盖原失败', () => {
  const request = api.agentTextReviewRequest(native.contentPolicy, script.textContract, saved.textOutput), input = JSON.parse(request.user);
  assert.equal(input.candidateText, saved.textOutput); assert.equal(input.originalRequirements, native.contentPolicy.source);
  assert(request.system.includes('程序排版外壳')); assert(request.system.includes('媒体生成动作'));
  assert(request.system.includes('不能替代用户明确要求')); assert(request.system.includes('完整显示正文'));
  assert(input.allowedEvidenceQuotes.some(x => x.includes('环境音：雨声、车轮碾水声')));
  assert(input.candidateLengthEvidence, '本轮实际总长现在给完整显示计数证据');
  assert.equal(api.agentTextReviewSchema(saved.textOutput, native.contentPolicy).properties.violations.items.properties.rule.enum.includes('sound-policy'), false);
  assert(api.parseAgentTextReview(JSON.parse(oldReview.responseText), saved.textOutput, native.contentPolicy).some(c => !c.passed), '不得在parser把已有失败回执硬改通过');
  assert(api.parseAgentTextReview(JSON.parse(script.attempts[0].contentReviews[0].responseText), script.attempts[0].textOutput, native.contentPolicy).some(c => !c.passed), '真实缺标签失败仍保留');
});
await test('显式环境音白名单与真实违例不因外壳说明被豁免', () => {
  const policy = api.agentContentPolicy('编写剧本，正文总长80–150汉字。环境音仅脚步。禁止生成音频。');
  assert(api.agentEnvironmentSoundChecks(policy, saved.textOutput).some(c => !c.passed));
  const request = api.agentTextReviewRequest(policy, script.textContract, saved.textOutput);
  assert.deepEqual(JSON.parse(request.user).candidateText, saved.textOutput);
  assert(request.system.includes('用语义识别同义声音'));
  assert(api.agentTextReviewSchema(saved.textOutput, policy).properties.violations.items.properties.rule.enum.includes('sound-policy'));
});

function reset() {
  q.run = structuredClone(native); q.nodes = q.run.tasks.map(t => ({ id: t.nodeId, type: t.kind, data: { ...structuredClone(t.data), status: 'done', result: t.attempts.at(-1)?.textOutput ?? '' } })); q.boardId = q.run.boardId;
  q.guards = 0; q.flushes = 0; q.nodeWrites = 0; q.nodeFlights = {}; q.inputBlocked = false; q.boardBusy = false; q.drift = undefined;
  q.skills = note.textContract.skillScope.skills.map(s => ({ id: s.skillId, name: s.name, version: s.version, source: s.source, enabled: true, instructions: readAgentFixtureSync(resolve(projectRoot, s.sourcePath), 'utf8') }));
  return q.run;
}
await test('公开正常rework建立新revision，仅原说明script合同纠正text，旧三次attempt/request/候选/counter完整保留', async () => {
  const run = reset(), before = structuredClone(run);
  await api.reworkAgentTask(run.id, note.id, originalNoteInstruction);
  const after = q.run, target = after.tasks.find(t => t.id === note.id);
  assert.equal(after.revision, before.revision + 1); assert.equal(target.textContract.kind, 'text');
  assert.equal(target.textContract.skillScope.artifact, 'text');
  assert(target.textContract.skillScope.skills.every(s => s.status !== 'applied' && !s.sections.length), '不把旧script-only片段带进说明');
  assert.deepEqual(after.tasks.filter(t => t.id !== note.id), before.tasks.filter(t => t.id !== note.id));
  assert.deepEqual(after.tasks.map(t => t.attempts), before.tasks.map(t => t.attempts));
  for (const key of ['goal', 'limits', 'planningCalls', 'planningReceipts', 'goalSupervisor', 'contentPolicy', 'goalLifecycle']) assert.deepEqual(after[key], before[key], key + '不得改写');
  assert(after.events.at(-1).message.includes('说明交付合同由script纠正为text'));
  const request = api.agentTextRequest(after, target, { texts: [] });
  assert.equal(request.outputKind, 'text'); assert.equal(request.jsonSchema.properties.content.type, 'string');
  assert.equal(JSON.parse(request.user).originalRequirements, before.contentPolicy.source);
  assert(!request.system.includes('只写有起因、发展、结果'));
});
for (const [name, mutate] of [
  ['缺失技能ID', () => { q.skills = []; }],
  ['技能停用', () => { q.skills[0].enabled = false; }],
  ['来源正文变化', () => { q.skills[0].instructions += '\n来源已变化'; }],
]) await test('技能完整冻结失败在任何node写入前拒绝：' + name, async () => {
  reset(); mutate(); const before = structuredClone(q.run), nodes = structuredClone(q.nodes);
  let failure; try { await api.reworkAgentTask(q.run.id, note.id, originalNoteInstruction); } catch (error) { failure = error; }
  assert(failure, '技能冻结必须拒绝');
  assert.equal(q.nodeWrites, 0); assert.equal(q.flushes, 0);
  assert.deepEqual(q.nodes, nodes); assert.deepEqual(q.run, before);
  if (name === '缺失技能ID') assert.match(String(failure), /缺失|未找到/);
});
await test('模型总控所有权包装不静默触发说明合同纠正', async () => {
  reset(); await api.reworkAgentGoalTask(q.run.id, note.id, originalNoteInstruction);
  assert.equal(q.run.tasks.find(t => t.id === note.id).textContract.kind, 'script');
  assert(!q.run.events.at(-1).message.includes('说明交付合同由script纠正为text'));
});
for (const [name, mutate] of [
  ['输入事务', () => { q.inputBlocked = true; }],
  ['仍在运行', () => { q.run.status = 'running'; }],
  ['远端unknown', () => { q.run.tasks.find(t => t.id === note.id).attempts.push({ status: 'unknown' }); }],
  ['字段保护合同', () => { q.run.tasks.find(t => t.id === note.id).textContract.repair = { sourceAttemptId: 'kept', editableFields: ['content.结果'] }; }],
  ['原节点执行中', () => { q.nodeFlights[note.nodeId] = {}; }],
]) await test('正式纠正仍先过既有守卫：' + name, async () => {
  reset(); mutate(); const before = structuredClone(q.run);
  await assert.rejects(api.reworkAgentTask(q.run.id, note.id, originalNoteInstruction));
  assert.deepEqual(q.run, before);
});
await test('返工CAS期间他人改稿不会保存合同纠正', async () => {
  reset(); q.drift = () => { q.nodes.find(n => n.id === note.nodeId).data.custom += '\n他人新稿'; };
  const before = structuredClone(q.run);
  await assert.rejects(api.reworkAgentTask(q.run.id, note.id, originalNoteInstruction), /变化/);
  assert.deepEqual(q.run, before);
});
await test('真正剧本正常rework不被宽泛重推text', async () => {
  reset(); const before = structuredClone(q.run.tasks.find(t => t.id === script.id).textContract);
  await api.reworkAgentTask(q.run.id, script.id, '仅修正真实剧本的分镜标签');
  assert.equal(q.run.tasks.find(t => t.id === script.id).textContract.kind, 'script');
  assert.deepEqual(q.run.tasks.find(t => t.id === script.id).textContract.skillScope, before.skillScope);
  assert(!q.run.events.at(-1).message.includes('说明交付合同由script纠正为text'));
});
assert.deepEqual(native, nativeBefore);
assert.equal(readAgentFixtureSync(fixturePath, 'utf8'), fixtureText);
delete globalThis.__explanationContractQA;
console.log(`PASS ${checks}项：实际27b说明合同、原文字数同工位、完整审核/媒体权限/显式声限、公开新revision受控合同纠正、原请求与候选保留。0应用/模型/网络；不代表真实模型复核或交付通过。`);
