const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 只读最终run5，真实生产声明与内存边界桩；禁网，不代表新增视觉验收。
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
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-final.json"),fixtureBytes=readAgentFixtureSync(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const saved=JSON.parse(fixtureBytes).v1.find(r=>r.id==='agent_sbAQb1MaKJujK6'),hostDir=resolve('src/core/agentRuntime');
const mocks={
 './store':'export const getAgentRun=()=>{throw Error("禁止真实Store")};export const changeAgentRun=async()=>{throw Error("禁止真实写入")};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 './models':'export {agentFingerprint} from "./fingerprint";export const exactAgentModel=()=>{throw Error("禁止真实选模")};',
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
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
};
const byPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
// 抽取真实声明，避免载入总控的Store和执行器；运行原解析器与原schema。
function declarations(file,names){const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);return names.map(name=>{const n=source.statements.find(n=>ts.isFunctionDeclaration(n)?n.name?.text===name:ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(source)===name));assert.ok(n,'缺真实声明 '+name);return n.getText(source);}).join('\n');}
const supervisor=declarations('src/core/agentRuntime/goalSupervisor.ts',['SYSTEM','parseDecision']);
const plan=declarations('src/core/agentRuntime/plan.ts',['AGENT_ROLES','AGENT_FIELDS','agentPlanJsonSchema','object','keys','str','list','validateAgentPlan']);
const extra=`import {AGENT_DERIVED_FIELDS,agentDerivedFieldSchema,isAgentDerivedKind,validateAgentDerivedData,validateAgentDerivedSources} from './src/core/agentRuntime/derivedTask.ts';
import {AGENT_IMAGE_OUTPUT_FIELDS,agentImageOutputFieldSchema,validateAgentImageOutputData} from './src/core/agentRuntime/imageOutputOptions.ts';
import {getAgentDerivedCapability} from './src/core/agentRuntime/derivedCapabilities/index.ts';
import {agentFingerprint as fingerprint} from './src/core/agentRuntime/fingerprint.ts';
import {expandAgentGoalEvidenceView,sameAgentGoalEvidence,agentGoalContextTextSources} from './src/core/agentRuntime/goalContext.ts';
import {resolveAgentGoalDeliveryEvidence} from './src/core/agentRuntime/goalDeliveryEvidence.ts';
import {AGENT_IMAGE_MAX_COUNT} from './src/core/imageCount.ts';
${supervisor}\n${plan}\nexport {SYSTEM,parseDecision};
export * from './src/core/services/codexOutputSchema.ts';`;
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:['goalDeliveryEvidence','goalDeliveryProtocol','goalPlan','fingerprint'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`).join('\n')+'\n'+extra,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网宿主边界',setup(b){
 b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return byPath.has(path)&&(!path.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path,namespace:'stub'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:byPath.get(a.path),loader:'ts',resolveDir:hostDir}));
}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const decision=p=>({action:'complete',summary:'隔离逐项支持判断',evidenceSchemaVersion:1,evidenceFingerprint:p.sourceFingerprint,assessments:Object.fromEntries(p.rows.map(row=>[row.id,{candidateIds:row.candidateIds,verdict:'supported',reason:'本项采用当前真实登记产物（隔离测试）'}]))});
function fixture(){
 const run=structuredClone(saved),task=run.tasks.find(t=>t.id==='illustration'),attempt=task.attempts.at(-1),review=run.goalLifecycle.reviews.at(-1);
 const asset={id:task.outputAssetIds[0],kind:'image',name:'内存插画',path:'G:/fixture-media-goal.png',boardId:run.boardId,agentRun:{runId:run.id,taskId:task.id,attemptId:attempt.id}};
 const layout=run.goalSupervisor.toolReceipts.filter(t=>t.tool==='canvas.arrange'&&t.args.operation==='apply').at(-1);
 const nodes=layout.result.data.receipt.nodePositions.map(p=>({id:p.id,type:run.tasks.find(t=>t.nodeId===p.id)?.kind??'note',data:{},position:{x:p.x,y:p.y},...(p.parentId?{parentId:p.parentId}:{})}));
 const ctx={boardId:run.boardId,conversationId:run.conversationId,nodes,edges:[],assets:[asset],assetVersions:{},nodeSourceHashes:{},assetByteHashes:{[asset.id]:review.report.binding.artifacts[0].sha256},reuseSourceHashes:{},taskSources:{[task.id]:{input:attempt.signature,output:attempt.outputFingerprint,lifecycleSource:review.sourceSnapshot}}};
 return{run,ctx,task,attempt,review,asset,packet:()=>api.buildAgentGoalDeliveryEvidence(run,ctx)};
}
const media=p=>p.candidates.find(c=>c.kind==='media');
const seal=p=>{p.sourceFingerprint=api.agentFingerprint(api.agentGoalDeliveryPacketCore(p));return p;};
const parse=(f,p,current=p,advertised=p)=>api.parseDecision(JSON.stringify(decision(p)),{run:f.run,frozen:p,current,requestUser:JSON.stringify({deliveryEvidence:advertised})});
await check('最终run5候选携带绑定PASS的四条完整视觉证据，只读且不反写审核',()=>{
 const f=fixture(),before=JSON.stringify(f.run),p=f.packet(),review=media(p).facts.review;
 assert.equal(review?.verdict,'PASS');assert.equal(review.findings.length,4);
 assert.deepEqual(review.findings,f.review.report.findings.map(({criterion,status,evidence})=>({criterion,status,evidence})));
 assert.deepEqual(review.findings.map(x=>x.criterion),['req-extra-4','req-extra-5','req-extra-6','req-extra-7']);
 assert.equal(JSON.stringify(f.run),before);assert.equal(JSON.stringify(review).includes('binding'),false);assert.equal(JSON.stringify(review).includes('base64'),false);
 const copy=f.packet();review.findings[0].evidence='修改包不能反写审核';assert.notEqual(media(copy).facts.review.findings[0].evidence,review.findings[0].evidence);
});
await check('全部14行supported后新请求解析及complete结构校验通过',()=>{
 const f=fixture(),p=f.packet(),current=f.packet();assert.equal(p.schemaVersion,1);assert.equal(p.rows.length,14);
 assert.ok(p.rows.every(row=>row.candidateIds.length));assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,current,decision(p)).ready,true);
 const complete=parse(f,p,current);assert.equal(complete.action,'complete');assert.deepEqual(api.verifyAgentGoalCompletion(f.run,complete.coverage),{ok:true});
});
await check('摘要只取该候选绑定的最新PASS审核，不串用旧审核',()=>{
 const f=fixture(),old=structuredClone(f.review);old.id='旧审核';old.report.findings[0].evidence='旧结论';f.run.goalLifecycle.reviews.unshift(old);
 const c=media(f.packet());assert.equal(c.facts.reviewId,f.review.id);assert.deepEqual(c.facts.review.findings,f.review.report.findings.map(({criterion,status,evidence})=>({criterion,status,evidence})));
});
await check('400字边界保留完整，超限整条省略并注明数量，不留下误导残句',()=>{
 const f=fixture(),base=f.review.report.findings[0],exact='界'.repeat(400),long='超'.repeat(400)+'但图中实际存在文字，不能忽略';
 f.review.report.findings=[{...base,evidence:exact},{...base,criterion:'too-long',evidence:long},f.review.report.findings[1]];
 const before=JSON.stringify(f.review),s=media(f.packet()).facts.review;
 assert.deepEqual(s.findings.map(x=>x.evidence),[exact,f.review.report.findings[2].evidence]);assert.equal(s.omittedFindings,1);assert.match(s.omission,/整条省略/);assert.match(s.omission,/未截断/);assert.equal(JSON.stringify(f.review),before);
});
await check('摘要条数、总量及criterion均有界，媒体编码整条省略',()=>{
 for(const [count,evidence]of [[100,'完整短句。'],[100,'总'.repeat(390)+'。']]){
  const f=fixture(),base=f.review.report.findings[0];f.review.report.findings=Array.from({length:count},(_,i)=>({...base,criterion:'criterion-'+i,evidence}));
  const s=media(f.packet()).facts.review;assert.ok(s.findings.length>0&&s.findings.length<=24);assert.ok(JSON.stringify(s.findings).length<=4000);assert.equal(s.omittedFindings,count-s.findings.length);assert.match(s.omission,/整条省略/);
  for(const item of s.findings)assert.equal(item.evidence,evidence);
 }
 const f=fixture(),base=f.review.report.findings[0];f.review.report.findings=[{...base,criterion:'长'.repeat(10000)},{...base,evidence:'data:image/png;base64,AAAA'},base];
 const s=media(f.packet()).facts.review;assert.equal(s.findings.length,1);assert.equal(s.omittedFindings,2);assert.equal(JSON.stringify(s).includes('data:image'),false);
});
await check('media/layout明确complete后自动S3，排版以真实apply为据',()=>{
 const f=fixture(),p=f.packet(),m=media(p),layouts=p.candidates.filter(c=>c.kind==='layout');assert.ok(layouts.length);
 for(const text of [m.facts.fileInspection,...layouts.map(c=>c.facts.inspection)]){assert.doesNotMatch(text,/仍须S3/);assert.match(text,/complete.*后.*程序自动.*S3/);}
 assert.match(m.facts.fileInspection,/无需等待.*审核结论.*内容支持/);assert.ok(layouts.every(c=>/真实.*apply.*排版证据/.test(c.facts.inspection)));
});
await check('SYSTEM保持协议2，说明独立审核、布局回执及禁止文字任务检查媒体',()=>{
 assert.ok(api.SYSTEM.startsWith('MOMO_GOAL_DECISION_PROTOCOL:2\n'));
 assert.match(api.SYSTEM,/media.*生命周期视觉审核.*实际产物.*独立检查.*findings.*supported/);
 assert.match(api.SYSTEM,/layout.*当前范围.*canvas\.arrange.*apply.*回执/);
 assert.match(api.SYSTEM,/S3.*complete.*后.*程序.*执行/);assert.match(api.SYSTEM,/不要追加文字任务.*图片.*视频/);
});
await check('新facts指纹自洽，冻结/广告/重建一致，篡改与旧决定拒绝',()=>{
 const f=fixture(),p=f.packet();assert.equal(p.sourceFingerprint,f.packet().sourceFingerprint);assert.doesNotThrow(()=>parse(f,p,f.packet()));
 const changed=structuredClone(p);media(changed).facts.review.findings[0].evidence='被改写';
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,changed,decision(p)).ready,false);seal(changed);assert.notEqual(changed.sourceFingerprint,p.sourceFingerprint);
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,changed,decision(p)).ready,false);assert.throws(()=>parse(f,p,p,changed),/归档请求.*不匹配/);
 f.review.report.findings[0].evidence='更新后的完整审核证据。';const fresh=f.packet();assert.notEqual(fresh.sourceFingerprint,p.sourceFingerprint);
 assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,p,fresh,decision(p)).ready,false);assert.doesNotThrow(()=>parse(f,fresh,f.packet()));
});
await check('无摘要的旧v1回执依自身请求核验，不按新构造器重建，篡改仍拒绝',()=>{
 const f=fixture(),old=f.packet();for(const c of old.candidates){if(c.kind==='media'){delete c.facts.review;c.facts.fileInspection='仍须S3检查实际字节与当前文件';}if(c.kind==='layout')c.facts.inspection='同源实际位置/语义分区事实，最终仍须S3';}seal(old);
 assert.notEqual(old.sourceFingerprint,f.packet().sourceFingerprint);const raw=decision(old);
 f.run.goalSupervisor.receipts=[{id:'旧v1-complete',round:1,status:'accepted',request:{system:'MOMO_GOAL_DECISION_PROTOCOL:2',user:JSON.stringify({deliveryEvidence:old})},responseText:JSON.stringify(raw)}];
 const before=JSON.stringify(f.run),records=api.archivedAgentGoalDeliveryCompletions(f.run);assert.equal(records.length,1);assert.equal(records[0].packet.sourceFingerprint,old.sourceFingerprint);assert.equal(JSON.stringify(f.run),before);
 const forged=structuredClone(f.run),receipt=forged.goalSupervisor.receipts[0],user=JSON.parse(receipt.request.user);user.deliveryEvidence.sourceFingerprint='forged';receipt.request.user=JSON.stringify(user);assert.throws(()=>api.archivedAgentGoalDeliveryCompletions(forged));
});
const draft=mode=>({summary:'文本创作',assumptions:[],questions:[],tasks:[{id:'text',goal:'写一段说明',kind:'llmText',data:{op:'custom',custom:'写一段说明',...(mode===undefined?{}:{customMode:mode})},dependsOn:[],inputs:['source'],agent:'creative',skills:[]}]});
await check('customMode schema仅edit/create且可选，与原本地校验一致',()=>{
 const schema=api.agentPlanJsonSchema([],['source']),variants=schema.properties.tasks.items.anyOf.filter(v=>v.properties.kind.const==='llmText');assert.equal(variants.length,2);
 for(const v of variants){assert.deepEqual(v.properties.data.properties.customMode,{enum:['edit','create']});assert.ok(!v.properties.data.required.includes('customMode'));}
 for(const mode of [undefined,'edit','create'])assert.doesNotThrow(()=>api.validateAgentPlan(draft(mode),['source']));
 for(const mode of ['review','visual_review','',null])assert.throws(()=>api.validateAgentPlan(draft(mode),['source']));
});
await check('Codex严格适配保留模式枚举与可选null还原，合法模式通过原校验',()=>{
 const schema=api.agentPlanJsonSchema([],['source']),adapter=api.codexStrictSchemaAdapter(schema);assert.ok(adapter);assert.equal(api.codexOutputSchemaIncompatibility(adapter.schema),undefined);
 const variants=adapter.schema.properties.tasks.items.anyOf.filter(v=>v.properties.kind.const==='llmText');assert.equal(variants.length,2);
 for(const v of variants)assert.deepEqual(v.properties.data.properties.customMode,{anyOf:[{enum:['edit','create']},{type:'null'}]});
 for(const mode of [undefined,'edit','create']){const wire=draft(mode);if(mode===undefined)wire.tasks[0].data.customMode=null;const restored=adapter.restore(wire);assert.deepEqual(restored,draft(mode));assert.doesNotThrow(()=>api.validateAgentPlan(restored,['source']));}
 assert.throws(()=>api.validateAgentPlan(adapter.restore(draft('review')),['source']));
});
await check('夹具逐字节不变且网络调用为零',()=>{assert.equal(hash(readAgentFixtureSync(fixturePath)),hash(fixtureBytes));assert.equal(network,0);});
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
