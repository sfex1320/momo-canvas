const { withAgentReactMock, withAgentFlowMock } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const root = process.cwd(), require = createRequire(resolve(root, 'package.json'));
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const q = globalThis.__recoveryFeed = { runs: [], calls: [] };
const ports = {
  "../../core/stores/boardSelectors": "export const useBoardContentNodes=()=>[];",
  "../../ui/Thumb": "export const Thumb=()=>null;",
  "../../ui/VideoThumb": "export const VideoThumb=()=>null;export const useVideoDims=()=>undefined;",
  react: 'export const useEffect=()=>{};export const useMemo=f=>f();export const useRef=v=>({current:v});export const useState=v=>[typeof v==="function"?v():v,()=>{}];',
  'react/jsx-runtime': 'export const jsx=(type,props,key)=>({type,props,key});export const jsxs=jsx;export const Fragment="fragment";',
  '@xyflow/react': 'export const useReactFlow=()=>({fitView:()=>{}});',
  '../../core/stores/boardStore': 'export const useBoard=Object.assign(f=>f({activeId:"board",nodes:[]}),{getState:()=>({activeId:"board",nodes:[]})});',
  '../../core/stores/agentStore': 'export const useAgent=Object.assign(f=>f({running:false,conversationId:"conversation"}),{getState:()=>({conversationId:"conversation"})});',
  '../../core/agentRuntime/store': 'const q=globalThis.__recoveryFeed;export const useAgentRuns=Object.assign(f=>f({runs:q.runs,loaded:true}),{getState:()=>({runs:q.runs,loaded:true})});export const getAgentRun=id=>q.runs.find(r=>r.id===id);export const loadAgentRuns=async()=>{};',
  '../../core/agentRuntime/boardLedger': 'const q=globalThis.__recoveryFeed,emptyArchives={counts:{},runBoards:{}};export const useAgentRunArchives=Object.assign(f=>f(q.archives??emptyArchives),{getState:()=>q.archives??emptyArchives});',
  '../../core/agentRuntime/runtime': 'export const allowAgentUnknownCost=async()=>{};export const answerAgentGoal=async()=>{};export const stopAgentRun=async()=>{};export const retryAgentGoalPlanning=async()=>{throw Error("本用例禁止重新规划")};export const recoverAgentCodexTask=async()=>{throw Error("禁止真实恢复")};',
  '../../core/codexBridge': 'export const codexOriginalTasks=async()=>{throw Error("禁止真实读取")};',
  '../../core/agentRuntime/canvasBridge': 'export const materializeAgentCanvasRun=async()=>{};export const executeAgentCanvasRun=async()=>{};',
  '../../core/agentRuntime/goalSupervisorHost': 'export const isAgentGoalSupervisionRunning=()=>false;export const resumeAgentPersistentGoal=async()=>{};export const continueAgentGoalSupervision=async()=>{};export const answerAgentPersistentGoal=async()=>{};',
  '../../core/agentRuntime/goalResume': 'export const agentGoalHasPendingReceipt=r=>r.tasks.some(t=>t.attempts.some(a=>a.status==="unknown"));export const agentKnownGoalResumeBlockReason=()=>"";',
  '../../core/agentRuntime/models': 'export const safeAgentText=s=>String(s);',
  '../../core/agentRuntime/designDelivery': 'export const renderAgentDesignDeliveries=async()=>{};',
  '../../core/agentRuntime/designVariantRework': 'export const agentDesignDeliveryPending=()=>false;',
  '../../core/agentRuntime/taskDisposition': 'export const isAgentTaskDisposed=()=>false;',
  './agentRunPresentation': 'export const deriveAgentRunPresentation=()=>({boardId:"board",delivered:false,stats:{activeDone:0,active:1,disposed:0},plan:[],results:[],oldVersions:[],requirements:[],snapshot:{state:"missing",note:"尚未读取原报告"}});export const selectAgentRunResultNodes=()=>[];',
  '../../ui/icons': 'export const IcLoading=()=>null;',
};
ports.react = withAgentReactMock(ports.react);
ports['@xyflow/react'] = withAgentFlowMock(ports['@xyflow/react']);
ports['../../core/agentRuntime/runtime'] += 'export const decideAgentRunCallLimit=async()=>{throw Error("本恢复专项禁止变更请求次数")};';
for (const [file, name] of [['assetReplacement','hasPendingAgentAssetReplacement'],['inputRebind','hasPendingAgentInputRebind'],['seedUpdate','hasPendingAgentSeedUpdate'],['imageSizeUpdate','hasPendingAgentImageSizeUpdate'],['videoDurationUpdate','hasPendingAgentVideoDurationUpdate'],['groupInputs','hasPendingAgentGroupInput']]) ports['../../core/agentRuntime/'+file]=`export const ${name}=()=>false;`;
const built = await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:readFileSync(resolve(root,'src/modules/agent/AgentRunFeed.tsx'),'utf8'),sourcefile:resolve(root,'src/modules/agent/AgentRunFeed.tsx'),resolveDir:resolve(root,'src/modules/agent'),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',logLevel:'error',plugins:[{name:'受控端口',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(ports,a.path)?{path:a.path,namespace:'port'}:a.path.endsWith('.css')?{path:'empty',namespace:'empty'}:undefined);b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:ports[a.path],loader:'js'}));b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}));}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);
const run={schemaVersion:1,id:'run',boardId:'board',conversationId:'conversation',revision:1,createdAt:1,updatedAt:2,goal:'测试',status:'paused',mode:'manual',applied:true,summary:'',assumptions:[],questions:[],events:[],limits:{maxCalls:12,maxCost:10,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:60000,allowUnknownCost:false},tasks:[{id:'task',nodeId:'node',goal:'图片',kind:'imageGen',agent:'image',skills:[],data:{},dependsOn:[],inputs:[],quality:[],outputAssetIds:[],status:'needs_review',attempts:[{id:'attempt',status:'unknown',signature:'input',startedAt:1,estimatedCost:0}]}]};q.runs=[run];
function expand(x){if(!x||typeof x!=='object')return x;if(Array.isArray(x))return x.map(expand);if(typeof x.type==='function')return expand(x.type(x.props));return {...x,props:{...x.props,children:expand(x.props?.children)}};}
function buttons(x){if(!x||typeof x!=='object')return [];if(Array.isArray(x))return x.flatMap(buttons);return [...(x.type==='button'?[x]:[]),...buttons(x.props?.children)];}
const get=()=>buttons(expand(module.exports.AgentRunFeed({runId:run.id})));
const recovery=()=>get().find(b=>b.props.children==='读取原Codex任务回执（不生成）');
assert(recovery(),'未知图片调用应显示恢复入口');
function find(x,predicate){if(!x||typeof x!=='object')return;if(Array.isArray(x)){for(const item of x){const found=find(item,predicate);if(found)return found;}return;}return predicate(x)?x:find(x.props?.children,predicate);}
const detail=find(expand(module.exports.AgentRunFeed({runId:run.id})),x=>x.type==='details'&&x.props.className==='ag-run-details');
assert(detail&&!detail.props.open,'详细记录默认收起');
assert(buttons(detail).some(b=>b.props.children==='读取原Codex任务回执（不生成）'),'原始恢复诊断与操作应保留在详细记录内');
assert(get().find(b=>b.props.children==='继续任务').props.disabled,'未知调用须阻断继续');
run.tasks[0].attempts[0].status='done';assert(recovery(),'done 回执应显示入口');
assert.equal(get().find(b=>b.props.children==='继续任务').props.disabled,false,'状态更新后继续入口自然重新计算');
run.tasks[0].status='succeeded';assert(!recovery(),'成功任务的 done 回执不显示');
run.tasks[0].status='needs_review';assert(recovery(),'待核对任务的 done 回执显示入口');
run.tasks[0].attempts[0].status='unknown';run.tasks[0].kind='llmText';assert(!recovery(),'非图片任务不显示');
run.tasks[0].kind='imageGen';run.applied=false;assert(!recovery(),'未落图不显示');
assert.deepEqual(q.calls,[]);delete globalThis.__recoveryFeed;
console.log('PASS：运行卡片恢复入口、组件筛选与状态刷新；无应用或网络调用。');
