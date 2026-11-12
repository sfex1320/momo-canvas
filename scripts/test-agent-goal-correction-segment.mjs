// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实停止态只读夹具；生产resume与总控循环，隔离Store、Runtime所有权及模型/工具运输。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=(process.cwd()+"/work/agent-runs/20261102-m1-resume/fixtures/m1-correction-limit-20261103.json"),bytes=await readAgentFixture(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const expectedHash='1551f9e2e3a3388a085cd3efbd86e4fa33f76196586171dad3aed02ccd09b7a4';
assert.equal(hash(bytes),expectedHash);
const fixture=JSON.parse(bytes),original=structuredClone(fixture),scope=fixture.run.localExecutionScope;
let network=0,passed=0,failed=0;
const oldFetch=globalThis.fetch;globalThis.fetch=()=>{network++;throw Error('禁止网络请求');};
const state=globalThis.__correctionSegment={};
const mocks=withAgentSignatureMock({
 store:`export const getAgentRun=()=>globalThis.__correctionSegment.run;export const changeAgentRun=async(id,fn)=>globalThis.__correctionSegment.change(fn);export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[globalThis.__correctionSegment.run]})};`,
 models:`export {agentFingerprint} from './src/core/agentRuntime/fingerprint.ts';export const agentModelsSignature=()=> '隔离全局签名';export const exactAgentModel=()=>globalThis.__correctionSegment.card;export const agentModelRegistry=()=>[];export const agentPlanningModelContext=()=>({});export const safeAgentText=(v,n)=>String(v).slice(0,n);`,
 settingsStore:`export const useSettings={getState:()=>({settings:globalThis.__correctionSegment.settings})};export const resolveModelCard=()=>globalThis.__correctionSegment.card;`,
 comfyStore:`export const useComfy={getState:()=>({loaded:true,templates:globalThis.__correctionSegment.templates})};`,
 assetStore:`export const useAssets={getState:()=>({items:globalThis.__correctionSegment.assets})};`,
 boardStore:`export const useBoard={getState:()=>globalThis.__correctionSegment.board};`,
 agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__correctionSegment.run.conversationId})};`,
 skillStore:`export const useSkills={getState:()=>({skills:[]})};`,
 bridge:`export const agentTaskNode=(r,t)=>globalThis.__correctionSegment.board.nodes.find(n=>n.id===t.nodeId);export const agentTaskSignature=(r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.outputFingerprint;`,
 assetFiles:`export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error('禁止文件运输')};export const assetToDataUrl=async()=>{throw Error('禁止文件运输')};`,
 llm:`export const chatStream=async()=>{throw Error('禁止真实模型')};`,
 pricing:`export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,
 capability:`export const agentToolCatalog=()=>[];export const agentGoalToolCatalog=agentToolCatalog;export const getCapability=id=>agentToolCatalog().find(c=>c.id===id);export const executeCapability=async()=>{throw Error('禁止真实工具')};`,
 runControl:`export const trackRunCommand=async(_label,_scope,fn)=>fn();`,
 // 本用例只验证原停止决定，人工媒体操作若误入必须拒绝。
 manualMedia:`export const prepareAgentManualMediaQuestion=async()=>{throw Error('本停止态测试未开放人工媒体操作')};export const acceptAgentManualMediaAnswer=async()=>{throw Error('本停止态测试未开放人工媒体回答')};`,
 // 在resume原子落盘后截住Host到Runtime的第二次接管，随后用显式ports运行真实总控。
 runtime:`export async function withAgentGoalRunOwnership(id,signal,fn){signal.throwIfAborted();const h=globalThis.__correctionSegment;if(h.owned){h.handoffs++;return;}h.owned=true;try{return await fn(signal)}finally{h.owned=false}};export const appendAgentGoalTasks=async()=>{throw Error('禁止真实追加')};export const reworkAgentGoalTask=appendAgentGoalTasks;export const startAgentGoalBatch=appendAgentGoalTasks;`,
});
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:process.cwd(),contents:['goalSupervisor','goalSupervisorHost','goalPlan','goalLifecycleRecords','localExecutionScope','imageRequestLedger','goalContinuationWindow','taskDisposition','assetHandleRecovery'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n')},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网生产边界',setup(b){blockUncoveredMultiStage(b);
 b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'boundary'};});
 b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:process.cwd()}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const signal=new AbortController().signal,rows=[];
function reset(){
 const [id,model]=scope.chat.key.split('::');
 Object.assign(state,{run:structuredClone(fixture.run),card:{id,model,protocol:'ollama',baseUrl:scope.chat.origin},settings:{models:{providers:[]},comfy:{host:scope.comfy.host}},templates:scope.comfy.templates.map(t=>structuredClone(t.template)),assets:structuredClone(fixture.assets),board:{...structuredClone(fixture.board),loaded:true,activeId:fixture.boardId},requests:[],prepared:[],handoffs:0,owned:false,changes:[]});
 state.change=async fn=>{
  const before=state.run,next=fn(structuredClone(before));
  api.validateAgentGoalRun(next);api.assertAgentGoalTransition(before.goalSupervisor,next.goalSupervisor);
  api.validateAgentGoalLifecycle(next);api.assertAgentGoalLifecycleTransition(before,next);
  api.assertAgentLocalExecutionTransition(before,next);api.assertAgentGoalContinuationTransition(before,next);
  api.assertAgentTaskDispositionTransition(before,next);api.assertAgentAssetHandleTransition(before,next);
  state.changes.push({before:structuredClone(before),next:structuredClone(next)});state.run=next;
 };
 return state;
}
function ports(decisions){return{
 get:()=>state.run,change:fn=>state.change(fn),model:()=>({key:scope.chat.key,signature:scope.modelsSignature,estimatedCost:0}),
 callModel:async request=>{state.requests.push(structuredClone(request));assert.ok(state.requests.length<=decisions.length,'禁止额外模型调用');return JSON.stringify(decisions[state.requests.length-1]);},
 toolCatalog:()=>scope.policy.toolIds.map(id=>({id})),prepareTool:async(_run,tool,args)=>{state.prepared.push({tool,args});return{args};},
 executeTool:async()=>({kind:'blocked',reason:'隔离工具运输到此结束'}),
 appendTasks:async()=>{throw Error('不应追加任务');},reworkTask:async()=>{throw Error('不应返工');},executeBatch:async()=>{throw Error('不应重跑旧任务');},
};}
async function resume(){
 const before=structuredClone(state.run);await api.resumeAgentPersistentGoal(before.id,signal);
 assert.equal(state.handoffs,1,'真实resume必须交回原总控入口');
 const atomic=state.changes.find(c=>c.before.goalSupervisor.phase==='stopped'&&c.next.goalSupervisor.phase==='ready');assert.ok(atomic);
 assert.equal(atomic.next.events.length,before.events.length+1,'ready转换必须原子追加事件');
 const marker=atomic.next.events.at(-1);assert.equal(marker.type,'goal-supervisor');assert.equal(marker.message,api.AGENT_GOAL_CORRECTION_SEGMENT_MESSAGE);assert.ok(Number.isFinite(marker.at));
 assert.deepEqual(atomic.next.goalSupervisor.receipts,before.goalSupervisor.receipts);assert.deepEqual(atomic.next.tasks,before.tasks);
 assert.deepEqual(atomic.next.limits,before.limits);assert.equal(atomic.next.planningCalls,before.planningCalls);assert.equal(atomic.next.elapsedMs,before.elapsedMs);assert.equal(atomic.next.goalSupervisor.round,before.goalSupervisor.round);
 assert.equal(api.agentCallsWithImageRequests(atomic.next),api.agentCallsWithImageRequests(before));assert.equal(api.agentCostWithImageRequests(atomic.next),api.agentCostWithImageRequests(before));
 return marker;
}
async function check(name,fn){try{await fn();passed++;rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(error){failed++;rows.push({name,status:'FAIL',error:String(error)});console.error('FAIL '+name+'\n'+error.stack);}}
const tool={action:'tool',summary:'搜索本画布真实资产',tool:'assets.search',args:{scope:'board'}},bad={action:'continue',summary:'继续已有待办'};
try{
 await check('1 原样夹具零模型调用；旧两次invalid仍停止',async()=>{
  reset();await api.runAgentGoalSupervisor(ports([]),signal);assert.equal(state.requests.length,0);assert.match(state.run.goalSupervisor.stopReason,/连续两个.*一次自动纠错上限/);assert.deepEqual(state.run.goalSupervisor.receipts,fixture.run.goalSupervisor.receipts);
 });
 await check('2 真人resume原子开启新段，真实工具intent/prepare路径可达',async()=>{
  reset();const marker=await resume();await api.runAgentGoalSupervisor(ports([tool]),signal);
  assert.equal(state.requests.length,1);assert.deepEqual(state.prepared,[{tool:'assets.search',args:{scope:'board'}}]);
  assert.ok(state.changes.some(c=>c.next.goalSupervisor.toolReceipts?.at(-1)?.status==='intent'));
  assert.equal(state.run.goalSupervisor.receipts.at(-1).status,'accepted');assert.ok(state.run.goalSupervisor.receipts.at(-1).startedAt>marker.at);
  assert.deepEqual(state.run.goalSupervisor.receipts.slice(0,3),fixture.run.goalSupervisor.receipts);
 });
 await check('3 新段两次非法恰好调用2次；调用/轮数/费用/原时限规则不变',async()=>{
  reset();await resume();const before=structuredClone(state.run);await api.runAgentGoalSupervisor(ports([bad,bad]),signal);
  assert.equal(state.requests.length,2);assert.equal(state.run.goalSupervisor.phase,'stopped');assert.deepEqual(state.run.goalSupervisor.receipts.slice(-2).map(r=>r.status),['invalid','invalid']);
  assert.deepEqual(state.requests.map(r=>JSON.parse(r.user).decisionFeedback.consecutiveInvalidCount),[0,1]);
  assert.equal(state.run.planningCalls,before.planningCalls+2);assert.equal(api.agentCallsWithImageRequests(state.run),api.agentCallsWithImageRequests(before)+2);assert.equal(state.run.goalSupervisor.round,before.goalSupervisor.round);
  assert.deepEqual(state.run.goalSupervisor.receipts.slice(-2).map(r=>r.round),[before.goalSupervisor.round+1,before.goalSupervisor.round+1]);
  assert.equal(api.agentCostWithImageRequests(state.run),api.agentCostWithImageRequests(before));assert.deepEqual(state.run.limits,before.limits);assert.equal(state.run.elapsedMs,before.elapsedMs);
 });
 await check('4 仅重启/启动恢复不添加事件、不重置纠错窗口',async()=>{
  reset();state.run=api.recoverAgentGoalLifecycleRecords(api.recoverAgentGoalRuns([state.run]))[0];
  assert.deepEqual(state.run.events,fixture.run.events);state.run.goalSupervisor.phase='ready';state.run.goalSupervisor.autoResume=true;
  await api.runAgentGoalSupervisor(ports([]),signal);assert.equal(state.requests.length,0);assert.match(state.run.goalSupervisor.stopReason,/连续两个.*上限/);
 });
 await check('5 新段首反馈保留lastRejected，计数0；无待办去continue，保留tool及格式',async()=>{
  reset();await resume();await api.runAgentGoalSupervisor(ports([tool]),signal);const f=JSON.parse(state.requests[0].user).decisionFeedback,last=fixture.run.goalSupervisor.receipts.at(-1);
  assert.equal(f.consecutiveInvalidCount,0);assert.equal(f.lastRejected.receiptId,last.id);assert.equal(f.lastRejected.error,last.error);assert.equal(f.lastRejected.responsePrefix,last.responseText.slice(0,1600));
  assert.equal(f.maxAutomaticCorrections,1);assert.ok(!f.allowedActions.includes('continue'));assert.ok(f.allowedActions.includes('tool'));
  assert.ok(f.protocol.includes('{"action":"tool","tool":"能力ID","args":{...}}'));assert.match(f.protocol,/真实回执/);assert.match(f.protocol,/append.*prompt\/note/);
 });
 await check('6 有可继续待办保留continue；未冻结仍只有decompose',async()=>{
  reset();await resume();const task=state.run.tasks.find(t=>!t.dependsOn.length);assert.ok(task);task.status='pending';
  assert.ok(api.agentGoalObservation(state.run).decisionFeedback.allowedActions.includes('continue'));
  state.run.goalSupervisor.manifestFrozen=false;assert.deepEqual(api.agentGoalObservation(state.run).decisionFeedback.allowedActions,['decompose']);
 });
 await check('7 严格startedAt边界、最近事件与同毫秒新提交均正确',async()=>{
  reset();const marker=await resume(),receipt=state.run.goalSupervisor.receipts.at(-1);
  receipt.startedAt=marker.at;assert.equal(api.agentGoalObservation(state.run).decisionFeedback.consecutiveInvalidCount,0);
  receipt.startedAt=marker.at+1;assert.equal(api.agentGoalObservation(state.run).decisionFeedback.consecutiveInvalidCount,1);
  state.run.events.push({...marker,id:'later-segment',at:marker.at+2});assert.equal(api.agentGoalObservation(state.run).decisionFeedback.consecutiveInvalidCount,0);
  const clock=Date.now;Date.now=()=>marker.at+2;
  try{await api.runAgentGoalSupervisor(ports([bad,bad]),signal);}finally{Date.now=clock;}
  assert.equal(state.requests.length,2);assert.equal(state.run.goalSupervisor.phase,'stopped');assert.ok(state.run.goalSupervisor.receipts.slice(-2).every(r=>r.startedAt>marker.at+2));
 });
 await check('8 共享待办判据拒绝依赖blocked；反馈排除continue且仍给纠错原因',async()=>{
  reset();await resume();const root=state.run.tasks.find(t=>!t.dependsOn.length),child=state.run.tasks.find(t=>t.dependsOn.includes(root.id));assert.ok(child);root.status='blocked';child.status='pending';
  assert.ok(!api.agentGoalObservation(state.run).decisionFeedback.allowedActions.includes('continue'));
  await api.runAgentGoalSupervisor(ports([bad,bad]),signal);assert.equal(state.requests.length,2);assert.match(state.run.goalSupervisor.receipts.at(-1).error,/前置已阻塞/);
 });
}finally{
 globalThis.fetch=oldFetch;delete globalThis.__correctionSegment;
 assert.deepEqual(fixture,original,'只读内存夹具不改');assert.equal(hash(await readAgentFixture(fixturePath)),expectedHash,'磁盘夹具不改');assert.equal(network,0,'零网络调用');
 await fs.mkdir(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/goal-correction-segment',{recursive:true});await fs.writeFile((process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/goal-correction-segment')+'/test-results.json',JSON.stringify({passed,failed,network,fixtureHash:expectedHash,rows},null,2));
}
console.log(`RESULT ${passed}通过 / ${failed}失败；夹具内存与磁盘不变；零网络。`);if(failed)process.exitCode=1;
