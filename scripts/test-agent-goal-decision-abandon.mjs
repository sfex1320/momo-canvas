// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync, isolateLocalGoalTemplates } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实总控、继续入口与卡片共享判定；所有运输边界禁网，夹具只读。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire,syncBuiltinESMExports} from 'node:module';
import {resolve,dirname,extname} from 'node:path';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let network=0,passed=0,failed=0;
const deny=()=>{network++;throw Error('禁止网络、模型请求');};
globalThis.fetch=deny;globalThis.WebSocket=class{constructor(){deny();}};
for(const [module,names] of [['node:http',['request','get']],['node:https',['request','get']],['node:net',['connect','createConnection']],['node:tls',['connect']],['node:dgram',['createSocket']]])for(const name of names)require(module)[name]=deny;
syncBuiltinESMExports();
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-decision-cancel.json"),bytes=await readAgentFixture(fixturePath);
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(bytes),'fb636a0f0f664dbc8dcca3b3f38a0bfab48ba735af98be1646717d6a4dfab1a8');
const saved=JSON.parse(bytes).v1.find(r=>r.id==='agent_MaLj-qT6mf3Kvs');assert(saved);
const modules=['goalContext','capabilityDemand','goalReadCapability','goalPlan','goalPreflight','goalResume','planningPolicy','goalSupervisor','goalSupervisorHost','goalReadOutput','goalLifecycleRecords','assetHandleRecovery','imageRequestLedger','reusedAssetEvidence','fingerprint','taskDisposition','knownInvalidContentReview','goalContinuationWindow','goalDeliveryEvidence','goalDeliveryProtocol','goalNegativeImage','enhanceRequirementEvidence','enhanceRequirement','callLimits'];
modules.push('callLimitPolicy','textDeliverables','capabilityDemand');
const real=new Set([...modules.map(n=>resolve('src/core/agentRuntime',n+'.ts')),resolve('src/core/capability/index.ts')]),boundaries=new Map();
const target=(file,spec)=>resolve(dirname(file),spec+(extname(spec)?'':spec.endsWith('capability')?'/index.ts':'.ts'));
for(const file of real){const source=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);for(const node of source.statements){
 if(!ts.isImportDeclaration(node)||node.importClause?.isTypeOnly)continue;
 const key=target(file,node.moduleSpecifier.text);if(real.has(key))continue;
 const names=boundaries.get(key)??new Set();boundaries.set(key,names);
 for(const item of node.importClause?.namedBindings?.elements??[])if(!item.isTypeOnly)names.add((item.propertyName??item.name).text);
}}
// 动态人工媒体入口不在原静态import清单；默认拒绝桩保留意外调用失败。
boundaries.set(resolve('src/core/agentRuntime/manualMedia.ts'),new Set(['prepareAgentManualMediaQuestion','acceptAgentManualMediaAnswer']));
boundaries.set(resolve('src/core/agentRuntime/derivedPlanContext.ts'),new Set(['agentPlanSourceImageSizes','agentDerivedPlanImageSizes']));
// 总控观察读取真实的媒体范围、派生目录和证明；普通目标夹具单独隔离本地模板宿主。
const pureReal=new Set(['derivedCapabilities/index','derivedQuality','derivedTask','goalMediaScope','goalTaskScope'].map(n=>resolve('src/core/agentRuntime',n+'.ts')));
const state=globalThis.__decisionAbandon={};
// 这里只登记停止回调；不调用回调、不结算或写入任何任务记录。
const special={
 registerAgentLedgerSettler:'callback=>{if(typeof callback!=="function")throw Error("停止回调必须是函数");}',
 agentGoalCurrentPassedTexts:'()=>[]',requiresSemanticCanvasSections:'()=>false',
 getAgentRun:'()=>globalThis.__decisionAbandon.run',loadAgentRuns:'async()=>{}',changeAgentRun:'async(_id,fn)=>{const s=globalThis.__decisionAbandon,before=s.run,next=fn(structuredClone(before));s.validate(before,next);s.run=next}',
 useAgentRuns:'{getState:()=>({runs:[globalThis.__decisionAbandon.run]})}',
 useBoard:'{getState:()=>({loaded:true,activeId:globalThis.__decisionAbandon.run.boardId,nodes:[],edges:[]})}',
 useAgent:'{getState:()=>({conversationId:globalThis.__decisionAbandon.run.conversationId})}',
 useAssets:'{getState:()=>({loaded:false,items:[]})}',
 trackRunCommand:'async(_label,_scope,fn)=>fn()',
};
const runtime=`export async function withAgentGoalRunOwnership(_id,signal,fn){signal.throwIfAborted();const s=globalThis.__decisionAbandon;if(s.owned){s.handoffs++;return;}s.owned=true;try{return await fn(signal)}finally{s.owned=false}}`;
// 只提取现有卡片导出的纯判定，保留真实共享待决函数，避免挂载React或桌面。
const feedPath=resolve('src/modules/agent/AgentRunFeed.tsx'),feed=ts.createSourceFile(feedPath,await fs.readFile(feedPath,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const feedFunction=feed.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentRunFeedBlockReason');assert(feedFunction);
const feedSource=`import {agentGoalHasPendingReceipt} from './src/core/agentRuntime/goalResume';import {agentPlanningRetrySource} from './src/core/agentRuntime/planningPolicy';${['hasPendingAgentGroupInput','hasPendingAgentAssetReplacement','hasPendingAgentInputRebind','hasPendingAgentSeedUpdate','hasPendingAgentImageSizeUpdate','hasPendingAgentVideoDurationUpdate'].map(n=>`const ${n}=()=>false;`).join('')}\n${feedFunction.getText(feed)}`;
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:modules.map(n=>`export * from './src/core/agentRuntime/${n}';`).join('')+feedSource,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'离线依赖边界',setup(b){blockUncoveredMultiStage(b);isolateLocalGoalTemplates(b);
 b.onResolve({filter:/.*/},a=>{if(!a.importer)return;const key=target(a.importer,a.path);if(real.has(key)||pureReal.has(key))return{path:key};if(real.has(a.importer)){
  if(a.path==='./runtime')return{path:'runtime',namespace:'stub'};
  assert(boundaries.has(key),'未声明边界：'+key);return{path:key,namespace:'stub'};
 }});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:a.path==='runtime'?runtime:[...boundaries.get(a.path)].map(n=>`export const ${n}=${special[n]??'()=>{throw Error("禁止调用执行边界：'+n+'")}'};`).join('\n')}));
}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
state.validate=(before,next)=>{api.assertAgentGoalTransition(before.goalSupervisor,next.goalSupervisor);api.validateAgentGoalRun(next);};
const fresh=()=>structuredClone(saved),last=r=>r.goalSupervisor.receipts.at(-1),scope=r=>({boardId:r.boardId,conversationId:r.conversationId});
const cancelError='已取消 Codex 请求；已提交的远程计算可能仍计入额度',cancelEvent='总控已取消；调用结果未知，不会重发';
const rows=[],check=async(name,fn)=>{try{await fn();passed++;rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){failed++;rows.push({name,status:'FAIL',error:e.stack});console.error('FAIL '+name+': '+e.stack);}};
function ready(){const r=fresh();r.goalSupervisor.receipts.pop();r.goalSupervisor.phase='ready';r.goalSupervisor.pauseReason=undefined;return r;}
function ports(read,write,callModel){return{get:read,change:async fn=>write(fn(read())),model:()=>({key:read().goalSupervisor.modelKey,signature:read().goalSupervisor.modelsSignature,estimatedCost:0}),callModel,observation:()=>({}),toolCatalog:()=>[],executeBatch:deny,appendTasks:deny,reworkTask:deny};}
const waitDecision=JSON.stringify({action:'wait',summary:'等待下一步',question:{id:'offline_wait',text:'等待用户下一步操作',options:['继续'],requirementChange:false}});
try{
 await check('真实夹具：最后取消决定不待决，原画布对话和运行卡片放行且账本不变',()=>{
  const r=fresh(),before=structuredClone(r);assert.equal(last(r).error,cancelError);assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),false);
  assert.equal(api.agentGoalHasPendingReceipt(r),false);assert.equal(api.agentKnownGoalResumeBlockReason(r,scope(r)),'');assert.equal(api.agentRunFeedBlockReason(r),'');assert.deepEqual(r,before);
 });
 await check('显式新标记独立于旧桥错误文案；unknown有回复仍阻断',()=>{
  const r=fresh();last(r).abandoned='user-stop';last(r).error='其它模型的取消';r.goalSupervisor.pauseReason='error';
  assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),false);
  for(const response of ['收到的决定',' ']){last(r).responseText=response;assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),true);}
 });
 const negatives=[
  ['网络错误',r=>last(r).error='网络断开'],['错误文案前缀',r=>last(r).error+='！'],['错误缺失',r=>delete last(r).error],
  ['已有回复',r=>last(r).responseText='原回复'],['取消事件缺失',r=>r.events=r.events.filter(e=>e.message!==cancelEvent)],
  ['事件类型错误',r=>r.events.find(e=>e.message===cancelEvent).type='control'],['事件文案非精确',r=>r.events.find(e=>e.message===cancelEvent).message+='！'],
  ['事件早于提交',r=>r.events.find(e=>e.message===cancelEvent).at=last(r).startedAt-1],['事件与提交同时',r=>r.events.find(e=>e.message===cancelEvent).at=last(r).startedAt],
  ['非用户暂停',r=>r.goalSupervisor.pauseReason='unknown'],['暂停原因缺失',r=>delete r.goalSupervisor.pauseReason],
 ];
 for(const [name,mutate] of negatives)await check('旧记录缺少条件仍待决：'+name,()=>{const r=fresh();mutate(r);assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),true);assert.match(api.agentRunFeedBlockReason(r),/调用结果尚未确认/);});
 for(const status of ['intent','received'])await check(status+'即使带放弃标记仍待决',()=>{const r=fresh();last(r).status=status;last(r).abandoned='user-stop';assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),true);});
 await check('新调用abort抛错：标记user-stop且保留调用、原轮数与预算',async()=>{
  let r=ready();const before=structuredClone(r),c=new AbortController();
  await api.runAgentGoalSupervisor(ports(()=>r,v=>r=v,async()=>{c.abort();throw Error(cancelError);}),c.signal);
  const receipt=last(r);assert.equal(receipt.status,'unknown');assert.equal(receipt.abandoned,'user-stop');assert.equal(receipt.responseText,undefined);
  assert.equal(r.planningCalls,before.planningCalls+1);assert.equal(api.agentCallsWithImageRequests(r),api.agentCallsWithImageRequests(before)+1);
  assert.equal(receipt.round,before.goalSupervisor.round+1);assert.equal(r.goalSupervisor.round,before.goalSupervisor.round);assert.equal(r.goalSupervisor.receipts.length,before.goalSupervisor.receipts.length+1);
  assert.equal(r.goalSupervisor.pauseReason,'user');assert.equal(api.agentGoalReceiptHasPendingResult(r,receipt),false);assert.deepEqual(r.limits,before.limits);
  assert.deepEqual(r.tasks,before.tasks);assert.deepEqual(r.goalSupervisor.toolReceipts,before.goalSupervisor.toolReceipts);
 });
 await check('新调用非abort网络异常仍待决，无放弃标记',async()=>{
  let r=ready();await api.runAgentGoalSupervisor(ports(()=>r,v=>r=v,async()=>{throw Error('网络断开');}),new AbortController().signal);
  assert.equal(last(r).status,'unknown');assert.equal(last(r).abandoned,undefined);assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),true);
 });
 await check('已经返回文本后才abort：保留回复且不能标为放弃',async()=>{
  let r=ready();const c=new AbortController();await api.runAgentGoalSupervisor(ports(()=>r,v=>r=v,async()=>{c.abort();return waitDecision;}),c.signal);
  assert.equal(last(r).status,'unknown');assert.equal(last(r).responseText,waitDecision);assert.equal(last(r).abandoned,undefined);assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),true);
 });
 await check('已保存回复后落盘异常并abort：仍待决，不误放弃',async()=>{
  let r=ready(),failedWrite=false;const c=new AbortController();const p=ports(()=>r,v=>r=v,async()=>waitDecision),change=p.change;
  p.change=async fn=>{await change(fn);if(!failedWrite&&last(r)?.status==='received'){failedWrite=true;c.abort();throw Error('保存后取消');}};
  await api.runAgentGoalSupervisor(p,c.signal);assert.equal(last(r).responseText,waitDecision);assert.equal(last(r).abandoned,undefined);assert.equal(api.agentGoalReceiptHasPendingResult(r,last(r)),true);
 });
 await check('真实resume保持旧回执，清暂停后重开总控；新请求不重放旧请求',async()=>{
  Object.assign(state,{run:fresh(),owned:false,handoffs:0});const before=structuredClone(state.run);
  await api.resumeAgentPersistentGoal(before.id,new AbortController().signal);assert.equal(state.handoffs,1);assert.equal(state.run.goalSupervisor.phase,'ready');assert.equal(state.run.goalSupervisor.pauseReason,undefined);
  assert.deepEqual(state.run.goalSupervisor.receipts,before.goalSupervisor.receipts);assert.deepEqual(state.run.tasks,before.tasks);assert.equal(state.run.planningCalls,before.planningCalls);
  assert.equal(api.agentGoalHasPendingReceipt(state.run),false);assert.equal(api.agentRunFeedBlockReason(state.run),'');
  let submitted;await api.runAgentGoalSupervisor(ports(()=>state.run,v=>state.run=v,async request=>{assert.equal(submitted,undefined);submitted=request;return waitDecision;}),new AbortController().signal);
  assert(submitted);assert.notEqual(submitted.user,last(before).request.user);assert.equal(last(state.run).status,'accepted');assert.notEqual(last(state.run).id,last(before).id);
  assert.equal(state.run.planningCalls,before.planningCalls+1);assert.equal(state.run.goalSupervisor.round,before.goalSupervisor.round+1);assert.deepEqual(state.run.goalSupervisor.receipts.slice(0,-1),before.goalSupervisor.receipts);
  // 后续其它停止原因也不能重新堵住已由真人明确放弃的旧决定。
  state.run.goalSupervisor.pauseReason='error';state.run.events=[];assert.equal(api.agentGoalHasPendingReceipt(state.run),false);
  const edited=structuredClone(state.run);edited.goalSupervisor.receipts.find(x=>x.id===last(before).id).responseText='迟到回复';assert.equal(api.agentGoalHasPendingReceipt(edited),true);assert.throws(()=>api.validateAgentGoalRun(edited),/旧取消决定确认/);
  const removed=structuredClone(state.run.goalSupervisor);removed.decisionAbandonments=[];assert.throws(()=>api.assertAgentGoalTransition(state.run.goalSupervisor,removed),/既有确认不可改写/);
 });
 await check('trailingInvalid只统计invalid：已放弃决定不消耗一次自动纠错',async()=>{
  let r=fresh();last(r).abandoned='user-stop';r.goalSupervisor.phase='ready';let calls=0;
  await api.runAgentGoalSupervisor(ports(()=>r,v=>r=v,async()=>{calls++;return '无效回复';}),new AbortController().signal);
  assert.equal(calls,2);assert.deepEqual(r.goalSupervisor.receipts.slice(-2).map(x=>x.status),['invalid','invalid']);assert.equal(r.goalSupervisor.phase,'stopped');assert.equal(api.agentGoalObservation(r).decisionFeedback.consecutiveInvalidCount,2);
  await api.runAgentGoalSupervisor(ports(()=>r,v=>r=v,async()=>{calls++;return '无效回复';}),new AbortController().signal);assert.equal(calls,2);
 });
 await check('其它unknown与作用域、预算门保持严格',()=>{
  for(const kind of ['llmText','imageGen']){const r=fresh(),task=r.tasks.find(t=>t.kind===kind);assert(task);task.attempts.push({id:'unknown-attempt',status:'unknown'});assert.equal(api.agentGoalHasPendingReceipt(r),true);}
  const r=fresh();assert.match(api.agentKnownGoalResumeBlockReason(r,{...scope(r),boardId:'other'}),/原目标的画布和对话/);assert.match(api.agentKnownGoalResumeBlockReason(r,{...scope(r),conversationId:'other'}),/原目标的画布和对话/);
  r.planningCalls=r.limits.maxCalls;assert.match(api.agentKnownGoalResumeBlockReason(r,scope(r)),/调用预算已耗尽/);
 });
}finally{
 assert.deepEqual(await readAgentFixture(fixturePath),bytes,'只读夹具字节不变');assert.equal(network,0);
 await fs.mkdir(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/goal-decision-abandon',{recursive:true});await fs.writeFile((process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/goal-decision-abandon')+'/test-results.json',JSON.stringify({passed,failed,network,fixtureSHA256:sha(bytes),rows},null,2));
 console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
}
