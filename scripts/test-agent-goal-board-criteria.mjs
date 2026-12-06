const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实生命周期与交付门；夹具只读，文件/模型使用内存桩并禁网。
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
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-board-criterion.json");
const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),fixtureBytes=readAgentFixtureSync(fixturePath);
assert.equal(hash(fixtureBytes),'6f1fce08ab0166082fc1f5c1fd5e83d81682d5349929d4a7ff15b7bf5b9e368c');
const savedRun=JSON.parse(fixtureBytes).v1.find(r=>r.id==='agent_sbAQb1MaKJujK6');assert.ok(savedRun);
const hostDir=resolve('src/core/agentRuntime'),mocks={
 './store':'export const getAgentRun=()=>{throw Error("禁止真实Store")};export const changeAgentRun=async()=>{throw Error("禁止真实写入")};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 './models':'export {agentFingerprint} from "./fingerprint";export const exactAgentModel=()=>{throw Error("禁止真实选模")};',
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
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 本图片审核专项不执行音频或人工步骤；意外进入该边界应明确失败。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './multiStepParts':'export const inspectAgentPartsFile=async()=>{throw Error("本测试未开放拆件导出检查")};',
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
};
const byPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`export * from './src/core/agentRuntime/goalLifecycleHost.ts';export * from './src/core/agentRuntime/goalPlan.ts';export * from './src/core/agentRuntime/goalDeliveryEvidence.ts';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网宿主边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(path)&&(!path.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const signal=new AbortController().signal,taskCriteria=['req-extra-4','req-extra-5','req-extra-6','req-extra-7'];
function fixture(){
 let run=structuredClone(savedRun);
 const task=run.tasks.find(t=>t.id==='illustration'),attempt=task.attempts.at(-1),old=run.goalLifecycle.reviews.find(r=>r.taskId===task.id);
 const asset={id:task.outputAssetIds[0],kind:'image',name:'内存插画',path:'G:/fixture-board-criteria.png',boardId:run.boardId,agentRun:{runId:run.id,taskId:task.id,attemptId:attempt.id}};
 const requests=[],bytes=new Uint8Array([0,0,0]);let assets=[asset],missingFile=false;
 const ports={get:()=>run,change:async(_id,update)=>{const before=run,next=update(structuredClone(run));api.validateAgentGoalLifecycle(next);api.assertAgentGoalLifecycleTransition(before,next);run=next;},list:()=>[run],load:async()=>{},assets:()=>assets,
  source:(_r,t)=>t.id===task.id?old.sourceSnapshot:t.outputFingerprint,
  readUpstreamText:(_r,t)=>({text:t.data.text,outputFingerprint:t.outputFingerprint}),
  readBytes:async path=>{assert.equal(path,asset.path);return missingFile?new Uint8Array():bytes;},dataUrl:async path=>{assert.equal(path,asset.path);return 'data:image/png;base64,AAAA';},dimensions:async()=>({w:1,h:1}),
  model:()=>({card:{id:'stub',model:'vision',protocol:'openai'},vision:true,estimate:0}),
  callChat:async(_card,messages)=>{const q=JSON.parse(messages[0].text);requests.push(q);return{text:JSON.stringify({status:'PASS',findings:q.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'隔离审核桩，不代表真实视觉验收',artifactIds:q.artifacts.map(a=>a.id)}))})};},
  rework:async()=>{throw Error('不应返工');},continueGoal:async()=>{throw Error('不应续跑');},queryOriginal:async()=> 'unverified',recoverOriginal:async()=>{throw Error('不应恢复');},layoutVerified:()=>false,
 };
 return{get run(){return run;},host:api.createAgentGoalLifecycleHost(ports),requests,asset,ports,
  coverage:()=>run.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:['illustration'],evidence:'当前任务登记产物'})),
  imageOnly:()=>{run.goalSupervisor.deliverables=run.goalSupervisor.deliverables.filter(d=>d.kind==='image');},
  noAssets:()=>{assets=[];},missingFile:()=>{missingFile=true;},
 };
}
const criteria=q=>q.criteria.map(c=>c.id).sort();
await check('真实run5首轮审核只含四条逐图要求，原文/上游/旧记录保持',async()=>{
 const f=fixture(),history=structuredClone(f.run.goalLifecycle.reviews),goal=f.run.goal,taskGoal=f.run.tasks.find(t=>t.id==='illustration').goal;
 const result=await f.host.prepareAgentGoalLifecycle(f.run.id,signal);
 assert.equal(f.requests.length,1);assert.deepEqual(criteria(f.requests[0]),taskCriteria);assert.equal(result.blocked,false);
 assert.equal(f.requests[0].originalGoal,goal);assert.equal(f.requests[0].taskGoal,taskGoal);
 assert.equal(f.requests[0].upstream[0].text,f.run.tasks.find(t=>t.id==='brief').data.text);
 assert.deepEqual(f.run.goalLifecycle.reviews.slice(0,history.length),history);
 await f.host.prepareAgentGoalLifecycle(f.run.id,signal);assert.equal(f.requests.length,1,'新criteria审核保持幂等');
});
await check('正式清单保留board数量/类型/任务归属，审核与交付key同样排除board',async()=>{
 const f=fixture();await f.host.prepareAgentGoalLifecycle(f.run.id,signal);
 const result=await f.host.verifyAgentGoalDelivery(f.run.id,f.coverage(),signal),r=f.run.goalLifecycle.manifest.requirements.find(r=>r.id==='req-extra-3');
 assert.deepEqual(r,{id:'req-extra-3',description:'在当前画布生成且仅生成一张深夜旧书店橱窗插画',source:'在当前画布生成且仅生成1张插画：深夜旧书店橱窗中',taskIds:['illustration'],kind:'image',minCount:1,requireFile:true,requireQuality:false});
 assert.ok(f.run.goalLifecycle.manifest.requirements.filter(r=>taskCriteria.includes(r.id)).every(r=>r.requireQuality));
 assert.equal(f.requests.length,1,'正式审核命中首轮同一criteria key');
 assert.equal(result.report.items.find(i=>i.requirement.id==='req-extra-4').status,'PASS','交付key须匹配过滤后的审核key');
 assert.equal(result.report.items.find(i=>i.requirement.id==='req-extra-3').status,'PASS');
 assert.equal(result.ok,false,'夹具没有实际排版回执，仍拒绝完整交付');
});
await check('task及缺省scope仍进入审核，scope变化自然产生新key且历史不改写',async()=>{
 const f=fixture();f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').scope='task';
 await f.host.prepareAgentGoalLifecycle(f.run.id,signal);assert.deepEqual(criteria(f.requests[0]),['req-extra-3',...taskCriteria]);
 const before=structuredClone(f.run.goalLifecycle.reviews),key=before.at(-1).key;
 f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').scope='board';
 await f.host.prepareAgentGoalLifecycle(f.run.id,signal);assert.equal(f.requests.length,2);assert.deepEqual(criteria(f.requests[1]),taskCriteria);
 assert.notEqual(f.run.goalLifecycle.reviews.at(-1).key,key);assert.deepEqual(f.run.goalLifecycle.reviews.slice(0,before.length),before);
 const legacy=fixture();delete legacy.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').scope;
 await legacy.host.prepareAgentGoalLifecycle(legacy.run.id,signal);assert.deepEqual(criteria(legacy.requests[0]),['req-extra-3',...taskCriteria]);
});
await check('仅board要求仍核对产物和文件，不发起逐图审核',async()=>{
 const f=fixture();f.run.goalSupervisor.deliverables=f.run.goalSupervisor.deliverables.filter(d=>d.id==='req-extra-3');
 assert.equal((await f.host.verifyAgentGoalDelivery(f.run.id,f.coverage(),signal)).ok,true);assert.equal(f.requests.length,0);
 f.missingFile();const result=await f.host.verifyAgentGoalDelivery(f.run.id,f.coverage(),signal);
 assert.equal(result.ok,false);assert.ok(result.report.items[0].issues.some(i=>i.code==='missing-file'));
});
await check('board交付要求缺产物或不足minCount仍拒绝',async()=>{
 for(const missing of [true,false]){
  const f=fixture();f.imageOnly();if(missing)f.noAssets();else f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').minCount=2;
  const result=await f.host.verifyAgentGoalDelivery(f.run.id,f.coverage(),signal),row=result.report.items.find(i=>i.requirement.id==='req-extra-3');
  assert.equal(result.ok,false);assert.ok(row.issues.some(i=>i.code==='missing-artifact'));assert.equal(row.requirement.requireQuality,false);
 }
});
await check('verifyAgentGoalCompletion保留board覆盖、成功任务及最低数量核对',()=>{
 const f=fixture();f.imageOnly();const coverage=f.coverage();assert.equal(api.verifyAgentGoalCompletion(f.run,coverage).ok,true);
 assert.equal(api.verifyAgentGoalCompletion(f.run,coverage.filter(c=>c.deliverableId!=='req-extra-3')).ok,false);
 f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').minCount=2;assert.equal(api.verifyAgentGoalCompletion(f.run,coverage).ok,false);
 f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').minCount=1;f.run.tasks.find(t=>t.id==='illustration').status='failed';assert.equal(api.verifyAgentGoalCompletion(f.run,coverage).ok,false);
});
await check('完整证据包保留board行，缺证据/缺逐项判断/不足最低数量仍拒绝',async()=>{
 const f=fixture();f.imageOnly();await f.host.prepareAgentGoalLifecycle(f.run.id,signal);
 const t=f.run.tasks.find(t=>t.id==='illustration'),a=t.attempts.at(-1),ctx={boardId:f.run.boardId,conversationId:f.run.conversationId,nodes:[],edges:[],assets:[f.asset],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{[f.asset.id]:'stub-bytes'},reuseSourceHashes:{},taskSources:{[t.id]:{input:a.signature,output:a.outputFingerprint,lifecycleSource:f.ports.source(f.run,t)}}};
 const packet=api.buildAgentGoalDeliveryEvidence(f.run,ctx),row=packet.rows.find(r=>r.id==='req-extra-3');
 assert.equal(row.scope,'board');assert.equal(row.minCount,1);assert.equal(row.effectiveMinCount,1);assert.equal(row.candidateIds.length,1);
 const decision=p=>({action:'complete',summary:'隔离证据映射',evidenceSchemaVersion:1,evidenceFingerprint:p.sourceFingerprint,assessments:Object.fromEntries(p.rows.map(r=>[r.id,{candidateIds:r.candidateIds,verdict:'supported',reason:'当前登记产物'}]))});
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,packet,packet,decision(packet)).ready,true);
 const missing=decision(packet);delete missing.assessments['req-extra-3'];assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,packet,packet,missing).ready,false);
 const noAsset=api.buildAgentGoalDeliveryEvidence(f.run,{...ctx,assets:[]});assert.equal(noAsset.rows.find(r=>r.id==='req-extra-3').candidateIds.length,0);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,noAsset,noAsset,decision(noAsset)).ready,false);
 f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-3').minCount=2;const two=api.buildAgentGoalDeliveryEvidence(f.run,ctx),result=api.resolveAgentGoalDeliveryEvidence(f.run,two,two,decision(two));assert.equal(result.ready,false);assert.ok(result.todo.some(s=>s.includes('req-extra-3')&&s.includes('数量不足2')));
});
await check('夹具哈希不变且网络调用为零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(fixtureBytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
