const { withAgentReactMock } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const root = process.cwd(), require = createRequire(resolve(root, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const q = globalThis.__recoveryFeed = { runs: [], calls: [], hooks: [], index: 0 };
let finishContinue, finishStop;
q.continuing = new Promise(resolve => { finishContinue = resolve; });
q.stopping = new Promise(resolve => { finishStop = resolve; });
const ports = {
  './AgentPsdResults': 'export const AgentPsdResults=()=>null;',
  "../../core/stores/boardSelectors": "export const useBoardContentNodes=()=>[];",
  "../../ui/Thumb": "export const Thumb=()=>null;",
  "../../ui/VideoThumb": "export const VideoThumb=()=>null;export const useVideoDims=()=>undefined;",
  react: 'const q=globalThis.__recoveryFeed;export const useEffect=()=>{};export const useMemo=f=>f();export const useRef=v=>{const i=q.index++;return q.hooks[i]??(q.hooks[i]={current:v})};export const useState=v=>{const i=q.index++;if(!(i in q.hooks))q.hooks[i]=typeof v==="function"?v():v;return [q.hooks[i],value=>{q.hooks[i]=value}];};',
  'react/jsx-runtime': 'export const jsx=(type,props,key)=>({type,props,key});export const jsxs=jsx;export const Fragment="fragment";',
  '@xyflow/react': 'export const useReactFlow=()=>({fitView:()=>{}});',
  '../../core/stores/boardStore': 'export const useBoard=Object.assign(f=>f({activeId:"board",nodes:[]}),{getState:()=>({activeId:"board",nodes:[]})});',
  '../../core/stores/agentStore': 'export const useAgent=Object.assign(f=>f({running:false,conversationId:"conversation"}),{getState:()=>({conversationId:"conversation"})});',
  '../../core/agentRuntime/store': 'const q=globalThis.__recoveryFeed;export const useAgentRuns=Object.assign(f=>f({runs:q.runs,loaded:true}),{getState:()=>({runs:q.runs,loaded:true})});export const getAgentRun=id=>q.runs.find(r=>r.id===id);export const loadAgentRuns=async()=>{};',
  '../../core/agentRuntime/boardLedger': 'const q=globalThis.__recoveryFeed,emptyArchives={counts:{},runBoards:{}};export const useAgentRunArchives=Object.assign(f=>f(q.archives??emptyArchives),{getState:()=>q.archives??emptyArchives});',
  '../../core/agentRuntime/runtime': 'export const allowAgentUnknownCost=async()=>{};export const answerAgentGoal=async()=>{};export const retryAgentGoalPlanning=()=>{throw Error("本用例不允许重新规划")};export const stopAgentRun=async id=>{globalThis.__recoveryFeed.calls.push(id);await globalThis.__recoveryFeed.stopping;};export const recoverAgentCodexTask=async()=>{throw Error("禁止真实恢复")};',
  '../../core/codexBridge': 'export const codexOriginalTasks=async()=>{throw Error("禁止真实读取")};',
  '../../core/agentRuntime/canvasBridge': 'export const materializeAgentCanvasRun=async()=>{};export const executeAgentCanvasRun=async()=>{};',
  '../../core/agentRuntime/goalSupervisorHost': 'export const isAgentGoalSupervisionRunning=()=>false;export const resumeAgentPersistentGoal=async()=>{await globalThis.__recoveryFeed.continuing};export const continueAgentGoalSupervision=async()=>{};export const answerAgentPersistentGoal=async()=>{};',
  '../../core/agentRuntime/goalResume': 'export const agentGoalHasPendingReceipt=r=>r.tasks.some(t=>t.attempts.some(a=>a.status==="unknown"));export const agentKnownGoalResumeBlockReason=()=>"";',
  '../../core/agentRuntime/models': 'export const safeAgentText=s=>String(s);',
  '../../core/agentRuntime/designDelivery': 'export const renderAgentDesignDeliveries=async()=>{};',
  '../../core/agentRuntime/designVariantRework': 'export const agentDesignDeliveryPending=()=>false;',
  '../../core/agentRuntime/taskDisposition': 'export const isAgentTaskDisposed=()=>false;',
  './agentRunPresentation': 'export const deriveAgentRunPresentation=()=>({boardId:"board",delivered:false,stats:{activeDone:0,active:1,disposed:0},plan:[],results:[],oldVersions:[],requirements:[],snapshot:{state:"missing",note:"尚未读取原报告"}});export const selectAgentRunResultNodes=()=>[];',
  '../../ui/icons': 'export const IcLoading=()=>null;',
};
ports.react = withAgentReactMock(ports.react);
ports['../../core/agentRuntime/runtime'] += 'export const decideAgentRunCallLimit=async()=>{throw Error("本停止专项禁止变更请求次数")};';
for (const [file, name] of [['assetReplacement','hasPendingAgentAssetReplacement'],['inputRebind','hasPendingAgentInputRebind'],['seedUpdate','hasPendingAgentSeedUpdate'],['imageSizeUpdate','hasPendingAgentImageSizeUpdate'],['videoDurationUpdate','hasPendingAgentVideoDurationUpdate'],['groupInputs','hasPendingAgentGroupInput']]) ports['../../core/agentRuntime/'+file]=`export const ${name}=()=>false;`;
const built = await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:readFileSync(resolve(root,'src/modules/agent/AgentRunFeed.tsx'),'utf8'),sourcefile:resolve(root,'src/modules/agent/AgentRunFeed.tsx'),resolveDir:resolve(root,'src/modules/agent'),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',logLevel:'error',plugins:[{name:'受控端口',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(ports,a.path)?{path:a.path,namespace:'port'}:a.path.endsWith('.css')?{path:'empty',namespace:'empty'}:undefined);b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:ports[a.path],loader:'js'}));b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}));}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);
const run={schemaVersion:1,id:'run',boardId:'board',conversationId:'conversation',revision:1,createdAt:1,updatedAt:2,goal:'测试',status:'paused',mode:'manual',applied:true,summary:'',assumptions:[],questions:[],events:[],limits:{maxCalls:12,maxCost:10,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:60000,allowUnknownCost:false},goalSupervisor:{schemaVersion:1,enabled:true,originalGoal:'测试',phase:'stopped',round:0,maxRounds:5,modelKey:'qa::chat',modelsSignature:'qa',receipts:[],toolReceipts:[],deliverables:[],coverage:[],reworkCount:0,reworkedTaskIds:[],createdAt:1,updatedAt:2},tasks:[{id:'task',nodeId:'node',goal:'图片',kind:'imageGen',agent:'image',skills:[],data:{},dependsOn:[],inputs:[],quality:[],outputAssetIds:[],status:'succeeded',attempts:[]}]};q.runs=[run];
function expand(x){if(!x||typeof x!=='object')return x;if(Array.isArray(x))return x.map(expand);if(typeof x.type==='function')return expand(x.type(x.props));return {...x,props:{...x.props,children:expand(x.props?.children)}};}
function buttons(x){if(!x||typeof x!=='object')return [];if(Array.isArray(x))return x.flatMap(buttons);return [...(x.type==='button'?[x]:[]),...buttons(x.props?.children)];}
const get=()=>{q.index=0;return buttons(expand(module.exports.AgentRunFeed({runId:run.id})));};
get().find(b=>b.props.children==='继续任务').props.onClick();
run.status='running';run.goalSupervisor.phase='supervising';
let stop=get().find(b=>b.props.children==='停止任务');
assert(stop,'继续任务运行中应显示停止按钮');
assert.equal(stop.props.disabled,false,'继续任务尚未结束时应允许停止');
stop.props.onClick();
stop=get().find(b=>b.props.children==='停止任务');
assert.equal(stop.props.disabled,true,'停止请求进行中应禁用按钮');
stop.props.onClick();
assert.deepEqual(q.calls,['run'],'停止请求尚未完成时重复点击只调用一次');
finishContinue();finishStop();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(get().find(b=>b.props.children==='停止任务').props.disabled,false,'停止请求完成后解除禁用');
delete globalThis.__recoveryFeed;
console.log('PASS：继续任务进行中可停止，停止请求防止重复调用。');
