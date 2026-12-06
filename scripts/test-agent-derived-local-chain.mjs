// 计划/schema→原生产落图→严格执行器→真实PNG/像素审核→持久证据→调度状态与交付门。
// 只有Store/文件运输端口在内存中；图片执行及尺寸/像素复查在真实浏览器中运行。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from './qa/p13-integ-vite.mjs';
const root=process.cwd(),require=createRequire(import.meta.url),ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const reproduceOrder=process.env.MOMO_QA_DERIVED_LEGACY_ASSET_ORDER==='1',bindingOnly=process.argv.includes('--binding-only');
const q=globalThis.__derivedLocalChain={board:undefined,assets:[],files:new Map(),collects:0,nativeCalls:0,submissions:0};
q.collect=async input=>{q.collects++;const id='asset-'+q.collects,path=q.assetPath(id);q.files.set(path,{src:input.src});const a={id,...input,path,boardId:q.board.activeId};q.assets.unshift(a);return a;};
const modules=bindingOnly?['canvasTask/derivedRunner','canvasTask/runnerPolicy']:['agentRuntime/multiStepPolicy','agentRuntime/taskDisplayTitle','agentRuntime/plan','agentRuntime/scheduler','agentRuntime/derivedQuality','agentRuntime/derivedOutputHost','agentRuntime/goalPlan','canvasTask/derivedRunner','canvasTask/runnerPolicy','canvasTask/plan','services/codexOutputSchema'];
const mocks={
  '../stores/boardStore':`const q=globalThis.__derivedLocalChain;export const useBoard={getState:()=>q.board};`,
  '../stores/assetStore':`const q=globalThis.__derivedLocalChain;export const useAssets={getState:()=>({items:q.assets,collect:async input=>q.collect(input)})};`,
  '../imageInfo':`export const imageDims=async src=>globalThis.__derivedLocalChain.dimensions(src);`,
  '../services/assetFiles':`const q=globalThis.__derivedLocalChain;export const assetUrl=src=>src;export const assetToDataUrl=async src=>q.files.get(src)?.src??src;export const fetchBytes=async src=>({bytes:q.bytes(src)});`,
  '../utils':`export const isTauri=true;`,
};
const built=await build({stdin:{contents:modules.map(n=>`export * from './src/core/${n}';`).join('\n'),resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent',plugins:[{name:'离线Store和文件运输端口',setup(b){b.onLoad({filter:/[\\/]canvasTask[\\/]derivedRunner\.ts$/},async a=>{if(!reproduceOrder)return;const original=await fs.readFile(a.path,'utf8'),contents=original.replace(/let asset: AssetItem \| null \| undefined = [^\r\n]+;/,"let asset: AssetItem | null | undefined = fresh.length === outputs.length ? fresh[index] : undefined;");assert.notEqual(contents,original,'旧错序复现必须真正替换测试编译副本');return{contents,loader:'ts'};});b.onResolve({filter:/.*/},a=>{const importer=a.importer.replaceAll('\\','/');if((importer.endsWith('/canvasTask/derivedRunner.ts')||importer.endsWith('/agentRuntime/derivedOutputHost.ts'))&&mocks[a.path])return{path:a.path,namespace:'chain-port'};});b.onLoad({filter:/.*/,namespace:'chain-port'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
if(bindingOnly){
  const proofOut=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p19-derived/local-chain-evidence');await fs.mkdir(proofOut,{recursive:true});q.assetPath=id=>path.join(root,'work/build-cache/p19-derived/binding-memory',id+'.png');q.board={activeId:'board',nodes:[{id:'grid',type:'imageEdit',data:{operation:'gridSplit',rows:2,cols:3,status:'idle'}}]};
  const sizes=[[34,28],[33,28],[34,28],[34,27],[33,27],[34,27]],policy=new api.CanvasRunnerPolicy('board',async()=>{});
  await api.runCanvasDerivedTask('grid',policy,async()=>{const assets=[];for(const [i,[width,height]] of sizes.entries())assets.push(await q.collect({src:'memory-pixel-port-'+i,kind:'image',nodeId:'grid',width,height}));Object.assign(q.board.nodes[0].data,{status:'done',productionReady:true,result:assets[0].path,results:assets.map(a=>a.path),derivedAssetIds:assets.map(a=>a.id)});},['source']);
  const actual=policy.assetIds.map(id=>{const a=q.assets.find(a=>a.id===id);return{id,width:a.width,height:a.height};}),expected=sizes.map(([width,height],i)=>({id:'asset-'+(i+1),width,height})),passed=JSON.stringify(actual)===JSON.stringify(expected);
  await fs.writeFile(path.join(proofOut,'binding-regression.json'),JSON.stringify({reproducedLegacyAssetOrder:reproduceOrder,storeOrder:q.assets.map(a=>a.id),actual,expected,exitCode:passed?0:1},null,2));assert.deepEqual(actual,expected,'真实前插资产顺序不得反转3列×2行不均匀切片的产物绑定');console.log('PASS native asset binding keeps all 6 uneven grid cells in source order');process.exit(0);
}

function functions(file,names){const ast=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);return ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)).map(n=>n.getText(ast)).join('\n');}
const landingSource=functions('src/core/agentRuntime/bridge.ts',['prepareAgentNodes','validateAgentNodes','applyAgentNodes'])+'\n'+functions('src/core/aiWire.ts',['prepareWirePlan','validateWirePlan','applyWirePlan']);
let ids=0;
const env={agentCanvasTaskTitle:api.agentCanvasTaskTitle,agentTaskNodeKind:api.agentTaskNodeKind,isAgentMultiStage:api.isAgentMultiStage,useBoard:{getState:()=>q.board},defaultData:kind=>({status:'idle',...(kind==='imageEdit'?{results:[],picked:0}:{})}),NODE_INPUTS:{imageEdit:{image:true}},outPortType:kind=>['image','imageEdit'].includes(kind)?'image':null,assertAgentLocalExecutionScopeLive(){},assertAgentLocalComfyPlanInputs(){},assertAgentContentTaskScope(){},assertPlanContext:api.assertPlanContext,agentRunModelsSignature:()=> 'models',readCanvasNodeOutput(){},uid:()=> 'chain-'+(++ids),edgeClassFor:()=> 'image',wouldCycle:()=>false};
const landing={exports:{}};new Function('module','exports',...Object.keys(env),ts.transpileModule(landingSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(landing,landing.exports,...Object.values(env));
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p19-derived/local-chain-evidence'),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p19-derived/local-chain');await fs.mkdir(out,{recursive:true});await fs.mkdir(cache,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});q.assetPath=id=>path.join(cache,'memory-files',id+'.png');
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const port=Number(process.env.MOMO_QA_PORT??2040);assert(Number.isInteger(port)&&port>=1024&&port<=65535&&(port<1761||port>1860),'QA端口无效或属于系统保留段');const origin='http://127.0.0.1:'+port;
const server=await createServer({root,configFile:false,cacheDir:path.join(cache,'vite'),optimizeDeps:{entries:['scripts/qa/p19-derived-local-chain.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},esbuild:{jsx:'automatic'}});
let browser,page,checks=0;const errors=[],requests=[],cases=[];
const assertCheck=(value,message)=>{assert(value,message);checks++;};
const planned=[{operation:'crop',rect:{x:.25,y:.25,w:.5,h:.5}},{operation:'resize',width:160,height:120},{operation:'gridSplit',rows:2,cols:3}];
const project=data=>Object.fromEntries(Object.entries(data).filter(([key])=>api.AGENT_FIELDS.imageEdit.includes(key)));
const sourcePath=path.join(cache,'memory-files','source.png');
async function scenario(parameters,mode,binding='ids'){
  console.log('CASE local-chain',mode,binding,parameters.map(p=>p.operation).join(','));
  q.assets=[];q.files=new Map();q.collects=0;q.nativeCalls=0;q.submissions=0;
  const source=await page.evaluate(()=>window.localChainQA.source);q.files.set(sourcePath,{src:source});
  const sourceNode={id:'source',type:'image',position:{x:22,y:33},data:{status:'done',src:sourcePath,name:'用户原图'}};
  const sourceSnapshot=JSON.stringify(sourceNode),sourceBytes=Buffer.from(source.split(',')[1],'base64');
  q.board={activeId:'board',boards:{board:{}},nodes:[sourceNode],edges:[],insertFragment(nodes,edges){this.nodes.push(...nodes);this.edges.push(...edges);},updateData(id,patch){Object.assign(this.nodes.find(n=>n.id===id).data,patch);}};
  const raw={summary:'本地编辑派生',assumptions:[],questions:[],tasks:parameters.map((data,i)=>({id:'edit'+i,goal:'交付'+data.operation,kind:'imageEdit',data,dependsOn:[],inputs:['source'],agent:'production',skills:[]}))};
  const schema=api.agentPlanJsonSchema([],['source']),variants=schema.properties.tasks.items.anyOf,strict=api.codexStrictSchemaAdapter(schema);assertCheck(strict,'完整计划schema应可用于严格输出');
  const transport=structuredClone(raw);
  for(const task of transport.tasks){const candidates=variants.filter(v=>v.properties.kind.const==='imageEdit'&&v.properties.data.properties.operation.const===task.data.operation&&Object.keys(task.data).every(key=>key in v.properties.data.properties));assert.equal(candidates.length,1);checks++;const properties=candidates[0].properties.data.properties;task.data={...Object.fromEntries(Object.keys(properties).map(key=>[key,null])),...task.data};task.priority=null;}
  const draft=api.validateAgentPlan(strict.restore(transport),['source']);api.validateAgentPlanResources(draft,{skills:[],comfyTemplates:[],imageNodeIds:['source'],imageSizes:{source:{w:101,h:55}}});checks++;
  let run={schemaVersion:1,id:'chain-'+mode,boardId:'board',conversationId:'chain-conversation',goal:'按原图完成本地编辑',mode:'autonomous',status:'ready',revision:1,createdAt:1,updatedAt:1,summary:draft.summary,assumptions:[],questions:[],events:[],applied:true,modelsSignature:'models',contextSignatures:{source:api.semanticSignature(sourceNode,[])},limits:{...api.DEFAULT_AGENT_LIMITS,maxCalls:20,maxCost:0,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:60000},authorization:{revision:1,confirmedAt:1},tasks:draft.tasks.map(t=>({...t,nodeId:'chain-'+mode+'_'+t.id,status:'pending',attempts:[],outputAssetIds:[],quality:[]})),goalSupervisor:{enabled:true,manifestFrozen:true,deliverables:draft.tasks.map(t=>({id:t.id,title:t.goal,sourceText:t.goal,required:true,kind:'image',minCount:t.data.operation==='gridSplit'?6:1})),coverage:[],toolReceipts:[],receipts:[]}};
  landing.exports.validateAgentNodes(run);assert.equal(q.board.nodes.length,1);checks++;
  landing.exports.applyAgentNodes(run);assert.equal(q.board.nodes.length,parameters.length+1);checks++;assert.deepEqual(q.board.edges.map(e=>[e.source,e.target]),run.tasks.map(t=>['source',t.nodeId]));checks++;
  const boardBefore=JSON.stringify(q.board.nodes);assert.throws(()=>landing.exports.applyAgentNodes(run),/已存在|重复/);assert.equal(JSON.stringify(q.board.nodes),boardBefore);checks+=2;
  const ports={get:()=>run,change:async update=>{run=update(structuredClone(run));},inspect:async task=>({signature:'input-'+task.id,resource:'local-cpu',estimatedCost:0,subscription:false,model:'local-geometry',previousOutputFingerprint:api.agentDerivedNodeOutputFingerprint(q.board.nodes.find(n=>n.id===task.nodeId).data)}),execute:async(task,beforeSubmit,signal)=>{
    const node=q.board.nodes.find(n=>n.id===task.nodeId),policy=new api.CanvasRunnerPolicy('board',async()=>{q.submissions++;await beforeSubmit();},()=>signal.throwIfAborted());
    try{await api.runCanvasDerivedTask(task.nodeId,policy,async()=>{q.nativeCalls++;const result=await page.evaluate(({data,corrupt})=>window.localChainQA.run(data,corrupt),{data:project(node.data),corrupt:mode==='bad'});const stored=[];for(const output of result.outputs)stored.push(await q.collect({src:output.src,kind:'image',nodeId:node.id,boardId:'board'}));Object.assign(node.data,{status:'done',result:stored[0].path,results:stored.map(v=>v.path),...(binding==='ids'?{derivedAssetIds:stored.map(v=>v.id)}:{}),resultW:result.outputs[0].w,resultH:result.outputs[0].h,productionReady:true,qualityGate:'passed',agentSummary:result.report});},mode==='unavailable'?[]:[sourcePath]);}catch(error){policy.error=error;}
    const result=policy.result();if(result.status!=='done')return result;
    const current=run.tasks.find(t=>t.id===task.id),outputFingerprint=api.agentDerivedNodeOutputFingerprint(node.data);
    return api.reviewAgentDerivedOutput({run,task:current,node,result,assets:result.assetIds.map(id=>q.assets.find(a=>a.id===id)),source:sourcePath,signature:'input-'+task.id,outputFingerprint,verify:()=>signal.throwIfAborted(),signal,readFacts:async(_kind,src,outputs,data)=>page.evaluate(({src,outputs,data})=>window.localChainQA.facts(src,outputs,data),{src:q.files.get(src).src,outputs:outputs.map(o=>({...o,src:q.files.get(o.src)?.src??o.src})),data:project(data)})});
  }};
  await api.scheduleAgentRun(ports,new AbortController().signal);
  assert.equal(JSON.stringify(q.board.nodes.find(n=>n.id==='source')),sourceSnapshot,'源节点数据和位置必须保留');assert.deepEqual(q.bytes(sourcePath),sourceBytes,'源PNG字节必须保留');checks+=2;
  const coverage=run.tasks.map(t=>({deliverableId:t.id,taskIds:[t.id],evidence:'采用本轮真实新节点文件和确定性校验'}));
  if(mode==='ok'){
    const gridTask=run.tasks.find(t=>t.data.operation==='gridSplit');if(gridTask){assert.deepEqual(gridTask.attempts[0].derived.assets.map(a=>[a.width,a.height]),[[34,28],[33,28],[34,28],[34,27],[33,27],[34,27]],'真实资产前插后，3列×2行不均匀切片顺序必须仍与输出顺序一致');checks++;}
    assert(run.tasks.every(t=>t.status==='succeeded'));assert.equal(q.nativeCalls,parameters.length);assert.equal(q.submissions,parameters.length);checks+=3;
    for(const task of run.tasks){assert(api.agentDerivedEvidenceCurrent(run,task));assert.equal(task.attempts.length,1);assert(task.attempts[0].derived.assets.every(a=>/^[a-f0-9]{64}$/.test(a.sha256)));assert(task.attempts[0].derived.checks.every(c=>c.passed));checks+=4;}
    assertCheck(api.verifyAgentGoalCompletion(run,coverage).ok,'本轮真实确定性证据足够时才允许交付');api.validateAgentDerivedRecords([run]);checks++;
    const changed=structuredClone(run);changed.tasks[0].attempts[0].derived.checks.find(c=>c.rule==='derived-dimensions').passed=false;assert.equal(api.verifyAgentGoalCompletion(changed,coverage).ok,false);checks++;
  }else if(mode==='bad'){
    assert(run.tasks.every(t=>t.status==='needs_review'));assert.equal(run.status,'needs_review');checks+=2;for(const task of run.tasks){assert(task.attempts[0].derived.checks.some(c=>!c.passed));assert.equal(api.agentDerivedEvidenceCurrent(run,task),undefined);checks+=2;}assert.equal(api.verifyAgentGoalCompletion(run,coverage).ok,false);checks++;api.validateAgentDerivedRecords([run]);checks++;
  }else{assert(run.tasks.every(t=>t.status==='blocked'));assert.equal(q.nativeCalls,0);assert.equal(q.submissions,0);assert.equal(run.tasks[0].attempts.length,0);assert.equal(api.verifyAgentGoalCompletion(run,coverage).ok,false);checks+=5;}
  cases.push({mode,binding,operations:parameters.map(p=>p.operation),status:run.status,tasks:run.tasks.map(t=>({operation:t.data.operation,status:t.status,assets:t.outputAssetIds.length,attempts:t.attempts.length,failedChecks:t.attempts.flatMap(a=>(a.derived?.checks??[]).filter(c=>!c.passed).map(c=>c.rule))})),nativeCalls:q.nativeCalls,submissions:q.submissions,sourceUnchanged:true});
}
try{
  await server.listen();browser=await chromium.launch({headless:true,args:['--explicitly-allowed-ports='+port],executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe'});page=await browser.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==origin&&!['data:','blob:'].includes(u.protocol)){requests.push(u.origin);return route.abort();}return route.continue();});await page.goto(origin+'/scripts/qa/p19-derived-local-chain.html',{waitUntil:'domcontentloaded',timeout:120000});await page.waitForFunction(()=>!!window.localChainQA,undefined,{timeout:60000});
  q.dimensions=async src=>page.evaluate(src=>window.localChainQA.dimensions(src),q.files.get(src)?.src??src);q.bytes=src=>Buffer.from((q.files.get(src)?.src??src).split(',')[1],'base64');
  await scenario(planned,'ok');await scenario([planned[2]],'ok','path');for(const params of planned)await scenario([params],'bad');await scenario([planned[0]],'unavailable');assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);checks+=2;
  await fs.writeFile(path.join(out,'local-chain-summary.json'),JSON.stringify({checks,cases,reproducedLegacyAssetOrder:reproduceOrder,errors,externalRequests:requests,ports:'Store/文件传输内存隔离；图像执行/解码/逐像素复查均为真实浏览器',exitCode:0},null,2));console.log(`PASS ${checks} full local chain assertions: schema→landing→strict runner→PNG/pixels→evidence→scheduler→delivery`);
}catch(error){await fs.writeFile(path.join(out,'local-chain-failure.json'),JSON.stringify({error:String(error),stack:error.stack,reproducedLegacyAssetOrder:reproduceOrder,cases,errors,requests},null,2));throw error;}finally{await browser?.close();await server.close();}
