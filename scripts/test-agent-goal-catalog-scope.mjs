const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
const { agentEvidenceDir, readAgentFixture, readAgentFixtureSync } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const root=process.cwd(),main=process.cwd().replaceAll('\\','/'),N=main+'/work/agent-runs/20261027-autonomy-native-acceptance',require=createRequire(main+'/package.json'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.fetch=()=>{throw Error('禁止真实网络/模型')};
const fixture=JSON.parse(await readAgentFixture(main+'/scripts/fixtures/agent-host-contract-catalog.json','utf8')),original=JSON.stringify(fixture),actualRequests=fixture.requests.map(request=>({request})),request=fixture.sourceRequest,templates=request.comfyTemplates.map(t=>({id:t.id,...(t.paramsRef!==undefined?{params:structuredClone(request.comfyTemplateContext.parameterSets[t.paramsRef])}:{}),...(t.variants?{variants:t.variants.map(v=>({id:v.id,...(v.paramsRef!==undefined?{params:structuredClone(request.comfyTemplateContext.parameterSets[v.paramsRef])}:{})}))}:{})})),originalTemplates=JSON.stringify(templates);
assert.equal(templates.length,63);
const q=globalThis.__catalogScope={run:structuredClone(fixture.run),board:{...structuredClone(fixture.board),loaded:true},templates,assets:[],skills:request.skills.map(s=>({...s,enabled:true,source:'builtin'})),catalog:request.capabilityCatalog.filter(c=>c.id!=='goal.read_output'),models:request.models,requests:[],writes:0,executes:0};
const mocks=withAgentSignatureMock({store:`export const getAgentRun=()=>globalThis.__catalogScope.run;export const loadAgentRuns=async()=>{};export const changeAgentRun=async()=>{globalThis.__catalogScope.writes++;throw Error('只读专项不可改run');};export const useAgentRuns={getState:()=>({runs:[globalThis.__catalogScope.run]})};`,models:`export {agentFingerprint} from '${main}/src/core/agentRuntime/fingerprint.ts';export const exactAgentModel=()=>({id:'w5gKFyrb',model:'qwen3.5:27b',protocol:'ollama',baseUrl:'http://127.0.0.1:11434'});export const agentModelsSignature=()=>globalThis.__catalogScope.run.goalSupervisor.modelsSignature;export const agentModelRegistry=()=>globalThis.__catalogScope.models;export const agentPlanningModelContext=rows=>({models:structuredClone(rows)});export const safeAgentText=(s,n)=>s.slice(0,n);`,boardStore:`export const useBoard={getState:()=>globalThis.__catalogScope.board};`,agentStore:`export const useAgent={getState:()=>({conversationId:globalThis.__catalogScope.run.conversationId})};`,assetStore:`export const useAssets={getState:()=>({loaded:true,items:globalThis.__catalogScope.assets,trash:[]})};`,skillStore:`export const useSkills={getState:()=>({skills:globalThis.__catalogScope.skills})};`,comfyStore:`export const useComfy={getState:()=>({templates:globalThis.__catalogScope.templates})};`,bridge:`export const agentTaskSignature=(r,t)=>t.attempts[t.attempts.length-1]?.signature??t.inputSignature;export const agentTaskOutputFingerprint=(r,t)=>t.attempts[t.attempts.length-1]?.outputFingerprint??t.outputFingerprint;export const agentTaskNode=(r,t)=>({id:t.nodeId,type:t.kind,data:{result:t.attempts[t.attempts.length-1]?.textOutput??'',name:t.id}});`,llm:`export const chatStream=async(card,messages,options)=>{globalThis.__catalogScope.requests.push({card,messages,options});return{text:'{}'};};`,budget:`export const budgetGate=()=>({});`,capability:completeAgentMockExports(`export {registerCapability,executeCapability,getCapability as rawCapability} from '${main}/src/core/capability/index.ts';export const agentToolCatalog=()=>globalThis.__catalogScope.catalog;export const agentGoalToolCatalog=agentToolCatalog;`,[{name:"getCapability",source:"export const getCapability=id=>agentToolCatalog().find(item=>item.id===id);"}])});
const output=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:main,contents:`export * from './src/core/agentRuntime/goalSupervisorHost.ts';export * from './src/core/agentRuntime/goalPlan.ts';export * from './src/core/agentRuntime/plan.ts';export * from './src/core/agentRuntime/goalContext.ts';export {registerCapability,rawCapability} from './src/core/capability';`},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'单Host生产调用链，边界只读隔离',setup(b){b.onResolve({filter:/.*/},a=>{let normalized=a.path.replaceAll('\\','/'),name=normalized.split('/').at(-1).replace(/\.tsx?$/,'');if(name==='capability'||normalized.endsWith('/capability/index'))name='capability';if(mocks[name])return{path:name,namespace:'boundary'};if(a.kind==='dynamic-import'&&name!=='logStore')return{path:a.path,external:true};if(!a.path.startsWith('.'))return;const local=path.resolve(a.resolveDir,a.path),rel=local.startsWith(root+path.sep)?path.relative(root,local):path.relative(main,local);if(!rel.startsWith('..'))for(const ext of ['','.ts','.tsx','/index.ts'])for(const base of [root,main]){const f=path.join(base,rel+ext);if(syncFs.existsSync(f)&&syncFs.statSync(f).isFile())return{path:f};}});b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:main+'/src/core/agentRuntime'}));}}]});const module={exports:{}};new Function('module','exports','require',output.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const expand=(s,base=s)=>Array.isArray(s)?s.map(v=>expand(v,base)):s&&typeof s==='object'?s.$ref?expand(s.$ref.slice(2).split('/').reduce((v,k)=>v[k],base),base):Object.fromEntries(Object.entries(s).filter(([k])=>k!=='$defs').map(([k,v])=>[k,expand(v,base)])):s;
const kinds=s=>expand(s).properties.tasks.items.anyOf.map(v=>v.properties.kind.const);
// 恢复共享外壳与target/factor互斥形式后比较全部约束；description只是注解，不参与接受集合。
function schemaConstraints(schema){
 const value=expand(schema),tasks=value.properties.tasks,items=tasks.items;
 const common=items.properties?Object.fromEntries(Object.entries(items).filter(([key])=>key!=='anyOf')):undefined;
 let variants=items.anyOf.map(branch=>common?{...common,...branch,properties:{...common.properties,...branch.properties}}:branch);
 variants=variants.flatMap(variant=>{
  const data=variant.properties.data;if(variant.properties.kind.const!=='enhanceLocal'||!Array.isArray(data.oneOf))return[variant];
  assert.deepEqual(data.oneOf,[{required:['target']},{required:['factor']}]);
  return data.oneOf.map(branch=>{const required=branch.required[0],other=required==='target'?'factor':'target',{oneOf,...own}=data;return{...variant,properties:{...variant.properties,data:{...own,required:[...(own.required??[]),required],properties:Object.fromEntries(Object.entries(data.properties).filter(([key])=>key!==other))}}};});
 });
 const strip=node=>Array.isArray(node)?node.map(strip):node&&typeof node==='object'?Object.fromEntries(Object.entries(node).filter(([key])=>key!=='description').map(([key,v])=>[key,key==='properties'?Object.fromEntries(Object.entries(v).map(([name,child])=>[name,strip(child)])):strip(v)])):node;
 return strip({...value,properties:{...value.properties,tasks:{...tasks,items:{anyOf:variants}}}});
}

const ports=api.createAgentGoalSupervisorPorts(fixture.run.id,10000),observation=ports.observation(q.run);
assert.equal(kinds(observation.taskSchema).includes('comfy'),false,'RED：真实禁媒体目标不应继续广告会被原scope拒绝的Comfy未来任务');
let checks=1;
const deepFreeze=v=>{if(v&&typeof v==='object'){for(const c of Object.values(v))deepFreeze(c);Object.freeze(v);}return v;};deepFreeze(q.templates);
const nativeAppend=s=>s.anyOf.find(v=>v.properties.action.const==='append').properties.tasks;
const nativeToolIds=s=>s.anyOf.find(v=>v.properties.action.const==='tool').properties.tool.enum;
const originalCatalog=JSON.stringify(q.catalog),baseRun=structuredClone(fixture.run),baseModels=structuredClone(q.models),allKinds=[...new Set(kinds(api.agentPlanJsonSchema(q.skills.map(s=>s.id),Object.keys(baseRun.contextSignatures??{}))))];
// 以两份实际请求为来源重建同范围新观测，仅在模型适配边界捕获，不运行总控或采用动作。
for(const receipt of actualRequests){
 q.run=structuredClone(baseRun);q.models=structuredClone(baseModels);q.assets=[];const p=api.createAgentGoalSupervisorPorts(q.run.id,10000),o=p.observation(q.run),catalog=p.toolCatalog(),source=JSON.parse(receipt.request.user),fresh={...source,...o,capabilityCatalog:catalog};
 await p.callModel({system:receipt.request.system,user:JSON.stringify(fresh)},new AbortController().signal);const call=q.requests.at(-1),native=call.options.jsonSchema,raw=api.agentGoalFutureTaskSchema(q.run,q.skills.map(s=>s.id),Object.keys(q.run.contextSignatures??{}));
 assert.deepEqual([...new Set(kinds(fresh.taskSchema))],['psdExport','prompt','note','llmText']);assert.deepEqual(schemaConstraints(fresh.taskSchema),schemaConstraints(raw));assert.deepEqual(nativeAppend(native),{...raw.properties.tasks,minItems:1,maxItems:8});assert.deepEqual(nativeToolIds(native),catalog.map(c=>c.id));assert.equal(catalog.some(c=>c.id==='comfy.template_list'),false);assert(catalog.some(c=>c.id==='canvas.arrange'));assert.deepEqual(o.comfyTemplates,[]);assert.deepEqual(o.comfyTemplateContext.parameterSets,[]);assert.equal(call.options.system,receipt.request.system);assert.equal(call.messages[0].text,JSON.stringify(fresh));assert.equal(fresh.originalGoal,q.run.goal);assert.deepEqual(fresh.reusedAssets,o.reusedAssets);assert.equal(source.comfyTemplates.length,63);assert(kinds(source.taskSchema).includes('comfy'));assert.deepEqual(q.run,baseRun);checks+=15;
}
function scopedRun(goal,questions=[]){const r=structuredClone(baseRun);r.goal=goal;r.questions=questions;r.goalSupervisor.originalGoal=goal;delete r.taskDispositions;delete r.assetHandleTransactions;return r;}
const cases=[
 {name:'无禁令',goal:'编写剧本并规范排版画布。',questions:[],expected:allKinds,comfy:true},
 {name:'只禁止图片',goal:'不要生成图片。继续编写剧本。',questions:[],expected:allKinds.filter(k=>!['imageGen','svgDraw','comfy','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset'].includes(k)),comfy:false},
 {name:'只禁止视频',goal:'不要生成视频。继续编写剧本。',questions:[],expected:allKinds.filter(k=>!['videoGen','comfy'].includes(k)),comfy:false},
 {name:'双禁令',goal:'不要生成图片。不要生成视频。继续编写剧本。',questions:[],expected:['audioGen','psdExport','prompt','note','llmText'],comfy:false},
 {name:'显式禁止音频也关闭新音频能力',goal:'不要生成图片。不要生成视频。不要生成音频。继续编写剧本。',questions:[],expected:['psdExport','prompt','note','llmText'],comfy:false},
 {name:'真实补答双禁令',goal:'编写剧本并整理画布。',questions:[{id:'answered',text:'还需哪些限制？',answer:'不要生成图片。不要生成视频。'}],expected:['audioGen','psdExport','prompt','note','llmText'],comfy:false},
 {name:'真实补答单禁令',goal:'编写剧本并整理画布。',questions:[{id:'answered',text:'还需哪些限制？',answer:'不要生成图片。'}],expected:allKinds.filter(k=>!['imageGen','svgDraw','comfy','relight','multiAngle','parts','storyboard','ecomImage','charCard','creativePreset'].includes(k)),comfy:false},
 {name:'未回答问题不授予限制',goal:'编写剧本并整理画布。',questions:[{id:'unanswered',text:'不要生成图片，不要生成视频？'}],expected:allKinds,comfy:true},
 {name:'图片质量约束沿用既有谓词',goal:'不要把图片降到1K，请生成图片和视频。',questions:[],expected:allKinds,comfy:true},
];
for(const c of cases){
 q.run=scopedRun(c.goal,c.questions);q.models=structuredClone(baseModels);q.assets=[];const p=api.createAgentGoalSupervisorPorts(q.run.id,10000),o=p.observation(q.run),catalog=p.toolCatalog();await p.callModel({system:actualRequests[0].request.system,user:JSON.stringify({...o,capabilityCatalog:catalog})},new AbortController().signal);const native=q.requests.at(-1).options.jsonSchema;
 assert.deepEqual([...new Set(kinds(o.taskSchema))],c.expected,c.name);const rawSchema=api.agentGoalFutureTaskSchema(q.run,q.skills.map(s=>s.id),Object.keys(q.run.contextSignatures??{}));assert.deepEqual(nativeAppend(native),{...rawSchema.properties.tasks,minItems:1,maxItems:8});assert.deepEqual(schemaConstraints(o.taskSchema),schemaConstraints(rawSchema));assert.deepEqual(nativeToolIds(native),catalog.map(c=>c.id));assert.equal(catalog.some(t=>t.id==='comfy.template_list'),c.comfy);assert.deepEqual(o.comfyTemplates,c.comfy?api.agentGoalComfyContext(q.templates).comfyTemplates:[]);assert.deepEqual(o.comfyTemplateContext.parameterSets,c.comfy?api.agentGoalComfyContext(q.templates).comfyTemplateContext.parameterSets:[]);
 for(const kind of allKinds){let allowed=true;try{api.assertAgentGoalTaskScope(q.run,[{kind}]);}catch{allowed=false;}assert.equal(c.expected.includes(kind),allowed,c.name+' '+kind);checks++;}
 for(const kind of ['svgDraw','psdExport']){
  const allowed=c.expected.includes(kind);
  assert.equal(Object.hasOwn(o.derivedTaskKinds,kind),allowed,c.name+' 能力目录 '+kind);
  const details=await p.executeTool(q.run,'goal.read_capability',{kind},new AbortController().signal);
  if(allowed){
   assert.equal(details.kind,'done');assert.equal(details.data.kind,kind);
   assert.deepEqual(details.data.derivedTaskKind,o.derivedTaskKinds[kind]);
  }else{
   assert.equal(details.kind,'error');assert.equal(details.phase,'validate');assert.match(details.error,/不在本目标当前允许目录/);
  }
  checks+=4;
 }
 if(c.comfy){assert.deepEqual(api.agentGoalFutureTaskSchema(q.run,q.skills.map(s=>s.id),Object.keys(q.run.contextSignatures??{})),api.agentPlanJsonSchema(q.skills.map(s=>s.id),Object.keys(q.run.contextSignatures??{})));assert.deepEqual(catalog.map(c=>c.id),['goal.read_output','goal.read_capability',...q.catalog.map(c=>c.id)]);for(const item of q.catalog){const projected=catalog.find(c=>c.id===item.id);assert.equal(projected.risk,item.risk);assert.equal(projected.description,item.description);assert.deepEqual(expand(projected.inputSchema),expand(item.inputSchema));};checks+=2;}
 assert.equal(JSON.stringify(q.templates),originalTemplates);checks+=7;
}
// 未来生成禁令不删除历史任务、冻结模型或既有媒体来源。
q.run=scopedRun('不要生成图片。不要生成视频。请复用已有图片并整理画布。');const historical={...structuredClone(q.run.tasks[0]),id:'historical-image',nodeId:'historical-image-node',kind:'imageGen',status:'succeeded',data:{modelId:'historical-provider::image-model',prompt:'历史已有图片'},attempts:[],outputFingerprint:'historical-output',outputAssetIds:['historical-asset'],dependsOn:[],inputs:[]};q.run.tasks.push(historical);q.models=[...structuredClone(baseModels),{key:historical.data.modelId,role:'image',name:'历史固定模型',protocol:'openai'}];q.assets=[{id:'historical-asset',kind:'image',name:'原有媒体',nodeId:historical.nodeId}];const historyBefore=structuredClone(q.run),historyPorts=api.createAgentGoalSupervisorPorts(q.run.id,10000),history=historyPorts.observation(q.run);assert(history.modelSelectionScope.frozenModels.some(r=>r.key===historical.data.modelId));assert.deepEqual(history.modelSelectionScope.futureCandidates.image,[]);assert(history.models.some(r=>r.key===historical.data.modelId));assert(history.tasks.some(t=>t.id===historical.id));assert(history.assets.some(a=>a.id==='historical-asset'));assert.deepEqual(q.run,historyBefore);assert.equal(kinds(history.taskSchema).includes('imageGen'),false);checks+=7;
// 真实能力信封继续持有未压缩schema；观测压缩不放宽校验或给未知字段授权。
q.run=scopedRun('编写剧本并整理画布。');q.models=structuredClone(baseModels);q.assets=[];
const leaf={type:'object',additionalProperties:false,required:['value','ordinal'],properties:{value:{type:'string',minLength:1,maxLength:24},ordinal:{type:'integer',minimum:0,maximum:63}}},probeSchema={type:'object',additionalProperties:false,required:['left','right'],properties:{left:leaf,right:structuredClone(leaf)}};
let validations=0;
const probe={id:'qa.host-contract-schema',risk:'read',title:'隔离schema探针',description:'只检验内存对象',inputSchema:probeSchema,validate:args=>{validations++;assert.deepEqual(Object.keys(args).sort(),['left','right']);for(const value of [args.left,args.right]){assert.deepEqual(Object.keys(value).sort(),['ordinal','value']);assert.equal(typeof value.value,'string');assert(value.value.length>=1&&value.value.length<=24);assert(Number.isSafeInteger(value.ordinal)&&value.ordinal>=0&&value.ordinal<=63);}return args;},confirm:()=>({type:'none'}),run:args=>{q.executes++;return{text:'内存校验通过',data:args};}};
deepFreeze(probeSchema);q.catalog.push(probe);api.registerCapability(probe);
const schemaBefore=structuredClone(probeSchema),probePorts=api.createAgentGoalSupervisorPorts(q.run.id,10000),advertised=probePorts.toolCatalog().find(c=>c.id===probe.id);
assert(JSON.stringify(advertised.inputSchema).length<JSON.stringify(probeSchema).length);assert.deepEqual(expand(advertised.inputSchema),probeSchema);assert.equal(api.rawCapability(probe.id).inputSchema,probeSchema);
const args={left:{value:'原schema仍完整',ordinal:1},right:{value:'右侧',ordinal:63}},signal=new AbortController().signal,accepted=await probePorts.executeTool(q.run,probe.id,args,signal),rejected=await probePorts.executeTool(q.run,probe.id,{...args,left:{...args.left,unauthorized:true}},signal);
assert.equal(accepted.kind,'done');assert.deepEqual(accepted.data,args);assert.equal(rejected.kind,'error');assert.equal(rejected.phase,'validate');assert.equal(validations,2);assert.equal(q.executes,1);assert.deepEqual(probeSchema,schemaBefore);q.catalog.pop();checks+=10;

assert.equal(JSON.stringify(fixture),original);assert.equal(JSON.stringify(q.templates),originalTemplates);assert.equal(JSON.stringify(q.catalog),originalCatalog);assert.equal(q.writes,0);assert.equal(q.executes,1);assert.equal(baseRun.goalSupervisor.receipts.length,fixture.run.goalSupervisor.receipts.length);assert.equal(baseRun.planningCalls,fixture.run.planningCalls);assert.equal(baseRun.limits.maxCalls,42);assert.equal(actualRequests.length,2);checks+=9;
console.log(`PASS ${checks} goal catalog/schema focused checks; 2 read-only native request extracts; 63 source templates retained; native=false; realModelCalls=0; network=0`);
