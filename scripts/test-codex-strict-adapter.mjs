// 真实纯函数与运输边界桩；不启动运行器、原生服务或模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let passed=0,failed=0,network=0;
const oldFetch=globalThis.fetch,deny=()=>{network++;throw Error('禁止网络');};
globalThis.fetch=deny;
const state=globalThis.__strictAdapterTest={requests:[],text:'',deltas:[]};
const check=async(name,fn)=>{try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.stack);}};
async function bundle(contents,mocks={},dev=true){
 const result=await build({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},logLevel:'silent',define:{'import.meta.env.DEV':String(dev)},plugins:[{name:'禁网桩',setup(b){
  b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'stub'};});
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:process.cwd()}));
 }}]});
 const mod={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,require);return mod.exports;
}
const parse=async path=>ts.createSourceFile(path,await fs.readFile(path,'utf8'),ts.ScriptTarget.Latest,true);
function declarations(file,names){return names.map(name=>{const n=file.statements.find(n=>ts.isFunctionDeclaration(n)?n.name?.text===name:ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(file)===name));assert.ok(n,'缺真实声明 '+name);return n.getText(file);}).join('\n');}
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;};
const closed=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const nullable=s=>({anyOf:[s,{type:'null'}]});
// 按声明位置独立配对原名和线上键，不调用待测restore构造模型响应。
function orderedResponse(original,transport,value){
 if(Array.isArray(original.anyOf)){
  const indices=original.anyOf.flatMap((branch,index)=>fits(branch,value)?[index]:[]);assert.equal(indices.length,1,'正例必须唯一匹配严格Schema分支');
  return orderedResponse(original.anyOf[indices[0]],transport.anyOf[indices[0]],value);
 }
 if(value&&typeof value==='object'&&!Array.isArray(value)&&original.properties){
  const names=Object.keys(original.properties),keys=Object.keys(transport.properties);assert.equal(keys.length,names.length);
  return Object.fromEntries(Object.entries(value).map(([name,item])=>{const index=names.indexOf(name);assert.ok(index>=0,'正例不能含未知字段');const key=keys[index];return[key,orderedResponse(original.properties[name],transport.properties[key],item)];}));
 }
 if(Array.isArray(value)&&original.items)return value.map(item=>orderedResponse(original.items,transport.items,item));
 return structuredClone(value);
}
function fits(schema,value){
 const same=(a,b)=>{try{assert.deepEqual(a,b);return true;}catch{return false;}},object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
 if(Object.hasOwn(schema,'const')&&!same(value,schema.const))return false;
 if(schema.enum&&!schema.enum.some(item=>same(value,item)))return false;
 if(schema.anyOf&&!schema.anyOf.some(branch=>fits(branch,value)))return false;
 if(schema.type&&!(Array.isArray(schema.type)?schema.type:[schema.type]).some(type=>type==='null'?value===null:type==='object'?object(value):type==='array'?Array.isArray(value):type==='integer'?Number.isInteger(value):typeof value===type))return false;
 if(schema.properties){
  if(!object(value)||(schema.required??[]).some(key=>!Object.hasOwn(value,key)))return false;
  if(schema.additionalProperties===false&&Object.keys(value).some(key=>!Object.hasOwn(schema.properties,key)))return false;
  if(!Object.entries(schema.properties).every(([key,child])=>!Object.hasOwn(value,key)||fits(child,value[key])))return false;
 }
 if(Array.isArray(value)&&((schema.minItems!==undefined&&value.length<schema.minItems)||(schema.maxItems!==undefined&&value.length>schema.maxItems)))return false;
 return !Array.isArray(value)||!schema.items||value.every(item=>fits(schema.items,item));
}
const card={id:'codex-membership',model:'codex-chat',protocol:'codex'},signal=new AbortController().signal;
// 仅替换原生Codex运输；HTTP/工具/Store等依赖保留真实模块，global fetch禁止网络。
const mocks={
 codexBridge:`export const codexText=async(r,s,p)=>{const t=globalThis.__strictAdapterTest;t.requests.push(r);for(const delta of t.deltas)p({delta});return{text:t.text};};`,
};
try{
 const adapter=await bundle(`export * from './src/core/services/codexOutputSchema.ts';`);
 await check('适配器已导出',()=>assert.equal(typeof adapter.codexStrictSchemaAdapter,'function'));
 if(typeof adapter.codexStrictSchemaAdapter==='function'){
  const adapt=adapter.codexStrictSchemaAdapter,reason=adapter.codexOutputSchemaIncompatibility;
  const onlineSchema=schema=>adapter.sanitizeCodexOutputSchema(adapter.codexKeyOrderSchemaAdapter(reason(schema)?adapt(schema).schema:schema).schema);
  const [plan,host,local,goal,supervisor,continuation]=await Promise.all(['plan','goalSupervisorHost','localExecutionScope','goalPlan','goalSupervisor','goalContinuationWindow'].map(n=>parse('src/core/agentRuntime/'+n+'.ts')));
  const review=await parse('src/core/agentRuntime/content.ts');
  // 抽取真实声明避免加载Store、文件服务和运行器；夹具无localExecutionScope，不触发其它本地权限路径。
  const localScope = `import {agentFingerprint as fp} from './src/core/agentRuntime/fingerprint.ts';
   ${declarations(local,['object','id','same','own','fileName','localKinds','proveAgentLocalImageTemplate','agentLocalExecutionKindAllowed','agentLocalExecutionHasImageProof','projectAgentLocalExecutionTaskSchema'])}`;
  const api=await bundle(`import {AGENT_IMAGE_MAX_COUNT} from './src/core/imageCount.ts';
 import {AGENT_IMAGE_OUTPUT_FIELDS,agentImageOutputFieldSchema,validateAgentImageOutputData} from './src/core/agentRuntime/imageOutputOptions.ts';
 import {AGENT_DERIVED_FIELDS,agentDerivedFieldSchema,isAgentDerivedKind,validateAgentDerivedData,validateAgentDerivedSources,assertAgentSeedvrAvailable,resolveAgentEnhanceTarget} from './src/core/agentRuntime/derivedTask.ts';
 import {getAgentDerivedCapability} from './src/core/agentRuntime/derivedCapabilities/index.ts';
 import {agentGoalTaskScope} from './src/core/agentRuntime/goalTaskScope.ts';
 import {agentGoalProhibitedKinds,agentGoalRunProhibitedKinds} from './src/core/agentRuntime/goalMediaScope.ts';
 import {projectAgentLocalExecutionTaskSchema} from './src/core/agentRuntime/localExecutionScope.ts';
 import {isExactReuseRequirement} from './src/core/agentRuntime/reusedAssetEvidence.ts';
   ${declarations(plan,['AGENT_ROLES','AGENT_FIELDS','agentPlanJsonSchema','agentGoalFutureTaskSchema','object','keys','str','list','validateAgentPlan'])}
   ${declarations(goal,['text','freezeAgentGoalManifest'])}
   ${declarations(host,['continuationArgsSchema','continuationDecisionSchema'])}
   ${declarations(continuation,['need','same','windowLayoutTools','agentGoalContinuationStage'])}
   import {agentFingerprint as fp} from './src/core/agentRuntime/fingerprint.ts';
   ${declarations(supervisor,['assertDistinctAgentGoalOptions','parseDecision'])}
   export {AGENT_TEXT_LABELS,agentTextGenerationSchema,renderAgentTextCandidate,agentTextRepairSchema,materializeAgentTextCandidate} from './src/core/canvasTask/textContract.ts';
   export {agentDesignObjectGenerationSchema} from './src/core/agentRuntime/designObjectProtocol.ts';
   export {validateOriginalPosterSpec} from './src/core/poster/originalPosterSchema.ts';
   ${declarations(review,['AGENT_TEXT_REVIEW_SCHEMA','agentTextReviewQuotes','agentTextReviewRules','agentTextReviewSchema'])}
   export {parseDecision,continuationDecisionSchema};
   export {agentGoalDecisionJsonSchema} from './src/core/agentRuntime/goalDecisionSchema.ts';`,{localExecutionScope:localScope});
  const fixturePath=(process.cwd()+'/work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json');
  const fixtureBytes=await fs.readFile(fixturePath),fixture=JSON.parse(fixtureBytes),run=freeze(fixture.run);
  const skillIds=['test-skill'],contextIds=['context-image'],tools=[{id:'canvas.arrange'}];
  const planSchema=api.agentPlanJsonSchema(skillIds,contextIds),future=api.agentGoalFutureTaskSchema(run,skillIds,contextIds);
  const unfrozen={...run,goalSupervisor:{...run.goalSupervisor,manifestFrozen:false}},frozen={...run,goalSupervisor:{...run.goalSupervisor,manifestFrozen:true}};
  const decomposeSchema=api.agentGoalDecisionJsonSchema(unfrozen,future,tools),decisionSchema=api.agentGoalDecisionJsonSchema(frozen,future,tools);
  const continuationRun={...frozen,goalContinuationWindow:{id:'test-window'}};
  const continuationSchema=api.continuationDecisionSchema(continuationRun,decisionSchema);
  for(const [name,schema]of [['agentPlanJsonSchema',planSchema],['agentGoalFutureTaskSchema',future],['agentGoalDecisionJsonSchema 未冻结',decomposeSchema],['agentGoalDecisionJsonSchema 冻结',decisionSchema],['continuationDecisionSchema 预览',continuationSchema]])await check('真实schema '+name+' 适配',()=>{
   const before=structuredClone(schema);freeze(schema);assert.ok(reason(schema));const a=adapt(schema);assert.ok(a);assert.equal(reason(a.schema),undefined);assert.equal(a.schema.type,'object');assert.ok(a.schema.properties);assert.deepEqual(schema,before);console.log('SCHEMA '+name+': '+reason(schema)+' => 通过');
  });
  const original={summary:'规划',assumptions:[],questions:[],tasks:[
   {id:'brief',goal:'目标',kind:'prompt',data:{text:'场景'},dependsOn:[],inputs:[],agent:'planner',skills:[]},
   {id:'comfy',goal:'图片',kind:'comfy',data:{templateId:'test-template',params:{steps:20,enabled:false,prompt:'雨夜'}},dependsOn:['brief'],inputs:['context-image'],agent:'production',skills:['test-skill']},
   {id:'script',goal:'正文',kind:'llmText',data:{op:'custom',custom:'写出正文',customMode:'create'},dependsOn:['brief'],inputs:[],agent:'script',skills:[]},
  ]};
  // 人工构造严格响应；不借助待测转换器生成期望值。
  const wire={...original,tasks:[
   {...original.tasks[0],priority:null},
   {...original.tasks[1],priority:null,data:{...original.tasks[1].data,variantId:null,params:'{"steps":20,"enabled":false,"prompt":"雨夜"}'}},
   {...original.tasks[2],priority:null,data:{...original.tasks[2].data,modelId:null}},
  ]};
  const planAdapter=adapt(planSchema);
  await check('规划往返：priority缺省、Comfy自由参数及llmText custom',()=>{const snapshot=structuredClone(wire),r=planAdapter.restore(freeze(wire));assert.deepEqual(r,original);assert.deepEqual(wire,snapshot);assert.doesNotThrow(()=>api.validateAgentPlan(r,contextIds));assert.equal(Object.hasOwn(r.tasks[0],'priority'),false);});
  await check('llmText普通操作与显式priority/false/0/空串不被误改',()=>{
   const value={...original,tasks:[original.tasks[0],{...original.tasks[2],priority:0,data:{op:'optimize',modelId:'local-chat'}}]},input={...value,tasks:[wire.tasks[0],{...value.tasks[1],data:{...value.tasks[1].data,custom:null,customMode:null}}]};
   assert.deepEqual(planAdapter.restore(input),value);assert.doesNotThrow(()=>api.validateAgentPlan(planAdapter.restore(input),contextIds));
   const a=adapt({...closed({x:{type:'string'},b:{type:'boolean'},n:{type:'number'}}),required:[]}),v={x:'',b:false,n:0};assert.deepEqual(a.restore(v),v);
  });
  const decompose={action:'decompose',summary:'补充要求',requirements:[{id:'req-extra-1',title:'原目标',sourceText:run.goalSupervisor.originalGoal,kind:'goal',required:true,source:'original-goal'}]};
  const tool={action:'tool',summary:'整理画布',tool:'canvas.arrange',args:{operation:'preview',scope:'board',runId:run.id,names:{title:'雨夜'},gap:64}};
  const complete={action:'complete',summary:'覆盖记录',coverage:[{deliverableId:'full-goal',taskIds:['script'],evidence:'本例仅验证协议形状，不宣称真实交付。'}]};
  const cases=[
   ['decompose无minCount/scope',decomposeSchema,decompose,{value:{...decompose,requirements:[{...decompose.requirements[0],minCount:null,scope:null}]}}],
   ['tool自由args',decisionSchema,tool,{value:{...tool,args:JSON.stringify(tool.args)}}],
   ['complete coverage无toolReceiptIds',decisionSchema,complete,{value:{...complete,coverage:[{...complete.coverage[0],toolReceiptIds:null}]}}],
   ['append含规划任务',decisionSchema,{action:'append',summary:'追加',tasks:original.tasks},{value:{action:'append',summary:'追加',tasks:wire.tasks}}],
   ['continuation缺省direction/gap',continuationSchema,{action:'tool',summary:'预览',tool:'canvas.arrange',args:{operation:'preview',scope:'board',runId:run.id}},{value:{action:'tool',summary:'预览',tool:'canvas.arrange',args:{operation:'preview',scope:'board',runId:run.id,direction:null,gap:null}}}],
  ];
  for(const [name,schema,value,input]of cases)await check('决定往返 '+name,()=>{
   const r=adapt(schema).restore(freeze(input));assert.deepEqual(r,value);assert.deepEqual(api.parseDecision(JSON.stringify(r)),value);
   if(r.action==='decompose')assert.doesNotThrow(()=>api.freezeAgentGoalManifest(unfrozen,r.requirements));
   if(r.action==='append')assert.doesNotThrow(()=>api.validateAgentPlan({...original,tasks:r.tasks},contextIds));
  });
  await check('非法自由对象JSON保留，由原计划/决定校验拒绝',()=>{
   for(const bad of ['not-json','[]','null','42','"text"']){
    const v=structuredClone(wire);v.tasks[1].data.params=bad;const r=planAdapter.restore(v);assert.equal(r.tasks[1].data.params,bad);assert.throws(()=>api.validateAgentPlan(r,contextIds));
    const d=adapt(decisionSchema).restore({value:{...tool,args:bad}});assert.equal(d.args,bad);assert.throws(()=>api.parseDecision(JSON.stringify(d)));
   }
  });
  await check('必填null保留，由原校验拒绝',()=>{const v=structuredClone(wire);v.tasks[1].data.templateId=null;const r=planAdapter.restore(v);assert.equal(r.tasks[1].data.templateId,null);assert.throws(()=>api.validateAgentPlan(r,contextIds));});
  await check('未知键原样保留，由原校验拒绝',()=>{const v=structuredClone(wire);v.tasks[0].unknown={x:null};const r=planAdapter.restore(v);assert.deepEqual(r.tasks[0].unknown,{x:null});assert.throws(()=>api.validateAgentPlan(r,contextIds));});
  await check('约束与业务数据深拷贝，可选null仅作传输占位',()=>{
   const s={...closed({id:{type:'string',pattern:'^a',minLength:1,maxLength:5,description:'标识'},n:{type:'integer',minimum:0,maximum:9},list:{type:'array',uniqueItems:true,minItems:1,maxItems:3,items:{enum:['a','b']}},literal:{const:{type:'object',x:[1,2]}}}),required:['id','literal'],description:'原说明'};
   const a=adapt(s);assert.deepEqual(a.schema,{...s,required:['id','n','list','literal'],properties:{id:s.properties.id,n:nullable(s.properties.n),list:nullable(s.properties.list),literal:s.properties.literal}});
   a.schema.properties.literal.const.x.push(3);assert.deepEqual(s.properties.literal.const.x,[1,2]);
  });
  await check('自由对象含properties或无properties均转JSON字符串且保留其它关键字',()=>{
   const s={type:'object',description:'参数',properties:{x:{type:'string'}},required:['x'],additionalProperties:true,title:'原标题'};
   const a=adapt(s);assert.deepEqual(a.schema,closed({value:{type:'string',description:'参数；填写JSON对象字符串',title:'原标题'}}));assert.deepEqual(a.restore({value:'{"x":"a","extra":null}'}),{x:'a',extra:null});
   assert.deepEqual(adapt({type:'object',additionalProperties:false}).restore({value:'{}'}),{});
  });
  await check('根数组/标量包裹且逐项还原，不改合法值',()=>{
   const a=adapt({type:'array',items:{...closed({x:{type:'string'}}),required:[]}});assert.deepEqual(a.restore({value:[{x:null},{x:'a',extra:1}]}),[{}, {x:'a',extra:1}]);
   assert.equal(adapt({type:'string',pattern:'a'}).restore({value:'abc'}),'abc');
   const s=closed({x:{type:['string','null']},n:{type:'number'},b:{type:'boolean'}}),value={x:null,n:0,b:false};assert.deepEqual(adapt(s).restore(value),value);
  });
  await check('anyOf无唯一const匹配保持原样；单分支可还原',()=>{
   const branch=tag=>({...closed({kind:{const:tag},x:{type:'string'}}),required:['kind']});
   const a=adapt({type:'object',anyOf:[branch('a'),branch('b')]});assert.deepEqual(a.restore({value:{kind:'a',x:null}}),{kind:'a'});assert.deepEqual(a.restore({value:{kind:'none',x:null}}),{kind:'none',x:null});
   assert.deepEqual(adapt({anyOf:[branch('a'),branch('a')]}).restore({value:{kind:'a',x:null}}),{kind:'a',x:null});
   assert.deepEqual(adapt({anyOf:[branch('a')]}).restore({value:{kind:'a',x:null}}),{kind:'a'});
  });
  await check('同判别位置enum仍重叠时不猜分支，无const的enum不择分支',()=>{
   const branch=kind=>({...closed({kind,x:{type:'string'}}),required:['kind']}),input={value:{kind:'a',x:null}};
   assert.deepEqual(adapt({anyOf:[branch({const:'a'}),branch({enum:['a','b']})]}).restore(input),input.value);
   assert.deepEqual(adapt({anyOf:[branch({enum:['a']}),branch({enum:['b']})]}).restore(input),input.value);
  });
  await check('restore绑定独立原schema快照且可重复调用',()=>{
   const s={...closed({optional:{type:'string'}}),required:[]},a=adapt(s),v={optional:null,unknown:{x:1}};s.required.push('optional');a.schema.required.length=0;
   assert.deepEqual(a.restore(v),{unknown:{x:1}});assert.deepEqual(a.restore(v),{unknown:{x:1}});assert.deepEqual(v,{optional:null,unknown:{x:1}});
  });
  await check('不支持引用/组合、循环与过深schema保守失败',()=>{
   for(const s of [true,{$ref:'#/x'}, {oneOf:[closed({})]}, {...closed({}),patternProperties:{'.*':{type:'string'}}}])assert.equal(adapt(s),undefined);
   const cyclic=closed({});cyclic.properties.self=cyclic;cyclic.required=['self'];assert.equal(adapt(cyclic),undefined);
   let deep={type:'string'};for(let i=0;i<140;i++)deep={type:'array',items:deep};assert.equal(adapt(deep),undefined);
  });
  const llm=await bundle(`export {chatStream} from './src/core/services/llm.ts';`,mocks);
  const strict=closed({passed:{type:'boolean'}});
  await check('Codex普通兼容schema原名及传输字节不变，增量透传且最终字段还原',async()=>{
   const before=structuredClone(strict),expected=onlineSchema(strict),value={passed:true};
   assert.equal(JSON.stringify(expected),JSON.stringify(strict));state.text='{"passed":true}';state.deltas=[state.text];const updates=[];
   const r=await llm.chatStream(card,[{role:'user',text:'审核'}],{jsonSchema:strict,system:'系统',conversationId:'会话',signal,onText:(...a)=>updates.push(a)});
   assert.deepEqual(state.requests.at(-1),{mode:'chat',conversationId:'会话',system:'系统\n\n只输出单行紧凑 JSON，不要缩进或换行',messages:[{role:'user',text:'审核'}],outputSchema:expected});assert.equal(JSON.stringify(state.requests.at(-1).outputSchema),JSON.stringify(expected));assert.notEqual(state.requests.at(-1).outputSchema,strict);assert.deepEqual(strict,before);
   assert.equal(r.text,JSON.stringify(value));assert.deepEqual(JSON.parse(r.text),value);assert.deepEqual(updates,[[state.text,state.text],[JSON.stringify(value),'']]);
  });
  const liveSchemas={};
  for(const [name,schema]of [['plan',planSchema],['decompose',decomposeSchema],['decision',decisionSchema],['continuation',continuationSchema]])await check('Codex真实 '+name+' 最终发送清除uniqueItems且原schema不变',async()=>{
   const before=structuredClone(schema);if(name==='decompose'||name==='decision')assert.equal(JSON.stringify(schema).includes('"uniqueItems":true'),true);state.text='{}';state.deltas=[];
   await llm.chatStream(card,[],{jsonSchema:schema});const sent=state.requests.at(-1).outputSchema;
   assert.ok(sent);assert.equal(JSON.stringify(sent),JSON.stringify(onlineSchema(schema)));assert.equal(JSON.stringify(sent).includes('"uniqueItems":'),false);assert.equal(reason(sent),undefined);assert.deepEqual(schema,before);assert.notEqual(sent,schema);liveSchemas[name]=sent;
  });
  await check('Codex原兼容道具合同保序并仅清除引用资产uniqueItems，深拷贝且不改原schema',async()=>{
   const schema=api.agentTextGenerationSchema('prop',['asset-a','asset-b'],[],1),before=structuredClone(schema),expected=structuredClone(schema);
   assert.equal(schema.properties.content.items.properties.引用资产.uniqueItems,true);assert.equal(reason(schema),undefined);freeze(schema);
   delete expected.properties.content.items.properties.引用资产.uniqueItems;
   // 独立指定缺少的形状；不能用待测sanitize构造期望，否则遗漏items会自证正确。
   expected.properties.artifact.type='string';expected.properties.references.type='array';expected.properties.references.items={type:'string'};
   const expectedOnline=expected,value={artifact:'prop',content:[{道具:'钥匙',外观与材质:'黄铜',数量与持有关系:'一把，由主角持有',连续性约束:'保持外观',引用资产:['asset-a']}],references:['asset-a','asset-b'],environmentSoundSources:[]},updates=[];
   state.text=JSON.stringify(orderedResponse(expected,expectedOnline,value));state.deltas=[];const r=await llm.chatStream(card,[],{jsonSchema:schema,onText:(...a)=>updates.push(a)});const sent=state.requests.at(-1).outputSchema,contentKey=Object.keys(expectedOnline.properties)[Object.keys(expected.properties).indexOf('content')];
   assert.deepEqual(sent,expectedOnline);assert.equal(JSON.stringify(sent),JSON.stringify(expectedOnline));assert.doesNotMatch(JSON.stringify(sent),/"uniqueItems":/);assert.deepEqual(schema,before);assert.notEqual(sent,schema);assert.notEqual(sent.properties,schema.properties);assert.notEqual(sent.properties[contentKey],schema.properties.content);assert.notEqual(sent.properties[contentKey].items,schema.properties.content.items);liveSchemas.text=sent;
   assert.deepEqual(JSON.parse(r.text),value);assert.deepEqual(updates,[[JSON.stringify(value),'']]);assert.doesNotThrow(()=>api.renderAgentTextCandidate({outputKind:'prop',requiredAssetIds:['asset-a','asset-b']},JSON.parse(r.text)));
  });
  await check('清洗仅遍历Schema位置，保留uniqueItems属性名与const/enum/default业务数据',async()=>{
   const data={uniqueItems:true,nested:{properties:{x:{uniqueItems:false}}}},arr={type:'array',uniqueItems:true,items:{type:'string'}};
   // 输入必须保持原来的无形状const/enum；完整字面量形状是线上职责，不能手补到输入。
   const schema={...closed({uniqueItems:arr,literal:{const:data},choice:{enum:[data]},fallback:{type:'string',default:data},union:{anyOf:[arr,{type:'null'}]}}),$defs:{list:arr},definitions:{list:arr}},before=structuredClone(schema);
   // 按业务字面量逐层列出独立期望；const/enum/default里的同名字段不清洗。
   const literalShape={type:'object',properties:{uniqueItems:{type:'boolean'},nested:{type:'object',properties:{properties:{type:'object',properties:{x:{type:'object',properties:{uniqueItems:{type:'boolean'}},required:['uniqueItems'],additionalProperties:false}},required:['x'],additionalProperties:false}},required:['properties'],additionalProperties:false}},required:['uniqueItems','nested'],additionalProperties:false};
   const clean={type:'array',items:{type:'string'}},expected={...closed({uniqueItems:clean,literal:{const:data,...literalShape},choice:{enum:[data],...literalShape},fallback:{type:'string',default:data},union:{anyOf:[clean,{type:'null'}]}}),$defs:{list:clean},definitions:{list:clean}};
   assert.equal(reason(schema),undefined);freeze(schema);state.text='{}';state.deltas=[];await llm.chatStream(card,[],{jsonSchema:schema});const sent=state.requests.at(-1).outputSchema;
   assert.ok(sent,'完整字面量形状必须保住结构化输出，不能静默降级');assert.equal(reason(sent),undefined);assert.equal(adapter.codexOutputSchemaTypeIncompatibility(sent),undefined);
   assert.deepEqual(sent,expected);assert.equal(JSON.stringify(sent),JSON.stringify(expected));assert.deepEqual(schema,before);sent.properties.literal.const.nested.properties.x.uniqueItems=true;assert.equal(schema.properties.literal.const.nested.properties.x.uniqueItems,false);
  });
  // 线上字节由合同的已知字段独立指定，不调用待测adapt/keyOrder/sanitize计算期望。
  async function chatContract(name,schema,expected,value,validate=()=>{}){
   await check('Codex真实合同完整传输与逐字段往返 '+name,async()=>{
    const before=structuredClone(schema),bytes=JSON.stringify(schema);freeze(schema);freeze(expected);
    assert.ok(fits(schema,value),name+' 样本必须符合原合同');assert.equal(reason(expected),undefined);assert.equal(adapter.codexOutputSchemaTypeIncompatibility(expected),undefined);
    const response=orderedResponse(schema,expected,value);assert.ok(fits(expected,response),name+' 独立响应必须符合完整线上合同');
    state.text=JSON.stringify(response);state.deltas=[];const updates=[],count=state.requests.length;
    const result=await llm.chatStream(card,[],{jsonSchema:schema,signal,onText:(...a)=>updates.push(a)}),sent=state.requests.at(-1).outputSchema;
    assert.equal(state.requests.length,count+1,'合同只发送一次，不能用重试掩盖形状遗漏');assert.ok(sent,name+' 必须发送outputSchema');
    assert.deepEqual(sent,expected);assert.equal(JSON.stringify(sent),JSON.stringify(expected),name+' 完整线上字节必须等于独立期望');assert.equal(reason(sent),undefined);assert.equal(adapter.codexOutputSchemaTypeIncompatibility(sent),undefined);
    assert.notEqual(sent,schema);assert.deepEqual(schema,before);assert.equal(JSON.stringify(schema),bytes,'原合同逐字节不变');
    const restored=JSON.parse(result.text);assert.deepEqual(restored,value,name+' 所有嵌套字段及字面量都必须往返相等');assert.equal(result.text,JSON.stringify(value));assert.deepEqual(updates,[[JSON.stringify(value),'']]);validate(restored);
   });
  }
  const contentSamples={
   script:{起因:'雨落在窗外，阿青看见桌上的钥匙。',发展:'阿青拾起钥匙，走到木门前。',结果:'木门打开，屋内灯光照亮她的脸。'},
   character:[{角色:'阿青',设定:'穿深蓝外套，习惯用右手拿钥匙。'},{角色:'小林',设定:'穿灰色衬衣，始终站在木门旁。'}],
   scene:{空间布局:'窗与木门分列桌子两侧。',材质与光线:'旧木桌映着暖色灯光。',遮挡与纵深:'桌角在前，门框在后。'},
   storyboard:[{时段:'0—3秒',机位:'平视中景',空间:'窗边木桌前',动作:'阿青右手拾起钥匙。',连续性:'右手始终持有同一把黄铜钥匙。'},{时段:'3—6秒',机位:'侧面近景',空间:'同一扇木门前',动作:'阿青伸出右手，把钥匙插进锁孔。',连续性:'钥匙齿形不变，小林仍站在门旁。'}],
   style:{视觉基调:'安静的写实画面',色彩与光线:'深蓝与暖黄，单侧柔光。',材质与质感:'木纹与黄铜均保留细节。',连续性约束:'各镜保持暖黄主光方向。'},
   prop:[{道具:'钥匙',外观与材质:'磨旧黄铜',数量与持有关系:'一把，由阿青右手持有。',连续性约束:'齿形与大小保持一致。',引用资产:[]}],
   text:'雨落在窗外，阿青把钥匙放回木盒。',
  };
  assert.deepEqual(Object.keys(contentSamples),Object.keys(api.AGENT_TEXT_LABELS),'正文种类清单须覆盖生产全部种类，新增种类不能漏测');
  for(const kind of Object.keys(api.AGENT_TEXT_LABELS))for(const refs of [[],['asset-a','asset-b']]){
   const expectedItems=kind==='character'||kind==='storyboard'?2:1,sounds=refs.length?['雨声']:[],schema=api.agentTextGenerationSchema(kind,refs,sounds,expectedItems,360),expected=structuredClone(schema),content=structuredClone(contentSamples[kind]);
   expected.properties.artifact.type='string';Object.assign(expected.properties.references,{type:'array',items:{type:'string'},...(!refs.length?{maxItems:0}:{})});
   if(kind==='prop'){content[0].引用资产=refs.slice(0,1);delete expected.properties.content.items.properties.引用资产.uniqueItems;}
   const value={artifact:kind,content,references:[...refs],environmentSoundSources:[...sounds]};
   if(expectedItems===2){assert.equal(schema.properties.content.minItems,2);assert.equal(schema.properties.content.maxItems,2);assert.equal(fits(schema,{...value,content:content.slice(0,1)}),false);assert.equal(fits(schema,{...value,content:[...content,content[0]]}),false);}
   await chatContract('agentTextGenerationSchema '+kind+(refs.length?' 有引用':' 空引用'),schema,expected,value,result=>assert.doesNotThrow(()=>api.renderAgentTextCandidate({outputKind:kind,requiredAssetIds:refs,environmentSoundAllowed:sounds,expectedItems},result)));
  }
  const designContract=freeze({schemaVersion:1,fixture:true,fixtureLabel:'协议样稿',requiredCopy:[{id:'title',text:'协议样稿',minFontSizePx:12},{id:'subtitle',text:'保持原始文案',minFontSizePx:10}],sourceAssets:[{id:'asset-a',role:'logo',sha256:'a'.repeat(64)},{id:'asset-b',role:'image',sha256:'b'.repeat(64)}],variants:[{id:'small',width:160,height:192,safePx:8,bleedPx:0},{id:'medium',width:192,height:224,safePx:8,bleedPx:0},{id:'large',width:224,height:256,safePx:8,bleedPx:0},{id:'wide',width:256,height:288,safePx:8,bleedPx:0}]}),designBytes=JSON.stringify(designContract),fonts=[{postScriptName:'TestSans'},{postScriptName:'TestSerif'}];
  const designSchema=api.agentDesignObjectGenerationSchema(designContract,fonts,['asset-a','asset-b'],['雨声']),expectedDesign=structuredClone(designSchema),spec=expectedDesign.properties.content.properties;
  expectedDesign.properties.artifact.type='string';Object.assign(expectedDesign.properties.references,{type:'array',items:{type:'string'}});
  spec.schemaVersion.type='integer';spec.fixture.type='boolean';spec.fixtureLabel.type='string';
  Object.assign(spec.requiredCopy,{type:'array',items:{type:'object',properties:{id:{type:'string'},text:{type:'string'},minFontSizePx:{type:'integer'}},required:['id','text','minFontSizePx'],additionalProperties:false}});
  Object.assign(spec.sourceAssets,{type:'array',items:{type:'object',properties:{id:{type:'string'},role:{type:'string'},sha256:{type:'string'}},required:['id','role','sha256'],additionalProperties:false}});
  // 四尺寸的id/width/height都是不同的必填const；只有这些判别键和元素type允许在线改名。
  for(const variant of spec.variants.items.anyOf){
   const p=variant.properties;variant.properties={Id:p.id,Width:p.width,Height:p.height,safePx:p.safePx,bleedPx:p.bleedPx,elements:p.elements};variant.required=['Id','Width','Height','safePx','bleedPx','elements'];
   variant.properties.Id.type='string';variant.properties.Width.type='integer';variant.properties.Height.type='integer';variant.properties.safePx.type='integer';variant.properties.bleedPx.type='integer';
   for(const element of p.elements.items.anyOf){
    element.properties=Object.fromEntries(Object.entries(element.properties).map(([key,child])=>[key==='type'?'Type':key,child]));element.required=element.required.map(key=>key==='type'?'Type':key);element.properties.Type.type='string';
    if(element.properties.assetId){element.properties.assetId.type='string';element.properties.fit.type='string';}
    if(element.properties.copyId){element.properties.copyId.type='string';element.properties.fontPostScriptName.type='string';}
   }
  }
  const designValue={artifact:'text',content:{...structuredClone(designContract),variants:designContract.variants.map(v=>({...v,elements:[{id:'background',type:'background',color:'#142033'},{id:'logo',type:'image',assetId:'asset-a',fit:'contain',x:8,y:8,width:40,height:40},{id:'photo',type:'image',assetId:'asset-b',fit:'contain',x:56,y:8,width:40,height:40},{id:'title',type:'text',copyId:'title',fontPostScriptName:'TestSans',fontSizePx:16,minFontSizePx:12,lineHeightPx:20,color:'#FFFFFF',x:8,y:72,width:120,height:20},{id:'subtitle',type:'text',copyId:'subtitle',fontPostScriptName:'TestSerif',fontSizePx:12,minFontSizePx:10,lineHeightPx:16,color:'#EEEEEE',x:8,y:104,width:120,height:16}]}))},references:['asset-a','asset-b'],environmentSoundSources:['雨声']};
  await chatContract('agentDesignObjectGenerationSchema 四尺寸与复合常量',designSchema,expectedDesign,designValue,value=>{assert.deepEqual(api.validateOriginalPosterSpec(value.content,designContract),designValue.content);assert.equal(JSON.stringify(designContract),designBytes);});
  const repairBase={artifact:'script',content:structuredClone(contentSamples.script),references:['asset-a'],environmentSoundSources:['雨声']},repairRequest=freeze({outputKind:'script',requiredAssetIds:['asset-a'],environmentSoundAllowed:['雨声'],repairBase:{sourceAttemptId:'attempt-base',modelResponseText:JSON.stringify(repairBase),editableFields:['content.发展'],structureVersion:2}}),repairBytes=JSON.stringify(repairRequest),repairSchema=api.agentTextRepairSchema(repairRequest),expectedRepair=structuredClone(repairSchema);
  expectedRepair.properties.artifact.type='string';
  await chatContract('agentTextRepairSchema 单叶白名单',repairSchema,expectedRepair,{artifact:'script',replacements:{'content.发展':'阿青把钥匙放进木盒，再走到木门前。'}},value=>{assert.deepEqual(api.materializeAgentTextCandidate(repairRequest,value),{...repairBase,content:{...repairBase.content,发展:value.replacements['content.发展']}});assert.equal(JSON.stringify(repairRequest),repairBytes);});
  const reviewSchema=api.agentTextReviewSchema('雨落在窗外。阿青关上木门。',{environmentSound:{allowed:['雨声']}}),expectedReview=structuredClone(reviewSchema);expectedReview.properties.violations.items.properties.rule.type='string';
  await chatContract('agentTextReviewSchema 原文证据枚举',reviewSchema,expectedReview,{violations:[{rule:'explicit-facts',quote:'雨落在窗外。',reason:'原文证据在此仅用于验证合同字段。'}],passed:false});
  await check('原本地规划校验拒绝dependsOn/inputs/skills重复',()=>{
   for(const [key,id]of [['dependsOn','brief'],['inputs','context-image'],['skills','test-skill']]){const value=structuredClone(original);value.tasks[1][key]=[id,id];assert.throws(()=>api.validateAgentPlan(value,contextIds),/重复/);}
  });
  await check('P18-G2 本地需求冻结拒绝重复id；wait规范化后重复仍拒绝',()=>{
   const d=api.parseDecision(JSON.stringify({...decompose,requirements:[decompose.requirements[0],decompose.requirements[0]]}));assert.throws(()=>api.freezeAgentGoalManifest(unfrozen,d.requirements),/ID重复/);
   const wait={action:'wait',summary:'缺事实',question:{id:'q',text:'请选择',options:['甲','乙']}};assert.deepEqual(api.parseDecision(JSON.stringify(wait)),wait);
   for(const options of [['甲','甲'],['Ａ','a'],['甲 乙','甲乙']])assert.throws(()=>api.parseDecision(JSON.stringify({...wait,question:{...wait.question,options}})),/规范化后重复/);
  });
  await check('原道具文字本地校验拒绝引用资产重复',()=>{
   const request={outputKind:'prop',requiredAssetIds:['asset-a']},value={artifact:'prop',references:['asset-a'],environmentSoundSources:[],content:[{道具:'钥匙',外观与材质:'黄铜',数量与持有关系:'一把，由主角持有',连续性约束:'保持外观',引用资产:['asset-a']}]};
   assert.doesNotThrow(()=>api.renderAgentTextCandidate(request,value));value.content[0].引用资产.push('asset-a');assert.throws(()=>api.renderAgentTextCandidate(request,value),/引用资产无效、重复/);
  });
  if(process.argv.includes('--write-live-schemas'))await check('保存五份真实最终发送schema供接口复核',async()=>{
   assert.deepEqual(Object.keys(liveSchemas),['plan','decompose','decision','continuation','text']);await fs.mkdir(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/strict-adapter',{recursive:true});
   for(const [name,schema]of Object.entries(liveSchemas))await fs.writeFile((process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/strict-adapter')+'/'+name+'.json',JSON.stringify(schema,null,2)+'\n');
  });
  await check('Codex规划传严格schema，返回还原全文且仅一次最终回调',async()=>{
   state.text=JSON.stringify(orderedResponse(planAdapter.schema,onlineSchema(planSchema),wire));state.deltas=[state.text];const updates=[];
   const r=await llm.chatStream(card,[],{jsonSchema:planSchema,onText:(...a)=>updates.push(a)});
   assert.equal(JSON.stringify(state.requests.at(-1).outputSchema),JSON.stringify(onlineSchema(planSchema)));assert.equal(reason(state.requests.at(-1).outputSchema),undefined);assert.notDeepEqual(state.requests.at(-1).outputSchema,planSchema);assert.equal(r.text,JSON.stringify(original));assert.deepEqual(JSON.parse(r.text),original);assert.doesNotThrow(()=>api.validateAgentPlan(JSON.parse(r.text),contextIds));assert.deepEqual(updates,[[state.text,state.text],[JSON.stringify(original),'']]);
  });
  await check('Codex决定根包装/JSON args还原，并替代原最终回调',async()=>{
   state.text=JSON.stringify(orderedResponse(adapt(decisionSchema).schema,onlineSchema(decisionSchema),{value:{...tool,args:JSON.stringify(tool.args)}}));state.deltas=['{'];const updates=[];
   const r=await llm.chatStream(card,[],{jsonSchema:decisionSchema,onText:(...a)=>updates.push(a)});assert.equal(JSON.stringify(state.requests.at(-1).outputSchema),JSON.stringify(onlineSchema(decisionSchema)));assert.deepEqual(JSON.parse(r.text),tool);assert.deepEqual(api.parseDecision(r.text),tool);assert.deepEqual(updates,[['{','{'],[JSON.stringify(tool),'']]);
  });
  await check('Codex非JSON原样返回，保留原最终回调',async()=>{
   state.text='无法生成JSON';state.deltas=['无'];const updates=[];const r=await llm.chatStream(card,[],{jsonSchema:planSchema,onText:(...a)=>updates.push(a)});assert.equal(r.text,state.text);assert.deepEqual(updates,[['无','无'],[state.text,'']]);
  });
  await check('Codex坏JSON对象字段保留到原本地校验',async()=>{
   state.text=JSON.stringify(orderedResponse(adapt(decisionSchema).schema,onlineSchema(decisionSchema),{value:{...tool,args:'invalid-json'}}));state.deltas=[];const r=await llm.chatStream(card,[],{jsonSchema:decisionSchema});assert.equal(JSON.parse(r.text).args,'invalid-json');assert.throws(()=>api.parseDecision(r.text));
   state.text='{}';const missing=await llm.chatStream(card,[],{jsonSchema:decisionSchema});assert.equal(missing.text,'{}');assert.throws(()=>api.parseDecision(missing.text));
  });
  await check('Codex未知键及判别键原名冲突均保留，交原规划校验拒绝',async()=>{
   const transport=onlineSchema(planSchema);
   for(const key of ['unknown','__momo_unknown','kind']){
    const response=orderedResponse(planAdapter.schema,transport,wire);if(key==='kind')response.tasks[0].kind='llmText';else response[key]='非法附加值';state.text=JSON.stringify(response);state.deltas=[];const updates=[];
    const r=await llm.chatStream(card,[],{jsonSchema:planSchema,onText:(...a)=>updates.push(a)}),value=JSON.parse(r.text);
    if(key==='kind'){assert.equal(value.tasks[0].kind,'llmText');assert.equal(value.tasks[0].Kind,wire.tasks[0].kind);}else{assert.equal(value[key],'非法附加值');assert.deepEqual(value,{...original,[key]:'非法附加值'});}
    assert.throws(()=>api.validateAgentPlan(value,contextIds));assert.deepEqual(updates,[[r.text,'']]);
   }
  });
  await check('最终onText抛错直接传播，不被当成JSON解析错误吞掉',async()=>{
   state.text=JSON.stringify(orderedResponse(planAdapter.schema,onlineSchema(planSchema),wire));state.deltas=[];const error=Error('回调失败');await assert.rejects(()=>llm.chatStream(card,[],{jsonSchema:planSchema,onText:()=>{throw error;}}),e=>e===error);
  });
  await check('适配失败不传schema，开发日志只有固定原因',async()=>{
   const old=console.debug,logs=[];console.debug=(...a)=>logs.push(a.join(' '));try{await llm.chatStream(card,[{role:'user',text:'PRIVATE_BODY'}],{jsonSchema:{...closed({}),$ref:'PRIVATE_KEY'}});}finally{console.debug=old;}
   assert.equal(Object.hasOwn(state.requests.at(-1),'outputSchema'),false);assert.equal(logs.length,1);assert.match(logs[0],/\$ref/);assert.doesNotMatch(logs[0],/PRIVATE/);
  });
  await check('适配成功无回退日志；生产失败无日志',async()=>{
   const prod=await bundle(`export {chatStream} from './src/core/services/llm.ts';`,mocks,false),old=console.debug;console.debug=()=>{throw Error('不得记录日志');};try{await llm.chatStream(card,[],{jsonSchema:planSchema});await prod.chatStream(card,[],{jsonSchema:{$ref:'https://invalid.test/schema'}});}finally{console.debug=old;}
  });
  await check('无schema请求完全不变',async()=>{await llm.chatStream(card,[{role:'user',text:'普通对话'}]);assert.deepEqual(state.requests.at(-1),{mode:'chat',conversationId:undefined,system:undefined,messages:[{role:'user',text:'普通对话'}]});});
  await check('只读夹具保持原字节',async()=>assert.deepEqual(await fs.readFile(fixturePath),fixtureBytes));
 }
}finally{globalThis.fetch=oldFetch;delete globalThis.__strictAdapterTest;}
assert.equal(network,0);console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
