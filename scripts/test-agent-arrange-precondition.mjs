const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire,syncBuiltinESMExports} from 'node:module';
import {pathToFileURL} from 'node:url';

const root=process.cwd(),out=path.join(agentEvidenceDir('arrange-precondition')),require=createRequire(import.meta.url);
const ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let network=0,passed=0,failed=0;
const deny=()=>{network++;throw Error('排版测试禁止网络和模型请求');};
globalThis.fetch=deny;globalThis.WebSocket=class{constructor(){deny();}};
for(const [module,names] of [['node:http',['request','get']],['node:https',['request','get']],['node:net',['connect','createConnection']],['node:tls',['connect']],['node:dgram',['createSocket']]])for(const name of names)require(module)[name]=deny;
syncBuiltinESMExports();
await fs.mkdir(out,{recursive:true});
// 夹具始终从主仓绝对路径只读加载；测试状态均为副本。
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run6-arrange.json"),bytes=await readAgentFixture(fixturePath);
const hash=v=>createHash('sha256').update(v).digest('hex'),fixtureHash=hash(bytes);
const saved=JSON.parse(bytes).v1.find(r=>r.id==='agent_fhmahAeS1zI84s');assert(saved);
const hostFile=path.resolve('src/core/agentRuntime/goalSupervisorHost.ts'),imports=new Map();
const source=ts.createSourceFile(hostFile,await fs.readFile(hostFile,'utf8'),ts.ScriptTarget.Latest,true);
for(const node of source.statements){
  if(!ts.isImportDeclaration(node)||node.importClause?.isTypeOnly)continue;
  const spec=node.moduleSpecifier.text;
  if(['../capability','./semanticCanvasSections'].includes(spec))continue;
  imports.set(spec,[...new Set([...(imports.get(spec)??[]),...(node.importClause?.namedBindings?.elements??[]).filter(n=>!n.isTypeOnly).map(n=>(n.propertyName??n.name).text)])]);
}
// 保留真实能力信封、排版与宿主映射，只隔离宿主的Store/模型/恢复边界。
// 这里只登记停止回调；不调用回调、不结算或写入任何任务记录。
const special={registerAgentLedgerSettler:'callback=>{if(typeof callback!=="function")throw Error("停止回调必须是函数");}',getAgentRun:'()=>globalThis.__arrangeTest.run',useBoard:'{getState:()=>globalThis.__arrangeTest.state.board}',useAgent:'{getState:()=>({conversationId:globalThis.__arrangeTest.state.conversationId})}',createAgentAssetHandleHost:'()=>({})',assertAgentLocalExecutionScopeLive:'()=>{}',assertAgentLocalExecutionToolArgs:'()=>{}',agentGoalProhibitedKinds:'()=>new Set()',agentGoalReworkEligible:'()=>false',agentGoalReadOutputInputSchema:'{}'};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/workbenchTools';export * from './src/core/capability/index';export {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export {createReusedAssetReceipt,bindReusedAssetReceipt} from './src/core/agentRuntime/reusedAssetEvidence';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'禁网与宿主边界',setup(b){
  b.onResolve({filter:/.*/},a=>{
    if(a.kind==='dynamic-import')return{path:a.path,namespace:'deny'};
    if(a.importer===hostFile&&imports.has(a.path))return{path:a.path,namespace:'host'};
    if(a.path.endsWith('/budget'))return{path:'budget',namespace:'deny'};
  });
  b.onLoad({filter:/.*/,namespace:'deny'},()=>({contents:'export const budgetGate=()=>{throw Error("禁止生成或动态加载");};'}));
  b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:imports.get(a.path).map(n=>`export const ${n}=${special[n]??'()=>{throw Error("禁止宿主边界：'+n+'")}'};`).join('\n')}));
}}]});
const file=path.join(out,'arrange.mjs');await fs.writeFile(file,built.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?v='+Date.now());
const rows=[],check=async(name,fn)=>{try{await fn();passed++;rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){failed++;rows.push({name,status:'FAIL',error:e.stack});console.error('FAIL '+name+': '+e.stack);}};
let nonce=0;
function fresh(options={}){
  const run=options.run??{id:'run',boardId:'b',conversationId:'c',goal:'整理画布',status:'running',tasks:[],questions:[],goalSupervisor:{toolReceipts:[]}};
  const state={conversationId:run.conversationId,board:{loaded:true,activeId:run.boardId,nodes:[{id:'a',type:'prompt',position:{x:900,y:700},width:320,height:220,data:{status:'idle',text:'甲'}},{id:'b',type:'prompt',position:{x:900,y:700},width:320,height:220,data:{status:'idle',text:'乙'}}],edges:[]},runs:[run]};
  let time=0,applies=0;
  const ctx={channel:'assistant',boardId:run.boardId,signal:new AbortController().signal};
  const ports={read:async()=>state,peek:()=>state,now:()=>time,nonce:()=>options.handle??'preview-'+(++nonce),apply:(_id,fp,t)=>{
    applies++;assert.equal(fp,api.workbenchBoardFingerprint(state.board.nodes,state.board.edges));
    if(options.mode==='apply-throw')throw Error('提交边界抛错');
    state.board.nodes=api.materializeWorkbenchTransaction(state.board.nodes,state.board.edges,t);
    if(options.mode==='after-write')throw Error('写入后响应失败');
    if(options.mode==='after-identity')state.conversationId='提交后变化';
    if(options.mode==='after-node')state.board.nodes=[];
    if(options.mode==='after-semantic')run.tasks[1].status='needs_review';
  }};
  const def=api.createAgentWorkbenchTools(ports)[0];api.registerCapability(def);
  globalThis.__arrangeTest={run,state};
  const host=api.createAgentGoalSupervisorPorts(run.id,1000);
  return{run,state,ctx,def,ports,host,get applies(){return applies;},expire:()=>{time=600001;},exec:(args,signal=ctx.signal)=>api.executeCapability('canvas.arrange',args,{...ctx,signal}),hostExec:(args,signal=ctx.signal)=>host.executeTool(run,'canvas.arrange',args,signal),preview:async(args={})=>{const r=await api.executeCapability('canvas.arrange',{operation:'preview',scope:'board',...args},ctx);assert.equal(r.kind,'done');assert.ok(r.data.handle);return r.data.handle;}};
}
const unchanged=async(x,fn)=>{const before=structuredClone(x.state.board.nodes),count=x.applies;const r=await fn();assert.deepEqual(x.state.board.nodes,before);assert.equal(x.applies,count);return r;};
const precondition=r=>{assert.equal(r.kind,'error');assert.equal(r.phase,'precondition');assert.match(r.error,/请重新 preview 后再 apply；未改动画布/);};

await check('validate接受回显字段且不读取可变状态',()=>{
  const x=fresh();x.ports.peek=()=>{throw Error('validate不应读取状态');};assert.equal(x.def.validationIsPure,true);
  const args={operation:'apply',handle:'h',scope:'board',runId:'run',direction:'LR',gap:80,names:{a:'甲'},groupTitle:'组'};assert.deepEqual(x.def.validate(args),args);
  assert.throws(()=>x.def.validate({...args,unexpected:true}));
});
await check('与preview相同的scope/runId成功并实际写入',async()=>{
  const x=fresh(),handle=await x.preview({runId:'run'}),before=structuredClone(x.state.board.nodes);
  const r=await x.exec({operation:'apply',handle,scope:'board',runId:'run'});assert.equal(r.kind,'done');assert.equal(r.data.applied,true);assert.equal(x.applies,1);assert.notDeepEqual(x.state.board.nodes,before);
});
for(const [field,value]of [['scope','selection'],['runId','other'],['direction','TB'],['gap',90],['names',{a:'改名'}],['groupTitle','另一组']])await check(field+'回显不一致为precondition且未写入',async()=>{
  const x=fresh(),handle=await x.preview({runId:'run',direction:'LR',gap:80,names:{a:'甲'},groupTitle:'组'});
  precondition(await unchanged(x,()=>x.exec({operation:'apply',handle,[field]:value})));
});
await check('所有相同回显字段按值比较，命名映射键序不影响采用',async()=>{
  const x=fresh(),args={runId:'run',direction:'TB',gap:90,names:{a:'甲',b:'乙'},groupTitle:'组'},handle=await x.preview(args);
  assert.equal((await x.exec({operation:'apply',handle,scope:'board',...args,names:{b:'乙',a:'甲'}})).kind,'done');assert.equal(x.applies,1);
});
for(const [field,value]of [['direction','LR'],['gap',80],['names',{}],['groupTitle','组'],['runId','run']])await check('preview未传'+field+'，即使是默认值也拒绝回显',async()=>{
  const x=fresh(),handle=await x.preview();precondition(await unchanged(x,()=>x.exec({operation:'apply',handle,[field]:value})));
});
await check('保存preview原始参数快照，不受调用方后续修改影响',async()=>{
  const x=fresh(),args={names:{a:' 甲 '},groupTitle:' 组 '},handle=await x.preview(args);args.names.a='改名';
  assert.equal((await x.exec({operation:'apply',handle,names:{a:' 甲 '},groupTitle:' 组 '})).kind,'done');
});
for(const kind of ['missing','timeout','signal','identity','context','position','content','replay'])await check(kind+'前置失败：信封返回precondition且本次未写入',async()=>{
  const x=fresh(),handle=await x.preview();let signal=x.ctx.signal,h=handle;
  if(kind==='missing')h='不存在';if(kind==='timeout')x.expire();if(kind==='signal')signal=new AbortController().signal;
  if(kind==='identity')x.state.conversationId='另一对话';if(kind==='context')x.state.board.activeId='另一画布';
  if(kind==='position')x.state.board.nodes[0].position.x++;if(kind==='content')x.state.board.nodes[0].data.text='改稿';
  if(kind==='replay'){assert.equal((await x.exec({operation:'apply',handle})).kind,'done');x.state.board.nodes[0].position.x++;}
  precondition(await unchanged(x,()=>x.exec({operation:'apply',handle:h},signal)));
});
await check('新signal旧句柄经真实宿主映射blocked而非unknown',async()=>{
  const x=fresh(),handle=await x.preview(),signal=new AbortController().signal;
  const r=await unchanged(x,()=>x.hostExec({operation:'apply',handle},signal));assert.equal(r.kind,'blocked');assert.match(r.reason,/工具前置条件未满足，未执行/);
});
async function semantic(options={}){
  const x=fresh(options),{run,state}=x,src='data:image/png;base64,AAAA';run.goal='分区：目标、实际作品、复用素材、交付';run.applied=true;run.revision=1;
  state.board.nodes[1].type='imageGen';state.board.nodes[1].data={status:'idle',results:[src]};const output=api.agentFingerprint({results:[src]});
  run.tasks=[{id:'goal',nodeId:'a',kind:'prompt',status:'succeeded',dependsOn:[],attempts:[],quality:[],outputAssetIds:[]},{id:'work',nodeId:'b',kind:'imageGen',status:'succeeded',dependsOn:['goal'],outputFingerprint:output,outputAssetIds:['asset'],quality:[],attempts:[{id:'done',status:'done',outputFingerprint:output,assetIds:['asset']}]}];
  state.board.nodes.push({id:run.id+'_quality',type:'note',position:{x:0,y:0},data:{name:'Agent 质量与交付报告',text:`报告快照：任务 ${run.id}；测试`}});
  const asset={id:'reuse',kind:'image',path:'G:/fixture.png',source:'import',name:'已有素材',createdAt:1,boardId:run.boardId},node={id:'reuse',type:'image',position:{x:0,y:0},data:{status:'idle',src,workbenchAssetId:'reuse'}};
  state.board.nodes.push(node);const receipt=await api.createReusedAssetReceipt(asset,node,run.boardId,run.conversationId,false),result={kind:'done',data:{receipt}};
  run.goalSupervisor.toolReceipts.push({id:'reuse',tool:'assets.reuse',status:'intent'});api.bindReusedAssetReceipt(run,'reuse',result);Object.assign(run.goalSupervisor.toolReceipts.at(-1),{status:'done',result});return x;
}
await check('语义来源状态在preview后变化为precondition且未写入',async()=>{
  const x=await semantic(),handle=await x.preview({runId:x.run.id});x.run.tasks[1].status='needs_review';precondition(await unchanged(x,()=>x.exec({operation:'apply',handle})));
});
await check('语义来源在异步哈希核验期间变化为precondition且未写入',async()=>{
  const x=await semantic(),handle=await x.preview({runId:x.run.id}),digest=crypto.subtle.digest.bind(crypto.subtle);
  crypto.subtle.digest=async(...args)=>{const v=await digest(...args);x.run.tasks[1].status='needs_review';return v;};
  try{precondition(await unchanged(x,()=>x.exec({operation:'apply',handle})));}finally{crypto.subtle.digest=digest;}
});
await check('语义来源在提交后变化仍为普通错误，必须核对',async()=>{
  const x=await semantic({mode:'after-semantic'}),handle=await x.preview({runId:x.run.id});const r=await x.exec({operation:'apply',handle});assert.equal(r.kind,'error');assert.equal(r.phase,undefined);assert.equal(x.applies,1);
});
for(const mode of ['apply-throw','after-write','after-identity','after-node'])await check(mode+'调用提交边界后仍须核对',async()=>{
  const x=fresh({mode}),handle=await x.preview(),r=await x.exec({operation:'apply',handle});assert.equal(r.kind,'error');assert.equal(r.phase,undefined);assert.equal(x.applies,1);
  const y=fresh({mode}),h=await y.preview();await assert.rejects(y.hostExec({operation:'apply',handle:h}),mode==='after-identity'?/原目标、画布、对话或用户暂停状态变化/:/工具写入结果需核对/);assert.equal(y.applies,1);
});
await check('通用前置错误只在run阶段标记，普通写错误仍须核对',async()=>{
  const x=fresh(),id='test.precondition';
  const def={id,title:id,description:id,risk:'write',meta:{category:'edit',costClass:'none',goalCallable:true},inputSchema:{type:'object',properties:{}},validate:v=>v,confirm:()=>({type:'none'}),run:()=>{throw new api.CapabilityPreconditionError('无副作用');}};
  api.registerCapability(def);try{
    assert.deepEqual(await api.executeCapability(id,{},x.ctx),{kind:'error',phase:'precondition',error:'无副作用'});
    assert.equal((await x.host.executeTool(x.run,id,{},x.ctx.signal)).kind,'blocked');
    api.registerCapability({...def,run:()=>{throw Error('普通错误');}});await assert.rejects(x.host.executeTool(x.run,id,{},x.ctx.signal),/工具写入结果需核对/);
    api.registerCapability({...def,validate:()=>{throw new api.CapabilityPreconditionError('参数阶段');}});assert.equal((await api.executeCapability(id,{},x.ctx)).phase,'validate');
  }finally{api.unregisterCapability(id);}
});
await check('只读夹具最后一次apply：新signal旧句柄为blocked，原unknown记录不改写',async()=>{
  const original=structuredClone(saved),run=structuredClone(saved),arranges=run.goalSupervisor.toolReceipts.filter(r=>r.tool==='canvas.arrange');
  const preview=arranges[0],firstApply=arranges[1],last=arranges.at(-1);assert.equal(last.status,'unknown');assert.equal(last.args.handle,preview.result.data.handle);
  // 仅隔离已完成任务的正文/模型核对；保留真实目标、身份、参数和历史回执。
  run.tasks=[];const x=fresh({run,handle:preview.result.data.handle}),handle=await x.preview(preview.args);assert.equal(handle,last.args.handle);
  const resumed=await unchanged(x,()=>x.hostExec(last.args,new AbortController().signal));assert.equal(resumed.kind,'blocked');assert.match(resumed.reason,/工具前置条件未满足，未执行/);assert.equal(x.applies,0);
  assert.equal((await x.hostExec(firstApply.args)).kind,'done');
  const r=await unchanged(x,()=>x.hostExec(last.args,new AbortController().signal));assert.equal(r.kind,'blocked');assert.match(r.reason,/工具前置条件未满足，未执行/);assert.deepEqual(saved,original);
});
assert.equal(hash(await readAgentFixture(fixturePath)),fixtureHash,'夹具字节必须不变');assert.equal(network,0);
await fs.writeFile(path.join(out,'results.json'),JSON.stringify({passed,failed,network,fixturePath,fixtureHash,rows},null,2)+'\n');
console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
