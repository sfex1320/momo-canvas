const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 只读真实run5；宿主文件/模型使用内存桩，禁止网络，不代表真实视觉验收。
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
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-evidence.json"),fixtureBytes=readAgentFixtureSync(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const saved=JSON.parse(fixtureBytes).v1.find(r=>r.id==='agent_sbAQb1MaKJujK6'),hostDir=resolve('src/core/agentRuntime');
const mocks={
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
 './multiStepParts':"export const inspectAgentPartsFile=()=>{throw Error('本旧测试未开放多阶段拆件文件检查');};export const inspectAgentParts=inspectAgentPartsFile;export const agentPartsSelectionSignature=inspectAgentPartsFile;export const prepareAgentParts=inspectAgentPartsFile;export const runAgentParts=inspectAgentPartsFile;export const agentPartsFileSha256=inspectAgentPartsFile;",
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 本图片证据专项不执行音频或人工步骤；意外进入该边界应明确失败。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
};
const byPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:['goalDeliveryEvidence','goalDeliveryProtocol','goalPlan','goalLifecycleHost','reusedAssetEvidence','fingerprint'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网宿主边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(path)&&(!path.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const goalRows=['full-goal','delivery','req-extra-1','req-extra-2','req-extra-9'],signal=new AbortController().signal;
const decision=p=>({action:'complete',summary:'隔离逐项支持判断',evidenceSchemaVersion:1,evidenceFingerprint:p.sourceFingerprint,assessments:Object.fromEntries(p.rows.map(row=>[row.id,{candidateIds:row.candidateIds,verdict:'supported',reason:'本项采用当前真实登记产物（隔离测试）'}]))});
function fixture(){
 const run=structuredClone(saved),task=run.tasks.find(t=>t.id==='illustration'),attempt=task.attempts.at(-1),review=run.goalLifecycle.reviews.at(-1);
 const asset={id:task.outputAssetIds[0],kind:'image',name:'内存插画',path:'G:/fixture-media-goal.png',boardId:run.boardId,agentRun:{runId:run.id,taskId:task.id,attemptId:attempt.id}};
 const layout=run.goalSupervisor.toolReceipts.filter(t=>t.tool==='canvas.arrange'&&t.args.operation==='apply').at(-1);
 const nodes=layout.result.data.receipt.nodePositions.map(p=>({id:p.id,type:run.tasks.find(t=>t.nodeId===p.id)?.kind??'note',data:{},position:{x:p.x,y:p.y},...(p.parentId?{parentId:p.parentId}:{})}));
 const ctx={boardId:run.boardId,conversationId:run.conversationId,nodes,edges:[],assets:[asset],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{[asset.id]:review.report.binding.artifacts[0].sha256},reuseSourceHashes:{},taskSources:{[task.id]:{input:attempt.signature,output:attempt.outputFingerprint,lifecycleSource:review.sourceSnapshot}}};
 return{run,ctx,task,attempt,review,asset,packet:()=>api.buildAgentGoalDeliveryEvidence(run,ctx)};
}
function hostFor(f){
 let run=f.run;const bytes=new Uint8Array([0,0,0]);let changedBytes=false;
 const ports={get:()=>run,change:async(_id,update)=>{const before=run,next=update(structuredClone(run));api.validateAgentGoalLifecycle(next);api.assertAgentGoalLifecycleTransition(before,next);run=next;},list:()=>[run],load:async()=>{},assets:()=>f.ctx.assets,
  source:(_r,t)=>f.ctx.taskSources[t.id]?.lifecycleSource??t.outputFingerprint,
  readUpstreamText:(_r,t)=>({text:t.data.text,outputFingerprint:t.outputFingerprint}),readBytes:async()=>changedBytes?new Uint8Array([1]):bytes,dataUrl:async()=> 'data:image/png;base64,AAAA',dimensions:async()=>({w:1,h:1}),
  reuseContext:()=>({boardId:run.boardId,conversationId:run.conversationId,nodes:f.ctx.nodes}),model:()=>({card:{id:'stub',model:'vision',protocol:'openai'},vision:true,estimate:0}),
  callChat:async(_card,messages)=>{const q=JSON.parse(messages[0].text);return{text:JSON.stringify({status:'PASS',findings:q.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'隔离审核桩，不代表真实视觉验收',artifactIds:q.artifacts.map(a=>a.id)}))})};},
  rework:deny,continueGoal:deny,queryOriginal:async()=> 'unverified',recoverOriginal:deny,layoutVerified:(r,l)=>api.verifyAgentGoalLayoutReceipt(r,l,{activeId:r.boardId,nodes:f.ctx.nodes,edges:[]}),
 };
 return{host:api.createAgentGoalLifecycleHost(ports),get run(){return run;},changeBytes:()=>{changedBytes=true;}};
}
await check('真实run5的五条goal/delivery均可选择已PASS插画，排版仍专属layout',()=>{
 const f=fixture(),p=f.packet(),media=p.candidates.find(c=>c.kind==='media');assert.ok(media?.currentSourceVerified);assert.equal(p.schemaVersion,1);
 for(const id of goalRows)assert.deepEqual(p.rows.find(r=>r.id===id).candidateIds,[media.id]);
 for(const row of p.rows.filter(r=>r.kind==='layout'))assert.ok(row.candidateIds.length&&row.candidateIds.every(id=>p.candidates.find(c=>c.id===id).kind==='layout'));
});
await check('真实run5全部14行supported后ready，结构完成验收无需追加文字任务',()=>{
 const f=fixture(),p=f.packet(),result=api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p));assert.equal(p.rows.length,14);assert.equal(result.ready,true,JSON.stringify(result));
 assert.deepEqual(api.verifyAgentGoalCompletion(f.run,result.coverage),{ok:true});assert.ok(result.coverage.filter(c=>goalRows.includes(c.deliverableId)).every(c=>c.taskIds.length===1&&c.taskIds[0]==='illustration'));
});
await check('真实生命周期Host完整交付门接受媒体覆盖，并仍核对实际字节',async()=>{
 const f=fixture(),p=f.packet(),mapped=api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p));assert.equal(mapped.ready,true);
 const h=hostFor(f),result=await h.host.verifyAgentGoalDelivery(f.run.id,mapped.coverage,signal);assert.equal(result.ok,true,JSON.stringify(result.report?.todo));result.assertCurrent();
 h.changeBytes();const stale=await h.host.verifyAgentGoalDelivery(f.run.id,mapped.coverage,signal);assert.equal(stale.ok,false,'字节变化不能沿用旧PASS');
});
await check('来源未核验、缺字节哈希、生命周期源变化或跨run资产均不可用',()=>{
 for(const mutate of [f=>f.ctx.taskSources.illustration.input='changed',f=>delete f.ctx.assetByteHashes[f.asset.id],f=>f.ctx.taskSources.illustration.lifecycleSource='changed',f=>f.asset.agentRun.runId='foreign']){
  const f=fixture();mutate(f);const p=f.packet();assert.ok(p.rows.filter(r=>goalRows.includes(r.id)).every(r=>!r.candidateIds.length));assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p)).ready,false);
 }
});
await check('审核非PASS或非done时不构造media候选',()=>{
 for(const verdict of ['FAIL','UNVERIFIED','TECHNICAL_FAILURE']){const f=fixture();f.review.report.verdict=verdict;assert.ok(!f.packet().candidates.some(c=>c.kind==='media'));}
 const f=fixture();f.review.status='unknown';assert.ok(!f.packet().candidates.some(c=>c.kind==='media'));
});
await check('仅prompt/note不能自证任何goal/delivery',()=>{
 for(const kind of ['prompt','note']){const f=fixture();f.task.kind=kind;f.task.data.text='我已完成';const p=f.packet();assert.ok(!p.candidates.some(c=>c.kind==='creative'||c.kind==='media'));assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p)).ready,false);
  const coverage=f.run.goalSupervisor.deliverables.filter(d=>goalRows.includes(d.id)).map(d=>({deliverableId:d.id,taskIds:[f.task.id],evidence:'静态自述'}));f.run.goalSupervisor.deliverables=f.run.goalSupervisor.deliverables.filter(d=>goalRows.includes(d.id));assert.equal(api.verifyAgentGoalCompletion(f.run,coverage).ok,false);
 }
});
await check('layout不能满足goal/delivery，即使调用方把它写入该行候选',()=>{
 const f=fixture(),p=f.packet(),layout=p.candidates.find(c=>c.kind==='layout'&&c.currentSourceVerified);assert.ok(layout);
 for(const row of p.rows.filter(r=>goalRows.includes(r.id)))row.candidateIds=[layout.id];p.sourceFingerprint=api.agentFingerprint(api.agentGoalDeliveryPacketCore(p));
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p)).ready,false);
});
await check('文本行不接受媒体，视频同样可支持goal/delivery',()=>{
 const f=fixture();f.run.goalSupervisor.deliverables.find(d=>d.id==='req-extra-9').kind='text';assert.deepEqual(f.packet().rows.find(r=>r.id==='req-extra-9').candidateIds,[]);
 f.run.goalSupervisor.deliverables=f.run.goalSupervisor.deliverables.filter(d=>d.kind==='goal'||d.kind==='delivery');f.task.kind='videoGen';f.asset.kind='video';const p=f.packet();assert.ok(p.rows.every(r=>r.candidateIds.length===1));const result=api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p));assert.equal(result.ready,true);assert.equal(api.verifyAgentGoalCompletion(f.run,result.coverage).ok,true);
});
async function reusedFixture(){
 const f=fixture(),goal='原样复用已有图片到当前画布';f.run.goal=goal;f.run.goalSupervisor.originalGoal=goal;
 f.run.goalSupervisor.deliverables=[{id:'full-goal',kind:'goal',title:'完整目标',sourceText:goal,required:true},{id:'delivery',kind:'delivery',title:'交付',sourceText:goal,required:true},{id:'reuse',kind:'assets',title:'复用图片',sourceText:goal,required:true}];f.run.tasks=[];f.run.goalLifecycle=api.createAgentGoalLifecycleState(true);
 f.asset={id:'reused-image',kind:'image',name:'旧图片',path:'G:/fixture-reused.png',boardId:f.run.boardId};const node={id:'reused-node',type:'image',data:{src:'data:image/png;base64,AAAA'},position:{x:0,y:0}};
 const receipt=await api.createReusedAssetReceipt(f.asset,node,f.run.boardId,f.run.conversationId,false),id='reuse-tool';f.run.goalSupervisor.toolReceipts=[{id,tool:'assets.reuse',args:{},round:1,status:'intent',at:1}];const result={kind:'done',data:{receipt}};api.bindReusedAssetReceipt(f.run,id,result);Object.assign(f.run.goalSupervisor.toolReceipts[0],{status:'done',result});
 Object.assign(f.ctx,{nodes:[node],assets:[f.asset],taskSources:{},assetVersions:{[f.asset.id]:receipt.assetVersion},nodeSourceHashes:{[node.id]:receipt.nodeSourceHash},reuseSourceHashes:{[id]:receipt.sourceHash}});return f;
}
await check('纯原样复用可计数并通过goal/delivery结构与生命周期验收',async()=>{
 const f=await reusedFixture(),p=f.packet();assert.ok(p.rows.every(r=>r.candidateIds.length===1));const result=api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p));assert.equal(result.ready,true,JSON.stringify(result));assert.equal(api.verifyAgentGoalCompletion(f.run,result.coverage).ok,true);
 const h=hostFor(f),delivery=await h.host.verifyAgentGoalDelivery(f.run.id,result.coverage,signal);assert.equal(delivery.ok,true,JSON.stringify(delivery.report?.todo));delivery.assertCurrent();
});
await check('复用来源变化、跨run回执及同资产重复不能绕过数量门',async()=>{
 const f=await reusedFixture();f.ctx.reuseSourceHashes['reuse-tool']='changed';assert.ok(f.packet().rows.every(r=>!r.candidateIds.length));
 const foreign=await reusedFixture();foreign.run.goalSupervisor.toolReceipts[0].result.data.receipt.runId='foreign';assert.equal(foreign.packet().candidates.length,0);
 const two=await reusedFixture(),tool=structuredClone(two.run.goalSupervisor.toolReceipts[0]);tool.id='duplicate';tool.result.data.receipt.toolReceiptId=tool.id;two.run.goalSupervisor.toolReceipts.push(tool);two.ctx.reuseSourceHashes[tool.id]=tool.result.data.receipt.sourceHash;two.run.goalSupervisor.deliverables[0].minCount=2;const p=two.packet();assert.equal(p.rows[0].candidateIds.length,2);const result=api.resolveAgentGoalDeliveryEvidence(two.run,p,p,decision(p));assert.equal(result.ready,false);assert.ok(result.todo.some(s=>s.includes('数量不足2')));
});
await check('归档complete按自身请求映射，旧包不重建且指纹与来源篡改仍拒绝',()=>{
 const f=fixture(),p=f.packet(),raw=decision(p);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,raw).ready,true);
 f.run.goalSupervisor.receipts.push({id:'media-complete',round:1,status:'accepted',request:{user:JSON.stringify({deliveryEvidence:p})},responseText:JSON.stringify(raw)});const before=JSON.stringify(f.run);
 assert.equal(api.archivedAgentGoalDeliveryCompletions(f.run).length,1);assert.equal(JSON.stringify(f.run),before);
 const bad=structuredClone(f.run),receipt=bad.goalSupervisor.receipts.at(-1),user=JSON.parse(receipt.request.user);user.deliveryEvidence.sourceFingerprint='forged';receipt.request.user=JSON.stringify(user);assert.throws(()=>api.archivedAgentGoalDeliveryCompletions(bad));
 const changed=structuredClone(f.run);changed.goalLifecycle.reviews.at(-1).report.verdict='FAIL';assert.throws(()=>api.archivedAgentGoalDeliveryCompletions(changed));
 // 无候选的旧请求即便当前已可重建媒体，也不能套用新包指纹补全历史决定。
 const old=structuredClone(p);for(const row of old.rows.filter(r=>goalRows.includes(r.id)))row.candidateIds=[];old.sourceFingerprint=api.agentFingerprint(api.agentGoalDeliveryPacketCore(old));assert.equal(api.materializeAgentGoalDeliveryAssessment(old,raw).ready,false);
});
await check('夹具逐字节不变且网络调用为零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(fixtureBytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
