const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 原组件SSR + 原授权函数；仅隔离Store/Runtime端口，不连接应用、模型或用户文件。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
let require=createRequire(import.meta.url);try{require.resolve('vite/package.json');}catch{require=createRequire((process.cwd()+"/package.json"));}
const {build,transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const fixture={runs:[],board:{activeId:'board',nodes:[]},loaded:true,error:undefined,calls:[]};
const makeRun=(mode='autonomous')=>({schemaVersion:1,id:'run',boardId:'board',goal:'原创作任务',summary:'',mode,status:'waiting_approval',revision:4,createdAt:1,updatedAt:2,assumptions:[],applied:true,limits:{maxCalls:12,maxCost:10,allowUnknownCost:false},tasks:[{id:'image',nodeId:'node',kind:'imageGen',goal:'原图',agent:'image',skills:[],data:{},dependsOn:[],inputs:[],status:'waiting_approval',error:'费用未知，需明确允许并限制调用数',attempts:[],outputAssetIds:[],quality:[]}],questions:[],events:[]});
globalThis.__feedCostQA=fixture;
const mocks={
 '../../core/stores/boardStore':`const q=globalThis.__feedCostQA;export const useBoard=s=>s(q.board);useBoard.getState=()=>q.board;`,
 '../../core/agentRuntime/store':`const q=globalThis.__feedCostQA;export const useAgentRuns=s=>s({runs:q.runs,loaded:q.loaded,error:q.error});useAgentRuns.getState=()=>({runs:q.runs,loaded:q.loaded,error:q.error});export const loadAgentRuns=async()=>{};export const getAgentRun=id=>{const r=q.runs.find(r=>r.id===id);if(!r)throw Error('原任务不存在');return r;};`,
 '../../core/agentRuntime/runtime':completeAgentMockExports(`const q=globalThis.__feedCostQA;export const answerAgentGoal=async()=>{};export const decideAgentRunCallLimit=()=>{throw Error("本用例不授权增加调用次数")};export const retryAgentGoalPlanning=()=>{throw Error("本用例不允许重新规划")};export const stopAgentRun=async()=>{};export async function allowAgentUnknownCost(id,allow,options){q.calls.push({id,allow,options});options.beforeMutation?.();const r=q.runs.find(r=>r.id===id);if(q.board.activeId!==options.expectedBoardId||r.revision!==options.expectedRevision)throw Error('原版本/画布变化');q.runs=q.runs.map(r=>r.id===id?{...r,limits:{...r.limits,allowUnknownCost:allow},revision:r.revision+1,authorization:undefined}:r);}`,[{name:"recoverAgentCodexTask",source:"export const recoverAgentCodexTask=()=>{throw Error(\"隔离测试未覆盖端口：recoverAgentCodexTask\")};"}]),
 '../../core/agentRuntime/canvasBridge':`const q=globalThis.__feedCostQA;export const materializeAgentCanvasRun=async()=>q.calls.push('materialize');export const executeAgentCanvasRun=async()=>q.calls.push('execute');`,
 '../../core/agentRuntime/models':`export const safeAgentText=(s,max)=>String(s).slice(0,max);`,
 '@xyflow/react':completeAgentMockExports('export const useReactFlow=()=>({fitView(){}});',[{name:"applyNodeChanges",source:"export const applyNodeChanges=()=>{throw Error(\"隔离测试未覆盖端口：applyNodeChanges\")};"},{name:"applyEdgeChanges",source:"export const applyEdgeChanges=()=>{throw Error(\"隔离测试未覆盖端口：applyEdgeChanges\")};"},{name:"addEdge",source:"export const addEdge=()=>{throw Error(\"隔离测试未覆盖端口：addEdge\")};"}]),
 '../../ui/icons':'export const IcLoading=()=>null;',
};

const groupSource=await fs.readFile('src/core/agentRuntime/groupInputs.ts','utf8'),groupStart=groupSource.indexOf('const quarantined=');assert(groupStart>0);mocks['../../core/agentRuntime/groupInputs']=groupSource.slice(groupStart);
for(const [file,name]of [['assetReplacement','hasPendingAgentAssetReplacement'],['inputRebind','hasPendingAgentInputRebind'],['seedUpdate','hasPendingAgentSeedUpdate'],['imageSizeUpdate','hasPendingAgentImageSizeUpdate'],['videoDurationUpdate','hasPendingAgentVideoDurationUpdate']])mocks['../../core/agentRuntime/'+file]=`export const ${name}=r=>!!r.blockers?.${file};`;
const dir=await mkdtemp(join(tmpdir(),'momo-feed-consent-'));
try{
 const bundle=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[resolve('src/modules/agent/AgentRunFeed.tsx')],bundle:true,format:'cjs',platform:'node',jsx:'automatic',write:false,plugins:[{name:'真实组件外部端口',setup(b){b.onResolve({filter:/.*/},a=>{if(a.path==='react'||a.path==='react/jsx-runtime')return{path:require.resolve(a.path),external:true};if(Object.hasOwn(mocks,a.path))return{path:a.path,namespace:'qa'};if(a.path.endsWith('.css'))return{path:a.path,namespace:'empty'};});b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:mocks[a.path],loader:a.path.endsWith('/groupInputs')?'ts':'js'}));b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}));}}]});
 const file=join(dir,'feed.cjs');await fs.writeFile(file,bundle.outputFiles[0].contents);const feed=require(file);
 fixture.runs=[makeRun()];
 const render=(props={runId:'run'})=>renderToStaticMarkup(React.createElement(feed.AgentRunFeed,props));
 let html=render();assert.match(html,/允许本任务使用未知费用模型/,'真实费用阻塞卡必须有一次明确本任务授权');assert.equal(fixture.calls.length,0,'挂载不授权、不执行');assert.doesNotMatch(html,/继续任务<\/button>/,'授权前不显示无效的继续');
 assert.equal(typeof feed.authorizeAgentRunFeedUnknownCost,'function');
 const before=structuredClone(fixture.runs[0]);await feed.authorizeAgentRunFeedUnknownCost(before);assert.equal(fixture.calls.length,1);assert.equal(fixture.calls[0].id,'run');assert.equal(fixture.calls[0].allow,true);assert.equal(fixture.calls[0].options.expectedBoardId,'board');assert.equal(fixture.calls[0].options.expectedRevision,4);assert.equal(fixture.runs[0].revision,5);assert.deepEqual(fixture.runs[0].limits,{...before.limits,allowUnknownCost:true});assert.deepEqual(fixture.runs[0].tasks,before.tasks);assert(!fixture.calls.includes('execute'));
 html=render();assert.doesNotMatch(html,/允许本任务使用未知费用模型/);assert.match(html,/继续任务<\/button>/);assert(!render({}).includes('此前任务'),'费用决定与授权后继续都留在当前对话');
 console.log('PASS 原组件费用决定→单任务授权→独立继续；挂载零副作用，原上限/任务不变');
 for(const change of [r=>{r.status='running';},r=>{r.applied=false;},r=>{r.tasks[0].error='另一种待批准';},r=>{r.tasks[0].attempts=[{id:'unknown-attempt',status:'unknown',signature:'input',startedAt:1,estimatedCost:0}];},r=>{r.blockers={inputRebind:true};},r=>{r.groupInputAdoption={id:'prepared-group',phase:'prepared'};},r=>{r.groupInputAdoption={id:'conflict-group',phase:'conflict'};}]){const r=makeRun();change(r);fixture.runs=[r];const count=fixture.calls.length;assert.doesNotMatch(render(),/允许本任务使用未知费用模型/);await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(r));assert.equal(fixture.calls.length,count);}
 fixture.runs=[makeRun()];const stale=structuredClone(fixture.runs[0]);fixture.runs[0].revision++;await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(stale));fixture.runs=[makeRun()];fixture.board.activeId='other';await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(fixture.runs[0]));fixture.board.activeId='board';
 fixture.runs=[makeRun(),{...makeRun(),id:'peer',blockers:{assetReplacement:true}}];await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(fixture.runs[0]));
 for(const phase of ['prepared','conflict']){fixture.runs=[makeRun(),{...makeRun(),id:'group-peer',groupInputAdoption:{id:'group-tx',phase}}];const count=fixture.calls.length;assert.doesNotMatch(render(),/允许本任务使用未知费用模型/);await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(fixture.runs[0]));assert.equal(fixture.calls.length,count);}
 fixture.runs=[makeRun(),{...makeRun(),id:'peer',status:'running'}];assert.doesNotMatch(render(),/允许本任务使用未知费用模型/);await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(fixture.runs[0]));
 fixture.runs=[makeRun()];fixture.board.nodes=[{id:'node',data:{status:'running'}}];assert.doesNotMatch(render(),/允许本任务使用未知费用模型/);await assert.rejects(feed.authorizeAgentRunFeedUnknownCost(fixture.runs[0]));fixture.board.nodes=[];
 for(const mode of ['confirm','manual']){const r=makeRun(mode);r.status='ready';r.tasks[0].status='pending';delete r.tasks[0].error;fixture.runs=[r];assert.match(render(),/继续任务<\/button>/);}
 console.log('PASS 未落图/其他待批/在途/未知/事务/错板/过期拒绝，确认与手动继续不回归');
 // 抽取实际Runtime函数，只隔离其原Store队列，覆盖clone updater及排队期间竞态。
 const source=(await fs.readFile('src/core/agentRuntime/runtime.ts','utf8')).replaceAll('\r\n','\n'),start=source.indexOf('export async function allowAgentUnknownCost('),end=source.indexOf('\n}',start)+2;assert(start>0&&end>start);
 const runtime={run:makeRun(),board:{activeId:'board'},running:new Map(),calls:0,queued:null,hold:false};globalThis.__feedCostRuntime=runtime;
 const code=await transform(`const q=globalThis.__feedCostRuntime;const getAgentRun=()=>q.run,useBoard={getState:()=>q.board},running=q.running;const assertInputMutationReady=()=>{if(q.locked)throw Error('新在途');};const changeAgentRun=async(id,fn)=>{q.calls++;if(q.hold)await new Promise(resolve=>{q.queued=resolve;});const next=fn(structuredClone(q.run));q.run=next;};${source.slice(start,end)}`,{loader:'ts',format:'cjs',target:'es2022'});
 const runtimeFile=join(dir,'runtime.cjs');await fs.writeFile(runtimeFile,code.code);const {allowAgentUnknownCost}=require(runtimeFile),scope=()=>({expectedBoardId:'board',expectedRevision:4});
 await allowAgentUnknownCost('run',true,scope());assert.equal(runtime.run.revision,5);assert.deepEqual(runtime.run.limits,{maxCalls:12,maxCost:10,allowUnknownCost:true});
 for(const mutate of [()=>{runtime.run.revision++;},()=>{runtime.board.activeId='other';},()=>{runtime.running.set('run',{});},()=>{runtime.locked=true;},()=>{runtime.run.status='canceled';}]){
   runtime.run=makeRun();runtime.board.activeId='board';runtime.running.clear();runtime.locked=false;runtime.hold=true;runtime.queued=null;
   const opts={...scope(),beforeMutation:()=>{if(runtime.run.status!=='waiting_approval')throw Error('不再是原费用待批');}},pending=allowAgentUnknownCost('run',true,opts);while(!runtime.queued)await Promise.resolve();mutate();const protectedValue=structuredClone(runtime.run);runtime.queued();await assert.rejects(pending);assert.deepEqual(runtime.run,protectedValue,'队列内竞态不得改授权、上限或版本');
 }
 runtime.hold=false;runtime.locked=false;runtime.running.clear();runtime.run=makeRun();runtime.board.activeId='board';await allowAgentUnknownCost('run',true);assert.equal(runtime.run.limits.allowUnknownCost,true,'旧二参调用兼容');
 console.log('PASS 原授权函数真实队列CAS：变版/切板/新running/新锁/取消拒绝且不改授权，上限不变');
}finally{delete globalThis.__feedCostQA;delete globalThis.__feedCostRuntime;await fs.rm(dir,{recursive:true,force:true});}
