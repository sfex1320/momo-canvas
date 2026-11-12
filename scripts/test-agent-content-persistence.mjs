const { completeAgentUnusedModule, actualAgentPlanningContextSource } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 实际runtime+store校验/串行持久化；仅隔离模型与文件I/O，避免只测mock store。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {runtimeUnusedPorts,unusedRuntimeFunctions as blocked} from './qa/runtime-isolated-unused-ports.mjs';
import {actualAgentFingerprintSource} from './qa/actual-agent-fingerprint.mjs';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__contentPersistence={disk:{},serial:0,board:{activeId:'board',boards:{board:{}},nodes:[],edges:[]},draft:{summary:'独立场景',assumptions:[],questions:[{id:'name',text:'站台名称',options:[]}],tasks:[{id:'brief',goal:'目标',kind:'prompt',data:{text:'目标'},dependsOn:[],inputs:[],agent:'planner',skills:[]},{id:'scene',goal:'场景定义',kind:'llmText',data:{op:'custom',custom:'只写场景'},dependsOn:['brief'],inputs:[],agent:'script',skills:[]}]}};
const mocks=withAgentSignatureMock({
 ...runtimeUnusedPorts,
 '../persist':'export const loadJSONChecked=async f=>({ok:true,value:structuredClone(globalThis.__contentPersistence.disk[f]??[])});export const saveJSON=async(f,_k,v)=>{await Promise.resolve();globalThis.__contentPersistence.disk[f]=structuredClone(v)};',
 '../stores/boardStore':('export const useBoard={getState:()=>globalThis.__contentPersistence.board};export const flushBoards=async()=>{};'),
 '../stores/agentStore':'export const useAgent={getState:()=>({modelId:"local::qwen"})};',
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/skillStore':'export const useSkills={getState:()=>({skills:[],init:async()=>{}})};',
 '../stores/comfyStore':'export const useComfy={getState:()=>({templates:[]})};',
 '../services/llm':('export const chatStream=async()=>({text:JSON.stringify(globalThis.__contentPersistence.draft),completion:{protocol:"ollama",complete:true,doneReason:"stop"}});'),
 '../utils':('export const uid=()=>"id"+(++globalThis.__contentPersistence.serial);export const parseJsonLoose=JSON.parse;export const hashDataUrl=()=>"hash";export const isTauri=false;'),
 '../services/assetFiles':('export const assetUrl=p=>p;export const localAssetPath=()=>undefined;export const fetchBytes=async()=>{throw Error("本文字持久化用例不得读取媒体");};'),
 '../canvasTask/context':'export const readCanvasContext=()=>({snapshot:{signatures:{}},nodes:[]});',
 '../canvasTask/plan':('export const assertPlanContext=()=>{};export const semanticSignature=()=>{throw Error("本文字持久化用例不重绑媒体");};'),
 './models':('export const agentModelsSignature=()=>"models";export const exactAgentModel=()=>({protocol:"ollama"});export const agentModelRegistry=()=>[];export const freezeAgentModel=t=>({...t.data,...(t.kind==="llmText"?{modelId:"local::qwen"}:{})});export const safeAgentText=s=>s;'),
 './bridge':('export const applyAgentNodes=()=>{};export const agentTaskConfiguration=()=>{};export const agentTaskNode=(_r,t)=>globalThis.__contentPersistence.board.nodes.find(n=>n.id===t.nodeId);export const agentTaskOutputFingerprint=()=>{};export const agentTaskSignature=()=>{};export const collectAgentInputAssetIds=()=>[];export const executeAgentTask=()=>{};export const inspectAgentTask=()=>{};export const publishAgentQuality=()=>{};export const reviewAgentOutputs=()=>{};export const restoreAgentComfyOutputs=()=>{};'),
 '../services/comfy':('export const queryComfyJob=()=>{};export const buildImageEntries=()=>{throw Error("本文字持久化用例不读取Comfy映射");};export const resolveComfyVariantId=()=>undefined;'),
 '../canvasTask/runnerPolicy':('export const hasCanvasNodeFlight=()=>false;'),
 '../runControl':("export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const endTask=()=>{};export const beginTask=()=>new AbortController().signal;export const configureRunTaskNotifications=()=>{};export const isRunTaskError=()=>false;export const markRunViewed=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const useRunTasks={getState:()=>({tasks:{}})};useRunTasks.subscribe??=()=>()=>{};"),
 '../runner':('export const collectUpstream=()=>({texts:[]});export const collectUpstreamParts=()=>[];'),
 './directorBridge':'export const createAgentDirector=()=>{};export const syncAgentDirector=()=>{};export const prepareAgentDirectorRework=()=>{};export const agentDirectorOperationActive=()=>false;export const prepareAgentDirectorInputRebind=()=>{throw Error("本文字持久化用例不重绑导演输入");};',
 './rework':('export const agentReworkPatch=(_kind,data,instruction)=>({custom:data.custom+"\\n"+instruction});'),
});

try{
 mocks['../stores/assetStore']+=blocked('flushAssets');
 mocks['./directorBridge']+=blocked('prepareAgentDirectorConsumerRebind prepareAgentDirectorAssetReplacement prepareAgentDirectorStaticTextAdoption prepareAgentDirectorGroupInputAdoption assertAgentDirectorReady');
 mocks['./directorBridge']+=blocked('prepareAgentDirectorSharedOutputConsumer');
 mocks['../persist']+=blocked('loadJSON');

 const contextTs=require('typescript'),contextText=await (await import('node:fs/promises')).readFile('src/core/agentRuntime/models.ts','utf8'),contextAst=contextTs.createSourceFile('models.ts',contextText,99,true);
mocks['./bridge']+='export const validateAgentNodes=run=>{if(run.boardId!==globalThis.__contentPersistence.board.activeId)throw Error("原画布已变化")};';
mocks['./models']+='\n'+await actualAgentFingerprintSource()+'\n'+actualAgentPlanningContextSource();
for(const [key,value]of Object.entries(mocks)){const stem=resolve('src/core/agentRuntime',key);let target;for(const suffix of ['.ts','.tsx'])if((await import('node:fs')).existsSync(stem+suffix)){target=stem+suffix;break;}if(target)mocks[key]=completeAgentUnusedModule(value,target);}
 const hostDir=resolve('src/core/agentRuntime'),ports=new Map(Object.entries(mocks).map(([name,source])=>[resolve(hostDir,name),source]));
 const b=await build({logLimit:0,stdin:{contents:"export * from './src/core/agentRuntime/runtime';export * from './src/core/agentRuntime/store';export * from './src/core/agentRuntime/content';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,loader:{'.md':'text'},plugins:[{name:'仅隔离外部端口',setup(b){b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/u,'');return ports.has(path)?{path,namespace:'mock'}:undefined;});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:ports.get(a.path),loader:'ts',resolveDir:hostDir}));}}]});
 const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
 let createdId;
 const id=await api.proposeAgentGoal('生成独立场景。环境音仅脚步。','manual',undefined,undefined,{conversationId:'original-chat',sourceMessageId:'original-message',expectedBoardId:'board',onCreated:value=>{createdId=value;assert.ok(q.disk['agent-runtime.json'].some(r=>r.id===value),'早期关联之前必须已持久化原run');}});assert.equal(createdId,id);assert.equal(api.getAgentRun(id).status,'waiting_approval');q.draft.questions=[];
 await assert.doesNotReject(api.answerAgentGoal(id,{name:'A站台'}),'补答必须和结构化策略原子保存，不能被新策略校验拒绝');
 const run=api.getAgentRun(id);assert.ok(run.contentPolicy.source.includes('A站台'));assert.equal(run.questions[0].answer,'A站台');assert.ok(run.applied);assert.deepEqual(q.disk['agent-runtime.json'][0],run);
 assert.equal(run.conversationId,'original-chat');assert.equal(run.sourceMessageId,'original-message');
 const badLink=structuredClone(run);badLink.conversationId='wrong chat';assert.throws(()=>api.validateAgentRunRecords([badLink]),/对话关联/);
 const beforeWrongBoard=structuredClone(q.disk);await assert.rejects(api.proposeAgentGoal('不能写入错误画布','manual',undefined,undefined,{expectedBoardId:'foreign'}),/画布/);assert.deepEqual(q.disk,beforeWrongBoard);
 const reordered=JSON.parse(JSON.stringify(run,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v));assert.doesNotThrow(()=>api.validateAgentRunRecords([reordered]),'Tauri原生JSON存储重排对象键不能误判硬约束改变');
 const wrong=structuredClone(run);wrong.contentPolicy.environmentSound.allowed=['风声'];assert.throws(()=>api.validateAgentRunRecords([wrong]),/硬约束/);
 const dup=structuredClone(run);dup.id='other';
 // 新增的原规划凭证先检查run归属；构造有效的第二测试run，继续命中原节点重复认领断言。
 assert.throws(()=>api.validateAgentRunRecords([dup]),/规划原始记录/);
 for(const receipt of dup.planningReceipts??[])receipt.runId=dup.id;
 for(const task of dup.tasks)if(task.textContract)task.nodeId=`${dup.id}_${task.id}`;
 assert.doesNotThrow(()=>api.validateAgentRunRecords([dup]));
 assert.throws(()=>api.validateAgentRunRecords([run,dup]),/认领|归属/);
 const legacy=structuredClone(run);delete legacy.contentPolicy;for(const t of legacy.tasks)delete t.textContract;assert.doesNotThrow(()=>api.validateAgentRunRecords([legacy]),'原记录没有新策略仍可读');
 await Promise.all([api.changeAgentRun(id,r=>({...r,events:[...r.events,{id:'a',at:1,type:'test',message:'A'}]})),api.changeAgentRun(id,r=>({...r,events:[...r.events,{id:'b',at:2,type:'test',message:'B'}]}))]);
 assert.ok(api.getAgentRun(id).events.some(e=>e.id==='a'));assert.ok(api.getAgentRun(id).events.some(e=>e.id==='b'));assert.deepEqual(q.disk['agent-runtime.json'][0],api.getAgentRun(id),'并发更新不丢失前一提交');
 const sceneTask=api.getAgentRun(id).tasks.find(t=>t.id==='scene');q.board.nodes=[{id:sceneTask.nodeId,type:'llmText',data:{...sceneTask.data}}];
 q.board.updateData=(nodeId,patch)=>Object.assign(q.board.nodes.find(n=>n.id===nodeId).data,patch);
 const request=api.agentTextRequest(api.getAgentRun(id),sceneTask,{texts:[]});
 const raw=JSON.stringify({artifact:'scene',content:{空间布局:'前中远景。',材质与光线:'原光线。',遮挡与纵深:'柱体遮挡。'},references:[],environmentSoundSources:[]});
 await api.changeAgentRun(id,r=>({...r,tasks:r.tasks.map(t=>t.id!=='scene'?t:{...t,status:'needs_review',attempts:[{id:'own-source',signature:'old-source-signature',startedAt:1,status:'done',estimatedCost:0,request,modelResponseText:raw,textOutput:'# 场景定义\n\n空间布局：前中远景。\n材质与光线：原光线。\n遮挡与纵深：柱体遮挡。'}]})}));
 await api.reworkAgentTask(id,'scene','仅修材质与光线，其他字段保留',{sourceAttemptId:'own-source',editableFields:['content.材质与光线']});
 const repaired=api.getAgentRun(id).tasks.find(t=>t.id==='scene');assert.equal(repaired.textContract.repair.sourceAttemptId,'own-source','原runtime必须冻结明确字段基底，不能忽略局部修正选项');
 assert.ok(repaired.textContract.instruction.includes('仅修材质与光线'),'返工指令必须进入实际单项合同，不能只改未消费的节点custom');
 assert.ok(JSON.parse(api.agentTextRequest(api.getAgentRun(id),repaired,{texts:[]}).user).currentContract.includes('仅修材质与光线'));
 const scopedInput=JSON.parse(api.agentTextRequest(api.getAgentRun(id),repaired,{texts:[]}).user);
 assert.equal(scopedInput.previousCandidate,undefined,'字段修正不能再给整稿候选诱导全文塞入单字段');assert.equal(scopedInput.repairSourceFields.fields['content.材质与光线'],'原光线。');assert.equal(scopedInput.currentContract,'仅修材质与光线，其他字段保留','字段修正使用本次明确指令，不混入历次整稿输出指令');
 const nodeBefore=structuredClone(q.board.nodes),runBefore=structuredClone(api.getAgentRun(id));
 await assert.rejects(api.reworkAgentTask(id,'scene','不得先改节点',{sourceAttemptId:'foreign-source',editableFields:['content.材质与光线']}),/来源|候选|任务/);
 assert.deepEqual(q.board.nodes,nodeBefore);assert.deepEqual(api.getAgentRun(id),runBefore,'无效字段源必须在任何节点写入/失效前拒绝');
 const badRepair=structuredClone(runBefore);badRepair.tasks.find(t=>t.id==='scene').textContract.repair.sourceAttemptId='foreign';assert.throws(()=>api.validateAgentRunRecords([badRepair]),/来源|候选|返工/);
 const patchRequest=api.agentTextRequest(api.getAgentRun(id),repaired,{texts:[]}),patchRaw=JSON.stringify({artifact:'scene',replacements:{'content.材质与光线':'已修正光线。'}});
 const patchText=api.renderAgentTextCandidate(patchRequest,JSON.parse(patchRaw));
 await api.changeAgentRun(id,r=>({...r,tasks:r.tasks.map(t=>t.id!=='scene'?t:{...t,attempts:[...t.attempts,{id:'patch-history',signature:'patch-signature',startedAt:2,status:'done',estimatedCost:0,request:patchRequest,modelResponseText:patchRaw,textOutput:patchText}]})}));
 const scopedRunBefore=structuredClone(api.getAgentRun(id)),scopedNodesBefore=structuredClone(q.board.nodes);let scopedCallbacks=0;
 await assert.rejects(api.reworkAgentTask(id,'scene','普通整稿续改',undefined,()=>scopedCallbacks++,()=>scopedCallbacks++),/字段保护合同/,'普通返工不能清掉已有明确字段范围');
 assert.equal(scopedCallbacks,0,'显式范围保护须在首写和回调前拒绝');
 assert.deepEqual(api.getAgentRun(id),scopedRunBefore,'已有字段范围拒绝须保留完整账本和历史基底');assert.deepEqual(q.board.nodes,scopedNodesBefore,'已有字段范围拒绝不得先改节点');
 const badPatch=structuredClone(api.getAgentRun(id));badPatch.tasks.find(t=>t.id==='scene').attempts.at(-1).request.repairBase.editableFields=['content.空间布局'];assert.throws(()=>api.validateAgentRunRecords([badPatch]),/字段|候选|返工/,'已完成历史patch必须按自己快照可重建，不能篡改历史字段范围');
 assert.equal(api.getAgentRun(id).tasks.find(t=>t.id==='scene').attempts[0].modelResponseText,raw);
 // 未设置字段范围的普通任务可以连续改自己的正文；当前画布手改不能被认领为自产物。
 q.draft.tasks.push({id:'child',goal:'下游场景定义',kind:'llmText',data:{op:'custom',custom:'只写下游场景'},dependsOn:['scene'],inputs:[],agent:'script',skills:[]});
 const ownId=await api.proposeAgentGoal('生成普通场景正文。','manual'),ownTask=api.getAgentRun(ownId).tasks.find(t=>t.id==='scene'),childTask=api.getAgentRun(ownId).tasks.find(t=>t.id==='child');
 q.board.nodes.push({id:ownTask.nodeId,type:'llmText',data:{...ownTask.data}});
 q.board.nodes.push({id:childTask.nodeId,type:'llmText',data:{...childTask.data}});
 const ownNode=()=>q.board.nodes.find(n=>n.id===ownTask.nodeId),ownHistory=[];
 for(let round=1;round<=2;round++){
  const currentRun=api.getAgentRun(ownId),currentTask=currentRun.tasks.find(t=>t.id==='scene'),ownRequest=api.agentTextRequest(currentRun,currentTask,{texts:[]});
  const ownRaw=JSON.stringify({artifact:'scene',content:{空间布局:'本任务空间。',材质与光线:`自产第${round}稿光线。`,遮挡与纵深:'本任务遮挡。'},references:[],environmentSoundSources:[]});
  const ownText=api.renderAgentTextCandidate(ownRequest,JSON.parse(ownRaw));ownNode().data.result=ownText;
  const attempt={id:`own-round-${round}`,signature:`own-signature-${round}`,startedAt:round*10,finishedAt:round*10+1,status:'done',estimatedCost:0,request:ownRequest,modelResponseText:ownRaw,textOutput:ownText};ownHistory.push(structuredClone(attempt));
  await api.changeAgentRun(ownId,r=>({...r,tasks:r.tasks.map(t=>t.id!=='scene'?t:{...t,status:'needs_review',attempts:[...t.attempts,attempt]})}));
  const instruction=`普通整稿续改${round}`;await api.reworkAgentTask(ownId,'scene',instruction);
  const next=api.getAgentRun(ownId).tasks.find(t=>t.id==='scene');assert.equal(next.status,'pending');assert.equal(next.textContract.repair,undefined);assert.ok(next.textContract.instruction.includes(instruction));
  assert.equal(JSON.parse(api.agentTextRequest(api.getAgentRun(ownId),next,{texts:[]}).user).currentContract,next.textContract.instruction,'普通续改必须进入实际请求合同');
  assert.equal(ownNode().data.result,ownText,'准备返工保留上一版真实正文');assert.deepEqual(next.attempts,ownHistory,'连续普通返工保留全部原产物');
 }
 const assertEditedRefused=async()=>{
  const editedRun=structuredClone(api.getAgentRun(ownId)),editedNodes=structuredClone(q.board.nodes),editedDisk=structuredClone(q.disk);let callbacks=0;
  await assert.rejects(api.reworkAgentTask(ownId,'scene','不得覆盖手工新稿',undefined,()=>callbacks++,()=>callbacks++),/当前|正文|手工|用户/,'普通返工须拒绝把用户手改字段当作本任务产物');
  assert.equal(callbacks,0,'手改拒绝须在首次回调和节点写入前完成');assert.deepEqual(api.getAgentRun(ownId),editedRun);assert.deepEqual(q.board.nodes,editedNodes);assert.deepEqual(q.disk,editedDisk,'拒绝手改不能落盘新返工');
 };
 const ownOutput=ownNode().data.result;ownNode().data.result=ownOutput.replace('自产第2稿光线。','用户手改光线，必须保留。');await assertEditedRefused();
 ownNode().data.result='';await assertEditedRefused();ownNode().data.result=ownOutput;
 const child=api.getAgentRun(ownId).tasks.find(t=>t.id==='child'),childRequest=api.agentTextRequest(api.getAgentRun(ownId),child,{texts:[]});
 const childRaw=JSON.stringify({artifact:'scene',content:{空间布局:'下游自产空间。',材质与光线:'下游自产光线。',遮挡与纵深:'下游自产遮挡。'},references:[],environmentSoundSources:[]}),childText=api.renderAgentTextCandidate(childRequest,JSON.parse(childRaw));
 q.board.nodes.find(n=>n.id===child.nodeId).data.result=childText;
 await api.changeAgentRun(ownId,r=>({...r,tasks:r.tasks.map(t=>t.id!=='child'?t:{...t,status:'needs_review',attempts:[{id:'own-child',signature:'child-signature',startedAt:30,finishedAt:31,status:'done',estimatedCost:0,request:childRequest,modelResponseText:childRaw,textOutput:childText}]})}));
 q.board.nodes.find(n=>n.id===child.nodeId).data.result=childText.replace('下游自产光线。','下游用户手改光线。');await assertEditedRefused();
 // 合法历史版本不一定是最后一次完成稿；字段修正与合同纠正仍沿原请求/raw逐字核对。
 q.board.nodes.find(n=>n.id===child.nodeId).data.result=childText;
 const assertOwnReworkAccepted=async(label)=>{
  const before=structuredClone(api.getAgentRun(ownId)),bodies=q.board.nodes.map(n=>[n.id,n.data.result]);
  await api.reworkAgentTask(ownId,'scene',label);
  const after=api.getAgentRun(ownId);assert.equal(after.revision,before.revision+1,label);
  assert.deepEqual(after.tasks.map(t=>t.attempts),before.tasks.map(t=>t.attempts),'合法来源返工保留全部原请求、回包和历史稿');
  assert.deepEqual(q.board.nodes.map(n=>[n.id,n.data.result]),bodies,'准备返工不能改写任何当前正文');
  assert.deepEqual(q.disk['agent-runtime.json'].find(r=>r.id===ownId),after,'合法来源返工须真实保存新版本');
 };
 ownNode().data.result=ownHistory[0].textOutput;await assertOwnReworkAccepted('采用历史整稿后的普通返工');
 const patchRun=api.getAgentRun(ownId),patchTask=patchRun.tasks.find(t=>t.id==='scene');
 const historicalRepair={sourceAttemptId:ownHistory[0].id,editableFields:['content.材质与光线'],structureVersion:2,instruction:'只调整光线'};
 const historicalRequest=api.agentTextRequest(patchRun,{...patchTask,textContract:{...patchTask.textContract,repair:historicalRepair}},{texts:[]});
 const historicalRaw=JSON.stringify({artifact:'scene',replacements:{'content.材质与光线':'历史字段修正光线。'}}),historicalText=api.renderAgentTextCandidate(historicalRequest,JSON.parse(historicalRaw));
 const historicalAttempt={id:'historical-field-output',signature:'historical-field-signature',startedAt:40,finishedAt:41,status:'done',estimatedCost:0,request:historicalRequest,modelResponseText:historicalRaw,textOutput:historicalText};
 await api.changeAgentRun(ownId,r=>({...r,tasks:r.tasks.map(t=>t.id!=='scene'?t:{...t,attempts:[...t.attempts,historicalAttempt]})}));
 // 节点仍明确采用整稿父版本，不把最近的字段修正候选强行当成当前稿。
 await assertOwnReworkAccepted('字段修正后采用原整稿的普通返工');
 ownNode().data.result=historicalText;await assertOwnReworkAccepted('采用可重建字段修正稿后的普通返工');
 const checkedSource=api.getAgentRun(ownId).tasks.find(t=>t.id==='scene').attempts.at(-1),savedRaw=checkedSource.modelResponseText,savedRequest=checkedSource.request;
 checkedSource.modelResponseText=historicalRaw.replace('历史字段修正光线。','伪造字段修正光线。');await assertEditedRefused();checkedSource.modelResponseText=savedRaw;
 const wrongScope=JSON.parse(savedRequest.user);wrongScope.scope.taskId='foreign-task';checkedSource.request={...savedRequest,user:JSON.stringify(wrongScope)};await assertEditedRefused();checkedSource.request=savedRequest;
 const parentSource=api.getAgentRun(ownId).tasks.find(t=>t.id==='scene').attempts[0],parentRaw=parentSource.modelResponseText;
 parentSource.modelResponseText=parentRaw.replace('自产第1稿光线。','伪造父稿光线。');await assertEditedRefused();parentSource.modelResponseText=parentRaw;
 ownNode().data.result=historicalText.replace('历史字段修正光线。','采用后用户另改光线。');await assertEditedRefused();
 ownNode().data.result='';await assertEditedRefused();ownNode().data.result=historicalText;
 console.log('通过：合法历史整稿/字段修正普通返工；伪造回包、错任务、父链变化和采用后手改/清空均首写前拒绝。');
 console.log('通过：真实runtime/store原子补答/策略、并发持久化、字段返工归属/预检/指令消费、普通自产物连续返工与手改零写拒绝。');
}finally{delete globalThis.__contentPersistence}
