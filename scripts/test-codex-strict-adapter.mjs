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
 const result=await build({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',define:{'import.meta.env.DEV':String(dev)},plugins:[{name:'禁网桩',setup(b){
  b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'stub'};});
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:mocks[a.path],loader:'ts'}));
 }}]});
 const mod={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,require);return mod.exports;
}
const parse=async path=>ts.createSourceFile(path,await fs.readFile(path,'utf8'),ts.ScriptTarget.Latest,true);
function declarations(file,names){return names.map(name=>{const n=file.statements.find(n=>ts.isFunctionDeclaration(n)?n.name?.text===name:ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(file)===name));assert.ok(n,'缺真实声明 '+name);return n.getText(file);}).join('\n');}
const freeze=v=>{if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;};
const closed=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const nullable=s=>({anyOf:[s,{type:'null'}]});
const card={id:'codex-membership',model:'codex-chat',protocol:'codex'},signal=new AbortController().signal;
const mocks={
 codexBridge:`export const codexText=async(r,s,p)=>{const t=globalThis.__strictAdapterTest;t.requests.push(r);for(const delta of t.deltas)p({delta});return{text:t.text};};`,
 http:`export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
 utils:`export const shrinkForVision=async s=>s;`,
 localLlm:`export const ensureRunningFromCard=()=>{throw Error('禁止启动')};export const isLocalGgufCard=()=>false;`,
 ollama:`export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=()=>{throw Error('禁止Ollama')};`,
 modelMeta:`export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};
try{
 const adapter=await bundle(`export * from './src/core/services/codexOutputSchema.ts';`);
 await check('适配器已导出',()=>assert.equal(typeof adapter.codexStrictSchemaAdapter,'function'));
 if(typeof adapter.codexStrictSchemaAdapter==='function'){
  const adapt=adapter.codexStrictSchemaAdapter,reason=adapter.codexOutputSchemaIncompatibility;
  const [plan,host,local,goal,supervisor,continuation]=await Promise.all(['plan','goalSupervisorHost','localExecutionScope','goalPlan','goalSupervisor','goalContinuationWindow'].map(n=>parse('src/core/agentRuntime/'+n+'.ts')));
  const generation=await parse('src/core/canvasTask/textContract.ts');
  // 抽取真实声明避免加载Store、文件服务和运行器；夹具无localExecutionScope，不触发其它本地权限路径。
  const api=await bundle(`import {AGENT_IMAGE_MAX_COUNT} from './src/core/imageCount.ts';
 import {AGENT_DERIVED_FIELDS,agentDerivedFieldSchema,isAgentDerivedKind,validateAgentDerivedData,validateAgentDerivedSources,assertAgentSeedvrAvailable,resolveAgentEnhanceTarget} from './src/core/agentRuntime/derivedTask.ts';
   ${declarations(plan,['AGENT_ROLES','AGENT_FIELDS','agentPlanJsonSchema','object','keys','str','list','validateAgentPlan'])}
   ${declarations(local,['localKinds','agentLocalExecutionKindAllowed','projectAgentLocalExecutionTaskSchema'])}
   ${declarations(goal,['clauses','negative','agentGoalProhibitedKinds','assertAgentGoalTaskScope','text','freezeAgentGoalManifest'])}
   ${declarations(host,['futureGoalKindAllowed','agentGoalFutureTaskSchema','continuationArgsSchema','continuationDecisionSchema'])}
   ${declarations(continuation,['need','same','windowLayoutTools','agentGoalContinuationStage'])}
   import {agentFingerprint as fp} from './src/core/agentRuntime/fingerprint.ts';
   ${declarations(supervisor,['assertDistinctAgentGoalOptions','parseDecision'])}
   ${declarations(generation,['AGENT_TEXT_LABELS','artifactFields','agentTextGenerationSchema','renderAgentTextCandidate'])}
   export {parseDecision,continuationDecisionSchema};
   export {agentGoalDecisionJsonSchema} from './src/core/agentRuntime/goalDecisionSchema.ts';`);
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
  await check('Codex兼容schema请求及原回调行为不变',async()=>{
   state.text='{"passed":true}';state.deltas=[state.text];const updates=[];
   const r=await llm.chatStream(card,[{role:'user',text:'审核'}],{jsonSchema:strict,system:'系统',conversationId:'会话',signal,onText:(...a)=>updates.push(a)});
   assert.deepEqual(state.requests.at(-1),{mode:'chat',conversationId:'会话',system:'系统',messages:[{role:'user',text:'审核'}],outputSchema:strict});assert.notEqual(state.requests.at(-1).outputSchema,strict);assert.equal(r.text,state.text);assert.deepEqual(updates,[[state.text,state.text]]);
  });
  const liveSchemas={};
  for(const [name,schema]of [['plan',planSchema],['decompose',decomposeSchema],['decision',decisionSchema],['continuation',continuationSchema]])await check('Codex真实 '+name+' 最终发送清除uniqueItems且原schema不变',async()=>{
   const before=structuredClone(schema);if(name==='decompose'||name==='decision')assert.equal(JSON.stringify(schema).includes('"uniqueItems":true'),true);state.text='{}';state.deltas=[];
   await llm.chatStream(card,[],{jsonSchema:schema});const sent=state.requests.at(-1).outputSchema;
   assert.ok(sent);assert.equal(JSON.stringify(sent).includes('"uniqueItems":'),false);assert.equal(reason(sent),undefined);assert.deepEqual(schema,before);liveSchemas[name]=sent;
  });
  await check('Codex原兼容道具合同仅清除引用资产uniqueItems，深拷贝且不改原schema',async()=>{
   const schema=api.agentTextGenerationSchema('prop',['asset-a','asset-b'],[],1),before=structuredClone(schema),expected=structuredClone(schema);
   assert.equal(schema.properties.content.items.properties.引用资产.uniqueItems,true);assert.equal(reason(schema),undefined);freeze(schema);
   delete expected.properties.content.items.properties.引用资产.uniqueItems;
   await llm.chatStream(card,[],{jsonSchema:schema});const sent=state.requests.at(-1).outputSchema;
   assert.deepEqual(sent,expected);assert.doesNotMatch(JSON.stringify(sent),/"uniqueItems":/);assert.deepEqual(schema,before);assert.notEqual(sent,schema);assert.notEqual(sent.properties.content,schema.properties.content);liveSchemas.text=sent;
  });
  await check('清洗仅遍历Schema位置，保留uniqueItems属性名与const/enum/default业务数据',async()=>{
   const data={uniqueItems:true,nested:{properties:{x:{uniqueItems:false}}}},arr={type:'array',uniqueItems:true,items:{type:'string'}};
   const schema={...closed({uniqueItems:arr,literal:{const:data},choice:{enum:[data]},fallback:{type:'string',default:data},union:{anyOf:[arr,{type:'null'}]}}),$defs:{list:arr},definitions:{list:arr}},before=structuredClone(schema);
   const clean={type:'array',items:{type:'string'}},expected={...closed({uniqueItems:clean,literal:{const:data},choice:{enum:[data]},fallback:{type:'string',default:data},union:{anyOf:[clean,{type:'null'}]}}),$defs:{list:clean},definitions:{list:clean}};
   assert.equal(reason(schema),undefined);freeze(schema);await llm.chatStream(card,[],{jsonSchema:schema});const sent=state.requests.at(-1).outputSchema;
   assert.deepEqual(sent,expected);assert.deepEqual(schema,before);sent.properties.literal.const.nested.properties.x.uniqueItems=true;assert.equal(schema.properties.literal.const.nested.properties.x.uniqueItems,false);
  });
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
   state.text=JSON.stringify(wire);state.deltas=[state.text];const updates=[];
   const r=await llm.chatStream(card,[],{jsonSchema:planSchema,onText:(...a)=>updates.push(a)});
   assert.equal(reason(state.requests.at(-1).outputSchema),undefined);assert.notDeepEqual(state.requests.at(-1).outputSchema,planSchema);assert.equal(r.text,JSON.stringify(original));assert.deepEqual(updates,[[state.text,state.text],[JSON.stringify(original),'']]);
  });
  await check('Codex决定根包装/JSON args还原，并替代原最终回调',async()=>{
   state.text=JSON.stringify({value:{...tool,args:JSON.stringify(tool.args)}});state.deltas=['{'];const updates=[];
   const r=await llm.chatStream(card,[],{jsonSchema:decisionSchema,onText:(...a)=>updates.push(a)});assert.deepEqual(JSON.parse(r.text),tool);assert.deepEqual(updates,[['{','{'],[JSON.stringify(tool),'']]);
  });
  await check('Codex非JSON原样返回，保留原最终回调',async()=>{
   state.text='无法生成JSON';state.deltas=['无'];const updates=[];const r=await llm.chatStream(card,[],{jsonSchema:planSchema,onText:(...a)=>updates.push(a)});assert.equal(r.text,state.text);assert.deepEqual(updates,[['无','无'],[state.text,'']]);
  });
  await check('Codex坏JSON对象字段保留到原本地校验',async()=>{
   state.text=JSON.stringify({value:{...tool,args:'invalid-json'}});state.deltas=[];const r=await llm.chatStream(card,[],{jsonSchema:decisionSchema});assert.equal(JSON.parse(r.text).args,'invalid-json');assert.throws(()=>api.parseDecision(r.text));
   state.text='{}';const missing=await llm.chatStream(card,[],{jsonSchema:decisionSchema});assert.equal(missing.text,'{}');assert.throws(()=>api.parseDecision(missing.text));
  });
  await check('最终onText抛错直接传播，不被当成JSON解析错误吞掉',async()=>{
   state.text=JSON.stringify(wire);state.deltas=[];const error=Error('回调失败');await assert.rejects(()=>llm.chatStream(card,[],{jsonSchema:planSchema,onText:()=>{throw error;}}),e=>e===error);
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
