const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const mocks=withAgentSignatureMock({
 './store':'export const getAgentRun=()=>{throw Error("未指定run")};export const changeAgentRun=async()=>{};export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:[]})};',
 './bridge':'export const agentTaskSignature=()=>"input";export const agentTaskOutputFingerprint=()=>"output";',
 './models':'export const agentFingerprint=JSON.stringify;export const agentModelsSignature=()=>"models";export const exactAgentModel=()=>({});',
 '../stores/assetStore':'export const useAssets={getState:()=>({items:[]})};',
 '../stores/boardStore':'export const useBoard={getState:()=>({activeId:"board",nodes:[]})};',
 '../stores/agentStore':'export const useAgent={getState:()=>({conversationId:"conversation"})};',
 '../stores/settingsStore':'export const useSettings={getState:()=>({settings:{comfy:{host:"http://127.0.0.1:8909"}}})};export const resolveModelCard=()=>{throw Error("禁止真实选模")};',
 '../services/assetFiles':'export const localAssetPath=p=>p;export const fetchBytes=async()=>{throw Error("未授权文件读取")};export const assetToDataUrl=async()=>{throw Error("未授权图片读取")};',
 '../services/llm':'export const chatStream=async()=>{throw Error("禁止真实模型")};',
 '../modelMeta':'export const chatCaps=()=>({vision:true});',
 '../pricing':'export const estimateCost=()=>0;export const unitPriceFor=()=>({});',
 '../imageInfo':'export const imageDims=async()=>({w:1,h:1});',
 '../services/comfy':'export const pingComfy=async()=>{throw Error("禁止真实网络")};export const queryComfyJob=async()=>{throw Error("禁止真实网络")};',
 './multiStepParts':"export const inspectAgentPartsFile=()=>{throw Error('本旧测试未开放多阶段拆件文件检查');};export const inspectAgentParts=inspectAgentPartsFile;export const agentPartsSelectionSignature=inspectAgentPartsFile;export const prepareAgentParts=inspectAgentPartsFile;export const runAgentParts=inspectAgentPartsFile;export const agentPartsFileSha256=inspectAgentPartsFile;",
 './derivedVideo':'export const inspectAgentDerivedVideo=async()=>{throw Error("本测试未开放视频本地检查")};',
 // 音频/人工编辑文件检查不属于本图片Host用例；若意外调用必须失败。
 './derivedNodeHost':'export const readAgentNewDerivedFacts=async()=>{throw Error("本测试未开放音频或人工编辑文件检查")};',
 './psdExportHost':'export const reviewAgentPsdExport=async()=>{throw Error("本图片生命周期测试不执行PSD文件复查，专用宿主测试覆盖真实读回")};',
 './runtime':'export const reworkAgentTask=async()=>{throw Error("禁止真实运行")};export const recoverAgentComfyTask=async()=>{throw Error("禁止真实恢复")};',
 './goalSupervisorHost':'export const continueAgentGoalSupervision=async()=>{throw Error("禁止真实总控")};',
});
const hostDir=resolve('src/core/agentRuntime'),portsByPath=new Map(Object.entries(mocks).map(([p,contents])=>[resolve(hostDir,p),contents]));
const goalPlanPath=existsSync(resolve('src/core/agentRuntime/goalPlan.ts'))?resolve('src/core/agentRuntime/goalPlan.ts'):resolve('../supervisor/src/core/agentRuntime/goalPlan.ts');
const hostBoundary={name:'生命周期生产边界隔离',setup(b){b.onResolve({filter:/^\./},a=>{const path=resolve(a.resolveDir,a.path).replace(/\.tsx?$/,'');return portsByPath.has(path)&&(!path.endsWith('modelMeta')||a.importer.replaceAll('\\','/').endsWith('/goalLifecycleHost.ts'))?{path,namespace:'host-boundary'}:undefined});b.onLoad({filter:/.*/,namespace:'host-boundary'},a=>({contents:portsByPath.get(a.path),loader:'js',resolveDir:hostDir}))}};
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/goalLifecycleHost.ts';export * from "+JSON.stringify(goalPlanPath),resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[hostBoundary]});
const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);const api=module.exports;
const fixture=()=>{
 const bytes=new Uint8Array([0,0,0]),asset={id:'asset',kind:'image',name:'真实最终图片',path:'G:/fixture.png',boardId:'board',agentRun:{runId:'run',taskId:'image',attemptId:'attempt'}};
 const task={id:'image',nodeId:'node',goal:'红色主体',kind:'imageGen',status:'succeeded',dependsOn:[],inputs:[],quality:[],outputFingerprint:'output',outputAssetIds:['asset'],attempts:[{id:'attempt',signature:'input',status:'done',outputFingerprint:'output',assetIds:['asset']}]};
 const originalGoal='交付一张红色产品图', goal=api.createAgentGoalState(originalGoal,'p::vision','models',1);goal.manifestFrozen=true;goal.phase='ready';goal.deliverables=[{id:'full-goal',title:'完整原目标',source:'original-goal',sourceText:originalGoal,kind:'goal',required:true},{id:'image',title:'一张红色产品图',source:'original-goal',sourceText:'一张红色产品图',kind:'image',minCount:1,required:true},{id:'delivery',title:'完整交付',source:'original-goal',sourceText:originalGoal,kind:'delivery',required:true}];
 let run={schemaVersion:1,id:'run',boardId:'board',goal:originalGoal,revision:1,status:'paused',mode:'autonomous',applied:true,createdAt:1,updatedAt:1,summary:'真实交付目标',assumptions:[],questions:[],events:[],planningCalls:1,limits:{maxCalls:12,maxCost:10,maxRetries:1,maxParallel:1,perModelParallel:1,timeoutMs:600000,allowUnknownCost:false},tasks:[task],goalSupervisor:goal,goalLifecycle:api.createAgentGoalLifecycleState(true)};
 const calls={chat:0,rework:0,continue:0,intentSeen:0},coverage=run.goalSupervisor.deliverables.map(d=>({deliverableId:d.id,taskIds:['image'],evidence:'真实资产'}));
 const ports={get:()=>run,change:async(id,update)=>{const before=run;const next=update(structuredClone(run));api.validateAgentGoalLifecycle(next);api.validateAgentGoalRun(next);api.assertAgentGoalLifecycleTransition(before,next);run=next},list:()=>[run],load:async()=>{},assets:()=>[asset],source:()=> 'source',readBytes:async()=>bytes,dataUrl:async()=> 'data:image/png;base64,AAAA',dimensions:async()=>({w:1,h:1}),model:()=>({card:{id:'p',model:'vision',protocol:'ollama'},vision:true,estimate:0}),callChat:async(card,msgs)=>{calls.chat++;assert.ok(run.goalLifecycle.reviews.some(r=>r.status==='intent'),'调用前原Store已有预算意图');calls.intentSeen++;assert.deepEqual(msgs[0].images,['data:image/png;base64,AAAA']);const request=JSON.parse(msgs[0].text);return{text:JSON.stringify({status:'PASS',findings:request.criteria.map(c=>({criterion:c.id,status:'PASS',evidence:'图片可见红色产品',artifactIds:['asset']}))})}},rework:async()=>{calls.rework++},continueGoal:async()=>{calls.continue++},queryOriginal:async()=> 'unverified',recoverOriginal:async()=>{throw Error('不应恢复')},layoutVerified:()=>false};
 return{get run(){return run},ports,calls,coverage,asset,bytes};
};
const f=fixture(),host=api.createAgentGoalLifecycleHost(f.ports),signal=new AbortController().signal;
const reuseApi=await import('../src/core/agentRuntime/reusedAssetEvidence.ts');
async function reuseHost(includeReusedPosition,asText=false,reuseSource='复用已有素材到画布',mutateOnDeliveryCommit=false){
 const x=fixture(),oldGoal=x.run.goal;x.run.conversationId='conversation';x.run.goal+='，'+reuseSource+'，规范排版整个画布';x.run.goalSupervisor.originalGoal=x.run.goal;
 if(asText)x.asset.prompt='已有图片原提示词';
 for(const d of x.run.goalSupervisor.deliverables)if(d.sourceText===oldGoal)d.sourceText=x.run.goal;
 x.run.goalSupervisor.deliverables.push({id:'reuse',title:'原样复用已有素材',source:'original-goal',sourceText:reuseSource,kind:'assets',minCount:1,required:true},{id:'layout',title:'整板排版',source:'original-goal',sourceText:'规范排版整个画布',kind:'layout',scope:'board',required:true});
 const board={activeId:'board',nodes:[{id:'node',type:'image',position:{x:0,y:0},data:{src:'data:image/png;base64,AAAA'}},{id:'reused-node',type:asText?'prompt':'image',position:{x:500,y:0},data:asText?{text:x.asset.prompt}:{src:'data:image/png;base64,AAAA'}}]},receipt=await reuseApi.createReusedAssetReceipt(x.asset,board.nodes[1],'board','conversation',asText),result={kind:'done',data:{receipt}};
 x.run.goalSupervisor.toolReceipts=[{id:'reuse-tool',round:1,tool:'assets.reuse',args:{handle:'real'},status:'intent',at:1}];reuseApi.bindReusedAssetReceipt(x.run,'reuse-tool',result);x.run.goalSupervisor.toolReceipts[0]={...x.run.goalSupervisor.toolReceipts[0],status:'done',result};
 x.run.goalSupervisor.toolReceipts.push({id:'layout-tool',round:2,tool:'canvas.arrange',args:{operation:'apply'},status:'done',at:2,result:{kind:'done',data:{applied:true,receipt:{schemaVersion:1,boardId:'board',scope:'board',nodePositions:board.nodes.filter(n=>includeReusedPosition||n.id==='node').map(n=>({id:n.id,...n.position}))}}}});
 x.ports.reuseContext=()=>({boardId:'board',conversationId:'conversation',nodes:board.nodes});x.ports.layoutVerified=(run,layout)=>api.verifyAgentGoalLayoutReceipt(run,layout,board);
 if(mutateOnDeliveryCommit){const originalChange=x.ports.change;x.ports.change=async(id,update)=>{const preview=update(structuredClone(x.run));if(preview.goalLifecycle?.deliveryReport&&!x.run.goalLifecycle?.deliveryReport)board.nodes=board.nodes.map(n=>n.id==='reused-node'?{...n,data:{...n.data,src:'异步保存前用户换源'}}:n);return originalChange(id,update);};}
 const coverage=x.run.goalSupervisor.deliverables.map(d=>d.id==='reuse'?{deliverableId:d.id,taskIds:[],toolReceiptIds:['reuse-tool'],evidence:'真实复用回执'}:{deliverableId:d.id,taskIds:['image'],...(d.id==='layout'?{toolReceiptIds:['reuse-tool']}:{ }),evidence:'原真实产物与实际排版'});
 return api.createAgentGoalLifecycleHost(x.ports).verifyAgentGoalDelivery('run',coverage,signal);
}
assert.equal((await reuseHost(true)).ok,true,'原样复用来源分支不伪造DAG也能由真实Host交付');
assert.equal((await reuseHost(false)).ok,false,'实际排版回执漏掉复用节点必须拒绝完整交付');
assert.equal((await reuseHost(true,true)).ok,false,'泛资产复用默认媒体，不能由提示词替代');
assert.equal((await reuseHost(true,true,'复用图片资产“真实最终图片”到画布')).ok,false,'明确图片资产不能按返回值降成文本');
assert.equal((await reuseHost(true,true,'复用已有提示词到画布')).ok,true,'明确复用提示词仍保留合法路径');
await assert.rejects(reuseHost(true,false,'复用已有素材到画布',true),'交付报告排队保存前来源变化必须拒绝提交');
const knownFailed=fixture();knownFailed.run.status='failed';knownFailed.run.tasks[0].status='failed';knownFailed.run.tasks[0].attempts[0].status='failed';
assert.equal((await api.createAgentGoalLifecycleHost(knownFailed.ports).prepareAgentGoalLifecycle('run',signal)).blocked,false,'已知供应商失败必须允许总控读取错误并有限返工，不能被质量准备门先挡住');
assert.equal((await host.verifyAgentGoalDelivery('run',f.coverage,signal)).ok,true);assert.equal(f.calls.chat,1);assert.equal(f.calls.intentSeen,1);
assert.equal((await host.verifyAgentGoalDelivery('run',f.coverage,signal)).ok,true);assert.equal(f.calls.chat,1,'同产物不重复审核收费');f.run.revision=2;assert.equal((await host.verifyAgentGoalDelivery('run',f.coverage,signal)).ok,true);assert.equal(f.calls.chat,1,'追加无关批次保留原审核');
const unknown=fixture();unknown.ports.callChat=async()=>{unknown.calls.chat++;throw Error('网络结果未知')};const uh=api.createAgentGoalLifecycleHost(unknown.ports);assert.equal((await uh.verifyAgentGoalDelivery('run',unknown.coverage,signal)).ok,false);assert.equal(unknown.run.goalLifecycle.reviews[0].status,'unknown');await uh.verifyAgentGoalDelivery('run',unknown.coverage,signal);assert.equal(unknown.calls.chat,1);
const budget=fixture();budget.run.limits.maxCalls=2;const bh=api.createAgentGoalLifecycleHost(budget.ports);assert.equal((await bh.verifyAgentGoalDelivery('run',budget.coverage,signal)).ok,false);assert.equal(budget.calls.chat,0,'耗尽预算在写intent和请求前阻断');
const layout=fixture();layout.run.goalSupervisor.deliverables.push({id:'layout',title:'排版',sourceText:'红色产品图',kind:'layout',required:true});layout.coverage.push({deliverableId:'layout',taskIds:['image'],evidence:'模型声称已排版'});assert.equal((await api.createAgentGoalLifecycleHost(layout.ports).verifyAgentGoalDelivery('run',layout.coverage,signal)).ok,false,'无真实布局回执不放行');
const frozen=fixture();delete frozen.run.goalSupervisor.manifestFrozen;assert.equal((await api.createAgentGoalLifecycleHost(frozen.ports).verifyAgentGoalDelivery('run',frozen.coverage,signal)).ok,false);
const paused=fixture();paused.run.goalLifecycle.pauseReason='user';await api.createAgentGoalLifecycleHost(paused.ports).resumeAgentGoalLifecycles(signal);assert.equal(paused.calls.continue,0);
const old=fixture();delete old.run.goalLifecycle;await api.createAgentGoalLifecycleHost(old.ports).resumeAgentGoalLifecycles(signal);assert.equal(old.calls.continue,0);
const canceled=fixture();canceled.run.status='canceled';await api.createAgentGoalLifecycleHost(canceled.ports).resumeAgentGoalLifecycles(signal);assert.equal(canceled.calls.continue,0);
const unknownResume=fixture();unknownResume.run.goalLifecycle.reviews=[{status:'unknown'}];await api.createAgentGoalLifecycleHost(unknownResume.ports).resumeAgentGoalLifecycles(signal);assert.equal(unknownResume.calls.continue,0,'未知质检回执启动不重发');
const layoutRun=fixture(),board={activeId:'board',nodes:[{id:'node',position:{x:10,y:20},parentId:'group'},{id:'group',position:{x:0,y:0}}]},layoutContract={source:'产品图',taskIds:['image'],nodeIds:['node'],scope:'task'};
layoutRun.run.goalSupervisor.toolReceipts=[{tool:'canvas.arrange',status:'done',result:{data:{applied:true,receipt:{schemaVersion:1,boardId:'board',scope:'task',runId:'run',nodePositions:[{id:'node',x:10,y:20,parentId:'group'}]}}}}];assert.equal(api.verifyAgentGoalLayoutReceipt(layoutRun.run,layoutContract,board),true);board.nodes[0].position.x=11;assert.equal(api.verifyAgentGoalLayoutReceipt(layoutRun.run,layoutContract,board),false,'人工移动使旧布局回执失效');board.nodes[0].position.x=10;board.nodes[0].parentId=undefined;assert.equal(api.verifyAgentGoalLayoutReceipt(layoutRun.run,layoutContract,board),false,'父组变化不认领旧布局');board.nodes[0].parentId='group';assert.equal(api.verifyAgentGoalLayoutReceipt(layoutRun.run,{...layoutContract,scope:'board'},board),false,'task回执不得冒充全画布排版');
const source=fixture();source.ports.callChat=async()=>{source.ports.source=()=> 'changed';return{text:'{}'}};await assert.rejects(api.createAgentGoalLifecycleHost(source.ports).verifyAgentGoalDelivery('run',source.coverage,signal),/来源/);assert.equal(source.run.goalLifecycle.reviews[0].status,'unknown');
// 两个真实Host状态机组合；仅模型、原Runtime提交与文件边界隔离，不替换总控决定循环。
const localSupervisor=resolve('src/core/agentRuntime/goalSupervisor.ts'),supervisorFile=existsSync(localSupervisor)?localSupervisor:resolve('../supervisor/src/core/agentRuntime/goalSupervisor.ts');
const supervisorBuilt=await build({logLimit:0,loader:{'.md':'text'},entryPoints:[supervisorFile],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[hostBoundary]}),supervisorModule={exports:{}};new Function('module','exports','require',supervisorBuilt.outputFiles[0].text)(supervisorModule,supervisorModule.exports,require);
const combo=fixture(),assets=[combo.asset];combo.run.goalSupervisor.round=0;combo.run.goalSupervisor.maxRounds=4;combo.run.goalSupervisor.createdAt=1;combo.run.goalSupervisor.updatedAt=1;
combo.ports.assets=()=>assets;combo.ports.source=(_run,task)=>task.outputFingerprint;
combo.ports.callChat=async(card,msgs)=>{combo.calls.chat++;assert.ok(combo.run.goalLifecycle.reviews.some(r=>r.status==='intent'));const request=JSON.parse(msgs[0].text),failed=combo.calls.chat===1;return{text:JSON.stringify({status:failed?'FAIL':'PASS',findings:request.criteria.map(c=>({criterion:c.id,status:failed?'FAIL':'PASS',evidence:failed?'主体实际是蓝色':'主体已改为红色',...(failed?{suggestion:'仅将本任务产品改为红色'}:{}),artifactIds:request.artifacts.map(a=>a.id)}))})}};
combo.ports.rework=async(id,taskId,instruction)=>{combo.calls.rework++;assert.equal(taskId,'image');assert.match(instruction,/红色/);await combo.ports.change(id,r=>({...r,revision:r.revision+1,tasks:r.tasks.map(t=>t.id===taskId?{...t,status:'pending'}:t)}))};
let executions=0,decisions=0;const comboHost=api.createAgentGoalLifecycleHost(combo.ports);
await supervisorModule.exports.runAgentGoalSupervisor({get:()=>combo.run,change:fn=>combo.ports.change('run',fn),model:()=>({key:'p::vision',signature:'models',estimatedCost:0}),beforeDecision:(_r,s)=>comboHost.prepareAgentGoalLifecycle('run',s),verifyDelivery:(_r,c,s)=>comboHost.verifyAgentGoalDelivery('run',c,s),callModel:async()=>{decisions++;assert.equal(executions,1,'内容不合格先返工执行再作下一决策');return JSON.stringify({action:'complete',summary:'真实修复后交付',coverage:combo.coverage})},appendTasks:async()=>{throw Error('不新建整条链')},reworkTask:async()=>{throw Error('本例由真实质量Host触发原任务返工')},executeBatch:async()=>{executions++;const asset={...combo.asset,id:'asset-fixed',agentRun:{...combo.asset.agentRun,attemptId:'attempt-fixed'}};assets.push(asset);await combo.ports.change('run',r=>({...r,status:'paused',tasks:r.tasks.map(t=>t.id==='image'?{...t,status:'succeeded',outputFingerprint:'output-fixed',outputAssetIds:[asset.id],attempts:[...t.attempts,{id:'attempt-fixed',status:'done',signature:'input',outputFingerprint:'output-fixed',assetIds:[asset.id]}]}:t)}))}},signal);
assert.equal(combo.calls.rework,1);assert.equal(executions,1);assert.equal(decisions,1);assert.equal(combo.calls.chat,2);assert.equal(combo.run.goalSupervisor.phase,'completed');assert.equal(combo.run.tasks[0].attempts.length,2);assert.equal(assets[0].id,'asset','旧产物保留');assert.equal(combo.run.goalLifecycle.reworkCount,1);
// 旧上下文完整UNVERIFIED允许一次新审核；历史逐字保留，新上下文仍幂等。
const migrated=fixture(),oldReview=structuredClone(f.run.goalLifecycle.reviews[0]);
const oldArtifacts=[{id:'asset',sha256:await crypto.subtle.digest('SHA-256',f.bytes).then(b=>Buffer.from(b).toString('hex')),sourceSignature:'output'}];
oldReview.key=JSON.stringify({taskId:'image',attemptId:'attempt',snapshot:'source',criteriaFingerprint:JSON.stringify([{id:'image',instruction:'一张红色产品图',source:'一张红色产品图'}]),artifacts:oldArtifacts});
oldReview.status='unknown';oldReview.report.verdict='UNVERIFIED';oldReview.report.repair='wait';oldReview.report.findings=oldReview.report.findings.map(q=>({...q,status:'UNVERIFIED',repair:'wait'}));
migrated.run.goalLifecycle.reviews=[oldReview];const oldSnapshot=structuredClone(oldReview),migratedHost=api.createAgentGoalLifecycleHost(migrated.ports);
assert.equal((await migratedHost.verifyAgentGoalDelivery('run',migrated.coverage,signal)).ok,true);assert.equal(migrated.calls.chat,1,'旧上下文UNVERIFIED不能阻止携带上游的新审核');
assert.notEqual(migrated.run.goalLifecycle.reviews[1].key,oldReview.key);assert.deepEqual(migrated.run.goalLifecycle.reviews[0],oldSnapshot);
assert.equal((await migratedHost.verifyAgentGoalDelivery('run',migrated.coverage,signal)).ok,true);assert.equal(migrated.calls.chat,1);
const doneOld=fixture();doneOld.run.goalLifecycle.reviews=[{...structuredClone(oldSnapshot),status:'done'}];const doneSnapshot=structuredClone(doneOld.run.goalLifecycle.reviews[0]);assert.equal((await api.createAgentGoalLifecycleHost(doneOld.ports).verifyAgentGoalDelivery('run',doneOld.coverage,signal)).ok,true,'旧done/UNVERIFIED也不能阻塞新上下文PASS的交付');assert.equal(doneOld.calls.chat,1);assert.deepEqual(doneOld.run.goalLifecycle.reviews[0],doneSnapshot);
const migrationBudget=fixture();migrationBudget.run.goalLifecycle.reviews=[structuredClone(oldSnapshot)];migrationBudget.run.limits.maxCalls=2;assert.equal((await api.createAgentGoalLifecycleHost(migrationBudget.ports).verifyAgentGoalDelivery('run',migrationBudget.coverage,signal)).ok,false);assert.equal(migrationBudget.calls.chat,0,'上下文升级不绕过旧审核已占用的调用预算');assert.deepEqual(migrationBudget.run.goalLifecycle.reviews[0],oldSnapshot);
const pendingOld=fixture();pendingOld.run.goalLifecycle.reviews=[{...oldSnapshot,error:'运输结果未知'}];await api.createAgentGoalLifecycleHost(pendingOld.ports).prepareAgentGoalLifecycle('run',signal);assert.equal(pendingOld.calls.chat,0,'新key也不得绕过旧运输未知调用');
assert.deepEqual(api.recoverAgentGoalLifecycleRecords([migrated.run])[0].goalLifecycle.reviews,migrated.run.goalLifecycle.reviews,'恢复不重写已存旧审核，不重算成新请求');
const withUpstream=()=>{
 const x=fixture(),t={id:'script',nodeId:'script-node',kind:'llmText',goal:'剧本',status:'succeeded',dependsOn:[],inputs:[],data:{},skills:[],agent:'production',outputAssetIds:[],outputFingerprint:'script-1',quality:[],attempts:[{id:'script-attempt',signature:'script-input',status:'done',outputFingerprint:'script-1',textOutput:'旧正文'}]};
 x.run.tasks.push(t);x.run.tasks[0].dependsOn=['script'];let text='实际完整剧本',outputFingerprint='script-1';x.ports.readUpstreamText=()=>({text,outputFingerprint});
 return{x,setText:v=>{text=v},setFingerprint:v=>{outputFingerprint=v}};
};
const up=withUpstream(),upCall=up.x.ports.callChat;up.x.ports.callChat=async(c,m,o)=>{assert.deepEqual(JSON.parse(m[0].text).upstream,[{taskId:'script',goal:'剧本',kind:'llmText',text:'实际完整剧本'}]);return upCall(c,m,o)};
const upHost=api.createAgentGoalLifecycleHost(up.x.ports);await upHost.prepareAgentGoalLifecycle('run',signal);await upHost.prepareAgentGoalLifecycle('run',signal);assert.equal(up.x.calls.chat,1);
up.setFingerprint('changed');up.x.ports.callChat=async(c,m,o)=>{const q=JSON.parse(m[0].text);assert.deepEqual(q.upstream,[]);assert.ok(q.upstreamOmitted[0].reason);return upCall(c,m,o)};await upHost.prepareAgentGoalLifecycle('run',signal);assert.equal(up.x.calls.chat,2,'上游指纹进入key，变化不能命中旧结论');
const race=withUpstream(),raceCall=race.x.ports.callChat;race.x.ports.callChat=async(...args)=>{const r=await raceCall(...args);race.setText('审核期间改稿');return r};await assert.rejects(api.createAgentGoalLifecycleHost(race.x.ports).prepareAgentGoalLifecycle('run',signal),/来源|上游/);assert.equal(race.x.run.goalLifecycle.reviews[0].status,'unknown');
for(const phase of ['intent','done']){
 const queued=withUpstream(),originalChange=queued.x.ports.change;queued.x.ports.change=async(id,update)=>{const next=update(structuredClone(queued.x.run));if(next.goalLifecycle.reviews.at(-1)?.status===phase)queued.setText('保存排队期间改稿');return originalChange(id,update)};
 await assert.rejects(api.createAgentGoalLifecycleHost(queued.x.ports).prepareAgentGoalLifecycle('run',signal),/来源|上游/);assert.equal(queued.x.calls.chat,phase==='intent'?0:1);assert.equal(queued.x.run.goalLifecycle.reviews.length,phase==='intent'?0:1);if(phase==='done')assert.equal(queued.x.run.goalLifecycle.reviews[0].status,'unknown');
}
const missingNode=withUpstream(),missingCall=missingNode.x.ports.callChat;delete missingNode.x.ports.readUpstreamText;missingNode.x.ports.callChat=async(c,m,o)=>{const q=JSON.parse(m[0].text);assert.deepEqual(q.upstream,[]);assert.ok(q.upstreamOmitted[0].reason);return missingCall(c,m,o)};await api.createAgentGoalLifecycleHost(missingNode.x.ports).prepareAgentGoalLifecycle('run',signal);
console.log('PASS：真实生命周期Host接线、提交前持久预算、同产物审核幂等、未知不重发、来源变化拒绝、冻结清单/布局门、旧run/用户暂停/取消不续；新增旧key迁移、上游正文/key/变化守卫（隔离模型与文件边界）。');
