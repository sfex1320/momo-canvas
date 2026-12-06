const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实run7仅内存组装；执行原宿主与审核器，禁网且不读取真实媒体。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let passed=0,failed=0,network=0;
const deny=()=>{network++;throw Error('禁止网络/真实模型');};
globalThis.fetch=deny;
for(const name of ['node:http','node:https']){require(name).request=deny;require(name).get=deny;}
require('node:net').Socket.prototype.connect=deny;require('node:tls').connect=deny;
const check=async(name,fn)=>{try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.stack);}};
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run7-review.json");
const fixtureBytes=readAgentFixtureSync(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const saved=JSON.parse(fixtureBytes).v1.find(r=>r.id==='agent_K3uFDk_8yU44o4');assert.ok(saved);
const hostDir=resolve('src/core/agentRuntime'),mocks={
 './store':'export const getAgentRun=()=>{throw Error("禁止真实Store")};export const changeAgentRun=async()=>{throw Error("禁止真实写入")};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 // 仅将宿主指纹变为可读JSON，以断言真实reviewKey的上下文版本及幂等行为。
 './models':'export const agentFingerprint=JSON.stringify;export const exactAgentModel=()=>{throw Error("禁止真实选模")};',
 // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
 './psdExportHost': `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/boardStore':'export const useBoard={getState:()=>({activeId:"",nodes:[]})};',
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:""})};',
 '../stores/settingsStore':'export const useSettings={getState:()=>({settings:{comfy:{host:""}}})};export const resolveModelCard=()=>{throw Error("禁止真实选模")};',
 '../services/assetFiles':'export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error("禁止真实文件读取")};export const assetToDataUrl=async()=>{throw Error("禁止真实图片读取")};',
 '../services/llm':'export const chatStream=async()=>{throw Error("禁止真实模型")};',
 '../modelMeta':'export const chatCaps=()=>({vision:true});',
 '../pricing':'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',
 '../imageInfo':'export const imageDims=async()=>({w:1,h:1});',
 '../services/comfy':'export const pingComfy=async()=>{throw Error("禁止真实网络")};export const queryComfyJob=async()=>{throw Error("禁止真实网络")};',
 './multiStepParts':"export const inspectAgentPartsFile=()=>{throw Error('本旧测试未开放多阶段拆件文件检查');};export const inspectAgentParts=inspectAgentPartsFile;export const agentPartsSelectionSignature=inspectAgentPartsFile;export const prepareAgentParts=inspectAgentPartsFile;export const runAgentParts=inspectAgentPartsFile;export const agentPartsFileSha256=inspectAgentPartsFile;",
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 本图片审核事实专项不执行音频或人工步骤；意外进入该边界应明确失败。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
};
const byPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`export * from './src/core/agentRuntime/goalLifecycleHost.ts';export * from './src/core/agentRuntime/goalQuality.ts';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网宿主边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(path)&&(!path.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const signal=new AbortController().signal;
function fixture(){
 let run=structuredClone(saved);
 const task=run.tasks.find(t=>t.id==='illustration'),attempt=task.attempts.at(-1),old=run.goalLifecycle.reviews[0];
 const asset={id:task.outputAssetIds[0],kind:'image',name:'内存插画',path:'G:/review-facts-memory.png',boardId:run.boardId,agentRun:{runId:run.id,taskId:task.id,attemptId:attempt.id}};
 const assets=[asset],requests=[],bytes=new Uint8Array([0,0,0]);
 const ports={get:()=>run,change:async(_id,update)=>{const before=run,next=update(structuredClone(run));api.validateAgentGoalLifecycle(next);api.assertAgentGoalLifecycleTransition(before,next);run=next;},list:()=>[run],load:async()=>{},assets:()=>assets,
  source:(_r,t)=>t.id===task.id?old.sourceSnapshot:t.outputFingerprint,
  readUpstreamText:()=>{throw Error('run7没有上游正文');},
  readBytes:async path=>{assert.equal(path,asset.path);return bytes;},dataUrl:async path=>{assert.equal(path,asset.path);return 'data:image/png;base64,AAAA';},dimensions:async()=>({w:1,h:1}),
  model:()=>({card:{id:'stub',model:'vision',protocol:'openai'},vision:true,estimate:0}),
  callChat:async(_card,messages,options)=>{const user=JSON.parse(messages[0].text);requests.push({user,system:options.system});return{text:JSON.stringify({status:'PASS',findings:user.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'隔离回执，仅验证审核链路，不代表真实视觉验收',artifactIds:user.artifacts.map(a=>a.id)}))})};},
  rework:async()=>{throw Error('不应返工');},continueGoal:async()=>{throw Error('不应续跑');},queryOriginal:async()=> 'unverified',recoverOriginal:async()=>{throw Error('不应恢复');},layoutVerified:()=>false,
 };
 return{get run(){return run;},task,attempt,old,asset,assets,requests,ports,host:api.createAgentGoalLifecycleHost(ports)};
}
await check('真实run7插画审核含程序事实：本attempt一张、run仅一项图片任务一张',async()=>{
 const f=fixture(),history=structuredClone(f.run.goalLifecycle.reviews),goal=f.run.goal,taskGoal=f.task.goal;
 const result=await f.host.prepareAgentGoalLifecycle(f.run.id,signal);
 assert.equal(result.blocked,false);assert.equal(f.requests.length,1);
 const q=f.requests[0].user;
 assert.deepEqual(q.programFacts,{currentAttempt:{taskId:'illustration',attemptId:f.attempt.id,imageCount:1,videoCount:0},runAdoptedOutputs:[{taskId:'illustration',kind:'image',count:1,parameters:{configured:{size:'default',modelId:'codex-membership::codex-image',count:1},requests:[],outputs:[{assetId:f.asset.id,width:1,height:1}]}}]});
 assert.equal(q.programFacts.currentAttempt.imageCount,q.artifacts.filter(a=>a.kind==='image').length);
 assert.equal(q.originalGoal,goal);assert.equal(q.taskGoal,taskGoal);assert.deepEqual(q.criteria.map(c=>c.id),['req-extra-3','req-extra-4','req-extra-5','req-extra-6','req-extra-7']);
 assert.deepEqual(q.upstream,[]);assert.deepEqual(q.upstreamOmitted,[]);assert.deepEqual(f.run.goalLifecycle.reviews.slice(0,history.length),history);
});
await check('实际chatStream收到数量真源及静态动作可PASS/FAIL的规则',async()=>{
 const f=fixture();await f.host.prepareAgentGoalLifecycle(f.run.id,signal);const s=f.requests[0].system;
 assert.match(s,/数量.*是否仅生成N张.*programFacts.*为准/);assert.match(s,/不推测未提供的生成历史/);
 assert.match(s,/静态图片.*动作.*动态.*驶来.*奔跑.*飘落/);assert.match(s,/可见姿态、朝向、动势.*PASS.*FAIL/);
 assert.match(s,/声音、时间先后、真实运动过程.*静态画面.*UNVERIFIED/);assert.match(s,/证据不足.*UNVERIFIED/);
 assert.doesNotMatch(s,/动态\/声音要求一律UNVERIFIED/);
});
await check('图片key上下文4使旧回执后仅新审一次，重建Host仍幂等且历史不改写',async()=>{
 const f=fixture(),history=structuredClone(f.run.goalLifecycle.reviews);
 await f.host.prepareAgentGoalLifecycle(f.run.id,signal);const receipt=f.run.goalLifecycle.reviews.at(-1);
 assert.equal(JSON.parse(receipt.key).reviewContext,4);assert.notEqual(receipt.key,history[0].key);
 await f.host.prepareAgentGoalLifecycle(f.run.id,signal);
 await api.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle(f.run.id,signal);
 assert.equal(f.requests.length,1);assert.equal(f.run.goalLifecycle.reviews.length,history.length+1);assert.deepEqual(f.run.goalLifecycle.reviews.slice(0,history.length),history);
});
await check('数量只取当前采用资产与账本，不取请求数量、模型自述或旧attempt',async()=>{
 const f=fixture();f.task.data.count=120;f.task.quality.push({rule:'数量自述',passed:true,evidence:'模型声称生成999张'});
 const extraTask=(id,kind,ids,status='done')=>({...structuredClone(f.task),id,nodeId:id,kind,outputFingerprint:id,outputAssetIds:ids,attempts:[{id:id+'-attempt',status,signature:id,outputFingerprint:id,assetIds:ids}],status:status==='done'?'succeeded':'failed'});
 const video=extraTask('video','videoGen',['v1','v2','deleted','other-run','other-task','old-attempt','other-board','not-in-attempt']);
 video.attempts[0].assetIds=video.attempts[0].assetIds.filter(id=>id!=='not-in-attempt');
 f.run.tasks.push(video,extraTask('empty','imageGen',[]),extraTask('failed','imageGen',['failed-output'],'failed'),extraTask('text','prompt',[]));
 const media=(id,overrides={})=>({...f.asset,id,kind:'video',agentRun:{runId:f.run.id,taskId:'video',attemptId:'video-attempt'},...overrides});
 f.assets.push(media('v1'),media('v2'),media('deleted',{deletedAt:1}),media('other-run',{agentRun:{runId:'elsewhere',taskId:'video',attemptId:'video-attempt'}}),media('other-task',{agentRun:{runId:f.run.id,taskId:'elsewhere',attemptId:'video-attempt'}}),media('old-attempt',{agentRun:{runId:f.run.id,taskId:'video',attemptId:'old'}}),media('other-board',{boardId:'elsewhere'}),media('not-in-attempt'),media('not-in-task'));
 const oldAsset={...f.asset,id:'old-image'};f.task.attempts.unshift({...structuredClone(f.attempt),id:'old-image-attempt',assetIds:['old-image']});f.assets.push(oldAsset);
 await f.host.prepareAgentGoalLifecycle(f.run.id,signal);
 assert.deepEqual(f.requests[0].user.programFacts,{currentAttempt:{taskId:'illustration',attemptId:f.attempt.id,imageCount:1,videoCount:0},runAdoptedOutputs:[{taskId:'illustration',kind:'image',count:1,parameters:{configured:{size:'default',modelId:'codex-membership::codex-image',count:120},requests:[],outputs:[{assetId:f.asset.id,width:1,height:1}]}},{taskId:'video',kind:'video',count:2},{taskId:'empty',kind:'image',count:0,parameters:{configured:{size:'default',modelId:'codex-membership::codex-image',count:120},requests:[]}},{taskId:'failed',kind:'image',count:0,parameters:{configured:{size:'default',modelId:'codex-membership::codex-image',count:120},requests:[]}}]});
});
await check('未结算旧调用仍阻止新审核，不借上下文升级重发',async()=>{
 const f=fixture();delete f.old.report;
 const result=await f.host.prepareAgentGoalLifecycle(f.run.id,signal);assert.equal(result.blocked,true);assert.equal(f.requests.length,0);assert.equal(f.run.goalLifecycle.reviews.length,1);
});
await check('审核请求透传程序事实并保持PASS/FAIL/UNVERIFIED解析与修复范围',async()=>{
 const f=fixture(),programFacts={currentAttempt:{taskId:f.task.id,attemptId:f.attempt.id,imageCount:1,videoCount:0},runAdoptedOutputs:[{taskId:f.task.id,kind:'image',count:1}]};
 const artifact={id:f.asset.id,assetId:f.asset.id,kind:'image',runId:f.run.id,boardId:f.run.boardId,taskId:f.task.id,attemptId:f.attempt.id,revision:f.run.revision,attemptSignature:f.attempt.signature,sourceSignature:f.attempt.outputFingerprint};
 for(const status of ['PASS','FAIL','UNVERIFIED']){
  let request;
  const report=await api.reviewGoalTaskQuality({run:f.run,taskId:f.task.id,artifacts:[artifact],programFacts,signal},{readCurrentSource:async()=>f.old.sourceSnapshot,inspectTechnical:async()=>[],loadImage:async()=>({dataUrl:'data:image/png;base64,AAAA'}),visualReview:async q=>{request=q;return{status,findings:q.criteria.map(c=>({criterion:c.id,status,evidence:'隔离证据',artifactIds:[artifact.id],...(status==='FAIL'?{suggestion:'局部修复',fixScope:'local'}:{})}))}}});
  assert.deepEqual(request.programFacts,programFacts);assert.equal(report.verdict,status);if(status==='FAIL'){assert.equal(report.repair,'content-rework');assert.equal(report.findings.at(-1).fixScope,'local');}
 }
});
await check('视频仍走无完整观察端口分支，静态动作规则不放行视频',async()=>{
 const f=fixture();f.task.kind='videoGen';let visualCalls=0;
 const artifact={id:f.asset.id,assetId:f.asset.id,kind:'video',runId:f.run.id,boardId:f.run.boardId,taskId:f.task.id,attemptId:f.attempt.id,revision:f.run.revision,attemptSignature:f.attempt.signature,sourceSignature:f.attempt.outputFingerprint};
 const report=await api.reviewGoalTaskQuality({run:f.run,taskId:f.task.id,artifacts:[artifact],signal},{readCurrentSource:async()=>f.old.sourceSnapshot,inspectTechnical:async()=>[],visualReview:async()=>{visualCalls++;throw Error('视频不得走静态图片审核');}});
 assert.equal(visualCalls,0);assert.equal(report.verdict,'UNVERIFIED');assert.match(report.findings.at(-1).evidence,/离散图片不代表完整视频动态或音轨审核/);
});
await check('夹具逐字节不变且网络调用为零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(fixtureBytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
