const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// 真实主对话/Feed入口；外部执行均只记路由，绝不启动模型、App、Runtime或持久化。
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = process.env.MOMO_SOURCE_ROOT ?? process.cwd();
const out = process.env.MOMO_CONTINUATION_TEST_OUT ?? path.join(agentEvidenceDir('persistent-conversation-continue'));
assert(/^G:[/\\]/i.test(path.resolve(out)), '专项证据必须留在G盘');
const label = process.argv.find(v => v.startsWith('--label='))?.slice(8) ?? 'green';
assert(/^[a-z0-9_-]+$/.test(label));
const require = createRequire(path.join(projectRoot, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const oldFetch = globalThis.fetch;
let networkRequests = 0;
globalThis.fetch = async () => { networkRequests++; throw Error('禁止真实网络/模型'); };
const q = globalThis.__persistentConversationRoute = {};
const here = 'const h=()=>globalThis.__persistentConversationRoute;';
const forbid = name => `export const ${name}=()=>{throw Error('未授权执行 ${name}');};`;
const mocks = {
  react: 'export default {};'+completeAgentMockExports(`${here}export const useEffect=()=>{},useRef=v=>({current:v}),useState=v=>[v,()=>{}];`,[{name:"useMemo",source:"export const useMemo=compute=>compute();"},{name:"lazy",source:"export const lazy=()=>()=>{throw Error(\"本路由测试未开放延迟面板渲染\")};"},{name:"Suspense",source:"export const Suspense=props=>props.children;"}]),
  jsx: 'export const jsx=(type,props,key)=>({type,props:props??{},key}),jsxs=jsx,Fragment="fragment";',
  flow: 'export const useReactFlow=()=>({fitView:()=>{throw Error("本路由测试禁止画布定位")}});',
  icons: 'export const IcLoading=()=>null;',
  agentStore: `${here}export const useAgent=Object.assign(f=>f(h().agent),{getState:()=>h().agent});`,
  boardStore: `${here}export const useBoard=Object.assign(f=>f(h().board),{getState:()=>h().board});`,
  boardLedger: `${here}const emptyArchives={counts:{},runBoards:{}};export const useAgentRunArchives=Object.assign(f=>f(h().archives??emptyArchives),{getState:()=>h().archives??emptyArchives});`,
  store: `${here}export const useAgentRuns=Object.assign(f=>f(h().store),{getState:()=>h().store});export const loadAgentRuns=async()=>{await h().onLoad?.();};export const getAgentRun=id=>{const r=h().store.runs.find(r=>r.id===id);if(!r)throw Error('missing run');return r;};`,
  runtime: `${here}export const answerAgentGoal=async()=>{throw Error('本专项不回答')};export const proposeAgentGoal=()=>{throw Error('本专项不创建')};export const recoverAgentCodexTask=async()=>{throw Error('本专项不恢复生成')};export const recoverAgentComfyTask=recoverAgentCodexTask;export const decideAgentRunCallLimit=()=>{throw Error("本用例不授权增加调用次数")};export const retryAgentGoalPlanning=()=>{throw Error("本用例不允许重新规划")};export const stopAgentRun=async id=>h().calls.push({kind:'stop',id});export const startAgentFilmPost=()=>{throw Error('本专项不做后期')};export const stopAgentFilmPost=()=>{};export const allowAgentUnknownCost=()=>{throw Error('本专项不改费用')};`,
  canvasBridge: `${here}export const materializeAgentCanvasRun=async(...a)=>{h().calls.push({kind:'materialize',args:a});};export const executeAgentCanvasRun=async(...a)=>{a[3]?.();h().calls.push({kind:'execute',args:a.slice(0,3)});};export const reworkAgentCanvasTask=async(id,rev,taskId,instruction)=>{h().calls.push({kind:'rework',id,rev,taskId,instruction});};`,
  goalSupervisorHost: `${here}import {agentKnownGoalResumeBlockReason} from ${JSON.stringify(path.join(projectRoot, 'src/core/agentRuntime/goalResume.ts'))};export const isAgentGoalSupervisionRunning=()=>false;export const resumeAgentPersistentGoal=async(id,signal)=>{signal?.throwIfAborted();const r=h().store.runs.find(r=>r.id===id);const reason=agentKnownGoalResumeBlockReason(r,{boardId:h().board.activeId,conversationId:h().agent.conversationId});h().resumeChecks.push({id,reason});if(reason)throw Error(reason);h().calls.push({kind:'resume',id,sameTurnSignal:signal===h().turn?.signal});};export const continueAgentGoalSupervision=async(id,signal)=>{signal?.throwIfAborted();h().calls.push({kind:'supervise',id,sameTurnSignal:signal===h().turn?.signal});};export const answerAgentPersistentGoal=()=>{throw Error('本专项不补答')};`,
  conversationDiagnostics: 'export const agentTaskConversationDiagnostics=()=>({}),agentConversationContentPolicy=v=>v;',
  conversationAttachments: forbid('ensureAgentConversationAttachments'),
  preferences: 'export const normalizeAgentAssistantPreferences=v=>v??{};',
  filmWorkflow: 'export const getAgentFilmPostPlan=()=>undefined,loadAgentFilmPostPlans=async()=>{};',
  scheduler: 'export const emptyReviewResumeCount=()=>undefined;',
  // 此处仅控制已验证谓词的返回，用以隔离路由；不冒称在本专项重验封存proof。
  taskDisposition: `${here}export const isAgentTaskDisposed=(r,id)=>{h().dispositionChecks.push({runId:r.id,id});if(h().badDisposition)throw Error('控制输入：封存凭证无效');return h().disposed.has(id);};`,
  agentTurn: 'export const waitAgentTurn=(promise)=>promise;',
  agentProtocol: 'export const normalizeAgentAction=v=>v;',
  models: 'export const safeAgentText=(s,n)=>s.slice(0,n);',
  designVariantRework: 'export const agentDesignDeliveryPending=()=>false;export const assertAgentDesignVariantOutput=()=>{throw Error("本专项不处理设计产物")};',
  assetReplacement: 'export const hasPendingAgentAssetReplacement=()=>false;',
  inputRebind: 'export const hasPendingAgentInputRebind=()=>false;',
  seedUpdate: 'export const hasPendingAgentSeedUpdate=()=>false;',
  imageSizeUpdate: 'export const hasPendingAgentImageSizeUpdate=()=>false;',
  videoDurationUpdate: 'export const hasPendingAgentVideoDurationUpdate=()=>false;',
  groupInputs: 'export const hasPendingAgentGroupInput=()=>false;',
};
const built = await build({loader:{'.md':'text'},
  stdin: { resolveDir: sourceRoot, contents: `export * from './src/core/agentRuntime/conversation.ts';export {AgentRunFeed} from ${JSON.stringify(path.join(projectRoot, 'src/modules/agent/AgentRunFeed.tsx'))};` },
  bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error', jsx: 'automatic',
  plugins: [{ name: '实际入口及纯恢复守卫，隔离外部执行端口', setup(b) {
    b.onResolve({ filter: /.*/ }, a => {
      if (a.path.endsWith('.css')) return {path:a.path,namespace:'empty'};
      const name = a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');
      const key = a.path === 'react' ? 'react' : a.path === 'react/jsx-runtime' ? 'jsx' : a.path === '@xyflow/react' ? 'flow' : name;
      if (mocks[key] && (key!=='react'||a.path==='react')) return { path:key, namespace:'boundary' };
      if (a.kind === 'dynamic-import' && a.path!=='./logStore') return {path:a.path,external:true};
      if (path.isAbsolute(a.path) && syncFs.existsSync(a.path)) return {path:a.path};
      if (a.path.startsWith('.')) {
        const local=path.resolve(a.resolveDir,a.path),rel=path.relative(sourceRoot,local);
        for (const candidate of [local,...(!rel.startsWith('..')?[path.join(projectRoot,rel)]:[])]) for (const suffix of ['', '.ts','.tsx']) if (syncFs.existsSync(candidate+suffix)&&syncFs.statSync(candidate+suffix).isFile()) return {path:candidate+suffix};
      }
    });
    b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:path.join(projectRoot,'src/core/agentRuntime')}));
    b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}));
  }}],
});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const task=(id,status='succeeded')=>({id,nodeId:`node_${id}`,kind:'llmText',goal:`原任务${id}`,data:{op:'custom',custom:'原需求'},status,dependsOn:[],inputs:[],skills:[],quality:[],attempts:[],outputAssetIds:[]});
function reset({persistent=true,phase='stopped',pauseReason='error',status='needs_review'}={}) {
  const run={schemaVersion:1,id:'route_run',revision:3,boardId:'route_board',conversationId:'route_conversation',mode:'autonomous',status,goal:'保留原作品，不新增媒体，继续原目标',summary:'原计划',questions:[],assumptions:[],tasks:[task('saved')],events:[],applied:true,planningCalls:2,limits:{maxCalls:8,maxCost:0,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:1000000,allowUnknownCost:false},elapsedMs:300,modelsSignature:'original_models',contentPolicy:{source:'完整原始要求，不新增付费'},createdAt:1,updatedAt:1,...(persistent?{goalSupervisor:{schemaVersion:1,enabled:true,originalGoal:'完整原始要求，不新增付费',phase,pauseReason,round:2,maxRounds:16,modelKey:'local::model',modelsSignature:'original_models',deliverables:[],manifestFrozen:true,receipts:[],toolReceipts:[],coverage:[],reworkCount:0,reworkedTaskIds:[],createdAt:1,updatedAt:1}}:{})};
  Object.assign(q,{calls:[],resumeChecks:[],dispositionChecks:[],disposed:new Set(),badDisposition:false,onLoad:undefined,store:{runs:[run],loaded:true,error:undefined},board:{loaded:true,activeId:run.boardId,nodes:run.tasks.map(t=>({id:t.nodeId,type:t.kind,position:{x:0,y:0},data:{status:'done',custom:'原需求',result:'已有正文'}})),edges:[]},agent:{conversationId:run.conversationId,running:true,messages:[{id:'user_turn',role:'user',text:'请从原断点继续，不要重做作品。'},{id:'assistant_turn',role:'assistant',text:''}],updateMsg(id,patch){const m=this.messages.find(m=>m.id===id);Object.assign(m,patch);}}});
  q.turn={messageId:'assistant_turn',goal:q.agent.messages[0].text,signal:new AbortController().signal};return run;
}
function capture(){return api.captureAgentConversationDecisionScope(api.agentConversationContext(),q.turn);}
const continueText=scope=>api.executeAgentConversationWorkflow({action:'workflow',operation:'continue',runId:q.store.runs[0].id},q.turn,scope??capture());
const calls=()=>q.calls.map(x=>x.kind);
function render(value){if(!value||typeof value!=='object')return value;if(Array.isArray(value))return value.map(render);if(typeof value.type==='function')return render(value.type(value.props));return {...value,props:{...value.props,children:render(value.props?.children)}};}
function find(value,predicate){if(!value||typeof value!=='object')return;if(Array.isArray(value)){for(const x of value){const found=find(x,predicate);if(found)return found;}return;}if(predicate(value))return value;return find(value.props?.children,predicate);}
async function clickFeed(){q.agent.running=false;const tree=render(api.AgentRunFeed({runId:q.store.runs[0].id}));const button=find(tree,x=>x.type==='button'&&x.props.children==='继续任务');assert(button&&!button.props.disabled,'Feed必须已有可用严格继续按钮');button.props.onClick();await new Promise(resolve=>setImmediate(resolve));}
const tests=[];async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});}catch(error){tests.push({name,status:'FAIL',error:String(error),calls:structuredClone(q.calls),resumeChecks:structuredClone(q.resumeChecks)});}}

await test('真实Feed对已知stopped/error只走严格resume且不执行旧DAG',async()=>{const r=reset(),before=structuredClone(r);await clickFeed();assert.deepEqual(calls(),['resume']);assert.deepEqual(r,before);});
await test('真实主对话stopped/error与Feed同样只走严格resume',async()=>{const r=reset(),before=structuredClone(r);await continueText();assert.deepEqual(calls(),['resume']);assert.equal(q.calls[0].sameTurnSignal,true);assert.deepEqual(r,before);});
await test('stopped/budget但剩余额度仍走原resume，不自行改预算',async()=>{const r=reset({pauseReason:'budget'}),before=structuredClone(r);await continueText();assert.deepEqual(calls(),['resume']);assert.deepEqual(r,before);});
await test('原用户暂停的严格恢复行为保留',async()=>{reset({pauseReason:'user'});await continueText();assert.deepEqual(calls(),['resume']);});
await test('永久关闭窗口先经原resume守卫拒绝，不执行批次或清历史',async()=>{const r=reset();r.goalContinuationWindow={closed:{at:123,reason:'原窗口永久封口'}};const before=structuredClone(r);await assert.rejects(continueText(),/永久封口/);assert.deepEqual(calls(),[]);assert.equal(q.resumeChecks.length,1);assert.deepEqual(r,before);});
await test('stopped未知总控回执保持未知且不重投',async()=>{const r=reset();r.goalSupervisor.receipts.push({id:'unknown_goal',status:'unknown',request:{system:'MOMO_GOAL_DECISION_PROTOCOL:2\n',user:'原请求'},estimatedCost:0});const before=structuredClone(r);await assert.rejects(continueText(),/未知|在途/);assert.deepEqual(calls(),[]);assert.deepEqual(r,before);});
await test('stopped未知生成回执不走旧恢复或executeNodes',async()=>{const r=reset();r.tasks[0].attempts.push({id:'old_unknown',status:'unknown',estimatedCost:0});const before=structuredClone(r);await assert.rejects(continueText(),/未知|在途|尚待核对/);assert.deepEqual(calls(),[]);assert.equal(q.resumeChecks.length,1);assert.deepEqual(r,before);});
await test('调用预算耗尽不以文字继续放宽',async()=>{const r=reset();r.planningCalls=r.limits.maxCalls;const before=structuredClone(r);await assert.rejects(continueText(),/预算已耗尽/);assert.deepEqual(calls(),[]);assert.deepEqual(r,before);});
await test('总时限耗尽和原逻辑轮数耗尽均保守阻断',async()=>{for(const mutate of [r=>r.elapsedMs=r.limits.timeoutMs,r=>r.goalSupervisor.round=r.goalSupervisor.maxRounds]){const r=reset();mutate(r);const before=structuredClone(r);await assert.rejects(continueText(),/时限已耗尽|轮数已耗尽/);assert.deepEqual(calls(),[]);assert.deepEqual(r,before);}});
await test('原取消任务不恢复或重建',async()=>{const r=reset({status:'canceled'}),before=structuredClone(r);await assert.rejects(continueText(),/已经取消/);assert.deepEqual(calls(),[]);assert.deepEqual(r,before);});
await test('同板已关联但非原对话的stopped任务仍由resume拒绝',async()=>{const r=reset();r.conversationId='other_conversation';q.agent.messages[1].agentRunId=r.id;const before=structuredClone(r);await assert.rejects(continueText(),/原目标的画布和对话/);assert.deepEqual(calls(),[]);assert.deepEqual(r,before);});
await test('模型等待期间切画布/对话/改节点保留原私有源guard',async()=>{for(const mutate of [()=>q.board.activeId='other_board',()=>q.agent.conversationId='other_conversation',()=>q.board.nodes[0].data.custom='后改原文']){reset();const s=capture();mutate();await assert.rejects(continueText(s),/画布或对话已变化|节点内容或依赖已变化/);assert.deepEqual(calls(),[]);}});
await test('已消费私有scope和不同turn身份不能重复续接',async()=>{reset();const s=capture();await continueText(s);assert.deepEqual(calls(),['resume']);await assert.rejects(continueText(s),/已被使用/);reset();const other=capture();q.turn={...q.turn,goal:'改写的用户原文'};await assert.rejects(continueText(other),/不属于本轮/);assert.deepEqual(calls(),[]);});
await test('中途取消不进入resume/执行边界',async()=>{reset();const controller=new AbortController();q.turn.signal=controller.signal;const s=capture();controller.abort();await assert.rejects(continueText(s));assert.deepEqual(calls(),[]);});
await test('ready只剩已成功活动项和有效封存旧支路，走总控而不旧全批',async()=>{const r=reset({phase:'ready',pauseReason:undefined,status:'paused'});r.tasks.push(task('retained_branch','blocked'));q.disposed.add('retained_branch');const before=structuredClone(r);await continueText();assert.deepEqual(calls(),['supervise']);assert(q.dispositionChecks.some(x=>x.id==='retained_branch'));assert.deepEqual(r,before);});
await test('ready封存谓词拒绝时不把支路当已完成或执行旧全批',async()=>{const r=reset({phase:'ready',pauseReason:undefined,status:'paused'});r.tasks.push(task('retained_branch','blocked'));q.badDisposition=true;await assert.rejects(continueText(),/封存凭证无效/);assert.deepEqual(calls(),[]);});
await test('ready有真正待执行活动项时保留原旧批次入口',async()=>{const r=reset({phase:'ready',pauseReason:undefined,status:'paused'});r.tasks[0].status='pending';await continueText();assert.deepEqual(calls(),['execute']);});
await test('普通非persistent continue不被新分支劫持',async()=>{reset({persistent:false,status:'paused'});await continueText();assert.deepEqual(calls(),['execute']);});
await test('普通非persistent手动rework逐字传原用户要求，不追加执行',async()=>{const r=reset({persistent:false,status:'paused'});r.mode='manual';const instruction=q.turn.goal;await api.executeAgentConversationWorkflow({action:'workflow',operation:'rework',runId:r.id,taskId:r.tasks[0].id},q.turn);assert.deepEqual(calls(),['rework']);assert.equal(q.calls[0].instruction,instruction);});
await test('普通ready全部成功的persistent仍直接总控，运行中不重复启动',async()=>{reset({phase:'ready',pauseReason:undefined,status:'paused'});await continueText();assert.deepEqual(calls(),['supervise']);reset({status:'running'});await continueText();assert.deepEqual(calls(),[]);});

assert.equal(networkRequests,0);
globalThis.fetch=oldFetch;
await fs.mkdir(out,{recursive:true});
const result={label,at:new Date().toISOString(),pass:tests.filter(x=>x.status==='PASS').length,fail:tests.filter(x=>x.status==='FAIL').length,networkRequests,actualAppCalls:0,actualModelCalls:0,nativeDataWrites:0,tests,boundaries:['实际conversation.ts及Feed完整入口','实际goalResume纯守卫','Host/Runtime仅路由记录；封存谓词为受控输入，不重验旧proof','不读取或修改旧44原生数据']};
await fs.writeFile(path.join(out,`${label}.json`),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
if(result.fail)process.exitCode=1;
