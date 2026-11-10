/** 批量运行桥的状态与停止回归；真实计划/调度/账本，store 与 runFlow 为隔离桩。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w9/runtime'),out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/p18-w9/runtime-evidence');
await mkdir(cache,{recursive:true});await mkdir(out,{recursive:true});for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;
const q=globalThis.__batchRuntime={};let serial=0;
const modules={
 'stores/boardStore':`const q=globalThis.__batchRuntime;export const useBoard={getState:()=>q.board,subscribe:fn=>{q.listeners.add(fn);return()=>q.listeners.delete(fn)}};export const defaultData=()=>({status:'idle',preset:'balanced',target:'4k',tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'});`,
 'stores/assetStore':`export const useAssets={getState:()=>globalThis.__batchRuntime.assets};`,
 'stores/uiStore':`export const useUi={getState:()=>globalThis.__batchRuntime.ui};export const pushError=(...args)=>globalThis.__batchRuntime.errors.push(args);`,
 runner:`export const runFlow=(...args)=>globalThis.__batchRuntime.run(...args);`,
 utils:`export const uid=()=>String(globalThis.__batchRuntime.id());export const isTauri=true;export const errMsg=e=>e instanceof Error?e.message:String(e);`,
};
const bundle=await build({stdin:{contents:'export * from "./src/core/enhanceBatchRuntime";export * from "./src/core/runControl";',resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'batch-runtime-isolation',setup(b){b.onResolve({filter:/^\.\/(runner|stores\/boardStore|stores\/assetStore|stores\/uiStore|utils)$/},args=>({path:args.path.slice(2),namespace:'batch-stub'}));b.onLoad({filter:/.*/,namespace:'batch-stub'},args=>({contents:modules[args.path],loader:'js'}));}}]});
const mod={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);const r=mod.exports,checks=[];
async function test(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
function setup(){
 q.id=()=>++serial;q.listeners=new Set();q.errors=[];q.notices=[];q.calls=[];
 const nodes=Array.from({length:3},(_,i)=>({id:'source-'+i,type:'image',position:{x:0,y:i*500},measured:{width:300,height:250},data:{src:'image-'+i,status:'done'}}));
 q.board={loaded:true,activeId:'qa',nodes,edges:[],boards:{qa:{nodes,edges:[]}},archived:{},insertFragment:(nodes,edges)=>{q.board.nodes.push(...nodes);q.board.edges.push(...edges);},updateData:(id,patch)=>{const n=q.board.nodes.find(n=>n.id===id);if(n)n.data={...n.data,...patch};for(const fn of q.listeners)fn(q.board);}};
 q.assets={items:[],patchItem:()=>{}};q.ui={toast:(...args)=>q.notices.push(args),navigateRun:()=>{}};
 r.configureRunTaskContext(()=>({scope:'global'}));r.configureRunTaskNotifications({isViewing:()=>false,onComplete:()=>{}});r.useRunTasks.setState({tasks:{},recent:[]});
 q.run=async(id,signal,guard)=>{guard.beforeNode(id);q.calls.push(id);signal.throwIfAborted();q.board.updateData(id,{status:'done',result:'result-'+id});return true;};
 return {boardId:'qa',sources:nodes.map(n=>({sourceId:n.id,src:n.data.src})),settings:{engine:'local',target:'4k'},runImmediately:true};
}
await test('整批停止区分正在处理和从未启动的节点',async()=>{
 const input=setup();let begin;const started=new Promise(resolve=>begin=resolve);
 q.run=async(id,signal)=>{q.calls.push(id);q.board.updateData(id,{status:'running'});begin();await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));q.board.updateData(id,{status:'idle',progress:'已取消'});return false;};
 const {done,plan}=r.createEnhanceBatch(input);await started;r.abortAll();const result=await done;
 assert.equal(result.cancelled,3);assert.equal(q.calls.length,1);
 assert.equal(q.board.nodes.filter(n=>n.data.progress?.includes('尚未运行')).length,2);
 assert.equal(q.board.nodes.find(n=>n.id===plan.jobs[0].nodeId).data.progress,'已取消');assert.equal(Object.keys(r.useRunTasks.getState().tasks).length,0);
});
await test('一张预算或运行失败不拦整批，失败原因留在节点和完成通知',async()=>{
 const input=setup();const run=q.run;q.run=async(id,...args)=>{if(q.calls.length===0){q.calls.push(id);throw Error('本张超出日预算');}return run(id,...args);};
 const {done,plan}=r.createEnhanceBatch(input);const result=await done;assert.equal(result.succeeded,2);assert.equal(result.failed,1);assert.equal(q.board.nodes.find(n=>n.id===plan.jobs[0].nodeId).data.error,'本张超出日预算');assert.match(q.notices.at(-1)[0],/成功 2，失败 1/);assert.equal(q.notices.at(-1)[2].label,'查看首个失败');
});
await test('输入在创建前变化时不插入任何节点；排队变化时只失败本张',async()=>{
 const input=setup();q.board.nodes[0].data.src='changed';assert.throws(()=>r.createEnhanceBatch(input),/图片已变化/);assert.equal(q.board.nodes.length,3);
 const next=setup(),run=q.run;q.run=async(id,...args)=>{const result=await run(id,...args);if(q.calls.length===1)q.board.nodes.find(n=>n.id==='source-1').data.src='changed';return result;};
 const {done}=r.createEnhanceBatch(next);const result=await done;assert.equal(result.succeeded,2);assert.equal(result.failed,1);assert.equal(q.calls.length,2);assert.match(result.errors[0].message,/原图片已变化/);
});
await test('上游需要重跑时禁止触发生成，只给本张写失败原因',async()=>{
 const input=setup();q.run=async(id,signal,guard)=>{guard.beforeNode('source-0');throw Error('不应执行到这里');};const {done}=r.createEnhanceBatch(input);const result=await done;assert.equal(result.failed,3);assert.ok(result.errors.every(e=>e.message.includes('未重新生成上游')));assert.ok(q.board.nodes.filter(n=>n.id.startsWith('source-')).every(n=>n.data.status==='done'));
});
await writeFile(join(out,'runtime.json'),JSON.stringify({checks,passed:checks.length,exitCode:0},null,2));
