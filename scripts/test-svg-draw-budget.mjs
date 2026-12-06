// 修正必须先占用原任务调用预算；不能把第二次聊天藏在一次提交里。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
assert.ok(existsSync('src/core/agentRuntime/svgDrawBudget.ts'), '缺少矢量绘制修正预算模块');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled = await build({ stdin: { contents: "export * from './src/core/agentRuntime/svgDrawBudget';export {agentCallsWithImageRequests,validateAgentImageRequests} from './src/core/agentRuntime/imageRequestLedger';export {scheduleAgentRun} from './src/core/agentRuntime/scheduler';export {recoverAgentRuns} from './src/core/agentRuntime/plan';", resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.md': 'text' }, logLevel: 'silent' });
const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require);
const { appendSvgDrawRequest: append, agentCallsWithImageRequests: count } = module.exports;
const seed = (limits = {}) => ({ id: 'run', boardId: 'board', revision: 1, status: 'running', authorization: { revision: 1 }, planningCalls: 1, limits: { maxCalls: 3, maxRetries: 1, ...limits }, tasks: [{ id: 'task', kind: 'svgDraw', attempts: [{ id: 'attempt', status: 'submitted', estimatedCost: 0 }] }] });
const original = seed(), first = append(original, 'task', 'attempt', 1);
assert.equal(count(first), 2); assert.equal(first.tasks[0].attempts[0].svgDrawCalls, 1); assert.equal(original.tasks[0].attempts[0].svgDrawCalls, undefined);
const repaired = append(first, 'task', 'attempt', 2); assert.equal(count(repaired), 3); assert.equal(repaired.tasks[0].attempts[0].svgDrawCalls, 2);
for (const sequence of [1, 2, 3]) assert.throws(() => append(repaired, 'task', 'attempt', sequence), /次数|顺序|修正|上限/);
assert.throws(() => append(seed(), 'task', 'attempt', 2), /顺序|首次/);
assert.throws(() => append(append(seed({ maxRetries: 0 }), 'task', 'attempt', 1), 'task', 'attempt', 2), /重试|修正/);
assert.throws(() => append(append(seed({ maxCalls: 2 }), 'task', 'attempt', 1), 'task', 'attempt', 2), /调用|上限/);
const stopped = first; stopped.status = 'paused'; assert.throws(() => append(stopped, 'task', 'attempt', 2), /授权|停止|运行/);
const done = seed(); done.tasks[0].attempts[0].status = 'done'; assert.throws(() => append(done, 'task', 'attempt', 1), /提交|执行|归属/);
const wrong = seed(); wrong.tasks[0].kind = 'imageGen'; assert.throws(() => append(wrong, 'task', 'attempt', 1), /归属|矢量/);
console.log('PASS SVG correction sequence, persisted physical call count, 0 retries, maxCalls and ownership');

// 真实Scheduler只提供一次父提交，内部两笔必须逐次持久化；失败不再开启第三笔。
for (const [maxRetries,maxCalls,expected] of [[1,2,2],[0,2,1],[1,1,1]]) {
  let live={id:'svg-budget-run',boardId:'board',revision:1,goal:'咖啡图标',applied:true,questions:[],status:'ready',authorization:{revision:1},planningCalls:0,elapsedMs:0,events:[],limits:{maxRetries,maxCalls,maxCost:0,allowUnknownCost:false,maxParallel:1,perModelParallel:1,timeoutMs:20000},tasks:[{id:'svg',nodeId:'svg-node',kind:'svgDraw',goal:'图标',data:{brief:'咖啡杯'},status:'pending',dependsOn:[],inputs:[],quality:[],outputAssetIds:[],attempts:[]}]};
  let executions=0,physical=0;
  await module.exports.scheduleAgentRun({get:()=>live,change:async update=>{live=update(live);module.exports.validateAgentImageRequests([live]);},inspect:async()=>({signature:'input',resource:'chat::model',estimatedCost:0,subscription:true,model:'同一对话模型'}),execute:async(_task,submit)=>{
    executions++;const hooks=await submit();assert.equal(typeof hooks.svgDrawBeforeRequest,'function');
    await hooks.svgDrawBeforeRequest(0);physical++;
    try {await hooks.svgDrawBeforeRequest(1);physical++;}catch(error){assert.match(String(error),/重试|修正|上限|调用/);}
    return {status:'failed',outputs:[],error:'两次输出仍无效'};
  }},new AbortController().signal);
  assert.equal(physical,expected);assert.equal(executions,1);assert.equal(live.tasks[0].attempts.length,1);assert.equal(count(live),expected);assert.equal(live.tasks[0].attempts[0].svgDrawCalls,expected);
  const restored=module.exports.recoverAgentRuns([live])[0];assert.equal(count(restored),expected,'冷恢复不能退还第二笔预算');
}
console.log('PASS real scheduler SVG hook, one parent submission, bounded repair, no hidden retry and cold-recovery call count');
