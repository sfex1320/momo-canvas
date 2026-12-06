// 真实调度器的内容闸门/预算/候选版本测试；模型与宿主I/O由端口隔离。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/scheduler';export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/content';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);
const {scheduleAgentRun,recoverAgentRuns,agentCallCount}=m.exports;
function harness(options={}){
 let gen=0,reviews=0,downstream=0;
 let run={schemaVersion:1,id:'run',boardId:'board',goal:'environment',mode:'autonomous',status:'ready',revision:1,createdAt:1,updatedAt:1,summary:'s',assumptions:[],questions:[],events:[],applied:true,planningCalls:0,limits:{maxCalls:12,maxCost:0,maxRetries:1,maxParallel:2,perModelParallel:2,timeoutMs:10000,allowUnknownCost:false},authorization:{revision:1},tasks:[{id:'scene',goal:'场景定义',kind:'llmText',data:{op:'custom'},nodeId:'run_scene',dependsOn:[],inputs:[],agent:'script',skills:[],status:'pending',attempts:[],outputAssetIds:[],quality:[],textContract:{kind:'scene',instruction:'只写场景'}},{id:'shots',goal:'分镜',kind:'llmText',data:{op:'custom'},nodeId:'run_shots',dependsOn:['scene'],inputs:[],agent:'storyboard',skills:[],status:'pending',attempts:[],outputAssetIds:[],quality:[]}]};
 const ports={get:()=>run,change:async f=>{run=f(run)},inspect:async t=>({signature:'sig-'+t.id,resource:t.id,estimatedCost:0,subscription:false,model:'local-qwen'}),execute:async(t,submit)=>{await submit({system:'本项'+t.id,user:'来源'+t.id});if(t.id==='scene')gen++;else downstream++;return {status:'done',outputs:[t.id==='scene'&&gen===1?'场景中响起风声':'当前任务正文'],assetIds:[],quality:[{rule:'fresh-output',passed:true,evidence:'new'}],outputFingerprint:'out-'+t.id+'-'+gen}},review:async(t,r,reserve,signal)=>{
  if(!t.textContract)return r;
  await reserve();reviews++;
  if(options.abortReview&&reviews===1){options.controller.abort(Error('审核中断'));throw Error('审核中断')}
  const fail=options.alwaysBad||reviews===1&&!options.firstPass;
  return {...r,quality:[...(r.quality??[]),{rule:'semantic-sound-policy',passed:!fail,evidence:fail?'正文“风声”；原约束仅脚步/列车低鸣':'本次实际审核通过'}],contentRejected:fail};
 }};
 return {ports,get:()=>run,set:r=>{run=r},stats:()=>({gen,reviews,downstream})};
}
let h=harness();await scheduleAgentRun(h.ports,new AbortController().signal);
assert.equal(h.stats().gen,2,'内容违规必须按原maxRetries定点自动修正，不能直接成功');
assert.equal(h.stats().downstream,1,'下游只能在修正通过后执行');
assert.equal(h.get().status,'succeeded');assert.equal(h.get().tasks[0].attempts[0].textOutput,'场景中响起风声','失败候选不可被修正稿覆盖');
assert.equal(h.get().tasks[0].attempts[1].textOutput,'当前任务正文');
assert.equal(agentCallCount(h.get()),5,'两次生成+两次审核+一次下游全部入预算');
assert.ok(h.get().tasks[0].attempts.every(a=>a.contentReviews[0].status==='done'));
h=harness({alwaysBad:true});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.stats().gen,2);assert.equal(h.stats().downstream,0);assert.equal(h.get().tasks[0].status,'needs_review');
h=harness();h.set({...h.get(),limits:{...h.get().limits,maxCalls:1}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.deepEqual(h.stats(),{gen:0,reviews:0,downstream:0},'整步需要生成和审核两次；不足时不发半步，不能偷偷调用');assert.equal(h.get().tasks[0].status,'pending');assert.equal(h.get().callLimitState.reason,'budget-exhausted');assert.equal(h.get().tasks[0].attempts.length,0);
const controller=new AbortController();h=harness({abortReview:true,firstPass:true,controller});await scheduleAgentRun(h.ports,controller.signal);
let restored=recoverAgentRuns([h.get()])[0];assert.equal(restored.tasks[0].attempts[0].status,'done','已知生成保留done，不冒充远端未知');assert.equal(restored.tasks[0].attempts[0].contentReviews[0].status,'unknown');assert.equal(restored.tasks[0].contentReviewPending,true);
restored={...restored,status:'ready',authorization:{revision:restored.revision},tasks:restored.tasks.map(t=>t.contentReviewPending?{...t,status:'pending'}:t.status==='blocked'?{...t,status:'pending'}:t)};h.set(restored);await scheduleAgentRun(h.ports,new AbortController().signal);
assert.equal(h.stats().gen,1,'恢复审核不得重投已完成正文');assert.equal(h.stats().reviews,2);assert.equal(h.stats().downstream,1);assert.equal(h.get().status,'succeeded');
h=harness({firstPass:true});h.ports.scope=['scene'];h.ports.review=async(t,r,reserve)=>{await reserve();throw Object.assign(Error('本轮审核没有有效正文'),{contentReviewResponse:''})};await scheduleAgentRun(h.ports,new AbortController().signal);
assert.equal(h.get().tasks[0].attempts[0].contentReviews[0].responseText,'','空响应也须如实记录，不能与未收到原回包混淆');assert.equal(h.get().tasks[0].contentReviewPending,true);assert.equal(h.get().tasks[0].attempts.length,1);
// 原回包到达后取消，只留原attempt审计证据，不采用正文或补发生成。
h=harness({firstPass:true});const rawCancel=new AbortController();let rawCalls=0;
h.ports.scope=['scene'];
h.ports.execute=async(t,submit)=>{await submit();rawCalls++;rawCancel.abort(Error('回包后取消'));return {status:'done',outputs:['未采用正文'],assetIds:[],modelResponseText:'RAW_'+t.id}};
await scheduleAgentRun(h.ports,rawCancel.signal);
assert.equal(rawCalls,1);assert.equal(h.get().tasks[0].attempts.length,1);assert.equal(h.get().tasks[0].attempts[0].modelResponseText,'RAW_scene');assert.equal(h.get().tasks[0].attempts[0].status,'unknown');assert.equal(h.get().tasks[0].status,'needs_review');assert.equal(h.get().tasks[1].status,'pending');
// 两个原生任务实际重叠返回，各自raw只能归入自己的task/attempt。
h=harness({firstPass:true});const parallelCancel=new AbortController();let parallelCalls=0,releaseRaw;
const bothRaw=new Promise((resolve,reject)=>{const deadline=setTimeout(()=>reject(Error('并发任务未同时提交')),1000);releaseRaw=()=>{clearTimeout(deadline);resolve()}});h.set({...h.get(),tasks:h.get().tasks.map(t=>({...t,dependsOn:[]}))});
h.ports.execute=async(t,submit)=>{await submit();if(++parallelCalls===2)releaseRaw();await bothRaw;parallelCancel.abort(Error('并发回包后取消'));return {status:'done',outputs:['未采用正文'],assetIds:[],modelResponseText:'RAW_'+t.id}};
await scheduleAgentRun(h.ports,parallelCancel.signal);
assert.equal(parallelCalls,2);assert.equal(new Set(h.get().tasks.flatMap(t=>t.attempts.map(a=>a.id))).size,2);
for(const t of h.get().tasks){assert.equal(t.attempts.length,1);assert.equal(t.attempts[0].signature,'sig-'+t.id);assert.equal(t.attempts[0].modelResponseText,'RAW_'+t.id);assert.equal(t.attempts[0].status,'unknown');assert.equal(t.status,'needs_review')}
console.log('通过：内容闸门、有限定点返工、下游阻断、原文候选版本、审核预算和中断后仅恢复审核。');
