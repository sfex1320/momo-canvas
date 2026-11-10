const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 原MediaTools工厂/真实动态导入适配/原Runtime和组事务；本地PNG/JSON，零App/模型。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const root=process.cwd(),main=process.cwd().replaceAll('\\','/');
const label=process.argv.find(a=>a.startsWith('--label='))?.slice(8)??'green';
assert(/^[a-z0-9_-]+$/.test(label));
const dir=path.join(agentEvidenceDir('group-reference-turn-guard'),label);
await fs.mkdir(dir,{recursive:true});
const require=createRequire(main+'/package.json'),ts=require('typescript'),esbuild=createRequire(require.resolve('vite'))('esbuild');
const tests=[],signal=()=>new AbortController().signal,sha=value=>createHash('sha256').update(value).digest('hex');
async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});console.log('PASS '+name)}catch(e){tests.push({name,status:'FAIL',error:String(e.stack??e)});console.log('FAIL '+name+': '+e)}}

async function originalFixture(kind){
  const name=kind==='video'?'video':'replacement';
  let source=await fs.readFile(path.join(main,'scripts/test-agent-group-reference-'+name+'.mjs'),'utf8');
  const marker=kind==='video'?'\nconst tests=[];':'\nlet actualToolReceipt;';
  assert(source.includes(marker));source=source.slice(0,source.indexOf(marker));
  const oldDir="const dir=path.join(agentEvidenceDir('group-reference-"+name+"'),label);";
  assert(source.includes(oldDir));
  source=source.replace("label=process.argv.find(v=>v.startsWith('--out='))?.slice(6)","label='turn-guard'")
    .replace(oldDir,'const dir='+JSON.stringify(path.join(dir,kind+'-fixture'))+';');
  const file=path.join(dir,'original-'+kind+'-fixture.mjs');
  await fs.writeFile(file,source+'\nexport {setup'+(kind==='video'?',video':'')+',canonical};\n',{flag:'wx'});
  return import(pathToFileURL(file).href);
}
const imageHost=await originalFixture('image'),videoHost=await originalFixture('video');

// 只替换动态模块装载端口，不手写或镜像生产适配/Runtime算法。
const mediaPath=path.join(root,'src/core/agentRuntime/conversationMediaTools.ts');
const mediaSource=await fs.readFile(mediaPath,'utf8'),mediaAst=ts.createSourceFile(mediaPath,mediaSource,99,true);
const originalPorts=mediaAst.statements.flatMap(n=>ts.isVariableStatement(n)?[...n.declarationList.declarations]:[]).find(d=>d.name.getText(mediaAst)==='originalPorts');
assert(originalPorts&&ts.isObjectLiteralExpression(originalPorts.initializer),'缺原originalPorts');
const adapterProperty=originalPorts.initializer.properties.find(p=>p.name?.getText(mediaAst)==='applyGroupReference');
assert(adapterProperty,'缺原applyGroupReference适配');
const adapterSource=adapterProperty.getText(mediaAst);assert.equal(adapterSource.split('import("./runtime")').length,2);
const adapterBuild=await esbuild.transform('module.exports=({'+adapterSource.replace('import("./runtime")','loadRuntime()')+'}).applyGroupReference',{loader:'ts',format:'cjs'});
let runtime;const box={exports:{}};new Function('module','loadRuntime',adapterBuild.code)(box,async()=>runtime);
const originalAdapter=box.exports;
const runtimePath=path.join(root,'src/core/agentRuntime/runtime.ts'),runtimeSource=await fs.readFile(runtimePath,'utf8');
const runtimeAst=ts.createSourceFile(runtimePath,runtimeSource,99,true);
const declarations=['withInputController','applyAgentGroupInputs'].map(name=>{
  const value=runtimeAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(runtimeAst)===name));
  assert(value,'缺原Runtime '+name);return value.getText(runtimeAst);
}).join('\n');
const runtimeBuild=await esbuild.transform(`const h=()=>globalThis.__groupReferenceTurnRuntime;
const controllers=new Map(),inputControllers=new Map(),running=new Set(),locks=new Set();
const getAgentRun=id=>h().getRun(id);
const hasPendingAgentOutputConsumer=()=>false,hasPendingAgentVideoDurationUpdate=()=>false,hasPendingAgentImageSizeUpdate=()=>false,hasPendingAgentSeedUpdate=()=>false,hasPendingAgentComfyParameterUpdate=()=>false,hasPendingAgentGroupInput=()=>true;
const groupInputAdopter={apply:(...a)=>h().adopter.apply(...a),verifyCommitted:(...a)=>h().adopter.verifyCommitted(...a)};
${declarations}`,{loader:'ts',format:'esm'});
const runtimeFile=path.join(dir,'original-runtime.mjs');await fs.writeFile(runtimeFile,runtimeBuild.code,{flag:'wx'});runtime=await import(pathToFileURL(runtimeFile).href);
const build=await esbuild.build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/capability/index';export * from './src/core/agentRuntime/conversationMediaTools';",loader:'ts',resolveDir:root},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'原能力零模型端口',setup(b){
  b.onResolve({filter:/.*/},a=>a.kind==='dynamic-import'?{path:a.path,external:true}:undefined);
  b.onResolve({filter:/\/budget$/},()=>({path:'budget',namespace:'blocked'}));
  b.onLoad({filter:/.*/,namespace:'blocked'},()=>({contents:"export const budgetGate=()=>{throw Error('不得调用模型或收费')};"}));
}}]});
const toolFile=path.join(dir,'original-tools.mjs');await fs.writeFile(toolFile,build.outputFiles[0].text,{flag:'wx'});const api=await import(pathToFileURL(toolFile).href);
await fs.writeFile(path.join(dir,'sources.json'),JSON.stringify({mediaTools:sha(mediaSource),runtime:sha(runtimeSource),adapter:adapterSource,originalRuntimeDeclarations:declarations,models:0},null,2)+'\n',{flag:'wx'});

async function fixture(name,kind='image'){
  const s=kind==='video'?await videoHost.video(name):await imageHost.setup(name),{f,ports,adopter,request}=s;
  f.run.conversationId='chat';
  const q={conversationId:'chat',inCore:false,drift:undefined,drifted:false};
  const contexts=ports.readContexts;
  ports.readContexts=async(...args)=>{const result=await contexts(...args);if(q.inCore&&q.drift&&!q.drifted){await Promise.resolve();q.drifted=true;await q.drift()}return result};
  const assets=await Promise.all(['x_asset','y_asset','z_asset'].map(async id=>{const x=await ports.readReferenceMedia(id,signal());return{...x.asset,boardId:f.board.activeId,name:id,size:x.byteLength}}));
  const state=()=>({conversationId:q.conversationId,linkedRunIds:['run'],board:f.board,runs:ports.getRuns(),assets,assetsLoaded:true});
  const lower=async(preview,used,before)=>{q.inCore=true;globalThis.__groupReferenceTurnRuntime={getRun:()=>f.run,adopter};try{return await originalAdapter(preview,used,before)}finally{q.inCore=false;delete globalThis.__groupReferenceTurnRuntime}};
  const toolPorts={identity:()=>({boardId:f.board.activeId,conversationId:q.conversationId}),read:async()=>state(),peek:state,isLocal:a=>!!a.path&&!a.path.startsWith('http'),currentOutput:()=>false,imageSource:(n,a)=>n.data.src===a.path,
    preview:async()=>{throw Error('不得转输出')},isCurrent:async()=>{throw Error('不得转旧输入')},apply:async()=>{throw Error('不得转产物')},
    previewGroupReference:(...args)=>adopter.previewReference(...args),applyGroupReference:lower};
  for(const definition of api.createAgentConversationMediaTools(toolPorts))api.registerCapability(definition);
  const ctl=new AbortController(),ctx={channel:'assistant',boardId:'board',signal:ctl.signal};
  const exec=(id,args,confirmed=false)=>api.executeCapability(id,args,ctx,confirmed?{confirmed:true}:undefined);
  const {boardId,...query}=request;
  return{s,f,ports,adopter,request,q,ctl,lower,exec,preview:()=>exec('canvas.preview_group_reference_replacement',query),apply:(handle,confirmed=false)=>exec('canvas.apply_group_reference_replacement',{handle},confirmed)};
}
const preserved=r=>JSON.stringify({limits:r.limits,planningCalls:r.planningCalls,elapsedMs:r.elapsedMs,tasks:r.tasks.map(t=>({id:t.id,nodeId:t.nodeId,data:t.data,attempts:t.attempts,outputAssetIds:t.outputAssetIds}))});

for(const kind of ['image','video'])await test('原'+kind+'组参考：预览零写→原inline→原Runtime/core/CAS→同handle幂等，预算与历史保全',async()=>{
  const a=await fixture('positive-'+kind,kind),before=preserved(a.f.run),previous=structuredClone(a.f.run.groupInputAdoption),writes=a.f.writes,query=await a.exec('canvas.media_context',{});
  assert(query.data.groupReferenceTargets.some(t=>t.nodeId==='z'&&t.groupId==='words-group'));
  const p=await a.preview();assert.equal(p.kind,'done',p.error);assert.equal(p.data.status,'ready');assert.equal(a.f.writes,writes);
  assert.equal((await a.apply(p.data.handle)).kind,'confirm');assert.equal(a.f.writes,writes);
  const result=await a.apply(p.data.handle,true);assert.equal(result.kind,'done',result.error);assert.equal(result.data.kind,'agent-input-adoption');assert.equal(result.data.modelsAdded,0);
  assert.equal(a.f.run.groupInputAdoption.phase,'committed');assert.equal(result.data.transactionId,a.f.run.groupInputAdoption.id);assert.deepEqual(a.f.run.groupInputAdoption.previous,previous);
  assert.equal(a.s.undo,1);assert.equal(preserved(a.f.run),before);await a.adopter.verifyCommitted('run',signal());
  const after=a.f.writes,repeated=await a.apply(p.data.handle,true);assert.equal(repeated.kind,'done',repeated.error);assert.equal(repeated.data.reused,true);assert.equal(a.f.writes,after);assert.equal(a.s.undo,1);
});
await test('原MediaTools进入文件await后换对话：image/video不得先写prepared或CAS',async()=>{
  for(const kind of ['image','video']){const a=await fixture('conversation-'+kind,kind),p=await a.preview();assert.equal(p.kind,'done',p.error);const writes=a.f.writes,before=JSON.stringify(a.f.run),undo=a.s.undo;
    a.q.drift=()=>{a.q.conversationId='new-conversation'};
    const result=await a.apply(p.data.handle,true);assert(a.q.drifted,'未进入真实core文件await');assert.equal(result.kind,'error');assert.equal(a.f.writes,writes,kind+'：旧对话在core等待后仍保存了prepared');assert.equal(a.s.undo,undo,kind+'：旧对话仍CAS');assert.equal(JSON.stringify(a.f.run),before);
    assert.equal((await a.apply(p.data.handle,true)).kind,'error');assert.equal(a.f.writes,writes);
  }
});
await test('原MediaTools完整selected集合在文件await中变化：不写prepared且保留新选区',async()=>{
  for(const kind of ['image','video']){const a=await fixture('selected-'+kind,kind),p=await a.preview();assert.equal(p.kind,'done',p.error);const writes=a.f.writes,undo=a.s.undo;
    a.q.drift=()=>{a.f.board.nodes.find(n=>n.id==='words').selected=true;a.f.board.nodes.find(n=>n.id==='run_keep').selected=true};
    const result=await a.apply(p.data.handle,true);assert(a.q.drifted);assert.equal(result.kind,'error');assert.equal(a.f.writes,writes);assert.equal(a.s.undo,undo);assert(a.f.board.nodes.find(n=>n.id==='words').selected);assert(a.f.board.nodes.find(n=>n.id==='run_keep').selected);
  }
});
await test('真实originalPorts→Runtime→core必须在await后、首prepared updater内调用同一beforeApply',async()=>{
  for(const kind of ['image','video']){const a=await fixture('direct-'+kind,kind),preview=await a.adopter.previewReference(a.request,signal()),writes=a.f.writes,undo=a.s.undo;let calls=0;
    a.q.drift=()=>{};
    await assert.rejects(a.lower(preview,signal(),()=>{calls++;if(a.q.drifted)throw Error('本轮确认在原文件await期间失效')}),/本轮确认在原文件await期间失效/);
    assert(a.q.drifted);assert(calls>=2,'回调未到首prepared写点');assert.equal(a.f.writes,writes);assert.equal(a.s.undo,undo);
  }
});
await test('原文件await中取消不持久写入、不CAS、不认领用户新状态、不重投',async()=>{
  for(const kind of ['image','video']){const a=await fixture('cancel-'+kind,kind),p=await a.preview();assert.equal(p.kind,'done',p.error);const writes=a.f.writes,before=JSON.stringify(a.f.run);
    a.q.drift=()=>a.ctl.abort(Error('用户停止本轮'));
    await a.apply(p.data.handle,true).catch(()=>{});assert(a.q.drifted);assert.equal(a.f.writes,writes);assert.equal(a.s.undo,0);assert.equal(JSON.stringify(a.f.run),before);
    await a.apply(p.data.handle,true).catch(()=>{});assert.equal(a.f.writes,writes);
  }
});
const result={at:new Date().toISOString(),pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,tests,scope:'实际MediaTools工厂+AST原originalPorts适配+AST原Runtime+原group adopter/Board CAS/真实本地PNG与JSON；非App或真实模型验收',newModelCalls:0,providerQueries:0,uploads:0,appConnections:0};
await fs.writeFile(path.join(dir,'result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
