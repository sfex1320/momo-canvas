const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const root=process.cwd(),main=process.cwd().replaceAll('\\','/'),require=createRequire(path.join(root,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch=()=>{throw Error('禁止网络');};
let checks=0;
async function test(name,fn){await fn();checks++;console.log(`PASS ${name}`);}
const ts=require('typescript');
function namedModules(source){
  const ast=ts.createSourceFile('source.ts',source,ts.ScriptTarget.Latest,true),out=new Map();
  for(const n of ast.statements){
    if(ts.isImportDeclaration(n)&&!n.importClause?.isTypeOnly&&n.importClause?.namedBindings&&ts.isNamedImports(n.importClause.namedBindings))out.set(n.moduleSpecifier.text,n.importClause.namedBindings.elements.filter(e=>!e.isTypeOnly).map(e=>(e.propertyName??e.name).text));
    if(ts.isExportDeclaration(n)&&!n.isTypeOnly&&n.moduleSpecifier&&n.exportClause&&ts.isNamedExports(n.exportClause))out.set(n.moduleSpecifier.text,[...(out.get(n.moduleSpecifier.text)??[]),...n.exportClause.elements.filter(e=>!e.isTypeOnly).map(e=>(e.propertyName??e.name).text)]);
  }
  return out;
}
async function bundle(contents,plugins=[]){
  const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents,resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,packages:'external',plugins:[...plugins,{name:'无应用外部边界',setup(b){
    b.onResolve({filter:/.*/},a=>a.kind==='dynamic-import'?{path:a.path,external:true}:a.path.endsWith('/capability/index')?{path:'capability',namespace:'off'}:undefined);
    b.onLoad({filter:/.*/,namespace:'off'},()=>({contents:'export const registerCapability=()=>{};',loader:'ts'}));
  }}]});
  const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);return m.exports;
}
const api=await bundle("export * from './src/core/agentRuntime/workbenchTools';export * from './src/core/agentRuntime/canvasLayout';export * from './src/core/agentRuntime/semanticCanvasSections';export * from './src/core/agentRuntime/semanticCanvasLayout';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export {createReusedAssetReceipt,bindReusedAssetReceipt} from './src/core/agentRuntime/reusedAssetEvidence';");
const fixturePath=main+'/work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json',fixtureBytes=await readAgentFixture(fixturePath),fixture=JSON.parse(fixtureBytes),fixtureOriginal=JSON.stringify(fixture);
await test('只读真实夹具 SHA256',()=>assert.equal(createHash('sha256').update(fixtureBytes).digest('hex'),'9fca44be4d3ac838e4d19b8663d6bc7db67347a4df4c0cff89584fe4e652d4df'));
await test('M1 四分区必须启用真实语义路径',()=>assert.equal(api.requiresSemanticCanvasSections(fixture.run),true));
const scriptGoal='整个画布分区：历史候选、剧本、交付说明、复用图片';
await test('方案识别及旧剧本优先级',()=>{
  assert.equal(api.semanticCanvasProfile(fixture.run),'work');
  assert.equal(api.semanticCanvasProfile({goal:scriptGoal}),'script');
  assert.equal(api.semanticCanvasProfile({goal:scriptGoal+'，目标、实际作品、复用素材、交付'}),'script');
  assert.equal(api.semanticCanvasProfile({goal:'整理画布'}),undefined);
  for(const word of ['分区','目标','实际作品','复用素材','交付'])assert.equal(api.semanticCanvasProfile({goal:'分区 目标 实际作品 复用素材 交付'.replace(word,'')}),undefined);
});
function fresh(){const run=structuredClone(fixture.run);return{conversationId:fixture.conversationId,board:{loaded:true,activeId:fixture.boardId,...structuredClone(fixture.board)},runs:[run]};}
const task=(s,id)=>s.runs[0].tasks.find(t=>t.id===id),node=(s,id)=>s.board.nodes.find(n=>n.id===id),category=(s,id)=>api.deriveSemanticCanvasSections(s,s.runs[0].id).members.find(m=>m.nodeId===id)?.category;
function tools(s,apply){let writes=0;const controller=new AbortController(),context={channel:'assistant',boardId:s.board.activeId,signal:controller.signal},def=api.createAgentWorkbenchTools({read:async()=>s,peek:()=>s,apply:(...args)=>{writes++;if(apply)return apply(...args);throw Error('不允许写入');}})[0];return{call:args=>def.run(def.validate(args),context),writes:()=>writes};}
await test('真实节点按来源分类，只有复用素材缺失',()=>{
  const s=fresh(),r=s.runs[0],c=api.deriveSemanticCanvasSections(s,r.id);
  assert.equal(c.profile,'work');
  for(const [id,want] of [['brief','goal'],['img_gen','work'],['desc_gen','work'],['prompt_gen','records']])assert.equal(category(s,task(s,id).nodeId),want,id);
  assert.equal(category(s,r.id+'_quality'),'delivery');assert.equal(category(s,'n_dvVP5BEf'),'records');
  assert.deepEqual(c.unmet,['缺少可证明的复用素材，未创建假组补数']);
  assert.deepEqual(c.members.find(m=>m.category==='goal').source,{kind:'run-goal-definition',runId:r.id,taskId:'brief',text:api.agentFingerprint(node(s,task(s,'brief').nodeId).data.text)});
  assert.equal(c.members.find(m=>m.nodeId===task(s,'img_gen').nodeId).source.kind,'run-media-output');
});
await test('缺复用时预览不产生句柄或改动',async()=>{
  const s=fresh(),before=JSON.stringify(s),h=tools(s),p=await h.call({operation:'preview',scope:'board',runId:s.runs[0].id});
  assert.equal(p.data.satisfied,false);assert.equal(p.data.handle,undefined);assert(p.data.unmet.every(v=>v.includes('复用素材')));assert.equal(h.writes(),0);assert.equal(JSON.stringify(s),before);
});
async function withReuse(){
  const s=fresh(),r=s.runs[0],media=node(s,task(s,'img_gen').nodeId),src=media.data.results[0];
  assert.equal(typeof src,'string');assert(src.startsWith('data:image/'));
  const reused={id:'controlled_m1_reused_image',type:'image',position:{x:0,y:0},data:{status:'idle',src,workbenchAssetId:fixture.asset.id}};s.board.nodes.push(reused);
  const receipt=await api.createReusedAssetReceipt(fixture.asset,reused,r.boardId,r.conversationId,false),id='controlled-m1-actual-byte-reuse',result={kind:'done',data:{receipt}};
  r.goalSupervisor.toolReceipts.push({id,tool:'assets.reuse',status:'intent'});api.bindReusedAssetReceipt(r,id,result);Object.assign(r.goalSupervisor.toolReceipts.at(-1),{status:'done',result});return s;
}
await test('真实字节复用回执补足四必需分区',async()=>{
  const s=await withReuse(),c=api.deriveSemanticCanvasSections(s,s.runs[0].id);assert.deepEqual(c.unmet,[]);assert.equal(category(s,'controlled_m1_reused_image'),'material');
});
// 生产 BoardStore 事务、快照及撤销不替换，只隔离持久化等外部 IO。
const boardFile=root+'/src/core/stores/boardStore.ts',boardImports=namedModules(await fs.readFile(boardFile,'utf8'));
const stubs={configureAgentLedgerBoards:'()=>{}',uid:'()=>"controlled-id"',saveJSON:'async()=>{}',loadJSON:'async()=>null',loadJSONChecked:'async()=>({ok:true,value:null})',externalizeBoards:'async v=>v',hydrateBoards:'async v=>v',gcBlobs:'async()=>{}',STYLE_CATEGORIES:'[]',genPrefFor:'()=>({})',useDirector:'{getState:()=>({projects:[],archived:[]})}',configureRunTaskContext:'()=>{}',useRunTasks:'{getState:()=>({tasks:{},recent:[]})}',taskSignal:'()=>undefined'};
const {useBoard}=await bundle(`export {useBoard} from ${JSON.stringify(boardFile)};`,[{name:'生产BoardStore隔离IO',setup(b){
  b.onResolve({filter:/.*/},a=>a.importer.replaceAll('\\','/').endsWith('/stores/boardStore.ts')&&a.path.startsWith('.')&&!a.path.endsWith('/canvasLayout')?{path:a.path,namespace:'board-off'}:undefined);
  b.onLoad({filter:/.*/,namespace:'board-off'},a=>({contents:(boardImports.get(a.path)??[]).map(name=>`export const ${name}=${stubs[name]??'()=>{throw Error("禁止外部IO")}'}`).join(';'),loader:'ts'}));
}}]);
const lifecycleFile=root+'/src/core/agentRuntime/goalLifecycleHost.ts',lifeImports=namedModules(await fs.readFile(lifecycleFile,'utf8'));
const {verifyAgentGoalLayoutReceipt}=await bundle(`export {verifyAgentGoalLayoutReceipt} from ${JSON.stringify(lifecycleFile)};`,[{name:'生产交付门隔离Host',setup(b){
  b.onResolve({filter:/.*/},a=>a.importer.replaceAll('\\','/')===lifecycleFile.replaceAll('\\','/')&&lifeImports.has(a.path)&&a.path!=='./semanticCanvasSections'?{path:a.path,namespace:'life-off'}:undefined);
  b.onLoad({filter:/.*/,namespace:'life-off'},a=>({contents:(lifeImports.get(a.path)??[]).map(name=>`export const ${name}=${name.startsWith('use')?'{getState:()=>({})}':'()=>{throw Error("禁止外部Host/模型调用")}'}`).join(';'),loader:'ts'}));
}}]);
const s=await withReuse(),r=s.runs[0],originalNodes=structuredClone(s.board.nodes),originalEdges=structuredClone(s.board.edges);
useBoard.setState({loaded:true,activeId:r.boardId,boards:{[r.boardId]:{meta:{id:r.boardId,name:'隔离M1分区验证',updatedAt:1},nodes:originalNodes,edges:originalEdges}},nodes:originalNodes,edges:originalEdges});
const peek=()=>({...s,board:useBoard.getState()}),controller=new AbortController(),context={channel:'assistant',boardId:r.boardId,signal:controller.signal};let writes=0;
const def=api.createAgentWorkbenchTools({read:async()=>peek(),peek,apply:(id,hash,t)=>{writes++;return useBoard.getState().applyWorkbenchTransaction(id,hash,t);}})[0],call=args=>def.run(def.validate(args),context);
for(const extra of [{groupTitle:'目标 实际作品 复用素材 交付'},{names:{[task(s,'desc_gen').nodeId]:'实际作品'}}])await test('拒绝标题冒认 '+Object.keys(extra)[0],async()=>{await assert.rejects(call({scope:'board',runId:r.id,...extra}));assert.equal(writes,0);});
let preview,applied;
await test('真实事务预览只读且按方案排序命名',async()=>{
  preview=await call({operation:'preview',scope:'board',runId:r.id});assert.equal(preview.data.satisfied,true);assert.equal(writes,0);assert.deepEqual(useBoard.getState().nodes,originalNodes);
  assert.deepEqual(preview.data.sections.map(v=>[v.category,v.title]),[['goal','目标'],['work','实际作品'],['material','复用素材'],['delivery','交付'],['records','过程与其他保留节点']]);
});
await test('采用单次事务、所有原节点data及边逐字节不变',async()=>{
  applied=await call({operation:'apply',handle:preview.data.handle});assert.equal(writes,1);assert.equal(useBoard.getState().nodes.length,originalNodes.length+5);
  assert.equal(JSON.stringify(useBoard.getState().edges),JSON.stringify(originalEdges));
  for(const n of originalNodes)assert.equal(JSON.stringify(useBoard.getState().nodes.find(v=>v.id===n.id).data),JSON.stringify(n.data));
  assert.equal(api.verifySemanticCanvasSections(peek(),r.id,applied.data.receipt.sections,applied.data.receipt.sectionSource),true);
  const relight=useBoard.getState().nodes.find(n=>n.id==='n_dvVP5BEf');assert.equal(relight.parentId,applied.data.receipt.sections.find(v=>v.category==='records').groupId);
  const before=originalNodes.find(n=>n.id===relight.id);assert.deepEqual({...relight,position:before.position,parentId:before.parentId},{...before,parentId:before.parentId});
});
await test('重复采用不再写入，单次撤销与重做',async()=>{
  assert.deepEqual((await call({operation:'apply',handle:preview.data.handle})).data.receipt,applied.data.receipt);assert.equal(writes,1);assert.equal(useBoard.getState().canUndo,true);
  useBoard.getState().undo();assert.deepEqual(useBoard.getState().nodes,originalNodes);assert.deepEqual(useBoard.getState().edges,originalEdges);assert.equal(useBoard.getState().canUndo,false);
  useBoard.getState().redo();assert(api.verifySemanticCanvasSections(peek(),r.id,applied.data.receipt.sections,applied.data.receipt.sectionSource));
});
const layout={scope:'board',nodeIds:originalNodes.map(n=>n.id),taskIds:[],source:r.goal};
r.goalSupervisor.toolReceipts.push({id:'controlled-m1-real-arrange',tool:'canvas.arrange',status:'done',result:{kind:'done',data:applied.data}});
await test('生产交付门接受真实分区回执',()=>assert.equal(verifyAgentGoalLayoutReceipt(r,layout,peek().board,{runs:s.runs,conversationId:s.conversationId}),true));
for(const [name,mutate] of [
  ['分区组改标题',v=>node(v,applied.data.receipt.sections[0].groupId).data.title='冒认标题'],
  ['作品移出组',v=>delete node(v,task(v,'img_gen').nodeId).parentId],
  ['说明正文改变',v=>node(v,task(v,'desc_gen').nodeId).data.result+='手改'],
  ['交付便签改变',v=>node(v,r.id+'_quality').data.text+='手改'],
  ['删除复用节点',v=>v.board.nodes=v.board.nodes.filter(n=>n.id!=='controlled_m1_reused_image')],
])await test('核验拒绝 '+name,()=>{
  const v=structuredClone({conversationId:s.conversationId,runs:s.runs,board:{activeId:r.boardId,nodes:useBoard.getState().nodes,edges:useBoard.getState().edges}});mutate(v);
  assert.equal(api.verifySemanticCanvasSections(v,r.id,applied.data.receipt.sections,applied.data.receipt.sectionSource),false);
  assert.equal(verifyAgentGoalLayoutReceipt(v.runs[0],layout,v.board,{runs:v.runs,conversationId:v.conversationId}),false);
});
const badCheck={rule:'controlled-failure',passed:false,severity:'error',evidence:'受控负向检查'};
for(const [name,mutate] of [
  ['attempt指纹改变',(t)=>t.attempts.at(-1).outputFingerprint='fake'],
  ['任务指纹改变',(t)=>t.outputFingerprint='fake'],
  ['节点输出改变',(t,n)=>n.data.result='fake'],
  ['未成功',(t)=>t.status='needs_review'],
  ['待审核',(t)=>t.contentReviewPending=true],
  ['attempt未完成',(t)=>t.attempts.at(-1).status='unknown'],
  ['空资产',(t)=>t.outputAssetIds=[]],
  ['资产不一致',(t)=>t.attempts.at(-1).assetIds=['wrong']],
  ['节点种类不一致',(_t,n)=>n.type='imageGen'],
  ['任务质量未通过',(t)=>t.quality.push(badCheck)],
  ['attempt检查未通过',(t)=>t.attempts.at(-1).contentChecks=[badCheck]],
])await test('媒体降为记录 '+name,()=>{const v=fresh(),t=task(v,'img_gen');mutate(t,node(v,t.nodeId));assert.equal(category(v,t.nodeId),'records');});
await test('warning不阻断已证明的媒体',()=>{const v=fresh(),t=task(v,'img_gen');t.quality.push({...badCheck,severity:'warning'});t.attempts.at(-1).contentChecks=[{...badCheck,severity:'warning'}];assert.equal(category(v,t.nodeId),'work');});
await test('媒体中间稿与文本中间稿均不作为实际作品',()=>{const v=fresh();task(v,'desc_gen').dependsOn.push('img_gen');assert.equal(category(v,task(v,'img_gen').nodeId),'records');assert.equal(category(v,task(v,'prompt_gen').nodeId),'records');});
await test('外来run及伪交付便签只能保留记录',()=>{
  const v=fresh(),foreign=structuredClone(v.runs[0]);foreign.id='foreign';foreign.tasks=[foreign.tasks.find(t=>t.id==='img_gen')];v.runs[0].tasks=v.runs[0].tasks.filter(t=>t.id!=='img_gen');v.runs.push(foreign);
  assert.equal(category(v,foreign.tasks[0].nodeId),'records');node(v,r.id+'_quality').data.name='伪交付';assert.equal(category(v,r.id+'_quality'),'records');
});
await test('重复任务归属仍拒绝猜测',()=>{const v=fresh();v.runs.push({...structuredClone(v.runs[0]),id:'foreign'});assert.throws(()=>api.deriveSemanticCanvasSections(v,r.id),/多个任务来源/);});
await test('script真实夹具来源戳与改动前逐字相同',async()=>{
  const x=JSON.parse(await readAgentFixture(main+'/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json','utf8'));
  const c=api.deriveSemanticCanvasSections({conversationId:x.conversationId,board:{loaded:true,...x.board},runs:x.runs},x.runId);
  assert.equal(c.profile,'script');assert.equal(c.sourceStamp,'d9cf84e69c9b11aa:5602');
});
await test('夹具内存和磁盘均未改动',async()=>{assert.equal(JSON.stringify(fixture),fixtureOriginal);assert.deepEqual(await readAgentFixture(fixturePath),fixtureBytes);});
console.log(`PASS ${checks}/${checks} semantic work-section checks; 0 App/model/network.`);
