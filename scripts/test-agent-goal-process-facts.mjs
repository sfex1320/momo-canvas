const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 只读真实run8；桩化宿主来源，禁网，不代表新增模型或GUI验收。
import assert from 'node:assert/strict';
import ts from 'typescript';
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
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-process.json"),fixtureBytes=readAgentFixtureSync(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const saved=JSON.parse(fixtureBytes).v1.find(r=>r.id==='agent_MaLj-qT6mf3Kvs'),hostDir=resolve('src/core/agentRuntime');
assert.ok(saved,'缺少真实run8夹具');
const mocks={
 './store':'export const getAgentRun=()=>{throw Error("禁止真实Store")};export const changeAgentRun=async()=>{throw Error("禁止真实写入")};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 './models':'export {agentFingerprint} from "./fingerprint";export const exactAgentModel=()=>{throw Error("禁止真实选模")};',
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/boardStore':'export const useBoard={getState:()=>({activeId:"",nodes:[]})};',
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:""})};',
 '../stores/settingsStore':'export const useSettings={getState:()=>({settings:{}})};export const resolveModelCard=()=>{throw Error("禁止真实选模")};',
};
const byPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
// 抽取原声明执行，避免载入真实Store与执行器，不复制宿主取证逻辑。
function declaration(file,name){
 const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);let found;
 const visit=n=>{if(ts.isFunctionDeclaration(n)&&n.name?.text===name||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(source)===name))found=n;else ts.forEachChild(n,visit);};visit(source);
 assert.ok(found,'缺真实声明 '+name);return found.getText(source);
}
const supervisorFile=resolve(hostDir,'goalSupervisor.ts'),extra=`
import {agentFingerprint as fingerprint} from './src/core/agentRuntime/fingerprint.ts';
import {resolveAgentGoalDeliveryEvidence} from './src/core/agentRuntime/goalDeliveryEvidence.ts';
import {expandAgentGoalEvidenceView,sameAgentGoalEvidence,agentGoalContextTextSources} from './src/core/agentRuntime/goalContext.ts';
${declaration(supervisorFile,'SYSTEM')}\n${declaration(supervisorFile,'parseDecision')}\nexport {SYSTEM,parseDecision};
export function createEvidenceReader(deps){
 const {current,preflightFingerprint,useAgentRuns,agentGoalDeliveryLedgerFingerprint,useBoard,useAgent,readReusedAssetReceipt,useAssets,isAgentTaskDisposed,agentTaskSignature,agentTaskOutputFingerprint,agentRunModelsSignature,reuseAssetVersion,localAssetPath,fetchBytes,reuseHashBytes,buildAgentGoalDeliveryEvidence,evidenceGuards}=deps;
 ${declaration(resolve(hostDir,'goalSupervisorHost.ts'),'deliveryEvidence')}
 return deliveryEvidence;
}`;
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:['goalDeliveryEvidence','goalDeliveryProtocol','goalPlan','fingerprint'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n')+'\n'+extra,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网宿主边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(path)?{path,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
function fixture(){
 const run=structuredClone(saved),image=run.tasks.find(t=>t.id==='illustration'),attempt=image.attempts.at(-1),review=run.goalLifecycle.reviews.find(v=>v.taskId===image.id&&v.attemptId===attempt.id);
 const asset={id:image.outputAssetIds[0],kind:'image',name:'内存插画',path:'G:/fixture-process.png',boardId:run.boardId,agentRun:{runId:run.id,taskId:image.id,attemptId:attempt.id}};
 const layout=run.goalSupervisor.toolReceipts.find(t=>t.tool==='canvas.arrange'&&t.args.operation==='apply');
 const nodes=layout.result.data.receipt.nodePositions.map(p=>{const task=run.tasks.find(t=>t.nodeId===p.id);return{id:p.id,type:task?.kind??'note',data:{...structuredClone(task?.data??{}),...(task?.kind==='llmText'?{result:task.attempts.at(-1).textOutput}:{})},position:{x:p.x,y:p.y},...(p.parentId?{parentId:p.parentId}:{})};});
 const ctx={boardId:run.boardId,conversationId:run.conversationId,nodes,edges:[],assets:[asset],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{[asset.id]:review.report.binding.artifacts[0].sha256},reuseSourceHashes:{},taskSources:Object.fromEntries(run.tasks.map(t=>[t.id,{input:t.inputSignature,output:t.outputFingerprint,lifecycleSource:run.goalLifecycle.reviews.find(v=>v.taskId===t.id&&v.attemptId===t.attempts.at(-1)?.id)?.sourceSnapshot}]))};
 return{run,ctx,packet:()=>api.buildAgentGoalDeliveryEvidence(run,ctx)};
}
const seal=p=>{p.sourceFingerprint=api.agentFingerprint(api.agentGoalDeliveryPacketCore(p));return p;};
function decision(p){
 const candidate=(kind,id)=>p.candidates.find(c=>c.kind===kind&&(!id||c.taskIds[0]===id))?.id;
 const script=candidate('creative','script'),character=candidate('creative','character'),media=candidate('media'),layout=candidate('layout');
 return{action:'complete',summary:'隔离逐行支持判断',evidenceSchemaVersion:1,evidenceFingerprint:p.sourceFingerprint,assessments:Object.fromEntries(p.rows.map(row=>[row.id,{candidateIds:row.kind==='layout'?[layout]:row.kind==='image'?[media]:row.kind==='assets'||['req-extra-3','req-extra-4'].includes(row.id)?[character]:row.id==='req-extra-5'?[script,character]:row.kind==='goal'||row.kind==='delivery'?[script,character,media]:[script],verdict:'supported',reason:'采用相关真实产物；角色、完成时间与画布落点见process（隔离判断）'}]))};
}
const processTask=(p,id)=>p.process.tasks.find(t=>t.taskId===id);
await check('生产Host取证含静态brief来源，全部四项真实落画布且守卫拒绝迟到修改',async()=>{
 const f=fixture(),evidenceGuards=new WeakMap(),reader=api.createEvidenceReader({
  current:()=>f.run,preflightFingerprint:api.agentFingerprint,agentGoalDeliveryLedgerFingerprint:api.agentGoalDeliveryLedgerFingerprint,
  useAgentRuns:{getState:()=>({runs:[f.run]})},useBoard:{getState:()=>({activeId:f.run.boardId,nodes:f.ctx.nodes,edges:f.ctx.edges})},useAgent:{getState:()=>({conversationId:f.run.conversationId})},useAssets:{getState:()=>({items:f.ctx.assets,trash:[]})},
  readReusedAssetReceipt:()=>{throw Error('本夹具无复用');},isAgentTaskDisposed:()=>false,agentTaskSignature:(_r,t)=>f.ctx.taskSources[t.id].input,agentTaskOutputFingerprint:(_r,t)=>f.ctx.taskSources[t.id].output,agentRunModelsSignature:()=>f.run.modelsSignature,
  reuseAssetVersion:async()=> '内存版本',localAssetPath:p=>p,fetchBytes:async()=>({bytes:new Uint8Array([0])}),reuseHashBytes:async()=>Object.values(f.ctx.assetByteHashes)[0],buildAgentGoalDeliveryEvidence:api.buildAgentGoalDeliveryEvidence,evidenceGuards,
 });
 const p=await reader(f.run);assert.equal(p.process.tasks.length,4);assert.ok(p.process.tasks.every(t=>t.landedOnCanvas),JSON.stringify(p.process));
 const before=structuredClone(p);evidenceGuards.get(p)();assert.deepEqual(p,before);f.ctx.nodes[0].data.text='迟到改稿';assert.throws(()=>evidenceGuards.get(p)(),/来源变化/);
});
await check('真实run8包含四项任务角色、状态、节点与真实落画布事实，构造只读且有界',()=>{
 const f=fixture(),before=JSON.stringify(f),p=f.packet();assert.equal(p.schemaVersion,1);assert.equal(p.process.tasks.length,4);
 for(const [id,role]of [['brief','planner'],['script','script'],['character','script'],['illustration','production']]){
  const t=f.run.tasks.find(t=>t.id===id),fact=processTask(p,id);
  assert.equal(fact.agentRole,role);assert.equal(fact.kind,t.kind);assert.equal(fact.status,t.status);assert.equal(fact.nodeId,t.nodeId);assert.equal(fact.landedOnCanvas,true);
  assert.ok(Object.keys(fact).every(k=>['taskId','agentRole','kind','status','nodeId','startedAt','finishedAt','landedOnCanvas'].includes(k)));
 }
 assert.equal(JSON.stringify(f),before);assert.ok(JSON.stringify(p.process).length<2000);
});
await check('最新成功attempt提供真实起止时间，按完成时间排序，无attempt不补造时间',()=>{
 const f=fixture(),p=f.packet(),timed=p.process.tasks.filter(t=>t.finishedAt!==undefined);
 assert.deepEqual(timed.map(t=>t.taskId),['script','character','illustration']);
 assert.deepEqual(timed.map(t=>t.finishedAt),timed.map(t=>t.finishedAt).sort((a,b)=>a-b));
 for(const fact of timed){const a=f.run.tasks.find(t=>t.id===fact.taskId).attempts.at(-1);assert.equal(fact.startedAt,a.startedAt);assert.equal(fact.finishedAt,a.finishedAt);}
 assert.equal(processTask(p,'brief').startedAt,undefined);assert.equal(processTask(p,'brief').finishedAt,undefined);
 f.run.tasks.find(t=>t.id==='script').attempts.push({id:'failed-tail',status:'failed',startedAt:9999999999999,finishedAt:9999999999999});
 assert.equal(processTask(f.packet(),'script').finishedAt,processTask(p,'script').finishedAt);
});
await check('同源两次构造完全相同，process纳入包核心指纹',()=>{
 const f=fixture(),p=f.packet();assert.deepEqual(p,f.packet());assert.equal(p.sourceFingerprint,api.agentFingerprint(api.agentGoalDeliveryPacketCore(p)));
 const changed=structuredClone(p);assert.ok(changed.process);changed.process.tasks[0].finishedAt++;
 assert.notEqual(api.agentFingerprint(api.agentGoalDeliveryPacketCore(changed)),p.sourceFingerprint);
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,changed,p,decision(changed)).ready,false);
});
for(const id of ['script','character','illustration'])await check(`${id}完成时间变化使新指纹变化且冻结决定失效`,()=>{
 const f=fixture(),p=f.packet();f.run.tasks.find(t=>t.id===id).attempts.at(-1).finishedAt++;
 const current=f.packet();assert.notEqual(current.sourceFingerprint,p.sourceFingerprint);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,current,decision(p)).ready,false);
});
await check('节点产出变化由宿主taskSources反映，落画布为false且指纹变化',()=>{
 const f=fixture(),p=f.packet(),t=f.run.tasks.find(t=>t.id==='script'),node=f.ctx.nodes.find(n=>n.id===t.nodeId);
 node.data.result='用户修改的新正文';f.ctx.taskSources[t.id].output=api.agentFingerprint({result:node.data.result});
 const current=f.packet();assert.equal(processTask(current,t.id).landedOnCanvas,false);assert.notEqual(current.sourceFingerprint,p.sourceFingerprint);
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,current,decision(p)).ready,false);
});
await check('缺节点、缺指纹、缺宿主来源或范围不符均不虚报落画布',()=>{
 for(const mutate of [f=>{f.ctx.nodes=f.ctx.nodes.filter(n=>n.id!==f.run.tasks[1].nodeId);},f=>{delete f.run.tasks[1].outputFingerprint;},f=>{delete f.ctx.taskSources.script;},f=>{f.ctx.boardId='other';},f=>{f.ctx.conversationId='other';}]){
  const f=fixture();mutate(f);assert.equal(processTask(f.packet(),'script').landedOnCanvas,false);
 }
 const f=fixture();assert.ok(api.buildAgentGoalDeliveryEvidence(f.run).process.tasks.every(t=>!t.landedOnCanvas));
});
await check('缺角色如实保留，不从kind推断；过程事实不预填行支持',()=>{
 const f=fixture();delete f.run.tasks[1].agent;const p=f.packet();assert.equal(processTask(p,'script').agentRole,undefined);
 assert.ok(Object.values(p.assessments).every(a=>a.verdict==='unverified'&&!a.candidateIds.length));
});
await check('全部19行supported后resolve ready且完成结构验收通过，过程行仍引用真实产物',()=>{
 const f=fixture(),p=f.packet();assert.equal(p.rows.length,19);const raw=decision(p);
 for(const id of ['req-extra-11','req-extra-12','req-extra-13','full-goal']){
  assert.ok(raw.assessments[id].candidateIds.length);assert.ok(raw.assessments[id].candidateIds.every(id=>['creative','media','reuse'].includes(p.candidates.find(c=>c.id===id).kind)));
 }
 const result=api.resolveAgentGoalDeliveryEvidence(f.run,p,f.packet(),raw);assert.equal(result.ready,true,JSON.stringify(result));assert.deepEqual(api.verifyAgentGoalCompletion(f.run,result.coverage),{ok:true});
 raw.assessments['req-extra-12'].verdict='unverified';assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,raw).ready,false);
});
await check('原总控解析器接受同源advertised/frozen/current；任一过程事实变化均拒绝',()=>{
 const f=fixture(),p=f.packet(),raw=JSON.stringify(decision(p));
 const parse=(frozen=p,current=f.packet(),advertised=p)=>api.parseDecision(raw,{run:f.run,frozen,current,requestUser:JSON.stringify({deliveryEvidence:advertised})});
 const parsed=parse();assert.equal(parsed.action,'complete');assert.deepEqual(api.verifyAgentGoalCompletion(f.run,parsed.coverage),{ok:true});
 const advertised=structuredClone(p);advertised.process.tasks[0].agentRole='forged';seal(advertised);assert.throws(()=>parse(p,p,advertised));
 const frozen=structuredClone(p);frozen.process.tasks[0].landedOnCanvas=false;assert.throws(()=>parse(frozen,p,p));
 const current=structuredClone(p);current.process.tasks[0].finishedAt++;seal(current);assert.throws(()=>parse(p,current,p));
});
await check('旧v1无process请求按自身指纹归档，不补字段且篡改仍拒绝',()=>{
 const f=fixture(),legacy=f.packet();delete legacy.process;seal(legacy);const raw=decision(legacy);
 f.run.goalSupervisor.receipts.push({id:'legacy-complete',round:1,status:'accepted',request:{user:JSON.stringify({deliveryEvidence:legacy})},responseText:JSON.stringify(raw)});
 const before=JSON.stringify(f.run),archived=api.archivedAgentGoalDeliveryCompletions(f.run);assert.equal(archived.length,1);assert.equal(archived[0].packet.process,undefined);
 assert.deepEqual(api.verifyAgentGoalCompletion(f.run,archived[0].coverage),{ok:true});assert.equal(JSON.stringify(f.run),before);
 const receipt=f.run.goalSupervisor.receipts.at(-1),user=JSON.parse(receipt.request.user);user.deliveryEvidence.process={tasks:[]};receipt.request.user=JSON.stringify(user);
 assert.throws(()=>api.archivedAgentGoalDeliveryCompletions(f.run),/指纹|完整交付/);
});
await check('新process请求按自身指纹归档，过程篡改拒绝',()=>{
 const f=fixture(),p=f.packet();assert.ok(p.process);
 f.run.goalSupervisor.receipts.push({id:'process-complete',round:1,status:'accepted',request:{user:JSON.stringify({deliveryEvidence:p})},responseText:JSON.stringify(decision(p))});
 assert.equal(api.archivedAgentGoalDeliveryCompletions(f.run).length,1);
 const receipt=f.run.goalSupervisor.receipts.at(-1),user=JSON.parse(receipt.request.user);user.deliveryEvidence.process.tasks[0].agentRole='forged';receipt.request.user=JSON.stringify(user);
 assert.throws(()=>api.archivedAgentGoalDeliveryCompletions(f.run),/指纹|完整交付/);
});
await check('任务事实沿用32项上限，超限拒绝而非截断',()=>{
 const f=fixture();while(f.run.tasks.length<32)f.run.tasks.push({...structuredClone(f.run.tasks[0]),id:'extra-'+f.run.tasks.length});
 assert.equal(f.packet().process.tasks.length,32);f.run.tasks.push({...structuredClone(f.run.tasks[0]),id:'overflow'});assert.throws(()=>f.packet(),/32/);
});
await check('SYSTEM明确过程证据、候选引用与未核验边界，协议头仍为2',()=>{
 const system=api.SYSTEM;
 assert.ok(system?.startsWith('MOMO_GOAL_DECISION_PROTOCOL:2\n'));
 for(const text of ['deliveryEvidence.process','调度子代理','实时呈现','执行先后','agentRole','finishedAt','landedOnCanvas','creative/media/reuse','过程无法独立证明','角色缺失'])assert.ok(system.includes(text),'缺少过程规则：'+text);
});
await check('夹具逐字节不变且网络调用为零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(fixtureBytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
