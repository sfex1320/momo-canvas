const { withAgentSignatureMock, loadAgentTestModule } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实ready命令、Runtime、撤回与Store；仅隔离模型/运输及总控后续决策。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),require=createRequire(import.meta.url),ts=require('typescript'),{build,transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json"),bytes=await readAgentFixture(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(bytes),'b93c276bb8469d589cc8a44f8e17184af1768e321a688f5bd90b36c8040ace82');
const fixture=JSON.parse(bytes),original=structuredClone(fixture),q=globalThis.__readyLanding={};let passed=0,failed=0,network=0;
const oldFetch=globalThis.fetch;globalThis.fetch=()=>{network++;throw Error('禁止网络/模型');};
const mocks=withAgentSignatureMock({
 models:`export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export const agentModelsSignature=()=>globalThis.__readyLanding.signature;export const exactAgentModel=()=>({id:'test',model:'test',protocol:'ollama'});export const agentModelRegistry=()=>[];export const safeAgentText=(s,n=12000)=>String(s).slice(0,n);`,
 modelsSignature:`export const agentModelsSignature=()=>globalThis.__readyLanding.signature;`,
 boardStore:`export const useBoard={getState:()=>globalThis.__readyLanding.board};`,
 assetStore:`export const useAssets={getState:()=>globalThis.__readyLanding.assets};`,
 settingsStore:`export const useSettings={getState:()=>({settings:{}})};export const resolveModelCard=()=>{throw Error('禁止真实选模')};`,
 comfyStore:`export const useComfy={getState:()=>({loaded:true,templates:[]})};`,
 skillStore:`export const useSkills={getState:()=>({skills:[]})};`,
 assetFiles:`export const localAssetPath=p=>p;export const assetUrl=p=>p;export const fetchBytes=()=>{throw Error('禁止运输')};`,
 utils:`export const parseJsonLoose=JSON.parse;export const isTauri=false;export const errMsg=String;export const uid=()=>crypto.randomUUID();export const hashDataUrl=()=>{throw Error('禁止读取媒体')};`,
 comfy:`export const buildImageEntries=()=>{throw Error('禁止Comfy请求')};export const resolveComfyVariantId=()=>undefined;export const effectiveParams=()=>[];export const extractAndPruneVariant=()=>{throw Error('禁止Comfy请求')};`,
 llm:`export const chatStream=()=>{throw Error('禁止模型请求')};`,
 localGgufStore:`export const useLocalGguf={getState:()=>({models:[]})};`,
 pricing:`export const unitPriceFor=()=>({});export const estimateCost=()=>0;`,
 persist:`export const loadJSON=()=>{throw Error('禁止文件读取')};export const loadJSONChecked=async()=>({ok:true,value:[]});export const saveJSON=async(f,k,v)=>{globalThis.__readyLanding.disk[f]=structuredClone(v)};`,
 bridge:`export const agentTaskNode=(r,t)=>globalThis.__readyLanding.node(r,t);export const agentTaskSignature=(r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.outputFingerprint;`,
});
const entries=['multiStepPolicy','derivedTask','appendLanding','store','canvasRunCommands','plan','content','taskDisposition','localExecutionScope','executionScope'];
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,contents:entries.map(n=>`export * from './src/core/agentRuntime/${n}';`).join('\n')+"\nexport {agentFingerprint} from './src/core/agentRuntime/fingerprint';"},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'隔离外部边界',setup(b){b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'boundary'};});b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:root}));}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
await api.loadAgentRuns();
async function functions(file,names,env){
 const source=await fs.readFile(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
 const rows=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>names.includes(d.name.getText(ast))));
 assert.equal(rows.length,names.length,'必须提取完整生产入口');
 const code=await transform(rows.map(n=>n.getText(ast)).join('\n').replaceAll('await import("./goalSupervisorHost")','__goalHost')+'\nmodule.exports={'+names.join(',')+'};',{loader:'ts',format:'cjs'}),m={exports:{}};
 new Function('module',...Object.keys(env),code.code)(m,...Object.values(env));return m.exports;
}
const boardPort={getState:()=>q.board,subscribe:()=>()=>{}},assetPort={getState:()=>q.assets};
const bridge=await functions('src/core/agentRuntime/bridge.ts',['agentTaskNode'],{...api,useBoard:boardPort,assertAgentTextModelSelection:()=>{},agentModelsSignature:()=>q.signature});q.node=bridge.agentTaskNode;
const locks=new Set(),running=new Map(),boardLocks=new Map(),controllers=new Map();
const owned=()=>{assert.equal(boardLocks.get(q.run.boardId),q.run.id);assert(controllers.has(q.run.id),'沿用原执行controller');};
const callLimitDeps={...await loadAgentTestModule('src/core/agentRuntime/callLimits.ts'),...await loadAgentTestModule('src/core/agentRuntime/callLimitEstimate.ts')};
const env={...api,...callLimitDeps,...bridge,locks,running,boardLocks,controllers,useBoard:boardPort,useAssets:assetPort,
 assertAgentBoardInputReady:boardId=>{if(boardLocks.has(boardId))throw Error('本画布任务正在更新，请等待结束');},
 changeAgentRun:async(id,fn)=>{owned();q.beforeChange?.();q.beforeChange=undefined;await api.changeAgentRun(id,r=>{assert(running.has(id),'原run执行所有权');return fn(r);});q.run=api.getAgentRun(id);q.writes++;},
 verifyAgentTaskInputBinding:async()=>{q.inputChecks++;},
 agentTaskSignature:(_r,t)=>t.inputSignature,agentTaskOutputFingerprint:(_r,t)=>t.outputFingerprint,
 agentTaskConfiguration:(r,t)=>bridge.agentTaskNode(r,t).data,
 scheduleAgentRun:async()=>{owned();q.batches++;},syncBoundDirector:async()=>{},publishAgentQuality:()=>{},
 __goalHost:{continueAgentGoalSupervision:async(id,signal)=>{owned();assert.equal(id,q.run.id);assert.equal(signal,controllers.get(id).signal);signal.throwIfAborted();q.continues++;q.atContinue=structuredClone(api.getAgentRun(id));}},
};
const runtime=await functions('src/core/agentRuntime/runtime.ts',['startAgentRun','startScopedAgentRun','start'],env);
const commands=api.createAgentCanvasRunCommands({getRun:api.getAgentRun,getBoard:()=>q.board,fingerprint:api.agentFingerprint,modelSignature:()=>q.signature,beforeOriginal:async()=>{},executeOriginal:(id,taskId,check)=>runtime.startAgentRun(id,taskId,check)});
const canvas=await functions('src/core/agentRuntime/canvasBridge.ts',['applyReviewedRun','executeAgentCanvasRun'],{loadAgentRuns:api.loadAgentRuns,getAgentRun:api.getAgentRun,runCommands:commands});
function reset(){
 q.run=structuredClone(fixture.run);q.board={...structuredClone(fixture.board),activeId:q.run.boardId,loaded:true,boards:{[q.run.boardId]:{}}};q.assets={loaded:true,items:[],trash:[]};q.disk={};q.signature=q.run.modelsSignature;q.writes=0;q.batches=0;q.continues=0;q.inputChecks=0;q.beforeChange=undefined;q.atContinue=undefined;
 api.useAgentRuns.setState({runs:[q.run],loaded:true});assert.equal(q.run.goalSupervisor.phase,'ready');return q.run;
}
const execute=()=>canvas.executeAgentCanvasRun(q.run.id,q.run.revision);
const withdrawalMessage='未创建任何节点，已撤回本次续批意图（script_body、key_scene_image）；总控可重新决定；原任务、产物与预算不变';
async function test(name,fn){try{reset();await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+'\n'+e.stack);}finally{assert.equal(locks.size,0);assert.equal(running.size,0);assert.equal(boardLocks.size,0);assert.equal(controllers.size,0);}}
await test('真实ready入口原子撤回两项、保留成功任务与画布、原锁内只继续总控',async()=>{
 const before=structuredClone(q.run),board=structuredClone(q.board),assets=structuredClone(q.assets);
 assert.throws(()=>bridge.agentTaskNode(q.run,q.run.tasks[2]),/任务节点已删除、撤销或类型变化/);
 await execute();assert.deepEqual(q.run.tasks,before.tasks.slice(0,2));assert.deepEqual(q.board,board);assert.deepEqual(q.assets,assets);
 assert.equal(q.run.events.length,before.events.length+1);assert.equal(q.run.events.at(-1).type,'reconcile');assert.equal(q.run.events.at(-1).message,withdrawalMessage);assert(api.isAgentUnlandedAppendWithdrawal(before,q.run));
 assert.deepEqual({...q.run,tasks:before.tasks,events:before.events,updatedAt:before.updatedAt},before);
 assert.deepEqual(q.atContinue,q.run);assert.equal(q.writes,1);assert.equal(q.continues,1);assert.equal(q.batches,0);assert.equal(q.inputChecks,0);
 assert.deepEqual(q.disk['agent-runtime.json'],[q.run]);
});
for(const [name,mutate]of[
 ['画布存在其中一项nodeId',r=>q.board.nodes.push({id:r.tasks[2].nodeId,type:r.tasks[2].kind,data:{},position:{x:0,y:0}})],
 ['contextSignatures引用nodeId',r=>r.contextSignatures[r.tasks[2].nodeId]='曾落图'],
 ['回收站资产引用nodeId',r=>q.assets.trash.push({id:'trash',nodeId:r.tasks[2].nodeId,deletedAt:1})],
 ['现有资产引用任务',r=>q.assets.items.push({id:'asset',agentRun:{runId:r.id,taskId:r.tasks[2].id}})],
 ['其他run引用nodeId',r=>api.useAgentRuns.setState({runs:[r,{id:'peer',boardId:'other',tasks:[{nodeId:r.tasks[2].nodeId}]}]})],
 ['图库未加载',()=>q.assets.loaded=false],
 ['旧任务节点缺失',()=>q.board.nodes=q.board.nodes.filter(n=>n.id!==q.run.tasks[0].nodeId)],
 ['已有任务attempt',r=>r.tasks[2].attempts.push({id:'attempt',status:'failed',signature:'s',estimatedCost:0})],
])await test('证据不足：'+name+'保留原节点错误及完整账本',async()=>{
 mutate(q.run);const before=structuredClone(api.useAgentRuns.getState().runs),board=structuredClone(q.board),assets=structuredClone(q.assets);
 await assert.rejects(execute(),/^Error: 任务节点已删除、撤销或类型变化，请恢复原节点或重新规划$/);
 assert.deepEqual(api.useAgentRuns.getState().runs,before);assert.deepEqual(q.board,board);assert.deepEqual(q.assets,assets);assert.equal(q.writes,0);assert.deepEqual(q.disk,{});assert.equal(q.continues,0);assert.equal(q.batches,0);
});
for(const disabled of [false,undefined])await test('非持久目标'+String(disabled)+'保留原执行错误及账本',async()=>{
 if(disabled===undefined)delete q.run.goalSupervisor;else q.run.goalSupervisor.enabled=false;
 const before=structuredClone(q.run);await assert.rejects(execute(),/任务节点已删除、撤销或类型变化/);assert.deepEqual(api.getAgentRun(q.run.id),before);assert.equal(q.writes,0);assert.equal(q.continues,0);
});
await test('撤回后仍有有效待办，沿原命令校验进入原执行器',async()=>{
 q.run.tasks[1].status='pending';const old=structuredClone(q.run),board=structuredClone(q.board);
 await execute();assert.equal(q.run.tasks.length,2);assert.deepEqual(q.run.events.at(-1).message,withdrawalMessage);assert.equal(q.batches,1);assert.equal(q.continues,1);assert.equal(q.inputChecks,1);assert(q.run.authorization);assert.deepEqual(q.run.tasks[0].attempts,old.tasks[0].attempts);assert.deepEqual(q.board,board);
});
await test('撤回后phase非ready仍走原执行器',async()=>{
 q.run.goalSupervisor.phase='executing';await execute();assert.equal(q.run.tasks.length,2);assert.equal(q.batches,1);assert.equal(q.inputChecks,1);assert.equal(q.continues,1);
});
await test('保存排队期间新增回收站证据，重新核验拒绝撤回且账本不变',async()=>{
 const before=structuredClone(q.run);q.beforeChange=()=>q.assets.trash.push({id:'late-trash',nodeId:q.run.tasks[2].nodeId,deletedAt:1});
 await assert.rejects(execute(),/任务节点已删除、撤销或类型变化/);assert.deepEqual(api.getAgentRun(q.run.id),before);assert.equal(q.writes,0);assert.deepEqual(q.disk,{});assert.equal(q.batches,0);assert.equal(q.continues,0);
});
for(const [name,mutate]of[
 ['目标',()=>q.run.goal+='用户新要求'],
 ['模型',()=>q.signature='用户新模型'],
 ['画布正文',()=>q.board.nodes[0].data.result='用户新稿'],
])await test('撤回后的'+name+'编辑仍被原命令CAS拒绝',async()=>{
 await assert.rejects(canvas.executeAgentCanvasRun(q.run.id,q.run.revision,undefined,()=>{if(q.writes===1)mutate();}),/已有新编辑/);
 assert.equal(q.run.tasks.length,2);assert.equal(q.run.events.at(-1).message,withdrawalMessage);assert.equal(q.batches,0);assert.equal(q.continues,0);
});
await test('有并发画布执行锁则不撤回、不写账本',async()=>{
 const before=structuredClone(q.run);boardLocks.set(q.run.boardId,'other-owner');try{await assert.rejects(execute(),/正在更新/);assert.deepEqual(q.run,before);assert.equal(q.writes,0);}finally{boardLocks.clear();}
});
await test('过期revision不撤回',async()=>{
 const before=structuredClone(q.run);await assert.rejects(canvas.executeAgentCanvasRun(q.run.id,q.run.revision-1),/原计划已更新/);assert.deepEqual(q.run,before);assert.equal(q.writes,0);
});
await test('原命令拒绝额外账本编辑，不能借撤回接纳新目标',async()=>{
 const request=commands.prepare(q.run.id,'executeNodes');q.run.goal+='用户新要求';const before=structuredClone(q.run);
 await assert.rejects(commands.apply(request),/已有新编辑/);assert.deepEqual(q.run,before);assert.equal(q.writes,0);
});
await test('非持久目标合法任务仍进入原执行器且不启动总控',async()=>{
 delete q.run.goalSupervisor;delete q.run.goalLifecycle;q.run.tasks=q.run.tasks.slice(0,2);await execute();assert.equal(q.batches,1);assert.equal(q.continues,0);assert.equal(q.writes,1);assert.equal(q.run.tasks.length,2);
});
await test('夹具内存、磁盘SHA及零网络',async()=>{assert.deepEqual(fixture,original);assert.equal(hash(await readAgentFixture(fixturePath)),hash(bytes));assert.equal(network,0);});
globalThis.fetch=oldFetch;delete globalThis.__readyLanding;
console.log(JSON.stringify({passed,failed,network,fixtureHash:hash(bytes)}));process.exitCode=failed?1:0;
