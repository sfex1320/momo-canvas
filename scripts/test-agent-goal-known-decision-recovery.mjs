const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际恢复函数/显式继续Host；复用原生7真实已落盘记录，仅隔离模型和原生边界。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const native=JSON.parse(await readAgentFixture(resolve(process.env.AGENT_KNOWN_DECISION_FIXTURE??'work/agent-runs/20261027-autonomy-native-acceptance/native-7-durable-run.json'),'utf8'));
assert.equal(native.id,'agent_7aL-hRFWCwtK0K');assert.equal(native.goalSupervisor.phase,'supervising');assert.equal(native.goalSupervisor.receipts.at(-1).status,'accepted');assert.equal(JSON.parse(native.goalSupervisor.receipts.at(-1).responseText).action,'rework');
const modules=withAgentSignatureMock({
 models:`export const exactAgentModel=()=>({id:'w5gKFyrb',model:'qwen3.5:9b',protocol:'ollama'});export const agentModelsSignature=()=>globalThis.__known.originalSignature;export const agentModelRegistry=()=>{const r=globalThis.__known.run,keys=[{key:r.goalSupervisor.modelKey,role:'chat'},...r.tasks.filter(t=>t.data?.modelId).map(t=>({key:t.data.modelId,role:t.kind==='imageGen'?'image':t.kind==='videoGen'?'video':'chat'}))];return keys.filter((r,i,a)=>a.findIndex(v=>v.key===r.key&&v.role===r.role)===i).map(r=>({...r,protocol:'ollama',local:true}));};export const agentPlanningModelContext=x=>({models:x});export const safeAgentText=(v,n=60000)=>String(v).slice(0,n);export const agentFingerprint=v=>JSON.stringify(v);`,
 store:`export const loadAgentRuns=async()=>{};export const getAgentRun=id=>{if(id!==globalThis.__known.run.id)throw Error('原run缺失');return globalThis.__known.run};export const changeAgentRun=async(id,fn)=>{const h=globalThis.__known;if(h.abortOnChange){h.abortOnChange=false;h.privateController.abort(Error('原所有权已取消'));}h.run=fn(structuredClone(h.run));};`,
 boardStore:`export const useBoard={getState:()=>({loaded:true,activeId:globalThis.__known.boardId,nodes:globalThis.__known.nodes,edges:[]})};`,
 agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__known.conversationId,running:false})};`,
 assetStore:`export const useAssets={getState:()=>({loaded:true,items:[]})};`,skillStore:`export const useSkills={getState:()=>({skills:[]})};`,comfyStore:`export const useComfy={getState:()=>({templates:[]})};`,
 bridge:`export const agentTaskNode=(r,t)=>globalThis.__known.nodes.find(n=>n.id===t.nodeId);export const agentTaskSignature=(r,t)=>agentTaskNode(r,t).data.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>agentTaskNode(r,t).data.fp;`,
 content:completeAgentMockExports(`export const agentEffectiveGoal=r=>r.goal;export const agentContentPolicy=source=>({version:1,source,referenceAssetIds:[]});`,[{name:"agentTextExplanationContract",source:"export {agentTextExplanationContract} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/agentRuntime/content.ts?agent-test-real")+";"},{name:"agentTextContract",source:"export {agentTextContract} from "+JSON.stringify(process.cwd().replaceAll("\\","/")+"/src/core/agentRuntime/content.ts?agent-test-real")+";"}]),
 llm:`export const chatStream=async(card,msgs,opts)=>{opts.signal.throwIfAborted();const h=globalThis.__known;if(!h.owned)throw Error('缺原Runtime所有权');h.calls++;return{text:JSON.stringify({action:'wait',summary:'保留原成果，等待关键事实',question:{id:'new-audience',text:'受众年龄？',options:['儿童']}})};};`,
 pricing:`export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,
 runtime:`export async function withAgentGoalRunOwnership(id,signal,work){signal.throwIfAborted();const h=globalThis.__known;if(h.busy)throw Error('原Runtime已占用');if(h.owned)return work(signal);h.owned++;const c=new AbortController();h.privateController=c;const off=()=>c.abort(signal.reason);signal.addEventListener('abort',off,{once:true});try{return await work(c.signal)}finally{h.owned--;signal.removeEventListener('abort',off)}};export async function startAgentGoalBatch(){globalThis.__known.taskStarts++;throw Error('不可重跑旧任务')};export async function appendAgentGoalTasks(){throw Error('不可追加')};export async function reworkAgentGoalTask(){globalThis.__known.taskStarts++;throw Error('不可重放原accepted返工')};`,
 capability:`export const agentToolCatalog=()=>[];export const agentGoalToolCatalog=agentToolCatalog;export const executeCapability=()=>{throw Error('不可执行工具')};`,
});
// 纯规则取生产声明；恢复用例不允许触发的新外部端口必须直接报错。
function actualDeclarations(file,names){
 const ts=require('typescript'),tree=ts.createSourceFile(file,readAgentFixtureSync(resolve(file),'utf8'),ts.ScriptTarget.Latest,true);
 const rows=tree.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>names.includes(d.name.getText(tree))));
 assert.equal(rows.length,names.length,'必须提取完整生产声明：'+file);return rows.map(n=>n.getText(tree)).join('\n');
}
modules.boardStore+="import {normalizeScene} from './src/core/sceneComposite/state';import {STYLE_CATEGORIES} from './src/core/stylePresets';"+actualDeclarations('src/core/stores/boardStore.ts',['defaultData','edgeClassFor','NODE_INPUTS','NODE_LABEL','outPortType','wouldCycle']);
modules.llm+="import {cleanPromptOutput,hasThinkingOutput,PROMPT_OUTPUT_RULE} from './src/core/promptOutput';"+actualDeclarations('src/core/services/llm.ts',['chatOnce','chatPromptResult','OPTIMIZE_SYSTEM']);
for(const [module,names]of Object.entries({boardStore:['flushBoards'],assetStore:['flushAssets'],bridge:['reviewAgentOutputs','collectAgentInputAssetIds'],models:['agentModelAdmissionIdentity'],capability:['getCapability']})){
 modules[module]=completeAgentMockExports(modules[module],names.map(name=>({name,source:'export const '+name+'=()=>{throw Error('+JSON.stringify('本恢复用例禁止调用外部端口：'+module+'.'+name)+')};'})));
}
modules.store+='export const useAgentRuns={getState:()=>({loaded:true,runs:[globalThis.__known.run]})};';
modules.content+='export * from '+JSON.stringify(process.cwd().replaceAll('\\','/')+'/src/core/agentRuntime/content.ts?agent-test-real')+';';
const names=new Set(Object.keys(modules));
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/goalPlan';export {recoverAgentRuns} from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/goalResume';export {resumeAgentPersistentGoal,continueAgentGoalSupervision} from './src/core/agentRuntime/goalSupervisorHost';",resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'known-decision-boundaries',setup(b){b.onResolve({filter:/\?agent-test-real$/},a=>({path:a.path.replace(/\?agent-test-real$/,''),namespace:'file'}));b.onResolve({filter:/.*/},a=>{const p=a.path.replaceAll('\\','/'),base=p.split('/').pop().replace(/\.(tsx?|mjs)$/,'');if(p.endsWith('/capability'))return{path:'capability',namespace:'known'};if(['runtime','store'].includes(base)&&resolve(a.resolveDir,a.path).replace(/\.(tsx?|mjs)$/,'')!==resolve('src/core/agentRuntime',base))return;if(names.has(base))return{path:base,namespace:'known'};});b.onLoad({filter:/.*/,namespace:'known'},a=>({contents:modules[a.path],loader:'ts',resolveDir:resolve('.')}));}}]});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
const reason='应用中断，原总控结果未知；禁止自动重发';let checks=0;
function fixture(legacy=false){const run=structuredClone(native);if(legacy)Object.assign(run.goalSupervisor,{phase:'stopped',pauseReason:'unknown',autoResume:false,stopReason:reason});const h={run,originalSignature:run.goalSupervisor.modelsSignature,boardId:run.boardId,conversationId:run.conversationId,nodes:run.tasks.map(t=>({id:t.nodeId,type:t.kind,position:{x:0,y:0},data:{fp:t.outputFingerprint,inputSignature:t.inputSignature,status:'done',result:t.attempts.at(-1)?.textOutput??t.data.text??''}})),calls:0,taskStarts:0,owned:0};globalThis.__known=h;return h;}
// RED：真实native7最后accepted已落盘，phase残留supervising不应被误判unknown。
let h=fixture(),before=structuredClone(h.run),r=api.recoverAgentRuns([h.run])[0];
assert.equal(r.goalSupervisor.phase,'ready','已收到并accepted且无待决回执的原目标应恢复ready');
assert.equal(r.goalSupervisor.autoResume,true);assert.equal(r.goalSupervisor.pauseReason,before.goalSupervisor.pauseReason);assert.deepEqual(r.tasks,before.tasks);assert.deepEqual(r.goalSupervisor.receipts,before.goalSupervisor.receipts);assert.equal(r.goalSupervisor.round,before.goalSupervisor.round);assert.equal(r.planningCalls,before.planningCalls);assert.equal(r.elapsedMs,before.elapsedMs);checks+=8;
// 已被旧恢复代码误标unknown的同一实际形态，仅真人正式resume可接力。
h=fixture(true);before=structuredClone(h.run);assert.equal(api.agentKnownGoalResumeBlockReason(h.run,{boardId:h.boardId,conversationId:h.conversationId}),'');
await api.continueAgentGoalSupervision(h.run.id);assert.equal(h.calls,0,'启动入口不能自动清除旧stopped');assert.equal(h.run.goalSupervisor.phase,'stopped');
await api.resumeAgentPersistentGoal(h.run.id);assert.equal(h.calls,1);assert.equal(h.taskStarts,0);assert.deepEqual(h.run.tasks,before.tasks);assert.deepEqual(h.run.goalSupervisor.receipts.slice(0,before.goalSupervisor.receipts.length),before.goalSupervisor.receipts);assert.equal(h.run.planningCalls,before.planningCalls+1);assert.equal(h.run.goalSupervisor.round,before.goalSupervisor.round+1);assert.equal(h.run.goalSupervisor.modelKey,before.goalSupervisor.modelKey);assert.deepEqual(h.run.limits,before.limits);checks+=11;
const pending=[
 ['goal intent',r=>r.goalSupervisor.receipts.at(-1).status='intent'],['goal received',r=>r.goalSupervisor.receipts.at(-1).status='received'],['goal unknown',r=>r.goalSupervisor.receipts.at(-1).status='unknown'],
 ['broken preflight proof',r=>r.goalSupervisor.preflightReconciliations[0].receiptFingerprint+='changed'],
 ['missing preflight proof',r=>delete r.goalSupervisor.preflightReconciliations],
 ...['intent','unknown'].map(status=>['tool '+status,r=>r.goalSupervisor.toolReceipts.push({id:'pending-tool',status})]),
 ...['intent','received','unknown'].map(status=>['planning '+status,r=>r.planningReceipts.push({id:'pending-plan',status})]),
 ...['intent','unknown'].map(status=>['lifecycle '+status,r=>r.goalLifecycle.reviews.push({id:'pending-review',status})]),
 ...['checking','resuming'].map(phase=>['recovery '+phase,r=>r.goalLifecycle.recoveryReceipts.push({phase})]),
 ['foreign reconciled recovery',r=>{const receipt={...r.goalLifecycle.recoveryReceipts[0],phase:'reconciled',boardId:'other'};delete receipt.result;r.goalLifecycle.recoveryReceipts=[receipt];}],
 ...['intent','submitted','unknown'].map(status=>['attempt '+status,r=>r.tasks[1].attempts.at(-1).status=status]),
 ...['intent','submitted','unknown'].map(status=>['content review '+status,r=>r.tasks[1].attempts.at(-1).contentReviews.push({id:'pending-content',status})]),
 ...['intent','submitted','receiving','received','unknown'].map(status=>['image request '+status,r=>r.tasks[1].attempts.at(-1).imageRequests=[{status}]]),
];
for(const[name,mutate]of pending){h=fixture();mutate(h.run);r=api.recoverAgentRuns([h.run])[0];assert.equal(r.goalSupervisor.phase,'stopped',name+'目标恢复不得误解为已知');assert.equal(r.goalSupervisor.pauseReason,'unknown',name);h=fixture(true);mutate(h.run);const saved=structuredClone(h.run);await assert.rejects(api.resumeAgentPersistentGoal(h.run.id),undefined,name);assert.equal(h.calls,0,name);assert.equal(h.taskStarts,0,name);assert.deepEqual(h.run,saved,name+'拒绝必须原样保留');checks+=6;}
const blocked=[['wrong stop reason',h=>h.run.goalSupervisor.stopReason+=' altered'],['unknown without accepted tail',h=>h.run.goalSupervisor.receipts.at(-1).status='invalid'],['wrong board',h=>h.boardId='other'],['wrong conversation',h=>h.conversationId='other'],['canceled',h=>h.run.status='canceled'],['task running',h=>h.run.tasks[1].status='running'],['content pending',h=>h.run.tasks[1].contentReviewPending=true],['calls exhausted',h=>h.run.limits.maxCalls=1],['cost exceeded',h=>h.run.goalSupervisor.receipts.at(-1).estimatedCost=1],['timeout',h=>h.run.elapsedMs=h.run.limits.timeoutMs],['round max',h=>h.run.goalSupervisor.round=h.run.goalSupervisor.maxRounds],['question',h=>h.run.questions.push({id:'unanswered',text:'等待用户'})],['applying',h=>h.run.applying=true],['active',h=>h.run.activeSince=100],['not applied',h=>h.run.applied=false],['busy ownership',h=>h.busy=true],['private cancellation',h=>h.abortOnChange=true]];
for(const[name,mutate]of blocked){h=fixture(true);mutate(h);const saved=structuredClone(h.run);await assert.rejects(api.resumeAgentPersistentGoal(h.run.id),undefined,name);assert.equal(h.calls,0,name);assert.equal(h.taskStarts,0,name);assert.deepEqual(h.run,saved,name);checks+=4;}
h=fixture(true);{const receipt={...h.run.goalLifecycle.recoveryReceipts[0],phase:'reconciled'};delete receipt.result;h.run.goalLifecycle.recoveryReceipts=[receipt];}assert.equal(api.agentKnownGoalResumeBlockReason(h.run,{boardId:h.boardId,conversationId:h.conversationId}),'','同版同scope仅核对未提交reconciled阶段保持原资格');await api.resumeAgentPersistentGoal(h.run.id);assert.equal(h.calls,1);assert.equal(h.taskStarts,0);checks+=3;
h=fixture(true);const c=new AbortController();c.abort();await assert.rejects(api.resumeAgentPersistentGoal(h.run.id,c.signal));assert.equal(h.calls,0);checks+=2;
for(const phase of ['stopped','waiting_user','completed']){h=fixture();h.run.goalSupervisor.phase=phase;if(phase==='stopped'){h.run.goalSupervisor.pauseReason='user';h.run.goalSupervisor.autoResume=false;}const saved=structuredClone(h.run);r=api.recoverAgentGoalRuns([h.run])[0];assert.deepEqual(JSON.parse(JSON.stringify(r)),saved,'已停止/用户等待/完成不因已知决定自动重开');checks++;}
for(const state of ['stopped','waiting_user','completed','ready','canceled']){
 h=fixture();const g=h.run.goalSupervisor;g.phase=state==='canceled'?'supervising':state;g.stopReason='保留原停止语义-'+state;g.pauseReason=state==='stopped'?'user':'error';g.autoResume=false;if(state==='canceled')h.run.status='canceled';
 g.receipts.push({...g.receipts[0],id:'historical-real-unknown'});h.run.tasks[1].contentReviewPending=true;
 const saved=structuredClone(h.run);r=api.recoverAgentGoalRuns([h.run])[0];assert.deepEqual(r,saved,state+'不得仅因历史unknown/待审而覆盖原字段');checks++;
 // 新intent仍转unknown防重，但终态及用户停止的语义不被覆盖。
 if(state==='ready')continue;
 g.receipts.push({...g.receipts.at(-1),id:'fresh-intent',status:'intent'});const protectedGoal=structuredClone(g);r=api.recoverAgentGoalRuns([h.run])[0];assert.equal(r.goalSupervisor.receipts.at(-1).status,'unknown');for(const field of ['phase','pauseReason','stopReason','autoResume'])assert.equal(r.goalSupervisor[field],protectedGoal[field],state+' fresh intent不能改'+field);assert.deepEqual(r.tasks,h.run.tasks);checks+=6;
}
h=fixture();h.run.goalSupervisor.phase='ready';h.run.goalSupervisor.receipts.at(-1).status='intent';r=api.recoverAgentGoalRuns([h.run])[0];assert.equal(r.goalSupervisor.phase,'stopped');assert.equal(r.goalSupervisor.pauseReason,'unknown');assert.equal(r.goalSupervisor.receipts.at(-1).status,'unknown');checks+=3;
// scheduler先保存done候选和本地待审flag，稍后才追加submitted审核意图；间隙不应伪造外部unknown。
for(const taskStatus of ['needs_review','running']){
 h=fixture();h.run.goalSupervisor.phase='executing';const task=h.run.tasks[1];task.status=taskStatus;task.contentReviewPending=true;task.attempts.at(-1).contentReviews=[];const saved=structuredClone(h.run);r=api.recoverAgentRuns([h.run])[0];
 assert.equal(r.goalSupervisor.phase,'ready','executing+done+local待审/尚未提交审核应ready');assert.equal(r.goalSupervisor.pauseReason,saved.goalSupervisor.pauseReason);assert.deepEqual(r.tasks[1].attempts,saved.tasks[1].attempts);assert.equal(r.tasks[1].contentReviewPending,true);assert.deepEqual(r.goalSupervisor.receipts,saved.goalSupervisor.receipts);assert.equal(r.planningCalls,saved.planningCalls);checks+=6;
}
h=fixture(true);h.run.tasks[1].contentReviewPending=true;assert.equal(api.agentGoalHasPendingReceipt(h.run),false,'本地待审flag不能假作实际待决回执');assert(api.agentKnownGoalResumeBlockReason(h.run,{boardId:h.boardId,conversationId:h.conversationId}),'正式resume仍保留本地待审独立闸');checks+=2;
for(const status of ['submitted','unknown']){h=fixture();h.run.goalSupervisor.phase='executing';h.run.tasks[1].contentReviewPending=true;h.run.tasks[1].attempts.at(-1).contentReviews=[{id:'actual-review',status}];r=api.recoverAgentRuns([h.run])[0];assert.equal(r.goalSupervisor.phase,'stopped');assert.equal(r.goalSupervisor.pauseReason,'unknown');assert.equal(r.tasks[1].attempts.at(-1).contentReviews[0].status,'unknown');checks+=3;}
console.log(`PASS ${checks}项：真实native7 accepted残留恢复、旧误停显式同run接力、已核预检unknown保留、所有待决/取消/scope/budget/ownership阻断，未重放accepted返工或旧task。`);
