const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实run只读组装；执行真实总控/来源守卫，隔离模型、文件与Store边界。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let passed=0,failed=0,network=0;
const deny=()=>{network++;throw Error('禁止网络/真实模型');};globalThis.fetch=deny;
for(const name of ['node:http','node:https']){require(name).request=deny;require(name).get=deny;}
require('node:net').Socket.prototype.connect=deny;require('node:tls').connect=deny;
const check=async(name,fn)=>{try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.stack);}};
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-complete-race.json"),bytes=readAgentFixtureSync(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const saved=JSON.parse(bytes).v1.find(r=>r.id==='agent_MaLj-qT6mf3Kvs'),originalComplete=saved.goalSupervisor.receipts.at(-1),ownReview=saved.goalLifecycle.reviews.at(-1),hostDir=resolve('src/core/agentRuntime');
function declaration(file,name){
 const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);let found;
 const visit=n=>{if(ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(source)===name))found=n;else ts.forEachChild(n,visit);};visit(source);assert.ok(found,name);return found.getText(source);
}
const mocks={
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 本图片交付竞态专项不执行音频或人工步骤；保留原来源与交付断言。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './multiStepParts':'export const inspectAgentPartsFile=async()=>{throw Error("本测试未开放拆件导出检查")};',
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实执行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实宿主")};',
 './store':'export const getAgentRun=()=>{throw Error("禁止真实Store")};export const changeAgentRun=async()=>{throw Error("禁止真实写入")};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 './models':'export {agentFingerprint} from "./fingerprint";export const exactAgentModel=()=>({});',
 // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
 './psdExportHost': `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/boardStore':'export const useBoard={getState:()=>({activeId:"",nodes:[]})};',
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:""})};',
 '../stores/settingsStore':'export const useSettings={getState:()=>({settings:{}})};export const resolveModelCard=()=>{throw Error("禁止真实选模")};',
 '../services/assetFiles':'export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error("禁止真实读图")};export const assetToDataUrl=async()=>{throw Error("禁止真实读图")};',
 '../services/llm':'export const chatStream=async()=>{throw Error("禁止真实模型")};',
 '../services/comfy':'export const pingComfy=async()=>{throw Error("禁止真实网络")};export const queryComfyJob=async()=>{throw Error("禁止真实网络")};',
};
const byPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
const extra=`export function reader(deps){const {current,preflightFingerprint,useAgentRuns,agentGoalDeliveryLedgerFingerprint,useBoard,useAgent,readReusedAssetReceipt,useAssets,isAgentTaskDisposed,agentTaskSignature,agentTaskOutputFingerprint,agentRunModelsSignature,reuseAssetVersion,localAssetPath,fetchBytes,reuseHashBytes,buildAgentGoalDeliveryEvidence,evidenceGuards}=deps; ${declaration(resolve(hostDir,'goalSupervisorHost.ts'),'deliveryEvidence')} return deliveryEvidence;}`;
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:['goalSupervisor','goalPlan','goalDeliveryEvidence','goalDeliveryProtocol','goalLifecycleHost','fingerprint'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n')+'\n'+extra,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const p=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(p)?{path:p,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports,fp=api.agentFingerprint;
function fixture(){
 const run=structuredClone(saved);run.goalLifecycle.reviews=run.goalLifecycle.reviews.filter(r=>r.id!==ownReview.id);delete run.goalLifecycle.deliveryReport;
 // 仅内存重建故障决定前的可执行宿主；历史原件逐字保留在只读夹具。
 run.status='paused';run.planningCalls=0;run.goalSupervisor={...run.goalSupervisor,phase:'ready',round:0,receipts:[],coverage:[],stopReason:undefined,pauseReason:undefined,autoResume:true};
 delete run.goalSupervisor.decisionAbandonments;
 const image=run.tasks.find(t=>t.id==='illustration'),attempt=image.attempts.at(-1),review=run.goalLifecycle.reviews.find(r=>r.taskId===image.id&&r.attemptId===attempt.id);
 const asset={id:image.outputAssetIds[0],kind:'image',path:'G:/fixture-complete-race.png',name:'内存插画',boardId:run.boardId,agentRun:{runId:run.id,taskId:image.id,attemptId:attempt.id}};
 const layout=run.goalSupervisor.toolReceipts.find(t=>t.tool==='canvas.arrange'&&t.args.operation==='apply');
 const nodes=layout.result.data.receipt.nodePositions.map(p=>{const t=run.tasks.find(t=>t.nodeId===p.id);return{id:p.id,type:t?.kind??'note',data:{...structuredClone(t?.data??{}),...(t?.kind==='llmText'?{result:t.attempts.at(-1).textOutput}:{})},position:{x:p.x,y:p.y},...(p.parentId?{parentId:p.parentId}:{})};});
 const ctx={nodes,edges:[],assets:[asset],assetByteHashes:{[asset.id]:review.report.binding.artifacts[0].sha256},taskSources:Object.fromEntries(run.tasks.map(t=>[t.id,{input:t.inputSignature,output:t.outputFingerprint,lifecycleSource:run.goalLifecycle.reviews.find(r=>r.taskId===t.id&&r.attemptId===t.attempts.at(-1)?.id)?.sourceSnapshot}]))};
 return{run,ctx};
}
function sourceReader(f){
 const guards=new WeakMap(),read=api.reader({current:()=>f.run,preflightFingerprint:fp,agentGoalDeliveryLedgerFingerprint:api.agentGoalDeliveryLedgerFingerprint,
 useAgentRuns:{getState:()=>({runs:[f.run]})},useBoard:{getState:()=>({activeId:f.run.boardId,nodes:f.ctx.nodes,edges:f.ctx.edges})},useAgent:{getState:()=>({conversationId:f.run.conversationId})},useAssets:{getState:()=>({items:f.ctx.assets,trash:[]})},
 readReusedAssetReceipt:()=>{throw Error('本例无复用')},isAgentTaskDisposed:()=>false,agentTaskSignature:(_r,t)=>t.inputSignature,agentTaskOutputFingerprint:(_r,t)=>t.outputFingerprint,agentRunModelsSignature:()=>f.run.modelsSignature,
 reuseAssetVersion:async()=> '内存版本',localAssetPath:()=>true,fetchBytes:async()=>({bytes:new Uint8Array([0])}),reuseHashBytes:async()=>Object.values(f.ctx.assetByteHashes)[0],buildAgentGoalDeliveryEvidence:(r,c)=>api.buildAgentGoalDeliveryEvidence(r,{...c,taskSources:f.ctx.taskSources}),evidenceGuards:guards});
 return{read,assertCurrent:(p,ids)=>guards.get(p)(ids)};
}
const reviewFor=(run,id='gate-pass')=>({...structuredClone(ownReview),id,key:id,startedAt:Date.now()+1,finishedAt:Date.now()+2});
async function execute(mutate=()=>{},gateOk=true){
 const f=fixture(),reader=sourceReader(f);let modelCalls=0,verified=0;
 await api.runAgentGoalSupervisor({get:()=>f.run,change:async update=>{const next=update(structuredClone(f.run));api.validateAgentGoalRun(next);f.run=next;},
 model:()=>({key:f.run.goalSupervisor.modelKey,signature:f.run.goalSupervisor.modelsSignature,estimatedCost:0}),
 callModel:async req=>{modelCalls++;const p=JSON.parse(req.user).deliveryEvidence,raw=JSON.parse(originalComplete.responseText);assert.equal(p.rows.length,19);assert.ok(Object.values(raw.assessments).every(a=>a.verdict==='supported'));return JSON.stringify({...raw,evidenceFingerprint:p.sourceFingerprint});},
 deliveryEvidence:reader.read,assertDeliveryEvidenceCurrent:reader.assertCurrent,
 verifyDelivery:async()=>{verified++;const review=reviewFor(f.run);f.run.goalLifecycle.reviews.push(review);mutate(f,review);f.run.goalLifecycle.deliveryReport={complete:gateOk};return{ok:gateOk,reason:gateOk?undefined:'FAIL：交付门失败',appendedReviewIds:[review.id]};},
 appendTasks:deny,reworkTask:deny,executeBatch:deny},new AbortController().signal);
 return{...f,modelCalls,verified};
}
await check('PASS自身审核仍采用complete并原子进入completed，归档重载验收通过',async()=>{
 const x=await execute();assert.equal(x.run.goalSupervisor.phase,'completed',x.run.goalSupervisor.stopReason);assert.equal(x.run.status,'succeeded');assert.equal(x.modelCalls,1);assert.equal(x.verified,1);
 assert.deepEqual(x.run.goalSupervisor.receipts.at(-1).deliveryReviewIds,['gate-pass']);api.validateAgentGoalRun(structuredClone(x.run));
 const changed=structuredClone(x.run);changed.goalLifecycle.reviews.push(reviewFor(changed,'later-unowned'));assert.throws(()=>api.validateAgentGoalRun(changed),/终提交/);
 const missing=structuredClone(x.run);delete missing.goalSupervisor.receipts.at(-1).deliveryReviewIds;assert.throws(()=>api.validateAgentGoalRun(missing),/终提交/);
});
await check('FAIL审核即便交付门误报ok也不能被排除',async()=>{const x=await execute((_f,r)=>{r.report.verdict='FAIL'});assert.notEqual(x.run.goalSupervisor.phase,'completed');assert.match(x.run.goalSupervisor.stopReason,/\[ledger\]/);});
await check('交付门FAIL保持拒绝',async()=>{const x=await execute((_f,r)=>{r.report.verdict='FAIL'},false);assert.notEqual(x.run.goalSupervisor.phase,'completed');assert.match(x.run.goalSupervisor.stopReason,/FAIL/);});
for(const [name,mutate]of [
 ['任务',f=>{f.run.tasks[0].goal+='变化'}],['工具回执',f=>{f.run.goalSupervisor.toolReceipts[0].args.changed=true}],
 ['其它审核',f=>{f.run.goalLifecycle.reviews.push(reviewFor(f.run,'unowned'))}],['旧审核',f=>{f.run.goalLifecycle.reviews[0].finishedAt++}],
 ['处置',f=>{f.run.taskDispositions=[]}],
])await check(`核验期间${name}变化仍拒绝且诊断含[ledger]`,async()=>{const x=await execute(mutate);assert.notEqual(x.run.goalSupervisor.phase,'completed');assert.match(x.run.goalSupervisor.stopReason,/\[ledger\]/);assert.equal(x.modelCalls,1);});
for(const [name,mutate]of [
 ['旧开始时间',r=>{r.startedAt=1}],['同毫秒开始',(r,after)=>{r.startedAt=after}],['未完成',r=>{r.status='intent'}],['未核验',r=>{r.report.verdict='UNVERIFIED'}],
 ['其它attempt',r=>{r.attemptId='old'}],['其它run',r=>{r.report.binding.runId='other'}],['其它任务',r=>{r.taskId='missing'}],
])await check(`${name}不授予排除资格`,()=>{
 const f=fixture(),before=api.agentGoalDeliveryLedgerFingerprint(f.run),after=Date.now(),r=reviewFor(f.run);mutate(r,after);f.run.goalLifecycle.reviews.push(r);
 assert.notEqual(api.agentGoalDeliveryLedgerFingerprint(f.run,{excludeReviewIds:[r.id],reviewsAfter:after}),before);
});
await check('只读真实故障快照：仅排除当次character审核后恢复原包ledger',()=>{
 const p=JSON.parse(originalComplete.request.user).deliveryEvidence;assert.equal(p.rows.length,19);assert.ok(ownReview.startedAt>originalComplete.startedAt);
 assert.notEqual(api.agentGoalDeliveryLedgerFingerprint(saved),p.ledgerFingerprint);
 assert.equal(api.agentGoalDeliveryLedgerFingerprint(saved,{excludeReviewIds:[ownReview.id],reviewsAfter:originalComplete.startedAt}),p.ledgerFingerprint);
});
await check('默认指纹仍含全部审核，deliveryReport不影响，排除不修改原记录',()=>{
 const f=fixture(),r=reviewFor(f.run),before=api.agentGoalDeliveryLedgerFingerprint(f.run);f.run.goalLifecycle.deliveryReport={complete:true};assert.equal(api.agentGoalDeliveryLedgerFingerprint(f.run),before);
 f.run.goalLifecycle.reviews.push(r);const snapshot=JSON.stringify(f.run);assert.notEqual(api.agentGoalDeliveryLedgerFingerprint(f.run),before);
 assert.equal(api.agentGoalDeliveryLedgerFingerprint(f.run,{excludeReviewIds:[r.id],reviewsAfter:r.startedAt-1}),before);assert.equal(JSON.stringify(f.run),snapshot);
});
function lifecycleFixture(injectForeign=false){
 const f=fixture(),task=f.run.tasks.find(t=>t.id==='character');f.run.tasks=[task];f.run.goal='写一份人物小传';f.run.goalSupervisor=api.createAgentGoalState(f.run.goal,'test::local','models',1);f.run.goalSupervisor.manifestFrozen=true;f.run.goalLifecycle=api.createAgentGoalLifecycleState();
 f.run.goalSupervisor.deliverables.push({id:'text',title:'人物小传',kind:'text',source:'original-goal',sourceText:f.run.goal,required:true});
 const coverage=f.run.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:[task.id],evidence:'已有真实正文'})),host=api.createAgentGoalLifecycleHost({get:()=>f.run,change:async(_id,update)=>{const next=update(structuredClone(f.run));if(injectForeign&&next.goalLifecycle.reviews.length>f.run.goalLifecycle.reviews.length){const own=next.goalLifecycle.reviews.at(-1);next.goalLifecycle.reviews.push({...structuredClone(own),id:'foreign',key:'foreign'});}f.run=next;},assets:()=>[],source:()=> 'source',model:()=>({card:{id:'test',model:'local',protocol:'ollama'},vision:false,estimate:0}),callChat:deny});
 return{f,coverage,host};
}
await check('真实生命周期交付门仅报告本调用追加ID，重复核验不认领旧记录',async()=>{
 const {f,coverage,host}=lifecycleFixture();
 const signal=new AbortController().signal,first=await host.verifyAgentGoalDelivery(f.run.id,coverage,signal);assert.equal(first.ok,true,first.reason);assert.equal(first.appendedReviewIds.length,1);assert.equal(f.run.goalLifecycle.reviews[0].model,'local-evidence');assert.deepEqual(first.appendedReviewIds,f.run.goalLifecycle.reviews.map(r=>r.id));
 const second=await host.verifyAgentGoalDelivery(f.run.id,coverage,signal);assert.equal(second.ok,true,second.reason);assert.deepEqual(second.appendedReviewIds,[]);
});
await check('生命周期核验期间其它调用追加的PASS不被认领',async()=>{
 const {f,coverage,host}=lifecycleFixture(true),result=await host.verifyAgentGoalDelivery(f.run.id,coverage,new AbortController().signal);
 assert.equal(result.ok,true,result.reason);assert.equal(f.run.goalLifecycle.reviews.length,2);assert.deepEqual(result.appendedReviewIds,[f.run.goalLifecycle.reviews[0].id]);assert.ok(!result.appendedReviewIds.includes('foreign'));
});
await check('共享正在进行的生命周期核验仅由发起调用认领审核ID',async()=>{
 const {f,coverage,host}=lifecycleFixture(),signal=new AbortController().signal;
 const [first,second]=await Promise.all([host.verifyAgentGoalDelivery(f.run.id,coverage,signal),host.verifyAgentGoalDelivery(f.run.id,coverage,signal)]);
 assert.equal(first.ok,true,first.reason);assert.equal(second.ok,true,second.reason);assert.equal(first.appendedReviewIds.length,1);assert.deepEqual(second.appendedReviewIds,[]);assert.equal(f.run.goalLifecycle.reviews.length,1);
});
await check('夹具逐字节不变且网络调用零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(bytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
