// 本专项不执行多阶段收费任务；阻止新动态边界拖入未授权模型或原生模块。
function blockUncoveredMultiStage(b) {
  b.onResolve({filter:/(?:^|[\/])multiStep(?:Human|Runner)(?:\.ts)?$/}, a=>({path:a.path.includes('multiStepHuman')?'human':'runner',namespace:'p19-uncovered-multi'}));
  b.onLoad({filter:/.*/,namespace:'p19-uncovered-multi'}, a=>({loader:'js',contents:a.path==='human'?
    `const ordinary=new Set(['prompt','note','llmText','imageGen','videoGen','comfy','enhanceLocal','vectorize','imageEdit','videoEnhance']);export const prepareAgentMultiTask=async(_id,task)=>{if(!ordinary.has(task.kind))throw Error('本专项未覆盖多阶段准备');return true;};export const answerAgentMultiQuestion=async(run,id)=>{if(String(id).startsWith('multi_')||(run.tasks??[]).some(t=>!ordinary.has(t.kind)))throw Error('本专项未覆盖多阶段人工确认');};`:
    `export const runAgentMultiNode=async()=>{throw Error('本专项未覆盖多阶段生成');};export const inspectAgentMultiOutput=async()=>{throw Error('本专项未覆盖多阶段交付检查');};export const createAgentMultiImageGenerator=()=>{throw Error('本专项未覆盖多阶段图片请求');};` }));
}
const { agentEvidenceDir } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
// 实际Host→实际总控→实际能力信封；仅模型、原生持久Store/画布与运行器边界隔离。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = agentEvidenceDir('goal-production');
const planPath = resolve('src/core/agentRuntime/goalPlan.ts').replaceAll('\\','/');
let checks = 0;
try {
  const modules = withAgentSignatureMock({
    assetFiles: `export const localAssetPath=p=>p;export const assetUrl=p=>p;export const fetchBytes=async()=>({bytes:new Uint8Array([137,80,78,71,13,10,26,10]),mime:"image/png"});`,
    models: `export const exactAgentModel=()=>({id:'provider',model:'chat',protocol:'ollama'});export const agentModelsSignature=()=>globalThis.__goalTest.modelSignature;export const agentModelRegistry=()=>[{key:'provider::chat',role:'chat'}];export const agentPlanningModelContext=models=>({models,modelContextLegend:{}});export const safeAgentText=(s,max)=>s.slice(0,max);export const agentFingerprint=v=>JSON.stringify(v);`,
    store: `import {validateAgentGoalRun,assertAgentGoalTransition} from ${JSON.stringify(planPath)}; export async function loadAgentRuns(){};export const getAgentRun=id=>{if(globalThis.__goalTest.run.id!==id)throw Error('不存在');return globalThis.__goalTest.run};export async function changeAgentRun(id,fn){const h=globalThis.__goalTest,old=h.run,next=fn(structuredClone(old));assertAgentGoalTransition(old.goalSupervisor,next.goalSupervisor);validateAgentGoalRun(next);h.run=next;h.saves++;}`,
    bridge: `export const agentTaskNode=(r,t)=>{const n=globalThis.__goalTest.nodes.find(n=>n.id===t.nodeId);if(!n)throw Error('真实节点缺失');return n;};export const agentTaskSignature=(r,t)=>agentTaskNode(r,t).data.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>agentTaskNode(r,t).data.fp;`,
    llm: `export const chatStream=async(c,m,o)=>({text:await globalThis.__goalTest.model(m[0].text,o)});`,
    pricing: `export const estimateCost=()=>0;export const unitPriceFor=()=>({});`,
    boardStore: `export const useBoard={getState:()=>({loaded:true,activeId:globalThis.__goalTest.boardId,nodes:globalThis.__goalTest.nodes,edges:[]})};`,
    agentStore: `export const useAgent={getState:()=>({conversationId:'conversation'})};`,
    assetStore: `export const useAssets={getState:()=>({loaded:true,trash:[],items:globalThis.__goalTest.assets})};`,
    skillStore: `export const useSkills={getState:()=>({skills:[]})};`,
    comfyStore: `export const useComfy={getState:()=>({templates:[]})};`,
    budget: `export const budgetGate=()=>({});`,
    runtime: `import {appendAgentGoalPlan} from ${JSON.stringify(planPath)};
      export async function withAgentGoalRunOwnership(id,signal,work){signal.throwIfAborted();globalThis.__goalTest.owned=(globalThis.__goalTest.owned??0)+1;try{return await work(signal)}finally{globalThis.__goalTest.owned--}}
      export async function appendAgentGoalTasks(id,revision,drafts,signal){signal.throwIfAborted();const h=globalThis.__goalTest;if(h.run.revision!==revision)throw Error('CAS');const old=h.run.tasks.length;h.run.tasks=appendAgentGoalPlan(h.run,drafts);h.run.revision++;h.appends++;for(const t of h.run.tasks.slice(old))h.nodes.push({id:t.nodeId,type:t.kind,position:{x:0,y:0},data:{...t.data}});}
      export async function startAgentGoalBatch(id,signal){signal.throwIfAborted();const h=globalThis.__goalTest;assertOwned();h.batches++;for(const t of h.run.tasks.filter(t=>t.status!=='succeeded')){t.status='succeeded';t.outputFingerprint=t.id+'-fp-'+t.attempts.length;const node=h.nodes.find(n=>n.id===t.nodeId);node.data.fp=t.outputFingerprint;if(t.kind==='llmText'){node.data.result='修复后的完整剧本';t.attempts.push({id:t.id+'-attempt-'+t.attempts.length,status:'done',textOutput:node.data.result,outputFingerprint:t.outputFingerprint});h.afterBatch?.(t);continue;}const ids=Array.from({length:t.data.count??1},(_,i)=>t.id+'-asset-'+i);t.outputAssetIds=ids;t.attempts.push({id:t.id+'-attempt',status:'done',assetIds:ids,outputFingerprint:t.outputFingerprint});h.assets.push(...ids.map(id=>({id,kind:'image',name:'小雨参考',boardId:h.boardId,nodeId:t.nodeId,agentRun:{attemptId:t.id+'-attempt'}})));h.afterBatch?.(t);}h.run.status='succeeded';}
      function assertOwned(){if(!globalThis.__goalTest.owned)throw Error('缺少真实Host所有权端口');}
      export async function reworkAgentGoalTask(){throw Error('此用例不应返工');}`,
  });
  // 只读Store与独立签名模块边界沿用当前测试状态。
  modules.store+=`export const useAgentRuns={getState:()=>({loaded:true,runs:[globalThis.__goalTest.run]})};`;
  modules.modelsSignature=`export const agentModelsSignature=()=>globalThis.__goalTest.modelSignature;`;
  const builtin = new Set(['boardStore','agentStore','assetStore','skillStore','comfyStore','assetFiles']);
  const built = await build({logLimit:0,loader:{'.md':'text'}, stdin: {contents: "export * from './src/core/agentRuntime/goalSupervisorHost';export * from './src/core/agentRuntime/goalPlan';export * from './src/core/agentRuntime/content';export * from './src/core/capability';export {expandAgentGoalEvidenceView} from './src/core/agentRuntime/goalContext';export {agentFingerprint as sourceFingerprint} from './src/core/agentRuntime/fingerprint';export {agentTextSourceFromLedger,assertAgentTextPatchAccepted} from './src/core/agentRuntime/textRepairSources';",resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'isolated-host-boundaries',setup(b){blockUncoveredMultiStage(b);
    b.onResolve({filter:/.*/},args=>{const p=args.path.replaceAll('\\','/'),base=p.split('/').pop().replace(/\.ts$/,'');if(builtin.has(base)||base==='models'||base==='modelsSignature'||base==='store'&&p.includes('store')||base==='bridge'||base==='runtime'||base==='llm'||base==='pricing'||base==='budget')return {path:base,namespace:'goal-boundary'};});
    b.onLoad({filter:/.*/,namespace:'goal-boundary'},args=>({contents:modules[args.path],loader:'ts',resolveDir:resolve('.')}));
  }}] });
  const file=join(dir,'host.cjs');await writeFile(file,built.outputFiles[0].contents);
  const api=require(file);
  function state(goal='写剧本并生成3张角色参考图，规范排版整个画布，完整交付'){
    const g=api.createAgentGoalState(goal,'provider::chat','models-v1');
    const task={id:'script',goal:'完整剧本',kind:'llmText',data:{op:'custom',custom:'完整剧本',customMode:'create'},dependsOn:['brief'],inputs:[],agent:'script',skills:[],nodeId:'same_script',status:'succeeded',outputFingerprint:'script-fp',outputAssetIds:[],quality:[],attempts:[{id:'script-attempt',status:'done',textOutput:'角色：小雨；场景：旧书店；道具：红色雨伞。',outputFingerprint:'script-fp'}]};
    const brief={id:'brief',goal:'原始目标',kind:'prompt',data:{text:goal},dependsOn:[],inputs:[],agent:'planner',skills:[],nodeId:'same_brief',status:'succeeded',outputFingerprint:'brief-fp',outputAssetIds:[],quality:[],attempts:[]};
    const h={boardId:'board',modelSignature:'models-v1',saves:0,appends:0,batches:0,tools:0,prepares:0,verifies:0,modelCalls:0,assets:[],nodes:[{id:task.nodeId,type:'llmText',position:{x:0,y:0},data:{result:task.attempts[0].textOutput,fp:'script-fp'}}],run:{schemaVersion:1,id:'same',boardId:'board',conversationId:'conversation',goal,mode:'autonomous',status:'succeeded',revision:1,createdAt:1,updatedAt:1,summary:'首批',assumptions:[],questions:[],events:[],applied:true,modelsSignature:'models-v1',contextSignatures:{},planningCalls:1,goalSupervisor:g,tasks:[task],limits:{maxCalls:16,maxCost:10,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:30000,allowUnknownCost:true}}};
    h.run.tasks.push(brief);h.nodes.push({id:brief.nodeId,type:'prompt',position:{x:0,y:0},data:{text:goal,fp:'brief-fp'}});globalThis.__goalTest=h;installCurrentEvidenceFixture(h);return h;
  }
  // 本宿主测试的受控模型/执行器同步提供当前v1证据字段，仍由生产代码构建与核对证据包。
  function installCurrentEvidenceFixture(h) {
    h.run.contentPolicy=api.agentContentPolicy(h.run.goal);
    installTextEvidence(h,h.run.tasks.find(t=>t.id==='script'));
    h.run.goalLifecycle={schemaVersion:1,reviews:[],reworkCount:0,reworkedTaskIds:[],recoveryReceipts:[]};
    h.afterBatch=task=>{
      if(task.kind==='llmText'){installTextEvidence(h,task);return;}
      const attempt=task.attempts.at(-1),node=h.nodes.find(n=>n.id===task.nodeId);
      attempt.signature=task.inputSignature=task.id+'-input';node.data.inputSignature=attempt.signature;
      const assets=h.assets.filter(asset=>task.outputAssetIds.includes(asset.id));
      for(const asset of assets){asset.path=join(dir,asset.id+'.png');asset.agentRun={runId:h.run.id,taskId:task.id,attemptId:attempt.id};}
      const sourceSnapshot=api.sourceFingerprint({input:task.inputSignature,output:task.outputFingerprint,goal:h.run.goal,models:h.modelSignature,assets:assets.map(asset=>({id:asset.id,path:asset.path,boardId:asset.boardId,owner:asset.agentRun,deletedAt:asset.deletedAt}))});
      h.run.goalLifecycle.reviews.push({id:'controlled-media-review-'+task.id,taskId:task.id,attemptId:attempt.id,status:'done',sourceSnapshot,report:{verdict:'PASS',findings:[]}});
    };
  }
  function installTextEvidence(h,t) {
    const a=t.attempts.at(-1),n=h.nodes.find(n=>n.id===t.nodeId);
    t.textContract=api.agentTextContract(t.goal,t.data.custom);Object.assign(n.data,t.data);
    a.request=api.agentTextRequest(h.run,t,{texts:[]});assert(a.request);a.request.contractSnapshot=structuredClone(t.textContract);
    a.model='provider::chat';a.signature=t.inputSignature='script-input';n.data.inputSignature=a.signature;
    a.modelResponseText=JSON.stringify({artifact:'script',content:{起因:'小雨带着红色雨伞走进旧书店。',发展:'她向店主讲述来意，在窗前翻开一本旧书。',结果:'小雨收起红伞，带着找到的书离开。'},references:[],environmentSoundSources:[]});
    a.textOutput=api.renderAgentTextCandidate(a.request,JSON.parse(a.modelResponseText));n.data.result=a.textOutput;
    const request=api.agentTextReviewRequest(h.run.contentPolicy,t.textContract,a.textOutput);request.user=JSON.stringify({...JSON.parse(request.user),scope:JSON.parse(a.request.user).scope});request.contractSnapshot=structuredClone(t.textContract);
    a.contentReviews=[{id:'controlled-script-review',status:'done',model:a.model,request,responseText:JSON.stringify({passed:true,violations:[]}),checks:[{rule:'semantic-content',passed:true,evidence:'隔离模型审核响应，仅验证Host接线'}]}];
  }
  function completeEvidence(raw,summary) {
    const observation=typeof raw==='string'?JSON.parse(raw):raw,packet=api.expandAgentGoalEvidenceView(observation.deliveryEvidence);
    assert.equal(packet.schemaVersion,1);assert.deepEqual(Object.keys(packet.assessments),packet.requiredIds);
    assert(packet.rows.every(row=>row.candidateIds.length),JSON.stringify(packet.rows));
    return {action:'complete',summary,evidenceSchemaVersion:1,evidenceFingerprint:packet.sourceFingerprint,assessments:Object.fromEntries(packet.rows.map(row=>[row.id,{candidateIds:row.candidateIds,verdict:'supported',reason:'受控语义响应，仍由生产证据/交付门复核'}]))};
  }
  const freeze=h=>({action:'decompose',summary:'冻结原文交付要求',requirements:[{id:'semantic',title:'依剧本保持角色身份',kind:'assets',sourceText:'角色',source:'original-goal',required:true,minCount:1}]});
  const json=x=>JSON.stringify(x);
  let h=state();
  api.registerCapability({id:'assets.search',risk:'read',agentCallable:true,title:'检索',description:'检索真实资产',inputSchema:{type:'object',properties:{query:{type:'string'}}},validate:v=>v,confirm:()=>({type:'none'}),run:()=>{h.tools++;return {text:'真实检索',data:{assets:h.assets.map(a=>({id:a.id,name:a.name}))}}}});
  api.registerCapability({id:'canvas.arrange',meta:{category:'layout',costClass:'none',output:'canvas',landsOnCanvas:true,goalCallable:true},risk:'write',agentCallable:true,title:'排版',description:'preview/apply',inputSchema:{type:'object',properties:{operation:{enum:['preview','apply']},scope:{enum:['board']},handle:{type:'string'}}},validate:v=>v,confirm:()=>({type:'none'}),run:(args,ctx)=>{h.tools++;if(args.operation==='preview'){h.layoutSignal=ctx.signal;return {text:'预览',data:{handle:'actual-layout',scope:'board'}};}assert.equal(ctx.signal,h.layoutSignal);assert.equal(args.handle,'actual-layout');h.nodes.forEach((n,i)=>{n.position={x:i*500,y:100}});return {text:'已排版',data:{applied:true,receipt:{schemaVersion:1,boardId:h.boardId,scope:'board',nodePositions:h.nodes.map(n=>({id:n.id,...n.position}))}}};}});
  api.configureAgentGoalLifecycleHooks({beforeDecision:async()=>{h.prepares++},verifyDelivery:async()=>{h.verifies++;const receipt=h.run.goalSupervisor.toolReceipts.at(-1)?.result?.data?.receipt;return {ok:h.assets.length===3&&receipt?.scope==='board'&&receipt.nodePositions.every(p=>h.nodes.some(n=>n.id===p.id&&n.position.x===p.x&&n.position.y===p.y))};}});
  {const t=h.run.tasks[0],a=t.attempts.at(-1);api.agentTextSourceFromLedger(h.run,t,a);api.assertAgentTextPatchAccepted(a,h.run);assert(api.agentGoalCurrentPassedTexts(h.run).some(v=>v.id===t.id));}
  h.model=async raw=>{h.modelCalls++;const observation=JSON.parse(raw);assert.match(JSON.stringify(observation),/小雨/);assert.ok(observation.taskSchema);assert.ok(observation.capabilityCatalog.some(c=>c.id==='canvas.arrange'&&c.inputSchema.properties.operation));if(h.modelCalls===1)return json(freeze(h));if(h.modelCalls===2)return json({action:'append',summary:'按剧本角色生成三份参考',tasks:[{id:'image',goal:'小雨角色参考图',kind:'imageGen',data:{prompt:'小雨在旧书店，红伞',count:3},dependsOn:['script'],inputs:[],agent:'production',skills:[]}]});if(h.modelCalls===3)return json({action:'tool',summary:'检查真实资产',tool:'assets.search',args:{query:'小雨'}});if(h.modelCalls===4){assert.equal(observation.tools.at(-1).result.data.assets.length,3);return json({action:'tool',summary:'全画布排版预览',tool:'canvas.arrange',args:{operation:'preview',scope:'board'}})}if(h.modelCalls===5)return json({action:'tool',summary:'采用真实预览',tool:'canvas.arrange',args:{operation:'apply',handle:observation.tools.at(-1).result.data.handle}});return json(completeEvidence(observation,'逐条核对原目标'));};
  await api.continueAgentGoalSupervision('same');
  assert.equal(h.run.goalSupervisor.phase,'completed',h.run.goalSupervisor.stopReason);assert.equal(h.run.status,'succeeded');assert.equal(h.appends,1);assert.equal(h.batches,1);assert.equal(h.tools,3);assert.equal(h.modelCalls,6);assert.equal(h.prepares,6);assert.equal(h.verifies,1);assert.equal(h.run.tasks[0].attempts[0].id,'script-attempt');assert.equal(h.run.id,'same');assert.equal(h.run.goalSupervisor.toolReceipts.filter(r=>r.status==='done').length,3);checks+=11;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;let downgradedGateCalls=0;
  api.configureAgentGoalLifecycleHooks({verifyDelivery:async()=>{downgradedGateCalls++;return {ok:true}}});h.model=async()=>json({action:'complete',summary:'旧coverage不能取代本轮完整证据',coverage:h.run.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:['script'],evidence:'旧版自述'}))});
  await api.continueAgentGoalSupervision('same');assert.equal(h.run.goalSupervisor.phase,'stopped');assert.match(h.run.goalSupervisor.stopReason,/不能降级为旧coverage/);assert.equal(downgradedGateCalls,0);checks+=3;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;
  api.configureAgentGoalLifecycleHooks({});h.model=async raw=>json(completeEvidence(raw,'伪称完成'));
  await api.continueAgentGoalSupervision('same');assert.equal(h.run.goalSupervisor.phase,'stopped');assert.match(h.run.goalSupervisor.stopReason,/交付门/);checks+=2;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;let inlineWrites=0;
  api.registerCapability({id:'assets.organize',meta:{category:'asset',costClass:'none',goalCallable:true},risk:'write',title:'内联确认',description:'必须确认',inputSchema:{type:'object',properties:{}},validate:v=>v,confirm:()=>({type:'inline',prompt:'需用户明确确认'}),run:()=>{inlineWrites++;return {text:'不应执行'}}});
  h.model=async()=>json({action:'tool',summary:'要求确认',tool:'assets.organize',args:{}});await api.continueAgentGoalSupervision('same');assert.equal(inlineWrites,0);assert.match(h.run.goalSupervisor.stopReason,/用户确认/);assert.equal(h.run.goalSupervisor.toolReceipts[0].result.kind,'confirm');checks+=3;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;h.model=async()=>json({action:'tool',summary:'不能自我授权',tool:'assets.organize',args:{confirmed:true}});await api.continueAgentGoalSupervision('same');assert.equal(inlineWrites,0);assert.match(h.run.goalSupervisor.stopReason,/不能授予/);checks+=2;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;h.model=async()=>{h.modelCalls++;h.run.revision++;return json({action:'append',summary:'旧结果',tasks:[]})};await api.continueAgentGoalSupervision('same');assert.equal(h.appends,0);assert.equal(h.run.goalSupervisor.receipts[0].status,'unknown');await api.continueAgentGoalSupervision('same');assert.equal(h.modelCalls,1);checks+=3;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;const controller=new AbortController();h.model=async raw=>{h.modelCalls++;const decision=completeEvidence(raw,'迟到回复');controller.abort(Error('用户停止'));return json(decision)};await api.continueAgentGoalSupervision('same',controller.signal);assert.equal(h.run.goalSupervisor.receipts[0].status,'unknown');assert.equal(h.run.goalSupervisor.phase,'stopped');assert.equal(h.run.tasks[0].attempts[0].id,'script-attempt');checks+=3;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;h.model=async()=>{h.modelCalls++;return json({action:'wait',summary:'需要关键事实',question:{id:'audience',text:'目标读者？',options:['儿童']}})};await api.continueAgentGoalSupervision('same');assert.equal(h.run.goalSupervisor.phase,'waiting_user');const before=h.run.planningCalls;h.model=async raw=>{h.modelCalls++;assert.equal(JSON.parse(raw).question.answer,'儿童');return json({action:'wait',summary:'保存下一关键答案',question:{id:'tone',text:'语气？',options:['温暖']}})};await api.answerAgentPersistentGoal('same','audience','儿童');assert.equal(h.run.id,'same');assert.equal(h.run.planningCalls,before+1);assert.equal(h.assets.length,0);assert.equal(h.run.goalSupervisor.question.id,'tone');checks+=5;
  h.model=async raw=>{h.modelCalls++;const o=JSON.parse(raw);assert.deepEqual(o.answeredQuestions.map(q=>q.answer),['儿童','温暖']);return json({action:'wait',summary:'两条已答要求保留后继续',question:{id:'length',text:'字数？',options:['300字']}})};
  await api.answerAgentPersistentGoal('same','tone','温暖');
  assert.deepEqual(h.run.questions.filter(q=>q.answer).map(q=>q.answer),['儿童','温暖'],'两个真实回答必须回流原run.questions硬约束');assert.match(h.run.contentPolicy.source,/儿童/);assert.match(h.run.contentPolicy.source,/温暖/);assert.equal(h.run.goalSupervisor.question.id,'length');checks+=4;
  const followup={...h.run.tasks[0],textContract:{kind:'script',instruction:'按所有已确认要求写完整剧本'}};
  const nextText=api.agentTextRequest(h.run,followup,{texts:[]}), nextReview=api.agentTextReviewRequest(h.run.contentPolicy,followup.textContract,'儿童温暖剧本正文');
  assert.match(JSON.parse(nextText.user).originalRequirements,/目标读者？：儿童/);assert.match(JSON.parse(nextText.user).originalRequirements,/语气？：温暖/);assert.match(JSON.parse(nextReview.user).originalRequirements,/儿童[\s\S]*温暖/);checks+=3;
  h.model=async()=>json({action:'wait',summary:'不应重问已有关键事实',question:{id:'audience',text:'目标读者？',options:['儿童']}});await api.answerAgentPersistentGoal('same','length','300字');assert.equal(h.run.goalSupervisor.phase,'stopped');assert.match(h.run.goalSupervisor.stopReason,/已有真实回答/);assert.equal(h.run.questions.find(q=>q.id==='audience').answer,'儿童');checks+=3;

  h=state('只写剧本，不要生成图片或视频，也不要调整画布布局');api.configureAgentGoalLifecycleHooks({verifyDelivery:async()=>({ok:true})});h.model=async raw=>{h.modelCalls++;return h.modelCalls===1?json({action:'decompose',summary:'只冻结正向文字交付',requirements:[{id:'text-only',title:'仅剧本正文',source:'original-goal',required:true,kind:'text',sourceText:'只写剧本',minCount:1}]}):json(completeEvidence(raw,'仅文字目标完整交付'))};await api.continueAgentGoalSupervision('same');assert.equal(h.run.goalSupervisor.phase,'completed',h.run.goalSupervisor.stopReason);assert.equal(h.batches,0);assert.equal(h.tools,0);assert.equal(h.assets.length,0);checks+=4;
  h=state('只写剧本，不要生成图片或视频，也不要调整画布布局');h.run.goalSupervisor.manifestFrozen=true;h.model=async()=>json({action:'tool',summary:'不能违反原文调整布局',tool:'canvas.arrange',args:{operation:'preview',scope:'board'}});await api.continueAgentGoalSupervision('same');assert.equal(h.tools,0);assert.match(h.run.goalSupervisor.stopReason,/明确禁止调整画布布局/);checks+=2;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;let preparedOnce=false;
  api.configureAgentGoalLifecycleHooks({beforeDecision:async()=>{if(preparedOnce)return;preparedOnce=true;h.run.tasks[0].status='pending';h.run.tasks[0].outputFingerprint=undefined;h.run.revision++;return {reworked:true}},verifyDelivery:async()=>({ok:true})});h.model=async raw=>{h.modelCalls++;return json(completeEvidence(raw,'质量返工后复核'))};await api.continueAgentGoalSupervision('same');assert.equal(h.run.goalSupervisor.phase,'completed');assert.equal(h.batches,1);assert.equal(h.modelCalls,1);assert.equal(h.run.tasks[0].attempts.length,2);checks+=4;

  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;let gateCalls=0;
  api.configureAgentGoalLifecycleHooks({verifyDelivery:async()=>{gateCalls++;if(gateCalls===1){h.run.tasks[0].status='pending';h.run.tasks[0].outputFingerprint=undefined;h.run.revision++;return {ok:false,reworked:true,reason:'真实交付门质量FAIL，已定点返工'}}return {ok:true}}});h.model=async raw=>{h.modelCalls++;return json(completeEvidence(raw,'复核当前原稿'))};await api.continueAgentGoalSupervision('same');assert.equal(h.run.goalSupervisor.phase,'completed',h.run.goalSupervisor.stopReason);assert.equal(h.batches,1);assert.equal(h.modelCalls,2);assert.equal(h.run.goalSupervisor.receipts[0].status,'invalid');assert.equal(h.run.goalSupervisor.receipts[1].status,'accepted');assert.equal(h.run.tasks[0].attempts.length,2);checks+=6;

  // evidence v1在同一次提交中核源并封口：交付门后与提交内各核一次，第二次变化必须拒绝。
  h=state('写完整剧本');h.run.goalSupervisor.manifestFrozen=true;let reuseSourceChecks=0;
  api.configureAgentGoalLifecycleHooks({verifyDelivery:async()=>({ok:true,assertCurrent:()=>{reuseSourceChecks++;if(reuseSourceChecks===2)throw Error('最终完成提交前复用来源变化')}})});h.model=async raw=>json(completeEvidence(raw,'源未变才可交付'));await api.continueAgentGoalSupervision('same');assert.equal(reuseSourceChecks,2);assert.notEqual(h.run.goalSupervisor.phase,'completed');assert.match(h.run.goalSupervisor.stopReason,/复用来源变化/);checks+=3;
  h=state('写完整剧本');delete h.run.goalSupervisor;h.model=()=>{throw Error('旧run不能调用')};await api.continueAgentGoalSupervision('same');assert.equal(h.saves,0);checks++;
  console.log(`通过 ${checks} 项：实际Host生产续轮、真实能力信封、正文/目录、原文manifest、三图和排版门、关键回答、确认不可自授、CAS/取消/未知防重、旧run兼容。`);
} finally {delete globalThis.__goalTest;await rm(dir,{recursive:true,force:true});}
