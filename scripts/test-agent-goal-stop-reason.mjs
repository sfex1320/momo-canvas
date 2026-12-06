import assert from 'node:assert/strict';
import { isolateLocalGoalTemplates } from './qa/agent-test-support.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let network=0;globalThis.fetch=()=>{network++;throw Error('禁止网络');};
const mocks={
 goalDeliveryEvidence:'export const resolveAgentGoalDeliveryEvidence=()=>({});',goalDeliveryProtocol:'export const hasUnfinishedAgentGoalDelivery=()=>false,preserveUnfinishedAgentGoalDelivery=x=>x;',
 goalContinuationWindow:'export const agentGoalContinuationBounds=r=>({maxRawReceipts:100,maxCalls:r.limits.maxCalls}),agentGoalContinuationFailures=()=>[],assertAgentGoalContinuationDecision=()=>{},closeAgentGoalContinuationWindow=r=>r;',
 assetHandleRecovery:'export const agentAssetResolution=()=>({}),bindAgentAssetPreparedIntent=r=>r,finishAgentAssetPreparedIntent=r=>r;',taskDisposition:'export const isAgentTaskDisposed=()=>false,agentTaskDispositionObservation=()=>({});',
 knownInvalidContentReview:'export const agentContentReviewHasPendingResult=()=>false;',imageRequestLedger:'export const agentCallsWithImageRequests=r=>r.planningCalls,agentCostWithImageRequests=()=>0;',
 goalPlan:'export const appendAgentGoalPlan=()=>[],freezeAgentGoalManifest=()=>[],verifyAgentGoalCompletion=()=>({ok:true});',reusedAssetEvidence:'export const bindReusedAssetReceipt=()=>{};',
 goalPreflight:'export const agentGoalReceiptHasPendingResult=(r,x)=>x.status==="unknown",agentGoalToolReceiptHasPendingResult=()=>false;',goalReadOutput:'export const assertAgentGoalReadOutputArgs=()=>{};',goalReworkEligibility:'export const agentGoalReworkEligible=()=>true;',executionScope:'export const agentAutomaticBatchScope=()=>({execution:[]});'
};
const built=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[resolve('src/core/agentRuntime/goalSupervisor.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'边界桩',setup(b){isolateLocalGoalTemplates(b);b.onResolve({filter:/^\./},a=>{const name=a.path.split('/').pop();if(mocks[name])return{path:name,namespace:'stub'};});b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);let passed=0,failed=0;
async function check(name,expected,setup){
 const c=new AbortController(),run={id:'run',revision:1,status:'paused',events:[],questions:[],tasks:[],planningCalls:0,limits:{maxCalls:10,maxCost:10,timeoutMs:1000,allowUnknownCost:false},goalSupervisor:{enabled:true,phase:'ready',round:0,maxRounds:5,receipts:[],toolReceipts:[],modelKey:'model',modelsSignature:'sig',manifestFrozen:true}};
 let current=run;const ports={get:()=>current,change:async fn=>{current=fn(current)},model:()=>({key:'model',signature:'sig',estimatedCost:0}),callModel:async()=>{throw Error('未配置模型桩')},observation:()=>({}),appendTasks:async()=>{},reworkTask:async()=>{},executeBatch:async()=>{},toolCatalog:()=>[]};
 setup(ports,run,c);try{await m.exports.runAgentGoalSupervisor(ports,c.signal);assert.equal(current.goalSupervisor.pauseReason,expected);passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.message);}
}
const err=()=>{throw Error('原目标、画布、对话或用户暂停状态变化')};
await check('准备异常正文含用户暂停','error',p=>p.beforeDecision=async()=>err());
await check('模型异常正文含用户暂停','error',p=>p.model=err);
await check('费用未知未授权','budget',p=>p.model=()=>({key:'model',signature:'sig',estimatedCost:null}));
await check('已中止','user',(_p,_r,c)=>c.abort());
await check('已取消','canceled',(_p,r,c)=>{r.status='canceled';c.abort()});
await check('模型调用结果未知','unknown',p=>p.callModel=async()=>err());
await check('证据预检中止','user',(p,_r,c)=>p.deliveryEvidence=async()=>{c.abort();throw Error('失败')});
await check('证据预检取消','canceled',(p,r,c)=>p.deliveryEvidence=async()=>{r.status='canceled';c.abort();throw Error('失败')});
await check('模型调用中止','user',(p,_r,c)=>p.callModel=async()=>{c.abort();throw Error('失败')});
await check('决策校验中止','user',(p,_r,c)=>{let n=0;p.deliveryEvidence=async()=>{if(++n===2){c.abort();throw Error('失败')}};p.callModel=async()=>JSON.stringify({action:'tool',summary:'工具',tool:'test',args:{}})});
await check('批次执行中止','user',(p,_r,c)=>{p.callModel=async()=>JSON.stringify({action:'tool',summary:'工具',tool:'test',args:{}});p.executeTool=async()=>{c.abort();throw Error('失败')}});

await check('未知提交','unknown',(_p,r)=>r.goalSupervisor.receipts.push({status:'unknown',request:{system:''}}));
await check('轮数上限','budget',(_p,r)=>r.goalSupervisor.round=5);
await check('总时限','budget',(_p,r)=>r.elapsedMs=1000);
await check('调用预算','budget',(_p,r)=>r.planningCalls=10);
await check('准备blocked含用户','error',p=>p.beforeDecision=async()=>({blocked:true,reason:'用户暂停状态变化'}));
await check('准备blocked未知','unknown',p=>p.beforeDecision=async()=>({blocked:true,reason:'结果未知'}));
await check('准备blocked预算','budget',p=>p.beforeDecision=async()=>({blocked:true,reason:'预算上限'}));
for(const [name,result,expected] of [['工具确认',{kind:'confirm',prompt:'继续？'},'user'],['工具阻断含用户',{kind:'blocked',reason:'用户暂停状态变化'},'error'],['工具阻断未知',{kind:'blocked',reason:'结果未知'},'unknown']])await check(name,expected,p=>{p.callModel=async()=>JSON.stringify({action:'tool',summary:'工具',tool:'test',args:{}});p.executeTool=async()=>result;});
assert.equal(network,0);console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
