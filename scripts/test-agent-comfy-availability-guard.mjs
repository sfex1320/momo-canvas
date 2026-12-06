const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

const root=process.cwd(),require=createRequire(resolve(root,'package.json')),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch=()=>{throw Error('禁止真实网络');};
let checks=0;
async function test(name,fn){await fn();checks++;console.log(`PASS ${name}`);}
const mocks=withAgentSignatureMock({
 './store':'export const getAgentRun=()=>{throw Error("未指定run")};export const changeAgentRun=async()=>{};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=()=>"input";export const agentTaskOutputFingerprint=()=>"output";',
 './models':'export const agentFingerprint=JSON.stringify;export const agentModelsSignature=()=>"models";export const exactAgentModel=()=>({});',
 // PSD写盘与文件复查不属于本专项；误入新分支必须失败。
 './psdExportHost': `export const inspectAgentPsdExport=()=>{throw Error("本专项未开放PSD导出、保存或文件复查")};export const executeAgentPsdExport=inspectAgentPsdExport;export const reviewAgentPsdExport=inspectAgentPsdExport;export const exportCanvasPsd=inspectAgentPsdExport;`,
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/boardStore':'export const useBoard={getState:()=>({activeId:"board",nodes:[]})};',
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:"conversation"})};',
 '../stores/settingsStore':'export const useSettings={getState:()=>({settings:{comfy:{host:"http://127.0.0.1:8909"}}})};export const resolveModelCard=()=>{throw Error("禁止真实选模")};',
 '../services/assetFiles':'export const fetchBytes=async()=>{throw Error("禁止真实文件读取")};export const assetToDataUrl=async()=>{throw Error("禁止真实图片读取")};export const localAssetPath=p=>p;export const assetUrl=p=>p;',
 '../services/llm':'export const chatStream=async()=>{throw Error("禁止真实模型")};',
 '../modelMeta':'export const chatCaps=()=>({vision:true});',
 '../pricing':'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',
 '../imageInfo':'export const imageDims=async()=>({w:1,h:1});',
 '../services/comfy':'export const queryComfyJob=async()=>{throw Error("禁止真实网络")};export const pingComfy=async()=>{throw Error("未注入探活")};',
 './multiStepParts':"export const inspectAgentPartsFile=()=>{throw Error('本旧测试未开放多阶段拆件文件检查');};export const inspectAgentParts=inspectAgentPartsFile;export const agentPartsSelectionSignature=inspectAgentPartsFile;export const prepareAgentParts=inspectAgentPartsFile;export const runAgentParts=inspectAgentPartsFile;export const agentPartsFileSha256=inspectAgentPartsFile;",
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 音频/人工编辑文件检查不属于本图片Host用例；若意外调用必须失败。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
});
const hostDir=resolve(root,'src/core/agentRuntime'),boundaries=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
async function bundle(contents,isolated=false){
 const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents,resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:isolated?[{name:'隔离生命周期外部边界',setup(b){
  b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return boundaries.has(path)&&(!path.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path,namespace:'boundary'}:undefined;});
  b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:boundaries.get(a.path),loader:'js',resolveDir:hostDir}));
 }}]:[]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);return m.exports;
}
const hostApi=await bundle("export * from './src/core/agentRuntime/goalLifecycleHost.ts';export {createAgentGoalState} from './src/core/agentRuntime/goalPlan.ts';",true);
function fixture(comfy=true,reachable=false){
 const goal='交付一张红色产品图',supervisor=hostApi.createAgentGoalState(goal,'p::vision','models',1);
 supervisor.manifestFrozen=true;supervisor.phase='ready';supervisor.deliverables=[{id:'image',title:'红色产品图',source:'original-goal',sourceText:goal,kind:'image',minCount:1,required:true}];
 const task={id:'image',nodeId:'node',goal,kind:'imageGen',status:'succeeded',dependsOn:[],inputs:[],quality:[],outputFingerprint:'output',outputAssetIds:['asset'],attempts:[{id:'attempt',signature:'input',status:'done',outputFingerprint:'output',assetIds:['asset']}]};
 let run={schemaVersion:1,id:'run',boardId:'board',goal,revision:1,status:'paused',mode:'autonomous',applied:true,createdAt:1,updatedAt:1,summary:goal,assumptions:[],questions:[],events:[],planningCalls:1,limits:{maxCalls:12,maxCost:10,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false},tasks:[task,{...structuredClone(task),id:'downstream',nodeId:'downstream-node',kind:comfy?'comfy':'llmText',dependsOn:['image'],status:'pending',attempts:[],outputAssetIds:[],outputFingerprint:undefined}],goalSupervisor:supervisor,goalLifecycle:hostApi.createAgentGoalLifecycleState(true)};
 const asset={id:'asset',kind:'image',name:'原产物',path:'G:/fixture.png',boardId:'board',agentRun:{runId:'run',taskId:'image',attemptId:'attempt'}},calls={rework:0,ping:0};
 const ports={get:()=>run,change:async(_id,update)=>{const before=run,next=update(structuredClone(run));hostApi.validateAgentGoalLifecycle(next);hostApi.validateAgentGoalRun?.(next);hostApi.assertAgentGoalLifecycleTransition(before,next);run=next;},list:()=>[run],load:async()=>{},assets:()=>[asset],source:()=> 'source',readBytes:async()=>new Uint8Array([0,0,0]),dataUrl:async()=> 'data:image/png;base64,AAAA',dimensions:async()=>({w:1,h:1}),model:()=>({card:{id:'p',model:'vision',protocol:'ollama'},vision:true,estimate:0}),callChat:async(_card,msgs)=>{const request=JSON.parse(msgs[0].text);return{text:JSON.stringify({status:'FAIL',findings:request.criteria.map(c=>({criterion:c.id,status:'FAIL',evidence:'主体是蓝色',suggestion:'仅将本任务产品改为红色',artifactIds:['asset']}))})};},rework:async(_id,taskId)=>{calls.rework++;assert.equal(taskId,'image');},comfyReachable:async(r,signal)=>{calls.ping++;assert.equal(r.id,'run');signal.throwIfAborted();return reachable;},continueGoal:async()=>{throw Error('禁止执行批次');},queryOriginal:async()=> 'unverified',recoverOriginal:async()=>{throw Error('禁止恢复');},layoutVerified:()=>false};
 return{get run(){return run;},ports,calls,asset};
}
const signal=new AbortController().signal;
await test('离线闭包含ComfyUI时阻断且保留返工额度、产物与FAIL回执',async()=>{
 const f=fixture(),before=structuredClone(f.run),result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.blocked,true);assert.equal(result.reworked,false);assert.match(result.reason,/未启动返工.*未计入返工次数.*未写提交意图/);
 assert.equal(f.run.goalLifecycle.reworkCount,before.goalLifecycle.reworkCount);assert.deepEqual(f.run.goalLifecycle.reworkedTaskIds,before.goalLifecycle.reworkedTaskIds);assert.equal(f.calls.rework,0);assert.equal(f.calls.ping,1);
 assert.deepEqual(f.run.tasks,before.tasks);assert.equal(f.run.goalLifecycle.reviews[0].status,'done');assert.equal(f.run.goalLifecycle.reviews[0].report.verdict,'FAIL');
});
await test('在线闭包含ComfyUI时仍建立一次原任务返工',async()=>{
 const f=fixture(true,true),result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.reworked,true);assert.equal(result.blocked,false);assert.equal(f.calls.rework,1);assert.equal(f.calls.ping,1);assert.equal(f.run.goalLifecycle.reworkCount,1);assert.deepEqual(f.run.goalLifecycle.reworkedTaskIds,['image']);
});
await test('返工下游只有文字时不探活',async()=>{
 const f=fixture(false),result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.reworked,true);assert.equal(f.calls.rework,1);assert.equal(f.calls.ping,0);assert.equal(f.run.goalLifecycle.reworkCount,1);
});
await test('旧注入宿主缺少可选探活端口时兼容原行为',async()=>{
 const f=fixture();delete f.ports.comfyReachable;const result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.reworked,true);assert.equal(f.calls.rework,1);
});
await test('明确图片下游尚未完成时保留多图核查，零审核与返工',async()=>{
 const f=fixture();f.run.tasks[1].kind='imageGen';let chats=0;f.ports.callChat=async()=>{chats++;throw Error('图片未齐不得审核');};
 const result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.blocked,false);assert.equal(result.reworked,false);assert.equal(chats,0);assert.equal(f.calls.ping,0);assert.equal(f.calls.rework,0);assert.deepEqual(f.run.goalLifecycle.reviews,[]);
});
await test('ComfyUI明确绑定图片交付时等待该图片，不能提前采用单图结论',async()=>{
 const f=fixture();f.run.goalSupervisor.coverage=[{deliverableId:'image',taskIds:['image','downstream'],evidence:'两项图片交付'}];let chats=0;f.ports.callChat=async()=>{chats++;throw Error('图片未齐不得审核');};
 const result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.blocked,false);assert.equal(result.reworked,false);assert.equal(chats,0);assert.equal(f.calls.ping,0);assert.deepEqual(f.run.goalLifecycle.reviews,[]);
});
await test('未绑定ComfyUI但所需多图数量尚未达到时仍等待，不做单图代审',async()=>{
 const f=fixture();f.run.goalSupervisor.deliverables[0].minCount=2;let chats=0;f.ports.callChat=async()=>{chats++;throw Error('数量未齐不得审核');};
 const result=await hostApi.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);
 assert.equal(result.blocked,false);assert.equal(result.reworked,false);assert.equal(chats,0);assert.equal(f.calls.ping,0);assert.deepEqual(f.run.goalLifecycle.reviews,[]);
});

const api=await bundle("export * from './src/core/agentRuntime/comfyAvailability.ts';");
await test('探活成功后恰好核对一次当前任务',async()=>{
 let current=0;await api.assertAgentComfyReachable('frozen-host',async h=>{assert.equal(h,'frozen-host');assert.equal(current,0);return{ok:true};},()=>current++);assert.equal(current,1);
});
await test('离线在核对回调之前抛出零消耗提示',async()=>{
 let current=0;await assert.rejects(api.assertAgentComfyReachable('host',async()=>({ok:false,err:'拒绝连接'}),()=>current++),/本地ComfyUI当前不可达（拒绝连接），未写提交意图，未占用调用或子预算/);assert.equal(current,0);
});
await test('离线原因限长且保留完整阻断提示',async()=>{
 await assert.rejects(api.assertAgentComfyReachable('host',async()=>({ok:false,err:'长'.repeat(10000)})),e=>{assert.ok(e.message.length<400);assert.match(e.message,/未写提交意图，未占用调用或子预算$/);return true;});
});
await test('探活返回成功但来源已变化时传播核对错误',async()=>{
 await assert.rejects(api.assertAgentComfyReachable('host',async()=>({ok:true}),()=>{throw Error('来源变化');}),/来源变化/);
});
const task=(id,kind='llmText',dependsOn=[])=>({id,kind,dependsOn});
for(const [name,tasks,disposed,expected] of [
 ['自身是ComfyUI',[task('root','comfy')],undefined,true],
 ['逆序多级下游含ComfyUI',[task('leaf','comfy',['middle']),task('root'),task('middle','llmText',['root'])],undefined,true],
 ['下游只有文字且无关分支ComfyUI不计入',[task('root'),task('leaf','llmText',['root']),task('unrelated','comfy')],undefined,false],
 ['下游ComfyUI已处置',[task('root'),task('leaf','comfy',['root'])],id=>id==='leaf',false],
 ])await test(name,()=>assert.equal(api.agentComfyTasksInClosure({tasks},'root',disposed),expected));

await test('桥接仅在ComfyUI分支内先探活再检查预算和写提交意图',()=>{
 const ts=require('typescript'),source=readFileSync(resolve(root,'src/core/agentRuntime/bridge.ts'),'utf8'),ast=ts.createSourceFile('bridge.ts',source,ts.ScriptTarget.Latest,true);
 const callbacks=[];function visit(n){if(ts.isPropertyAssignment(n)&&n.name.getText(ast)==='beforeSubmit'&&ts.isArrowFunction(n.initializer))callbacks.push(n.initializer);ts.forEachChild(n,visit);}visit(ast);
 assert.equal(callbacks.length,1);const callback=callbacks[0],calls=[];function collect(n){if(ts.isCallExpression(n))calls.push(n);ts.forEachChild(n,collect);}collect(callback.body);
 const ping=calls.find(n=>n.expression.getText(ast)==='assertAgentComfyReachable'),budget=calls.find(n=>n.expression.getText(ast)==='assertAgentLocalComfyBudget'&&n.arguments[1]?.text==='before-intent'),intent=calls.find(n=>n.expression.getText(ast)==='beforeSubmit'&&n.arguments[0]?.getText(ast)==='textRequest');
 assert.ok(ping,'提交意图前必须存在探活');assert.ok(budget);assert.ok(intent);assert.ok(ping.pos<budget.pos&&budget.pos<intent.pos);assert.ok(ts.isAwaitExpression(ping.parent));
 let branch=ping.parent;while(branch&&branch!==callback&&!ts.isIfStatement(branch))branch=branch.parent;assert.ok(branch&&ts.isIfStatement(branch));assert.match(branch.expression.getText(ast),/^task\.kind\s*===\s*['"]comfy['"]$/);assert.deepEqual(ping.arguments.slice(1).map(n=>n.getText(ast)),['pingComfy','assertCurrent']);
});
console.log(`PASS ${checks}/${checks}：ComfyUI提交与质量返工可达性守卫（无网络、无应用启动）。`);
