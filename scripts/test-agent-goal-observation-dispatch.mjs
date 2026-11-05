// 真实只读夹具、真实能力校验/信封/总控/证明；仅隔离Store、文件、模型与所有权边界。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath='G:/Project/momo智能画布/work/agent-runs/20261102-m1-resume/fixtures/m1-arrange-unknown-20261103.json',bytes=await fs.readFile(fixturePath),hash=b=>createHash('sha256').update(b).digest('hex');
const expectedHash='c79608c93686c694abe7ca8fe16ce44a615ab6e1f1a5713233d2d008d01efc56';assert.equal(hash(bytes),expectedHash);
const fixture=JSON.parse(bytes),original=structuredClone(fixture),badTool=fixture.run.goalSupervisor.toolReceipts.at(-1),signal=new AbortController().signal;
let network=0;const oldFetch=globalThis.fetch;globalThis.fetch=()=>{network++;throw Error('禁止网络');};
const mocks={
 store:`export const getAgentRun=()=>globalThis.__validate.run;export const loadAgentRuns=async()=>{};export const changeAgentRun=async(id,fn)=>globalThis.__validate.change(fn);export const useAgentRuns={getState:()=>({runs:[globalThis.__validate.run]})};`,
 models:`export {agentFingerprint} from './src/core/agentRuntime/fingerprint.ts';export const exactAgentModel=()=>globalThis.__validate.card;export const agentModelsSignature=()=>globalThis.__validate.globalSignature;export const agentModelRegistry=()=>[{key:globalThis.__validate.run.goalSupervisor.modelKey,role:'chat'}];export const agentPlanningModelContext=()=>({});export const safeAgentText=(s,n)=>String(s).slice(0,n);`,
 modelsSignature:`export const agentModelsSignature=()=>globalThis.__validate.globalSignature;`,
 settingsStore:`export const useSettings={getState:()=>({settings:globalThis.__validate.settings})};export const resolveModelCard=()=>globalThis.__validate.card;`,
 comfyStore:`export const useComfy={getState:()=>({loaded:true,templates:globalThis.__validate.templates})};`,
 boardStore:`export const useBoard={getState:()=>globalThis.__validate.board};`,
 agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__validate.conversationId})};`,
 assetStore:`export const useAssets={getState:()=>({loaded:true,items:fixtureAssets(),trash:[]})};function fixtureAssets(){return globalThis.__validate.assets}`,
 skillStore:`export const useSkills={getState:()=>({skills:[]})};`,
 bridge:`export const agentTaskNode=(r,t)=>globalThis.__validate.board.nodes.find(n=>n.id===t.nodeId);export const agentTaskSignature=(r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.outputFingerprint;`,
 assetFiles:`export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error('禁止文件运输')};export const assetToDataUrl=fetchBytes;export const assetUrl=p=>p;`,
 llm:`export const chatStream=async()=>{throw Error('禁止模型请求')};`,
 pricing:`export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,
 budget:`export const budgetGate=()=>{throw Error('禁止费用请求')};`,
 runControl:`export const trackRunCommand=async(_l,_s,fn)=>fn();`,
 runtime:`export async function withAgentGoalRunOwnership(id,s,fn){s.throwIfAborted();const h=globalThis.__validate;h.beforeOwner?.();h.owners++;try{return await fn(s)}finally{h.owners--}};export const appendAgentGoalTasks=async()=>{throw Error('禁止改任务')};export const reworkAgentGoalTask=appendAgentGoalTasks;export const startAgentGoalBatch=appendAgentGoalTasks;`,
};
const built=await build({stdin:{resolveDir:root,contents:[...['goalSupervisorHost','goalSupervisor','goalPreflight','goalResume','goalPlan','localExecutionScope','workbenchTools'].map(n=>`export * from './src/core/agentRuntime/${n}.ts';`),"export * from './src/core/capability/index.ts';"].join('\n')},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'禁网边界',setup(b){b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'boundary'};if(a.kind==='dynamic-import'&&name!=='runtime')return{path:a.path,external:true};});b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:root}));}}]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
function reset(){
 const run=structuredClone(fixture.run),scope=run.localExecutionScope,[id,model]=scope.chat.key.split('::');
 const h=globalThis.__validate={run,globalSignature:'当前无关全局签名',card:{id,model,protocol:'ollama',baseUrl:scope.chat.origin},settings:{comfy:{host:scope.comfy.host}},templates:scope.comfy.templates.map(t=>structuredClone(t.template)),board:{...structuredClone(fixture.board),loaded:true,activeId:run.boardId},conversationId:run.conversationId,assets:structuredClone(fixture.assets),owners:0,saves:0,runs:0,confirms:0};
 h.change=async fn=>{h.beforeChange?.();const before=structuredClone(h.run),next=fn(structuredClone(h.run));api.assertAgentGoalTransition(before.goalSupervisor,next.goalSupervisor);api.validateAgentGoalRun(next);if(JSON.stringify(next)!==JSON.stringify(h.run))h.saves++;h.run=next;};
 const [def]=api.createAgentWorkbenchTools({peek:()=>{throw Error('禁止执行布局')},read:()=>{throw Error('禁止读取布局')},apply:()=>{throw Error('禁止写布局')}});api.registerCapability(def);h.def=def;return h;
}
const h=reset(), proof=await api.reconcileAgentGoalToolValidationPreflight(h.run.id,badTool.id);
assert.equal(api.isAgentGoalToolReceiptProvenNotDispatched(h.run,badTool),true);
const originalRun=structuredClone(h.run),ports=api.createAgentGoalSupervisorPorts(h.run.id,10000);
const view=ports.observation(h.run),item=view.tools.find(r=>r.id===badTool.id);
assert.deepEqual(item.dispatch,{state:'not-dispatched',source:proof.source,error:proof.error,proofId:proof.id});
assert.equal(item.status,'unknown');assert.deepEqual(h.run,originalRun);
assert.match(view.toolDispatchProtocol,/不要询问用户其状态/);
assert(JSON.stringify(view).length<60000,'夹具观察不得超过现有上下文上限');
const nonlocal=structuredClone(h.run);delete nonlocal.localExecutionScope;h.run=nonlocal;
assert.equal(api.isAgentGoalToolReceiptProvenNotDispatched(nonlocal,badTool),true);
assert.deepEqual(ports.observation(nonlocal).tools.find(r=>r.id===badTool.id).dispatch,item.dispatch);
const clean=structuredClone(originalRun);delete clean.goalSupervisor.toolPreflightReconciliations;
const rows=[{...structuredClone(badTool),id:'unproven'}, {...structuredClone(badTool),id:'done',status:'done',result:{kind:'done',text:'完成'}}, {...structuredClone(badTool),id:'blocked',status:'blocked',result:{kind:'blocked',reason:'拒绝'}}];
clean.goalSupervisor.toolReceipts=[{...structuredClone(badTool),id:'outside'},{...structuredClone(badTool),id:'inside'},...rows];h.run=clean;
const before=structuredClone(clean),observed=ports.observation(clean);
assert.deepEqual(observed.tools,clean.goalSupervisor.toolReceipts.slice(-4));assert.deepEqual(clean,before);
assert.equal(network,0);assert.deepEqual(fixture,original);assert.equal(hash(await fs.readFile(fixturePath)),expectedHash);
globalThis.fetch=oldFetch;console.log('PASS 真实证明与Host投影、非本地范围、无证明及其他状态、窗口、压缩、原账本与禁网：10项');

