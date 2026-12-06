const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync, withAgentReactMock, withAgentFlowMock } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=resolve(process.argv[2]??agentEvidenceDir('design-delivery-lifecycle'));await mkdir(out,{recursive:true});
const fixture=JSON.parse(await readAgentFixture('work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json','utf8'));
const q={};globalThis.__designLifecycleQA=q;
const ports = {
  "../../core/stores/boardSelectors": "export const useBoardContentNodes=()=>globalThis.__designLifecycleQA.board.nodes;",
  "../../ui/Thumb": "export const Thumb=()=>null;",
 react:'export default {useSyncExternalStore:(_subscribe,getSnapshot)=>getSnapshot(),useDebugValue:()=>{}};export const useMemo=fn=>fn();export const useRef=value=>({current:value});export const useState=value=>[value,()=>{}];export const useEffect=fn=>globalThis.__designLifecycleQA.cleanups.push(fn());',
 'react/jsx-runtime':'export const jsx=(type,props,key)=>({type,props,key});export const jsxs=jsx;export const Fragment="fragment";',
 '@xyflow/react':'export const useReactFlow=()=>({fitView:async()=>{}});',
 '../../core/stores/boardStore':'const q=globalThis.__designLifecycleQA;export const useBoard=Object.assign(fn=>fn(q.board),{getState:()=>q.board,subscribe:fn=>{q.boardListeners.add(fn);return()=>q.boardListeners.delete(fn);}});',
 '../../core/stores/agentStore':'const q=globalThis.__designLifecycleQA;export const useAgent=Object.assign(fn=>fn(q.agent),{getState:()=>q.agent,subscribe:fn=>{q.agentListeners.add(fn);return()=>q.agentListeners.delete(fn);}});',
 '../../core/agentRuntime/store':'const q=globalThis.__designLifecycleQA;export const useAgentRuns=Object.assign(fn=>fn({runs:[q.run],loaded:true}),{getState:()=>({runs:[q.run],loaded:true})});export const getAgentRun=()=>q.run;export const loadAgentRuns=async()=>{};',
 '../../core/agentRuntime/runtime':'export const allowAgentUnknownCost=async()=>{},answerAgentGoal=async()=>{},stopAgentRun=async()=>{},retryAgentGoalPlanning=async()=>{};export const recoverAgentCodexTask=async()=>{throw Error("禁止真实恢复")};',
 '../../core/agentRuntime/canvasBridge':'export const materializeAgentCanvasRun=async()=>{throw Error("不应重新落图")};export const executeAgentCanvasRun=async()=>{throw Error("CPU继续不应进入模型执行")};',
 '../../core/agentRuntime/models':'export const safeAgentText=s=>String(s);',
 '../../ui/icons':'export const IcLoading=()=>null;',
 '../../core/agentRuntime/designDelivery':`export async function renderAgentDesignDeliveries(id,options){const q=globalThis.__designLifecycleQA;q.signal=options.signal;q.started();await q.hold;try{options.signal.throwIfAborted();}finally{q.finished();}}`,
};
for(const [file,name] of [['assetReplacement','hasPendingAgentAssetReplacement'],['inputRebind','hasPendingAgentInputRebind'],['seedUpdate','hasPendingAgentSeedUpdate'],['imageSizeUpdate','hasPendingAgentImageSizeUpdate'],['videoDurationUpdate','hasPendingAgentVideoDurationUpdate'],['groupInputs','hasPendingAgentGroupInput']])ports['../../core/agentRuntime/'+file]=`export const ${name}=()=>false;`;
ports.react = withAgentReactMock(ports.react);
ports['@xyflow/react'] = withAgentFlowMock(ports['@xyflow/react']);
ports['../../core/agentRuntime/runtime'] += 'export const decideAgentRunCallLimit=async()=>{throw Error("本交付专项禁止变更请求次数")};';
ports['../../core/codexBridge']='export const codexOriginalTasks=async()=>{throw Error("禁止读取用户回执")};';
ports['../../core/agentRuntime/goalSupervisorHost']='export const isAgentGoalSupervisionRunning=()=>false;export const answerAgentPersistentGoal=async()=>{throw Error("本专项不补答总控")};export const continueAgentGoalSupervision=answerAgentPersistentGoal,resumeAgentPersistentGoal=answerAgentPersistentGoal;';
const source=await readFile('src/modules/agent/AgentRunFeed.tsx','utf8');const bundle=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:source+'\nexport {RunMessage};',sourcefile:'AgentRunFeed.tsx',resolveDir:resolve('src/modules/agent'),loader:'tsx'},jsx:'automatic',bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'实际任务卡，隔离React宿主及原生IO端口',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(ports,a.path)?{path:a.path,namespace:'qa'}:a.path.endsWith('.css')?{path:a.path,namespace:'empty'}:undefined);b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:ports[a.path],loader:'js'}));b.onLoad({filter:/.*/,namespace:'empty'},()=>({contents:'',loader:'js'}));}}]});const file=join(out,'actual-feed.cjs');await writeFile(file,bundle.outputFiles[0].contents);const m=require(file);
function buttons(tree){if(!tree||typeof tree!=='object')return[];if(Array.isArray(tree))return tree.flatMap(buttons);return [...(tree.type==='button'?[tree]:[]),...buttons(tree.props?.children)];}
function reset(){for(const k of Object.keys(q))delete q[k];q.run=structuredClone(fixture.runs[0]);q.board={loaded:true,activeId:q.run.boardId,nodes:structuredClone(fixture.nodes),edges:structuredClone(fixture.edges)};q.agent={running:false,conversationId:'same'};q.cleanups=[];q.boardListeners=new Set();q.agentListeners=new Set();q.hold=new Promise(r=>q.release=r);q.startedPromise=new Promise(r=>q.started=r);q.finishedPromise=new Promise(r=>q.finished=r);}
async function start(){const tree=m.RunMessage({run:q.run,unavailable:false});const button=buttons(tree).find(b=>b.props.children==='继续交付');assert(button&&!button.props.disabled);button.props.onClick();await q.startedPromise;}
const checks=[];async function check(name,fn){reset();try{await fn();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.message});console.error('FAIL '+name+': '+e.message);}finally{q.release?.();if(q.signal)await q.finishedPromise;for(const cleanup of q.cleanups)cleanup?.();}}
await check('自身发布使卡片转入历史，卸载不能中止尚在复核的CPU交付',async()=>{await start();const d=q.run.designBinding.deliveries.find(d=>d.version===2);d.status='current';q.run.designBinding.current.wide16=d.id;for(const cleanup of q.cleanups)cleanup?.();assert.equal(q.signal.aborted,false,'自身列表移动不应取消发布');q.release();await q.finishedPromise;});
await check('用户切画布时仍及时取消原CPU交付',async()=>{await start();q.board.activeId='other';for(const listener of q.boardListeners)listener();assert.equal(q.signal.aborted,true);q.release();await q.finishedPromise;});
await check('用户切对话时仍及时取消原CPU交付',async()=>{await start();q.agent.conversationId='other';for(const listener of q.agentListeners)listener();assert.equal(q.signal.aborted,true);q.release();await q.finishedPromise;});
await writeFile(join(out,'result.json'),JSON.stringify({checks,newModelCalls:0,scope:'实际RunMessage事件与生命周期，React宿主/原生IO隔离；不冒充原生验收'},null,2));if(checks.some(c=>!c.passed))process.exitCode=1;
