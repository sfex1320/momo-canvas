// 禁网运输桩，只运行真实前端请求与分类代码；Rust判定另有单元测试。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let pass=0,fail=0,calls=0,network=0;
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>{network++;throw Error('禁止网络');};
globalThis.window={dispatchEvent(){},addEventListener(){},removeEventListener(){}};
globalThis.CustomEvent=class{constructor(type,init){Object.assign(this,{type,...init});}};
const host=globalThis.__creditsPrecheck={settings:{imageRequest:{},codexAllowCredits:false},requests:[],error:null,result:null};
async function bundle(contents,mocks={}){
 const built=await build({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'禁网宿主',setup(b){
  b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'stub'};});
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:process.cwd()}));
 }}]});const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);return mod.exports;
}
const mocks={
 core:`export class Channel{};export async function invoke(name,args){const q=globalThis.__creditsPrecheck;q.requests.push({name,args});if(q.error)throw q.error;return q.result??{images:['data:image/png;base64,c3R1Yg==']};}`,
 persist:'export const loadJSON=async()=>null;export const saveJSON=async()=>{throw Error("禁止持久化");};',
 utils:'let n=0;export const uid=()=>"original-"+(++n);export const isTauri=true;export const toDataUrl=async x=>x;',
 settingsStore:'export const useSettings={getState:()=>({settings:globalThis.__creditsPrecheck.settings})};',
 imageGen:'import {codexGenerate} from "./src/core/codexBridge.ts";export const generateImage=(_card,req)=>codexGenerate(req);',
};
const api=await bundle('export {generateImage} from "./src/core/imageGeneration.ts";export {recoverCodexOriginal} from "./src/core/codexBridge.ts";export {CanvasRunnerPolicy} from "./src/core/canvasTask/runnerPolicy.ts";',mocks);
async function test(name,fn){try{await fn();pass++;console.log('PASS '+name);}catch(e){fail++;console.error('FAIL '+name+': '+e.stack);}}
const classify=error=>{const p=new api.CanvasRunnerPolicy('board',async()=>{});p.submitted=true;p.error=error;return p.result();};
for(const allow of [false,true])for(const credits of [false,true])for(const spend of [false,true]){
 await test(`开关${allow}/积分${credits}/消费上限${spend}传递与分类`,async()=>{
  host.settings.codexAllowCredits=allow;host.requests=[];
  // 桩只模拟Rust决定；矩阵的Rust授权判定由同名纯函数测试独立验收。
  const rejected=!allow||!credits||spend;
  host.error=rejected?'CODEX_IMAGE_NOT_DISPATCHED: Codex 会员额度已用完':null;
  let error;try{await api.generateImage({protocol:'codex'},{prompt:'禁网测试'});}catch(e){error=e;}
  const requests=host.requests.filter(r=>r.name==='codex_bridge_generate');assert.equal(requests.length,1);calls++;
  assert.equal(requests[0].args.request.allowCredits,allow);
  if(rejected){assert(error);assert.equal(error.codexNotDispatched,true);assert.equal(classify(error).status,'failed');assert.match(error.message,/已证实未派发/);assert.doesNotMatch(error.message,/可核对原记录并恢复/);}
  else assert.equal(error,undefined);
 });
}
await test('缺省设置不启用积分',async()=>{delete host.settings.codexAllowCredits;host.error=null;host.requests=[];await api.generateImage({protocol:'codex'},{prompt:'缺省'});assert.equal(host.requests[0].args.request.allowCredits,false);});
await test('未知网络/超时及普通额度文本仍保持unknown',async()=>{for(const message of ['网络超时','Codex 会员额度已用完','provider says CODEX_IMAGE_NOT_DISPATCHED:']){host.error=message;let error;try{await api.generateImage({protocol:'codex'},{prompt:'未知'});}catch(e){error=e;}assert.equal(error.codexNotDispatched,undefined);assert.equal(classify(error).status,'unknown');}host.error=null;});
await test('生成已返回后同前缀异常不能伪装预检拒绝',async()=>{const dispatch=window.dispatchEvent;window.dispatchEvent=()=>{throw Error('CODEX_IMAGE_NOT_DISPATCHED: 后续宿主异常');};try{host.error=null;let error;try{await api.generateImage({protocol:'codex'},{prompt:'结果返回后'});}catch(e){error=e;}assert(error);assert.equal(error.codexNotDispatched,undefined);assert.equal(classify(error).status,'unknown');}finally{window.dispatchEvent=dispatch;}});
const record={schemaVersion:1,id:'original',requestSha256:'a'.repeat(64),revision:1,state:'failed',threadId:null,turnId:null,dispatchSha256:null,outputs:[],scope:null};
await test('无派发原日志接受未派发结果且只调用恢复端口',async()=>{host.requests=[];host.result={record,images:[],status:'not-dispatched',newGenerationCalls:0};const result=await api.recoverCodexOriginal(record);assert.equal(result.status,'not-dispatched');assert.deepEqual(host.requests.map(r=>r.name),['codex_recover_original']);});
await test('有dispatch记录保留原身份查询',async()=>{const dispatched={...record,state:'dispatched',threadId:'thread',dispatchSha256:'b'.repeat(64)};host.requests=[];host.result={record:dispatched,images:[],status:'dispatched',newGenerationCalls:0};assert.equal((await api.recoverCodexOriginal(dispatched)).status,'dispatched');assert.equal(host.requests[0].args.query,true);assert.equal(host.requests[0].args.taskId,record.id);});
await test('伪造未派发不能覆盖派发证据',async()=>{const dispatched={...record,state:'dispatched',threadId:'thread',dispatchSha256:'b'.repeat(64)};host.result={record:dispatched,images:[],status:'not-dispatched',newGenerationCalls:0};await assert.rejects(api.recoverCodexOriginal(dispatched),/派发/);});
const ui=await bundle('export * from "./src/modules/agent/AgentCodexRecoveryControls.tsx";',{
 ...mocks,
 react:'export const useState=initial=>[Array.isArray(initial)?globalThis.__creditsPrecheck.uiRecords:initial,()=>{}];',
 'jsx-runtime':'export const jsx=exported;export const jsxs=exported;function exported(type,props){return{type,props}}',
 runtime:'export const recoverAgentCodexTask=async()=>{throw Error("渲染不得自动恢复");};',
});
await test('无turn且无派发证据可从原Agent按钮核对；有dispatch且无turn仍禁用',()=>{
 const buttons=tree=>{const out=[];function walk(n){if(!n||typeof n!=='object')return;if(Array.isArray(n)){n.forEach(walk);return;}if(n.type==='button')out.push(n);walk(n.props?.children);}walk(tree);return out;};
 for(const [candidate,allowed] of [[record,true],[{...record,state:'prepared'},true],[{...record,state:'dispatched',dispatchSha256:'b'.repeat(64)},false],[{...record,threadId:'thread'},false]]){
  host.uiRecords=[candidate];const rendered=ui.AgentCodexRecoveryControls({run:{applied:true,status:'paused'},task:{kind:'imageGen',attempts:[{status:'unknown'}]},busy:false,act:()=>assert.fail('禁止自动操作')});
  assert.equal(ui.canCheckCodexOriginal(candidate),allowed);assert.equal(buttons(rendered)[1].props.disabled,!allowed);
 }
});
await test('总控继续分支把无turn原唯一日志交恢复入口核对，不猜ID或新建任务',async()=>{
 const source=await fs.readFile('src/core/agentRuntime/conversation.ts','utf8'),ast=ts.createSourceFile('conversation.ts',source,ts.ScriptTarget.Latest,true);let branch;
 function find(n){if(ts.isIfStatement(n)&&n.expression.getText(ast).includes('task.kind === "imageGen"')&&n.expression.getText(ast).includes('latest?.status === "unknown"'))branch=n;ts.forEachChild(n,find);}find(ast);assert(branch,'缺原Codex继续分支');
 const actual=await bundle(`export async function continueOriginal(run,task){const latest=task.attempts.at(-1),current=()=>{},read=()=>run,decisionGuard=undefined,decision=undefined;const recoverAgentCodexTask=async(...args)=>{globalThis.__creditsPrecheck.recovered=args;return{restored:false,state:'not-dispatched'}};${branch.getText(ast)}}`,{codexBridge:'export const codexOriginalTasks=async()=>({records:globalThis.__creditsPrecheck.uiRecords});'});
 const original={...record,scope:{runId:'run',taskId:'task',attemptId:'attempt',boardId:'board',nodeId:'node'}};
 const run={id:'run',boardId:'board'},task={id:'task',nodeId:'node',kind:'imageGen',status:'needs_review',attempts:[{id:'attempt',status:'unknown'}]};
 host.uiRecords=[original];host.recovered=null;await actual.continueOriginal(run,task);assert.equal(host.recovered[2],original);assert.equal(host.recovered[2].turnId,null);
 host.uiRecords=[original,original];host.recovered=null;await assert.rejects(actual.continueOriginal(run,task),/唯一/);assert.equal(host.recovered,null);
});
// 运行完整原恢复函数及真实继续判据；只替换私有宿主和禁网恢复端口。
const runtimeSource=await fs.readFile('src/core/agentRuntime/runtime.ts','utf8'),runtimeAst=ts.createSourceFile('runtime.ts',runtimeSource,ts.ScriptTarget.Latest,true);
const recoveryFn=runtimeAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='recoverAgentCodexTask').getText(runtimeAst);
const supervisorImport=runtimeAst.statements.filter(n=>ts.isImportDeclaration(n)&&n.moduleSpecifier.text==='./goalSupervisor').map(n=>n.getText(runtimeAst).replace('./goalSupervisor','./src/core/agentRuntime/goalSupervisor')).join('\n');
const supervisorSource=await fs.readFile('src/core/agentRuntime/goalSupervisor.ts','utf8'),supervisorAst=ts.createSourceFile('goalSupervisor.ts',supervisorSource,ts.ScriptTarget.Latest,true);
// 只取原常量声明，避免总控无关的Vite Markdown资源进入Node宿主。
const stopConstant=supervisorAst.statements.find(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(supervisorAst)==='AGENT_GOAL_PENDING_RECEIPT_STOP_REASON'))?.getText(supervisorAst);
const runtime=await bundle(`import {agentGoalHasPendingReceipt,agentKnownGoalResumeBlockReason} from './src/core/agentRuntime/goalResume';export {agentKnownGoalResumeBlockReason};${supervisorImport}
 const q=()=>globalThis.__creditsPrecheck.recovery,running=new Set(),locks=new Set(),controllers=new Map();
 const getAgentRun=()=>q().run,assertInputMutationReady=()=>{},agentTaskSignature=()=> 'original-signature';
 const useBoard={getState:()=>q().board},useRunTasks={getState:()=>({tasks:{}})},hasCanvasNodeFlight=()=>false;
 const changeAgentRun=async(_id,fn)=>{q().run=fn(q().run);q().writes++},event=(type,message,taskId)=>({id:'event',type,message,taskId});
 const syncBoundDirector=()=>{throw Error('禁止启动或同步')},agentTaskOutputFingerprint=()=>{throw Error('禁止采用输出')};
 ${recoveryFn}`,{goalSupervisor:stopConstant,codexRecovery:`export const withCodexRecoveryOwner=(_id,fn)=>fn();export const restoreAgentCodexOutputs=async(_run,_task,_record,_signal,guard)=>{guard();globalThis.__creditsPrecheck.recovery.reads++;return{restored:false,state:'not-dispatched',terminal:{recordId:'original'},newGenerationCalls:0}};`});
const unknownStop='存在未知提交结果，已停止且不会重发；请先核对原回执';
function stoppedGoal(){
 const tasks=['brief','script','illustration_prompt'].map(id=>({id,nodeId:id,kind:'llmText',status:'succeeded',outputAssetIds:[],attempts:[{id:id+'-attempt',status:'done',startedAt:1,finishedAt:2,estimatedCost:0,textOutput:'原成功正文'}]}));
 tasks.push({id:'illustration',nodeId:'image-node',kind:'imageGen',status:'needs_review',outputAssetIds:[],attempts:[{id:'image-attempt',status:'unknown',signature:'original-signature',startedAt:3,estimatedCost:0}]});
 const run={id:'agent_7h9QLdRVtTwcxb',boardId:'original-board',conversationId:'original-conversation',mode:'autonomous',status:'paused',applied:true,revision:1,planningCalls:1,elapsedMs:100,questions:[],events:[],limits:{maxCalls:120,maxCost:0,timeoutMs:600000},tasks,goalSupervisor:{enabled:true,phase:'stopped',pauseReason:'unknown',stopReason:unknownStop,autoResume:false,round:2,maxRounds:16,receipts:[]}};
 return host.recovery={run,reads:0,writes:0,board:{activeId:run.boardId,nodes:[{id:'image-node',type:'imageGen',data:{results:[],picked:0}}]}};
}
const resumeReason=run=>runtime.agentKnownGoalResumeBlockReason(run,{boardId:'original-board',conversationId:'original-conversation'});
async function recoverStopped(q){
 const before=structuredClone(q.run),board=structuredClone(q.board),result=await runtime.recoverAgentCodexTask(q.run.id,'illustration',record),task=q.run.tasks.at(-1);
 assert.equal(result.state,'not-dispatched');assert.equal(q.run.status,'paused');assert.equal(task.status,'failed');assert.equal(task.attempts.at(-1).status,'failed');assert.equal(q.run.authorization,undefined);
 assert.deepEqual(q.run.tasks.slice(0,-1),before.tasks.slice(0,-1));assert.deepEqual(q.run.tasks.map(t=>t.attempts.map(a=>a.id)),before.tasks.map(t=>t.attempts.map(a=>a.id)));
 assert.deepEqual(q.run.limits,before.limits);assert.equal(q.run.planningCalls,before.planningCalls);assert.equal(q.run.elapsedMs,before.elapsedMs);assert.deepEqual(q.board,board);assert.equal(q.reads,1);assert.equal(q.writes,1);
 if(before.goalSupervisor){assert.equal(q.run.goalSupervisor.phase,before.goalSupervisor.phase);assert.equal(q.run.goalSupervisor.stopReason,before.goalSupervisor.stopReason);assert.equal(q.run.goalSupervisor.autoResume,false);}
 return q.run;
}
await test('未派发证实后原stopped/unknown持久目标可显式继续，保留停止原因且零重发',async()=>{
 const q=stoppedGoal();assert(resumeReason(q.run));const run=await recoverStopped(q);
 assert.equal(run.goalSupervisor.pauseReason,'error');assert.equal(resumeReason(run),'');assert.equal(run.events.filter(e=>e.type==='reconcile'&&e.message==='未派发已证实，原目标可显式继续').length,1);
});
await test('其它未知或在途回执仍阻断：不解除总控unknown',async()=>{
 for(const pending of ['unknown','submitted','intent','image-request']){
  const q=stoppedGoal(),a=q.run.tasks[0].attempts[0];if(pending==='image-request')a.imageRequests=[{status:'unknown'}];else a.status=pending;
  const run=await recoverStopped(q);assert.equal(run.goalSupervisor.pauseReason,'unknown',pending);assert(resumeReason(run),pending);assert(!run.events.some(e=>e.message==='未派发已证实，原目标可显式继续'));
 }
});
await test('其他停止文案、非stopped、非unknown或非持久目标不改总控分类',async()=>{
 for(const patch of [{stopReason:'其他未知原因，等待人工核对'},{phase:'waiting_user'},{pauseReason:'user'},{enabled:false},null]){
  const q=stoppedGoal();if(patch)Object.assign(q.run.goalSupervisor,patch);else delete q.run.goalSupervisor;
  const goal=structuredClone(q.run.goalSupervisor),run=await recoverStopped(q);assert.deepEqual(run.goalSupervisor,goal);assert(!run.events.some(e=>e.message==='未派发已证实，原目标可显式继续'));if(patch?.stopReason)assert(resumeReason(run));
 }
});
// 必须同时有Rust实际入口，防止只修前端文字而遗漏预检/冷恢复。
await test('Rust预检与恢复入口接入纯判定',async()=>{const bridge=await fs.readFile('src-tauri/src/codex_bridge.rs','utf8'),recovery=await fs.readFile('src-tauri/src/codex_recovery.rs','utf8');assert.match(bridge,/credits_precheck_rejected\(r, request.allow_credits\)/);assert.match(recovery,/fn confirmed_not_dispatched/);assert.match(recovery,/not-dispatched/);});
globalThis.fetch=originalFetch;delete globalThis.__creditsPrecheck;delete globalThis.window;delete globalThis.CustomEvent;
console.log(JSON.stringify({pass,fail,stubGenerationCalls:calls,networkCalls:network}));if(fail||network)process.exitCode=1;
