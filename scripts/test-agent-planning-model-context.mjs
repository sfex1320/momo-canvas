const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 原registry+原Runtime实际规划消息AST块；仅隔离Store/模型传输，不发规划请求。
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import{pathToFileURL}from'node:url';
const root=process.cwd(),label=process.argv.find(v=>v.startsWith('--label='))?.slice(8)??'green';assert(/^[a-z0-9_-]+$/.test(label));const dir=path.join(agentEvidenceDir('planning-model-context'),label);await fs.mkdir(dir,{recursive:true});
let host=await fs.readFile(path.join(root,'scripts/test-agent-model-cost-context.mjs'),'utf8');host=host.slice(0,host.indexOf('\nconst tests=[];'));assert(host.length>0);host=host.replace('20261023-model-cost-context','20261023-planning-model-context');const needle="export {unitPriceFor} from './src/core/pricing';";assert.equal(host.split(needle).length,2);host=host.replace(needle,needle+"export * from './src/core/agentRuntime/plan';export * from './src/core/agentRuntime/capabilityDemand';export * from './src/core/agentRuntime/goalContext';export * from './src/core/agentRuntime/goalTaskScope';export {agentGoalModelRoleAllowed} from './src/core/agentRuntime/goalModelContext';export {assertAgentGoalTaskScope} from './src/core/agentRuntime/goalPlan';export {AGENT_DERIVED_TASK_CONTEXT} from './src/core/agentRuntime/derivedTask';");await fs.writeFile(dir+'/host.mjs',host+'\nexport {m,q,setup,provider,ts,sha};\n',{flag:'wx'});const{m,q,setup,provider,ts,sha}=await import(pathToFileURL(dir+'/host.mjs').href);
const runtimeText=await fs.readFile(path.join(root,'src/core/agentRuntime/runtime.ts'),'utf8'),runtime=ts.createSourceFile('runtime.ts',runtimeText,99,true),propose=runtime.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='proposeAgentGoal');
assert(propose);
const names=['scope','planningRegistry','planningModels','planningDemand','sourceImageSizes','taskSchema','planningCapabilities','messages'];
const vars=new Map();
function visit(node){
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&names.includes(node.name.text)){
    assert(!vars.has(node.name.text),node.name.text);
    vars.set(node.name.text,node.parent.parent.getText(runtime));
  }
  ts.forEachChild(node,visit);
}
visit(propose);
const block=names.map(name=>{assert(vars.has(name),'缺少实际规划声明 '+name);return vars.get(name);}).join('\n');
await fs.writeFile(dir+'/runtime-planning-block.ts',block,{flag:'wx'});
const fixtureContext=`
  const {goal,questions,templates}=scenario,previous=questions.length?{questions}:undefined,answeredQuestions=questions.filter(q=>q.answer);
  const run={goal,questions,contentPolicy:{source:goal}},mode='autonomous',limits={maxCalls:120},context={snapshot:{signatures:{}}};
  const prefs=q.agent,skillCatalog=[],useComfy={getState:()=>({templates})};
  const {AGENT_FIELDS,AGENT_ROLES,AGENT_DERIVED_TASK_CONTEXT,agentGoalTaskScope,agentGoalFutureTaskSchema,agentGoalDerivedTaskCatalog,agentGoalModelRoleAllowed,compactAgentGoalContext,projectAgentCapabilityContext}=planningApi;`;
const runtimePayload=new Function('q','agentModelRegistry','agentPlanningModelContext','textRouting','planningApi','scenario',
  ts.transpile(fixtureContext+'\n'+block+'\nreturn {value:JSON.parse(messages[0].text),taskSchema};',{target:99}));
function payload(routing,{goal='原用户目标',questions=[],templates=[]}={}){
  let reads=0,projections=0,projectionKeys;
  const sent=runtimePayload(q,()=>{reads++;return m.agentModelRegistry();},rows=>{
    projections++;projectionKeys=rows.map(r=>r.key);return m.agentPlanningModelContext(rows);
  },routing,m,{goal,questions,templates});
  return {...sent,reads,projections,projectionKeys};
}
function fixture(){const providers=Array.from({length:5},(_,i)=>{const p=provider('p'+i,{chat:['gpt-5-test','claude-haiku'],image:['gpt-image-1','seedream-test','nano-banana'],video:['kling-2','sora-2']});if(i===1){p.models.chat.protocol='codex';p.models.image.protocol='codex'}if(i===2){p.models.chat.protocol='ollama';p.baseUrl='http://127.0.0.1:11434'}if(i===3)p.models.image.protocol='gemini';if(i===4)p.models.image.protocol='custom:route';return p});setup(providers,{gpt:{perIn1K:0,perOut1K:0.15}});q.settings.customProtocols=[{id:'route',role:'image',submit:{url:'https://private.invalid',body:'{"size":"{{size}}","quality":"{{quality}}"}'}}];q.agent={modelId:'p0::gpt-5-test',imageModelId:'p0::gpt-image-1',videoModelId:'p0::kling-2'};}
function restore(projected){const legend=projected.modelContextLegend;return projected.models.map(row=>{const{costEstimate,imageRequestTiers,...original}=row,{context,...cost}=costEstimate,full={...original,costEstimate:{...cost,...legend.costContexts[context]}};if(imageRequestTiers){const{context,tiers,notice}=imageRequestTiers;full.imageRequestTiers={...legend.imageRequestContexts[context],notice,tiers:tiers.map(({presentation,...tier})=>({...tier,...legend.tierPresentations[presentation]}))}}return full})}
const tests=[];let sizeMetrics;async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});console.log('PASS '+name)}catch(e){tests.push({name,status:'FAIL',error:String(e.stack??e)});console.log('FAIL '+name+': '+e)}}
await test('原Runtime实际规划payload消除重复说明，保留models数组且fixture字节至少减少25%',()=>{fixture();const raw=m.agentModelRegistry(),sent=payload();assert.equal(raw.length,35);assert(Array.isArray(sent.value.models));assert(sent.value.modelContextLegend,'原规划请求仍重复附完整目录，没有共享说明');const before=Buffer.byteLength(JSON.stringify({models:raw})),after=Buffer.byteLength(JSON.stringify({models:sent.value.models,modelContextLegend:sent.value.modelContextLegend}));sizeMetrics={models:raw.length,beforeBytes:before,afterBytes:after,reduction:1-after/before,metric:'fixture UTF-8 JSON bytes, not token measurement'};assert(after<=before*0.75,JSON.stringify(sizeMetrics));assert.equal(sent.reads,1);assert.equal(sent.projections,1);});
await test('共享说明可逐字还原全部旧字段/成本数值null状态/每个档位文案patch及空notice，原目录设置不变',()=>{fixture();const raw=m.agentModelRegistry(),before=JSON.stringify(raw),settings=structuredClone(q.settings),projected=m.agentPlanningModelContext(raw);assert.deepEqual(restore(projected),raw);assert.equal(JSON.stringify(raw),before);assert.deepEqual(m.agentModelRegistry(),raw);assert.deepEqual(q.settings,settings);assert.equal(JSON.stringify(m.agentPlanningModelContext(raw)),JSON.stringify(projected));assert(projected.models.some(r=>r.imageRequestTiers?.tiers.length===0&&r.imageRequestTiers.notice));assert.equal(projected.modelContextLegend.units.currency,'CNY');assert.equal(q.writes,0);assert.equal(q.remoteCalls,0);assert.equal(q.budgetCalls,0);});
await test('纯投影不读取配置或修改冻结快照，空目录与调用方给定子集顺序均保留',()=>{fixture();const raw=m.agentModelRegistry(),freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v)}return v};freeze(raw);const descriptor=Object.getOwnPropertyDescriptor(q,'settings');Object.defineProperty(q,'settings',{configurable:true,get:()=>{throw Error('纯投影不得读取配置')}});try{const input=[raw[4],raw[0]],projected=m.agentPlanningModelContext(input);assert.deepEqual(projected.models.map(r=>r.key),['p2::gpt-5-test','p0::gpt-5-test']);assert.deepEqual(restore(projected),input);projected.models[1].costEstimate.unitPrices.perIn1K=123;assert.equal(raw[0].costEstimate.unitPrices.perIn1K,0);const empty=m.agentPlanningModelContext([]);assert.deepEqual(empty.models,[]);assert.deepEqual(empty.modelContextLegend.costContexts,[]);assert.deepEqual(empty.modelContextLegend.imageRequestContexts,[]);assert.deepEqual(empty.modelContextLegend.tierPresentations,[]);}finally{Object.defineProperty(q,'settings',descriptor)}});
await test('未知/部分未知/显式0与套餐/本地边界不丢失，也不变成完整可比API报价',()=>{setup([provider('api',{chat:['qa-unknown','gpt-5-zero'],image:['qa-zero'],video:['qa-unknown']}),provider('quota',{chat:['gpt-5-zero'],image:['gpt-image-1']},'codex'),provider('local',{chat:['qwen-test']},'llamacpp')],{'gpt-5-zero':{perIn1K:0},'qa-zero':{perImage:0}});const raw=m.agentModelRegistry(),projected=m.agentPlanningModelContext(raw);assert.deepEqual(restore(projected),raw);assert.deepEqual(projected.models.find(r=>r.key==='api::qa-unknown'&&r.role==='chat').costEstimate.unitPrices,{perIn1K:null,perOut1K:null});const partial=projected.models.find(r=>r.key==='api::gpt-5-zero').costEstimate;assert.deepEqual(partial.unitPrices,{perIn1K:0,perOut1K:null});assert.equal(partial.completeness,'partial');assert.equal(projected.models.find(r=>r.key==='api::qa-zero').costEstimate.unitPrices.perImage,0);for(const row of projected.models.filter(r=>r.key.startsWith('quota::')||r.key.startsWith('local::'))){assert.equal(row.costEstimate.completeness,'not-api-priced');assert(Object.values(row.costEstimate.unitPrices).every(v=>v===null));const context=projected.modelContextLegend.costContexts[row.costEstimate.context];assert.equal(context.actualBillVerified,false);assert.notEqual(context.basis,'existing-pricing-estimate')}});
await test('原Runtime先保留textRouting名单过滤再一次投影，原顺序/本地范围/锁与规划身份均不变',()=>{fixture();const policy={lockKey:'p2::claude-haiku',planningModelKey:'p0::gpt-5-test',scope:'local-text',excludeKeys:['p0::gpt-5-test']},routing={policy,candidates:[{key:'p2::claude-haiku'},{key:'p2::gpt-5-test'}]},sent=payload(routing),keys=['p2::gpt-5-test','p2::claude-haiku'];assert.deepEqual(sent.projectionKeys,keys);assert.deepEqual(sent.value.models.map(r=>r.key),keys);assert(sent.value.models.every(r=>r.role==='chat'&&r.protocol==='ollama'));assert.equal(sent.reads,1);assert.equal(sent.projections,1);assert.deepEqual(sent.value.lockedModels,{chat:'p2::claude-haiku',planning:'p0::gpt-5-test'});assert.deepEqual(sent.value.textRouting,policy);const full=m.agentModelRegistry();assert.deepEqual(restore({models:sent.value.models,modelContextLegend:sent.value.modelContextLegend}),JSON.parse(JSON.stringify(full.filter(r=>keys.includes(r.key)))));assert.equal(q.writes,0);assert.equal(q.remoteCalls,0);assert.equal(q.budgetCalls,0);});
function schemaKinds(schema){
  const resolve=node=>node.$ref?schema.$defs[node.$ref.split('/').at(-1)]:node;
  const items=resolve(resolve(schema.properties.tasks).items);
  return new Set(items.anyOf.map(v=>resolve(resolve(v).properties.kind).const));
}
await test('首轮真实规划目录、模型锁和 Comfy 遵循原话和已答限制',()=>{
  const roles={chat:['text'],image:['picture'],video:['movie'],audio:['speech']};
  setup([provider('fixture',roles)]);
  q.agent={modelId:'fixture::text',imageModelId:'fixture::picture',videoModelId:'fixture::movie'};
  const templates=[{id:'fixture-workflow',name:'既有流程模板'}];
  const cases=[
    {goal:'不要生成图片。导出已有素材为 PSD。',questions:[],roles:['chat','video','audio']},
    {goal:'不要生成图片。不要生成视频。导出已有素材为 PSD。',questions:[],roles:['chat','audio']},
    {goal:'不要生成视频。导出已有素材为 PSD。',questions:[{text:'还有限制吗？',answer:'不要生成图片。'}],roles:['chat','audio']},
    {goal:'整理已有素材。',questions:[{text:'不要生成图片和视频？'}],roles:Object.keys(roles)},
  ];
  for(const scenario of cases){
    const {goal,questions}=scenario,label=JSON.stringify({goal,questions});
    const {value,taskSchema}=payload(undefined,{goal,questions,templates});
    const expected=new Set([...schemaKinds(m.agentPlanJsonSchema([],[]))].filter(kind=>{
      try{m.assertAgentGoalTaskScope({goal,questions},[{kind}]);return true;}
      catch(error){assert.match(error.message,/明确禁止该媒体生成/,label);return false;}
    }));
    const derived=Object.keys(value.derivedTasks).filter(kind=>kind!=='dependency');
    const advertised=new Set([...schemaKinds(value.taskSchema),...(value.taskSchema._momoCapabilityIndex??[]).map(item=>item.kind),...derived]);
    assert.deepEqual(schemaKinds(taskSchema),expected,label);
    assert.deepEqual(advertised,expected,label);
    assert.deepEqual(new Set(Object.keys(value.tools)),expected,label);
    assert.deepEqual(new Set(derived),new Set([...expected].filter(kind=>Object.hasOwn(m.AGENT_DERIVED_TASK_CONTEXT,kind))),label);
    assert(expected.has('psdExport'),label);
    assert.equal(expected.has('svgDraw'),scenario.roles.includes('image'),label);
    assert.deepEqual(value.models.map(row=>row.role),scenario.roles,label);
    assert.deepEqual(Object.keys(value.lockedModels),scenario.roles.filter(role=>role!=='audio'),label);
    assert.deepEqual(value.comfyTemplates,expected.has('comfy')?templates:[],label);
  }
  assert.equal(q.writes,0);assert.equal(q.remoteCalls,0);assert.equal(q.budgetCalls,0);
});
const result={at:new Date().toISOString(),pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,tests,sizeMetrics,runtimeBlock:{source:'src/core/agentRuntime/runtime.ts',sha256:sha(runtimeText),extractedSha256:sha(block),note:'执行原proposeAgentGoal实际messages及投影声明AST，未执行完整规划/模型传输'},modelCalls:0,providerQueries:0,uploads:0,appConnections:0};await fs.writeFile(dir+'/result.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
