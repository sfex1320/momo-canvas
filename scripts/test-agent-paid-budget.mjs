// 真实统一调度器与图片请求记录；只替换模型执行，不发网络请求。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p19/paid/budget');await fs.mkdir(out,{recursive:true});
const compiled=await build({stdin:{contents:"export * from './src/core/agentRuntime/imageRequestLedger';export {createImageRequestError} from './src/core/imageRequestOutcome';export {scheduleAgentRun} from './src/core/agentRuntime/scheduler';export {assertAgentGoalTaskScope} from './src/core/agentRuntime/goalPlan';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent'});
const module={exports:{}};new Function('module','exports','require',compiled.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const cases=[];let requests=0;
async function test(name,fn){try{await fn();cases.push({name,passed:true});console.log('PASS '+name);}catch(e){cases.push({name,passed:false,error:String(e.stack??e)});console.log('FAIL '+name+': '+e.message);}}
const tasks=[['imageEdit',{operation:'outpaint',direction:'right',pixels:32,prompt:'延伸背景'}],['imageEdit',{operation:'inpaint',rect:{x:.1,y:.1,w:.3,h:.3},prompt:'换成蓝色'}],['imageEdit',{operation:'textEdit',rect:{x:.1,y:.1,w:.3,h:.3},oldText:'春日',newText:'秋日'}],['enhanceLocal',{engine:'model',target:'4k'}],['relight',{}],['multiAngle',{}]];
function fixture(kind,data,unknown=false){return{id:'paid-run',boardId:'paid-board',revision:1,goal:'离线付费测试',applied:true,questions:[],status:'running',authorization:{revision:1},limits:{maxCalls:12,maxCost:10,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:20000,allowUnknownCost:unknown},planningCalls:0,elapsedMs:0,events:[],tasks:[{id:'paid',nodeId:'paid-node',kind,data:{...data,modelId:'offline::image'},dependsOn:[],inputs:['source'],status:'pending',quality:[],outputAssetIds:[],attempts:[]}]};}
for(const[kind,data]of tasks){const name=kind+(data.operation?'.'+data.operation:data.engine?'.'+data.engine:'');
for(const scenario of['success','rejected','bad-output','unknown-cost','submitted-unknown'])await test(name+' '+scenario,async()=>{
let run=fixture(kind,data),calls=0,hooksSeen=false;
const ports={get:()=>run,change:async update=>{run=update(run);api.validateAgentImageRequests([run]);},inspect:async()=>({signature:'frozen-input',resource:'offline::image',estimatedCost:scenario==='unknown-cost'?null:1,subscription:false,model:'离线绘画模型'}),execute:async(_task,submit)=>{
calls++;const hooks=await submit();assert(hooks,'每项付费图片步骤必须取得原请求端口');hooksSeen=true;
const id=await hooks.beforeRequest({protocol:'openai',requestSha256:'a'.repeat(64),requestedImages:1});requests++;
if(scenario==='submitted-unknown'){await hooks.failed(id,'request-error');return{status:'unknown',outputs:[],error:'network timeout'};}
if(scenario==='rejected'){try{const error=api.createImageRequestError(400,JSON.stringify({error:{type:'invalid_request_error',code:'content_policy_violation',message:'content policy rejected'}}),'content_policy rejected');await hooks.failed(id,'provider-rejected',error);throw error;}catch(error){return{status:'failed',outputs:[],error:error.message,imageRequestError:error};}}
await hooks.received(id,1);await hooks.assets(id,['original-raw']);
return{status:'done',contentRejected:scenario==='bad-output',outputs:['derived-output.png'],assetIds:['edited-output'],outputFingerprint:'new-output',quality:[{rule:'paid-output',passed:scenario!=='bad-output',evidence:'独立输出检查桩'}]};
}};
await api.scheduleAgentRun(ports,new AbortController().signal);
const task=run.tasks[0];
if(scenario==='unknown-cost'){assert.equal(calls,0);assert.equal(task.status,'waiting_approval');assert.equal(task.attempts.length,0);return;}
assert(hooksSeen);assert.equal(calls,1,'付费图片失败也不能自动重投');assert.equal(task.attempts.length,1);
assert.equal(task.status,scenario==='success'?'succeeded':scenario==='rejected'?'failed':'needs_review');
assert.equal(task.attempts[0].imageRequests.length,1);
if(scenario==='success'){assert.deepEqual(task.outputAssetIds,['edited-output']);assert.deepEqual(task.attempts[0].assetIds,['edited-output'],'派生交付资产与原模型图分开保存');}
if(scenario==='submitted-unknown'){await api.scheduleAgentRun(ports,new AbortController().signal);assert.equal(calls,1);}
});}
await test('已授权未知价格保持null且只占一次原调用',async()=>{let run=fixture('imageEdit',{operation:'outpaint'},true);run.tasks[0].status='running';run.tasks[0].attempts.push({id:'attempt',status:'submitted',signature:'frozen',estimatedCost:null,startedAt:1});run=api.appendAgentImageRequest(run,'paid','attempt',{protocol:'openai',requestSha256:'b'.repeat(64),requestedImages:1,estimatedCost:null},'request');assert.equal(run.tasks[0].attempts[0].imageRequests[0].estimatedCost,null);assert.equal(api.agentCallsWithImageRequests(run),1);});
await test('明确禁止生图时全部付费图片任务沿原目标范围拒绝',()=>{for(const[kind,data]of tasks){assert.throws(()=>api.assertAgentGoalTaskScope({goal:'不要生图，只整理已有素材',questions:[]},[{kind,data}]),/禁止|不允许/);assert.throws(()=>api.assertAgentGoalTaskScope({goal:'整理素材',questions:[{answer:'不要生成图片'}]},[{kind,data}]),/禁止|不允许/);}assert.doesNotThrow(()=>api.assertAgentGoalTaskScope({goal:'不要生图，裁剪原图',questions:[]},[{kind:'imageEdit',data:{operation:'crop',aspect:'1:1'}}]));});
const summary={passed:cases.filter(c=>c.passed).length,failed:cases.filter(c=>!c.passed).length,simulatedRequests:requests,realNetworkRequests:0,cases};await fs.writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify({passed:summary.passed,failed:summary.failed}));if(summary.failed)process.exitCode=1;
