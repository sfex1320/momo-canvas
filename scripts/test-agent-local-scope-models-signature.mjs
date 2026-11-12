// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实只读M1夹具；仅隔离Store、持久化与运输，不连接任何本地或远程服务。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

const root=process.cwd(),require=createRequire(path.join(root,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const ts=require('typescript');
const fixturePath=(process.cwd()+"/work/agent-runs/20261102-m1-resume/fixtures/m1-native-state.json");
const bytes=await readAgentFixture(fixturePath),hash=v=>createHash('sha256').update(v).digest('hex');
assert.equal(hash(bytes),'9fca44be4d3ac838e4d19b8663d6bc7db67347a4df4c0cff89584fe4e652d4df');
const fixture=JSON.parse(bytes),original=JSON.stringify(fixture),frozen='6e63289778e0a6ff:4138';
let checks=0,network=0;
globalThis.fetch=()=>{network++;throw Error('禁止网络或模型请求');};
const check=async(name,fn)=>{await fn();checks++;console.log('PASS '+name);};
const scope=fixture.run.localExecutionScope;
assert.equal(scope.modelsSignature,frozen);
const [providerId,model]=scope.policy.chatModelKey.split('::');
const initialSettings={models:{providers:[{id:providerId,name:'冻结本机模型',baseUrl:scope.chat.origin,apiKey:'',models:{chat:{protocol:scope.chat.protocol,models:[model]}}},{id:'unrelated-provider',name:'无关配置',baseUrl:'https://unrelated.invalid',apiKey:'',models:{chat:{protocol:'openai',models:['unrelated-model']}}}],defaults:{chat:scope.policy.chatModelKey}},customProtocols:[],comfy:{host:scope.comfy.host}};
const state=globalThis.__scopeSignature={settings:structuredClone(initialSettings),templates:scope.comfy.templates.map(t=>structuredClone(t.template)),loaded:true};
const nodes=structuredClone(fixture.board.nodes.filter(n=>n.id.startsWith('agent_B1jZQ3SSo3eeQM_'))),owned=new Set(nodes.map(n=>n.id));
const board={loaded:true,activeId:fixture.run.boardId,boards:{[fixture.run.boardId]:{}},nodes,edges:structuredClone(fixture.board.edges.filter(e=>owned.has(e.source)&&owned.has(e.target)))};
assert.equal(nodes.length,5);assert.equal(fixture.board.nodes.length-nodes.length,3);
Object.assign(state,{board,assets:[structuredClone(fixture.asset)]});
const reset=()=>Object.assign(state,{settings:structuredClone(initialSettings),templates:scope.comfy.templates.map(t=>structuredClone(t.template)),loaded:true});
// resolver边界有意保留旧默认回退；生产readSources必须核对实际返回卡的精确身份。
const settingsMock=`export const useSettings={getState:()=>({settings:globalThis.__scopeSignature.settings})};
export const modelKey=(id,model)=>id+'::'+model;
export function flattenCard(p,role,model){const slot=p.models[role];return slot?.models.length?{id:p.id,name:p.name,baseUrl:p.baseUrl,apiKey:p.apiKey,role,protocol:slot.protocol,model:slot.models.includes(model)?model:slot.models[0]}:null;}
export const providersOfRole=role=>useSettings.getState().settings.models.providers.filter(p=>p.models[role]?.models.length);
export function resolveModelCard(role,key){const [id,model]=(key??'').split('::'),providers=providersOfRole(role),p=providers.find(p=>p.id===id)??providers[0];if(!p)throw Error('无可用模型');return flattenCard(p,role,model);}`;
const mocks={settingsStore:settingsMock,comfyStore:`export const useComfy={getState:()=>({loaded:globalThis.__scopeSignature.loaded,templates:globalThis.__scopeSignature.templates})};`,assetStore:`export const useAssets={getState:()=>({items:globalThis.__scopeSignature.assets,trash:[]})};`,agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__scopeSignature.run?.conversationId})};`,boardStore:`export const useBoard={getState:()=>globalThis.__scopeSignature.board};`,persist:`export const loadJSON=async()=>null;export const saveJSON=async()=>{throw Error('禁止持久化');};`};
async function bundle(contents,boundaries=mocks){
  const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'隔离外部IO与raw文档',setup(b){blockUncoveredMultiStage(b);
    b.onResolve({filter:/\?raw$/},()=>({path:'raw',namespace:'boundary'}));
    b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(boundaries[name])return{path:name,namespace:'boundary'};});
    b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:a.path==='raw'?`export default '';`:boundaries[a.path],loader:'ts',resolveDir:root}));
  }}]});
  const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);return module.exports;
}

try{
  const api=await bundle("export * from './src/core/agentRuntime/localExecutionScope.ts';export {agentModelsSignature,exactAgentModel,agentFingerprint} from './src/core/agentRuntime/models.ts';export {isAgentDerivedKind} from './src/core/agentRuntime/derivedTask.ts';");
  await check('真实M1冻结来源不受无关服务商变化影响',()=>{
    assert.notEqual(api.agentModelsSignature(),frozen);
    assert.doesNotThrow(()=>api.assertAgentLocalExecutionScopeLive(fixture.run));
    assert.equal(api.agentRunModelsSignature(fixture.run),frozen);
  });
  const changes=[
    ['chat回环端口',()=>state.settings.models.providers[0].baseUrl='http://127.0.0.1:11435',/本地模型\/服务地址\/模板已变化，未沿旧范围提交/],
    ['chat协议',()=>state.settings.models.providers[0].models.chat.protocol='openai',/本地指定模型失效，禁止采用resolver默认回退/],
    ['模型改名',()=>state.settings.models.providers[0].models.chat.models=['renamed-model'],/本地指定模型失效，禁止采用resolver默认回退/],
    ['模型删除',()=>state.settings.models.providers[0].models.chat.models=[],/本地指定模型失效，禁止采用resolver默认回退/],
    ['Comfy地址',()=>state.settings.comfy.host='http://127.0.0.1:8910',/本地模型\/服务地址\/模板已变化，未沿旧范围提交/],
    ['模板内容',()=>state.templates[0].name+='变化',/本地模型\/服务地址\/模板已变化，未沿旧范围提交/],
    ['模板工作流',()=>Object.values(state.templates[0].workflow).find(n=>n.class_type==='Qwen21UnifiedEncode').inputs.prompt+='变化',/本地模型\/服务地址\/模板已变化，未沿旧范围提交/],
    ['模板Store未加载',()=>state.loaded=false,/本地模板Store未加载，不能猜测允许目录/],
    ['模板消失',()=>state.templates=[],/本地模板缺失或不唯一/],
  ];
  for(const [name,mutate,message]of changes)await check(name+'仍拒绝旧范围并返回当前全局签名',()=>{
    reset();mutate();assert.throws(()=>api.assertAgentLocalExecutionScopeLive(fixture.run),message);
    assert.equal(api.agentRunModelsSignature(fixture.run),api.agentModelsSignature());assert.notEqual(api.agentModelsSignature(),frozen);
  });
  await check('非本地run始终跟随当前全局签名',()=>{
    reset();const run={...fixture.run,localExecutionScope:undefined},before=api.agentRunModelsSignature(run);
    assert.equal(before,api.agentModelsSignature());state.settings.models.providers[1].name+='变化';
    assert.equal(api.agentRunModelsSignature(run),api.agentModelsSignature());assert.notEqual(api.agentRunModelsSignature(run),before);
  });
  const reorder=v=>Array.isArray(v)?v.map(reorder):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).reverse().map(([k,x])=>[k,reorder(x)])):v;
  await check('键序变化不改变冻结来源或全局内容指纹',()=>{
    reset();const before=api.agentModelsSignature();state.settings=reorder(state.settings);state.templates=reorder(state.templates);
    const run=reorder(structuredClone(fixture.run));assert.doesNotThrow(()=>api.assertAgentLocalExecutionScopeLive(run));
    assert.equal(api.agentRunModelsSignature(run),frozen);assert.equal(api.agentModelsSignature(),before);
  });
  await check('原目标及owner变化仍不采用冻结签名，存储自洽门保留',()=>{
    reset();for(const patch of[{id:'foreign-run'},{boardId:'foreign-board'},{goal:'不同目标'}]){const run={...fixture.run,...patch};assert.throws(()=>api.assertAgentLocalExecutionScopeLive(run));assert.equal(api.agentRunModelsSignature(run),api.agentModelsSignature());}
    const run=structuredClone(fixture.run);run.localExecutionScope.fingerprint='损坏';assert.throws(()=>api.validateAgentLocalExecutionScope(run),/冻结本地执行范围指纹不符/);
  });
  // 直接编译生产声明，保留runner真实收集与排序算法，避免加载执行/运输层。
  const runnerAst=ts.createSourceFile('runner.ts',await fs.readFile(path.join(root,'src/core/runner.ts'),'utf8'),99,true);
  const runnerFunctions=['nodeOutput','orderedInEdges','collectUpstream'].map(name=>{const n=runnerAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert(n);return n.getText(runnerAst);}).join('\n');
  const runnerMock=`import {useBoard} from './src/core/stores/boardStore';${runnerFunctions}`;
  // 仅观察真实签名的指纹入参，用于失败时逐字段诊断；不替换签名算法或存储值。
  const signatureAst=ts.createSourceFile('bridge.ts',await fs.readFile(path.join(root,'src/core/agentRuntime/bridge.ts'),'utf8'),99,true);
  const bridgeNames=['agentTaskNode','agentTaskSignature','agentTaskConfiguration','agentTaskOutputFingerprint','agentOutputDataFingerprint'];
  const declarations=signatureAst.statements.filter(n=>ts.isFunctionDeclaration(n)&&bridgeNames.includes(n.name?.text)||ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(signatureAst)==='outputKeys')).map(n=>n.getText(signatureAst)).join('\n');
  const bridge=await bundle(`import {agentTaskNodeKind,isAgentMultiStage} from './src/core/agentRuntime/multiStepPolicy';import {AGENT_DERIVED_OUTPUT_KEYS as derivedOutputKeys,isAgentDerivedKind,assertAgentDerivedFactorTarget,AGENT_DERIVED_FIELDS,validateAgentDerivedData,resolveAgentEnhanceTarget,assertAgentSeedvrAvailable} from './src/core/agentRuntime/derivedTask';import {useBoard} from './src/core/stores/boardStore';import {useComfy} from './src/core/stores/comfyStore';import {collectUpstream} from 'runner';import {agentFingerprint,agentModelsSignature} from './src/core/agentRuntime/models';import {agentRunModelsSignature,assertAgentLocalExecutionTasks} from './src/core/agentRuntime/localExecutionScope';import {agentDesignContractForTask} from './src/core/agentRuntime/designContract';import {agentTaskGroupConfiguration} from './src/core/agentRuntime/groupInputs';import {assertAgentTextModelSelection} from './src/core/agentRuntime/modelRouting';import {semanticSignature} from './src/core/canvasTask/plan';${declarations}`,{...mocks,runner:runnerMock});
  const signatureFn=signatureAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentTaskSignature');
  const signatureJs=ts.transpileModule(signatureFn.getText(signatureAst),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const outputKeys=new Set(['result','results','resultUrl','resultUrls','videoResults','textOut','textOutEdited','shots','fallbackModel','resultDiagnostics','picked','status','error','progress','progressPct','history','rev','inputSig','name']);
  const parts=new Function('isAgentDerivedKind','useBoard','agentTaskNode','collectUpstream','agentFingerprint','agentModelsSignature','agentRunModelsSignature','agentDesignContractForTask','useComfy','outputKeys','exports',signatureJs+';return agentTaskSignature;')(
    api.isAgentDerivedKind,{getState:()=>board},bridge.agentTaskNode,(await bundle('export {collectUpstream} from "runner";',{...mocks,runner:runnerMock})).collectUpstream,v=>v,api.agentModelsSignature,api.agentRunModelsSignature,()=>undefined,{getState:()=>({templates:state.templates})},outputKeys,{});
  const tasks=fixture.run.tasks.filter(t=>['prompt_gen','img_gen','desc_gen'].includes(t.id)),taskResults=[];
  for(const task of tasks)await check(task.id+'真实输入/最后done签名与输出指纹严格相等',()=>{
    reset();const done=task.attempts.filter(a=>a.status==='done').at(-1);assert(done);
    const signature=bridge.agentTaskSignature(fixture.run,task),output=bridge.agentTaskOutputFingerprint(fixture.run,task),inputParts=parts(fixture.run,task);
    const differences=[];
    if(signature!==task.inputSignature||signature!==done.signature){
      // 存储仅有hash；按字段回代真实task/冻结来源，列出实际入参差异，禁止重写历史值。
      const node=board.nodes.find(n=>n.id===task.nodeId),expected={...inputParts,kind:task.kind,data:Object.fromEntries(Object.entries(task.data).filter(([k])=>!outputKeys.has(k))),models:frozen,template:task.kind==='comfy'?scope.comfy.templates.find(t=>t.id===task.data.templateId)?.template:undefined};
      for(const k of new Set([...Object.keys(inputParts),...Object.keys(expected)]))if(JSON.stringify(inputParts[k])!==JSON.stringify(expected[k]))differences.push({field:k,actual:inputParts[k],expected:expected[k]});
      console.error(JSON.stringify({taskId:task.id,signature,stored:task.inputSignature,done:done.signature,differences,fieldFingerprints:Object.fromEntries(Object.entries(inputParts).map(([k,v])=>[k,api.agentFingerprint(v)])),nodeId:node.id}));
    }
    taskResults.push({taskId:task.id,signature,stored:task.inputSignature,done:done.signature,output,storedOutput:task.outputFingerprint,differences});
    assert.equal(signature,task.inputSignature);assert.equal(signature,done.signature);assert.equal(output,task.outputFingerprint);
  });
  console.log('逐任务结果 '+JSON.stringify(taskResults));
  await check('无关全局配置变化不改变本地三个任务签名或配置',()=>{
    reset();const before=tasks.map(t=>bridge.agentTaskConfiguration(fixture.run,t));state.settings.models.providers[1].name+='变化';
    for(const [i,t]of tasks.entries()){assert.equal(bridge.agentTaskSignature(fixture.run,t),t.inputSignature);assert.equal(bridge.agentTaskConfiguration(fixture.run,t),before[i]);}
  });
  for(const [name,mutate]of changes.filter(([name])=>['chat回环端口','Comfy地址'].includes(name)))await check(name+'改变后三个任务签名及配置均失效',()=>{
    reset();const before=tasks.map(t=>bridge.agentTaskConfiguration(fixture.run,t));mutate();
    for(const [i,t]of tasks.entries()){assert.notEqual(bridge.agentTaskSignature(fixture.run,t),t.inputSignature);assert.notEqual(bridge.agentTaskConfiguration(fixture.run,t),before[i]);}
  });
  await check('非本地三个任务的签名和配置继续跟随全局变化',()=>{
    reset();const run={...fixture.run,localExecutionScope:undefined},before=tasks.map(t=>[bridge.agentTaskSignature(run,t),bridge.agentTaskConfiguration(run,t)]);
    state.settings.models.providers[1].name+='变化';for(const [i,t]of tasks.entries()){assert.notEqual(bridge.agentTaskSignature(run,t),before[i][0]);assert.notEqual(bridge.agentTaskConfiguration(run,t),before[i][1]);}
  });
  reset();state.api=api;state.run={...structuredClone(fixture.run),tasks:[]};
  const hostMocks=withAgentSignatureMock({...mocks,runtime:`export const withAgentGoalRunOwnership=async()=>{throw Error('禁止运行任务');};`,models:`export const agentModelsSignature=()=>globalThis.__scopeSignature.api.agentModelsSignature();export const exactAgentModel=(...args)=>globalThis.__scopeSignature.api.exactAgentModel(...args);export {agentFingerprint} from './src/core/agentRuntime/fingerprint.ts';export const safeAgentText=s=>s;export const agentModelRegistry=()=>[];export const agentPlanningModelContext=()=>({});`,store:`export const getAgentRun=()=>globalThis.__scopeSignature.run;export const useAgentRuns={getState:()=>({runs:[globalThis.__scopeSignature.run]})};export const changeAgentRun=async()=>{throw Error('禁止持久化');};export const loadAgentRuns=async()=>{};`,boardStore:`export const useBoard={getState:()=>({loaded:true,activeId:globalThis.__scopeSignature.run.boardId,nodes:[],edges:[]})};`,bridge:`export const agentTaskSignature=()=>'';export const agentTaskOutputFingerprint=()=>'';export const agentTaskNode=()=>{throw Error('本项不执行节点');};`,skillStore:`export const useSkills={getState:()=>({skills:[]})};`,llm:`export const chatStream=async()=>{throw Error('禁止模型运输');};`,capability:`export const agentToolCatalog=()=>[];export const agentGoalToolCatalog=agentToolCatalog;export const getCapability=id=>agentToolCatalog().find(c=>c.id===id);export const executeCapability=async()=>{throw Error('禁止工具运输');};`});
  const host=await bundle("export {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost.ts';",hostMocks);
  await check('生产goalSupervisorHost.model端口本地返回冻结值、非本地返回全局值',()=>{
    assert.equal(host.createAgentGoalSupervisorPorts(state.run.id,1000).model().signature,frozen);
    state.run={...state.run,localExecutionScope:undefined};assert.equal(host.createAgentGoalSupervisorPorts(state.run.id,1000).model().signature,api.agentModelsSignature());
  });
  // 复用真实Bridge；只拦模型运输及文件读取，记录实际Host构造的完整证据上下文。
  reset();state.run=structuredClone(fixture.run);state.bridge=bridge;state.modelCalls=0;
  state.evidence=await bundle("export * from './src/core/agentRuntime/goalDeliveryEvidence';");
  const integratedMocks={...hostMocks,boardStore:mocks.boardStore,
    bridge:`export const agentTaskSignature=(...a)=>globalThis.__scopeSignature.bridge.agentTaskSignature(...a);export const agentTaskOutputFingerprint=(...a)=>globalThis.__scopeSignature.bridge.agentTaskOutputFingerprint(...a);export const agentTaskNode=(...a)=>globalThis.__scopeSignature.bridge.agentTaskNode(...a);`,
    llm:`export const chatStream=async()=>{globalThis.__scopeSignature.modelCalls++;return{text:'{}'};};`,
    goalDeliveryEvidence:`export const agentGoalDeliveryLedgerFingerprint=(...a)=>globalThis.__scopeSignature.evidence.agentGoalDeliveryLedgerFingerprint(...a);export const resolveAgentGoalDeliveryEvidence=(...a)=>globalThis.__scopeSignature.evidence.resolveAgentGoalDeliveryEvidence(...a);export const buildAgentGoalDeliveryEvidence=(run,ctx)=>{globalThis.__scopeSignature.evidenceContext=ctx;return globalThis.__scopeSignature.evidence.buildAgentGoalDeliveryEvidence(run,ctx);};`,
    assetFiles:`export const localAssetPath=()=>undefined;export const fetchBytes=async()=>{throw Error('禁止读取磁盘资产');};`};
  const integrated=await bundle("export {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost';",integratedMocks);
  await check('真实总控callModel在全局签名不同于冻结值时通过提交前检查',async()=>{
    assert.notEqual(api.agentModelsSignature(),frozen);
    assert.equal(await integrated.createAgentGoalSupervisorPorts(state.run.id,1000).callModel({system:'隔离协议',user:'{}'},new AbortController().signal),'{}');
    assert.equal(state.modelCalls,1);
  });
  await check('非本地总控callModel仍拒绝全局签名变化',async()=>{
    state.run={...structuredClone(fixture.run),localExecutionScope:undefined};
    await assert.rejects(integrated.createAgentGoalSupervisorPorts(state.run.id,1000).callModel({system:'隔离协议',user:'{}'},new AbortController().signal),/原模型配置/);
    assert.equal(state.modelCalls,1);
  });
  await check('生产质检source与完整总控证据lifecycleSource逐任务相等',async()=>{
    state.run=structuredClone(fixture.run);state.run.goalSupervisor.manifestFrozen=true;
    const lifecycleAst=ts.createSourceFile('goalLifecycleHost.ts',await fs.readFile(path.join(root,'src/core/agentRuntime/goalLifecycleHost.ts'),'utf8'),99,true);
    const ports=lifecycleAst.statements.filter(ts.isVariableStatement).flatMap(n=>n.declarationList.declarations).find(d=>d.name.getText(lifecycleAst)==='defaultPorts');assert(ports&&ts.isObjectLiteralExpression(ports.initializer));
    const source=ports.initializer.properties.find(p=>p.name?.getText(lifecycleAst)==='source');assert(source&&ts.isPropertyAssignment(source));
    const js=ts.transpileModule('const source='+source.initializer.getText(lifecycleAst),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
    const productionSource=new Function('agentFingerprint','agentTaskSignature','agentTaskOutputFingerprint','agentRunModelsSignature','useAssets',js+';return source;')(api.agentFingerprint,bridge.agentTaskSignature,bridge.agentTaskOutputFingerprint,api.agentRunModelsSignature,{getState:()=>({items:state.assets})});
    const portsHost=integrated.createAgentGoalSupervisorPorts(state.run.id,1000),packet=await portsHost.deliveryEvidence(state.run,new AbortController().signal);assert(packet);portsHost.assertDeliveryEvidenceCurrent(packet);
    for(const t of tasks){const row=state.evidenceContext.taskSources[t.id];assert(row,t.id+'缺实际证据来源');assert.equal(row.lifecycleSource,productionSource(state.run,t),t.id);assert.equal(row.input,t.inputSignature);assert.equal(row.output,t.outputFingerprint);}
  });
  assert.equal(network,0);
}finally{
  assert.equal(JSON.stringify(fixture),original,'真实夹具内存不可改写');
  assert.deepEqual(await readAgentFixture(fixturePath),bytes,'真实夹具磁盘不可改写');
  assert.equal(hash(await readAgentFixture(fixturePath)),'9fca44be4d3ac838e4d19b8663d6bc7db67347a4df4c0cff89584fe4e652d4df');
  delete globalThis.__scopeSignature;
}
console.log(`PASS 共${checks}项；网络请求${network}，真实夹具内存和磁盘均未改动`);
