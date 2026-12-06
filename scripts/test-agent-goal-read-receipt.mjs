const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实待决/继续/总控/证据逻辑；能力注册与外部执行边界离线隔离，夹具只读。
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
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run5-paused.json"),bytes=await readAgentFixture(fixturePath);
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(bytes),'1f9b83a430aea234071ec0da103683d88a8a24e41a65487d1442dff50a8b4e24');
const saved=JSON.parse(bytes).v1.find(r=>r.id==='agent_sbAQb1MaKJujK6');assert(saved);
const modules=['goalPreflight','goalResume','planningPolicy','goalSupervisor','goalReadOutput','goalLifecycleRecords','assetHandleRecovery','imageRequestLedger','reusedAssetEvidence','fingerprint','taskDisposition','knownInvalidContentReview','goalContinuationWindow','goalDeliveryEvidence','goalDeliveryProtocol','goalNegativeImage','callLimits'];
modules.push('callLimitPolicy','textDeliverables','capabilityDemand');
const real=new Set([...modules.map(n=>resolve('src/core/agentRuntime',n+'.ts')),resolve('src/core/capability/index.ts')]),boundaries=new Map();
const target=(file,spec)=>resolve(dirname(file),spec+(extname(spec)?'':spec.endsWith('capability')?'/index.ts':'.ts'));
for(const file of real){const source=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);for(const node of source.statements){
 if(!ts.isImportDeclaration(node)||node.importClause?.isTypeOnly)continue;
 const key=target(file,node.moduleSpecifier.text);if(real.has(key))continue;
 const names=boundaries.get(key)??new Set();boundaries.set(key,names);
 for(const item of node.importClause?.namedBindings?.elements??[])if(!item.isTypeOnly)names.add((item.propertyName??item.name).text);
}}
// 本测试的证据场景只含工具；任务正文审核及语义排版不参与本次判定。
const special={agentGoalCurrentPassedTexts:'()=>[]',requiresSemanticCanvasSections:'()=>false'};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:`export * from './src/core/capability/index';${['goalPreflight','goalResume','goalSupervisor','goalDeliveryEvidence','assetHandleRecovery'].map(n=>`export * from './src/core/agentRuntime/${n}';`).join('')}`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'离线依赖边界',setup(b){
 b.onResolve({filter:/.*/},a=>{if(!a.importer)return;const key=target(a.importer,a.path);if(real.has(key))return{path:key};if(real.has(a.importer)){assert(boundaries.has(key),'未声明边界：'+key);return{path:key,namespace:'stub'};}});
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:[...boundaries.get(a.path)].map(n=>`export const ${n}=${special[n]??'()=>{throw Error("禁止调用执行边界：'+n+'")}'};`).join('\n')}));
}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
// 真实注册表，能力执行一律拒绝；risk 与 meta.category 刻意分开覆盖。
const register=(id,risk,category=risk==='read'?'read':'edit')=>api.registerCapability({id,risk,source:id.startsWith('mcp__')?'mcp':'builtin',title:id,description:id,inputSchema:{type:'object',properties:{}},meta:{category},validate:deny,confirm:deny,run:deny});
register('canvas.media_context','read');register('canvas.arrange','write','read');register('assets.search','read');register('assets.reuse','write');register('offline.spend','spend');register('mcp__offline__read','read','external');
const fresh=()=>structuredClone(saved),last=r=>r.goalSupervisor.toolReceipts.at(-1),scope=r=>({boardId:r.boardId,conversationId:r.conversationId});
const rows=[],check=async(name,fn)=>{try{await fn();passed++;rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){failed++;rows.push({name,status:'FAIL',error:e.stack});console.error('FAIL '+name+': '+e.stack);}};
try{
 await check('真实停止夹具：只读unknown不待决且原画布/对话可显式继续，账本不变',()=>{
  const r=fresh(),before=structuredClone(r);assert.equal(r.goalSupervisor.pauseReason,'user');assert.equal(last(r).tool,'canvas.media_context');assert.equal(last(r).status,'unknown');assert.equal(last(r).result,undefined);
  assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),false);assert.equal(api.agentGoalHasPendingReceipt(r),false);assert.equal(api.agentKnownGoalResumeBlockReason(r,scope(r)),'');assert.deepEqual(r,before);
 });
 for(const [tool,pending] of [['canvas.arrange',true],['assets.reuse',true],['offline.spend',true],['unregistered.tool',true],['mcp__offline__read',false],['assets.search',false]])await check(tool+'的unknown遵守注册risk',()=>{
  const r=fresh();last(r).tool=tool;assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),pending);assert.equal(api.agentKnownGoalResumeBlockReason(r,scope(r)).includes('未知或在途回执'),pending);
 });
 await check('当前注册risk改写或注销后重新严格阻断',()=>{
  const r=fresh();register('canvas.media_context','write','read');assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),true);
  api.unregisterCapability('canvas.media_context');assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),true);register('canvas.media_context','read');
 });
 await check('只读intent仍待决，附带结果的unknown不被放行',()=>{
  const r=fresh();last(r).status='intent';assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),true);
  last(r).status='unknown';last(r).result={kind:'done',text:'不能采用的读取结果'};assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),true);
 });
 await check('goal.read_output保留专门预检路径，即使注册为read也不泛化放行',()=>{
  const r=fresh();last(r).tool='goal.read_output';assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),true);
  register('goal.read_output','read');try{assert.equal(api.agentGoalToolReceiptHasPendingResult(r,last(r)),true);}finally{api.unregisterCapability('goal.read_output');}
 });
 await check('只读资产查询关联在途事务时仍优先阻断',()=>{
  const r=fresh(),args={handle:'old-handle'},asset={id:'asset',handle:'old-handle',name:'测试原图',kind:'image',reusable:true,source:{boardId:r.boardId}};
  r.goal+='测试原图';r.goalSupervisor.receipts=[{id:'reuse-decision',round:1,status:'accepted',model:r.goalSupervisor.modelKey,responseText:JSON.stringify({action:'tool',tool:'assets.reuse',args})}];
  const old={id:'old-search',round:1,tool:'assets.search',args:{scope:'board',kind:'image',query:'测试原图'},status:'done',at:1,result:{kind:'done',data:{scope:'board',total:1,assets:[asset]}}};
  r.goalSupervisor.toolReceipts=[old];const tx=api.createAgentAssetHandleTransaction(r,'future-refresh',args,'asset-fingerprint','a'.repeat(64));
  tx.phase='search-intent';r.assetHandleTransactions=[tx];const reading={id:tx.searchReceiptId,round:1,tool:'assets.search',args:old.args,status:'unknown',at:tx.createdAt};r.goalSupervisor.toolReceipts.push(reading);
  assert.equal(api.agentAssetHandleTransactionPending(r,reading),true);assert.equal(api.agentGoalToolReceiptHasPendingResult(r,reading),true);
 });
 await check('图片/文字attempt及图片请求unknown仍阻断',()=>{
  for(const kind of ['imageGen','llmText']){const r=fresh(),task=r.tasks.find(t=>t.kind===kind);assert(task);r.goalSupervisor.toolReceipts=[];task.attempts.push({id:'unknown-attempt',status:'unknown'});assert.equal(api.agentGoalHasPendingReceipt(r),true);assert.match(api.agentKnownGoalResumeBlockReason(r,scope(r)),/未知或在途回执/);}
  const r=fresh();r.goalSupervisor.toolReceipts=[];r.tasks.find(t=>t.kind==='imageGen').attempts.push({id:'image-request',status:'done',imageRequests:[{status:'unknown'}]});assert.equal(api.agentGoalHasPendingReceipt(r),true);
 });
 await check('只读放行不绕过原画布/对话与预算门',()=>{
  const r=fresh();assert.match(api.agentKnownGoalResumeBlockReason(r,{...scope(r),boardId:'other'}),/原目标的画布和对话/);assert.match(api.agentKnownGoalResumeBlockReason(r,{...scope(r),conversationId:'other'}),/原目标的画布和对话/);
  r.planningCalls=r.limits.maxCalls;assert.match(api.agentKnownGoalResumeBlockReason(r,scope(r)),/调用预算已耗尽/);
 });
 for(const [tool,pending] of [['canvas.media_context',false],['canvas.arrange',true]])await check('真实总控循环与继续判定一致：'+tool,async()=>{
  let r=fresh(),modelChecks=0;last(r).tool=tool;const original=structuredClone(last(r));r.goalSupervisor.phase='ready';
  await api.runAgentGoalSupervisor({get:()=>r,change:async fn=>{r=fn(r);},model:()=>{modelChecks++;throw Error('离线模型预检边界');},callModel:deny,executeBatch:deny},new AbortController().signal);
  assert.equal(modelChecks,pending?0:1);assert.equal(r.goalSupervisor.pauseReason,pending?'unknown':'error');assert.deepEqual(last(r),original);
 });
 await check('交付证据只收双done：只读unknown及伪装done结果均不成为候选',()=>{
  const r=fresh();r.tasks=[];r.goal='排版';r.goalSupervisor.deliverables=[{id:'layout',title:'排版',kind:'layout',sourceText:'排版',scope:'board',required:true}];
  const done={id:'done-layout',round:1,tool:'canvas.arrange',args:{operation:'apply'},status:'done',at:1,result:{kind:'done',data:{applied:true,receipt:{schemaVersion:1,boardId:r.boardId,scope:'board',nodePositions:[{id:'node',x:0,y:0}]}}}};
  r.goalSupervisor.toolReceipts=[structuredClone(last(saved)),done,{...structuredClone(done),id:'unknown-layout',status:'unknown'},{...structuredClone(done),id:'intent-layout',status:'intent'},{...structuredClone(done),id:'done-without-result',result:undefined}];
  let packet=api.buildAgentGoalDeliveryEvidence(r);assert(packet);assert.deepEqual(packet.candidates.map(c=>c.toolReceiptIds),[['done-layout']]);
  const read=r.goalSupervisor.toolReceipts[0];read.result={kind:'done',text:'仍不可用'};packet=api.buildAgentGoalDeliveryEvidence(r);assert.deepEqual(packet.candidates.map(c=>c.toolReceiptIds),[['done-layout']]);assert.equal(packet.candidates.some(c=>c.toolReceiptIds.includes(read.id)),false);
 });
}finally{
 assert.deepEqual(await readAgentFixture(fixturePath),bytes,'只读夹具字节不变');assert.equal(network,0);
 await fs.mkdir(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/goal-read-receipt',{recursive:true});await fs.writeFile((process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/goal-read-receipt')+'/test-results.json',JSON.stringify({passed,failed,network,fixtureSHA256:sha(bytes),rows},null,2));
 console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
}
