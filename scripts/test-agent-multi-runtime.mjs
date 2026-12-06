// 多阶段逐笔费用与未知防重；只有离线数据，不调用模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/p19-multi/runtime');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/p19/multi/runtime');
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(evidence, { recursive: true });
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
globalThis.fetch = async () => { throw Error('禁止真实网络'); };
const built = await build({ stdin: { contents: "export * from './src/core/agentRuntime/imageRequestLedger';export {scheduleAgentRun} from './src/core/agentRuntime/scheduler';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
const mod = { exports: {} }; new Function('module', 'exports', 'require', built.outputFiles[0].text)(mod, mod.exports, require); const api = mod.exports;
const task = (kind = 'storyboard') => ({ id: 't', goal: '生成素材', nodeId: 'n', kind, data: { count: 2 }, status: 'running', attempts: [{ id: 'a', status: 'submitted', signature: 'input', estimatedCost: 2, imageRequestCount: 2 }] });
const run = (kind, unknown = false) => ({ id: 'r', boardId: 'b', goal: '确认素材后继续生成图片', revision: 1, status: 'running', limits: { maxCalls: 4, maxCost: 3, allowUnknownCost: unknown }, authorization: { revision: 1 }, tasks: [task(kind)] });
const request = (protocol = 'openai', cost = 1) => ({ protocol, estimatedCost: cost, requestedImages: 1, requestSha256: '1'.repeat(64) });
const cases = [];
async function test(name, fn) { try { await fn(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (e) { cases.push({ name, passed: false, error: String(e.stack) }); console.error('FAIL ' + name + ': ' + e.message); } }
await test('多阶段逐笔收录，上一笔必须完成；父费用不重复叠加', () => {
  let r = run('storyboard');
  assert.doesNotThrow(() => { r = api.appendAgentImageRequest(r, 't', 'a', request(), 'q1'); });
  assert.throws(() => api.appendAgentImageRequest(r, 't', 'a', request(), 'q2'), /前一请求/);
  r = api.recordAgentImageResponse(r, 't', 'a', 'q1', 1); r = api.registerAgentImageRequestAssets(r, 't', 'a', 'q1', ['img1']);
  r = api.appendAgentImageRequest(r, 't', 'a', request(), 'q2');
  assert.equal(api.agentCallsWithImageRequests(r), 2); assert.equal(api.agentCostWithImageRequests(r), 2);
  r = api.recordAgentImageResponse(r, 't', 'a', 'q2', 1); r = api.registerAgentImageRequestAssets(r, 't', 'a', 'q2', ['img2']);
  assert.throws(() => api.appendAgentImageRequest(r, 't', 'a', request(), 'q3'), /数量|计划/);
});
await test('每类多阶段均持有原图片记录；Codex会员请求同样有提交意图', () => {
  for (const kind of ['parts', 'storyboard', 'ecomImage', 'charCard', 'creativePreset']) {
    const r = api.appendAgentImageRequest(run(kind), 't', 'a', request('codex'), 'q-' + kind);
    assert.equal(r.tasks[0].attempts[0].imageRequests[0].protocol, 'codex'); api.validateAgentImageRequests([r]);
  }
});
await test('未知费用未授权拒绝，已授权保留null；已提交未知不得再投', () => {
  assert.throws(() => api.appendAgentImageRequest(run('charCard'), 't', 'a', request('openai', null), 'q'), /费用未知/);
  let r = api.appendAgentImageRequest(run('charCard', true), 't', 'a', request('openai', null), 'q');
  assert.equal(r.tasks[0].attempts[0].imageRequests[0].estimatedCost, null);
  r = api.failAgentImageRequest(r, 't', 'a', 'q', 'interrupted');
  assert.throws(() => api.appendAgentImageRequest(r, 't', 'a', request(), 'next'), /前一请求/);
  assert.equal(api.pendingAgentImageRequests(r.tasks[0].attempts[0]), true);
});
await test('次数/费用预算与模型协议不能在中途扩大', () => {
  const r = run('ecomImage'); r.limits.maxCost = 1;
  assert.throws(() => api.appendAgentImageRequest(r, 't', 'a', request(), 'q'), /预算/);
  let s = api.appendAgentImageRequest(run('ecomImage'), 't', 'a', request(), 'q');
  s = api.recordAgentImageResponse(s, 't', 'a', 'q', 1); s = api.registerAgentImageRequestAssets(s, 't', 'a', 'q', ['x']);
  assert.throws(() => api.appendAgentImageRequest(s, 't', 'a', request('gemini'), 'q2'), /协议|计划/);
  s.limits.maxCalls = 1; assert.throws(() => api.appendAgentImageRequest(s, 't', 'a', request(), 'q2'), /请求次数上限/);
});
await test('等待框选或素材确认时保留下游待办，回答后仍可继续原链路', async () => {
  for(const kind of ['parts','charCard']){
  let current = { ...run(kind), applied:true, questions:[], events:[], status:'ready', limits:{maxCalls:6,maxCost:3,allowUnknownCost:false,maxParallel:1,perModelParallel:1,maxRetries:0,timeoutMs:5000}, goalSupervisor:{phase:'executing'}, tasks:[{...task(kind),status:'pending',attempts:[],dependsOn:[]},{id:'after',goal:'后续图片',nodeId:'after-node',kind:'imageGen',data:{count:1},dependsOn:['t'],inputs:[],status:'pending',attempts:[]}] };
  let executions=0;const order=[];
  await api.scheduleAgentRun({get:()=>current,change:async fn=>{current=fn(current);},prepare:async()=>{current={...current,status:'paused',goalSupervisor:{phase:'waiting_user',question:{id:'confirm',text:'请确认素材',options:['已确认素材']}}};return false;},inspect:async()=>{throw Error('确认前不检查付费模型');},execute:async()=>{executions++;throw Error('确认前不生成');}},new AbortController().signal);
  assert.equal(current.goalSupervisor.phase,'waiting_user');assert.equal(current.tasks[0].status,'pending');assert.equal(current.tasks[1].status,'pending','等待确认不是前置失败，不封住后续任务');assert.equal(executions,0);
  assert.ok(current.tasks.every(t=>t.attempts.length===0),'等待确认时没有任何提交意图');
  current={...current,status:'ready',goalSupervisor:{...current.goalSupervisor,phase:'executing'}};
  await api.scheduleAgentRun({get:()=>current,change:async fn=>{current=fn(current);},prepare:async()=>true,inspect:async t=>({signature:t.id,resource:'image',estimatedCost:0,subscription:true,imageRequestCount:1}),execute:async(t,submit)=>{
    executions++;order.push(t.id);if(t.id==='after')assert.equal(current.tasks[0].status,'succeeded','前置素材实际完成后才运行下游');const hooks=await submit(),id=await hooks.beforeRequest(request('openai',0));await hooks.received(id,1);await hooks.assets(id,['asset-'+t.id]);return{status:'done',outputs:['image-'+t.id],assetIds:['asset-'+t.id]};
  }},new AbortController().signal);
  assert.equal(executions,2);assert.deepEqual(order,['t','after']);assert.equal(current.status,'succeeded',JSON.stringify({kind,tasks:current.tasks.map(t=>({id:t.id,status:t.status,error:t.error}))}));assert.ok(current.tasks.every(t=>t.status==='succeeded'));assert.ok(current.tasks.every(t=>t.attempts.length===1),'等待确认期间不创建提交，回答后只各执行一次');
  for(const t of current.tasks){assert.equal(t.attempts[0].imageRequests.length,1);assert.equal(t.attempts[0].imageRequests[0].status,'done');assert.deepEqual(t.outputAssetIds,['asset-'+t.id]);}
  }
});
await test('多阶段执行器即使误报完成，未收齐的已提交图片仍保持待核对', async()=>{
  for(const kind of ['parts','storyboard','ecomImage','charCard','creativePreset']){
    let current={...run(kind),applied:true,questions:[],events:[],status:'ready',limits:{maxCalls:3,maxCost:3,allowUnknownCost:false,maxParallel:1,perModelParallel:1,maxRetries:0,timeoutMs:5000},tasks:[{...task(kind),status:'pending',attempts:[],dependsOn:[]}]};
    await api.scheduleAgentRun({get:()=>current,change:async fn=>{current=fn(current);},inspect:async()=>({signature:'input',resource:'image',estimatedCost:0,subscription:true,imageRequestCount:1}),execute:async(_t,submit)=>{const hooks=await submit();await hooks.beforeRequest(request('openai',0));return{status:'done',outputs:['unverified']};}},new AbortController().signal);
    assert.equal(current.tasks[0].status,'needs_review',kind+' 不能采用未收齐的图片');assert.equal(current.tasks[0].attempts[0].status,'unknown');
  }
});
const summary = { passed: cases.filter(c => c.passed).length, failed: cases.filter(c => !c.passed).length, cases, realRequests: 0 };
await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary)); if (summary.failed) process.exitCode = 1;
