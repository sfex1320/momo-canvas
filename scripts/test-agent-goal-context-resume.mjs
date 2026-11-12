// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const {withAgentSignatureMock,agentEvidenceDir}=await import('file:///'+process.cwd().replaceAll('\\','/')+'/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),req=createRequire(path.join(root,'package.json')),{build}=createRequire(req.resolve('vite/package.json'))('esbuild'),dir=agentEvidenceDir('context-resume');
let networkRequests=0;const oldFetch=globalThis.fetch;globalThis.fetch=async()=>{networkRequests++;throw Error('禁止网络或真实模型');};
const sourceFixture=JSON.parse(await fs.readFile(path.join(root,'scripts/fixtures/goal-read-output-preflight.json'),'utf8')).run;
const key='fixture-local::resume-text',modelsSignature='fixture-resume-models-v1';
// 在内存中制造超长的已拒绝回包，不保存历史请求/生产源码快照，不冒充旧61890字符原请求。
const invalidResponse=JSON.stringify({action:'complete',summary:'这段已拒绝的旧回包必须原样留在账本。'.repeat(4000),coverage:[]});
assert(invalidResponse.length>=65000);
const mocks=withAgentSignatureMock({
 runtime:`export const withAgentGoalRunOwnership=async(id,signal,fn)=>{const h=globalThis.__contextResume;h.ownershipIds.push(id);return fn(signal)};export const appendAgentGoalTasks=async()=>{globalThis.__contextResume.dagCalls++;throw Error('禁止新增任务')};export const reworkAgentGoalTask=appendAgentGoalTasks;export const startAgentGoalBatch=appendAgentGoalTasks;`,
 models:`export {agentFingerprint} from ${JSON.stringify(path.join(root,'src/core/agentRuntime/fingerprint.ts'))};export const exactAgentModel=()=>globalThis.__contextResume.card;export const agentModelsSignature=()=>globalThis.__contextResume.run.goalSupervisor.modelsSignature;export const agentModelRegistry=()=>[{key:globalThis.__contextResume.run.goalSupervisor.modelKey,role:'chat'}];export const agentPlanningModelContext=()=>({models:[]});export const safeAgentText=(s,max)=>s.slice(0,max);`,
 store:`export const useAgentRuns={getState:()=>({loaded:true,runs:[globalThis.__contextResume.run]})};export const getAgentRun=id=>{const h=globalThis.__contextResume;if(id!==h.run.id)throw Error('禁止新建或切换目标');return h.run};export const loadAgentRuns=async()=>{};export const changeAgentRun=async(id,fn)=>{const h=globalThis.__contextResume;if(id!==h.run.id)throw Error('禁止写其它目标');return h.change(fn)};`,
 boardStore:`export const useBoard={getState:()=>({loaded:true,activeId:globalThis.__contextResume.run.boardId,nodes:globalThis.__contextResume.nodes,edges:[]})};`,
 agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__contextResume.run.conversationId,modelId:globalThis.__contextResume.run.goalSupervisor.modelKey})};`,
 assetStore:`export const useAssets={getState:()=>({loaded:true,items:[],trash:[]})};`,
 skillStore:`export const useSkills={getState:()=>({skills:[]})};`,comfyStore:`export const useComfy={getState:()=>({templates:[]})};`,
 capability:`export const agentToolCatalog=()=>[];export const agentGoalToolCatalog=agentToolCatalog;export const getCapability=id=>agentToolCatalog().find(c=>c.id===id);export const executeCapability=async()=>{globalThis.__contextResume.toolCalls++;throw Error('禁止工具执行')};`,
 llm:`export const chatStream=async(card,messages,options)=>{const h=globalThis.__contextResume;h.calls.push({card,messages,options});if(h.calls.length>1)throw Error('本测试只允许一次新模型桩调用');return{text:JSON.stringify({action:'wait',summary:'同一原目标已成功续接',question:{id:'resume-hold',text:'隔离验收完成后由用户继续',options:['稍后继续'],requirementChange:false}})}};`,
 bridge:`export const agentTaskNode=(_r,t)=>globalThis.__contextResume.nodes.find(n=>n.id===t.nodeId);export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;`,
 pricing:`export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,budget:`export const budgetGate=()=>({});`,
});
const legacySources=Object.fromEntries(['goalContext.ts','goalSupervisor.ts','goalSupervisorHost.ts','goalDeliveryProtocol.ts'].map(name=>[name,execFileSync('git',['show','948e1d76:src/core/agentRuntime/'+name],{cwd:root,encoding:'utf8',maxBuffer:2*1024*1024})]));
async function load(baseline){
 const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,contents:"export * from './src/core/agentRuntime/goalSupervisorHost';export * from './src/core/agentRuntime/goalSupervisor';export * from './src/core/agentRuntime/goalPlan';export {agentGoalHasPendingReceipt} from './src/core/agentRuntime/goalResume';export {agentCallsWithImageRequests,agentCostWithImageRequests} from './src/core/agentRuntime/imageRequestLedger';"},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'仅隔离外部边界与内存历史对照',setup(b){blockUncoveredMultiStage(b);
 b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.ts$/,'');if(mocks[name])return{path:name,namespace:'boundary'};});
 b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:root}));
 if(baseline)b.onLoad({filter:/[\\/]goal(?:Context|Supervisor|SupervisorHost|DeliveryProtocol)\.ts$/},a=>{const contents=legacySources[path.basename(a.path)];return contents?{contents,loader:'ts',resolveDir:path.dirname(a.path)}:undefined;});
 }}]});const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,req);return module.exports;
}
function harness(api){
 const run=structuredClone(sourceFixture);Object.assign(run,{id:'fixture-resume-run',goal:'读取并保留当前固定文字原稿。',planningCalls:6,planningReceipts:[],events:[],limits:{...run.limits,maxCalls:20},elapsedMs:1234});
 run.tasks=run.tasks.map(t=>({...t,nodeId:run.id+'_'+t.id,data:{...t.data,modelId:key},attempts:t.attempts.map(a=>({...a,model:key}))}));
 run.goalSupervisor=api.createAgentGoalState(run.goal,key,modelsSignature,1);
 Object.assign(run.goalSupervisor,{phase:'stopped',pauseReason:'error',autoResume:false,round:4,manifestFrozen:true,stopReason:'总控上下文 61890 字超过有界读取上限（60000）：decisionFeedback 65000',receipts:[{id:'old-invalid',round:4,status:'invalid',model:key,estimatedCost:0,startedAt:2,finishedAt:3,error:'旧complete没有逐项覆盖原目标，原决定未采用',responseText:invalidResponse,request:{system:'MOMO_GOAL_DECISION_PROTOCOL:2\n固定旧协议',user:JSON.stringify({originalGoal:run.goal})}}]});
 run.events=[{id:'old-context-stop',at:4,type:'goal-supervisor',message:run.goalSupervisor.stopReason}];
 const h=globalThis.__contextResume={run,nodes:run.tasks.map(t=>({id:t.nodeId,type:t.kind,position:{x:0,y:0},data:{name:t.goal,result:t.attempts.at(-1).textOutput,inputSignature:t.inputSignature}})),card:{id:'fixture-local',model:'resume-text',protocol:'ollama',baseUrl:'http://127.0.0.1:11434'},calls:[],ownershipIds:[],dagCalls:0,toolCalls:0,change:async fn=>{const before=h.run,next=fn(structuredClone(before));api.validateAgentGoalRun(next);api.assertAgentGoalTransition(before.goalSupervisor,next.goalSupervisor);h.run=next;return next;}};
 api.validateAgentGoalRun(run);assert.equal(api.agentGoalHasPendingReceipt(run),false);return h;
}
const legacy=await load(true),old=harness(legacy),oldBefore=structuredClone(old.run);
await legacy.resumeAgentPersistentGoal(old.run.id);
assert.equal(old.calls.length,0,'基线超限停止不得发出新模型调用');assert.equal(old.run.goalSupervisor.phase,'stopped');assert.match(old.run.goalSupervisor.stopReason,/总控上下文.*60000/);assert.equal(old.run.planningCalls,oldBefore.planningCalls);assert.equal(old.run.goalSupervisor.round,oldBefore.goalSupervisor.round);assert.deepEqual(old.run.goalSupervisor.receipts,oldBefore.goalSupervisor.receipts);
const api=await load(false),current=harness(api),before=structuredClone(current.run),callsBefore=api.agentCallsWithImageRequests(before),costBefore=api.agentCostWithImageRequests(before);
await api.resumeAgentPersistentGoal(current.run.id);
assert.equal(current.calls.length,1);assert.equal(current.run.id,before.id);assert.equal(current.run.boardId,before.boardId);assert.equal(current.run.conversationId,before.conversationId);assert.equal(current.run.goal,before.goal);assert.equal(current.run.revision,before.revision);assert.deepEqual(current.run.tasks,before.tasks);assert.deepEqual(current.run.limits,before.limits);assert.deepEqual(current.run.goalSupervisor.deliverables,before.goalSupervisor.deliverables);assert.equal(current.run.goalSupervisor.modelsSignature,before.goalSupervisor.modelsSignature);assert.equal(current.run.goalSupervisor.modelKey,before.goalSupervisor.modelKey);
assert.equal(current.run.planningCalls,before.planningCalls+1);assert.equal(current.run.goalSupervisor.round,before.goalSupervisor.round+1);assert.equal(api.agentCallsWithImageRequests(current.run),callsBefore+1);assert.equal(api.agentCostWithImageRequests(current.run),costBefore);assert(current.run.elapsedMs>=before.elapsedMs);assert(current.run.elapsedMs<before.limits.timeoutMs);
assert.deepEqual(current.run.goalSupervisor.receipts.slice(0,before.goalSupervisor.receipts.length),before.goalSupervisor.receipts);assert.equal(current.run.goalSupervisor.receipts.at(-1).status,'accepted');assert.equal(current.run.goalSupervisor.phase,'waiting_user');assert.equal(current.run.status,'waiting_approval');assert.equal(current.run.goalSupervisor.question.requirementChange,false);assert.deepEqual(current.ownershipIds,[before.id,before.id]);assert.equal(current.dagCalls,0);assert.equal(current.toolCalls,0);assert.equal(networkRequests,0);
const request=current.calls[0].messages[0].text,context=JSON.parse(request),feedback=context.decisionFeedback.lastRejected;
assert(request.length<=60000);assert(context._momoContextView?.level>=1);assert.equal(feedback.error+(feedback.errorSuffix??''),before.goalSupervisor.receipts[0].error);assert.equal(feedback.responseCharacters,invalidResponse.length);assert(invalidResponse.startsWith(feedback.responsePrefix));assert(invalidResponse.endsWith(feedback.responseSuffix));assert(feedback.responsePrefix.length+feedback.responseSuffix.length<invalidResponse.length);assert.equal(context.originalGoal,before.goal);
const result={baseline:'948e1d76',fixtureKind:'generated-deterministic-resume-stress',historicalRunRestored:false,oldStopText:'61890',invalidResponseCharacters:invalidResponse.length,baselineModelCalls:old.calls.length,baselineStopReason:old.run.goalSupervisor.stopReason,currentModelCalls:current.calls.length,currentRequestCharacters:request.length,compressionLevel:context._momoContextView.level,planningCalls:{before:before.planningCalls,after:current.run.planningCalls},rounds:{before:before.goalSupervisor.round,after:current.run.goalSupervisor.round},phase:current.run.goalSupervisor.phase,originalReceiptsUnchanged:true,originalTasksUnchanged:true,budgetUnchanged:true,dagCalls:current.dagCalls,toolCalls:current.toolCalls,networkRequests,actualAppCalls:0,actualModelCalls:0,pass:1,fail:0};
await fs.writeFile(path.join(dir,'results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));delete globalThis.__contextResume;globalThis.fetch=oldFetch;
