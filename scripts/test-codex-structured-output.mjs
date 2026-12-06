// 禁网运输桩；调用点只执行源AST中的真实请求表达式，不启动运行器/持久化。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let passed=0,failed=0,network=0;
const oldFetch=globalThis.fetch,deny=()=>{network++;throw Error('禁止网络');};
globalThis.fetch=deny;
const state=globalThis.__codexSchemaTest={requests:[],ollama:[],calls:[],text:'好的',deltas:['好']};
const check=async(name,fn)=>{try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.stack);}};
async function bundle(contents,mocks={},dev=true){
 const result=await build({stdin:{contents,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',define:{'import.meta.env.DEV':String(dev)},plugins:[{name:'禁网桩',setup(b){
  b.onResolve({filter:/.*/},a=>{const name=a.path.replaceAll('\\','/').split('/').at(-1).replace(/\.tsx?$/,'');if(mocks[name])return{path:name,namespace:'stub'};});
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:mocks[a.path],loader:'ts'}));
 }}]});
 const mod={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,require);return mod.exports;
}
const parse=async path=>ts.createSourceFile(path,await fs.readFile(path,'utf8'),ts.ScriptTarget.Latest,true);
function declarations(file,names){
 return names.map(name=>{const node=file.statements.find(n=>ts.isFunctionDeclaration(n)?n.name?.text===name:ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(file)===name));assert.ok(node,'缺真实声明 '+name);return node.getText(file);}).join('\n');
}
function find(file,predicate){let found;function walk(n){if(!found&&predicate(n))found=n;if(!found)ts.forEachChild(n,walk);}walk(file);assert.ok(found,'缺真实调用表达式 '+file.fileName);return found;}
const initializer=(file,name)=>find(file,n=>ts.isVariableDeclaration(n)&&n.name.getText(file)===name).initializer.getText(file);
function chatCall(file){return find(file,n=>ts.isCallExpression(n)&&n.expression.getText(file)==='chatStream');}
async function evalTs(expression,scope){const api=await bundle(`export async function run(s:any){const {${Object.keys(scope).join(',')}}=s;return (${expression});}`);return api.run(scope);}
const mocks={
 codexBridge:`export const codexText=async(r,s,p)=>{const t=globalThis.__codexSchemaTest;t.requests.push(r);for(const delta of t.deltas)p({delta});return{text:t.text};};`,
 http:`export const xfetch=()=>{throw Error('禁止HTTP')};export const trimBase=s=>s;export const readErrorBody=()=>'';`,
 // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
 imageUpload: "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
 utils:`export const shrinkForVision=async s=>s;`,
 localLlm:`export const ensureRunningFromCard=()=>{throw Error('禁止启动')};export const isLocalGgufCard=()=>false;`,
 ollama:`export const ollamaCompletionDiagnostic=()=>'';export const streamOllamaChat=async(c,m,o)=>{globalThis.__codexSchemaTest.ollama.push(o);return{text:'桩',reasoning:''};};`,
 modelMeta:`export const builtinSearchTools=()=>[];export const anthropicWebSearchTools=()=>[];`,
};
const card={id:'codex-membership',model:'codex-chat',protocol:'codex'},signal=new AbortController().signal;
const strict={type:'object',additionalProperties:false,required:['passed'],properties:{passed:{type:'boolean'}}};
const loose={type:'object',properties:{passed:{type:'boolean'}}};
try{
 const llm=await bundle(`export {chatStream} from './src/core/services/llm.ts';`,mocks),order=await bundle(`export {codexKeyOrderSchemaAdapter} from './src/core/services/codexOutputSchema.ts';`);
 await check('Codex非判别属性保持原名，传输快照及流式增量完整保留',async()=>{
  const before=structuredClone(strict),expected=order.codexKeyOrderSchemaAdapter(strict).schema,value={passed:true},updates=[];
  state.text='{"passed":true}';state.deltas=['{"pas','sed":true}'];
  const r=await llm.chatStream(card,[{role:'user',text:'审核'}],{jsonSchema:strict,system:'系统',conversationId:'会话',signal,onText:(...x)=>updates.push(x)});
  const sent=state.requests.at(-1).outputSchema;assert.deepEqual(state.requests.at(-1),{mode:'chat',conversationId:'会话',system:'系统\n\n只输出单行紧凑 JSON，不要缩进或换行',messages:[{role:'user',text:'审核'}],outputSchema:expected});
  assert.equal(JSON.stringify(expected),JSON.stringify(strict));assert.equal(JSON.stringify(sent),JSON.stringify(expected));assert.notEqual(sent,strict);assert.notEqual(sent.properties,strict.properties);assert.notEqual(sent.properties.passed,strict.properties.passed);assert.deepEqual(strict,before);
  assert.deepEqual(r,{text:JSON.stringify(value),reasoning:''});assert.deepEqual(JSON.parse(r.text),value);assert.deepEqual(updates,[[state.deltas[0],state.deltas[0]],[state.text,state.deltas[1]],[JSON.stringify(value),'']]);
 });
 await check('Codex非JSON仍保留原流式回调与最终返回',async()=>{
  state.text='好的';state.deltas=['好'];const updates=[],r=await llm.chatStream(card,[],{jsonSchema:strict,onText:(...x)=>updates.push(x)});
  assert.equal(JSON.stringify(state.requests.at(-1).outputSchema),JSON.stringify(order.codexKeyOrderSchemaAdapter(strict).schema));assert.deepEqual(r,{text:'好的',reasoning:''});assert.deepEqual(updates,[['好','好'],['好的','']]);
 });
 await check('不兼容schema回退且开发日志无正文或密钥',async()=>{
  const logs=[],old=console.debug;console.debug=(...args)=>logs.push(args.join(' '));
  try{await llm.chatStream(card,[{role:'user',text:'PRIVATE_BODY'}],{jsonSchema:{...loose,description:'PRIVATE_KEY',properties:{passed:{$ref:'#/unsupported'}}}});}finally{console.debug=old;}
  assert.equal(Object.hasOwn(state.requests.at(-1),'outputSchema'),false);assert.equal(logs.length,1);assert.match(logs[0],/additionalProperties/);assert.doesNotMatch(logs[0],/PRIVATE/);
 });
 await check('普通Codex请求字段保持原样',async()=>{
  await llm.chatStream(card,[{role:'user',text:'普通对话'}]);
  assert.deepEqual(state.requests.at(-1),{mode:'chat',conversationId:undefined,system:undefined,messages:[{role:'user',text:'普通对话'}]});
 });
 await check('Ollama沿原路透传未经收紧的schema',async()=>{
  await llm.chatStream({...card,protocol:'ollama',baseUrl:'http://invalid.test'},[],{jsonSchema:loose});assert.deepEqual(state.ollama.at(-1).jsonSchema,loose);
 });
 const content=await parse('src/core/agentRuntime/content.ts'),plan=await parse('src/core/agentRuntime/plan.ts'),generation=await parse('src/core/canvasTask/textContract.ts'),display=await parse('src/core/canvasTask/textDisplay.ts');
 // 从真实源码抽取纯schema声明，避免引入Store、运行器与原生服务。
 const api=await bundle(`import {AGENT_IMAGE_MAX_COUNT} from './src/core/imageCount.ts';
 import {AGENT_IMAGE_OUTPUT_FIELDS,agentImageOutputFieldSchema,validateAgentImageOutputData} from './src/core/agentRuntime/imageOutputOptions.ts';
 import {AGENT_DERIVED_FIELDS,agentDerivedFieldSchema,isAgentDerivedKind,validateAgentDerivedData,validateAgentDerivedSources,assertAgentSeedvrAvailable,resolveAgentEnhanceTarget} from './src/core/agentRuntime/derivedTask.ts';
 import {getAgentDerivedCapability} from './src/core/agentRuntime/derivedCapabilities/index.ts';
 ${declarations(content,['AGENT_TEXT_REVIEW_SCHEMA','agentTextReviewQuotes','agentTextReviewRules','agentTextReviewSchema'])}
 ${declarations(plan,['AGENT_ROLES','AGENT_FIELDS','agentPlanJsonSchema'])}
 ${declarations(display,['AGENT_TEXT_LABELS'])}
 ${declarations(generation,['artifactFields','agentTextGenerationSchema'])}
 export {agentGoalDecisionJsonSchema} from './src/core/agentRuntime/goalDecisionSchema.ts';
 export {agentDesignObjectGenerationSchema} from './src/core/agentRuntime/designObjectProtocol.ts';`);
 const text='雨落窗前，店主打开日记。',policy={source:'写一个雨夜故事'},run={id:'r',boardId:'b',revision:1,tasks:[],contentPolicy:policy,goalSupervisor:{enabled:true,manifestFrozen:false,originalGoal:policy.source,deliverables:[]}};
 const planSchema=api.agentPlanJsonSchema([],[]),goalSchema=api.agentGoalDecisionJsonSchema(run,planSchema,[]);
 const contract={schemaVersion:1,fixture:false,requiredCopy:[{id:'title',text:'标题',minFontSizePx:16}],sourceAssets:[{id:'photo',role:'image',sha256:'a'.repeat(64)}],variants:['a','b','c','d'].map(id=>({id,width:800,height:800,safePx:32,bleedPx:0}))};
 const fonts=[{postScriptName:'TestFont'}],designSchema=api.agentDesignObjectGenerationSchema(contract,fonts,['photo']);
 let guard;
 await check('加载纯兼容判定',async()=>{guard=await bundle(`export * from './src/core/services/codexOutputSchema.ts';`);});
 if(guard){
  for(const [name,schema,want]of [
   ['AGENT_TEXT_REVIEW_SCHEMA',api.AGENT_TEXT_REVIEW_SCHEMA,true],['agentTextReviewSchema',api.agentTextReviewSchema(text,policy),true],
   ['agentGoalDecisionJsonSchema（未冻结）',goalSchema,false],['agentGoalDecisionJsonSchema（冻结）',api.agentGoalDecisionJsonSchema({...run,goalSupervisor:{...run.goalSupervisor,manifestFrozen:true}},planSchema,[]),false],['agentPlanJsonSchema',planSchema,false],
   ...['script','character','scene','storyboard','style','prop','text'].map(k=>['agentTextGenerationSchema('+k+')',api.agentTextGenerationSchema(k,[],undefined,1),true]),
   ['agentDesignObjectGenerationSchema',designSchema,true],
  ])await check('真实schema '+name+' => '+want,()=>{const before=JSON.stringify(schema);assert.equal(guard.isCodexOutputSchemaCompatible(schema),want);assert.equal(JSON.stringify(schema),before);console.log('SCHEMA '+name+': '+want+(want?'':' / '+guard.codexOutputSchemaIncompatibility(schema)));});
  for(const [name,schema]of [
   ['缺additionalProperties',loose],['required不全',{...strict,required:[]}],['required多余',{...strict,required:['passed','extra']}],['required重复',{...strict,required:['passed','passed']}],
   ['嵌套对象',{...strict,properties:{passed:loose}}],['anyOf坏分支',{anyOf:[strict,loose]}],['外部ref',{$ref:'https://invalid.test/schema'}],['本地ref',{$ref:'#/$defs/x',$defs:{x:strict}}],
   ['patternProperties',{...strict,patternProperties:{'.*':{type:'string'}}}],['oneOf',{oneOf:[strict]}],['数组坏元素',{type:'array',items:loose}],['布尔schema',true],
  ])await check('拒绝 '+name,()=>assert.equal(guard.isCodexOutputSchemaCompatible(schema),false));
  await check('anyOf各分支闭合；const/enum中的数据不误判',()=>{
   assert.equal(guard.isCodexOutputSchemaCompatible({anyOf:[strict,{type:'null'}]}),true);
   assert.equal(guard.isCodexOutputSchemaCompatible({...strict,properties:{passed:{const:{type:'object',patternProperties:'正文数据'}}}}),true);
  });
  await check('循环schema保守回退',()=>{const cyclic={...strict,properties:{}};cyclic.properties.self=cyclic;cyclic.required=['self'];assert.equal(guard.isCodexOutputSchemaCompatible(cyclic),false);});
 }
 // 直接执行各调用点真实AST；chatStream只记录请求，不越过运输边界。
 const recorder=async(c,m,o)=>{state.calls.push({card:c,msgs:m,opts:o});return{text:'{"violations":[],"passed":true}'};};const safeRequest={system:'系统',user:'{}'};
 const review=await parse('src/core/agentRuntime/contentReview.ts');
 await check('contentReview Codex带真实正文审核schema',async()=>{
  await evalTs(chatCall(review).getText(review),{card,chatStream:recorder,safeRequest,signal,narrative:undefined,genericReview:false,explanationScope:undefined,text,run,agentTextReviewSchema:api.agentTextReviewSchema});
  assert.deepEqual(state.calls.at(-1).opts.jsonSchema,api.agentTextReviewSchema(text,policy));
 });
 const host=await parse('src/core/agentRuntime/goalSupervisorHost.ts');
 await check('goalSupervisorHost Codex带原决定schema',async()=>{
  const jsonSchema=await evalTs(initializer(host,'jsonSchema'),{card,run,continuationDecisionSchema:(_r,s)=>s,agentGoalDecisionJsonSchema:api.agentGoalDecisionJsonSchema,agentGoalFutureTaskSchema:()=>planSchema,skills:[],catalog:()=>[],evidence:undefined});
  await evalTs(chatCall(host).getText(host),{card,chatStream:recorder,safeAgentText:s=>s,request:safeRequest,signal,remaining:10000,clampAgentGoalOllamaHeaderTimeout:n=>n,jsonSchema});assert.deepEqual(state.calls.at(-1).opts.jsonSchema,goalSchema);
 });
 const runtime=await parse('src/core/agentRuntime/runtime.ts');
 await check('runtime Codex规划请求带原schema',async()=>{
  const requestNode=find(runtime,n=>ts.isVariableDeclaration(n)&&n.name.getText(runtime)==='request'&&n.initializer?.getText(runtime).includes('jsonSchema:'));
  const request=await evalTs(requestNode.initializer.getText(runtime),{card,SYSTEM:'系统',planningSkill:undefined,confirmedInstructions:'',messages:[],planningTimeoutMs:1000,run,limits:{maxCalls:24,maxCost:0,maxRetries:1,maxParallel:2,perModelParallel:2,timeoutMs:3600000,allowUnknownCost:false},projectAgentLocalExecutionTaskSchema:(_r,s)=>s,agentPlanJsonSchema:api.agentPlanJsonSchema,skillCatalog:[],context:{snapshot:{signatures:{}}}});
  await evalTs(chatCall(runtime).getText(runtime),{card,chatStream:recorder,messages:[],request,controller:{signal}});assert.deepEqual(state.calls.at(-1).opts.jsonSchema,planSchema);
 });
 const runner=await parse('src/core/runner.ts');const productionCall=find(runner,n=>ts.isCallExpression(n)&&n.expression.getText(runner)==='chatStream'&&n.arguments[2]?.getText(runner).includes('scopedRequest.jsonSchema'));
 for(const [name,schema]of [['文字',api.agentTextGenerationSchema('text',[])],['设计对象',designSchema]])await check('runner Codex '+name+'产出带原schema',async()=>{
  await evalTs(productionCall.getText(runner),{card,chatStream:recorder,scopedRequest:{...safeRequest,jsonSchema:schema},taskSignal:()=>signal,id:'node'});assert.deepEqual(state.calls.at(-1).opts.jsonSchema,schema);
 });
 await check('TS桥将outputSchema原样传入Rust命令',async()=>{
  const bridge=await bundle(`export {codexText} from './src/core/codexBridge.ts';`,{
   core:`export class Channel{};export const invoke=async(cmd,args)=>{if(cmd!=='codex_bridge_text')throw Error('禁止其它原生命令');globalThis.__codexSchemaTest.native=args;return{text:'桩'};};`,
   persist:`export const loadJSON=async()=>null;export const saveJSON=()=>{throw Error('禁止写入')};`,
   utils:`export const isTauri=true;export const uid=()=> 'task';export const toDataUrl=()=>{throw Error('禁止读取图片')};`,
  });
  const oldWindow=globalThis.window;globalThis.window={dispatchEvent:()=>{}};try{await bridge.codexText({mode:'chat',messages:[],outputSchema:strict},signal,()=>{});assert.deepEqual(state.native.request.outputSchema,strict);}finally{globalThis.window=oldWindow;}
 });
 await check('生产模式不记录兼容回退日志',async()=>{
  const prod=await bundle(`export {chatStream} from './src/core/services/llm.ts';`,mocks,false);const old=console.debug;console.debug=()=>{throw Error('生产模式不得记录');};try{await prod.chatStream(card,[],{jsonSchema:loose});}finally{console.debug=old;}
 });
}finally{globalThis.fetch=oldFetch;delete globalThis.__codexSchemaTest;}
assert.equal(network,0);console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
