// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
// 真实Host观测与刷新事务；外部Store/模型/资产执行仅用内存边界，禁止网络或真实媒体任务。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withAgentSignatureMock } from './qa/agent-test-support.mjs';
const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=process.env.AGENT_ASSET_HANDLE_FIXTURE??path.resolve('scripts/fixtures/agent-host-contract-assets.json'),fixtureText=readFileSync(fixturePath,'utf8'),fixture=JSON.parse(fixtureText),native=fixture.runs.find(r=>r.id==='agent_0b0XV_tlVNafIw');
const originalFetch=globalThis.fetch;let network=0,checks=0;globalThis.fetch=()=>{network++;throw Error('本专项禁止网络');};
const mocks=withAgentSignatureMock({
 models: 'export {agentFingerprint} from '+JSON.stringify(path.resolve('src/core/agentRuntime/fingerprint.ts'))+';export const agentModelRegistry=()=>[{key:"w5gKFyrb::qwen3.5:27b",role:"chat"}];export const agentPlanningModelContext=models=>({models});export const agentModelsSignature=()=>globalThis.__assetObservation.run.goalSupervisor.modelsSignature;export const exactAgentModel=()=>({id:"w5gKFyrb",model:"qwen3.5:27b",protocol:"ollama"});export const safeAgentText=s=>String(s);',
 store: 'import {assertAgentAssetHandleTransition} from '+JSON.stringify(path.resolve('src/core/agentRuntime/assetHandleRecovery.ts'))+';export const getAgentRun=()=>globalThis.__assetObservation.run;export const loadAgentRuns=async()=>{};export const changeAgentRun=async(_id,fn)=>{const h=globalThis.__assetObservation;if(!h.allowWrites)throw Error("观测阶段禁止写账本");const next=fn(structuredClone(h.run));assertAgentAssetHandleTransition(h.run,next);h.run=next;h.writes++;};export const useAgentRuns={getState:()=>({loaded:true,runs:[globalThis.__assetObservation.run]})};',
 boardStore: 'export const useBoard={getState:()=>({loaded:true,activeId:globalThis.__assetObservation.run.boardId,nodes:globalThis.__assetObservation.nodes,edges:[]})};',
 agentStore: 'export const useAgent={getState:()=>({conversationId:globalThis.__assetObservation.run.conversationId})};',
 assetStore: 'export const useAssets={getState:()=>({loaded:true,items:globalThis.__assetObservation.assets,trash:[]})};',
 skillStore: 'export const useSkills={getState:()=>({skills:[]})};',comfyStore:'export const useComfy={getState:()=>({templates:[]})};',
 bridge: 'export const agentTaskNode=(_r,t)=>({id:t.nodeId,type:t.kind,data:{name:t.goal,result:t.attempts.at(-1)?.textOutput}});export const agentTaskSignature=(_r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(_r,t)=>t.outputFingerprint;',
 runtime:'export const withAgentGoalRunOwnership=()=>{throw Error("禁止运行节点")};export const appendAgentGoalTasks=withAgentGoalRunOwnership;export const reworkAgentGoalTask=withAgentGoalRunOwnership;export const startAgentGoalBatch=withAgentGoalRunOwnership;',
 llm:'export const chatStream=async(_card,messages)=>({text:await globalThis.__assetObservation.model(messages[0].text)});',
 pricing:'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',budget:'export const budgetGate=()=>({});',
});
try{
 const built=await build({stdin:{contents:"export {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost';export {runAgentGoalSupervisor} from './src/core/agentRuntime/goalSupervisor';export {createAgentGoalState} from './src/core/agentRuntime/goalPlan';export * from './src/core/capability';export {createReusedAssetReceipt} from './src/core/agentRuntime/reusedAssetEvidence';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'error',plugins:[{name:'isolated-memory-boundaries',setup(b){blockUncoveredMultiStage(b);b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.ts$/,'');if(mocks[name])return{path:name,namespace:'boundary'};});b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:root}));}}]});
 const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
 const h=globalThis.__assetObservation={run:structuredClone(native),nodes:[],assets:[],writes:0,modelCalls:0,allowWrites:false},old=structuredClone(h.run.goalSupervisor.toolReceipts.find(r=>r.tool==='assets.search')),before=structuredClone(h.run),ports=api.createAgentGoalSupervisorPorts(h.run.id,1000000);
 const restore=value=>{const copy=structuredClone(value);delete copy.assetHandleState;if(copy.result?.text?.$momoContextRef==='data')copy.result.text=JSON.stringify(copy.result.data);return copy;};
 const redacted=value=>{const copy=structuredClone(value);copy.result.data.assets.forEach(asset=>delete asset.handle);copy.result.text=JSON.stringify(copy.result.data);return copy;};
 let observation=ports.observation(h.run),projected=observation.tools.find(r=>r.id===old.id);
 assert.equal(projected.assetHandleState,'expired_previous_host');assert.deepEqual(restore(projected),redacted(old));assert(projected.result.data.assets.every(a=>!Object.hasOwn(a,'handle')));assert.equal(observation.originalGoal,native.goal);assert.deepEqual(h.run,before);checks+=5;
 // 当前Host的新成功搜索可用；TTL到期或新Host都不再广告旧定位符。
 const recent={...structuredClone(old),id:'controlled-current-host-search',at:Date.now(),result:structuredClone(old.result)};recent.result.data.assets[0].handle='controlled-current-handle';recent.result.text=JSON.stringify(recent.result.data);
 h.run.goalSupervisor.toolReceipts.push(recent);const saved=structuredClone(h.run);observation=ports.observation(h.run);
 assert.equal(observation.tools.find(r=>r.id===recent.id).assetHandleState,'current_host_search');assert.deepEqual(restore(observation.tools.find(r=>r.id===recent.id)),recent);assert.deepEqual(h.run,saved);checks+=3;
 const next=api.createAgentGoalSupervisorPorts(h.run.id,1000000).observation(h.run).tools.find(r=>r.id===recent.id);assert.equal(next.assetHandleState,'expired_previous_host');assert.deepEqual(restore(next),redacted(recent));checks+=2;
 h.run.goalSupervisor.toolReceipts.find(r=>r.id===recent.id).at=Date.now()-600001;const expired=ports.observation(h.run).tools.find(r=>r.id===recent.id);assert.equal(expired.assetHandleState,'expired_previous_host');assert(!Object.hasOwn(expired.result.data.assets[0],'handle'));checks+=2;
 const body=native.tasks.find(t=>t.id==='script_generation').attempts.at(-1).textOutput;assert.equal(observation.tasks.find(t=>t.id==='script_generation').attempts.at(-1).text.content,body);checks++;
 assert.equal(h.writes,0);assert.equal(h.modelCalls,0);assert.equal(network,0);checks+=3;

 const oldHandle=old.result.data.assets[0].handle,assetMetadata=old.result.data.assets[0],freshHandle='controlled-refreshed-handle',imageSrc='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR1cAAAAASUVORK5CYII=';
 api.registerCapability({id:'assets.search',risk:'read',title:'隔离真实查询边界',description:'同范围查询',inputSchema:{type:'object',properties:{query:{type:'string'},scope:{const:'board'},kind:{const:'image'}}},validate:args=>{assert.deepEqual(args,old.args);return args;},confirm:()=>({type:'none'}),run:(args,ctx)=>{
  h.calls.push({tool:'assets.search',args:structuredClone(args),signal:ctx.signal});assert.equal(ctx.signal,h.signal);const tx=h.run.assetHandleTransactions.at(-1);assert.equal(tx.phase,'search-intent');assert.equal(h.run.goalSupervisor.toolReceipts.find(r=>r.id===tx.searchReceiptId).status,'intent');
  const data=structuredClone(old.result.data);data.assets[0].handle=h.mismatch==='same-handle'?oldHandle:freshHandle;if(h.mismatch==='other-source')data.assets[0].id='another-asset';return{text:JSON.stringify(data),data};
 }});
 api.registerCapability({id:'assets.reuse',risk:'write',meta:{category:'asset',costClass:'none',goalCallable:true},title:'隔离原样复用边界',description:'同句柄与signal复用',inputSchema:{type:'object',properties:{handle:{type:'string'}}},validate:args=>{assert.equal(args.handle,freshHandle,'过期句柄绝不能进入复用执行');return args;},confirm:()=>({type:'none'}),run:async(args,ctx)=>{
  h.calls.push({tool:'assets.reuse',args:structuredClone(args),signal:ctx.signal});assert.equal(ctx.signal,h.signal);const tx=h.run.assetHandleTransactions.at(-1);assert.equal(tx.phase,'reuse-intent');assert.equal(h.run.goalSupervisor.toolReceipts.find(r=>r.id===tx.reuseReceiptId).status,'intent');
  const node={id:'controlled-reused-node',type:'image',position:{x:0,y:0},data:{src:imageSrc}};h.nodes.push(node);const receipt=await api.createReusedAssetReceipt(h.assets[0],node,h.run.boardId,h.run.conversationId,false);return{text:'内存边界已复用',data:{assetId:h.assets[0].id,nodeId:node.id,receipt}};
 }});
 async function refresh(mismatch){
  const goal='复用本画布已有图片资产“'+assetMetadata.name+'”，保留原样。',g=api.createAgentGoalState(goal,native.goalSupervisor.modelKey,native.goalSupervisor.modelsSignature);g.manifestFrozen=true;g.toolReceipts=[structuredClone(old)];
  h.run={schemaVersion:1,id:'controlled-asset-refresh',boardId:native.boardId,conversationId:native.conversationId,goal,mode:'autonomous',status:'paused',revision:1,createdAt:1,updatedAt:1,summary:'Host刷新契约',assumptions:[],questions:[],events:[],applied:true,modelsSignature:g.modelsSignature,contextSignatures:{},planningCalls:0,limits:{...native.limits,maxCalls:8},tasks:[],goalSupervisor:g};
  h.assets=[{id:assetMetadata.id,kind:'image',name:assetMetadata.name,path:'controlled-native-boundary.png',boardId:native.boardId}];h.nodes=[];h.calls=[];h.modelCalls=0;h.allowWrites=true;h.mismatch=mismatch;h.signal=new AbortController().signal;
  h.model=async raw=>{h.modelCalls++;const o=JSON.parse(raw);if(h.modelCalls===1){const source=o.tools.find(r=>r.id===old.id);assert.equal(source.assetHandleState,'expired_previous_host');assert(!Object.hasOwn(source.result.data.assets[0],'handle'));return JSON.stringify({action:'tool',summary:'采用已明确的原资产复用意图',tool:'assets.reuse',args:{handle:oldHandle}});}return JSON.stringify({action:'wait',summary:'隔离执行已结束',question:{id:'end',text:'保留本轮结果？',options:['保留'],requirementChange:false}});};
  await api.runAgentGoalSupervisor(api.createAgentGoalSupervisorPorts(h.run.id,1000000),h.signal);return structuredClone(h.run);
 }
 const completed=await refresh();assert.equal(completed.goalSupervisor.phase,'waiting_user',completed.goalSupervisor.stopReason);assert.deepEqual(h.calls.map(c=>c.tool),['assets.search','assets.reuse']);assert.deepEqual(h.calls[0].args,old.args);assert.deepEqual(h.calls[1].args,{handle:freshHandle});assert(h.calls.every(c=>c.signal===h.signal));assert.equal(h.modelCalls,2);checks+=6;
 const tx=completed.assetHandleTransactions[0],reuse=completed.goalSupervisor.toolReceipts.find(r=>r.id===tx.reuseReceiptId);assert.equal(tx.phase,'finished');assert.deepEqual(tx.originalArgs,{handle:oldHandle});assert.deepEqual(tx.effectiveArgs,{handle:freshHandle});assert.equal(reuse.args.handle,freshHandle);assert.equal(reuse.argumentResolution.freshSearchReceiptId,tx.searchReceiptId);assert.equal(reuse.result.data.receipt.assetId,assetMetadata.id);assert.deepEqual(completed.goalSupervisor.toolReceipts.find(r=>r.id===old.id),old);checks+=7;
 const retained=api.createAgentGoalSupervisorPorts(h.run.id,1000000).observation(h.run);assert.deepEqual(restore(retained.tools.find(r=>r.id===reuse.id)),reuse);assert.deepEqual(retained.reusedAssets,[{toolReceiptId:reuse.id,receipt:reuse.result.data.receipt}]);assert.deepEqual(h.run,completed);checks+=3;
 for(const mismatch of ['same-handle','other-source']){
  const failed=await refresh(mismatch);assert.notEqual(failed.goalSupervisor.phase,'completed');assert.equal(failed.goalSupervisor.phase,'stopped');assert.deepEqual(h.calls.map(c=>c.tool),['assets.search']);assert.equal(failed.assetHandleTransactions[0].phase,'unknown');assert.equal(failed.goalSupervisor.toolReceipts.filter(r=>r.tool==='assets.reuse').length,0);assert.deepEqual(failed.goalSupervisor.toolReceipts.find(r=>r.id===old.id),old);checks+=6;
 }
 assert.equal(readFileSync(fixturePath,'utf8'),fixtureText);assert.equal(network,0);checks+=2;
 console.log('PASS '+checks+'项：历史句柄脱敏、同Host/TTL边界、真实Host先刷新再持久化新参数及复用、旧句柄与异源拒绝、原回执保留；0网络/真实模型/磁盘资产写。');
}finally{delete globalThis.__assetObservation;globalThis.fetch=originalFetch;}
