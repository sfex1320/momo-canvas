// 真实生产模块链路：计划/schema→固定节点和溯源线→执行/入库→复查→证据→调度/complete。
// 只隔离外部chat、SAM、原生hybrid、Store和文件解码；Alpha/授权/登记/交付规则均跑生产代码。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const root=process.cwd(),q=globalThis.__p19CutoutHybridChain={board:null,assets:[],collectLog:[],calls:[],available:true,operation:'cutout',mode:'success',outputRevision:0,sourceRevision:0};
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p19-derived/cutout-hybrid-chain'),evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p19-derived/cutout-hybrid-chain-evidence');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
q.sourcePath=path.join(cache,'source.png');q.isSource=src=>String(src).replaceAll('\\','/').endsWith('/source.png');
q.outputPath=()=>path.join(cache,q.operation+'-'+q.mode+'.png');
q.bytes=src=>new TextEncoder().encode(q.isSource(src)?'original-source-'+q.sourceRevision:'actual-'+q.operation+'-output-'+q.outputRevision);
q.sha=src=>createHash('sha256').update(q.bytes(src)).digest('hex');
q.dimensions=src=>q.isSource(src)?{w:100,h:50}:q.operation==='cutout'?{w:100,h:50}:{w:200,h:100};
q.pixels=src=>{const d=q.dimensions(src),data=new Uint8ClampedArray(d.w*d.h*4);for(let y=0;y<d.h;y++)for(let x=0;x<d.w;x++){const i=(y*d.w+x)*4;data.set([x%255,y%255,(x+y)%255,q.isSource(src)||q.operation==='hybrid'?255:q.mode==='bad-alpha'?0:x>=20&&x<80&&y>=10&&y<40?255:0],i);}return{width:d.w,height:d.h,data};};
const mock={
 board:`export const useBoard={getState:()=>globalThis.__p19CutoutHybridChain.board};`,
 assets:`const q=globalThis.__p19CutoutHybridChain;export const useAssets={getState:()=>({items:q.assets,collect:async input=>{q.collectLog.push(input);const a={...input,id:'asset-'+q.collectLog.length,path:q.outputPath(),createdAt:2};q.assets.unshift(a);return a;}})};`,
 files:`const q=globalThis.__p19CutoutHybridChain;export const assetToDataUrl=async src=>src;export const fetchBytes=async src=>({bytes:q.bytes(src),mime:'image/png'});export const assetUrl=src=>src;`,
 image:`export const imageDims=async src=>globalThis.__p19CutoutHybridChain.dimensions(src);`,
 pixels:`export const readImagePixels=async src=>globalThis.__p19CutoutHybridChain.pixels(src);`,
 utils:`export const isTauri=true;export const errMsg=e=>e instanceof Error?e.message:String(e);`,
 posterEnv:`export const posterModelFiles=async()=>{const q=globalThis.__p19CutoutHybridChain;q.calls.push('environment');return[q.available]};`,
 nativePath:`export const appDataDir=async()=> 'fixture';export const join=async(...p)=>p.join('/');`,
 nativeFs:`export const exists=async()=>globalThis.__p19CutoutHybridChain.available;`,
 settings:`export const resolveModelCard=()=>({id:'fixed-chat',model:'fixed-vision',name:'本次识图模型',protocol:'openai'});`,
 modelMeta:`export const chatCaps=()=>({vision:true});`,
 chat:`export const sceneVision=async()=>{globalThis.__p19CutoutHybridChain.calls.push('chat');return {summary:'本轮人物定位',regions:[{id:'person',name:'人物',box:[.2,.2,.8,.8],positivePoints:[[.4,.4],[.5,.5],[.6,.6]],negativePoints:[[.1,.1]]}]}};`,
 sam:`export const refineScenePixelBatch=async()=>{globalThis.__p19CutoutHybridChain.calls.push('sam');return {regions:[{id:'person',src:'external-sam-mask'}]}};`,
 composite:`export const composeSemanticMask=async(source,regions,signal,options)=>{if(options.retry)throw Error('链路禁止自动SAM重试');globalThis.__p19CutoutHybridChain.calls.push('compose');return{src:'generated-cutout',width:100,height:50}};`,
};
const imports={'../stores/boardStore':'board','../stores/assetStore':'assets','../services/assetFiles':'files','../imageInfo':'image','../imagePixels':'pixels','../utils':'utils','../posterEnv':'posterEnv','@tauri-apps/api/path':'nativePath','@tauri-apps/plugin-fs':'nativeFs','../stores/settingsStore':'settings','../modelMeta':'modelMeta','../sceneComposite/runtime':'chat','../services/posterLocal':'sam','../semanticMask':'composite'};
const runtimeNames=new Set(['derivedNodeHost.ts','derivedCutout.ts','derivedHybrid.ts','derivedOutputHost.ts','derivedRunner.ts']);
const entries=['multiStepPolicy','taskDisplayTitle','scheduler','plan','derivedNodeHost','derivedCutout','derivedHybrid','derivedQuality','derivedOutputHost','goalPlan','goalDeliveryEvidence','goalDeliveryProtocol','derivedCapabilities'];
const b=await build({stdin:{contents:entries.map(v=>`export * from './src/core/agentRuntime/${v}';`).join('\n')+"\nexport * from './src/core/canvasTask/derivedRunner';export * from './src/core/canvasTask/runnerPolicy';export * from './src/core/canvasTask/plan';export * from './src/core/services/codexOutputSchema';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent',plugins:[{name:'只替换外部模型/原生与文件边界',setup(build){build.onResolve({filter:/.*/},a=>{if(runtimeNames.has(a.importer.split(/[\\/]/u).at(-1))&&imports[a.path])return{path:imports[a.path],namespace:'chain-port'};});build.onLoad({filter:/.*/,namespace:'chain-port'},a=>({contents:mock[a.path],loader:'js'}));}}]});
const mod={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
function declarations(file,names){const ast=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);return ast.statements.filter(n=>ts.isFunctionDeclaration(n)?names.includes(n.name?.text):ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>names.includes(d.name.getText(ast)))).map(n=>n.getText(ast)).join('\n');}
const metadata={exports:{}};new Function('module','exports',ts.transpileModule(declarations('src/core/stores/boardStore.ts',['defaultData','outPortType','NODE_INPUTS']),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(metadata,metadata.exports);
const landingSource=declarations('src/core/agentRuntime/bridge.ts',['prepareAgentNodes','validateAgentNodes','applyAgentNodes'])+'\n'+declarations('src/core/aiWire.ts',['prepareWirePlan','validateWirePlan','applyWirePlan']);let nextId=0;
const env={agentCanvasTaskTitle:api.agentCanvasTaskTitle,agentTaskNodeKind:api.agentTaskNodeKind,isAgentMultiStage:api.isAgentMultiStage,...metadata.exports,useBoard:{getState:()=>q.board},assertAgentLocalExecutionScopeLive(){},assertAgentLocalComfyPlanInputs(){},assertAgentContentTaskScope(){},readCanvasNodeOutput(){},assertPlanContext:api.assertPlanContext,agentRunModelsSignature:()=> 'models',uid:()=>String(++nextId),edgeClassFor:()=> 'image',wouldCycle:()=>false};
const landing={exports:{}};new Function('module','exports',...Object.keys(env),ts.transpileModule(landingSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(landing,landing.exports,...Object.values(env));
let checks=0;const check=(value,message)=>{assert(value,message);checks++;},cases=[];
const inputs=operation=>operation==='cutout'?{operation,keyword:'人物',modelId:'fixed-chat::fixed-vision'}:{operation,target:{longEdge:200},userQuote:'请用分区放大',vectorColorCount:16};
function fresh(operation,mode='success'){
 Object.assign(q,{operation,mode,available:true,assets:[],collectLog:[],calls:[],outputRevision:0,sourceRevision:0});
 const source={id:'source',type:'image',position:{x:19,y:31},data:{src:q.sourcePath,status:'done',name:'用户原图'}};
 q.board={activeId:'board',boards:{board:{}},nodes:[source],edges:[],updateData(id,patch){Object.assign(this.nodes.find(n=>n.id===id).data,patch);},insertFragment(nodes,edges){this.nodes.push(...nodes);this.edges.push(...edges);}};
 const goal=operation==='cutout'?'把原图中的人物抠成一张透明图片':'请用分区放大这张图片到200×100';
 const raw={summary:'保留原图并输出编辑结果',assumptions:[],questions:[],tasks:[{id:'edit',kind:'imageEdit',goal,data:inputs(operation),dependsOn:[],inputs:['source'],agent:'production',skills:[]}]};
 const schema=api.agentPlanJsonSchema([],['source']),variant=schema.properties.tasks.items.anyOf.find(v=>v.properties.kind.const==='imageEdit'&&v.properties.data.properties.operation.const===operation&&Object.keys(raw.tasks[0].data).every(k=>k in v.properties.data.properties));
 check(variant,'每操作必须有严格的schema分支');const adapter=api.codexStrictSchemaAdapter(schema);check(adapter,'计划schema可适配严格输出');
 const transport=structuredClone(raw);transport.tasks[0].data={...Object.fromEntries(Object.keys(variant.properties.data.properties).map(k=>[k,null])),...transport.tasks[0].data};transport.tasks[0].priority=null;
 const draft=api.validateAgentPlan(adapter.restore(transport),['source']);api.validateAgentPlanResources(draft,{skills:[],comfyTemplates:[],imageNodeIds:['source'],imageSizes:{source:{w:100,h:50}},sam:{available:true},userText:goal});
 assert.equal(api.agentDerivedCostClass('imageEdit',draft.tasks[0].data),operation==='cutout'?'chat':'free-local');checks++;
 const run={schemaVersion:1,id:'run-'+operation+'-'+mode,boardId:'board',conversationId:'conv',goal,summary:draft.summary,mode:'autonomous',revision:1,status:'ready',applied:true,modelsSignature:'models',contextSignatures:{source:api.semanticSignature(source,[])},contentPolicy:{source:goal},questions:[],assumptions:[],events:[],tasks:draft.tasks.map(t=>({...t,nodeId:'run_edit',status:'ready',attempts:[],outputAssetIds:[],quality:[]}))};
 run.goalSupervisor=api.createAgentGoalState(goal,'fixed-chat::fixed-vision','models');run.goalSupervisor.manifestFrozen=true;
 return{run,task:run.tasks[0],original:JSON.stringify(source),sourceHash:q.sha(q.sourcePath)};
}
const native=async()=>{q.calls.push('native-hybrid');return{src:'generated-hybrid',w:200,h:100,productionReady:true,qualityGate:'passed',hybridUsedLocal:q.mode==='fallback',report:q.mode==='fallback'?'分区回评不合格，已改用本地放大':'分区回评通过',reportDetail:q.mode==='fallback'?'原分区门拒绝，已改用本地放大；保留原因':'真实原生分区全图/接缝/色块检查通过'};};
async function perform(f,submit,signal=new AbortController().signal){
 const node=q.board.nodes.find(n=>n.id===f.task.nodeId),policy=new api.CanvasRunnerPolicy('board',async()=>{await api.assertAgentNewDerivedAvailable(f.task.kind,node.data,f.run.goal,signal,q.sourcePath);await submit();});
 try{await api.runCanvasDerivedTask(f.task.nodeId,policy,id=>api.runAgentNewDerivedNode(id,[q.sourcePath],{signal,assertCurrent(){},userText:f.run.goal,enhanceNative:native}),[q.sourcePath]);}catch(error){policy.error=error;}
 return{policy,result:policy.result(),node};
}
async function review(f,e,run=f.run){return api.reviewAgentDerivedOutput({run,task:run.tasks[0],node:e.node,result:e.result,assets:e.result.assetIds.map(id=>q.assets.find(a=>a.id===id)),source:q.sourcePath,signature:run.tasks[0].inputSignature,outputFingerprint:api.agentDerivedNodeOutputFingerprint(e.node.data),verify(){},signal:new AbortController().signal,readFacts:api.readAgentNewDerivedFacts});}
function coverage(f){return f.run.goalSupervisor.deliverables.filter(d=>d.required).map(d=>({deliverableId:d.id,taskIds:[f.task.id],evidence:'本次新节点真实保存结果，输入/输出和确定性检查均匹配'}));}
function bindReview(f,e,r){Object.assign(f.task,{status:'succeeded',outputAssetIds:e.result.assetIds,outputFingerprint:r.outputFingerprint,quality:r.quality});Object.assign(f.task.attempts[0],{status:'done',outputFingerprint:r.outputFingerprint,assetIds:e.result.assetIds,derived:r.derived});for(const asset of q.assets)asset.agentRun={runId:f.run.id,taskId:f.task.id,attemptId:f.task.attempts[0].id};}
function context(f){return{boardId:'board',conversationId:'conv',nodes:q.board.nodes,edges:q.board.edges,assets:q.assets,assetVersions:{},nodeSourceHashes:{},assetByteHashes:Object.fromEntries(q.assets.map(a=>[a.id,q.sha(a.path)])),reuseSourceHashes:{},taskSources:{[f.task.id]:{input:f.task.inputSignature,output:f.task.outputFingerprint}},runs:[f.run]};}
for(const operation of ['cutout','hybrid']){
 const f=fresh(operation);landing.exports.validateAgentNodes(f.run);assert.equal(q.board.nodes.length,1);checks++;landing.exports.applyAgentNodes(f.run);assert.equal(q.board.nodes.length,2);assert.deepEqual(q.board.edges.map(e=>[e.source,e.target]),[['source','run_edit']]);assert.equal(JSON.stringify(q.board.nodes[0]),f.original);checks+=3;
 const e=await perform(f,async()=>{f.task.inputSignature='current-input';f.task.attempts.push({id:'original-attempt',status:'submitted',signature:'current-input',startedAt:1});});
 assert.equal(e.result.status,'done',JSON.stringify(e.result));assert.equal(e.result.assetIds.length,1);assert.equal(q.collectLog.length,1,'新NodeHost已收录，严格执行器不得重复入库');assert.equal(e.node.data.productionReady,true,e.node.data.reportDetail);assert.equal(q.assets[0].kind,'image');assert.equal(e.result.assetIds[0],e.node.data.derivedAssetIds[0]);assert.equal(JSON.stringify(q.board.nodes[0]),f.original);assert.equal(q.sha(q.sourcePath),f.sourceHash);checks+=8;
 if(operation==='cutout'){assert.equal(q.calls.filter(c=>c==='chat').length,1);assert.equal(q.calls.filter(c=>c==='sam').length,1);assert(q.calls.indexOf('environment')<q.calls.indexOf('chat'));checks+=3;}else{assert.equal(q.calls.filter(c=>c==='native-hybrid').length,1);assert.equal(q.calls.filter(c=>c==='chat').length,0);checks+=2;}
 const r=await review(f,e);check(r.quality.every(c=>c.passed||c.severity==='warning'),JSON.stringify(r.quality));assert.equal(r.derived.costClass,operation==='cutout'?'chat':'free-local');assert.equal(r.derived.engine,operation);checks+=2;
 bindReview(f,e,r);api.validateAgentDerivedRecords([f.run]);check(api.agentDerivedEvidenceCurrent(f.run,f.task),'保存的证据须能当前匹配');check(api.verifyAgentGoalCompletion(f.run,coverage(f)).ok,'实际成功输出可通过complete结构门');
 const packet=api.buildAgentGoalDeliveryEvidence(f.run,context(f));assert.equal(packet.candidates.length,1);assert.equal(packet.candidates[0].mediaKind,'image');assert.equal(packet.candidates[0].facts.costClass,r.derived.costClass);check(packet.candidates[0].currentSourceVerified);checks+=3;
 const decision={action:'complete',summary:'已完成原图编辑',evidenceSchemaVersion:1,evidenceFingerprint:packet.sourceFingerprint,assessments:Object.fromEntries(packet.rows.map(row=>[row.id,{candidateIds:[packet.candidates[0].id],verdict:'supported',reason:'依据本轮真实文件与确定性检查完成用户指定的图片处理'}]))};
 const complete=api.resolveAgentGoalDeliveryEvidence(f.run,packet,packet,decision);check(complete.ready,JSON.stringify(complete));check(api.verifyAgentGoalCompletion(f.run,complete.coverage).ok);
 const stale=structuredClone(f.run);stale.tasks[0].inputSignature='edited-input';assert.equal(api.agentDerivedEvidenceCurrent(stale,stale.tasks[0]),undefined);assert.equal(api.verifyAgentGoalCompletion(stale,complete.coverage).ok,false);checks+=2;
 const changed=context(f);changed.assetByteHashes[q.assets[0].id]='b'.repeat(64);const current=api.buildAgentGoalDeliveryEvidence(f.run,changed);assert.equal(api.resolveAgentGoalDeliveryEvidence(f.run,packet,current,decision).ready,false);checks++;
 // 复查必须重新读实际Alpha/原生回退事实，不能直接采用执行时的passed。
 f.task.attempts[0].status='submitted';q.mode=operation==='cutout'?'bad-alpha':'fallback';if(operation==='hybrid'){e.node.data.imageEditFacts.hybridUsedLocal=true;e.node.data.imageEditFacts.report='已改用本地放大';}
 const rejected=await review(f,e);check(rejected.quality.some(c=>!c.passed),'保存后不合格结果必须被重新核验拒绝');
 bindReview(f,e,rejected);assert.equal(api.agentDerivedEvidenceCurrent(f.run,f.task),undefined);assert.equal(api.verifyAgentGoalCompletion(f.run,coverage(f)).ok,false);assert.equal(api.buildAgentGoalDeliveryEvidence(f.run,context(f)).candidates.length,0);checks+=3;
 cases.push({operation,stage:'plan-node-execute-evidence-complete',passed:true});
}
// 真实调度器必须把质量失败变为needs_review，把提交前的不可用变为blocked。
for(const [operation,mode] of [['cutout','success'],['cutout','bad-alpha'],['cutout','unavailable'],['hybrid','success'],['hybrid','fallback'],['hybrid','unquoted'],['hybrid','engine-model'],['hybrid','engine-local'],['hybrid','engine-seedvr']]){
 const f=fresh(operation,mode);landing.exports.applyAgentNodes(f.run);if(mode==='unavailable')q.available=false;if(mode==='unquoted')f.run.goal='请普通放大，不要使用分区放大';
 const tamperedEngine=mode.startsWith('engine-');if(tamperedEngine){const node=q.board.nodes.find(n=>n.id===f.task.nodeId);assert.equal(node.data.engine,'hybrid','生产AST必须给实验宿主固定hybrid方式');node.data.engine=mode.slice('engine-'.length);checks++;}
 let saved={...f.run,limits:{maxCalls:12,maxCost:10,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:60000,allowUnknownCost:false},authorization:{revision:1,confirmedAt:1},createdAt:1,updatedAt:1};
 let submissions=0;
 const ports={get:()=>saved,change:async fn=>{saved=fn(structuredClone(saved));},inspect:async task=>({signature:'scheduler-input',resource:operation==='cutout'?'fixed-chat':'local-gpu',estimatedCost:operation==='cutout' ? .25 : 0,subscription:false,previousOutputFingerprint:api.agentDerivedNodeOutputFingerprint(q.board.nodes.find(n=>n.id===task.nodeId).data)}),execute:async(task,submit,signal)=>{
  const fixture={...f,run:saved,task},e=await perform(fixture,async()=>{submissions++;await submit();},signal);if(e.result.status!=='done')return e.result;return review({...f,run:saved,task:saved.tasks[0]},e,saved);
 }};
 await api.scheduleAgentRun(ports,new AbortController().signal);
 const blockedBeforeIntent=mode==='unavailable'||mode==='unquoted';
 const expected=blockedBeforeIntent||tamperedEngine?'blocked':mode==='bad-alpha'||mode==='fallback'?'needs_review':'succeeded';
 assert.equal(saved.tasks[0].status,expected,JSON.stringify(saved.tasks[0]));assert.equal(submissions,blockedBeforeIntent?0:1);assert.equal(q.collectLog.length,expected==='blocked'?0:1);assert.equal(JSON.stringify(q.board.nodes[0]),f.original);assert.equal(q.sha(q.sourcePath),f.sourceHash);checks+=5;
 if(expected==='blocked'){assert.equal(q.calls.filter(c=>c==='chat'||c==='sam'||c==='native-hybrid').length,0);assert.equal(saved.tasks[0].attempts.length,blockedBeforeIntent?0:1);checks+=2;if(tamperedEngine){assert.match(saved.tasks[0].error,/处理方式已变化|重新规划/);assert.equal(api.verifyAgentGoalCompletion(saved,coverage({...f,run:saved,task:saved.tasks[0]})).ok,false);checks+=2;}}else{assert.equal(saved.tasks[0].attempts.length,1);assert.equal(saved.tasks[0].attempts[0].estimatedCost,operation==='cutout' ? .25 : 0);checks+=2;}
 if(expected==='needs_review'){check(saved.tasks[0].attempts[0].derived.checks.some(c=>!c.passed));assert.equal(api.agentDerivedEvidenceCurrent(saved,saved.tasks[0]),undefined);assert.equal(api.verifyAgentGoalCompletion(saved,coverage({...f,run:saved,task:saved.tasks[0]})).ok,false);checks+=2;}
 cases.push({operation,mode,expected,actual:saved.tasks[0].status,chatCalls:q.calls.filter(c=>c==='chat').length,samCalls:q.calls.filter(c=>c==='sam').length,hybridCalls:q.calls.filter(c=>c==='native-hybrid').length,passed:true});
}
await fs.writeFile(path.join(evidence,'cutout-hybrid-chain-summary.json'),JSON.stringify({checks,cases,realChatCalls:0,realSamCalls:0,realNativeCalls:0,scope:'真实计划、AST落图、NodeHost/严格执行器、持久证据、调度器和交付门；外部边界用离线桩'},null,2)+'\n');
console.log(`PASS ${checks} cutout/hybrid production plan/node/execution/evidence/scheduler/complete checks; real chat/SAM/native calls=0`);
