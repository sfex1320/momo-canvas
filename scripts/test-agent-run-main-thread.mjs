// 生产热路径的隔离 Chromium 基准；不访问用户数据、不调用模型。
import assert from 'node:assert/strict';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve, join} from 'node:path';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk2-d'),out=resolve(process.env.MOMO_QA_EVIDENCE??cache);
const phase=process.argv.includes('--record-baseline')?'before':'after';
const port=Number(process.env.MOMO_QA_PORT);
assert(Number.isInteger(port)&&port>=1024&&port<=65535,'MOMO_QA_PORT 必须是合法端口');
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});
const productionSource=async p=>(phase==='before'?execFileSync('git',['show','4752c0ab:'+p],{encoding:'utf8',maxBuffer:16*1024**2}):await readFile(p,'utf8')).replaceAll('\r\n','\n');
const sources=Object.fromEntries(await Promise.all(['src/core/agentRuntime/goalSupervisorHost.ts','src/core/agentRuntime/runtime.ts','src/core/stores/boardStore.ts'].map(async p=>[p,await productionSource(p)])));
function declaration(path,name){const src=ts.createSourceFile(path,sources[path],ts.ScriptTarget.Latest,true);let text;function visit(n){if(ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(src)===name))text=n.getText(src);else ts.forEachChild(n,visit);}visit(src);assert(text,`${path}: ${name}`);return text;}
const delivery=declaration('src/core/agentRuntime/goalSupervisorHost.ts','deliveryEvidence');
const runtime=sources['src/core/agentRuntime/runtime.ts'],start=runtime.indexOf('  const owned = new Map<string, string>();');
// 外层 try 紧随订阅结束；不用在回调中的 try 处截断。
const subscription=runtime.slice(start,runtime.indexOf('\n  try {\n    run = getAgentRun(id);',start));assert(start>=0&&subscription.length>0);
const board=sources['src/core/stores/boardStore.ts'],save=board.slice(board.indexOf('async function saveBoardSnapshot(strict: boolean)'),board.indexOf('export const useBoard = create<BoardState>'));
const persistStart=board.indexOf('  const persist = (',board.indexOf('export const useBoard = create<BoardState>')),persist=board.slice(persistStart,board.indexOf('\n\n  const switchHistory',persistStart));
const boardAst=ts.createSourceFile('boardStore.ts',board,ts.ScriptTarget.Latest,true);let updateData;function findUpdate(n){if(ts.isPropertyAssignment(n)&&n.name.getText(boardAst)==='updateData')updateData=n.getText(boardAst);else ts.forEachChild(n,findUpdate);}findUpdate(boardAst);assert(updateData);
const fingerprintSource=await productionSource('src/core/agentRuntime/fingerprint.ts');
const output=await build({logLevel:'error',loader:{'.md':'text'},bundle:true,write:false,format:'iife',globalName:'momoBench',platform:'browser',target:'es2022',stdin:{resolveDir:root,loader:'ts',contents:`
import {agentFingerprint as preflightFingerprint} from './src/core/agentRuntime/fingerprint.ts';
import {buildAgentGoalDeliveryEvidence,agentGoalDeliveryLedgerFingerprint} from './src/core/agentRuntime/goalDeliveryEvidence.ts';
export {preflightFingerprint,buildAgentGoalDeliveryEvidence};
export function deliveryHost(deps){const {current,useAgentRuns,useBoard,useAgent,useAssets,readReusedAssetReceipt,isAgentTaskDisposed,agentTaskSignature,agentTaskOutputFingerprint,agentRunModelsSignature,reuseAssetVersion,localAssetPath,fetchBytes,reuseHashBytes,evidenceGuards}=deps;${delivery}return deliveryEvidence;}
export function subscribeHost(useBoard,getAgentRun,agentTaskSignature,controller,id){${subscription}return {owned,unsubscribe};}
export function saveHost(initial,externalizeBoards,saveJSON){let state=initial,protectMode=false,saveSeq=0,boardSaveChain=Promise.resolve(),saveTimer=null,lastRollingBackup=0;const BACKUP_ROLLING='rolling.json',useBoard={getState:()=>state,setState:p=>{state={...state,...p};}};const get=()=>state,set=useBoard.setState;${save.replace(/^export /gm,'')}${persist}return{${updateData},flush:flushBoards,persist,settle:()=>boardSaveChain,set:p=>useBoard.setState(p),get:()=>state};}
`},define:{'import.meta.env':'{"DEV":false}'},plugins:[{name:'同场景原生产指纹',setup(b){b.onLoad({filter:/[/\\]agentRuntime[/\\]fingerprint\.ts$/},()=>({contents:fingerprintSource,loader:'ts'}));}}]});
const runtimeModules=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium}=require(join(runtimeModules,'playwright'));
const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8"><title>生成期间性能验收</title>');});
await new Promise((yes,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',yes);});
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--js-flags=--expose-gc']});const page=await browser.newPage();const origin=`http://127.0.0.1:${port}`;let externalRequests=0;await page.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();externalRequests++;return route.abort();});await page.goto(origin, { timeout: 120000 });await page.addScriptTag({content:output.outputFiles[0].text});
 const result=await page.evaluate(async()=>{
  const yieldTask=()=>new Promise(r=>setTimeout(r,0)),longtasks=[],times={fingerprint:[],evidence:[],guard:[],subscription:[],save:[],receive:[]};
  const observer=new PerformanceObserver(list=>longtasks.push(...list.getEntries().map(e=>({start:e.startTime,duration:e.duration}))));observer.observe({type:'longtask',buffered:true});
  const measure=async(name,fn)=>{const t=performance.now(),value=await fn();times[name].push(performance.now()-t);return value;};
  const media=Array.from({length:9},(_,i)=>'data:image/png;base64,'+String(i).padStart(8,'0')+'A'.repeat(1600000)),generatedMedia=Array.from({length:9},(_,i)=>'data:image/png;base64,'+String(i).padStart(8,'0')+'B'.repeat(1600000));
  let state={activeId:'board',nodes:media.map((src,i)=>({id:'node'+i,type:i?'imageGen':'image',position:{x:i*300,y:0},data:i?{prompt:'画狗狗表情',status:'running',results:[src],history:[{outputs:[src]}]}:{src}})),edges:Array.from({length:8},(_,i)=>({id:'edge'+i,source:'node0',target:'node'+(i+1)}))};
  const run={id:'run',boardId:'board',conversationId:'chat',revision:1,goal:'生成8张狗狗表情',tasks:Array.from({length:8},(_,i)=>({id:'task'+i,nodeId:'node'+(i+1),kind:'imageGen',status:'pending',dependsOn:[],inputs:['node0'],attempts:[],quality:[],data:{prompt:'画狗狗表情'},outputAssetIds:['asset'+i]})),goalSupervisor:{enabled:true,manifestFrozen:true,deliverables:[{id:'images',title:'8张狗狗表情',sourceText:'8张狗狗表情',kind:'image',required:true}],toolReceipts:[]}};
  const assets={items:run.tasks.map((t,i)=>({id:'asset'+i,path:'G:/isolated/'+i+'.png',boardId:'board',kind:'image'})),trash:[]},listeners=new Set();
  const useBoard={getState:()=>state,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);}};
  const mutate=patch=>{const before=state;state={...state,...patch};for(const f of listeners)f(state,before);};
  const signature=()=>momoBench.preflightFingerprint({input:state.nodes[0].data}),controller=new AbortController(),sub=momoBench.subscribeHost(useBoard,()=>run,signature,controller,'run');
  sub.owned.set('task0',signature());let guardCalls=0;const guards=new WeakMap();
  const read=momoBench.deliveryHost({current:()=>run,useAgentRuns:{getState:()=>({runs:[run]})},useBoard,useAgent:{getState:()=>({conversationId:'chat'})},useAssets:{getState:()=>assets},readReusedAssetReceipt:()=>{},isAgentTaskDisposed:()=>false,agentTaskSignature:signature,agentTaskOutputFingerprint:()=>'',agentRunModelsSignature:()=>'',reuseAssetVersion:async()=>{await yieldTask();return 'version';},localAssetPath:()=>true,fetchBytes:async(path,opts)=>{for(let i=0;i<5;i++){opts.assertCurrent();guardCalls++;}await yieldTask();return{bytes:new Uint8Array([1,2,3])};},reuseHashBytes:async()=> 'hash',evidenceGuards:guards});
  // 热身/重复输入与输出，保留每次实际分段结果。
  await yieldTask();for(let i=0;i<6;i++){await measure('fingerprint',()=>momoBench.preflightFingerprint({results:[media[1]]}));await yieldTask();}
  const waitingStart=performance.now(),packetFingerprints=[];
  for(let round=0;round<2;round++){
   const packet=await measure('evidence',()=>read(run));packetFingerprints.push(packet.contextFingerprint);await measure('guard',()=>guards.get(packet)());await yieldTask();
   for(let i=0;i<8;i++){await measure('subscription',()=>{for(let j=0;j<6;j++)mutate({nodes:state.nodes.map(n=>n.id==='node1'?{...n,selected:!!(j%2),position:{x:j,y:0}}:n)});});await yieldTask();}
  }
  // 实际同步捕获/异步序列保存函数，文件边界使用内存 JSON；不写 AppData。
  const active={meta:{id:'board',name:'测试',updatedAt:1},nodes:state.nodes,edges:state.edges},shape={...state,loaded:true,order:['board'],boards:{board:active},archived:{}};
  let saves=0,saved='';const save=momoBench.saveHost(shape,async value=>value,async(name,key,value)=>{saves++;saved=JSON.stringify(value);await yieldTask();});
  for(let i=1;i<9;i++){
   await measure('receive',async()=>{const id='node'+i;save.updateData(id,{progress:95},{result:true});save.updateData(id,{results:[generatedMedia[i]],history:[{outputs:[generatedMedia[i]]}]},{result:true});save.updateData(id,{status:'done',progress:100},{result:true});await save.settle();});await yieldTask();
  }
  await measure('save',()=>save.flush());await yieldTask();await yieldTask();sub.unsubscribe();observer.disconnect();
  const savedNodes=JSON.parse(saved).boards.board.nodes;for(let i=1;i<9;i++){if(savedNodes[i].data.results[0]!==generatedMedia[i]||savedNodes[i].data.history[0].outputs[0]!==generatedMedia[i]||savedNodes[i].data.status!=='done')throw Error('生成结果、历史或完成状态没有完整保存');}
  return {times,longtasks,guardCalls,saves,packetFingerprints,savedChars:saved.length,waitingStart,scenario:{nodes:9,imageChars:media[0].length,parallelImages:8,evidenceRounds:2},engine:navigator.userAgent,aborted:controller.signal.aborted};
 });
 const report={phase,externalRequests,...result,maximumMs:Object.fromEntries(Object.entries(result.times).map(([k,v])=>[k,Math.max(...v)])),waitingLongtaskMaxMs:Math.max(0,...result.longtasks.filter(t=>t.start>=result.waitingStart).map(t=>t.duration)),targets:{waitingLongtaskMs:200,receiveMs:300}};
 await writeFile(join(out,`main-thread-${phase}.json`),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({phase,maximumMs:report.maximumMs,longtaskMax:Math.max(0,...result.longtasks.map(x=>x.duration)),guardCalls:result.guardCalls,saves:result.saves}));
 assert.equal(externalRequests,0,'不得请求模型或外部网络');assert.equal(result.aborted,false,'仅拖动与选中不得停止生成');assert.equal(result.guardCalls,80,'两轮全部文件读取守卫均须执行');
 if(phase==='after'){assert(report.waitingLongtaskMaxMs<=200,'等待期间出现超过200ms的长任务');assert(report.maximumMs.receive<=300,'单图处理超过300ms');const baseline=await readFile(join(out,'main-thread-before.json'),'utf8').then(JSON.parse).catch(()=>undefined);if(baseline?.packetFingerprints)assert.deepEqual(result.packetFingerprints,baseline.packetFingerprints,'取证上下文指纹必须逐字相同');}
}finally{await browser?.close();await new Promise(r=>server.close(r));}
