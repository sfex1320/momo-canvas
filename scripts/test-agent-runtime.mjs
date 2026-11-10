// 真实调度器与校验器；仅隔离外部执行器和磁盘端口，不冒充真实模型生成。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
assert.ok(existsSync('src/core/agentRuntime/scheduler.ts'), '需要实现可执行的通用 DAG 调度器');
const dir = await mkdtemp(join(tmpdir(), 'momo-agent-runtime-'));
let checks = 0;
try {
  const result = await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/scheduler';",resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false});
  const file = join(dir,'runtime.cjs'); await writeFile(file,result.outputFiles[0].contents);
  const { validateAgentPlan, affectedAgentTasks, recoverAgentRuns, scheduleAgentRun } = require(file);
  const raw = {summary:'编剧和设计并行，然后生成',assumptions:['先小样'],questions:[],tasks:[
    {id:'brief',goal:'制作目标',kind:'prompt',data:{text:'未来城市'},dependsOn:[],inputs:[],agent:'planner',skills:[]},
    {id:'script',goal:'剧本',kind:'llmText',data:{op:'custom',custom:'改写成剧本'},dependsOn:['brief'],inputs:[],agent:'script',skills:[]},
    {id:'design',goal:'风格',kind:'llmText',data:{op:'expand'},dependsOn:['brief'],inputs:[],agent:'creative',skills:[]},
    {id:'image',goal:'关键帧',kind:'imageGen',data:{prompt:'',count:1},dependsOn:['script'],inputs:[],agent:'production',skills:[]},
  ]};
  const plan = validateAgentPlan(raw, []); checks++;
  const invalid = structuredClone(raw);invalid.tasks[1].dependsOn=['image'];
  assert.throws(()=>validateAgentPlan(invalid,[]),/循环|成环/);checks++;
  assert.throws(()=>validateAgentPlan({...raw,tasks:[{...raw.tasks[0],data:{text:'x',command:'rm'}}]},[]),/字段|权限/);checks++;
  assert.throws(()=>validateAgentPlan({...raw,tasks:[{...raw.tasks[0],kind:'shell'}]},[]),/类型|工具/);checks++;
  assert.deepEqual(new Set(affectedAgentTasks(plan.tasks,'script')),new Set(['script','image']));checks++;
  function harness(options={}) {
    let run={schemaVersion:1,id:'run',boardId:'board',goal:'test',mode:'autonomous',status:'ready',revision:1,createdAt:1,updatedAt:1,summary:plan.summary,assumptions:plan.assumptions,questions:[],events:[],applied:true,
      limits:{maxCalls:8,maxCost:10,maxRetries:1,maxParallel:2,perModelParallel:2,timeoutMs:1000,allowUnknownCost:false},
      tasks:plan.tasks.map(t=>({...structuredClone(t),nodeId:t.id,status:'pending',attempts:[],outputAssetIds:[],quality:[],priority:50})),authorization:{revision:1,confirmedAt:1}};
    let active=0,maxActive=0,calls=0;const order=[];
    const ports={get:()=>run,change:async update=>{if(options.saveFail)throw Error('磁盘失败');run=update(structuredClone(run));},
      inspect:async task=>({signature:'input-'+task.id,resource:options.sameModel?'one':task.id,estimatedCost:options.unknown?null:1,subscription:false}),
      execute:async(task,beforeSubmit,signal)=>{if(task.kind==='prompt'||task.kind==='note')return {status:'done',outputs:[task.data.text],assetIds:[]};await beforeSubmit();calls++;active++;maxActive=Math.max(maxActive,active);order.push(task.id);
        try {if(options.wait)await new Promise((ok,fail)=>{const timer=setTimeout(ok,40);signal.addEventListener('abort',()=>{clearTimeout(timer);fail(Error('取消'))},{once:true})});
          if(options.unknownResult&&task.id==='script')return {status:'unknown',outputs:[],assetIds:options.partialAssets?['partial-candidate']:[],error:'网络中断，结果不明'};
          if((options.failAlways||options.failOnce&&calls===1)&&task.id==='script')return {status:'failed',outputs:[],assetIds:[],error:'供应商任务失败'};
          return {status:'done',outputs:['真实端口响应'],assetIds:task.kind==='imageGen'?['asset']:[],quality:[{rule:'output',passed:true,evidence:'端口输出存在'}]};
        }finally{active--;}}};
    return {ports,get:()=>run,stats:()=>({calls,maxActive,order}),set:v=>{run=v}};
  }
  let h=harness({wait:true});await scheduleAgentRun(h.ports,new AbortController().signal);
  assert.equal(h.get().status,'succeeded');assert.ok(h.stats().maxActive===2,'独立任务实际重叠执行');assert.ok(h.stats().order.indexOf('script')<h.stats().order.indexOf('image'));checks+=3;
  h=harness({unknownResult:true});h.set({...h.get(),tasks:h.get().tasks.map(t=>t.id==='script'?{...t,outputAssetIds:['previous-valid-asset']}:t)});await scheduleAgentRun(h.ports,new AbortController().signal);
  assert.deepEqual(h.get().tasks.find(t=>t.id==='script').outputAssetIds,['previous-valid-asset'],'未知/失败不能清除上个有效版本资产引用');checks++;
  assert.equal(h.get().tasks.find(t=>t.id==='script').status,'needs_review');assert.equal(h.stats().order.filter(x=>x==='script').length,1);assert.ok(!h.stats().order.includes('image'));checks+=3;
  h=harness({unknownResult:true,partialAssets:true});h.set({...h.get(),tasks:h.get().tasks.map(t=>t.id==='script'?{...t,outputAssetIds:['previous-valid-asset']}:t)});await scheduleAgentRun(h.ports,new AbortController().signal);assert.deepEqual(h.get().tasks.find(t=>t.id==='script').outputAssetIds,['previous-valid-asset'],'不完整新资产留在尝试记录，不能替掉上一完整版本');assert.deepEqual(h.get().tasks.find(t=>t.id==='script').attempts.at(-1).assetIds,['partial-candidate']);checks+=2;
  const recovered=recoverAgentRuns([{...h.get(),status:'running',tasks:h.get().tasks.map(t=>t.id==='design'?{...t,status:'running',attempts:[{id:'a',status:'submitted',startedAt:1,signature:'s',estimatedCost:1}]}:t)}]);
  assert.equal(recovered[0].status,'paused');assert.equal(recovered[0].tasks.find(t=>t.id==='design').status,'needs_review');checks+=2;
  h=harness({unknown:true});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.stats().calls,0);assert.equal(h.get().status,'waiting_approval');checks+=2;
  h=harness();h.set({...h.get(),limits:{...h.get().limits,maxCost:1}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.stats().calls,1);checks++;
  h=harness({sameModel:true,wait:true});h.set({...h.get(),limits:{...h.get().limits,perModelParallel:1}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.stats().maxActive,1);checks++;
  h=harness({wait:true});const abort=new AbortController();const work=scheduleAgentRun(h.ports,abort.signal);setTimeout(()=>abort.abort(),5);await work;assert.equal(h.stats().calls,2);assert.ok(!h.stats().order.includes('image'));assert.notEqual(h.get().status,'succeeded');checks+=3;
  h=harness({saveFail:true});await assert.rejects(scheduleAgentRun(h.ports,new AbortController().signal),/磁盘/);assert.equal(h.stats().calls,0);checks++;
  h=harness();h.set({...h.get(),limits:{...h.get().limits,maxCalls:1}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.stats().calls,1);checks++;
  h=harness({wait:true});h.set({...h.get(),limits:{...h.get().limits,timeoutMs:5}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.ok(!h.stats().order.includes('image'));checks++;
  h=harness({failAlways:true});h.set({...h.get(),limits:{...h.get().limits,timeoutMs:10000}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.stats().order.filter(x=>x==='script').length,2);assert.equal(h.get().tasks.find(t=>t.id==='script').attempts.length,2);checks+=2;
  h=harness();h.ports.scope=['brief'];await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.get().status,'paused');assert.ok(h.get().tasks.filter(t=>t.id!=='brief').every(t=>t.status==='pending'));assert.equal(h.stats().calls,0);checks+=3;
  h=harness({unknown:true});h.set({...h.get(),limits:{...h.get().limits,allowUnknownCost:true}});await scheduleAgentRun(h.ports,new AbortController().signal);assert.equal(h.get().status,'succeeded');assert.equal(h.stats().calls,3);checks+=2;
  h=harness();h.set({...h.get(),activeSince:Date.now()-2000,status:'running'});assert.equal(recoverAgentRuns([h.get()])[0].elapsedMs,1000,'崩溃前的运行时间保守计入上限');checks++;
  h=harness();const cancelledAtStart=new AbortController(),save=h.ports.change;let firstSave=true;h.ports.change=async fn=>{if(firstSave){firstSave=false;h.set({...h.get(),status:'canceled'});cancelledAtStart.abort()}return save(fn)};await scheduleAgentRun(h.ports,cancelledAtStart.signal);assert.equal(h.get().status,'canceled','首次状态保存期间取消不能被running/paused覆盖');assert.equal(h.stats().calls,0);checks+=2;
  h=harness();h.set({...h.get(),tasks:h.get().tasks.map(t=>t.id==='brief'?{...t,status:'succeeded'}:t)});h.ports.scope=['script'];const receiptAbort=new AbortController();
  h.ports.execute=async(task,submit,signal,onProviderJob)=>{await submit();const providerJob={kind:'comfy',host:'http://offline.invalid',id:'own-job',acceptedAt:Date.now()};await onProviderJob(providerJob);assert.equal(h.get().tasks.find(t=>t.id===task.id).attempts[0].providerJob.id,'own-job');receiptAbort.abort();await onProviderJob({...providerJob,cancellation:{at:Date.now(),state:'cancelled',message:'只取消原任务'}});throw Error('取消');};
  await scheduleAgentRun(h.ports,receiptAbort.signal);const receiptTask=h.get().tasks.find(t=>t.id==='script');assert.equal(receiptTask.attempts.length,1);assert.equal(receiptTask.attempts[0].providerJob.cancellation.state,'cancelled');assert.equal(receiptTask.attempts[0].status,'unknown');assert.equal(recoverAgentRuns([h.get()])[0].tasks.find(t=>t.id==='script').attempts[0].providerJob.id,'own-job');checks+=5;
  const linkedSource={...h.get(),conversationId:'original-conversation',sourceMessageId:'original-message'},linkedRecovery=recoverAgentRuns([structuredClone(linkedSource)])[0];
  assert.equal(linkedRecovery.conversationId,linkedSource.conversationId);assert.equal(linkedRecovery.sourceMessageId,linkedSource.sourceMessageId);assert.deepEqual(linkedRecovery.limits,linkedSource.limits);checks+=3;
  console.log(`通过 ${checks} 项：DAG/字段/工具白名单、局部闭包、真实调度并发、未知防重、重启归一化与对话归属保留、费用/次数/时间限制、取消和落盘失败零提交（隔离执行端口）。`);
} finally { await rm(dir,{recursive:true,force:true}); }
