const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 只读真实run8；仅桩化宿主边界，禁网，不代表新增模型或视觉验收。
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
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json"),fixtureBytes=readAgentFixtureSync(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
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
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:['goalDeliveryEvidence','goalDeliveryProtocol','goalPlan','content','fingerprint'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网宿主边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(path)?{path,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
function fixture(){
 const run=structuredClone(saved),image=run.tasks.find(t=>t.id==='illustration'),attempt=image.attempts.at(-1),review=run.goalLifecycle.reviews.find(v=>v.taskId===image.id&&v.attemptId===attempt.id);
 const asset={id:image.outputAssetIds[0],kind:'image',name:'内存插画',path:'G:/fixture-text-row.png',boardId:run.boardId,agentRun:{runId:run.id,taskId:image.id,attemptId:attempt.id}};
 const layout=run.goalSupervisor.toolReceipts.find(t=>t.tool==='canvas.arrange'&&t.args.operation==='apply');
 const nodes=layout.result.data.receipt.nodePositions.map(p=>{const task=run.tasks.find(t=>t.nodeId===p.id);return{id:p.id,type:task?.kind??'note',data:{...structuredClone(task?.data??{}),...(task?.kind==='llmText'?{result:task.attempts.at(-1).textOutput}:{})},position:{x:p.x,y:p.y},...(p.parentId?{parentId:p.parentId}:{})};});
 const ctx={boardId:run.boardId,conversationId:run.conversationId,nodes,edges:[],assets:[asset],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{[asset.id]:review.report.binding.artifacts[0].sha256},reuseSourceHashes:{},taskSources:Object.fromEntries(run.tasks.filter(t=>t.attempts.length).map(t=>{const a=t.attempts.at(-1);return[t.id,{input:a.signature,output:a.outputFingerprint,lifecycleSource:run.goalLifecycle.reviews.find(v=>v.taskId===t.id&&v.attemptId===a.id)?.sourceSnapshot}];}))};
 return{run,ctx,packet:()=>api.buildAgentGoalDeliveryEvidence(run,ctx)};
}
const creative=(p,id)=>p.candidates.find(c=>c.kind==='creative'&&c.taskIds[0]===id);
const seal=p=>{p.sourceFingerprint=api.agentFingerprint(api.agentGoalDeliveryPacketCore(p));return p;};
function decision(p){
 const script=creative(p,'script')?.id,character=creative(p,'character')?.id,media=p.candidates.find(c=>c.kind==='media')?.id,layout=p.candidates.find(c=>c.kind==='layout')?.id;
 return{action:'complete',summary:'隔离逐行支持判断',evidenceSchemaVersion:1,evidenceFingerprint:p.sourceFingerprint,assessments:Object.fromEntries(p.rows.map(row=>[row.id,{candidateIds:row.kind==='layout'?[layout]:row.kind==='image'?[media]:row.kind==='assets'||['req-extra-3','req-extra-4'].includes(row.id)?[character]:row.id==='req-extra-5'?[script,character]:row.kind==='goal'||row.kind==='delivery'?[script,character,media]:[script],verdict:'supported',reason:'采用本行相关剧本、小传、插画或排版的真实来源（隔离判断）'}]))};
}
function textRow(f,title){f.run.goalSupervisor.deliverables=[{id:'text-role',kind:'text',title,sourceText:'却从不寄出',required:true,minCount:1}];}
await check('真实run8三条受阻行均出现剧本与小传的纯正文creative候选',()=>{
 const f=fixture(),before=JSON.stringify(f.run),p=f.packet(),s=creative(p,'script'),c=creative(p,'character');
 assert.equal(s.facts.textRole,'text');assert.equal(c.facts.textRole,'text');assert.ok(s.currentSourceVerified&&c.currentSourceVerified);
 for(const id of ['script','req-extra-1','req-extra-5'])assert.deepEqual(p.rows.find(r=>r.id===id).candidateIds,[s.id,c.id],id);
 assert.equal(JSON.stringify(f.run),before);assert.equal(p.schemaVersion,1);
});
await check('真实run8全部19行合理选择supported后resolve ready且完成结构验收通过',()=>{
 const f=fixture(),p=f.packet();assert.equal(p.rows.length,19);assert.ok(p.rows.every(row=>row.candidateIds.length));
 const result=api.resolveAgentGoalDeliveryEvidence(f.run,p,f.packet(),decision(p));assert.equal(result.ready,true,JSON.stringify(result));
 assert.deepEqual(result.coverage.find(c=>c.deliverableId==='req-extra-5').taskIds,['script','character']);
 assert.deepEqual(api.verifyAgentGoalCompletion(f.run,result.coverage),{ok:true});
});
await check('下游归档映射与来源审核不按纯正文合同再次硬匹配结构角色',()=>{
 const f=fixture(),p=f.packet(),raw=decision(p);
 f.run.goalSupervisor.receipts.push({id:'text-role-complete',round:1,status:'accepted',request:{user:JSON.stringify({deliveryEvidence:p})},responseText:JSON.stringify(raw)});
 const archived=api.archivedAgentGoalDeliveryCompletions(f.run);assert.equal(archived.length,1);assert.deepEqual(api.verifyAgentGoalCompletion(f.run,archived[0].coverage),{ok:true});
});
for(const [role,title]of [['script','剧本正文'],['storyboard','分镜正文'],['character','角色定义'],['scene','场景定义'],['style','Style Bible'],['prop','Prop Bible']])await check(`${role}结构角色行接受纯正文，仍须逐行supported`,()=>{
 const f=fixture();textRow(f,title);assert.equal(api.agentTextContract(title,'').kind,role);
 const p=f.packet(),s=creative(p,'script');assert.ok(p.rows[0].candidateIds.includes(s.id));
 const raw=decision(p);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,raw).ready,true);
 raw.assessments['text-role'].verdict='unverified';assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,raw).ready,false);
});
await check('explanation行拒绝text，伪填行候选也不能通过resolve',()=>{
 const f=fixture();textRow(f,'交付说明');const p=f.packet();assert.deepEqual(p.rows[0].candidateIds,[]);
 p.rows[0].candidateIds=[creative(p,'script').id];seal(p);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p)).ready,false);
});
await check('explanation只接受说明候选，无角色行仍只接受text',()=>{
 const f=fixture();f.run.tasks.find(t=>t.id==='script').goal='交付说明';textRow(f,'交付说明');
 const p=f.packet(),s=creative(p,'script'),c=creative(p,'character');assert.equal(s.facts.textRole,'explanation');assert.equal(c.facts.textRole,'text');assert.deepEqual(p.rows[0].candidateIds,[s.id]);
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p)).ready,true);
 textRow(f,'正文内容');assert.deepEqual(f.packet().rows[0].candidateIds,[c.id]);
 textRow(f,'剧本正文');assert.deepEqual(f.packet().rows[0].candidateIds,[c.id],'结构行不能接受explanation');
});
await check('currentSourceVerified=false不可用，冻结后改稿及伪填候选均拒绝',()=>{
 const f=fixture();textRow(f,'剧本正文');const frozen=f.packet();f.ctx.taskSources.script.input='changed';f.ctx.taskSources.character.input='changed';
 const p=f.packet();assert.ok(p.candidates.filter(c=>c.kind==='creative').every(c=>c.currentSourceVerified===false));assert.deepEqual(p.rows[0].candidateIds,[]);
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,frozen,p,decision(frozen)).ready,false);
 p.rows[0].candidateIds=[creative(p,'script').id];seal(p);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,p,decision(p)).ready,false);
});
await check('正文候选仍须审核通过，放宽角色不绕过待审核与硬失败',()=>{
 for(const mutate of [t=>{t.contentReviewPending=true;},t=>{t.attempts.at(-1).contentReviews.at(-1).status='unknown';},t=>{t.quality.push({rule:'semantic-content',passed:false,evidence:'隔离失败'});}]){
  const f=fixture();mutate(f.run.tasks.find(t=>t.id==='script'));assert.equal(creative(f.packet(),'script'),undefined);
 }
});
await check('文字数量仍按真实任务去重，两份正文不足三份',()=>{
 const f=fixture();textRow(f,'剧本正文');f.run.goalSupervisor.deliverables[0].minCount=3;const p=f.packet(),raw=decision(p);
 raw.assessments['text-role'].candidateIds=[creative(p,'script').id,creative(p,'character').id];
 const result=api.resolveAgentGoalDeliveryEvidence(f.run,p,p,raw);assert.equal(result.ready,false);assert.ok(result.todo.some(s=>s.includes('数量不足3')));
});
await check('夹具逐字节不变且网络调用为零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(fixtureBytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
