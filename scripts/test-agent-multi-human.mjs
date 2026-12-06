// 真实人工步骤函数和总目标等待状态；只隔离本地检测、Store与画布读写，不发模型请求。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
// 只接入真实纯尺寸校验，配字编码和像素读取继续在本测试中拒绝。
const pixelsFile='src/core/imagePixels.ts',pixelsAst=ts.createSourceFile(pixelsFile,readFileSync(pixelsFile,'utf8'),ts.ScriptTarget.Latest,true);
const sizeGuard=pixelsAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='checkImageSize');assert.ok(sizeGuard,'使用真实纯尺寸校验声明');
const sizeGuardCode=ts.transpileModule(sizeGuard.getText(pixelsAst),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p19/multi/human');await mkdir(evidence,{recursive:true});
const fixture=globalThis.__agentMultiHuman={run:null,board:null,upstream:{texts:[],images:[]},detects:0,creates:0,paid:0,decisions:0,appends:0,batches:0,changes:[],edits:0};
const mocks={
 '../stores/boardStore':`export const useBoard={getState:()=>globalThis.__agentMultiHuman.board,subscribe:()=>()=>{}};`,
 './store':`export const getAgentRun=id=>{const r=globalThis.__agentMultiHuman.run;if(r.id!==id)throw Error('任务不存在');return r;};export const changeAgentRun=async(id,fn)=>{const f=globalThis.__agentMultiHuman;if(id!==f.run.id)throw Error('任务不存在');f.run=fn(structuredClone(f.run));f.changes.push(structuredClone(f.run));};`,
 '../runner':`export const collectUpstream=()=>structuredClone(globalThis.__agentMultiHuman.upstream);`,
 '../quickElements':`const f=()=>globalThis.__agentMultiHuman;const node=id=>f().board.nodes.find(n=>n.id===id);const save=j=>{f().board.updateData(j.sourceNodeId,{quickElementJob:j});return j;};
 export const newQuickElements=async(id,src,signal)=>{signal.throwIfAborted();f().creates++;return save({version:1,id:'job',boardId:f().board.activeId,sourceNodeId:id,sourceSrc:src,sourceSize:{width:20,height:10},revision:0,requirements:'',config:{resolution:'2K',quality:'auto',view:'original'},items:[]});};
 export const detectQuickElementsLocal=async j=>{f().detects++;return save({...j,revision:j.revision+1,detection:'local',items:[{id:'a',name:'主体',role:'subject',description:'原主体',selected:true,status:'idle',box:[0,0,.5,1]},{id:'b',name:'装饰',role:'decoration',description:'原装饰',selected:true,status:'idle',box:[.5,0,.5,1]}]});};
 export const editQuickElements=(j,patch)=>{f().edits++;return save({...j,...patch,revision:j.revision+1});};export const latestQuickElements=j=>node(j.sourceNodeId).data.quickElementJob;
 export const runQuickElements=()=>{f().paid++;throw Error('人工步骤不得生成')};export const quoteQuickElements=runQuickElements;`,
 '../partsAssembly':`export const preparePartsAssembly=()=>{throw Error('人工步骤不得组装')};export const assembleParts=preparePartsAssembly;export const exportPartsBytes=preparePartsAssembly;`,
 '../imagePixels':`${sizeGuardCode}export const canvasPng=()=>{throw Error('人工步骤不得编码配字像素')};export const readImagePixels=()=>{throw Error('人工步骤不检查生成像素')};export const rasterizeImageBytes=()=>{throw Error('人工步骤不得上传或转换图片')};`,
 '../stitchCanvas':`export const stitchVertical=()=>{throw Error('人工步骤不拼接图片')};`,
};
const root=resolve('src/core/agentRuntime'),byPath=new Map(Object.entries(mocks).map(([key,value])=>[resolve(root,key).replace(/\.tsx?$/,''),value]));
const b=await build({stdin:{contents:"export * from './src/core/agentRuntime/multiStepHuman';export {agentPartsSelectionSignature} from './src/core/agentRuntime/multiStepParts';export {agentFingerprint} from './src/core/agentRuntime/fingerprint';export {agentMultiRequestCount} from './src/core/agentRuntime/multiStepPolicy';export {validateAgentPlan,agentPlanJsonSchema} from './src/core/agentRuntime/plan';export {createAgentGoalState} from './src/core/agentRuntime/goalPlan';export {agentGoalObservation,runAgentGoalSupervisor} from './src/core/agentRuntime/goalSupervisor';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,external:['ag-psd'],loader:{'.md':'text'},logLevel:'silent',logLimit:0,plugins:[{name:'人工步骤边界',setup(b){b.onResolve({filter:/^\./},v=>{const path=resolve(v.resolveDir,v.path).replace(/\.tsx?$/,'');return byPath.has(path)?{path,namespace:'human-ports'}:undefined;});b.onLoad({filter:/.*/,namespace:'human-ports'},v=>({contents:byPath.get(v.path),loader:'js',resolveDir:root}));}}]});
const module={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(module,module.exports,require);const api=module.exports,signal=new AbortController().signal;
const taskData={parts:{modelId:'images::frozen',resolution:'2K',quality:'auto',redraw:true,requirements:'保持主体轮廓'},charCard:{modelId:'images::frozen',deliverables:['portrait','closeup'],style:'auto',lang:'zh'}};
const charBody=JSON.stringify({profile:{name:'小雨',appearance:['短发'],outfit:['蓝色外套'],intro:'角色档案'},prompts:{portrait:'完整角色全身',closeup:'头部特写',expressions:'丰富表情',turnaround:'三视图'}});
function reset(kind='parts',extra={}) {
  fixture.detects=fixture.creates=fixture.paid=fixture.decisions=fixture.appends=fixture.batches=fixture.edits=0;fixture.changes=[];
  const data={...structuredClone(taskData[kind]),...extra},task={id:'task',kind,nodeId:'node',goal:kind==='parts'?'拆件重绘':'角色素材',data:structuredClone(data),dependsOn:[],inputs:['source'],agent:'production',skills:[],status:'pending',attempts:[],quality:[],outputAssetIds:[]};
  const goal=kind==='parts'?'把这张平面稿拆件，先确认框选再重绘':'创建角色卡，先让我勾选素材';
  fixture.run={schemaVersion:1,id:'run',boardId:'board',goal,revision:1,mode:'autonomous',status:'running',applied:true,createdAt:1,updatedAt:1,summary:'多阶段任务',assumptions:[],questions:[],events:[],planningCalls:0,limits:{maxCalls:20,maxCost:10,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false},tasks:[task],goalSupervisor:{...api.createAgentGoalState(goal,'chat::frozen','models',1),manifestFrozen:true}};
  fixture.upstream={texts:kind==='charCard'?[charBody]:[],images:kind==='parts'?['sheet']:[]};
  fixture.board={activeId:'board',nodes:[{id:'source',type:kind==='parts'?'image':'llmText',data:kind==='parts'?{src:'sheet'}:{result:charBody}},{id:'node',type:kind==='parts'?'imageEdit':'charCard',data:{...data,agentCapability:kind}}],updateData(id,patch){this.nodes=this.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);}};
  return task;
}
const data=()=>fixture.board.nodes.find(n=>n.id==='node').data;
const changeNode=patch=>fixture.board.updateData('node',patch);
const sameIdentity=before=>{assert.equal(fixture.run.id,before.id);assert.equal(fixture.run.revision,before.revision);assert.equal(fixture.run.goal,before.goal);assert.deepEqual(fixture.run.tasks.map(t=>t.id),before.tasks.map(t=>t.id));assert.equal(fixture.run.planningCalls,before.planningCalls);};
const supervisorPorts={get:()=>fixture.run,change:async fn=>{fixture.run=fn(structuredClone(fixture.run));},model:()=>({key:'chat::frozen',signature:'models',estimatedCost:0}),callModel:async()=>{fixture.decisions++;throw Error('等待人工时不得调用规划模型')},appendTasks:async()=>{fixture.appends++;throw Error('人工继续不得追加替代任务')},reworkTask:async()=>{throw Error('人工继续不得返工')},executeBatch:async()=>{fixture.batches++;throw Error('等待人工时不得执行生成')}};
const checks=[];const check=(label,fn)=>{fn();checks.push(label);};

let task=reset();const identity=structuredClone(fixture.run);
assert.equal(await api.prepareAgentMultiTask('run',task,signal),false);
check('免费准备写入现有 waiting_user 问题且不收费',()=>{assert.equal(fixture.detects,1);assert.equal(fixture.creates,1);assert.equal(fixture.paid,0);assert.equal(fixture.run.goalSupervisor.phase,'waiting_user');assert.deepEqual(fixture.run.goalSupervisor.question.options,['已确认','跳过重绘只要框选']);assert.equal(fixture.run.goalSupervisor.question.requirementChange,false);assert.equal(data().quickElementJob.detection,'local');assert.equal(data().quickElementJob.config.modelId,'images::frozen');assert.equal(data().quickElementJob.requirements,'保持主体轮廓');sameIdentity(identity);});
const observed=api.agentGoalObservation(fixture.run);
check('原总控观测读取同一问题',()=>{assert.deepEqual(observed.question,fixture.run.goalSupervisor.question);assert.equal(observed.runId,'run');});
await api.runAgentGoalSupervisor(supervisorPorts,signal);
check('原总控等待时不调用模型或执行',()=>{assert.equal(fixture.decisions,0);assert.equal(fixture.batches,0);assert.equal(fixture.appends,0);});
let question=fixture.run.goalSupervisor.question;
const adjusted={...data().quickElementJob,revision:data().quickElementJob.revision+1,items:data().quickElementJob.items.map((i,index)=>index?{...i,selected:false}:{...i,box:[.1,.1,.35,.8]})};changeNode({quickElementJob:adjusted});
await api.answerAgentMultiQuestion(fixture.run,question.id,'已确认');
check('真人调整框后确认的是当前真实选择',()=>{assert.equal(data().multiStepState.confirmation.selection,api.agentPartsSelectionSignature(adjusted));assert.equal(data().multiStepState.confirmation.skipRedraw,false);assert.equal(data().multiStepState.pending,undefined);});
assert.equal(await api.prepareAgentMultiTask('run',task,signal),true);
check('原任务继续且不重新识别或规划',()=>{assert.equal(data().multiStepImageCount,1);assert.equal(fixture.detects,1);assert.equal(fixture.creates,1);assert.equal(fixture.paid,0);sameIdentity(identity);});

task=reset();await api.prepareAgentMultiTask('run',task,signal);question=fixture.run.goalSupervisor.question;await api.answerAgentMultiQuestion(fixture.run,question.id,'跳过重绘只要框选');assert.equal(await api.prepareAgentMultiTask('run',task,signal),true);
check('跳过重绘后图片请求计数为零',()=>{assert.equal(data().multiStepState.confirmation.skipRedraw,true);assert.equal(data().multiStepImageCount,0);assert.equal(api.agentMultiRequestCount('parts',data()),0);assert.equal(fixture.paid,0);});

task=reset('charCard');await api.prepareAgentMultiTask('run',task,signal);question=fixture.run.goalSupervisor.question;
check('角色卡使用真实正文解析并等待素材确认',()=>{assert.equal(fixture.run.goalSupervisor.phase,'waiting_user');assert.deepEqual(question.options,['已确认素材']);assert.equal(data().profile.name,'小雨');assert.equal(data().prompts.closeup,'头部特写');assert.equal(fixture.paid,0);});
changeNode({deliverables:['closeup','expressions']});await api.answerAgentMultiQuestion(fixture.run,question.id,'已确认素材');assert.equal(await api.prepareAgentMultiTask('run',task,signal),true);
check('角色素材以真人当前勾选继续',()=>{assert.equal(data().multiStepState.confirmation.selection,api.agentFingerprint(['closeup','expressions']));assert.equal(data().multiStepImageCount,2);assert.equal(fixture.paid,0);});
changeNode({deliverables:['portrait']});assert.equal(await api.prepareAgentMultiTask('run',task,signal),false);
check('确认后的素材再变动需重新提问',()=>{assert.equal(fixture.run.goalSupervisor.phase,'waiting_user');assert.notEqual(fixture.run.goalSupervisor.question.id,question.id);assert(data().multiStepState.pending);assert.equal(data().multiStepState.confirmation,undefined);});

for(const mutation of ['source','model','board','revision']) {
  task=reset();await api.prepareAgentMultiTask('run',task,signal);question=fixture.run.goalSupervisor.question;const answerSnapshot=structuredClone(fixture.run);
  if(mutation==='source')fixture.upstream.images=['replacement-sheet'];
  if(mutation==='model')changeNode({modelId:'images::changed'});
  if(mutation==='board')fixture.board.activeId='other';
  if(mutation==='revision')fixture.run.revision++;
  await assert.rejects(api.answerAgentMultiQuestion(answerSnapshot,question.id,'已确认'),/变化|审阅|确认/);
  check('回答时'+mutation+'变化拒绝旧确认',()=>{assert.equal(data().multiStepState.confirmation,undefined);assert.equal(fixture.paid,0);});
}
task=reset();await api.prepareAgentMultiTask('run',task,signal);question=fixture.run.goalSupervisor.question;await assert.rejects(api.answerAgentMultiQuestion(fixture.run,question.id,'模型声称已经确认'),/选项/);
check('不能用任意文字替代真人确认选项',()=>{assert.equal(data().multiStepState.confirmation,undefined);});
for(const kind of ['parts','charCard']) {
  const basePlan={summary:'准备素材',assumptions:[],questions:[],tasks:[{id:'planned',goal:'准备并确认素材',kind,data:{...taskData[kind],multiStepState:{confirmation:{selection:'伪造'}}},dependsOn:[],inputs:['source'],agent:'production',skills:[]}]};
  assert.throws(()=>api.validateAgentPlan(basePlan,['source']),/字段|参数|未授权/);
  const schema=api.agentPlanJsonSchema([],['source']).properties.tasks.items.anyOf.filter(v=>v.properties.kind.const===kind);
  assert(schema.length);for(const row of schema){assert.equal(row.properties.data.additionalProperties,false);assert.equal(row.properties.data.properties.multiStepState,undefined);assert.equal(row.properties.data.properties.confirmedSelection,undefined);}
  checks.push(kind+'规划参数不能伪造人工确认');
}
await writeFile(join(evidence,'summary.json'),JSON.stringify({status:'passed',exitCode:0,checks,realModelRequests:0,realNetworkRequests:0},null,2));
console.log(`PASS multi-stage human confirmation: ${checks.length} checks; real model/network=0`);
