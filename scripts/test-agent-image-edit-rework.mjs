const { actualAgentImageModelGuardsSource, withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实返工/审核/schema/runner声明，模型与持久端口用桩，禁止网络。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let passed=0,failed=0,network=0;
const deny=()=>{network++;throw Error('禁止网络/真实模型');};
globalThis.fetch=deny;
for(const name of ['node:http','node:https']){require(name).request=deny;require(name).get=deny;}
require('node:net').Socket.prototype.connect=deny;require('node:tls').connect=deny;
const check=async(name,fn)=>{try{await fn();passed++;console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+': '+e.stack);}};
async function decl(file,names){const ast=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);return names.map(name=>{const n=ast.statements.find(n=>ts.isFunctionDeclaration(n)?n.name?.text===name:ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(ast)===name));assert(n,'缺少真实声明 '+name);return n.getText(ast);}).join('\n');}
async function bundle(contents,mocks={},resolveDir=process.cwd()){
 const r=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents,resolveDir,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'禁网边界',setup(b){b.onResolve({filter:/.*/},a=>{const key=Object.hasOwn(mocks,a.path)?a.path:path.resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return Object.hasOwn(mocks,key)&&(!key.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path:key,namespace:'stub'}:undefined;});b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:mocks[a.path],loader:'ts',resolveDir:path.resolve('src/core/agentRuntime')}));}}]});
 const m={exports:{}};new Function('module','exports','require','withAgentSignatureMock',r.outputFiles[0].text)(m,m.exports,require,withAgentSignatureMock);return m.exports;
}
const api=await bundle(`export * from './src/core/agentRuntime/rework.ts';export * from './src/core/agentRuntime/goalQuality.ts';export * from './src/core/agentRuntime/goalDecisionSchema.ts';export * from './src/core/services/codexOutputSchema.ts';export * from './src/core/agentRuntime/fingerprint.ts';`);
const image='data:image/png;base64,AAAA',data={prompt:'老年店主，窗台摊开的书',results:['旧候选',image],picked:1};
const edit={outputFingerprint:'output',currentOutputFingerprint:'output'};
await check('编辑patch取当前picked图片并仅发送修改原文',()=>{
 const before=structuredClone(data),p=api.agentReworkPatch('imageGen',data,'去除书页文字',undefined,undefined,edit);
 assert.equal(p.imageOperation,'edit');assert.deepEqual(p.referenceImages,[image]);assert.equal(p.prompt,'去除书页文字');assert.equal(p.promptModification,undefined);assert.equal(p.generationPrompt,data.prompt);assert(!p.prompt.includes(data.prompt));assert.deepEqual(data,before);
});
await check('非编辑保留原稿与最新修改，其它kind忽略图片编辑选项',()=>{
 for(const [kind,key]of [['imageGen','prompt'],['videoGen','prompt'],['llmText','custom'],['prompt','text'],['note','text']]){const d={[key]:'原稿'};assert.deepEqual(api.agentReworkPatch(kind,d,' 修改 '),kind==='imageGen'||kind==='videoGen'?{prompt:'原稿',promptModification:'修改'}:{[key]:'原稿\n修改：修改'});if(kind!=='imageGen')assert.deepEqual(api.agentReworkPatch(kind,d,' 修改 ',undefined,undefined,edit),api.agentReworkPatch(kind,d,' 修改 '));}
 assert.deepEqual(api.agentReworkPatch('imageGen',data,'  ',undefined,undefined,edit),{});
});
await check('输出指纹不符/缺失或picked无效时回退原patch并报告原因',()=>{
 for(const [d,c]of [[data,{...edit,currentOutputFingerprint:'changed'}],[data,{...edit,outputFingerprint:undefined}],[{...data,picked:9},edit],[{...data,results:[]},edit],[{...data,picked:-1},edit]]){const reasons=[],p=api.agentReworkPatch('imageGen',d,'去字',undefined,undefined,{...c,onFallback:r=>reasons.push(r)});assert.deepEqual(p,api.agentReworkPatch('imageGen',d,'去字'));assert.equal(reasons.length,1);assert.match(reasons[0],/指纹|图片|选图/);}
});
const signal=new AbortController().signal;
const fixture=()=>{const task={id:'image',nodeId:'node',kind:'imageGen',goal:'无字插画',dependsOn:[],status:'succeeded',outputFingerprint:'output',quality:[],attempts:[{id:'attempt',status:'done',signature:'input',outputFingerprint:'output',assetIds:['asset']}],outputAssetIds:['asset']};const run={id:'run',boardId:'board',revision:1,goal:'老年店主，空白书页',status:'paused',tasks:[task],limits:{maxRetries:1}};const artifact={id:'art',kind:'image',runId:'run',boardId:'board',taskId:'image',attemptId:'attempt',revision:1,attemptSignature:'input',sourceSignature:'output',assetId:'asset'};return{run,task,artifact};};
const finding=(criterion,fixScope,status='FAIL')=>({criterion,status,evidence:'书页有印刷字痕',suggestion:'去除文字',artifactIds:['art'],...(fixScope===undefined?{}:{fixScope})});
async function reviewAndRepair(findings,kind='imageGen'){
 const f=fixture();f.task.kind=kind;const scopes=[];
 const report=await api.reviewGoalTaskQuality({run:f.run,taskId:'image',artifacts:[f.artifact],criteria:findings.map(v=>({id:v.criterion,instruction:'检查',source:f.run.goal})),signal},{readCurrentSource:async()=> 'current',inspectTechnical:async()=>[],loadImage:async()=>({dataUrl:image}),visualReview:async()=>({status:'FAIL',findings})});
 const result=await api.repairGoalTaskQuality({run:f.run,report,repairCount:0,signal},{readCurrentSource:async()=> 'current',reworkAgentTask:async(...args)=>scopes.push(args)});return{report,result,scopes};
}
await check('parseReview旧/非法fixScope按recompose，repair语义保持',async()=>{
 for(const v of [undefined,'invalid',null,3]){const r=await reviewAndRepair([finding('a',v)]);assert.equal(r.report.findings[0].fixScope,'recompose');assert.equal(r.report.findings[0].repair,'content-rework');assert.equal(r.result.action,'reworked');assert.equal(r.scopes[0][3],'recompose');}
});
await check('全部FAIL local才编辑；PASS不影响，混合与其它kind重画',async()=>{
 for(const [rows,kind,want]of [[[finding('a','local'),finding('b','local')],'imageGen','local'],[[finding('a','local'),finding('b',undefined,'PASS')],'imageGen','local'],[[finding('a','local'),finding('b','recompose')],'imageGen','recompose'],[[finding('a','local'),finding('b',undefined)],'imageGen','recompose'],[[finding('a','local')],'comfy','recompose']]){const r=await reviewAndRepair(rows,kind);assert.equal(r.result.action,'reworked');assert.equal(r.scopes[0][3],want);}
});
await check('视觉system声明local/recompose并保留fixScope至生产报告',async()=>{
 let system;const f=fixture(),request={originalGoal:f.run.goal,taskGoal:f.task.goal,criteria:[{id:'a',instruction:'无字',source:f.run.goal}],binding:{},artifacts:[f.artifact],images:[image]};
 const reviewer=api.createGoalQualityChatReviewer({card:{},vision:true,beforeRequest:async()=>{},chatStream:async(_c,_m,o)=>{system=o.system;return{text:JSON.stringify({status:'FAIL',findings:[finding('a','local')]})};}});assert.equal((await reviewer(request,signal)).findings[0].fixScope,'local');assert.match(system,/fixScope/);assert.match(system,/local/);assert.match(system,/recompose/);
});
const supervisor=await bundle((await decl('src/core/agentRuntime/goalSupervisor.ts',['parseDecision','SYSTEM']))+'\nexport {parseDecision,SYSTEM};');
await check('总控解析可选范围，旧回执形状和协议2保持兼容',()=>{
 const base={action:'rework',summary:'修复',taskId:'image',instruction:'去字'};assert.deepEqual(supervisor.parseDecision(JSON.stringify(base)),base);assert.equal(supervisor.parseDecision(JSON.stringify({...base,fixScope:'local'})).fixScope,'local');assert.equal(supervisor.parseDecision(JSON.stringify({...base,fixScope:'bad'})).fixScope,'recompose');assert.match(supervisor.SYSTEM,/^MOMO_GOAL_DECISION_PROTOCOL:2/);assert.match(supervisor.SYSTEM,/fixScope/);
});
await check('rework schema的fixScope可选，经strict适配与传输清洗通过',()=>{
 const f=fixture();f.task.status='needs_review';f.run.mode='autonomous';f.run.goalSupervisor={enabled:true,manifestFrozen:true,deliverables:[],reworkCount:0,reworkedTaskIds:[]};
 const s=api.agentGoalDecisionJsonSchema(f.run,{properties:{tasks:{type:'array',items:{type:'object',properties:{},additionalProperties:false}}}},[]),branch=s.anyOf.find(x=>x.properties.action.const==='rework');assert(branch);assert.deepEqual(branch.properties.fixScope.enum,['local','recompose']);assert(!branch.required.includes('fixScope'));
 const adapted=api.codexStrictSchemaAdapter(s);assert(adapted);assert.equal(api.codexOutputSchemaIncompatibility(api.sanitizeCodexOutputSchema(adapted.schema)),undefined);
 const wire=(schema,value)=>{if(schema.const!==undefined)return schema.const;if(schema.type==='object')return Object.fromEntries(Object.entries(schema.properties).map(([k,v])=>[k,wire(v,value?.[k])]));if(schema.enum&&schema.enum.length===1)return schema.enum[0];return value??null;};
 // 适配器可能包装判别联合；由真实schema查找rework分支。
 const locate=s=>s?.properties?.action?.const==='rework'||s?.properties?.action?.enum?.includes('rework')?s:Object.values(s??{}).flatMap(v=>Array.isArray(v)?v:typeof v==='object'&&v?[v]:[]).map(locate).find(Boolean);
 const b=locate(adapted.schema);assert(b);const base={action:'rework',summary:'去字',taskId:'image',instruction:'去除书页文字'};
 for(const scope of ['local','recompose',undefined]){const value=wire(b,{...base,fixScope:scope}),wrapped=Object.keys(adapted.schema.properties)[0],restored=adapted.restore({[wrapped]:value});assert.deepEqual(restored,{...base,...(scope?{fixScope:scope}:{})});}
});
// 从原runner抽取完整执行函数；只替换模型、落库和UI边界。
const runnerDecl=await decl('src/core/runner.ts',['nodeOutput','collectUpstream','collectUpstreamParts','collectImageRefsFor','rawImagePrompt','runImageGen']);
const runnerHost=`import {isMockCard} from './mockProviderPolicy';
let state;export const setState=s=>state=s;
const useBoard={getState:()=>state.board},orderedInEdges=(id,nodes,edges)=>edges.filter(e=>e.target===id),nodeTitle=n=>n.id,scenePromptInputs=()=>({});
const outPortType=()=> 'image',imageSrcOf=n=>n.data.src,imageLabelOf=n=>n.id,isSizeDirective=()=>false,brandPrompt=()=>{throw Error('编辑不得扩写品牌词')},localizePrompt=()=>{throw Error('编辑不得翻译')},resolveAtRefs=s=>s,creativityPhrase=()=>{throw Error('编辑不得加创意度')};
const upd=(id,p)=>Object.assign(state.board.nodes.find(n=>n.id===id).data,p),toast=()=>{},resolveModelCard=()=>state.card,budgetGate=()=>({}),estimateCost=()=>0,taskSignal=()=>new AbortController().signal;
const runGenWithFallback=async(_role,c,_sig,fn)=>({result:await fn(c),card:c}),imageFamily=()=> 'gpt',isAutoImageSize=()=>true,imageDims=async()=>({w:1536,h:1024}),resolveImageSize=()=>({size:'1536x1024'}),requireImageCount=()=>1;
const generateImage=async(c,req)=>{state.requests.push({card:c,req});return ['data:image/png;base64,BBBB'];},imageSizeNotice=()=>undefined,pushError=()=>{},pushHistory=()=>{},modelKey=()=> 'model',useSettings={getState:()=>({settings:{}})},usePromptHist={getState:()=>({record:()=>{}})},useUi={getState:()=>({addGallery:()=>{}})},useUsage={getState:()=>({record:()=>{}})},collectToLibrary=()=>[Promise.resolve({id:'new'})],isTauri=false,maybeAutoSave=()=>{},isAbortError=()=>false,errMsg=e=>String(e),familyMaxCount=()=>1;
`;
const runner=await bundle(runnerDecl+runnerHost,{'./codexRecovery':`export const captureCodexRecoveryScope=async()=>({inputSignature:'input',boardId:'board'});export const bindCodexAgentScope=s=>s;`},path.resolve('src/core'));
await check('编辑节点仍以显式上游图为准，执行/输入明细/缩略图同源',()=>{
 const s={board:{nodes:[{id:'up',type:'image',data:{src:'上游新图'}},{id:'node',type:'imageGen',data:{...data,imageOperation:'edit',referenceImages:[image]}}],edges:[{source:'up',target:'node'}]}};runner.setState(s);assert.deepEqual(runner.collectUpstream('node').images,['上游新图']);assert.deepEqual(runner.collectUpstreamParts('node').filter(p=>p.kind==='image').map(p=>p.value),['上游新图']);assert.deepEqual(runner.collectImageRefsFor('node').map(p=>p.src),['上游新图']);assert.equal(s.board.nodes.length,2);assert.equal(s.board.edges.length,1);
});
await check('无上游图时原runner读取持久参考图，明细标明来自节点自身',()=>{
 const s={board:{nodes:[{id:'node',type:'imageGen',data:{referenceImages:[image]}}],edges:[]}};runner.setState(s);
 assert.deepEqual(runner.collectUpstream('node').images,[image]);assert.deepEqual(runner.collectUpstreamParts('node').filter(p=>p.kind==='image').map(p=>[p.nodeId,p.value]),[['node',image]]);assert.deepEqual(runner.collectImageRefsFor('node').map(p=>p.src),[image]);
});
for(const protocol of ['openai','codex'])await check('真实runImageGen到'+protocol+'服务边界实际传edit与上一版参考图',async()=>{
 const p=api.agentReworkPatch('imageGen',data,'去除书页文字',undefined,undefined,edit),state={requests:[],card:{id:'p',model:'gpt-image',protocol},board:{nodes:[{id:'node',type:'imageGen',data:{...data,...p,status:'idle',count:1,parallel:1}}],edges:[]}};runner.setState(state);
 const policy={strict:true,outputs:[],assetIds:[],submit:async()=>{}};await runner.runImageGen('node',policy);assert.equal(policy.error,undefined);assert.equal(policy.completed,true);assert.equal(state.requests.length,1);assert.equal(state.requests[0].req.operation,'edit');assert.deepEqual(state.requests[0].req.refImages,[image]);
});
const runtimeCode=await decl('src/core/agentRuntime/runtime.ts',['reworkAgentTask','reworkAgentGoalTask']);
const bridgeCode=await decl('src/core/agentRuntime/bridge.ts',['outputKeys','agentTaskNode','agentTaskSignature','agentTaskOutputFingerprint','agentOutputDataFingerprint']);
// 抽取函数的相对动态依赖仍按原 Runtime 所在目录解析，保留真实来源检查。
const runtime=await bundle(`import {isAgentMultiStage,agentTaskNodeKind} from './multiStepPolicy.ts';import {AGENT_DERIVED_OUTPUT_KEYS as derivedOutputKeys,isAgentDerivedKind,assertAgentDerivedFactorTarget,AGENT_DERIVED_FIELDS,validateAgentDerivedData,resolveAgentEnhanceTarget,assertAgentSeedvrAvailable} from './derivedTask';import {agentReworkPatch} from './rework.ts';import {agentFingerprint} from './fingerprint.ts';import {isAgentTaskDispositionProtected} from './taskDisposition.ts';
${actualAgentImageModelGuardsSource()}
const {freezeAgentModel}=createAgentImageModelGuards({exactAgentModel:()=>({id:'original',name:'原静态图片模型',model:'fixture-static-image',protocol:'openai'})});
${await decl('src/core/agentRuntime/plan.ts',['affectedAgentTasks'])}
${runtimeCode}
${bridgeCode}
let q,runner;export const setHost=(value,source)=>{q=value;runner=source;runner.setState(q);};
const running=new Set(),locks=new Set(),goalReworkOwners=new Set(),boardLocks=new Map(),useBoard={getState:()=>q.board},useRunTasks={getState:()=>({tasks:{}})},useComfy={getState:()=>({templates:[]})},getAgentRun=()=>q.run;
const assertInputMutationReady=()=>{},assertAgentBoardInputReady=()=>{},assertInputBoardIdle=()=>{},assertAgentLocalExecutionTasks=()=>{},agentRunModelsSignature=()=> 'models',hasCanvasNodeFlight=()=>false,agentDesignContractForTask=()=>undefined,safeAgentText=(s,n)=>s.slice(0,n);
const collectUpstream=(...args)=>runner.collectUpstream(...args),collectUpstreamParts=(...args)=>runner.collectUpstreamParts(...args),event=(type,message,taskId)=>({type,message,taskId}),flushBoards=async()=>{q.saved=true;},changeAgentRun=async(_id,fn)=>{assertSaved();q.run=fn(q.run);},publishAgentQuality=()=>{},assertSaved=()=>{if(!q.saved)throw Error('必须先保存画布');};
`,{},path.resolve('src/core/agentRuntime'));
function runtimeFixture(){const f=fixture();f.run.events=[];f.run.tasks[0].data={};f.run.goalSupervisor={enabled:true};const node={id:'node',type:'imageGen',data:{...structuredClone(data),status:'done'}};const q={run:f.run,board:{activeId:'board',boards:{board:{}},nodes:[node],edges:[],updateData:(id,p)=>Object.assign(q.board.nodes.find(n=>n.id===id).data,p)}};runtime.setHost(q,runner);f.task.outputFingerprint=runtime.agentTaskOutputFingerprint(f.run,f.task);f.task.attempts[0].outputFingerprint=f.task.outputFingerprint;return q;}
const rework=async(q,scope)=>{runtime.setHost(q,runner);await runtime.reworkAgentGoalTask(q.run.id,'image','去除书页文字',signal,scope);};
await check('原Runtime所有权入口写入edit，保留原attempt/资产/预算，不新增节点或连线',async()=>{
 const q=runtimeFixture(),old=structuredClone(q.run),signature=runtime.agentTaskSignature(q.run,q.run.tasks[0]);await rework(q,'local');const n=q.board.nodes[0];assert.equal(n.data.imageOperation,'edit');assert.deepEqual(n.data.referenceImages,[image]);assert.equal(q.run.revision,2);assert.equal(q.run.tasks[0].status,'pending');assert.equal(q.run.tasks[0].inputSignature,undefined);assert.equal(q.run.tasks[0].outputFingerprint,undefined);assert.notEqual(runtime.agentTaskSignature(q.run,q.run.tasks[0]),signature);assert.deepEqual(q.run.tasks[0].attempts,old.tasks[0].attempts);assert.deepEqual(q.run.tasks[0].outputAssetIds,old.tasks[0].outputAssetIds);assert.deepEqual(q.run.limits,old.limits);assert.equal(q.board.nodes.length,1);assert.equal(q.board.edges.length,0);assert.match(q.run.events.at(-1).message,/参考编辑/);
});
await check('有上游图片则local回退原重画，并记录显式上游优先原因',async()=>{
 for(const grouped of [false,true])for(const previousEdit of [false,true]){
  const q=runtimeFixture(),node=q.board.nodes[0];
  if(previousEdit)Object.assign(node.data,{imageOperation:'edit',referenceImages:[image]});
  const upstream={id:'up',type:'image',position:{x:0,y:0},data:{src:image}};
  if(grouped){upstream.parentId='group';q.board.nodes.push({id:'group',type:'group',data:{},position:{x:0,y:0}});}
  q.board.nodes.push(upstream);q.board.edges.push({source:grouped?'group':'up',target:'node'});
  const beforeNodes=structuredClone(q.board.nodes),beforeEdges=structuredClone(q.board.edges),old=structuredClone(q.run);
  await rework(q,'local');
  assert.notEqual(node.data.imageOperation,'edit');assert.equal(node.data.prompt,data.prompt);assert.equal(node.data.promptModification,'去除书页文字');
  assert.match(q.run.events.at(-1).message,/存在上游图片输入.*显式上游图优先.*回退原重画/);
  if(previousEdit){assert.equal(node.data.imageOperation,'generate');assert.deepEqual(node.data.referenceImages,[]);}
  assert.deepEqual(runner.collectUpstream('node').images,[image]);assert.deepEqual(q.board.nodes.slice(1),beforeNodes.slice(1));assert.deepEqual(q.board.edges,beforeEdges);assert.deepEqual(q.run.tasks[0].attempts,old.tasks[0].attempts);assert.deepEqual(q.run.limits,old.limits);
 }
});
await check('无上游图片经真实Runtime和原runner实际请求edit及上一版refs',async()=>{
 for(const protocol of ['openai','codex'])for(const previousEdit of [false,true]){
  const q=runtimeFixture(),node=q.board.nodes[0];
  if(previousEdit)Object.assign(node.data,{imageOperation:'edit',referenceImages:['旧参考图']});
  q.board.nodes.push({id:'text',type:'prompt',data:{text:'上游文字'}},{id:'ignored',type:'image',data:{src:'忽略图片',ignored:true}});q.board.edges.push({source:'text',target:'node'},{source:'ignored',target:'node'});
  await rework(q,'local');assert.equal(node.data.imageOperation,'edit');assert.deepEqual(node.data.referenceImages,[image]);assert.match(q.run.events.at(-1).message,/参考编辑/);assert.doesNotMatch(q.run.events.at(-1).message,/回退/);
  q.requests=[];q.card={id:'p',model:'gpt-image',protocol};Object.assign(node.data,{status:'idle',count:1,parallel:1});
  const policy={strict:true,outputs:[],assetIds:[],submit:async()=>{}};await runner.runImageGen('node',policy);
  assert.equal(policy.error,undefined);assert.equal(policy.completed,true);assert.equal(q.requests.length,1);assert.equal(q.requests[0].req.operation,'edit');assert.deepEqual(q.requests[0].req.refImages,[image]);
 }
});
await check('原Runtime指纹变化时回退并在原repair事件记录原因',async()=>{
 for(const change of [q=>q.board.nodes[0].data.picked=0,q=>q.run.tasks[0].outputFingerprint=undefined]){const q=runtimeFixture();change(q);await rework(q,'local');assert.notEqual(q.board.nodes[0].data.imageOperation,'edit');assert.match(q.run.events.at(-1).message,/指纹.*回退/);}
});
await check('编辑后的下一轮recompose或来源失配明确清除旧编辑模式和参考图',async()=>{
 for(const scope of ['local','recompose',undefined]){const q=runtimeFixture();await rework(q,'local');q.run.tasks[0].status='needs_review';await rework(q,scope);assert.equal(q.board.nodes[0].data.imageOperation,'generate');assert.deepEqual(q.board.nodes[0].data.referenceImages,[]);}
});
await check('无范围返工保留原prompt与独立修改，local不作用于文字任务',async()=>{
 const q=runtimeFixture();await rework(q,undefined);assert.deepEqual(q.board.nodes[0].data,{...data,status:'done',promptModification:'去除书页文字'});
 const t=runtimeFixture();t.run.tasks[0].kind=t.board.nodes[0].type='prompt';t.board.nodes[0].data={text:'原文字'};await rework(t,'local');assert.equal(t.board.nodes[0].data.text,'原文字\n修改：去除书页文字');assert.equal(t.board.nodes[0].data.referenceImages,undefined);
});
const codex=await bundle(await decl('src/core/codexBridge.ts',['codexGenerate'])+`
let calls=[];export const requests=()=>calls;const isTauri=true,uid=()=> 'qa-task',codexExecutable=async()=> '',toDataUrl=async src=>{if(!src.startsWith('data:image/'))throw Error('禁止文件/网络读取');return src;};class Channel{};
const invoke=async(name,args)=>{if(name!=='codex_bridge_generate')throw Error('禁止其它原生调用');calls.push(args.request);return {images:['data:image/png;base64,BBBB']};};const window={dispatchEvent:()=>{}},CustomEvent=class{};
`);
await check('真实Codex桥请求operation=edit、refs为上一版且强制新会话',async()=>{
 await codex.codexGenerate({operation:'edit',prompt:'去字',refImages:[image],newConversation:false,n:1});assert.equal(codex.requests().length,1);assert.equal(codex.requests()[0].operation,'edit');assert.deepEqual(codex.requests()[0].refs,[image]);assert.equal(codex.requests()[0].newConversation,true);
});
// 复用原Host回归的外部端口桩与合法夹具，仍运行本工作区实际生命周期实现。
const harness=await bundle((await decl('scripts/test-agent-goal-lifecycle-host.mjs',['mocks']))+'\nexport {mocks};');
const lifecycleMocks=Object.fromEntries(Object.entries(harness.mocks).map(([k,v])=>[path.resolve('src/core/agentRuntime',k),v]));
// 本返工专项只核验原图片生命周期；新音频与人工文件检查不是本用例执行边界。
lifecycleMocks[path.resolve('src/core/agentRuntime/derivedNodeHost')]='export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};';
const lifecycle=await bundle(`import * as host from './src/core/agentRuntime/goalLifecycleHost.ts';import * as plan from './src/core/agentRuntime/goalPlan.ts';const api={...host,...plan};${await decl('scripts/test-agent-goal-lifecycle-host.mjs',['fixture'])}\nexport {fixture,api};`,lifecycleMocks);
await check('真实生命周期Host将全部local的审核范围传给原返工端口',async()=>{
 for(const scope of ['local','recompose',undefined]){const f=lifecycle.fixture(),calls=[];f.ports.callChat=async(_c,msgs)=>{const r=JSON.parse(msgs[0].text);return{text:JSON.stringify({status:'FAIL',findings:r.criteria.map(c=>({...finding(c.id,scope),artifactIds:['asset']}))})};};f.ports.rework=async(...args)=>calls.push(args);
 const result=await lifecycle.api.createAgentGoalLifecycleHost(f.ports).prepareAgentGoalLifecycle('run',signal);assert.equal(result.reworked,true);assert.equal(calls.length,1);assert.equal(calls[0][4],scope??'recompose');assert.equal(f.run.goalLifecycle.reworkCount,1);}
});
const control=await bundle(`export {runAgentGoalSupervisor} from './src/core/agentRuntime/goalSupervisor.ts';export {createAgentGoalState} from './src/core/agentRuntime/goalPlan.ts';`,{...lifecycleMocks,'./goalDeliveryEvidence':`export const resolveAgentGoalDeliveryEvidence=()=>{throw Error('本专项不完成交付');};`});
await check('真实总控循环将rework.fixScope传给执行端口，旧决定缺省仍兼容',async()=>{
 for(const scope of ['local','recompose',undefined]){const f=fixture(),goal=control.createAgentGoalState(f.run.goal,'model','models',1);goal.manifestFrozen=true;goal.phase='ready';goal.maxRounds=1;f.task.status='needs_review';let run={...f.run,mode:'autonomous',questions:[],events:[],planningCalls:0,limits:{...f.run.limits,maxCalls:20,maxCost:10,timeoutMs:60000},goalSupervisor:goal};const calls=[];
 await control.runAgentGoalSupervisor({get:()=>run,change:async fn=>{run=fn(run);},model:()=>({key:'model',signature:'models',estimatedCost:0}),callModel:async()=>JSON.stringify({action:'rework',summary:'去字',taskId:'image',instruction:'去除书页文字',...(scope?{fixScope:scope}:{})}),appendTasks:deny,reworkTask:async(...args)=>calls.push(args),executeBatch:async()=>{}},signal);
 assert.equal(calls.length,1,run.goalSupervisor.stopReason);assert.equal(calls[0][4],scope);assert.equal(run.goalSupervisor.reworkCount,1);}
});
assert.equal(network,0);console.log(JSON.stringify({passed,failed,network}));if(failed)process.exitCode=1;
