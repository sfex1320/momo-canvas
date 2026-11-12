// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实Host/总控/问答校验；模型、持久化、画布和执行边界隔离，夹具只读。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixturePath=(process.cwd()+"/work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run3-after-answers.json"),bytes=await readAgentFixture(fixturePath);
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(bytes),'8726d8dc45c2e32627600c0b135afe9adab1fda7941dfd740aabd627285faf89');
const saved=JSON.parse(bytes).v1.find(r=>r.id==='agent_7h9QLdRVtTwcxb');assert(saved);
const oldFetch=globalThis.fetch;let network=0,passed=0,failed=0;
globalThis.fetch=()=>{network++;throw Error('禁止网络/模型请求');};
const h=globalThis.__answerScope={};
const rows=[],check=async(name,fn)=>{try{await fn();passed++;rows.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){failed++;rows.push({name,status:'FAIL',error:e.stack});console.error('FAIL '+name+': '+e.stack);}};
const p=n=>JSON.stringify(resolve('src/core/agentRuntime/'+n+'.ts'));
const mocks=withAgentSignatureMock({
 models:`export {agentFingerprint} from ${p('fingerprint')};export const agentModelsSignature=()=>globalThis.__answerScope.run.modelsSignature;export const exactAgentModel=()=>({id:'codex-membership',model:'codex-chat',protocol:'codex'});export const agentModelRegistry=()=>[{key:'codex-membership::codex-chat',role:'chat'},...globalThis.__answerScope.run.tasks.filter(t=>t.data.modelId).map(t=>({key:t.data.modelId,role:t.kind==='imageGen'?'image':'chat'}))];export const agentPlanningModelContext=models=>({models});export const safeAgentText=(s,n)=>s.slice(0,n);`,
 modelsSignature:`export const agentModelsSignature=()=>globalThis.__answerScope.run.modelsSignature;`,
 store:`import {validateAgentGoalRun,assertAgentGoalTransition} from ${p('goalPlan')};export const loadAgentRuns=async()=>{};export const getAgentRun=id=>{const r=globalThis.__answerScope.run;if(r.id!==id)throw Error('不存在');return r;};export const useAgentRuns={getState:()=>({loaded:true,runs:[globalThis.__answerScope.run]})};export const changeAgentRun=async(id,fn)=>{const h=globalThis.__answerScope,old=h.run,next=fn(structuredClone(old));assertAgentGoalTransition(old.goalSupervisor,next.goalSupervisor);validateAgentGoalRun(next);h.run=next;};`,
 // 夹具没有原画布快照，此端口仅核对账本；签名算法另用实际声明和最小画布验证。
 bridge:`export const agentTaskNode=(r,t)=>globalThis.__answerScope.nodes.find(n=>n.id===t.nodeId);export const agentTaskSignature=(r,t)=>t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.outputFingerprint;`,
 boardStore:`export const useBoard={getState:()=>({loaded:true,activeId:globalThis.__answerScope.run.boardId,nodes:globalThis.__answerScope.nodes,edges:[]})};`,
 agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__answerScope.run.conversationId})};`,
 assetStore:`export const useAssets={getState:()=>({loaded:true,items:[],trash:[]})};`,
 skillStore:`export const useSkills={getState:()=>({skills:[]})};`,
 comfyStore:`export const useComfy={getState:()=>({templates:[]})};`,
 llm:`export const chatStream=async(card,messages,opts)=>{const h=globalThis.__answerScope;h.requests.push({observation:JSON.parse(messages[0].text),schema:opts.jsonSchema});return {text:JSON.stringify(h.decisions.shift()??{action:'wait',summary:'等待下一次操作确认',question:{id:'next',text:'稍后是否继续？',options:['继续'],requirementChange:false}})};};`,
 pricing:`export const unitPriceFor=()=>({});export const estimateCost=()=>0;`,
 capability:`export const agentGoalToolCatalog=()=>[];export const getCapability=id=>agentGoalToolCatalog().find(c=>c.id===id);export const executeCapability=()=>{throw Error('禁止能力执行');};`,
 budget:`export const budgetGate=()=>({});`,
 assetFiles:`export const localAssetPath=p=>p;export const fetchBytes=()=>{throw Error('禁止素材运输');};export const assetToDataUrl=()=>{throw Error('禁止素材运输');};`,
 goalDeliveryEvidence:`export const buildAgentGoalDeliveryEvidence=()=>undefined;export const agentGoalDeliveryLedgerFingerprint=()=>'';export const resolveAgentGoalDeliveryEvidence=()=>{throw Error('本专项不完成交付');};`,
 runtime:`export const withAgentGoalRunOwnership=async(id,signal,fn)=>{signal.throwIfAborted();return fn(signal);};export const startAgentGoalBatch=()=>{throw Error('禁止执行生成批次');};export const appendAgentGoalTasks=()=>{throw Error('禁止追加任务');};export const reworkAgentGoalTask=()=>{throw Error('禁止返工');};`,
});
async function bundle(contents,boundaries={}){
 const result=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents,resolveDir:resolve('.'),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'隔离外部边界',setup(b){blockUncoveredMultiStage(b);
  b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(boundaries[name])return{path:name,namespace:'boundary'};});
  b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:boundaries[a.path],loader:'ts',resolveDir:resolve('.')}));
 }}]});const mod={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,require);return mod.exports;
}
// 提取实际声明以隔离原生导入；不复制或另造签名/历史合同算法。
async function declarations(file,names){const source=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);return names.map(name=>{const n=source.statements.find(n=>ts.isFunctionDeclaration(n)?n.name?.text===name:ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(source)===name));assert(n,'缺实际声明 '+name);return n.getText(source);}).join('\n');}
try{
 const api=await bundle(`export * from './src/core/agentRuntime/goalSupervisorHost';export * from './src/core/agentRuntime/goalSupervisor';export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/content';export * from './src/core/agentRuntime/goalDecisionSchema';export * from './src/core/services/codexOutputSchema';`,mocks);
 const pure=await bundle(`import {agentTaskNodeKind,isAgentMultiStage} from './src/core/agentRuntime/multiStepPolicy';import {AGENT_DERIVED_OUTPUT_KEYS,isAgentDerivedKind,assertAgentDerivedFactorTarget} from './src/core/agentRuntime/derivedTask';
import {agentFingerprint} from './src/core/agentRuntime/fingerprint';import {agentContentPolicy,agentEffectiveGoal} from './src/core/agentRuntime/content';
 const useBoard={getState:()=>globalThis.__answerScope.board},useComfy={getState:()=>({templates:[]})};
 const assertAgentLocalExecutionTasks=()=>{},assertAgentTextModelSelection=()=>{},agentModelsSignature=()=>globalThis.__answerScope.run.modelsSignature,agentRunModelsSignature=agentModelsSignature,collectUpstream=()=>({text:[],images:[]}),agentDesignContractForTask=()=>undefined,agentTaskGroupConfiguration=()=>{throw Error('本专项无分组输入')};
 ${await declarations('src/core/agentRuntime/bridge.ts',['derivedOutputKeys','outputKeys','agentTaskNode','agentTaskSignature'])}
 ${await declarations('src/core/agentRuntime/store.ts',['goalRequestPolicyRun'])}
 export {goalRequestPolicyRun};`);
 const wait=(q,flag)=>({action:'wait',summary:'核对原任务操作',question:{id:q.id,text:q.text,options:q.options,...(flag===undefined?{}:{requirementChange:flag})}});
 function reset(fixture=false){
  const run=fixture?structuredClone(saved):{schemaVersion:1,id:'scope',boardId:'board',conversationId:'conversation',goal:'写完整剧本并生成插画',mode:'autonomous',status:'paused',revision:1,createdAt:1,updatedAt:1,summary:'原任务',assumptions:[],questions:[],events:[],applied:true,modelsSignature:'models',contextSignatures:{},planningCalls:1,limits:{maxCalls:24,maxCost:0,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:3600000,allowUnknownCost:false},tasks:[{id:'brief',nodeId:'brief_node',kind:'prompt',goal:'原要求',data:{text:'原稿'},dependsOn:[],inputs:[],skills:[],agent:'planner',status:'succeeded',attempts:[],quality:[],outputAssetIds:[],outputFingerprint:'brief-fp'}]};
  if(!fixture)run.goalSupervisor=api.createAgentGoalState(run.goal,'codex-membership::codex-chat',run.modelsSignature);
  else {const g=run.goalSupervisor;g.receipts=g.receipts.slice(0,1);g.round=1;g.reworkCount=0;g.reworkedTaskIds=[];delete g.lastDecisionFingerprint;delete g.lastProgressFingerprint;run.planningCalls=2;}
  run.questions=[];run.contentPolicy=api.agentContentPolicy(run.goal);run.status='paused';const g=run.goalSupervisor;g.answerHistory=[];delete g.question;delete g.stopReason;g.phase='ready';g.manifestFrozen=true;
  Object.assign(h,{run,nodes:run.tasks.map(t=>({id:t.nodeId,type:t.kind,position:{x:0,y:0},data:{...t.data}})),decisions:[],requests:[]});h.board={activeId:run.boardId,boards:{[run.boardId]:{}},nodes:h.nodes,edges:[]};return run;
 }
 async function ask(q,flag){h.decisions.push(wait(q,flag));await api.continueAgentGoalSupervision(h.run.id);assert.equal(h.run.goalSupervisor.phase,'waiting_user',h.run.goalSupervisor.stopReason);}
 const q={id:'retry',text:'额度恢复后重试原任务？',options:['重试','稍后']};
 await check('真实夹具两次操作回答只追加历史，三个已成功产物和原合同保持不变',async()=>{
  reset(true);const policy=structuredClone(h.run.contentPolicy),questions=structuredClone(h.run.questions),tasks=structuredClone(h.run.tasks.filter(t=>t.status==='succeeded'));
  assert.deepEqual(tasks.map(t=>t.id),['brief','script','illustration_prompt']);
  await ask(saved.goalSupervisor.answerHistory[0],false);
  for(const [i,answer] of saved.goalSupervisor.answerHistory.entries()){
   h.decisions.push(wait(saved.goalSupervisor.answerHistory[i+1]??{id:'holding',text:'等待下一次操作？',options:['继续']},false));await api.answerAgentPersistentGoal(h.run.id,answer.id,answer.answer);
   assert.deepEqual(h.run.contentPolicy,policy);assert.deepEqual(h.run.questions,questions);assert.deepEqual(h.run.tasks.filter(t=>t.status==='succeeded'),tasks);
   assert.deepEqual(h.run.goalSupervisor.answerHistory[i],{...answer,requirementChange:false});
   assert.deepEqual(h.requests.at(-1).observation.answerHistory,h.run.goalSupervisor.answerHistory);
  }
  assert.equal(h.run.contentPolicy.source.length,333);assert.equal(saved.contentPolicy.source.length,549);
 });
 await check('最小画布实际agentTaskSignature与已存inputSignature在操作回答后相同',async()=>{
  reset();const task=h.run.tasks[0];task.inputSignature=pure.agentTaskSignature(h.run,task);await ask(q,false);await api.answerAgentPersistentGoal(h.run.id,q.id,'重试');
  assert.equal(pure.agentTaskSignature(h.run,h.run.tasks[0]),task.inputSignature);assert.equal(h.run.questions.length,0);assert.equal(h.run.goalSupervisor.answerHistory[0].requirementChange,false);
 });
 await check('需求回答仍更改合同及签名，操作历史不会在后续需求回答时混入',async()=>{
  reset();await ask(q,false);await api.answerAgentPersistentGoal(h.run.id,q.id,'稍后');h.run.goalSupervisor.phase='ready';
  const before=h.run.contentPolicy.source,signature=pure.agentTaskSignature(h.run,h.run.tasks[0]);await ask({id:'tone',text:'故事语气？',options:['温暖']},true);await api.answerAgentPersistentGoal(h.run.id,'tone','温暖');
  assert.notEqual(h.run.contentPolicy.source,before);assert.match(h.run.contentPolicy.source,/故事语气？：温暖/);assert.doesNotMatch(h.run.contentPolicy.source,/额度恢复/);assert.deepEqual(h.run.questions.map(q=>q.id),['tone']);assert.notEqual(pure.agentTaskSignature(h.run,h.run.tasks[0]),signature);
 });
 await check('缺标记的旧wait保守解析为true并沿用需求回答行为',async()=>{
  reset();await ask(q);assert.equal(h.run.goalSupervisor.question.requirementChange,true);await api.answerAgentPersistentGoal(h.run.id,q.id,'重试');assert.equal(h.run.questions[0].requirementChange,true);assert.match(h.run.contentPolicy.source,/重试/);
 });
 await check('旧answerHistory按true投影且不迁移，缺失原需求仍拒绝，历史只追加',async()=>{
  reset();const legacy={...q,answer:'重试'};h.run.questions=[legacy];h.run.goalSupervisor.answerHistory=[legacy];const before=structuredClone(h.run);
  api.validateAgentGoalRun(h.run);assert.equal(api.agentGoalObservation(h.run).answerHistory[0].requirementChange,true);assert.deepEqual(h.run,before);
  assert.throws(()=>api.validateAgentGoalRun({...h.run,questions:[]}),/累计真实问答/);
  assert.throws(()=>api.assertAgentGoalTransition(h.run.goalSupervisor,{...h.run.goalSupervisor,answerHistory:[{...legacy,requirementChange:false}]}),/只允许逐条追加/);
 });
 await check('操作历史不增加正文需求前缀的可回退范围',async()=>{
  reset();const base={id:'base',text:'原基础要求',options:['保持'],answer:'保持'},req={id:'req',text:'新增风格',options:['温暖'],answer:'温暖',requirementChange:true};h.run.questions=[base,req];h.run.contentPolicy=api.agentContentPolicy(api.agentEffectiveGoal(h.run));h.run.goalSupervisor.answerHistory=[{...q,answer:'重试',requirementChange:false},req];
  assert.throws(()=>pure.goalRequestPolicyRun(h.run,h.run.goal),/真实前缀/);const source=api.agentEffectiveGoal({...h.run,questions:[base]});assert.equal(pure.goalRequestPolicyRun(h.run,source).contentPolicy.source,source);
 });
 await check('旧已答question恢复路径也保留false，缺标记仍按旧规则并入',async()=>{
  for(const flag of [false,undefined]){reset();h.run.goalSupervisor.question={...q,answer:'重试',...(flag===undefined?{}:{requirementChange:flag})};const before=h.run.contentPolicy.source;await api.continueAgentGoalSupervision(h.run.id);assert.equal(h.run.goalSupervisor.answerHistory[0].answer,'重试');assert.equal(h.run.contentPolicy.source===before,flag===false);assert.equal(h.run.questions.length,flag===false?0:1);}
 });
 await check('非布尔标记拒绝，不把错误值当操作授权',async()=>{
  reset();h.decisions.push(wait(q,'false'),wait(q,'false'));await api.continueAgentGoalSupervision(h.run.id);assert.equal(h.run.goalSupervisor.phase,'stopped');assert(h.run.goalSupervisor.receipts.every(r=>r.status==='invalid'));assert.equal(h.run.goalSupervisor.answerHistory.length,0);
 });
 await check('schema必填布尔标记经Codex适配及传输清洗仍严格兼容',async()=>{
  reset();for(const frozen of [false,true]){h.run.goalSupervisor.manifestFrozen=frozen;const schema=api.agentGoalDecisionJsonSchema(h.run,{properties:{tasks:{type:'array',items:{type:'object',properties:{},additionalProperties:false}}}},[]),branch=schema.anyOf.find(v=>v.properties.action.const==='wait');assert(branch.properties.question.required.includes('requirementChange'));assert.deepEqual(branch.properties.question.properties.requirementChange,{type:'boolean'});
   const adapter=api.codexStrictSchemaAdapter(schema);assert(adapter);const transport=api.sanitizeCodexOutputSchema(adapter.schema);assert.equal(api.codexOutputSchemaIncompatibility(transport),undefined);
   const v=transport.properties.value.anyOf.find(v=>v.properties.action.const==='wait').properties.question;assert(v.required.includes('requirementChange'));assert.equal(v.properties.requirementChange.type,'boolean');
   for(const flag of [false,true])assert.deepEqual(adapter.restore({value:wait(q,flag)}),wait(q,flag));
  }
 });
 await check('协议仍为2且旧协议终态回执逐字保留',async()=>{
  reset(true);const receipts=structuredClone(h.run.goalSupervisor.receipts);await ask(q,false);assert.match(h.run.goalSupervisor.receipts.at(-1).request.system,/^MOMO_GOAL_DECISION_PROTOCOL:2\n/);assert.deepEqual(h.run.goalSupervisor.receipts.slice(0,receipts.length),receipts);
 });
}finally{
 globalThis.fetch=oldFetch;delete globalThis.__answerScope;assert.deepEqual(await readAgentFixture(fixturePath),bytes,'只读夹具字节不变');assert.equal(network,0);
 const evidence=agentEvidenceDir('answer-scope');await fs.writeFile(evidence+'/test-results.json',JSON.stringify({passed,failed,network,fixtureSHA256:sha(bytes),rows},null,2));
 console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
}
