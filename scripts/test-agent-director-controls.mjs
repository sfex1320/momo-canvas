import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__agentDirectorControls={project:{id:'p',nodeId:'d'},results:[],renders:0};
const mocks={
 'react':`export const useEffect=()=>{};export const useLayoutEffect=()=>{};export const useRef=x=>({current:x});export const useState=x=>[x,()=>{}];`,
 '../../core/stores/directorStore':`export const useDirector=Object.assign(f=>f({projects:[globalThis.__agentDirectorControls.project]}),{subscribe:()=>()=>{}});`,
 '../../core/stores/assetStore':`export const useAssets=Object.assign(f=>f({items:[]}),{subscribe:()=>()=>{}});`,
 '../../core/stores/boardStore':`export const useBoard={subscribe:()=>()=>{}};`,
 '../../core/agentRuntime/store':`export const useAgentRuns={subscribe:()=>()=>{}};`,
 '../../core/stores/comfyStore':`export const useComfy=f=>f({templates:[]});`,
 '../../core/stores/uiStore':`export const useUi={setState:()=>{}};`,
 '../../core/agentRuntime/directorBridge':`export const agentVideoTasks=r=>r.tasks;export const createAgentDirector=async()=>{};export const syncAgentDirectorBibleVersions=async()=>{throw Error('fixture unused bible sync')};export const assertAgentDirectorReady=()=>{if(globalThis.__agentDirectorControls.canceled)throw Error('已取消或输入变化，请重新审阅')};export const syncAgentDirector=async()=>globalThis.__agentDirectorControls.results;`,
 '../../core/agentRuntime/runtime':`export const startAgentFilmPost=async()=>{throw Error('fixture unused film post')};export const stopAgentFilmPost=()=>{throw Error('fixture unused stop post')};`,
 '../../core/directorDelivery':`export const isDirectorDeliveryCurrent=()=>false;export const renderManagedDirectorDelivery=async(p,pre,progress,id,signal,verify)=>{const q=globalThis.__agentDirectorControls;await q.onPrepare?.();verify?.();q.renders++;return {status:'current'}};`,
};
try{
 const built=await build({entryPoints:['src/modules/agent/AgentDirectorControls.tsx'],bundle:true,write:false,platform:'node',format:'cjs',loader:{'.md':'text'},logLevel:'silent',packages:'external',plugins:[{name:'界面端口隔离',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'ports'}:undefined);b.onLoad({filter:/.*/,namespace:'ports'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);
 const run={id:'r',applied:true,status:'succeeded',limits:{timeoutMs:10000},tasks:[{id:'shot',goal:'镜头',outputAssetIds:[]}],directorBinding:{projectId:'p',shots:[{taskId:'shot'}]}};
 const execute=async()=>{let execution;const root=m.exports.AgentDirectorControls({run,busy:false,act:fn=>{execution=fn()}});const buttons=[];const visit=x=>{if(Array.isArray(x))return x.forEach(visit);if(!x||typeof x!=='object')return;if(x.type==='button')buttons.push(x);visit(x.props?.children)};visit(root);const button=buttons.find(x=>x.props.children==='生成 / 更新成片');assert.ok(button);button.props.onClick();await execution};
 q.results=[{taskId:'shot',adopted:false}];await assert.rejects(execute(),/待审|审阅|采用/);assert.equal(q.renders,0,'导演手改使同步未采用时不得把旧镜头重新发布current');
 q.results=[];await assert.rejects(execute(),/待审|审阅|采用/);assert.equal(q.renders,0,'缺少绑定镜头同步结果时不得渲染');
 q.results=[{taskId:'shot',adopted:true}];q.canceled=true;await assert.rejects(execute(),/取消|审阅/);assert.equal(q.renders,0,'同步后取消应零渲染');
 q.canceled=false;q.onPrepare=()=>{q.canceled=true};await assert.rejects(execute(),/取消|审阅/);assert.equal(q.renders,0,'托管路径异步准备期间取消也应零渲染');
 q.canceled=false;q.onPrepare=undefined;await execute();assert.equal(q.renders,1);
 console.log('通过：Agent成片入口先核对全部绑定镜头采用结果，待审或缺失结果零渲染。');
}finally{delete globalThis.__agentDirectorControls;}
